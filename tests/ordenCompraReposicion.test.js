import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  vaEnLaOrden, recepcionDeLinea, cantidadPorRecibir, mezclarSugeridas, seQuedaEnBorrador,
  conciliarLineas, disponibleParaOrden, cubrirConParecida, fechaDeLinea, pisarConservandoRecibido,
} from '../src/lib/ordenCompraReposicion.js';

const L = (x) => ({ id: 'l1', producto_id: 'p1', codigo: 'C1', cantidad: 1, ...x });

describe('lo pedido sigue a la cantidad', () => {
  it('borrador: subir de 1 a 5 pide 5, no 1', () => {
    const r = recepcionDeLinea(L({ cantidad: 5, cantidad_pedida: 1, cantidad_pendiente: 1, _cantidad_cargada: 1, estado_linea: 'pendiente' }), 'Pendiente');
    expect(r).toMatchObject({ cantidad_pedida: 5, cantidad_pendiente: 5, estado_linea: 'pendiente' });
  });
  it('una descartada que vuelve al pedido deja de estar cancelada', () => {
    const d = L({ cantidad: 3, cantidad_pedida: 0, cantidad_pendiente: 0, estado_linea: 'cancelada', _cantidad_cargada: 3 });
    expect(recepcionDeLinea(d, 'Pendiente')).toMatchObject({ cantidad_pedida: 3, cantidad_pendiente: 3, estado_linea: 'pendiente' });
    expect(recepcionDeLinea(d, 'Enviada')).toMatchObject({ cantidad_pedida: 3, estado_linea: 'pendiente' });
  });
  it('orden enviada: la línea que nadie tocó conserva recepción y "no suplida"', () => {
    const rec = L({ cantidad: 4, cantidad_pedida: 6, cantidad_recibida: 6, cantidad_pendiente: 0, estado_linea: 'recibida', _cantidad_cargada: 4 });
    expect(recepcionDeLinea(rec, 'Parcial')).toMatchObject({ cantidad_pedida: 6, cantidad_pendiente: 0, estado_linea: 'recibida' });
    const no = L({ cantidad: 4, cantidad_pedida: 4, cantidad_pendiente: 0, estado_linea: 'cancelada', cerrada_motivo: 'no_suplida_manual', _cantidad_cargada: 4 });
    expect(recepcionDeLinea(no, 'Parcial')).toMatchObject({ cantidad_pendiente: 0, estado_linea: 'cancelada', cerrada_motivo: 'no_suplida_manual' });
  });
  it('orden enviada: si se cambia la cantidad se recalcula con lo recibido', () => {
    expect(recepcionDeLinea(L({ cantidad: 5, cantidad_pedida: 3, cantidad_recibida: 2, estado_linea: 'parcial', _cantidad_cargada: 3 }), 'Parcial'))
      .toMatchObject({ cantidad_pedida: 5, cantidad_pendiente: 3, estado_linea: 'parcial' });
  });
  it('lo descartado no pide nada', () => {
    expect(recepcionDeLinea(L({ cantidad: 5, decision_estado: 'no_disponible' }), 'Pendiente')).toMatchObject({ cantidad_pedida: 0, cantidad_pendiente: 0, estado_linea: 'cancelada' });
  });
  it('a Compras pasa lo que se ve en el borrador', () => {
    expect(cantidadPorRecibir(L({ cantidad: 5, cantidad_pendiente: 1 }), 'Pendiente')).toBe(5);
    expect(cantidadPorRecibir(L({ cantidad: 5, decision_estado: 'poca_rotacion' }), 'Pendiente')).toBe(0);
    expect(cantidadPorRecibir(L({ cantidad: 5, cantidad_pendiente: 2, estado_linea: 'parcial' }), 'Parcial')).toBe(2);
    expect(cantidadPorRecibir(L({ cantidad: 5, cantidad_pendiente: 5, estado_linea: 'cancelada' }), 'Enviada')).toBe(0);
  });
});

