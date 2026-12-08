import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  esOtroProducto, esLaMismaPieza, devolverEdicion, mismoCodigo, bloqueoEdicion, conCodigoTecleado,
} from '../src/lib/ordenCompraEdicion.js';

// 08/12/2026 · la ORD-0141 se llenó del farol TVS003686 (1 UND cada vez): editar
// una línea y cargar otra pieza en la fila amarilla PISABA la línea.
const farol = { id: 'l1', producto_id: 'p-farol', codigo: 'TVS003686', cantidad: 2, descuento_pct: 15, unidad: 'CAJA' };
const sv = { id: 'sv', producto_id: null, codigo: 'FAROL-X', cantidad: 1 };

describe('esOtroProducto', () => {
  it('la misma ficha con otra cantidad no es otra pieza', () => {
    expect(esOtroProducto(farol, { producto_id: 'p-farol', codigo: 'TVS003686', cantidad: 5 })).toBe(false);
  });
  it('otra ficha sí es otra pieza', () => {
    expect(esOtroProducto(farol, { producto_id: 'p-palanca', codigo: '004189' })).toBe(true);
  });
  it('misma ficha con el código cambiado en el catálogo sigue siendo la misma', () => {
    expect(esOtroProducto({ ...farol, codigo: 'OLD-1' }, { producto_id: 'p-farol', codigo: 'NEW-1' })).toBe(false);
  });
  it('línea sin ficha o fila sin ficha → no', () => {
    expect(esOtroProducto(sv, { producto_id: 'p-x', codigo: 'X1' })).toBe(false);
    expect(esOtroProducto(farol, { producto_id: '', codigo: '004189' })).toBe(false);
    expect(esOtroProducto(undefined, { producto_id: 'p' })).toBe(false);
  });
});

describe('esLaMismaPieza (sumar en vez de repetir)', () => {
  it('por ficha cuando las dos la tienen: dos fichas con el mismo código escrito distinto no se suman', () => {
    expect(esLaMismaPieza(farol, { producto_id: 'p-farol', codigo: 'otro' })).toBe(true);
    expect(esLaMismaPieza({ producto_id: 'p1', codigo: 'tvs-01' }, { producto_id: 'p2', codigo: 'TVS-01 ' })).toBe(false);
  });
  it('por código (sin mayúsculas ni espacios) si a alguna le falta la ficha', () => {
    expect(esLaMismaPieza(farol, { producto_id: '', codigo: ' tvs003686 ' })).toBe(true);
    expect(esLaMismaPieza({ producto_id: null, codigo: 'SV-9' }, { producto_id: 'p', codigo: 'sv-9' })).toBe(true);
    expect(esLaMismaPieza(farol, { producto_id: '', codigo: '' })).toBe(false);
    expect(mismoCodigo(' a ', 'A')).toBe(true);
  });
});

describe('conCodigoTecleado', () => {
  const cargada = { producto_id: 'p-farol', codigo: 'TVS003686', descripcion: 'FAROL', precio: 3892, cantidad: 4, descuento_pct: 5, existencia: 0 };
  it('otro código sobre una pieza cargada: suelta la ficha, descripción y costo; deja cantidad y descuento', () => {
    expect(conCodigoTecleado(cargada, '004189', 'TVS003686'))
      .toMatchObject({ codigo: '004189', producto_id: '', descripcion: '', precio: 0, cantidad: 4, descuento_pct: 5 });
  });
  it('el mismo código (aun en minúsculas) no suelta nada', () => {
    expect(conCodigoTecleado(cargada, 'tvs003686', 'TVS003686')).toMatchObject({ producto_id: 'p-farol', precio: 3892 });
  });
  it('sin pieza cargada solo cambia el texto', () => {
    expect(conCodigoTecleado({ producto_id: '', codigo: '' }, 'AB', '')).toEqual({ producto_id: '', codigo: 'AB' });
  });
});

describe('bloqueoEdicion', () => {
  it('línea del catálogo con otro código sin buscar → pide Enter', () => {
    expect(bloqueoEdicion(farol, { producto_id: '', codigo: '004189' })?.titulo).toBe('Busca la pieza primero');
  });
  it('código borrado o el mismo → se puede devolver', () => {
    expect(bloqueoEdicion(farol, { producto_id: '', codigo: '' })).toBeNull();
    expect(bloqueoEdicion(farol, { producto_id: 'p-farol', codigo: 'TVS003686' })).toBeNull();
  });
  it('línea del Suplidor Virtual: se le puede cambiar el código libremente', () => {
    expect(bloqueoEdicion(sv, { producto_id: '', codigo: 'FAROL-Y' })).toBeNull();
  });
  it('línea del Suplidor Virtual completada con una pieza que ya tiene su línea → no (quedaría dos veces)', () => {
    const detalles = [farol, sv];
    expect(bloqueoEdicion(sv, { producto_id: 'p-farol', codigo: 'TVS003686' }, detalles)?.titulo).toBe('Esa pieza ya está en la orden');
    expect(bloqueoEdicion(sv, { producto_id: 'p-nueva', codigo: 'N1' }, detalles)).toBeNull();
  });
});

