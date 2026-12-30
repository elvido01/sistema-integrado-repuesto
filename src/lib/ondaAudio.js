// La onda de una nota de voz: N barras de 0 a 1 según lo fuerte de cada tramo.
export function barrasDeOnda(muestras, n = 44) {
  const total = muestras?.length || 0;
  if (!total) return Array(n).fill(0);
  const tramo = total / n;
  const barras = Array.from({ length: n }, (_, i) => {
    const desde = Math.floor(i * tramo);
    const hasta = Math.max(desde + 1, Math.floor((i + 1) * tramo));
    const paso = Math.max(1, Math.floor((hasta - desde) / 400)); // muestreo: basta para dibujar
    let suma = 0; let c = 0;
    for (let k = desde; k < hasta && k < total; k += paso) { suma += muestras[k] * muestras[k]; c += 1; }
    return c ? Math.sqrt(suma / c) : 0;
  });
  const alto = Math.max(...barras);
  return alto > 0 ? barras.map((b) => b / alto) : barras;
}

export function relojAudio(segundos) {
  const s = Number.isFinite(segundos) && segundos > 0 ? Math.floor(segundos) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
