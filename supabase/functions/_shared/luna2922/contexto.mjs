// Luna 2.9.2.2 — FICHA COMERCIAL que recibe el agente antes de decidir.
//
// Compacta (no el historial completo), pero sin perder lo comercial: compromisos abiertos,
// pedido, pago, envío, moto y piezas, y los fragmentos que los respaldan. Cada dato dice
// de dónde sale (fuente), cuándo, cuánto vale (vigencia) y si está verificado.
// Sin datos personales: cédulas, teléfonos y correos se enmascaran en los fragmentos.

import { relativo, fechaLocal, ZONA_MORLA } from './tiempo.mjs';
import { ABIERTOS } from './compromisos.mjs';
import { vigente } from '../luna29/estado.mjs';

export const VERSION_FICHA = 'ficha-2922.1';
const PAUSA_HUMANA_MS = 30 * 60000;

/** Enmascara datos personales (cédula, teléfono, correo, cuenta). */
export function sinDatosPersonales(t) {
  return String(t || '')
    .replace(/\b\d{3}-?\d{7}-?\d\b/g, '[cédula]')
    .replace(/\b(?:\+?1[\s-]?)?(?:809|829|849)[\s-]?\d{3}[\s-]?\d{4}\b/g, '[teléfono]')
    .replace(/\b\d{10}\b/g, '[número]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]')
    .replace(/\b\d{9,}\b/g, '[número]');
}
const recorte = (t, n = 140) => sinDatosPersonales(String(t || '').replace(/\s+/g, ' ').trim()).slice(0, n);

/**
 * historial: [{ id, quien:'cliente'|'vendedor'|'luna', texto, cuando(ms), tipo }]
 * Devuelve la ficha (objeto pequeño y serializable).
 */
