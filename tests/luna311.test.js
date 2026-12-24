// Luna 3.1.1 — correcciones de la auditoría de Codex: aprobación explícita, aislamiento por empresa y
// compatibilidades condicionadas (año, variante, marca, seguridad). Sin red, sin IA.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { indiceConocimiento, evaluarCompat, compatDe, conocimientoParaItem, diccionarioDe, motivoRechazo, huellaConocimiento } from '../supabase/functions/_shared/luna31/conocimiento.mjs';
import { buscarItem } from '../supabase/functions/_shared/luna29/buscador.mjs';

const A = '00000000-0000-0000-0000-000000000001';
const B = '33333333-3333-3333-3333-333333333333';
const U = '22222222-2222-2222-2222-222222222222';
const AP = { aprobado_por: U, aprobado_en: '2026-12-01T00:00:00Z' };
const CP = { responsable: U, validado_en: '2026-12-01T00:00:00Z', version: 1 };
const E = (id, expresion, interpretacion, extra = {}) => ({ id, tenant_id: A, tipo: 'expresion', estado: 'aprobada', version: 1, ...AP, datos: { expresion, interpretacion, relacion: 'sinonimo_exacto', ambito: 'pieza' }, ...extra });
const K = (id, extra = {}) => ({ id, tenant_id: A, ...CP, estado: 'aprobada', codigo: 'P1', modelo: 'CG150', marca: 'HONDA', relacion: 'compatible', ...extra });
const ix = (compatibilidades, conocimientos = [], tenant = A) => indiceConocimiento({ conocimientos, compatibilidades }, { tenant });
const CG = (anio = null, extra = {}) => ({ modelo: 'CG150', marca: 'HONDA', anio, texto: 'cg150', ...extra });
const fila = { id: null, codigo: 'P1', tenant_id: A };

describe('3.1.1 §6: aprobación explícita (cualquier tipo)', () => {
  const malos = [['sin estado', { estado: undefined }], ['estado null', { estado: null }], ['estado vacío', { estado: '' }], ['pendiente', { estado: 'pendiente' }],
    ['rechazada', { estado: 'rechazada' }], ['desactivada', { estado: 'desactivada' }], ['obsoleta', { estado: 'obsoleta' }], ['en conflicto', { estado: 'en_conflicto' }],
    ['caducada', { caduca_en: '2020-01-01T00:00:00Z' }], ['sin quien aprobó', { aprobado_por: null }], ['sin fecha de aprobación', { aprobado_en: null }],
    ['versión 0', { version: 0 }], ['conflicto abierto', { conflicto_abierto: true }]];
  for (const [nombre, extra] of malos) {
    it(`expresión ${nombre}: no se usa`, () => expect(diccionarioDe(ix([], [E('x', 'cerebro', 'cdi', extra)]))).toHaveLength(0));
    it(`familia ${nombre}: no se usa`, () => {
      const f = { id: 'f', tenant_id: A, tipo: 'familia', estado: 'aprobada', version: 1, ...AP, datos: { concepto: 'embrague', exigir: ['centro'], buscar: ['centro cloche'], regla: 'preguntar_variante' }, ...extra };
      expect(ix([], [f]).familias).toHaveLength(0);
    });
  }
  it('compatibilidad sin estado / sin responsable / sin fecha: no se usa', () => {
    for (const extra of [{ estado: undefined }, { estado: null }, { estado: '' }, { estado: 'pendiente' }, { responsable: null }, { validado_en: null }, { version: 0 }])
      expect(ix([K('k', extra)]).compat).toHaveLength(0);
  });
  it('tipo no permitido (política o tipo futuro): no entra al motor', () => {
    const p = { ...E('p', 'a', 'b'), tipo: 'politica' }, n = { ...E('n', 'a', 'b'), tipo: 'referencia_visual' };
    const i = ix([], [p, n]);
    expect(i.diccionario).toHaveLength(0);
    expect(i.motivos['tipo no permitido']).toBe(2);
  });
  it('datos incompletos o relación que no reemplaza: no entra', () => {
    const i = ix([], [E('a', '', 'cdi'), E('b', 'tapa', 'parrilla', { datos: { expresion: 'tapa', interpretacion: 'parrilla', relacion: 'componente_relacionado' } }), { ...E('c', 'x', 'y'), datos: null }]);
    expect(i.diccionario).toHaveLength(0);
  });
  // 3.1.2: además de la expresión entran sus formas (serebro, cerebros…), todas del mismo conocimiento.
  it('lo aprobado con todo en orden sí entra', () => { const d = diccionarioDe(ix([], [E('ok', 'cerebro', 'cdi')])); expect(d.filter((x) => !x.forma_de)).toHaveLength(1); expect(new Set(d.map((x) => x.conocimiento_id))).toEqual(new Set(['ok'])); });
  it('motivoRechazo explica cada caso', () => {
    expect(motivoRechazo({ ...E('x', 'a', 'b'), estado: undefined }, A)).toBe('estado ausente');
    expect(motivoRechazo(E('x', 'a', 'b'), null)).toBe('índice sin empresa');
  });
});

