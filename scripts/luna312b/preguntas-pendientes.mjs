// Luna 3.1.2-B §3.5 — las 5 preguntas pendientes del propietario, cada una con PROPUESTA, EVIDENCIA y CONFIANZA.
// SOLO LECTURA: lee las preguntas y busca en el inventario con la misma función del buscador de Ventas. NO responde,
// NO aprueba y NO guarda nada (la decisión es del administrador en el Centro de Aprendizaje).
//   node scripts/luna312b/preguntas-pendientes.mjs → docs/evidencias/luna312b/preguntas_pendientes.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
const MORLA = '00000000-0000-0000-0000-000000000001';
const TAG = '$p312b$';
const lit = (v) => { const s = String(v); if (s.includes(TAG)) throw new Error('valor no permitido'); return TAG + s + TAG; };
const vendedor = async (t) => (await sql(`select coalesce(json_agg(json_build_object('codigo', codigo, 'descripcion', trim(descripcion), 'precio', precio, 'existencia', existencia, 'modelo', modelo_nombre)), '[]') r
  from (select set_config('luna_lab.tenant', '${MORLA}', true)) x, luna_lab.productos_paginados(25, 0, ${lit(t)}, NULL, NULL, true, NULL)`))[0].r;
const P = (await sql(`select left(id::text, 8) id, tipo, veces, pregunta, creado_en, estado from luna_conocimiento.preguntas where tenant_id = '${MORLA}' and estado = 'pendiente' order by creado_en`)) || [];
const buscar = async (terminos) => { const out = {}; for (const t of terminos) out[t] = (await vendedor(t)).map((p) => ({ ...p, precio: Number(p.precio), existencia: Number(p.existencia) })); return out; };
const PLAN = {
  a8afcf5d: { terminos: ['botella lx200', 'botella pruss', 'botella loncin', 'botella delantera'],
    propuesta: (e) => ({ respuesta_sugerida: 'no_lo_trabajamos (por ahora)', tipo_conocimiento: null,
      porque: `No hay botella registrada para la LX200ZH. Sí hay botellas de la PRUSS 200 (LX200GY-3), agotadas: ${[...new Set(Object.values(e).flat().filter((p) => /botella/i.test(p.descripcion) && /pruss/i.test(p.descripcion)).map((p) => p.codigo + ' ' + p.descripcion.slice(0, 40)))].join('; ') || '—'}. LX200ZH y Pruss son modelos distintos: no se propone equivalencia (suspensión = pieza de seguridad, sin evidencia técnica).`,
      si_el_dueno_sabe_otra_cosa: 'Si existe con otro nombre o código, enseñarlo como «ampliar búsqueda»; nunca como compatibilidad sin referencia del fabricante.' }), confianza: 'alta (en que NO está en el inventario); nula para cualquier equivalencia' },
  '603d29b4': { terminos: ['tapa lateral cg', 'plastico cg', 'kit plasticos cg', 'cover cg'],
    propuesta: () => ({ respuesta_sugerida: 'existe_con_otro_nombre', tipo_conocimiento: 'expresion (coloquial) «plásticos» → «tapa lateral / kit plásticos», ámbito CG',
      porque: 'El cliente dice «plásticos»; en el inventario esas piezas se llaman TAPA LATERAL o KIT PLASTICOS. Hay de CG200/CG 2024-2025; para CG150 no hay registro exacto.',
      si_el_dueno_sabe_otra_cosa: 'Confirmar si las tapas/kit de CG200 montan en CG150 antes de crear cualquier compatibilidad (carrocería: confirmar años).' }), confianza: 'media (el sinónimo es claro; la moto CG150 no)' },
  db47bd0d: { terminos: ['forro tanque', 'forro', 'cubre tanque'],
    propuesta: () => ({ respuesta_sugerida: 'existe_con_otro_nombre (genérico)', tipo_conocimiento: 'ninguno por ahora',
      porque: 'Hay FORRO TANQUE genérico, sin moto en la descripción y con existencia 0. No hay evidencia de que sea para Spray.',
      si_el_dueno_sabe_otra_cosa: 'Si el forro genérico sirve para cualquier tanque, enseñarlo como asociación «forro de tanque» → ese código (búsqueda), no como compatibilidad.' }), confianza: 'baja' },
  b8d40bef: { terminos: ['cover tanque pruss', 'cover pruss', 'plastico pruss', 'tapa lateral pruss'],
    propuesta: () => ({ respuesta_sugerida: 'existe_con_otro_nombre', tipo_conocimiento: 'expresion (coloquial) «plásticos» → «cover / tapa», ámbito Pruss',
      porque: 'Para la Pruss los plásticos están como COVER DE TANQUE DERECHO / IZQUIERDO PRUSS (con existencia). Preguntaron 2 veces.',
      si_el_dueno_sabe_otra_cosa: 'Confirmar qué piezas cuenta el cliente como «plásticos» de la Pruss (cover de tanque, tapas laterales, careta) para enseñar la lista completa.' }), confianza: 'media-alta' },
  '7ff2d8e3': { terminos: ['centro stryker', 'centro clutch tvs', 'centro cloche stryker'],
    propuesta: () => ({ respuesta_sugerida: 'preguntar al cliente si quiere la pieza sola o el conjunto, con los dos precios', tipo_conocimiento: 'asociacion (buscar_tambien) centro de cloche Stryker 125 → 005972 y 004022',
      porque: '005972 es el centro solo (más barato) y 004022 el conjunto completo; ambos tienen STRYKER 125 entre sus modelos. Ya es el comportamiento de 3.1.2-B (S4/P2: las opciones salen con su precio antes de la pregunta).',
      si_el_dueno_sabe_otra_cosa: 'Si casi siempre piden la pieza sola, enseñar «ofrecer primero 005972» (recomendación, no compatibilidad).' }), confianza: 'alta (los dos códigos existen con STRYKER 125 en sus modelos)' },
};
const salida = { etapa: '3.1.2-B §3.5', leido: new Date().toISOString(), nota: 'Propuestas para el administrador. NINGUNA fue aprobada ni respondida: queda en sus manos en el Centro de Aprendizaje.', aprobadas_por_luna: 0, preguntas: [] };
for (const p of P) {
  const plan = PLAN[p.id];
  const evidencia = plan ? await buscar(plan.terminos) : {};
  const resumen = Object.fromEntries(Object.entries(evidencia).map(([t, xs]) => [t, xs.slice(0, 8).map((x) => `${x.codigo} ${x.descripcion.slice(0, 55)} · RD$${x.precio} · existencia ${x.existencia}`)]));
  salida.preguntas.push({ id: p.id, tipo: p.tipo, veces: p.veces, creada: p.creado_en, estado: p.estado, pregunta: p.pregunta, propuesta: plan ? plan.propuesta(evidencia) : null, confianza: plan?.confianza || null, evidencia_inventario: resumen });
}
mkdirSync('docs/evidencias/luna312b', { recursive: true });
writeFileSync('docs/evidencias/luna312b/preguntas_pendientes.json', JSON.stringify(salida, null, 1) + '\n');
for (const q of salida.preguntas) console.log(q.id, '|', q.propuesta?.respuesta_sugerida, '|', q.confianza, '|', Object.values(q.evidencia_inventario).flat().length, 'filas');
