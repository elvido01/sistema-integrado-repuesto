// Luna 2.9.2.2 — FICHA COMERCIAL que recibe el agente antes de decidir.
//
// Compacta (no el historial completo), pero sin perder lo comercial: compromisos abiertos,
// pedido, pago, envío, moto y piezas, y los fragmentos que los respaldan. Cada dato dice
// de dónde sale (fuente), cuándo, cuánto vale (vigencia) y si está verificado.
// Sin datos personales: cédulas, teléfonos y correos se enmascaran en los fragmentos.

import { relativo, fechaLocal, fechaTexto, ZONA_MORLA } from './tiempo.mjs';
import { casosParaFicha } from './intervenciones.mjs';
import { ABIERTOS } from './compromisos.mjs';
import { vigente, solicitudesDe } from '../luna29/estado.mjs';
import { plano } from '../luna29/texto.mjs';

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
export function construirFicha({ historial = [], mensaje, memoria, estadoMotor, conversacion = {}, ahora, zona = ZONA_MORLA, errores = {}, casos = null, foto = null }) {
  const tienda = historial.filter((h) => h.quien !== 'cliente');
  const ultimoTienda = tienda.at(-1) || null;
  const ultimaPersona = historial.filter((h) => h.quien === 'vendedor').at(-1) || null;
  const ultimoLuna = historial.filter((h) => h.quien === 'luna').at(-1) || null;
  const primero = historial[0] || mensaje;
  const humanoActivo = !!ultimaPersona && ahora - ultimaPersona.cuando < PAUSA_HUMANA_MS && (!ultimoLuna || ultimaPersona.cuando > ultimoLuna.cuando);

  const abiertos = memoria ? memoria.abiertos() : [];
  const compromisos = abiertos.map((c) => ({ id: c.id, tipo: c.tipo, clase: c.clase, descripcion: c.descripcion, responsable: c.responsable_tipo, estado: c.estado,
    fecha_prevista: c.fecha_prevista, fecha_texto: fechaTexto(c.fecha_prevista, ahora, zona), hora_prevista: c.hora_prevista, certeza: c.certeza, ...(c.objeto ? { pedido: c.objeto } : {}),
    ...(c.pieza ? { pieza: { nombre: c.pieza.nombre || c.pieza.palabra, cantidad: c.pieza.cantidad || null, moto: [c.pieza.marca, c.pieza.modelo, c.pieza.cc].filter(Boolean).join(' ') || null, certeza: c.pieza.certeza } } : {}), ...(c.en_disputa_con ? { en_disputa: true } : {}), condicion: c.condicion, requiere_revision: c.requiere_revision,
    fecha_relativa: c.fecha_compromiso ? `pactado ${relativo(c.fecha_compromiso, ahora, zona)}` : null, para_hoy: c.fecha_prevista === fechaLocal(ahora, zona),
    confirmado_por_persona: c.confirmado_por_persona, fuente: 'mensaje ' + c.fuente_mensaje_id, verificacion: c.confirmado_por_persona ? 'confirmado_por_persona' : 'detectado_automaticamente' }));
  const despachos = abiertos.filter((c) => c.tipo === 'despacho');
  const despacho = despachos.length === 1 || !despachos.some((c) => c.en_disputa_con) ? despachos[0] : despachos.find((c) => !c.en_disputa_con) || despachos[0];
  const cerradoDespacho = memoria?.compromisos.filter((c) => c.tipo === 'despacho' && c.estado === 'cumplido').at(-1) || null;
  // Lo cancelado hace poco también se ve: sin esto, «¿y mi envío?» parece un envío nuevo.
  const cancelados = (memoria?.compromisos || []).filter((c) => c.estado === 'cancelado' && ahora - (c.cancelado_en || c.actualizado_en || 0) < 7 * 86400000)
    .map((c) => ({ tipo: c.tipo, descripcion: c.descripcion, ...(c.objeto ? { pedido: c.objeto } : {}), motivo: c.motivo_cierre || null }));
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

  // 3.2.5: todas las solicitudes (de todas las motos) con su estado propio; solo cuando hay más de una moto, una promesa o una foto.
  const todas = solicitudesDe(em, ahora);
  const verSolicitudes = todas.length && (new Set(todas.map((s) => s.moto)).size > 1 || todas.some((s) => s.compromiso_tienda || !s.buscada) || foto);
  const faltantes = [];
  if (!em.moto?.modelo && items.length) faltantes.push('moto');
  if (!conversacion.cliente_id) faltantes.push('vinculo_cliente_sistema');
  const contradicciones = [];
  if (comprobante && !pagoDeclarado && productos.length === 0 && !despacho) contradicciones.push('hay comprobante pero no hay pedido identificado en el chat');
  if (pagoDeclarado && !comprobante) contradicciones.push('la tienda dijo «confirmado» sin comprobante registrado en el chat');
  for (const h of (memoria?.hechos || []).filter((x) => x.tipo === 'contradiccion')) {
    const op = (h.opciones || []).map((o) => `${fechaTexto(o.fecha, ahora, zona) || o.fecha}${o.hora ? ' ' + o.hora : ''} (dicho por ${o.dicho_por || 'la tienda'})`);
    contradicciones.push(h.resuelta === false && op.length ? 'SIN RESOLVER — dos fechas distintas de la tienda: ' + op.join(' / ') + '; no elegir una (salvo que consultar_estado_despacho lo dé por despachado: entonces vale ese registro y no hay nada que confirmar)' : h.resuelta && op.length ? 'la tienda corrigió la fecha: vale ' + op[1] : 'la tienda cambió la fecha: ' + h.valor);
  }
  for (const h of (memoria?.hechos || []).filter((x) => x.tipo === 'contradiccion_precio')) contradicciones.push(h.resuelta ? 'la tienda corrigió el precio: vale el último' : 'SIN RESOLVER — la tienda dio dos precios distintos (' + h.valor + '); no confirmar ninguno');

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
    // 3.2.3: lo que dijo el cliente cuenta aunque el catálogo no tenga la moto (marca y modelo declarados, cc inferido del nombre).
    // 3.2.3-A: código distinto al del catálogo (QX150 ↔ LX150): el modelo es el que escribió el cliente; el del catálogo va aparte.
    motocicleta: em.moto ? { marca: em.moto.marca || null, modelo: (em.moto.modelo_sugerido ? em.moto.modelo_dicho : em.moto.modelo) || null,
      ...(em.moto.modelo_sugerido ? { modelo_dicho: em.moto.modelo_dicho, catalogo_sugiere: em.moto.modelo_sugerido + ' (parecido, NO confirmado: no lo cambies sin que el cliente lo confirme)' } : {}),
      ...(em.moto.confirmada_cliente ? { confirmado_por_cliente: true, en_catalogo: false } : {}),
      ...(em.contradiccion_visual ? { contradiccion_foto: em.contradiccion_visual } : {}), cc: em.moto.cc || null, anio: em.moto.anio || null, texto: em.moto.texto, fuente: 'motor 2.9.2.1', verificacion: em.moto.estado,
      ...(em.moto.estado === 'no_registrada' ? { marca_dicha: em.moto.marca_declarada || em.moto.marca || null, modelo_dicho: String(em.moto.modelo_texto || '').toUpperCase() || null, en_catalogo: false,
        fuente_datos: 'declaración del cliente', ...(em.moto.marca_parecida ? { marca_parecida_catalogo: em.moto.marca_parecida + ' (parecida, sin confirmar)' } : {}), ...(em.moto.cc_inferido ? { cc_inferido: true } : {}) } : {}) } : { marca: null, modelo: null },
    productos_recordados: productos,
    ...(verSolicitudes ? { solicitudes: todas.map(({ id, k, buscada, ...s }) => s) } : {}),
    ...(foto ? { foto_actual: foto } : {}),
    pedido: { registro: conversacion.cliente_id ? 'por_consultar' : 'sin_vinculo', estado: despacho || comprobante ? 'pendiente_verificacion' : null, fuente: 'chat' },
    pago: { comprobante_recibido: !!comprobante, verificado: false, declarado_por_tienda: !!pagoDeclarado, fuente: comprobante ? 'mensaje ' + comprobante.mensaje_id : null,
      nota: 'verificado solo con registro contable (herramienta verificar_estado_pago)' },
    envio: { coordinado: !!despacho, ...(despachos.length > 1 ? { varios_pedidos: despachos.map((c) => ({ pedido: c.objeto || (c.adicional ? 'otro pedido' : 'pedido'), fecha_texto: fechaTexto(c.fecha_prevista, ahora, zona), hora: c.hora_prevista, en_disputa: !!c.en_disputa_con })) } : {}), fecha_texto: fechaTexto(despacho?.fecha_prevista, ahora, zona), fecha_prevista: despacho?.fecha_prevista || null, hora_aproximada: despacho?.hora_prevista || null, certeza: despacho?.certeza || null,
      despachado_confirmado: false, declarado_cumplido: !!cerradoDespacho, datos_entregados: !!datosEnvio,
      ...(datosParciales ? { datos_recibidos: datosParciales.valor, datos_que_faltan: datosParciales.faltan } : {}), ...(datosCorregidos ? { datos_corregidos: datosCorregidos.valor } : {}), evidencia: despacho ? 'mensaje ' + despacho.fuente_mensaje_id : null },
    compromisos, ...(cancelados.length ? { cancelados_recientes: cancelados } : {}), precios_informados: precios,
    ...(casos ? { intervenciones: casosParaFicha(casos, ahora) } : {}),
    negociacion: precios.some((p) => p.quien === 'vendedor'),
    contradicciones, faltantes,
    memoria_disponible: !errores.memoria,
    fragmentos: frag,
    mensaje_actual: { texto: recorte(mensaje?.texto, 400), tipo: mensaje?.tipo || 'text' },
  };
}

