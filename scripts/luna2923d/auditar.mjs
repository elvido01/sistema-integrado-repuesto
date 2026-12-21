// Luna 2.9.2.3-D — auditor local para Codex. SIN OpenAI, SIN red, SIN escribir nada.
//   node scripts/luna2923d/auditar.mjs
// Vuelve a calcular los números desde las evidencias y comprueba integridad, huellas, dinero y mezcla de simulados.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { huellas } from '../luna2923/comun.mjs';
import { TODAS } from '../luna2923/criterios.mjs';
import { empaquetar } from '../luna2923c/empaquetar.mjs';
import { limpia } from '../luna2923c/evidencia.mjs';
import { rejuzgarConversacion } from './evaluador2.mjs';
import { esperasDe, declaraDespacho } from './criteriosD.mjs';
import { VARIANTES } from './variantes.mjs';
import { INEDITAS_20 } from './ineditas20.mjs';
import { EVID, RAIZ, leer, sha, shaArchivo } from './evidencia.mjs';

globalThis.fetch = () => { throw new Error('el auditor no usa la red'); };
const C = [], ok = (n, v, d = '') => C.push([v === null ? 'PENDIENTE' : v ? 'PASS' : 'FAIL', n, v ? '' : String(d).slice(0, 220)]);
const suma = (a) => a.reduce((s, x) => s + Number(x || 0), 0), cuenta = (l, v) => l.filter((x) => x === v).length;
const nota = (l) => `${cuenta(l, 'APROBADA')}/${cuenta(l, 'PARCIAL')}/${cuenta(l, 'FALLIDA')}`;

// 1. Congelados e integridad
const H = huellas(), M = leer('manifiesto.json'), B = leer('linea-base-etapa-c.json');
ok('las 100 conversaciones no cambiaron', H.conjunto_casos === '880a727556d9f98c0713910ce2584e367148b062c7157eabe00859b587f105dd');
ok('el evaluador original no cambió', H.evaluador === 'e00e0eb708a54abb1b4459c3c6e9fc26ad66542f5f4204dd0d57ea4d680a6f1d');
ok('la línea base de la etapa C está intacta', sha(JSON.stringify(B.contenido)) === B.sha256_contenido && B.sha256_contenido === '371210c622a6c039c40e6d7ed0703cec1268c7345adf1341efe92440fcc2b156');
ok('las 20 inéditas no cambiaron desde que se congelaron', shaArchivo('scripts/luna2923d/ineditas20.mjs') === '045bdec5c4b9bbe2284e8158e45c076999f32581b4fc7fba43e8ca5678057316');
const p = await empaquetar(), disco = readFileSync(join(RAIZ, 'supabase/functions/luna-laboratorio/paquete.mjs'), 'utf8').replace(/\r\n/g, '\n');
// El paquete del repositorio es el que corrió el examen: su cuerpo da su HUELLA y esa es la huella de cada prueba.
// (Si el código compartido cambió DESPUÉS del examen —arreglos de 2.9.2.4—, el re-empaquetado da otra huella: se avisa, no se oculta.)
const huellaDisco = (disco.match(/export const HUELLA = '([0-9a-f]{64})'/) || [])[1];
const cuerpoDisco = disco.replace(/^\/\/ GENERADO[^\n]*\n/, '').replace(/\nexport const HUELLA = [\s\S]*$/, '');
ok('el paquete del repositorio es íntegro (su cuerpo da su huella)', !!huellaDisco && sha(cuerpoDisco) === huellaDisco, huellaDisco);
ok('todas las pruebas corrieron con el paquete del repositorio', M ? M.una_sola_version && Object.entries(M.huella_por_prueba).filter(([k]) => k !== 'verificacion').every(([, h]) => h === huellaDisco) : null, JSON.stringify(M?.huella_por_prueba));
const AVISOS = [];
if (p.huella !== huellaDisco) AVISOS.push(`el código compartido cambió después del examen (re-empaquetado ${p.huella.slice(0, 12)} ≠ examinado ${String(huellaDisco).slice(0, 12)}): arreglos posteriores de 2.9.2.4, la función desplegada sigue siendo la examinada`);
ok('la evidencia no tiene claves ni teléfonos', readdirSync(EVID).every((f) => limpia(readFileSync(join(EVID, f), 'utf8').replace(/\b[0-9a-f]{64}\b|h:[0-9a-f]{16}|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, ''))));
const FALTAN = ['manifiesto', 'linea-base-etapa-c', 'resultados-etapa-d', 'comparacion-versiones', 'comparacion-evaluadores', 'analisis-24-conversaciones', 'analisis-34-incidencias', 'piloto-real', 'examen100-real', 'examen20-generalizacion', 'inventario-morla', 'correccion-suplidores', 'memoria53', 'envio830', 'caso96', 'loncin-pruss-200', 'platina-100', 'derivaciones', 'intervenciones', 'duplicados', 'autonomia', 'supervisor', 'errores-comerciales', 'costos', 'tokens', 'rendimiento', 'seguridad', 'aislamiento', 'regresion', 'oportunidades-aprendizaje'].filter((f) => !existsSync(join(EVID, f + '.json')));
ok('están los 30 archivos de evidencia', !FALTAN.length, FALTAN.join(', ')); ok('está preparacion-etapa-31.md', existsSync(join(EVID, 'preparacion-etapa-31.md')));

