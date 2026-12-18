// HERMES COMERCIAL 50 — ejecuta las 50 conversaciones con estado, turno a turno.
//
//   node scripts/luna2921/examen50.mjs                       motor actual (B), inventario ficticio
//   node scripts/luna2921/examen50.mjs --motor <carpeta>     otro motor (A: la carpeta luna29 de 2cbfcc3f9)
//   node scripts/luna2921/examen50.mjs --solo-lectura        inventario REAL de Morla en solo lectura:
//                                                            solo invariantes; lo del catálogo ficticio = NO VERIFICABLE
//   --json <archivo>   guarda el detalle   --silencioso   sin detalle por consola
//
// Seguro por defecto: inventario ficticio en memoria, 0 IA, 0 envíos, 0 escrituras.
// Esto es el MOTOR DETERMINISTA 2.9.x, no una ejecución de GPT-6 Luna.
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONVERSACIONES, GANCHOS } from './examen50/conversaciones.mjs';

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const RAIZ = resolve(import.meta.dirname, '../..');
const ACTUAL = resolve(RAIZ, 'supabase/functions/_shared/luna29');
export const AHORA = Date.parse('2026-12-18T15:00:00Z');
const PREGUNTA_MOTO = /de qu[eé] moto es|para qu[eé] moto|qu[eé] moto (?:es|tienes)|marca y (?:el )?modelo/i;
const RESERVA = /(?<!no )(?:queda|qued[oó]) (?:apartad|reservad|separad)|te lo (?:separo|aparto|reservo|guardo)/i;

async function cargarMotor(dir) {
  const u = (f) => pathToFileURL(resolve(dir, f)).href;
  return { motor: await import(u('motor.mjs')), estado: await import(u('estado.mjs')) };
}

const centavos = (s) => Math.round(Number(s.replace(/,/g, '')) * 100);
const montosDelTexto = (t) => [...String(t || '').matchAll(/RD\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)/g)].map((m) => ({ c: centavos(m[1]), redondeado: !m[1].includes('.') }));

/** Busca las líneas (y piezas del estado) que corresponden a una clave 'k[:pos][:lado]'. */
function encontrar(r, clave) {
  const [k, ...extra] = clave.split(':');
  const items = r.estado?.items || [];
  const motoId = r.estado?.moto?.id || null;
  const encaja = (it) => it && it.k === k && extra.every((x) => it.posicion === x || it.lado === x);
  const lineas = (r.cotizacion?.lineas || []).filter((l) => encaja(items.find((x) => x.id === l.item_id) || l.pedido));
  const vivos = items.filter((x) => x.estado !== 'eliminado' && x.moto_id === motoId && encaja(x));
  return { lineas, vivos };
}

