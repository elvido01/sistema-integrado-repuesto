// Coordenadas relativas al original. Los cambios se aplican solo al lienzo de salida.
export const original = { marco: [0, 0, 1, 1], borrar: [] };
export const kitPedro = { marco: [0.042, 0.24, 0.975, 0.87], borrar: [[0, 0, 0.48, 0.37]] };

export function editarZona(edicion, inicio, fin, modo) {
  const [x, y, derecha, abajo] = edicion.marco;
  const [a, b] = [inicio[0], fin[0]].sort((m, n) => m - n);
  const [c, d] = [inicio[1], fin[1]].sort((m, n) => m - n);
  if (b - a < 0.005 || d - c < 0.005) return edicion;
  const zona = [x + a * (derecha - x), y + c * (abajo - y), x + b * (derecha - x), y + d * (abajo - y)];
  if (modo === 'borrar') return { ...edicion, borrar: [...edicion.borrar, zona] };
  if (zona[2] - zona[0] < 0.04 || zona[3] - zona[1] < 0.04) return edicion;
  return { ...edicion, marco: zona };
}

export function dibujarRecorte(canvas, imagen, edicion) {
  const [x, y, derecha, abajo] = edicion.marco;
  const w = (derecha - x) * imagen.width;
  const h = (abajo - y) * imagen.height;
  const escala = Math.min(1, 1200 / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * escala));
  canvas.height = Math.max(1, Math.round(h * escala));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(imagen, x * imagen.width, y * imagen.height, w, h, 0, 0, canvas.width, canvas.height);
  const sx = canvas.width / (derecha - x);
  const sy = canvas.height / (abajo - y);
  for (const [a, b, c, d] of edicion.borrar) ctx.fillRect((a - x) * sx, (b - y) * sy, (c - a) * sx, (d - b) * sy);
}
