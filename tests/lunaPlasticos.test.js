import { expect, it } from 'vitest';
import { aclararPlasticos } from '../supabase/functions/_shared/luna2922/orquestador.mjs';

const ix = {
  tenant: 'morla', asociaciones: [],
  familias: [{ concepto: 'plastico', modelos: ['cg150', 'pruss'], exigir: [], expresiones: [],
    buscar: ['kit plastico'], regla: 'preguntar_variante' }],
};
const caso = modelo => ({ pedido: { items: [{ k: 'plastico' }] }, moto: { modelo } });
it.each(['CG150', 'PRUSS'])('pregunta por presentación sin depender del inventario en %s', modelo => {
  expect(aclararPlasticos(ix, caso(modelo), 'necesito plásticos')).toBe(true);
});
it.each(['kit de plásticos','juego completo','plásticos sueltos','por unidad','plásticos: la careta','tapas laterales'])('respeta %s', texto => {
  expect(aclararPlasticos(ix, caso('PRUSS'), texto)).toBe(false);
});
it('no propaga la enseñanza a otro modelo ni a un laboratorio sin conocimiento', () => {
  expect(aclararPlasticos(ix, caso('CG250'), 'plásticos')).toBe(false);
  expect(aclararPlasticos(null, caso('PRUSS'), 'plásticos')).toBe(false);
});