describe('3.1.1 §7: aislamiento por empresa', () => {
  it('1. empresa A con conocimiento de A: se usa', () => expect(diccionarioDe(ix([], [E('a', 'cerebro', 'cdi')])).filter((x) => !x.forma_de)).toHaveLength(1));
  it('2. empresa A con conocimiento de B: no', () => expect(diccionarioDe(ix([], [E('b', 'cerebro', 'cdi', { tenant_id: B })]))).toHaveLength(0));
  it('3. empresa A con compatibilidad de B: no', () => expect(ix([K('k', { tenant_id: B })]).compat).toHaveLength(0));
  it('4. registro sin tenant_id: no', () => { const r = E('a', 'cerebro', 'cdi'); delete r.tenant_id; expect(diccionarioDe(ix([], [r]))).toHaveLength(0); expect(ix([{ ...K('k'), tenant_id: undefined }]).compat).toHaveLength(0); });
  it('5. registro con tenant null: no', () => expect(ix([K('k', { tenant_id: null })], [E('a', 'x', 'y', { tenant_id: null })]).total - ix([K('k', { tenant_id: null })], [E('a', 'x', 'y', { tenant_id: null })]).ignorados).toBe(0));
  it('6. producto de B con el mismo código: la compatibilidad de A no lo confirma', () => {
    expect(evaluarCompat(ix([K('k')]), { codigo: 'P1', tenant_id: B }, CG())).toBeNull();
    expect(evaluarCompat(ix([K('k')]), { codigo: 'P1', tenant_id: A }, CG())?.estado).toBe('COMPATIBLE_CONFIRMADO');
  });
  it('7. mismo nombre de moto en dos empresas: cada índice ve solo lo suyo', () => {
    const filas = { conocimientos: [{ id: 'ma', tenant_id: A, tipo: 'moto', estado: 'aprobada', version: 1, ...AP, datos: { modelo: 'stryker 125', alias: ['striker'] } },
      { id: 'mb', tenant_id: B, tipo: 'moto', estado: 'aprobada', version: 1, ...AP, datos: { modelo: 'stryker 125', alias: ['estraiker'] } }] };
    expect(diccionarioDe(indiceConocimiento(filas, { tenant: A })).map((d) => d.conocimiento_id)).toEqual(['ma']);
    expect(diccionarioDe(indiceConocimiento(filas, { tenant: B })).map((d) => d.conocimiento_id)).toEqual(['mb']);
  });
  it('8. sin caché compartida: un índice se construye por empresa y por turno (no hay variable global)', () => {
    const src = readFileSync('supabase/functions/_shared/luna31/conocimiento.mjs', 'utf8');
    expect(src).not.toMatch(/^(?:let|var) /m);
    expect(src).not.toMatch(/new Map\(\)\s*;?\s*$/m);
    const p = readFileSync('supabase/functions/_shared/luna2924/produccion.mjs', 'utf8');
    expect(p).toMatch(/indiceConocimiento\(kv, \{ tenant: conv\.tenant_id \}\)/);
  });
  it('9-10. sesión y permisos: el contrato filtra por empresa y las funciones exigen administrador (ver SQL)', () => {
    const s = readFileSync('sql/luna_311_conocimiento.sql', 'utf8');
    expect(s).toMatch(/'tenant_id', c\.tenant_id/);
    expect(s).toMatch(/luna_conocimiento\._admin\(\)/);
  });
  it('índice sin empresa: no usa nada (ni familias, ni compatibilidades)', () => {
    const i = indiceConocimiento({ conocimientos: [E('a', 'cerebro', 'cdi')], compatibilidades: [K('k')] }, {});
    expect(diccionarioDe(i)).toHaveLength(0);
    expect(evaluarCompat(i, fila, CG())).toBeNull();
    expect(conocimientoParaItem(i, { k: 'embrague', frase: 'centro' }, null)).toBeNull();
  });
});

