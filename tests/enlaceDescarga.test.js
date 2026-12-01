import { describe, expect, it } from 'vitest';
import { enlaceDescarga } from '../src/lib/enlaceDescarga.js';

describe('enlaceDescarga', () => {
  const u = 'https://x.supabase.co/storage/v1/object/public/ai-marketing/promos/1-historia.png';
  it('descarga con nombre y la extensión del archivo', () => {
    expect(enlaceDescarga(u, '2026-12-01_tanque_historia_9x16.png')).toBe(u + '?download=2026-12-01_tanque_historia_9x16.png');
    expect(enlaceDescarga(u.replace('.png', '.mp4'), 'TANQUE GASOLINA ÑANDÚ/AZUL')).toBe(u.replace('.png', '.mp4') + '?download=tanque-gasolina-nandu-azul.mp4');
    expect(enlaceDescarga(u + '?v=2', '')).toBe(u + '?v=2&download=publicacion.png');
    expect(enlaceDescarga('https://otro.com/a.png', 'x')).toBe('https://otro.com/a.png');
  });
});
