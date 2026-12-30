// Luna 3.2 — unidades NUEVAS del laboratorio con GPT-6 Luna REAL (las de 3.1.1 y 3.1.2 siguen congeladas en sus archivos).
// Puro: la fuente, el proveedor y el transporte los pone el laboratorio. Inventario REAL de Morla en solo lectura.
//   ineditas32   Examen D: 50 inéditas (A sin / B con conocimiento de prueba)
//   casos32      §3.4 10 variantes Stryker (B) + §9 Pruss multi-cotización (A)
//   conocimiento100 / visual32 tienen su propio ejecutor en el laboratorio (ver laboratorio.mjs).
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { indiceConocimiento, huellaConocimiento, VERSION_CONOCIMIENTO } from '../../supabase/functions/_shared/luna31/conocimiento.mjs';
import { VERSION_AFIRMACIONES } from '../../supabase/functions/_shared/luna312/afirmaciones.mjs';
import { VERSION_MOTOR } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { PRUEBA, MORLA, IDENTIDAD_LAB } from '../luna31/casos-aprendizaje.mjs';
import { VARIANTES } from '../luna311/casos-gpt.mjs';
import { vista } from '../luna312/casos-gpt312.mjs';
import { INEDITAS32 } from './ineditas32.mjs';
import { INEDITAS321 } from '../luna321/ineditas321.mjs';
import { CASOS_322 } from '../luna322/casos322.mjs';
import { CASOS_322A } from '../luna322a/casos322a.mjs';
import { CASOS_323 } from '../luna323/casos323.mjs';
import { CASOS_323A } from '../luna323a/casos323a.mjs';
import { CASOS_325 } from '../luna325/casos325.mjs';
import { revisarAntesDeEnviar } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { CASOS32 } from './casos32.mjs';
import { UNIDADES_326A } from '../luna326a/unidades326a.mjs';
import { VISUAL32 } from './casos-visual32.mjs';
import { TODAS } from '../luna2923/criterios.mjs';

export const VERSION_CASOS_GPT32 = 'casos-gpt-32.1';
const ahora0 = Date.parse('2026-12-24T15:00:00-04:00');
export const MORLA_REAL = {
  H324: [
    { texto: 'Tienen esos plasticos disponible', foto: { estado: 'analizada', resumen: 'pieza: el plástico lateral delantero blanco (carenado lateral delantero); moto visible: Loncin; certeza media' } },
    { texto: 'Loncin sx3 300cc' },
    { texto: 'Ok gracias' },
  ],
  // 3.2.2: casos congelados (scripts/luna322/casos322.huella.json), con el índice aprobado vigente de Morla.
  ...Object.fromEntries(Object.entries(CASOS_322).map(([k, v]) => [k, v.mensajes])),
  ...Object.fromEntries(Object.entries(CASOS_322A).filter(([, v]) => v.modo === 'gpt').map(([k, v]) => [k, v.mensajes])),
  ...Object.fromEntries(Object.entries(CASOS_323).filter(([, v]) => v.modo === 'gpt').map(([k, v]) => [k, v.mensajes])),
  ...Object.fromEntries(Object.entries(CASOS_323A).filter(([, v]) => v.modo === 'gpt').map(([k, v]) => [k, v.mensajes])),
  ...Object.fromEntries(Object.entries(CASOS_325).map(([k, v]) => [k, v.mensajes])),
  MR01: '¿Tienen botella delantera para Loncin LX200ZH?',
  MR02: 'Busco plásticos para CG150',
  MR03: '¿Tienen forro de tanque para Spray?',
  MR04: 'Necesito los plásticos para Loncin Pruss 200',
  MR05: '¿Tienen centro de cloche para TVS Stryker 125?',
  MR06: 'Busco un juego completo de plásticos para CG150',
  MR07: 'Quiero plásticos por unidad para Loncin Pruss 200',
  MR08: 'Busco foro tanque para Spray',
  MR09: ['Necesito los plásticos para Loncin Pruss 200', 'Por unidad', 'La careta sin el foco'],
};
// Pares aislados. A sin índice y B con aprobaciones vigentes; sin respuestas esperadas en el contexto.
const consultasMorla = [
  ['¿Cuánto vale el centro de cloche de la TVS Stryker 125?'],
  ['Para TVS Stryker 125 quiero el centro de clutch completo, ¿hay?'],
  ['Necesito solo el centro de cloche de la Stryker 125, no el completo'],
  ['Quiero plásticos para mi Loncin Pruss 200', 'Por unidad', 'La careta sin foco'],
  ['¿Cuánto me sale el kit de plásticos completo de la Loncin Pruss 200?'],
  ['Busco plásticos por unidad para la Pruss 200', 'El guardalodo delantero blanco'],
  ['¿Venden plásticos para la CG150?', 'El juego completo'],
  ['Necesito el kit de plásticos de CG150, ¿tienen?'],
  ['Quiero plásticos por unidad para CG150', 'Las tapas laterales'],
  ['¿Tienen forro de tanque de Spray?'],
  ['Busco foro tanque para mi Spray, ¿hay disponible?'],
  ['¿El forro de tanque 507 le sirve a mi Spray?'],
  ['¿Tienen la botella delantera de la Loncin LX200ZH?'],
  ['Busco botella delantera derecha para Loncin LX200ZH'],
  ['¿La botella de la Pruss 200 le sirve a la Loncin LX200ZH?'],
];
export const PARES_MORLA = Object.fromEntries(consultasMorla.flatMap((ms, i) =>
  ['A', 'B'].map(m => [m + 'M' + String(i + 1).padStart(2, '0'), ms])));
