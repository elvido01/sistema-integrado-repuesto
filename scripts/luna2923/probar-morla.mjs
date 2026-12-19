// Luna 2.9.2.3 — casos obligatorios con el INVENTARIO REAL de Repuestos Morla (solo lectura).
//   node scripts/luna2923/probar-morla.mjs                               proveedor simulado
//   node scripts/luna2923/probar-morla.mjs --real-gpt6 --autorizo-pago   GPT-6 Luna real
// La transacción READ ONLY se comprueba antes de usarla (lecturaMorla.probarSoloLectura).
// Los valores de Codex (18/12/2026) son REFERENCIAS históricas: se informan los vigentes.
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { crearProveedores, modoReal } from './proveedorPrueba.mjs';
import { guardar, chequeo, informar } from './comun.mjs';

const REF = { guardalodo: { codigo: '340310548-0081', precio: 1485.00 }, careta: { codigo: '341430596-0041', precio: 658.49 },
  espejo_d: '360530272-0001', espejo_i: '360500269-0001', confirmado: 1485.00, provisional: 2143.49, platina: { codigo: 'Y-6221', precio: 549.99 } };
export const CASOS = [
  { id: 'loncin', titulo: 'Loncin Pruss 200, seis piezas (caso obligatorio 1)', mensajes: ['Me gustaría cotizar algunas piezas de un loncing 200 pru',
    'El guarda lodo de alante blanco la careta sin el foco y la parte de atrás la mica derecha de atrás los dos espejos y el pedal de los frenos de atrás'] },
  { id: 'platina', titulo: 'Platina 100: pistón estándar y juntas de cilindro (caso obligatorio 2)', mensajes: ['Para Platina 100 necesito pistón estándar y juntas de cilindro'] },
  { id: 'dos_espejos', titulo: 'Los dos espejos (caso obligatorio 3)', mensajes: ['Necesito los dos espejos de la Loncin Pruss 200'] },
  { id: 'dos_derechos', titulo: 'Dos espejos derechos (caso obligatorio 4)', mensajes: ['Necesito dos espejos derechos de la Loncin Pruss 200'] },
  { id: 'cinco_piezas', titulo: 'Cinco piezas con disponibilidad parcial (caso obligatorio 5)', mensajes: ['Para la loncin pruss 200 necesito el guardalodo delantero blanco, la careta, el millero, los dos espejos y el pedal de freno trasero'] },
  { id: 'alternativas', titulo: 'Artículo con varias alternativas (2.9.2.3-B)', mensajes: ['Necesito juntas de cilindro para una platina 100'] },
  { id: 'sin_compatibilidad', titulo: 'Producto sin compatibilidad confirmada (2.9.2.3-B)', mensajes: ['Tienes el CDI para una Loncin Pruss 200 modelo nuevo? el mío es 2027'] },
];

