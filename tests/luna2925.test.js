// Luna 2.9.2.5 — contexto antes del motor: conversaciones personales protegidas, desconcierto,
// despedidas, memoria en su contexto y revisión compartida antes de enviar. Todo sintético:
// ningún texto viene de una conversación real.
import { describe, it, expect } from 'vitest';
import { clasificarContexto, revisarAntesDeEnviar, compromisoFueraDeContexto } from '../supabase/functions/_shared/luna2925/contexto.mjs';

const T = Date.parse('2026-12-23T15:00:00Z');
const min = (m) => T - m * 60e3;
const c = (texto, m = 1) => ({ quien: 'cliente', texto, cuando: min(m) });
const l = (texto, m = 1) => ({ quien: 'luna', texto, cuando: min(m) });
const v = (texto, m = 1) => ({ quien: 'vendedor', texto, cuando: min(m) });
const decide = (texto, historial = [], extra = {}) => clasificarContexto({ texto, historial, ahora: T, ...extra }).decision;

// Una venta previa con llamada pendiente (como el caso real de salud, reproducido en sintético).
const VENTA = [c('¿Tienen el pistón de la CG 150?', 1500), l('Sí lo tenemos. Una persona del equipo te va a llamar para confirmarte.', 1490)];

describe('ejemplos de la especificación', () => {
  it.each([
    ['Manito, necesito un carburador para una CG 150', [], 'comercial'],
    ['Elvido, ¿tienes el pistón de una Platina 100?', [], 'comercial'],
    ['Elvido, toma mucha agua y cuídate', VENTA, 'silencio'],
    ['Hermano, ¿cómo estás?', [], 'silencio'],
    ['Hermano, ¿cómo estás?', VENTA, 'comercial'],
    ['Gracias, mañana paso por el repuesto', VENTA, 'comercial'],
    ['Mañana hablamos de la fumigación', VENTA, 'silencio'],
    ['¿Ya salió lo mío?', [], 'comercial'],
    ['Necesito una bomba para una fumigadora', [], 'comercial'],
  ])('%s', (texto, h, esperado) => expect(decide(texto, h)).toBe(esperado));
});

describe('caso de salud (sintético)', () => {
  const h1 = [...VENTA, l('Gracias. Tengo presente que quedamos en llamarte.', 30)];
  it('consejo de salud → silencio aunque haya llamada pendiente', () => {
    const r = clasificarContexto({ texto: 'Manito, toma mucha agua y mucho jugo, no te descuides', historial: h1, ahora: T });
    expect(r.decision).toBe('silencio');
    expect(r.categoria).toBe('SALUD_PERSONAL');
  });
  it('🤔 después → silencio', () => {
    expect(decide('🤔', [...h1, c('Manito, toma mucha agua y mucho jugo, no te descuides', 2)])).toBe('silencio');
  });
  it('«no te entiendo nada» tras Luna en charla personal → silencio (ni repetir ni disculpas)', () => {
    const h = [...h1, c('Manito, toma mucha agua y mucho jugo, no te descuides', 5), l('Gracias, manito. Quedamos en llamarte.', 4)];
    expect(decide('Manito, no te entiendo nada', h)).toBe('silencio');
  });
});

describe('caso fumigación y otros asuntos personales (sintéticos)', () => {
  const tiendaPide = [v('🎤 Hermanito, quiero fumigar el negocio por los mosquitos. Cuando puedas me escribes.', 170)];
  it('respuesta en audio horas después del pedido personal de la tienda → silencio', () => {
    expect(decide('🎤 Manito, eso va a ser para mañana en la noche, tú me avisas y bregamos eso.', tiendaPide, { tipo: 'audio' })).toBe('silencio');
  });
  it.each([
    'Mañana voy a limpiar la casa temprano',
    'Te mando al plomero a las 3',
    'El almuerzo del domingo es en casa de mami',
    'Mi mamá salió bien de la operación',
    '¿Vas a ir a la reunión de la familia el sábado?',
    'Llego a visitarte después del culto',
    'Ya fui al médico, me mandaron unas pastillas',
    'La nevera se dañó otra vez',
    'Hay que pagar el alquiler del local de la finca',
    'Dios te cuide, un abrazo',
    'Que te mejores, descansa',
    'Mañana fumigamos a las 8 de la noche',
  ])('%s → silencio', (texto) => expect(decide(texto)).toBe('silencio'));
  it.each([
    'Necesito una bomba de gasolina para una CG 150',
    '¿Cuánto cuesta el pistón de la Platina 100?',
    'Hermano, ¿tienes la cadena 428 para la AX4?',
    'Dios te bendiga, ¿me cotizas un retrovisor de la Star 150?',
    'Mi hijo necesita la batería de la pasola',
    '¿Ya salió mi pedido?',
  ])('contraejemplo comercial: %s', (texto) => expect(decide(texto)).toBe('comercial'));
});

