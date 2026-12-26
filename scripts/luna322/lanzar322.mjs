// Luna 3.2.2 — lanza al laboratorio SOLO el piloto técnico y los 9 casos congelados (T01–T12). Gasta dentro del tope de US$2.00.
//   node scripts/luna322/lanzar322.mjs --autorizo-pago
import { sql, ESTADO } from '../luna2923c/nube.mjs';
import { UNIDADES } from '../../supabase/functions/luna-laboratorio/fuente/laboratorio.mjs';
import { UNIDADES_322 } from './casos322.mjs';
if (!process.argv.includes('--autorizo-pago')) throw new Error('falta --autorizo-pago');
export const PLAN_322 = [['piloto', UNIDADES.piloto], ['casos32', UNIDADES_322]];
for (const [t] of PLAN_322) if (!UNIDADES[t]) throw new Error('tipo ' + t);
for (const k of UNIDADES_322) if (!UNIDADES.casos32.includes(k)) throw new Error('unidad no registrada en el laboratorio: ' + k);
const e = (await sql(ESTADO))[0].r;
if ((e.examenes || []).some((x) => ['PENDIENTE', 'VALIDANDO', 'PILOTO', 'EN_EJECUCION', 'PAUSADO', 'BLOQUEADO'].includes(x.estado))) throw new Error('ya hay exámenes sin terminar');
console.log('presupuesto antes', JSON.stringify(e.presupuesto && { gastado: e.presupuesto.gastado_usd, limite: e.presupuesto.limite_usd }));
const lista = (cl) => `array[${cl.map((c) => `'${String(c).replace(/'/g, '')}'`).join(',')}]`;
await sql(`begin; do $x$ declare v uuid; n uuid; begin ${PLAN_322.map(([t, cl]) => `n := luna_lab.crear_examen('00000000-0000-0000-0000-000000000001', '${t}', ${lista(cl)}, v);${t === 'piloto' ? ' v := n;' : ''}`).join(' ')} end $x$; select luna_lab.encender(); commit;`, { lectura: false });
console.log('Lanzado:', PLAN_322.map(([t, cl]) => `${t}(${cl.length})`).join(' → '));
