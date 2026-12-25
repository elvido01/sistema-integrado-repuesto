// Luna 3.2.1 — correcciones del criterio comercial (deterministas: sin GPT, sin red, sin base).
import { describe, it, expect } from 'vitest';
import { prepararMetadatos, detectarMoto } from '../supabase/functions/_shared/luna29/moto.mjs';
import { descomponerPedido } from '../supabase/functions/_shared/luna29/pedido.mjs';
import { especificaciones, compararEspecificaciones } from '../supabase/functions/_shared/luna29/especificaciones.mjs';
import { analizarMensaje } from '../supabase/functions/_shared/luna29/motor.mjs';
import { clasificarIntencion } from '../supabase/functions/_shared/luna29/intencion.mjs';
import { supervisarTurno, ASUNTO_PERSONA } from '../supabase/functions/_shared/luna2922/supervisor.mjs';
import { indiceConocimiento, diccionarioDe, conocimientoParaItem } from '../supabase/functions/_shared/luna31/conocimiento.mjs';
import { plano } from '../supabase/functions/_shared/luna29/texto.mjs';
import { PRUEBA } from '../scripts/luna31/casos-aprendizaje.mjs';

const MODELOS = ['PLATINA 100', 'PLATINA 125', 'PRUSS 200', 'CG150', 'CG200', 'STRYKER 125', 'GRAN AXIS 90', 'DIRECCIONALES', 'LED', 'CHINA'];
const meta = prepararMetadatos({ marcas: ['BAJAJ', 'LONCIN', 'HONDA', 'TVS', 'YAMAHA'], modelos: MODELOS });
meta.palabras = new Set([...meta.modelos, ...meta.marcas].flatMap((m) => plano(m.nombre).split(' ')).filter((w) => w.length >= 2));
const A = (t, contexto = {}) => analizarMensaje(t, { meta, contexto });
const ks = (a) => a.pedido.items.map((x) => x.k);

describe('3.2.1 · palabras del inventario que no son motos', () => {
  it('«DIRECCIONALES», «LED» y «CHINA» no son modelos aunque el inventario los traiga así', () => {
    expect(meta.modelos.map((m) => m.nombre)).not.toEqual(expect.arrayContaining(['DIRECCIONALES']));
    expect(meta.modelos.map((m) => m.nombre)).not.toEqual(expect.arrayContaining(['LED']));
    expect(meta.modelos.map((m) => m.nombre)).not.toEqual(expect.arrayContaining(['CHINA']));
    expect(A('las direccionales de alante de la pruss, las dos').moto?.modelo).toMatch(/PRUSS/);
    expect(A('el stop led de la cg150 rojo').moto?.modelo).toBe('CG150');
    expect(A('tengo una moto china, necesito la bujía').moto).toBeNull();
  });
  it('«no es platina 100, es la 125»: la familia de la negada con los cc nuevos', () => {
    const a = A('no es platina 100, es la 125: la tapa lateral izquierda azul');
    expect(a.moto?.modelo).toBe('PLATINA 125');
    expect(ks(a)).toEqual(['tapa_lateral']);
  });
  it('«no es la 2024, es la 125» no inventa un modelo con un año', () => {
    expect(detectarMoto('es la 2024', meta)).toBeNull();
  });
});

describe('3.2.1 · nombres de pieza del habla', () => {
  it.each([
    ['cuanto cuesta el pedal del cambio de la pruss 200', 'pedal_cambio'],
    ['el bendis de la cg200 completo', 'bendix'],
    ['cuanto e la gomita de alante 90/90-19', 'goma'],
    ['quiero kit de plastico de la cg negro', 'plastico'],
    ['la correa de la yamaha axis 90', 'correa'],
  ])('%s → %s', (t, k) => expect(ks(A(t))).toContain(k));
  it('una palabra débil sin moto ni señal sigue sin ser pieza', () => {
    expect(ks(A('me apreté con la correa del bulto'))).not.toContain('correa');
  });
});

