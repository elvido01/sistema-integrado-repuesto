// Comprobaciones de memoria del último examen terminado (solo lectura). memoria.mjs [--todo]
import { sql } from '../luna2923c/nube.mjs';
import { evaluarMemoria } from '../luna2923/casos-memoria.mjs';
export async function memoriaDe(cod) {
  const u = await sql(`select clave, resultado from luna_lab.unidades u join luna_lab.examenes e on e.id = u.examen_id where e.codigo = '${cod}'`);
  const s = Object.fromEntries(u.map((x) => [x.clave, x.resultado]));
  return { s, ev: evaluarMemoria(s) };
}
if (/[\\/]memoria\.mjs$/.test(process.argv[1] || '')) {
  const cod = process.argv.find((x) => /^EX-\d{4}$/.test(x)); const { s, ev } = await memoriaDe(cod);
  const L = ev.comprobaciones || ev; const mal = L.filter((c) => (c.resultado || '') !== 'PASS' && c[1] !== true);
  console.log(L.length, 'comprobaciones,', mal.length, 'sin pasar', JSON.stringify(mal).slice(0, 1500));
  for (const k of ['r18a', 'r18']) console.log(k, JSON.stringify(s[k]).slice(0, 1100));
}
