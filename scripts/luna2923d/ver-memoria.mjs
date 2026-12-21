// Texto de unidades de memoria (solo lectura): ver-memoria.mjs EX-0010 c4a c4
import { memoriaDe } from './memoria.mjs';
const { s } = await memoriaDe(process.argv[2]);
for (const k of process.argv.slice(3)) console.log(k, s[k].accion, '|', s[k].texto, '|', JSON.stringify(s[k].compromisos.map((c) => [c.tipo, c.fecha, c.estado])));
