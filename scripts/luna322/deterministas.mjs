// Luna 3.2.2 — casos con el MOTOR determinista contra el inventario REAL de Morla en solo lectura (sin GPT, sin envíos).
//   node scripts/luna322/deterministas.mjs → docs/evidencias/luna322/deterministas.json
// Precios y existencias se leen en el momento (no hay ninguno escrito aquí).
import { writeFileSync, mkdirSync } from 'node:fs';
import { conversar, consultasHechas } from '../luna31/inventario-lectura.mjs';
import { clasificarContexto } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { CASOS_322 } from './casos322.mjs';
const out = { generado: new Date().toISOString(), modo: 'motor determinista + inventario real READ ONLY', casos: [] };
for (const [id, c] of Object.entries(CASOS_322)) {
  const t0 = Date.now(), r = await conversar(c.mensajes);
  out.casos.push({ caso: id, mensajes: c.mensajes.length, ms: Date.now() - t0, turnos: r.turnos.map((t) => ({ cliente: t.cliente, decision: t.decision, texto: (t.texto || '').slice(0, 280), lineas: t.lineas.map((l) => `${l.k}:${l.estado}:${l.codigo || '-'}${l.opciones.length ? '[' + l.opciones.join(',') + ']' : ''}`) })),
    exploracion: r.r.exploracion || null, consultas_ultimo_turno: (r.r.busquedas || []).reduce((n, b) => n + (b.niveles || []).filter((v) => v.resultados != null && !v.cache).length, 0),
    moto: r.estado.moto ? { marca: r.estado.moto.marca, modelo: r.estado.moto.modelo || null, cc: r.estado.moto.cc || null, estado: r.estado.moto.estado } : null });
}
// MR-48: clasificador de privacidad ANTES del motor (no hay motor ni búsqueda si es personal).
out.mr48 = ['Dile al dueño que me llame cuando pueda, es personal', 'Jajaja el video de ayer'].map((texto) => { const k = clasificarContexto({ texto, historial: [] }); return { texto, categoria: k.categoria, decision: k.decision }; });
out.consultas_inventario = consultasHechas();
mkdirSync('docs/evidencias/luna322', { recursive: true });
writeFileSync('docs/evidencias/luna322/deterministas.json', JSON.stringify(out, null, 1) + '\n');
for (const c of out.casos) console.log(c.caso, '|', c.turnos.at(-1).decision, '|', c.turnos.at(-1).texto.slice(0, 150), c.exploracion ? '| expl ' + JSON.stringify({ cand: c.exploracion.candidatos, res: c.exploracion.resultado, n: c.exploracion.consultas }) : '');
console.log('MR-48', JSON.stringify(out.mr48), 'consultas', out.consultas_inventario);
