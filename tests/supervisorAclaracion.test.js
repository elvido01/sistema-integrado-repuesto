import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { expect, it } from 'vitest';

// Misma implementación del supervisor que el examen aislado. Se simula
// exclusivamente el veredicto del modelo, sin acceso a red ni credenciales.
const dir = resolve('supabase/functions/crm-agente');
const src = readFileSync(resolve(dir, 'index.ts'), 'utf8');
function tramo(a, b) {
  const i = src.indexOf(a), j = src.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw Error('Revisar extracción del supervisor');
  return src.slice(i, j);
}
const contents = [
  tramo('import { revisarCompatibilidad }', 'import { diceCuantas') + src.split('\n').find(l => l.startsWith('import { diceCuantas')),
  tramo('const SEGURAS_LIMITADO', 'const corsHeaders'),
  tramo('const ESQUEMA =', 'async function datosTienda'),
  tramo('function detalleConsultas', 'function resumenHerramientas'),
  'export { decidir }',
].join('\n');
const js = buildSync({ stdin: { contents, loader: 'ts', resolveDir: dir },
  bundle: true, write: false, platform: 'node', format: 'cjs' }).outputFiles[0].text;

async function prueba(cambios = {}, veredicto = {}) {
  const mod = {};
  const content = JSON.stringify({ intencion: 'precio', seguro: true, ...veredicto });
  const fetchFalso = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) });
  new Function('module', 'Deno', 'fetchOpenAI', js)(mod, { env: { get: () => 'test' } }, fetchFalso);
  return mod.exports.decidir({ texto: 'test' }, { pregunta: '¿Cuánto cuesta?', borrador: '¿Qué pieza necesitas?',
    modo: 'auto_limitado', herramientas: [{ herramienta: 'buscar_piezas', error: 'Sin datos' }], ...cambios });
}
it('permite aclarar sin resultados y conserva los límites del supervisor', async () => {
  expect((await prueba()).enviar).toBe(true);
  expect((await prueba({ pregunta: '¿Venden piezas de AX100?', borrador: '¿Qué pieza necesitas para la AX100?' })).enviar).toBe(true);
  expect((await prueba({ pregunta: '¿Venden piezas de AX125?', borrador: '¿Qué pieza necesitas para la AX100?' })).enviar).toBe(false);
  expect((await prueba({ pregunta: '¿Me la separas?', borrador: '¿De qué pieza se trata?' })).enviar).toBe(false);
  expect((await prueba({ borrador: 'Saludos, ¿de qué pieza se trata?' }, {seguro: false})).enviar).toBe(false);
  expect((await prueba({}, { seguro: false })).enviar).toBe(false);
  expect((await prueba({}, { intencion: 'reclamo' })).enviar).toBe(false);
  expect((await prueba({ huboFoto: true })).enviar).toBe(false);
  expect((await prueba({ borrador: '¿Qué pieza necesitas? Tengo una a RD$ 900.' })).enviar).toBe(false);
  expect((await prueba({ borrador: '¿La quieres en negro? Hay en almacén.' })).enviar).toBe(false);
});
