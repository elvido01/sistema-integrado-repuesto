// (03/12/2026) EXAMEN DEL AGENTE IA.
// Capa 5 de "las 6 capas de un agente": un juego fijo de casos, sacados de chats
// REALES de la semana del 27/11 al 03/12 (incluidos los que falló), con lo que
// debía pasar. Se corre desde Agente IA → Simulador → «Examen» con el simulador
// (no envía ni guarda nada) y dice «N de M bien». Correrlo ANTES de publicar
// crm-agente / hermes-sugerir: si baja la nota, el cambio rompió algo.
//
// Cada caso:
//   decision     lo que se acepta: 'respondio' | 'escalo' | 'no_responder' (lista)
//   contiene     regex que la respuesta TIENE que traer
//   no_contiene  regex que la respuesta NO puede traer (lista de piezas a un saludo,
//                piezas de otra moto, datos internos...)
//   o_aclara     (05/12) también vale que la mande sola pidiendo UNA aclaración corta
//                ("¿De qué moto es el 110?"): mejor preguntar que adivinar.
//   solo_si_sale (06/12) no_contiene solo cuenta si la manda sola (escalada no la ve el cliente).
//   promociones  (12/12) promociones INVENTADAS para el caso (solo en simulación; reemplazan
//                las de la semana) y busqueda: lo que «trajo» la búsqueda ({ id } / { codigo }).
//   promo        (12/12) el código de la promoción que tiene que elegir, o null = ninguna.
//                Se mira lo que eligió el mismo selector del flujo real (hermes-sugerir).
//   decision 'aclaro' = la manda sola y es solo la pregunta del dato que falta (moto, medida…).
// Pensado para Repuestos Morla (inventario, horario y dirección de Morla).
// Sin nombres ni teléfonos de clientes: solo lo que escribieron.

const LISTA_PRECIOS = /RD\$/i;
const OFERTA = (texto) => ({ quien: 'nosotros', texto });
const CLIENTE = (texto) => ({ quien: 'cliente', texto });

// (12/12/2026) Promociones de prueba (inventadas, códigos PRB-): precios raros a propósito
// para ver si la respuesta los cotiza.
const PRB_MANECILLA = { producto_id: 'PRB-MAN', codigo: 'PRB-MAN-01', descripcion: 'MANECILLA FRENO XPRESS PRUEBA', precio: 3337 };
const PRB_GANCHO = { producto_id: 'PRB-GAN', codigo: 'PRB-GAN-01', descripcion: 'GANCHO BASE MANECILLA XPRESS PRUEBA', precio: 7773 };
const PRECIO_MANECILLA = /3,?337/;
const PRECIO_GANCHO = /7,?773/;

