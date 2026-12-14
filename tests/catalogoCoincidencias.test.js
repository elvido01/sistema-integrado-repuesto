import { expect, it, vi } from 'vitest';
import { extraerCodigos, sugerirProductos } from '../src/lib/catalogoCoincidencias';

it('distingue sufijos separados y no inventa ceros ante ruido de OCR', () => {
  expect(extraerCodigos('TVS-XX-0001 V\nTVS-XX-0001 E\nOO2683')).toEqual(['TVS-XX-0001V', 'TVS-XX-0001E', 'OO2683']);
});

it('conserva ceros, separadores y códigos únicos', () => {
  expect(extraerCodigos('Código: 002683\n002683 AB-123/4')).toEqual(['002683', 'AB-123/4']);
});

it('prioriza el historial pero pide revisión si hay colisión', async () => {
  const buscar = vi.fn(async () => [
    { id: 1, codigo: '002683', compradoAlSuplidor: false },
    { id: 2, codigo: '002683tvs', compradoAlSuplidor: true },
    { id: 3, codigo: '2683', compradoAlSuplidor: true },
  ]);
  const r = await sugerirProductos(['002683'], 45, buscar);
  expect(buscar).toHaveBeenCalledWith(expect.arrayContaining(['V002683', '002683E', '002683TVS']), 45);
  expect(r.productos.map(p => p.id)).toEqual([2, 1]);
  expect(r.estado).toBe('Revisar');
});

it.each([[true, 'Sugerencia'], [null, 'Revisar'], [false, 'Revisar']])('historial %s', async (compradoAlSuplidor, estado) => {
  const p = { id: 1, codigo: 'V123', compradoAlSuplidor };
  const r = await sugerirProductos(['123'], 4, async () => [p, p]);
  expect(r).toEqual({ estado, productos: [p] });
});

it('evita búsquedas vacías y limita lecturas ambiguas', async () => {
  const buscar = vi.fn();
  await sugerirProductos([], 4, buscar);
  await sugerirProductos(Array.from({ length: 13 }, (_, i) => String(i)), 4, buscar);
  expect(buscar).not.toHaveBeenCalled();
});
