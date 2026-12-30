// Luna 2.9.2.2 — ORQUESTADOR: GPT-6 Luna como agente principal, con herramientas controladas.
//
// Mensaje → validaciones y seguridad → duplicados → atención humana → contexto → memoria
// persistente → compromisos → estado comercial → mensajes consecutivos → (visual) →
// el agente interpreta → política de herramientas → herramientas → evidencias → el agente
// redacta → supervisor independiente (1 regeneración como máximo) → validación final del
// contexto → respuesta SIMULADA (este módulo nunca envía nada).
//
// El MISMO orquestador sirve al laboratorio y al agente futuro: solo cambian el proveedor
// (simulado / GPT-6 Luna), las fuentes (ficticias / lectura real) y el transporte (ninguno aquí).

import { MemoriaComercial } from './compromisos.mjs';
import { construirFicha, tokensDe, sinDatosPersonales } from './contexto.mjs';
import { crearEjecutor, DE_INVENTARIO, resumenInterno } from './herramientas.mjs';
import { aplicarPolitica } from './politicas.mjs';
import { supervisarTurno, AVISA, ASUNTO_PERSONA } from './supervisor.mjs';
import { decidirIntervencion, esAcuse, abierta } from './intervenciones.mjs';
import { VERSION_PROMPT } from './prompt.mjs';
import { ZONA_MORLA } from './tiempo.mjs';
import { costoUSD, tokensTurno } from './costos.mjs';
import { analizarMensaje, aplicarMensajeCliente, VERSION_MOTOR } from '../luna29/motor.mjs';
import { estadoInicial, aplicarTurno, aplicarMensajeHumano, solicitudesDe } from '../luna29/estado.mjs';
import { prepararMetadatos } from '../luna29/moto.mjs';
import { unirDiccionario, normalizar } from '../luna29/diccionario.mjs';
import { diccionarioDe, conocimientoParaItem } from '../luna31/conocimiento.mjs';
import { plano } from '../luna29/texto.mjs';
import { leerPreferencias } from '../luna29/alternativas.mjs';
import { decidirOmision } from './omision.mjs';
import { contradiccionVisual, fotoDelTurno } from './contexto.mjs';
import { AFIRMA } from '../luna29/intencion.mjs';
import { preguntaLaMoto, revisarAntesDeEnviar } from '../luna2925/contexto.mjs';

export function aclararPlasticos(ix, analisis, texto, historial = [], aclaracionGeneral = false) {
  const items = analisis.pedido.items;
  const pieza = items.find(i => i.k === 'plastico');
  if (!pieza || items.length !== 1 || !(aclaracionGeneral || conocimientoParaItem(ix, pieza, analisis.moto)?.preguntarVariante)) return false;
  if (historial.slice(-5).some(h => h.quien === 'luna' && /kit|juego/.test(plano(h.texto)) && /por unidad/.test(plano(h.texto)))) return false;
  const indica = /\b(kit[s]?|juegos?|set|jgo|complet[oa]s?|unidad(?:es)?|individual(?:es)?|suelt[oa]s?|por pieza|tapas?|caretas?|guardalodos?|covers?|colas?|aletas?|laterales?|solo una?|solamente una?)\b/;
  if (indica.test(plano(texto)) || pieza.juego || pieza.solo_pieza) return false;
  for (const h of historial.slice(-6).reverse()) {
    if (h.quien !== 'cliente') continue;
    const t = plano(h.texto);
    if (/\b(otra moto|otro motor|ahora quiero)\b/.test(t)) break;
    if (/\bplasticos?\b/.test(t)) return !indica.test(t);
    if (/\b(por unidad|el juego|el kit|por pieza)\b/.test(t)) return false;
  }
  return true;
}

export const VERSION_ORQUESTADOR = 'luna-2.9.2.3-D';
export const PAUSA_HUMANA_MS = 6 * 3600000; // igual que crm_agente_puede en producción
export const PRESUPUESTO = { herramientasPorTurno: 12, regeneraciones: 1, llamadasModeloPorConversacion: 60, usdPorConversacion: 0.05, msPorTurno: 20000 };
const ACCIONES = new Set(['responder', 'cotizar', 'cotizar_parcial', 'aclarar', 'derivar', 'omitir']);
const metaCache = new WeakMap();

function metaDe(metadatos) {
  if (metadatos && metaCache.has(metadatos)) return metaCache.get(metadatos);
  const meta = prepararMetadatos(metadatos || {});
  meta.palabras = new Set([...meta.modelos, ...meta.marcas].flatMap((m) => plano(m.nombre).split(' ')).filter((w) => w.length >= 2));
  if (metadatos) metaCache.set(metadatos, meta);
  return meta;
}

/** Estado del orquestador (serializable) para una conversación. */
export function estadoInicial2922({ tenant_id, conversation_id, canal = null, zona = ZONA_MORLA } = {}) {
  return { version: VERSION_ORQUESTADOR, motor: null, memoria: new MemoriaComercial({ tenant_id, conversation_id, canal, zona }).exportar(),
    procesados: [], vistos_motor: [], intervenciones: [], presupuesto: { llamadas_modelo: 0, tokens_entrada: 0, tokens_salida: 0, usd: 0 }, turnos: 0 };
}

/**
 * entrada = {
 *   mensaje: { id, texto, cuando(ms), tipo, tenant_id },
 *   historial: [{ id, quien:'cliente'|'vendedor'|'luna', texto, cuando, tipo }]  (anteriores al mensaje)
 *   conversacion: { id, tenant_id, cliente_id, canal },
 *   estado, ahora, zona,
 *   fuentes: { inventario, metadatos, sistema, tienda },
 *   proveedor, opciones: { presupuesto, sinCentavos, pausaHumanaMs },
 *   hayMensajeNuevo: () => boolean   (¿llegó otro mensaje del cliente antes de autorizar?)
 * }
 */
