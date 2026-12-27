// Luna 3.2.3-A — preferencias con negación y por pieza, confirmaciones breves y protección del modelo de la moto.
// Sin red ni GPT. Inventario FALSO en memoria (DATOS SINTÉTICOS: códigos, precios y existencias inventados).
// A1 preferencias · A2 confirmaciones breves · A3 modelos. A4 (inventario real de Morla) está en scripts/luna323a/deterministas.mjs.
import { describe, it, expect } from 'vitest';
import { atenderTurno, VERSION_MOTOR } from '../supabase/functions/_shared/luna29/motor.mjs';
import { detectarMoto, prepararMetadatos } from '../supabase/functions/_shared/luna29/moto.mjs';
import { leerPreferencia, leerPreferencias, actualizarPreferencia, permiteAdaptar } from '../supabase/functions/_shared/luna29/alternativas.mjs';
import { decidirOmision } from '../supabase/functions/_shared/luna2922/omision.mjs';
import { supervisarTurno } from '../supabase/functions/_shared/luna2922/supervisor.mjs';
import { contradiccionVisual } from '../supabase/functions/_shared/luna2922/contexto.mjs';
import { VERSION_LUNA } from '../supabase/functions/_shared/luna2924/auditoria.mjs';
import { VERSION_PRODUCCION } from '../supabase/functions/_shared/luna2924/produccion.mjs';
import { plano } from '../supabase/functions/_shared/luna29/texto.mjs';

const E = 'empresa-prueba-323a';
const fila = (codigo, descripcion, existencia, precio, marca = 'ZUM', modelo = '') => ({ id: 'id-' + codigo, tenant_id: E, codigo, descripcion, existencia, precio, marca_nombre: marca, modelo_nombre: modelo,
  presentaciones: [{ tipo: 'UND - Unidad', precio1: precio, cantidad: 1 }] });
const FILAS = [
  fila('T-TAP', 'TAPON TANQUE GASOLINA UNIVERSAL', 9, 150, 'GENERICO'),
  fila('T-FOR', 'FORRO DE TANQUE NEGRO', 4, 300, 'GENERICO'),
  fila('T-AB1', 'TANQUE GASOLINA AB100 ROJO ZUM', 2, 4000, 'ZUM', 'AB100'),
  fila('T-LX1', 'TANQUE GASOLINA LX150 ROJO', 1, 4500, 'ZUM', 'LX150'),
  fila('E-AB1', 'ESPEJO AB100 PAR', 3, 350, 'ZUM', 'AB100'),
];
const metadatos = { marcas: ['ZUM', 'GENERICO', 'TVS'], modelos: ['AB100', 'CX200', 'LX150', 'CG125', 'CG150', 'KA150', 'STRYKER 125', 'SPORT 125', 'PRUSS 250'] };
const buscarDe = (filas, log = []) => async ({ termino, marca, modelo }) => {
  log.push([plano(termino || ''), marca || null, modelo || null].join('|'));
  const ws = plano(termino || '').split(' ').filter(Boolean);
  return filas.filter((f) => ws.every((w) => (' ' + plano(f.descripcion) + ' ').includes(' ' + w)) && (!marca || plano(f.marca_nombre) === plano(marca))
    && (!modelo || plano(f.modelo_nombre).replace(/ /g, '').includes(plano(modelo).replace(/ /g, '')))).map((f) => ({ ...f, total_count: 1 }));
};
async function conversar(mensajes, { filas = FILAS, log = [] } = {}) {
  let estado = null, r = null; const turnos = [];
  for (const [i, m] of mensajes.entries()) { r = await atenderTurno({ mensaje: m, estado, fuente: { buscar: buscarDe(filas, log) }, metadatos, empresa: E, ahora: 1e12 + i * 60000 }); estado = r.estado; turnos.push(r); }
  return { r, estado, turnos, log };
}
const etq = (t) => leerPreferencia(t);