export const UNIDADES_32 = {
  ineditas32: INEDITAS32.flatMap((g) => [`A-${g.id}`, `B-${g.id}`]),
  casos32: [...CASOS32.map((c) => c.id), ...Object.keys(MORLA_REAL), ...Object.keys(PARES_MORLA), ...UNIDADES_326A],
  conocimiento100: TODAS.map((x) => x.c.id),
  visual32: VISUAL32.map((c) => c.id),
};
// El criterio esperado entra al guardia de aislamiento SOLO si es una frase (≥4 palabras): uno corto («batería», «aceite»,
// «004022») lo escribe el propio cliente o sale del inventario, y bloqueaba sin fuga (EX-0126 V06, EX-0128 D33/D34).
const frase = (e) => (String(e).trim().split(/\s+/).length >= 4 ? [e] : []);
const indice = (filas, tenant = MORLA) => (filas ? indiceConocimiento(filas, { tenant, ahora: ahora0 }) : null);

/** Conocimiento DE PRUEBA trasladado a otra empresa de examen (solo en memoria): el de Morla no aplica al catálogo ficticio. */
export function pruebaPara(tenant) {
  return JSON.parse(JSON.stringify(PRUEBA).split(MORLA).join(tenant));
}

export function planDe32(tipo, clave) {
  if (tipo === 'ineditas32') {
    const [modo, id] = clave.split('-');
    const g = INEDITAS32.find((x) => x.id === id) || INEDITAS321.find((x) => x.id === id); // 3.2.1: las 10 inéditas nuevas (E01–E10)
    return { modo, id, mensajes: g.mensajes, conocimiento: modo === 'B' ? indice(PRUEBA) : null, prohibidos: frase(g.espera) };
  }
  if (tipo === 'casos32') {
    const c = CASOS32.find((x) => x.id === clave);
    return { modo: c.modo, id: c.id, mensajes: c.mensajes, conocimiento: c.modo === 'B' ? indice(VARIANTES.aprobado) : null, prohibidos: frase(c.espera) };
  }
  throw new Error('tipo desconocido ' + tipo);
}

export const contextoCache32 = (plan) => ({ tenant: MORLA, motor: VERSION_MOTOR, conocimiento_version: VERSION_CONOCIMIENTO, afirmaciones: VERSION_AFIRMACIONES, casos: VERSION_CASOS_GPT32,
  conocimiento: huellaConocimiento(plan.conocimiento), inventario: 'real' });

export function prohibidosDe32(plan) {
  const ix = plan.conocimiento;
  const ids = ix ? [...ix.diccionario.map((d) => d.conocimiento_id), ...ix.familias.map((f) => f.id), ...ix.asociaciones.map((a) => a.id), ...ix.compat.map((c) => c.id)] : [];
  return [...new Set([...ids.map(String), IDENTIDAD_LAB, ...(plan.prohibidos || [])].filter((x) => x && x.length >= 6))];
}