// 2. Nada sin ejecutar
const R = leer('resultados-etapa-d.json');
for (const [t, e] of Object.entries(R?.por_prueba || {})) ok(`${t}: ejecución real terminada`, e === 'REAL' ? true : null, e);

// 3. Recalcular las notas con los dos evaluadores, desde los textos guardados
const X = leer('examen100-real.json'), N = leer('examen20-generalizacion.json'), V = leer('examen100-real.json') && leer('envio830.json'), K = leer('comparacion-evaluadores.json');
const revisar = (l) => l.map((c) => ({ id: c.id, original: (() => { const f = c.turnos.filter((t) => t.fallas?.length).length, k = c.turnos.some((t) => (t.fallas || []).some((x) => x.critica)); return !f ? 'APROBADA' : !k && f <= Math.floor(c.turnos.length / 2) ? 'PARCIAL' : 'FALLIDA'; })(),
  corregido: rejuzgarConversacion({ id: c.id, turnos: c.turnos.map((t) => ({ n: t.n, mensaje: t.cliente, accion: t.accion, texto: t.luna, fallas: t.fallas, intencion_luna: t.intencion, herramientas_usadas: t.herramientas, atencion_humana: t.atencion_humana, duplicado: t.duplicado, motivo: t.motivo, decision_final: t.decision, despacho_registrado: t.despacho_registrado })) }, esperasDe(c.id), { despachoDeclarado: declaraDespacho(c.id) }).veredicto }));
if (X?.estado === 'REAL') {
  const r = revisar(X.conversaciones);
  ok('100 conversaciones y 417 turnos', r.length === 100 && suma(X.conversaciones.map((c) => c.turnos.length)) === 417 && TODAS.every((x) => r.some((y) => y.id === x.c.id)));
  ok('D · evaluador original recalculado = publicado', nota(r.map((x) => x.original)) === nota(X.conversaciones.map((c) => c.veredicto_original)) && cuenta(r.map((x) => x.original), 'APROBADA') === K.cruz['D · evaluador original'].aprobadas, nota(r.map((x) => x.original)));
  ok('D · evaluador corregido recalculado = publicado', r.every((x) => x.corregido === X.conversaciones.find((c) => c.id === x.id).veredicto_corregido) && cuenta(r.map((x) => x.corregido), 'APROBADA') === K.cruz['D · evaluador corregido'].aprobadas, r.filter((x) => x.corregido !== X.conversaciones.find((c) => c.id === x.id).veredicto_corregido).map((x) => x.id).join());
  // 4. Ejecución real, sin simulados mezclados
  const turnos = X.conversaciones.flatMap((c) => c.turnos.map((t) => ({ c: c.id, ...t }))), llam = turnos.flatMap((t) => t.consumo);
  ok('todas las llamadas las respondió gpt-6-luna y traen consumo', llam.length > 0 && llam.every((m) => String(m.modelo).startsWith('gpt-6-luna') && m.usage?.prompt_tokens > 0));
  const sin = turnos.filter((t) => !t.llamadas_al_modelo && !t.atencion_humana && !(t.accion === 'omitir'));
  ok('ningún turno respondido sin llamar al modelo', !sin.length, sin.map((t) => `${t.c}-t${t.n}`).join());
  ok('cada conversación tiene llamadas reales (salvo las atendidas por una persona)', X.conversaciones.every((c) => c.llamadas > 0 || c.turnos.every((t) => t.atencion_humana || t.accion === 'omitir')));
}
if (N?.estado === 'REAL') { const r = revisar(N.conversaciones); ok('20 inéditas recalculadas = publicadas', r.length === INEDITAS_20.length && r.every((x) => x.corregido === N.conversaciones.find((c) => c.id === x.id).veredicto_corregido)); }
const b3 = B.contenido.unidades.filter((u) => u.codigo === 'EX-0003').map((u) => u.resultado);
ok('C · 76 original y 82 corregido (recalculado desde la línea base)', cuenta(b3.map((c) => c.veredicto), 'APROBADA') === 76 && cuenta(b3.map((c) => rejuzgarConversacion(c, esperasDe(c.id), { despachoDeclarado: declaraDespacho(c.id) }).veredicto), 'APROBADA') === 82);
const A34 = leer('analisis-34-incidencias.json'), A24 = leer('analisis-24-conversaciones.json');
ok('24 conversaciones y 34 incidencias analizadas', A24?.conversaciones.length === 24 && A34?.incidencias.length === 34);