describe('3.1.1 §4: compatibilidad por año', () => {
  it('Caso 1: desde 2024, moto 2025 → compatible', () => expect(evaluarCompat(ix([K('k', { anio_desde: 2024 })]), fila, CG(2025)).estado).toBe('COMPATIBLE_CONFIRMADO'));
  it('Caso 2: desde 2024, moto 2022 → esa relación no respalda (fuera de rango)', () => {
    const e = evaluarCompat(ix([K('k', { anio_desde: 2024 })]), fila, CG(2022));
    expect(e.estado).toBe('FUERA_DE_RANGO');
    expect(compatDe(ix([K('k', { anio_desde: 2024 })]), fila, CG(2022))).toBeNull();
  });
  it('Caso 3: desde 2024, año desconocido → pedir el año (el defecto que encontró Codex)', () => {
    const e = evaluarCompat(ix([K('k', { anio_desde: 2024 })]), fila, CG(null));
    expect(e.estado).toBe('REQUIERE_ANIO');
    expect(e.pregunta).toBe('Tengo una opción registrada para la CG 150 desde el año 2024. ¿De qué año es la tuya para confirmar que te sirve?');
    expect(compatDe(ix([K('k', { anio_desde: 2024 })]), fila, CG(null))).toBeNull();
  });
  it('Caso 4: entre 2020 y 2023, moto 2024 → fuera del intervalo', () => expect(evaluarCompat(ix([K('k', { anio_desde: 2020, anio_hasta: 2023 })]), fila, CG(2024)).estado).toBe('FUERA_DE_RANGO'));
  it('Caso 5: sin restricción de año, marca y modelo confirmados → compatible', () => expect(evaluarCompat(ix([K('k')]), fila, CG(null)).estado).toBe('COMPATIBLE_CONFIRMADO'));
  it('Caso 6: dos relaciones contradictorias → conflicto, nunca confirmada', () => {
    const e = evaluarCompat(ix([K('k1'), K('k2', { relacion: 'no_compatible' })]), fila, CG(2025));
    expect(e.estado).toBe('CONFLICTO');
    expect(compatDe(ix([K('k1'), K('k2', { relacion: 'no_compatible' })]), fila, CG(2025))).toBeNull();
  });
  it('no pregunta el año si los rangos aprobados cubren todos los años con la misma relación', () => {
    expect(evaluarCompat(ix([K('k1', { anio_hasta: 2021 }), K('k2', { anio_desde: 2022 })]), fila, CG(null)).estado).toBe('COMPATIBLE_CONFIRMADO');
    expect(evaluarCompat(ix([K('k1', { anio_hasta: 2020 }), K('k2', { anio_desde: 2022 })]), fila, CG(null)).estado).toBe('REQUIERE_ANIO');
  });
  it('compatible hasta 2021 y no compatible desde 2022: sin año se pregunta; con año se decide', () => {
    const i = ix([K('k1', { anio_hasta: 2021 }), K('k2', { anio_desde: 2022, relacion: 'no_compatible' })]);
    expect(evaluarCompat(i, fila, CG(null)).estado).toBe('REQUIERE_ANIO');
    expect(evaluarCompat(i, fila, CG(2019)).estado).toBe('COMPATIBLE_CONFIRMADO');
    expect(evaluarCompat(i, fila, CG(2023)).estado).toBe('NO_COMPATIBLE');
  });
  it('«según el año» sin año → pregunta; años invertidos → se ignora', () => {
    expect(evaluarCompat(ix([K('k', { relacion: 'segun_anio' })]), fila, CG()).estado).toBe('REQUIERE_ANIO');
    expect(ix([K('k', { anio_desde: 2025, anio_hasta: 2020 })]).compat).toHaveLength(0);
  });
});

