// Luna 2.9 — comparación A (implementación publicada) vs B (motor 2.9.1/2.9.2).
//
//   node scripts/luna2912/comparar.mjs                 → inventario ficticio (sin red)
//   node scripts/luna2912/comparar.mjs --solo-lectura  → inventario real de Morla (solo lectura)
//
// A = la parte DETERMINISTA del agente publicado que decide antes de la IA
//     (faltaModelo / faltaPieza / piezaGenerica / respuestaFija de
//     agenteRespuesta.mjs, en el mismo orden que hermes-sugerir) + el atajo de
//     Codex para la Loncin Pruss (pedidoLuna.mjs). Lo que A deja pasar lo
//     redacta GPT-6 Luna: eso NO se ejecuta aquí (llamada de pago no
//     autorizada) y se marca «NO VERIFICABLE», nunca como acierto.
// B = el motor nuevo, completo.
// Además: las 22 preguntas rígidas reales (A las mandó todas; es un hecho del registro).
import { writeFileSync, mkdirSync } from 'node:fs';
import { faltaModelo, faltaPieza, piezaGenerica, respuestaFija } from '../../supabase/functions/_shared/agenteRespuesta.mjs';
import { pedidoPruss, consultarVentas, normalizarPedido } from '../../supabase/functions/_shared/pedidoLuna.mjs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { crearCatalogo, EMPRESA_A } from '../../supabase/functions/_shared/luna29/catalogoFicticio.mjs';
import { fuenteFicticia, metadatosFicticios } from '../../supabase/functions/_shared/luna29/inventarioFicticio.mjs';
import { CASOS, correrCaso, verificarCaso, AHORA } from './correr-casos.mjs';
import { PREGUNTAS_RIGIDAS, historialDe } from './preguntasRigidas.mjs';

const PREGUNTA_MOTO = /de qu[eé] moto es|para qu[eé] moto/i;

/** Lo que haría A antes de llamar a la IA (mismo orden que hermes-sugerir). */
export function gateAnterior(caso) {
  const charla = caso.historial.map((h) => (typeof h === 'string' ? { quien: 'cliente', texto: h } : h));
  const contexto = [...charla.slice(-8).map((x) => String(x.texto || '')), ''].join('\n');
  const clientes = charla.filter((x) => x.quien === 'cliente').map((x) => x.texto).join('\n');
  const pide = faltaModelo(caso.mensaje, contexto) || faltaPieza(caso.mensaje) || piezaGenerica(caso.mensaje, clientes, 'Repuestos Morla', '');
  if (pide) return { via: 'codigo', texto: pide, pregunta_moto: PREGUNTA_MOTO.test(pide) };
  const fija = respuestaFija(caso.mensaje, '');
  if (fija) return { via: 'codigo', texto: fija.texto, pregunta_moto: false };
  return { via: 'gpt-6-luna', texto: null, pregunta_moto: null };
}

