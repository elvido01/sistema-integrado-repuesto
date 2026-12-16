// Junta la evidencia de pruebas 2.8.2.1 (sin volver a correr nada):
//   - pruebas-unitarias.json   ← salida JSON de vitest (ruta como argumento)
//   - pruebas-integracion.json ← todas las baterías del banco (2.7, 2.7.7,
//                                 2.8.1/2.8.2 recién corridas CON la 2.8.2.1
//                                 instalada, + la nueva) e interfaz y estrés
//   - examen-hermes.json       ← 57 (2.7) + 103 (2.7.7) + 104 (2.8.1/2.8.2) + 2.8.2.1
//   node scripts/luna2821/resumen-pruebas.mjs <vitest.json>
// Las baterías previas escriben su evidencia en docs/evidencias/luna27,
// luna277 y luna2812; este script la LEE (luego se restaura la original con git).
import { readFileSync, writeFileSync } from 'node:fs';

const leer = (p) => JSON.parse(readFileSync(p, 'utf8'));
const dir = 'docs/evidencias/luna2821';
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
  de_esta_etapa: archivos.filter((a) => ['tests/lunaCaja.test.js', 'tests/seguimientoLuna.test.js'].includes(a.archivo)),
  fallidas_detalle: vt.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status !== 'passed')
    .map((a) => ({ prueba: a.fullName, error: String(a.failureMessages?.[0] || '').slice(0, 200) }))),
}, null, 1) + '\n');

const cnt = (x) => ({ total: x.total ?? x.resultados?.length, aprobadas: x.aprobadas ?? x.aprobados ?? x.ok ?? x.resultados?.filter((r) => r.ok).length });
const i27 = leer('docs/evidencias/luna27/integracion.json');
const i277 = leer('docs/evidencias/luna277/pruebas-integracion.json');
const i2812 = leer('docs/evidencias/luna2812/pruebas-integracion-2812.json');
const i2821 = leer(`${dir}/pruebas-integracion-2821.json`);
const ui = leer(`${dir}/pruebas-interfaz.json`);
const estres = leer(`${dir}/pruebas-estres.json`);
const baterias = {
  'probar-seguimiento-luna (2.7)': cnt(i27),
  'probar-luna277 (2.7.7)': cnt(i277),
  'probar-luna2812 (2.8.1/2.8.2)': { total: i2812.total, aprobadas: i2812.aprobadas, por_grupo: i2812.grupos ?? i2812.por_grupo },
  'probar-luna2821 (2.8.2.1)': { total: i2821.total, aprobadas: i2821.aprobadas, por_grupo: i2821.grupos },
  'probar-interfaz (2.8.2.1)': { total: ui.total, aprobadas: ui.aprobadas },
  'estres (2.8.2.1)': { total: estres.total, aprobadas: estres.aprobados },
};
writeFileSync(`${dir}/pruebas-integracion.json`, JSON.stringify({
  generado: ahora, motor: 'PostgreSQL 17 embebido (aislado, temporal) + proveedor de mensajería falso; interfaz con Chrome sin pantalla',
  nota: 'Las baterías previas (2.7, 2.7.7, 2.8.1/2.8.2) corren ahora con la 2.8.2.1 instalada. Las transiciones que pide la especificación están documentadas en el informe §22.',
  baterias,
  total: Object.values(baterias).reduce((s, b) => s + b.total, 0),
  aprobadas: Object.values(baterias).reduce((s, b) => s + b.aprobadas, 0),
  conteo_categorias_2821: i2821.conteo_categorias, envios_reales: 0, llamadas_ia: 0,
}, null, 1) + '\n');

const e27 = leer('docs/evidencias/luna27/examen-seguimiento.json');
const e277 = leer('docs/evidencias/luna277/examen-hermes.json');
const e2812 = leer('docs/evidencias/luna2812/examen-hermes-2812.json');
const e2821 = leer(`${dir}/examen-hermes-2821.json`);
const exs = {
  '2.7': cnt(e27), '2.7.7': cnt(e277),
  '2.8.1/2.8.2': { total: e2812.total, aprobadas: e2812.aprobados },
  '2.8.2.1': { total: e2821.total, aprobadas: e2821.aprobados, por_etiqueta: e2821.por_etiqueta },
};
writeFileSync(`${dir}/examen-hermes.json`, JSON.stringify({
  generado: ahora, examen: 'Hermes · seguimiento comercial de Luna (2.7 + 2.7.7 + 2.8.1/2.8.2 + 2.8.2.1)',
  nota: 'Los 200 casos originales del agente conversacional no se tocan ni se leen. Todas las partes corren con la 2.8.2.1 instalada. Cero llamadas a modelos.',
  partes: exs, total: Object.values(exs).reduce((s, x) => s + x.total, 0), aprobados: Object.values(exs).reduce((s, x) => s + x.aprobadas, 0),
  costo: { llamadas_ia: 0, usd: 0 }, casos_2821: e2821.casos,
}, null, 1) + '\n');
console.log(JSON.stringify({ unitarias: [vt.numPassedTests, vt.numTotalTests], baterias, examen: exs }, null, 1));
