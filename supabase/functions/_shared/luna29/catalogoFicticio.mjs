// Luna 2.9.2 — catálogo FICTICIO para la modalidad 1 y las pruebas.
//
// Imita la forma del catálogo de Morla (descripciones en mayúsculas con modelo
// y marca del repuesto, modelos en una lista, presentaciones, movimientos).
// Los códigos del caso Loncin Pruss son los de la referencia histórica de
// Codex (18/12/2026); los precios y existencias son DATOS DE PRUEBA, no los de
// producción. Incluye trampas a propósito: la misma pieza más barata en OTRA
// empresa, existencias negativas, precio nulo y cero, varias presentaciones,
// equivalentes, códigos de suplidor y referencias OEM.

export const EMPRESA_A = '00000000-0000-0000-0000-0000000000a1';
export const EMPRESA_B = '00000000-0000-0000-0000-0000000000b2';

let seq = 0;
const uid = (p) => `${p}-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

export function crearCatalogo() {
  seq = 0;
  const datos = { productos: [], marcas: [], modelos: [], tipos: [{ id: 't1', nombre: 'REPUESTO' }], movimientos: [], presentaciones: [], equivalentes: {}, suplidor: {} };
  const marca = (tenant, nombre) => { let m = datos.marcas.find((x) => x.tenant_id === tenant && x.nombre === nombre); if (!m) { m = { id: uid('aa000000'), tenant_id: tenant, nombre }; datos.marcas.push(m); } return m.id; };
  const modelo = (tenant, nombre) => { let m = datos.modelos.find((x) => x.tenant_id === tenant && x.nombre === nombre); if (!m) { m = { id: uid('bb000000'), tenant_id: tenant, nombre }; datos.modelos.push(m); } return m.id; };
  const prod = (tenant, codigo, descripcion, { marca: mar, modelos = [], existencia = 0, precio = 0, pres, referencia = null, anteriores = null, medida = null, naturaleza = 'producto', activo = true } = {}) => {
    const id = uid('cc000000');
    datos.productos.push({ id, tenant_id: tenant, codigo, referencia, codigos_anteriores: anteriores, descripcion, ubicacion: null, costo: Number(precio) ? Number(precio) * 0.6 : 0,
      precio, itbis_pct: 0.18, naturaleza, medida, marca_id: mar ? marca(tenant, mar) : null, tipo_id: 't1', min_stock: 0, imagen_url: null,
      modelos_ids: modelos.map((m) => modelo(tenant, m)), modelo_id: null, activo });
    if (existencia) datos.movimientos.push({ tenant_id: tenant, producto_id: id, cantidad: existencia });
    const lista = pres === undefined ? (precio === null ? [] : [{ tipo: 'UND - Unidad', cantidad: 1, precio1: precio, afecta_ft: true }]) : pres;
    for (const p of lista) datos.presentaciones.push({ id: uid('dd000000'), producto_id: id, tipo: p.tipo, cantidad: p.cantidad, costo: 0, precio1: p.precio1, precio2: null, precio3: null, afecta_ft: !!p.afecta_ft });
    return id;
  };
  const A = EMPRESA_A, B = EMPRESA_B;
  // Modelos que la empresa tiene registrados (incluye «modelos» que son nombres de pieza, como en Morla).
  for (const m of ['PRUSS', 'SX1', 'SX2', 'GY3', 'CG125', 'CG150', 'CG200', 'CG250', 'PLATINA', 'PLATINA 125', 'GATO', 'GTS',
    'CARETA', 'UNIVERSAL', 'RACING', 'NAVI', 'XPRESS', 'CRX250', 'BOXER', 'LEAD', 'DIO', 'STRYKER 125', 'APACHE 160/180', 'SPORT 100']) modelo(A, m);
  for (const m of ['LONCIN', 'BAJAJ', 'GATO', 'TAURO', 'RHYNO', 'ENDURIX', 'GTS', 'HONDA', 'YAMAHA', 'TVS', 'HAO', 'NIPO']) marca(A, m);

  // ── Loncin Pruss 200 (referencia histórica) ───────────────────────────
  prod(A, '340310548-0081', 'GUARDALODO DELANTERO BLANCO 2018-LX200GY-3', { marca: 'LONCIN', modelos: ['CG200', 'PRUSS', 'SX1'], existencia: 1, precio: 1485 });
  prod(A, '340310458-0042', 'GUARDALODO DELANTERO NEGRO-RUNNER 2024 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 0, precio: 1150 });
  prod(A, '340310548-0053', 'GUARDALODO DELANTERO PRUSS 200 NEGRO 2018-LX200GY-3 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 0, precio: 1485 });
  prod(A, '341430596-0019', 'CARETA-LX200GY-3 PRUSS LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 0, precio: 530 });
  prod(A, '341430596-0041', 'CARETA PORTA FAROL PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['CARETA', 'PRUSS', 'SX1'], existencia: 1, precio: 658.49, pres: [{ tipo: 'Unidad', cantidad: 1, precio1: 658.49, afecta_ft: true }] });
  prod(A, '280780413-0001', 'FAROL DIRECCIONAL DELANTERO DERECHO-LX200GY-3 PRUSS LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 1, precio: 410 });
  prod(A, '280760422-0001', 'FAROL DIRECCIONAL DELANTERO IZQUIERDO-LX200GY-PRUSS LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: -1, precio: 410 });
  prod(A, '280790311-0001', 'FAROL DIRECCIONAL TRASERO DERECHO-LX200GY-3 PRUSS LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 0, precio: 410 });
  prod(A, '280770322-0001', 'FAROL DIRECCIONAL TRASERO L/R PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 0, precio: 410 });
  prod(A, '271390438-0001', 'SWITCH DIRECCIONAL IZQUIERDO PRUSS 200 - GY3 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 5, precio: 825 });
  prod(A, '280350722-0001', 'FAROL DELANTERO LX200 GY3 PRUSS LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 1, precio: 2310 });
  prod(A, '360530272-0001', 'ESPEJO DERECHO-LX200GY-3 PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS', 'SX2'], existencia: 0, precio: 393.18 });
  prod(A, '360500269-0001', 'ESPEJO IZQUIERDO-LX200GY-3 PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 0, precio: 393.18 });
  prod(A, '271710068-0001', 'MANESILLA DE FRENO DELANTERO CON BASE LONCIN TREGOMA', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 2, precio: 475 });
  prod(A, '291980051-0001', 'BOMBA DE FRENO TRASERO-SEVEN PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 0, precio: 2189.98 });
  prod(A, '292040059-0001', 'MANGUERA DE FRENO TRASERO-LX200GY-3 SEVEN LONCIN', { marca: 'LONCIN', modelos: ['GY3', 'PRUSS'], existencia: 0, precio: 519.19 });
  prod(A, '291850126-0001', 'BASE PINON DE MILLERO PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 0, precio: 450, pres: [] });
  prod(A, 'RM1260', 'CABLE MILLERO PRUSS LX200-GY3,LX150-GY6 LONCIN', { marca: 'LONCIN', modelos: ['GY3', 'PRUSS'], existencia: 3, precio: 295 });
  // Millero de OTRA marca de repuesto que sí es de la Pruss (el filtro de marca de Ventas lo escondería).
  prod(A, 'X-0855', 'MILLERO LX200-GY3 PRUSS RHYNO', { marca: 'RHYNO', modelos: ['GY3', 'PRUSS'], existencia: 1, precio: 1700 });
  prod(A, '341720057-0003', 'PROTECTOR DE PUÑO DERECHO NEGRO PRUSS 200-LX200GY-3(2025) LX200GY-8 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS', 'SX1'], existencia: 1, precio: 475 });
  prod(A, '341740005-0001', 'BASE PROTECTOR LONCIN PRUSS 200', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 1, precio: 460 });
  prod(A, '341760001-0001', 'PROTECTOR DE FAROL PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 2, precio: 640 });
  prod(A, '500320758-0002', 'SWITCH DE ENCENDIDO PRUSS SET-LX200-GY3 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 1, precio: 2100 });
  prod(A, '271590432-0001', 'SWITCH DE LUZ-LX200GY-3 PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 2, precio: 850 });
  prod(A, '291640139-0001', 'CALIPER DELANTERO-LX200GY-3 SX1 PRUSS LONCIN', { marca: 'LONCIN', modelos: ['PRUSS', 'SX1'], existencia: 0, precio: 3003.94 });
  prod(A, 'CAL-DOR-01', 'CALIPER DELANTERO DORADO PRUSS 200 RACING', { marca: 'RHYNO', modelos: ['PRUSS'], existencia: 2, precio: 3450 });

  // ── Bajaj Platina 100 ────────────────────────────────────────────────
  prod(A, 'Y-6221', 'PISTON PLATINA 100 STD RHYNO', { marca: 'BAJAJ', modelos: ['PLATINA', 'STRYKER 125'], existencia: 2, precio: 549.99 });
  prod(A, 'PF521210', 'PISTON PLATINA 100 STD BAJAJ', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 0, precio: 1320, pres: [] });
  prod(A, '009027', 'PISTON PLATINA 115 A 0.25 CONFORTEC ENDURIX', { marca: 'ENDURIX', modelos: ['PLATINA 125'], existencia: 1, precio: 1201.29 });
  prod(A, 'E009028', 'PISTON PLATINA 125 0.50 COMFORTE ENDURIX', { marca: 'ENDURIX', modelos: ['PLATINA'], existencia: 1, precio: 1174.97 });
  prod(A, '36JK0065', 'JUEGO DE ANILLAS PLATINA 100 STD BAJAJ', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 3, precio: 430.95 });
  prod(A, '009031', 'ANILLAS PLATINA 125 STD ENDURIX', { marca: 'ENDURIX', modelos: ['PLATINA 125'], existencia: 2, precio: 330.75 });
  prod(A, 'JD521002', 'JUNTA CILINDRO PLATINA 100 BM150', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 5, precio: 100 });
  prod(A, 'JH521007', 'JUNTA CILINDRO PLATINA125/100 BAJAJ', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 13, precio: 55 });
  prod(A, 'JC521010', 'JUNTA CULATA PLATINA 100 BAJAJ', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 4, precio: 120 });
  prod(A, 'I-13146', 'JUNTA CLUTCH BAJAJ 100 AA', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 3, precio: 75 });
  prod(A, 'SV-100', 'SELLO VALVULA PLATINA 100 SET', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 6, precio: 90 });
  prod(A, 'TQ-PT100', 'TANQUE GASOLINA PLATINA 100 NEGRO BAJAJ', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 1, precio: 6850 });
  prod(A, '016979', 'CENTRO CLOCHE PLATINA 100/125 BOXER HAO', { marca: 'HAO', modelos: ['PLATINA'], existencia: 1, precio: 1370.98 });
  prod(A, 'DC-PT100', 'DISCO CLOCHE PLATINA 100 SET 4PCS', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 2, precio: 690 });
  prod(A, 'CD-PT100', 'CADENITA PLATINA 100 BAJAJ', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 2, precio: 380 });
  prod(A, 'TS-PT100', 'TENSOR DE CADENITA PLATINA 100', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 1, precio: 450 });
  prod(A, 'VL-PT100', 'VALVULA ADMISION Y ESCAPE PLATINA 100 PAR', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 2, precio: 520 });

  // ── CG 200 / CG 250 / Gato / Tauro / GTS ─────────────────────────────
  prod(A, 'CD-CG200', 'CADENA 428H-118L CG200 REFORZADA', { marca: 'GATO', modelos: ['CG200'], existencia: 4, precio: 780 });
  prod(A, '002434', 'CULATA TREMOTO 250C COMPLETA TAURO', { marca: 'TAURO', modelos: ['CG250'], existencia: 0, precio: 6700 });
  prod(A, '8946125612', 'CULATA COMPLETA CG200 TRUENO', { marca: 'TAURO', modelos: ['CG200'], existencia: 1, precio: 2200 });
  prod(A, 'G-15662', 'KIT TANQUE CG 2025 AMARILLO RACING GATO ORIG', { marca: 'GATO', modelos: ['CG200', 'GATO'], existencia: 1, precio: 6142.88 });
  prod(A, 'I-13566', 'KIT TANQUE CG200 2024 RACING ROJO GATO ORIGINAL', { marca: 'GATO', modelos: ['GATO'], existencia: 1, precio: 5500 });
  prod(A, 'TQ-GY16', 'TANQUE PLASTICO GATO GY 2016 ROJO', { marca: 'GATO', modelos: ['GATO'], existencia: 1, precio: 3900 });
  prod(A, 'AL-GY16-D', 'ALETA TANQUE DERECHA GATO GY 2016 ROJA', { marca: 'GATO', modelos: ['GATO'], existencia: 1, precio: 950 });
  prod(A, 'AL-GY16-I', 'ALETA TANQUE IZQUIERDA GATO GY 2016 ROJA', { marca: 'GATO', modelos: ['GATO'], existencia: 0, precio: 950 });
  prod(A, 'AL-GY16-IN', 'ALETA TANQUE IZQUIERDA GATO GY 2016 NEGRA', { marca: 'GATO', modelos: ['GATO'], existencia: 3, precio: 950 });
  prod(A, 'G146', 'BATERIA 4 AH GTS', { marca: 'GTS', modelos: ['GTS'], existencia: 10, precio: 850 });
  prod(A, 'G148', 'BATERIA 6.5 AH GTS', { marca: 'GTS', modelos: ['GTS'], existencia: 14, precio: 1000 });
  prod(A, 'G149', 'BATERIA 7AH GTS [G149]', { marca: 'GTS', modelos: ['GTS'], existencia: 1, precio: 1200 });

  // ── Trampas ──────────────────────────────────────────────────────────
  prod(A, 'NEG-01', 'BOMBILLO STOP 12V CG200 (EXISTENCIA NEGATIVA)', { marca: 'GATO', modelos: ['CG200'], existencia: -4, precio: 60 });
  prod(A, 'NULO-01', 'ESTRIBO DELANTERO CG200 NEGRO', { marca: 'GATO', modelos: ['CG200'], existencia: 3, precio: null, pres: [] });
  prod(A, 'CERO-01', 'PARRILLA CG200 NEGRA', { marca: 'GATO', modelos: ['CG200'], existencia: 2, precio: 0, pres: [{ tipo: 'UND', cantidad: 1, precio1: 0, afecta_ft: true }] });
  prod(A, 'PRES-01', 'BUJIA CG200 D8TC', { marca: 'GATO', modelos: ['CG200'], existencia: 40, precio: 120,
    pres: [{ tipo: 'CAJA', cantidad: 10, precio1: 1100, afecta_ft: false }, { tipo: 'UND', cantidad: 1, precio1: 120, afecta_ft: true }] });
  const filtroAg = prod(A, 'FIL-AG', 'FILTRO ACEITE CG200 ORIGINAL', { marca: 'GATO', modelos: ['CG200'], existencia: 0, precio: 150 });
  const filtroEq = prod(A, 'FIL-EQ', 'FILTRO ACEITE ALTERNO 5 HUECOS', { marca: 'HAO', modelos: [], existencia: 6, precio: 135 });
  datos.equivalentes[filtroAg] = [filtroEq];
  prod(A, 'MA-PT', 'MANESILLA DE FRENO DELANTERO PLATINA 100', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 4, precio: 260 });
  prod(A, 'PD-PT', 'PEDAL DE FRENO TRASERO PLATINA 100', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 0, precio: 540 });
  prod(A, 'OEM-01', 'DISCO DE FRENO DELANTERO CG200', { marca: 'GATO', modelos: ['CG200'], existencia: 2, precio: 980, referencia: '43251-KTE-901', anteriores: 'SUP-77812' });
  const piezaSuplidor = prod(A, 'SUP-COD', 'MOFLE CG200 CROMADO', { marca: 'GATO', modelos: ['CG200'], existencia: 0, precio: 3200 });
  datos.suplidor['SUP-COD'] = { confirmado: true, actualizado_at: '2026-12-18T12:00:00Z' };
  void piezaSuplidor;
  // Regresiones halladas con el inventario REAL (18/12/2026): accesorios y piezas vecinas.
  prod(A, 'GOM-PED', 'GOMITA PEDAL FRENO PLATINA 100/125 ENDURIX', { marca: 'ENDURIX', modelos: ['PLATINA'], existencia: 5, precio: 50 });
  prod(A, 'PED-ENC', 'PEDAL ENCENDIDO PT100/18 PLATINA ENDURIX', { marca: 'ENDURIX', modelos: ['PLATINA'], existencia: 3, precio: 675 });
  prod(A, 'DES-110', 'DESLIZADOR CADENITA NAVI 110 DIO 110', { marca: 'TAURO', modelos: ['NAVI'], existencia: 2, precio: 345 });
  prod(A, 'JC-PL125', 'JUNTA CIGUENAL PLAT 125 ES DRL BAJAJ', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 6, precio: 145 });
  // ── 2.9.2.1: medidas, conectores, cadenas, gomas, generaciones y accesorios ──
  prod(A, 'PST-CG-STD', 'PISTON CG200 STD GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 3, precio: 780 });
  prod(A, 'PST-CG-050', 'PISTON CG200 0.50 GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 2, precio: 810 });
  prod(A, 'PST-CG-025R', 'PISTON CG200 0.25 RHYNO', { marca: 'RHYNO', modelos: ['CG200'], existencia: 1, precio: 760 });
  prod(A, 'PST-CG-025G', 'PISTON CG200 0.25 GATO ORIGINAL', { marca: 'GATO', modelos: ['CG200'], existencia: 0, precio: 900 });
  prod(A, 'ANI-CG-STD', 'ANILLAS CG200 STD GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 4, precio: 260 });
  prod(A, 'JCU-CG', 'JUNTA CULATA CG200 METAL GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 8, precio: 100 });
  prod(A, 'JCI-CG', 'JUNTA CILINDRO CG200 GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 6, precio: 85 });
  prod(A, 'VAL-CG', 'VALVULA ADMISION CG200 GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 3, precio: 240 });
  prod(A, 'CDN-CG', 'CADENITA CG200 GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 2, precio: 390 });
  prod(A, 'TNS-CG', 'TENSOR DE CADENITA CG200', { marca: 'GATO', modelos: ['CG200'], existencia: 1, precio: 520 });
  prod(A, 'CDI-CG-5', 'CDI CG200 5 PINES GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 2, precio: 650 });
  prod(A, 'CDI-CG-4', 'CDI CG200 4 PINES GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 3, precio: 600 });
  prod(A, 'SEL-CG-4', 'SELENIO CG200 4 CABLES GTS', { marca: 'GTS', modelos: ['CG200'], existencia: 2, precio: 450 });
  prod(A, 'SEL-CG-5', 'SELENIO CG200 5 CABLES GTS', { marca: 'GTS', modelos: ['CG200'], existencia: 0, precio: 480 });
  prod(A, 'GOM-909018', 'GOMA 90/90-18 TRASERA CG200 TUBELESS', { marca: 'GTS', modelos: ['CG200'], existencia: 4, precio: 1650 });
  prod(A, 'GOM-27518', 'GOMA 2.75-18 DELANTERA CG200', { marca: 'GTS', modelos: ['CG200'], existencia: 2, precio: 1250 });
  prod(A, 'GOM-909017', 'GOMA 90/90-17 TRASERA', { marca: 'GTS', modelos: ['CG200'], existencia: 1, precio: 1550 });
  prod(A, 'CAD-428-120', 'CADENA 428H-120L CG200', { marca: 'GATO', modelos: ['CG200'], existencia: 2, precio: 820 });
  prod(A, 'CAD-520-118', 'CADENA 520-118L REFORZADA', { marca: 'GATO', modelos: ['CG200'], existencia: 1, precio: 1100 });
  prod(A, 'COIL-CG-ORI', 'COIL CG200 ORIGINAL GATO', { marca: 'GATO', modelos: ['CG200'], existencia: 0, precio: 690 });
  prod(A, 'COIL-CG-ALT', 'COIL CG200 ALTERNO HAO', { marca: 'HAO', modelos: ['CG200'], existencia: 3, precio: 420 });
  prod(A, 'AMO-PR-2018', 'AMORTIGUADOR TRASERO PRUSS 2018 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 1, precio: 4200 });
  prod(A, 'AMO-PR-2024', 'AMORTIGUADOR TRASERO PRUSS 2024 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 2, precio: 4650 });
  prod(A, 'DIR-CG-DD', 'FAROL DIRECCIONAL DELANTERO DERECHO CG200', { marca: 'GATO', modelos: ['CG200'], existencia: 2, precio: 220 });
  prod(A, 'DIR-CG-DI', 'FAROL DIRECCIONAL DELANTERO IZQUIERDO CG200', { marca: 'GATO', modelos: ['CG200'], existencia: 2, precio: 220 });
  prod(A, 'DIR-CG-TD', 'FAROL DIRECCIONAL TRASERO DERECHO CG200', { marca: 'GATO', modelos: ['CG200'], existencia: 1, precio: 230 });
  prod(A, 'DIR-CG-TI', 'FAROL DIRECCIONAL TRASERO IZQUIERDO CG200', { marca: 'GATO', modelos: ['CG200'], existencia: 0, precio: 230 });
  prod(A, 'PUN-CG-ROJO', 'JGO PUNO RACING ROJO CG200 GTS', { marca: 'GTS', modelos: ['CG200'], existencia: 3, precio: 350 });
  prod(A, 'PUN-CG-AZUL', 'JGO PUNO RACING AZUL CG200 GTS', { marca: 'GTS', modelos: ['CG200'], existencia: 0, precio: 350 });
  prod(A, 'PUN-CG-NEGRO', 'JGO PUNO RACING NEGRO CG200 GTS', { marca: 'GTS', modelos: ['CG200'], existencia: 5, precio: 330 });
  prod(A, 'JJT-PT100', 'JUEGO DE JUNTAS PLATINA 100 COMPLETO', { marca: 'BAJAJ', modelos: ['PLATINA'], existencia: 3, precio: 480 });
  prod(A, 'ESP-CG-D', 'ESPEJO DERECHO CG200 NEGRO', { marca: 'GATO', modelos: ['CG200'], existencia: 4, precio: 180 });
  prod(A, 'ESP-CG-I', 'ESPEJO IZQUIERDO CG200 NEGRO', { marca: 'GATO', modelos: ['CG200'], existencia: 1, precio: 180 });
  prod(A, 'INACT-01', 'GUARDALODO DELANTERO BLANCO PRUSS 200 DESCONTINUADO', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 5, precio: 999, activo: false });

  // ── Otra empresa: misma pieza, más barata y con existencia (no debe salir nunca) ──
  for (const m of ['PRUSS', 'PLATINA']) modelo(B, m);
  marca(B, 'LONCIN');
  prod(B, '340310548-0081', 'GUARDALODO DELANTERO BLANCO 2018-LX200GY-3', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 9, precio: 999 });
  prod(B, 'B-ESP-D', 'ESPEJO DERECHO PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 9, precio: 200 });
  prod(B, 'B-PEDAL', 'PEDAL DE FRENO TRASERO PRUSS 200 LONCIN', { marca: 'LONCIN', modelos: ['PRUSS'], existencia: 9, precio: 300 });
  return datos;
}
