// Luna 3.1.2-B/3.2 — arma las evidencias obligatorias a partir de lo exportado (crudo-*.json) y de la base (SOLO LECTURA).
//   node scripts/luna32/exportar32.mjs && node scripts/luna32/derivaciones.mjs && node scripts/luna32/evidencias32.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
const DIR = 'docs/evidencias/luna32';
const DESDE = process.env.DESDE || '2026-12-24T22:31:00Z';
const INICIO = { gastado_conservador: 1.13688354, gastado_oficial: 1.00636388, llamadas: 5798, limite: 2, nota: 'saldo al empezar 3.1.2-B/3.2 (verificado antes de gastar)' };
const J = (f) => (existsSync(`${DIR}/${f}`) ? JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) : null);
const W = (f, o) => writeFileSync(`${DIR}/${f}`, JSON.stringify({ generado: new Date().toISOString(), ...o }, null, 1) + '\n');
const crudo = (t) => J(`crudo-${t}.json`);
const seg = (t) => J(`crudo-${t}-segunda.json`);
const tot = (x) => x?.evaluacion?.totales || x?.evaluacion?.veredictos || null;

// 1. Inéditas (Examen D)
const d = crudo('ineditas32');
W('conversaciones_ineditas_50.json', { examen: 'D', congelado: 'scripts/luna32/congelados32.huella.json (commit 51b6a5c2e, antes de correr)', regla: 'primer resultado de cada unidad',
  examenes: d?.examenes, origen_por_examen: d?.origen_por_examen, estado: d?.estado, totales: tot(d), criticos: d?.evaluacion?.criticos, casos: d?.evaluacion?.casos,
  nota_mezcla: 'Las unidades de EX-0128 (paquete e66e827a730e) se conservan como primer resultado; las que el guardia de aislamiento bloqueó por un falso positivo (D33/D34) y las pendientes salieron de EX-0146 (paquete 441b0534eabc, con el arreglo de «sport» en moto.mjs). Ver informe §8.' });

// 2. Aprendizaje antes/después (Examen E)
const a54 = crudo('aprendizaje54'), f14 = J('flujo_aprendizaje_14.json');
W('aprendizaje_antes_despues.json', { examen: 'E', referencia_311: { A: 28, B: 52 }, referencia_312: { A: 35, B: 50 }, aprendizaje54_32: tot(a54), examenes: a54?.examenes, origen: a54?.origen_por_examen,
  segunda: seg('aprendizaje54') ? { examen: seg('aprendizaje54').examen, totales: tot(seg('aprendizaje54')) } : null,
  ex_0122_312b: 'EX-0122 (3.1.2, bloqueado en 3.1.2) completado 105/105 con la identidad técnica del laboratorio, sin sesión humana (ver crudo en la base)',
  flujo_14: f14 ? { resultado: f14.resultado, parciales: f14.parciales, pasos: f14.pasos.map((p) => ({ paso: p.paso, nombre: p.nombre, resultado: p.resultado })) } : null, casos: a54?.evaluacion?.casos || a54?.evaluacion });

// 3. Compromisos (8:30 y variantes)
const env = crudo('envio830'), mem = crudo('memoria');
W('memoria_compromisos.json', { envio830: { examenes: env?.examenes, totales: tot(env), casos: Object.entries(env?.crudo || {}).map(([k, r]) => ({ escenario: k, comprobaciones: r.comprobaciones })) },
  segunda_envio830: seg('envio830') ? tot(seg('envio830')) : null,
  memoria: { examenes: mem?.examenes, totales: tot(mem) },
  examen100_grupos: J('conversaciones_100.json')?.B_32_sin_conocimiento?.por_grupo || null });

// 4. Visual (Examen F)
const v = crudo('visual32'), v2 = seg('visual32');
W('reconocimiento_visual.json', { examen: 'F', fotos: 'reales del catálogo de Morla (públicas), NO de clientes', congelado: 'scripts/luna32/congelados32.huella.json',
  primera: { examenes: v?.examenes, totales: tot(v), casos: v?.evaluacion?.casos }, segunda: v2 ? { examen: v2.examen, nota: 'tras rotular las imágenes (visual-32.2); NO reemplaza a la primera', totales: tot(v2), casos: v2.evaluacion?.casos } : null,
  no_ejecutado: ['fotos de clientes (0 autorizadas)', 'moto completa', 'personas / documentos / comprobantes / capturas (solo pruebas puras, sin GPT)'] });

