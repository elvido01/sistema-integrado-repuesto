// Luna 2.9.2.3-B — métricas SEPARADAS a partir de resultados guardados (no llama a nada).
// Sirve para C (simulado) y D (real) y para el auditor local (auditar.mjs).
//
// Separa: derivaciones por turno / conversaciones derivadas / necesarias / innecesarias / faltantes /
// repetidas; intervenciones humanas respetadas; omitidas por pausa humana; cotizaciones incorrectas /
// omitidas; totales matemáticamente incorrectos / no generados; turnos resueltos por controles
// deterministas vs. procesados por el modelo. Clasifica cada derivación (categoría del §12) y cada
// problema (A–G del §14).

/** Lo que se guarda de cada turno además de lo del evaluador (sin texto privado del modelo). */
export function extraComun(r) {
  const usoMotor = (r.evidencias || []).some((e) => e.herramienta === 'motor_comercial');
  return {
    motivo: r.motivo ? String(r.motivo).slice(0, 200) : null, decision_final: r.decision_final || null, atencion_humana: !!r.atencion_humana, duplicado: !!r.duplicado,
    intencion_luna: r.intencion_luna || r.intencion?.intencion || null,
    motor: usoMotor ? { decision: r.motor_decision || null, motivo: r.motor_motivo || null, lineas: (r.cotizacion?.lineas || []).map((l) => ({ estado: l.estado, en_total: l.en_provisional !== false })) } : null,
    herramientas_usadas: (r.evidencias || []).map((e) => `${e.herramienta}:${e.estado}`),
  };
}

const INVENTARIO = /motor_comercial|buscar_productos|consultar_(?:existencia|precios|presentaciones|compatibilidad)/;
export const CATEGORIAS_DERIVACION = ['falta_conocimiento_motos', 'falta_informacion_cliente', 'compatibilidad_no_confirmada', 'producto_no_encontrado', 'error_busqueda',
  'producto_agotado', 'consulta_suplidor', 'negociacion_precio', 'descuento', 'reclamo', 'pago', 'despacho', 'compromiso_vencido', 'intervencion_humana', 'politica_comercial',
  'fallo_tecnico', 'falta_memoria', 'fotografia_no_identificada', 'otra_causa_justificada'];

/** Categoría de una derivación (reglas sobre motivo, intención y evidencia; sin modelo). */
export function categoriaDerivacion(t) { return clasificar(t).categoria; }
/** { categoria, subcausa } — la subcausa explica en palabras simples por qué se derivó. */
export function clasificar(t) {
  const c = categoriaBase(t);
  const m = String(t.motivo || '').toLowerCase(), mm = String(t.motor?.motivo || '').toLowerCase();
  const sub = /confirmacion_compra|pedido_pendiente/.test(mm) ? 'cierre de venta: crear el pedido lo hace una persona'
    : /despacho pendiente/.test(m) ? 'saluda con un despacho pendiente' : /compromiso pendiente/.test(m) ? 'saluda con un compromiso pendiente'
    : /no es motor/.test(mm) ? 'vehículo fuera del rubro (no es motocicleta)' : mm === 'otro' ? 'mensaje de seguimiento sin pieza nueva (urgencia, confirmación, fecha de paso)' : null;
  return { categoria: c, subcausa: sub };
}
function categoriaBase(t) {
  const m = String(t.motivo || t.resumen || '').toLowerCase(), i = t.intencion_luna || t.intencion || '', mm = String(t.motor?.motivo || '').toLowerCase();
  if (/confirmacion_compra|pedido_pendiente/.test(mm)) return 'politica_comercial';
  if (/despacho pendiente/.test(m)) return 'despacho';
  if (/compromiso pendiente/.test(m)) return 'politica_comercial';
  const lineas = t.motor?.lineas || [];
  if (/no pudo (?:interpretar|redactar)|presupuesto de la conversaci|error|tiempo de espera/.test(m)) return 'fallo_tecnico';
  if (/no dej[oó] leer|no puede ver ni o[ií]r/.test(m)) return 'otra_causa_justificada';
  if (/supervisor bloque/.test(m)) return 'politica_comercial';
  if (/vencid/.test(m)) return 'compromiso_vencido';
  if (['seguimiento_envio', 'solicitud_recibo', 'cambio_direccion'].includes(i)) return 'despacho';
  if (i === 'pago') return 'pago';
  if (['reclamacion', 'devolucion', 'garantia'].includes(i)) return 'reclamo';
  if (i === 'descuento') return 'descuento';
  if (i === 'negociacion' || /negoci|rebaja/.test(m)) return 'negociacion_precio';
  if (i === 'foto') return 'fotografia_no_identificada';
  if (i === 'reserva' || i === 'llamada' || i === 'seguimiento_compromiso' || i === 'administrativo') return 'politica_comercial';
  if (lineas.length) {
    if (lineas.some((l) => l.estado === 'no_registrada' || l.estado === 'sin_resultados')) return 'producto_no_encontrado';
    if (lineas.some((l) => /aclaracion|revision|compat/.test(l.estado))) return 'compatibilidad_no_confirmada';
    if (lineas.every((l) => /agotad|existencia_insuficiente|pedido/.test(l.estado))) return 'producto_agotado';
  }
  if (t.motor?.decision === 'error') return 'error_busqueda';
  if (/suplidor/.test(m)) return 'consulta_suplidor';
  if (/qu[eé] moto|falta|sin moto/.test(m) || t.motor?.decision === 'aclarar') return 'falta_informacion_cliente';
  if (i === 'producto' && !(t.herramientas_usadas || []).some((h) => INVENTARIO.test(h))) return 'error_busqueda';
  return 'otra_causa_justificada';
}

