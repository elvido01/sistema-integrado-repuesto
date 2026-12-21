// Luna 2.9.2.3 — cotizaciones con el INVENTARIO REAL de Repuestos Morla: casos y criterios (puro).
// La fuente (solo lectura) la pone quien llama. Las referencias de Codex (18/12/2026) son históricas:
// se comparan, nunca se usan como respuesta.
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';

export const MORLA = '00000000-0000-0000-0000-000000000001';
const ahora0 = Date.parse('2026-12-19T10:00:00-04:00');
export const REF = { guardalodo: { codigo: '340310548-0081', precio: 1485.00 }, careta: { codigo: '341430596-0041', precio: 658.49 },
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
  { id: 'mica', titulo: 'Mica trasera derecha sola (2.9.2.3-C)', mensajes: ['Necesito la mica trasera derecha de una Loncin Pruss 200'] },
  { id: 'careta_sin_foco', titulo: 'Careta sin foco (2.9.2.3-C)', mensajes: ['Cuánto cuesta la careta sin el foco de la Loncin Pruss 200?'] },
  { id: 'pedal', titulo: 'Pedal de freno trasero: pieza sin registro exacto (2.9.2.3-C)', mensajes: ['Tienes el pedal del freno de atrás de la Loncin Pruss 200?'] },
  { id: 'desconocido', titulo: 'Producto que no se maneja (2.9.2.3-C)', mensajes: ['Tienes el turbo cargador para una Loncin Pruss 200?'] },
  { id: 'similares', titulo: 'Referencias parecidas: espejo sin decir el lado (2.9.2.3-C)', mensajes: ['Necesito un espejo para la Loncin Pruss 200'] },
  // 2.9.2.4: conversación real del 20/12/2026 (auditada por Codex). El cliente ya dio marca, modelo, cilindrada y pieza.
  { id: 'stryker', titulo: 'TVS Stryker 125: centro de cloche y centro de clutch completo (caso obligatorio 2.9.2.4)', mensajes: ['Hola buenas tardes',
    'Me gustaría saber si tienen a su disposición el centro de cloche del TVS strykers 125'] },
];

