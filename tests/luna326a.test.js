// Luna 3.2.6-A — identidad exacta (T04), pasola ≠ CG y X1000 (T05), fotos, controles sobre lo que escribe el modelo, pendientes (§10) y
// seguridad: nada de esto puede enviar. Sin red, sin GPT, sin base.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { orquestarCanal } from '../supabase/functions/_shared/luna326/turno.mjs';
import { identificar, verificar, situacion } from '../supabase/functions/_shared/luna326/productos.mjs';
import { relacionDe, claseDicha, esMarcaRepuesto } from '../supabase/functions/_shared/luna326/catalogo.mjs';
import { revisarTexto, origenDe } from '../supabase/functions/_shared/luna326/controles.mjs';
import { tipoReal, abrirFotoCanal, agruparFotos } from '../supabase/functions/_shared/luna326/fotos.mjs';
import { leerMensaje, clasificarConversacion } from '../supabase/functions/_shared/luna326/pendientes.mjs';
import { fotosDelTurno } from '../supabase/functions/_shared/luna2924/produccion.mjs';
import { proveedorSimulado } from '../supabase/functions/_shared/luna2922/proveedores.mjs';
import { prepararMetadatos } from '../supabase/functions/_shared/luna29/moto.mjs';
import { plano } from '../supabase/functions/_shared/luna29/texto.mjs';
import { fuenteGrabada } from '../scripts/luna326/examen326.mjs';
import { correrCaso } from '../scripts/luna326a/correr326a.mjs';

const G = () => JSON.parse(readFileSync(new URL('../docs/evidencias/luna326a/inventario-grabado.json', import.meta.url), 'utf8'));
const ORIG = '310790507-0001', ALT = 'G1016-NG';
/** El inventario grabado con la existencia de una referencia cambiada (solo en memoria). */
function con(cambios) { const g = G(); for (const k of Object.keys(g.consultas)) if (k.startsWith('buscar|')) g.consultas[k] = g.consultas[k].map((f) => (f.codigo in cambios ? { ...f, existencia: cambios[f.codigo] } : f)); return g; }
async function t04(cambios, proveedor = proveedorSimulado()) { const g = con(cambios), faltan = []; const c = await correrCaso('T04', { fuente: fuenteGrabada(g, faltan), metadatos: g.metadatos, tienda: g.metadatos.tienda, proveedor }); return { u: c.turnos.filter((t) => t.accion).at(-1), faltan }; }
const dice = (u) => plano(u.texto || '');

