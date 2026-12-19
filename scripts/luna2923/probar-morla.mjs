// Luna 2.9.2.3 — casos obligatorios con el INVENTARIO REAL de Repuestos Morla (solo lectura).
//   node scripts/luna2923/probar-morla.mjs                               proveedor simulado
//   node scripts/luna2923/probar-morla.mjs --real-gpt6 --autorizo-pago   GPT-6 Luna real
// La transacción READ ONLY se comprueba antes de usarla (lecturaMorla.probarSoloLectura).
// Los valores de Codex (18/12/2026) son REFERENCIAS históricas: se informan los vigentes.
import { CASOS, REF, MORLA, correrCasoMorla } from './casos-morla.mjs';
export { CASOS };
import { crearProveedores, modoReal } from './proveedorPrueba.mjs';
import { guardar, chequeo, informar } from './comun.mjs';

export async function probarMorla() {
  const { crearLectura } = await import('../luna2912/lecturaMorla.mjs');
  const f = crearLectura();
  if (!f) { console.log('OMITIDO: sin token local de solo lectura'); return { OMITIDO: 1 }; }
  if (!(await f.probarSoloLectura())) throw new Error('la transacción no resultó de solo lectura: se detiene');
  const metadatos = await f.metadatos();
  const tienda = await f.sql(`SELECT row_to_json(t) FROM (SELECT nombre, direccion1, crm_agente_info FROM public.config_empresa WHERE tenant_id = '${MORLA}') t`);
  const prov = crearProveedores('probar-morla');
  const C = [], detalle = {};
  try {
    for (const caso of CASOS) {
      const { ok, texto, lineas: L, detalle: det } = await correrCasoMorla(caso, { fuente: f, metadatos, tienda, proveedor: prov.nuevo() });
      for (const [n, v] of ok) C.push(chequeo(`${caso.id}: ${n}`, v, v ? '' : (texto || JSON.stringify(L)).slice(0, 220)));
      detalle[caso.id] = det;
    }
  } finally { prov.cerrar(); }
  const res = informar(`MORLA REAL (solo lectura) · ${modoReal() ? 'GPT-6 Luna REAL' : 'proveedor SIMULADO'}`, C);
  const sufijo = modoReal() ? '' : '-simulado';
  guardar(`loncin-pruss-200${sufijo}.json`, { modo: modoReal() ? 'real' : 'simulado', inventario: 'Morla real, READ ONLY', proveedor: prov.resumen(), loncin: detalle.loncin, dos_espejos: detalle.dos_espejos, dos_derechos: detalle.dos_derechos, cinco_piezas: detalle.cinco_piezas, alternativas: detalle.alternativas, sin_compatibilidad: detalle.sin_compatibilidad, comprobaciones: C.filter((c) => !c.nombre.startsWith('platina')) });
  const consultado = new Date().toISOString();
  const inventario = Object.entries(detalle).flatMap(([caso, d]) => d.salidas.flatMap((x) => x.lineas.map((l) => ({ caso, fecha_consulta: consultado, codigo: l.codigo, descripcion: l.pieza, existencia: l.existencia, precio_rd: l.precio, estado: l.estado, cantidad_pedida: l.cantidad,
    validacion_comercial: l.en_total ? 'incluida en el subtotal' : l.estado === 'agotado' ? 'agotada: fuera del total, sin precio en el texto' : 'fuera del total (por confirmar o no encontrada)' }))));
  guardar(`inventario-morla${sufijo}.json`, { modo: modoReal() ? 'real' : 'simulado', inventario: 'Morla real, consultas READ ONLY (get_productos_paginados, como Ventas)', referencias_historicas_codex: REF,
    cambios_frente_a_referencia: Object.fromEntries(Object.entries(detalle).map(([k, d]) => [k, d.cambios_frente_a_referencia])), lineas: inventario, comprobaciones: C });
  guardar(`platina-100${sufijo}.json`, { modo: modoReal() ? 'real' : 'simulado', inventario: 'Morla real, READ ONLY', platina: detalle.platina, comprobaciones: C.filter((c) => c.nombre.startsWith('platina')) });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarMorla(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
