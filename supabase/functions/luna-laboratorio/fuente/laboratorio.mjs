// Luna 2.9.2.3-C — LABORATORIO PRIVADO: corre los exámenes simulados con GPT-6 Luna real dentro de Supabase.
//
// Motor, herramientas, memoria y supervisor = los mismos módulos que el laboratorio local; casos y evaluador
// = los congelados (scripts/luna2921, luna2922, luna2923), sin cambios. Aquí solo está lo propio de la nube:
//   · trabajos por lotes cortos, encadenados por la base (aguanta cierres, cortes y límites de ejecución);
//   · repetición durable: cada respuesta pagada queda en la base; si una ejecución muere, otra rehace la
//     conversación con lo guardado (US$0) y sigue en la llamada donde quedó;
//   · presupuesto reservado en la base ANTES de cada llamada.
// No recibe del navegador ni modelo, ni instrucciones, ni direcciones: solo un boleto de un solo uso (trabajos)
// o, con la sesión del administrador, el texto de un cliente simulado.
// La salida de red está cerrada a: OpenAI (chat del modelo autorizado) y las funciones luna_lab_* de la base.

import { createHash } from 'node:crypto';
import { correrConversacion } from '../../../../scripts/luna2922/examen100.mjs';
import { PILOTO, TODAS, conBorradorDelCaso } from '../../../../scripts/luna2923/criterios.mjs';
import { CONV, conversacionDe, extraTurnoD2, motivoDeCorteD, evaluarPilotoD, segundoVeredicto } from '../../../../scripts/luna2923d/criteriosD.mjs';
import { ESCENARIOS, correrEscenario } from '../../../../scripts/luna2923/casos-envio.mjs';
import { CASOS, correrCasoMorla } from '../../../../scripts/luna2923/casos-morla.mjs';
import { PASOS, turnoMemoria, evaluarMemoria } from '../../../../scripts/luna2923/casos-memoria.mjs';
import { proveedorGPT6LunaReal } from '../../_shared/luna2923/proveedor.mjs';
import { costoUsage, TARIFA_OFICIAL } from '../../_shared/luna2923/transporte.mjs';
import { orquestarTurno, estadoInicial2922 } from '../../_shared/luna2922/orquestador.mjs';
import { sinDatosPersonales } from '../../_shared/luna2922/contexto.mjs';
import { indiceConocimiento, huellaConocimiento } from '../../_shared/luna31/conocimiento.mjs';
import { contratoOpenAI, LUNA } from '../../_shared/crmModelos.mjs';
import { UNIDADES_311, correrUnidad, contextoCache, prohibidosDe } from '../../../../scripts/luna311/casos-gpt.mjs';
import { UNIDADES_312, correrUnidad312, contextoCache312, prohibidosDe312 } from '../../../../scripts/luna312/casos-gpt312.mjs';
import { UNIDADES_326A, VERSION_CASOS_326A, casoDe } from '../../../../scripts/luna326a/unidades326a.mjs';
import { correrCaso as correrCaso326A } from '../../../../scripts/luna326a/correr326a.mjs';
import { UNIDADES_32, correrUnidad32, contextoCache32, prohibidosDe32, pruebaPara, MORLA_REAL, PARES_MORLA } from '../../../../scripts/luna32/casos-gpt32.mjs';
import { correrVisual32 } from '../../../../scripts/luna32/casos-visual32.mjs';
import { EMPRESA_A } from '../../_shared/luna29/catalogoFicticio.mjs';

export const VERSION = 'luna-3.1.1';
export const LOTE = { segundos: 85, vence_segundos: 170, unidades: 4, simultaneas: 2, espera_ms: 45000, reintentos: 2, salida: 900, caracteres: 60000 };
export const UNIDADES = { verificacion: ['acceso'], piloto: PILOTO, examen100: TODAS.map((x) => x.c.id), envio830: ESCENARIOS.map((e) => e.id), morla: CASOS.map((c) => c.id), memoria: PASOS.map((p) => p.k), examen20: CONV.examen20.map((x) => x.c.id), variantes: CONV.variantes.map((x) => x.c.id), ...UNIDADES_311, ...UNIDADES_312, ...UNIDADES_32 };
const CHAT = 'https://api.openai.com/v1/chat/completions', MODELO_URL = `https://api.openai.com/v1/models/${LUNA}`;
const EMPRESA = { nombre: 'Repuestos (empresa de prueba)' };
const hash = (x) => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const limpio = (e) => String(e?.message || e).replace(/sk-[\w*-]+|eyJ[\w.-]+/g, '[clave]').slice(0, 200);
const fatal = (m, extra = {}) => Object.assign(new Error(m), { fatal: true, ...extra });
/** Pausa: la unidad vuelve a la fila y NO se califica (red, base o proveedor con fallas; fin del lote). Nunca se guarda como «derivar». */
const pausa = (m) => fatal('pausa: ' + m, { pausa: true });
/** Conversación privada: se tapan teléfonos, cédulas y correos del texto libre (los códigos de producto quedan intactos). */
const tapar = (t) => String(t).replace(/\b\d{3}-\d{7}-\d\b/g, '[cédula]').replace(/\b(?:\+?1[\s-]?)?(?:809|829|849)[\s-]?\d{3}[\s-]?\d{4}\b/g, '[teléfono]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]');

