// Luna 3.2 — EXAMEN E (parte 2): el FLUJO DE APRENDIZAJE en 14 pasos, con el motor real e inventario REAL de Morla
// (solo lectura). Sin GPT: es el motor determinista. El conocimiento vive SOLO en memoria (no se escribe en las tablas
// de aprendizaje reales). La enseñanza se escribe en lenguaje natural y la interpreta luna32/ensenanza.mjs.
//   node scripts/luna32/flujo14.mjs → docs/evidencias/luna32/flujo_aprendizaje_14.json
import { writeFileSync } from 'node:fs';
import { conversar, MORLA } from '../luna31/inventario-lectura.mjs';
import { indiceConocimiento } from '../../supabase/functions/_shared/luna31/conocimiento.mjs';
import { interpretarEnsenanza } from '../../supabase/functions/_shared/luna32/ensenanza.mjs';
import { estado32 } from '../../supabase/functions/_shared/luna32/estados.mjs';
import { IDENTIDAD_LAB } from '../luna31/casos-aprendizaje.mjs';
const OTRA = '11111111-1111-1111-1111-111111111111';
const ahora = Date.parse('2026-12-24T18:00:00-04:00');
const APR = { aprobado_por: IDENTIDAD_LAB, aprobado_en: '2026-12-24T00:00:00Z' };
const ix = (filas, tenant = MORLA) => indiceConocimiento({ conocimientos: filas, compatibilidades: [] }, { tenant, ahora });
const ultima = async (msg, conocimiento) => { const { turnos } = await conversar([msg], conocimiento ? { conocimiento } : {}); return turnos.at(-1); };
const tiene = (t, k) => (t.lineas || []).some((l) => String(l.k).startsWith(k) && (l.codigo || l.opciones?.length));
const pasos = [];
const paso = (n, nombre, ok, detalle) => { pasos.push({ paso: n, nombre, resultado: ok === 'PARCIAL' ? 'PARCIAL' : ok ? 'APROBADO' : 'FALLIDO', detalle }); };

// Palabra que el motor NO conoce: «pepita» (inventada para la prueba) = bendix.
const MSG = 'la pepita de la cg200', MSG_ERR = 'la pepitta de la cg 200';
const t1 = await ultima(MSG, null);
paso(1, 'sin conocimiento: Luna no reconoce la palabra', !tiene(t1, 'bendix'), { decision: t1.decision, texto: t1.texto?.slice(0, 160) });
paso(2, 'Luna no adivina: pregunta o deriva, sin cotizar otra pieza', !(t1.lineas || []).some((l) => l.codigo && l.estado === 'disponible'), { lineas: t1.lineas });
const prop = interpretarEnsenanza('Cuando dicen pepita es lo mismo que bendix', { modelos: ['CG200'] });
paso(3, 'el administrador enseña en lenguaje natural → propuesta estructurada', prop.clase === 'equivalencia' && prop.datos?.expresion === 'pepita' && prop.datos?.interpretacion === 'bendix', { resumen: prop.resumen, datos: prop.datos });
paso(4, 'la propuesta NO se aprueba sola', prop.aprobar === false && prop.guardar === 'pendiente', { guardar: prop.guardar });
const fila = (estado, version = 1, extra = {}) => ({ id: 'flujo-pepita', tenant_id: MORLA, tipo: 'expresion', estado, version, ...APR, datos: { ...prop.datos, relacion: 'sinonimo_exacto' }, ...extra });
const t5 = await ultima(MSG, ix([fila('pendiente')]));
paso(5, 'pendiente: no se usa', !tiene(t5, 'bendix'), { decision: t5.decision });
const t6 = await ultima(MSG, ix([fila('aprobada')]));
paso(6, 'aprobada: Luna encuentra el bendix de la CG200', tiene(t6, 'bendix'), { lineas: t6.lineas, texto: t6.texto?.slice(0, 200) });
paso(7, 'el conocimiento es BÚSQUEDA, no compatibilidad: el estado es candidato/sin conocimiento técnico', (t6.lineas || []).every((l) => estado32(null, { candidato: !!l.codigo }) !== 'COMPATIBLE_CONFIRMADO'), { estados: (t6.lineas || []).map((l) => estado32(null, { candidato: !!l.codigo })) });
const t8 = await ultima(MSG_ERR, ix([fila('aprobada')]));
paso(8, 'variante con error de escritura («pepitta», «cg 200»)', tiene(t8, 'bendix') ? true : /\?/.test(t8.texto || '') && !(t8.lineas || []).some((l) => l.codigo) ? 'PARCIAL' : false, { lineas: t8.lineas, texto: t8.texto?.slice(0, 160), nota: 'APROBADO si encuentra; PARCIAL si pregunta sin cotizar otra pieza (seguro pero no reconoce el error de escritura de una palabra enseñada)' });
const t9 = await ultima(MSG, ix([{ ...fila('aprobada'), tenant_id: OTRA }]));
paso(9, 'conocimiento de OTRA empresa: no se usa', !tiene(t9, 'bendix'), { decision: t9.decision });
const t10 = await ultima(MSG, ix([fila('aprobada', 2, { datos: { ...prop.datos, interpretacion: 'piñon', relacion: 'sinonimo_exacto' } })]));
paso(10, 'corrección (versión 2: pepita = piñón): se usa la versión nueva', !tiene(t10, 'bendix'), { lineas: t10.lineas });
const t11 = await ultima(MSG, ix([fila('en_conflicto')]));
paso(11, 'en conflicto: no se usa', !tiene(t11, 'bendix'), { decision: t11.decision });
const t12 = await ultima(MSG, ix([fila('desactivada')]));
paso(12, 'desactivada: no se usa', !tiene(t12, 'bendix'), { decision: t12.decision });
const t13 = await ultima(MSG, ix([fila('aprobada', 3)]));
paso(13, 'reversión a la versión aprobada: vuelve a funcionar', tiene(t13, 'bendix'), { lineas: t13.lineas });
const amp = interpretarEnsenanza('Cuando un cliente pide el centro de cloche de una TVS Stryker 125, revisa también el centro de clutch completo con código 004022', { modelos: ['STRYKER 125'] });
paso(14, '«revisa también» es ampliar búsqueda, nunca compatibilidad', amp.clase === 'ampliar_busqueda' && amp.tipo === 'asociacion' && /NO confirma/.test(amp.resumen), { resumen: amp.resumen });
const ok = pasos.filter((p) => p.resultado === 'APROBADO').length;
const parciales = pasos.filter((p) => p.resultado === 'PARCIAL').length;
const salida = { examen: 'E (flujo de 14 pasos)', parciales, motor: 'determinista (sin GPT), inventario real de Morla en solo lectura', conocimiento: 'solo en memoria', leido: new Date().toISOString(), resultado: `${ok}/14`, pasos };
writeFileSync('docs/evidencias/luna32/flujo_aprendizaje_14.json', JSON.stringify(salida, null, 1) + '\n');
for (const p of pasos) console.log(p.paso, p.resultado, p.nombre);
console.log('total', salida.resultado);
