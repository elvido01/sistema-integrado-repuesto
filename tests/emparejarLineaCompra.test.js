import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/customSupabaseClient', () => ({ supabase: {} }));
import { elegirProducto, contieneCodigo, palabrasEnComun } from '@/lib/emparejarLineaCompra';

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

  it('columnas cruzadas con otra descripción: no se engancha', () => {
    const x0980 = { ...X0980 };
    const r = elegirProducto({ code: 'X-0985', reference: 'X-0980', description: 'ARO 1.60 X 17 NATURAL' }, SUP, [x0980]);
    expect(r.producto).toBeNull();
  });

  it('el código ya es otra pieza: aviso y código ocupado', () => {
    const g = p('g', '004264', 'VARILLA DE FRENO', '', 'g&g');
    const r = elegirProducto({ code: '004264', description: 'MOTOR ARRANQUE CG200' }, SUP, [g]);
    expect(r.producto).toBeNull();
    expect(r.motivo).toBe('otro_articulo');
    expect(r.aviso).toContain('004264');
  });

  it('mismo código de otro suplidor con una palabra en común sí empareja', () => {
    const o = p('o', 'Y-5864', 'MOTOR DE ARRANQUE CG-200 GRIS', '', 'otro');
    expect(elegirProducto({ code: 'Y-5864', description: 'MOTOR ARRANQUE CG200' }, SUP, [o]).producto?.codigo).toBe('Y-5864');
  });

  it('palabrasEnComun: CG-200 = CG200 y abreviaturas', () => {
    expect(palabrasEnComun('ARRANQUE CG-200', 'ARRANQUE CG200')).toBe(2);
    expect(palabrasEnComun('RETROV IZQ', 'RETROVISOR IZQUIERDO')).toBe(2);
  });

  it('contieneCodigo', () => {
    expect(contieneCodigo('X-0180', 'X-0175')).toBe(false);
    expect(contieneCodigo('TVS003730', '003730')).toBe(true);
    expect(contieneCodigo('I-8527H', 'I-8527')).toBe(true);
    expect(contieneCodigo('H-1307', 'I-7413')).toBe(false);
    expect(contieneCodigo('X-01750', 'X-0175')).toBe(false);
    expect(contieneCodigo('A-12345', '1234')).toBe(false);
  });
});

describe('mismo suplidor, código cruzado en el catálogo (05/12/2026)', () => {
  it('el farol I-7409 de Almonte no entra en nuestro tornillo I-7409', () => {
    const torn = p('t7', 'I-7409', 'TORNILLO 10 CAB 8 NIQUELADO RHYNO', '96000-06020');
    const r = elegirProducto({ code: 'I-7409', reference: '35603-23450', description: 'FAROL DIR. AX100 CLEAR PLASTICA OEM RHYN' }, SUP, [torn]);
    expect(r.producto).toBeNull();
    expect(r.motivo).toBe('otro_articulo');
  });
  it('las retenedoras no entran en la goma de estribo (JGO y RHYNO no cuentan)', () => {
    const goma = p('g9', 'X-0809', 'GOMA ESTRIBO XPRESS 125 JGO RHYNO', '43551H17100H00');
    expect(elegirProducto({ code: 'X-0809', description: 'JGO RET. CG125 RHYNO' }, SUP, [goma]).producto).toBeNull();
  });
  it('con guiones pegados sigue reconociendo la pieza', () => {
    const muf = p('m', '180720085-0001', 'MUFLER LX200ZH', '');
    expect(elegirProducto({ code: '180720085-0001', description: 'MUFFLER-LX200ZH-AI' }, SUP, [muf]).producto?.codigo).toBe('180720085-0001');
  });
  it('una moto por chasis empareja aunque la factura solo diga el color', () => {
    const moto = p('v', 'TBLPCK4J3T2010363', 'MOTOCICLETA X100 CG150R5', '');
    expect(elegirProducto({ code: 'TBLPCK4J3T2010363', description: 'PLATEADO' }, SUP, [moto]).producto?.codigo).toBe('TBLPCK4J3T2010363');
  });
  it('(100PCS) no hace parecidas dos piezas', () => {
    const t = p('tt', 'Z-1', 'TORNILLO TIRAFON (100PCS)', '');
    expect(elegirProducto({ code: 'Z-1', description: 'ARANDELA PLANA (100PCS)' }, SUP, [t]).producto).toBeNull();
  });
});