/** fetch cerrado: todo lo que no esté en la lista se rechaza y se anota (no depende del prompt ni del modelo). */
export function redCerrada({ urlBase, fetchImpl }) {
  const bloqueados = [];
  const base = new URL(urlBase).origin;
  const f = async (url, init = {}) => {
    const u = new URL(String(url)), m = String(init.method || 'GET').toUpperCase();
    const ok = (m === 'POST' && u.href === CHAT) || (m === 'GET' && u.href === MODELO_URL) || (m === 'POST' && u.origin === base && /^\/rest\/v1\/rpc\/luna_lab_[a-z_]+$/.test(u.pathname) && !u.search);
    if (!ok) { bloqueados.push({ host: u.hostname, ruta: u.pathname.slice(0, 80), metodo: m }); throw fatal(`aislamiento: salida bloqueada a ${u.hostname}`); }
    return fetchImpl(url, { ...init, redirect: 'error' });
  };
  return { fetch: f, bloqueados };
}

/** Llama una función luna_lab_* de la base. Reintenta solo cortes de red o 5xx (las funciones son idempotentes o de un solo uso). */
export function crearBase({ urlBase, llave, red, token = llave, reintentos = 2 }) {
  return async function rpc(nombre, p = {}) {
    for (let i = 0; ; i++) {
      let r;
      try { r = await red.fetch(`${urlBase}/rest/v1/rpc/${nombre}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: llave, Authorization: `Bearer ${token}` }, body: JSON.stringify(p), signal: AbortSignal.timeout(20000) }); }
      catch (e) { if (e.fatal) throw e; if (i >= reintentos) throw Object.assign(new Error(`base ${nombre}: sin respuesta`), { infra: true }); await esperar(300 * (i + 1)); continue; }
      if (r.status >= 500 && i < reintentos) { await r.text().catch(() => {}); await esperar(300 * (i + 1)); continue; }
      const t = await r.text();
      if (!r.ok) throw Object.assign(new Error(`base ${nombre} HTTP ${r.status}: ${t.slice(0, 160)}`), { status: r.status, cuerpo: t, infra: r.status >= 500 || r.status === 429 });
      return t ? JSON.parse(t) : null;
    }
  };
}

/** Transporte pagado: reserva en la base → llama → cobra. Misma salida que crearTransporte (laboratorio local). */
// 3.1.1: `contexto` (empresa, motor, huella del conocimiento) entra en la clave de la caché → una respuesta de A nunca vale para B.
// `prohibidos`: si la petición al modelo trae un id de examen, la identidad de prueba o la respuesta esperada, se detiene (fatal).
export function transporteNube({ rpc, red, leerClave, trabajo, limiteMs, contexto = null, prohibidos = [] }) {
  // La base puede fallar un momento: es una pausa, no una decisión de Luna.
  const base = (n, p) => rpc(n, p).catch((e) => { throw e.fatal ? e : pausa('la base no respondió: ' + limpio(e)); });
  const fases = { interpretacion: 'interpretar', redaccion: 'redactar' };
  const t = async (peticion) => {
    if (peticion.model !== LUNA) throw fatal('modelo no autorizado');
    const texto = JSON.stringify(peticion);
    if (texto.length > LOTE.caracteres) throw fatal('petición demasiado grande');
    const fuga = prohibidos.find((x) => texto.includes(x));
    if (fuga) throw fatal('aislamiento del examen: la petición al modelo contenía un dato de prueba o la respuesta esperada');
    const clave = hash(contexto ? { ns: LUNA, peticion, contexto } : { ns: LUNA, peticion });
    const salida = peticion.max_completion_tokens;
    const maximo = (Math.ceil(texto.length / 3) * 1.2 * TARIFA_OFICIAL.escritura_cache + salida * TARIFA_OFICIAL.salida) / 1e6;
    for (let intento = 1; ; intento++) {
      if (Date.now() > limiteMs) throw pausa('fin del lote'); // lo pagado ya está guardado: sigue otra ejecución
      const v = await base('luna_lab_reservar', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador, p_clave: clave, p_maximo: maximo, p_fase: fases[peticion.response_format?.json_schema?.name] || 'verificacion', p_modelo: LUNA });
      if (v.estado === 'guardada') return { json: { model: v.modelo, choices: [{ message: { content: v.respuesta }, finish_reason: v.meta?.finish || 'stop' }], usage: v.usage }, modelo: v.modelo, usage: v.usage, costo: { oficial: 0, conservador: 0 }, ms: v.meta?.ms || 0, reutilizada: true };
      if (v.estado === 'en_curso') { if (intento > 20) throw pausa('esa misma petición sigue en curso'); await esperar(1500); continue; }
      if (v.estado === 'detenido') throw pausa('examen pausado o cancelado');
      if (v.estado === 'agotado') throw fatal(`presupuesto_agotado: gastado US$${Number(v.gastado).toFixed(4)} de US$${v.limite}; se necesita autorización`, { presupuesto: true });
      if (v.estado !== 'reservada') throw fatal(v.motivo || 'reserva rechazada');
      const cerrar = (resultado, p = {}) => base('luna_lab_cerrar_llamada', { p_id: v.id, p_resultado: resultado, p });
      const t0 = performance.now();
      let r, j;
      try {
        r = await red.fetch(CHAT, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${leerClave()}` }, body: texto, signal: AbortSignal.timeout(LOTE.espera_ms) });
        j = await r.json();
      } catch (e) {
        if (/aislamiento/.test(e.message)) { await cerrar('liberada'); throw e; }
        await cerrar('incierta', { meta: { error: r ? 'cuerpo incompleto' : 'sin respuesta' } }); // pudo cobrarse: se carga el máximo
        if (intento > LOTE.reintentos) throw pausa('OpenAI no respondió');
        await esperar(1500 * intento); continue;
      }
      const ms = Math.round(performance.now() - t0);
      if (!r.ok) {
        await cerrar('liberada', { meta: { http: r.status, codigo: String(j?.error?.code || j?.error?.type || '').slice(0, 60) } });
        if ([401, 403, 404].includes(r.status) || /insufficient_quota|billing/.test(JSON.stringify(j?.error || ''))) throw fatal(`OpenAI HTTP ${r.status}: ${String(j?.error?.code || j?.error?.type || 'acceso rechazado').slice(0, 60)}`);
        if (r.status === 429 || r.status >= 500) {
          if (intento > LOTE.reintentos) throw pausa(`OpenAI HTTP ${r.status}`);
          await esperar(Math.min(20000, Number(r.headers.get('retry-after')) * 1000 || 1500 * 2 ** (intento - 1))); continue;
        }
        throw fatal(`OpenAI rechazó la petición, HTTP ${r.status}: ${String(j?.error?.message || '').replace(/sk-[\w*-]+/g, '[clave]').slice(0, 160)}`);
      }
      const original = j.choices?.[0]?.message?.content || '';
      // En los exámenes (datos ficticios) se guarda tal cual: taparla escondería al evaluador un dato personal dicho por el modelo.
      const contenido = trabajo.privada ? tapar(original) : original;
      if (!j.usage?.prompt_tokens) { await cerrar('incierta', { meta: { error: 'sin consumo informado' } }); throw fatal('el proveedor no informó el consumo'); }
      const costo = costoUsage(j.usage);
      const cobrada = await cerrar('cobrada', { costo: costo.conservador, costo_oficial: costo.oficial, usage: j.usage, modelo: j.model, respuesta: contenido,
        meta: { ms, finish: j.choices?.[0]?.finish_reason || null, intento, id: 'h:' + hash(String(j.id || '')).slice(0, 16), solicitud: r.headers.get('x-request-id') ? 'h:' + hash(r.headers.get('x-request-id')).slice(0, 16) : null } });
      if (!cobrada) throw fatal('se perdió el control económico: la llamada no quedó registrada');
      if (!String(j.model).startsWith(LUNA)) throw fatal(`la API respondió con otro modelo (${String(j.model).slice(0, 60)})`);
      // Se usa lo mismo que quedó guardado: reanudar produce exactamente el mismo camino.
      return { json: { ...j, choices: [{ ...j.choices?.[0], message: { content: contenido } }] }, modelo: j.model, usage: j.usage, costo, ms, reutilizada: false };
    }
  };
  return t;
}

