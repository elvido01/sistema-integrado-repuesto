import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

// 08/12/2026 · lo que pide REPUESTOS MORLA #1 va a la Orden de Compra de Morla.
const rpc = vi.fn();
vi.mock('@/lib/customSupabaseClient', () => ({ supabase: { rpc: (...a) => rpc(...a) } }));
const { enviarALaHermana } = await import('../src/services/sendToOrdenCompra.js');

describe('enviarALaHermana', () => {
  beforeEach(() => rpc.mockReset());
  it('pieza de la hermana: queda en la orden de Morla y lo dice', async () => {
    rpc.mockResolvedValue({ data: { hermana: true, ok: true, numero: 'ORD-0156', nueva: false, empresa: 'REPUESTOS MORLA', suplidor: 'PEDRO RACING' }, error: null });
    const r = await enviarALaHermana({ id: 'p1' }, 2);
    expect(rpc).toHaveBeenCalledWith('enviar_a_orden_de_la_hermana', { p_producto_id: 'p1', p_cantidad: 2 });
    expect(r).toMatchObject({ success: true, orderNumero: 'ORD-0156', isNew: false });
    expect(r.message).toContain('REPUESTOS MORLA');
  });
  it('línea de factura: usa producto_id', async () => {
    rpc.mockResolvedValue({ data: { hermana: false }, error: null });
    await enviarALaHermana({ id: 'linea', producto_id: 'p9' }, 1);
    expect(rpc.mock.calls[0][1].p_producto_id).toBe('p9');
  });
  it('no aplica → camino de siempre (null); falla la llamada → camino de siempre con el motivo guardado', async () => {
    rpc.mockResolvedValue({ data: { hermana: false }, error: null });
    expect(await enviarALaHermana({ id: 'p' }, 1)).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'timeout' } });
    expect(await enviarALaHermana({ id: 'p' }, 1)).toEqual({ errorHermana: 'timeout' });
  });
  it('aplica pero no se pudo (sin suplidor allá) → error con el motivo', async () => {
    rpc.mockResolvedValue({ data: { hermana: true, ok: false, mensaje: 'X1 no tiene suplidor en REPUESTOS MORLA' }, error: null });
    expect(await enviarALaHermana({ id: 'p' }, 1)).toEqual({ success: false, message: 'X1 no tiene suplidor en REPUESTOS MORLA' });
  });
});

describe('el SQL y las pantallas', () => {
  const sql = readFileSync(new URL('../sql/pedidos_de_la_hermana.sql', import.meta.url), 'utf8');
  it('el número de la orden es de la empresa de la orden, y los totales no miran la sesión', () => {
    expect(sql).toContain('v_numero := public._siguiente_numero_orden(v_tenant);');
    expect(sql).toContain('PERFORM public._totales_orden_compra(v_orden);');
  });
  it('una línea que ya está conserva su decisión; la nueva lleva pedida y pendiente', () => {
    expect(sql).toContain("CASE WHEN v_ya THEN NULL ELSE 'pedir_hoy' END");
    expect(sql).toContain("v_cant, v_cant, 0, v_cant, 'pendiente',");
  });
  it('Ventas no repone por su cuenta en la empresa que compra por la hermana', () => {
    const v = readFileSync(new URL('../src/hooks/useVentas.js', import.meta.url), 'utf8');
    expect(v).toContain("if (compraLaHermana === true) return;");
  });
  it('el Inicio suma la hermana desde el mismo día que la meta', () => {
    const h = readFileSync(new URL('../src/pages/HomePage.jsx', import.meta.url), 'utf8');
    expect(h).toContain('p_desde: flujoRes?.data?.periodo_actual?.fecha_inicio || null');
    const c = readFileSync(new URL('../src/components/dashboard/FlujoNetoCard.jsx', import.meta.url), 'utf8');
    expect(c).toContain('const diasTransc = Number(pa.dias_transcurridos) || 0;');
  });
});
