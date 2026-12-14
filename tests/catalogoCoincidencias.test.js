import { expect, it, vi } from 'vitest';
import { extraerCodigos, sugerirProductos, aprenderPerfil, interpretarFoto, alternativas } from '../src/lib/catalogoCoincidencias';

const perfil = aprenderPerfil({
  catalogo: [{ codigo: '002689', descripcion: 'EJE LEVAS 3 HOYOS PRESS CUB VINI' }],
  compras: ['000014', '000066', 'PC007440'].map(codigo => ({ codigo })),
});

it('prioriza los tres hoyos y C70 y excluye otros modelos, tipos y medidas', () => {
  const catalogo = [
    'EJE LEVA CG200 RACING V2 VINI COMPETICION', 'COIL SUPER RACING 4G',
    'EJE LEVAS 3 HOYOS PRESS CUB VINI', 'EJE LEVA 3 HOYOS C70 VINI',
    'EJE DE LEVAS 2 HOYOS C90', 'EJE LEVA STRYKER 125 ENDURIX',
  ].map(descripcion => ({ descripcion }));
  const filas = alternativas('EJELEVA, 3 HOYOS SUPER RACING C 70/C90', { catalogo });
  expect(filas.map(p => [p.descripcion, p.puntos, p.modeloPendiente])).toEqual([
    [catalogo[3].descripcion, 80, false], [catalogo[2].descripcion, 50, true],
  ]);
});

it('valora marca y texto comercial por separado y admite el segundo modelo', () => {
  const catalogo = [{ descripcion: 'EJE LEVA C90 VINI SUPER RACING 3 ORIFICIOS' }];
  expect(alternativas('EJE DE LEVAS C70/C90 VINI 3 HOYOS SUPER RACING', { catalogo })[0].puntos).toBe(100);
  expect(alternativas('VINI SUPER RACING', { catalogo })).toEqual([]);
});

it('separa el código de la referencia y el modelo con el ruido real del OCR', () => {
  const texto = 'EJELEVA, 3 HOYOS "SUPER RACING"\ncODIGO: 002683\nC 70/C90\n14100-6B5-003SR-VI';
  expect(interpretarFoto(texto, perfil)).toEqual({
    codigos: ['002683'], referencias: ['14100-6B5-003SR-VI'], modelos: ['C 70/C90'], dudoso: false,
  });
  expect(alternativas(texto, perfil)[0].codigo).toBe('002689');
});

it('no confunde referencia etiquetada de seis dígitos con código', () => {
  expect(interpretarFoto('REF: 002683 C70/C90', perfil).codigos).toEqual([]);
  expect(interpretarFoto('002683 C70/C90', perfil)).toMatchObject({ codigos: ['002683'], dudoso: true });
});

it('aísla perfiles y no aprende de compras repetidas del mismo código', () => {
  const otro = aprenderPerfil({ catalogo: [], compras: ['Y-1234','Y-2222','Y-7777','001111','001111','001111'].map(codigo => ({ codigo })) });
  expect(interpretarFoto('Y-8888 002683', otro).codigos).toEqual(['Y-8888']);
  expect(interpretarFoto('Y-8888 002683', perfil).codigos).toEqual(['002683']);
});

it('excluye el cover ajeno y permite variantes aprendidas del suplidor', async () => {
  const buscar = vi.fn(async () => [{ id: 1, codigo: '002683', suplidor_id: 9, compradoAlSuplidor: false }]);
  const r = await sugerirProductos(['002683'], 7, buscar, perfil);
  expect(r.productos).toEqual([]);
  expect(r.estado).toContain('sin vínculo');
  expect(buscar).toHaveBeenCalledWith(expect.arrayContaining(['PC002683']), 7);
});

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
