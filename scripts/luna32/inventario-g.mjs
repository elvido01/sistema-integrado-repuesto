// Luna 3.2 — EXAMEN G: lo que cotiza Luna (motor real, inventario real de Morla) contra lo que ve el VENDEDOR en el
// buscador de Ventas (la MISMA función get_productos_paginados, copiada en luna_lab con la identidad técnica de 3.1.2-B).
// Todo en transacciones READ ONLY y con la hora de cada lectura. No usa IA. → docs/evidencias/luna32/inventario_morla.json
//   node scripts/luna32/inventario-g.mjs
import { writeFileSync } from 'node:fs';
import { conversar } from '../luna31/inventario-lectura.mjs';
import { leerToken } from '../secretoLocal.mjs';
const MORLA = '00000000-0000-0000-0000-000000000001';
const token = leerToken('SUPABASE_ACCESS_TOKEN');
const TAG = '$g32$';
const lit = (v) => { const s = String(v); if (s.includes(TAG)) throw new Error('valor no permitido'); return TAG + s + TAG; };
async function vendedor(busqueda) {
  const query = `BEGIN; SET TRANSACTION READ ONLY; SELECT set_config('luna_lab.tenant', '${MORLA}', true);
    SELECT coalesce(json_agg(json_build_object('codigo', codigo, 'descripcion', descripcion, 'precio', precio, 'existencia', existencia, 'modelo', modelo_nombre) ), '[]') r
    FROM luna_lab.productos_paginados(25, 0, ${lit(busqueda)}, NULL, NULL, true, NULL); COMMIT;`;
  for (let i = 1; ; i++) {
    const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
    if (r.ok) { const j = await r.json(); return j.at(-1)?.r ?? j?.[0]?.r ?? []; }
    if (i > 8 || ![429, 502, 503].includes(r.status)) throw new Error('vendedor HTTP ' + r.status);
    await new Promise((s) => setTimeout(s, 1500 * i));
  }
}
// pedido del cliente → lo que teclearía el vendedor en Ventas (palabras del inventario). Incluye los casos del encargo.
const CONSULTAS = [
  ['el guardalodo blanco de la loncin pruss 200', 'guardalodo pruss'], ['la careta porta farol de la pruss 200', 'careta pruss'],
  ['la mica derecha trasera de la pruss 200', 'direccional pruss'], ['los espejos de la pruss 200', 'espejo pruss'], ['el pedal de freno trasero de la pruss 200', 'pedal pruss'],
  ['el centro de cloche de la tvs stryker 125', 'centro stryker'], ['el pistón de la stryker 125', 'piston stryker'], ['el caliper delantero de la stryker', 'caliper stryker'],
  ['la banda delantera de la platina 125', 'banda platina'], ['el filtro de aceite de la platina 100', 'filtro platina'], ['el cable de clutch de la platina 125', 'cable platina'],
  ['las pastillas de la cg150', 'banda cg150'], ['los retrovisores de la cg150', 'espejo cg150'], ['el bendix de la cg200', 'bendix cg200'], ['el asiento de la cg200', 'asiento cg200'],
  ['la mica del stop de la c90', 'mica c90'], ['el carburador de la c70', 'carburador c70'], ['los rolos de la axis', 'rolo axis'], ['el filtro de aire de la bws', 'filtro bws'],
  ['el tanque de la ax100', 'tanque ax100'], ['el millero de la ax100', 'millero ax100'], ['la catalina de la apache', 'catalina apache'],
];
const filas = [];
for (const [cliente, busqueda] of CONSULTAS) {
  const t1 = new Date().toISOString();
  const { turnos } = await conversar([cliente]);
  const t = turnos.at(-1);
  const t2 = new Date().toISOString();
  const v = await vendedor(busqueda);
  const t3 = new Date().toISOString();
  const luna = (t.lineas || []).flatMap((l) => [l.codigo, ...(l.opciones || [])].filter(Boolean).map((c) => ({ pieza: l.pieza, estado: l.estado, codigo: c })));
  // Para cada código que cotizó Luna, lo que dice el vendedor de ESE código (precio y existencia del mismo instante).
  const cotejo = [];
  for (const x of luna) {
    let fila = v.find((p) => p.codigo === x.codigo);
    if (!fila) fila = (await vendedor(x.codigo)).find((p) => p.codigo === x.codigo);
    const precioLuna = [...String(t.texto || '').matchAll(/RD\$\s?([\d,]+(?:\.\d{1,2})?)/g)].map((m) => Number(m[1].replace(/,/g, '')));
    cotejo.push({ ...x, en_filtro_vendedor: v.some((p) => p.codigo === x.codigo), precio_vendedor: fila ? Number(fila.precio) : null, existencia_vendedor: fila ? Number(fila.existencia) : null,
      precio_en_texto_coincide: fila ? precioLuna.length === 0 || precioLuna.some((p) => Math.abs(p - Number(fila.precio)) < 0.01) || x.estado !== 'disponible' : null,
      agotado_bien_dicho: fila ? (Number(fila.existencia) > 0) === !/agotad/.test(x.estado) || x.estado === 'pendiente_variante' || x.estado === 'incluido_en_par' : null });
  }
  const conStock = v.filter((p) => Number(p.existencia) > 0);
  filas.push({ cliente, busqueda_vendedor: busqueda, hora_luna: t1, hora_luna_fin: t2, hora_vendedor: t3, decision_luna: t.decision, moto_luna: t.moto?.texto || null,
    texto_luna: String(t.texto || '').slice(0, 400), lineas_luna: t.lineas, vendedor_ve: v.slice(0, 12).map((p) => ({ codigo: p.codigo, descripcion: String(p.descripcion).trim().slice(0, 60), precio: Number(p.precio), existencia: Number(p.existencia) })),
    vendedor_resultados: v.length, vendedor_con_existencia: conStock.length, cotejo,
    omision: luna.length === 0 && conStock.length > 0 ? 'el vendedor ve productos con existencia y Luna no ofreció ninguno (revisar si son de esa moto)' : null });
}
const errores = filas.flatMap((f) => f.cotejo.filter((c) => c.precio_en_texto_coincide === false || c.agotado_bien_dicho === false).map((c) => `${f.cliente}: ${c.codigo} precio/agotado distinto`));
const salida = { examen: 'G', nota: 'Motor determinista (sin GPT) contra la función de búsqueda de Ventas, ambos en solo lectura, mismo minuto.', leido: new Date().toISOString(),
  consultas: filas.length, codigos_cotejados: filas.reduce((s, f) => s + f.cotejo.length, 0), precios_o_agotados_distintos: errores.length, errores,
  omisiones: filas.filter((f) => f.omision).map((f) => ({ cliente: f.cliente, vendedor_ve: f.vendedor_ve.filter((p) => p.existencia > 0).slice(0, 4) })), filas };
writeFileSync('docs/evidencias/luna32/inventario_morla.json', JSON.stringify(salida, null, 1) + '\n');
console.log(JSON.stringify({ consultas: salida.consultas, codigos: salida.codigos_cotejados, distintos: salida.precios_o_agotados_distintos, errores, omisiones: salida.omisiones.map((o) => o.cliente) }, null, 1));
