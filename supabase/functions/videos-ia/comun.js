// Copia exacta de unirGuion y huellaNarracion de src/lib/videosIA.js: la
// función no puede importar fuera de supabase/functions. tests/videosIA.test.js
// comprueba que las dos copias dan lo mismo; si cambias una, cambia la otra.

export function unirGuion(guion) {
  const piezas = (guion?.piezas || []).map((p) => String(p || '').replace(/\s+/g, ' ').trim());
  let texto = '';
  const tramo = (t) => {
    const a = texto.length;
    texto += t;
    return [a, texto.length];
  };
  const intro = tramo(String(guion?.intro || '').replace(/\s+/g, ' ').trim());
  const pos = [];
  piezas.forEach((p, i) => {
    texto += i === 0 ? (intro[1] > intro[0] ? ' ' : '') : (i === piezas.length - 1 ? ' y ' : ', ');
    pos.push(tramo(p));
  });
  if (piezas.length) texto += '.';
  const c = String(guion?.cierre || '').replace(/\s+/g, ' ').trim();
  if (c) texto += ' ';
  const cierre = tramo(c);
  return { texto, intro, piezas: pos, cierre };
}

export function huellaNarracion(texto, voz) {
  const v = voz || {};
  const base = JSON.stringify([String(texto || '').trim(), v.proveedor || 'elevenlabs', v.voz_id || '', v.modelo || '',
    Number(v.stability ?? 0).toFixed(2), Number(v.similarity_boost ?? 0).toFixed(2), Number(v.speed ?? 1).toFixed(2)]);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < base.length; i += 1) {
    const c = base.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + base.length.toString(16);
}

export const VOZ_PREDETERMINADA = {
  proveedor: 'elevenlabs',
  voz_id: 'UcpB3f4Ne4RRTJYYSYto',
  voz_nombre: 'Veronica - Warm Latin American Spanish',
  modelo: 'eleven_multilingual_v2',
  stability: 0.42,
  similarity_boost: 0.78,
  speed: 0.97,
};
