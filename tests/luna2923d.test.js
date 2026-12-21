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