describe('T04: identidad exacta', () => {
  it('la oferta histórica se identifica por la referencia, no por la moto ni el precio', async () => { const { u } = await t04({}); const h = u.canal.historico; expect(h.estado).toBe('identificado'); expect(h.producto.codigo).toBe(ORIG); expect(h.producto).toMatchObject({ precio_informado: 5600, existencia_anterior: 0, confirmacion: 'por_descripcion' }); expect(h.producto.mensaje_id).toBeTruthy(); });
  it('original en 0 y otra referencia disponible: dice que ESA sigue agotada y la otra va como opción por confirmar', async () => { const { u } = await t04({ [ORIG]: 0, [ALT]: 1 }); expect(u.canal.historico.situacion).toBe('agotado'); expect(dice(u)).toMatch(/agotad/); expect(dice(u)).toMatch(/otra opcion/); expect(dice(u)).toMatch(/reforzad/); });
  it('el original VUELVE a tener existencia y la otra referencia queda agotada: no puede decir que sigue agotado', async () => { const { u } = await t04({ [ORIG]: 3, [ALT]: 0 }); expect(u.canal.historico.situacion).toBe('disponible'); expect(dice(u)).not.toMatch(/(sigue|continua) agotad/); expect(u.canal.historico.hoy.existencia).toBe(3); });
  it('un texto del modelo que lo afirme en ese caso se rechaza con el motivo', () => {
    const c = { historico: { estado: 'identificado', producto: { codigo: ORIG }, hoy: { existencia: 3 }, agotado: true }, acepta: true, lineas: [], exploraciones: [{ k: 'amortiguador', filas: [{ codigo: 'G1016', existencia: 0, relacion: 'misma_moto', descripcion: 'x' }] }] };
    expect(revisarTexto('El amortiguador sigue agotado.', c).map((x) => x.tipo)).toContain('continuidad');
    expect(revisarTexto('El amortiguador sigue agotado.', { ...c, historico: { ...c.historico, hoy: { existencia: 0 } } })).toEqual([]);
  });
  it('si no se sabe cuál era, no se usa otra referencia agotada como sustituto', () => {
    const c = { historico: { estado: 'ambiguo', producto: null, agotado: true }, acepta: true, lineas: [], exploraciones: [] };
    expect(revisarTexto('Lo verifiqué: sigue agotado.', c).map((x) => x.tipo)).toContain('continuidad');
    expect(revisarTexto('Falta verificar cuál era exactamente el que te mencionamos.', c)).toEqual([]);
  });
  it('ni el precio solo ni la moto sola identifican', () => {
    const meta = { palabras: new Set(['loncin', 'pruss', 'amortiguador']) }, filas = [{ codigo: 'A', descripcion: 'AMORTIGUADOR LONCIN PRUSS NEGRO', precio: 5600 }, { codigo: 'B', descripcion: 'AMORTIGUADOR LONCIN PRUSS ROJO', precio: 100 }];
    expect(identificar({ texto: 'Ese está en RD$ 5,600', candidatas: filas, meta }).estado).toBe('no_identificado');
    expect(identificar({ texto: 'El de Loncin Pruss está agotado', candidatas: filas, meta }).estado).toBe('ambiguo');
    expect(identificar({ texto: 'El B está agotado', candidatas: filas, meta })).toMatchObject({ estado: 'identificado', producto: { codigo: 'B', certeza: 'alta' } });
  });
  it('si el código desaparece del inventario no se sustituye por uno parecido', async () => { const hoy = await verificar({ buscar: async () => [{ codigo: 'G1016-NG', existencia: 1, precio: 1 }] }, { codigo: 'G1016' }); expect(hoy).toBe(null); expect(situacion({ estado: 'identificado', producto: { codigo: 'G1016' }, hoy })).toBe('falta_verificar_existencia'); });
});

describe('T05: pasola, X1000 y fotos', () => {
  const leva = { descripcion: 'EJE LEVAS CG200 RACING 3 PCS X1000 ORIGINAL', marca_nombre: 'X1000', modelo_nombre: 'CG200' };
  it('X1000 es la marca del repuesto y una leva de CG200 es de otro tipo de moto', () => { expect(esMarcaRepuesto('X1000')).toBe(true); expect(claseDicha('De pasola x1000')).toBe('pasola'); expect(relacionDe(leva, { marca: 'X1000' }, 'pasola')).toBe('otra_clase'); expect(relacionDe(leva, { marca: 'X1000' })).toBe('misma_marca_de_repuesto'); expect(relacionDe({ descripcion: 'EJE LEVA GY6 125', modelo_nombre: 'GY6' }, { marca: 'X1000' }, 'pasola')).toBe('misma_clase'); });
  it('ofrecer la CG200 o darla por agotada se rechaza', () => { const c = { clase: 'pasola', lineas: [], exploraciones: [{ k: 'leva', filas: [{ codigo: 'GNE0894', descripcion: leva.descripcion, modelo: 'CG200', existencia: 0, relacion: 'otra_clase' }] }] };
    expect(revisarTexto('¿La tuya es CG200?', c).map((x) => x.tipo)).toContain('otro_tipo_de_moto'); expect(revisarTexto('La leva está agotada.', c).map((x) => x.tipo)).toContain('agotado_ajeno'); expect(revisarTexto('¿Qué marca y cilindraje es tu pasola?', c)).toEqual([]); });
  it('no pide otra foto igual, pero sí un dato concreto', () => { const c = { fotos: { hay: true, vistas: false } }; expect(revisarTexto('Mándame otra foto.', c).map((x) => x.tipo)).toEqual(['repite_foto']); expect(revisarTexto('¿Tiene algún código grabado? Mándame una foto de ese número.', c)).toEqual([]); expect(revisarTexto('En la foto se ve una leva.', c).map((x) => x.tipo)).toEqual(['finge_foto']); });
  it('las tres fotos son una sola solicitud: componentes y pieza completa', () => { const f = (id, s) => ({ id, clase: 'foto', cuando: s * 1000 }), g = agruparFotos([f('a', 0), f('b', 0), f('c', 72), { id: 'd', clase: 'texto', texto_cliente: 'Te mande separado y como viene', cuando: 145e3 }], { pieza: 'Leva' }); expect(g).toMatchObject({ cantidad: 3, relacion: 'componentes_y_pieza_completa', misma_solicitud: true }); expect(agruparFotos([f('a', 0), f('b', 1)]).relacion).toBe('sin_confirmar'); });
  it('WebP con nombre .jpg: se manda con su tipo real; lo que no es imagen no pasa', async () => {
    const webp = 'data:image/jpeg;base64,' + btoa('RIFF\x00\x00\x00\x00WEBPVP8 ' + 'x'.repeat(40));
    expect(await abrirFotoCanal('u', { abrir: async () => webp })).toMatch(/^data:image\/webp;/); expect(await abrirFotoCanal('u', { abrir: async () => 'data:image/jpeg;base64,' + btoa('<html>no es una foto, es una página</html>') })).toBe(null);
    expect(await abrirFotoCanal('u', { abrir: async () => null })).toBe(null); expect(tipoReal(Uint8Array.from([0xff, 0xd8, 0xff]))).toBe('image/jpeg');
  });
  it('las tres se analizan UNA vez, se recuerdan y no se repiten (visión simulada)', async () => { let n = 0; const filas = ['a', 'b', 'c'].map((id) => ({ id, sender_type: 'user', message_type: 'image', media_url: 'https://media.zernio.com/x.jpg', created_at: new Date(1e12).toISOString() })), analizar = async () => { n++; return { es_pieza: true, pieza: 'leva', certeza: 'media' }; };
    const r = await fotosDelTurno({ filas, estado: null, ahora: 1e12 + 1000, analizar, maximo: 3 }); expect(r.fotos.filter((f) => f.estado === 'analizada').length).toBe(3); await fotosDelTurno({ filas, estado: { fotos_produccion: r.vistas }, ahora: 1e12 + 2000, analizar, maximo: 3 }); expect(n).toBe(3);
    n = 0; await fotosDelTurno({ filas, estado: null, ahora: 1e12 + 1000, analizar }); expect(n).toBe(2); // WhatsApp: sin cambios
  });
});