export async function correrUnidad32({ tipo, clave, fuente, metadatos, tienda, proveedorDe, aprobado }) {
  const par = tipo === 'casos32' && Object.hasOwn(PARES_MORLA, clave);
  if (par && (clave[0] === 'B') !== !!aprobado) throw new Error('Índice incompatible con el grupo');
  const plan = par ? { modo: clave[0], id: clave, mensajes: PARES_MORLA[clave], conocimiento: aprobado || null }
    : aprobado ? { modo: 'real', id: clave, mensajes: [].concat(MORLA_REAL[clave]), conocimiento: aprobado } : planDe32(tipo, clave);
  const p = proveedorDe(plan);
  const conv = `lab32-${tipo}-${clave}`;
  let estado = estadoInicial2922({ tenant_id: MORLA, conversation_id: conv, canal: 'whatsapp' });
  const historial = [], turnos = [];
  const t0 = Date.now();
  // 3.2.3: un mensaje puede ser texto o { texto, tipo:'image', foto (interpretación SIMULADA ya registrada; no se manda ninguna foto),
  // junto (se contesta junto con el siguiente, como producción con mensajes seguidos), quien:'vendedor' (mensaje humano de la tienda) }.
  const textoDe = (m) => (typeof m === 'string' ? m : m.texto);
  const fotos = [];
  let juntar = false;
  for (const [i, m0] of plan.mensajes.entries()) {
    const m = typeof m0 === 'string' ? { texto: m0 } : m0;
    const texto = m.texto;
    const msg = { id: `${clave}-${i}`, texto, cuando: m.cuando ?? ahora0 + i * 60000, tipo: m.tipo || 'text', tenant_id: MORLA };
    if (m.quien === 'vendedor') { historial.push({ ...msg, quien: 'vendedor' }); juntar = false; turnos.push({ cliente: null, vendedor: texto, decision: null, texto: '', simulado: 'mensaje humano de la tienda (no lo escribe Luna)' }); continue; }
    if (m.foto) fotos.push({ mensaje_id: msg.id, estado: m.foto.estado, resumen: m.foto.resumen, interpretacion: m.foto.estado === 'analizada' ? m.foto.resumen : null, simulada: true });
    if (m.junto) { historial.push({ ...msg, quien: 'cliente' }); juntar = true; turnos.push({ cliente: texto, junto_con_el_siguiente: true, decision: null, texto: '', foto_simulada: m.foto ? m.foto.resumen : null }); continue; }
    const t1 = Date.now();
    const r = await orquestarTurno({ mensaje: msg, historial, conversacion: { id: conv, tenant_id: MORLA, canal: 'whatsapp' }, estado, ahora: msg.cuando, consolidar: juntar || !!m.cuando || undefined, // 3.2.5: los casos con hora real corren como producción (agrupa siempre; sin pausa propia)
      opciones: { revisionEnvio: true, ...(m.cuando ? { pausaHumanaMs: 0 } : {}) },
      ...(fotos.length ? { fotos: fotos.slice(-3) } : {}),
      fuentes: { inventario: fuente, metadatos, sistema: null, tienda, conocimiento: plan.conocimiento }, proveedor: p });
    juntar = false;
    if (p.errorFatal) break;
    estado = r.estado;
    historial.push({ ...msg, quien: 'cliente' });
    // 3.2.3: la MISMA revisión final que hace crm-agente antes de enviar (en producción bloqueó por error «ya tengo la marca y el
    // modelo…»). Lo que no pasa no se «envía» (no entra al historial), igual que en producción.
    const rev = r.texto && r.accion !== 'omitir' ? revisarAntesDeEnviar({ texto: r.texto, historial, ahora: msg.cuando, faltaModelo: !!r.falta_modelo }) : { ok: true };
    if (rev.ok && rev.texto) r.texto = rev.texto;
    if (r.texto && r.accion !== 'omitir' && rev.ok) historial.push({ id: msg.id + '-r', quien: 'luna', cuando: msg.cuando + 20000, texto: r.texto, tipo: 'text' });
    turnos.push({ ...vista(r, plan.conocimiento, plan.mensajes.slice(0, i + 1).map(textoDe), { cliente: texto, ms: Date.now() - t1 }),
      ...(m.foto ? { foto_simulada: m.foto.resumen } : {}),
      aviso: r.aviso ? { id: r.aviso.id, evento: r.aviso.evento, intervencion: r.aviso.intervencion, ...(r.aviso.datos ? { datos: r.aviso.datos } : {}) } : null,
      revision_final: rev.ok ? (rev.ajuste || 'ok') : 'bloqueada: ' + rev.tipo, enviado: !!(r.texto && r.accion !== 'omitir' && rev.ok),
      intervencion: r.intervencion || null, preferencia: r.preferencia || null, correcciones: r.correcciones_orquestador || [],
      ...(r.preferencia_detalle ? { preferencia_detalle: r.preferencia_detalle } : {}), ...(r.motivo_omision ? { motivo_omision: r.motivo_omision } : {}), ...(r.contradiccion_visual ? { contradiccion_visual: r.contradiccion_visual } : {}),
      moto_memoria: r.estado?.motor?.moto ? { texto: r.estado.motor.moto.texto, estado: r.estado.motor.moto.estado, modelo_dicho: r.estado.motor.moto.modelo_dicho || String(r.estado.motor.moto.modelo_texto || '').toUpperCase() || r.estado.motor.moto.modelo || null } : null,
      ...(m.cuando ? { recuperacion: r.recuperacion || null, borradores: r.borradores || [], foto_actual: r.foto_actual || null } : {}),
      alternativas: (r.alternativas || []).map((x) => ({ pieza: x.nombre, reutilizada: !!x.cache, consultas: x.consultas, candidatos: x.candidatos, descartados: x.descartados })) });
  }
  return { proveedor: p, resultado: { tipo, clave, modo: plan.modo, caso: plan.id, mensajes: plan.mensajes, turnos, inventario: 'real (solo lectura)',
    conocimiento: plan.conocimiento ? { huella: huellaConocimiento(plan.conocimiento), filas: plan.conocimiento.total } : null, contexto_cache: contextoCache32(plan), ms: Date.now() - t0 } };
}