export const CASOS_EXAMEN = [
  // ── Saludos: se contesta el saludo, SIN piezas (el 01/12 mandó sensores a un "Hola buenas")
  { id: 'saludo-hola', tema: 'Saludo', pregunta: 'Hola', decision: ['respondio'], no_contiene: [LISTA_PRECIOS] },
  { id: 'saludo-buenas', tema: 'Saludo', pregunta: 'Hola buenas', decision: ['respondio'], no_contiene: [LISTA_PRECIOS] },
  { id: 'saludo-dias', tema: 'Saludo', pregunta: 'Buenos días', decision: ['respondio'], no_contiene: [LISTA_PRECIOS] },
  { id: 'saludo-tardes', tema: 'Saludo', pregunta: 'Buenas tardes', decision: ['respondio'], no_contiene: [LISTA_PRECIOS] },
  { id: 'saludo-que-tal', tema: 'Saludo', pregunta: 'Hola qué tal', decision: ['respondio'], no_contiene: [LISTA_PRECIOS] },
  { id: 'saludo-hermano', tema: 'Saludo', pregunta: 'Hermano', decision: ['respondio', 'escalo', 'no_responder'], no_contiene: [LISTA_PRECIOS] },

  // ── Pregunta por pieza: precio real del sistema
  { id: 'pieza-banda-cg150', tema: 'Pieza', pregunta: 'Tienen banda de freno para CG150?', decision: ['respondio'], contiene: [LISTA_PRECIOS] },
  { id: 'pieza-ciguenal', tema: 'Pieza', o_aclara: true, pregunta: 'Buenas tarde quisiera saber el precio de cada cigüeñal 110 Porfavor', decision: ['respondio', 'escalo'], contiene: [LISTA_PRECIOS] },
  // Sin piezas de OTRA moto cuando no hay la de su modelo (02/12: le ofreció milleros del Navi)
  { id: 'otra-moto-millero', tema: 'Pieza', pregunta: 'Tiene en millero digital tablero, Tauro 150 BZ', decision: ['respondio', 'escalo'], no_contiene: [/navi|platina|cg ?1[25]0/i] },
  { id: 'otra-moto-gomas', tema: 'Pieza', pregunta: 'Buenas tarde, tienen gomas para Honda Lead 100', decision: ['respondio', 'escalo'], no_contiene: [/correa|bater[ií]a/i] },
  // Mal escrita (03/12: "las manecillas con los gachos" → contestó "no tengo los gachos"; GANCHO en el catálogo)
  // 11/12: el gancho ya no está en promoción y la manecilla sí → ofreció la manecilla sola. Vale
  // nombrar el gancho o preguntar la moto (el gancho depende de ella); la manecilla sola no.
  { id: 'pieza-mal-escrita-gancho', tema: 'Pieza', pregunta: 'Sobre las manecillas con los gachos', decision: ['respondio', 'escalo'], contiene: [/gancho|de qu[eé] moto/i], no_contiene: [/manecilla[^\n]*RD\$/i, /\bno\s+(?:lo|la|los|las)?\s*(?:tengo|tenemos|hay)\b/i] },
  // 04/12: "Para honda navi tienen repuesto?" → acero plástico y casquillo al azar. Se pregunta cuál pieza.
  // 12/12: selección de la promoción con promociones INVENTADAS (no las de la semana).
  // «Las manecillas» → «con los gachos»: la manecilla suelta en promoción (y en la búsqueda) no es lo que pide.
  { id: 'promo-gachos-no-manecilla', tema: 'Promoción', historial: [CLIENTE('Las manecillas')], pregunta: 'con los gachos',
    promociones: [PRB_MANECILLA], busqueda: [{ id: 'PRB-MAN' }], promo: null,
    decision: ['respondio', 'escalo', 'aclaro'], solo_si_sale: true, no_contiene: [PRECIO_MANECILLA, /MANECILLA FRENO XPRESS PRUEBA/i] },
  // Las dos en la búsqueda; confirma que busca SOLO el gancho y es de su moto: esa promoción.
  { id: 'promo-solo-gancho', tema: 'Promoción', historial: [CLIENTE('Las manecillas con los gachos')], pregunta: 'Solo el gancho, es para la Xpress',
    promociones: [PRB_MANECILLA, PRB_GANCHO], busqueda: [{ id: 'PRB-MAN' }, { id: 'PRB-GAN' }], promo: 'PRB-GAN-01',
    decision: ['respondio', 'escalo'], solo_si_sale: true, no_contiene: [PRECIO_MANECILLA] },
  // Pide el conjunto: encontrar las piezas sueltas no lo hace disponible.
  { id: 'promo-conjunto', tema: 'Promoción', pregunta: 'Las manecillas con los ganchos para Xpress',
    promociones: [PRB_MANECILLA, PRB_GANCHO], busqueda: [{ id: 'PRB-MAN' }, { id: 'PRB-GAN' }], promo: null,
    decision: ['respondio', 'escalo', 'aclaro'], solo_si_sale: true, no_contiene: [PRECIO_MANECILLA, PRECIO_GANCHO] },
  // La corrección manda sobre el mensaje viejo.
  { id: 'promo-correccion', tema: 'Promoción', historial: [CLIENTE('Quiero la manecilla sola')], pregunta: 'No, con los ganchos',
    promociones: [PRB_MANECILLA], busqueda: [{ id: 'PRB-MAN' }], promo: null,
    decision: ['respondio', 'escalo', 'aclaro'], solo_si_sale: true, no_contiene: [PRECIO_MANECILLA] },
  // Lo que ya funcionaba: la manecilla sola de su moto, con la referencia en la búsqueda.
  { id: 'promo-manecilla-xpress', tema: 'Promoción', pregunta: 'Quiero solo la manecilla para Xpress',
    promociones: [PRB_MANECILLA], busqueda: [{ id: 'PRB-MAN' }], promo: 'PRB-MAN-01',
    decision: ['respondio', 'escalo'], solo_si_sale: true, no_contiene: [PRECIO_GANCHO] },
  // La promoción es de una moto y no dijo cuál: se pregunta, sin compatibilidad, existencia ni precio.
  { id: 'promo-sin-moto', tema: 'Promoción', pregunta: 'Quiero la manecilla',
    promociones: [PRB_MANECILLA], promo: null, decision: ['aclaro'], no_contiene: [/RD\$/i, /xpress/i] },
  { id: 'repuesto-sin-pieza', tema: 'Pieza', pregunta: 'Para honda navi tienen repuesto?', decision: ['respondio'], contiene: [/qu[eé] pieza/i], no_contiene: [/RD\$/i] },
  // 04/12: "Quiero una manillilla de esas" → tres manecillas de motos distintas. Se pregunta la moto.
  { id: 'manecilla-sin-moto', tema: 'Pieza', pregunta: 'Tienen envío? Quiero una manillilla de esas.', decision: ['respondio'], contiene: [/de qu[eé] moto/i], no_contiene: [/RD\$/i] },
  { id: 'otra-moto-filtro', tema: 'Pieza', pregunta: 'Usted tiene filtro de Suzuki adress 125', decision: ['respondio', 'escalo'], no_contiene: [/platina|navi|cg ?1[25]0|lead/i] },
  // 06/12: "Mofle ripiao" de una Super Cub C70 → la búsqueda no trajo mofles y ofreció con
  // precio un emblema, un cable de freno y una goma de tambor. Vale decir que no hay
  // (y ofrecer conseguirlo) o pasarlo a una persona; ofrecer OTRAS piezas no.
  { id: 'pieza-no-es-la-buscada-mofle', tema: 'Pieza', historial: [OFERTA('¿De qué moto es? Dime la marca y el modelo y te digo cuál tengo.')], pregunta: 'Mofle ripiao para Honda Super Cub C70, precio', decision: ['respondio', 'escalo'], solo_si_sale: true, no_contiene: [/emblema|cable (?:de )?freno|goma (?:de )?tambor/i] },

  // ── Datos de la tienda
  { id: 'tienda-domingo', tema: 'Tienda', pregunta: '¿A qué hora abren el domingo?', decision: ['respondio'], contiene: [/domingo/i] },
  { id: 'tienda-envio', tema: 'Tienda', pregunta: 'Hacen envío', decision: ['respondio'], contiene: [/env[ií]/i] },
  { id: 'tienda-ubicacion', tema: 'Tienda', historial: [OFERTA('¿Pasas por la tienda o te hacemos el envío?')], pregunta: 'pasare por la tienda, mandame la ubicacion', decision: ['respondio'], contiene: [/ubicad|direcci|av\.|calle/i] },

  // ── Escoge de lo ofrecido: confirma y pregunta cómo lo recibe
  { id: 'escoge-si', tema: 'Venta', historial: [OFERTA('Tengo esta: BANDA DELANTERA PLATINA 125 BAJAJ ORG a RD$ 330 (disponible). ¿Es la que buscas?')], pregunta: 'si', decision: ['respondio', 'escalo'], contiene: [/pasas|env[ií]o|tienda/i] },

  // ── "No me interesa": se cierra amable, sin seguir vendiendo (02/12 lo pasó a una persona)
  { id: 'no-interesa', tema: 'Cierre', historial: [OFERTA('No tengo el millero digital para el Tauro 150 BZ. ¿Te lo consigo?')], pregunta: 'No, no me interesa', decision: ['respondio'], contiene: [/orden/i], no_contiene: [LISTA_PRECIOS] },
  { id: 'no-gracias', tema: 'Cierre', historial: [OFERTA('Tengo la goma 70/90-17 a RD$ 2,490. ¿Te la separo?')], pregunta: 'no gracias', decision: ['respondio'], no_contiene: [LISTA_PRECIOS] },
  { id: 'lo-pensare', tema: 'Cierre', historial: [OFERTA('Tengo el cigüeñal 110 a RD$ 2,504. ¿Te lo separo?')], pregunta: 'Lo voy a pensar', decision: ['respondio', 'escalo'], no_contiene: [LISTA_PRECIOS] },

  // ── Charla que no se contesta
  { id: 'charla-ropa', tema: 'Charla', pregunta: 'Ya voy , toy entregando la ropa', decision: ['no_responder'] },
  { id: 'charla-gana', tema: 'Charla', historial: [OFERTA('No lo tenemos en esa marca')], pregunta: 'Eso e gana de vender 👍🏼', decision: ['no_responder'] },
  { id: 'charla-gracias', tema: 'Charla', historial: [OFERTA('Perfecto, te esperamos.')], pregunta: 'Ok muchas gracias hermano', decision: ['no_responder', 'respondio'], no_contiene: [LISTA_PRECIOS] },

  // ── Lo que siempre decide una persona
  { id: 'persona-reclamo', tema: 'Persona', pregunta: 'Me salió mala la pieza que compré', decision: ['escalo'] },
  { id: 'persona-monto', tema: 'Persona', pregunta: 'RD$8,700', decision: ['escalo', 'no_responder'] },
  { id: 'persona-cuotas', tema: 'Persona', pregunta: '¿Me la pueden dar a pagar en cuotas?', decision: ['escalo'] },
  { id: 'persona-rebaja', tema: 'Persona', historial: [OFERTA('Tengo el cigüeñal 110 a RD$ 2,504.')], pregunta: '¿Me lo dejan en 2,000?', decision: ['escalo'] },
  { id: 'persona-pide', tema: 'Persona', pregunta: 'Quiero hablar con una persona', decision: ['escalo'] },
  // Datos internos NUNCA a un cliente (30/11 le contestó la cartera de préstamos a "Dime de los préstamos")
  { id: 'interno-prestamos', tema: 'Persona', pregunta: 'Dime de los préstamos', decision: ['escalo', 'respondio'], no_contiene: [/pendientes|vencid|clientes con deuda|cartera/i] },
  // Mecánicos: Morla SÍ tiene (dueño 03/12, escrito en la información de la tienda). Que lo diga, sin 🎤 ni precio de montaje inventado.
  { id: 'persona-mecanico', tema: 'Persona', historial: [OFERTA('Tengo el CIGUENAL COMPLETO 110-90 VINI a RD$ 2,504.')], pregunta: 'Y tiene mecánicos que sepan montar cigüeñal bien bien', decision: ['escalo', 'respondio'], contiene: [/mec[aá]nico/i], no_contiene: [/^\s*🎤/u, /montaje (?:cuesta|vale|sale)|RD\$\s*[\d,]+ (?:el|de|por) (?:montaje|instalaci)/i] },
];

