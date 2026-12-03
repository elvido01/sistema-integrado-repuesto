import { describe, expect, it } from 'vitest';
import { buscarClienteExistente, esDelDocumento, mezclarCliente, mismoDocumento, vincularSolicitud, prefillCliente, usaFichaCompleta, variantesDocumento } from '@/lib/clienteDesdeSolicitud';

const solicitud = {
  id: 's1', numero: 7, fecha: '2026-11-30', cliente_nombre: 'Juan Prueba', cliente_rnc: '00112345678',
  marca: 'SUZUKI', modelo: 'AX100', chasis: 'CH1', valor_contado: 80000, inicial: 20000, adicional: 5000,
  adicional_fecha: '2026-12-15', financiamiento: 55000, tiempo_meses: 365, frecuencia: 'diario', cuota_mensual: 205,
  tasa_interes: 3, total_pagares: 74825, fecha_vencimiento: '2026-12-01', incluye_placa: true, monto_placa: 3000,
};
const carta = { cliente_nombre: 'JUAN PRUEBA PEREZ', cliente_cedula: '001-1234567-8', color: 'ROJO' };

describe('usaFichaCompleta', () => {
  it('toda financiera y los dealer marcados', () => {
    expect(usaFichaCompleta({ tipo_negocio: 'financiera' })).toBe(true);
    expect(usaFichaCompleta({ tipo_negocio: 'repuestos', feat_cliente_dealer: true })).toBe(true);
    expect(usaFichaCompleta({ tipo_negocio: 'repuestos' })).toBe(false);
    expect(usaFichaCompleta(null)).toBe(false);
  });
});

describe('prefillCliente', () => {
  it('la carta manda en la persona y la solicitud en el financiamiento', () => {
    const p = prefillCliente({ solicitud, carta });
    expect(p).toMatchObject({
      nombre: 'JUAN PRUEBA PEREZ', rnc: '001-1234567-8', codigo: '001-1234567-8',
      autorizar_credito: true, limite_credito: 74825, dias_credito: 365,
    });
    for (const x of ['Solicitud #7 del 30/11/2026', 'SUZUKI AX100 ROJO chasis CH1', 'placa RD$ 3,000.00', 'inicial RD$ 20,000.00',
      'adicional RD$ 5,000.00 para el 15/12/2026', '365 cuotas diarias de RD$ 205.00', 'interés 3% mensual', 'primera cuota 01/12/2026']) {
      expect(p.resumen).toContain(x);
    }
  });
  it('carta sin solicitud usa lo suyo; de contado no autoriza crédito', () => {
    expect(prefillCliente({ carta: { ...carta, tiempo_meses: 12, cuota_mensual: 1000 } })).toMatchObject({ limite_credito: 12000, dias_credito: 360 });
    const p = prefillCliente({ carta: { ...carta, valor_contado: 50000, venta_numero: '9', descripcion_factura: 'VENTA A CRÉDITO POR RD$ 50,000.00.' } });
    expect(p).toMatchObject({ autorizar_credito: false, limite_credito: 0, dias_credito: 0 });
    expect(p.resumen).toContain('Factura #9: ');
    expect(p.resumen).toContain('VENTA A CRÉDITO');
    expect(p.resumen).not.toContain('de contado');
    expect(prefillCliente({ solicitud: { ...solicitud, tiempo_meses: 0 } }).resumen).toContain('de contado');
  });
});

