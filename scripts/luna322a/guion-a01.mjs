// Luna 3.2.2-A — repetición SIN GPT del último turno de A01 (EX-0179): el borrador que GPT-6 Luna escribió entonces (volvió a la muela)
// se inyecta tal cual con un proveedor GUIONADO; el resto es el orquestador real + motor + inventario REAL en solo lectura. NO es una llamada nueva.
//   node scripts/luna322a/guion-a01.mjs → docs/evidencias/luna322a/guion_a01.json
import { writeFileSync, readFileSync } from 'node:fs';
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { proveedorSimulado, proveedorGuionado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { fuente, meta, MORLA } from '../luna31/inventario-lectura.mjs';
import { CASOS_322A } from './casos322a.mjs';
const guardado = JSON.parse(readFileSync('docs/evidencias/luna322a/gpt_casos.json', 'utf8')).casos.find((c) => c.caso === 'A01');
const malo = guardado.turnos.at(-1).texto;
const msgs = CASOS_322A.A01.mensajes;
let estado = estadoInicial2922({ tenant_id: MORLA, conversation_id: 'guion-a01' }); const historial = []; let r;
const base = proveedorSimulado();
for (const [i, texto] of msgs.entries()) {
  const ultimo = i === msgs.length - 1;
  const prov = ultimo ? proveedorGuionado([(f, it) => ({ accion: 'aclarar', respuesta: malo, afirmaciones: [], resumen_interno: null })], base) : base;
  const ahora = Date.now() + i * 60000;
  r = await orquestarTurno({ mensaje: { id: 'g' + i, texto, cuando: ahora, tipo: 'text', tenant_id: MORLA }, historial: [...historial], conversacion: { id: 'guion-a01', tenant_id: MORLA, canal: 'laboratorio' }, estado, ahora,
    fuentes: { inventario: fuente, metadatos: { marcas: meta.marcas_raw || meta.marcas, modelos: meta.modelos_raw || meta.modelos }, sistema: null, tienda: null, conocimiento: null }, proveedor: prov });
  estado = r.estado; historial.push({ id: 'g' + i, quien: 'cliente', texto, cuando: ahora });
  if (r.texto) historial.push({ id: 'g' + i + 'r', quien: 'luna', texto: r.texto, cuando: ahora + 1 });
}
const out = { nota: 'repetición determinista; el borrador malo es el de EX-0179 (no se llamó a GPT)', borrador_gpt_guardado: malo, final: r.texto, accion: r.accion,
  bloqueos: r.supervisor?.rechazadas || [], correcciones: r.correcciones_orquestador || [] };
writeFileSync('docs/evidencias/luna322a/guion_a01.json', JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
