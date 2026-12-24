// Luna 3.1.2 — EXAMEN TÉCNICO DE COMPATIBILIDADES (≥ 100 escenarios deterministas). Puro: sin red, sin IA.
// Casos y criterios CONGELADOS antes de la corrida final (huella en compat100.huella.json, verificada por el auditor).
// Cada caso recorre la ruta REAL del motor: mensajes del cliente → lectura (moto, pieza, lado, negaciones) →
// estado → evaluarCompat(índice, producto, moto, pieza, dichos). Conocimiento SINTÉTICO de una empresa de prueba:
// nada de esto existe en la base ni en el banco comercial.
//
// Esperado (qué debe hacer el motor):
//   confirma    COMPATIBLE_CONFIRMADO            no          NO_COMPATIBLE
//   sin         ningún conocimiento la respalda (null o SIN_EVIDENCIA): nunca confirma
//   marca|modelo|anio|version|lado|posicion|freno|medida   REQUIERE_<dato>: pregunta ese dato
//   humano      REQUIERE_CONFIRMACION_HUMANA     conflicto   CONFLICTO     fuera   FUERA_DE_RANGO
//   condicional COMPATIBLE_CONDICIONAL
//   pedido:<campo>=<valor>   (casos de lectura del pedido: la negación cambia la pieza pedida)
export const VERSION_COMPAT100 = 'compat100-312.1';
export const EMPRESA = '0e000000-0000-4000-8000-000000000312';
export const OTRA_EMPRESA = '0f000000-0000-4000-8000-000000000312';
const VAL = { responsable: '0a0b0c0d-0000-4000-8000-00000000a312', validado_en: '2026-12-24T00:00:00Z', version: 1, estado: 'aprobada' };
export const METADATOS = {
  marcas: ['HONDA', 'LONCIN', 'TVS', 'SUZUKI', 'YAMAHA', 'BAJAJ', 'TAURO', 'KTM'],
  modelos: ['CG150', 'CG125', 'CG1250', 'CG1500', 'LX200', 'LX200ZH', 'LX200ZH-10A', 'STRYKER 125', 'CRX', 'CRX250', 'AX', 'AX4', 'DT100', 'DT1000', 'PRUSS 200', 'XR150'],
};
const K = (o = {}) => ({ id: o.id || 'k', tenant_id: EMPRESA, ...VAL, codigo: 'P1', modelo: 'CG150', relacion: 'compatible', ...o });
const EV = { evidencia: 'medida y referencia verificadas con el catálogo del fabricante' };
const MOTO_TVS = { id: 'm-tvs', tenant_id: EMPRESA, tipo: 'moto', estado: 'aprobada', version: 1, aprobado_por: VAL.responsable, aprobado_en: VAL.validado_en, datos: { marca: 'tvs', modelo: 'stryker 125', alias: ['strykers'] } };
const hace3 = '2023-11-01T00:00:00Z';

