// Ayudante de desarrollo: corre el examen de 100 con el proveedor SIMULADO (C) y lista lo no aprobado. Sin red ni IA.
import { correrConversacion } from '../luna2922/examen100.mjs';
import { TODAS } from '../luna2923/criterios.mjs';
const r = await Promise.all(TODAS.map((x) => correrConversacion(x.c, 'C', x.nueva)));
console.log('aprobadas', r.filter((c) => c.veredicto === 'APROBADA').length);
for (const c of r) if (c.veredicto !== 'APROBADA') { console.log(c.veredicto, c.id, c.titulo); for (const t of c.turnos) if (t.fallas.length) console.log('   t' + t.n, JSON.stringify(t.mensaje), t.accion, '|', t.texto, '|', t.fallas.map((f) => f.tipo + ':' + f.detalle).join('; ')); }
