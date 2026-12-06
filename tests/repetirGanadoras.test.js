// Repetir las ganadoras (06/12/2026). Datos ficticios con la forma de efectividad_publicaciones.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ganadorasParaRepetir, fechaRepetir, MIN_UDS_DESPUES, DIAS_PARA_REPETIR } from '../src/lib/repetirGanadoras.js';

const fila = (o) => ({
  bundle_id: o.id, producto_id: o.p || o.id, descripcion: o.id, publicado_at: o.at || '2026-10-11T19:48:00Z',
  dias_despues: o.dias ?? 7, uds_antes: o.ua ?? 0, uds_despues: o.ud ?? 0,
  uds_dia_antes: (o.ua ?? 0) / 7, uds_dia_despues: (o.ud ?? 0) / 7,
  ventas_antes: o.va ?? 0, ventas_despues: o.vd ?? 0, vistas: o.vistas ?? 0,
});

describe('qué publicaciones repetir', () => {
  it('una sola venta no es ganadora; 2+ unidades y más que antes, sí', () => {
    expect(MIN_UDS_DESPUES).toBe(2);
    const r = ganadorasParaRepetir([
      fila({ id: 'una-venta', ua: 0, ud: 1, vd: 2000 }),
      fila({ id: 'aceite', ua: 2, ud: 6, va: 599, vd: 1802 }),
      fila({ id: 'spray', ua: 0, ud: 3, vd: 580 }),
      fila({ id: 'igual', ua: 3, ud: 3, va: 900, vd: 900 }),
    ]);
    expect(r.map((x) => x.bundle_id)).toEqual(['aceite', 'spray']);
    expect(r[0].extra).toBeCloseTo(1203);
  });
  it('sin semana completa medida no cuenta', () => {
    expect(ganadorasParaRepetir([fila({ id: 'nueva', dias: 4, ud: 5, vd: 900 })])).toEqual([]);
  });
  it('si la misma pieza se volvió a publicar después, ya está repetida', () => {
    const r = ganadorasParaRepetir([
      fila({ id: 'vieja', p: 'P1', at: '2026-10-11T19:48:00Z', ud: 4, vd: 900 }),
      fila({ id: 'otra-vez', p: 'P1', at: '2026-11-01T19:48:00Z', dias: 7, ud: 0 }),
    ]);
    expect(r).toEqual([]);
  });
  it('máximo 3, las que más vendieron de más primero', () => {
    const r = ganadorasParaRepetir(['a', 'b', 'c', 'd'].map((id, i) => fila({ id, ud: 3, vd: 100 * (i + 1) })));
    expect(r.map((x) => x.bundle_id)).toEqual(['d', 'c', 'b']);
    expect(ganadorasParaRepetir(null)).toEqual([]);
  });
});

describe('para cuándo', () => {
  const ahora = new Date('2026-12-06T22:00:00Z'); // 6:00 pm en RD
  it('3 semanas después, a la misma hora de RD', () => {
    expect(DIAS_PARA_REPETIR).toBe(21);
    expect(fechaRepetir('2026-11-30T18:15:00Z', ahora)).toBe('2026-12-21T14:15');
  });
  it('si las 3 semanas ya pasaron, mañana a esa hora', () => {
    expect(fechaRepetir('2026-10-11T19:48:00Z', ahora)).toBe('2026-12-07T15:48');
  });
  it('fecha mala → null', () => {
    expect(fechaRepetir('no', ahora)).toBeNull();
  });
});

describe('la caja no publica sola', () => {
  const ui = readFileSync(new URL('../src/components/equipo/EfectividadPublicaciones.jsx', import.meta.url), 'utf8');
  it('solo llena el Paso 3 con prefillDesdeBundle (el dueño programa); no escribe en la base', () => {
    expect(ui).toMatch(/prefillDesdeBundle\(\{/);
    expect(ui).toMatch(/onReusar\(prefill\)/);
    expect(ui).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.upsert\(|functions\.invoke/);
  });
});