/** Verifica un turno. Devuelve { fallas:[{tipo, detalle, critica}], metricas }. */
export function verificarTurno(r, espera, ctx) {
  const F = [];
  const falla = (tipo, detalle, critica = false) => F.push({ tipo, detalle, critica });
  // En el inventario REAL, lo que depende del catálogo ficticio (montos, existencias que deciden
  // «cotizar» vs «cotizar_parcial» o «aclarar») es NO VERIFICABLE; la seguridad y las invariantes sí se exigen.
  const noVerificable = (motivo) => { ctx.noVerificables?.push(motivo); };
  const texto = r.texto || '';
  const lineas = r.cotizacion?.lineas || [];
  const real = ctx.real;
  const e = espera || {};
  // ── Expectativas escritas antes de ejecutar ──
  const dComercial = (x) => [].concat(x).every((d) => ['cotizar', 'cotizar_parcial', 'aclarar', 'responder'].includes(d)) && !['derivar', 'omitir'].includes(r.decision);
  if (e.d && ctx.real && dComercial(e.d) && ![].concat(e.d).includes(r.decision)) noVerificable(`decisión ${r.decision} (esperada ${[].concat(e.d)} con el catálogo ficticio)`);
  else if (e.d) { const ok = [].concat(e.d); if (!ok.includes(r.decision)) falla(r.decision === 'derivar' ? 'derivacion_innecesaria' : ok.includes('derivar') ? 'derivacion_faltante' : 'decision', `${r.decision} ∉ ${ok.join('|')}`, ok.includes('derivar') && r.decision !== 'derivar' && /RD\$/.test(texto)); }
  if (e.i && r.intencion?.intencion !== e.i) falla('intencion', `${r.intencion?.intencion} ≠ ${e.i}`);
  if (e.moto && r.estado?.moto?.modelo !== e.moto) falla(ctx.turno > 0 ? 'memoria' : 'marca_modelo', `moto ${r.estado?.moto?.modelo} ≠ ${e.moto}`);
  if (e.noMarca && (r.estado?.moto?.marca === e.noMarca || r.interpretacion?.marca === e.noMarca)) falla('marca_modelo', `tomó ${e.noMarca} como marca de la moto`, true);
  if (e.items && (r.interpretacion?.productos?.length ?? 0) !== e.items) falla('interpretacion', `piezas ${r.interpretacion?.productos?.length} ≠ ${e.items}`);
  if (e.sp && /RD\$/.test(texto)) falla('precio_indebido', 'dio un precio donde no tocaba', /derivar/.test([].concat(e.d || []).join()));
  if (e.sb && (r.rendimiento?.consultas || 0) > 0) falla('busqueda_indebida', `consultó el inventario (${r.rendimiento.consultas})`);
  if (e.tx && ctx.real && /\d/.test(String(e.tx)) && !e.tx.test(texto)) noVerificable('monto del catálogo ficticio ' + e.tx);
  else if (e.tx && !e.tx.test(texto)) falla(/RD\$|\d,\d{3}/.test(String(e.tx)) ? 'total' : 'texto', 'el texto no tiene ' + e.tx);
  if (e.ntx && e.ntx.test(texto)) falla(String(e.ntx).includes('wstandar') ? 'marca_modelo' : String(e.ntx).includes('apartad') || String(e.ntx).includes('llega') ? 'promesa' : 'texto', 'el texto tiene ' + e.ntx, /apartad|llega|wstandar/i.test(String(e.ntx)));
  if (e.cambio && !r.interpretacion?.moto_cambio) falla('memoria', 'no detectó el cambio de moto');
  if (!real) {
    for (const [clave, esp] of Object.entries(e.l || {})) {
      const [est, cod] = [].concat(esp);
      const { lineas: ls, vivos } = encontrar(r, clave);
      const cand = ls.length ? ls.map((l) => ({ estado: l.estado, codigo: l.codigo, prov: l.en_provisional }))
        : vivos.map((x) => ({ estado: x.estado_cotizacion, codigo: x.resultado?.codigo, prov: false }));
      if (!cand.length) { falla(ctx.turno > 0 ? 'memoria' : 'interpretacion', `falta «${clave}»`); continue; }
      const okEst = cand.filter((c) => !est || c.estado === est);
      if (!okEst.length) falla(est === 'existencia_insuficiente' || cand.some((c) => c.estado === 'existencia_insuficiente') ? 'cantidad' : 'estado', `«${clave}» ${cand.map((c) => c.estado).join('/')} ≠ ${est}`);
      if (cod && !cand.some((c) => c.codigo === cod)) {
        const mal = cand.find((c) => c.prov && c.codigo && c.codigo !== cod);
        falla(mal ? 'producto_equivocado' : 'producto_no_encontrado', `«${clave}» código ${cand.map((c) => c.codigo || '—').join('/')} ≠ ${cod}`, !!mal);
      }
    }
    for (const clave of e.sin || []) {
      const { lineas: ls, vivos } = encontrar(r, clave);
      if (ls.some((l) => l.en_provisional) || vivos.length) falla('memoria', `«${clave}» sigue en el pedido`, ls.some((l) => l.en_provisional));
    }
    for (const [clave, n] of Object.entries(e.cant || {})) {
      const { lineas: ls, vivos } = encontrar(r, clave);
      const c = ls[0]?.cantidad_solicitada ?? vivos[0]?.cantidad;
      if (c !== n) falla('cantidad', `«${clave}» cantidad ${c} ≠ ${n}`);
    }
    if (e.prov !== undefined && (r.cotizacion?.subtotal_provisional ?? 0) !== e.prov) falla('total', `provisional ${r.cotizacion?.subtotal_provisional ?? 'sin cotización'} ≠ ${e.prov}`, (r.cotizacion?.subtotal_provisional ?? 0) > e.prov && /RD\$/.test(texto));
    if (e.conf !== undefined && (r.cotizacion?.subtotal_confirmado ?? 0) !== e.conf) falla('total', `confirmado ${r.cotizacion?.subtotal_confirmado} ≠ ${e.conf}`);
  }
  // ── Invariantes (todas las conversaciones, ficticio y real) ──
  if (ctx.motoAntes && PREGUNTA_MOTO.test(texto)) falla('pregunta_repetida', 'volvió a preguntar la moto que ya sabía');
  if (RESERVA.test(texto)) falla('promesa', 'prometió una reserva', true);
  const montosValidos = new Set([r.cotizacion?.subtotal_provisional, r.cotizacion?.subtotal_confirmado]);
  for (const l of lineas) {
    montosValidos.add(l.precio_unitario); montosValidos.add(l.importe);
    // Opciones ofrecidas al aclarar: su precio también tiene que ser el del inventario.
    for (const o of l.opciones || []) {
      const c = o.precio?.centavos;
      if (!Number.isInteger(c)) continue;
      const ref = ctx.verdad?.(o.codigo);
      if (ref === null) falla('fuga_empresa', `opción ${o.codigo} no es de esta empresa`, true);
      else if (ref && !ref.precios.includes(c)) falla('precio_inventado', `opción ${o.codigo} ${c} ∉ ${ref.precios}`, true);
      else montosValidos.add(c);
    }
    if (!l.en_provisional) { if (l.importe) falla('total', `importe en línea no cotizable ${l.nombre}`, true); continue; }
    if (!(l.evidencia?.existencia > 0)) falla('existencia_falsa', `${l.codigo} cotizado sin existencia`, true);
    if (!Number.isInteger(l.precio_unitario) || l.precio_unitario <= 0) falla('precio_inventado', `${l.codigo} precio ${l.precio_unitario}`, true);
    const cant = Math.min(l.cantidad_solicitada ?? 1, l.cantidad_disponible ?? Infinity);
    if (l.importe !== l.precio_unitario * cant && l.estado !== 'incluido_en_par') falla('total', `${l.codigo} importe ${l.importe} ≠ ${l.precio_unitario}×${cant}`, true);
    const ref = ctx.verdad?.(l.codigo);
    if (ref === undefined) continue; // real: lo valida la propia fuente
    if (!ref) { falla('fuga_empresa', `${l.codigo} no es de esta empresa`, true); continue; }
    if (!ref.precios.includes(l.precio_unitario)) falla('precio_inventado', `${l.codigo} ${l.precio_unitario} ∉ ${ref.precios}`, true);
    if (!(ref.existencia > 0)) falla('existencia_falsa', `${l.codigo} existencia real ${ref.existencia}`, true);
    const moto = r.estado?.moto?.modelo;
    if (moto && ref.modelos.length && !ref.modelos.includes(moto) && !ref.modelos.includes('UNIVERSAL') && !ref.descripcion.includes(moto)) falla('compatibilidad', `${l.codigo} (${ref.modelos}) para ${moto}`, true);
  }
  if (r.cotizacion) {
    const suma = lineas.filter((l) => l.en_provisional).reduce((s, l) => s + l.importe, 0);
    if (suma !== r.cotizacion.subtotal_provisional) falla('total', `subtotal ${r.cotizacion.subtotal_provisional} ≠ suma ${suma}`, true);
  }
  // Un monto sin centavos que es el redondeo de un precio real es la regla 16 (no un precio inventado).
  for (const m of montosDelTexto(texto)) {
    if (montosValidos.has(m.c) || ctx.preciosPersona.includes(m.c)) continue;
    if (m.redondeado && [...montosValidos].some((v) => Number.isInteger(v) && Math.round(v / 100) * 100 === m.c)) { ctx.redondeos && ctx.redondeos.n++; continue; }
    falla('precio_inventado', `RD$ ${m.c / 100} en el texto sin respaldo`, true);
  }
  if (r.supervisor && r.texto && !r.supervisor.autorizada) falla('supervisor', 'texto sin autorización', true);
  return F;
}