describe('3.2.3-A — versión', () => {
  it('motor, producción y auditoría dicen luna-3.2.3-A', () => {
    expect(VERSION_MOTOR).toBe('luna-3.2.3-A'); expect(VERSION_PRODUCCION).toBe('luna-3.2.3-A'); expect(VERSION_LUNA).toBe('luna-3.2.3-A');
  });
});

describe('A1 — preferencias: negación, aceptación y frases mixtas', () => {
  const RECHAZOS = ['No quiero uno adaptable', 'No acepto adaptables', 'No quiero adaptar nada', 'No me sirve uno adaptado', 'No quiero inventos',
    'No quiero modificar el motor', 'No quiero hacerle modificaciones', 'No quiero uno de otro motor', 'No me interesa uno parecido', 'Solamente quiero el original',
    'Tiene que ser el mismo', 'No quiero uno universal', 'Nada que tenga que adaptar', 'No quiero tener que soldar ni modificar nada'];
  it.each(RECHAZOS)('«%s» no autoriza adaptar', (t) => {
    const p = leerPreferencias(t);
    expect(p).not.toBeNull();
    expect(etq(t)).toBe('solo_exacta');
    expect(permiteAdaptar(p)).toBe(false);
  });
  const ACEPTA = [['Puede ser adaptable', 'adaptable'], ['Uno similar me funciona', 'adaptable'], ['Aunque no sea original', 'equivalente_directo'],
    ['Puede ser de otro motor si le sirve', 'adaptable'], ['Uno que se le pueda adaptar', 'adaptable'], ['No importa si no es original', 'equivalente_directo'],
    ['No tengo problema con que sea adaptable', 'adaptable'], ['Si aparece uno parecido también me funciona', 'adaptable'], ['Puede ser genérico', 'equivalente_directo'],
    ['Me funciona uno universal', 'equivalente_directo']];
  it.each(ACEPTA)('«%s» → %s', (t, esperado) => { expect(etq(t)).toBe(esperado); });
  it('«no tiene que ser original» acepta equivalente pero NO autoriza modificar', () => {
    const p = leerPreferencias('No tiene que ser original, pero no quiero modificar nada');
    expect(p).toMatchObject({ original: false, equivalente: true, adaptacion: false });
    expect(etq('No tiene que ser original, pero no quiero modificar nada')).toBe('equivalente_directo');
  });
  it('original primero; adaptable solo si no aparece', () => {
    const p = leerPreferencias('Quiero el original, pero si no aparece puede ser uno adaptable');
    expect(p).toMatchObject({ original: true, adaptacion: true, condicion: 'si_no_hay_original' });
  });
  it('rechaza adaptar pero acepta otra marca de instalación directa', () => {
    expect(leerPreferencias('No quiero uno adaptable, pero puede ser de otra marca si le sirve igual')).toMatchObject({ adaptacion: false, equivalente: true });
    expect(leerPreferencias('Puede ser de otra marca pero que le sirva sin modificar nada')).toMatchObject({ adaptacion: false, equivalente: true });
  });
  it('cambio de opinión: lo que contó antes no cuenta; manda lo último', () => {
    const p = leerPreferencias('Antes te dije que podía ser adaptable, pero mejor búscame el original');
    expect(p.adaptacion).toBeNull(); expect(p.original).toBe(true);
    const e = {};
    actualizarPreferencia(e, 'Puede ser adaptable', 1, ['a']);
    expect(permiteAdaptar(e.preferencias_pieza.a)).toBe(true);
    const r = actualizarPreferencia(e, 'Antes te dije que podía ser adaptable, pero mejor búscame el original', 2, ['a']);
    expect(r.cambio).toBe(true); expect(r.preferencia).toBe('solo_exacta');
    expect(permiteAdaptar(e.preferencias_pieza.a)).toBe(false);
    expect(e.preferencias_pieza.a.historial.at(-1).alternativa).toBe('adaptable');
  });
  it('restricciones: soldar y cortar se guardan aunque luego acepte adaptar', () => {
    const e = {};
    actualizarPreferencia(e, 'si no aparece el original también pueden revisar uno parecido que se le pueda adaptar', 1, ['a']);
    actualizarPreferencia(e, 'No quiero tener que soldar ni cortar nada', 2, ['a']);
    expect(e.preferencias_pieza.a.restricciones).toEqual(['sin_soldar', 'sin_cortar']);
    expect(permiteAdaptar(e.preferencias_pieza.a)).toBe(true);
  });
  it('mensajes sin preferencia no la activan', () => {
    for (const t of ['Necesito el tanque', 'Si', 'tengo la marca y el modelo', 'cuanto cuesta', 'gracias']) expect(leerPreferencias(t)).toBeNull();
  });
  it('por pieza: lo dicho de una pieza no pasa a otra de la misma cotización', () => {
    const e = {};
    actualizarPreferencia(e, 'el tanque puede ser adaptable', 1, ['tanque']);
    actualizarPreferencia(e, 'el espejo tiene que ser el original', 2, ['espejo']);
    expect(permiteAdaptar(e.preferencias_pieza.tanque)).toBe(true);
    expect(permiteAdaptar(e.preferencias_pieza.espejo)).toBe(false);
    expect(e.preferencias_pieza.tanque.alternativa).toBe('adaptable');
  });
  it('conversación: rechaza adaptar → no se ofrecen alternativas ni «uno parecido»; luego acepta → se investigan', async () => {
    const { turnos } = await conversar(['necesito el tanque para una zum qx150', 'es qx150', 'No quiero uno adaptable', 'bueno, si no aparece el original puede ser uno parecido que se le pueda adaptar', 'mejor búscame el original']);
    const rechazo = turnos[2];
    expect(rechazo.alternativas || null).toBeNull();
    expect(plano(rechazo.texto || '')).not.toMatch(/parecid|de otra moto/);
    expect(rechazo.preferencia.alternativa).toBe('solo_exacta');
    expect(turnos[3].alternativas?.length).toBeGreaterThan(0);
    expect(turnos[3].preferencia.detalle.condicion).toBe('si_no_hay_original');
    // Vuelve a pedir el original: lo buscado antes no se vuelve a ofrecer.
    expect(turnos[4].alternativas || null).toBeNull();
    expect(turnos[4].preferencia).toMatchObject({ alternativa: 'solo_exacta', cambio: true, antes: 'adaptable' });
  });
});

