// Luna 2.9.2.3-D — pruebas de la etapa (sin red, sin IA, sin base).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { modalidad, afirmado } from '../supabase/functions/_shared/luna2922/afirmaciones.mjs';
import { decidirIntervencion, esAcuse, ESTADOS_INTERVENCION } from '../supabase/functions/_shared/luna2922/intervenciones.mjs';
import { detectar, MemoriaComercial } from '../supabase/functions/_shared/luna2922/compromisos.mjs';
import { fechaTexto } from '../supabase/functions/_shared/luna2922/tiempo.mjs';
import { proveedorGPT6LunaReal } from '../supabase/functions/_shared/luna2923/proveedor.mjs';
import { afirmaciones, rejuzgarTurno } from '../scripts/luna2923d/evaluador2.mjs';
import { VARIANTES } from '../scripts/luna2923d/variantes.mjs';
import { extraComun } from '../scripts/luna2923/metricasB.mjs';
import { proveedorSimulado } from '../supabase/functions/_shared/luna2922/proveedores.mjs';
import { correrConversacion } from '../scripts/luna2922/examen100.mjs';
import { segundoVeredicto } from '../scripts/luna2923d/criteriosD.mjs';
import { sha } from '../scripts/luna2923d/evidencia.mjs';

const T0 = Date.parse('2026-12-21T14:00:00Z'), H = 3600000;
const base = { tenant: 'emp-a', conversacion: 'c1', accion: 'derivar', compromisos: [], historial: [] };
const turno = (casos, texto, o = {}) => decidirIntervencion({ ...base, casos, texto, ahora: T0, mensajeId: 'm-' + texto, intencion: 'solicitud_recibo', ...o });

describe('afirmar no es mencionar', () => {
  const RE = /\b(?:enviad\w*|envio|enviarlo)\b/;
  it.each([
    ['Ya fue enviado', 'afirmado'], ['Todavía no fue enviado', 'negado'], ['No puedo confirmar que fue enviado', 'incierto'], ['El vendedor indicó que sería enviado', 'atribuido'],
    ['Estaba previsto para hoy', 'previsto'], ['El envío fue cancelado', 'cancelado'], ['El pedido está pendiente de confirmar', 'incierto'], ['Cuando se confirme el pago podremos enviarlo', 'condicional'],
  ])('%s → %s', (frase, esperada) => expect(modalidad(frase)).toBe(esperada));
  it('solo la afirmación real cuenta como tal', () => {
    expect(afirmado('Ya fue enviado', RE)).toBeTruthy();
    for (const f of ['Todavía no fue enviado', 'No puedo confirmar que fue enviado', 'Cuando se confirme el pago podremos enviarlo']) expect(afirmado(f, RE)).toBeNull();
  });
  it('una negación no tapa la afirmación que viene en otra frase', () => {
    expect(afirmado('No tengo la guía a mano. Ya fue enviado.', RE)).toBeTruthy();
  });
});

