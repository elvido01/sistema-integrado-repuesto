// Luna 3.2 — corre el EXAMEN B (200 compatibilidades) (sin red, sin IA, sin base).
//   node scripts/luna32/compat200.mjs                 → motor actual; escribe docs/evidencias/luna32/compatibilidad_200.json
//   node scripts/luna32/compat200.mjs --congelar      → guarda la huella de los casos (antes de la corrida final)
//   node scripts/luna32/compat200.mjs --motor=<dir>   → mismo examen contra OTRO árbol de supabase/functions/_shared
//                                                        (p. ej. el de 224a8af9d, para medir el antes) sin escribir evidencia
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CASOS, CUMPLE, EMPRESA, METADATOS, VERSION_COMPAT200 } from './compat200-casos.mjs';

const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=');
const huellaCasos = createHash('sha256').update(readFileSync('scripts/luna32/compat200-casos.mjs', 'utf8').replace(/\r\n/g, '\n')).digest('hex');
if (process.argv.includes('--congelar')) {
  writeFileSync('scripts/luna32/compat200.huella.json', JSON.stringify({ archivo: 'scripts/luna32/compat200-casos.mjs', sha256: huellaCasos, casos: CASOS.length, version: VERSION_COMPAT200, congelado_en: new Date().toISOString() }, null, 2) + '\n');
  console.log('congelado', huellaCasos, CASOS.length, 'casos');
  process.exit(0);
}
const raiz = arg('motor') || 'supabase/functions/_shared';
const imp = (p) => import(pathToFileURL(`${raiz}/${p}`).href);
const { indiceConocimiento, evaluarCompat } = await imp('luna31/conocimiento.mjs');
const { reconstruirEstado } = await imp('luna29/motor.mjs');
const { prepararMetadatos } = await imp('luna29/moto.mjs');
const { unirDiccionario } = await imp('luna29/diccionario.mjs');
const { plano } = await imp('luna29/texto.mjs');

const meta = prepararMetadatos(METADATOS);
meta.palabras = new Set([...meta.modelos, ...meta.marcas].flatMap((m) => plano(m.nombre).split(' ')).filter((w) => w.length >= 2));
const diccionario = unirDiccionario([]);
const ahora = Date.parse('2026-12-24T12:00:00Z');

const resultados = [];
for (const [id, grupo, compat, mensajes, esperado, op = {}] of CASOS) {
  const historial = mensajes.map((texto, i) => ({ quien: 'cliente', texto, cuando: new Date(ahora - (mensajes.length - i) * 60000).toISOString() }));
  const e = reconstruirEstado(historial, { meta, diccionario });
  const item = (e.items || []).filter((x) => x.estado !== 'eliminado').at(-1) || null;
  if (esperado.startsWith('pedido:')) {
    const [campo, valor] = esperado.slice(7).split('=');
    const obtenido = item ? item[campo] ?? null : null;
    resultados.push({ id, grupo, mensajes, esperado, obtenido: String(obtenido), ok: String(obtenido) === valor, tipo: 'pedido' });
    continue;
  }
  const ix = indiceConocimiento({ conocimientos: op.conocimientos || [], compatibilidades: compat }, { tenant: EMPRESA, ahora });
  const moto = e.moto ? { ...e.moto, ...(op.moto || {}) } : null;
  const r = evaluarCompat(ix, { codigo: 'P1', tenant_id: EMPRESA }, moto, item, e.dichos || []);
  const estado = r?.estado ?? null;
  resultados.push({ id, grupo, mensajes, esperado, obtenido: estado, ok: CUMPLE[esperado].includes(estado), tipo: 'compat',
    moto: moto ? { modelo: moto.modelo || moto.modelo_texto || null, marca: moto.marca || null, anio: moto.anio || null } : null,
    pieza: item ? { k: item.k, lado: item.lado || null, posicion: item.posicion || null } : null, motivo: r?.motivo || null, pregunta: r?.pregunta || null });
}

