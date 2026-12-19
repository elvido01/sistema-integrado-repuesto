// Luna 2.9.2.3-C — genera supabase/functions/luna-laboratorio/paquete.mjs (lo que se despliega).
//   node scripts/luna2923c/empaquetar.mjs              genera
//   node scripts/luna2923c/empaquetar.mjs --comprobar  falla si el paquete no corresponde al código actual
// Un solo archivo sin minificar: motor + casos y evaluador congelados + laboratorio. HUELLA = SHA-256 del
// código empaquetado (sin reloj ni datos de la PC): mismo código → misma huella → el piloto vale para el examen.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { huellas } from '../luna2923/comun.mjs';

const RAIZ = resolve(import.meta.dirname, '../..');
const SALIDA = join(RAIZ, 'supabase/functions/luna-laboratorio/paquete.mjs');
const sha = (x) => createHash('sha256').update(x).digest('hex');

// El lector de Morla de la PC (y con él el de secretos locales) NUNCA entra: si algo lo pidiera, falla.
const SIN_LECTOR_LOCAL = { name: 'sin-lector-local', setup(b) {
  b.onResolve({ filter: /(?:lecturaMorla|secretoLocal)\.mjs$/ }, () => ({ path: 'no-disponible', namespace: 'lab' }));
  b.onLoad({ filter: /.*/, namespace: 'lab' }, () => ({ contents: "export const MORLA = null; export const crearLectura = () => { throw new Error('no disponible en el laboratorio'); };" }));
} };

export async function empaquetar() {
  const r = await build({ entryPoints: [join(RAIZ, 'supabase/functions/luna-laboratorio/fuente/laboratorio.mjs')], absWorkingDir: RAIZ, bundle: true, format: 'esm', platform: 'neutral', target: 'es2022',
    external: ['node:*'], write: false, metafile: true, charset: 'utf8', legalComments: 'none', treeShaking: true,
    plugins: [SIN_LECTOR_LOCAL],
    // Los «main» de los scripts congelados nunca corren dentro del paquete, y allí no hay carpeta del proyecto.
    define: { 'process.argv': '["laboratorio","/laboratorio/no-es-un-script"]', 'import.meta.dirname': '"/laboratorio"' } });
  const fuentes = Object.keys(r.metafile.inputs).filter((f) => !/^(?:lab:|<)/.test(f)).sort();
  const H = huellas();
  const cuerpo = r.outputFiles[0].text.replace(/\r\n/g, '\n');
  const huella = sha(cuerpo); // exactamente lo que se despliega
  const texto = `// GENERADO por scripts/luna2923c/empaquetar.mjs — no editar a mano.\n${cuerpo}\nexport const HUELLA = '${huella}';\nexport const CONGELADO = ${JSON.stringify({ casos: H.conjunto_casos, evaluador: H.evaluador })};\n`;
  return { texto, huella, fuentes, congelado: { casos: H.conjunto_casos, evaluador: H.evaluador } };
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const p = await empaquetar();
  if (process.argv.includes('--comprobar')) {
    const igual = existsSync(SALIDA) && readFileSync(SALIDA, 'utf8').replace(/\r\n/g, '\n') === p.texto;
    console.log(igual ? `PASS el paquete corresponde al código (${p.huella.slice(0, 16)}…)` : 'FAIL el paquete está viejo: corre empaquetar.mjs'); if (!igual) process.exitCode = 1;
  } else { writeFileSync(SALIDA, p.texto); console.log(`paquete.mjs: ${(p.texto.length / 1024).toFixed(0)} KB · ${p.fuentes.length} fuentes · huella ${p.huella}`); console.log(p.fuentes.filter((f) => /scripts\/(?!luna292[123])/.test(f)).join('\n')); }
}