export function construirFicha({ historial = [], mensaje, memoria, estadoMotor, conversacion = {}, ahora, zona = ZONA_MORLA, errores = {} }) {
  const tienda = historial.filter((h) => h.quien !== 'cliente');
  const ultimoTienda = tienda.at(-1) || null;
  const ultimaPersona = historial.filter((h) => h.quien === 'vendedor').at(-1) || null;
  const ultimoLuna = historial.filter((h) => h.quien === 'luna').at(-1) || null;
  const primero = historial[0] || mensaje;
  const humanoActivo = !!ultimaPersona && ahora - ultimaPersona.cuando < PAUSA_HUMANA_MS && (!ultimoLuna || ultimaPersona.cuando > ultimoLuna.cuando);

  const abiertos = memoria ? memoria.abiertos() : [];
  const compromisos = abiertos.map((c) => ({ id: c.id, tipo: c.tipo, clase: c.clase, descripcion: c.descripcion, responsable: c.responsable_tipo, estado: c.estado,
    fecha_prevista: c.fecha_prevista, hora_prevista: c.hora_prevista, certeza: c.certeza, condicion: c.condicion, requiere_revision: c.requiere_revision,
    fecha_relativa: c.fecha_compromiso ? `pactado ${relativo(c.fecha_compromiso, ahora, zona)}` : null, para_hoy: c.fecha_prevista === fechaLocal(ahora, zona),
    confirmado_por_persona: c.confirmado_por_persona, fuente: 'mensaje ' + c.fuente_mensaje_id, verificacion: c.confirmado_por_persona ? 'confirmado_por_persona' : 'detectado_automaticamente' }));
  const despacho = abiertos.find((c) => c.tipo === 'despacho');
  const cerradoDespacho = memoria?.compromisos.filter((c) => c.tipo === 'despacho' && c.estado === 'cumplido').at(-1) || null;
  const comprobante = memoria?.hecho('comprobante_recibido');
  const pagoDeclarado = memoria?.hecho('pago_declarado_por_tienda');
  const datosEnvio = memoria?.hecho('datos_envio_entregados');
  const datosParciales = datosEnvio ? null : memoria?.hecho('datos_envio_parciales');
  const datosCorregidos = memoria?.hecho('datos_envio_corregidos');
  const precios = (memoria?.hechos || []).filter((h) => h.tipo === 'precio_informado').slice(-3).map((h) => ({ monto: h.valor, quien: h.quien, mensaje_id: h.mensaje_id, fuente: 'chat (no verificado)' }));

  const em = estadoMotor || {};
  const items = (em.items || []).filter((x) => x.estado !== 'eliminado' && x.moto_id === (em.moto?.id || null));
  const productos = items.slice(-6).map((x) => ({ nombre: x.nombre, codigo: x.resultado?.codigo || null, estado: x.estado_cotizacion || x.estado,
    precio_centavos: x.resultado?.precio?.centavos ?? null, vigente: vigente(x.resultado, ahora), fuente: x.resultado ? 'inventario (motor 2.9.2.1)' : 'pedido del cliente' }));

  const faltantes = [];
  if (!em.moto?.modelo && items.length) faltantes.push('moto');
  if (!conversacion.cliente_id) faltantes.push('vinculo_cliente_sistema');
  const contradicciones = [];
  if (comprobante && !pagoDeclarado && productos.length === 0 && !despacho) contradicciones.push('hay comprobante pero no hay pedido identificado en el chat');
  if (pagoDeclarado && !comprobante) contradicciones.push('la tienda dijo «confirmado» sin comprobante registrado en el chat');
  for (const h of (memoria?.hechos || []).filter((x) => x.tipo === 'contradiccion')) contradicciones.push('la tienda cambió la fecha: ' + h.valor);

  const estado = humanoActivo ? 'atencion_humana_activa'
    : despacho ? 'pedido_coordinado'
    : abiertos.some((c) => c.clase === 'promesa_vendedor') ? 'esperando_a_la_tienda'
    : items.length ? 'cotizando' : historial.length ? 'en_curso' : 'nueva';

  // Fragmentos: lo último y lo que respalda cada compromiso abierto (sin repetir).
  const idsEvidencia = new Set(abiertos.map((c) => c.fuente_mensaje_id));
  const frag = [...historial.filter((h) => idsEvidencia.has(h.id)), ...historial.slice(-6)]
    .filter((h, i, a) => a.findIndex((x) => x.id === h.id) === i)
    .map((h) => ({ id: h.id, quien: h.quien, cuando: relativo(h.cuando, ahora, zona), texto: h.tipo && h.tipo !== 'text' ? `[${h.tipo}] ${recorte(h.texto, 60)}` : recorte(h.texto) }));

  return {
    version: VERSION_FICHA,
    cliente: { tipo: primero && ahora - primero.cuando > 20 * 3600000 ? 'recurrente' : historial.length ? 'en_conversacion' : 'nuevo',
      identidad_verificada: !!conversacion.cliente_id, fuente: 'sales_conversations.cliente_id' },
    conversacion: { estado, ultima_intervencion: ultimoTienda ? (ultimoTienda.quien === 'luna' ? 'luna' : 'vendedor') : null,
      ultima_interaccion: ultimoTienda ? relativo(ultimoTienda.cuando, ahora, zona) : null, humano_activo: humanoActivo,
      ultima_humana_hace_min: ultimaPersona ? Math.round((ahora - ultimaPersona.cuando) / 60000) : null },
    motocicleta: em.moto ? { marca: em.moto.marca || null, modelo: em.moto.modelo || null, cc: em.moto.cc || null, anio: em.moto.anio || null, texto: em.moto.texto, fuente: 'motor 2.9.2.1', verificacion: em.moto.estado } : { marca: null, modelo: null },
    productos_recordados: productos,
    pedido: { registro: conversacion.cliente_id ? 'por_consultar' : 'sin_vinculo', estado: despacho || comprobante ? 'pendiente_verificacion' : null, fuente: 'chat' },
    pago: { comprobante_recibido: !!comprobante, verificado: false, declarado_por_tienda: !!pagoDeclarado, fuente: comprobante ? 'mensaje ' + comprobante.mensaje_id : null,
      nota: 'verificado solo con registro contable (herramienta verificar_estado_pago)' },
    envio: { coordinado: !!despacho, fecha_prevista: despacho?.fecha_prevista || null, hora_aproximada: despacho?.hora_prevista || null, certeza: despacho?.certeza || null,
      despachado_confirmado: false, declarado_cumplido: !!cerradoDespacho, datos_entregados: !!datosEnvio,
      ...(datosParciales ? { datos_recibidos: datosParciales.valor, datos_que_faltan: datosParciales.faltan } : {}), ...(datosCorregidos ? { datos_corregidos: datosCorregidos.valor } : {}), evidencia: despacho ? 'mensaje ' + despacho.fuente_mensaje_id : null },
    compromisos, precios_informados: precios,
    negociacion: precios.some((p) => p.quien === 'vendedor'),
    contradicciones, faltantes,
    memoria_disponible: !errores.memoria,
    fragmentos: frag,
    mensaje_actual: { texto: recorte(mensaje?.texto, 400), tipo: mensaje?.tipo || 'text' },
  };
}

/** Tamaño aproximado en tokens (para el presupuesto): ≈ 1 token cada 4 caracteres. */
export const tokensDe = (obj) => Math.ceil(JSON.stringify(obj).length / 4);
