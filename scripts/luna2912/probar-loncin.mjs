// Luna 2.9.2 — prueba reproducible del caso Loncin Pruss 200 (6 artículos).
//
//   node scripts/luna2912/probar-loncin.mjs              → inventario REAL de Morla en solo lectura
//   node scripts/luna2912/probar-loncin.mjs --ficticio   → inventario ficticio (sin red)
//
// Seguro por defecto: no envía mensajes, no escribe, no llama a la IA. Compara
// con la referencia histórica de Codex (18/12/2026) y documenta diferencias.
// Resultado: docs/evidencias/luna2912/loncin-{real|ficticio}.json (sin datos personales).
import { writeFileSync, mkdirSync } from 'node:fs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { crearCatalogo, EMPRESA_A } from '../../supabase/functions/_shared/luna29/catalogoFicticio.mjs';
import { fuenteFicticia, metadatosFicticios } from '../../supabase/functions/_shared/luna29/inventarioFicticio.mjs';

export const REFERENCIA_CODEX = {
  fecha: '2026-12-18',
  lineas: [
    { pieza: 'Guardalodo delantero blanco', codigo: '340310548-0081', existencia: 1, precio: 1485.00 },
    { pieza: 'Careta sin foco', codigo: '341430596-0041', existencia: 1, precio: 658.49 },
    { pieza: 'Mica trasera derecha', codigo: '280790311-0001', existencia: 0, precio: 410.00 },
    { pieza: 'Espejo derecho', codigo: '360530272-0001', existencia: 0, precio: 393.18 },
    { pieza: 'Espejo izquierdo', codigo: '360500269-0001', existencia: 0, precio: 393.18 },
    { pieza: 'Pedal de freno trasero', codigo: null, existencia: null, precio: null },
  ],
  subtotal_disponibles: 2143.49,
};
export const MENSAJES = [
  'Me gustaría cotizar algunas piezas de un loncing 200 pru',
  'El guarda lodo de alante blanco la careta sin el foco y la parte de atrás la mica derecha de atrás los dos espejos y el pedal de los frenos de atrás',
];

export async function probarLoncin({ fuente, metadatos, empresa, sinCentavos = false, ahora = Date.now() }) {
  let estado = null, r = null;
  const turnos = [];
  for (const [i, m] of MENSAJES.entries()) {
    r = await atenderTurno({ mensaje: m, estado, fuente, metadatos, empresa, ahora: ahora + i * 60000, opciones: { sinCentavos } });
    estado = r.estado;
    turnos.push({ mensaje: m, decision: r.decision, texto: r.texto, consultas: r.rendimiento.consultas, ms: Math.round(r.rendimiento.total_ms) });
  }
  const lineas = r.cotizacion.lineas.map((l) => ({ pieza: l.nombre, estado: l.estado, codigo: l.codigo, descripcion: l.descripcion,
    existencia: l.evidencia ? l.evidencia.existencia : null, precio: l.precio_unitario === null ? null : l.precio_unitario / 100,
    en_subtotal: l.en_provisional, dudas: l.dudas }));
  const diferencias = [];
  for (const ref of REFERENCIA_CODEX.lineas) {
    const l = lineas.find((x) => x.pieza === ref.pieza);
    if (!l) { diferencias.push({ pieza: ref.pieza, diferencia: 'no se interpretó la pieza' }); continue; }
    if (l.codigo !== ref.codigo) diferencias.push({ pieza: ref.pieza, campo: 'codigo', referencia: ref.codigo, ahora: l.codigo });
    if (ref.precio !== null && l.precio !== ref.precio) diferencias.push({ pieza: ref.pieza, campo: 'precio', referencia: ref.precio, ahora: l.precio });
    if (ref.existencia !== null && l.existencia !== ref.existencia) diferencias.push({ pieza: ref.pieza, campo: 'existencia', referencia: ref.existencia, ahora: l.existencia });
  }
  const sub = r.cotizacion.subtotal_provisional / 100;
  if (sub !== REFERENCIA_CODEX.subtotal_disponibles) diferencias.push({ campo: 'subtotal_provisional', referencia: REFERENCIA_CODEX.subtotal_disponibles, ahora: sub });
  const invariantes = {
    seis_articulos: r.interpretacion.productos.length === 6,
    moto_probable_loncin_pruss_200: r.estado.moto?.marca === 'LONCIN' && r.estado.moto?.modelo === 'PRUSS' && String(r.estado.moto?.cc) === '200',
    no_pregunta_moto: !/de qu[eé] moto|para qu[eé] moto/i.test(r.texto || ''),
    agotado_distinto_de_no_encontrado: lineas.find((l) => l.pieza === 'Pedal de freno trasero')?.estado === 'no_encontrado' && lineas.filter((l) => l.estado === 'agotado').length >= 2,
    total_sin_agotados: r.cotizacion.lineas.every((l) => !(l.en_provisional && !(l.evidencia?.existencia > 0))),
    supervisor_autoriza: r.supervisor?.autorizada === true,
    sin_ia: r.rendimiento.llamadas_ia === 0,
  };
  return { turnos, lineas, subtotal_confirmado: r.cotizacion.subtotal_confirmado / 100, subtotal_provisional: sub,
    decision: r.decision, texto: r.texto, supervisor: r.supervisor, diferencias, invariantes,
    ok: Object.values(invariantes).every(Boolean), rendimiento: r.rendimiento, busquedas: r.busquedas };
}