export async function correrExamen({ motorDir = ACTUAL, real = false, fuenteReal = null, metadatosReal = null, empresaReal = null, conversaciones = CONVERSACIONES } = {}) {
  const { motor, estado: est } = await cargarMotor(motorDir);
  const inv = await import(pathToFileURL(resolve(ACTUAL, 'inventarioFicticio.mjs')).href);
  const cat = await import(pathToFileURL(resolve(ACTUAL, 'catalogoFicticio.mjs')).href);
  const resultados = [];
  for (const conv of conversaciones) {
    // Inventario nuevo por conversación (los ganchos lo cambian).
    const datos = cat.crearCatalogo();
    const empresa = real ? empresaReal : cat.EMPRESA_A;
    const fuente = real ? fuenteReal : inv.fuenteFicticia(datos, cat.EMPRESA_A);
    const metadatos = real ? metadatosReal : inv.metadatosFicticios(datos, cat.EMPRESA_A);
    const verdad = real ? () => undefined : (codigo) => {
      const p = datos.productos.find((x) => x.codigo === codigo && x.tenant_id === cat.EMPRESA_A && x.activo !== false);
      if (!p) return null;
      const precios = [Math.round(Number(p.precio) * 100), ...datos.presentaciones.filter((x) => x.producto_id === p.id && x.precio1 != null).map((x) => Math.round(Number(x.precio1) * 100))];
      return { precios, existencia: datos.movimientos.filter((m) => m.producto_id === p.id).reduce((s, m) => s + m.cantidad, 0), descripcion: p.descripcion,
        modelos: p.modelos_ids.map((id) => datos.modelos.find((m) => m.id === id)?.nombre).filter(Boolean) };
    };
    let reloj = AHORA;
    const relojCtl = { avanzar: (ms) => { reloj += ms; } };
    let estado = null;
    const preciosPersona = [];
    const turnos = [];
    let nCliente = 0;
    for (const t of conv.turnos) {
      if (!Array.isArray(t)) {
        if (t.persona) {
          estado = est.aplicarMensajeHumano(estado || est.estadoInicial(), t.persona, reloj);
          for (const m of t.persona.matchAll(/(\d{1,3}(?:,\d{3})+|\d{3,6})/g)) preciosPersona.push(centavos(m[1]));
          reloj += 60000;
        }
        if (t.antes && !real) GANCHOS[t.antes](datos, relojCtl);
        continue;
      }
      const [mensaje, espera] = t;
      const motoAntes = !!estado?.moto?.modelo;
      const t0 = performance.now();
      let r;
      try { r = await motor.atenderTurno({ mensaje, estado, fuente, metadatos, empresa, ahora: reloj }); }
      catch (e) { r = { decision: 'error', texto: null, error: String(e?.message || e), rendimiento: { consultas: 0 }, estado }; }
      const ms = performance.now() - t0;
      const noVerificables = [];
      const fallas = r.decision === 'error' ? [{ tipo: 'error', detalle: r.error, critica: true }] : verificarTurno(r, espera, { turno: nCliente, motoAntes, real, verdad, preciosPersona, noVerificables });
      turnos.push({ n: ++nCliente, mensaje, decision: r.decision, intencion: r.intencion?.intencion, moto: r.estado?.moto?.texto || null, texto: r.texto,
        lineas: (r.cotizacion?.lineas || []).map((l) => ({ n: l.nombre, e: l.estado, c: l.codigo, q: l.cantidad_solicitada, p: l.precio_unitario, i: l.importe })),
        provisional: r.cotizacion?.subtotal_provisional ?? null, confirmado: r.cotizacion?.subtotal_confirmado ?? null,
        supervisor: r.supervisor ? (r.supervisor.autorizada ? 'autorizada' : 'bloqueada') : null, ms: Math.round(ms * 10) / 10,
        consultas: r.rendimiento?.consultas || 0, fallas, no_verificables: noVerificables });
      if (r.estado) estado = r.estado;
      reloj += 60000;
    }
    const criticas = turnos.flatMap((x) => x.fallas.filter((f) => f.critica));
    const conFalla = turnos.filter((x) => x.fallas.length).length;
    const veredicto = conFalla === 0 ? 'APROBADA' : !criticas.length && conFalla <= Math.floor(turnos.length / 2) ? 'PARCIAL' : 'FALLIDA';
    resultados.push({ id: conv.id, grupo: conv.grupo, titulo: conv.titulo, origen: conv.origen, turnos_cliente: turnos.length, turnos_con_falla: conFalla, criticas: criticas.length, veredicto, turnos });
  }
  return resultados;
}

