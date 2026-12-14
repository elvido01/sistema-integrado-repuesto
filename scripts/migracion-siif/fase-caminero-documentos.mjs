// Fase Caminero Motors — DOCUMENTOS DEL SiiF (facturas, compras, entradas...)
// ---------------------------------------------------------------------
// 14/12/2026. El kardex del SiiF ya está en inventario_movimientos (fase
// caminero-inventario), pero los documentos no: en Transacciones de
// Inventario el clic derecho solo podía rearmar el movimiento a costo.
// Esto carga cada documento (encabezado + líneas con precio) en
// public.siif_documentos, una tabla de SOLO CONSULTA para reimprimir.
//
// NO toca facturas/compras/caja/CxC/607: un documento viejo metido en
// facturas se sumaría a las ventas, al cierre y a la DGII.
//
// Fuente (scv8_mp_los_naranjos):
//   inv_mov_detalle  → líneas (codigo, descripcion, entrada/salida, costo, precio, itbis, descuento)
//   cxc_mov_master   → encabezado de FT/DV: cliente, nombre, RNC, NCF, contado/crédito, totales
//   cxp_mov_master   → encabezado de CM/DM: suplidor, NCF, factura del suplidor, totales
//   inv_mov_master   → encabezado de EN/SA: usuario, hora, caja, descripción
//   clientes / suplidores → nombres cuando el encabezado no los trae
// La llave es la MISMA referencia del kardex: referencia o TIP-num.
//
//   node scripts/migracion-siif/fase-caminero-documentos.mjs           (prueba, no escribe)
//   node scripts/migracion-siif/fase-caminero-documentos.mjs --commit  (carga; idempotente)
//
// Va por la API de administración con el token local (como correr-sql.mjs).

import path from 'node:path';
import fs from 'node:fs';
import { parseTable } from './lib/parseDump.mjs';
import { leerToken } from '../secretoLocal.mjs';

const DEALER = process.env.DEALER_TENANT_ID || 'b39506c3-27dc-467d-830b-096731b83113'; // CAMINERO MOTORS (donde vive el kardex)
const COMMIT = process.argv.includes('--commit');
const REF = 'zdvxowpuklbypweyqqki';

function baseDir() {
  if (process.env.COPIAS_DIR) return process.env.COPIAS_DIR;
  // El disco My Passport no siempre toma la misma letra.
  for (const l of ['E', 'D', 'F', 'G', 'H']) {
    const p = `${l}:\\COPIAS`;
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No encuentro la carpeta COPIAS (¿está conectado el disco?). Use COPIAS_DIR=...');
}
const BASE_DIR = baseDir();
function latestBackup(dir) {
  const dirs = fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name)).map((d) => d.name).sort();
  if (!dirs.length) throw new Error(`No hay respaldos en ${dir}`);
  return dirs[dirs.length - 1];
}
const FECHA = process.argv.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) || latestBackup(BASE_DIR);
const FILE = path.join(BASE_DIR, FECHA, `scv8_mp_los_naranjos.${FECHA}.SQL`);

const s = (v) => (v == null ? '' : String(v).trim());
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => Math.round(n * 100) / 100;
const fecha = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s(v)); return m && m[1] > '1900' ? `${m[1]}-${m[2]}-${m[3]}` : null; };
const llave = (tip, n) => `${s(tip)}|${Number(n) || 0}`;

console.log(`Respaldo: ${FECHA} (${BASE_DIR}) | empresa: ${DEALER} | commit=${COMMIT}`);
const [{ rows: D }, { rows: CXC }, { rows: CXP }, { rows: INV }, { rows: CLI }, { rows: SUP }] = await Promise.all([
  parseTable(FILE, 'inv_mov_detalle'),
  parseTable(FILE, 'cxc_mov_master'),
  parseTable(FILE, 'cxp_mov_master'),
  parseTable(FILE, 'inv_mov_master'),
  parseTable(FILE, 'clientes'),
  parseTable(FILE, 'suplidores'),
]);
console.log(`detalle ${D.length} | cxc ${CXC.length} | cxp ${CXP.length} | inv_master ${INV.length} | clientes ${CLI.length} | suplidores ${SUP.length}`);

// Índices por TIP+número (solo lo que el detalle necesita).
const tipsDet = new Set(D.map((d) => s(d.tip_transaccion)));
const indexar = (rows) => {
  const m = new Map();
  for (const r of rows) {
    if (!tipsDet.has(s(r.tip_transaccion))) continue;
    const k = llave(r.tip_transaccion, r.num_transaccion);
    if (!m.has(k)) m.set(k, r);
  }
  return m;
};
const cxc = indexar(CXC);
const cxp = indexar(CXP);
const inv = indexar(INV);
const nombreCli = new Map(CLI.map((c) => [s(c.codigo), [s(c.nombre), s(c.apellido)].filter(Boolean).join(' ')]));
const rncCli = new Map(CLI.map((c) => [s(c.codigo), s(c.rnc) || s(c.cedula)]));
const sup = new Map(SUP.map((x) => [s(x.codigo), x]));

