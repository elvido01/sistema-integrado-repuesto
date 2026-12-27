// Luna 3.2.3-A — lanza al laboratorio SOLO el piloto técnico (si el paquete cambió, valida 5 unidades) y H01-A (GPT-6 Luna). Tope del encargo: US$0.10 extra.
//   node scripts/luna323a/lanzar323a.mjs --autorizo-pago
import { sql, ESTADO } from '../luna2923c/nube.mjs';
import { UNIDADES } from '../../supabase/functions/luna-laboratorio/fuente/laboratorio.mjs';
import { UNIDADES_323A as UNIDADES_323 } from './casos323a.mjs';
if (!process.argv.includes('--autorizo-pago')) throw new Error('falta --autorizo-pago');
const PLAN = [['piloto', UNIDADES.piloto], ['casos32', UNIDADES_323]];
for (const k of UNIDADES_323) if (!UNIDADES.casos32.includes(k)) throw new Error('unidad no registrada en el laboratorio: ' + k);
const e = (await sql(ESTADO))[0].r;
if ((e.examenes || []).some((x) => ['PENDIENTE', 'VALIDANDO', 'PILOTO', 'EN_EJECUCION', 'PAUSADO', 'BLOQUEADO'].includes(x.estado))) throw new Error('ya hay exámenes sin terminar');
console.log('presupuesto antes', JSON.stringify(e.presupuesto && { gastado: e.presupuesto.gastado_usd, limite: e.presupuesto.limite_usd }));
const lista = (cl) => `array[${cl.map((c) => `'${String(c).replace(/'/g, '')}'`).join(',')}]`;
await sql(`begin; do $x$ declare v uuid; n uuid; begin ${PLAN.map(([t, cl]) => `n := luna_lab.crear_examen('00000000-0000-0000-0000-000000000001', '${t}', ${lista(cl)}, v);${t === 'piloto' ? ' v := n;' : ''}`).join(' ')} end $x$; select luna_lab.encender(); commit;`, { lectura: false });
console.log('Lanzado:', PLAN.map(([t, cl]) => `${t}(${cl.length})`).join(' → '));