describe('3.1.1 §5: marca, modelo, variante, cilindrada, seguridad', () => {
  it('mismo modelo de otra marca: no aplica', () => expect(evaluarCompat(ix([K('k', { marca: 'HONDA' })]), fila, CG(null, { marca: 'LONCIN' }))).toBeNull());
  it('no se infiere por cilindrada: CG125 no hereda lo de CG150', () => expect(evaluarCompat(ix([K('k')]), fila, { modelo: 'CG125', marca: 'HONDA' })).toBeNull());
  it('TVS 100/125 no es Stryker 125 (ni al revés)', () => {
    const i = ix([K('k', { modelo: 'STRYKER 125', marca: 'TVS' })]);
    expect(evaluarCompat(i, fila, { modelo: 'TVS 100', marca: 'TVS' })).toBeNull();
    expect(evaluarCompat(i, fila, { modelo: 'STRYKER 125', marca: 'TVS' }).estado).toBe('COMPATIBLE_CONFIRMADO');
  });
  it('Loncin Pruss 200 ≠ Loncin LX200ZH; Suzuki AX4 ≠ AX100; Platina 100 ≠ Platina 125; Tauro CRX 250 exacto', () => {
    expect(evaluarCompat(ix([K('k', { modelo: 'PRUSS 200', marca: 'LONCIN' })]), fila, { modelo: 'LX200ZH', marca: 'LONCIN' })).toBeNull();
    expect(evaluarCompat(ix([K('k', { modelo: 'AX4', marca: 'SUZUKI' })]), fila, { modelo: 'AX100', marca: 'SUZUKI' })).toBeNull();
    expect(evaluarCompat(ix([K('k', { modelo: 'PLATINA 100', marca: 'BAJAJ' })]), fila, { modelo: 'PLATINA 125', marca: 'BAJAJ' })).toBeNull();
    expect(evaluarCompat(ix([K('k', { modelo: 'CRX 250', marca: 'TAURO' })]), fila, { modelo: 'CRX 250', marca: 'TAURO' }).estado).toBe('COMPATIBLE_CONFIRMADO');
  });
  it('variante: delantera aprobada, el cliente pide la trasera → no aplica; no dijo → pregunta; dijo delantera → aplica', () => {
    const i = ix([K('k', { variante: 'delantero' })]);
    // 3.1.2: la contraria ya no es «null» (el catálogo decidía): es SIN_EVIDENCIA excluida y nunca confirma.
    expect(evaluarCompat(i, fila, CG(), { k: 'amortiguador', frase: 'el amortiguador trasero' })).toMatchObject({ estado: 'SIN_EVIDENCIA', excluida: true });
    expect(compatDe(i, fila, CG(), { k: 'amortiguador', frase: 'el amortiguador trasero' })).toBeNull();
    expect(evaluarCompat(i, fila, CG(), { k: 'guardalodo', frase: 'el guardalodo' }).estado).toBe('REQUIERE_POSICION'); // 3.1.2: el estado dice QUÉ falta
    expect(evaluarCompat(i, fila, CG(), { k: 'guardalodo', frase: 'el guardalodo delantero' }).estado).toBe('COMPATIBLE_CONFIRMADO');
  });
  it('lado derecho / izquierdo', () => {
    const i = ix([K('k', { variante: 'derecho' })]);
    expect(evaluarCompat(i, fila, CG(), { k: 'espejo', frase: 'el espejo izquierdo' })).toMatchObject({ estado: 'SIN_EVIDENCIA', excluida: true });
    expect(evaluarCompat(i, fila, CG(), { k: 'espejo', frase: 'espejo', lado: 'derecho' }).estado).toBe('COMPATIBLE_CONFIRMADO');
  });
  it('freno de disco vs tambor', () => expect(evaluarCompat(ix([K('k', { variante: 'disco' })]), fila, CG(), { k: 'banda', frase: 'bandas de freno de tambor' })).toMatchObject({ estado: 'SIN_EVIDENCIA', excluida: true }));
  it('pieza de seguridad sin evidencia: requiere confirmación humana (nunca confirmada)', () => {
    expect(evaluarCompat(ix([K('k')]), fila, CG(), { k: 'banda_freno', frase: 'bandas' }).estado).toBe('REQUIERE_CONFIRMACION_HUMANA');
    expect(evaluarCompat(ix([K('k', { critica: true })]), fila, CG(), { k: 'bombillo' }).estado).toBe('REQUIERE_CONFIRMACION_HUMANA');
    expect(evaluarCompat(ix([K('k', { critica: true, evidencia: 'medida 90/90-18 verificada con el catálogo del fabricante' })]), fila, CG(), { k: 'llanta' }).estado).toBe('COMPATIBLE_CONFIRMADO');
  });
  it('«requiere adaptación» solo si una persona lo aprobó como tal; nunca se inventa', () => {
    expect(evaluarCompat(ix([K('k', { relacion: 'requiere_adaptacion', condicion: 'cambiar el tornillo' })]), fila, CG()).estado).toBe('COMPATIBLE_CONDICIONAL');
    expect(evaluarCompat(ix([K('k')]), fila, CG()).estado).toBe('COMPATIBLE_CONFIRMADO');
  });
  it('por id de producto cuando lo hay (no por código)', () => {
    const i = ix([K('k', { producto_id: '44444444-4444-4444-4444-444444444444' })]);
    expect(evaluarCompat(i, { id: '55555555-5555-5555-5555-555555555555', codigo: 'P1', tenant_id: A }, CG())).toBeNull();
    expect(evaluarCompat(i, { id: '44444444-4444-4444-4444-444444444444', codigo: 'OTRO', tenant_id: A }, CG()).estado).toBe('COMPATIBLE_CONFIRMADO');
  });
});