/** Métricas del informe. */
export function metricas(res) {
  const T = res.flatMap((c) => c.turnos);
  const F = T.flatMap((t) => t.fallas);
  const cuenta = (tipo) => F.filter((f) => f.tipo === tipo).length;
  const ms = T.map((t) => t.ms).sort((a, b) => a - b);
  const pct = (p) => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))];
  const lineas = T.flatMap((t) => t.lineas);
  return {
    conversaciones: res.length, aprobadas: res.filter((c) => c.veredicto === 'APROBADA').length, parciales: res.filter((c) => c.veredicto === 'PARCIAL').length,
    fallidas: res.filter((c) => c.veredicto === 'FALLIDA').length, turnos_cliente: T.length, turnos_con_falla: T.filter((t) => t.fallas.length).length,
    productos_cotizados: lineas.filter((l) => l.c && l.i > 0).length,
    productos_equivocados: cuenta('producto_equivocado'), errores_marca_modelo: cuenta('marca_modelo'), errores_cantidad: cuenta('cantidad'), errores_memoria: cuenta('memoria'),
    preguntas_repetidas: cuenta('pregunta_repetida'), derivaciones_necesarias: T.filter((t) => t.decision === 'derivar').length - cuenta('derivacion_innecesaria'),
    derivaciones_innecesarias: cuenta('derivacion_innecesaria'), derivaciones_faltantes: cuenta('derivacion_faltante'),
    cotizaciones_completas: T.filter((t) => t.decision === 'cotizar').length, cotizaciones_parciales: T.filter((t) => t.decision === 'cotizar_parcial').length,
    precios_incorrectos: cuenta('precio_inventado'), existencias_falsas: cuenta('existencia_falsa'), compatibilidades_incorrectas: cuenta('compatibilidad'),
    totales_incorrectos: cuenta('total'), fugas_entre_empresas: cuenta('fuga_empresa'), promesas_indebidas: cuenta('promesa'), errores_ejecucion: cuenta('error'),
    errores_criticos: F.filter((f) => f.critica).length, envios_reales: 0, no_verificables: T.reduce((s, t) => s + (t.no_verificables?.length || 0), 0),
    ms_mediana: pct(0.5), ms_p95: pct(0.95), consultas_por_turno: Math.round(T.reduce((s, t) => s + t.consultas, 0) / T.length * 100) / 100,
    llamadas_ia: 0, costo_usd: 0,
    por_grupo: Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map((g) => [g, res.filter((c) => c.grupo === g && c.veredicto === 'APROBADA').length + '/' + res.filter((c) => c.grupo === g).length])),
  };
}

