// Luna 2.9 — examen de 200 casos: A (lote histórico de GPT-6 Luna) vs B (motor 2.9).
//
//   node scripts/luna2912/examen200.mjs [--lote <archivo.jsonl>]
//
// A NO se vuelve a ejecutar (llamadas de pago no autorizadas): se leen sus
// resultados guardados (node_modules/bench/<lote>.jsonl, privado). B es
// determinista: corre los 200 mensajes con el inventario REAL de Morla en solo
// lectura, sin IA. Al repositorio solo van TOTALES (sin textos de clientes); el
// detalle queda en node_modules/bench/luna29-examen-200.json (privado, no versionado).
// La corrección de cada respuesta necesita una revisión humana: no se presume.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';

const DIR = 'node_modules/bench/';
const loteArg = process.argv.indexOf('--lote');
const LOTE = loteArg > 0 ? process.argv[loteArg + 1] : DIR + '3de9c5663d7bce95.jsonl'; // etapa 2.6.3
const MOTO = /de qu[eé] moto es|para qu[eé] moto/i;

async function main() {
  if (!existsSync(DIR + 'casos.json')) { console.log('OMITIDO: los 200 casos privados no están en esta PC.'); return; }
  const casos = JSON.parse(readFileSync(DIR + 'casos.json', 'utf8'));
  // A: resultados guardados de GPT-6 Luna (b = 1).
  let A = null;
  if (existsSync(LOTE)) {
    const filas = readFileSync(LOTE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.b === 1);
    const ms = filas.map((r) => r.ms).sort((x, y) => x - y);
    const tok = filas.flatMap((r) => r.llamadas || []).reduce((s, c) => ({ in: s.in + (c.in || 0), out: s.out + (c.out || 0), cache: s.cache + (c.cache || 0), n: s.n + 1 }), { in: 0, out: 0, cache: 0, n: 0 });
    A = { lote: LOTE.split('/').pop(), modelo: 'gpt-6-luna', casos: filas.length, enviadas: filas.filter((r) => r.dec?.enviar).length,
      silencios: filas.filter((r) => r.dec?.intencion === 'silencio').length, derivadas: filas.filter((r) => !r.dec?.enviar && r.dec?.intencion !== 'silencio').length,
      pregunta_moto: filas.filter((r) => MOTO.test(r.respuesta || '')).length, buscaron: filas.filter((r) => r.busco).length,
      ms_mediana: ms[Math.floor(ms.length / 2)], llamadas_ia: tok.n, tokens: { entrada: tok.in, entrada_en_cache: tok.cache, salida: tok.out },
      tokens_por_caso: { entrada: Math.round(tok.in / filas.length), salida: Math.round(tok.out / filas.length) } };
  }
  // B: motor nuevo con inventario real en solo lectura.
  const { crearLectura, MORLA } = await import('./lecturaMorla.mjs');
  const f = crearLectura();
  if (!f) { console.log('OMITIDO: sin token local de solo lectura.'); return; }
  if (!(await f.probarSoloLectura())) throw new Error('la transacción no resultó de solo lectura');
  const metadatos = await f.metadatos();
  // Lo que la empresa escribió (dirección, horario, envíos): GPT-6 Luna también lo tenía.
  const tienda = await f.sql(`SELECT row_to_json(t) FROM (SELECT nombre, direccion1, direccion, crm_agente_info FROM public.config_empresa WHERE tenant_id = '${MORLA}') t`);
  const detalle = [];
  const dec = {};
  let moto = 0, productos = 0, bloqueos = 0, consultas = 0;
  const tiempos = [];
  for (const [i, c] of casos.entries()) {
    const t0 = Date.now();
    let r;
    try { r = await atenderTurno({ mensaje: c.p, fuente: f, metadatos, empresa: MORLA, ahora: Date.now(), opciones: { tienda } }); }
    catch (e) { r = { decision: 'error', texto: null, rendimiento: { consultas: 0 }, error: String(e?.message || e) }; }
    tiempos.push(Date.now() - t0);
    dec[r.decision] = (dec[r.decision] || 0) + 1;
    if (MOTO.test(r.texto || '')) moto++;
    productos += (r.cotizacion?.lineas || []).filter((l) => l.codigo).length;
    if (r.supervisor && !r.supervisor.autorizada) bloqueos++;
    consultas += r.rendimiento?.consultas || 0;
    detalle.push({ i, p: c.p, decision: r.decision, intencion: r.intencion?.intencion, texto: r.texto, lineas: (r.cotizacion?.lineas || []).map((l) => ({ n: l.nombre, e: l.estado, c: l.codigo })) });
    if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/200`);
  }
  tiempos.sort((x, y) => x - y);
  const B = { motor: 'luna-2.9.2', casos: casos.length, decisiones: dec,
    con_respuesta: (dec.responder || 0) + (dec.cotizar || 0) + (dec.cotizar_parcial || 0) + (dec.aclarar || 0),
    derivadas: dec.derivar || 0, omitidas: dec.omitir || 0, errores: dec.error || 0, pregunta_moto: moto, productos_recuperados: productos,
    bloqueos_supervisor: bloqueos, consultas_inventario: consultas, ms_mediana: tiempos[Math.floor(tiempos.length / 2)], llamadas_ia: 0, tokens: { entrada: 0, salida: 0 } };
  writeFileSync(DIR + 'luna29-examen-200.json', JSON.stringify({ generado: new Date().toISOString(), detalle }, null, 1));
  const salida = { generado: new Date().toISOString(),
    nota: 'A = lote guardado de GPT-6 Luna (no se re-ejecutó: pago no autorizado). B = motor 2.9 determinista con inventario real en solo lectura. «Con respuesta» no significa «correcta»: la corrección requiere revisión humana (NO VERIFICABLE aquí). El tiempo de B incluye la latencia de la API de administración (una consulta a la vez), no la de producción.',
    A, B, costo: { A_formula: 'tokens_entrada_sin_cache × precio_entrada + tokens_en_cache × precio_cache + tokens_salida × precio_salida (tarifa de gpt-6-luna no registrada en el repositorio)', B_usd: 0 },
    privacidad: 'sin textos de clientes en este archivo' };
  mkdirSync('docs/evidencias/luna2912', { recursive: true });
  writeFileSync('docs/evidencias/luna2912/examen-200.json', JSON.stringify(salida, null, 1));
  console.log(JSON.stringify({ A, B }, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
