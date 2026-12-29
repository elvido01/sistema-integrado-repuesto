// Luna 3.2.5 — estado del laboratorio (solo lectura): presupuesto y últimos exámenes.
import { sql, ESTADO } from '../luna2923c/nube.mjs';
const e = (await sql(ESTADO))[0].r;
console.log(JSON.stringify(e.presupuesto));
for (const x of (e.examenes || []).slice(-3)) console.log(x.codigo, x.tipo, x.estado, x.aprobado);