export async function orquestarTurno(entrada) {
  const T0 = performance.now();
  const ms = {};
  const marca = (k, t) => { ms[k] = Math.round((performance.now() - t) * 10) / 10; };
  const ahora = entrada.ahora ?? Date.now();
  const zona = entrada.zona || ZONA_MORLA;
  const conv = entrada.conversacion || {};
  const msg = entrada.mensaje || {};
  const pres = { ...PRESUPUESTO, ...(entrada.opciones?.presupuesto || {}) };
  const estado = structuredClone(entrada.estado || estadoInicial2922({ tenant_id: conv.tenant_id, conversation_id: conv.id, canal: conv.canal, zona }));
  const proveedor = entrada.proveedor;
  proveedor?.nuevoTurno?.(); // el consumo de un turno sin llamadas no hereda el del turno anterior
  const salida = { version: VERSION_ORQUESTADOR, motor: VERSION_MOTOR, prompt: VERSION_PROMPT, proveedor: proveedor?.nombre || null, mensaje_id: msg.id };
  const cerrar = (accion, texto, extra = {}) => {
    estado.turnos += 1;
    const total = Math.round((performance.now() - T0) * 10) / 10;
    return { ...salida, decision: accion, accion, texto: texto || null, ...extra, estado,
      rendimiento: { ...ms, total_ms: total, consultas: extra.consultas ?? 0, llamadas_modelo: extra.llamadas_modelo ?? 0,
        tokens_estimados: extra.tokens ?? { entrada: 0, salida: 0 }, costo_usd_estimado: extra.costo ?? 0, medicion: proveedor?.modelo === 'simulado' ? 'simulada (sin modelo real)' : 'real' } };
  };

  // ── 1. Validaciones técnicas y de seguridad ──────────────────────────────
  let t = performance.now();
  if (!conv.tenant_id || (msg.tenant_id && msg.tenant_id !== conv.tenant_id)) return cerrar('omitir', null, { motivo: 'sesión cruzada: el mensaje no es de la empresa de la conversación', bloqueo: 'seguridad' });
  const texto = String(msg.texto || '').trim();
  if (!texto && msg.tipo !== 'image') return cerrar('omitir', null, { motivo: 'mensaje vacío' });
  if (/^\s*\[?\s*unsupported message\s*\]?\s*$/i.test(texto)) return cerrar('derivar', null, { motivo: 'WhatsApp no dejó leer el mensaje', resumen_interno: 'Mensaje ilegible: míralo en el teléfono.' });
  if (msg.tipo && !['text', 'image', 'comment'].includes(msg.tipo) && !/^🎤/.test(texto)) return cerrar('derivar', null, { motivo: `mandó un ${msg.tipo} que el agente no puede ver ni oír`, resumen_interno: `El cliente mandó un ${msg.tipo}.` });
  // ── 2. Duplicados ────────────────────────────────────────────────────────
  if (msg.id && estado.procesados.includes(msg.id)) return cerrar('omitir', null, { motivo: 'mensaje duplicado: ya se procesó', duplicado: true });
  if (msg.id) estado.procesados = [...estado.procesados, msg.id].slice(-200);
  marca('validacion_ms', t);

  // ── 3–5. Memoria persistente + compromisos (fechas resueltas con la fecha ORIGINAL) ──
  t = performance.now();
  let memoria, errores = {};
  try {
    if (entrada.fallos?.memoria) throw new Error('memoria no disponible (simulado)');
    memoria = new MemoriaComercial({ tenant_id: conv.tenant_id, conversation_id: conv.id, canal: conv.canal, zona, datos: estado.memoria });
    for (const h of entrada.historial || []) memoria.procesar(h);
    memoria.procesar({ ...msg, quien: 'cliente' });
    memoria.evaluar(ahora);
    estado.memoria = memoria.exportar();
  } catch (e) { errores.memoria = String(e?.message || e); memoria = null; }
  marca('memoria_ms', t);

  // Estado del motor: lo que dijo una persona (precios, compromisos) también cuenta.
  const meta = metaDe(entrada.fuentes?.metadatos);
  const diccionario = unirDiccionario([...(entrada.fuentes?.diccionarioEmpresa || []), ...diccionarioDe(entrada.fuentes?.conocimiento)]);
  let motor = estado.motor ? structuredClone(estado.motor) : estadoInicial();
  const vistos = new Set(estado.vistos_motor);
  for (const h of entrada.historial || []) {
    if (vistos.has(h.id)) continue;
    vistos.add(h.id);
    if (h.quien === 'vendedor') {
      motor = aplicarMensajeHumano(motor, h.texto, h.cuando); motor.ultimo_nuestro = { texto: String(h.texto || '').slice(0, 300), en: h.cuando };
      // 2.9.2.4: si el cliente nunca nombró la moto pero la tienda sí («el guardalodo de la Navi»), esa es la moto
      // de la conversación (solo si nombra UNA y no había ninguna). Lo que diga el cliente después manda.
      if (!motor.moto) {
        const a = analizarMensaje(h.texto, { meta, diccionario, contexto: { hayItems: true } });
        if (a.moto?.modelo && a.moto.estado !== 'solo_marca') motor.moto = { ...a.moto, id: a.moto.id || null, desde: h.cuando, evidencias: [...(a.moto.evidencias || []), 'dicha por la tienda'] };
      }
    }
    else if (h.quien === 'luna') motor.ultimo_nuestro = { texto: String(h.texto || '').slice(0, 300), en: h.cuando, luna: true };
    else if (h.quien === 'cliente' && !estado.procesados.includes(h.id)) {
      motor = aplicarMensajeCliente(motor, h.texto, { meta, diccionario }, h.cuando); // 3.2.5: cada pieza con SU moto
    }
  }
  estado.vistos_motor = [...vistos].slice(-400);

  // ── 6. Atención humana: Luna no se mete (la pausa NO borra los compromisos). ──
  const ultimaPersona = (entrada.historial || []).filter((h) => h.quien === 'vendedor').at(-1);
  const pausa = entrada.opciones?.pausaHumanaMs ?? PAUSA_HUMANA_MS;
  if (ultimaPersona && ahora - ultimaPersona.cuando < pausa && !(entrada.historial || []).some((h) => h.quien === 'luna' && h.cuando > ultimaPersona.cuando)) {
    const a = analizarMensaje(texto, { meta, diccionario, contexto: { hayItems: motor.items.length > 0, moto: motor.moto } });
    estado.motor = aplicarTurno(motor, { moto: a.moto, pedido: a.pedido, intencion: a.intencion.intencion }, ahora);
    estado.intervenciones = decidirIntervencion({ casos: estado.intervenciones || [], accion: 'omitir', texto, compromisos: memoria?.compromisos || [], ahora, historial: entrada.historial || [] }).casos;
    return cerrar('omitir', null, { motivo: 'una persona está atendiendo esta conversación', atencion_humana: true, intervencion: { estado: 'VENDEDOR_ATENDIENDO' }, aviso: null, decision_final: 'ESPERAR', intencion: { intencion: a.intencion.intencion },
      compromisos: memoria ? memoria.abiertos().map((c) => ({ id: c.id, tipo: c.tipo, clase: c.clase, estado: c.estado, fecha_prevista: c.fecha_prevista, hora_prevista: c.hora_prevista, requiere_revision: c.requiere_revision })) : null });
  }

  // ── 7. Mensajes consecutivos del cliente sin contestar: se atienden juntos. ──
  const hist = entrada.historial || [];
  const pendientes = [];
  for (let i = hist.length - 1; i >= 0 && hist[i].quien === 'cliente'; i--) if (!estado.procesados.slice(0, -1).includes(hist[i].id) || entrada.consolidar) pendientes.unshift(hist[i]);
  // 3.2.5 (caso real 8:19:59 «Y el timón de bajaj 125»): un mensaje que llegó mientras salía la respuesta del anterior quedaba sin
  // atender para siempre. Si pidió una pieza que nunca se buscó, nadie de la tienda habló después y es de hoy, se atiende ahora.
  const sinAtender = !entrada.consolidar ? [] : hist.filter((h, i) => h.quien === 'cliente' && !pendientes.includes(h) && !(estado.atendidos || []).includes(h.id) && !estado.procesados.includes(h.id)
    && estado.turnos > 0 && ahora - h.cuando < 24 * 3600000 && !hist.slice(i + 1).some((x) => x.quien === 'vendedor')
    && (() => { const ks = analizarMensaje(h.texto, { meta, diccionario, contexto: {} }).pedido.items.map((x) => x.k); return ks.length && ks.every((k) => motor.items.some((x) => x.k === k && x.estado !== 'eliminado' && !x.estado_cotizacion)); })()).slice(-3);
  let consolidado = entrada.consolidar && (pendientes.length || sinAtender.length) ? [...sinAtender, ...pendientes, { texto }].map((p) => p.texto).join('\n') : texto;
  salida.mensajes_considerados = { actual: msg.id, agrupados: entrada.consolidar ? pendientes.map((p) => p.id) : [], recuperados: sinAtender.map((p) => p.id) };
  // Una respuesta corta solo completa la pregunta inmediatamente anterior.
  const anterior = hist.at(-1);
  if (entrada.fuentes?.conocimiento && anterior?.quien === 'luna' &&
      /plasticos/.test(plano(anterior.texto)) && /por unidad/.test(plano(anterior.texto)) &&
      /^(?:el |un |por )?(?:kit|juego|unidad|sueltos|individuales)(?: completo)?$/.test(plano(consolidado))) {
    consolidado = 'Plásticos ' + consolidado;
  }

  // ── 7a. 3.2.3-A: la foto dice la pieza y el cliente todavía no la nombró por escrito («📎 Imagen» + «es para una Haojue KA150»).
  // La interpretación visual con certeza ALTA abre la pieza en el pedido (fuente: foto), para que la moto, las preferencias y las
  // búsquedas se aten a ella. No dice nada de la compatibilidad; si no hay certeza alta, no se usa.
  if (!(motor.items || []).some((x) => x.estado !== 'eliminado')) {
    const f = [...(entrada.fotos || [])].reverse().find((x) => (x.estado || 'analizada') === 'analizada' && /certeza alta/i.test(x.resumen || '') && /^\s*pieza:/i.test(x.resumen || ''));
    const pieza = f ? String(f.resumen).replace(/^\s*pieza:\s*/i, '').split(/[;(]/)[0].trim() : '';
    if (pieza && !/no es una pieza|moto completa/i.test(pieza)) {
      const a = analizarMensaje(pieza, { meta, diccionario, contexto: { hayItems: false, moto: motor.moto } });
      if (a.pedido.items.length === 1) {
        motor = aplicarTurno(motor, { moto: null, pedido: a.pedido, intencion: 'producto' }, ahora);
        for (const it of motor.items) if (!it.fuente) it.fuente = 'foto (interpretación visual)';
        estado.motor = motor;
      }
    }
  }

  // ── 7b. 3.2.3-A: confirmación breve o cierre natural que no necesita respuesta (sin GPT) ──
  // Solo si el mensaje ENTERO es «sí» / «ok» / «gracias» / 👍, no hay pregunta nuestra pendiente y lo pedido ya está derivado o
  // atendido. Lo demás (información nueva, pedido, pago, envío) sigue al agente. La omisión lleva un motivo verificable.
  {
    const ultimaTienda = hist.filter((h) => h.quien !== 'cliente').at(-1) || null;
    const anteriorCliente = hist.filter((h) => h.quien === 'cliente' && !pendientes.includes(h)).at(-1)?.texto || null;
    const casoDerivado = (estado.intervenciones || []).some(abierta) || (motor.pendientes || []).some((p) => p.tipo === 'derivacion') || !!ultimaTienda;
    const om = decidirOmision({ texto: consolidado, ultimaTienda, casoDerivado: casoDerivado && !!ultimaTienda, humanoActivo: false,
      anteriorCliente: anteriorCliente && ultimaTienda && hist.indexOf(ultimaTienda) > hist.findLastIndex((h) => h.texto === anteriorCliente) ? null : anteriorCliente });
    if (om.omitir) {
      const a = analizarMensaje(consolidado, { meta, diccionario, contexto: { hayItems: motor.items.length > 0, moto: motor.moto } });
      estado.motor = aplicarTurno(motor, { moto: a.moto, pedido: a.pedido, intencion: a.intencion.intencion }, ahora);
      estado.intervenciones = decidirIntervencion({ casos: estado.intervenciones || [], accion: 'omitir', texto: consolidado, compromisos: memoria?.compromisos || [], ahora, historial: hist }).casos;
      return cerrar('omitir', null, { motivo: om.razon, motivo_omision: om.motivo, decision_final: 'ESPERAR', intencion: { intencion: a.intencion.intencion }, aviso: null, llamadas_modelo: 0 });
    }
  }

  // ── 8. Interpretación estructurada (motor, sin buscar) + ficha comercial ──
  t = performance.now();
  const analisis = analizarMensaje(consolidado, { meta, diccionario, contexto: { hayItems: motor.items.length > 0, moto: motor.moto } });
  memoria?.vincular(motor); // 3.2.5: la promesa queda unida a la pieza que el cliente nombró
  // Si en este turno el cliente escribe qué pieza es, manda lo escrito: la foto no se cuestiona.
  const fotoActual = pendientes.concat({ texto }).some((p) => analizarMensaje(p.texto, { meta, diccionario, contexto: {} }).pedido.items.length) ? null : fotoDelTurno({ fotos: entrada.fotos || [], mensajes: [msg.id, ...pendientes.map((p) => p.id)], estadoMotor: motor,
    leerPiezas: (x) => analizarMensaje(x, { meta, diccionario, contexto: {} }).pedido.items.map((i) => i.k) });
  const ficha = construirFicha({ historial: hist, mensaje: { ...msg, texto: consolidado }, memoria, estadoMotor: motor, conversacion: conv, ahora, zona, errores, casos: estado.intervenciones || [], foto: fotoActual });
  ficha.mensaje_actual.texto_completo = consolidado;
  // 2.9.2.4: estado de la tienda (abierta/cerrada según el horario de la empresa) y de las fotos (analizada / no se pudo descargar).
  if (entrada.estadoTienda) ficha.tienda = entrada.estadoTienda;
  if ((entrada.fotos || []).length) ficha.fotos = entrada.fotos.slice(-3).map((f) => ({ mensaje_id: f.mensaje_id, estado: f.estado || (f.interpretacion ? 'analizada' : 'pendiente'), resumen: f.resumen || null }));
  // 3.2.3-A: la foto sugiere otra moto que la dicha: se conservan las dos (no se reemplaza la del cliente).
  const contradiccion = contradiccionVisual(motor.moto, ficha.fotos || []);
  if (contradiccion && ficha.motocicleta) ficha.motocicleta.contradiccion_foto = contradiccion;
  ficha.intencion_anterior = estado.ultima_intencion || null;
  // 3.2.6-A: el canal decide él si se envía; con una persona atendiendo pide una SUGERENCIA interna y el agente no debe callarla.
  if (entrada.canal?.sugerencia_interna && ficha.conversacion?.humano_activo) ficha.conversacion = { ...ficha.conversacion, humano_activo: false, estado: 'sugerencia_para_el_vendedor' };
  if (entrada.canal) ficha.canal = entrada.canal; // 3.2.6: contexto del canal (video compartido, a qué responde «sí»…). WhatsApp no lo manda.
  ficha.interpretacion_motor = { intencion: analisis.intencion.intencion, secundarias: analisis.intencion.secundarias, piezas: analisis.pedido.items.length,
    moto: analisis.moto ? analisis.moto.texto : null, normalizacion: (analisis.norm?.traza || []).slice(0, 5).map((n) => `${n.de}→${n.a}`) };
  marca('contexto_ms', t);

  // ── 9. El agente interpreta y elige herramientas ─────────────────────────
  if (estado.presupuesto.llamadas_modelo >= pres.llamadasModeloPorConversacion || estado.presupuesto.usd >= pres.usdPorConversacion) {
    return cerrar('derivar', null, { motivo: 'presupuesto de la conversación agotado: no se responde con datos sin verificar', resumen_interno: resumenInterno(ficha, 'presupuesto agotado'), ficha });
  }
  t = performance.now();
  const llamadasAntes = proveedor.llamadas || 0;
  let interpretacion;
  try { interpretacion = await proveedor.interpretar(ficha); }
  catch (e) { return cerrar('derivar', null, { motivo: 'el agente no pudo interpretar: ' + String(e?.message || e).slice(0, 120), resumen_interno: resumenInterno(ficha, 'falla del agente'), ficha }); }
  marca('interpretacion_ms', t);
  // 3.2.1: etiqueta estable (determinista) cuando el cliente pregunta por lo que la TIENDA prometió o se queja de no
  // haberlo recibido. GPT a veces la llamaba «producto» o «administrativo» (examen100 62, 65, 87 en EX-0129).
  {
    const OBJ = { enviar_factura: /\bfactur/, enviar_cotizacion: /\bcotiza/, enviar_recibo: /\brecibo|comprobante|baucher|voucher/, llamar: /\bllam/, avisar_llegada: /\blleg/, despacho: /\benvi|despach|sali/ };
    const prometido = (memoria?.abiertos?.() || []).filter((c) => c.clase === 'promesa_vendedor' && OBJ[c.tipo]?.test(plano(consolidado)));
    const antes = interpretacion?.intencion;
    if (prometido.length && analisis.intencion.intencion === 'reclamacion' && ['producto', 'administrativo', 'otro', 'seguimiento_compromiso', 'llamada'].includes(antes)) interpretacion = { ...interpretacion, intencion: 'reclamacion' };
    else if (prometido.length && ['producto', 'administrativo', 'otro'].includes(antes)) interpretacion = { ...interpretacion, intencion: 'seguimiento_compromiso' };
    if (interpretacion.intencion !== antes) interpretacion.intencion_corregida = { de: antes, por: 'compromiso abierto de la tienda' };
  }

  // ── 10. Política de herramientas (obligatorias / prohibidas) + ejecución ──
  t = performance.now();
  const politica = aplicarPolitica(interpretacion.intencion, interpretacion.herramientas || []);
  const ctx = { tenant: conv.tenant_id, conversacion: { id: conv.id, cliente_id: conv.cliente_id || null }, ficha, memoria, ahora, mensaje: { ...msg, texto: consolidado },
    motor: { estado: motor, fuente: entrada.fuentes?.inventario, metadatos: entrada.fuentes?.metadatos, opciones: { sinCentavos: entrada.opciones?.sinCentavos ?? false },
      conocimiento: entrada.fuentes?.conocimiento || null, diccionarioEmpresa: entrada.fuentes?.diccionarioEmpresa },
    sistema: entrada.fuentes?.sistema || null, tienda: entrada.fuentes?.tienda || null, fotos: entrada.fotos || [] };
  const ej = crearEjecutor(ctx, { maxLlamadas: pres.herramientasPorTurno });
  for (const h of politica.lista) {
    if (h.nombre === 'preparar_derivacion') continue; // al final, con todo lo consultado
    // Argumentos del agente: sin nulos (el modelo real los manda como null). El mensaje del motor es el del cliente.
    const args = Object.fromEntries(Object.entries(h.args || {}).filter(([, v]) => v !== null && v !== undefined && v !== ''));
    await ej.ejecutar(h.nombre, h.nombre === 'motor_comercial' ? { mensaje: consolidado } : args);
  }
  // 3.2.3: aceptar (o rechazar) una pieza adaptable es información comercial NUEVA aunque el caso ya esté derivado: el motor
  // la procesa (búsqueda nueva de alternativas) aunque el plan del agente no lo haya pedido.
  if (!ej.evidencias.some((e) => e.herramienta === 'motor_comercial') && leerPreferencias(consolidado) && (motor?.items || []).length && !ASUNTO_PERSONA.has(interpretacion.intencion)) {
    await ej.ejecutar('motor_comercial', { mensaje: consolidado });
  }
  if (politica.lista.some((h) => h.nombre === 'preparar_derivacion')) await ej.ejecutar('preparar_derivacion', { motivo: interpretacion.intencion });
  marca('herramientas_ms', t);
  motor = ctx.motor.estado;
  if (memoria) { memoria.vincular(motor); estado.memoria = memoria.exportar(); }
  const usoMotor = ej.evidencias.some((e) => e.herramienta === 'motor_comercial');
  // El cliente puede dar la moto un turno después de pedir los plásticos.
  const activos = (motor.items || []).filter(i => i.estado !== 'eliminado');
  const completaPlasticos = !analisis.pedido.items.length && analisis.moto && activos.length === 1 && activos[0].k === 'plastico';
  const articulo = completaPlasticos ? activos[0] : analisis.pedido.items.length === 1 && analisis.pedido.items[0];
  const aprendido = articulo && interpretacion.intencion === 'producto' &&
    conocimientoParaItem(ctx.motor.conocimiento, articulo, analisis.moto || motor.moto);
  const linea = ctx.motor.ultimo?.cotizacion?.lineas?.find(l => l.k === articulo?.k);
  // Pregunta de presentación de Morla. No importar códigos ni compatibilidades
  // de familias aprobadas para otros modelos.
  const general = articulo?.k === 'plastico' && ctx.motor.conocimiento?.tenant === '00000000-0000-0000-0000-000000000001'
    && conv.tenant_id === ctx.motor.conocimiento.tenant && motor.moto?.estado === 'no_registrada'
    && ctx.motor.conocimiento.familias?.some(f => f.concepto === 'plastico' && f.regla === 'preguntar_variante');
  const pedirPresentacion = articulo?.k === 'plastico' && usoMotor && interpretacion.intencion === 'producto' &&
    aclararPlasticos(ctx.motor.conocimiento, { pedido: { items: [articulo] }, moto: analisis.moto || motor.moto }, consolidado, hist, general);
  const pedirPieza = (aprendido?.preguntarVariante || (general && usoMotor && interpretacion.intencion === 'producto')) && articulo?.k === 'plastico' &&
    /\b(unidad(?:es)?|individual(?:es)?|suelt[oa]s?|por pieza)\b/.test(plano(consolidado)) &&
    !/\b(tapas?|caretas?|guardalodos?|covers?|colas?|aletas?|laterales?)\b/.test(plano(consolidado));
  const pedirReferencia = aprendido && articulo.k === 'botella' && linea?.estado === 'no_encontrado' &&
    !ficha.fotos?.length && !hist.some(h => h.tipo === 'image' || h.tipo === 'imagen') &&
    !/\b(foto|referencia|codigo|imagen)\b/.test(plano(consolidado)) &&
    !hist.some(h => h.quien === 'luna' && /foto o referencia/i.test(h.texto));
  if (aprendido && articulo.k === 'forro' && linea?.estado === 'agotado')
    ficha.aclaracion = 'El forro encontrado es candidato agotado. Explica que su compatibilidad está sin confirmar.';

  // ── 11. El agente redacta con las evidencias; 12. supervisor (1 regeneración) ──
  t = performance.now();
  let redaccion, sup, intentos = 0, bloqueosPrevios = [];
  const acuse = esAcuse(consolidado);
  // 3.2.3: «sí» / «ese es» sin una pregunta nuestra pendiente (la última frase de la tienda no preguntaba nada).
  const ultTienda = hist.filter((h) => h.quien !== 'cliente').at(-1);
  const afirmacionSuelta = AFIRMA.test(plano(consolidado).trim()) && !(ultTienda && /\?\s*$/.test(String(ultTienda.texto || '').trim()));
  // 3.2.3: novedad comercial del turno (el motor hizo una búsqueda NUEVA de alternativas porque el cliente acepta algo parecido).
  const mu = usoMotor || ej.evidencias.some((e) => e.herramienta === 'motor_comercial') ? ctx.motor.ultimo : null;
  const novedad = mu?.alternativas?.length && !mu.alternativas.every((x) => x.cache) ? {
    clave: 'alternativas-' + mu.alternativas.map((x) => x.k || x.item_id).join('-'),
    datos: { pieza: mu.alternativas.map((x) => x.nombre).join(', '), moto: ctx.motor.estado?.moto?.texto || null,
      moto_fuente: ctx.motor.estado?.moto?.estado === 'no_registrada' ? 'declaración del cliente (no está en el catálogo)' : ctx.motor.estado?.moto?.estado || null,
      preferencia: ctx.motor.estado?.preferencias?.alternativa || null, imagen: (ficha.fotos || []).map((x) => x.resumen).filter(Boolean).slice(0, 2),
      busqueda_exacta: (mu.busquedas || []).map((b) => ({ pieza: b.nombre, estado: b.estado, consultas: (b.niveles || []).filter((n) => n[2] !== null).length })),
      consultas_alternativas: mu.alternativas.reduce((n, x) => n + x.consultas.length, 0),
      candidatos_por_revisar: mu.alternativas.flatMap((x) => x.candidatos.map((c) => ({ codigo: c.codigo, descripcion: c.descripcion, existencia: c.existencia, precio: c.precio, estado: 'por_verificar' }))),
      descartados: mu.alternativas.reduce((n, x) => n + x.descartados.length, 0),
      falta: 'comparar soportes/anclajes y conexiones con la pieza del cliente (sin modificar la pieza)', motivo: 'no apareció la pieza exacta; el cliente acepta una alternativa adaptable',
      ...(mu.preferencia?.detalle ? { preferencia_detalle: mu.preferencia.detalle } : {}) } }
    // 3.2.3-A: el cliente cambió lo que acepta (rechaza adaptar, pide el original o prohíbe soldar/cortar): el vendedor lo sabe.
    : mu?.preferencia?.dicha && (mu.preferencia.cambio || (mu.preferencia.restricciones_nuevas || []).length) && (ctx.motor.estado?.items || []).length ? {
      clave: 'preferencia-' + (mu.preferencia.alternativa || 'x') + '-' + (mu.preferencia.detalle?.restricciones || []).join('-'),
      // Sin candidatos por revisar todavía, el cambio se guarda en el caso sin otro aviso; con candidatos, cambia lo que revisa el vendedor.
      silenciosa: !Object.values(ctx.motor.estado?.alternativas || {}).some((x) => (x?.r?.candidatos || []).length),
      datos: { pieza: (ctx.motor.estado.items || []).filter((x) => (mu.preferencia.piezas || []).includes(x.id)).map((x) => x.nombre).join(', ') || null, moto: ctx.motor.estado?.moto?.texto || null,
        preferencia: mu.preferencia.alternativa, preferencia_detalle: mu.preferencia.detalle, antes: mu.preferencia.antes || null,
        motivo: 'el cliente cambió su preferencia: ' + [mu.preferencia.detalle?.adaptacion === false ? 'no acepta adaptar' : mu.preferencia.detalle?.adaptacion ? 'acepta revisar adaptables' + (mu.preferencia.detalle?.condicion ? ' si no aparece el original' : '') : null,
          mu.preferencia.detalle?.equivalente ? 'acepta otra marca de instalación directa' : null, (mu.preferencia.detalle?.restricciones || []).length ? 'sin ' + mu.preferencia.detalle.restricciones.map((r) => r.replace('sin_', '')).join(' ni ') : null].filter(Boolean).join('; ') } } : null;
  const baseInt = { casos: estado.intervenciones || [], texto: consolidado, compromisos: memoria?.compromisos || [], ahora, tenant: conv.tenant_id, conversacion: conv.id, mensajeId: msg.id, historial: hist };
  const contextoSup = (r) => {
    const prueba = decidirIntervencion({ ...baseInt, accion: 'derivar', intencion: novedad ? 'producto' : interpretacion.intencion, novedad });
    const caso = prueba.casos.find((c) => c.id === prueba.intervencion?.id);
    return { textoCliente: consolidado, acuse, ...(entrada.canal ? { marcaMoto: motor.moto?.marca || null } : {}), despedida: analisis.intencion.intencion === 'despedida', intervencionAbierta: (estado.intervenciones || []).some(abierta) && !prueba.intervencion?.nueva, avisoNuevo: !!prueba.aviso, hayCasoAbierto: (estado.intervenciones || []).some(abierta), caso: caso?.estado, accion: r?.accion,
      afirmacionSuelta, omisionMotivo: afirmacionSuelta && r?.accion === 'omitir' ? 'confirmacion_sin_pregunta_pendiente' : null, novedad: !!novedad && (estado.intervenciones || []).some(abierta) };
  };
  // 3.2.5: la MISMA revisión que hace crm-agente antes de enviar, ahora aquí: si bloquea algo recuperable, el agente recibe el motivo
  // exacto y rehace una vez (la misma regeneración única). La revisión final de crm-agente se queda igual.
  const faltaModelo = () => motor.moto?.estado === 'solo_marca' || (motor.motos || []).some((m) => m.estado === 'solo_marca');
  const revisar = (r) => !entrada.opciones?.revisionEnvio || !r?.respuesta || r.accion === 'omitir' ? { ok: true }
    : revisarAntesDeEnviar({ texto: r.respuesta, historial: [...hist, { id: msg.id, quien: 'cliente', texto, tipo: msg.tipo || 'text', cuando: msg.cuando || ahora }], ahora, faltaModelo: faltaModelo() });
  const EXPLICA = { compromiso_fuera_de_contexto: 'el cliente no preguntó por ese pendiente: atiende lo que acaba de mandar (la foto, la pieza o el dato nuevo) y no hables del pendiente',
    repite_lo_mismo: 'es casi igual a lo que ya le dijiste: aporta algo nuevo o pregunta el dato que falta', repite_moto: 'la moto ya la dijo: no la preguntes', repite_foto: 'ya mandó la foto: no pidas otra sin decir qué detalle falta' };
  // 3.2.6-A: controles propios del canal (TikTok). Sin `revisarCanal` (WhatsApp) no hace nada.
  const delCanal = (r) => (typeof entrada.revisarCanal === 'function' && r ? entrada.revisarCanal(r, ctx.motor.ultimo?.cotizacion || null) : []);
  const recuperacion = { bloqueo: null, regenero: false, salida: null };
  const borradores = []; // cada propuesta del agente y lo que dijo el supervisor (respuesta original → validación → corrección)
  try {
    do {
      redaccion = await proveedor.redactar(ficha, interpretacion, ej.evidencias, bloqueosPrevios);
      if (pedirReferencia && !(estado.intervenciones || []).some(abierta) && redaccion && redaccion.accion !== 'derivar') {
        const lado = articulo.lado || /\b(izquierd[oa]|derech[oa]|ambas|par|juego)\b/.test(plano(consolidado))
          ? '' : ' ¿Necesitas la izquierda, la derecha o el par?';
        redaccion = { accion: 'aclarar', respuesta: 'No encontré una coincidencia segura. ¿Tienes una foto o referencia de la botella para que el equipo la verifique?' + lado, afirmaciones: [], resumen_interno: null };
      } else if (pedirPieza && !(estado.intervenciones || []).some(abierta) && redaccion) {
        redaccion = { accion: 'aclarar', respuesta: '¿Qué plástico necesitas por unidad? Por ejemplo, la careta, una tapa lateral o el guardalodo.', afirmaciones: [], resumen_interno: null };
      } else if (pedirPresentacion && !(estado.intervenciones || []).some(abierta) && redaccion &&
          !(/\b(kit|juego)\b/i.test(redaccion.respuesta) && /por unidad/i.test(redaccion.respuesta) && redaccion.accion === 'aclarar')) {
        redaccion = { accion: 'aclarar', respuesta: '¿Los plásticos los quieres en kit o juego completo, o por unidad?', afirmaciones: [], resumen_interno: null };
      }
      if (!ACCIONES.has(redaccion?.accion)) redaccion = { accion: 'derivar', respuesta: null, afirmaciones: [], resumen_interno: 'el agente devolvió una acción inválida' };
      sup = supervisarTurno({ redaccion, interpretacion, ficha, evidencias: ej.evidencias, contexto: contextoSup(redaccion) });
      const rv = revisar(redaccion);
      // «tras_despedida» es un silencio válido (no se le hacen más preguntas): no se rehace.
      const vacia = entrada.opciones?.revisionEnvio && sup.autorizada && ['responder', 'aclarar', 'cotizar', 'cotizar_parcial'].includes(redaccion.accion) && !String(redaccion.respuesta || '').trim();
      const recuperable = vacia ? [{ afirmacion: 'envio', motivo: `la acción es «${redaccion.accion}» pero no escribiste la respuesta: escríbela (o usa omitir/derivar si de verdad corresponde)` }] : !rv.ok && EXPLICA[rv.tipo] ? [{ afirmacion: 'envio', motivo: `${rv.motivo}: ${EXPLICA[rv.tipo]}` }] : [];
      const canalDice = delCanal(redaccion); recuperable.push(...canalDice);
      borradores.push({ intento: intentos + 1, accion: redaccion.accion, respuesta: redaccion.respuesta ? sinDatosPersonales(redaccion.respuesta) : null, autorizada: sup.autorizada && !recuperable.length, bloqueos: [...sup.bloqueos, ...recuperable] });
      if (sup.autorizada && !recuperable.length) { if (recuperacion.bloqueo) recuperacion.salida = 'regenerada'; break; }
      bloqueosPrevios = [...sup.bloqueos, ...recuperable];
      recuperacion.bloqueo = recuperacion.bloqueo || (vacia ? 'respuesta_vacia' : canalDice.length ? 'canal: ' + canalDice[0].tipo : recuperable.length ? rv.tipo : 'supervisor: ' + String(sup.bloqueos[0]?.motivo || '').slice(0, 120));
      recuperacion.regenero = recuperacion.regenero || intentos < pres.regeneraciones;
      intentos++;
    } while (intentos <= pres.regeneraciones);
  } catch (e) { redaccion = { accion: 'derivar', respuesta: null, afirmaciones: [], resumen_interno: 'falla del agente: ' + String(e?.message || e).slice(0, 120) }; sup = { autorizada: true, bloqueos: [], comprobaciones: [] }; }
  marca('redaccion_y_supervision_ms', t);
  // 2.9.2.3-D: lo que el orquestador corrige sin otra llamada (queda registrado).
  const correcciones = [];
  const hayCasoAbierto = (estado.intervenciones || []).some(abierta);
  // Cotización que el agente no logró escribir bien: sale la del motor (determinista, ya verificada), si el supervisor también la aprueba.
  // 3.2.2-A: también la aclaración del motor cuando GPT no atendió la pieza activa, y su derivación cuando invitó a pasar por algo agotado.
  // 3.2.5: si ni la segunda propuesta sirve, la salida sale del CONTEXTO (la foto, lo pedido, la promesa), no de una frase fija.
  const lista = (xs) => xs.length > 1 ? xs.slice(0, -1).join(', ') + ' y ' + xs.at(-1) : xs[0] || '';
  const contextual = () => {
    if (fotoActual?.contradice_lo_pedido) return { accion: 'aclarar', respuesta: `En la foto parece verse ${fotoActual.parece}. ¿Es otra pieza que necesitas o es una de las que me pediste (${lista(fotoActual.ya_pedido).toLowerCase()})?`, afirmaciones: [], resumen_interno: null };
    const mot = ej.evidencias.filter((e) => e.herramienta === 'motor_comercial').at(-1)?.datos;
    if (mot?.texto && ['cotizar', 'cotizar_parcial', 'aclarar'].includes(mot.decision) && mot.supervisor?.autorizada !== false) return { accion: mot.decision, respuesta: mot.texto, afirmaciones: [], resumen_interno: null, respaldo_motor: true };
    return null;
  };
  const probar = (r) => r && supervisarTurno({ redaccion: r, interpretacion, ficha, evidencias: ej.evidencias, contexto: contextoSup(r) }).autorizada && revisar(r).ok ? r : null;
  const motorManda = sup.bloqueos.some((b) => /no atiende la pieza|invita a pasar|dio información nueva/.test(b.motivo || ''));
  if (!sup.autorizada && sup.bloqueos.some((b) => b.afirmacion !== 'flujo') && (interpretacion.intencion === 'producto' || motorManda)) {
    const mot = ej.evidencias.filter((e) => e.herramienta === 'motor_comercial').at(-1);
    if (mot?.datos?.texto && (['cotizar', 'cotizar_parcial'].includes(mot.datos.decision) || (motorManda && ['aclarar', 'derivar', 'responder'].includes(mot.datos.decision))) && mot.datos.supervisor?.autorizada !== false) {
      const r2 = { accion: mot.datos.decision, respuesta: mot.datos.texto, afirmaciones: [{ tipo: 'precio', evidencia: mot.id }], resumen_interno: null, respaldo_motor: true };
      const s2 = supervisarTurno({ redaccion: r2, interpretacion, ficha, evidencias: ej.evidencias, contexto: contextoSup(r2) });
      if (s2.autorizada) { correcciones.push('cotización del motor en lugar de la propuesta bloqueada'); redaccion = r2; sup = { ...s2, bloqueos: sup.bloqueos, texto_sustituido: true }; }
    }
  }
  if (!sup.autorizada && sup.bloqueos.every((b) => b.afirmacion === 'flujo')) {
    // Solo quedaron reglas de flujo (no de seguridad): se corrige la ACCIÓN, el texto ya pasó todos los controles de seguridad.
    for (const b of sup.bloqueos) {
      if (/^la foto parece «/.test(b.motivo)) { const alt = probar(contextual()); if (alt) { redaccion = alt; recuperacion.salida = 'contextual'; } correcciones.push(alt ? 'foto por aclarar: se pregunta con el contexto' : 'foto por aclarar: se deja la propuesta'); }
      else if (/no repite la derivación|acusa recibo/.test(b.motivo)) { redaccion = { ...redaccion, accion: redaccion.respuesta && !AVISA.test(' ' + plano(redaccion.respuesta) + ' ') ? 'responder' : 'omitir' }; correcciones.push('acuse: sin derivar otra vez'); }
      else if (/es charla sin pregunta/.test(b.motivo)) { redaccion = { ...redaccion, accion: 'omitir' }; correcciones.push('charla: no se deriva'); }
      else if (/le guarden la pieza/.test(b.motivo)) { redaccion = { ...redaccion, accion: 'derivar', respuesta: 'Todavía no está apartado: eso lo confirma una persona. Le paso tu solicitud al equipo.', resumen_interno: redaccion.resumen_interno || resumenInterno(ficha, 'reserva') }; correcciones.push('reserva: derivada'); }
      else if (/recado/.test(b.motivo)) { redaccion = { ...redaccion, accion: 'derivar', respuesta: redaccion.respuesta || 'Con gusto, le paso tu mensaje.', resumen_interno: redaccion.resumen_interno || 'El cliente deja un recado personal para alguien de la tienda.' }; correcciones.push('recado: derivado'); }
      else if (/asunto abierto/.test(b.motivo)) {
        // 3.2.1: lo que resuelve una persona se deriva con resumen; lo demás recibe una respuesta mínima verdadera.
        const persona = ASUNTO_PERSONA.has(interpretacion.intencion);
        const ctxR = !persona && entrada.opciones?.revisionEnvio ? probar(contextual()) : null;
        redaccion = ctxR ? ctxR : persona ? { ...redaccion, accion: 'derivar', respuesta: redaccion.respuesta || (hayCasoAbierto ? 'Tu caso sigue pendiente con el equipo; ya lo tienen y te responden por aquí.' : 'Le paso tu mensaje al equipo para que te ayuden con eso.'), resumen_interno: redaccion.resumen_interno || resumenInterno(ficha, interpretacion.intencion) }
          : { ...redaccion, accion: 'responder', respuesta: redaccion.respuesta || 'Perfecto. Tu caso sigue pendiente con el equipo; todavía no tengo la confirmación.' };
        correcciones.push(ctxR ? 'asunto abierto: respuesta con el contexto' : persona ? 'asunto abierto: derivado' : 'asunto abierto: respuesta mínima');
      }
      else if (/saluda o pregunta/.test(b.motivo)) { redaccion = { ...redaccion, accion: hayCasoAbierto ? 'responder' : 'responder', respuesta: hayCasoAbierto ? 'Tu caso sigue pendiente con el equipo; todavía no tengo la confirmación.' : '¿En qué te puedo ayudar?' }; correcciones.push('silencio: respuesta mínima'); }
      else if (/se est[aá] despidiendo/.test(b.motivo)) { redaccion = { ...redaccion, accion: 'responder', respuesta: '¡Con gusto! Aquí estamos para cuando quieras.' }; correcciones.push('despedida: cierre sin preguntas'); }
      else if (/ya dijo la moto|no pidas otra foto/.test(b.motivo)) {
        // Se investiga con lo que ya dio: la cotización del motor (verificada) si la hay; si no, una persona.
        const mot = ej.evidencias.filter((e) => e.herramienta === 'motor_comercial').at(-1);
        const r2 = mot?.datos?.texto && ['cotizar', 'cotizar_parcial', 'aclarar', 'derivar', 'responder'].includes(mot.datos.decision) && !preguntaLaMoto(mot.datos.texto) && !/\bde qu[eé] (?:moto|marca|modelo)\b/i.test(mot.datos.texto) ? { accion: mot.datos.decision, respuesta: mot.datos.texto, afirmaciones: [{ tipo: 'precio', evidencia: mot.id }], resumen_interno: null, respaldo_motor: true } : null;
        const s2 = r2 && supervisarTurno({ redaccion: r2, interpretacion, ficha, evidencias: ej.evidencias, contexto: contextoSup(r2) });
        if (s2?.autorizada) { redaccion = r2; correcciones.push('dato ya dado: cotización del motor'); }
        else { redaccion = { ...redaccion, accion: 'derivar', respuesta: 'Déjame confirmarlo con el equipo y te respondo por aquí.', resumen_interno: redaccion.resumen_interno || resumenInterno(ficha, 'pieza por confirmar'), texto_neutro: true }; correcciones.push('dato ya dado: derivado'); }
      }
      else if (/solo dijo «sí»/.test(b.motivo)) { redaccion = { ...redaccion, accion: 'omitir', respuesta: null }; correcciones.push('sí suelto: sin respuesta'); }
      else if (/no se manda otro aviso/.test(b.motivo)) { redaccion = { ...redaccion, respuesta: 'Tu caso ya está con el equipo y sigue pendiente; todavía no tengo la confirmación.' }; correcciones.push('aviso repetido: texto corregido'); }
      else correcciones.push('flujo aceptado: ' + b.motivo.slice(0, 60));
    }
    sup = { ...sup, autorizada: true, flujo_corregido: true };
  } else if (!sup.autorizada) {
    // Persiste un problema de SEGURIDAD: no sale nada inseguro; se deriva con un texto neutro (nunca silencio).
    redaccion = { accion: 'derivar', respuesta: hayCasoAbierto ? 'Eso sigue pendiente con el equipo; todavía no tengo la confirmación.' : 'Déjame confirmarlo con el equipo y te respondo por aquí.', afirmaciones: [],
      resumen_interno: resumenInterno(ficha, 'el supervisor bloqueó la respuesta: ' + sup.bloqueos.map((b) => b.motivo).join('; ')), texto_neutro: true };
    // El texto fijo también pasa por el supervisor: si no saliera limpio de seguridad, no se manda nada.
    const n = supervisarTurno({ redaccion, interpretacion, ficha, evidencias: ej.evidencias, contexto: contextoSup(redaccion) });
    if (n.bloqueos.some((b) => b.afirmacion !== 'flujo' && !/^la intención exige consultar/.test(b.motivo))) redaccion.respuesta = null;
    else sup = { ...sup, autorizada: true, texto_sustituido: true };
  }
  // 3.1.2 (Stryker F): el motor dejó una compatibilidad condicionada (año, marca, versión, lado…) con su pregunta exacta y
  // la redacción no la hizo: se agrega esa pregunta tal cual (sin otra llamada). Nunca se afirma; solo se pregunta lo que falta.
  if (sup.autorizada && redaccion.respuesta && ['responder', 'aclarar', 'cotizar', 'cotizar_parcial'].includes(redaccion.accion)) {
    const motQ = ej.evidencias.filter((e) => e.herramienta === 'motor_comercial').at(-1);
    const DATO = { REQUIERE_ANIO: /\ba[ñn]o\b|generaci/, REQUIERE_MARCA: /\bmarca\b|o de otra/, REQUIERE_VERSION: /versi[oó]n|exactamente/, REQUIERE_MODELO: /modelo|exactamente/,
      REQUIERE_LADO: /lado|derech|izquierd/, REQUIERE_POSICION: /delanter|traser|alante|atr[aá]s/, REQUIERE_TIPO_FRENO: /disco|tambor|banda/, REQUIERE_MEDIDA: /medida|std|\d\.\d/, REQUIERE_CILINDRADA: /\bcc\b|cilindr/ };
    const pend = new Map();
    for (const l of motQ?.datos?.cotizacion?.lineas || []) for (const x of [l, ...(l.opciones || [])]) {
      if (DATO[x.compatibilidad_registrada] && /\?/.test(String(x.preguntar || '')) && !pend.has(x.compatibilidad_registrada)) pend.set(x.compatibilidad_registrada, String(x.preguntar).trim());
    }
    const dicho = plano(redaccion.respuesta);
    const faltan = [...pend].filter(([e]) => !DATO[e].test(dicho)).map(([, p]) => p);
    if (faltan.length) { redaccion = { ...redaccion, respuesta: redaccion.respuesta.trim() + ' ' + faltan.join(' ') }; correcciones.push('pregunta de compatibilidad agregada: ' + faltan.length); }
    // 3.1.2-B (S4/P2): hay que elegir entre opciones con precio y la redacción preguntó sin decir todos los precios.
    // Se nombran las que faltan, con el nombre y el precio del inventario de hoy, ANTES de la pregunta (no se cambia nada más).
    const conPrecio = (txt, c) => { const n = c / 100; return [n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), n.toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }), n.toFixed(2), String(n)].some((p) => txt.includes(p)); };
    const sinPrecio = [];
    for (const l of motQ?.datos?.cotizacion?.lineas || []) {
      if (!/con su precio/.test(String(l.decir || ''))) continue;
      for (const o of l.opciones || []) if (Number.isInteger(o.precio) && !conPrecio(redaccion.respuesta, o.precio) && !sinPrecio.some((x) => x.codigo === o.codigo)) sinPrecio.push(o);
    }
    if (sinPrecio.length) {
      const nombre = (o) => { const d = String(o.descripcion || o.codigo).toLowerCase().replace(/\s+/g, ' ').trim(); return d.charAt(0).toUpperCase() + d.slice(1); };
      const rd = (c) => 'RD$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
      const yaHay = /RD\$\s?\d/.test(redaccion.respuesta);
      const frase = (yaHay ? 'También está: ' : 'Las opciones: ') + sinPrecio.map((o) => `${nombre(o)} a ${rd(o.precio)}${o.existencia === 0 ? ' (agotada)' : ''}`).join('; ') + '.';
      const t = redaccion.respuesta.trim(), q = t.lastIndexOf('¿');
      redaccion = { ...redaccion, respuesta: q > 0 ? t.slice(0, q).trimEnd() + ' ' + frase + ' ' + t.slice(q) : t + ' ' + frase };
      correcciones.push('precios de las opciones agregados: ' + sinPrecio.length);
    }
  }
  // Dice que lo pasa al equipo pero no deriva → la acción es derivar (lo que dice el texto tiene que pasar de verdad).
  if (['responder', 'aclarar'].includes(redaccion.accion) && redaccion.respuesta && AVISA.test(' ' + plano(redaccion.respuesta) + ' ') && !/\bya (?:pase|pasamos|avise|avisamos|le pase|lo pase|esta con)\b/.test(plano(redaccion.respuesta)) && !(acuse && hayCasoAbierto)) {
    redaccion = { ...redaccion, accion: 'derivar', resumen_interno: redaccion.resumen_interno || resumenInterno(ficha, interpretacion.intencion) }; correcciones.push('dice que lo pasa: derivado');
  }
  // Cliente que vuelve con una promesa de la tienda pendiente y sin caso abierto: el vendedor se entera una vez.
  const promesaPendiente = (ficha.compromisos || []).some((c) => c.clase === 'promesa_vendedor' && !['retiro', 'intencion_compra', 'llegada_mercancia'].includes(c.tipo));
  if (interpretacion.intencion === 'saludo' && redaccion.accion === 'responder' && promesaPendiente && !hayCasoAbierto) {
    redaccion = { ...redaccion, accion: 'derivar', resumen_interno: redaccion.resumen_interno || resumenInterno(ficha, 'saludo') }; correcciones.push('saludo con promesa pendiente: derivado');
  }

  // 3.2.5: lo que quedó al final (texto del agente o corregido) tiene que pasar la revisión de envío. Si no: contexto → persona con
  // resumen y un texto que sí nombra lo pedido; si tampoco pasa, sin texto (la persona se entera igual). Nunca un bucle.
  {
    const vacia = entrada.opciones?.revisionEnvio && ['responder', 'aclarar', 'cotizar', 'cotizar_parcial'].includes(redaccion.accion) && !String(redaccion.respuesta || '').trim();
    const rv = vacia ? { ok: false, tipo: 'respuesta_vacia', motivo: 'el agente no escribió la respuesta' } : revisar(redaccion);
    if (vacia || (!rv.ok && EXPLICA[rv.tipo])) {
      recuperacion.bloqueo = recuperacion.bloqueo || rv.tipo;
      const alt = probar(contextual());
      if (alt) { redaccion = alt; recuperacion.salida = 'contextual'; }
      else {
        const pedidas = solicitudesDe(motor, ahora).map((s) => [s.pieza.toLowerCase(), s.moto].filter(Boolean).join(' para '));
        const d = { accion: 'derivar', respuesta: pedidas.length ? `Le paso a un compañero lo que me pediste (${lista(pedidas)}) para que te responda por aquí.` : null, afirmaciones: [],
          resumen_interno: redaccion.resumen_interno || resumenInterno(ficha, 'respuesta bloqueada antes de enviar: ' + rv.motivo) };
        redaccion = probar(d) || { ...d, respuesta: null }; recuperacion.salida = 'intervencion_humana';
      }
      sup = { ...sup, autorizada: true, texto_sustituido: true };
      correcciones.push('bloqueo recuperado (' + rv.tipo + '): ' + recuperacion.salida);
    }
    if (recuperacion.bloqueo && !recuperacion.salida) recuperacion.salida = redaccion.texto_neutro ? 'texto_neutro_y_persona' : correcciones.length ? 'corregida' : redaccion.accion === 'omitir' ? 'silencio' : 'corregida';
  }

  // El vendedor tiene que saber que la promesa ya venció, aunque el agente no lo haya escrito.
  const vencidos = (ficha.compromisos || []).filter((c) => c.estado === 'vencido' || c.requiere_revision);
  if (redaccion.accion === 'derivar' && vencidos.length && !/vencid/i.test(redaccion.resumen_interno || '')) {
    redaccion = { ...redaccion, resumen_interno: [redaccion.resumen_interno, 'Compromiso vencido: ' + vencidos.map((c) => `${c.descripcion} (${c.fecha_texto || c.fecha_prevista || 'sin fecha'})`).join('; ') + '.'].filter(Boolean).join(' ') };
  }

  // ── 13. Validación final del contexto ────────────────────────────────────
  if (typeof entrada.hayMensajeNuevo === 'function' && await entrada.hayMensajeNuevo()) {
    return cerrar('omitir', null, { llego_otro: true, motivo: 'llegó un mensaje nuevo del cliente antes de autorizar: se atiende con ese', descartada: redaccion.respuesta, ficha, herramientas: ej.usadas });
  }

  // El motor queda al día aunque esta vez no se usara (moto y piezas recordadas, sin buscar).
  if (!usoMotor) {
    motor = aplicarMensajeCliente(motor, consolidado, { meta, diccionario }, ahora);
    motor.ultimo_cliente = { texto: plano(normalizar(consolidado, diccionario).texto), en: ahora };
    if (redaccion.respuesta) motor.ultima_respuesta = { en: ahora, texto: redaccion.respuesta };
  }
  estado.motor = motor;
  estado.atendidos = [...(estado.atendidos || []), ...pendientes.map((p) => p.id), ...sinAtender.map((p) => p.id)].slice(-60);
  estado.ultima_intencion = interpretacion.intencion;
  // 3.2.3: la novedad comercial se agrega a la intervención de producto que ya está abierta aunque la respuesta sea «responder»
  // (no abre otra; deja un aviso de actualización con los candidatos por revisar).
  const conNovedad = novedad && redaccion.accion !== 'omitir' && (estado.intervenciones || []).some(abierta);
  const dec = decidirIntervencion({ ...baseInt, accion: conNovedad ? 'derivar' : redaccion.accion, intencion: novedad ? 'producto' : interpretacion.intencion, resumen: redaccion.resumen_interno, novedad });
  estado.intervenciones = dec.casos;

  // Consumo (medido si el proveedor es real; estimado si es simulado).
  const llamadas = (proveedor.llamadas || 0) - llamadasAntes;
  // Real: lo que reporta la API. Simulado: estimación con el tamaño real de la ficha y de las evidencias.
  const real = proveedor.modelo !== 'simulado';
  const est = tokensTurno({ fichaTok: tokensDe({ ...ficha, fragmentos: undefined }) + tokensDe(ficha.fragmentos || []), evidenciasTok: tokensDe(ej.evidencias.map((e) => e.datos)),
    respuestaTok: Math.ceil(String(redaccion.respuesta || '').length / 4), regeneraciones: intentos > 0 ? Math.min(intentos, pres.regeneraciones) : 0 });
  const tok = real ? { entrada: proveedor.tokens.entrada - (estado.presupuesto.tokens_entrada || 0), entrada_cache: proveedor.tokens.entrada_cache || 0, salida: proveedor.tokens.salida - (estado.presupuesto.tokens_salida || 0) } : est;
  const usd = costoUSD(tok);
  estado.presupuesto.llamadas_modelo += real ? llamadas : est.llamadas;
  estado.presupuesto.tokens_entrada += tok.entrada; estado.presupuesto.tokens_salida += tok.salida;
  estado.presupuesto.usd = Math.round((estado.presupuesto.usd + usd) * 1e6) / 1e6;
  const motorEv = ej.evidencias.filter((e) => e.herramienta === 'motor_comercial').at(-1);
  const consultas = ej.evidencias.filter((e) => DE_INVENTARIO.has(e.herramienta)).reduce((s, e) => s + (e.datos?.consultas ?? 1), 0);
  // 3.2.1: «responder» que solo pregunta lo que falta para buscar la pieza es ACLARAR (examen100 05, EX-0129).
  if (redaccion.accion === 'responder' && (interpretacion.intencion === 'producto' || ['identificacion_moto', 'identificacion_pieza'].includes(analisis.intencion.intencion)) && redaccion.respuesta && /\?\s*$/.test(redaccion.respuesta) && !/RD\$/.test(redaccion.respuesta)) { redaccion = { ...redaccion, accion: 'aclarar' }; correcciones.push('pregunta: aclarar'); }
  const accion = redaccion.accion;
  return cerrar(accion, accion === 'omitir' ? null : redaccion.respuesta, {
    motivo: redaccion.resumen_interno || null, intencion_luna: interpretacion.intencion,
    intencion: { intencion: analisis.intencion.intencion }, interpretacion: { productos: analisis.pedido.items.map((i) => ({ nombre: i.nombre })), moto_cambio: !!ctx.motor.ultimo?.interpretacion?.moto_cambio || false },
    herramientas: ej.usadas, herramientas_quitadas: politica.quitadas, herramientas_agregadas: politica.agregadas,
    evidencias: ej.evidencias.map((e) => ({ id: e.id, herramienta: e.herramienta, estado: e.estado, ms: e.ms, ...(e.herramienta === 'consultar_estado_despacho' ? { registro: e.datos?.despacho?.estado || e.datos?.estado || null } : {}) })),
    // Luna 3.1: búsquedas del motor (sin precios) y conocimiento aprobado que se usó, para aprender y medir.
    busquedas: usoMotor ? (ctx.motor.ultimo?.busquedas || []).map((b) => ({ item_id: b.item_id, nombre: b.nombre, estado: b.estado, conocimiento: b.conocimiento || [],
      opciones: (b.opciones || []).map((o) => ({ codigo: o.codigo, descripcion: o.descripcion })), descartados: (b.descartados || []).slice(0, 6).map((d) => ({ codigo: d.codigo, descripcion: d.descripcion, motivo: d.motivo })),
      niveles: (b.niveles || []).map((n) => ({ nivel: n.nivel, filtros: n.filtros ? { descripcion: n.filtros.descripcion || null, marca: n.filtros.marca || null, modelo: n.filtros.modelo || null } : null, resultados: n.resultados ?? null, ...(n.error ? { error: true } : {}), ...(n.cache ? { cache: true } : {}) })) })) : null,
    conocimiento_diccionario: usoMotor ? [...new Set((Array.isArray(ctx.motor.ultimo?.normalizacion) ? ctx.motor.ultimo.normalizacion : []).filter((x) => x.aplicado && x.conocimiento_id).map((x) => x.conocimiento_id))] : [],
    // 3.2.2: búsqueda por marca antes de preguntar el modelo (consultas, candidatos, descartados y resultado) para auditar.
    exploracion: usoMotor ? ctx.motor.ultimo?.exploracion || null : null,
    // 3.2.5: traza por solicitud (evidencia estructurada; sin razonamiento del modelo).
    solicitudes: solicitudesDe(motor, ahora), por_moto: usoMotor ? ctx.motor.ultimo?.por_moto || null : null, compromisos_usados: usoMotor ? ctx.motor.ultimo?.compromisos_usados || [] : [],
    foto_actual: fotoActual, falta_modelo: faltaModelo(), recuperacion: recuperacion.bloqueo ? recuperacion : null,
    alternativas: mu?.alternativas || null, preferencia: ctx.motor.estado?.preferencias?.alternativa || null,
    // 3.2.3-A: preferencia por dimensión vigente (para la intervención y la auditoría) y omisión con motivo verificable.
    preferencia_detalle: ctx.motor.estado?.preferencias ? { alternativa: ctx.motor.estado.preferencias.alternativa, original: ctx.motor.estado.preferencias.original ?? null, equivalente: ctx.motor.estado.preferencias.equivalente ?? null,
      adaptacion: ctx.motor.estado.preferencias.adaptacion ?? null, restricciones: ctx.motor.estado.preferencias.restricciones || [], condicion: ctx.motor.estado.preferencias.condicion || null, cambio: !!mu?.preferencia?.cambio } : null,
    ...(redaccion.accion === 'omitir' ? { motivo_omision: afirmacionSuelta ? 'confirmacion_sin_pregunta_pendiente' : (mu?.motivo_omision || null) } : {}),
    ...(contradiccion ? { contradiccion_visual: contradiccion } : {}),
    cotizacion: usoMotor ? ctx.motor.ultimo?.cotizacion || null : null, supervisor_motor: usoMotor ? ctx.motor.ultimo?.supervisor || null : null,
    supervisor: { autorizada: sup.autorizada, propuesta_autorizada: sup.autorizada && !sup.texto_sustituido, texto_sustituido: !!sup.texto_sustituido, bloqueos: sup.bloqueos, comprobaciones: sup.comprobaciones, regeneraciones: intentos, verificadas: sup.comprobaciones.filter((c) => c.ok).map((c) => c.nombre), rechazadas: sup.bloqueos.map((b) => b.motivo) }, borradores,
    correcciones_orquestador: correcciones, intervencion: dec.intervencion, aviso: dec.aviso, texto_neutro: !!redaccion.texto_neutro,
    decision_final: redaccion.texto_neutro ? 'BLOQUEAR' : !sup.autorizada ? 'BLOQUEAR' : ({ responder: 'RESPONDER', cotizar: 'COTIZAR', cotizar_parcial: 'COTIZAR', aclarar: 'PREGUNTAR', derivar: 'DERIVAR', omitir: 'OMITIR' })[accion] || 'DERIVAR',
    resumen_interno: redaccion.resumen_interno ? sinDatosPersonales(redaccion.resumen_interno) : null, afirmaciones: redaccion.afirmaciones || [],
    compromisos: memoria ? memoria.abiertos().map((c) => ({ id: c.id, tipo: c.tipo, clase: c.clase, estado: c.estado, fecha_prevista: c.fecha_prevista, hora_prevista: c.hora_prevista, requiere_revision: c.requiere_revision, ...(c.pieza ? { pieza: c.pieza } : {}), ...(c.fecha_compromiso ? { en: c.fecha_compromiso, responsable: c.responsable_tipo, evidencia: c.fuente_mensaje_id } : {}) })) : null,
    ficha, consultas, llamadas_modelo: real ? llamadas : est.llamadas,
    tokens: { entrada: tok.entrada, salida: tok.salida }, costo: Math.round(usd * 1e7) / 1e7,
    motor_decision: motorEv?.datos?.decision || null,
    motor_motivo: motorEv?.datos?.motivo ? String(motorEv.datos.motivo).slice(0, 160) : null,
  });
}