export async function comparar({ fuente, metadatos, empresa, real = false }) {
  // 1. Las 22 preguntas rígidas reales.
  const rigidas = [];
  for (const c of PREGUNTAS_RIGIDAS) {
    const r = await atenderTurno({ mensaje: c.mensaje, historial: historialDe(c, AHORA), fuente, metadatos, empresa, ahora: AHORA });
    const preguntaB = PREGUNTA_MOTO.test(r.texto || '');
    rigidas.push({ id: c.id, necesaria: c.necesaria, motivo: c.motivo, A_pregunto_moto: true, B_pregunto_moto: preguntaB,
      B_decision: r.decision, B_intencion: r.intencion?.intencion, B_texto: (r.texto || '').slice(0, 220), B_consultas: r.rendimiento.consultas });
  }
  const R = {
    total: rigidas.length,
    A: { preguntas_moto: 22, innecesarias: rigidas.filter((x) => !x.necesaria).length, necesarias: rigidas.filter((x) => x.necesaria).length },
    B: { preguntas_moto: rigidas.filter((x) => x.B_pregunto_moto).length,
      innecesarias: rigidas.filter((x) => x.B_pregunto_moto && !x.necesaria).length,
      necesarias_cubiertas: rigidas.filter((x) => x.necesaria && (x.B_pregunto_moto || ['aclarar', 'cotizar', 'cotizar_parcial'].includes(x.B_decision))).length,
      derivadas: rigidas.filter((x) => x.B_decision === 'derivar').length, omitidas: rigidas.filter((x) => x.B_decision === 'omitir').length },
  };

  // 2. Los 20 casos obligatorios.
  const casos = [];
  for (const c of CASOS) {
    const t0 = performance.now();
    const b = await correrCaso(c, { fuente, metadatos, empresa });
    const msB = performance.now() - t0;
    const a = gateAnterior(c);
    const fallas = verificarCaso(c, b, { real });
    const lineas = b.cotizacion?.lineas || [];
    let aLoncin = null;
    if (c.id === 'C01') {
      const filas = pedidoPruss(normalizarPedido(c.historial.map((h) => h.texto).join(' ') + ' ' + c.mensaje));
      const res = await consultarVentas(filas, (termino, modelo, marca) => fuente.buscar({ termino, marca, modelo, incluirCero: true, limite: 100 }));
      aLoncin = { piezas: filas.length, con_codigo: res.filter((x) => x.codigo).length, subtotal: res.reduce((s, x) => s + (x.importe || 0), 0) };
    }
    casos.push({ id: c.id, titulo: c.titulo,
      A: { via: a.via, pregunta_moto: a.pregunta_moto, texto: a.texto, ...(aLoncin ? { atajo_loncin: aLoncin } : {}) },
      B: { decision: b.decision, intencion: b.intencion?.intencion, pregunta_moto: PREGUNTA_MOTO.test(b.texto || ''), productos: lineas.filter((l) => l.codigo).length,
        disponibles: lineas.filter((l) => l.en_provisional).length, consultas: b.rendimiento.consultas, ms: Math.round(msB), supervisor: b.supervisor?.autorizada ?? null,
        verificacion: fallas.length ? 'FAIL' : 'PASS', fallas } });
  }
  const sumB = (f) => casos.reduce((s, c) => s + f(c), 0);
  const C = {
    A: { preguntas_moto_rigidas: casos.filter((c) => c.A.pregunta_moto === true).length, respondidos_por_codigo: casos.filter((c) => c.A.via === 'codigo').length,
      pasan_a_gpt6_luna_no_verificable: casos.filter((c) => c.A.via === 'gpt-6-luna').length },
    B: { pass: casos.filter((c) => c.B.verificacion === 'PASS').length, preguntas_moto: casos.filter((c) => c.B.pregunta_moto).length,
      cotizaciones_completas: casos.filter((c) => c.B.decision === 'cotizar').length, cotizaciones_parciales: casos.filter((c) => c.B.decision === 'cotizar_parcial').length,
      aclaraciones: casos.filter((c) => c.B.decision === 'aclarar').length, derivaciones: casos.filter((c) => c.B.decision === 'derivar').length,
      productos_recuperados: sumB((c) => c.B.productos), consultas: sumB((c) => c.B.consultas), ms_total: sumB((c) => c.B.ms),
      errores_comerciales: sumB((c) => c.B.fallas.filter((f) => /total con|importe en agotado|sin autorización|dio un precio|prometió/.test(f)).length),
      llamadas_ia: 0, costo_usd: 0 },
  };
  return { rigidas, resumen_rigidas: R, casos, resumen_casos: C };
}

async function main() {
  const real = process.argv.includes('--solo-lectura');
  let fuente, metadatos, empresa, lectura = null;
  if (real) {
    const { crearLectura, MORLA } = await import('./lecturaMorla.mjs');
    lectura = crearLectura();
    if (!lectura) { console.log('OMITIDO: sin token local de solo lectura.'); return; }
    if (!(await lectura.probarSoloLectura())) throw new Error('la transacción no resultó de solo lectura');
    fuente = lectura; metadatos = await lectura.metadatos(); empresa = MORLA;
  } else {
    const d = crearCatalogo(); fuente = fuenteFicticia(d, EMPRESA_A); metadatos = metadatosFicticios(d, EMPRESA_A); empresa = EMPRESA_A;
  }
  const r = await comparar({ fuente, metadatos, empresa, real });
  const salida = { generado: new Date().toISOString(), inventario: real ? 'real Morla (solo lectura)' : 'ficticio',
    nota: 'A = filtros deterministas del agente publicado + atajo Loncin de Codex; lo que A deja a GPT-6 Luna no se ejecutó (llamada de pago no autorizada) y figura como NO VERIFICABLE.',
    ...r, llamadas_lectura: lectura ? lectura.estadistica.consultas : 0, mensajes_reales: 0, escrituras: 0 };
  mkdirSync('docs/evidencias/luna2912', { recursive: true });
  writeFileSync(`docs/evidencias/luna2912/comparacion-${real ? 'real' : 'ficticio'}.json`, JSON.stringify(salida, null, 1));
  console.log('Preguntas rígidas reales (22):', JSON.stringify(r.resumen_rigidas));
  for (const x of r.rigidas) console.log(`  ${x.id} necesaria=${x.necesaria ? 'sí' : 'no'} · A preguntó · B ${x.B_pregunto_moto ? 'PREGUNTÓ' : 'no preguntó'} (${x.B_decision}/${x.B_intencion}) — ${x.motivo}`);
  console.log('20 casos:', JSON.stringify(r.resumen_casos));
  for (const c of r.casos) console.log(`  ${c.id} A:${c.A.via}${c.A.pregunta_moto ? ' (pregunta rígida)' : ''} · B:${c.B.decision} ${c.B.verificacion}${c.B.fallas.length ? ' ' + c.B.fallas.join(' | ') : ''}`);
}
if (process.argv[1]?.endsWith('comparar.mjs')) main().catch((e) => { console.error(e); process.exit(1); });