// 5. Regresión (Examen A)
const TIPOS = ['piloto', 'casos32', 'stryker312', 'compat312', 'morla', 'envio830', 'aprendizaje54', 'integral311', 'generalizacion312', 'examen20', 'variantes', 'memoria', 'generalizacion20', 'stryker311', 'examen100', 'conocimiento100'];
W('resultados_regresion.json', { examen: 'A', regla: 'primer resultado; la segunda corrida se muestra aparte', tipos: Object.fromEntries(TIPOS.map((t) => { const x = crudo(t), s = seg(t);
  return [t, { examenes: x?.examenes, estado: x?.estado, completadas: x?.completadas, totales: tot(x), segunda: s ? { examen: s.examen, totales: tot(s) } : null }]; })),
  deterministas: { compat200: J('compatibilidad_200.json')?.totales || null, motor311: J('compatibilidad_200_motor311.json')?.totales || null, motor312: J('compatibilidad_200_motor312.json')?.totales || null, motor312b: J('compatibilidad_200_motor312b.json')?.totales || null },
  vitest: '2620/2620 (24/12/2026, después de los arreglos)' });

// 6. Costos
const q = async (c) => (await sql(c)) || [];
const presu = (await q(`select limite_usd, gastado_usd, gastado_oficial_usd, llamadas from luna_lab.presupuestos where etapa = '2.9.2.3-C'`))[0];
const porTipo = await q(`select e.tipo, count(*) filter (where l.estado = 'cobrada') cobradas, count(*) filter (where l.estado <> 'cobrada') otras, round(coalesce(sum(l.costo_oficial_usd) filter (where l.estado = 'cobrada'), 0), 6) oficial,
  round(coalesce(sum(l.costo_usd) filter (where l.estado = 'cobrada'), 0), 6) conservador, coalesce(sum((l.usage->>'prompt_tokens')::numeric) filter (where l.estado = 'cobrada'), 0) entrada,
  coalesce(sum((l.usage->'prompt_tokens_details'->>'cached_tokens')::numeric) filter (where l.estado = 'cobrada'), 0) en_cache, coalesce(sum((l.usage->>'completion_tokens')::numeric) filter (where l.estado = 'cobrada'), 0) salida
  from luna_lab.llamadas l join luna_lab.examenes e on e.id = l.examen_id where e.creado_en >= '${DESDE}' group by 1 order by 4 desc`);
const porFase = await q(`select l.fase, count(*) filter (where l.estado = 'cobrada') cobradas, round(coalesce(sum(l.costo_oficial_usd) filter (where l.estado = 'cobrada'), 0), 6) oficial
  from luna_lab.llamadas l join luna_lab.examenes e on e.id = l.examen_id where e.creado_en >= '${DESDE}' group by 1 order by 3 desc`).catch(() => []);
const modelos = await q(`select distinct l.modelo_respuesta from luna_lab.llamadas l join luna_lab.examenes e on e.id = l.examen_id where e.creado_en >= '${DESDE}' and l.modelo_respuesta is not null`);
W('costos.json', { inicio: INICIO, ahora: { limite: Number(presu.limite_usd), gastado_conservador: Number(presu.gastado_usd), gastado_oficial: Number(presu.gastado_oficial_usd), llamadas: presu.llamadas },
  etapa: { conservador: +(Number(presu.gastado_usd) - INICIO.gastado_conservador).toFixed(8), oficial: +(Number(presu.gastado_oficial_usd) - INICIO.gastado_oficial).toFixed(8), llamadas: presu.llamadas - INICIO.llamadas },
  restante: +(Number(presu.limite_usd) - Number(presu.gastado_usd)).toFixed(8), contador_reiniciado: false, por_tipo: porTipo, por_fase: porFase, modelos: modelos.map((m) => m.modelo_respuesta),
  piloto_costo: 'EX-0124/EX-0125/EX-0143: US$0 (las 5 conversaciones del piloto ya estaban en la caché); proyección con el costo medido sin caché de corridas anteriores (examen100 US$0.111–0.113 / 100; piloto US$0.0070–0.0072 / 5).',
  proyeccion_previa: { total: 0.56, examen100: 0.113, conocimiento100: 0.115, ineditas32: 0.12, casos32: 0.02, visual32: 0.02, regresion: 0.17 } });
console.log('evidencias escritas');
