// Luna 2.9.2.3-D — pide exámenes al laboratorio privado (corren solos en Supabase). GASTA dentro del tope de US$2.00.
//   node scripts/luna2923d/lanzar.mjs --autorizo-pago verificacion piloto
//   node scripts/luna2923d/lanzar.mjs --autorizo-pago examen100 morla memoria envio830 variantes examen20   (exigen piloto aprobado de la MISMA versión)
import { sql, ESTADO } from '../luna2923c/nube.mjs';
import { UNIDADES } from '../../supabase/functions/luna-laboratorio/fuente/laboratorio.mjs';
if (!process.argv.includes('--autorizo-pago')) throw new Error('falta --autorizo-pago');
const tipos = process.argv.slice(2).filter((x) => !x.startsWith('--'));
if (!tipos.length || tipos.some((t) => !UNIDADES[t])) throw new Error('tipos válidos: ' + Object.keys(UNIDADES).join(', '));
const e = (await sql(ESTADO))[0].r;
if ((e.examenes || []).some((x) => ['PENDIENTE', 'VALIDANDO', 'PILOTO', 'EN_EJECUCION', 'PAUSADO', 'BLOQUEADO'].includes(x.estado))) throw new Error('ya hay exámenes sin terminar: reanudar o cancelar');
const lista = (t) => `array[${UNIDADES[t].map((c) => `'${c.replace(/'/g, '')}'`).join(',')}]`;
// Solo la verificación y el piloto son requisito de los demás.
await sql(`begin; do $x$ declare v uuid; n uuid; begin ${tipos.map((t) => `n := luna_lab.crear_examen('00000000-0000-0000-0000-000000000001', '${t}', ${lista(t)}, v);${['verificacion', 'piloto'].includes(t) ? ' v := n;' : ''}`).join(' ')} end $x$; select luna_lab.encender(); commit;`, { lectura: false });
console.log('Lanzado:', tipos.join(' → '));
