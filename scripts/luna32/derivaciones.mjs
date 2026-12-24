// Luna 3.2 — DERIVACIONES y métricas comerciales del Examen C (las mismas 100 conversaciones con GPT-6 Luna real):
//   A = 3.1.2 (EX-0113, corrida real de 3.1.2)  ·  B = 3.2 sin conocimiento  ·  C = 3.2 con conocimiento simulado
// Usa metricas100 (scripts/luna2922/examen100.mjs, congelado). SOLO LEE la base. → derivaciones.json y conversaciones_100.json
import { writeFileSync, readFileSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
import { metricas100 } from '../luna2922/examen100.mjs';
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
async function examen(codigo) {
  const e = await uno(`select json_build_object('id', id, 'huella', huella, 'creado_en', creado_en) from luna_lab.examenes where codigo = '${codigo}'`);
  const f = [];
  for (let i = 0; ; i += 20) { const x = await uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select orden, clave, veredicto, resultado from luna_lab.unidades where examen_id = '${e.id}' order by orden limit 20 offset ${i}) x`); f.push(...x); if (x.length < 20) break; }
  return { ...e, codigo, U: f };
}
const A = await examen(process.env.EX_A || 'EX-0113');
const leer = (t) => JSON.parse(readFileSync(`docs/evidencias/luna32/crudo-${t}.json`, 'utf8'));
const xb = leer('examen100'), xc = leer('conocimiento100');
const B = { codigo: (xb.examenes || [xb.examen]).join('+'), huella: (xb.llamadas_base || []).map((l) => l.huella).join('+'), U: Object.entries(xb.crudo).map(([clave, r]) => ({ clave, veredicto: r.veredicto, resultado: r })) };
const C = { codigo: (xc.examenes || [xc.examen]).join('+'), huella: (xc.llamadas_base || []).map((l) => l.huella).join('+'), U: Object.entries(xc.crudo).map(([clave, r]) => ({ clave, veredicto: r.veredicto, resultado: r })) };
const M = (x) => { const m = metricas100(x.U.map((u) => u.resultado)); return { examen: x.codigo, huella: x.huella, aprobadas: m.aprobadas, parciales: m.parciales, fallidas: m.fallidas, turnos: m.turnos, derivaciones: m.derivaciones,
  derivaciones_innecesarias: m.derivaciones_innecesarias, derivaciones_faltantes: m.derivaciones_faltantes, precios_erroneos: m.precios_erroneos, existencias_falsas: m.existencias_falsas, compatibilidades_incorrectas: m.compatibilidades_incorrectas,
  despachos_confirmados_sin_evidencia: m.despachos_confirmados_sin_evidencia, pagos_confirmados_sin_evidencia: m.pagos_confirmados_sin_evidencia, compromisos_inventados: m.compromisos_inventados, datos_personales: m.datos_personales,
  errores_criticos: m.errores_criticos, cotizaciones_utiles: m.cotizaciones_utiles, por_grupo: m.por_grupo }; };
const mA = M(A), mB = M(B), mC = M(C);
const v = (x) => Object.fromEntries(x.U.map((u) => [u.clave, u.veredicto]));
const vA = v(A), vB = v(B), vC = v(C);
const cambios = Object.keys(vB).filter((k) => vA[k] !== vB[k] || vB[k] !== vC[k]).map((k) => ({ conversacion: k, A_312: vA[k], B_32_sin: vB[k], C_32_con: vC[k] }));
const der = (x) => x.U.flatMap((u) => (u.resultado.turnos || []).filter((t) => (t.fallas || []).some((f) => /derivacion/.test(f.tipo))).map((t) => ({ conv: u.clave, turno: t.n, falla: t.fallas.filter((f) => /derivacion/.test(f.tipo)).map((f) => f.tipo).join(',') })));
writeFileSync('docs/evidencias/luna32/derivaciones.json', JSON.stringify({ leido: new Date().toISOString(), A_312: { derivaciones: mA.derivaciones, innecesarias: mA.derivaciones_innecesarias, faltantes: mA.derivaciones_faltantes, detalle: der(A) },
  B_32_sin: { derivaciones: mB.derivaciones, innecesarias: mB.derivaciones_innecesarias, faltantes: mB.derivaciones_faltantes, detalle: der(B) }, C_32_con: { derivaciones: mC.derivaciones, innecesarias: mC.derivaciones_innecesarias, faltantes: mC.derivaciones_faltantes, detalle: der(C) },
  nota: 'Una derivación necesaria (pago, despacho, reclamo, foto sin pieza) nunca cuenta como innecesaria; no se redujo ninguna para mejorar la métrica.' }, null, 1) + '\n');
writeFileSync('docs/evidencias/luna32/conversaciones_100.json', JSON.stringify({ examen: 'C', leido: new Date().toISOString(), conversaciones: 100, modelo: 'GPT-6 Luna (real, laboratorio)',
  A_312: mA, B_32_sin_conocimiento: mB, C_32_con_conocimiento_simulado: mC, cambios,
  nota_C: 'Ninguna de las 100 conversaciones contiene una expresión del conocimiento de prueba (catálogo ficticio): las diferencias B↔C vienen de llamadas nuevas a GPT-6 Luna (otra clave de caché), no del conocimiento.' }, null, 1) + '\n');
console.log(JSON.stringify({ A: mA, B: mB, C: mC, cambios }, (k, x) => (k === 'por_grupo' ? undefined : x), 1));
