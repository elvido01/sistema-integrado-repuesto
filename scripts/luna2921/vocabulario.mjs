// Luna 2.9.2.1 — descubrimiento de vocabulario desde el inventario REAL (solo lectura).
//
//   node scripts/luna2921/vocabulario.mjs            → mide la cobertura del diccionario y propone términos
//   node scripts/luna2921/vocabulario.mjs --ficticio → lo mismo sobre el catálogo ficticio (sin red)
//
// Lee SOLO las descripciones de productos activos de Morla (READ ONLY). No toca
// precios ni existencias. Calcula la «familia» de cada descripción (cómo empieza,
// saltando KIT/JUEGO/SET) y mide qué parte reconoce el diccionario.
// Las propuestas NO se aprueban solas: se revisan y se incorporan a mano
// (diccionario.mjs) o, cuando esté la migración 2.9, desde el laboratorio.
// Evidencia: docs/evidencias/luna2921/vocabulario-{real|ficticio}.json (solo
// palabras del catálogo y conteos; sin clientes ni precios).
import { writeFileSync, mkdirSync } from 'node:fs';
import { conceptoDeDescripcion, CONCEPTOS, DICCIONARIO_BASE } from '../../supabase/functions/_shared/luna29/diccionario.mjs';
import { plano, singular } from '../../supabase/functions/_shared/luna29/texto.mjs';

const SALTAR = new Set(['kit', 'juego', 'jgo', 'set', 'de', 'par']);

/** Familia «cruda»: la primera palabra con letras que no sea KIT/JUEGO/SET/DE. */
export function cabeza(desc) {
  const ws = plano(desc).split(' ').filter((w) => /[a-z]/.test(w));
  const w = ws.find((x) => !SALTAR.has(x)) || ws[0] || '';
  return singular(w);
}

export function medir(descripciones, { minimo = 8 } = {}) {
  const fam = new Map();
  let reconocidas = 0;
  for (const d of descripciones) {
    const c = cabeza(d);
    if (!c) continue;
    const k = conceptoDeDescripcion(d).k;
    if (k && k !== 'kit') reconocidas++;
    const f = fam.get(c) || { familia: c, productos: 0, concepto: null };
    f.productos++; if (k && k !== 'kit') f.concepto = f.concepto || k;
    fam.set(c, f);
  }
  const lista = [...fam.values()].sort((a, b) => b.productos - a.productos);
  const frecuentes = lista.filter((f) => f.productos >= minimo);
  const cubiertas = frecuentes.filter((f) => f.concepto);
  return {
    productos: descripciones.length,
    productos_reconocidos: reconocidas,
    cobertura_productos: Math.round((reconocidas / Math.max(1, descripciones.length)) * 1000) / 10,
    familias_total: lista.length,
    familias_frecuentes: frecuentes.length, umbral_frecuente: minimo,
    familias_frecuentes_cubiertas: cubiertas.length,
    cobertura_familias_frecuentes: Math.round((cubiertas.length / Math.max(1, frecuentes.length)) * 1000) / 10,
    sin_cubrir: frecuentes.filter((f) => !f.concepto).map((f) => ({ familia: f.familia, productos: f.productos })),
    cubiertas: cubiertas.map((f) => ({ familia: f.familia, productos: f.productos, concepto: f.concepto })),
  };
}

async function main() {
  const ficticio = process.argv.includes('--ficticio');
  let descripciones, marcas = [], modelos = [], fuente;
  if (ficticio) {
    const { crearCatalogo, EMPRESA_A } = await import('../../supabase/functions/_shared/luna29/catalogoFicticio.mjs');
    const d = crearCatalogo();
    descripciones = d.productos.filter((p) => p.tenant_id === EMPRESA_A && p.activo).map((p) => p.descripcion);
    fuente = 'catálogo ficticio';
  } else {
    const { crearLectura, MORLA } = await import('../luna2912/lecturaMorla.mjs');
    const f = crearLectura();
    if (!f) { console.log('OMITIDO: sin token local de solo lectura.'); return; }
    if (!(await f.probarSoloLectura())) throw new Error('la transacción no resultó de solo lectura');
    descripciones = await f.sql(`SELECT coalesce(json_agg(descripcion), '[]'::json) FROM public.productos WHERE tenant_id = '${MORLA}' AND activo AND coalesce(btrim(descripcion), '') <> ''`);
    const meta = await f.metadatos(); marcas = meta.marcas; modelos = meta.modelos;
    fuente = 'inventario real de Repuestos Morla (solo lectura)';
  }
  const m = medir(descripciones);
  const salida = { generado: new Date().toISOString(), fuente, conceptos: CONCEPTOS.length, entradas_diccionario: DICCIONARIO_BASE.length,
    marcas: marcas.length, modelos: modelos.length, ...m, nota: 'Familias = cómo empieza la descripción (sin KIT/JUEGO/SET). Las propuestas no se aprueban solas.' };
  mkdirSync('docs/evidencias/luna2921', { recursive: true });
  writeFileSync(`docs/evidencias/luna2921/vocabulario-${ficticio ? 'ficticio' : 'real'}.json`, JSON.stringify(salida, null, 1));
  console.log(`${fuente}: ${m.productos} productos · reconocidos ${m.cobertura_productos}% · familias frecuentes (≥${m.umbral_frecuente}) ${m.familias_frecuentes_cubiertas}/${m.familias_frecuentes} = ${m.cobertura_familias_frecuentes}%`);
  console.log('Sin cubrir:', m.sin_cubrir.map((f) => `${f.familia}(${f.productos})`).join(' '));
}
if (process.argv[1]?.endsWith('vocabulario.mjs')) main().catch((e) => { console.error(e); process.exit(1); });