describe('Orden Automática completa lo que ya está', () => {
  const s = { id: 's', producto_id: 'p1', codigo: 'C1', cantidad: 3 };
  it('sube la línea a lo grabado más lo que falta, y una sola vez', () => {
    const g = new Map([['p1', 1]]);
    const a = mezclarSugeridas([L()], [s], g);
    expect(a.detalles[0].cantidad).toBe(4);
    expect(a.completadas).toBe(1);
    expect(a.nuevas).toHaveLength(0);
    const b = mezclarSugeridas(a.detalles, [s], g);
    expect(b.detalles[0].cantidad).toBe(4);
    expect(b.completadas).toBe(0);
  });
  it('no baja lo que alguien subió, ni revive lo descartado', () => {
    expect(mezclarSugeridas([L({ cantidad: 10 })], [s], new Map([['p1', 1]])).detalles[0].cantidad).toBe(10);
    const d = mezclarSugeridas([L({ decision_estado: 'no_disponible' })], [s]);
    expect(d.detalles[0].cantidad).toBe(1);
    expect(d.nuevas).toHaveLength(0);
  });
  it('a una orden ya enviada no le cambia lo pedido', () => {
    const r = mezclarSugeridas([L({ cantidad: 5, estado_linea: 'cancelada', cerrada_motivo: 'no_suplida_manual' })], [s], new Map([['p1', 5]]), { borrador: false });
    expect(r.detalles[0].cantidad).toBe(5);
    expect(r.yaEnviadas).toBe(1);
  });
  it('la que se borró de la pantalla vuelve completa, no solo lo que falta', () => {
    const r = mezclarSugeridas([], [{ ...s, cantidad: 3 }], new Map([['p1', 5]]));
    expect(r.nuevas[0].cantidad).toBe(8);
    expect(mezclarSugeridas([], [], new Map([['p1', 5]])).quitadas).toBe(1);
  });
  it('la misma pieza en dos líneas: se completa el total, no una línea', () => {
    const r = mezclarSugeridas([L({ id: 'a', cantidad: 2 }), L({ id: 'b', cantidad: 3 })], [{ ...s, cantidad: 1 }], new Map([['p1', 5]]));
    expect(r.detalles.map((d) => d.cantidad)).toEqual([3, 3]);
  });
  it('avisa de lo que falta y está descartado', () => {
    expect(mezclarSugeridas([L({ decision_estado: 'pospuesto' })], [s]).descartadas).toBe(1);
  });
  it('lo que no está entra como nuevo', () => {
    expect(mezclarSugeridas([], [s]).nuevas).toMatchObject([s]);
  });
});

describe('abrir un borrador', () => {
  const con = (v) => new Map([['p1', v]]);
  it('con existencia pero corta: se queda', () => expect(seQuedaEnBorrador(L({ existencia: 2 }), con(false))).toBe(true));
  it('ya repuesta: sale', () => expect(seQuedaEnBorrador(L({ existencia: 9 }), con(true))).toBe(false));
  it('en cero nunca sale', () => expect(seQuedaEnBorrador(L({ existencia: 0 }), con(true))).toBe(true));
  it('lo confirmado con el suplidor no se toca', () => expect(seQuedaEnBorrador(L({ existencia: 9, decision_estado: 'pedido' }), con(true))).toBe(true));
  it('la que la base no evaluó la puso una persona: se queda', () => expect(seQuedaEnBorrador(L({ existencia: 9 }), new Map())).toBe(true));
  it('si no se pudo consultar, no se quita nada', () => expect(seQuedaEnBorrador(L({ existencia: 9 }), null)).toBe(true));
});

