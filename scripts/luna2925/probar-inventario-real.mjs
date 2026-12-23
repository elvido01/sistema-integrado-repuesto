// Luna 2.9.2.5 — el motor (determinista, sin IA) contra el inventario REAL de Morla en solo lectura: caso Loncin
// LX200ZH, CG 159 y modelos escritos con errores. Cada consulta en una transacción READ ONLY. Ningún código está
// escrito a mano. Escribe docs/evidencias/luna2925/loncin-lx200zh.json, cg159.json y busquedas.json.
//   node scripts/luna2925/probar-inventario-real.mjs
import { writeFileSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';
import { inventarioProduccion } from '../../supabase/functions/_shared/luna2924/produccion.mjs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { descomponerPedido } from '../../supabase/functions/_shared/luna29/pedido.mjs';
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';

const DIR = 'docs/evidencias/luna2925/';
const MORLA = '00000000-0000-0000-0000-000000000001', REF = 'zdvxowpuklbypweyqqki', TAG = '$q2925$';
const token = leerToken('SUPABASE_ACCESS_TOKEN');
const lit = (v) => { const s = String(v); if (s.includes(TAG)) throw new Error('valor no permitido'); return TAG + s + TAG; };
let cola = Promise.resolve(), consultas = 0;
async function una(op, p) {
  const query = `BEGIN;\nSET TRANSACTION READ ONLY;\nSELECT public.luna_prod_inventario('${MORLA}', ${lit(op)}, ${lit(JSON.stringify(p || {}))}::jsonb) AS r;\nCOMMIT;`;
  for (let i = 1; ; i++) {
    const resp = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
    if (resp.ok) { consultas++; const j = await resp.json(); return j?.[0]?.r ?? null; }
    if (i >= 4 || ![429, 502, 503, 504].includes(resp.status)) throw new Error('lectura HTTP ' + resp.status + ' ' + (await resp.text()).slice(0, 160));
    await new Promise((r) => setTimeout(r, 500 * i));
  }
}
const rpc = (nombre, args) => { if (nombre !== 'luna_prod_inventario') throw new Error('solo lectura de inventario'); const t = cola.then(() => una(args.p_op, args.p)); cola = t.catch(() => {}); return t; };
const fuente = inventarioProduccion(rpc, MORLA);
if ((await fuente.inv('solo_lectura')) !== 'on') throw new Error('la lectura no está en solo lectura');
const m = await fuente.inv('metadatos');
const meta = { marcas: m.marcas, modelos: m.modelos };
async function conversar(mensajes) {
  let estado = null, r = null; const t0 = Date.now(); const turnos = [];
  for (const [i, x] of mensajes.entries()) {
    r = await atenderTurno({ mensaje: x, estado, fuente, metadatos: meta, empresa: MORLA, ahora: Date.now() + i * 60000 }); estado = r.estado;
    turnos.push({ cliente: x, decision: r.decision, texto: r.texto, moto: estado.moto ? { texto: estado.moto.texto, estado: estado.moto.estado, duda: estado.moto.duda || null } : null });
  }
  return { r, estado, turnos, ms: Date.now() - t0 };
}
const lineas = (r) => (r.cotizacion?.lineas || r.lineas || []).map((l) => ({ pieza: l.nombre, k: l.k, estado: l.estado, codigo: l.codigo || null, descripcion: l.descripcion || null,
  precio: l.precio_unitario ?? null, existencia: l.existencia ?? null, opciones: (l.opciones || []).length }));
const C = [];
const ok = (n, c, det = '') => C.push({ prueba: n, resultado: c ? 'PASS' : 'FAIL', detalle: c ? '' : String(det).slice(0, 300) });

// ── Loncin LX200ZH (caso real 3, mensaje sintético equivalente) ──
const LX = 'Cotízame todo junto: la botella delantera, el timón solo, la curva del mofle, el guardalodo delantero rojo y los soportes que sostienen la máquina de una Loncin LX200ZH';
const pedido = descomponerPedido(plano(LX));
ok('LX200ZH: se leen las 5 piezas', pedido.items.length === 5, pedido.items.map((i) => i.k).join(','));
ok('LX200ZH: «soportes que sostienen la máquina» = base de máquina', pedido.items.some((i) => i.k === 'base_motor'));
ok('LX200ZH: «curva del mofle» tiene concepto propio', pedido.items.some((i) => i.k === 'curva_escape'));
ok('LX200ZH: posición y color del guardalodo', pedido.items.some((i) => i.k === 'guardalodo' && i.posicion === 'delantero' && i.color === 'rojo'));
const lx = await conversar([LX]);
const directas = {};
for (const [k, terminos] of Object.entries({ botella: ['botella', 'amortiguador delantero', 'horquilla'], timon: ['timon', 'manubrio'], curva: ['curva', 'codo escape', 'tubo escape'],
  guardalodo: ['guardalodo', 'guardafango'], base: ['base maquina', 'soporte motor', 'base de maquina'] })) {
  const filas = (await Promise.all(terminos.map((termino) => fuente.buscar({ termino, modelo: 'lx200', incluirCero: true, limite: 20 })))).flat();
  directas[k] = [...new Map(filas.map((f) => [f.codigo, { codigo: f.codigo, descripcion: String(f.descripcion || '').trim(), precio: f.precio, existencia: f.existencia }])).values()];
}
const txLx = lx.r.texto || '';
ok('LX200ZH: no inventa piezas que no aparecen en el inventario', !/botella|timon|curva|base/i.test(txLx.split(/no (?:lo|la|los|las) encontr|no aparec/i)[0] || '') || Object.values(directas).some((v) => v.length), txLx);
ok('LX200ZH: no termina en un «una persona puede confirmarte» genérico sin decir qué falta', !/una persona del equipo (?:te )?(?:puede )?confirm/i.test(txLx) || /botella|tim[oó]n|curva|base|guardalodo/i.test(txLx), txLx);
writeFileSync(DIR + 'loncin-lx200zh.json', JSON.stringify({ generado: new Date().toISOString(), lectura: 'inventario real de Morla, transacciones READ ONLY, sin IA',
  mensaje_sintetico: LX, pedido: pedido.items.map((i) => ({ k: i.k, nombre: i.nombre, posicion: i.posicion || null, color: i.color || null, lado: i.lado || null, cantidad: i.cantidad })),
  variantes_modelo: ['LX200ZH', 'LX200ZH-10A', '200ZH'], busqueda_directa_por_sinonimos: directas, motor: { decision: lx.r.decision, texto: txLx, lineas: lineas(lx.r), moto: lx.estado.moto?.texto, ms: lx.ms },
  disponibilidad_suplidor: 'no se consulta: disponibilidad de suplidor ≠ existencia (el motor solo ofrece lo que hay en inventario)', comprobaciones: C.filter((x) => x.prueba.startsWith('LX')) }, null, 2) + '\n');

// ── CG 159 ──
const cg = await conversar(['Necesito el kit de plásticos rojo', 'Es un cg 159']);
const cgSi = await conversar(['Necesito el kit de plásticos rojo', 'Es un cg 159', 'sí']);
const cgNo = await conversar(['Necesito el kit de plásticos rojo', 'Es un cg 159', 'no, es la cg 125']);
const t1 = cg.turnos.at(-1).texto || '';
ok('CG 159: pregunta «¿Te refieres a la CG 150?» y dice por qué', /te refieres a la cg 150\?/i.test(t1) && /quiero verificar que/i.test(t1), t1);
ok('CG 159: no corrige sola ni deriva', cg.r.decision === 'aclarar', cg.r.decision);
ok('CG 159: «sí» confirma la CG 150 y sigue con lo pedido', cgSi.estado.moto?.estado === 'confirmada' && /cg ?150/i.test(cgSi.estado.moto?.texto || ''), JSON.stringify(cgSi.turnos.at(-1)));
ok('CG 159: «no, es la CG 125» corrige y conserva la pieza', /cg ?125/i.test(cgNo.estado.moto?.texto || '') && !/qu[eé] pieza/i.test(cgNo.turnos.at(-1).texto || ''), JSON.stringify(cgNo.turnos.at(-1)));
writeFileSync(DIR + 'cg159.json', JSON.stringify({ generado: new Date().toISOString(), lectura: 'inventario real (solo lectura), sin IA', regla: 'misma letra y una CIFRA distinta a un modelo registrado → se pregunta; candidatos solo del registro de modelos de la empresa',
  conversaciones: { pregunta: cg.turnos, confirma: cgSi.turnos, corrige: cgNo.turnos }, comprobaciones: C.filter((x) => x.prueba.startsWith('CG')) }, null, 2) + '\n');

// ── Modelos escritos con errores (no se inventan modelos: solo los registrados) ──
const VARIANTES = [['Strykers', 'pistón de la tvs strykers 125', /stryker/i], ['Loncing', 'careta de la loncing pruss 200', /pruss/i], ['Pru', 'careta de la loncin pru 200', /pruss/i],
  ['Plátina', 'pistón de la plátina 100', /platina/i], ['AX4', 'cadena de la ax4', /ax ?4/i], ['AX 4', 'cadena de la suzuki ax 4', /ax ?4/i], ['CRX250', 'careta de la tauro crx250', /crx ?250/i],
  ['C G 150', 'pistón de la c g 150', /cg ?150/i], ['CG150', 'pistón de la cg150', /cg ?150/i], ['Star 150', 'espejo de la star 150', /star/i]];
const variantes = [];
for (const [n, msg, re] of VARIANTES) {
  const v = await conversar([msg]);
  const moto = v.estado.moto?.texto || '';
  variantes.push({ escrito: n, mensaje: msg, moto, estado: v.estado.moto?.estado || null, decision: v.r.decision, texto: v.r.texto });
  ok(`Modelo «${n}» → ${moto || '—'}`, re.test(moto), moto);
}
writeFileSync(DIR + 'busquedas.json', JSON.stringify({ generado: new Date().toISOString(), lectura: 'inventario real (solo lectura), sin IA',
  niveles: ['1 código/referencia', '2 descripción normalizada', '3 sinónimos del diccionario (CONCEPTOS)', '4 modelo parcial/abreviatura (registro de modelos)', '5 familia de pieza (p. ej. embrague)',
    '6 compatibilidad verificada (modelos_ids del producto)', '7 equivalencias de suplidor: NO implementado en el motor (pendiente)', '8 preguntar o derivar con lo pendiente'],
  nuevos_sinonimos_2925: { curva_escape: ['curva del mofle', 'codo/tubo de escape'], base_motor: ['base de máquina', 'soporte del motor', 'soportes que sostienen la máquina'] },
  modelos_con_errores: variantes, consultas_lectura: consultas, comprobaciones: C.filter((x) => x.prueba.startsWith('Modelo')) }, null, 2) + '\n');
console.log(JSON.stringify({ PASS: C.filter((x) => x.resultado === 'PASS').length, FAIL: C.filter((x) => x.resultado === 'FAIL').map((x) => x.prueba + ': ' + x.detalle) }, null, 1));