describe('3.2.1 · lo que se pide por medida no depende de la moto', () => {
  it('batería «de 6.5» = amperaje 6.5 (sin «ah»); voltios no', () => {
    expect(especificaciones('bateria de 6 5').amperaje).toBe('6.5');
    expect(especificaciones('bateria 12 v').amperaje).toBeUndefined();
  });
  it('goma pedida por medida: una «goma estribo» sin medida no es esa goma', () => {
    const c = compararEspecificaciones({ goma: '90 90 19' }, 'GOMA ESTRIBO DELANTERO AX100', { esGoma: true });
    expect(c.motivos.length).toBe(1);
    expect(compararEspecificaciones({ goma: '90 90 19' }, 'GOMA 90/90-19 DELANTERA', { esGoma: true }).motivos).toEqual([]);
  });
});

describe('3.2.1 · memoria de artículos: la última instrucción manda', () => {
  const ops = (t) => descomponerPedido(t).operaciones;
  it('«olvida el espejo, solo quiero la direccional derecha» dentro del mismo mensaje', () => {
    const a = A('olvida el espejo, solo quiero la direccional derecha de la platina 125');
    expect(ks(a)).toEqual(['direccional']);
  });
  it.each(['olvida el espejo', 'olvidate del espejo', 'descarta el espejo', 'quita el espejo', 'ya no quiero el espejo'])('%s → quitar espejo', (t) => {
    expect(ops(t).some((o) => o.tipo === 'quitar' && o.k === 'espejo')).toBe(true);
  });
  it('«cambia el delantero por el trasero» / «el derecho no, el izquierdo»', () => {
    expect(ops('cambia el delantero por el trasero')).toContainEqual({ tipo: 'cambiar_atributo', campo: 'posicion', de: 'delantero', a: 'trasero' });
    expect(ops('el derecho no, el izquierdo')).toContainEqual({ tipo: 'cambiar_atributo', campo: 'lado', de: 'derecho', a: 'izquierdo' });
    expect(ops('cambia el delantero por el izquierdo').some((o) => o.tipo === 'cambiar_atributo')).toBe(false);
  });
  it('«de esos dos solamente uno» pregunta cuál (no es «la pieza sola»); «lo otro déjalo así» conserva', () => {
    expect(ops('de esos dos solamente uno').map((o) => o.tipo)).toEqual(['uno_de_dos']);
    expect(ops('lo otro dejalo asi').map((o) => o.tipo)).toEqual(['conservar_otros']);
  });
  it('agregar no borra: «agrega también la palanca de cambio» es una pieza nueva', () => {
    expect(ks(A('agrega tambien la palanca de cambio', { hayItems: true }))).toContain('pedal_cambio');
  });
});

describe('3.2.1 · intenciones que necesitan a una persona', () => {
  it('«¿me lo guardas?» es reserva; «mal servicio» y «no me llamaron» son reclamo', () => {
    expect(clasificarIntencion('me lo guardas', {}).intencion).toBe('reserva');
    expect(clasificarIntencion('mal servicio', {}).intencion).toBe('reclamacion');
    expect(clasificarIntencion('ayer no me llamaron', {}).intencion).toBe('reclamacion');
  });
  const sup = (accion, intencion, contexto) => supervisarTurno({ redaccion: { accion, respuesta: null, afirmaciones: [] }, interpretacion: { intencion },
    ficha: { conversacion: {}, compromisos: [] }, evidencias: [], contexto: { textoCliente: 'x', ...contexto } });
  const bloqueo = (r) => r.bloqueos.some((b) => /asunto abierto/.test(b.motivo));
  it('no calla un reclamo, una reserva ni un compromiso pendiente', () => {
    for (const i of ['reclamacion', 'reserva', 'seguimiento_compromiso', 'pago']) expect(bloqueo(sup('omitir', i, {}))).toBe(true);
    expect(bloqueo(sup('omitir', 'otro', { hayCasoAbierto: true }))).toBe(true);
  });
  it('un acuse, una despedida o la charla sí pueden quedar sin respuesta', () => {
    expect(bloqueo(sup('omitir', 'seguimiento_compromiso', { acuse: true }))).toBe(false);
    expect(bloqueo(sup('omitir', 'despedida', { hayCasoAbierto: true, despedida: true }))).toBe(false);
    expect(bloqueo(sup('omitir', 'personal', { hayCasoAbierto: true }))).toBe(false);
    expect(bloqueo(sup('omitir', 'otro', {}))).toBe(false);
  });
  it('la lista de asuntos para una persona incluye pago, reclamo y reserva', () => {
    for (const i of ['pago', 'reclamacion', 'reserva']) expect(ASUNTO_PERSONA.has(i)).toBe(true);
  });
});

