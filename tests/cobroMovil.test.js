import { describe, expect, it } from 'vitest';
import {
  coincide, diaRD, dinero, enPestana, estadoCobro, mensajeDeCobro, prioridad, proximosDias, resumen, telefonoWhatsApp, tocaEscribir,
} from '../mobile/src/lib/cobro';

const hoy = '2026-12-01';
const caso = (x = {}) => ({
  prestamo_id: 'p', cliente_id: 'c', numero: 'PT-0000755', recordatorio: false, cuota_id: null, cuotas: 1, pagos_vencidos: 1,
  monto: 1286.4, dias: 5, nombre: 'JUAN PÉREZ', telefono: '(809) 555-1234', cedula: '001-0000000-1', codigo: null, garantia: null,
  pagos15: 0, promesa: null, fisica: null, respuesta: null, robado: false, ultimo_mensaje: null, gestiones: [], ...x,
});

describe('Gestión de Cobro en la app', () => {
  it('el mensaje: el de los 3 días y el de atraso, como la web', () => {
    expect(dinero(271267.06)).toBe('RD$ 271,267');
    expect(mensajeDeCobro(caso({ recordatorio: true, monto: 286 }))).toBe('Hola JUAN PÉREZ, le recordamos que su cuota del prestamo PT-0000755 tiene 3 dias vencida por RD$ 286. Por favor indiquenos cuando realizara el pago.\n\nEste mensaje fue generado automaticamente por el sistema.');
    expect(mensajeDeCobro(caso())).toContain('atraso de RD$ 1,286 en el prestamo PT-0000755');
  });
  it('toca escribir: sin mensaje en 7 días y sin promesa pendiente', () => {
    expect(tocaEscribir(caso({ recordatorio: true }), hoy)).toBe(true);
    expect(tocaEscribir(caso({ ultimo_mensaje: '2026-11-25T15:00:00+00:00' }), hoy)).toBe(false); // 6 días
    expect(tocaEscribir(caso({ ultimo_mensaje: '2026-11-24T15:00:00+00:00' }), hoy)).toBe(true); // 7 días
    expect(tocaEscribir(caso({ promesa: { fecha: '2026-12-01' } }), hoy)).toBe(false);
    expect(tocaEscribir(caso({ promesa: { fecha: '2026-11-30' } }), hoy)).toBe(true);
    expect(tocaEscribir(caso({ robado: true }), hoy)).toBe(false);
    expect(diaRD('2026-12-01T01:30:00+00:00')).toBe('2026-11-30'); // 9:30 PM de aquí
    expect(diaRD(null)).toBe('');
  });
  it('pestañas: el robado y el recordatorio solo en la suya', () => {
    expect(enPestana(caso({ robado: true }), 'todos', hoy)).toBe(false);
    expect(enPestana(caso({ robado: true }), 'robados', hoy)).toBe(true);
    expect(enPestana(caso({ recordatorio: true }), 'todos', hoy)).toBe(false);
    expect(enPestana(caso({ recordatorio: true }), 'recordatorio_pago', hoy)).toBe(true);
    expect(enPestana(caso({ promesa: { fecha: '2026-11-30' } }), 'promesas_vencidas', hoy)).toBe(true);
    expect(enPestana(caso({ promesa: { fecha: hoy } }), 'promesas_hoy', hoy)).toBe(true);
    expect(enPestana(caso({ pagos15: 1 }), 'pagaron_siguen', hoy)).toBe(true);
    expect(enPestana(caso({ fisica: 'mandado_buscar' }), 'mandados_buscar', hoy)).toBe(true);
    expect(enPestana(caso({ respuesta: {} }), 'sin_respuesta', hoy)).toBe(false);
    expect(enPestana(caso({ dias: 40, promesa: { fecha: hoy } }), 'criticos', hoy)).toBe(true);
  });
  it('estado y prioridad', () => {
    expect(estadoCobro(caso({ robado: true, recordatorio: true }), hoy)).toBe('Robado');
    expect(estadoCobro(caso({ promesa: { fecha: hoy } }), hoy)).toBe('Promesa para hoy');
    expect(estadoCobro(caso({ pagos_vencidos: 2 }), hoy)).toBe('Moroso');
    expect(prioridad(caso({ dias: 31 }))).toBe('Alta');
    expect(prioridad(caso({ monto: 6000 }))).toBe('Media');
    expect(prioridad(caso({ dias: 40, recordatorio: true }))).toBe('Baja');
  });
  it('teléfonos', () => {
    expect(telefonoWhatsApp('(809) 555-1234')).toBe('18095551234');
    expect(telefonoWhatsApp('+1 (829) 555-1234')).toBe('18295551234');
    for (const t of [null, '', '0', '5551234']) expect(telefonoWhatsApp(t)).toBe(null);
  });
  it('búsqueda y resumen', () => {
    expect(coincide(caso(), 'juan perez')).toBe(true);
    expect(coincide(caso(), '809-555')).toBe(true);
    expect(coincide(caso(), '00100000001')).toBe(true);
    expect(coincide(caso(), 'pedro')).toBe(false);
    expect(resumen([caso(), caso({ monto: 100 }), caso({ recordatorio: true, cliente_id: 'z' })])).toEqual({ clientes: 1, monto: 1386.4 });
  });
  it('días para la promesa, sin domingos', () => {
    const d = proximosDias(hoy, 8);
    expect(d[0]).toEqual({ fecha: hoy, texto: 'Hoy' });
    expect(d[1].texto).toBe('Mañana');
    expect(d.map((x) => x.fecha)).not.toContain('2026-12-06');
    expect(d[2].texto).toBe('jue 03/12');
  });
});
