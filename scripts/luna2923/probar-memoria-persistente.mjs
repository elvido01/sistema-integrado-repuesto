// Luna 2.9.2.3 — memoria persistente entre PROCESOS independientes (almacén local aislado).
//   node scripts/luna2923/probar-memoria-persistente.mjs
// Los pasos y criterios están en casos-memoria.mjs: son los mismos que corre el laboratorio en Supabase.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlmacenLocal } from '../../supabase/functions/_shared/luna2923/almacen.mjs';
import { PASOS, T1, T2, evaluarMemoria } from './casos-memoria.mjs';
import { guardar, chequeo, informar } from './comun.mjs';
import { modoReal } from './proveedorPrueba.mjs';

const correr = (dir, k) => new Promise((ok, mal) => {
  const h = spawn(process.execPath, ['scripts/luna2923/memoria-proceso.mjs', dir, k, ...(modoReal() ? ['--real-gpt6', '--autorizo-pago'] : [])]);
  let s = '', e = ''; h.stdout.on('data', (d) => { s += d; }); h.stderr.on('data', (d) => { e += d; });
  h.on('close', (c) => (c === 0 ? ok(JSON.parse(s)) : mal(new Error('proceso falló: ' + e.replace(/sk-[\w-]+/g, '[clave]').slice(-300)))));
});

export async function probarMemoriaPersistente() {
  const dir = mkdtempSync(join(tmpdir(), 'luna2923-almacen-'));
  const R = {}, C = [];
  try {
    // Conversaciones distintas a la vez (4); dentro de cada una, en orden.
    const convs = [...new Set(PASOS.map((x) => x.tenant + x.conv))];
    await Promise.all([0, 1, 2, 3].map(async () => { for (let c; (c = convs.shift());) for (const x of PASOS.filter((y) => y.tenant + y.conv === c)) R[x.k] = await correr(dir, x.k); }));
    for (const [n, ok, det] of evaluarMemoria(R)) C.push(chequeo(n, ok, ok ? '' : det));
    const alm = new AlmacenLocal(dir);
    let rechazo = false, ruta = false;
    try { alm.guardar(T2, 'cx', alm.leer(T1, 'c1')); } catch { rechazo = true; }
    try { alm.leer('..', 'c1'); } catch { ruta = true; }
    C.push(chequeo('el almacén rechaza guardar un estado de otra empresa y rutas «..»', rechazo && ruta));
    C.push(chequeo('cada turno corrió en un proceso distinto', new Set(Object.values(R).map((x) => x.pid)).size === PASOS.length, `${PASOS.length} procesos`));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const real = modoReal();
  const res = informar(`MEMORIA PERSISTENTE ENTRE PROCESOS · ${real ? 'GPT-6 Luna REAL' : 'proveedor SIMULADO'}`, C);
  guardar(real ? 'memoria.json' : 'memoria-simulado.json', { modo: real ? 'real' : 'simulado', zona: 'America/Santo_Domingo', almacen: 'archivos JSON locales por empresa/conversación (temporal, borrado al terminar)', procesos: PASOS.length,
    comprobaciones: C, resumen: res, turnos: PASOS.map((x) => ({ ...R[x.k], pid: undefined, mensaje: x.mensaje.texto.replace(/809-?555-?0100/g, '[tel]').replace(/juan p[eé]rez|ca(?:ll|y)e primera 10|calle segunda 20/gi, '[dato]') })) });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarMemoriaPersistente(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