describe('video aprobado: el producto exacto y el inventario de hoy', () => {
  const turno = async (codigos, texto = 'Que precio tiene?', stock = null) => { const g = G(), f0 = fuenteGrabada(g, []), todos = Object.values(g.consultas).flat(), v = { id: 'a', quien: 'cliente', texto: '📎 Video compartido', cuando: 1e6, tipo: 'unknown', media_url: 'https://www.tiktok.com/player/v1/9000000003000' };
    const inventario = { ...f0, buscar: async (a) => { const c = codigos.find((x) => x.toLowerCase() === String(a.termino || '').toLowerCase()); return c ? todos.filter((x) => x?.codigo === c).slice(0, 1).map((x) => (stock === null ? x : { ...x, existencia: stock })) : f0.buscar(a); } };
    return orquestarCanal({ mensaje: texto ? { id: 'b', texto, cuando: 2e6, tipo: 'text', tenant_id: 't' } : { ...v, id: 'b', cuando: 2e6 }, historial: texto ? [v] : [], conversacion: { id: 'c', tenant_id: 't', canal: 'tiktok' }, ahora: 2.1e6, fuentes: { inventario, metadatos: g.metadatos, tienda: g.metadatos.tienda, sistema: null, conocimiento: null }, opciones: { revisionEnvio: true }, proveedor: proveedorSimulado() },
      { canal: 'tiktok', videos: { asociaciones: async () => codigos.map((codigo) => ({ tenant_id: 't', canal: 'tiktok', estado: 'aprobada', codigo, pieza: 'aro' })) } }); };
  it('el código entra como producto aunque parezca una moto (X-1454) o no tenga guion (RM718)', async () => { for (const [c, p] of [['X-1454', 164000], ['RM718', 140000]]) for (const t of ['Que precio tiene?', '']) { const l = (await turno([c], t)).cotizacion.lineas; expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ codigo: c, estado: 'disponible', precio_unitario: p }); } });
  it('usa la existencia de HOY: si está en 0 no lo cotiza', async () => { const r = await turno(['X-1454'], 'Que precio tiene?', 0); expect(r.cotizacion.lineas[0]).toMatchObject({ codigo: 'X-1454', estado: 'agotado', en_provisional: false }); expect(r.texto || '').not.toMatch(/RD\$/); });
  it('varios productos aprobados: pregunta cuál, sin elegir ni dar precio', async () => { const r = await turno(['X-1454', 'RM718']); expect(r.texto).toMatch(/Cuál te interesa/); expect(r.texto).not.toMatch(/RD\$/); });
});
describe('quién escribió la respuesta', () => {
  const base = { borradores: [{ respuesta: 'Uno.' }, { respuesta: 'Dos.' }] };
  it('se distingue modelo, regenerada, agregado, código y omisión', () => { expect(origenDe({ r: base, final: 'Uno.' })).toBe('modelo'); expect(origenDe({ r: base, final: 'Dos.' })).toBe('modelo_regenerada'); expect(origenDe({ r: base, final: 'Estamos en X. Dos.' })).toBe('modelo_con_agregado_del_codigo'); expect(origenDe({ r: base, final: 'Otra', corregido: { sustituida: true } })).toBe('sustituida_por_codigo'); expect(origenDe({ r: { sin_modelo: true }, final: null })).toBe('omision_sin_modelo'); });
  it('una respuesta segura del modelo NO se reemplaza y una insegura vuelve con el motivo antes de usar el texto del código', async () => {
    const guion = (textos) => { const s = proveedorSimulado(), vistos = []; let n = 0; return { ...s, modelo: 'simulado', interpretar: (f) => s.interpretar(f), redactar: async (f, i, e, b) => { vistos.push(b); return { accion: 'derivar', respuesta: textos[Math.min(n++, textos.length - 1)], afirmaciones: [], resumen_interno: 'x' }; }, vistos }; };
    // primer elemento: turno 1 (sin relación); del segundo en adelante: «Si por favor»
    const bien = 'Revisé y ese amortiguador sigue agotado. Le paso tu solicitud al equipo para ver qué otra opción hay.', p1 = guion(['Déjame verificar el amortiguador reforzado con el equipo.', bien]);
    const a = await t04({}, p1); expect(a.u.texto).toBe(bien); expect(a.u.origen_texto).toBe('modelo');
    const p2 = guion(['Déjame verificar el amortiguador reforzado con el equipo.', 'Ese amortiguador sigue agotado, se lo paso al equipo.', 'Ese amortiguador ya tiene existencia; se lo paso al equipo para confirmarte.']);
    const b = await t04({ [ORIG]: 3, [ALT]: 0 }, p2); expect(b.u.origen_texto).toBe('modelo_regenerada'); expect(p2.vistos.flat().some((x) => /HOY tiene existencia/.test(x.motivo))).toBe(true);
  });
});