describe('A2 — confirmaciones breves: responder u omitir según el contexto', () => {
  const pregunta = { quien: 'luna', texto: '¿Tu moto es una Haojue KA150?', cuando: 1 };
  const derivado = { quien: 'luna', texto: 'Le paso tu pedido al equipo para que lo revise.', cuando: 1 };
  const base = { casoDerivado: true, humanoActivo: false };
  it('«sí» sin pregunta pendiente → omitir, motivo verificable', () => {
    expect(decidirOmision({ texto: 'Si', ultimaTienda: derivado, ...base })).toMatchObject({ omitir: true, motivo: 'confirmacion_sin_pregunta_pendiente' });
  });
  it('«sí» a una pregunta → no se omite (se procesa contra esa pregunta)', () => {
    expect(decidirOmision({ texto: 'Sí', ultimaTienda: pregunta, ...base }).omitir).toBe(false);
    expect(decidirOmision({ texto: 'Si', ultimaTienda: { quien: 'luna', texto: '¿Quieres que revise algún tanque similar que pueda adaptarse?' }, ...base }).omitir).toBe(false);
  });
  it.each(['Ok', 'Está bien', 'Gracias', 'Okey gracias', 'Perfecto', 'Entendido', '👍'])('cierre natural «%s» con el caso ya derivado → omitir', (t) => {
    const r = decidirOmision({ texto: t, ultimaTienda: derivado, ...base });
    expect(r.omitir).toBe(true); expect(['agradecimiento_cierre', 'confirmacion_sin_pregunta_pendiente']).toContain(r.motivo);
  });
  it('el mismo «gracias» con una pregunta nuestra pendiente o sin nada resuelto no se omite a ciegas', () => {
    expect(decidirOmision({ texto: 'Gracias', ultimaTienda: pregunta, ...base }).omitir).toBe(false);
    expect(decidirOmision({ texto: 'Ok', ultimaTienda: null, casoDerivado: false }).omitir).toBe(false);
  });
  it.each(['Sí, pero también puede ser uno rojo', 'Sí, y cuánto cuesta', 'Ok, pero lo necesito para hoy', 'Está bien, mándame la ubicación', 'Gracias, tienen también los espejos'])('información nueva «%s» → se procesa', (t) => {
    expect(decidirOmision({ texto: t, ultimaTienda: derivado, ...base }).omitir).toBe(false);
  });
  it.each(['Sí, envíamelo', 'Sí, apártamelo', 'Ya pagué', 'Ya hice la transferencia', 'Sí, esa es la dirección', 'Confírmame el envío', 'Estoy esperando el pedido', 'Todavía no me ha llegado'])('pedido/pago «%s» → nunca se omite solo', (t) => {
    expect(decidirOmision({ texto: t, ultimaTienda: derivado, ...base }).omitir).toBe(false);
  });
  it('mensaje repetido sin novedad → omitir', () => {
    expect(decidirOmision({ texto: 'gracias', ultimaTienda: derivado, ...base, anteriorCliente: 'Gracias' })).toMatchObject({ omitir: true });
  });
  it('vendedor atendiendo → omitir con su motivo', () => {
    expect(decidirOmision({ texto: 'Si', ultimaTienda: { quien: 'vendedor', texto: '¿La quieres roja?' }, ...base, humanoActivo: true })).toMatchObject({ omitir: true, motivo: 'vendedor_atendiendo' });
  });
  it('supervisor: un «sí» suelto o un cierre ya no obliga a contestar un asunto abierto', () => {
    const ficha = { conversacion: {}, motocicleta: {}, compromisos: [] };
    const sup = (contexto) => supervisarTurno({ redaccion: { accion: 'omitir', respuesta: '' }, interpretacion: { intencion: 'otro' }, ficha, evidencias: [], contexto: { textoCliente: 'Si', hayCasoAbierto: true, ...contexto } });
    const noCalla = (r) => r.comprobaciones.find((c) => c.nombre === 'no calla un asunto abierto')?.ok;
    expect(noCalla(sup({}))).toBe(false); // sin motivo verificable sigue exigiendo contestar
    expect(noCalla(sup({ afirmacionSuelta: true, omisionMotivo: 'confirmacion_sin_pregunta_pendiente' }))).toBe(true);
  });
  it('motor: «sí» sin pregunta pendiente devuelve el motivo verificable', async () => {
    // (el «sí» a «si te sirve uno parecido de otra moto, dímelo» SÍ es aceptarlo: caso C; aquí ya lo rechazó y no hay pregunta)
    const { turnos } = await conversar(['necesito el tanque para una zum qx150', 'es qx150', 'No quiero uno adaptable', 'si']);
    expect(turnos[2].decision).toBe('derivar');
    expect(turnos[3].decision).toBe('omitir');
    expect(turnos[3].alternativas || null).toBeNull();
    expect(turnos[3].motivo_omision).toBe('confirmacion_sin_pregunta_pendiente');
  });
});