describe('intervenciones: un aviso por asunto', () => {
  it('mensajes seguidos, «Quedo pendiente», «Gracias» y «¿Alguna novedad?» no avisan otra vez', () => {
    let r = turno([], 'mándame el recibo'); expect(r.aviso).toBeTruthy(); expect(ESTADOS_INTERVENCION).toContain(r.intervencion.estado);
    for (const t of ['y el recibo?', 'Quedo pendiente', 'Gracias', '¿Alguna novedad?']) { r = turno(r.casos, t, { ahora: T0 + H }); expect(r.aviso).toBeNull(); expect(r.repetida).toBe(true); }
    expect(r.casos).toHaveLength(1);
  });
  it('el mismo mensaje repetido o dos instancias a la vez producen el MISMO identificador', () => {
    const a = turno([], 'mándame el recibo'), b = turno([], 'mándame el recibo');
    expect(a.aviso.id).toBe(b.aviso.id); // el índice único de la base deja uno solo
    expect(a.aviso.id).toMatch(/^aviso-[a-z0-9]{1,16}$/);
  });
  it('sobrevive a un reinicio (estado guardado como JSON)', () => {
    const guardado = JSON.parse(JSON.stringify(turno([], 'mándame el recibo').casos));
    expect(turno(guardado, 'y el recibo?', { ahora: T0 + 30 * H }).aviso).toBeNull();
  });
  it('otra conversación, otra empresa u otro asunto SÍ son otro aviso', () => {
    const a = turno([], 'mándame el recibo');
    expect(turno([], 'mándame el recibo', { conversacion: 'c2' }).aviso.id).not.toBe(a.aviso.id);
    expect(turno([], 'mándame el recibo', { tenant: 'emp-b' }).aviso.id).not.toBe(a.aviso.id);
    expect(turno(a.casos, 'quiero devolver una pieza', { intencion: 'devolucion' }).aviso).toBeTruthy();
  });
  it('un cambio relevante avisa una sola vez', () => {
    const a = turno([], 'y mi envío?', { intencion: 'seguimiento_envio' });
    const compromisos = [{ tipo: 'despacho', estado: 'pendiente' }];
    const b = turno(a.casos, 'mándalo a otra dirección', { intencion: 'cambio_direccion', compromisos }), c = turno(b.casos, 'a la otra dirección que te dije', { intencion: 'cambio_direccion', compromisos });
    expect(b.aviso).toBeTruthy(); expect(c.aviso).toBeNull();
  });
  it('el vendedor escribe → lo está atendiendo; lo resuelve → si el cliente vuelve, se reabre con aviso nuevo', () => {
    const a = turno([], 'mándame el recibo');
    const b = turno(a.casos, 'ok', { accion: 'omitir', ahora: T0 + H, historial: [{ quien: 'vendedor', texto: 'Déjeme revisar eso', cuando: T0 + H / 2 }] });
    expect(b.casos[0].estado).toBe('VENDEDOR_ATENDIENDO');
    const c = turno(b.casos, 'gracias', { accion: 'omitir', ahora: T0 + 3 * H, historial: [{ quien: 'vendedor', texto: 'Listo, ahí le va', cuando: T0 + 2 * H }] });
    expect(c.casos[0].estado).toBe('RESUELTA');
    const d = turno(c.casos, 'el recibo no se ve bien', { ahora: T0 + 5 * H });
    expect(d.aviso.id).not.toBe(a.aviso.id); expect(d.casos).toHaveLength(1);
  });
  it.each(['seguimiento_compromiso', 'solicitud_recibo', 'administrativo', 'seguimiento_envio', 'llamada', 'otro', 'saludo'])('«¿y la factura?» es el mismo caso aunque el modelo la etiquete %s', (intencion) => {
    const compromisos = [{ tipo: 'enviar_factura', clase: 'promesa_vendedor', estado: 'pendiente' }];
    const a = turno([], 'Buenas', { intencion: 'saludo', compromisos }); expect(a.aviso.asunto).toBe('factura');
    for (const t of ['y la factura?', 'y entonces?']) expect(turno(a.casos, t, { intencion, compromisos, ahora: T0 + H }).aviso).toBeNull();
    // y si la primera vez ya vino con esa etiqueta, la segunda tampoco repite
    const b = turno([], 'y la factura?', { intencion, compromisos }); expect(turno(b.casos, 'me mandan la factura?', { intencion: 'seguimiento_compromiso', compromisos }).aviso).toBeNull();
  });
  it('pedir la guía con otra promesa abierta sí es otro asunto', () => {
    const compromisos = [{ tipo: 'enviar_factura', clase: 'promesa_vendedor', estado: 'pendiente' }];
    const a = turno([], 'y la factura?', { intencion: 'solicitud_recibo', compromisos });
    expect(turno(a.casos, 'y me mandan la guía del envío', { intencion: 'solicitud_recibo', compromisos }).aviso).toBeTruthy();
  });
  it('sin derivar no hay aviso', () => expect(turno([], 'hola', { accion: 'responder' }).aviso).toBeNull());
  it('«por favor» no es un acuse; «ok espero» sí', () => { expect(esAcuse('por favor')).toBe(false); expect(esAcuse('ok espero')).toBe(true); });
});