// Agrupar líneas por la referencia del kardex.
const docs = new Map();
for (const d of D) {
  const tip = s(d.tip_transaccion);
  const ref = s(d.referencia) || `${tip}-${s(d.num_transaccion)}`;
  if (!docs.has(ref)) docs.set(ref, { tip, numero: Number(d.num_transaccion) || null, fecha: fecha(d.fecha), lineas: [], det: d });
  const doc = docs.get(ref);
  const cant = num(d.entrada) - num(d.salida);
  doc.lineas.push({
    codigo: s(d.codigo),
    descripcion: s(d.descripcion),
    cantidad: Math.abs(cant) || num(d.devoluciones) || 0,
    entrada: num(d.entrada) > 0,
    costo: num(d.costo),
    precio: num(d.precio),
    pitbis: num(d.pitbis),
    itbis_incluido: s(d.itbis_incluido).toUpperCase() === 'S',
    pdescuento: num(d.pdescuento),
    vendedor: s(d.vendedor) || null,
    seriales: s(d.seriales) || null,
  });
}

// En el SiiF credito_contado '1' = CRÉDITO: de las FT con '1', 2,418 de 2,424
// tienen cuotas; con '0', 1,579 de 1,588 no tienen (comprobado 14/12/2026).
const condicion = (cc) => (s(cc) === '1' ? 'CREDITO' : s(cc) === '0' ? 'CONTADO' : (s(cc) || null));
const filas = [];
for (const [ref, doc] of docs) {
  const k = llave(doc.tip, doc.numero);
  const c = cxc.get(k);
  const p = cxp.get(k);
  const im = inv.get(k);
  const d0 = doc.det;
  const esVenta = ['FT', 'DV'].includes(doc.tip);
  const esCompra = ['CM', 'DM'].includes(doc.tip);

  // Totales de las líneas (venta a precio, lo demás a costo).
  let bruto = 0; let itbis = 0; let descuento = 0;
  for (const l of doc.lineas) {
    const pu = esVenta ? l.precio : (l.costo || l.precio);
    const base = pu * l.cantidad;
    const desc = base * (l.pdescuento / 100);
    const neto = base - desc;
    const imp = l.itbis_incluido ? neto - neto / (1 + l.pitbis / 100) : neto * (l.pitbis / 100);
    bruto += l.itbis_incluido ? neto - imp : neto;
    itbis += imp; descuento += desc;
  }
  const cab = esVenta ? c : esCompra ? p : null;
  const cliCod = s(c?.cliente) || s(d0.cliente) || null;
  const supCod = s(p?.suplidor) || s(d0.suplidor) || null;
  const supRow = supCod ? sup.get(supCod) : null;
  filas.push({
    referencia_doc: ref,
    tipo: doc.tip,
    numero: doc.numero,
    fecha: fecha(cab?.fecha) || fecha(im?.fecha) || doc.fecha,
    cliente_codigo: esVenta ? cliCod : null,
    cliente_nombre: esVenta ? (s(c?.nombre) || nombreCli.get(cliCod) || null) : null,
    cliente_rnc: esVenta ? (s(c?.rnc) || rncCli.get(cliCod) || null) : null,
    suplidor_codigo: esCompra ? supCod : null,
    suplidor_nombre: esCompra ? (s(p?.nombre) || s(supRow?.nombre) || s(supRow?.razon_social) || null) : null,
    suplidor_rnc: esCompra ? (s(p?.rnc) || s(supRow?.rnc) || null) : null,
    ncf: s(cab?.ncf) || null,
    factura_suplidor: esCompra ? (s(p?.referencia) || null) : null,
    condicion: cab ? condicion(cab.credito_contado) : null,
    exento: cab ? r2(num(cab.excento)) : null,
    gravado: cab ? r2(num(cab.grabado)) : null,
    itbis: cab ? r2(num(cab.itbis)) : r2(itbis),
    descuento: cab ? r2(num(cab.descuento)) : r2(descuento),
    total: cab ? r2(num(cab.debito) || num(cab.credito)) : r2(bruto + itbis),
    usuario: s(cab?.usuario) || s(im?.usuario) || s(d0.usuario) || null,
    hora: s(cab?.hora) || s(im?.hora) || s(d0.hora) || null,
    caja: s(cab?.caja) || s(im?.caja) || s(d0.caja) || null,
    descripcion: s(cab?.descripcion) || s(im?.descripcion) || null,
    estatus: s(cab?.Estatus) || s(im?.Estatus) || s(d0.Estatus) || null,
    lineas: doc.lineas,
  });
}