describe('§10 pendientes', () => {
  const H = (...ms) => ms.map(([quien, texto], i) => ({ id: 'm' + i, quien, texto, tipo: 'text', cuando: i * 60000 }));
  const lee = (...ms) => { const h = H(...ms); return leerMensaje(h.at(-1), h.slice(0, -1)); };
  const antes = [['cliente', 'Precio de la goma 90/90-18'], ['vendedor', 'RD$ 2,000']];
  it('«Ok gracias, yo vivo en Santo Domingo Este pero yo le estaré tirando más adelante» se despide', () => { const h = H(...antes, ['cliente', 'Ok gracias, yo vivo en Santo Domingo Este pero yo le estaré tirando más adelante']); expect(leerMensaje(h.at(-1), h.slice(0, -1))).toMatchObject({ clase: 'despedida', abre: false }); expect(clasificarConversacion(h, { ahora: 10 * 3600e3 }).abierta).toBe(false); });
  for (const [t, ctx, clase, abre] of [['Gracias', antes, 'agradecimiento', false], ['Gracias', [['cliente', 'Precio del aro'], ['luna', '¿Te ayudo en algo más?']], 'agradecimiento', false], ['Sí, por favor', [['cliente', 'Precio del aro'], ['luna', 'Está agotado. ¿Quieres que verifiquemos?']], 'aceptacion', true], ['2026', [['cliente', 'Quiero un juego'], ['luna', '¿De qué año es?']], 'respuesta', true],
    ['¿Y dónde la consigo?', antes, 'solicitud', true], ['Ok gracias, ¿y cuánto cuesta el envío?', antes, 'solicitud', true], ['Mañana paso, ¿a qué hora abren?', antes, 'solicitud', true], ['👍', antes, 'reaccion', false], ['es la negra', antes, 'detalle', true]]) it(`«${t}» → ${clase}`, () => expect(lee(...ctx, ['cliente', t])).toMatchObject({ clase, abre }));
});

