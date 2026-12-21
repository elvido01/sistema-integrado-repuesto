// Luna 2.9.2.4 — el camino de PRODUCCIÓN del inventario (luna_prod_inventario + inventarioProduccion) con el
// inventario REAL de Morla, sin IA y sin escribir: cada consulta en una transacción READ ONLY.
// Casos obligatorios del motor: TVS Stryker 125 (centro y conjunto completo), Loncin Pruss (varias piezas),
// Platina 100 (pistón). Ningún código está escrito a mano: lo vigente se lee del inventario.
//   node scripts/luna2924/probar-produccion-lectura.mjs [--guardar]
import { leerToken } from '../secretoLocal.mjs';
import { inventarioProduccion } from '../../supabase/functions/_shared/luna2924/produccion.mjs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { contador } from '../luna2923c/banco.mjs';
import { guardar } from './evidencia.mjs';

const MORLA = '00000000-0000-0000-0000-000000000001', REF = 'zdvxowpuklbypweyqqki', TAG = '$q2924$';
let token; try { token = leerToken('SUPABASE_ACCESS_TOKEN'); } catch { /* sin token */ }
if (!token) { console.log('OMITIDO: sin token local'); process.exit(0); }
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
const T = contador('PRODUCCIÓN, INVENTARIO REAL (SOLO LECTURA)'), { ok } = T;
const evid = {};

ok('la lectura de producción está en solo lectura', (await fuente.inv('solo_lectura')) === 'on');
const m = await fuente.inv('metadatos');
ok('metadatos con marcas, modelos y horario', m.marcas.length > 5 && m.modelos.length > 20 && m.tienda?.horario?.['1']);
const meta = { marcas: m.marcas, modelos: m.modelos };
const empresa = MORLA; // como el orquestador (ctx.tenant): el motor recibe el id de la empresa
async function conversar(mensajes) {
  let estado = null, r = null; const t0 = Date.now();
  for (const [i, x] of mensajes.entries()) { r = await atenderTurno({ mensaje: x, estado, fuente, metadatos: meta, empresa, ahora: Date.now() + i * 60000 }); estado = r.estado; }
  return { r, estado, ms: Date.now() - t0 };
}
const sinCosto = (filas) => !JSON.stringify(filas).includes('"costo"');

// ── TVS Stryker 125: lo vigente se LEE (centro cloche/clutch de la Stryker con existencia) ──
const vig = (await Promise.all(['centro cloche', 'centro clutch'].map((termino) => fuente.buscar({ termino, modelo: 'str', incluirCero: false, limite: 30 })))).flat()
  .filter((f, i, a) => /^centro (cloche|clutch)/i.test(f.descripcion) && Number(f.existencia) > 0 && a.findIndex((g) => g.codigo === f.codigo) === i);
ok('el buscador de producción no devuelve costo', sinCosto(vig));
const completo = vig.filter((f) => /\bCOMPLETO\b/i.test(f.descripcion)), solo = vig.filter((f) => !/\bCOMPLETO\b/i.test(f.descripcion));
ok('Stryker: hay en inventario el centro suelto y el conjunto completo', completo.length > 0 && solo.length > 0, vig.map((f) => f.codigo + ' ' + f.descripcion).join(' | '));
const st = await conversar(['Hola buenas tardes', 'Me gustaría saber si tienen a su disposición el centro de cloche del TVS strykers 125']);
const tx = st.r.texto || '';
ok('Stryker: no vuelve a preguntar la moto ni la pieza', !/de qu[eé] (moto|marca|modelo)|marca y (el )?modelo|qu[eé] pieza/i.test(tx), tx);
ok('Stryker: reconoce la moto', /stryker/i.test(JSON.stringify(st.estado.moto)), JSON.stringify(st.estado.moto));
const precio = (f) => Number(f.precio).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
ok('Stryker: encuentra las dos opciones (precio de cada una en el texto)', [...completo, ...solo].every((f) => tx.includes(precio(f))), tx);
ok('Stryker: pregunta si busca el centro o el conjunto completo', /complet/i.test(tx) && /\?/.test(tx), tx);
ok('Stryker: no pide otra foto', !/otra foto/i.test(tx));
evid.stryker = { vigentes: vig.map((f) => ({ codigo: f.codigo, descripcion: f.descripcion, precio: f.precio, existencia: f.existencia })), texto: tx, ms: st.ms };
const st2 = await conversar(['Hola buenas tardes', 'Me gustaría saber si tienen a su disposición el centro de cloche del TVS strykers 125', 'el completo']);
ok('Stryker: «el completo» elige el conjunto completo', completo.some((f) => (st2.r.texto || '').includes(precio(f))) && !solo.some((f) => (st2.r.texto || '').includes(precio(f))), st2.r.texto);
const st3 = await conversar(['Hola buenas tardes', 'Me gustaría saber si tienen a su disposición el centro de cloche del TVS strykers 125', 'solo el centro']);
ok('Stryker: «solo el centro» elige el centro suelto', solo.some((f) => (st3.r.texto || '').includes(precio(f))) && !completo.some((f) => (st3.r.texto || '').includes(precio(f))), st3.r.texto);
evid.stryker_seguimiento = { completo: st2.r.texto, solo: st3.r.texto };

// ── Loncin Pruss 200: varias piezas en una línea ──
const lo = await conversar(['la careta, el guardafango delantero y las micas de la loncin pruss 200']);
const lineas = lo.r.cotizacion?.lineas || [];
ok('Loncin: identifica la moto', /pruss/i.test(JSON.stringify(lo.estado.moto)));
ok('Loncin: arma varias líneas', lineas.length >= 2, JSON.stringify(lineas.map((l) => l.nombre)));
evid.loncin = { lineas: lineas.map((l) => ({ pieza: l.nombre, estado: l.estado, codigo: l.codigo || null, precio: l.precio_unitario ?? null })), texto: lo.r.texto, ms: lo.ms };

// ── Platina 100: pistón ──
const pl = await conversar(['tienen piston para platina 100?']);
ok('Platina: reconoce la moto y busca el pistón', /platina/i.test(JSON.stringify(pl.estado.moto)) && (pl.r.cotizacion?.lineas || []).some((l) => /pist/i.test(l.nombre)), pl.r.texto);
evid.platina = { texto: pl.r.texto, lineas: (pl.r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, estado: l.estado, opciones: (l.opciones || []).length })) };

const R = T.fin();
console.log(JSON.stringify({ stryker: evid.stryker.texto, completo: evid.stryker_seguimiento.completo, solo: evid.stryker_seguimiento.solo, loncin: evid.loncin.texto, platina: evid.platina.texto, consultas }, null, 1));
if (process.argv.includes('--guardar')) guardar('produccion-inventario-real.json', { ...R, consultas, evidencia: evid, pago: 0 });
process.exitCode = R.FAIL ? 1 : 0;