describe('mezclarCliente', () => {
  it('cliente nuevo: todo del prefill', () => {
    const { datos, ficha } = mezclarCliente(null, prefillCliente({ solicitud, carta }));
    expect(datos).toMatchObject({ nombre: 'JUAN PRUEBA PEREZ', limite_credito: 74825, tipo_ncf: '02', activo: true, generar_mora: true });
    expect(ficha.observaciones).toContain('Solicitud #7');
  });
  it('cliente viejo: no se pisa nada y las observaciones no se repiten', () => {
    const p = prefillCliente({ solicitud, carta });
    const row = { id: 'c1', nombre: 'JUAN P', rnc: '', telefono: '8090000000', limite_credito: 1000, autorizar_credito: true, generar_mora: false, ficha_dealer: { apodo: 'Juanito', observaciones: 'Buen pago' } };
    const a = mezclarCliente(row, p);
    expect(a.datos).toMatchObject({ nombre: 'JUAN P', rnc: '001-1234567-8', telefono: '8090000000', limite_credito: 1000, generar_mora: false });
    expect(a.ficha.apodo).toBe('Juanito');
    expect(a.ficha.observaciones.startsWith('Buen pago\nSolicitud #7')).toBe(true);
    const b = mezclarCliente({ ...row, ficha_dealer: a.ficha }, p);
    expect(b.ficha.observaciones).toBe(a.ficha.observaciones);
  });
  it('la misma solicitud cambiada reemplaza su renglón, no otro parecido', () => {
    const row = { id: 'c1', ficha_dealer: { observaciones: 'Nota\nSolicitud #7 del 01/11/2026: vieja\nSolicitud #77 del 01/11/2026: otra' } };
    const o = mezclarCliente(row, prefillCliente({ solicitud, carta })).ficha.observaciones.split('\n');
    expect(o).toHaveLength(3);
    expect(o[1]).toContain('#77');
    expect(o[2]).toContain('Solicitud #7 del 30/11/2026');
  });
  it('un cliente con el crédito apagado no se enciende solo', () => {
    const p = prefillCliente({ solicitud, carta });
    expect(mezclarCliente({ id: 'c1', autorizar_credito: false }, p).datos.autorizar_credito).toBe(false);
    expect(mezclarCliente(null, p).datos.autorizar_credito).toBe(true);
  });
  it('sin prefill queda como estaba; vacío da los valores por defecto', () => {
    expect(mezclarCliente({ nombre: 'A', ficha_dealer: { observaciones: 'x' } }, null).ficha.observaciones).toBe('x');
    expect(mezclarCliente(null, null).datos).toMatchObject({ nombre: '', autorizar_credito: false, limite_credito: 0, precio_nivel: 1 });
  });
});

// Supabase de mentira: guarda lo que se le pidió y devuelve lo que se le dio.
function falso(resp) {
  const pasos = [];
  const q = new Proxy({}, {
    get: (_, k) => {
      if (k === 'then') return (ok) => ok(resp);
      return (...a) => { pasos.push([k, ...a]); return q; };
    },
  });
  return { from: (t) => { pasos.push(['from', t]); return q; }, pasos };
}

