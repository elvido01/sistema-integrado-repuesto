// Luna 2.9.2.2 — costos de GPT-6 Luna como agente principal (ESTIMACIONES, salvo que se diga «medido»).
//
// Tarifa registrada (docs/CRM_LUNA_ETAPA_3_0_COSTOS.md, consultada el 18/12/2026 en la página
// oficial): gpt-6-luna US$0.10 entrada · US$0.01 entrada en caché · US$0.50 salida, por millón.
// Medición real disponible (lote 2.6.3, 200 casos, docs/evidencias/luna2912/examen-200.json):
// 7,572 tokens de entrada (95.3 % en caché) y 96 de salida por caso, 3.16 llamadas por caso.

export const TARIFA = { modelo: 'gpt-6-luna', entrada: 0.10, entrada_cache: 0.01, salida: 0.50, fuente: 'docs/CRM_LUNA_ETAPA_3_0_COSTOS.md (18/12/2026)' };
export const MEDIDO_2_6_3 = { entrada_por_caso: 7572, salida_por_caso: 96, fraccion_cache: 1443310 / 1514437, llamadas_por_caso: 632 / 200 };
export const TOKENS_SISTEMA = 650; // prompt permanente + restricciones (≈2,600 caracteres)

/** US$ de una cantidad de tokens. */
export function costoUSD({ entrada = 0, entrada_cache = 0, salida = 0 }, tarifa = TARIFA) {
  return ((entrada - entrada_cache) * tarifa.entrada + entrada_cache * tarifa.entrada_cache + salida * tarifa.salida) / 1e6;
}

/** Tokens estimados de un turno con 2 llamadas (interpretar + redactar) y r regeneraciones. */
export function tokensTurno({ fichaTok, evidenciasTok, respuestaTok, regeneraciones = 0, cache = 0 }) {
  const llamadas = 2 + regeneraciones;
  const entrada = (TOKENS_SISTEMA + fichaTok) * llamadas + evidenciasTok * (1 + regeneraciones);
  const salida = 90 + (respuestaTok + 60) * (1 + regeneraciones);
  return { llamadas, entrada, entrada_cache: Math.round(entrada * cache), salida };
}

/**
 * Proyección diaria/mensual por volumen. turnosPorConversacion y tokens por turno salen del
 * examen (simulado) o de la medición; `cache` es la fracción de entrada en caché esperada.
 */
export function proyectar({ conversacionesDia, turnosPorConversacion, entradaTurno, salidaTurno, cache = 0.5, visionPorConversacion = 0.2, usdVision = 0.00026 }) {
  const tok = { entrada: conversacionesDia * turnosPorConversacion * entradaTurno, salida: conversacionesDia * turnosPorConversacion * salidaTurno };
  const texto = costoUSD({ entrada: tok.entrada, entrada_cache: Math.round(tok.entrada * cache), salida: tok.salida });
  const vision = conversacionesDia * visionPorConversacion * usdVision;
  return { conversacionesDia, usd_dia: +(texto + vision).toFixed(4), usd_mes: +((texto + vision) * 30).toFixed(2), texto_usd_dia: +texto.toFixed(4), vision_usd_dia: +vision.toFixed(4), tokens_dia: tok };
}