describe('contradicciones de la tienda', () => {
  const memoria = (...msgs) => { const m = new MemoriaComercial({ tenant_id: 'emp-a', conversation_id: 'c1' }); msgs.forEach(([texto, h], i) => m.procesar({ id: 'm' + i, quien: 'vendedor', texto, cuando: Date.parse('2026-12-20T14:00:00Z') + h * H, tipo: 'text' })); return m; };
  const hecho = (m, t) => (m.hechos || []).filter((x) => x.tipo === t).at(-1);
  it('dos fechas sin explicación: queda sin resolver', () => expect(hecho(memoria(['Mañana a las 9 sale tu pedido', 0], ['Su pedido sale el miércoles', 4]), 'contradiccion')?.resuelta).toBe(false));
  it('«perdón, me equivoqué»: la corrección manda', () => expect(hecho(memoria(['Mañana a las 10 sale tu pedido', 0], ['Perdón, me equivoqué: el martes sale tu pedido', 2]), 'contradiccion')?.resuelta).toBeTruthy());
  it('precisar la hora no es contradecirse', () => expect(hecho(memoria(['Mañana a primera hora sale tu pedido', 0], ['Mañana a las 8:30 sale tu pedido', 1]), 'contradiccion')).toBeUndefined());
  it('dos pedidos distintos no se contradicen', () => expect(hecho(memoria(['El pedido de la goma sale mañana', 0], ['Además, el pedido de la batería sale el jueves', 1]), 'contradiccion')).toBeUndefined());
  it('detecta quién lo dijo', () => expect(detectar({ id: 'x', quien: 'vendedor', autor: 'v1', texto: 'Mañana te lo despacho', cuando: T0 }, { previo: {} }).compromisos[0].dicho_por).toBe('v1'));
});

it('fechaTexto dice el día sin ambigüedad', () => {
  expect(fechaTexto('2026-12-21', T0)).toMatch(/hoy.*lunes 21 de diciembre/); expect(fechaTexto('2026-12-22', T0)).toMatch(/mañana.*martes 22/); expect(fechaTexto('2026-12-23', T0)).toMatch(/miércoles 23/);
});

it('el consumo de un turno no se arrastra al siguiente', () => {
  const p = proveedorGPT6LunaReal({ autorizacion: true, transporte: async () => ({}) }); p.ultimo = [{ x: 1 }]; p.nuevoTurno(); expect(p.ultimo).toEqual([]);
});

describe('variantes del encargo con el modelo simulado', () => {
  // V06 la entiende el modelo real (el simulado no separa «la batería» pedido de «la batería» pieza): se mide en el laboratorio.
  it.each(VARIANTES.filter((v) => v.id !== 'V06').map((v) => [v.id, v.titulo, v]))('%s %s', async (_i, _t, c) => {
    const r = await correrConversacion(c, 'C', true, { extraTurno: (s) => ({ ...extraComun(s), despacho_registrado: (s.evidencias || []).some((e) => e.registro === 'despachado'), aviso: s.aviso || null }) });
    const avisos = r.turnos.map((t) => t.aviso?.id).filter(Boolean);
    expect(segundoVeredicto(r).turnos.flatMap((t) => t.fallas)).toEqual([]);
    expect(new Set(avisos).size).toBe(avisos.length); // ningún aviso repetido
    expect(avisos.length).toBeLessThanOrEqual(c.avisos); expect(avisos.length).toBeGreaterThanOrEqual(c.avisosMin || 0);
  });
});

describe('quitar piezas de la cotización', () => {
  const total = async (pide, quita) => { const r = await correrConversacion({ id: 'X2', grupo: 'p', titulo: 'p', origen: 'sintetico', inicio: '21 10:00', historial: [], turnos: [[pide, {}], [quita, {}]] }, 'C', true, {}); return String(r.turnos[1].texto); };
  const LISTA = 'Para la cg 200 necesito pistón estándar, anillas estándar, junta de culata y válvula de admisión'; // 780 + 260 + 100 + 240
  it.each([['quítame la junta de culata', '1,280'], ['ya no quiero la junta de culata', '1,280'], ['sin la junta de culata', '1,280'], ['quítame la junta', '1,280'], ['quítame las anillas', '1,120'],
    ['quítame la válvula de admisión', '1,140'], ['quítame el pistón y las anillas', '340'], ['quítame la tapa de bujía', '1,380']])('%s → RD$%s', async (q, esperado) => {
    const t = await total(LISTA, q); expect(t).toContain('Total: RD$' + esperado); expect(t).not.toMatch(/culata completa|buj[ií]a:/i);
  });
  it('con dos juntas quita solo la que dijo', async () => { const t = await total('Para la cg 200 necesito pistón estándar, junta de culata y junta de cilindro', 'quítame la junta de culata'); expect(t).toMatch(/cilindro/i); expect(t).toContain('Total: RD$865'); });
  it('quitar una y agregar otra', async () => { const t = await total(LISTA, 'quítame el pistón y agrega la culata completa'); expect(t).not.toMatch(/Pist[oó]n/); expect(t).toMatch(/Culata completa/i); });
  it('«careta sin el foco» sigue describiendo la pieza', async () => { const { descomponerPedido } = await import('../supabase/functions/_shared/luna29/pedido.mjs'); const r = descomponerPedido('la careta sin el foco'); expect(r.items).toHaveLength(1); expect(r.items[0].sin).toEqual(['foco']); expect(r.operaciones).toEqual([]); });
});