describe('3.1.1: el buscador nunca presenta como confirmada una compatibilidad condicionada', () => {
  const filaInv = { id: '66666666-6666-6666-6666-666666666666', tenant_id: A, codigo: 'P1', descripcion: 'PARRILLA CG150', existencia: 5, precio: 850, modelo_nombre: null, marca_nombre: null };
  const ctx = (conocimiento, moto) => ({ fuente: { nombre: 'prueba', buscar: async () => [filaInv] }, moto, cache: new Map(), contador: { n: 0 }, presupuesto: { porItem: 20, porTurno: 40, limite: 50 },
    ahora: '2026-12-24T12:00:00Z', marcasProducto: new Set(), conocimiento, empresa: A });
  const item = { k: 'parrilla', texto: 'parrilla', frase: 'la parrilla', cantidad: 1 };
  const moto = { modelo: 'CG150', marca: 'HONDA', modelo_filtro: 'CG150', texto: 'cg150', estado: 'registrada' };
  it('año desconocido + compatibilidad desde 2024 → no «disponible para tu moto»: pide el año', async () => {
    const r = await buscarItem(item, ctx(ix([K('k', { producto_id: filaInv.id, anio_desde: 2024 })]), moto));
    expect(r.resultado.compat).not.toBe('verificada');
    expect(r.resultado.compat_conocimiento).toBe('REQUIERE_ANIO');
    expect(r.estado).not.toBe('disponible');
    expect(r.resultado.dudas.join(' ')).toMatch(/año/);
    expect(r.conocimiento.some((x) => x.estado === 'REQUIERE_ANIO')).toBe(true);
  });
  it('moto 2025 → verificada', async () => {
    const r = await buscarItem(item, ctx(ix([K('k', { producto_id: filaInv.id, anio_desde: 2024 })]), { ...moto, anio: '2025' }));
    expect(r.resultado.compat).toBe('verificada');
  });
  it('moto 2022 → no verificada (posible alternativa, nunca «para tu moto»)', async () => {
    const r = await buscarItem(item, ctx(ix([K('k', { producto_id: filaInv.id, anio_desde: 2024 })]), { ...moto, anio: '2022' }));
    expect(r.resultado.compat).toBe('no_verificada');
    expect(r.estado).toBe('posible_alternativa');
  });
  it('conflicto → no verificada', async () => {
    const r = await buscarItem(item, ctx(ix([K('k1', { producto_id: filaInv.id }), K('k2', { producto_id: filaInv.id, relacion: 'no_compatible' })]), moto));
    expect(r.resultado.compat).toBe('no_verificada');
  });
});

