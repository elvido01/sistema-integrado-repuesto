// Luna 2.9.2.1 — comparación A/B con HERMES COMERCIAL 50.
//
//   node scripts/luna2921/comparar.mjs [--base <commit>]      (por defecto 2cbfcc3f9 = 2.9.1/2.9.2)
//
// A = motor del commit base (se extrae con «git show» a una carpeta temporal; no toca el árbol).
// B = motor actual (2.9.2.1).
// Mismo inventario ficticio reproducible (catalogoFicticio.mjs ACTUAL para los dos) y las mismas
// expectativas, escritas antes de ejecutar. Cada motor corre con sus propios valores por defecto.
// Sin red, sin IA, sin envíos. Resultado: docs/evidencias/luna2921/comparacion-ab.json
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { correrExamen, metricas } from './examen50.mjs';

const i = process.argv.indexOf('--base');
const BASE = i > 0 ? process.argv[i + 1] : '2cbfcc3f9';

async function main() {
  const raiz = resolve(import.meta.dirname, '../..');
  const hash = execFileSync('git', ['rev-parse', BASE], { cwd: raiz }).toString().trim();
  const tmp = mkdtempSync(join(tmpdir(), 'luna-a-'));
  try {
    // Cada archivo de _shared tal como estaba en el commit base (git show; sin tar, que en Windows falla con «C:»).
    const archivos = execFileSync('git', ['ls-tree', '-r', '--name-only', hash, 'supabase/functions/_shared'], { cwd: raiz }).toString().split('\n').filter(Boolean);
    for (const f of archivos) {
      mkdirSync(dirname(join(tmp, f)), { recursive: true });
      writeFileSync(join(tmp, f), execFileSync('git', ['show', `${hash}:${f}`], { cwd: raiz, maxBuffer: 64 * 1024 * 1024 }));
    }
    const dirA = join(tmp, 'supabase/functions/_shared/luna29');
    const A = await correrExamen({ motorDir: dirA });
    const B = await correrExamen();
    const mA = metricas(A), mB = metricas(B);
    const filas = Object.keys(mB).filter((k) => typeof mB[k] === 'number');
    console.log('métrica'.padEnd(30), 'A (2.9.1/2.9.2)'.padStart(16), 'B (2.9.2.1)'.padStart(14));
    for (const k of filas) console.log(k.padEnd(30), String(mA[k]).padStart(16), String(mB[k]).padStart(14));
    console.log('por grupo A', JSON.stringify(mA.por_grupo), ' B', JSON.stringify(mB.por_grupo));
    const porConv = B.map((b, j) => ({ id: b.id, grupo: b.grupo, titulo: b.titulo, origen: b.origen, A: A[j].veredicto, B: b.veredicto,
      fallas_A: A[j].turnos.flatMap((t) => t.fallas.map((f) => `t${t.n} ${f.critica ? 'CRÍTICA ' : ''}${f.tipo}: ${f.detalle}`)),
      fallas_B: b.turnos.flatMap((t) => t.fallas.map((f) => `t${t.n} ${f.critica ? 'CRÍTICA ' : ''}${f.tipo}: ${f.detalle}`)) }));
    mkdirSync(join(raiz, 'docs/evidencias/luna2921'), { recursive: true });
    writeFileSync(join(raiz, 'docs/evidencias/luna2921/comparacion-ab.json'), JSON.stringify({ generado: new Date().toISOString(),
      A: { commit: hash, motor: '2.9.1/2.9.2' }, B: { motor: '2.9.2.1 (árbol de trabajo)' },
      nota: 'Motor determinista, sin IA: no es una ejecución de GPT-6 Luna. Mismo inventario ficticio y mismas expectativas (escritas antes de ejecutar). Cada motor con sus valores por defecto (A redondeaba sin centavos).',
      metricas: { A: mA, B: mB }, por_conversacion: porConv }, null, 1));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
main().catch((e) => { console.error(e); process.exit(1); });
