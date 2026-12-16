import { describe, it, expect } from 'vitest';
import {
  clasificarEnvio, buscarEnHistorial, conLimite, ejecutarLote, MAX_POR_LOTE,
} from '../supabase/functions/_shared/seguimientoLuna.mjs';

describe('clasificarEnvio', () => {
  it('confirmado solo con éxito y id del proveedor', () => {
    expect(clasificarEnvio({ ok: true, status: 200, body: { success: true, data: { messageId: 'wamid.1' } } }))
      .toEqual({ resultado: 'enviado', externo: 'wamid.1' });
  });
  it.each([
    ['sin respuesta', null],
    ['200 sin id', { ok: true, status: 200, body: { success: true, data: {} } }],
    ['200 con id vacío', { ok: true, status: 200, body: { data: { messageId: '  ' } } }],
    ['200 success:false', { ok: true, status: 200, body: { success: false, data: { messageId: 'x' } } }],
    ['409 clave en proceso', { ok: false, status: 409, body: {} }],
    ['429', { ok: false, status: 429, body: {} }],
    ['500', { ok: false, status: 500, body: {} }],
    ['502', { ok: false, status: 502, body: {} }],
  ])('%s → incierto', (_, r) => expect(clasificarEnvio(r).resultado).toBe('incierto'));
  it.each([400, 401, 402, 403, 404, 422])('%i → rechazado (no salió)', (s) =>
    expect(clasificarEnvio({ ok: false, status: s, body: {} }).resultado).toBe('rechazado_proveedor'));
});

describe('buscarEnHistorial', () => {
  const reservado = '2026-12-16T15:00:00Z';
  const m = (o) => ({ id: 'w1', message: 'Hola', direction: 'outgoing', createdAt: '2026-12-16T15:00:05Z', ...o });
  it('encuentra el mensaje saliente con el mismo texto', () =>
    expect(buscarEnHistorial([m()], 'Hola', reservado)).toBe('w1'));
  it('ignora espacios extra', () => expect(buscarEnHistorial([m({ message: ' Hola\n' })], 'Hola', reservado)).toBe('w1'));
  it.each([
    ['entrante', m({ direction: 'incoming' })],
    ['otro texto', m({ message: 'Otro' })],
    ['anterior a la reserva', m({ createdAt: '2026-12-16T14:50:00Z' })],
    ['sin id', m({ id: '' })],
  ])('no confunde un %s', (_, x) => expect(buscarEnHistorial([x], 'Hola', reservado)).toBeNull());
  it('entradas inválidas', () => {
    expect(buscarEnHistorial(null, 'Hola', reservado)).toBeNull();
    expect(buscarEnHistorial([m()], 'Hola', 'no-fecha')).toBeNull();
  });
});

describe('conLimite', () => {
  it('vence', async () => { await expect(conLimite(new Promise(() => {}), 10)).rejects.toThrow('timeout'); });
  it('deja pasar lo que llega a tiempo', async () => { await expect(conLimite(Promise.resolve(7), 50)).resolves.toBe(7); });
});

// Base falsa: reserva exclusiva por oportunidad, como la de PostgreSQL.
function baseFalsa(pendientes = ['o1'], conciliar = []) {
  const reservas = new Set();
  const preparados = new Set();
  const resultados = [];
  return {
    resultados,
    rpc: async (nombre, a) => {
      if (nombre === 'luna27_por_enviar') return { enviar: pendientes, conciliar };
      if (nombre === 'luna27_reservar') {
        if (reservas.has(a.p_oportunidad)) return null;
        reservas.add(a.p_oportunidad);
        return { intento: 'i-' + a.p_oportunidad, texto: '¡Saludos!', conversacion: 'zc', cuenta: 'ca' };
      }
      // 2.7.7: validación final antes de transmitir; solo una vez por intento.
      if (nombre === 'luna27_preparar') {
        if (preparados.has(a.p_intento)) return { ok: false, motivo: 'estado_invalido' };
        preparados.add(a.p_intento);
        return { ok: true, intento: a.p_intento, texto: '¡Saludos!', conversacion: 'zc', cuenta: 'ca' };
      }
      // 2.8.2.1: control final antes del proveedor (aquí siempre conforme).
      if (nombre === 'luna2821_ultimo_control') return { ok: true };
      if (nombre === 'luna2821_no_transmitido') { resultados.push({ no_transmitido: a.p_intento }); return true; }
      if (nombre === 'luna27_resultado') { resultados.push(a); return true; }
      throw new Error('rpc desconocida');
    },
  };
}

