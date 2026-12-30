// Luna 2.9.2.4 — el motor comercial nuevo (orquestador 2.9.2.3-D + GPT-6 Luna) atendiendo conversaciones REALES.
//
// Lo llama crm-agente (con la llave de servicio) cuando luna_prod_motor_para() dice «nuevo» (contesta) o
// «sombra» (propone sin enviar, para comparar con el motor anterior). Este módulo NUNCA envía mensajes:
// devuelve la decisión y crm-agente la envía por el mismo camino de siempre (frenos, Zernio, bitácora).
//
// Por turno: candado de la conversación → historial real (sales_messages) → memoria persistente
// (luna_prod.conversaciones.estado) → fotos (visión, una vez por foto) → horario de la tienda →
// orquestador (GPT-6 Luna interpreta, usa herramientas de SOLO LECTURA, redacta; supervisor) →
// se guarda decisión + memoria + consumo + aviso (sin duplicar) + oportunidades de aprendizaje.
import { orquestarTurno, estadoInicial2922, VERSION_ORQUESTADOR } from '../luna2922/orquestador.mjs';
import { proveedorGPT6LunaReal } from '../luna2923/proveedor.mjs';
// Misma tarifa que el laboratorio (luna2923/transporte.mjs, verificada 19/12/2026); copiada para no arrastrar el caché de disco del laboratorio.
export const TARIFA = { entrada: 0.10, entrada_cache: 0.01, escritura_cache: 0.125, salida: 0.50 };
export function costoUsage(u, t = TARIFA) {
  const entrada = u?.prompt_tokens || 0, cache = u?.prompt_tokens_details?.cached_tokens || 0, salida = u?.completion_tokens || 0;
  return { entrada, cache, salida, oficial: ((entrada - cache) * t.entrada + cache * t.entrada_cache + salida * t.salida) / 1e6,
    conservador: ((entrada - cache) * t.escritura_cache + cache * t.entrada_cache + salida * t.salida) / 1e6 };
}
import { VERSION_PROMPT_2923 } from '../luna2923/prompt.mjs';
import { VERSION_MOTOR } from '../luna29/motor.mjs';
import { reconocerFoto } from '../fotoHermes.mjs';
import { contratoOpenAI, LUNA } from '../crmModelos.mjs';
import { indiceConocimiento, conocimientoParaItem, diccionarioDe } from '../luna31/conocimiento.mjs';
import { normalizar, unirDiccionario } from '../luna29/diccionario.mjs';
import { plano } from '../luna29/texto.mjs';

import { auditoriaBusqueda, motivoSinBusqueda, SIN_PRODUCTO as SIN_PRODUCTO_AUD } from './auditoria.mjs';
export const VERSION_PRODUCCION = 'luna-3.2.5';
export const ZONA = 'America/Santo_Domingo';
const HISTORIAL = 120;             // mensajes con los que se reconstruye la memoria (el prompt usa los últimos 6 + los de la evidencia)
const FOTOS_POR_TURNO = 2;         // fotos nuevas que se analizan por turno (las ya vistas se reutilizan)
const ESPERA_OPENAI_MS = 25_000;
// Mismos textos automáticos que public._crm_msg_automatico (no son una persona atendiendo).
const AUTOMATICO = /^\s*(gracias por comunicarte con|gracias por tu mensaje\. en este momento|se aceptó la solicitud de envío de mensajes|gracias por escribirnos\. ahora estamos cerrados|¡hola! 👋\s+gracias por tu interés\.\s+escríbenos directamente por whatsapp)/i;

/** Quién dijo cada mensaje: el cliente, Luna/el agente, o una persona de la tienda. */
export function quienDe(m) {
  if (m.sender_type === 'user') return 'cliente';
  if (m.raw_data?.autor === 'agente') return 'luna';
  return 'vendedor';
}

/** sales_messages → historial del orquestador (orden real; adjuntos marcados). */
export function historialDe(filas) {
  return (filas || []).map((m) => {
    const tipo = m.message_type || 'text';
    const vacio = !String(m.message_text || '').trim();
    const marca = { image: '[mandó una foto]', audio: '[mandó un audio]', video: '[mandó un video]', document: '[mandó un documento]', sticker: '[mandó un sticker]' }[tipo];
    return { id: m.id, quien: quienDe(m), texto: vacio ? (marca || '') : String(m.message_text), cuando: Date.parse(m.enviado_en || m.created_at), tipo,
      automatico: m.sender_type !== 'user' && AUTOMATICO.test(String(m.message_text || '')), media: !!m.media_url };
  }).filter((h) => h.texto && !h.automatico);
}

