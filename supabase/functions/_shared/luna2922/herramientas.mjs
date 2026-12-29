// Luna 2.9.2.2 — herramientas comerciales AUTORIZADAS del agente.
//
// - Todas son de LECTURA. La única que «escribe» (proponer_compromiso) devuelve una
//   propuesta: no guarda nada. En esta etapa el modelo no tiene herramientas de escritura.
// - El modelo no ejecuta SQL ni ve credenciales: cada herramienta recibe la empresa y la
//   conversación resueltas en el SERVIDOR (ctx), nunca desde el chat.
// - Cada resultado lleva un id de evidencia (ev-N) que el supervisor exige para afirmar algo.
// - Lo que MotoFlow no registra devuelve «estado_no_disponible»: nunca se inventa.

import { atenderTurno } from '../luna29/motor.mjs';
import { precioVenta, evaluarCandidato } from '../luna29/buscador.mjs';
import { dinero } from '../luna29/texto.mjs';
import { fechaLocal, relativo } from './tiempo.mjs';

const INFO = (info) => String(info || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
const HORARIO = /\b\d{1,2}(?::\d{2})?\s*(?:a\.?\s*m\.?|p\.?\s*m\.?|am|pm)\b/i;
const ENVIO = /\benvi(?:o|os|amos|a)\b|\benviamos\b|\bcaribe ?pack|\bmensajer/i;

const esquema = (props = {}, req = []) => ({ type: 'object', additionalProperties: false, properties: props, required: req });
const S = { type: 'string' };

/** Catálogo (nombre → definición). `inventario: true` = consulta el inventario de Ventas. */
export const HERRAMIENTAS = {
  consultar_contexto_conversacion: { descripcion: 'Ficha comercial de la conversación: estado, última intervención, moto, productos, pedido, pago, envío.', parametros: esquema() },
  consultar_memoria_cliente: { descripcion: 'Motos anteriores, productos y precios ya hablados, preferencias confirmadas.', parametros: esquema() },
  consultar_compromisos: { descripcion: 'Compromisos comerciales abiertos y cerrados recientes de esta conversación.', parametros: esquema() },
  consultar_cotizaciones: { descripcion: 'Cotizaciones del chat y del sistema (solo del cliente vinculado).', parametros: esquema() },
  consultar_pedido: { descripcion: 'Pedidos del cliente vinculado; con referencia, valida que sea suyo.', parametros: esquema({ referencia: S }) },
  consultar_estado_despacho: { descripcion: 'Estado del despacho o guía de transporte.', parametros: esquema() },
  consultar_estado_factura: { descripcion: 'Facturas del cliente vinculado; con referencia, valida que sea suya.', parametros: esquema({ referencia: S }) },
  verificar_estado_pago: { descripcion: 'Distingue comprobante recibido (foto) de pago verificado en el sistema.', parametros: esquema() },
  motor_comercial: { descripcion: 'Motor 2.9.2.1: separa piezas, normaliza, busca con el buscador de Ventas, valida, cotiza y supervisa.', parametros: esquema({ mensaje: S }, ['mensaje']), inventario: true },
  buscar_productos_por_filtros: { descripcion: 'Búsqueda directa (descripción, marca del repuesto, modelo), máximo 8 resultados.', parametros: esquema({ termino: S, marca: S, modelo: S }, ['termino']), inventario: true },
  consultar_existencia: { descripcion: 'Existencia actual de un código.', parametros: esquema({ codigo: S }, ['codigo']), inventario: true },
  consultar_precios: { descripcion: 'Precio vigente de un código (como Ventas, con su presentación).', parametros: esquema({ codigo: S }, ['codigo']), inventario: true },
  consultar_presentaciones: { descripcion: 'Presentaciones de un código.', parametros: esquema({ codigo: S }, ['codigo']), inventario: true },
  consultar_compatibilidad: { descripcion: 'Si un código es de la moto de la conversación.', parametros: esquema({ codigo: S }, ['codigo']), inventario: true },
  consultar_suplidores: { descripcion: 'Si un código agotado tiene suplidor confirmado (sin nombres ni costos).', parametros: esquema({ codigo: S }, ['codigo']), inventario: true },
  consultar_horario: { descripcion: 'Horario escrito por la empresa.', parametros: esquema() },
  consultar_ubicacion: { descripcion: 'Dirección de la empresa.', parametros: esquema() },
  consultar_politica_envios: { descripcion: 'Política de envíos escrita por la empresa (transportes, condiciones).', parametros: esquema() },
  consultar_informacion_visual: { descripcion: 'Interpretación ya hecha de las fotos de la conversación (no se vuelven a enviar).', parametros: esquema() },
  preparar_derivacion: { descripcion: 'Resumen interno para el vendedor (sin datos personales).', parametros: esquema({ motivo: S }) },
  proponer_compromiso: { descripcion: 'Propone un compromiso (no lo guarda: lo confirma una persona).', parametros: esquema({ tipo: S, descripcion: S }, ['tipo']) },
};
export const DE_INVENTARIO = new Set(Object.entries(HERRAMIENTAS).filter(([, h]) => h.inventario).map(([k]) => k));

/** Esquema para un modelo con herramientas (formato de funciones). */
export function esquemaHerramientas(nombres = Object.keys(HERRAMIENTAS)) {
  return nombres.map((n) => ({ type: 'function', function: { name: n, description: HERRAMIENTAS[n].descripcion, parameters: HERRAMIENTAS[n].parametros, strict: true } }));
}

/**
 * Ejecuta herramientas con caché por turno, presupuesto de llamadas y evidencia.
 * ctx: { tenant, conversacion:{id, cliente_id}, ficha, memoria, motor:{estado, fuente, metadatos, opciones}, sistema, tienda, ahora, mensaje, fotos }
 */
export function crearEjecutor(ctx, { maxLlamadas = 12 } = {}) {
  const cache = new Map();
  const evidencias = [];
  const usadas = [];
  let n = 0;
  const registrar = (nombre, args, res, ms) => {
    const id = 'ev-' + (evidencias.length + 1);
    const ev = { id, herramienta: nombre, args, estado: res.estado || 'ok', datos: res, ms: Math.round(ms * 10) / 10 };
    evidencias.push(ev);
    usadas.push({ herramienta: nombre, estado: ev.estado, evidencia: id });
    return ev;
  };
  async function ejecutar(nombre, args = {}) {
    if (!HERRAMIENTAS[nombre]) return registrar(nombre, args, { estado: 'no_autorizada', motivo: 'herramienta no autorizada' }, 0);
    const clave = nombre + JSON.stringify(args);
    if (cache.has(clave)) return cache.get(clave);
    if (n >= maxLlamadas) return registrar(nombre, args, { estado: 'presupuesto_agotado', motivo: `límite de ${maxLlamadas} herramientas por turno` }, 0);
    n++;
    const t0 = performance.now();
    let res;
    try { res = await IMPL[nombre](ctx, args); } catch (e) { res = { estado: 'error', motivo: String(e?.message || e).slice(0, 160) }; }
    const ev = registrar(nombre, args, res, performance.now() - t0);
    cache.set(clave, ev);
    return ev;
  }
  return { ejecutar, evidencias, usadas, get llamadas() { return n; } };
}

const filaPorCodigo = async (ctx, codigo) => {
  const filas = await ctx.motor.fuente.buscar({ termino: codigo, marca: null, modelo: null, incluirCero: true, limite: 5 });
  return (filas || []).find((f) => String(f.codigo).toLowerCase() === String(codigo).toLowerCase()) || null;
};

const IMPL = {
  async consultar_contexto_conversacion(ctx) { return { estado: 'ok', ficha: ctx.ficha }; },
  async consultar_memoria_cliente(ctx) {
    const e = ctx.motor.estado || {};
    return { estado: 'ok', moto_actual: e.moto ? { marca: e.moto.marca, modelo: e.moto.modelo, cc: e.moto.cc, anio: e.moto.anio, texto: e.moto.texto } : null,
      motos_anteriores: (e.motos || []).map((m) => m.texto).slice(-3),
      productos: (e.items || []).filter((x) => x.estado !== 'eliminado').slice(-8).map((x) => ({ nombre: x.nombre, codigo: x.resultado?.codigo || null, estado: x.estado_cotizacion || x.estado })),
      precios_informados: (e.precios_informados || []).slice(-3) };
  },
  async consultar_compromisos(ctx) {
    const m = ctx.memoria;
    if (!m) return { estado: 'error', motivo: 'memoria no disponible' };
    const recientes = m.compromisos.filter((c) => !m.abiertos().includes(c) && ctx.ahora - (c.actualizado_en || 0) < 7 * 86400000);
    const ver = (c) => ({ id: c.id, tipo: c.tipo, clase: c.clase, descripcion: c.descripcion, responsable: c.responsable_tipo, estado: c.estado,
      fecha_prevista: c.fecha_prevista, hora_prevista: c.hora_prevista, certeza: c.certeza, condicion: c.condicion, requiere_revision: c.requiere_revision,
      para_hoy: c.fecha_prevista === fechaLocal(ctx.ahora, ctx.memoria.zona), fecha_relativa: c.fecha_compromiso ? 'pactado ' + relativo(c.fecha_compromiso, ctx.ahora, ctx.memoria.zona) : null,
      confirmado_por_persona: c.confirmado_por_persona, fuente_mensaje_id: c.fuente_mensaje_id, verificacion_cumplimiento: c.verificacion_cumplimiento || null });
    return { estado: 'ok', abiertos: m.abiertos().map(ver), recientes: recientes.map(ver),
      hechos: m.hechos.map((h) => ({ tipo: h.tipo, verificacion: h.verificacion || null, mensaje_id: h.mensaje_id })) };
  },
  async consultar_cotizaciones(ctx) {
    const chat = (ctx.motor.estado?.cotizaciones || []).slice(-3).map((c) => ({ en: c.en, subtotal_provisional: c.subtotal_provisional, lineas: c.lineas.length }));
    const sis = ctx.sistema ? await ctx.sistema.cotizaciones(ctx.tenant, ctx.conversacion.cliente_id) : { estado: 'estado_no_disponible' };
    return { estado: 'ok', en_el_chat: chat, sistema: sis };
  },
  async consultar_pedido(ctx, { referencia } = {}) { return ctx.sistema ? ctx.sistema.pedidos(ctx.tenant, ctx.conversacion.cliente_id, { referencia }) : { estado: 'estado_no_disponible' }; },
  async consultar_estado_factura(ctx, { referencia } = {}) { return ctx.sistema ? ctx.sistema.facturas(ctx.tenant, ctx.conversacion.cliente_id, { referencia }) : { estado: 'estado_no_disponible' }; },
  async consultar_estado_despacho(ctx) { return ctx.sistema ? ctx.sistema.despacho(ctx.tenant, ctx.conversacion.cliente_id) : { estado: 'estado_no_disponible' }; },
  async verificar_estado_pago(ctx) {
    const comprobante = ctx.memoria?.hecho('comprobante_recibido') || null;
    const declarado = ctx.memoria?.hecho('pago_declarado_por_tienda') || null;
    const sis = ctx.sistema ? await ctx.sistema.pagos(ctx.tenant, ctx.conversacion.cliente_id) : { estado: 'estado_no_disponible', verificado: false };
    return { estado: 'ok', comprobante_recibido: !!comprobante, declarado_por_tienda: !!declarado, verificado: sis.verificado === true, sistema: sis.estado,
      nota: sis.verificado ? 'pago registrado en el sistema' : comprobante ? 'hay foto de comprobante, pero el pago no está verificado en el sistema' : 'sin evidencia de pago' };
  },
  async motor_comercial(ctx, { mensaje }) {
    // 3.2.2-A: reservas/pedidos CONFIRMADOS del sistema (evidencia estructurada). Sin sistema de reservas → null (desconocido).
    let reservas = null;
    if (ctx.sistema?.reservas && ctx.conversacion?.cliente_id) {
      try { const rv = await ctx.sistema.reservas(ctx.tenant, ctx.conversacion.cliente_id); reservas = rv?.estado === 'ok' ? (rv.reservas || []) : rv?.estado === 'sin_resultados' ? [] : null; } catch { reservas = null; }
    }
    const r = await atenderTurno({ mensaje: mensaje || ctx.mensaje.texto, estado: ctx.motor.estado, fuente: ctx.motor.fuente, metadatos: ctx.motor.metadatos,
      empresa: ctx.tenant, ahora: ctx.ahora, opciones: { ...(ctx.motor.opciones || {}), tienda: ctx.tienda || undefined, reservas },
      conocimiento: ctx.motor.conocimiento || null, diccionarioEmpresa: ctx.motor.diccionarioEmpresa || undefined });
    ctx.motor.estado = r.estado || ctx.motor.estado; // el estado del motor avanza con el turno
    ctx.motor.ultimo = r;
    // 3.2.5: foto por aclarar (o mensaje sin pieza nueva) con solicitudes abiertas: no es motivo para derivar toda la conversación.
    const foto = ctx.ficha?.foto_actual;
    if (foto?.contradice_lo_pedido && r.decision === 'derivar' && !r.cotizacion && !(r.interpretacion?.productos || []).length) {
      r.decision = 'aclarar'; r.texto = null; r.motivo = 'la foto parece otra pieza: falta que el cliente aclare; no hay nada nuevo que buscar';
      return { estado: 'ok', decision: 'aclarar', texto: null, motivo: r.motivo, consultas: 0, nota: `la foto parece «${foto.parece}» (certeza ${foto.certeza || 'sin dato'}) y el cliente había pedido ${foto.ya_pedido.join(' y ')}: pregunta cuál es, sin darlo por hecho` };
    }
    return { estado: r.decision === 'error' ? 'error' : 'ok', decision: r.decision, texto: r.texto, motivo: r.motivo || null, ...(r.por_moto ? { por_moto: r.por_moto.map((x) => ({ moto: x.moto, piezas: x.piezas, decision: x.decision })) } : {}),
      ...(r.compromisos_usados?.length ? { promesas_de_la_tienda: r.compromisos_usados.map((c) => ({ pieza: c.pieza, dicho: c.dicho })), nota: 'lo que la tienda prometió conseguir NO consta que llegó: no lo confirmes' } : {}), intencion: r.intencion?.intencion,
      cotizacion: r.cotizacion ? { subtotal_provisional: r.cotizacion.subtotal_provisional, subtotal_confirmado: r.cotizacion.subtotal_confirmado,
        lineas: r.cotizacion.lineas.map((l) => ({ nombre: l.nombre, codigo: l.codigo, estado: l.estado, precio: l.precio_unitario, cantidad: l.cantidad_solicitada, existencia: l.evidencia?.existencia ?? null, en_provisional: l.en_provisional, opciones: (l.opciones || []).map((o) => ({ codigo: o.codigo, precio: Number.isInteger(o.precio) ? o.precio : o.precio?.centavos, descripcion: String(o.descripcion || '').slice(0, 80) || undefined, existencia: o.existencia ?? undefined,
            ...(o.compat_conocimiento && o.compat_conocimiento !== 'COMPATIBLE_CONFIRMADO' ? { compatibilidad_registrada: o.compat_conocimiento, preguntar: o.pregunta_compat || 'confirmar la compatibilidad antes de afirmarla' } : {}) })),
          // 3.1.1: compatibilidad condicionada por conocimiento aprobado → no se confirma; se pregunta lo que falta (solo aparece si aplica).
          ...(l.compat_conocimiento && l.compat_conocimiento !== 'COMPATIBLE_CONFIRMADO' ? { compatibilidad_registrada: l.compat_conocimiento, preguntar: l.pregunta_compat || 'confirmar la compatibilidad antes de afirmarla' } : {}),
          // 3.1.2: dos o más opciones con precio y hay que elegir: se nombran TODAS con su precio (antes GPT preguntaba sin precios).
          ...(!l.aviso_disponibilidad && l.estado === 'requiere_aclaracion' && (l.opciones || []).filter((o) => Number.isInteger(o.precio?.centavos)).length > 1 ? { decir: 'nombra cada opción con su precio y pregunta cuál busca' } : {}),
          // 3.1.2: la variante buscada está agotada: hay que decirlo y preguntar si le sirve la otra (nunca ofrecerla como la misma).
          ...(l.aviso_disponibilidad ? { disponibilidad: l.aviso_disponibilidad.texto, decir: l.aviso_disponibilidad.agotada === 'ambas' ? 'di que las dos variantes aparecen agotadas' : l.aviso_disponibilidad.agotada === 'pieza_sola_no_confirmada' ? 'di que la pieza sola no está confirmada para su moto y pregunta si le sirve el conjunto completo' : 'di que la que busca aparece agotada y pregunta si le sirve la otra' } : {}) })) } : null,
      supervisor: r.supervisor ? { autorizada: r.supervisor.autorizada } : null, consultas: r.rendimiento?.consultas || 0,
      // 3.2.2-A: pieza activa (responde primero por ella; las otras son piezas DIFERENTES, nunca equivalentes) y estado del retiro.
      ...(r.estado?.activa && (r.cotizacion?.lineas || []).some((l) => l.pieza_activa != null) ? { pieza_activa: (r.cotizacion.lineas || []).filter((l) => l.pieza_activa).map((l) => ({ nombre: l.nombre, estado: l.estado })),
        decir_pieza_activa: 'responde primero por la pieza activa (si no aparece, dilo); las demás piezas son diferentes: no las presentes como equivalentes ni como la misma pieza' } : {}),
      // 3.2.3: moto que dijo el cliente aunque el catálogo no la tenga (no se vuelve a preguntar) y preferencia de alternativa.
      ...(r.estado?.moto?.estado === 'no_registrada' ? { moto_cliente: { texto: r.estado.moto.texto, marca: r.estado.moto.marca || r.estado.moto.marca_declarada || null, modelo: String(r.estado.moto.modelo_texto || '').toUpperCase() || null,
        cc: r.estado.moto.cc || null, cc_inferido: !!r.estado.moto.cc_inferido, en_catalogo: false, fuente: 'declaración del cliente' },
        decir_moto: 'el cliente YA dijo la moto: no preguntes marca ni modelo otra vez ni pidas confirmarlos; no digas que la moto no existe (solo que no la tienes registrada o no encontraste la pieza para ella)' } : {}),
      // 3.2.3-A: preferencia por dimensión (la última dicha manda) y moto con código distinto al del catálogo (no se cambia sola).
      ...(r.estado?.preferencias?.alternativa ? { preferencia_cliente: ({ adaptable: 'acepta revisar una pieza adaptable o parecida' + (r.estado.preferencias.condicion ? ' solo si no aparece la original' : ''),
        equivalente_directo: 'acepta otra marca o genérica SOLO si monta sin modificar nada: no ofrezcas nada adaptado', solo_exacta: 'quiere solo la pieza exacta u original: no ofrezcas nada parecido ni adaptado',
        ambigua: 'no quedó claro si acepta adaptar: pregúntale si le sirve una que haya que adaptar o solo una que monte sin modificar nada' })[r.estado.preferencias.alternativa] || r.estado.preferencias.alternativa,
        ...((r.estado.preferencias.restricciones || []).length ? { prohibe: r.estado.preferencias.restricciones.map((x) => x.replace('sin_', 'sin ')), decir_prohibe: 'nunca propongas soldar, cortar ni perforar; tampoco prometas que una modificación es segura' } : {}) } : {}),
      ...(r.estado?.moto?.estado === 'por_confirmar' && r.estado.moto.modelo_sugerido ? { moto_por_confirmar: { dijo: r.estado.moto.modelo_dicho, catalogo: r.estado.moto.modelo_sugerido },
        decir_moto: 'el cliente escribió un modelo y el catálogo tiene otro parecido: NO los tomes como el mismo; usa la pregunta del motor (cuál de los dos es el suyo)' } : {}),
      ...(r.estado?.moto?.confirmada_cliente ? { moto_confirmada_por_cliente: r.estado.moto.texto, decir_moto_confirmada: 'el cliente confirmó su modelo (no está registrado): no le sugieras otro ni se lo vuelvas a preguntar' } : {}),
      ...(r.alternativas ? { alternativas: r.alternativas.map((x) => ({ pieza: x.nombre, busqueda_nueva: !x.cache, candidatos_por_revisar: x.candidatos.length, consultas: x.consultas.length })),
        decir_alternativas: 'son candidatos de OTRAS motos sin compatibilidad confirmada: NO digas que sirven ni nombres productos, códigos o precios; di que no apareció la pieza exacta, que hay opciones de otras motos que el equipo tiene que comparar (o que no apareció ninguna) y, si hay, pide la foto o medida que indica el texto del motor explicando para qué; nunca sugieras modificar la pieza' } : {}),
      ...(r.retiro ? { retiro: r.retiro, decir_retiro: r.retiro.some((x) => /agotado|desconocida/.test(x.estado)) ? 'NO invites a pasar ni digas «te esperamos»: aparece agotado (o sin confirmar) y no hay reserva confirmada; di que lo verificas con el equipo antes de que venga para evitarle el viaje'
        : r.retiro.some((x) => x.estado === 'disponible_sin_reserva') ? 'informa la existencia de ahora, aclara que no está apartado y no garantices que siga mañana' : 'respeta la reserva o pedido confirmado del sistema' } : {}) };
  },
  async buscar_productos_por_filtros(ctx, { termino, marca, modelo }) {
    const filas = await ctx.motor.fuente.buscar({ termino, marca: marca || null, modelo: modelo || null, incluirCero: true, limite: 8 });
    return { estado: filas?.length ? 'ok' : 'sin_resultados', productos: (filas || []).slice(0, 8).map((f) => ({ codigo: f.codigo, descripcion: f.descripcion, existencia: Math.max(0, Number(f.existencia) || 0), modelos: f.modelo_nombre || null })) };
  },
  async consultar_existencia(ctx, { codigo }) { const f = await filaPorCodigo(ctx, codigo); return f ? { estado: 'ok', codigo: f.codigo, existencia: Math.max(0, Number(f.existencia) || 0) } : { estado: 'no_encontrado' }; },
  async consultar_precios(ctx, { codigo }) {
    const f = await filaPorCodigo(ctx, codigo);
    if (!f) return { estado: 'no_encontrado' };
    const pres = ctx.motor.fuente.presentaciones ? (await ctx.motor.fuente.presentaciones([f.id]))?.get(f.id) || null : null;
    const p = precioVenta(f, pres);
    return Number.isInteger(p.centavos) ? { estado: 'ok', codigo: f.codigo, precio_centavos: p.centavos, texto: dinero(p.centavos), presentacion: p.presentacion } : { estado: 'sin_precio_valido' };
  },
  async consultar_presentaciones(ctx, { codigo }) {
    const f = await filaPorCodigo(ctx, codigo);
    if (!f) return { estado: 'no_encontrado' };
    const pres = ctx.motor.fuente.presentaciones ? (await ctx.motor.fuente.presentaciones([f.id]))?.get(f.id) || [] : [];
    return { estado: 'ok', codigo: f.codigo, presentaciones: pres };
  },
  async consultar_compatibilidad(ctx, { codigo }) {
    const f = await filaPorCodigo(ctx, codigo);
    if (!f) return { estado: 'no_encontrado' };
    const moto = ctx.motor.estado?.moto;
    if (!moto) return { estado: 'sin_moto' };
    const r = evaluarCandidato({ k: 'codigo' }, f, moto, { nivel: 1 });
    return { estado: 'ok', codigo: f.codigo, compatibilidad: r.compat, dudas: r.dudas };
  },
  async consultar_suplidores(ctx, { codigo }) {
    if (!ctx.motor.fuente.suplidor) return { estado: 'estado_no_disponible' };
    const m = await ctx.motor.fuente.suplidor([{ codigo }]);
    return { estado: 'ok', codigo, suplidor_confirmado: m?.get?.(codigo)?.confirmado === true };
  },
  async consultar_horario(ctx) { const l = INFO(ctx.tienda?.crm_agente_info).filter((x) => HORARIO.test(x)); return l.length ? { estado: 'ok', horario: l.join(' ') } : { estado: 'sin_informacion' }; },
  async consultar_ubicacion(ctx) { const d = ctx.tienda?.direccion1 || ctx.tienda?.direccion; return d ? { estado: 'ok', direccion: String(d).trim() } : { estado: 'sin_informacion' }; },
  async consultar_politica_envios(ctx) { const l = INFO(ctx.tienda?.crm_agente_info).find((x) => ENVIO.test(x)); return l ? { estado: 'ok', politica: l } : { estado: 'sin_informacion' }; },
  async consultar_informacion_visual(ctx) {
    const fotos = (ctx.fotos || []).filter((f) => f.interpretacion);
    return fotos.length ? { estado: 'ok', reutilizada: true, fotos: fotos.slice(-2).map((f) => ({ mensaje_id: f.mensaje_id, interpretacion: f.interpretacion })) }
      : (ctx.fotos || []).length ? { estado: 'pendiente', motivo: 'hay fotos sin interpretar (la visión no corre en simulación)' } : { estado: 'sin_fotos' };
  },
  async preparar_derivacion(ctx, { motivo } = {}) { return { estado: 'ok', resumen_interno: resumenInterno(ctx.ficha, motivo) }; },
  async proponer_compromiso(ctx, { tipo, descripcion }) { return { estado: 'propuesto', tipo, descripcion: descripcion || null, nota: 'propuesta: no se guardó; la confirma una persona' }; },
};

const MOTIVOS = { seguimiento_envio: 'pregunta por el envío de un pedido', solicitud_recibo: 'pide el recibo o la guía del envío', cambio_direccion: 'quiere cambiar la dirección de envío',
  pago: 'habla de un pago', devolucion: 'pide una devolución o dinero', reclamacion: 'tiene una reclamación', garantia: 'consulta una garantía', llamada: 'pide una llamada',
  descuento: 'pide un descuento o negocia el precio', administrativo: 'asunto administrativo', saludo: 'saluda con algo pendiente' };
/** «Cliente consulta por despacho coordinado ayer para esta mañana…» (sin datos personales). */
export function resumenInterno(ficha, motivo) {
  if (!ficha) return motivo || 'Revisar la conversación.';
  const p = [];
  p.push(`Cliente ${ficha.cliente?.tipo === 'nuevo' ? 'nuevo' : ficha.cliente?.tipo === 'recurrente' ? 'recurrente' : 'en conversación'}: ${MOTIVOS[motivo] || motivo || 'consulta'}.`);
  const desp = (ficha.compromisos || []).find((c) => c.tipo === 'despacho');
  if (desp) p.push(`Hay un despacho coordinado ${desp.fecha_relativa || ''} para ${desp.fecha_prevista || 'fecha sin definir'}${desp.hora_prevista ? ` alrededor de las ${desp.hora_prevista}` : ''} (${desp.estado}${desp.requiere_revision ? ', vencido: revisar' : ''}).`);
  for (const c of (ficha.compromisos || []).filter((x) => x.tipo !== 'despacho').slice(0, 3)) p.push(`Pendiente: ${c.descripcion} (${c.estado}).`);
  for (const c of ficha.contradicciones || []) p.push('Ojo: ' + c + '.');
  if (ficha.envio?.datos_entregados) p.push('Ya dio los datos de envío.');
  if (ficha.pago?.comprobante_recibido) p.push(`Envió comprobante de pago${ficha.pago.verificado ? ' (verificado en el sistema)' : '; falta verificar el pago en el sistema'}.`);
  if (ficha.pedido?.registro === 'sin_vinculo') p.push('No hay pedido o factura vinculados a la conversación: verificar en el sistema.');
  if (ficha.motocicleta?.texto) p.push(`Moto: ${ficha.motocicleta.texto}.`);
  if ((ficha.productos_recordados || []).length) p.push(`Piezas habladas: ${ficha.productos_recordados.slice(0, 4).map((x) => x.nombre).join(', ')}.`);
  return p.join(' ');
}
