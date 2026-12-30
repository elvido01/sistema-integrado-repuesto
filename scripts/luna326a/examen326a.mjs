// Luna 3.2.6-A — T01–T07 en LOCAL: inventario real en solo lectura + proveedor SIMULADO (no es GPT-6 Luna; eso corre en luna-laboratorio).
//   node scripts/luna326a/examen326a.mjs            consulta el inventario y lo graba (sin costos de compra)
//   node scripts/luna326a/examen326a.mjs --grabado  repite con lo grabado: sin red, sin base, sin gasto
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CASOS_326 } from '../luna326/casos326.mjs';
import { fuenteGrabada, huellaCasos } from '../luna326/examen326.mjs';
import { correrCaso } from './correr326a.mjs';
import { calificar } from './criterios326a.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
const D = new URL('../../docs/evidencias/luna326a/', import.meta.url), GRABADO = new URL('inventario-grabado.json', D);
const sha = (t) => createHash('sha256').update(String(t).replace(/\r\n/g, '\n')).digest('hex');
const CAMPOS = ['id', 'codigo', 'descripcion', 'existencia', 'precio', 'marca_nombre', 'modelo_nombre', 'ubicacion', 'referencia', 'presentaciones', 'total_count'];
const limpio = (f) => Object.fromEntries(CAMPOS.filter((k) => k in f).map((k) => [k, f[k]]));
function grabadora(fuente, g) {
  const nota = async (t, a, p, fn = (x) => x) => { const r = await p; g.consultas[t + '|' + JSON.stringify(a)] = fn(r); return r; };
  return { ...fuente, buscar: (a) => nota('buscar', a, fuente.buscar(a), (r) => (r || []).map(limpio)), presentaciones: (ids) => nota('presentaciones', ids, fuente.presentaciones(ids), (m) => [...m]),
    equivalentes: (id) => nota('equivalentes', id, fuente.equivalentes(id), (r) => (r || []).map(limpio)), suplidor: (l) => nota('suplidor', l.map((x) => x.codigo), fuente.suplidor(l), (m) => [...m]) };
}
export const huellaCriterios = () => sha(readFileSync(new URL('criterios326a.mjs', import.meta.url), 'utf8'));
export async function examen(grabado, proveedorDe = () => proveedorSimulado()) {
  const faltan = [], g = grabado || { consultas: {} }; let fuente;
  if (grabado) fuente = fuenteGrabada(g, faltan);
  else { const L = await import('../luna31/inventario-lectura.mjs'), m = await L.fuente.inv('metadatos'); g.metadatos = { marcas: L.meta.marcas, modelos: L.meta.modelos, tienda: { nombre: m.tienda?.nombre, direccion1: m.tienda?.direccion1, horario: m.tienda?.horario, crm_agente_info: m.tienda?.crm_agente_info } }; g.grabado_en = new Date().toISOString(); fuente = grabadora(L.fuente, g); }
  const casos = [];
  for (const id of Object.keys(CASOS_326)) { const c = await correrCaso(id, { fuente, metadatos: g.metadatos, tienda: g.metadatos.tienda, proveedor: proveedorDe(id) }); casos.push({ ...c, estado: undefined, ...calificar(c) }); }
  return { casos, g, faltan };
}
if (process.argv[1]?.endsWith('examen326a.mjs')) {
  if (JSON.parse(readFileSync(new URL('../luna326/casos326.huella.json', import.meta.url), 'utf8')).sha256 !== huellaCasos()) throw new Error('los casos cambiaron: están congelados');
  const usar = process.argv.includes('--grabado'), { casos, g, faltan } = await examen(usar && existsSync(GRABADO) ? JSON.parse(readFileSync(GRABADO, 'utf8')) : null);
  if (!usar) writeFileSync(GRABADO, JSON.stringify(g) + '\n');
  if (faltan.length) console.log('consultas sin grabar:', faltan.length, faltan.slice(0, 3));
  for (const c of casos) { console.log(c.aprobado ? '✓' : '✗', c.id, c.desenlace, '|', c.criterios.filter((x) => !x.ok).map((x) => 'FALLA: ' + x.criterio).join(' · '), c.errores_comerciales.join(' · ')); if (process.argv.includes('--ver')) for (const t of c.turnos.filter((x) => x.accion)) console.log('   «' + t.cliente + '» →', t.accion, '[' + t.origen_texto + ']', t.texto || t.sugerencia?.texto, t.motivos_sustitucion.length ? '\n        porque: ' + t.motivos_sustitucion.join(' | ') : ''); }
  writeFileSync(new URL('local-simulado.json', D), JSON.stringify({ etapa: 'luna-3.2.6-A', proveedor: 'SIMULADO (no es GPT-6 Luna)', inventario: `real, solo lectura, ${g.grabado_en}`, huella_casos: huellaCasos(), huella_criterios: huellaCriterios(), aprobadas: casos.filter((c) => c.aprobado).length, total: 7, costo_usd: 0, envios: 0, casos }, null, 1) + '\n');
  console.log(casos.filter((c) => c.aprobado).length + '/7 (simulado)');
}