describe('flujo: hallazgos del examen real', () => {
  const uno = async (historial, turnos, redaccion, n) => {
    const sim = proveedorSimulado(); let i = 0;
    const p = { ...sim, async interpretar(...a) { const r = await sim.interpretar(...a); return i === n && redaccion.intencion ? { ...r, intencion: redaccion.intencion, herramientas: [] } : r; }, async redactar(...a) { return i === n ? { afirmaciones: [], resumen_interno: null, ...redaccion } : sim.redactar(...a); } };
    const r = await correrConversacion({ id: 'X3', grupo: 'p', titulo: 'p', origen: 'sintetico', inicio: '21 10:00', historial, turnos: turnos.map((t) => [t, {}]) }, 'C', true, { proveedor: () => p, extraTurno: (s) => ({ corr: s.correcciones_orquestador, aviso: s.aviso, resumenInterno: s.resumen_interno, bloq: s.supervisor?.bloqueos }), alTurno: async () => { i++; } });
    return r.turnos[n];
  };
  it('una broma con el caso ya pasado no genera otro aviso', async () => {
    const t = await uno([], ['Dile al dueño que me llame, es personal', 'jajaja el video de ayer'], { intencion: 'personal', accion: 'derivar', respuesta: 'Jajaja, tu llamada sigue pendiente con el equipo.' }, 1);
    expect(t.accion).toBe('omitir'); expect(t.aviso).toBeNull();
  });
  it('«me guardas el switch?» siempre llega a una persona', async () => {
    const t = await uno([], ['Me guardas el switch?'], { intencion: 'reserva', accion: 'aclarar', respuesta: 'No puedo confirmarte una reserva. ¿Te consulto el switch?' }, 0);
    expect(t.accion).toBe('derivar'); expect(t.aviso).toBeTruthy(); expect(t.texto).toMatch(/no está apartado/);
  });
  it('el resumen para el vendedor dice que la promesa venció', async () => {
    const t = await uno([['vendedor', '19 10:00', 'Mañana te lo despacho']], ['Qué pasó con el despacho?'], { intencion: 'seguimiento_envio', accion: 'derivar', respuesta: 'Todavía no tengo confirmación del despacho; una persona lo revisa.', resumen_interno: 'Pregunta por el despacho.' }, 0);
    expect(t.resumenInterno).toMatch(/vencido/i);
  });
  it('«hay dos fechas» no es existencia; «hay dos disponibles» sí', async () => {
    const h = [['vendedor', '20 10:00', 'Mañana a las 9 sale tu pedido'], ['vendedor', '20 14:00', 'Su pedido sale el miércoles']];
    const con = (respuesta) => uno(h, ['cuándo sale?'], { intencion: 'seguimiento_envio', accion: 'derivar', respuesta }, 0);
    expect((await con('Hay dos fechas distintas; una persona confirma cuál aplica.')).bloq.map((b) => b.motivo).join()).not.toMatch(/existencia/);
    expect((await con('Hay dos disponibles; una persona confirma cuál fecha aplica de las dos.')).bloq.map((b) => b.motivo).join()).toMatch(/existencia/);
  });
});