describe('§14 seguridad', () => {
  it('el turno no conoce ningún transporte y una respuesta de otra empresa se detiene', async () => { const r = await orquestarCanal({ mensaje: { id: 'x', texto: 'hola', tenant_id: 'B', cuando: 1 }, historial: [], conversacion: { id: 'c', tenant_id: 'A', canal: 'tiktok' }, fuentes: {}, proveedor: null }, { canal: 'tiktok' }); expect(r.bloqueo).toBe('seguridad'); });
  it('ningún módulo del canal importa ni llama un envío', () => { for (const f of ['turno', 'controles', 'productos', 'catalogo', 'fotos', 'videos', 'pendientes', 'bandeja']) expect(readFileSync(new URL(`../supabase/functions/_shared/luna326/${f}.mjs`, import.meta.url), 'utf8')).not.toMatch(/meta-send-queued|zernio\.com\/|graph\.facebook|functions\.invoke|\bfetch\(/); });
  it('metadatos preparados sin marcas raras', () => expect(prepararMetadatos(G().metadatos).marcas.length).toBeGreaterThan(5));
});

describe('con una persona atendiendo: sugerencia interna, nunca envío', () => {
  const base = async (textos) => { const g = G(), s = proveedorSimulado(); let n = 0; const m = [{ id: 'a', quien: 'cliente', texto: 'Venden repuestos para platina 125', cuando: 0, tipo: 'text' }, { id: 'b', quien: 'vendedor', texto: 'Si tenemos', cuando: 60e3, tipo: 'text' }];
    return orquestarCanal({ mensaje: { id: 'c', quien: 'cliente', texto: 'Liderazgo delantero que precio', cuando: 120e3, tipo: 'text', tenant_id: 'A' }, historial: m, conversacion: { id: 'c', tenant_id: 'A', canal: 'tiktok' }, ahora: 160e3, fuentes: { inventario: fuenteGrabada(g, []), metadatos: g.metadatos, tienda: g.metadatos.tienda, sistema: null, conocimiento: null },
      opciones: { revisionEnvio: true }, proveedor: { ...s, interpretar: (f) => s.interpretar(f), redactar: async () => textos[Math.min(n++, textos.length - 1)] } }, { canal: 'tiktok' }); };
  const buena = { accion: 'aclarar', respuesta: '¿A qué pieza te refieres con «liderazgo delantero»?', afirmaciones: [], resumen_interno: null }, calla = { accion: 'omitir', respuesta: null, afirmaciones: [], resumen_interno: null };
  it('lo que escribe el modelo queda como sugerencia y al cliente no le sale nada', async () => { const r = await base([buena]); expect(r.accion).toBe('omitir'); expect(r.texto).toBe(null); expect(r.sugerencia_interna.texto).toBe(buena.respuesta); expect(r.origen_texto).toBe('modelo'); });
  it('si el modelo calla se le pide la sugerencia una vez', async () => { const r = await base([calla, buena]); expect(r.sugerencia_interna.texto).toBe(buena.respuesta); expect(r.origen_texto).toBe('modelo_regenerada'); });
  it('«X1000» no se lee como cantidad en el canal', async () => { const { supervisarTurno } = await import('../supabase/functions/_shared/luna2922/supervisor.mjs'); const f = (contexto) => supervisarTurno({ redaccion: { accion: 'aclarar', respuesta: '¿Tu X1000 es CG250?' }, interpretacion: { intencion: 'producto' }, ficha: {}, evidencias: [{ herramienta: 'motor_comercial', estado: 'ok', datos: { cotizacion: { lineas: [{ nombre: 'Culata', cantidad: 1 }] } } }], contexto }).bloqueos.some((b) => /cantidad/.test(b.motivo)); expect(f({ marcaMoto: 'X1000' })).toBe(false); expect(f({})).toBe(true); });
});
