import { describe, it, expect } from 'vitest';
import { cuerpoZernio, leerPlataforma, publicarPorZernio, tituloYoutube, PROCESANDO } from '../supabase/functions/_shared/zernioPublicar.mjs';

const sinEspera = async () => {};
// fetch falso: una respuesta por llamada, y guarda lo que se pidió.
function fetchGuion(respuestas) {
  const llamadas = [];
  const fn = async (url, opts) => {
    llamadas.push({ url, opts });
    const r = respuestas[Math.min(llamadas.length - 1, respuestas.length - 1)];
    return { ok: r.status < 400, status: r.status, json: async () => r.body };
  };
  fn.llamadas = llamadas;
  return fn;
}
const post = (estado, extra = {}) => ({
  post: { _id: 'P1', status: estado, platforms: [{ platform: 'tiktok', status: estado, ...extra }] },
});

describe('cuerpo para Zernio', () => {
  it('TikTok: público, con los permisos de la pantalla y el consentimiento', () => {
    const c = cuerpoZernio({ platform: 'tiktok', accountId: 'A', video: 'https://x/v.mp4', texto: 'Hola', opciones: { modo: 'directo', comentarios: false } });
    expect(c.publishNow).toBe(true);
    expect(c.mediaItems).toEqual([{ type: 'video', url: 'https://x/v.mp4' }]);
    expect(c.platforms).toEqual([{ platform: 'tiktok', accountId: 'A' }]);
    expect(c.tiktokSettings.privacy_level).toBe('PUBLIC_TO_EVERYONE');
    expect(c.tiktokSettings.allow_comment).toBe(false);
    expect(c.tiktokSettings.allow_duet).toBe(false);
    expect(c.tiktokSettings.commercialContentType).toBe('none');
    expect(c.tiktokSettings.content_preview_confirmed).toBe(true);
    expect(c.tiktokSettings.express_consent_given).toBe(true);
  });
  it('TikTok en modo bandeja: los interruptores apagados por defecto no cuentan', () => {
    const t = cuerpoZernio({ platform: 'tiktok', accountId: 'A', video: 'v', texto: 'x', opciones: { modo: 'bandeja', comentarios: false, duo: false, stitch: false } }).tiktokSettings;
    expect([t.allow_comment, t.allow_duet, t.allow_stitch]).toEqual([true, true, true]);
  });
  it('TikTok sin interruptores (Hermes): comentarios, dúo y stitch abiertos', () => {
    const t = cuerpoZernio({ platform: 'tiktok', accountId: 'A', video: 'v', texto: 'x' }).tiktokSettings;
    expect([t.allow_comment, t.allow_duet, t.allow_stitch]).toEqual([true, true, true]);
  });
  it('TikTok contenido comercial lleva su etiqueta', () => {
    const t = cuerpoZernio({ platform: 'tiktok', accountId: 'A', video: 'v', texto: 'x', opciones: { modo: 'directo', comercial: true, contenido_de_marca: true, tu_marca: true } }).tiktokSettings;
    expect(t.commercialContentType).toBe('brand_content');
    expect(t.isBrandOrganicPost).toBe(true);
  });
  it('YouTube: público, título de la primera línea (máx. 100)', () => {
    const c = cuerpoZernio({ platform: 'youtube', accountId: 'Y', video: 'v', texto: `\n${'A'.repeat(150)}\nresto` });
    const d = c.platforms[0].platformSpecificData;
    expect(d.visibility).toBe('public');
    expect(d.madeForKids).toBe(false);
    expect(d.title.length).toBeLessThanOrEqual(100);
    expect(tituloYoutube('')).toBe('Repuestos');
  });
});

describe('publicarPorZernio', () => {
  it('publicado con enlace: público, id de TikTok y post de Zernio', async () => {
    const f = fetchGuion([{ status: 201, body: post('published', { platformPostId: '7', platformPostUrl: 'https://tiktok/v/7' }) }]);
    const r = await publicarPorZernio({ fetchFn: f, apiKey: 'K', platform: 'tiktok', accountId: 'A', media: { video: 'v' }, texto: 't', idempotencia: 'I', esperar: sinEspera });
    expect(r).toMatchObject({ ok: true, external_post_id: '7', external_url: 'https://tiktok/v/7', provider_job_id: 'P1', privacidad: 'public' });
    expect(f.llamadas[0].opts.headers.Authorization).toBe('Bearer K');
    expect(f.llamadas[0].opts.headers['Idempotency-Key']).toBe('I');
    expect(f.llamadas[0].url).not.toContain('K');
  });
  it('todavía subiendo: ok pero PROCESANDO, sin inventar enlace', async () => {
    const f = fetchGuion([{ status: 201, body: post('uploading') }, { status: 200, body: post('uploading') }]);
    const r = await publicarPorZernio({ fetchFn: f, apiKey: 'K', platform: 'tiktok', accountId: 'A', media: { video: 'v' }, texto: 't', esperar: sinEspera, vueltas: 2 });
    expect(r).toMatchObject({ ok: true, external_url: null, provider_job_id: 'P1', privacidad: PROCESANDO });
    expect(f.llamadas[1].url).toMatch(/\/posts\/P1$/);
  });
  it('falló en la red: fallo con el motivo', async () => {
    const f = fetchGuion([{ status: 207, body: post('failed', { errorMessage: 'video muy corto' }) }]);
    const r = await publicarPorZernio({ fetchFn: f, apiKey: 'K', platform: 'tiktok', accountId: 'A', media: { video: 'v' }, texto: 't', esperar: sinEspera });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('video muy corto');
  });
  it('Zernio no creó el post: fallo', async () => {
    const f = fetchGuion([{ status: 400, body: { error: 'privacy level' } }]);
    const r = await publicarPorZernio({ fetchFn: f, apiKey: 'K', platform: 'tiktok', accountId: 'A', media: { video: 'v' }, texto: 't', esperar: sinEspera });
    expect(r).toMatchObject({ ok: false, error: 'privacy level' });
  });
  it('sin llave o sin video no llama a nadie', async () => {
    const f = fetchGuion([{ status: 201, body: {} }]);
    expect((await publicarPorZernio({ fetchFn: f, apiKey: '', platform: 'tiktok', media: { video: 'v' } })).ok).toBe(false);
    expect((await publicarPorZernio({ fetchFn: f, apiKey: 'K', platform: 'tiktok', media: {} })).ok).toBe(false);
    expect(f.llamadas.length).toBe(0);
  });
  it('leerPlataforma acepta la respuesta de GET (post en la raíz)', () => {
    const v = leerPlataforma({ _id: 'P2', platforms: [{ platform: 'youtube', status: 'published', platformPostId: 'abc', platformPostUrl: 'https://youtu.be/abc' }] }, 'youtube');
    expect(v).toMatchObject({ postId: 'P2', estado: 'published', platformPostId: 'abc', url: 'https://youtu.be/abc' });
  });
});
