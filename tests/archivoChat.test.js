import { describe, it, expect } from 'vitest';
import { archivoDeZernio, tipoSeguro, textoDelMensaje } from '../supabase/functions/_shared/archivoChat.mjs';
import { barrasDeOnda, relojAudio } from '../src/lib/ondaAudio.js';

describe('archivos del chat', () => {
  it('la llave de Zernio solo va a la ruta de archivos de WhatsApp', () => {
    const bien = 'https://zernio.com/api/v1/whatsapp/media/1004044995866567?accountId=6b0b2ea9f0b316ca07195a91';
    expect(archivoDeZernio(bien)).toEqual({ media: '1004044995866567', cuenta: '6b0b2ea9f0b316ca07195a91' });
    for (const mal of [
      'http://zernio.com/api/v1/whatsapp/media/1?accountId=a', 'https://zernio.com.malo.do/api/v1/whatsapp/media/1?accountId=a',
      'https://zernio.com/api/v1/whatsapp/media/../../accounts?accountId=a', 'https://zernio.com/api/v1/whatsapp/media/1?accountId=a&x=1',
      'https://zernio.com/api/v1/whatsapp/media/1?accountId=a\nx', 'https://zernio.com/api/v1/accounts', '', null,
    ]) expect(archivoDeZernio(mal)).toBeNull();
  });
  it('lo que podría ejecutar código sale como descarga, y un error no es un archivo', () => {
    expect(tipoSeguro('audio/ogg; codecs=opus')).toBe('audio/ogg');
    expect(tipoSeguro('image/jpeg')).toBe('image/jpeg');
    expect(tipoSeguro('image/svg+xml')).toBe('application/octet-stream');
    expect(tipoSeguro(null)).toBe('application/octet-stream');
    expect(tipoSeguro('text/html')).toBeNull();
    expect(tipoSeguro('application/json')).toBeNull();
  });
  it('quita la etiqueta automática, nunca lo que escribió la persona', () => {
    for (const t of ['📎 Audio', '🎤 Audio', '📎 Imagen', '[image]']) expect(textoDelMensaje(t, true)).toBe('');
    expect(textoDelMensaje('📎 Imagen', false)).toBe('📎 Imagen');
    expect(textoDelMensaje('🎤 Audio del motor roto', true)).toBe('🎤 Audio del motor roto');
  });
  it('dibuja la onda y el reloj', () => {
    const b = barrasDeOnda(Float32Array.from({ length: 1000 }, (_, i) => (i < 500 ? 0.1 : 0.5)), 10);
    expect(b).toHaveLength(10);
    expect(b[9]).toBeCloseTo(1); expect(b[0]).toBeCloseTo(0.2);
    expect(barrasDeOnda(null, 4)).toEqual([0, 0, 0, 0]);
    expect(relojAudio(65.9)).toBe('1:05'); expect(relojAudio(Infinity)).toBe('0:00');
  });
});