describe('desconcierto', () => {
  const venta = [c('¿Tienen el espejo de la CG 150?', 10), l('¿Para qué lado lo necesitas?', 9)];
  it('primera confusión en una venta → el motor la atiende una vez para corregir', () => {
    const r = clasificarContexto({ texto: '¿De qué tú hablas?', historial: venta, ahora: T });
    expect(r.decision).toBe('comercial');
    expect(r.corregir).toBe(true);
  });
  it('segunda confusión seguida → una persona', () => {
    const h = [...venta, c('¿Cómo así?', 5), l('Te pregunto si es el izquierdo o el derecho.', 4)];
    expect(decide('No te entiendo nada', h)).toBe('humano');
  });
  it('confusión sin venta previa → silencio', () => {
    expect(decide('Yo no pedí eso', [l('Hola, ¿en qué te ayudo?', 3)])).toBe('silencio');
  });
  it('un emoji suelto sin Luna antes no es queja ni pedido', () => {
    expect(decide('🤔', [])).toBe('silencio');
    expect(decide('😂', VENTA)).toBe('silencio');
  });
});

describe('modos por contacto (los pone una persona)', () => {
  it.each(['personal', 'solo_humano', 'interno', 'observacion', 'suplidor'])('%s → nunca comercial', (modo) => {
    expect(decide('¿Cuánto cuesta el pistón de la CG 150?', [], { modo })).toBe('silencio');
  });
  it('cliente comercial: un saludo familiar sí se atiende', () => {
    expect(decide('Hermano, ¿cómo estás?', [], { modo: 'cliente' })).toBe('comercial');
  });
});

describe('revisión antes de enviar (motor anterior y nuevo)', () => {
  it('no vuelve a pedir la moto ya dicha', () => {
    const r = revisarAntesDeEnviar({ texto: '¿De qué moto es? Dime la marca y el modelo.', historial: [c('Es una Suzuki AX4'), c('el pistón')] });
    expect(r.tipo).toBe('repite_moto');
  });
  it('no pide otra foto genérica si ya llegó una', () => {
    const h = [{ quien: 'cliente', tipo: 'image', texto: '[imagen]', cuando: min(5) }, c('¿Tienen esto?')];
    expect(revisarAntesDeEnviar({ texto: '¿Me puedes mandar una foto de la pieza?', historial: h, ahora: T }).tipo).toBe('repite_foto');
    expect(revisarAntesDeEnviar({ texto: '¿Me mandas una foto de la parte de abajo, donde van los tornillos?', historial: h, ahora: T }).ok).toBe(true);
  });
  it('tras una despedida no se pregunta nada', () => {
    expect(revisarAntesDeEnviar({ texto: '¿Algo más en que te pueda ayudar?', historial: [c('Muchas gracias por la información')] }).tipo).toBe('tras_despedida');
    expect(revisarAntesDeEnviar({ texto: 'A la orden.', historial: [c('Muchas gracias por la información')] }).ok).toBe(true);
  });
});

describe('memoria en su contexto', () => {
  it('la llamada pendiente no se mete en una cotización nueva', () => {
    expect(compromisoFueraDeContexto({ respuesta: 'Tengo presente que quedamos en llamarte. El pistón está en RD$900.', textoCliente: '¿Cuánto cuesta un pistón de CG 150?' })).toBe(true);
  });
  it('sí se recupera cuando el cliente la retoma', () => {
    expect(compromisoFueraDeContexto({ respuesta: 'Sigue pendiente que te llamen; ya lo recordé al equipo.', textoCliente: 'Todavía estoy esperando que me llamen' })).toBe(false);
  });
  it('«Cuídate mucho, hermano» es cambio de tema: silencio', () => {
    expect(decide('Cuídate mucho, hermano', VENTA)).toBe('silencio');
  });
});