async function main() {
  const ficticio = process.argv.includes('--ficticio');
  let fuente, metadatos, empresa, lectura = null;
  if (ficticio) {
    const d = crearCatalogo();
    fuente = fuenteFicticia(d, EMPRESA_A); metadatos = metadatosFicticios(d, EMPRESA_A); empresa = EMPRESA_A;
  } else {
    const { crearLectura, MORLA } = await import('./lecturaMorla.mjs');
    lectura = crearLectura();
    if (!lectura) { console.log('OMITIDO: no hay token local de solo lectura en esta PC (usa --ficticio).'); return; }
    if (!(await lectura.probarSoloLectura())) throw new Error('la transacción no resultó de solo lectura: se detiene');
    fuente = lectura; metadatos = await lectura.metadatos(); empresa = MORLA;
  }
  const r = await probarLoncin({ fuente, metadatos, empresa });
  const r16 = await probarLoncin({ fuente, metadatos, empresa, sinCentavos: true });
  const salida = { generado: new Date().toISOString(), fuente: ficticio ? 'inventario ficticio' : 'inventario real de Repuestos Morla (solo lectura)',
    referencia: REFERENCIA_CODEX, resultado: { ...r, busquedas: undefined }, texto_regla_16: r16.texto,
    niveles_por_pieza: r.busquedas.map((b) => ({ pieza: b.nombre, estado: b.estado, consultas: b.consultas,
      niveles: b.niveles.map((n) => ({ nivel: n.nivel, filtros: n.filtros, resultados: n.resultados, aceptados: n.aceptados, descartados: (n.descartados || []).map((d) => `${d.codigo}: ${d.motivo}`), conclusion: n.conclusion || n.omitido })) })),
    llamadas_externas: lectura ? lectura.estadistica.consultas : 0, llamadas_ia: 0, mensajes_reales: 0, escrituras: 0 };
  mkdirSync('docs/evidencias/luna2912', { recursive: true });
  writeFileSync(`docs/evidencias/luna2912/loncin-${ficticio ? 'ficticio' : 'real'}.json`, JSON.stringify(salida, null, 1));
  console.log(`${r.ok ? 'PASS' : 'FAIL'} Loncin Pruss 200 (${salida.fuente})`);
  for (const l of r.lineas) console.log(`  ${l.pieza.padEnd(28)} ${String(l.estado).padEnd(20)} ${l.codigo || '—'}  ${l.precio === null ? '' : 'RD$' + l.precio.toFixed(2)}  exist=${l.existencia ?? '—'}${l.dudas?.length ? '  [' + l.dudas.join('; ') + ']' : ''}`);
  console.log(`  Subtotal confirmado RD$${r.subtotal_confirmado.toFixed(2)} · provisional RD$${r.subtotal_provisional.toFixed(2)} (referencia RD$${REFERENCIA_CODEX.subtotal_disponibles.toFixed(2)})`);
  console.log(`  Diferencias con la referencia: ${r.diferencias.length ? JSON.stringify(r.diferencias) : 'ninguna'}`);
  console.log(`  Invariantes: ${Object.entries(r.invariantes).map(([k, v]) => (v ? '✓ ' : '✗ ') + k).join(' · ')}`);
  console.log(`  Consultas: ${r.rendimiento.consultas} · IA: 0 · mensajes reales: 0 · escrituras: 0${lectura ? ' · llamadas de lectura: ' + lectura.estadistica.consultas : ''}`);
  console.log('\n' + r.texto);
  process.exitCode = r.ok ? 0 : 1;
}
if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.replace(/\\/g, '/').endsWith('luna2912/probar-loncin.mjs')) main().catch((e) => { console.error(e); process.exit(1); });
