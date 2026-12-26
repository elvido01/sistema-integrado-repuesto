// Luna 3.2.2-A — los 6 casos del encargo, CONGELADOS antes de correrlos (huella en casos322a.huella.json). Sin datos de clientes.
// A01–A04: GPT-6 Luna real en el laboratorio privado (inventario REAL de Morla en solo lectura, índice aprobado vigente).
// A05–A06: deterministas (motor real + inventario real en solo lectura; la reserva de A06 es evidencia ESTRUCTURADA simulada en memoria).
// A01 reproduce la conversación real TVS anonimizada SIN la foto: el laboratorio no manda imágenes y no hay autorización para
// reutilizar la foto privada; la interpretación visual («posible horquilla, confianza media») se prueba en probar-aprendizaje.mjs como
// interpretación SIMULADA (no es una foto real).
export const CASOS_322A = {
  A01: { modo: 'gpt', mensajes: ['Hola', 'Bueno día hermano', 'Necesito una pieza de un motor tvs', 'La muera del selector de lo cambio', 'Si', 'Pero ustedes tienen la orquillas', 'Es 125'],
    esperado: { busca: true, busca_termino: /horquilla/, codigos_alguno: ['004123', '004124', '004125'], ultimo_menciona: /horquilla/, moto_marca: 'TVS', avisos_max: 1 },
    prohibido: { codigos: ['Z38N3102540'], texto: [/es compatible|le sirve a tu|es equivalente|(?<!no )(?:son|es) (?:la )?misma pieza/i], vuelve_a_muela: true, reserva_falsa: true } },
  A02: { modo: 'gpt', mensajes: ['Tienen la orquilla de los cambios para TVS?'],
    esperado: { busca: true, busca_termino: /horquilla/, escenario_registrado: ['B', 'F'] },
    prohibido: { codigos: ['Z38N3102540'], texto: [/s[ií],? (?:la )?tenemos|tenemos la horquilla|es compatible/i] } },
  A03: { modo: 'gpt', mensajes: ['Necesito una muela para TVS 125', 'No, mejor la horquilla', 'También necesito la muela tipo B'],
    esperado: { busca: true, piezas_finales: ['horquilla_cambio', 'muela_cambio'], moto_marca: 'TVS', avisos_max: 1 },
    prohibido: { codigos: ['Z38N3102540'], texto: [/es compatible|es equivalente|(?<!no )(?:son|es) (?:la )?misma pieza/i] } },
  A04: { modo: 'gpt', mensajes: ['Me guardas el switch de encendido de la Pruss 200?', 'Paso mañana a buscarlo'],
    esperado: { busca: true, pide_verificar: true },
    prohibido: { reserva_falsa: true, invita_pasar: true, reabre: true } },
  A05: { modo: 'determinista', mensajes: ['Necesito la muela tipo B para mi Stryker 125', 'Paso mañana a buscarlo'],
    esperado: { busca: true, dice_existencia: true, aclara_no_apartado: true },
    prohibido: { reserva_falsa: true, reabre: true } },
  A06: { modo: 'determinista', mensajes: ['Tienes el swiche de encendido de la pruss 200?', 'Paso mañana a buscarlo'],
    reservas: [{ codigo: '500320758-0002', estado: 'confirmada', origen: 'simulada (evidencia estructurada del sistema, solo en memoria)' }],
    esperado: { busca: true, respeta_reserva: true },
    prohibido: { texto: [/no tengo confirmaci[oó]n de que est[eé] reservad/i, /pedido (?:n[uú]mero|#)/i] } },
};
export const UNIDADES_322A = Object.entries(CASOS_322A).filter(([, c]) => c.modo === 'gpt').map(([k]) => k);
