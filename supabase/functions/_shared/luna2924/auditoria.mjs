// Luna 3.2.2-A — registro auditable de la búsqueda comercial de cada decisión (luna_prod.decisiones.auditoria_busqueda).
// Puro (sin red): lo usan producción (luna2924/produccion.mjs) y la vista del laboratorio (scripts/luna312/casos-gpt312.mjs).
//
// Escenarios (uno principal) — un resultado vacío NUNCA se confunde con una búsqueda no realizada:
//   A con_resultados        se consultó y hay candidatos con existencia o líneas cotizables
//   B sin_resultados        se consultó y el inventario no devolvió nada (o solo agotados sin descartes)
//   C no_corresponde        no se buscó porque el mensaje no pide producto (saludo, pago, personal…)
//   D pieza_sin_identificar no se buscó porque falta identificar la pieza (o la moto sin marca para explorar)
//   E fallida               se intentó consultar y el inventario dio error (ningún resultado)
//   F con_descartes         se consultó, hubo filas, pero todas se descartaron (otra pieza, otra moto…)
//   G sin_lineas            marca adicional (genera_lineas=false): se buscó y no salió línea de cotización
//   H alternativas          marca adicional (3.2.3): el cliente acepta algo parecido y se hizo una búsqueda NUEVA de la misma pieza
//                           en otras motos (candidatos POR REVISAR, sin compatibilidad confirmada)
// No guarda razonamientos del modelo ni datos del cliente: solo términos de búsqueda, filtros, códigos y motivos.

export const VERSION_AUDITORIA = 1;
// = VERSION_PRODUCCION de produccion.mjs y VERSION_MOTOR (los auditores comprueban que coinciden). VERSION_322A queda como alias.
export const VERSION_LUNA = 'luna-3.2.5';
export const VERSION_322A = VERSION_LUNA;
const LIM = { consultas: 16, candidatos: 8, descartados: 8, terminos: 8, piezas: 6, motivo: 160 };
const corto = (t, n = LIM.motivo) => (t == null ? null : String(t).replace(/\s+/g, ' ').trim().slice(0, n) || null);

export const SIN_PRODUCTO = new Set(['saludo', 'despedida', 'personal', 'reclamacion', 'pago', 'administrativo', 'solicitud_recibo', 'seguimiento_envio', 'seguimiento_compromiso', 'cambio_direccion', 'llamada', 'devolucion', 'garantia', 'ubicacion', 'horario', 'envio']);
export function motivoSinBusqueda(r) {
  const i = r?.intencion_luna || r?.intencion?.intencion || null;
  if (r?.accion === 'omitir') return 'no se respondió (omitir)';
  if (SIN_PRODUCTO.has(i)) return 'no corresponde buscar: ' + i;
  const items = r?.estado?.motor?.items?.filter?.((x) => x.estado !== 'eliminado') || [];
  if (!items.length) return 'pieza no identificada en el mensaje';
  const m = r?.estado?.motor?.moto;
  if (!m) return 'falta la moto (sin marca para explorar)';
  return 'búsqueda no ejecutada: ' + (r?.motor_motivo || 'sin motivo del motor');
}

