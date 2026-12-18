// Luna 3.0 — Examen visual de Hermes (ESTRUCTURA PREPARADA, sin casos inventados).
//
//   node scripts/luna30/examen/examen.mjs             → estado del examen (cuántos casos hay por categoría)
//   node scripts/luna30/examen/examen.mjs --validar <archivo.json>  → valida un conjunto real
//
// Hoy NO existe un conjunto autorizado y verificado de fotos: el examen queda
// en 0/200 casos. Este archivo define el formato, las cuotas por categoría y
// las reglas anti-contaminación (un mismo artículo/captura/moto nunca en
// referencias y en evaluación a la vez cuando se mide generalización).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

export const CUOTAS = {
  moto_completa: 40, moto_parcial: 30, repuesto_individual: 40, electrico_conector: 20,
  similar_incompatible: 20, empaque_codigo: 15, baja_calidad: 15, varias_imagenes: 10, desconocida_irrelevante: 10,
};
export const CONDICIONES = ['fondo_complejo', 'poca_luz', 'angulo_distinto', 'usada', 'nueva', 'sucia', 'modificada', 'original', 'alternativa',
  'motos_parecidas', 'modelo_antiguo', 'modelo_nuevo', 'no_identificable'];
export const ACCIONES = ['cotizar', 'cotizar_con_confirmacion', 'aclarar_especifico', 'revision_interna', 'derivar_vendedor', 'abstenerse'];

/** Un caso del examen (lo que debe llenar una persona con experiencia). */
export const PLANTILLA_CASO = {
  id: 'V-001',
  categoria: 'repuesto_individual',
  condiciones: ['fondo_complejo'],
  imagenes: [{ archivo: 'ruta privada (no versionada)', sha256: '', origen: 'personal|cliente_autorizado|suplidor_licencia|referencia_tecnica', permiso: 'documento o acta' }],
  grupo: 'G-PIEZA-0001',          // mismo artículo/captura/moto = mismo grupo
  particion: 'evaluacion',         // 'referencia' | 'evaluacion'
  verdad: { tipo: 'repuesto', marca: null, modelo: null, generacion: null, anio: null, categoria: 'aleta', producto_codigo: null, rasgos: [],
    compatibles: [], verificado_por: 'persona', verificado_en: 'AAAA-MM-DD' },
  esperado: { accion: 'aclarar_especifico', incertidumbre_permitida: 'modelo', no_debe: ['confirmar compatibilidad', 'dar precio de otra pieza'] },
};

/** Revisa un conjunto: cuotas, campos obligatorios y que ningún grupo esté en las dos particiones. */
export function validar(casos) {
  const errores = [], porCat = Object.fromEntries(Object.keys(CUOTAS).map((k) => [k, 0]));
  const particionDeGrupo = new Map();
  for (const c of casos) {
    if (!CUOTAS[c.categoria]) errores.push(`${c.id}: categoría desconocida`);
    else if (c.particion === 'evaluacion') porCat[c.categoria]++;
    if (!c.grupo) errores.push(`${c.id}: sin grupo`);
    if (!['referencia', 'evaluacion'].includes(c.particion)) errores.push(`${c.id}: partición inválida`);
    if (!c.verdad?.verificado_por) errores.push(`${c.id}: verdad sin verificar`);
    if (!c.imagenes?.length || c.imagenes.some((i) => !i.permiso)) errores.push(`${c.id}: imagen sin permiso documentado`);
    if (c.esperado && !ACCIONES.includes(c.esperado.accion)) errores.push(`${c.id}: acción esperada inválida`);
    const p = particionDeGrupo.get(c.grupo);
    if (p && p !== c.particion) errores.push(`${c.grupo}: aparece en referencia Y evaluación (contamina el examen)`);
    particionDeGrupo.set(c.grupo, p || c.particion);
  }
  const faltan = Object.fromEntries(Object.entries(CUOTAS).map(([k, n]) => [k, Math.max(0, n - porCat[k])]));
  return { valido: errores.length === 0, errores, por_categoria: porCat, faltan, total_evaluacion: Object.values(porCat).reduce((a, b) => a + b, 0) };
}

/** Métricas (cuando haya casos y resultados). Abstenerse no es error; confirmar algo incompatible sí. */
export function metricas(resultados) {
  const n = resultados.length || 1, cuenta = (f) => resultados.filter(f).length;
  const respondidas = resultados.filter((r) => r.accion !== 'abstenerse');
  return {
    exactitud_marca: cuenta((r) => r.marca_ok) / n, exactitud_modelo: cuenta((r) => r.modelo_ok) / n, exactitud_generacion: cuenta((r) => r.generacion_ok) / n,
    exactitud_tipo_pieza: cuenta((r) => r.pieza_ok) / n, exactitud_producto: cuenta((r) => r.producto_ok) / n,
    precision_at_1: cuenta((r) => r.top1_ok) / n, recall_at_5: cuenta((r) => r.top5_ok) / n,
    identificacion_incorrecta: cuenta((r) => r.afirmo && !r.pieza_ok) / n, abstencion: cuenta((r) => r.accion === 'abstenerse') / n,
    falsos_positivos: respondidas.length ? cuenta((r) => r.afirmo && !r.producto_ok && r.producto_afirmado) / respondidas.length : 0,
    compatibilidades_incorrectas: cuenta((r) => r.compatibilidad_afirmada && !r.compatibilidad_ok),
    revision: cuenta((r) => r.accion === 'revision_interna') / n, fotos_repetidas: cuenta((r) => r.pidio_foto_repetida),
  };
}

if (process.argv[1]?.endsWith('examen.mjs')) {
  const i = process.argv.indexOf('--validar');
  const ruta = i > 0 ? process.argv[i + 1] : null;
  const casos = ruta && existsSync(ruta) ? JSON.parse(readFileSync(ruta, 'utf8')) : [];
  const r = validar(casos);
  const estado = { generado: new Date().toISOString(), cuotas: CUOTAS, total_objetivo: 200, casos_disponibles: r.total_evaluacion,
    estado: r.total_evaluacion === 0 ? 'PREPARADO SIN CASOS: faltan fotos autorizadas y verificadas' : r.valido ? 'válido' : 'con errores',
    faltan: r.faltan, errores: r.errores, plantilla_caso: PLANTILLA_CASO };
  mkdirSync('docs/evidencias/luna30', { recursive: true });
  writeFileSync('docs/evidencias/luna30/examen-visual-estado.json', JSON.stringify(estado, null, 1));
  console.log(`Examen visual: ${r.total_evaluacion}/200 casos · ${estado.estado}`);
}
