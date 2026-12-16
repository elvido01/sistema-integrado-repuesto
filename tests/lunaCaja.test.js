// Luna 2.8.2: el vínculo de caja nunca rompe ni repite la venta.
import { describe, it, expect, vi } from 'vitest';
import { cajaActiva, estadoCaja, vincularDespuesDeGuardar, reintentarPendientes, vinculosPendientes } from '@/lib/lunaCaja';

const almacen = () => {
  const m = new Map();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};
const cliente = (respuestas) => {
  const llamadas = [];
  return {
    llamadas,
    rpc: vi.fn(async (nombre, args) => {
      llamadas.push(nombre);
      const r = respuestas[nombre];
      return typeof r === 'function' ? r(args) : (r ?? { data: null, error: null });
    }),
  };
};
const RED = { data: null, error: { message: 'Failed to fetch', code: '' } };
const RECHAZO = (message) => ({ data: null, error: { message, code: 'P0001' } });
const opts = (a, empresa = 'E1') => ({ empresa, almacen: a });
const encolar = (a, empresa = 'E1') =>
  vincularDespuesDeGuardar(cliente({ luna28_caja_vincular: RED }), 'sel', 'fac', opts(a, empresa));

describe('lunaCaja', () => {
  it('bandera apagada → inactiva (lo decide el servidor)', async () => {
    expect(await cajaActiva(cliente({ luna28_caja_estado: { data: { activa: false }, error: null } }))).toBe(false);
  });
  it('error al consultar el estado → inactiva (la venta sigue normal)', async () => {
    expect(await cajaActiva(cliente({ luna28_caja_estado: { data: null, error: { message: 'red' } } }))).toBe(false);
  });
  it('sin selección no llama nada', async () => {
    const s = cliente({});
    expect((await vincularDespuesDeGuardar(s, null, 'f1', opts(almacen()))).ok).toBe(false);
    expect(s.rpc).not.toHaveBeenCalled();
  });
  it('vínculo correcto: una sola llamada, solo a vincular (nunca toca la factura)', async () => {
    const s = cliente({ luna28_caja_vincular: { data: { clase: 'completa', repetido: false }, error: null } });
    expect(await vincularDespuesDeGuardar(s, 'sel', 'fac', opts(almacen()))).toMatchObject({ ok: true, clase: 'completa', repetido: false }); // 2.8.2.1: + cantidades
    expect(s.llamadas).toEqual(['luna28_caja_vincular']);
  });
  it('falla de red: NO lanza, registra el incidente y deja el reintento', async () => {
    const a = almacen();
    const s = cliente({ luna28_caja_vincular: RED, luna28_caja_registrar_fallo: { data: true, error: null } });
    const r = await vincularDespuesDeGuardar(s, 'sel', 'fac', opts(a));
    expect(r.ok).toBe(false); expect(r.pendiente).toBe(true);
    expect(s.llamadas).toEqual(['luna28_caja_vincular', 'luna28_caja_registrar_fallo']);
    expect(vinculosPendientes(opts(a))).toBe(1);
  });
  it('rechazo del servidor (selección vencida): NO registra fallo ni encola', async () => {
    const a = almacen();
    const s = cliente({ luna28_caja_vincular: RECHAZO('La selección venció: vuelva a buscar la cotización') });
    const r = await vincularDespuesDeGuardar(s, 'sel', 'fac', opts(a));
    expect(r.definitivo).toBe(true);
    expect(s.llamadas).toEqual(['luna28_caja_vincular']);
    expect(vinculosPendientes(opts(a))).toBe(0);
  });
  it('fetch lanza y el registro también falla: igual no lanza', async () => {
    const a = almacen();
    const s = cliente({
      luna28_caja_vincular: async () => { throw new Error('sin red'); },
      luna28_caja_registrar_fallo: async () => { throw new Error('sin red'); },
    });
    expect((await vincularDespuesDeGuardar(s, 'sel', 'fac', opts(a))).pendiente).toBe(true);
    expect(vinculosPendientes(opts(a))).toBe(1);
  });
  it('almacenamiento lleno o bloqueado: no lanza', async () => {
    const roto = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
    const r = await vincularDespuesDeGuardar(cliente({ luna28_caja_vincular: RED }), 'sel', 'fac', opts(roto));
    expect(r.ok).toBe(false);
  });
  it('cola con JSON válido pero no lista: se ignora sin romper', async () => {
    const a = almacen();
    a.setItem('luna28_vinculos_pendientes:E1', '{"x":1}');
    expect(await reintentarPendientes(cliente({}), opts(a))).toEqual({ hechos: 0, pendientes: 0 });
  });
  it('reintento: solo llama a vincular y vacía la cola al lograrlo', async () => {
    const a = almacen();
    await encolar(a);
    const s = cliente({ luna28_caja_vincular: { data: { clase: 'completa' }, error: null } });
    expect(await reintentarPendientes(s, opts(a))).toEqual({ hechos: 1, pendientes: 0 });
    expect(s.llamadas).toEqual(['luna28_caja_vincular']);
  });
  it('reintento con rechazo definitivo → sale de la cola', async () => {
    const a = almacen();
    await encolar(a);
    expect((await reintentarPendientes(cliente({ luna28_caja_vincular: RECHAZO('La selección está cancelada') }), opts(a))).pendientes).toBe(0);
  });
  it('reintento con error de red → sigue en la cola', async () => {
    const a = almacen();
    await encolar(a);
    expect(await reintentarPendientes(cliente({ luna28_caja_vincular: RED }), opts(a))).toEqual({ hechos: 0, pendientes: 1 });
  });
  it('la cola es por empresa: otra empresa no la toca ni la descarta', async () => {
    const a = almacen();
    await encolar(a, 'MORLA');
    const s = cliente({ luna28_caja_vincular: RECHAZO('no debería llamarse') });
    expect(await reintentarPendientes(s, opts(a, 'OTRA'))).toEqual({ hechos: 0, pendientes: 0 });
    expect(s.rpc).not.toHaveBeenCalled();
    expect(vinculosPendientes(opts(a, 'MORLA'))).toBe(1);
  });
  it('un fallo encolado DURANTE el reintento no se pierde', async () => {
    const a = almacen();
    await encolar(a);
    const s = cliente({
      luna28_caja_vincular: async (args) => {
        if (args.p_seleccion === 'sel') await vincularDespuesDeGuardar(cliente({ luna28_caja_vincular: RED }), 'nueva', 'fac2', opts(a));
        return { data: { clase: 'completa' }, error: null };
      },
    });
    const r = await reintentarPendientes(s, opts(a));
    expect(r.hechos).toBe(1);
    expect(vinculosPendientes(opts(a))).toBe(1); // queda la nueva
  });
  it('el mismo vínculo fallido dos veces no se duplica en la cola', async () => {
    const a = almacen();
    await encolar(a); await encolar(a);
    expect(vinculosPendientes(opts(a))).toBe(1);
  });

  // 2.8.2.1
  it('estado: devuelve los permisos que da la base (solo para mostrar u ocultar botones)', async () => {
    const s = cliente({ luna28_caja_estado: { data: { activa: true, permisos: { seleccionar: true, anular: false } }, error: null } });
    expect(await estadoCaja(s)).toEqual({ activa: true, permisos: { seleccionar: true, anular: false }, motivo: null });
  });
  it('estado con error → inactiva y sin permisos (la venta sigue normal)', async () => {
    expect(await estadoCaja(cliente({ luna28_caja_estado: { data: null, error: { message: 'red' } } }))).toEqual({ activa: false, permisos: {} });
  });
  it('compra parcial: devuelve la cantidad pendiente para avisar al cajero', async () => {
    const s = cliente({ luna28_caja_vincular: { data: { clase: 'parcial', repetido: false, cantidad_pendiente: 3 }, error: null } });
    expect(await vincularDespuesDeGuardar(s, 'sel', 'fac', opts(almacen()))).toMatchObject({ ok: true, clase: 'parcial', cantidadPendiente: 3 });
  });
  it('sin permiso (42501) → definitivo: no se reintenta ni se encola', async () => {
    const a = almacen();
    const s = cliente({ luna28_caja_vincular: { data: null, error: { message: 'Sin permiso de ventas', code: '42501' } } });
    const r = await vincularDespuesDeGuardar(s, 'sel', 'fac', opts(a));
    expect(r).toMatchObject({ ok: false, definitivo: true });
    expect(vinculosPendientes({ empresa: 'E1', almacen: a })).toBe(0);
  });
  it('la cola es por usuario: otro cajero en la misma PC no reintenta ni descarta el vínculo ajeno', async () => {
    const a = almacen();
    await vincularDespuesDeGuardar(cliente({ luna28_caja_vincular: RED }), 'sel', 'fac', { empresa: 'E1', usuario: 'U1', almacen: a });
    expect(vinculosPendientes({ empresa: 'E1', usuario: 'U1', almacen: a })).toBe(1);
    const otro = cliente({ luna28_caja_vincular: { data: null, error: { message: 'Solo quien hizo la selección', code: '42501' } } });
    expect((await reintentarPendientes(otro, { empresa: 'E1', usuario: 'U2', almacen: a })).hechos).toBe(0);
    expect(otro.rpc).not.toHaveBeenCalled();
    expect(vinculosPendientes({ empresa: 'E1', usuario: 'U1', almacen: a })).toBe(1);
  });
});
