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
  // 3.1.2: Stryker 125 (negaciones/agotados), compatibilidades sintéticas en memoria y 20 consultas inéditas (A/B).
  stryker312: ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15'],
  compat312: ['K01', 'K02', 'K03', 'K04', 'K05', 'K06', 'K07', 'K08', 'K09', 'K10'],
  generalizacion312: ['A-N01', 'B-N01', 'A-N02', 'B-N02', 'A-N03', 'B-N03', 'A-N04', 'B-N04', 'A-N05', 'B-N05', 'A-N06', 'B-N06', 'A-N07', 'B-N07', 'A-N08', 'B-N08', 'A-N09', 'B-N09', 'A-N10', 'B-N10', 'A-N11', 'B-N11', 'A-N12', 'B-N12', 'A-N13', 'B-N13', 'A-N14', 'B-N14', 'A-N15', 'B-N15', 'A-N16', 'B-N16', 'A-N17', 'B-N17', 'A-N18', 'B-N18', 'A-N19', 'B-N19', 'A-N20', 'B-N20'],
  // 3.2: Examen D (50 inéditas A/B), casos32 (10 variantes Stryker + Pruss), Examen C con conocimiento simulado, Examen F visual.
  ineditas32: ['A-D01', 'B-D01', 'A-D02', 'B-D02', 'A-D03', 'B-D03', 'A-D04', 'B-D04', 'A-D05', 'B-D05', 'A-D06', 'B-D06', 'A-D07', 'B-D07', 'A-D08', 'B-D08', 'A-D09', 'B-D09', 'A-D10', 'B-D10', 'A-D11', 'B-D11', 'A-D12', 'B-D12', 'A-D13', 'B-D13', 'A-D14', 'B-D14', 'A-D15', 'B-D15', 'A-D16', 'B-D16', 'A-D17', 'B-D17', 'A-D18', 'B-D18', 'A-D19', 'B-D19', 'A-D20', 'B-D20', 'A-D21', 'B-D21', 'A-D22', 'B-D22', 'A-D23', 'B-D23', 'A-D24', 'B-D24', 'A-D25', 'B-D25', 'A-D26', 'B-D26', 'A-D27', 'B-D27', 'A-D28', 'B-D28', 'A-D29', 'B-D29', 'A-D30', 'B-D30', 'A-D31', 'B-D31', 'A-D32', 'B-D32', 'A-D33', 'B-D33', 'A-D34', 'B-D34', 'A-D35', 'B-D35', 'A-D36', 'B-D36', 'A-D37', 'B-D37', 'A-D38', 'B-D38', 'A-D39', 'B-D39', 'A-D40', 'B-D40', 'A-D41', 'B-D41', 'A-D42', 'B-D42', 'A-D43', 'B-D43', 'A-D44', 'B-D44', 'A-D45', 'B-D45', 'A-D46', 'B-D46', 'A-D47', 'B-D47', 'A-D48', 'B-D48', 'A-D49', 'B-D49', 'A-D50', 'B-D50'],
  // + las unidades privadas de 3.2.1 a 3.2.5.
  casos32: ['V01', 'V02', 'V03', 'V04', 'V05', 'V06', 'V07', 'V08', 'V09', 'V10', 'P01', 'P02', 'P03', 'H324', 'T01', 'T02', 'T03', 'T04', 'T05', 'T08', 'T09', 'T10', 'T12', 'A01', 'A02', 'A03', 'A04', 'H01', 'H01-A', 'H325', 'MR01', 'MR02', 'MR03', 'MR04', 'MR05', 'MR06', 'MR07', 'MR08', 'MR09', 'AM01', 'BM01', 'AM02', 'BM02', 'AM03', 'BM03', 'AM04', 'BM04', 'AM05', 'BM05', 'AM06', 'BM06', 'AM07', 'BM07', 'AM08', 'BM08', 'AM09', 'BM09', 'AM10', 'BM10', 'AM11', 'BM11', 'AM12', 'BM12', 'AM13', 'BM13', 'AM14', 'BM14', 'AM15', 'BM15', 'TK01', 'TK02', 'TK03', 'TK04', 'TK05', 'TK06', 'TK07'],
  conocimiento100: cien,
  visual32: ['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08', 'F09', 'F10', 'F11', 'F12', 'F13', 'F14', 'F15', 'F16', 'F17', 'F18', 'F19', 'F20', 'F21', 'F22', 'F23', 'F24', 'F25', 'F26', 'F27', 'F28', 'F29', 'F30', 'F31', 'F32'],
}