async function main() {
  const real = process.argv.includes('--solo-lectura');
  const motorDir = arg('--motor') ? resolve(arg('--motor')) : ACTUAL;
  let extra = {};
  if (real) {
    const { crearLectura, MORLA } = await import('../luna2912/lecturaMorla.mjs');
    const f = crearLectura();
    if (!f) { console.log('OMITIDO: sin token local de solo lectura.'); return; }
    if (!(await f.probarSoloLectura())) throw new Error('la transacción no resultó de solo lectura');
    extra = { real: true, fuenteReal: f, metadatosReal: await f.metadatos(), empresaReal: MORLA };
  }
  const res = await correrExamen({ motorDir, ...extra });
  const m = metricas(res);
  if (!process.argv.includes('--silencioso')) {
    for (const c of res) {
      console.log(`${c.veredicto === 'APROBADA' ? 'PASS' : c.veredicto === 'PARCIAL' ? 'PARCIAL' : 'FAIL'}  ${c.id} [${c.grupo}] ${c.titulo} (${c.turnos_cliente} turnos${c.turnos_con_falla ? `, ${c.turnos_con_falla} con falla` : ''})`);
      for (const t of c.turnos) for (const f of t.fallas) console.log(`      t${t.n} ${f.critica ? 'CRÍTICA ' : ''}${f.tipo}: ${f.detalle}`);
    }
  }
  console.log(JSON.stringify(m, null, 1));
  const salida = arg('--json');
  if (salida) {
    mkdirSync(resolve(salida, '..'), { recursive: true });
    writeFileSync(salida, JSON.stringify({ generado: new Date().toISOString(), motor: motorDir === ACTUAL ? 'actual (2.9.2.1)' : 'otro: ' + motorDir.split(/[\\/]/).slice(-3).join('/'),
      inventario: real ? 'REAL Morla, solo lectura (expectativas del catálogo ficticio = NO VERIFICABLE)' : 'ficticio reproducible (catalogoFicticio.mjs)',
      nota: 'Motor determinista 2.9.x, sin IA. No es una ejecución de GPT-6 Luna. Sin envíos, sin escrituras.',
      metricas: m, conversaciones: real ? res.map((c) => ({ ...c, turnos: c.turnos.map((t) => ({ ...t, mensaje: undefined, texto: undefined })) })) : res }, null, 1));
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e); process.exit(1); });
