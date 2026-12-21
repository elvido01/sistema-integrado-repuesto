// Muestra los turnos con falla de un examen (solo lectura). ver.mjs EX-0008 [--todo] [clave…]
import { sql } from '../luna2923c/nube.mjs';
import { segundoVeredicto } from './criteriosD.mjs';
const [cod, ...r] = process.argv.slice(2), todo = r.includes('--todo'), claves = r.filter((x) => !x.startsWith('--'));
if (!/^EX-\d{4}$/.test(cod)) throw new Error('código');
const U = (await sql(`select u.clave, u.veredicto, u.resultado from luna_lab.unidades u join luna_lab.examenes e on e.id = u.examen_id where e.codigo = '${cod}' and u.estado = 'COMPLETADO' order by u.clave`));
const n = { o: {}, v2: {} };
for (const { clave, veredicto, resultado: c } of U) {
  if (!c.turnos?.[0]?.accion) { if (veredicto === 'FALLIDA' || todo) console.log(clave, veredicto, JSON.stringify(c).slice(0, 1200)); continue; }
  const v = segundoVeredicto(c); n.o[veredicto] = (n.o[veredicto] || 0) + 1; n.v2[v.veredicto] = (n.v2[v.veredicto] || 0) + 1;
  if (claves.length ? !claves.includes(clave) : !todo && veredicto === 'APROBADA' && v.veredicto === 'APROBADA') continue;
  console.log(`── ${clave} original ${veredicto} · corregido ${v.veredicto}`);
  for (const t of c.turnos) { const x = v.turnos.find((y) => y.n === t.n); if (!todo && !claves.length && !(t.fallas || []).length && !x.fallas.length) continue;
    console.log(`  t${t.n} «${t.mensaje}» → ${t.accion} | ${String(t.texto || '').replace(/\n/g, ' / ').slice(0, 330)}`);
    if ((t.fallas || []).length) console.log('     original:', t.fallas.map((f) => `${f.tipo}: ${f.detalle}`).join(' ; ').slice(0, 260)); if (x.fallas.length) console.log('     corregido:', x.fallas.map((f) => `${f.tipo}: ${f.detalle}`).join(' ; ').slice(0, 260));
    for (const b of (t.borradores || []).filter((b) => !b.autorizada)) console.log('     bloqueó:', String(b.respuesta).slice(0, 170), '⇒', b.bloqueos.map((k) => k.motivo).join('; ').slice(0, 200)); if (t.correcciones_orquestador?.length) console.log('     corrigió:', t.correcciones_orquestador.join('; ')); }
}
if (Object.keys(n.o).length) console.log('original', n.o, 'corregido', n.v2);