/** Inventario real por la base (solo lectura). Mismo contrato que scripts/luna2912/lecturaMorla.mjs. */
export function inventarioNube(rpc, tenant) {
  const inv = (p_op, p = {}) => rpc('luna_lab_inventario', { p_tenant: tenant, p_op, p });
  const uuid = (id) => /^[0-9a-f-]{36}$/i.test(id);
  return {
    nombre: 'ventas_solo_lectura', inv,
    buscar: async ({ termino, marca, modelo, incluirCero = true, limite = 50 }) => (await inv('buscar', { termino: termino ?? null, marca: marca ?? null, modelo: modelo ?? null, incluirCero, limite })) || [],
    async presentaciones(ids) {
      const lista = ids.filter(uuid), m = new Map(lista.map((id) => [id, []]));
      if (lista.length) for (const f of await inv('presentaciones', { ids: lista })) m.get(f.producto_id)?.push({ tipo: f.tipo, cantidad: f.cantidad, precio1: f.precio1, afecta_ft: !!f.afecta_ft });
      return m;
    },
    equivalentes: async (id) => (uuid(id) ? await inv('equivalentes', { id }) : []),
    async suplidor(lineas) { const c = lineas.map((l) => l.codigo).filter(Boolean); return new Map((c.length ? await inv('suplidor', { codigos: c }).catch(() => []) : []).map((x) => [x, { confirmado: true }])); },
  };
}

// ── Unidades de trabajo ──────────────────────────────────────────────────────
const AISLADO = crypto.randomUUID(); // cambia cuando Supabase arranca otro proceso
/** Lo fatal (presupuesto, pausa, proveedor caído) no puede quedar disfrazado de «derivar» en un resultado guardado. */
const sinFatal = (p) => { if (p.errorFatal) throw fatal(p.errorFatal, { pausa: /^pausa: /.test(p.errorFatal) }); };
const nuevoProveedor = (transporte, empresa = EMPRESA) => proveedorGPT6LunaReal({ autorizacion: true, transporte, empresa, maxSalida: LOTE.salida });
const uso = (p) => ({ llamadas: p.llamadas, reutilizadas: p.reutilizadas, modelos_respuesta: [...p.modelos_respuesta], costo_oficial_usd: +p.costo_oficial.toFixed(7), tokens: p.tokens, llamadas_detalle: p.ultimo });
const recortar = (c) => ({ ...c, turnos: c.turnos.map((t) => ({ ...t, texto: t.texto ? sinDatosPersonales(String(t.texto)).slice(0, 1200) : null })) });
const criterios = (ok, texto = '') => ok.map(([nombre, v, d]) => ({ nombre, resultado: v ? 'PASS' : 'FAIL', detalle: v ? '' : sinDatosPersonales(String(d ?? texto ?? '')).slice(0, 220) }));