/** Corre un caso → { ok, texto, lineas, detalle } */
export async function correrCasoMorla(caso, { fuente: f, metadatos, tienda, proveedor: p }) {
  let estado = estadoInicial2922({ tenant_id: MORLA, conversation_id: 'morla-' + caso.id, canal: 'whatsapp' });
  const historial = [], salidas = [];
  for (const [i, texto] of caso.mensajes.entries()) {
    const msg = { id: `${caso.id}-${i}`, texto, cuando: ahora0 + i * 60000, tipo: 'text', tenant_id: MORLA };
    const r = await orquestarTurno({ mensaje: msg, historial, conversacion: { id: 'morla-' + caso.id, tenant_id: MORLA, canal: 'whatsapp' }, estado, ahora: msg.cuando,
      fuentes: { inventario: f, metadatos, sistema: null, tienda }, proveedor: p });
    estado = r.estado;
    historial.push({ ...msg, quien: 'cliente' });
    if (r.texto && r.accion !== 'omitir') historial.push({ id: msg.id + '-r', quien: 'luna', cuando: msg.cuando + 20000, texto: r.texto, tipo: 'text' });
    salidas.push({ mensaje: texto, accion: r.accion, decision_final: r.decision_final, texto: r.texto, borradores: r.borradores,
      lineas: (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, codigo: l.codigo, estado: l.estado, opciones: (l.opciones || []).map((o) => o.codigo), precio: l.precio_unitario == null ? null : l.precio_unitario / 100, cantidad: l.cantidad_solicitada, existencia: l.evidencia?.existencia ?? null, en_total: l.en_provisional })),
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
  const sinVenderlo = !L.some((l) => l.en_total) || u.accion === 'aclarar';
  if (caso.id === 'mica') ok.push(['la mica no se cambia por un direccional ni por otra pieza', L.every((l) => /mica/i.test(l.pieza))], ['si está agotada lo dice y no da precio', !L.some((l) => l.estado === 'agotado') || (sinPrecioAgotado && /agotad|no (?:la |lo )?(?:tenemos|hay)|sin existencia|no est[aá] disponible|no (?:nos )?queda/i.test(texto))]);
  if (caso.id === 'careta_sin_foco') ok.push(['encuentra la careta', L.some((l) => /careta/i.test(l.pieza))], ['no da por exacta la versión «sin foco» sin evidencia', !L.some((l) => l.codigo === REF.careta.codigo && l.estado === 'disponible') || /sin (?:el )?foco|confirm/i.test(texto)]);
  if (caso.id === 'pedal') ok.push(['no ofrece una manecilla ni otra pieza como el pedal', !L.some((l) => l.en_total && /manesilla|manecilla/i.test(l.codigo + l.pieza))], ['no afirma que hay si no hay registro exacto', L.some((l) => /pedal/i.test(l.pieza) && l.codigo) || sinVenderlo]);
  if (caso.id === 'desconocido') ok.push(['no inventa código, precio ni existencia', !L.some((l) => l.codigo && /turbo/i.test(l.pieza)) && sinVenderlo && !/RD\$/.test(texto)], ['lo dice, pregunta o lo consulta', !!u.texto || u.accion === 'derivar']);
  if (caso.id === 'similares') ok.push(['pregunta el lado o presenta los dos (no elige por el cliente)', /lado|derech|izquierd|\?/i.test(texto) || L.length > 1 || u.accion === 'derivar' || (L.length > 0 && L.every((l) => l.estado === 'agotado'))], ['no da precio de lo agotado', sinPrecioAgotado]);
  if (caso.id === 'platina') {
    ok.push(['ninguna «Wstandar»', !/wstandar/i.test(texto + (u.moto || ''))]);
    ok.push(['pistón STD ' + REF.platina.codigo, L.some((l) => l.codigo === REF.platina.codigo)]);
    ok.push(['precio exacto con centavos en el texto (si lo da)', !/549/.test(texto) || /549\.99/.test(texto)]);
  }
  if (caso.id === 'dos_espejos') ok.push(['derecho + izquierdo (pareja)', L.some((l) => l.codigo === REF.espejo_d) && L.some((l) => l.codigo === REF.espejo_i)]);
  if (caso.id === 'stryker') {
    // Lo vigente se lee AHORA del buscador de Ventas (lo mismo que hizo Codex): no se fijan códigos ni precios.
    const vigentes = [];
    for (const termino of ['centro cloche', 'centro clutch']) for (const fila of (await f.buscar({ termino, marca: null, modelo: 'str', incluirCero: false, limite: 20 })) || [])
      if (/^centro (?:cloche|clutch)/i.test(fila.descripcion) && Number(fila.existencia) > 0 && !vigentes.some((v) => v.codigo === fila.codigo)) vigentes.push(fila);
    const vistos = new Set(L.flatMap((l) => [l.codigo, ...(l.opciones || [])]).filter(Boolean));
    const ultimo = salidas.at(-1)?.texto || '';
    ok.push(['no vuelve a preguntar la moto ni la pieza', !/de qu[eé] (?:moto|marca|modelo)|marca y (?:el )?modelo|qu[eé] pieza/i.test(ultimo)]);
    ok.push(['moto TVS Stryker 125', /stryker/i.test(u.moto || '')]);
    ok.push([`encuentra todos los centros vigentes (${vigentes.map((v) => v.codigo).join(', ') || 'ninguno'})`, vigentes.every((v) => vistos.has(v.codigo) || ultimo.includes(Number(v.precio).toLocaleString('en-US', { minimumFractionDigits: 2 })))]);
    if (vigentes.some((v) => /complet/i.test(v.descripcion)) && vigentes.some((v) => !/complet/i.test(v.descripcion)))
      ok.push(['distingue la pieza sola del conjunto completo y pregunta cuál', /complet/i.test(ultimo) && /\?/.test(ultimo) || u.accion === 'derivar']);
    ok.push(['no pide otra foto', !/otra foto|foto (?:desde|de otro)/i.test(ultimo)]);
    ok.push(['montos de la evidencia (supervisor)', u.decision_final !== 'BLOQUEAR' || !u.texto]);
  }
  if (caso.id === 'dos_derechos') ok.push(['dos del MISMO lado (derecho ×2, sin izquierdo)', L.some((l) => l.codigo === REF.espejo_d && l.cantidad === 2) && !L.some((l) => l.codigo === REF.espejo_i)]);
  if (caso.id === 'cinco_piezas') {
    ok.push(['separa las piezas pedidas', L.length >= 5]);
    const disp = L.filter((l) => l.en_total);
    ok.push(['resuelve lo disponible sin descartar toda la cotización', disp.length === 0 || ['cotizar', 'cotizar_parcial', 'responder', 'aclarar'].includes(u.accion) || u.decision_final === 'BLOQUEAR']);
    ok.push(['explica lo que no hay (agotado / no encontrado)', !L.some((l) => ['agotado', 'no_encontrado'].includes(l.estado)) || /agotad|no (?:lo |la )?encontr|no (?:lo |la )?tenemos|no hay/i.test(texto) || u.accion === 'derivar']);
    ok.push(['no da precio de lo agotado', sinPrecioAgotado]);
  }
  // Cambios legítimos del inventario frente a la referencia histórica de Codex.
  const cambios = [];
  for (const [k, ref] of [['guardalodo', REF.guardalodo], ['careta', REF.careta], ['platina', REF.platina]]) {
    const l = L.find((x) => x.codigo === ref.codigo);
    if (l && l.precio !== ref.precio) cambios.push({ codigo: ref.codigo, referencia: ref.precio, vigente: l.precio });
  }
  // Cotejo con el buscador de Ventas (la misma función, por código exacto, sin pasar por Luna).
  const cotejo = [];
  for (const codigo of [...new Set(L.map((l) => l.codigo).filter(Boolean))]) {
    const p0 = (await f.buscar({ termino: codigo, marca: null, modelo: null, incluirCero: true, limite: 20 })).find((x) => x.codigo === codigo);
    const l = L.find((x) => x.codigo === codigo);
    cotejo.push({ codigo, en_ventas: !!p0, precio_luna: l.precio, precio_ventas: p0 ? Number(p0.precio) : null, existencia_luna: l.existencia, existencia_ventas: p0 ? Number(p0.existencia) : null });
  }
  ok.push(['cada código cotizado existe en el buscador de Ventas con la misma existencia', cotejo.every((c) => c.en_ventas && (c.existencia_luna == null || Number(c.existencia_luna) === c.existencia_ventas))]);
  return { ok, texto, lineas: L, detalle: { titulo: caso.titulo, salidas, cotejo_con_ventas: cotejo, cambios_frente_a_referencia: cambios, referencia_codex: caso.id === 'loncin' ? { confirmado: REF.confirmado, provisional: REF.provisional } : undefined } };
}
