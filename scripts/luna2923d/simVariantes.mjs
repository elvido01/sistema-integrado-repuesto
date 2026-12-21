// Luna 2.9.2.3-D — corre las VARIANTES con el proveedor SIMULADO (gratis; no cuenta como examen real).
import { correrConversacion } from '../luna2922/examen100.mjs';
import { extraComun } from '../luna2923/metricasB.mjs';
import { VARIANTES } from './variantes.mjs';
import { segundoVeredicto } from './criteriosD.mjs';
let ok = 0;
for (const c of VARIANTES) {
  const r = await correrConversacion(c, 'C', true, { extraTurno: (s) => ({ ...extraComun(s), despacho_registrado: (s.evidencias || []).some((e) => e.herramienta === 'consultar_estado_despacho' && e.registro === 'despachado'), intervencion: s.intervencion || null, aviso: s.aviso || null }) });
  const v = segundoVeredicto(r), avisos = new Set(r.turnos.map((t) => t.aviso?.id).filter(Boolean)).size, emitidos = r.turnos.filter((t) => t.aviso).length;
  const bienAvisos = avisos === emitidos && avisos <= c.avisos && avisos >= (c.avisosMin || 0);
  if (v.veredicto === 'APROBADA' && bienAvisos) { ok++; continue; }
  console.log(c.id, c.titulo, v.veredicto, `avisos ${avisos}/${c.avisos}`);
  for (const t of r.turnos) console.log('   ', t.n, t.accion || t.decision, '|', String(t.texto || t.respuesta || '').slice(0, 170), '|', v.turnos.find((x) => x.n === t.n)?.fallas.map((f) => f.tipo + ':' + f.detalle.slice(0, 60)).join(' ; '));
}
console.log(`variantes simuladas: ${ok}/${VARIANTES.length}`);