// Resumen
const porTipo = {}; for (const f of filas) porTipo[f.tipo] = (porTipo[f.tipo] || 0) + 1;
const sinCab = filas.filter((f) => ['FT', 'DV', 'CM', 'DM'].includes(f.tipo) && f.total != null && !f.cliente_nombre && !f.suplidor_nombre).length;
const cond = {}; for (const f of filas.filter((x) => x.tipo === 'FT')) cond[f.condicion || '¿?'] = (cond[f.condicion || '¿?'] || 0) + 1;
console.log(`documentos: ${filas.length}`, porTipo);
console.log(`FT por condición:`, cond, `| sin cliente/suplidor: ${sinCab}`);
for (const r of ['FT-0000574', 'CM-0000076', 'EN-62', 'FT-0003791']) {
  const f = filas.find((x) => x.referencia_doc === r);
  console.log(`\n${r}:`, f ? JSON.stringify({ ...f, lineas: `${f.lineas.length} línea(s); 1a: ${JSON.stringify(f.lineas[0])}` }) : 'NO ESTÁ');
}

if (!COMMIT) {
  console.log('\n(PRUEBA — no se escribió nada. Use --commit para cargar.)');
  process.exit(0);
}

const token = leerToken('SUPABASE_ACCESS_TOKEN');
const correr = async (sql) => {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 500));
  return t;
};

const B = 400; let ok = 0;
for (let i = 0; i < filas.length; i += B) {
  const lote = filas.slice(i, i + B);
  const json = JSON.stringify(lote);
  if (json.includes('$siif$')) throw new Error('El lote trae el delimitador $siif$');
  await correr(`BEGIN;
INSERT INTO public.siif_documentos
  (tenant_id, referencia_doc, tipo, numero, fecha, cliente_codigo, cliente_nombre, cliente_rnc,
   suplidor_codigo, suplidor_nombre, suplidor_rnc, ncf, factura_suplidor, condicion,
   exento, gravado, itbis, descuento, total, usuario, hora, caja, descripcion, estatus, lineas, respaldo)
SELECT '${DEALER}'::uuid, x.referencia_doc, x.tipo, x.numero, x.fecha, x.cliente_codigo, x.cliente_nombre, x.cliente_rnc,
       x.suplidor_codigo, x.suplidor_nombre, x.suplidor_rnc, x.ncf, x.factura_suplidor, x.condicion,
       x.exento, x.gravado, x.itbis, x.descuento, x.total, x.usuario, x.hora, x.caja, x.descripcion, x.estatus,
       x.lineas, '${FECHA}'::date
  FROM jsonb_to_recordset($siif$${json}$siif$::jsonb) AS x(
    referencia_doc text, tipo text, numero integer, fecha date, cliente_codigo text, cliente_nombre text, cliente_rnc text,
    suplidor_codigo text, suplidor_nombre text, suplidor_rnc text, ncf text, factura_suplidor text, condicion text,
    exento numeric, gravado numeric, itbis numeric, descuento numeric, total numeric, usuario text, hora text,
    caja text, descripcion text, estatus text, lineas jsonb)
ON CONFLICT (tenant_id, referencia_doc) DO UPDATE SET
  tipo = EXCLUDED.tipo, numero = EXCLUDED.numero, fecha = EXCLUDED.fecha,
  cliente_codigo = EXCLUDED.cliente_codigo, cliente_nombre = EXCLUDED.cliente_nombre, cliente_rnc = EXCLUDED.cliente_rnc,
  suplidor_codigo = EXCLUDED.suplidor_codigo, suplidor_nombre = EXCLUDED.suplidor_nombre, suplidor_rnc = EXCLUDED.suplidor_rnc,
  ncf = EXCLUDED.ncf, factura_suplidor = EXCLUDED.factura_suplidor, condicion = EXCLUDED.condicion,
  exento = EXCLUDED.exento, gravado = EXCLUDED.gravado, itbis = EXCLUDED.itbis, descuento = EXCLUDED.descuento,
  total = EXCLUDED.total, usuario = EXCLUDED.usuario, hora = EXCLUDED.hora, caja = EXCLUDED.caja,
  descripcion = EXCLUDED.descripcion, estatus = EXCLUDED.estatus, lineas = EXCLUDED.lineas,
  respaldo = EXCLUDED.respaldo, updated_at = now();
COMMIT;`);
  ok += lote.length;
  console.log(`  documentos: ${ok}/${filas.length}`);
}
console.log(`\n✅ ${ok} documentos del SiiF cargados en siif_documentos (${DEALER}).`);
process.exit(0);
