// Probar dos ganchos (06/12/2026). Datos ficticios.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ganchoDelDia, ganchoDeUrl, ganchoPorBundle, compararGanchos, MINIMO_PARA_COMPARAR } from '../src/lib/compararGanchos.js';

describe('qué gancho toca y cuál llevó cada publicación', () => {
  it('se alterna cada día (el 06/12/2026 tocó ¿Pregunta?)', () => {
    expect(ganchoDelDia('2026-12-06')).toBe('pregunta');
    expect(ganchoDelDia('2026-12-07')).toBe('nombre');
    expect(ganchoDelDia('2026-12-08')).toBe('pregunta');
    expect(ganchoDelDia('mala')).toBe('pregunta');
  });
  it('se lee del nombre del archivo; sin marca de plantilla es arte de Hermes', () => {
    expect(ganchoDeUrl('https://x/promos/1-ab-plantilla-pregunta-post.png')).toBe('pregunta');
    expect(ganchoDeUrl('https://x/promos/1-ab-plantilla-nombre-historia.png')).toBe('nombre');
    expect(ganchoDeUrl('https://x/promos/1-ab-plantilla-post.png')).toBe('plantilla');
    expect(ganchoDeUrl('https://x/promos/1791825690603-bojufomh1er-feed.png')).toBe('hermes');
    expect(ganchoDeUrl('')).toBeNull();
  });
  it('por promoción: la imagen de plantilla manda sobre el video que sale de ella', () => {
    const g = ganchoPorBundle([
      { publication_bundle_id: 'B1', media_url: 'https://x/reel.mp4' },
      { publication_bundle_id: 'B1', image_url: 'https://x/promos/1-plantilla-nombre-post.png' },
      { publication_bundle_id: 'B2', image_url: 'https://x/promos/1-feed.png' },
      { publication_bundle_id: null, image_url: 'https://x/a.png' },
    ]);
    expect(g).toEqual({ B1: 'nombre', B2: 'hermes' });
  });
});

describe('comparar', () => {
  it('promedios por gancho, más vistas primero; con pocas, marcado', () => {
    const filas = [
      { bundle_id: 'a', vistas: 300, alcance: 200, interacciones: 4, uds_despues: 2 },
      { bundle_id: 'b', vistas: 100, alcance: 80, interacciones: 1, uds_despues: 0 },
      { bundle_id: 'c', vistas: 200, alcance: 100, interacciones: 2, uds_despues: 1 },
      { bundle_id: 'd', vistas: 999 }, // sin gancho conocido: fuera
    ];
    const r = compararGanchos(filas, { a: 'pregunta', b: 'nombre', c: 'pregunta' });
    expect(r.map((x) => x.gancho)).toEqual(['pregunta', 'nombre']);
    expect(r[0]).toMatchObject({ n: 2, vistas: 250, alcance: 150, interacciones: 3, uds: 1.5, suficiente: false });
    expect(MINIMO_PARA_COMPARAR).toBe(5);
    const muchas = Array.from({ length: 5 }, (_, i) => ({ bundle_id: `p${i}`, vistas: 10 }));
    expect(compararGanchos(muchas, Object.fromEntries(muchas.map((f) => [f.bundle_id, 'nombre'])))[0].suficiente).toBe(true);
  });
});

describe('sin tocar la base ni el publicador', () => {
  const ui = readFileSync(new URL('../src/components/equipo/ArteConPlantilla.jsx', import.meta.url), 'utf8');
  const ef = readFileSync(new URL('../src/components/equipo/EfectividadPublicaciones.jsx', import.meta.url), 'utf8');
  it('el gancho va en el nombre del archivo que sube el Arte gratis', () => {
    expect(ui).toMatch(/-plantilla-\$\{tipoTitulo\}-\$\{fmt\}\.png/);
    expect(ui).toMatch(/useState\(ganchoHoy\)/);
  });
  it('la tarjeta solo LEE los archivos de las promociones', () => {
    expect(ef).toMatch(/from\('hermes_publication_jobs'\)\.select\('publication_bundle_id, image_url, media_url'\)/);
    expect(ef).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.upsert\(/);
  });
});
