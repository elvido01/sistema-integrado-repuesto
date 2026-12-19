// Luna 2.9.2.2 — políticas de herramientas por intención (obligatorias y prohibidas).
//
// El agente elige herramientas; el ORQUESTADOR garantiza estas reglas: agrega las
// obligatorias que falten y quita las prohibidas (p. ej. inventario para un saludo).
// El supervisor bloquea una respuesta que afirma algo sin la herramienta que lo respalda.

export const INTENCIONES_2922 = ['saludo', 'despedida', 'producto', 'retiro', 'envio_nuevo', 'envio_tarifa', 'seguimiento_envio', 'solicitud_recibo',
  'cambio_direccion', 'seguimiento_compromiso', 'reserva', 'pago', 'devolucion', 'reclamacion', 'garantia', 'foto', 'horario', 'ubicacion', 'llamada', 'descuento', 'personal',
  'administrativo', 'otro'];

const INV = ['motor_comercial', 'buscar_productos_por_filtros', 'consultar_existencia', 'consultar_precios', 'consultar_presentaciones', 'consultar_compatibilidad', 'consultar_suplidores'];

export const POLITICAS_2922 = {
  saludo: { obligatorias: ['consultar_contexto_conversacion', 'consultar_compromisos'], prohibidas: INV },
  despedida: { obligatorias: ['consultar_compromisos'], prohibidas: INV },
  producto: { obligatorias: ['motor_comercial'], prohibidas: [] },
  retiro: { obligatorias: ['consultar_compromisos', 'motor_comercial'], prohibidas: [] },
  envio_nuevo: { obligatorias: ['consultar_politica_envios'], prohibidas: INV.filter((x) => x !== 'motor_comercial') },
  envio_tarifa: { obligatorias: ['consultar_politica_envios'], prohibidas: INV.filter((x) => x !== 'motor_comercial') },
  seguimiento_envio: { obligatorias: ['consultar_compromisos', 'consultar_pedido', 'consultar_estado_despacho', 'preparar_derivacion'], prohibidas: INV },
  solicitud_recibo: { obligatorias: ['consultar_compromisos', 'consultar_estado_despacho', 'preparar_derivacion'], prohibidas: INV },
  cambio_direccion: { obligatorias: ['consultar_compromisos', 'consultar_pedido', 'preparar_derivacion'], prohibidas: INV },
  reserva: { obligatorias: ['consultar_compromisos', 'preparar_derivacion'], prohibidas: INV },
  seguimiento_compromiso: { obligatorias: ['consultar_compromisos', 'preparar_derivacion'], prohibidas: INV },
  pago: { obligatorias: ['verificar_estado_pago', 'consultar_compromisos', 'preparar_derivacion'], prohibidas: INV },
  devolucion: { obligatorias: ['preparar_derivacion'], prohibidas: INV },
  reclamacion: { obligatorias: ['consultar_compromisos', 'preparar_derivacion'], prohibidas: INV },
  garantia: { obligatorias: ['preparar_derivacion'], prohibidas: INV },
  foto: { obligatorias: ['consultar_informacion_visual'], prohibidas: [] },
  horario: { obligatorias: ['consultar_horario'], prohibidas: INV },
  ubicacion: { obligatorias: ['consultar_ubicacion'], prohibidas: INV },
  llamada: { obligatorias: ['consultar_compromisos', 'preparar_derivacion'], prohibidas: INV },
  descuento: { obligatorias: ['preparar_derivacion'], prohibidas: [] },
  personal: { obligatorias: [], prohibidas: INV },
  administrativo: { obligatorias: ['preparar_derivacion'], prohibidas: INV },
  otro: { obligatorias: ['motor_comercial'], prohibidas: [] },
};

/** Lista final de herramientas: las pedidas por el agente + obligatorias − prohibidas. */
export function aplicarPolitica(intencion, pedidas = []) {
  const p = POLITICAS_2922[intencion] || POLITICAS_2922.otro;
  const nombres = [...new Set([...p.obligatorias, ...pedidas.map((h) => h.nombre)])];
  const quitadas = nombres.filter((n) => p.prohibidas.includes(n));
  const lista = nombres.filter((n) => !p.prohibidas.includes(n)).map((n) => pedidas.find((h) => h.nombre === n) || { nombre: n, args: {} });
  return { lista, quitadas, agregadas: p.obligatorias.filter((n) => !pedidas.some((h) => h.nombre === n)) };
}

/** Evidencia que exige cada tipo de afirmación (lo usa el supervisor). */
export const EVIDENCIA_REQUERIDA = {
  precio: ['motor_comercial', 'consultar_precios'],
  existencia: ['motor_comercial', 'consultar_existencia'],
  despacho_realizado: ['consultar_estado_despacho'],
  pago_verificado: ['verificar_estado_pago'],
  reserva: ['reserva_sistema'],
  llamada_programada: ['consultar_compromisos'],
  horario: ['consultar_horario'],
  direccion: ['consultar_ubicacion'],
  politica_envio: ['consultar_politica_envios'],
};
