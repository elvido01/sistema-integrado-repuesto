import { describe, it, expect } from 'vitest';
import { porSeguidores, metricasFacebook, metricasInstagram, medirDestino } from '../supabase/functions/_shared/metricas.mjs';
import { pctNoSeguidores, resumenNoSeguidores, porBundleNoSeguidores, MINIMO_VISTAS } from '../src/lib/publicoNoSeguidores.js';

function fetchFalso(respuestas) {
  const pedidos = [];
  let i = 0;
  const fn = async (url) => {
    pedidos.push(url);
    const r = respuestas[i++] || {};
    return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => r.body ?? {} };
  };
  fn.pedidos = pedidos;
  return fn;
}

describe('porSeguidores (respuesta de Meta con breakdown)', () => {
  it('forma total_value.breakdowns', () => {
    const data = [{ name: 'post_media_view', total_value: { value: 100, breakdowns: [{ dimension_keys: ['is_from_followers'],
      results: [{ dimension_values: ['true'], value: 30 }, { dimension_values: ['false'], value: 70 }] }] } }];
    expect(porSeguidores(data)).toEqual({ seguidores: 30, no_seguidores: 70 });
  });
  it('forma de objeto {true,false} en values', () => {
    expect(porSeguidores([{ name: 'post_media_view', values: [{ value: { true: 5, false: 15 } }] }]))
      .toEqual({ seguidores: 5, no_seguidores: 15 });
  });
  it('sin desglose → null (nunca un cero inventado)', () => {
    expect(porSeguidores([{ name: 'post_media_view', values: [{ value: 40 }] }])).toBeNull();
    expect(porSeguidores([])).toBeNull();
    expect(porSeguidores(undefined)).toBeNull();
  });
});

describe('medidor', () => {
  it('Facebook feed: pide el desglose aparte y lo devuelve', async () => {
    const f = fetchFalso([
      { body: { reactions: { summary: { total_count: 2 } } } }, {}, {}, {}, {},
      { body: { data: [{ name: 'post_media_view', values: [{ value: { true: 10, false: 90 } }] }] } },
    ]);
    const m = await metricasFacebook({ fetchFn: f, token: 'T', id: 'P' });
    expect(m).toMatchObject({ ok: true, vistas_seguidores: 10, vistas_no_seguidores: 90 });
    expect(f.pedidos[5]).toContain('metric=post_media_view&breakdown=is_from_followers');
  });
  it('Facebook feed: si Meta rechaza el desglose, lo demás sigue y queda en null', async () => {
    const f = fetchFalso([
      { body: { reactions: { summary: { total_count: 2 } } } }, {}, {}, {}, {},
      { status: 400, body: { error: { message: 'breakdown no válido' } } },
    ]);
    const m = await metricasFacebook({ fetchFn: f, token: 'T', id: 'P' });
    expect(m).toMatchObject({ ok: true, likes: 2, vistas_seguidores: null, vistas_no_seguidores: null });
    expect(m.raw.por_seguidores).toEqual({ error: 'breakdown no válido' });
  });
  it('Instagram imagen: pide follows aparte → seguidores ganados', async () => {
    const f = fetchFalso([
      { body: { like_count: 1, comments_count: 0 } },
      { body: { data: [{ name: 'reach', values: [{ value: 50 }] }] } },
      { body: { data: [{ name: 'follows', values: [{ value: 3 }] }] } },
    ]);
    const m = await metricasInstagram({ fetchFn: f, token: 'T', id: 'IG' });
    expect(m).toMatchObject({ ok: true, reach: 50, followers_gained: 3 });
    expect(f.pedidos[2]).toContain('metric=follows');
  });
  it('Instagram reel: no pregunta follows (Instagram no lo da)', async () => {
    const f = fetchFalso([{ body: { like_count: 1 } }, { body: { data: [] } }]);
    const m = await medirDestino({ fetchFn: f, token: 'T', platform: 'instagram', placement: 'reel', id: 'R' });
    expect(m.followers_gained).toBeNull();
    expect(f.pedidos.some((u) => u.includes('follows'))).toBe(false);
  });
});

describe('lectura en «¿Qué publicación vende?»', () => {
  it('% de no seguidores, solo con vistas suficientes', () => {
    expect(pctNoSeguidores({ vistas_seguidores: 25, vistas_no_seguidores: 75 })).toBe(75);
    expect(pctNoSeguidores({ vistas_seguidores: 1, vistas_no_seguidores: MINIMO_VISTAS - 2 })).toBeNull();
    expect(pctNoSeguidores(undefined)).toBeNull();
  });
  it('resumen de todas y mapa por promoción', () => {
    const mapa = porBundleNoSeguidores([
      { bundle_id: 'a', vistas_seguidores: 20, vistas_no_seguidores: 80, seguidores_ganados: null },
      { bundle_id: 'b', vistas_seguidores: null, vistas_no_seguidores: null, seguidores_ganados: 4 },
      { bundle_id: null, vistas_seguidores: 999 },
    ]);
    expect(Object.keys(mapa)).toEqual(['a', 'b']);
    expect(resumenNoSeguidores(mapa)).toEqual({ pct: 80, medidas: 1, vistas: 100, ganados: 4, conGanados: 1 });
    expect(resumenNoSeguidores({})).toBeNull();
  });
});
