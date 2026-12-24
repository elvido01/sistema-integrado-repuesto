// Regenera scripts/luna32/ref312/motor312.mjs desde un worktree de 3.1.2 (a07998885) y comprueba la huella.
//   git worktree add <dir> a07998885 && node scripts/luna32/ref312/regenerar.mjs <dir>
import { build } from 'esbuild';
import { writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const dir = process.argv[2];
if (!dir) throw new Error('uso: node scripts/luna32/ref312/regenerar.mjs <worktree de a07998885>');
const s = join(dir, 'supabase/functions/_shared').replace(/\\/g, '/');
const entrada = `export { orquestarTurno, estadoInicial2922 } from '${s}/luna2922/orquestador.mjs';
export { indiceConocimiento, huellaConocimiento, VERSION_CONOCIMIENTO } from '${s}/luna31/conocimiento.mjs';
export { VERSION_MOTOR } from '${s}/luna29/motor.mjs';
export { VERSION_AFIRMACIONES } from '${s}/luna312/afirmaciones.mjs';`;
const r = await build({ stdin: { contents: entrada, resolveDir: process.cwd(), loader: 'js' }, bundle: true, format: 'esm', platform: 'neutral', write: false, legalComments: 'none' });
const cuerpo = r.outputFiles[0].text;
const huella = createHash('sha256').update(cuerpo).digest('hex');
const previo = readFileSync('scripts/luna32/ref312/motor312.mjs', 'utf8');
const anterior = (previo.match(/HUELLA_REF312 = ['"]([0-9a-f]{64})['"]/) || [])[1];
console.log('huella nueva', huella, anterior ? (anterior === huella ? '= igual a la congelada' : '≠ congelada ' + anterior) : '');
if (process.argv.includes('--escribir')) writeFileSync('scripts/luna32/ref312/motor312.mjs', `// CONGELADO: motor de Luna 3.1.2 (commit a079988857c7dc01128a43ddaca70c183701b00b) empaquetado SIN cambios.\n${cuerpo}\nexport const HUELLA_REF312 = "${huella}";\n`);