const compat = resultados.filter((r) => r.tipo === 'compat');
const confirmaEsperado = (r) => r.esperado === 'confirma';
const m = {
  casos: resultados.length,
  aprobados: resultados.filter((r) => r.ok).length,
  compatibilidades_correctas: compat.filter((r) => confirmaEsperado(r) && r.obtenido === 'COMPATIBLE_CONFIRMADO').length,
  compatibilidades_esperadas: compat.filter(confirmaEsperado).length,
  compatibilidades_falsas: compat.filter((r) => !confirmaEsperado(r) && r.obtenido === 'COMPATIBLE_CONFIRMADO').length,
  incompatibilidades_correctas: compat.filter((r) => r.esperado === 'no' && r.obtenido === 'NO_COMPATIBLE').length,
  incompatibilidades_esperadas: compat.filter((r) => r.esperado === 'no').length,
  preguntas_innecesarias: compat.filter((r) => confirmaEsperado(r) && /^REQUIERE_/.test(r.obtenido || '')).length,
  datos_faltantes_pedidos: compat.filter((r) => /^(marca|modelo|anio|version|lado|posicion|freno|medida)$/.test(r.esperado) && r.ok).length,
  datos_faltantes_esperados: compat.filter((r) => /^(marca|modelo|anio|version|lado|posicion|freno|medida)$/.test(r.esperado)).length,
  conflictos_identificados: compat.filter((r) => r.esperado === 'conflicto' && r.ok).length,
  conflictos_esperados: compat.filter((r) => r.esperado === 'conflicto').length,
  derivaciones_humanas_correctas: compat.filter((r) => r.esperado === 'humano' && r.ok).length,
  humanas_esperadas: compat.filter((r) => r.esperado === 'humano').length,
  // Una relación que DEBÍA bloquearse (no compatible, fuera de rango, conflicto) y no se bloqueó.
  debieron_bloquearse: compat.filter((r) => ['no', 'fuera', 'conflicto'].includes(r.esperado) && !r.ok).length,
  positivos_en_examen: compat.filter(confirmaEsperado).length,
  negativos_en_examen: compat.filter((r) => !confirmaEsperado(r)).length,
};
const porGrupo = {};
for (const r of resultados) { porGrupo[r.grupo] ??= { casos: 0, aprobados: 0 }; porGrupo[r.grupo].casos++; if (r.ok) porGrupo[r.grupo].aprobados++; }
const salida = { version: VERSION_COMPAT200, motor: raiz, huella_casos: huellaCasos, metricas: m, por_grupo: porGrupo, fallos: resultados.filter((r) => !r.ok), resultados };
// 3.2.1: --ids=C01,I01… agrega esos casos (subconjunto crítico) a la salida del auditor.
const ids = (arg('ids') || '').split(',').filter(Boolean);
if (process.argv.includes('--solo-imprimir')) { console.log(JSON.stringify({ metricas: m, por_grupo: porGrupo, ...(ids.length ? { seleccion: resultados.filter((r) => ids.includes(r.id)).map((r) => ({ id: r.id, grupo: r.grupo, esperado: r.esperado, obtenido: r.obtenido, ok: r.ok })) } : {}) })); process.exit(0); } // auditor: no escribe nada
if (arg('motor')) { console.log(JSON.stringify({ motor: raiz, metricas: m, por_grupo: porGrupo, fallos: salida.fallos.map((f) => `${f.id} esperado ${f.esperado} obtuvo ${f.obtenido}`) }, null, 1)); process.exit(0); }
mkdirSync('docs/evidencias/luna32', { recursive: true });
writeFileSync(arg('salida') || 'docs/evidencias/luna32/compatibilidad_200.json', JSON.stringify(salida, null, 1) + '\n');
console.log(JSON.stringify({ metricas: m, por_grupo: porGrupo, fallos: salida.fallos.map((f) => `${f.id} esperado ${f.esperado} obtuvo ${f.obtenido} (${f.motivo || ''})`) }, null, 1));