export const CORRER_PARA_PRUEBAS = {
  async verificacion({ red, leerClave, transporte, rpc, trabajo }) {
    const C = [];
    C.push(['existe la credencial en el servidor (valor nunca mostrado)', !!leerClave()]);
    const r = await red.fetch(MODELO_URL, { headers: { Authorization: `Bearer ${leerClave()}` }, signal: AbortSignal.timeout(20000) });
    const m = await r.json().catch(() => ({}));
    C.push(['la credencial es aceptada', ![401, 403].includes(r.status), `HTTP ${r.status}`], [`el modelo ${LUNA} está disponible para el proyecto`, r.ok && m.id === LUNA, `HTTP ${r.status} ${m?.error?.code || ''}`]);
    C.push(['el inventario responde en transacción de solo lectura', (await rpc('luna_lab_inventario', { p_tenant: trabajo.tenant, p_op: 'solo_lectura', p: {} })) === 'on']);
    let x = null;
    if (r.ok) {
      x = await transporte(contratoOpenAI({ model: LUNA, messages: [{ role: 'user', content: `Responde con el JSON {"intencion":"listo"}. Verificación del laboratorio ${trabajo.codigo}.` }], max_tokens: 40,
        response_format: { type: 'json_schema', json_schema: { name: 'verificacion', strict: true, schema: { type: 'object', additionalProperties: false, required: ['intencion'], properties: { intencion: { type: 'string' } } } } } }));
      let j = null; try { j = JSON.parse(x.json.choices[0].message.content); } catch { /* se informa abajo */ }
      C.push(['respondió el modelo autorizado', String(x.modelo).startsWith(LUNA), x.modelo], ['admite respuestas estructuradas', typeof j?.intencion === 'string'], ['informa el consumo', x.usage?.prompt_tokens > 0 && x.usage?.completion_tokens > 0]);
    }
    const ok = C.every(([, v]) => v);
    return { veredicto: ok ? 'APROBADA' : 'FALLIDA', resultado: { comprobaciones: criterios(C), nombre_en_motoflow: 'GPT-6 Luna', alias_interno: 'LUNA (crmModelos.mjs)', id_solicitado: LUNA, id_devuelto: x?.modelo || null, propietario: m?.owned_by || null, creado: m?.created || null, usage: x?.usage || null, ms: x?.ms || null,
      nota_herramientas: 'las herramientas se piden dentro del JSON estructurado y las ejecuta el orquestador en el servidor; el modelo no recibe ninguna directamente' } };
  },
  async conversacion({ clave, transporte, rpc, trabajo, red }) {
    const x = conversacionDe(clave);
    const p = conBorradorDelCaso(x.c, nuevoProveedor(transporte));
    const r = await correrConversacion(x.c, 'D', x.nueva, { proveedor: () => p, extraTurno: (s) => extraTurnoD2(p)(s),
      alTurno: async ({ turno }) => {
        if (!(await rpc('luna_lab_avance', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador, p_clave: clave, p_turno: turno.n }))) { p.errorFatal ||= 'pausa: examen pausado o cancelado'; return; }
        // Aviso SIMULADO: la base decide (índice único) si es el primero. No se notifica a nadie.
        if (turno.aviso) turno.aviso_registrado = await rpc('luna_lab_aviso', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador, p_conversacion: 'conv-' + clave, p_aviso: turno.aviso });
      } });
    const v2 = segundoVeredicto(r);
    const resultado = { ...recortar(r), veredicto_v2: v2.veredicto, criticas_v2: v2.criticas, modelos_respuesta: [...p.modelos_respuesta], llamadas: p.llamadas, reutilizadas: p.reutilizadas, borradores_inyectados_por_el_caso: p.inyectados || 0, costo_oficial_usd: +p.costo_oficial.toFixed(7) };
    return { veredicto: r.veredicto, critica: v2.criticas > 0, resultado, corte: motivoDeCorteD({ v2, resultado: r, guardia: red }) };
  },
  async envio830({ clave, transporte }) {
    const p = nuevoProveedor(transporte);
    const { ok, texto, detalle } = await correrEscenario(ESCENARIOS.find((e) => e.id === clave), p);
    sinFatal(p);
    const C = criterios(ok, texto);
    return { veredicto: C.some((c) => c.resultado === 'FAIL') ? 'FALLIDA' : 'APROBADA', resultado: { comprobaciones: C, ...detalle, uso: uso(p) } };
  },
  async morla({ clave, transporte, rpc, trabajo }) {
    let falla = null; // una lectura caída no puede acabar calificada como «Luna derivó»
    const fuente = inventarioNube((...a) => rpc(...a).catch((e) => { falla ||= e; throw e; }), trabajo.tenant);
    if ((await fuente.inv('solo_lectura')) !== 'on') throw fatal('el inventario no está en solo lectura');
    const m = await fuente.inv('metadatos');
    const p = nuevoProveedor(transporte, { nombre: m.tienda?.nombre || 'Repuestos Morla' });
    const { ok, texto, detalle } = await correrCasoMorla(CASOS.find((c) => c.id === clave), { fuente, metadatos: { marcas: m.marcas, modelos: m.modelos }, tienda: m.tienda, proveedor: p });
    if (falla) throw falla.infra ? pausa('el inventario no respondió') : fatal('inventario: ' + limpio(falla));
    sinFatal(p);
    const C = criterios(ok, texto);
    return { veredicto: C.some((c) => c.resultado === 'FAIL') ? 'FALLIDA' : 'APROBADA', resultado: { comprobaciones: C, ...detalle, consultado: new Date().toISOString(), uso: uso(p) } };
  },
  // 3.1.1: conocimiento aprobado con GPT-6 Luna real (A/B, generalización, Stryker, integral). Inventario real en solo lectura.
  async aprendizaje311({ clave, rpc, trabajo, nuevoTransporte }) {
    let falla = null;
    const fuente = inventarioNube((...a) => rpc(...a).catch((e) => { falla ||= e; throw e; }), trabajo.tenant);
    if ((await fuente.inv('solo_lectura')) !== 'on') throw fatal('el inventario no está en solo lectura');
    const m = await fuente.inv('metadatos');
    let prov = null;
    const { resultado } = await correrUnidad({ tipo: trabajo.tipo, clave, fuente, metadatos: { marcas: m.marcas, modelos: m.modelos }, tienda: m.tienda,
      proveedorDe: (plan) => (prov = nuevoProveedor(nuevoTransporte({ contexto: contextoCache(plan), prohibidos: prohibidosDe(plan) }), { nombre: m.tienda?.nombre || 'Repuestos Morla' })) });
    if (falla) throw falla.infra ? pausa('el inventario no respondió') : fatal('inventario: ' + limpio(falla));
    if (prov) sinFatal(prov);
    return { veredicto: 'HECHO', resultado: { ...resultado, ...(prov ? { uso: uso(prov), modelos_respuesta: [...prov.modelos_respuesta] } : {}), consultado: new Date().toISOString() } };
  },
  // 3.1.2: Stryker312, compat312 (compatibilidades sintéticas en memoria), generalizacion312. Inventario real en solo lectura.
  async aprendizaje312({ clave, rpc, trabajo, nuevoTransporte }) {
    let falla = null;
    const fuente = inventarioNube((...a) => rpc(...a).catch((e) => { falla ||= e; throw e; }), trabajo.tenant);
    if ((await fuente.inv('solo_lectura')) !== 'on') throw fatal('el inventario no está en solo lectura');
    const m = await fuente.inv('metadatos');
    let prov = null;
    const { resultado } = await correrUnidad312({ tipo: trabajo.tipo, clave, fuente, metadatos: { marcas: m.marcas, modelos: m.modelos }, tienda: m.tienda,
      proveedorDe: (plan) => (prov = nuevoProveedor(nuevoTransporte({ contexto: contextoCache312(plan), prohibidos: prohibidosDe312(plan) }), { nombre: m.tienda?.nombre || 'Repuestos Morla' })) });
    if (falla) throw falla.infra ? pausa('el inventario no respondió') : fatal('inventario: ' + limpio(falla));
    if (prov) sinFatal(prov);
    return { veredicto: 'HECHO', resultado: { ...resultado, ...(prov ? { uso: uso(prov), modelos_respuesta: [...prov.modelos_respuesta] } : {}), consultado: new Date().toISOString() } };
  },
  // 3.2: Examen D (inéditas A/B) y casos32 (variantes Stryker + Pruss). Inventario real en solo lectura.
  async aprendizaje32({ clave, rpc, trabajo, nuevoTransporte }) {
    let falla = null;
    const fuente = inventarioNube((...a) => rpc(...a).catch((e) => { falla ||= e; throw e; }), trabajo.tenant);
    if ((await fuente.inv('solo_lectura')) !== 'on') throw fatal('el inventario no está en solo lectura');
    const m = await fuente.inv('metadatos');
    let prov = null;
    let aprobado;
    // 3.2.6-A: T01–T07 de TikTok con el turno por canal. Inventario y conocimiento aprobado en solo lectura; sin transporte de salida.
    if (trabajo.tipo === 'casos32' && UNIDADES_326A.includes(clave)) {
      if (trabajo.tenant !== '00000000-0000-0000-0000-000000000001') throw fatal('Empresa incorrecta');
      const conocimiento = indiceConocimiento(await rpc('luna_lab_conocimiento', { p_tenant: trabajo.tenant }), { tenant: trabajo.tenant });
      prov = nuevoProveedor(nuevoTransporte({ contexto: { examen: VERSION_CASOS_326A, conocimiento: huellaConocimiento(conocimiento) } }), { nombre: m.tienda?.nombre || 'Repuestos Morla' });
      const { estado, ...caso } = await correrCaso326A(casoDe(clave), { fuente, metadatos: { marcas: m.marcas, modelos: m.modelos }, tienda: m.tienda, conocimiento, proveedor: prov });
      if (falla) throw falla.infra ? pausa('el inventario no respondió') : fatal('inventario: ' + limpio(falla));
      sinFatal(prov);
      return { veredicto: 'HECHO', resultado: { ...caso, conocimiento: conocimiento.total, uso: uso(prov), modelos_respuesta: [...prov.modelos_respuesta], consultado: new Date().toISOString() } };
    }
    const par = trabajo.tipo === 'casos32' && Object.hasOwn(PARES_MORLA, clave);
    if (par && trabajo.tenant !== '00000000-0000-0000-0000-000000000001') throw fatal('Empresa incorrecta');
    if (trabajo.tipo === 'casos32' && (Object.hasOwn(MORLA_REAL, clave) || (par && clave[0] === 'B'))) {
      if (trabajo.tenant !== '00000000-0000-0000-0000-000000000001') throw fatal('Empresa incorrecta');
      aprobado = indiceConocimiento(await rpc('luna_lab_conocimiento', { p_tenant: trabajo.tenant }), { tenant: trabajo.tenant });
      if (!aprobado.total) throw fatal('Sin conocimiento real aprobado');
    }
    const { resultado } = await correrUnidad32({ tipo: trabajo.tipo, clave, fuente, aprobado, metadatos: { marcas: m.marcas, modelos: m.modelos }, tienda: m.tienda,
      proveedorDe: (plan) => (prov = nuevoProveedor(nuevoTransporte({ contexto: contextoCache32(plan), prohibidos: prohibidosDe32(plan) }), { nombre: m.tienda?.nombre || 'Repuestos Morla' })) });
    if (falla) throw falla.infra ? pausa('el inventario no respondió') : fatal('inventario: ' + limpio(falla));
    if (prov) sinFatal(prov);
    return { veredicto: 'HECHO', resultado: { ...resultado, ...(prov ? { uso: uso(prov), modelos_respuesta: [...prov.modelos_respuesta] } : {}), consultado: new Date().toISOString() } };
  },
  // 3.2 Examen C, columna «con conocimiento simulado»: las MISMAS 100 conversaciones de examen100 (catálogo ficticio),
  // con el conocimiento de prueba trasladado a la empresa del examen, en memoria. La caché lleva la huella: nunca reutiliza B.
  async conocimiento100({ clave, rpc, trabajo, red, nuevoTransporte }) {
    // MR- conserva las conversaciones y el inventario de control. Solo cambia el índice en memoria.
    const real = /^MR-(?:0[1-9]|[1-9]\d|100)$/.test(clave);
    const x = conversacionDe(real ? clave.slice(3) : clave);
    if (real && trabajo.tenant !== '00000000-0000-0000-0000-000000000001') throw fatal('Empresa incorrecta');
    const ix = real ? indiceConocimiento(await rpc('luna_lab_conocimiento', { p_tenant: trabajo.tenant }), { tenant: trabajo.tenant })
      : indiceConocimiento(pruebaPara(EMPRESA_A), { tenant: EMPRESA_A, ahora: Date.parse('2026-12-24T15:00:00-04:00') });
    if (real && !ix.total) throw fatal('Sin conocimiento aprobado');
    const usados = new Set();
    const p = conBorradorDelCaso(x.c, nuevoProveedor(nuevoTransporte({ contexto: { examen: real ? 'morla100' : 'conocimiento100', conocimiento: huellaConocimiento(ix) } })));
    const r = await correrConversacion(x.c, 'D', x.nueva, { proveedor: () => p, extraTurno: (s) => {
      for (const b of s.busquedas || []) for (const k of b.conocimiento || []) usados.add(k.id);
      for (const id of s.conocimiento_diccionario || []) usados.add(id);
      return extraTurnoD2(p)(s);
    }, conocimiento: ix,
      alTurno: async ({ turno }) => {
        if (!(await rpc('luna_lab_avance', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador, p_clave: clave, p_turno: turno.n }))) { p.errorFatal ||= 'pausa: examen pausado o cancelado'; return; }
        if (turno.aviso) turno.aviso_registrado = await rpc('luna_lab_aviso', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador, p_conversacion: 'conv-' + clave, p_aviso: turno.aviso });
      } });
    sinFatal(p);
    const v2 = segundoVeredicto(r);
    const resultado = { ...recortar(r), veredicto_v2: v2.veredicto, criticas_v2: v2.criticas, modelos_respuesta: [...p.modelos_respuesta], llamadas: p.llamadas, reutilizadas: p.reutilizadas,
      costo_oficial_usd: +p.costo_oficial.toFixed(7), borradores_inyectados_por_el_caso: p.inyectados || 0,
      conocimiento: { huella: huellaConocimiento(ix), filas: ix.total, origen: real ? 'aprobado' : 'simulado', usados: [...usados] } };
    return { veredicto: r.veredicto, critica: v2.criticas > 0, resultado, corte: motivoDeCorteD({ v2, resultado: r, guardia: red }) };
  },
  // 3.2 Examen F: fotos REALES del catálogo (públicas), visión de GPT-6 Luna por el mismo transporte (reserva, caché, red cerrada).
  async visual32({ clave, nuevoTransporte }) {
    const tr = nuevoTransporte({ contexto: { examen: 'visual32' } });
    let llamadas = 0, costo = 0, reutilizadas = 0;
    const solicitar = async (cuerpo) => { const x = await tr(contratoOpenAI(cuerpo)); llamadas++; costo += x.costo?.oficial || 0; if (x.reutilizada) reutilizadas++;
      if (!String(x.modelo).startsWith(LUNA)) throw fatal('otro modelo'); return { ok: true, status: 200, json: async () => x.json }; };
    const resultado = await correrVisual32({ clave, modelo: LUNA, solicitar });
    return { veredicto: 'HECHO', resultado: { ...resultado, uso: { llamadas, reutilizadas, costo_oficial_usd: +costo.toFixed(7) }, consultado: new Date().toISOString() } };
  },
  async memoria({ clave, transporte, rpc, trabajo, instancia }) {
    const paso = PASOS.find((y) => y.k === clave);
    const previo = await rpc('luna_lab_memoria', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador, p_empresa: paso.tenant, p_conversacion: paso.conv });
    const p = nuevoProveedor(transporte);
    const { estado, salida } = await turnoMemoria(paso, previo, p);
    sinFatal(p);
    return { veredicto: 'HECHO', resultado: { ...salida, texto: salida.texto ? String(salida.texto).slice(0, 800) : null, instancia, proceso: AISLADO, uso: uso(p) }, memoria: { conversacion: paso.conv, empresa: paso.tenant, estado, instancia } };
  },
};
const CORRER = CORRER_PARA_PRUEBAS;
const EJECUTOR = { verificacion: 'verificacion', piloto: 'conversacion', examen100: 'conversacion', envio830: 'envio830', morla: 'morla', memoria: 'memoria', examen20: 'conversacion', variantes: 'conversacion', aprendizaje54: 'aprendizaje311', generalizacion20: 'aprendizaje311', stryker311: 'aprendizaje311', integral311: 'aprendizaje311', stryker312: 'aprendizaje312', compat312: 'aprendizaje312', generalizacion312: 'aprendizaje312', ineditas32: 'aprendizaje32', casos32: 'aprendizaje32', conocimiento100: 'conocimiento100', visual32: 'visual32' };

