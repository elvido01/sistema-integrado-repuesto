import { expect, it, vi } from 'vitest';
import { editarZona, dibujarRecorte, original, kitPedro } from '../src/lib/recorteCatalogo';

it('recorta en cualquier dirección y conserva coordenadas al cubrir sobre el recorte', () => {
  const paso = editarZona(original, [.75, .75], [.25, .25], 'recortar');
  const final = editarZona(paso, [0, 0], [.5, .5], 'borrar');
  expect(final.marco).toEqual([.25, .25, .75, .75]);
  expect(final.borrar).toEqual([[.25, .25, .5, .5]]);
  expect(paso.borrar).toEqual([]);
  expect(original.borrar).toEqual([]);
});

it('ignora clics sin área y recortes minúsculos', () => {
  expect(editarZona(original, [0, 0], [0, 0], 'borrar')).toBe(original);
  expect(editarZona(original, [0, 0], [.01, .5], 'recortar')).toBe(original);
});

it('limita el tamaño y cubre el empaque después de dibujar el kit', () => {
  const ctx = { fillRect: vi.fn(), drawImage: vi.fn() };
  const canvas = { getContext: () => ctx };
  dibujarRecorte(canvas, { width: 3000, height: 2000 }, kitPedro);
  expect(canvas.width).toBe(1200);
  expect(ctx.drawImage).toHaveBeenCalledOnce();
  expect(ctx.fillRect).toHaveBeenCalledTimes(2);
  expect(ctx.fillRect.mock.invocationCallOrder[1]).toBeGreaterThan(ctx.drawImage.mock.invocationCallOrder[0]);
});