describe('grabar no borra lo que entró mientras tanto', () => {
  const cargadas = new Map([['a', { cantidad: 1 }], ['b', { cantidad: 2 }]]);
  const A = L({ id: 'a' }); const B = L({ id: 'b', producto_id: 'p2', cantidad: 2 });
  it('una venta agregó una pieza nueva', () => {
    const r = conciliarLineas({ cargadas, enBase: [A, B, L({ id: 'c', producto_id: 'p3', cantidad: 1 })], detalles: [A, B] });
    expect(r.detalles.map((d) => d.producto_id)).toEqual(['p1', 'p2', 'p3']);
    expect(r.reemplazar).toEqual(['a', 'b', 'c']);
    expect(r.agregadas).toBe(1);
  });
  it('la automática sin grabar y la venta piden la misma falta: vale la mayor', () => {
    const nueva = L({ id: 'z', producto_id: 'p9', cantidad: 6 });
    const enPantalla = L({ id: 'x', producto_id: 'p9', cantidad: 5, _auto: 5 });
    expect(conciliarLineas({ enBase: [nueva], detalles: [enPantalla] }).detalles[0].cantidad).toBe(6);
    expect(conciliarLineas({ enBase: [nueva], detalles: [{ ...enPantalla, _auto: undefined }] }).detalles[0].cantidad).toBe(11);
  });
  it('la que se ocultó al abrir y volvió a faltar entra completa', () => {
    const r = conciliarLineas({ cargadas: new Map([['a', { cantidad: 3, oculta: true }]]), enBase: [L({ id: 'a', cantidad: 5 })], detalles: [] });
    expect(r.detalles[0].cantidad).toBe(5);
  });
  it('grabar encima conserva lo recibido y lo no suplido', () => {
    const r = pisarConservandoRecibido({
      enBase: [L({ id: 'n1', cantidad: 5, cantidad_recibida: 3, cantidad_pendiente: 2, cantidad_pedida: 5, estado_linea: 'parcial' }),
        L({ id: 'n2', producto_id: 'p2', estado_linea: 'cancelada', cerrada_motivo: 'no_suplida_manual' }),
        L({ id: 'n3', producto_id: 'p3', cantidad_recibida: 1 })],
      detalles: [L({ id: 'v1', cantidad: 5 })],
    });
    expect(r.detalles[0]).toMatchObject({ cantidad_recibida: 3, cantidad_pendiente: 2, estado_linea: 'parcial' });
    expect(r.reemplazar).toEqual(['n1']);
  });
  it('la que cerraron como no suplida en otra pantalla sale y queda en la base', () => {
    const r = conciliarLineas({ cargadas, enBase: [{ ...A, estado_linea: 'cancelada', cerrada_motivo: 'no_suplida_manual' }, B], detalles: [A, B] });
    expect(r.detalles.map((d) => d.id)).toEqual(['b']);
    expect(r.reemplazar).toEqual(['b']);
  });
  it('una venta subió una línea: se suma a lo que puso la persona', () => {
    const r = conciliarLineas({ cargadas, enBase: [{ ...A, cantidad: 3 }, B], detalles: [{ ...A, cantidad: 5 }, B] });
    expect(r.detalles[0].cantidad).toBe(7);
  });
  it('lo que la persona borró se borra', () => {
    const r = conciliarLineas({ cargadas, enBase: [A, B], detalles: [A] });
    expect(r.detalles).toHaveLength(1);
    expect(r.reemplazar).toContain('b');
    expect(r.agregadas).toBe(0);
  });
  it('lo recibido mientras tanto no se pisa', () => {
    const r = conciliarLineas({ cargadas, enBase: [A, { ...B, cantidad_recibida: 2, estado_linea: 'recibida' }], detalles: [A, B] });
    expect(r.detalles[1]).toMatchObject({ cantidad_recibida: 2, estado_linea: 'recibida' });
  });
  it('la "no suplida" queda en la base como historial', () => {
    expect(conciliarLineas({ cargadas, enBase: [A, B], detalles: [A], cerradas: new Set(['b']) }).reemplazar).toEqual(['a']);
  });
  it('avisa si otra pantalla regrabó la orden', () => {
    expect(conciliarLineas({ cargadas, enBase: [A], detalles: [A, B] }).desaparecidas).toEqual(['b']);
  });
});

describe('presupuesto y parecidas', () => {
  it('una orden enviada no se resta a sí misma', () => {
    const p = { disponible: 0, disponible_bruto: -10, enviado_sin_llegar: 50 };
    expect(disponibleParaOrden(p, 30)).toBe(20);
    expect(disponibleParaOrden(p, 0)).toBe(0);
  });
  it('la existencia de la misma pieza cubre todo o parte', () => {
    expect(vaEnLaOrden(cubrirConParecida(L({ cantidad: 1 }), 'X', 5))).toBe(false);
    expect(cubrirConParecida(L({ cantidad: 4 }), 'X', 1)).toMatchObject({ cantidad: 3 });
  });
});

describe('fecha de la decisión', () => {
  const d = L({ created_at: '2026-12-01', decision_estado: 'no_disponible' });
  it('regrabar no la renueva; cambiarla sí', () => {
    expect(fechaDeLinea({ ...d, _decision_cargada: 'no_disponible' }, 'hoy')).toBe('2026-12-01');
    expect(fechaDeLinea({ ...d, _decision_cargada: 'pedir_hoy' }, 'hoy')).toBe('hoy');
    expect(fechaDeLinea(L({}), 'hoy')).toBe('hoy');
  });
});

describe('la pantalla', () => {
  const pagina = readFileSync(new URL('../src/pages/OrdenCompraPage.jsx', import.meta.url), 'utf8');
  it('ningún botón le pasa el clic a handleSave (se saltaba el control de presupuesto)', () => {
    expect(pagina).not.toMatch(/onClick=\{handleSave\}/);
    expect(pagina).toContain('guardarOrden(bypassGate === true');
  });
  it('el control mira lo que se graba, con lo que entró mientras tanto', () => {
    expect(pagina.indexOf('conciliarLineas({')).toBeLessThan(pagina.indexOf('presupuestoV2?.control_estricto'));
    expect(pagina).toContain('const total = Number(totalesGrabar.total_orden)');
  });
  it('la cola de aprobaciones se pide como dato, no por el estado', () => {
    expect(pagina).toContain('handleSave(true, { aCola: true })');
  });
});
