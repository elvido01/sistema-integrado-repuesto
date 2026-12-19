// Luna 2.9.2.3-B — abre y cierra el permiso temporal de la pasarela (supabase/functions/luna-laboratorio).
//   node scripts/luna2923/pasarela.mjs --abrir [--horas=24]   crea la llave local y escribe su huella en permiso.mjs
//   node scripts/luna2923/pasarela.mjs --cerrar               borra la llave local y deja permiso.mjs cerrado
// NO despliega nada. La llave queda en scripts/luna2923/pasarela.env (ignorado por git) y no se imprime.
import { writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { join } from 'node:path';
import { RAIZ, ARCHIVO_PASARELA } from './comun.mjs';

const PERMISO = join(RAIZ, 'supabase/functions/luna-laboratorio/permiso.mjs');
const escribir = (huella, vence) => writeFileSync(PERMISO, `// Permiso temporal de la pasarela del laboratorio. CERRADO por defecto (sin huella nadie entra).
// Lo escribe scripts/luna2923/pasarela.mjs --abrir: aquí va solo la HUELLA (SHA-256) de una llave
// aleatoria de 256 bits que se queda en la PC, y la hora en que vence. No es un secreto.
export const PERMISO = { huella: '${huella}', vence: '${vence}' };
`);
if (process.argv.includes('--abrir')) {
  execFileSync('git', ['check-ignore', '-q', '--', 'scripts/luna2923/pasarela.env'], { cwd: RAIZ }); // lanza si no está ignorado
  const horas = Number((process.argv.find((a) => a.startsWith('--horas=')) || '--horas=24').split('=')[1]);
  if (!(horas > 0 && horas <= 72)) throw new Error('--horas debe estar entre 1 y 72');
  const llave = randomBytes(32).toString('hex'), vence = new Date(Date.now() + horas * 3600e3).toISOString();
  writeFileSync(ARCHIVO_PASARELA, `LUNA_LAB_LLAVE=${llave}\nLUNA_LAB_VENCE=${vence}\n`, { mode: 0o600 });
  escribir(createHash('sha256').update(llave).digest('hex'), vence);
  console.log(`Permiso preparado; vence ${vence}. Falta desplegar luna-laboratorio (solo con autorización del dueño).`);
} else if (process.argv.includes('--cerrar')) {
  rmSync(ARCHIVO_PASARELA, { force: true }); escribir('', '');
  console.log('Permiso local cerrado. La función desplegada, si existe, se elimina aparte (supabase functions delete luna-laboratorio).');
} else console.log('Uso: --abrir [--horas=24] | --cerrar');
