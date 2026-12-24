// Luna 3.2 §6 — NOMBRES de los estados de compatibilidad del encargo, sobre los estados que ya calcula el motor
// (luna31/conocimiento.mjs → evaluarCompat). No cambia ninguna decisión: traduce, para el Centro, la auditoría y Codex.
// Separación obligatoria: ENCONTRAR un producto (candidato) ≠ GARANTIZAR que le sirve (confirmado).
export const ESTADOS_32 = ['COMPATIBLE_CONFIRMADO', 'INCOMPATIBLE_CONFIRMADO', 'COMPATIBLE_CON_CONDICIONES', 'CANDIDATO_POR_VERIFICAR', 'REQUIERE_MODELO',
  'REQUIERE_VERSION', 'REQUIERE_ANIO', 'REQUIERE_MEDIDA', 'CONFLICTO_DE_CONOCIMIENTO', 'SIN_EVIDENCIA'];
// Estados del motor que el encargo no nombra pero que son «equivalentes» más específicos (se conservan).
export const ESTADOS_EXTRA = ['REQUIERE_MARCA', 'REQUIERE_LADO', 'REQUIERE_POSICION', 'REQUIERE_TIPO_FRENO', 'REQUIERE_CILINDRADA', 'REQUIERE_CONFIRMACION_HUMANA'];
const MAPA = { NO_COMPATIBLE: 'INCOMPATIBLE_CONFIRMADO', COMPATIBLE_CONDICIONAL: 'COMPATIBLE_CON_CONDICIONES', CONFLICTO: 'CONFLICTO_DE_CONOCIMIENTO', FUERA_DE_RANGO: 'SIN_EVIDENCIA' };

/**
 * estado32(estadoMotor, { candidato }) → nombre del encargo.
 * null (ningún conocimiento aplica) + producto encontrado por descripción/lista de modelos = CANDIDATO_POR_VERIFICAR;
 * null sin producto = SIN_EVIDENCIA. FUERA_DE_RANGO = SIN_EVIDENCIA (fuera de lo aprobado) con el detalle aparte.
 */
export function estado32(e, { candidato = false } = {}) {
  if (e == null) return candidato ? 'CANDIDATO_POR_VERIFICAR' : 'SIN_EVIDENCIA';
  return MAPA[e] || e;
}
/** ¿Este estado permite decirle al cliente que la pieza le sirve? Solo uno. */
export const permiteConfirmar = (e) => estado32(e) === 'COMPATIBLE_CONFIRMADO';
