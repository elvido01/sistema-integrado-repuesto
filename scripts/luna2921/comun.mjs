// Luna 2.9.2.1 — ayudante común de los scripts de prueba.
// Seguro por defecto: sin envíos, sin escrituras, sin IA. La fuente REAL es de
// solo lectura (BEGIN; SET TRANSACTION READ ONLY, comprobado antes de usarla).
import { writeFileSync, mkdirSync } from 'node:fs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { crearCatalogo, EMPRESA_A } from '../../supabase/functions/_shared/luna29/catalogoFicticio.mjs';
import { fuenteFicticia, metadatosFicticios } from '../../supabase/functions/_shared/luna29/inventarioFicticio.mjs';

/** { fuente, metadatos, empresa, modo } o null si no hay acceso de solo lectura. */
export async function prepararFuente({ ficticio = process.argv.includes('--ficticio') } = {}) {
  if (ficticio) {
    const d = crearCatalogo();
    return { fuente: fuenteFicticia(d, EMPRESA_A), metadatos: metadatosFicticios(d, EMPRESA_A), empresa: EMPRESA_A, modo: 'ficticio', datos: d };
  }
  const { crearLectura, MORLA } = await import('../luna2912/lecturaMorla.mjs');
  const f = crearLectura();
  if (!f) return null;
  if (!(await f.probarSoloLectura())) throw new Error('la transacción no resultó de solo lectura: se detiene');
  return { fuente: f, metadatos: await f.metadatos(), empresa: MORLA, modo: 'real_solo_lectura' };
}

/** Corre una conversación (lista de mensajes) con estado. Devuelve los turnos con lo esencial. */
export async function conversar(mensajes, { fuente, metadatos, empresa, opciones = {} }, ahora = Date.now()) {
  let estado = null;
  const turnos = [];
  for (const [i, m] of mensajes.entries()) {
    const r = await atenderTurno({ mensaje: m, estado, fuente, metadatos, empresa, ahora: ahora + i * 60000, opciones });
    estado = r.estado || estado;
    turnos.push({ mensaje: m, r });
  }
  return turnos;
}

export const lineasDe = (r) => (r?.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, estado: l.estado, codigo: l.codigo, descripcion: l.descripcion,
  cantidad: l.cantidad_solicitada, existencia: l.evidencia ? l.evidencia.existencia : null, precio: l.precio_unitario == null ? null : l.precio_unitario / 100,
  importe: (l.importe || 0) / 100, en_subtotal: !!l.en_provisional }));

/** Imprime PASS / FAIL / NO VERIFICABLE por comprobación y devuelve el resumen. */
export function informar(titulo, comprobaciones) {
  console.log('\n' + titulo);
  for (const c of comprobaciones) console.log(`  ${c.resultado.padEnd(15)} ${c.nombre}${c.detalle ? ' — ' + c.detalle : ''}`);
  const n = (x) => comprobaciones.filter((c) => c.resultado === x).length;
  return { PASS: n('PASS'), FAIL: n('FAIL'), 'NO VERIFICABLE': n('NO VERIFICABLE'), OMITIDO: n('OMITIDO') };
}
export const chequeo = (nombre, ok, detalle = '') => ({ nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok ? 'PASS' : 'FAIL', detalle });

export function guardar(nombre, obj) {
  mkdirSync('docs/evidencias/luna2921', { recursive: true });
  writeFileSync(`docs/evidencias/luna2921/${nombre}.json`, JSON.stringify({ generado: new Date().toISOString(), privacidad: 'sin datos personales: solo mensajes de prueba y productos', ...obj }, null, 1));
}