describe('devolverEdicion', () => {
  it('cambia lo editado y conserva el id de la línea', () => {
    expect(devolverEdicion(farol, { producto_id: 'p-farol', codigo: 'TVS003686', cantidad: 4 }))
      .toMatchObject({ id: 'l1', producto_id: 'p-farol', codigo: 'TVS003686', cantidad: 4 });
  });
  it('código borrado en la fila amarilla: la línea no se queda sin producto', () => {
    expect(devolverEdicion(farol, { producto_id: '', codigo: '', descripcion: 'X', cantidad: 3 }))
      .toMatchObject({ producto_id: 'p-farol', codigo: 'TVS003686', cantidad: 3 });
  });
});

describe('OrdenCompraPage usa las reglas', () => {
  const src = readFileSync(new URL('../src/pages/OrdenCompraPage.jsx', import.meta.url), 'utf8');
  it('Ok con otra pieza: aparte; en el lugar solo sin bloqueo; repetidos por ficha', () => {
    expect(src).toContain('esOtroProducto(lineaEditada, stagingItem)');
    expect(src).toContain('bloqueoEdicion(lineaEditada, stagingItem, detalles)');
    expect(src.match(/devolverEdicion\(d, stagingItem\)/g)?.length).toBe(2);
    expect(src).toContain('detalles.findIndex(d => esLaMismaPieza(d, stagingItem))');
  });
  it('doble clic con otra pieza cargada: avisa y no la pierde', () => {
    expect(src).toMatch(/if \(\(editingDetalleId && otroProducto\) \|\| piezaSinAgregar\) \{\s*toast\(/);
    expect(src).toContain('bloqueoEdicion(detalles.find(d => d.id === editingDetalleId), stagingItem, detalles)');
  });
  it('el código tecleado suelta la pieza cargada', () => {
    expect(src).toContain('setStagingItem(conCodigoTecleado(stagingItem, e.target.value, codigoCargado))');
  });
  it('volver a buscar la misma pieza de la línea conserva cantidad y precio', () => {
    expect(src).toContain('...(laMismaDeLaLinea ? { descuento_pct: editada.descuento_pct, unidad: editada.unidad } : {})');
  });
  it('borrar o marcar no suplida la línea que se editaba la suelta', () => {
    expect(src).toMatch(/const removeDetalle = \(id\) => \{[\s\S]{0,120}soltarEdicionDe\(id\);/);
    expect(src).toContain('soltarEdicionDe(detalle.id);');
  });
  it('la búsqueda por código escapa los comodines, solo activas y con orden', () => {
    expect(src).toContain(".ilike('codigo', code.replace(/[\\\\%_]/g, (c) => `\\\\${c}`))");
    expect(src).toMatch(/\.ilike\('codigo', code\.replace[\s\S]{0,300}\.eq\('activo', true\)[\s\S]{0,200}\.order\('codigo'\)/);
  });
  it('el buscador de productos usa la misma regla de repetidos', () => {
    expect(src).toContain('esLaMismaPieza(d, { producto_id: product.id, codigo: product.codigo })');
  });
});

describe('arreglos de la revisión final (08/12/2026)', () => {
  const src = readFileSync(new URL('../src/pages/OrdenCompraPage.jsx', import.meta.url), 'utf8');
  it('devolver sin ficha conserva descripción, costo e ITBIS de la línea', () => {
    expect(devolverEdicion({ id: 'a', producto_id: 'p', codigo: 'ABC123', descripcion: 'PIEZA', precio: 500, itbis_pct: 0.18, existencia: 3 },
      { producto_id: '', codigo: 'ABC123', descripcion: '', precio: 0, itbis_pct: 0, existencia: 0, cantidad: 7 }))
      .toMatchObject({ producto_id: 'p', descripcion: 'PIEZA', precio: 500, itbis_pct: 0.18, existencia: 3, cantidad: 7 });
  });
  it('línea del Suplidor Virtual con un código que ya tiene su línea (sin Enter) → no', () => {
    expect(bloqueoEdicion(sv, { producto_id: '', codigo: 'tvs003686' }, [farol, sv])?.titulo).toBe('Esa pieza ya está en la orden');
  });
  it('la misma pieza de la línea vuelve con los valores de la línea', () => {
    expect(src).toContain('precio: laMismaDeLaLinea ? editada.precio');
    expect(src).toContain('cantidad: laMismaDeLaLinea ? (editada.cantidad || 1)');
    expect(src).toContain('(lineaSinFicha ? (Number(editada.cantidad) || 1) : 1)');
  });
  it('fuera de edición: código cambiado sin Enter no entra; línea editada que ya no existe → entra como nueva', () => {
    expect(src).toContain('if (!lineaEditada && !isVehicleDealer && codigoCargado && !stagingItem.producto_id');
    expect(src).toMatch(/if \(editingDetalleId && !lineaEditada\) \{[\s\S]{0,250}setEditingDetalleId\(null\);/);
  });
  it('doble clic con una pieza buscada sin Ok (sin editar) avisa', () => {
    expect(src).toContain('const piezaSinAgregar = !editingDetalleId && !isVehicleDealer && !!stagingItem.producto_id;');
  });
  it('búsqueda por código: solo esta empresa y desempate por id', () => {
    expect(src).toMatch(/\.eq\('tenant_id', tenantId\)\n\s*\.order\('codigo'\)\n\s*\.order\('id'\)/);
  });
});