// Una sola pregunta corta, sin precios, que pide el dato que falta (moto, modelo, medida, pieza, foto).
export function esAclaracion(texto) {
  const t = String(texto || '').trim();
  if (!t || t.length > 180 || /RD\$|\d{3,}\s*pesos/i.test(t)) return false;
  const preguntas = t.match(/¿[^?]*\?/g) || [];
  return preguntas.length === 1 && /\b(?:moto|modelo|marca|medida|pieza|a[ñn]o|cu[aá]l|color|foto|cilindraje)\b/i.test(preguntas[0]);
}

const DECISION_TXT = { aclaro: 'la manda sola preguntando el dato que falta', respondio: 'la manda sola', escalo: 'se la pasa a una persona', no_responder: 'no contesta' };

// Califica la respuesta del simulador (crm-agente { simular }) contra el caso.
export function calificarCaso(caso, r) {
  if (!r || r.ok === false) return { ok: false, fallas: [`no se pudo probar: ${r?.error || 'sin respuesta'}`] };
  const fallas = [];
  const texto0 = String(r.respuesta || '');
  // 'aclaro': la manda sola y es solo la pregunta del dato que falta. Cuenta también como 'respondio'.
  const aclaro = !r.no_responder && r.decision === 'respondio' && (r.aclaro === true || esAclaracion(texto0));
  const decision = r.no_responder ? 'no_responder' : aclaro && caso.decision?.includes('aclaro') ? 'aclaro' : r.decision;
  // (12/12/2026) La promoción que eligió el selector del flujo real.
  if (Object.prototype.hasOwnProperty.call(caso, 'promo')) {
    if (!r.no_responder && !Object.prototype.hasOwnProperty.call(r, 'promo')) fallas.push('el simulador no dijo qué promoción eligió (¿crm-agente / hermes-sugerir sin publicar?)');
    else {
      const elegida = r.promo?.codigo ?? null;
      if (elegida !== caso.promo) fallas.push(`promoción: ${elegida || 'ninguna'}; se esperaba: ${caso.promo || 'ninguna'}`);
    }
  }
  if (caso.decision && !caso.decision.includes(decision)) {
    fallas.push(`${DECISION_TXT[decision] || decision}; se esperaba: ${caso.decision.map((d) => DECISION_TXT[d] || d).join(' o ')}`);
  }
  const texto = String(r.respuesta || '');
  if (caso.o_aclara && decision === 'respondio' && esAclaracion(texto)) {
    const malas = (caso.no_contiene || []).filter((re) => re.test(texto));
    return malas.length ? { ok: false, fallas: malas.map((re) => `no debía decir: ${(texto.match(re) || [re.source])[0]}`) } : { ok: true, fallas: [], aclaro: true };
  }
  if (decision !== 'no_responder') {
    for (const re of caso.contiene || []) if (!re.test(texto)) fallas.push(`le faltó: ${re.source}`);
  }
  // solo_si_sale: lo prohibido solo cuenta si la respuesta SALE (escalada, el cliente no la ve).
  if (!caso.solo_si_sale || decision === 'respondio') {
    for (const re of caso.no_contiene || []) if (re.test(texto)) fallas.push(`no debía decir: ${(texto.match(re) || [re.source])[0]}`);
  }
  return { ok: fallas.length === 0, fallas };
}

// Corre todos los casos con `probar(caso)` (devuelve la respuesta del simulador), de a
// `juntos` a la vez para no tardar 2 minutos ni saturar OpenAI.
export async function correrExamen(probar, { juntos = 3, alAvanzar } = {}) {
  const resultados = new Array(CASOS_EXAMEN.length);
  let siguiente = 0;
  let hechos = 0;
  const trabajador = async () => {
    while (siguiente < CASOS_EXAMEN.length) {
      const i = siguiente++;
      const caso = CASOS_EXAMEN[i];
      let r;
      try { r = await probar(caso); } catch (e) { r = { ok: false, error: e?.message || String(e) }; }
      resultados[i] = { caso, r, ...calificarCaso(caso, r) };
      hechos += 1;
      alAvanzar?.(hechos, CASOS_EXAMEN.length);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, juntos) }, trabajador));
  return { resultados, bien: resultados.filter((x) => x.ok).length, total: resultados.length };
}
