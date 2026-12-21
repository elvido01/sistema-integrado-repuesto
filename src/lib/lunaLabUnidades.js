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
}