describe('ejecutarLote', () => {
  it('simulación: no reserva ni llama al proveedor', async () => {
    const db = baseFalsa(['o1', 'o2']);
    let llamadas = 0;
    const r = await ejecutarLote({ ...db, envioReal: false, enviar: async () => { llamadas++; }, historial: async () => { llamadas++; } });
    expect(llamadas).toBe(0);
    expect(r).toMatchObject({ envioReal: false, pendientes: 2 });
    expect(db.resultados).toHaveLength(0);
  });

  it('envía con la reserva como clave de idempotencia y anota el id', async () => {
    const db = baseFalsa(['o1']);
    const claves = [];
    await ejecutarLote({ ...db, envioReal: true, ms: 50,
      enviar: async ({ clave }) => { claves.push(clave); return { ok: true, status: 200, body: { data: { messageId: 'w' } } }; } });
    expect(claves).toEqual(['i-o1']);
    expect(db.resultados[0]).toMatchObject({ p_resultado: 'enviado', p_externo: 'w' });
  });

  it('timeout: incierto, detiene el lote y no reintenta', async () => {
    const db = baseFalsa(['o1', 'o2']);
    let envios = 0;
    const r = await ejecutarLote({ ...db, envioReal: true, ms: 10, enviar: () => { envios++; return new Promise(() => {}); } });
    expect(envios).toBe(1);
    expect(r.conteo).toEqual({ incierto: 1 });
    expect(db.resultados[0].p_resultado).toBe('incierto');
  });

  it('40 lotes simultáneos sobre la misma oportunidad: un solo envío', async () => {
    const db = baseFalsa(['o1']);
    let envios = 0;
    const enviar = async () => { envios++; return { ok: true, status: 200, body: { data: { messageId: 'w' } } }; };
    await Promise.all(Array.from({ length: 40 }, () => ejecutarLote({ ...db, envioReal: true, ms: 50, enviar })));
    expect(envios).toBe(1);
  });

  it(`no envía más de ${MAX_POR_LOTE} por lote`, async () => {
    const db = baseFalsa(Array.from({ length: 12 }, (_, i) => 'o' + i));
    let envios = 0;
    await ejecutarLote({ ...db, envioReal: true, ms: 50,
      enviar: async () => { envios++; return { ok: true, status: 200, body: { data: { messageId: 'w' + envios } } }; } });
    expect(envios).toBe(MAX_POR_LOTE);
  });

  it('conciliación solo lee el historial y jamás reenvía', async () => {
    const db = baseFalsa([], [{ intento: 'i9', texto: 'Hola', reservado: '2026-12-16T15:00:00Z', conversacion: 'zc', cuenta: 'ca' }]);
    let envios = 0;
    await ejecutarLote({ ...db, envioReal: true, ms: 50, enviar: async () => { envios++; },
      historial: async () => ({ ok: true, body: { messages: [{ id: 'w9', message: 'Hola', direction: 'outgoing', createdAt: '2026-12-16T15:00:03Z' }] } }) });
    expect(envios).toBe(0);
    expect(db.resultados[0]).toMatchObject({ p_intento: 'i9', p_resultado: 'enviado', p_externo: 'w9' });
  });

  it('si no se puede anotar el resultado, se detiene (queda transmitiendo, sin reenvío)', async () => {
    const db = baseFalsa(['o1', 'o2']);
    const rpc = async (n, a) => { if (n === 'luna27_resultado') throw new Error('caída'); return db.rpc(n, a); };
    let envios = 0;
    const r = await ejecutarLote({ rpc, envioReal: true, ms: 50,
      enviar: async () => { envios++; return { ok: true, status: 200, body: { data: { messageId: 'w' } } }; } });
    expect(envios).toBe(1);
    expect(r.conteo).toEqual({ sin_anotar: 1 });
  });
});

// 2.8.2.1: control final inmediatamente antes del proveedor.
describe('ejecutarLote — control final (2.8.2.1)', () => {
  const conControl = (respuesta) => {
    const db = baseFalsa(['o1', 'o2']);
    const rpc = db.rpc;
    return { ...db, rpc: async (n, a) => {
      if (n === 'luna2821_ultimo_control') {
        if (respuesta instanceof Error) throw respuesta;
        return typeof respuesta === 'function' ? respuesta(a) : respuesta;
      }
      return rpc(n, a);
    } };
  };
  const enviarOk = (cuenta) => async () => { cuenta.n++; return { ok: true, status: 200, body: { data: { messageId: 'w' } } }; };

  it('el cliente escribió después de preparar → no se llama al proveedor y sigue con el siguiente', async () => {
    const db = conControl((a) => (a.p_intento === 'i-o1' ? { ok: false, motivo: 'mensaje_nuevo_cliente' } : { ok: true }));
    const cuenta = { n: 0 };
    const r = await ejecutarLote({ ...db, envioReal: true, ms: 50, enviar: enviarOk(cuenta) });
    expect(cuenta.n).toBe(1);
    expect(r.conteo).toEqual({ cancelado_ultimo_control: 1, enviado: 1 });
    expect(db.resultados.map((x) => x.p_intento)).toEqual(['i-o2']);
  });
  it('la base no responde al control → no se transmite y el lote se detiene (sin reenvíos)', async () => {
    const db = conControl(new Error('ECONNRESET'));
    const cuenta = { n: 0 };
    const r = await ejecutarLote({ ...db, envioReal: true, ms: 50, enviar: enviarOk(cuenta) });
    expect(cuenta.n).toBe(0);
    expect(r.conteo).toEqual({ control_no_disponible: 1 });
    // Se cierra como «no transmitido» (no queda incierto ni se reenvía).
    expect(db.resultados).toEqual([{ no_transmitido: 'i-o1' }]);
  });
  it('respuesta vacía del control → tampoco se transmite', async () => {
    const db = conControl(null);
    const cuenta = { n: 0 };
    await ejecutarLote({ ...db, envioReal: true, ms: 50, enviar: enviarOk(cuenta) });
    expect(cuenta.n).toBe(0);
  });
});