/** Tamaño aproximado en tokens (para el presupuesto): ≈ 1 token cada 4 caracteres. */
export const tokensDe = (obj) => Math.ceil(JSON.stringify(obj).length / 4);

/**
 * 3.2.5: la foto de ESTE turno frente a lo que el cliente ya pidió. Usa la interpretación ya registrada (no vuelve a mirar la foto).
 * leerPiezas(texto) → conceptos del diccionario. Devuelve null si no hay foto de pieza o no había nada pedido.
 */
export function fotoDelTurno({ fotos = [], mensajes = [], estadoMotor, leerPiezas }) {
  const f = [...fotos].reverse().find((x) => mensajes.includes(x.mensaje_id) && (x.estado || 'analizada') === 'analizada' && /^\s*pieza:/i.test(x.resumen || ''));
  const items = (estadoMotor?.items || []).filter((x) => x.estado !== 'eliminado').slice(-6);
  if (!f || !items.length) return null;
  const pieza = String(f.resumen).replace(/^\s*pieza:\s*/i, '').split(/[;(]/)[0].trim();
  if (!pieza || /no es una pieza|moto completa/i.test(pieza)) return null;
  const ks = new Set(leerPiezas(pieza));
  const igual = items.filter((x) => ks.has(x.k) || plano(pieza).includes(plano(x.nombre).split(' ')[0]));
  return { mensaje_id: f.mensaje_id, parece: pieza, certeza: (String(f.resumen).match(/certeza (alta|media|baja)/i) || [])[1]?.toLowerCase() || null,
    coincide_con: igual.map((x) => x.nombre), contradice_lo_pedido: !igual.length, ya_pedido: items.map((x) => [x.nombre, x.moto_texto || null].filter(Boolean).join(' para ')) };
}

// 3.2.3-A: la foto sugiere OTRA moto que la dicha por el cliente. No se reemplaza la dicha: se guardan las dos y se marca la
// contradicción (se pregunta solo si cambia qué pieza es; si no, lo revisa una persona). Lee «moto visible: …» de la interpretación.
export function contradiccionVisual(moto, fotos = []) {
  if (!moto?.texto) return null;
  const clave = (x) => plano(String(x || '')).replace(/[^a-z0-9]/g, '');
  const dicha = clave(moto.modelo_texto || moto.modelo_dicho || moto.modelo || moto.texto);
  for (const f of [...(fotos || [])].reverse()) {
    const m = String(f?.resumen || '').match(/moto(?:cicleta)? (?:visible|en la foto|que se ve)\s*:\s*([^.;\n]{2,40})/i);
    if (!m) continue;
    const vista = m[1].trim();
    if (dicha && clave(vista).includes(dicha)) return null;
    return { dicha: moto.texto, en_foto: vista, nota: 'la foto parece de otra moto: se conserva la que dijo el cliente; confirmar solo si cambia la pieza' };
  }
  return null;
}