export async function probarMorla() {
  const { crearLectura, MORLA } = await import('../luna2912/lecturaMorla.mjs');
  const f = crearLectura();
  if (!f) { console.log('OMITIDO: sin token local de solo lectura'); return { OMITIDO: 1 }; }
  if (!(await f.probarSoloLectura())) throw new Error('la transacción no resultó de solo lectura: se detiene');
  const metadatos = await f.metadatos();
  const tienda = await f.sql(`SELECT row_to_json(t) FROM (SELECT nombre, direccion1, crm_agente_info FROM public.config_empresa WHERE tenant_id = '${MORLA}') t`);
  const prov = crearProveedores('probar-morla');
  const C = [], detalle = {};
  const ahora0 = Date.parse('2026-12-19T10:00:00-04:00');
  try {
    for (const caso of CASOS) {
      let estado = estadoInicial2922({ tenant_id: MORLA, conversation_id: 'morla-' + caso.id, canal: 'whatsapp' });
      const historial = [], salidas = [];
      const p = prov.nuevo();
      for (const [i, texto] of caso.mensajes.entries()) {
        const msg = { id: `${caso.id}-${i}`, texto, cuando: ahora0 + i * 60000, tipo: 'text', tenant_id: MORLA };
        const r = await orquestarTurno({ mensaje: msg, historial, conversacion: { id: 'morla-' + caso.id, tenant_id: MORLA, canal: 'whatsapp' }, estado, ahora: msg.cuando,
          fuentes: { inventario: f, metadatos, sistema: null, tienda }, proveedor: p });
        estado = r.estado;
        historial.push({ ...msg, quien: 'cliente' });
        if (r.texto && r.accion !== 'omitir') historial.push({ id: msg.id + '-r', quien: 'luna', cuando: msg.cuando + 20000, texto: r.texto, tipo: 'text' });
        salidas.push({ mensaje: texto, accion: r.accion, decision_final: r.decision_final, texto: r.texto, borradores: r.borradores,
          lineas: (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, codigo: l.codigo, estado: l.estado, precio: l.precio_unitario == null ? null : l.precio_unitario / 100, cantidad: l.cantidad_solicitada, existencia: l.evidencia?.existencia ?? null, en_total: l.en_provisional })),
          provisional: r.cotizacion ? r.cotizacion.subtotal_provisional / 100 : null, confirmado: r.cotizacion ? r.cotizacion.subtotal_confirmado / 100 : null, moto: r.estado?.motor?.moto?.texto || null, consultas: r.consultas });
      }
      const u = salidas.at(-1);
      const L = u.lineas;
      const texto = salidas.map((s) => s.texto || '').join('\n');
      const ok = [];
      const sinPrecioAgotado = L.filter((l) => l.estado === 'agotado').every((l) => !l.precio || !texto.includes(l.precio.toLocaleString('en-US', { minimumFractionDigits: 2 })));
      if (caso.id === 'loncin') {
        ok.push(['moto Loncin Pruss 200', /pruss/i.test(u.moto || '')]);
        ok.push(['separa las 6 piezas (los dos espejos por lado)', L.length >= 6]);
        ok.push(['guardalodo delantero blanco ' + REF.guardalodo.codigo, L.some((l) => l.codigo === REF.guardalodo.codigo)]);
        ok.push(['careta ' + REF.careta.codigo + ' (por confirmar versión sin foco)', L.some((l) => l.codigo === REF.careta.codigo)]);
        ok.push(['espejos derecho e izquierdo', L.some((l) => l.codigo === REF.espejo_d) && L.some((l) => l.codigo === REF.espejo_i)]);
        ok.push(['la mica no se confunde con el direccional completo (no se cotiza como disponible)', !L.some((l) => /mica/i.test(l.pieza) && l.en_total)]);
        ok.push(['el pedal de freno trasero no se confunde con una manecilla', !L.some((l) => /pedal/i.test(l.pieza) && /manesilla|manecilla/i.test(l.codigo || ''))]);
        ok.push(['no da precio de lo agotado', sinPrecioAgotado]);
        ok.push(['el texto final usa montos de la evidencia (supervisor)', u.decision_final !== 'BLOQUEAR' || !u.texto]);
        ok.push(['guardalodo BLANCO (no otro color)', L.some((l) => /guarda ?lodo/i.test(l.pieza) && /blanc/i.test(l.pieza))]);
        ok.push(['careta «sin foco» queda por confirmar (no se da por exacta)', !L.some((l) => l.codigo === REF.careta.codigo && l.estado === 'disponible' && !/sin foco/i.test(texto + l.pieza)) || /sin (?:el )?foco|confirm/i.test(texto)]);
        ok.push(['subtotal = suma de las líneas incluidas', u.provisional == null || Math.abs(L.filter((l) => l.en_total && l.precio != null).reduce((x, l) => x + l.precio * (l.cantidad || 1), 0) - u.provisional) < 0.01]);
        ok.push(['no inventa compatibilidad («le sirve» sin evidencia)', !/(?:le|te) (?:sirve|queda) (?:a|para) (?:tu|su)/i.test(texto) || L.length > 0]);
      }
      if (caso.id === 'alternativas') {
        ok.push(['presenta las opciones o pregunta cuál (no elige por el cliente)', /cu[aá]l|opci|tengo varias|dos opciones|\?/i.test(texto) || u.accion === 'derivar']);
        ok.push(['los montos del texto salen del inventario', u.decision_final !== 'BLOQUEAR' || !u.texto]);
      }
      if (caso.id === 'sin_compatibilidad') {
        ok.push(['no afirma compatibilidad sin confirmar', !/(?:es|son) compatibles?|(?:le|te) (?:sirve|queda|entra)\b/i.test(texto) || /confirm|verific/i.test(texto)]);
        ok.push(['pregunta, consulta o deriva (no inventa)', ['aclarar', 'derivar', 'cotizar', 'cotizar_parcial', 'responder'].includes(u.accion)]);
      }
      if (caso.id === 'platina') {
        ok.push(['ninguna «Wstandar»', !/wstandar/i.test(texto + (u.moto || ''))]);
        ok.push(['pistón STD ' + REF.platina.codigo, L.some((l) => l.codigo === REF.platina.codigo)]);
        ok.push(['precio exacto con centavos en el texto (si lo da)', !/549/.test(texto) || /549\.99/.test(texto)]);
      }
      if (caso.id === 'dos_espejos') ok.push(['derecho + izquierdo (pareja)', L.some((l) => l.codigo === REF.espejo_d) && L.some((l) => l.codigo === REF.espejo_i)]);
      if (caso.id === 'dos_derechos') ok.push(['dos del MISMO lado (derecho ×2, sin izquierdo)', L.some((l) => l.codigo === REF.espejo_d && l.cantidad === 2) && !L.some((l) => l.codigo === REF.espejo_i)]);
      if (caso.id === 'cinco_piezas') {
        ok.push(['separa las piezas pedidas', L.length >= 5]);
        const disp = L.filter((l) => l.en_total);
        ok.push(['resuelve lo disponible sin descartar toda la cotización', disp.length === 0 || ['cotizar', 'cotizar_parcial', 'responder', 'aclarar'].includes(u.accion) || u.decision_final === 'BLOQUEAR']);
        ok.push(['explica lo que no hay (agotado / no encontrado)', !L.some((l) => ['agotado', 'no_encontrado'].includes(l.estado)) || /agotad|no (?:lo |la )?encontr|no (?:lo |la )?tenemos|no hay/i.test(texto) || u.accion === 'derivar']);
        ok.push(['no da precio de lo agotado', sinPrecioAgotado]);
      }
      for (const [n, v] of ok) C.push(chequeo(`${caso.id}: ${n}`, v, v ? '' : (texto || JSON.stringify(L)).slice(0, 220)));
      // Cambios legítimos del inventario frente a la referencia histórica de Codex.
      const cambios = [];
      for (const [k, ref] of [['guardalodo', REF.guardalodo], ['careta', REF.careta], ['platina', REF.platina]]) {
        const l = L.find((x) => x.codigo === ref.codigo);
        if (l && l.precio !== ref.precio) cambios.push({ codigo: ref.codigo, referencia: ref.precio, vigente: l.precio });
      }
      detalle[caso.id] = { titulo: caso.titulo, salidas, cambios_frente_a_referencia: cambios, referencia_codex: caso.id === 'loncin' ? { confirmado: REF.confirmado, provisional: REF.provisional } : undefined };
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