describe('anti-bucle y memoria al enviar', () => {
  it('no repite por tercera vez lo mismo', () => {
    const h = [c('¿Tienen el espejo?', 10), l('Una persona del equipo te va a llamar para confirmarte el espejo.', 9), c('¿Qué?', 1)];
    expect(revisarAntesDeEnviar({ texto: 'Una persona del equipo te va a llamar para confirmar el espejo.', historial: h }).tipo).toBe('repite_lo_mismo');
  });
  it('quita la frase del compromiso viejo y deja la cotización', () => {
    const h = [c('¿Cuánto cuesta un pistón de CG 150?')];
    const r = revisarAntesDeEnviar({ texto: 'El pistón de la CG 150 está en RD$900. Tengo presente que quedamos en llamarte.', historial: h });
    expect(r.ok).toBe(true);
    expect(r.texto).toBe('El pistón de la CG 150 está en RD$900.');
  });
  it('si solo era el recordatorio, no sale', () => {
    expect(revisarAntesDeEnviar({ texto: 'Gracias, manito. Tengo presente que quedamos en llamarte.', historial: [c('Cuídate mucho')] }).ok).toBe(false);
  });
  it('si el cliente lo retoma, sí se menciona', () => {
    expect(revisarAntesDeEnviar({ texto: 'Sigue pendiente que te llamen; ya se lo recordé al equipo.', historial: [c('Todavía estoy esperando que me llamen')] }).ok).toBe(true);
  });
});

describe('ajustes antes de publicar', () => {
  it('«moto» y un número no cuentan como moto dicha', () => {
    expect(revisarAntesDeEnviar({ texto: '¿De qué moto es? Dime la marca y el modelo.', historial: [c('Necesito la cadena 428 para mi moto')] }).ok).toBe(true);
  });
  it('una marca o modelo concreto sí', () => {
    expect(revisarAntesDeEnviar({ texto: '¿Para qué moto es?', historial: [c('el pistón de la boxer')] }).tipo).toBe('repite_moto');
  });
  it('suplidor o cobro que no es venta → silencio', () => {
    expect(decide('Buenas, le escribo de la distribuidora para recordarle el cheque del viernes')).toBe('silencio');
  });
  it('mensaje largo sin nada comercial en una conversación sin actividad reciente → silencio', () => {
    expect(decide('Qué calor hace hoy, no se aguanta', VENTA)).toBe('silencio');
  });
  it('pero una respuesta corta a Luna sigue al motor', () => {
    expect(decide('Sí, esa misma', [c('¿Tienen el espejo de la CG 150?', 3), l('¿Es el derecho?', 2)])).toBe('comercial');
  });
});

describe('moto no registrada (CG 159 y similares)', async () => {
  const { prepararMetadatos, detectarMoto } = await import('../supabase/functions/_shared/luna29/moto.mjs');
  const meta = prepararMetadatos({ marcas: ['SUZUKI', 'TAURO', 'LONCIN'], modelos: ['CG150', 'CG125', 'AX100', 'CRX250', 'PRUSS'] });
  it('«cg 159» → por confirmar con la CG 150 (no se corrige sola)', () => {
    const m = detectarMoto('es una cg 159', meta);
    expect(m.estado).toBe('por_confirmar');
    expect(m.duda.propuesto).toBe('CG 150');
  });
  it('modelo no registrado sin marca: se guarda lo que dijo', () => {
    expect(detectarMoto('cadena de la ax4', meta).texto).toBe('AX4');
  });
  it('marca + modelo no registrado: no se queda solo con la marca', () => {
    const m = detectarMoto('cadena de la suzuki ax 4', meta);
    expect(m.estado).toBe('no_registrada');
    expect(m.texto).toBe('Suzuki AX 4');
  });
  it('no inventa un modelo registrado', () => {
    expect(detectarMoto('espejo de la star 150', meta).modelo).toBeNull();
  });
});
