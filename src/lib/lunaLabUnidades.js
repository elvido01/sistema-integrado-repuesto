// Unidades de cada examen del laboratorio de Luna (2.9.2.3-C y D). El servidor solo acepta estas claves;
// tests/luna2923c.test.js comprueba que coinciden con las de la función.
const cien = Array.from({ length: 100 }, (_, i) => String(i + 1).padStart(2, '0'))
export const UNIDADES_LAB = {
  verificacion: ['acceso'],
  piloto: ['01', '51', '11', '07', '76'],
  examen100: cien,
  envio830: ['antes_830', 'exacto_830', 'despues_830', 'diez_sin_confirmar', 'despacho_confirmado', 'con_guia', 'retraso_confirmado', 'vendedor_atendiendo', 'cliente_molesto', 'pedido_cancelado', 'dos_pedidos'],
  morla: ['loncin', 'platina', 'dos_espejos', 'dos_derechos', 'cinco_piezas', 'alternativas', 'sin_compatibilidad', 'mica', 'careta_sin_foco', 'pedal', 'desconocido', 'similares', 'stryker'],
  memoria: ['a', 'b', 'm1', 'm2', 'm3', 'c3a', 'c3b', 'c3', 'c4a', 'c4b', 'c4', 'd1', 'd2', 'c6a', 'c6', 'c7', 't2', 'c8', 'c9', 'c10a', 'c10', 'r12', 'r12b', 'r13a', 'r13', 'r14a', 'r14', 'r14ba', 'r14b', 'l1a', 'l1', 'l2', 'l3a', 'l3b', 'l3', 'l4', 'l5a', 'l5', 'l6', 'r15a', 'r15', 'r16a', 'r16', 'r17a', 'r17', 'r18a', 'r18', 'r19z', 'r19a', 'r19b', 'r20', 'g1', 'g2'],
  // 2.9.2.3-D: 20 conversaciones inéditas y 22 variantes (caso 96, envío 8:30, avisos).
  examen20: Array.from({ length: 20 }, (_, i) => 'N' + String(i + 1).padStart(2, '0')),
  variantes: Array.from({ length: 22 }, (_, i) => 'V' + String(i + 1).padStart(2, '0')),
  // 3.1.1: conocimiento aprobado con GPT-6 Luna real (A = sin conocimiento, B = con conocimiento de prueba).
  aprendizaje54: ['A-S1', 'B-S1', 'A-S2', 'B-S2', 'A-S3', 'B-S3', 'A-S4', 'B-S4', 'A-S5', 'B-S5', 'A-S6', 'B-S6', 'A-S7', 'B-S7', 'A-S8', 'B-S8', 'A-S9', 'B-S9', 'A-S10', 'B-S10', 'A-Y1', 'B-Y1', 'A-Y2', 'B-Y2', 'A-Y3', 'B-Y3', 'A-Y4', 'B-Y4', 'A-Y5', 'B-Y5', 'A-Y6', 'B-Y6', 'A-Y7', 'B-Y7', 'A-Y8', 'B-Y8', 'A-Y9', 'B-Y9', 'A-Y10', 'B-Y10', 'A-Y11', 'B-Y11', 'A-Y12', 'B-Y12', 'A-Y13', 'B-Y13', 'A-M1', 'B-M1', 'A-M2', 'B-M2', 'A-M3', 'B-M3', 'A-N1', 'B-N1', 'A-N2', 'B-N2', 'A-N3', 'B-N3', 'A-N4', 'B-N4', 'A-N5', 'B-N5', 'A-N6', 'B-N6', 'A-P1', 'B-P1', 'A-P2', 'B-P2', 'A-I1', 'B-I1', 'A-I2', 'B-I2', 'A-C1', 'B-C1', 'A-C2', 'B-C2', 'A-C3', 'B-C3', 'A-R1', 'B-R1', 'A-R2', 'B-R2', 'A-R3', 'B-R3', 'A-R4', 'B-R4', 'A-R5', 'B-R5', 'A-R6', 'B-R6', 'A-R7', 'B-R7', 'A-R8', 'B-R8', 'A-R9', 'B-R9', 'A-R10', 'B-R10', 'A-R11', 'B-R11', 'A-R12', 'B-R12', 'P-V1', 'P-V2', 'P-V3'],
  generalizacion20: ['A-G1', 'B-G1', 'A-G2', 'B-G2', 'A-G3', 'B-G3', 'A-G4', 'B-G4', 'A-G5', 'B-G5', 'A-G6', 'B-G6', 'A-G7', 'B-G7', 'A-G8', 'B-G8', 'A-G9', 'B-G9', 'A-G10', 'B-G10', 'A-G11', 'B-G11', 'A-G12', 'B-G12', 'A-G13', 'B-G13', 'A-G14', 'B-G14', 'A-G15', 'B-G15', 'A-G16', 'B-G16', 'A-G17', 'B-G17', 'A-G18', 'B-G18', 'A-G19', 'B-G19', 'A-G20', 'B-G20'],
  stryker311: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5'],
  integral311: ['pendiente-1', 'pendiente-2', 'aprobada-1', 'aprobada-2', 'corregida-1', 'corregida-2', 'desactivada-1', 'desactivada-2'],
}