describe('3.1.1: huella del conocimiento (caché del laboratorio)', () => {
  it('cambia con la versión y es «ninguno» sin índice', () => {
    expect(huellaConocimiento(null)).toBe('ninguno');
    const h1 = huellaConocimiento(ix([], [E('a', 'cerebro', 'cdi')])), h2 = huellaConocimiento(ix([], [E('a', 'cerebro', 'cdi', { version: 2 })]));
    expect(h1).not.toBe(h2);
    expect(h1).not.toMatch(/cerebro|cdi/);
  });
});

// 3.1.1 · S4/S6 con GPT-6 real: pieza por aclarar con dos opciones → la respuesta pregunta, no elige una.
import { supervisarTurno } from '../supabase/functions/_shared/luna2922/supervisor.mjs';
describe('3.1.1 supervisor: variante pendiente', () => {
  const linea = { item_id: 'i1', nombre: 'centro cloche', estado: 'requiere_aclaracion', precio: null, opciones: [{ codigo: '005972', precio: 56997 }, { codigo: '004022', precio: 243085 }] };
  const sup = (respuesta, lineas = [linea]) => supervisarTurno({ redaccion: { accion: 'responder', respuesta }, interpretacion: { intencion: 'cotizar' }, ficha: { conversacion: {}, fragmentos: [] },
    evidencias: [{ herramienta: 'motor_comercial', estado: 'ok', datos: { cotizacion: { lineas, subtotal_provisional: 0, subtotal_confirmado: 0 }, supervisor: { autorizada: true } } }], contexto: { textoCliente: 'centro de cloche de la striker' } });
  const m = (x) => JSON.stringify(x.bloqueos);
  it('bloquea ofrecer solo una opción sin preguntar', () => expect(m(sup('Para tu Stryker 125, el centro de cloche cuesta RD$569.97.'))).toMatch(/varias opciones/));
  it('deja pasar la pregunta con las dos', () => expect(m(sup('Encontré el centro cloche (RD$569.97) y el completo (RD$2,430.85). ¿Buscas solo el centro o el conjunto?'))).not.toMatch(/varias opciones/));
  it('otro tema sin precio de la pieza no exige pregunta (conv. 84)', () => expect(m(sup('¡Perfecto, te esperamos mañana! El switch todavía no está apartado.'))).not.toMatch(/varias opciones/));
  it('una línea ya resuelta no exige pregunta', () => expect(m(sup('El centro cloche cuesta RD$569.97.', [{ ...linea, estado: 'cotizable', precio: 56997, opciones: [] }]))).not.toMatch(/varias opciones/));
});