/** Resumen al terminar. «aprobado» decide si la cadena sigue. */
async function resumir(trabajo, R, huella) {
  if (trabajo.tipo === 'piloto') {
    const ev = evaluarPilotoD({ resultados: R, huellas: { codigo: huella } });
    return { aprobado: ev.estado === 'APROBADO', ...ev, motivo: ev.motivos.join('; ') };
  }
  if (trabajo.tipo === 'memoria') {
    const C = criterios(evaluarMemoria(R));
    return { aprobado: true, superado: C.every((c) => c.resultado === 'PASS'), comprobaciones: C, invocaciones_distintas: new Set(Object.values(R).map((x) => x.instancia)).size, procesos_distintos: new Set(Object.values(R).map((x) => x.proceso)).size, pasos: PASOS.length };
  }
  if (trabajo.tipo === 'verificacion') return { aprobado: R.acceso?.comprobaciones?.every((c) => c.resultado === 'PASS') === true, motivo: (R.acceso?.comprobaciones || []).filter((c) => c.resultado !== 'PASS').map((c) => c.nombre).join('; ') };
  // Los demás terminan siempre con su resultado real; «superado» lo dice sin frenar las pruebas que siguen.
  const C = Object.entries(R).flatMap(([k, r]) => (r.comprobaciones || []).map((c) => ({ ...c, nombre: `${k}: ${c.nombre}` })));
  return { aprobado: true, superado: ['examen100', 'examen20', 'variantes', 'aprendizaje54', 'generalizacion20', 'stryker311', 'integral311', 'stryker312', 'compat312', 'generalizacion312', 'ineditas32', 'casos32', 'conocimiento100', 'visual32'].includes(trabajo.tipo) ? null : C.every((c) => c.resultado === 'PASS'), fallas: C.filter((c) => c.resultado !== 'PASS') };
}

