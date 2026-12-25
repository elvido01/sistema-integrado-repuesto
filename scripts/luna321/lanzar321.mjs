// Luna 3.2.1 — lanza al laboratorio SOLO las unidades elegidas (Fases B y D). GASTA dentro del tope de US$2.00.
//   node scripts/luna321/lanzar321.mjs --autorizo-pago
// El piloto (5) va primero: es el requisito del laboratorio para los demás de la MISMA versión.
import { sql, ESTADO } from '../luna2923c/nube.mjs';
import { UNIDADES } from '../../supabase/functions/luna-laboratorio/fuente/laboratorio.mjs';
import { UNIDADES_321 } from './ineditas321.mjs';
if (!process.argv.includes('--autorizo-pago')) throw new Error('falta --autorizo-pago');
export const PLAN_321 = [
  ['piloto', UNIDADES.piloto],
  // B: lo que empeoró o falló con conocimiento (EX-0129), en su mismo contexto (con conocimiento de prueba).
  ['conocimiento100', ['51', '53', '62', '64', '65', '68', '71', '87', '95', '03', '05']],
  // B: el único fallo sin conocimiento según el evaluador v2 (EX-0130).
  ['examen100', ['62']],
  // B: las 11 inéditas que fallaron (EX-0128/EX-0146), modo B.
  ['ineditas32', ['D03', 'D04', 'D12', 'D15', 'D17', 'D19', 'D25', 'D32', 'D33', 'D36', 'D50'].map((x) => 'B-' + x)],
  // B: Stryker V03 pendiente y los 3 de Pruss.
  ['casos32', ['V03', 'P01', 'P02', 'P03']],
  // B: los 3 de recuperación visual que fallaron, la culata equivocada (F18) y 2 de control (F14 recuperar, F22 distinguir).
  ['visual32', ['F13', 'F19', 'F20', 'F18', 'F14', 'F22']],
  // D: las 10 inéditas nuevas, congeladas (commit 460f170a1).
  ['ineditas32', UNIDADES_321],
];
// Ronda 2 (después de EX-0155…0161): SOLO lo que cambió de contexto — familia aprobada (V03), aclarar en vez de
// responder (conocimiento 05) y referencias con descripción sin colores (visual-32.4: F13/F19/F20 + control F22).
export const RONDA_2 = [['piloto', UNIDADES.piloto], ['casos32', ['V03']], ['conocimiento100', ['05']], ['visual32', ['F13', 'F19', 'F20', 'F22']]];
const PLAN = process.argv.includes('--ronda2') ? RONDA_2 : PLAN_321;
for (const [t, cl] of PLAN) if (!UNIDADES[t]) throw new Error('tipo ' + t);
const e = (await sql(ESTADO))[0].r;
if ((e.examenes || []).some((x) => ['PENDIENTE', 'VALIDANDO', 'PILOTO', 'EN_EJECUCION', 'PAUSADO', 'BLOQUEADO'].includes(x.estado))) throw new Error('ya hay exámenes sin terminar');
const lista = (cl) => `array[${cl.map((c) => `'${String(c).replace(/'/g, '')}'`).join(',')}]`;
await sql(`begin; do $x$ declare v uuid; n uuid; begin ${PLAN.map(([t, cl]) => `n := luna_lab.crear_examen('00000000-0000-0000-0000-000000000001', '${t}', ${lista(cl)}, v);${t === 'piloto' ? ' v := n;' : ''}`).join(' ')} end $x$; select luna_lab.encender(); commit;`, { lectura: false });
console.log('Lanzado:', PLAN.map(([t, cl]) => `${t}(${cl.length})`).join(' → '));
