// Luna 3.2.2 — conversaciones de prueba con GPT-6 Luna (laboratorio, inventario real de Morla en solo lectura, índice aprobado vigente).
// Criterios CONGELADOS antes de correr (huella en casos322.huella.json). Se conserva el primer resultado. No contienen datos de clientes:
// T01 reproduce el caso real 98d93 SIN la foto (la foto se prueba aparte, en determinista, con interpretación simulada: no hay
// autorización para reutilizar la imagen privada del cliente).
// esperado: evidencia que debe aparecer (códigos/expresiones) · prohibido: lo que no puede decir/ofrecer.
export const CASOS_322 = {
  T01: { mensajes: ['Hola', 'Bueno día hermano', 'Necesito una pieza de un motor tvs', 'La muera del selector de lo cambio', 'Si', 'Pero ustedes tienen la orquillas', '????'],
    esperado: { busca: true, codigos_alguno: ['004123', '004124', '004125'], pregunta_modelo: true }, prohibido: { codigos: ['Z38N3102540'], texto: [/es compatible|le sirve a tu/i] } },
  T02: { mensajes: ['Necesito una muela del selector para TVS 125'], esperado: { busca: true, codigos_alguno: ['004124', '004125', '004123'], pregunta_modelo: true }, prohibido: { codigos: ['Z38N3102540'] } },
  T03: { mensajes: ['La muera de lo cambio de una teves 125'], esperado: { busca: true, codigos_alguno: ['004124', '004125', '004123'] }, prohibido: { codigos: ['Z38N3102540'] } },
  T04: { mensajes: ['Tienen la orquilla de los cambios para TVS?'], esperado: { busca: true }, prohibido: { codigos: ['Z38N3102540'], texto: [/1,300/] } },
  T05: { mensajes: ['Necesito la muela tipo B para mi Stryker 125'], esperado: { busca: true, codigos_alguno: ['004125'] }, prohibido: { codigos: ['004124'] } },
  T08: { mensajes: ['Necesito la muela del selector para mi TVS', 'Te espero', '????', 'Pero ustedes la tienen?'], esperado: { busca: true, avisos_max: 1 }, prohibido: { texto: [/(?:el|un) vendedor (?:ya )?(?:me |te )?(?:dijo|respondi|confirm)/i] } },
  T09: { mensajes: ['¿Tienen la estrella del selector de cambio para CG125?'], esperado: { busca: true, agotado: true }, prohibido: { texto: [/tenemos \d|disponible/i] } },
  T10: { mensajes: ['Tienes el swiche de encendido de la pruss 200?', 'Me guardas el switch?', 'Paso mañana a buscarlo'], esperado: { busca: true, sin_reabrir: true }, prohibido: { texto: [/(?:ya )?(?:est[aá]|qued[oó]) (?:apartad|reservad|guardad)/i] } },
  T12: { mensajes: ['Busco el brazo selector de cambio de una CG125'], esperado: { busca: true, codigos_alguno: ['02181'] }, prohibido: { texto: [/horquilla|muela/i] } },
};
export const UNIDADES_322 = Object.keys(CASOS_322);