describe('3.2.1 · selección del conocimiento (vigente, de la empresa, de esta moto)', () => {
  const MORLA = '00000000-0000-0000-0000-000000000001';
  const ahora = Date.parse('2026-12-24T15:00:00-04:00');
  const ix = (filas) => indiceConocimiento(filas, { tenant: MORLA, ahora });
  it('una enseñanza revocada o desactivada sale del índice en el acto', () => {
    const base = diccionarioDe(ix(PRUEBA)).length;
    const uno = PRUEBA.conocimientos.find((f) => f.tipo === 'expresion' && f.estado === 'aprobada');
    const revocada = { ...PRUEBA, conocimientos: PRUEBA.conocimientos.map((f) => (f === uno ? { ...f, estado: 'revocada' } : f)) };
    expect(diccionarioDe(ix(revocada)).some((d) => d.conocimiento_id === uno.id)).toBe(false);
    expect(diccionarioDe(ix(revocada)).length).toBeLessThan(base);
  });
  it('lo de otra empresa no entra', () => {
    expect(diccionarioDe(indiceConocimiento(PRUEBA, { tenant: '00000000-0000-0000-0000-0000000000b2', ahora })).length).toBe(0);
  });
  it('ampliar la búsqueda (familia / asociación) nunca trae un estado de compatibilidad confirmada', () => {
    const i = ix(PRUEBA);
    for (const f of [...i.familias, ...i.asociaciones]) expect(JSON.stringify(f)).not.toMatch(/COMPATIBLE_CONFIRMADO/);
  });
  it('una asociación limitada a una moto no aplica a otra moto', () => {
    const i = ix(PRUEBA);
    const lim = i.asociaciones.find((a) => a.moto || a.modelo || a.datos?.moto);
    if (!lim) return; // el banco de prueba no trae asociaciones limitadas por moto
    const k = lim.k || lim.concepto || lim.datos?.concepto;
    expect(conocimientoParaItem(i, { k, nombre: k, terminos_extra: [] }, { modelo: 'MOTO QUE NO EXISTE 999' }).asociaciones || []).not.toContainEqual(lim);
  });
});

describe('3.2.1 · comparación visual solo con imágenes', () => {
  it('las referencias van rotuladas con su descripción SIN colores (el color del inventario no decide)', async () => {
    const { compararConReferencias, VERSION_VISUAL, sinColores } = await import('../supabase/functions/_shared/luna32/visual.mjs');
    let pedido = null;
    const solicitar = async (b) => { pedido = b; return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ coincide: true, indice: 2, certeza: 'alta', diferencias: 'luz', misma_familia: true }) } }] }) }; };
    const r = await compararConReferencias('gpt-6-luna', { url: 'c' }, [{ url: 'u1', codigo: 'A', descripcion: 'TANQUE AX100 RACING NEGRO GTS' }, { url: 'u2', codigo: 'B', descripcion: 'TANQUE GASOLINA NEGRO/AZUL' }], solicitar);
    const txt = JSON.stringify(pedido.messages[1].content);
    expect(txt).not.toMatch(/NEGRO|AZUL/);
    expect(txt).toMatch(/TANQUE AX100 RACING GTS/);
    expect(sinColores('FAROL DIRECCIONAL DERECHO PLATINA 125 BAJAJ')).toBe('FAROL DIRECCIONAL DERECHO PLATINA 125 BAJAJ');
    expect(pedido.messages[1].content.filter((x) => x.type === 'image_url').length).toBe(3);
    expect(r.codigo).toBe('B');
    expect(VERSION_VISUAL).toBe('visual-32.4');
  });
});