describe('cliente de la solicitud', () => {
  it('el vinculado manda y avisa si la cédula es otra', async () => {
    const db = falso({ data: { id: 'c1', rnc: '00199999999' }, error: null });
    expect(await buscarClienteExistente(db, { tenantId: 't', clienteId: 'c1', doc: '001-1234567-8' })).toMatchObject({ otraCedula: true });
    expect(await buscarClienteExistente(db, { tenantId: 't', clienteId: 'c1', doc: '001-9999999-9' })).toMatchObject({ otraCedula: false });
  });
  it('por documento: nunca el genérico ni uno con otro RNC', async () => {
    const filas = [
      { id: '00000000-0000-0000-0000-000000000000', rnc: '00112345678' },
      { id: 'b', codigo: '00112345678', rnc: '131000000' },
      { id: 'c', rnc: '001-1234567-8' },
    ];
    expect((await buscarClienteExistente(falso({ data: filas, error: null }), { tenantId: 't', doc: '00112345678' })).cliente.id).toBe('c');
    const db = falso({ data: filas, error: null });
    expect((await buscarClienteExistente(db, { tenantId: 't', doc: '1' })).cliente).toBe(null);
    expect(db.pasos).toEqual([]);
  });
  it('vincula solo a la misma persona y si no tenía cliente', async () => {
    const ok = falso({ data: [{ id: 's1' }], error: null });
    expect(await vincularSolicitud(ok, { tenantId: 't', solicitud, cliente: { id: 'c1', rnc: '001-1234567-8' } })).toBe('');
    expect(ok.pasos).toContainEqual(['update', { cliente_id: 'c1' }]);
    const sinDoc = falso({ data: [{ id: 's1' }], error: null });
    await vincularSolicitud(sinDoc, { tenantId: 't', solicitud: { ...solicitud, cliente_rnc: '' }, cliente: { id: 'c1', rnc: '001-1234567-8' } });
    expect(sinDoc.pasos).toContainEqual(['update', { cliente_id: 'c1', cliente_rnc: '001-1234567-8' }]);
    const otro = falso({ data: [], error: null });
    expect(await vincularSolicitud(otro, { tenantId: 't', solicitud, cliente: { id: 'c2', rnc: '00199999999' } })).toContain('cédula');
    expect(await vincularSolicitud(otro, { tenantId: 't', solicitud: { ...solicitud, cliente_id: 'c9' }, cliente: { id: 'c2', rnc: '00199999999' } })).toBe('');
    expect(otro.pasos).toEqual([]);
    expect(await vincularSolicitud(falso({ data: [], error: null }), { tenantId: 't', solicitud, cliente: { id: 'c1', rnc: '00112345678' } })).toContain('cambió');
  });
});

describe('documentos', () => {
  it('con y sin guiones es la misma cédula', () => {
    expect(mismoDocumento('001-1234567-8', '00112345678')).toBe(true);
    expect(mismoDocumento('', '')).toBe(false);
    expect(variantesDocumento('00112345678')).toContain('001-1234567-8');
    expect(variantesDocumento('abc,de)')).toEqual(['ABCDE']);
    expect(variantesDocumento('1')).toEqual([]);
    expect(variantesDocumento('000-0000000-0')).toEqual([]);
    expect(esDelDocumento({ rnc: '999999999', codigo: '00112345678' }, '00112345678')).toBe(false);
    expect(esDelDocumento({ rnc: '', codigo: '00112345678' }, '001-1234567-8')).toBe(true);
  });
});

// (03/12/2026) Solicitud A VENCIMIENTO (financieras).
import { esAVencimiento, fechaCapitalVencimiento, resumenFinanciamiento as resumenVenc } from '../src/lib/clienteDesdeSolicitud';

describe('a vencimiento', () => {
  it('el capital vence 1er pago + plazo (mensual sin desbordar)', () => {
    expect(fechaCapitalVencimiento({ fecha_vencimiento: '2027-01-03', tiempo_meses: 12, frecuencia: 'mensual' })).toBe('2028-01-03');
    expect(fechaCapitalVencimiento({ fecha_vencimiento: '2027-01-31', tiempo_meses: 1, frecuencia: 'mensual' })).toBe('2027-02-28');
    expect(fechaCapitalVencimiento({ fecha_vencimiento: '2027-01-03', tiempo_meses: 2, frecuencia: 'quincenal' })).toBe('2027-02-02');
    expect(fechaCapitalVencimiento({ fecha_vencimiento: '', tiempo_meses: 12 })).toBe('');
  });
  it('el resumen dice interés por período y capital al final, no "N cuotas"', () => {
    const s = { tipo_financiamiento: 'vencimiento', tiempo_meses: 12, frecuencia: 'mensual', cuota_mensual: 1350,
      financiamiento: 45000, tasa_interes: 3, fecha_vencimiento: '2027-01-03', valor_contado: 105000, inicial: 60000 };
    expect(esAVencimiento(s)).toBe(true);
    const r = resumenVenc({ solicitud: s });
    expect(r).toMatch(/a vencimiento: interés mensual de RD\$ 1,350\.00/);
    expect(r).toMatch(/capital RD\$ 45,000\.00 al final \(03\/01\/2028\)/);
    expect(r).not.toMatch(/12 cuotas/);
  });
});
