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

describe('Instagram por día (toda la cuenta)', () => {
  it('pide reach por follow_type y views también por follow_type del día en hora de RD', async () => {
    const { publicoInstagramDia } = await import('../supabase/functions/_shared/metricas.mjs');
    const desg = (si, no) => ({ body: { data: [{ name: 'x', total_value: { breakdowns: [{ dimension_keys: ['follow_type'],
      results: [{ dimension_values: ['FOLLOWER'], value: si }, { dimension_values: ['NON_FOLLOWER'], value: no }] }] } }] } });
    const f = fetchFalso([desg(40, 160), desg(100, 300)]);
    const m = await publicoInstagramDia({ fetchFn: f, token: 'T', igUserId: 'IGU', fecha: '2026-12-07' });
    expect(m).toMatchObject({ ok: true, alcance_seguidores: 40, alcance_no_seguidores: 160, vistas_seguidores: 100, vistas_no_seguidores: 300 });
    const since = Date.UTC(2026, 11, 7, 4) / 1000;
    expect(f.pedidos[0]).toContain(`metric=reach&period=day&metric_type=total_value&breakdown=follow_type&since=${since}&until=${since + 86400}`);
    expect(f.pedidos[1]).toContain('metric=views&period=day&metric_type=total_value&breakdown=follow_type');
  });
  it('si una falla la otra sigue; si fallan las dos, no se guarda', async () => {
    const { publicoInstagramDia } = await import('../supabase/functions/_shared/metricas.mjs');
    const malo = { status: 400, body: { error: { message: 'no' } } };
    const f = fetchFalso([malo, { body: { data: [{ name: 'views', values: [{ value: { follower: 5, non_follower: 45 } }] }] } }]);
    expect(await publicoInstagramDia({ fetchFn: f, token: 'T', igUserId: 'I', fecha: '2026-12-07' }))
      .toMatchObject({ ok: true, alcance_seguidores: null, vistas_no_seguidores: 45 });
    expect((await publicoInstagramDia({ fetchFn: fetchFalso([malo, malo]), token: 'T', igUserId: 'I', fecha: '2026-12-07' })).ok).toBe(false);
    expect((await publicoInstagramDia({ fetchFn: fetchFalso([]), token: 'T', igUserId: 'I', fecha: 'ayer' })).ok).toBe(false);
  });
  it('resumen de los días para la pantalla', async () => {
    const { resumenInstagramDia } = await import('../src/lib/publicoNoSeguidores.js');
    const r = resumenInstagramDia([
      { fecha: '2026-12-06', alcance_seguidores: 30, alcance_no_seguidores: 70, vistas_seguidores: null, vistas_no_seguidores: null },
      { fecha: '2026-12-07', alcance_seguidores: 10, alcance_no_seguidores: 90, vistas_seguidores: 1, vistas_no_seguidores: 2 },
    ]);
    expect(r).toEqual({ pctAlcance: 80, pctVistas: null, dias: 2,
      ultimos: [{ fecha: '2026-12-07', pct: 90 }, { fecha: '2026-12-06', pct: 70 }] });
    expect(resumenInstagramDia([])).toBeNull();
  });
});

describe('forma real de Facebook (07/12/2026)', () => {
  it('values con is_from_followers "1"/"0"', () => {
    expect(porSeguidores([{ name: 'post_media_view', period: 'lifetime',
      values: [{ value: 2, is_from_followers: '1' }, { value: 5, is_from_followers: '0' }] }]))
      .toEqual({ seguidores: 2, no_seguidores: 5 });
  });
  it('reel de Facebook: ya no pregunta el desglose', async () => {
    const f = fetchFalso([{ body: {} }, {}, {}, {}, {}]);
    await medirDestino({ fetchFn: f, token: 'T', platform: 'facebook', placement: 'reel', id: 'V' });
    expect(f.pedidos.some((u) => u.includes('breakdown='))).toBe(false);
  });
});