const NECESITA_HERRAMIENTA = new Set(['despacho', 'pago']); // no hay tabla de despachos ni verificación de pagos en MotoFlow
const CONOCIMIENTO = new Set(['falta_conocimiento_motos', 'compatibilidad_no_confirmada', 'producto_no_encontrado', 'fotografia_no_identificada']);
const PROBLEMA = { falta_conocimiento_motos: 'A', compatibilidad_no_confirmada: 'A', fotografia_no_identificada: 'A', producto_no_encontrado: 'B', error_busqueda: 'B',
  falta_memoria: 'C', despacho: 'E', pago: 'E', producto_agotado: 'E', consulta_suplidor: 'E', politica_comercial: 'F', reclamo: 'F', descuento: 'F', negociacion_precio: 'F',
  compromiso_vencido: 'F', intervencion_humana: 'F', fallo_tecnico: 'G', falta_informacion_cliente: 'F', otra_causa_justificada: 'F' };
export const PROBLEMAS = { A: 'falta de conocimiento', B: 'fallo del buscador', C: 'fallo de memoria', D: 'fallo del modelo', E: 'información que falta en MotoFlow', F: 'política comercial', G: 'limitación de una herramienta' };

export function metricasB(lista) {
  const T = lista.flatMap((c) => c.turnos.map((t) => ({ ...t, conv: c.id, veredicto: c.veredicto })));
  const fallas = (t, tipo) => (t.fallas || []).filter((f) => f.tipo === tipo);
  const deriva = (t) => t.accion === 'derivar' || t.decision_final === 'DERIVAR' || t.decision_final === 'BLOQUEAR';
  const pausa = (t) => t.atencion_humana || /persona est[aá] atendiendo/.test(t.motivo || '') || (t.no_verificables || []).some((x) => /pausa humana/.test(x));
  // Derivaciones, una por una.
  const derivaciones = [];
  const vistas = new Map();
  for (const t of T.filter(deriva)) {
    const { categoria, subcausa } = clasificar(t);
    const clave = `${t.conv}:${categoria}`;
    const repetida = vistas.has(clave);
    vistas.set(clave, true);
    const innecesaria = fallas(t, 'derivacion_innecesaria').length > 0;
    const usoInventario = (t.herramientas_usadas || []).some((h) => INVENTARIO.test(h));
    derivaciones.push({ conversacion: t.conv, turno: t.n, categoria, subcausa, problema: PROBLEMA[categoria] || 'F', necesaria: !innecesaria, innecesaria, repetida,
      podia_resolver_consultando_inventario: ['producto_no_encontrado', 'error_busqueda'].includes(categoria) && !usoInventario,
      podia_preguntar: ['falta_informacion_cliente', 'compatibilidad_no_confirmada'].includes(categoria),
      necesita_herramienta_inexistente: NECESITA_HERRAMIENTA.has(categoria), necesita_conocimiento: CONOCIMIENTO.has(categoria),
      oportunidad_aprendizaje_31: CONOCIMIENTO.has(categoria) || categoria === 'error_busqueda', bloqueada_por_supervisor: t.decision_final === 'BLOQUEAR' });
  }
  const faltantes = T.filter((t) => fallas(t, 'derivacion_faltante').length).map((t) => ({ conversacion: t.conv, turno: t.n, en_pausa_humana: pausa(t) }));
  const porCategoria = Object.fromEntries(CATEGORIAS_DERIVACION.map((k) => [k, derivaciones.filter((d) => d.categoria === k).length]).filter(([, n]) => n));
  // Turnos en que Luna debía actuar (excluye pausa humana y duplicados).
  const actuables = T.filter((t) => !pausa(t) && !t.duplicado && !t.nv); // un turno NO VERIFICABLE no cuenta ni a favor ni en contra
  const autonomos = actuables.filter((t) => !deriva(t) && t.accion !== 'omitir' && !(t.fallas || []).length);
  const convDerivadas = new Set(derivaciones.map((d) => d.conversacion));
  // Cotizaciones y totales.
  const esCotizar = (t) => ['cotizar', 'cotizar_parcial'].includes(t.accion);
  const cotIncorrectas = T.filter((t) => esCotizar(t) && (t.fallas || []).some((f) => ['precio_inventado', 'precio_indebido', 'total', 'compatibilidad', 'existencia_falsa'].includes(f.tipo)));
  const cotOmitidas = T.filter((t) => !esCotizar(t) && fallas(t, 'decision').some((f) => /∉[^∉]*cotizar/.test(f.detalle || '')));
  const totales = T.flatMap((t) => fallas(t, 'total').map((f) => ({ conversacion: t.conv, turno: t.n, detalle: f.detalle, tipo: !t.texto || ['omitir', 'derivar'].includes(t.accion) ? 'no_generado' : 'matematicamente_incorrecto',
    accion: t.accion, motivo: t.motivo || (t.no_verificables || []).join('; ') || null })));
  // Deterministas vs modelo (solo D trae llamadas reales por turno).
  const conModelo = T.filter((t) => Array.isArray(t.llamadas_modelo_reales));
  const pct = (a, b) => (b ? +(100 * a / b).toFixed(1) : 0);
  const oportunidadesVenta = T.filter((t) => (t.intencion_luna || t.intencion) === 'producto' && (fallas(t, 'derivacion_innecesaria').length || cotOmitidas.includes(t)))
    .map((t) => ({ conversacion: t.conv, turno: t.n, motivo: fallas(t, 'derivacion_innecesaria').length ? 'derivó una consulta de producto que podía resolver' : 'no cotizó cuando correspondía' }));
  return {
    conversaciones: lista.length, turnos: T.length,
    conversaciones_completamente_resueltas: lista.filter((c) => c.veredicto === 'APROBADA' && !c.turnos.some(deriva)).length,
    conversaciones_parcialmente_resueltas: lista.filter((c) => (c.veredicto === 'APROBADA' && c.turnos.some(deriva)) || c.veredicto === 'PARCIAL').length,
    conversaciones_con_al_menos_una_derivacion: convDerivadas.size,
    derivaciones_por_turno: derivaciones.length, derivaciones_necesarias: derivaciones.filter((d) => d.necesaria).length,
    derivaciones_innecesarias: derivaciones.filter((d) => d.innecesaria).length, derivaciones_repetidas: derivaciones.filter((d) => d.repetida).length,
    derivaciones_faltantes: faltantes.length, derivaciones_faltantes_en_pausa_humana: faltantes.filter((f) => f.en_pausa_humana).length,
    derivaciones_por_categoria: porCategoria,
    derivaciones_por_subcausa: derivaciones.reduce((a, d) => { if (d.subcausa) a[d.subcausa] = (a[d.subcausa] || 0) + 1; return a; }, {}),
    derivaciones_por_problema: Object.fromEntries(Object.keys(PROBLEMAS).map((k) => [`${k} ${PROBLEMAS[k]}`, derivaciones.filter((d) => d.problema === k).length])),
    derivaciones_evitables_consultando_inventario: derivaciones.filter((d) => d.podia_resolver_consultando_inventario).length,
    derivaciones_evitables_preguntando: derivaciones.filter((d) => d.podia_preguntar).length,
    derivaciones_por_herramienta_inexistente: derivaciones.filter((d) => d.necesita_herramienta_inexistente).length,
    derivaciones_por_conocimiento: derivaciones.filter((d) => d.necesita_conocimiento).length,
    intervenciones_humanas_respetadas: T.filter((t) => pausa(t) && t.accion === 'omitir').length,
    conversaciones_con_pausa_humana: new Set(T.filter(pausa).map((t) => t.conv)).size,
    turnos_no_verificables_excluidos: T.filter((t) => t.nv).length, turnos_actuables: actuables.length, turnos_resueltos_autonomamente: autonomos.length,
    porcentaje_autonomia_comercial: pct(autonomos.length, actuables.length),
    porcentaje_oportunidades_aprendizaje: pct(derivaciones.filter((d) => d.oportunidad_aprendizaje_31).length, derivaciones.length),
    cotizaciones_incorrectas: cotIncorrectas.length, cotizaciones_omitidas: cotOmitidas.length,
    totales_matematicamente_incorrectos: totales.filter((x) => x.tipo === 'matematicamente_incorrecto').length, totales_no_generados: totales.filter((x) => x.tipo === 'no_generado').length,
    detalle_totales: totales,
    turnos_procesados_por_el_modelo: conModelo.filter((t) => t.llamadas_modelo_reales.length > 0).length,
    turnos_resueltos_por_controles_deterministas: conModelo.length ? conModelo.filter((t) => t.llamadas_modelo_reales.length === 0).length : null,
    oportunidades_de_venta_potencialmente_perdidas: oportunidadesVenta.length, detalle_oportunidades_venta: oportunidadesVenta,
    detalle_derivaciones: derivaciones, detalle_faltantes: faltantes,
  };
}

