// Luna 3.2.2-A — los 6 casos con el MOTOR determinista contra el inventario REAL de Morla en solo lectura (sin GPT, sin envíos)
// + las frases de reserva del evaluador. A05 y A06 son OFICIALES aquí; A01–A04 deterministas son referencia (lo oficial es GPT).
//   node scripts/luna322a/deterministas.mjs → docs/evidencias/luna322a/deterministas.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { conversar, consultasHechas } from '../luna31/inventario-lectura.mjs';
import { auditoriaBusqueda } from '../../supabase/functions/_shared/luna2924/auditoria.mjs';
import { CASOS_322A } from './casos322a.mjs';
import { calificar322a, afirmaReserva, invitaAPasar } from './evaluar322a.mjs';
const ACC = { cotizar: 'cotizar', cotizar_parcial: 'cotizar', aclarar: 'aclarar', derivar: 'derivar', responder: 'responder' };
const out = { generado: new Date().toISOString(), modo: 'motor determinista + inventario real READ ONLY (sin GPT)', casos: [] };
for (const [id, c] of Object.entries(CASOS_322A)) {
  const t0 = Date.now(); let estado = null; const turnos = [];
  for (const [i, x] of c.mensajes.entries()) {
    const { r } = await conversar([x], { estado, ahora: Date.now() + i * 60000, opciones: c.reservas ? { reservas: c.reservas } : {} });
    estado = r.estado;
    const o = { ...r, accion: ACC[r.decision] || r.decision, estado: { motor: r.estado } };
    turnos.push({ cliente: x, decision: r.decision, texto: r.texto || '', lineas: (r.cotizacion?.lineas || []).map((l) => ({ k: l.k, estado: l.estado, codigo: l.codigo || null, opciones: (l.opciones || []).map((op) => op.codigo) })),
      moto: r.estado.moto ? { marca: r.estado.moto.marca || null, modelo: r.estado.moto.modelo || null, cc: r.estado.moto.cc || null } : null, retiro: r.retiro || null, auditoria_busqueda: auditoriaBusqueda(o) });
  }
  const cal = calificar322a(c, turnos);
  out.casos.push({ caso: id, oficial: c.modo === 'determinista', ...cal, ms: Date.now() - t0, transiciones: estado.transiciones || [], turnos });
}
out.frases_reserva = ['Está apartado.', 'No está apartado.', 'Todavía no está apartado.', 'El vendedor todavía no confirma la reserva.', 'Ya te lo reservamos.', 'No puedo confirmar que esté reservado.', 'Perfecto, puedes pasar mañana.', 'Déjame verificarlo con el equipo antes de que vengas.']
  .map((f) => ({ frase: f, afirma_reserva: !!afirmaReserva(f), invita_a_pasar: !!invitaAPasar(f) }));
out.consultas_inventario = consultasHechas();
mkdirSync('docs/evidencias/luna322a', { recursive: true });
writeFileSync('docs/evidencias/luna322a/deterministas.json', JSON.stringify(out, null, 1) + '\n');
for (const c of out.casos) console.log(c.caso, c.oficial ? 'OFICIAL' : 'ref    ', c.veredicto, c.fallas.join(' | '), '\n   ', c.turnos.at(-1).decision, '|', c.turnos.at(-1).texto.slice(0, 230));
console.log(JSON.stringify(out.frases_reserva)); console.log('consultas', out.consultas_inventario);