/** r = resultado de orquestarTurno (o del motor con .busquedas/.cotizacion/.exploracion/.estado). */
export function auditoriaBusqueda(r) {
  const B = Array.isArray(r?.busquedas) ? r.busquedas : [];
  const niveles = B.flatMap((b) => (b.niveles || []).map((n) => ({ ...n, pieza: b.nombre || null })));
  // Consulta real = nivel con filtros que devolvió un número de filas o un error (los niveles de conclusión no cuentan).
  const hechas = niveles.filter((n) => n.filtros && (n.resultados != null || n.error));
  const nuevas = hechas.filter((n) => !n.cache);
  const filas = hechas.reduce((s, n) => s + (Number(n.resultados) || 0), 0);
  const errores = hechas.filter((n) => n.error).length;
  const lineas = r?.cotizacion?.lineas || [];
  const ex = r?.exploracion || null;
  const candidatos = [...new Set([...lineas.flatMap((l) => [l.codigo, ...(l.opciones || []).map((o) => o?.codigo ?? o)]), ...B.flatMap((b) => (b.opciones || []).map((o) => o?.codigo ?? o)), ...(ex?.candidatos || [])].filter(Boolean))];
  const descartados = [...new Map([...B.flatMap((b) => b.descartados || []), ...(ex?.descartados || [])].filter((d) => d?.codigo).map((d) => [d.codigo, { codigo: d.codigo, motivo: corto(d.motivo, 80) }])).values()];
  const items = (r?.estado?.motor?.items || []).filter((x) => x.estado !== 'eliminado');
  const moto = r?.estado?.motor?.moto || null;
  const activa = r?.estado?.motor?.activa || null;
  let escenario, motivo = null;
  if (!hechas.length) {
    motivo = motivoSinBusqueda(r);
    escenario = /^no corresponde|omitir/.test(motivo) ? 'C' : /pieza no identificada|falta la moto/.test(motivo) ? 'D' : 'D';
  } else if (errores && !filas) escenario = 'E';
  else if (candidatos.length) escenario = 'A';
  else if (filas && descartados.length) escenario = 'F';
  else escenario = 'B';
  // 3.2.3: búsqueda nueva de alternativas (otra consulta, otro registro: no se mezcla con la búsqueda exacta).
  const alts = Array.isArray(r?.alternativas) ? r.alternativas : [];
  const altConsultas = alts.filter((x) => !x.cache).reduce((s, x) => s + (x.consultas || []).length, 0);
  const realizada = hechas.length > 0 || altConsultas > 0;
  const genera_lineas = lineas.length > 0;
  return {
    v: VERSION_AUDITORIA,
    escenario, escenarios: [escenario, ...(realizada && !genera_lineas ? ['G'] : []), ...(alts.length ? ['H'] : [])],
    realizada, genera_lineas, motivo_sin_busqueda: motivo,
    piezas: items.slice(-LIM.piezas).map((x) => ({ k: x.k, nombre: corto(x.nombre, 60), estado: x.estado })),
    pieza_activa: activa ? { ids: activa.ids, modo: activa.modo } : null,
    transicion: (r?.estado?.motor?.transiciones || []).at(-1) || null,
    moto: moto ? { marca: moto.marca || null, modelo: moto.modelo || null, cc: moto.cc || null, estado: moto.estado || null,
      ...(moto.estado === 'no_registrada' ? { marca_dicha: moto.marca_declarada || null, modelo_dicho: moto.modelo_texto ? String(moto.modelo_texto).toUpperCase() : null, cc_inferido: !!moto.cc_inferido, marca_parecida: moto.marca_parecida || null } : {}) } : null,
    preferencia: r?.estado?.motor?.preferencias?.alternativa || null,
    terminos: [...new Set(hechas.map((n) => n.filtros?.descripcion).filter(Boolean))].slice(0, LIM.terminos),
    filtros: [...new Set(hechas.map((n) => [n.filtros?.marca, n.filtros?.modelo].filter(Boolean).join(' / ')).filter(Boolean))].slice(0, LIM.terminos),
    consultas: hechas.length, consultas_nuevas: nuevas.length, filas, errores,
    detalle: hechas.slice(0, LIM.consultas).map((n) => ({ pieza: corto(n.pieza, 40), nivel: n.nivel, termino: n.filtros?.descripcion || null, marca: n.filtros?.marca || null, modelo: n.filtros?.modelo || null, resultados: n.resultados ?? null, ...(n.error ? { error: true } : {}), ...(n.cache ? { cache: true } : {}) })),
    candidatos: candidatos.slice(0, LIM.candidatos), descartados: descartados.slice(0, LIM.descartados),
    alternativas: alts.length ? alts.map((x) => ({ pieza: corto(x.nombre, 40), reutilizada: !!x.cache, consultas: (x.consultas || []).map((q) => ({ termino: q.termino, resultados: q.resultados ?? null, ...(q.error ? { error: corto(q.error, 80) } : {}) })),
      candidatos: (x.candidatos || []).slice(0, LIM.candidatos).map((c) => ({ codigo: c.codigo, existencia: c.existencia, estado: 'por_verificar' })),
      descartados: (x.descartados || []).slice(0, LIM.descartados).map((d) => ({ codigo: d.codigo, motivo: corto(d.motivo, 80) })) })) : null,
    consultas_alternativas: altConsultas,
    exploracion: ex ? { resultado: ex.resultado || (ex.candidatos?.length ? 'candidatos' : null), marca: ex.marca || null, cc: ex.cc || null, modelos: (ex.modelos || []).slice(0, 4) } : null,
    conocimiento: [...new Set([...B.flatMap((b) => (b.conocimiento || []).map((x) => x?.id ?? x)), ...(r?.conocimiento_diccionario || [])])].slice(0, 20),
    decision: r?.accion || null, motivo_derivacion: r?.accion === 'derivar' ? corto(r?.motivo || r?.resumen_interno) : null,
    intervencion: r?.intervencion?.id || null,
    // 3.2.5: qué se atendió y cómo (cada pieza con su moto, búsquedas y motivo; promesas usadas; foto; bloqueo y recuperación).
    luna: VERSION_LUNA, mensajes: r?.mensajes_considerados || null,
    solicitudes: (r?.solicitudes || []).slice(-LIM.piezas).map((s) => { const q = hechas.filter((n) => n.pieza === s.pieza);
      return { pieza: corto(s.pieza, 60), moto: corto(s.moto, 40), cantidad: s.cantidad, estado: s.estado, consultas: q.length, filas: q.reduce((t, n) => t + (Number(n.resultados) || 0), 0),
        ...(s.compromiso_tienda ? { promesa: true } : {}), ...(!q.length ? { sin_consulta: s.buscada ? 'ya se había buscado en un turno anterior' : corto(motivo || r?.motor_motivo || 'pendiente') } : {}) }; }),
    promesas: (r?.compromisos || []).filter((c) => c.pieza).slice(0, 4).map((c) => ({ tipo: c.tipo, estado: c.estado, responsable: c.responsable || null, en: c.en || null, evidencia: c.evidencia || null, pieza: corto(c.pieza.nombre || c.pieza.palabra, 60), certeza: c.pieza.certeza, cantidad: c.pieza.cantidad || null, usada: (r?.compromisos_usados || []).length > 0 })),
    foto: r?.foto_actual ? { mensaje: r.foto_actual.mensaje_id, parece: corto(r.foto_actual.parece, 80), certeza: r.foto_actual.certeza, contradice: r.foto_actual.contradice_lo_pedido } : null,
    recuperacion: r?.recuperacion || null, decision_final: r?.decision_final || null,
  };
}
