// Luna 2.9.2.2 — ayudantes de los scripts (seguros por defecto: sin envíos, sin escrituras, sin IA real).
import { writeFileSync, mkdirSync } from 'node:fs';
import { crearCatalogo, EMPRESA_A } from '../../supabase/functions/_shared/luna29/catalogoFicticio.mjs';
import { fuenteFicticia, metadatosFicticios } from '../../supabase/functions/_shared/luna29/inventarioFicticio.mjs';
import { sistemaFicticio } from '../../supabase/functions/_shared/luna2922/sistemaComercial.mjs';
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';

export { EMPRESA_A };
export const informar = (titulo, C) => {
  console.log('\n' + titulo);
  for (const c of C) console.log(`  ${c.resultado.padEnd(15)} ${c.nombre}${c.detalle ? ' — ' + c.detalle : ''}`);
  const n = (x) => C.filter((c) => c.resultado === x).length;
  return { PASS: n('PASS'), FAIL: n('FAIL'), 'NO VERIFICABLE': n('NO VERIFICABLE'), OMITIDO: n('OMITIDO') };
};
export const chequeo = (nombre, ok, detalle = '') => ({ nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle: String(detalle ?? '').slice(0, 220) });
export function guardar(nombre, obj) {
  mkdirSync('docs/evidencias/luna2922', { recursive: true });
  writeFileSync(`docs/evidencias/luna2922/${nombre}.json`, JSON.stringify({ generado: new Date().toISOString(), privacidad: 'anonimizado: sin nombres, cédulas ni teléfonos', ...obj }, null, 1));
}

/** Entorno simulado: catálogo ficticio + registros comerciales ficticios + proveedor simulado. */
export function entorno({ sistema = {}, tienda, fallos = {} } = {}) {
  const datos = crearCatalogo();
  return { datos, fuentes: { inventario: fuenteFicticia(datos, EMPRESA_A, { fallos: fallos.inventario || {} }), metadatos: metadatosFicticios(datos, EMPRESA_A),
    sistema: sistemaFicticio({ tienda, ...sistema }, { fallos: fallos.sistema || {} }), tienda }, proveedor: proveedorSimulado() };
}

/** Corre turnos del cliente con el orquestador. mensajes del historial previo en `historial`. */
export async function conversar2922({ historial = [], turnos, conv = {}, env, opciones = {} }) {
  const e = env || entorno({ tienda: opciones.tienda });
  let estado = estadoInicial2922({ tenant_id: EMPRESA_A, conversation_id: conv.id || 'conv-prueba' });
  const hist = [...historial];
  const salidas = [];
  for (const t of turnos) {
    if (t.quien && t.quien !== 'cliente') { hist.push(t); continue; }
    const r = await orquestarTurno({ mensaje: { ...t, tenant_id: EMPRESA_A }, historial: hist, conversacion: { id: conv.id || 'conv-prueba', tenant_id: EMPRESA_A, cliente_id: conv.cliente_id || null, canal: 'whatsapp' },
      estado, ahora: t.cuando, fuentes: e.fuentes, proveedor: e.proveedor, opciones: { ...opciones, tienda: undefined } });
    estado = r.estado;
    hist.push({ ...t, quien: 'cliente' });
    if (r.texto && r.accion !== 'omitir') hist.push({ id: t.id + '-r', quien: 'luna', cuando: t.cuando + 30000, texto: r.texto, tipo: 'text' });
    salidas.push(r);
  }
  return { salidas, estado, env: e };
}