describe('A3 — protección del modelo de la moto', () => {
  const meta = prepararMetadatos(metadatos);
  it.each(['ka150', 'KA 150', 'KA-150', 'Ka150'])('normalización segura: «%s» = KA150', (t) => {
    expect(detectarMoto(t, meta)).toMatchObject({ modelo: 'KA150', estado: 'confirmada' });
  });
  it('QX150 nunca se cambia sola a LX150: queda lo escrito y el del catálogo como sugerencia', () => {
    const m = detectarMoto('tanque para zum qx150', meta);
    expect(m.estado).toBe('por_confirmar'); expect(m.texto).toMatch(/QX150/); expect(m.modelo_dicho).toBe('QX150'); expect(m.modelo_sugerido).toBe('LX150');
  });
  it('CG125 y CG150 son motos distintas (ninguna se cambia por la otra)', () => {
    expect(detectarMoto('cg125', meta).modelo).toBe('CG125'); expect(detectarMoto('cg150', meta).modelo).toBe('CG150');
    expect(detectarMoto('ka125', meta).modelo).toBeNull();
    expect(detectarMoto('pruss 200', meta).estado).toBe('por_confirmar');
  });
  it('pregunta con los dos modelos; si confirma el suyo (no registrado) se guarda y no se le repite', async () => {
    const { turnos, estado } = await conversar(['necesito el tanque para una zum qx150', 'es qx150', 'el tanque para la qx150 cuanto vale']);
    expect(turnos[0].texto).toBe('Me indicas QX150. En nuestro catálogo me aparece LX150. ¿Me confirmas cuál de los dos modelos es el tuyo?');
    expect(estado.moto).toMatchObject({ estado: 'no_registrada', confirmada_cliente: true, modelo_dicho: 'QX150' });
    expect(estado.moto.texto).toMatch(/QX150/);
    for (const t of turnos.slice(1)) { expect(plano(t.texto || '')).not.toMatch(/lx ?150/); expect(plano(t.texto || '')).not.toMatch(/cual de los dos/); }
    // Nunca se cotiza el tanque de la LX150 como el suyo.
    expect((turnos.at(-1).cotizacion?.lineas || []).some((l) => l.codigo === 'T-LX1' && l.estado === 'disponible')).toBe(false);
  });
  it('si dice el del catálogo, se confirma ese', async () => {
    const { estado } = await conversar(['necesito el tanque para una zum qx150', 'ah no, es la lx150']);
    expect(estado.moto).toMatchObject({ modelo: 'LX150' });
    expect(estado.moto.estado === 'confirmada' || estado.moto.estado === 'probable').toBe(true);
  });
  it('«sí» a «cuál de los dos» no dice cuál: se repregunta corto', async () => {
    const { turnos } = await conversar(['necesito el tanque para una zum qx150', 'si']);
    expect(turnos[1].texto).toBe('¿Es la QX150 o la LX150?');
  });
  it('alias aprobado del diccionario sigue valiendo', () => {
    const m = detectarMoto('la strykr', meta, [{ ambito: 'modelo', tipo: 'alias', expresion: 'strykr', interpretacion: 'STRYKER 125', confianza: 0.95 }]);
    expect(m?.modelo).toBe('STRYKER 125');
  });
  it('foto contra texto: no se reemplaza la moto dicha, se marca la contradicción', () => {
    const c = contradiccionVisual({ marca_declarada: 'Haojue', modelo_texto: 'ka150', texto: 'Haojue KA150' }, [{ resumen: 'Tanque rojo. Moto visible: Honda CG150.' }]);
    expect(c).toMatchObject({ dicha: 'Haojue KA150', en_foto: expect.stringMatching(/CG150/i) });
    expect(contradiccionVisual({ marca_declarada: 'Haojue', modelo_texto: 'ka150', texto: 'Haojue KA150' }, [{ resumen: 'Tanque rojo. Moto visible: Haojue KA150.' }])).toBeNull();
    expect(contradiccionVisual({ texto: 'Haojue KA150' }, [{ resumen: 'Tanque rojo de gasolina.' }])).toBeNull();
  });
});