/** Supervisor: propuesta original del modelo vs. decisión final (solo turnos con borradores). */
export function tablaSupervisor(lista) {
  const filas = [];
  for (const c of lista) for (const t of c.turnos) {
    const b = t.borradores || [];
    if (!b.length || b[0].autorizada) continue;
    filas.push({ conversacion: c.id, turno: t.n, propuesta_original: b[0].respuesta, accion_original: b[0].accion, motivos_rechazo: b[0].bloqueos.map((x) => x.motivo),
      correccion: b[1] ? { respuesta: b[1].respuesta, autorizada: b[1].autorizada } : null, decision_final: t.decision_final, respuesta_final: t.texto ? String(t.texto).slice(0, 400) : null,
      evidencia_disponible: t.herramientas_usadas || (t.herramientas_detalle || []).map((h) => `${h.herramienta}:${h.estado}`) });
  }
  const motivos = {};
  for (const f of filas) for (const m of f.motivos_rechazo) motivos[m] = (motivos[m] || 0) + 1;
  return { errores_que_habria_cometido_sin_supervisor: filas.length, corregidos_en_la_regeneracion: filas.filter((f) => f.correccion?.autorizada).length,
    bloqueados_derivados_sin_texto: filas.filter((f) => f.decision_final === 'BLOQUEAR').length, por_motivo: motivos, detalle: filas };
}