/** ¿Está abierta la tienda ahora? Usa config_empresa.crm_agente_horario ({ "0": ["08:00","13:00"], … }, 0 = domingo). */
export function estadoTienda(horario, ahora = Date.now(), zona = ZONA) {
  if (!horario || typeof horario !== 'object') return null;
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zona, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date(ahora)).map((p) => [p.type, p.value]));
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(partes.weekday);
  const min = (Number(partes.hour) % 24) * 60 + Number(partes.minute);
  const aMin = (s) => { const [h, m] = String(s || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
  const hoy = horario[String(dia)];
  const abierta = Array.isArray(hoy) && aMin(hoy[0]) !== null && min >= aMin(hoy[0]) && min < aMin(hoy[1]);
  const nombres = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  let proxima = null;
  for (let k = 0; k < 8 && !abierta; k++) {
    const d = (dia + k) % 7, h = horario[String(d)];
    if (!Array.isArray(h) || aMin(h[0]) === null) continue;
    if (k === 0 && min >= aMin(h[0])) continue;
    proxima = `${k === 0 ? 'hoy' : k === 1 ? 'mañana' : 'el ' + nombres[d]} a las ${h[0]}`;
    break;
  }
  return { abierta_ahora: abierta, horario_hoy: Array.isArray(hoy) ? `${hoy[0]} a ${hoy[1]}` : 'cerrado', proxima_apertura: proxima };
}

/** Inventario real en solo lectura por la base (mismo contrato que el del laboratorio). */
export function inventarioProduccion(rpc, tenant) {
  const inv = (p_op, p = {}) => rpc('luna_prod_inventario', { p_tenant: tenant, p_op, p });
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

/** Transporte a OpenAI para producción: solo GPT-6 Luna, con tiempo de espera, reintento corto y consumo medido. */
export function transporteProduccion({ fetchOpenAI, apiKey, registro = [], fallos = [] }) {
  if (!apiKey) throw new Error('falta OPENAI_API_KEY');
  return async (peticion) => {
    if (peticion.model !== LUNA) throw new Error('modelo no autorizado');
    for (let intento = 1; ; intento++) {
      const t0 = Date.now();
      let r, j;
      try {
        r = await fetchOpenAI('chat/completions', 'luna-2924', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(peticion), signal: AbortSignal.timeout(ESPERA_OPENAI_MS) });
        j = await r.json().catch(() => null);
      } catch (e) {
        // Tiempo agotado o red caída: un reintento; si vuelve a fallar, cuenta como falla del motor.
        if (intento < 2) continue;
        const m = /abort|timeout/i.test(String(e?.name) + String(e?.message)) ? 'OpenAI no respondió a tiempo' : 'OpenAI inalcanzable: ' + String(e?.message || e).slice(0, 60);
        fallos.push(m); throw new Error(m);
      }
      if (!r.ok) {
        if ((r.status === 429 || r.status >= 500) && intento < 2) { await new Promise((ok) => setTimeout(ok, 1500)); continue; }
        const e = new Error(`OpenAI HTTP ${r.status}: ${String(j?.error?.code || j?.error?.type || '').slice(0, 60)}`);
        fallos.push(e.message); throw e;
      }
      if (!j?.usage?.prompt_tokens) { fallos.push('sin consumo informado'); throw new Error('el proveedor no informó el consumo'); }
      try { JSON.parse(j?.choices?.[0]?.message?.content || ''); } catch { fallos.push('respuesta que no es JSON'); throw new Error('respuesta del modelo no es JSON válido'); }
      if (!String(j.model).startsWith(LUNA)) { const e = new Error(`la API respondió con otro modelo (${String(j.model).slice(0, 40)})`); fallos.push(e.message); throw e; }
      const costo = costoUsage(j.usage);
      registro.push({ fase: peticion.response_format?.json_schema?.name || 'vision', ms: Date.now() - t0, usage: j.usage, costo: costo.conservador });
      return { json: j, modelo: j.model, usage: j.usage, costo, ms: Date.now() - t0, reutilizada: false };
    }
  };
}

/** Fotos del cliente (últimas 24 h): se analizan una sola vez; la interpretación queda en la memoria. */
export async function fotosDelTurno({ filas, estado, ahora, analizar, maximo = FOTOS_POR_TURNO }) {
  const vistas = { ...(estado?.fotos_produccion || {}) };
  const recientes = (filas || []).filter((m) => m.sender_type === 'user' && m.message_type === 'image' && ahora - Date.parse(m.enviado_en || m.created_at) < 24 * 3600000);
  const salida = [];
  let analizadas = 0;
  for (const m of recientes.slice(-3)) {
    if (vistas[m.id]) { salida.push({ mensaje_id: m.id, ...vistas[m.id], reutilizada: true }); continue; }
    if (!m.media_url) { vistas[m.id] = { estado: 'no_descargada', resumen: 'la foto no llegó (el canal no la entregó): no se pudo ver' }; salida.push({ mensaje_id: m.id, ...vistas[m.id] }); continue; }
    if (analizadas >= maximo || !analizar) { salida.push({ mensaje_id: m.id, estado: 'pendiente' }); continue; }
    analizadas++;
    try {
      const v = await analizar(m.media_url, m.message_text || '');
      const resumen = v.es_pieza ? `pieza: ${[v.pieza, v.familia && `(${v.familia})`].filter(Boolean).join(' ')}${v.marca || v.modelo ? `; moto visible: ${[v.marca, v.modelo].filter(Boolean).join(' ')}` : ''}${v.referencia ? `; referencia: ${v.referencia}` : ''}; certeza ${v.certeza}`
        : v.clase === 'comprobante' ? 'posible comprobante de pago (no es una pieza)' : v.clase === 'documento' ? 'es un documento (no es una pieza)' : v.clase === 'persona' ? 'foto de una persona (no es una pieza)' : `no es una pieza suelta (${v.clase === 'moto_completa' ? 'moto completa' : v.clase === 'captura_pantalla' ? 'captura de pantalla' : 'moto completa, documento o comprobante'})${v.marca || v.modelo ? `; se ve: ${[v.marca, v.modelo].filter(Boolean).join(' ')}` : ''}`;
      vistas[m.id] = { estado: 'analizada', resumen, interpretacion: v };
    } catch (e) {
      vistas[m.id] = { estado: 'no_descargada', resumen: 'no se pudo analizar la foto: ' + String(e?.message || e).slice(0, 80) };
    }
    salida.push({ mensaje_id: m.id, ...vistas[m.id] });
  }
  return { fotos: salida, vistas };
}

const MAX_FOTO = 5 * 1024 * 1024;
/**
 * Deja la foto lista para el modelo (como hermes-sugerir): las de Zernio necesitan la llave y se pasan como
 * data URL; las demás (Meta, nuestro almacén) el modelo las abre. null = no se pudo descargar.
 */
export async function abrirFoto(url, { zernioKey, fetchImpl = fetch } = {}) {
  let u; try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  if (!(u.hostname === 'zernio.com' || u.hostname.endsWith('.zernio.com'))) return u.toString();
  if (!zernioKey) return null;
  try {
    const r = await fetchImpl(u.toString(), { headers: { Authorization: `Bearer ${zernioKey}` }, signal: AbortSignal.timeout(10_000) });
    const mime = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!r.ok || !['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) return null;
    if (Number(r.headers.get('content-length') || 0) > MAX_FOTO) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_FOTO) return null;
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${mime === 'image/jpg' ? 'image/jpeg' : mime};base64,${btoa(bin)}`;
  } catch { return null; }
}

// Asuntos que SIEMPRE ve una persona aunque Luna conteste (regla determinista: pagos, reclamos,
// devoluciones, garantías, rebajas y trámites; equivale a SIEMPRE_PERSONA del motor anterior).
export const SIEMPRE_PERSONA = new Set(['pago', 'reclamacion', 'devolucion', 'garantia', 'descuento', 'administrativo']);
/** Si hace falta una persona aunque el orquestador no derivó: devuelve el motivo (o null). */
export function personaObligatoria(r, fotosTurno = []) {
  if (!r || r.accion === 'derivar' || r.accion === 'omitir') return null;
  const i = r.intencion_luna || r.intencion?.intencion;
  if (SIEMPRE_PERSONA.has(i)) return `${i}: lo revisa una persona`;
  // Foto de este turno que no es una pieza (comprobante, documento, captura): la revisa una persona.
  if (fotosTurno.some((f) => f.estado === 'analizada' && f.interpretacion && f.interpretacion.es_pieza === false)) return 'mandó una foto que no es una pieza (posible comprobante o documento)';
  return null;
}

/** Oportunidades de aprendizaje para la etapa 3.1 (quedan en revisión humana; nada se incorpora solo). */
// 3.2.2: por qué un turno no consultó el inventario (si no lo hizo). Nunca vacío en una consulta de producto.
// 3.2.2-A: el motivo de no buscar y el registro auditable de la búsqueda viven en auditoria.mjs (también los usa el laboratorio).
export { motivoSinBusqueda };
const SIN_PRODUCTO = SIN_PRODUCTO_AUD;
const sinPersonales = (t) => String(t || '').replace(/(?:\+?1[\s.-]?)?\(?(?:809|829|849)\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, '[tel]').replace(/\S+@\S+/g, '[correo]').replace(/\b\d{3}-?\d{7}-?\d\b/g, '[doc]');
/** Pregunta anonimizada para el Centro (sin cliente, sin precios ni existencias). */
function preguntaDe({ pieza, moto, candidatos = [], foto = null }) {
  const m = moto ? [moto.marca, moto.modelo || (moto.cc ? moto.cc : null)].filter(Boolean).join(' ') : '';
  const cods = candidatos.filter((x) => !x.motivo).slice(0, 4).map((x) => x.codigo);
  return [`Un cliente pide ${String(pieza || 'una pieza').toLowerCase()}${m ? ' para ' + m : ''}.`, foto?.pieza ? `La foto parece mostrar ${String(foto.pieza).toLowerCase()} (certeza ${foto.certeza || 'sin dato'}).` : '',
    cods.length ? `Encontré ${cods.join(', ')}. ¿Cuál corresponde a la pieza solicitada? ¿Cómo debo distinguirlos?` : '¿Cómo se llama en el inventario, o no la trabajamos?'].filter(Boolean).join(' ').slice(0, 480);
}
export function aprendizajeDe(r, fotos, { messageId = null } = {}) {
  const a = [];
  let m = r?.estado?.motor?.moto;
  // 3.2.3: la moto que dijo el cliente aunque no esté en el catálogo (marca y modelo declarados).
  const motoDe = (m) => m ? { texto: m.texto || null, marca: m.marca || m.marca_declarada || null, modelo: m.modelo || (m.estado === 'no_registrada' && m.modelo_texto ? String(m.modelo_texto).toUpperCase() : null), cc: m.cc || null, estado: m.estado || null,
    ...(m.estado === 'no_registrada' ? { en_catalogo: false, fuente: 'declaración del cliente' } : {}) } : null;
  let moto = motoDe(m);
  const altDe = (l) => (r?.alternativas || []).find((x) => x.item_id === l.item_id || x.nombre === l.nombre) || null;
  // 3.2.3: el cliente acepta una pieza adaptable/parecida: la pregunta pide la referencia que el equipo conozca o haya instalado,
  // con los candidatos por revisar (códigos reales de la búsqueda nueva). Nunca se aprueba sola.
  const propuestaAlternativa = (alt, base) => {
    const cods = (alt.candidatos || []).map((c) => c.codigo).slice(0, 5);
    const mm = moto ? [moto.marca, moto.modelo || moto.cc].filter(Boolean).join(' ') : '';
    const comoCandidatos = (alt.candidatos || []).slice(0, 5).map((c) => ({ codigo: c.codigo, descripcion: String(c.descripcion || '').trim().slice(0, 90), motivo: 'alternativa de otra moto por revisar (sin compatibilidad confirmada)' }));
    return { tipo: 'producto_no_encontrado', detalle: { ...base, candidatos: [...new Map([...comoCandidatos, ...(base.candidatos || [])].map((x) => [x.codigo, x])).values()].slice(0, 6), preferencia: 'acepta alternativa adaptable', alternativas: (alt.candidatos || []).slice(0, 5).map((c) => ({ codigo: c.codigo, descripcion: String(c.descripcion || '').trim().slice(0, 90), estado: 'por_verificar' })),
      motivo_duda: 'no hay coincidencia exacta; el cliente acepta una alternativa adaptable',
      pregunta: `Un cliente solicita ${String(alt.nombre || base.pieza).toLowerCase()}${mm ? ' para ' + mm : ''}. No se encontró una coincidencia exacta y acepta una alternativa adaptable.${cods.length ? ` La búsqueda encontró de otras motos: ${cods.join(', ')} (sin compatibilidad confirmada).` : ''} ¿Conoces alguna referencia compatible o una pieza que el equipo haya instalado anteriormente en este modelo?`.slice(0, 480) } };
  };
  const usadas = new Set();
  // Luna 3.1: lo que necesita «Luna me pregunta» (sin precios, sin existencias, sin texto del cliente).
  const busq = (l) => (r?.busquedas || []).find((b) => b.item_id === l.item_id || b.nombre === l.nombre) || null;
  const candidatosDe = (b, l) => {
    const op = (l.opciones || b?.opciones || []).map((o) => ({ codigo: o.codigo, descripcion: String(o.descripcion || '').trim().slice(0, 90), motivo: null }));
    const desc = [...new Map((b?.descartados || []).map((d) => [d.codigo, d])).values()].slice(0, 4).map((d) => ({ codigo: d.codigo, descripcion: String(d.descripcion || '').trim().slice(0, 90), motivo: String(d.motivo || '').slice(0, 80) }));
    return [...new Map([...op, ...desc].filter((x) => x.codigo).map((x) => [x.codigo, x])).values()].slice(0, 6); // 3.2.2-A: sin repetir códigos
  };
  const nivelesDe = (b) => (b?.niveles || []).filter((n) => n.filtros?.descripcion).slice(0, 8).map((n) => ({ nivel: String(n.nivel), termino: String(n.filtros.descripcion).slice(0, 40), modelo: n.filtros.modelo || null, resultados: n.resultados ?? null }));
  for (const l of r?.cotizacion?.lineas || []) {
    const b = busq(l);
    if (r?.por_moto && l.moto) moto = motoDe(l.moto); // 3.2.5: cada pieza con SU moto
    const base = { pieza: l.nombre, concepto: l.k || null, moto, candidatos: candidatosDe(b, l), busquedas: nivelesDe(b), conocimiento: (b?.conocimiento || []).map((x) => x.id) };
    if (l.estado === 'no_encontrado' || (l.estado === 'agotado' && altDe(l))) {
      // 3.2.2-A: lo que SÍ apareció para otras piezas de la misma consulta se nombra como piezas DIFERENTES (nunca como equivalencia).
      const otras = (r?.cotizacion?.lineas || []).filter((x) => x !== l && x.estado !== 'no_encontrado').flatMap((x) => (x.opciones || []).map((o) => o.codigo)).filter(Boolean).slice(0, 4);
      const mm = moto ? [moto.marca, moto.modelo || moto.cc].filter(Boolean).join(' ') : '';
      const alt = altDe(l);
      if (alt) { usadas.add(alt); a.push(propuestaAlternativa(alt, base)); continue; }
      a.push({ tipo: 'producto_no_encontrado', detalle: { ...base, ...(otras.length ? { otras_piezas: otras, motivo_duda: 'no aparece con ese nombre; hay otras piezas del mismo mecanismo' } : {}),
        pregunta: `Un cliente pide ${String(l.nombre).toLowerCase()}${mm ? ' para ' + mm : ''} y no la encontré con ese nombre.${otras.length ? ` Para esa moto aparecen ${otras.join(', ')}, que tengo registradas como piezas diferentes.` : ''} ¿Existe con otro nombre o código, o no la trabajamos?`.slice(0, 480) } });
    }
    if (l.estado === 'posible_alternativa') a.push({ tipo: 'compatibilidad_pendiente', detalle: { ...base, codigo: l.codigo } });
    if (l.estado === 'requiere_aclaracion' && (l.opciones || []).length > 1) {
      // 3.2.2: si la foto del cliente sugiere OTRA pieza (pide «muela», la foto parece «horquilla»), la pregunta lo dice.
      const fv = (fotos || []).find((f) => f.estado === 'analizada' && f.interpretacion?.pieza);
      const fp = fv ? { pieza: String(fv.interpretacion.pieza).slice(0, 80), familia: fv.interpretacion.familia || null, certeza: fv.interpretacion.certeza || null } : null;
      const difiere = fp && !plano(fp.pieza + ' ' + (fp.familia || '')).includes(plano(l.nombre).split(' ')[0]);
      a.push({ tipo: 'varios_candidatos', detalle: { ...base, ...(difiere ? { foto: fp, motivo_duda: 'el texto y la foto sugieren piezas distintas' } : {}), pregunta: preguntaDe({ pieza: l.nombre, moto, candidatos: base.candidatos, foto: difiere ? fp : null }) } });
    }
  }
  // 3.2.3: alternativas de un turno sin cotización (el cliente acepta algo parecido después de la búsqueda exacta).
  for (const alt of (r?.alternativas || []).filter((x) => !usadas.has(x) && !x.cache)) {
    a.push(propuestaAlternativa(alt, { pieza: alt.nombre, concepto: alt.k || null, moto, candidatos: [],
      busquedas: (alt.consultas || []).map((q) => ({ nivel: 'A', termino: String(q.termino || '').slice(0, 40), modelo: null, resultados: q.resultados ?? null })), conocimiento: [] }));
  }
  // 3.2.2: consulta de producto que el motor NO pudo leer como pieza (nombre popular desconocido): antes no dejaba pregunta.
  const items = r?.estado?.motor?.items?.filter?.((x) => x.estado !== 'eliminado') || [];
  if (!(r?.cotizacion?.lineas || []).length && !items.length && ['derivar', 'aclarar'].includes(r?.accion) && !SIN_PRODUCTO.has(r?.intencion_luna || r?.intencion?.intencion) && (r?.intencion_luna === 'producto' || r?.intencion?.intencion === 'identificacion_pieza')) {
    const dicho = sinPersonales(String(r?.estado?.motor?.ultimo_cliente?.texto || '')).slice(0, 60);
    if (dicho && dicho.split(' ').length <= 10) a.push({ tipo: 'producto_no_encontrado', detalle: { pieza: dicho, concepto: null, moto, candidatos: [], busquedas: [], motivo_duda: 'nombre de pieza no reconocido', pregunta: preguntaDe({ pieza: '«' + dicho + '»', moto }) } });
  }
  if (m?.estado === 'no_registrada') a.push({ tipo: 'modelo_desconocido', detalle: { texto: m.modelo_texto || m.texto || null, marca: m.marca || null } });
  // Solo fotos de repuestos o motos van a la bandeja de aprendizaje: comprobantes, documentos, personas y capturas NO se guardan.
  // 3.2.2: solo la foto de ESTE mensaje (antes se volvía a anotar en cada turno: 3 filas de la misma foto en 98d93).
  for (const f of (fotos || []).filter((x) => !messageId || !x.mensaje_id || x.mensaje_id === messageId)) if (f.estado === 'analizada' && f.interpretacion && ['repuesto', 'moto_completa'].includes(f.interpretacion.clase || (f.interpretacion.es_pieza ? 'repuesto' : 'otro'))
    && (!f.interpretacion.es_pieza || f.interpretacion.certeza !== 'alta')) a.push({ tipo: 'foto_no_reconocida', detalle: { foto_message_id: f.mensaje_id || null, clase: f.interpretacion.clase || null, pieza: f.interpretacion.pieza || null, familia: f.interpretacion.familia || null, marca: f.interpretacion.marca || null, modelo: f.interpretacion.modelo || null, certeza: f.interpretacion.certeza, moto,
      ...(r?.foto_actual?.contradice_lo_pedido && r.foto_actual.mensaje_id === f.mensaje_id ? { motivo_duda: ('la foto parece «' + r.foto_actual.parece + '» y el cliente había pedido ' + r.foto_actual.ya_pedido.join(' y ')).slice(0, 240) } : {}) } });
  if (r?.accion === 'derivar' && r?.motor_decision && ['cotizar', 'cotizar_parcial'].includes(r.motor_decision)) a.push({ tipo: 'derivacion_evitable', detalle: { motivo: String(r.motivo || '').slice(0, 160), moto } });
  return a.slice(0, 6);
}

/**
 * Atiende UN mensaje real con el motor nuevo. No envía nada.
 * deps = { admin (cliente service_role), fetchOpenAI, apiKey }
 * → { ok, accion, texto, resumen_interno, aviso_nuevo, decision_id, error?, ocupado? }
 */
export async function atenderMotorNuevo({ conversationId, messageId, modo = 'nuevo', motorAnterior = null, ahora = Date.now(), repaso = false }, deps) {
  if (repaso && modo !== 'sombra') throw new Error('el repaso solo corre en sombra');
  const { admin, fetchOpenAI, apiKey, zernioKey, fetchImpl } = deps;
  const T0 = Date.now();
  const rpc = async (n, p) => { const { data, error } = await admin.rpc(n, p); if (error) throw new Error(`${n}: ${error.message}`); return data; };
  const lease = await rpc('luna_prod_tomar', { p_conversation_id: conversationId, p_message_id: messageId });
  if (!lease?.ok) return { ok: false, ocupado: true, accion: 'omitir', motivo: 'otro proceso está atendiendo esta conversación' };
  const registro = [], fallos = [], fallosVision = [];
  let vigia = null;
  let estado = null;
  try {
    const { data: conv, error: ec } = await admin.from('sales_conversations').select('id, tenant_id, platform, cliente_id').eq('id', conversationId).single();
    if (ec || !conv) throw new Error('conversación: ' + (ec?.message || 'no existe'));
    // El historial se lee HASTA el mensaje que se atiende (en el repaso puede ser uno viejo de una conversación larga).
    const { data: este, error: e0 } = await admin.from('sales_messages').select('id, created_at').eq('id', messageId).eq('conversation_id', conversationId).single();
    if (e0 || !este) throw new Error('el mensaje no está en la conversación');
    const { data: filas, error: eh } = await admin.from('sales_messages')
      .select('id, sender_type, message_text, message_type, media_url, raw_data, enviado_en, created_at')
      .eq('conversation_id', conversationId).lte('created_at', este.created_at).order('created_at', { ascending: false }).limit(HISTORIAL);
    if (eh) throw new Error('historial: ' + eh.message);
    const orden = (filas || []).slice().sort((a, b) => Date.parse(a.enviado_en || a.created_at) - Date.parse(b.enviado_en || b.created_at) || Date.parse(a.created_at) - Date.parse(b.created_at));
    const actual = orden.find((m) => m.id === messageId);
    if (!actual) throw new Error('el mensaje no está en la conversación');
    const hist = historialDe(orden.filter((m) => m.id !== messageId && Date.parse(m.enviado_en || m.created_at) <= Date.parse(actual.enviado_en || actual.created_at)));
    // 3.2.5: lo que Luna YA mandó después de este mensaje (salió mientras llegaba) entra al historial: no se le repite lo mismo.
    if (!repaso) {
      const { data: despues } = await admin.from('sales_messages').select('id, sender_type, message_text, message_type, media_url, raw_data, enviado_en, created_at')
        .eq('conversation_id', conversationId).gt('created_at', este.created_at).order('created_at', { ascending: true }).limit(5);
      const vistosH = new Set(hist.map((h) => h.id));
      hist.push(...historialDe(despues || []).filter((h) => h.quien === 'luna' && !vistosH.has(h.id)));
    }
    // La sombra tiene su propia memoria: lo que propuso (y no se envió) nunca contamina la conversación real.
    estado = (modo === 'sombra' ? lease.estado_sombra : lease.estado) || estadoInicial2922({ tenant_id: conv.tenant_id, conversation_id: conversationId, canal: conv.platform });

    const fuente = inventarioProduccion(rpc, conv.tenant_id);
    const meta = await fuente.inv('metadatos');
    // Luna 3.1: conocimiento APROBADO de esta empresa, solo si la recuperación está encendida (luna_prod.config.conocimiento_activo).
    // Si no se puede leer, el motor sigue sin conocimiento (nunca se cae por esto).
    // 3.1.1: modo «sombra» = el conocimiento NO entra al motor; solo se anota qué se habría usado (luna_conocimiento.utilizaciones, uso «sombra»).
    let conocimiento = null, sombra = null;
    try {
      const kv = await rpc('luna31_conocimiento_vigente', { p_tenant: conv.tenant_id });
      if (kv?.activo) conocimiento = indiceConocimiento(kv, { tenant: conv.tenant_id });
      else if (kv?.modo === 'sombra') sombra = indiceConocimiento(kv, { tenant: conv.tenant_id });
    } catch { conocimiento = null; sombra = null; }
    const transporte = transporteProduccion({ fetchOpenAI, apiKey, registro, fallos });
    const transporteVision = transporteProduccion({ fetchOpenAI, apiKey, registro, fallos: fallosVision });
    // Visión con GPT-6 Luna (modelo autorizado); la interpretación se guarda y no se vuelve a pagar.
    const analizar = async (url, pie) => {
      const lista = await (deps.abrirFoto || abrirFoto)(url, { zernioKey, fetchImpl });
      if (!lista) throw new Error('no se pudo descargar la foto');
      return reconocerFoto(LUNA, [{ url: lista }], pie, async (body) => {
      const r = await transporteVision(contratoOpenAI({ ...body, model: LUNA }));
      return { ok: true, status: 200, json: async () => r.json };
      });
    };
    const { fotos, vistas } = await fotosDelTurno({ filas: orden, estado, ahora, analizar, maximo: deps.fotosPorTurno }); // 3.2.6-A: TikTok manda 3; WhatsApp sigue igual
    const proveedor = proveedorGPT6LunaReal({ autorizacion: true, transporte, empresa: { nombre: meta?.tienda?.nombre || 'la tienda' }, maxSalida: 900 });
    // ¿Escribió otra vez el cliente mientras Luna pensaba? (se consulta cada 3 s; el orquestador lo mira antes de autorizar)
    let llegoOtro = false;
    const desde = actual.created_at;
    const escribioOtra = async () => {
      if (repaso || llegoOtro) return llegoOtro;
      // 3.2.5: consulta FINAL (antes solo contaba el sondeo de cada 3 s: un mensaje de los últimos segundos se perdía).
      try {
        const { data } = await admin.from('sales_messages').select('id').eq('conversation_id', conversationId).eq('sender_type', 'user').gt('created_at', desde).order('created_at', { ascending: false }).limit(1);
        if (data?.length) llegoOtro = true;
      } catch { /* sin consulta: el freno de crm-agente antes de enviar sigue */ }
      return llegoOtro;
    };
    // En el repaso (mensajes ya atendidos) siempre hay mensajes posteriores: no se vigila.
    if (!repaso) vigia = setInterval(() => {
      try {
        Promise.resolve(admin.from('sales_messages').select('id').eq('conversation_id', conversationId).eq('sender_type', 'user').gt('created_at', desde).order('created_at', { ascending: false }).limit(1))
          .then(({ data }) => { if (data?.length) llegoOtro = true; }, () => {});
      } catch { /* sin consulta: el freno de crm-agente antes de enviar sigue */ }
    }, 3000);
    const tipo = actual.message_type === 'audio' && /^🎤/.test(actual.message_text || '') ? 'text' : (actual.message_type || 'text');
    const r = await (deps.orquestar || orquestarTurno)({ // 3.2.6: un canal con piloto propio (TikTok) trae su capa; WhatsApp no la pasa
      ...(deps.orquestar ? { filas: orden } : {}),
      mensaje: { id: messageId, texto: actual.message_text || (tipo === 'image' ? '[mandó una foto]' : ''), cuando: Date.parse(actual.enviado_en || actual.created_at), tipo, tenant_id: conv.tenant_id },
      historial: hist, conversacion: { id: conversationId, tenant_id: conv.tenant_id, cliente_id: conv.cliente_id || null, canal: conv.platform },
      estado, ahora, consolidar: true,
      fuentes: { inventario: fuente, metadatos: { marcas: meta?.marcas || [], modelos: meta?.modelos || [] }, sistema: null, tienda: meta?.tienda || null, conocimiento },
      estadoTienda: estadoTienda(meta?.tienda?.horario, ahora),
      fotos: fotos.map((f) => ({ mensaje_id: f.mensaje_id, estado: f.estado, resumen: f.resumen, interpretacion: f.estado === 'analizada' ? f.resumen : null })),
      proveedor,
      // crm_agente_puede ya frena por persona atendiendo (2 h); aquí no se duplica esa regla.
      opciones: { pausaHumanaMs: 0, sinCentavos: false, revisionEnvio: true },
      hayMensajeNuevo: escribioOtra,
    });
    clearInterval(vigia); vigia = null;
    // 3.1.1: si la respuesta usó conocimiento y se retiró mientras Luna la preparaba, no se envía: la atiende una persona.
    const usados = [...new Set([...(r.busquedas || []).flatMap((b) => (b.conocimiento || []).map((x) => x.id)), ...(r.conocimiento_diccionario || [])])];
    let retiradoAntes = null;
    if (conocimiento && usados.length) {
      let retirados = null;
      try { retirados = (await rpc('luna31_siguen_vigentes', { p_tenant: conv.tenant_id, p_ids: usados }))?.retirados || []; } catch { retirados = usados; } // sin confirmar = no se envía
      if (retirados.length) { r.correcciones_orquestador = [...(r.correcciones_orquestador || []), 'conocimiento retirado antes de enviar: ' + retirados.length]; r.accion = 'derivar'; r.texto = null; r.resumen_interno = [r.resumen_interno, 'un conocimiento usado se retiró mientras se preparaba la respuesta'].filter(Boolean).join(' · '); retiradoAntes = 'conocimiento retirado antes de enviar'; }
    }
    const sombraDe = (l) => { if (!sombra) return []; const k = conocimientoParaItem(sombra, { k: l.k, frase: l.frase || l.nombre, texto: l.nombre }, r.estado?.motor?.moto || null); return (k?.usados || []).map((x) => x.id); };
    const sombraDicc = sombra ? normalizar(String(actual.message_text || ''), unirDiccionario(diccionarioDe(sombra))).traza.filter((t) => t.aplicado && t.conocimiento_id).map((t) => t.conocimiento_id) : [];
    const forzado = personaObligatoria(r, fotos.filter((f) => f.mensaje_id === messageId));
    if (forzado) { r.correcciones_orquestador = [...(r.correcciones_orquestador || []), 'persona obligatoria: ' + forzado]; r.accion = 'derivar'; r.resumen_interno = [r.resumen_interno, forzado].filter(Boolean).join(' · '); }
    // Turno descartado porque escribió otra vez: no se guarda su memoria (lo atiende la llamada del mensaje nuevo).
    const nuevoEstado = llegoOtro && r.accion === 'omitir' ? null : { ...r.estado, fotos_produccion: vistas };
    const usd = registro.reduce((s, x) => s + (x.costo || 0), 0);
    const tokens = registro.reduce((t, x) => ({ entrada: t.entrada + (x.usage?.prompt_tokens || 0), cache: t.cache + (x.usage?.prompt_tokens_details?.cached_tokens || 0), salida: t.salida + (x.usage?.completion_tokens || 0) }), { entrada: 0, cache: 0, salida: 0 });
    // 3.1: cada línea guarda qué conocimiento aprobado influyó (lo cuenta luna_conocimiento.utilizaciones; el del diccionario va en todas).
    const dicc = r.conocimiento_diccionario || [];
    const busquedas = (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, estado: l.estado, codigo: l.codigo || null, opciones: (l.opciones || []).map((o) => o.codigo).slice(0, 4), precio: l.precio_unitario ?? null,
      conocimiento: [...new Set([...((r.busquedas || []).find((b) => b.item_id === l.item_id)?.conocimiento || []).map((x) => x.id), ...dicc])].slice(0, 10),
      ...(sombra ? { sombra: [...new Set([...sombraDe(l), ...sombraDicc])].slice(0, 10) } : {}) }));
    const decision = {
      modo, version: `${deps.version || VERSION_PRODUCCION} (${VERSION_ORQUESTADOR}, ${VERSION_PROMPT_2923}, ${VERSION_MOTOR})`, accion: r.accion, texto: r.texto,
      motivo: r.motivo, resumen_interno: r.resumen_interno, intencion: r.intencion_luna || r.intencion?.intencion || null,
      supervisor: r.supervisor ? { propuesta_autorizada: r.supervisor.propuesta_autorizada, texto_sustituido: r.supervisor.texto_sustituido, rechazadas: r.supervisor.rechazadas, regeneraciones: r.supervisor.regeneraciones } : null,
      herramientas: r.herramientas || [], busquedas, fotos: fotos.map((f) => ({ estado: f.estado, resumen: f.resumen })), intervencion: r.intervencion || null,
      aviso: r.aviso ? { id: r.aviso.id, intervencion: r.aviso.intervencion || r.intervencion?.id || null, evento: r.aviso.evento || null } : null,
      correcciones: r.correcciones_orquestador || [], compromisos: r.compromisos || [], motor_anterior: motorAnterior,
      tokens, costo_usd: Math.round(usd * 1e7) / 1e7, llamadas: registro.length, ms: Date.now() - T0,
      aprendizaje: aprendizajeDe(r, fotos, { messageId }),
      // 3.2.2: qué se buscó (o por qué no) — Codex audita que toda consulta comercial tenga búsqueda o motivo.
      // 3.2.2-A: ahora SÍ se guarda (columna auditoria_busqueda): consultas, términos, filtros, candidatos, descartes, escenario A–G.
      auditoria_busqueda: auditoriaBusqueda(r),
      exploracion: r.exploracion || null, sin_busqueda: busquedas.length ? null : motivoSinBusqueda(r),
      consultas_inventario: (r.busquedas || []).reduce((n, b) => n + (b.niveles || []).filter((v) => v.filtros && (v.resultados != null || v.error)).length, 0),
      // Luna 3.1: conocimiento aprobado que influyó en la decisión (luna_conocimiento.utilizaciones lo cuenta).
      conocimiento: [...new Set([...(r.busquedas || []).flatMap((b) => (b.conocimiento || []).map((x) => x.id)), ...(r.conocimiento_diccionario || [])])].slice(0, 20),
    };
    // GPT-6 Luna no respondió y el orquestador cayó a su salida segura (derivar sin texto): es un ERROR
    // del motor (cuenta para la reversión automática) y crm-agente avisa a la tienda como siempre.
    const fallo = fallos.length && !r.texto ? fallos[0] : null;
    if (fallo) decision.error = 'GPT-6 Luna: ' + fallo;
    const g = await rpc('luna_prod_guardar', { p_conversation_id: conversationId, p_message_id: messageId, p_estado: nuevoEstado, p_decision: decision });
    if (g?.duplicado) return { ok: false, duplicado: true, accion: 'omitir', motivo: g.motivo };
    if (g?.sin_candado) return { ok: false, ocupado: true, accion: 'omitir', motivo: g.motivo, decision_id: g.decision_id };
    if (fallo) return { ok: false, error: decision.error, accion: null, decision_id: g?.decision_id };
    return { ok: true, accion: r.accion, texto: r.texto, resumen_interno: r.resumen_interno, motivo: r.motivo, aviso_nuevo: !!g?.aviso_nuevo, decision_id: g?.decision_id,
      forzado_humano: forzado || retiradoAntes, llego_otro: llegoOtro, falta_modelo: !!r.falta_modelo,
      intervencion: r.intervencion || null, costo_usd: decision.costo_usd, version: decision.version,
      ...(deps.orquestar ? { oportunidad: r.oportunidad || null, sugerencia_interna: r.sugerencia_interna || null, propuesta_aprendizaje: r.propuesta_aprendizaje || [] } : {}) };
  } catch (e) {
    if (vigia) clearInterval(vigia);
    const error = String(e?.message || e).replace(/sk-[\w*-]+/g, '[clave]').slice(0, 400);
    const usd = registro.reduce((s, x) => s + (x.costo || 0), 0);
    await admin.rpc('luna_prod_guardar', { p_conversation_id: conversationId, p_message_id: messageId, p_estado: null,
      p_decision: { modo, version: deps.version || VERSION_PRODUCCION, accion: null, error, auditoria_busqueda: { v: 1, escenario: 'E', escenarios: ['E'], realizada: null, motivo_sin_busqueda: 'error del motor antes de terminar: la búsqueda no quedó registrada' }, costo_usd: usd, llamadas: registro.length, ms: Date.now() - T0, motor_anterior: motorAnterior } }).then(() => {}, () => {});
    return { ok: false, error, accion: null };
  }
}
