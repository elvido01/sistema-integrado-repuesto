import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/customSupabaseClient', () => ({ supabase: {} }));
import { elegirProducto, contieneCodigo } from '@/lib/emparejarLineaCompra';

// Casos reales de la factura FT-162259 de Almonte (OC-0411, 04/12/2026).
const SUP = 'sup-almonte';
const p = (id, codigo, descripcion, referencia, suplidor_id = SUP) => ({ id, codigo, descripcion, referencia, suplidor_id });
const X0180 = p('a', 'X-0180', 'ARO 1.40X17 SIN BORDE MORADO RHYNOS', '1.40X17');
const X0980 = p('b', 'X-0980', 'COVER TIMON PRO TAPER AMARILLO RHYNO', 'PRO TAPER');
const X0983 = p('c', 'X-0983', 'COVER TIMON PRO TAPER NEGRO RHYNO RACING', 'PRO TAPER');
const X0984 = p('d', 'X-0984', 'COVER TIMON PRO TAPER ROJO RHYNO RACING', 'PRO TAPER');

describe('el código siempre es el original de la compra', () => {
  it('el código exacto gana aunque la memoria diga otra pieza', () => {
    const r = elegirProducto({ code: 'X-0983', reference: 'PRO TAPER', description: 'COVER TIMON PRO TAPER NEGRO RHYNO' },
      SUP, [X0980, X0983, X0984], X0980);
    expect(r.producto?.codigo).toBe('X-0983');
  });

  it('un código que no existe no se cambia por otro de la misma referencia', () => {
    const r = elegirProducto({ code: 'X-0175', reference: '1.40X17', description: 'ARO 1.40X17 SIN BORDE NATURAL RHYNO' },
      SUP, [X0180], X0180);
    expect(r.producto).toBeNull();
    expect(r.aviso).toContain('X-0180');
    expect(r.aviso).toContain('X-0175');
  });

  it('la referencia compartida no se lleva el cover a otro color', () => {
    const r = elegirProducto({ code: 'X-0985', reference: 'PRO TAPER', description: 'COVER TIMON PRO TAPER AZUL' },
      SUP, [X0980, X0983, X0984]);
    expect(r.producto).toBeNull();
  });

  it('la memoria vale si es el mismo código con la letra de la casa', () => {
    const tvs = p('t', 'TVS003730', 'FAROL DIRECCIONAL TRAS APACHE IZQUIERDO', '', 'otro');
    expect(elegirProducto({ code: '003730', description: 'TVS FAROL DIRECC TRAS APACHE' }, SUP, [], tvs).producto?.codigo).toBe('TVS003730');
    const h = p('h', 'I-8527H', 'TORNILLO 8 STRIA (100PCS) 3', '');
    expect(elegirProducto({ code: 'I-8527', description: 'TORNILLO 8 STRIA (100PCS) 3' }, SUP, [], h).producto?.codigo).toBe('I-8527H');
  });

  it('el código con letras delante del mismo suplidor sigue emparejando', () => {
    const v = p('v', 'V004264', 'MOTOR DE ARRANQUE CG200', '');
    expect(elegirProducto({ code: '004264', description: 'MOTOR ARRANQUE CG200' }, SUP, [v]).producto?.codigo).toBe('V004264');
  });

  it('columnas cruzadas: el código impreso vino como referencia', () => {
    const i3383 = p('i', 'I-3383', 'TAIRRA PLAST.NEG.18" (SET100PCS), 2 RHYNO', '');
    const r = elegirProducto({ code: 'PW-3712', reference: 'I-3383', description: 'ABRAZ. TAIRRA PLAST.NEG.18"' }, SUP, [i3383]);
    expect(r.producto?.codigo).toBe('I-3383');
  });

  it('contieneCodigo', () => {
    expect(contieneCodigo('X-0180', 'X-0175')).toBe(false);
    expect(contieneCodigo('TVS003730', '003730')).toBe(true);
    expect(contieneCodigo('H-1307', 'I-7413')).toBe(false);
  });
});