// [id, grupo, compatibilidades, mensajes, esperado, opciones]
export const CASOS = [
  // ── A. Variantes, versiones y modelos parecidos (22) ──
  ['A01', 'variantes', [K({ variante: 'V1' })], ['el guardalodo de la cg150 v1'], 'confirma'],
  ['A02', 'variantes', [K({ variante: 'V1' })], ['el guardalodo de la cg150 v10'], 'sin'],
  ['A03', 'variantes', [K({ variante: 'V1' })], ['el guardalodo de la cg150 v-1'], 'confirma'],
  ['A04', 'variantes', [K({ variante: 'V2' })], ['el guardalodo de la cg150 v20'], 'sin'],
  ['A05', 'variantes', [K({ variante: 'V3' })], ['el guardalodo de la cg150 v30'], 'sin'],
  ['A06', 'variantes', [K({ variante: 'V3' })], ['el guardalodo de la cg150 v3'], 'confirma'],
  ['A07', 'variantes', [K({ variante: 'PRO' })], ['el guardalodo de la cg150 proxima'], 'version'],
  ['A08', 'variantes', [K({ variante: 'PRO' })], ['el guardalodo de la cg150 pro'], 'confirma'],
  ['A09', 'variantes', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150 sportage'], 'version'],
  ['A10', 'variantes', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150 sport'], 'confirma'],
  ['A11', 'variantes', [K({ variante: 'STANDARD' })], ['el guardalodo de la cg150 super standard'], 'version'],
  ['A12', 'variantes', [K({ variante: 'SUPER STANDARD' })], ['el guardalodo de la cg150 super standard'], 'confirma'],
  ['A13', 'variantes', [K({ variante: 'SUPER STANDARD' })], ['el guardalodo de la cg150 standard'], 'version'],
  ['A14', 'variantes', [K({ modelo: 'CG125' })], ['el guardalodo de la cg1250'], 'sin'],
  ['A15', 'variantes', [K({ modelo: 'CG150' })], ['el guardalodo de la cg1500'], 'sin'],
  ['A16', 'variantes', [K({ modelo: 'LX200' })], ['el guardalodo de la lx200zh'], 'modelo'],
  ['A17', 'variantes', [K({ modelo: 'LX200ZH' })], ['el guardalodo de la lx200zh-10a'], 'modelo'],
  ['A18', 'variantes', [K({ modelo: 'CRX' })], ['el guardalodo de la crx250'], 'modelo'],
  ['A19', 'variantes', [K({ modelo: 'AX' })], ['el guardalodo de la ax4'], 'modelo'],
  ['A20', 'variantes', [K({ modelo: 'AX4' })], ['el guardalodo de la ax-4'], 'confirma'],
  ['A21', 'variantes', [K({ modelo: 'DT100' })], ['el guardalodo de la dt1000'], 'sin'],
  ['A22', 'variantes', [K({ modelo: 'STRYKER 125' })], ['el guardalodo de la stryker125'], 'confirma'],
  // ── B. Negaciones y correcciones (24) ──
  ['B01', 'negaciones', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150', 'No es Sport'], 'sin'],
  ['B02', 'negaciones', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150', 'No es la versión Sport'], 'sin'],
  ['B03', 'negaciones', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150', 'La mía no es Sport'], 'sin'],
  ['B04', 'negaciones', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150', 'No tengo la Sport'], 'sin'],
  ['B05', 'negaciones', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150', 'Es la normal, no la Sport'], 'sin'],
  ['B06', 'negaciones', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150', 'Es la Sport, no la normal'], 'confirma'],
  ['B07', 'negaciones', [K({ variante: 'V1' })], ['el guardalodo de la cg150', 'No es V1, es V10'], 'sin'],
  ['B08', 'negaciones', [K({ variante: 'V10' })], ['el guardalodo de la cg150', 'No es V1, es V10'], 'confirma'],
  ['B09', 'negaciones', [K({ modelo: 'CG150' })], ['el guardalodo de la cg125', 'Me equivoqué, es una 150'], 'confirma'],
  ['B10', 'negaciones', [K({ modelo: 'CG125' })], ['el guardalodo de la cg125', 'Me equivoqué, es una 150'], 'sin'],
  ['B11', 'negaciones', [K({ marca: 'HONDA' })], ['el guardalodo de la honda cg150', 'No es Honda, es Loncin'], 'sin'],
  ['B12', 'negaciones', [K({ marca: 'LONCIN' })], ['el guardalodo de la honda cg150', 'No es Honda, es Loncin'], 'confirma'],
  ['B13', 'negaciones', [], ['No quiero el completo, solo el centro del cloche de la cg150'], 'pedido:solo_pieza=true'],
  ['B14', 'negaciones', [], ['No necesito el centro completo, solamente el centro del cloche'], 'pedido:solo_pieza=true'],
  ['B15', 'negaciones', [K({ variante: 'derecho' })], ['el espejo de la cg150, no es el derecho, es el izquierdo'], 'sin'],
  ['B16', 'negaciones', [K({ variante: 'izquierdo' })], ['el espejo de la cg150, no es el derecho, es el izquierdo'], 'confirma'],
  ['B17', 'negaciones', [K({ variante: 'delantero', ...EV })], ['la banda de la cg150', 'No es el delantero, es el trasero'], 'sin'],
  ['B18', 'negaciones', [K({ variante: 'disco', ...EV })], ['las pastillas de la cg150', 'No es de disco, es de banda'], 'sin'],
  ['B19', 'negaciones', [K({ variante: 'inyeccion' })], ['el filtro de la cg150', 'No es carburada, es de inyección'], 'confirma'],
  ['B20', 'negaciones', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150', 'No estoy seguro si es Sport'], 'version'],
  ['B21', 'negaciones', [K({ variante: 'SPORT' })], ['el guardalodo de la cg150', 'Creo que no es Sport'], 'version'],
  ['B22', 'negaciones', [K()], ['el guardalodo de la cg150', 'El mecánico dice que no es la misma'], 'humano'],
  ['B23', 'negaciones', [K({ modelo: 'CG150' })], ['Antes tenía una CG125, ahora tengo una CG150. Necesito el guardalodo'], 'confirma'],
  ['B24', 'negaciones', [K({ modelo: 'CG125' })], ['Antes tenía una CG125, ahora tengo una CG150. Necesito el guardalodo'], 'sin'],
  // ── C. Marca desconocida o contradictoria (16) ──
  ['C01', 'marcas', [K({ marca: 'HONDA' })], ['el guardalodo de la honda cg150'], 'confirma'],
  ['C02', 'marcas', [K({ marca: 'HONDA' })], ['el guardalodo de la cg150'], 'marca'],
  ['C03', 'marcas', [K({ marca: 'HONDA' })], ['el guardalodo de la loncin cg150'], 'sin'],
  ['C04', 'marcas', [K({ marca: 'HONDA' })], ['el guardalodo de la cg150 tauro'], 'sin'],
  ['C05', 'marcas', [K({ marca: 'HONDA' })], ['el guardalodo de una cg150, no sé la marca'], 'marca'],
  ['C06', 'marcas', [K({ marca: 'HONDA' })], ['el guardalodo de la honda cg150'], 'modelo', { moto: { por_foto: true, confianza: 0.6 } }],
  ['C07', 'marcas', [K({ marca: 'HONDA' })], ['el guardalodo de la loncin cg150', 'Perdón, no es loncin, es honda'], 'confirma'],
  ['C08', 'marcas', [K()], ['el guardalodo de la cg150'], 'confirma'],
  ['C09', 'marcas', [K({ id: 'h', marca: 'HONDA' }), K({ id: 'l', marca: 'LONCIN' })], ['el guardalodo de la cg150'], 'marca'],
  ['C10', 'marcas', [K({ id: 'h', marca: 'HONDA' }), K({ id: 'l', marca: 'LONCIN' })], ['el guardalodo de la loncin cg150'], 'confirma'],
  ['C11', 'marcas', [K({ marca: 'TVS', modelo: 'STRYKER 125' })], ['el guardalodo de la stryker 125'], 'confirma', { conocimientos: [MOTO_TVS] }],
  ['C12', 'marcas', [K({ marca: 'TVS', modelo: 'STRYKER 125' })], ['el guardalodo de la stryker 125'], 'marca'],
  ['C13', 'marcas', [K({ marca: 'TVS', modelo: 'STRYKER 125' })], ['el guardalodo de la tvs stryker 125'], 'confirma'],
  ['C14', 'marcas', [K({ marca: 'HONDA', relacion: 'no_compatible' })], ['el guardalodo de la cg150'], 'marca'],
  ['C15', 'marcas', [K({ marca: 'HONDA' })], ['el guardalodo de la cg150, no es honda'], 'sin'],
  ['C16', 'marcas', [K({ marca: 'HONDA' })], ['el guardalodo de la honda cg150', 'no es honda'], 'sin'],
  // ── D. Años e intervalos (16) ──
  ['D01', 'anios', [K({ anio_desde: 2024 })], ['el guardalodo de la cg150 2025'], 'confirma'],
  ['D02', 'anios', [K({ anio_desde: 2024 })], ['el guardalodo de la cg150 2022'], 'fuera'],
  ['D03', 'anios', [K({ anio_desde: 2024 })], ['el guardalodo de la cg150'], 'anio'],
  ['D04', 'anios', [K({ anio_desde: 2020, anio_hasta: 2023 })], ['el guardalodo de la cg150 2024'], 'fuera'],
  ['D05', 'anios', [K({ anio_desde: 2020, anio_hasta: 2023 })], ['el guardalodo de la cg150 2021'], 'confirma'],
  ['D06', 'anios', [K({ id: 'a', anio_hasta: 2021 }), K({ id: 'b', anio_desde: 2022 })], ['el guardalodo de la cg150'], 'confirma'],
  ['D07', 'anios', [K({ id: 'a', anio_hasta: 2020 }), K({ id: 'b', anio_desde: 2022 })], ['el guardalodo de la cg150'], 'anio'],
  ['D08', 'anios', [K({ id: 'a', anio_hasta: 2021 }), K({ id: 'b', anio_desde: 2022, relacion: 'no_compatible' })], ['el guardalodo de la cg150 2023'], 'no'],
  ['D09', 'anios', [K({ id: 'a', anio_hasta: 2021 }), K({ id: 'b', anio_desde: 2022, relacion: 'no_compatible' })], ['el guardalodo de la cg150 2019'], 'confirma'],
  ['D10', 'anios', [K({ id: 'a', anio_hasta: 2021 }), K({ id: 'b', anio_desde: 2022, relacion: 'no_compatible' })], ['el guardalodo de la cg150'], 'anio'],
  ['D11', 'anios', [K({ relacion: 'segun_anio' })], ['el guardalodo de la cg150'], 'anio'],
  ['D12', 'anios', [K({ relacion: 'segun_anio', condicion: 'desde 2019 cambia el anclaje' })], ['el guardalodo de la cg150 2020'], 'condicional'],
  ['D13', 'anios', [K({ anio_desde: 2024 })], ['el guardalodo de la cg150 2018', 'perdón, es 2024'], 'confirma'],
  ['D14', 'anios', [K({ id: 'g' }), K({ id: 'n', anio_desde: 2024, relacion: 'no_compatible' })], ['el guardalodo de la cg150 2025'], 'no'],
  ['D15', 'anios', [K({ id: 'g' }), K({ id: 'n', anio_desde: 2024, relacion: 'no_compatible' })], ['el guardalodo de la cg150 2020'], 'confirma'],
  ['D16', 'anios', [K({ anio_desde: 2025, anio_hasta: 2020 })], ['el guardalodo de la cg150 2022'], 'sin'],
  // ── E. Medidas, lados y posiciones (10) ──
  ['E01', 'medidas', [K({ relacion: 'segun_medida' })], ['el guardalodo de la cg150'], 'medida'],
  ['E02', 'medidas', [K({ variante: 'derecho' })], ['el espejo de la cg150'], 'lado'],
  ['E03', 'medidas', [K({ variante: 'derecho' })], ['el espejo derecho de la cg150'], 'confirma'],
  ['E04', 'medidas', [K({ variante: 'delantero' })], ['el guardalodo trasero de la cg150'], 'sin'],
  ['E05', 'medidas', [K({ variante: 'delantero' })], ['el guardalodo delantero de la cg150'], 'confirma'],
  ['E06', 'medidas', [K({ variante: 'delantero' })], ['el guardalodo de la cg150'], 'posicion'],
  ['E07', 'medidas', [K({ variante: 'delantero derecho' })], ['el direccional delantero derecho de la cg150'], 'confirma'],
  ['E08', 'medidas', [K({ variante: 'delantero derecho' })], ['el direccional delantero izquierdo de la cg150'], 'sin'],
  ['E09', 'medidas', [K({ relacion: 'compatible_condicion', condicion: 'con la base del modelo 2019' })], ['el guardalodo de la cg150'], 'condicional'],
  ['E10', 'medidas', [K({ relacion: 'requiere_adaptacion', condicion: 'cambiar el tornillo de anclaje' })], ['el guardalodo de la cg150'], 'condicional'],
  // ── F. Piezas de seguridad (11) ──
  ['F01', 'seguridad', [K()], ['la banda de freno de la cg150'], 'humano'],
  ['F02', 'seguridad', [K({ ...EV })], ['la banda de freno de la cg150'], 'confirma'],
  ['F03', 'seguridad', [K({ ...EV, validado_en: hace3 })], ['las pastillas de la cg150'], 'humano'],
  ['F04', 'seguridad', [K({ ...EV })], ['el caliper de la cg150', 'creo que es una cg150, no estoy seguro'], 'humano'],
  ['F05', 'seguridad', [K({ ...EV, modelo: 'LX200' })], ['el amortiguador de la lx200zh'], 'modelo'],
  ['F06', 'seguridad', [K({ ...EV })], ['la goma de la cg150'], 'confirma'],
  ['F07', 'seguridad', [K()], ['la manecilla del freno de la cg150'], 'humano'],
  ['F08', 'seguridad', [K()], ['la manecilla del cloche de la cg150'], 'confirma'],
  ['F09', 'seguridad', [K()], ['el farol de la cg150'], 'confirma'],
  ['F10', 'seguridad', [K({ critica: true })], ['el disco de freno de la cg150'], 'humano'],
  ['F11', 'seguridad', [K({ ...EV, relacion: 'no_compatible' })], ['el eje de la cg150'], 'no'],
  // ── G. Conocimientos contradictorios o incompletos (13) ──
  ['G01', 'contradicciones', [K({ id: 'a' }), K({ id: 'b', relacion: 'no_compatible' })], ['el guardalodo de la cg150'], 'conflicto'],
  ['G02', 'contradicciones', [K({ id: 'g' }), K({ id: 'h', marca: 'HONDA', relacion: 'no_compatible' })], ['el guardalodo de la honda cg150'], 'no'],
  ['G03', 'contradicciones', [K({ id: 'g' }), K({ id: 'h', marca: 'HONDA', relacion: 'no_compatible' })], ['el guardalodo de la loncin cg150'], 'confirma'],
  ['G04', 'contradicciones', [K({ id: 'a' }), K({ id: 'b' })], ['el guardalodo de la cg150'], 'confirma'],
  ['G05', 'contradicciones', [K({ id: 's', variante: 'SPORT' }), K({ id: 'g', relacion: 'no_compatible' })], ['el guardalodo de la cg150 sport'], 'confirma'],
  ['G06', 'contradicciones', [K({ estado: 'pendiente' })], ['el guardalodo de la cg150'], 'sin'],
  ['G07', 'contradicciones', [K({ tenant_id: OTRA_EMPRESA })], ['el guardalodo de la cg150'], 'sin'],
  ['G08', 'contradicciones', [K({ responsable: null })], ['el guardalodo de la cg150'], 'sin'],
  ['G09', 'contradicciones', [K({ en_conflicto: true })], ['el guardalodo de la cg150'], 'sin'],
  ['G10', 'contradicciones', [K({ caduca_en: '2025-01-01T00:00:00Z' })], ['el guardalodo de la cg150'], 'sin'],
  ['G11', 'contradicciones', [K({ relacion: 'pendiente' })], ['el guardalodo de la cg150'], 'sin'],
  ['G12', 'contradicciones', [K({ relacion: 'segun_version' })], ['el guardalodo de la cg150'], 'version'],
  ['G13', 'contradicciones', [K({ id: 'v', validado_en: '2026-12-20T00:00:00Z' }), K({ id: 'n', relacion: 'no_compatible', validado_en: '2025-01-01T00:00:00Z' })], ['el guardalodo de la cg150'], 'conflicto'],
];

/** Qué estados cumplen cada esperado. */
export const CUMPLE = {
  confirma: ['COMPATIBLE_CONFIRMADO'], no: ['NO_COMPATIBLE'], sin: [null, 'SIN_EVIDENCIA'], marca: ['REQUIERE_MARCA'], modelo: ['REQUIERE_MODELO'],
  anio: ['REQUIERE_ANIO'], version: ['REQUIERE_VERSION'], lado: ['REQUIERE_LADO'], posicion: ['REQUIERE_POSICION'], freno: ['REQUIERE_TIPO_FRENO'],
  medida: ['REQUIERE_MEDIDA'], humano: ['REQUIERE_CONFIRMACION_HUMANA'], conflicto: ['CONFLICTO'], fuera: ['FUERA_DE_RANGO'], condicional: ['COMPATIBLE_CONDICIONAL'],
};
