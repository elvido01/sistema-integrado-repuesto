// Junta la evidencia de pruebas 2.8.1/2.8.2 (sin volver a correr nada):
//   - pruebas-unitarias.json   ← salida JSON de vitest (ruta como argumento)
//   - pruebas-integracion.json ← todas las baterías del banco (las previas
//                                 2.7 / 2.7.7 recién corridas + la nueva)
//   - examen-hermes.json       ← 57 (2.7) + 103 (2.7.7) + extensión 2.8.1/2.8.2
//   node scripts/luna2812/resumen-pruebas.mjs <vitest.json>
// Las baterías previas escriben su evidencia en docs/evidencias/luna27 y
// luna277; este script la LEE (y luego se restaura la original con git).
import { readFileSync, writeFileSync } from 'node:fs';

const leer = (p) => JSON.parse(readFileSync(p, 'utf8'));
const dir = 'docs/evidencias/luna2812';
const ahora = new Date().toISOString();

const vt = leer(process.argv[2]);
const archivos = vt.testResults.map((f) => ({
  archivo: f.name.replace(/\\/g, '/').replace(/^.*\/tests\//, 'tests/'),
  pruebas: f.assertionResults.length,
  aprobadas: f.assertionResults.filter((a) => a.status === 'passed').length,
}));
writeFileSync(`${dir}/pruebas-unitarias.json`, JSON.stringify({
  generado: ahora, herramienta: 'vitest (npx vitest run)',
  total: vt.numTotalTests, aprobadas: vt.numPassedTests, fallidas: vt.numFailedTests, archivos: archivos.length,
  nuevas_2812: archivos.filter((a) => a.archivo === 'tests/lunaCaja.test.js'),
  fallidas_detalle: vt.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status !== 'passed')
    .map((a) => ({ prueba: a.fullName, error: String(a.failureMessages?.[0] || '').slice(0, 200) }))),
}, null, 1) + '\n');

const i27 = leer('docs/evidencias/luna27/integracion.json');
const e27 = leer('docs/evidencias/luna27/examen-seguimiento.json');
const e277 = leer('docs/evidencias/luna277/examen-hermes.json');
const i277 = leer('docs/evidencias/luna277/pruebas-integracion.json');
const n2812 = leer(`${dir}/pruebas-integracion-2812.json`);
const ex2812 = leer(`${dir}/examen-hermes-2812.json`);
const cnt = (x) => ({ total: x.total ?? x.resultados?.length, aprobadas: x.aprobadas ?? x.aprobados ?? x.ok ?? x.resultados?.filter((r) => r.ok).length });
const baterias = {
  'probar-seguimiento-luna (2.7)': cnt(i27),
  'probar-luna277 (2.7.7)': cnt(i277),
  'probar-luna2812 (2.8.1/2.8.2)': { total: n2812.total, aprobadas: n2812.aprobadas, por_grupo: n2812.por_grupo },
};
const previas = cnt(i27).total + cnt(i277).total;
writeFileSync(`${dir}/pruebas-integracion.json`, JSON.stringify({
  generado: ahora, motor: 'PostgreSQL 17 embebido (aislado, temporal) + proveedor de mensajería falso',
  nota: `Las ${previas} pruebas previas (2.7 + 2.7.7) corren ahora con la 2.8.1/2.8.2 instalada. Ajustes por cambios que pide la especificación: ver el informe §27.`,
  baterias,
  total: Object.values(baterias).reduce((s, b) => s + b.total, 0),
  aprobadas: Object.values(baterias).reduce((s, b) => s + b.aprobadas, 0),
  conteo_categorias_2812: n2812.conteo_categorias, envios_reales: 0, llamadas_ia: 0,
}, null, 1) + '\n');

const exs = { '2.7': cnt(e27), '2.7.7': cnt(e277), '2.8.1/2.8.2': { total: ex2812.total, aprobadas: ex2812.aprobados, por_etiqueta: ex2812.por_etiqueta } };
writeFileSync(`${dir}/examen-hermes.json`, JSON.stringify({
  generado: ahora, examen: 'Hermes · seguimiento comercial de Luna (2.7 + 2.7.7 + 2.8.1/2.8.2)',
  nota: 'Los 200 casos originales del examen no se tocan ni se leen. Los 57 + 103 previos conservan su criterio. Cero llamadas a modelos.',
  partes: exs, total: Object.values(exs).reduce((s, x) => s + x.total, 0), aprobados: Object.values(exs).reduce((s, x) => s + x.aprobadas, 0),
  costo: { llamadas_ia: 0, usd: 0 }, casos_2812: ex2812.casos,
}, null, 1) + '\n');
console.log(JSON.stringify({ unitarias: [vt.numPassedTests, vt.numTotalTests], baterias, examen: exs }, null, 1));