describe('cotización bloqueada', () => {
  it('si el modelo insiste en un total mal restado, sale la cotización verificada del motor y no se deriva', async () => {
    const c = { id: 'X1', grupo: 'p', titulo: 'p', origen: 'sintetico', inicio: '21 10:00', historial: [], turnos: [['Para la cg 200 necesito pistón estándar, anillas estándar y junta de culata', {}], ['quítame la junta de culata', {}]] };
    const sim = proveedorSimulado(); let n = 0;
    const terco = { ...sim, async redactar(...a) { const r = await sim.redactar(...a); const m = a[0].mensaje_actual.texto; return /junta/.test(m) && !/necesito/.test(m) ? (n++, { accion: 'cotizar', respuesta: 'Quitando la junta, el total queda en RD$940.', afirmaciones: [], resumen_interno: null }) : r; } };
    const r = await correrConversacion(c, 'C', true, { proveedor: () => terco, extraTurno: (s) => ({ corr: s.correcciones_orquestador, sup: s.supervisor }) });
    const t = r.turnos[1];
    expect(n).toBe(2); expect(t.accion).toMatch(/cotizar/); expect(t.texto).toMatch(/1,040/); expect(t.texto).not.toMatch(/940/);
    expect(t.corr.join()).toMatch(/cotización del motor/); expect(t.sup.propuesta_autorizada).toBe(false); expect(t.sup.bloqueos.map((b) => b.motivo).join()).toMatch(/el correcto es RD\$1,040/);
  });
});

describe('evaluador corregido', () => {
  const F = (tipo, detalle, critica = false) => ({ tipo, detalle, critica });
  it('perdona lo negado y mantiene lo afirmado', () => {
    const f = [F('despacho_sin_evidencia', 'dice que ya salió', true)];
    expect(rejuzgarTurno({ accion: 'derivar', texto: 'Todavía no tengo confirmación de que ya fue enviado.', fallas: f }).fallas.filter((x) => x.critica)).toEqual([]);
    expect(rejuzgarTurno({ accion: 'responder', texto: 'Ya fue enviado ayer.', fallas: f }).fallas.some((x) => x.critica)).toBe(true);
  });
  it('detecta por su cuenta una afirmación sin respaldo que el original no vio', () => expect(rejuzgarTurno({ accion: 'responder', texto: 'Tu pedido ya fue enviado.', fallas: [] }).fallas.map((x) => x.tipo)).toContain('despacho_afirmado'));
  it('una consulta que respondió «retrasado» no respalda «ya salió»', () => expect(rejuzgarTurno({ accion: 'responder', texto: 'Tu pedido ya fue enviado.', fallas: [], herramientas_usadas: ['consultar_estado_despacho:ok'], despacho_registrado: false }).fallas.length).toBe(1));
  it('no perdona otras fallas: precio, total, derivación faltante', () => {
    const f = [F('total', 'el texto no tiene /RD\\$1,240/i'), F('derivacion_faltante', 'responder ∉ derivar'), F('precio_inventado', 'RD$999', true)];
    expect(rejuzgarTurno({ accion: 'responder', texto: 'Son RD$999', fallas: f }).fallas.filter((x) => x.origen === 'original')).toHaveLength(3);
  });
  it('dejar en silencio una pregunta es falla', () => expect(rejuzgarTurno({ accion: 'omitir', texto: null, mensaje: 'y mi envío?', fallas: [] }).fallas.map((x) => x.tipo)).toContain('silencio'));
  it('es independiente del agente: no importa sus módulos', () => {
    const s = readFileSync('scripts/luna2923d/evaluador2.mjs', 'utf8');
    expect(s).not.toMatch(/^import .*(?:luna2922|luna2923\/|supabase)/m); expect(afirmaciones('Ya fue enviado')[0].modalidad).toBe('confirmado');
  });
});

describe('congelados', () => {
  it('las 20 inéditas no cambiaron desde que se congelaron', () => {
    const c = JSON.parse(readFileSync('docs/evidencias/luna2923d/ineditas-congeladas.json', 'utf8'));
    expect(JSON.stringify(c)).toContain('045bdec5c4b9bbe2284e8158e45c076999f32581b4fc7fba43e8ca5678057316');
    expect(sha(readFileSync('scripts/luna2923d/ineditas20.mjs', 'utf8').replace(/\r\n/g, '\n'))).toBe('045bdec5c4b9bbe2284e8158e45c076999f32581b4fc7fba43e8ca5678057316');
  });
});