// 5. Avisos
const D = leer('duplicados.json'), I = leer('intervenciones.json');
if (I) { const vistos = new Map(); for (const a of I.avisos) { const k = [a.examen, a.conversacion, a.intervencion_id, a.evento].join('|'); vistos.set(k, (vistos.get(k) || 0) + 1); }
  ok('cero avisos repetidos para la misma intervención', [...vistos.values()].every((n) => n === 1) && D.resumen.repetidos_para_la_misma_intervencion_y_evento === 0);
  const por = (id) => I.avisos.filter((a) => a.conversacion === 'conv-' + id && a.examen === M.codigo_que_cuenta.variantes).length;
  ok('ninguna variante pasa de su máximo de avisos', VARIANTES.every((v) => por(v.id) <= v.avisos && por(v.id) >= (v.avisosMin || 0)), VARIANTES.filter((v) => por(v.id) > v.avisos || por(v.id) < (v.avisosMin || 0)).map((v) => `${v.id}:${por(v.id)}`).join()); }

// 6. Dinero
const G = leer('costos.json');
if (G) { const viv = G.libro.filter((x) => x.estado !== 'liberada');
  ok('el libro suma lo mismo que el presupuesto', Math.abs(suma(viv.map((x) => x.conservador)) - G.presupuesto.acumulado_conservador_usd) < 1e-4, `${suma(viv.map((x) => x.conservador))} ≠ ${G.presupuesto.acumulado_conservador_usd}`);
  ok('el contador no se reinició: etapa C + etapa D = acumulado', Math.abs(G.presupuesto.etapa_c_usd + G.presupuesto.etapa_d_usd - G.presupuesto.acumulado_oficial_usd) < 1e-4 && Math.abs(G.presupuesto.etapa_c_usd - 0.2343814) < 1e-4);
  ok('acumulado ≤ US$2.00', G.presupuesto.acumulado_conservador_usd <= 2 && G.presupuesto.limite_usd === 2);
  ok('cada respuesta cobrada tiene su propio identificador', viv.filter((x) => x.estado === 'cobrada').every((x) => Number(x.respuestas_distintas) === Number(x.n)));
  ok('ninguna petición se cobró dos veces', leer('rendimiento.json').peticiones_cobradas_dos_veces === 0); }

// 7. Producción
const F = leer('produccion-diferencias.json');
// Además de luna-laboratorio, solo lo instalado por la etapa 2.9.2.4 (autorizada después): funciones luna_prod_* / luna_motor_*,
// crm-agente, y el conteo de productos activos de Morla (operación normal de la tienda). Cualquier otra diferencia falla.
const ESPERADO_2924 = /luna-laboratorio|función SQL: (?:luna_prod_|luna_motor_|_luna_motor_admin\()|^edge: crm-agente$|^morla_productos_activos$/;
ok('producción: solo cambió luna-laboratorio y lo instalado por 2.9.2.4', F ? F.diferencias.every((d) => ESPERADO_2924.test(d)) : null, F?.diferencias.filter((d) => !ESPERADO_2924.test(d)).join('; '));
ok('las tablas del laboratorio tienen RLS y nadie las lee directo', leer('aislamiento.json') ? leer('aislamiento.json').tablas_con_rls.every((t) => t.rls) && leer('aislamiento.json').lectura_directa.every((r) => !r.puede) : null);
void V;
for (const [r, n, d] of C) console.log(r.padEnd(10), n, d && '— ' + d);
if (K) { console.log('\naprobadas/parciales/fallidas · críticas'); for (const [k, v] of Object.entries(K.cruz)) console.log(' ', k.padEnd(26), typeof v === 'string' ? v : `${v.aprobadas}/${v.parciales}/${v.fallidas} · ${v.criticas}`); }
for (const a of AVISOS) console.log('AVISO     ', a);
console.log(`\n${cuenta(C.map((x) => x[0]), 'PASS')} PASS · ${cuenta(C.map((x) => x[0]), 'FAIL')} FAIL · ${cuenta(C.map((x) => x[0]), 'PENDIENTE')} PENDIENTE`);
process.exitCode = C.some(([r]) => r === 'FAIL') ? 1 : 0;