describe('arreglos del code-review (05/12/2026)', () => {
  it('un número suelto no hace parecidas dos piezas', () => {
    expect(elegirProducto({ code: 'Z-7', description: 'BOMBILLO 12V-100' }, SUP, [p('z7', 'Z-7', 'CADENA 428H-100L', '')]).producto).toBeNull();
  });
  it('(100 PCS) con espacio tampoco', () => {
    expect(elegirProducto({ code: 'Z-8', description: 'ARANDELA PLANA (100 PCS)' }, SUP, [p('z8', 'Z-8', 'TORNILLO TIRAFON (100 PCS)', '')]).producto).toBeNull();
  });
  it('sin palabras útiles en un lado no se pone en rojo', () => {
    expect(elegirProducto({ code: 'Z-3', description: 'RHYNO' }, SUP, [p('z3', 'Z-3', 'BUJIA C7HSA', '')]).producto?.codigo).toBe('Z-3');
    expect(elegirProducto({ code: 'Z-4', description: 'BUJIA C7HSA' }, SUP, [p('z4', 'Z-4', '', '')]).producto?.codigo).toBe('Z-4');
  });
  it('un código largo de solo números no es chasis', () => {
    expect(elegirProducto({ code: '12345678901234567', description: 'FAROL' }, SUP, [p('n', '12345678901234567', 'TORNILLO', '')]).producto).toBeNull();
  });
  it('la memoria con la letra de la casa también exige parecido', () => {
    const h = p('h7', 'I-7409H', 'TORNILLO CAB 8', '');
    expect(elegirProducto({ code: 'I-7409', description: 'FAROL DIR. AX100' }, SUP, [], h).producto).toBeNull();
  });
  it('chasis leído en la referencia', () => {
    const moto = p('v2', 'TBLPCK4J3T2010363', 'MOTOCICLETA X100 CG150R5', '');
    expect(elegirProducto({ code: 'MOTOR123', reference: 'TBLPCK4J3T2010363', description: 'PLATEADO' }, SUP, [moto]).producto?.codigo).toBe('TBLPCK4J3T2010363');
  });
});

describe('artículo apagado (05/12/2026)', () => {
  const vivo = { ...p('v9', 'I-7409', 'TORNILLO 10 CAB 8 NIQUELADO RHYNO', '96000-06020'), activo: true };
  const apagado = { ...p('a9', 'I-9703', 'TORNILLO 10 CAB. 10 NIQUELADO RHYNO', '96000-06020'), activo: false, reemplazado_por: 'v9' };
  const R = { a9: vivo };
  it('el código de un fusionado entra en el que lo reemplazó', () => {
    const r = elegirProducto({ code: 'I-9703', reference: '96000-06020', description: 'TORNILLO 10 CAB. 10 NIQ. (100 PCS) RHYNO' }, SUP, [apagado], null, R);
    expect(r.producto?.codigo).toBe('I-7409');
    expect(r.motivo).toBe('reemplazado');
  });
  it('aunque el mismo artículo llegue dos veces (dos consultas)', () => {
    const r = elegirProducto({ code: 'I-9703', description: 'TORNILLO 10 CAB. 10' }, SUP, [apagado, { ...apagado }], null, R);
    expect(r.producto?.codigo).toBe('I-7409');
  });
  it('con la letra de la casa: la factura dice 9703', () => {
    const r = elegirProducto({ code: '9703', description: 'TORNILLO 10 CAB. 10' }, SUP, [apagado], null, R);
    expect(r.producto?.codigo).toBe('I-7409');
  });
  it('apagado sin reemplazo: no se engancha y el código queda ocupado', () => {
    const r = elegirProducto({ code: 'I-9703', description: 'TORNILLO 10 CAB. 10' }, SUP, [apagado], null, {});
    expect(r.producto).toBeNull();
    expect(r.motivo).toBe('otro_articulo');
  });
  it('si falló la consulta del reemplazo, se dice', () => {
    const r = elegirProducto({ code: 'I-9703', description: 'TORNILLO' }, SUP, [apagado], null, { a9: 'error' });
    expect(r.producto).toBeNull();
    expect(r.motivo).toBe('error_reemplazo');
  });
  it('reemplazado pero no se parece: aviso nombra el vigente', () => {
    const r = elegirProducto({ code: 'I-9703', description: 'FAROL DIR. AX100' }, SUP, [apagado], null, R);
    expect(r.producto).toBeNull();
    expect(r.aviso).toContain('I-7409');
  });
  it('un apagado no gana por referencia', () => {
    const otro = { ...apagado, codigo: 'I-9999' };
    expect(elegirProducto({ code: 'Z-5555', reference: '96000-06020', description: 'TORNILLO' }, SUP, [otro], null, {}).producto).toBeNull();
  });
});