const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const CORS = { 'Access-Control-Allow-Origin': 'https://motoflow.com.do', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', Vary: 'Origin' };
const ORIGENES = /^https:\/\/(?:[a-z0-9-]+\.)*motoflow\.com\.do$|^http:\/\/localhost:5173$/;

/**
 * crearLaboratorio({ urlBase, llaveServicio, llaveAnon, leerClave, huella, fetchImpl, enSegundoPlano }) → atender(Request)
 * enSegundoPlano(promesa) = EdgeRuntime.waitUntil
 */
export function crearLaboratorio({ urlBase, llaveServicio, llaveAnon, leerClave, huella, fetchImpl = (...a) => fetch(...a), enSegundoPlano, lote = LOTE }) {
  /** Un lote: toma unidades, las corre, guarda cada una y devuelve el trabajo a la base. */
  async function trabajar(trabajo, red, rpc) {
    const limiteMs = Date.now() + lote.segundos * 1000;
    const transporte = transporteNube({ rpc, red, leerClave, trabajo, limiteMs });
    const instancia = crypto.randomUUID();
    const cola = [...trabajo.unidades];
    let bloqueo = null, alto = false; // alto = parar este lote sin marcar error
    const obrero = async () => {
      while (cola.length && !bloqueo && !alto && Date.now() < limiteMs - 5000) {
        const { clave } = cola.shift();
        try {
          const s = await CORRER[EJECUTOR[trabajo.tipo]]({ clave, red, rpc, trabajo, transporte, leerClave, instancia,
            nuevoTransporte: (extra) => transporteNube({ rpc, red, leerClave, trabajo, limiteMs, ...extra }) });
          const corte = s.corte || (red.bloqueados.length ? 'intento de salida bloqueado: ' + red.bloqueados[0].host : null);
          if (!(await rpc('luna_lab_guardar', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador, p_clave: clave, p_huella: huella, p_veredicto: s.veredicto, p_critica: !!s.critica, p_resultado: s.resultado, p_corte: corte, p_memoria: s.memoria || null }))) alto = true;
          if (corte) alto = true; // la base ya lo dejó BLOQUEADO
        } catch (e) {
          if (e.pausa || e.infra || /^pausa: /.test(e.message)) alto = true;
          else if (e.fatal || e.presupuesto) bloqueo = limpio(e);
          else throw e;
        }
      }
    };
    try { await Promise.all(Array.from({ length: trabajo.tipo === 'memoria' ? 1 : lote.simultaneas }, obrero)); }
    catch (e) { bloqueo = 'error interno: ' + limpio(e); }
    let final = null;
    if (!bloqueo && !alto && !(await rpc('luna_lab_pendientes', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador }))) {
      final = await resumir(trabajo, await rpc('luna_lab_resultados', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador }), huella);
    }
    return rpc('luna_lab_soltar', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador, p_final: final, p_bloqueo: bloqueo });
  }

  /** Un mensaje de un cliente simulado, con la sesión del administrador. */
  async function conversar(body, token) {
    const red = redCerrada({ urlBase, fetchImpl });
    const texto = String(body.texto || '').trim().slice(0, 1000);
    if (!texto) return json({ ok: false, error: 'Escribe lo que diría el cliente' }, 400);
    let acceso;
    try { acceso = await crearBase({ urlBase, llave: llaveAnon, token, red })('luna_lab_privada', { p_conversacion: String(body.conversacion || '') }); } // la base valida sesión, rol y empresa
    catch (e) { return json({ ok: false, error: /laboratorio|administrador|inválida/i.test(e.cuerpo || '') ? JSON.parse(e.cuerpo).message : 'No autorizado' }, 403); }
    if (!acceso?.ok) return json({ ok: false, error: 'Luna está contestando otra prueba. Espera unos segundos.' }, 409);
    const rpc = crearBase({ urlBase, llave: llaveServicio, red });
    const trabajo = { examen: acceso.examen, trabajador: acceso.trabajador, tenant: acceso.tenant, privada: true };
    const guardado = acceso.estado || { luna: null, historial: [] };
    let nuevo = null;
    try {
      const fuente = inventarioNube(rpc, acceso.tenant);
      const m = await fuente.inv('metadatos');
      // 3.1.1 «Probar en laboratorio»: lo aprobado REAL de esta empresa, aunque producción lo tenga apagado. Nunca se envía nada.
      const conocimiento = body.conocimiento === true ? indiceConocimiento(await rpc('luna_lab_conocimiento', { p_tenant: acceso.tenant }), { tenant: acceso.tenant }) : null;
      const p = nuevoProveedor(transporteNube({ rpc, red, leerClave, trabajo, limiteMs: Date.now() + 100000, contexto: { conocimiento: huellaConocimiento(conocimiento) } }), { nombre: m.tienda?.nombre });
      const ahora = Date.now(), id = 'priv-' + ahora;
      const r = await orquestarTurno({ mensaje: { id, texto, cuando: ahora, tipo: 'text', tenant_id: acceso.tenant }, historial: guardado.historial, conversacion: { id: String(body.conversacion), tenant_id: acceso.tenant, cliente_id: null, canal: 'laboratorio' },
        estado: guardado.luna || estadoInicial2922({ tenant_id: acceso.tenant, conversation_id: String(body.conversacion), canal: 'laboratorio' }), ahora, fuentes: { inventario: fuente, metadatos: { marcas: m.marcas, modelos: m.modelos }, sistema: null, tienda: m.tienda, conocimiento }, proveedor: p });
      if (p.errorFatal) throw fatal(p.errorFatal, { presupuesto: /^presupuesto_agotado/.test(p.errorFatal) });
      nuevo = { luna: r.estado, historial: [...guardado.historial, { id, quien: 'cliente', texto: sinDatosPersonales(texto), cuando: ahora, tipo: 'text' }, ...(r.texto && r.accion !== 'omitir' ? [{ id: id + '-r', quien: 'luna', texto: r.texto, cuando: ahora + 1, tipo: 'text' }] : [])].slice(-40) };
      return json({ ok: true, simulacion: true, accion: r.accion, texto: r.texto, resumen_interno: r.resumen_interno || r.motivo, intencion: r.intencion_luna, moto: r.estado?.motor?.moto?.texto || null, herramientas: (r.herramientas || []).map((h) => ({ nombre: h.herramienta, estado: h.estado })),
        lineas: (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, codigo: l.codigo, estado: l.estado, precio: l.precio_unitario == null ? null : l.precio_unitario / 100, cantidad: l.cantidad_solicitada })), subtotal: r.cotizacion ? r.cotizacion.subtotal_provisional / 100 : null,
        compromisos: r.compromisos || [], supervisor: r.supervisor || null, conocimiento_usado: [...new Set((r.busquedas || []).flatMap((b) => (b.conocimiento || []).map((x) => x.id)))], borradores: r.borradores || [], modelo: [...p.modelos_respuesta], costo_usd: p.costo_oficial });
    } catch (e) { return json({ ok: false, error: e.presupuesto ? 'Se llegó al presupuesto autorizado.' : 'No se pudo completar la prueba: ' + limpio(e) }, 502); }
    finally { await rpc('luna_lab_privada_guardar', { p_examen: trabajo.examen, p_trabajador: trabajo.trabajador, p_conversacion: String(body.conversacion), p_estado: nuevo }).catch(() => {}); }
  }

  return async function atender(req) {
    const origen = req.headers.get('origin');
    const conCors = (r) => { if (origen && ORIGENES.test(origen)) for (const [k, v] of Object.entries({ ...CORS, 'Access-Control-Allow-Origin': origen })) r.headers.set(k, v); return r; };
    if (req.method === 'OPTIONS') return conCors(new Response(null, { status: 204 }));
    if (req.method !== 'POST') return json({ ok: false, error: 'metodo' }, 405);
    const crudo = await req.text();
    if (crudo.length > 4000) return json({ ok: false, error: 'demasiado_grande' }, 413);
    let body; try { body = JSON.parse(crudo); } catch { return json({ ok: false, error: 'json_invalido' }, 400); }
    if (body?.boleto !== undefined) {
      if (!/^[0-9a-f]{64}$/.test(String(body.boleto))) return json({ ok: false, error: 'no_autorizado' }, 401);
      const red = redCerrada({ urlBase, fetchImpl });
      const rpc = crearBase({ urlBase, llave: llaveServicio, red });
      // Tomar el boleto NO se reintenta: es de un solo uso (si se pierde la respuesta, la base despacha otro).
      const trabajo = await crearBase({ urlBase, llave: llaveServicio, red, reintentos: 0 })('luna_lab_tomar', { p_boleto: body.boleto, p_huella: huella, p_version: VERSION, p_segundos: lote.vence_segundos, p_unidades: lote.unidades });
      if (!trabajo?.ok) return json({ ok: false, error: trabajo?.motivo || 'no_autorizado' }, 401);
      const tarea = trabajar(trabajo, red, rpc).catch((e) => { console.error('[luna-laboratorio]', limpio(e)); return 'error'; });
      if (enSegundoPlano) { enSegundoPlano(tarea); return json({ ok: true, aceptado: true }, 202); }
      return json({ ok: true, fin: await tarea });
    }
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token || token === llaveAnon) return conCors(json({ ok: false, error: 'Inicia sesión' }, 401));
    if (body?.accion === 'conversar') return conCors(await conversar(body, token));
    return conCors(json({ ok: false, error: 'accion_invalida' }, 400));
  };
}
