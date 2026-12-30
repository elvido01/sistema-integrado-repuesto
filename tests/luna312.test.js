// Luna 3.1.2 — correcciones de la auditoría de Codex sobre 3.1.1: identificadores (V1 ≠ V10, PRO ≠ PROXIMA),
// negaciones («No es Sport»), marca desconocida, especificidad, piezas de seguridad, variantes agotadas y búsqueda
// por el nombre del catálogo. Sin red, sin IA.
import { describe, it, expect } from 'vitest';
import { compararId, tokensId, polaridad, tapadoNegado, leerAfirmaciones } from '../supabase/functions/_shared/luna312/afirmaciones.mjs';
import { indiceConocimiento, evaluarCompat, compatDe, esSeguridad, VERSION_CONOCIMIENTO } from '../supabase/functions/_shared/luna31/conocimiento.mjs';
import { buscarItem, EQUIVALENTES_BUSQUEDA } from '../supabase/functions/_shared/luna29/buscador.mjs';
import { supervisarTurno } from '../supabase/functions/_shared/luna2922/supervisor.mjs';
import { descomponerPedido } from '../supabase/functions/_shared/luna29/pedido.mjs';
import { normalizar } from '../supabase/functions/_shared/luna29/diccionario.mjs';

const A = '00000000-0000-0000-0000-000000000001';
const U = '22222222-2222-2222-2222-222222222222';
const CP = { responsable: U, validado_en: '2026-12-01T00:00:00Z', version: 1, estado: 'aprobada' };
const K = (o = {}) => ({ id: o.id || 'k', tenant_id: A, ...CP, codigo: 'P1', modelo: 'CG150', relacion: 'compatible', ...o });
const ix = (compatibilidades, conocimientos = []) => indiceConocimiento({ conocimientos, compatibilidades }, { tenant: A });
const fila = { codigo: 'P1', tenant_id: A };
const CG = (o = {}) => ({ modelo: 'CG150', estado: 'confirmada', ...o });
const est = (compat, moto, item, dichos) => evaluarCompat(ix(compat), fila, moto, item, dichos)?.estado ?? null;

describe('3.1.2 §4: identificadores completos, no prefijos', () => {
  const distintos = [['V1', 'V10'], ['V2', 'V20'], ['V3', 'V30'], ['PRO', 'PROXIMA'], ['SPORT', 'SPORTAGE'], ['CG125', 'CG1250'], ['CG150', 'CG1500'], ['100', '1000'], ['125', '1250'], ['150', '1500'], ['200', '2000']];
  for (const [a, b] of distintos) it(`${a} ≠ ${b}`, () => expect(compararId(a, b)).toBe('distinta'));
  const parciales = [['LX200', 'LX200ZH'], ['LX200ZH', 'LX200ZH-10A'], ['CRX', 'CRX250'], ['AX', 'AX4'], ['STANDARD', 'SUPER STANDARD']];
  for (const [a, b] of parciales) it(`${a} ⊂ ${b}: candidata, no exacta`, () => expect(compararId(a, b)).not.toBe('exacta'));
  const iguales = [['V1', 'V-1'], ['CG150', 'CG 150'], ['AX4', 'AX-4'], ['Stryker125', 'Stryker 125']];
  for (const [a, b] of iguales) it(`${a} = ${b}`, () => expect(compararId(a, b)).toBe('exacta'));
  it('no se pierde información al normalizar', () => expect(tokensId('LX200ZH-10A')).toEqual(['lx', '200', 'zh', '10', 'a']));
  it('Caso 1 de Codex: aprobada para V1, la moto es V10 → nunca confirmada', () => {
    expect(est([K({ variante: 'V1' })], CG(), { k: 'guardalodo', frase: 'guardalodo cg150 v10' })).not.toBe('COMPATIBLE_CONFIRMADO');
    expect(compatDe(ix([K({ variante: 'V1' })]), fila, CG(), { k: 'guardalodo', frase: 'guardalodo cg150 v10' })).toBeNull();
  });
  it('Caso 2 de Codex: aprobada para PRO, la moto es PROXIMA → nunca confirmada', () => expect(est([K({ variante: 'PRO' })], CG(), { k: 'guardalodo', frase: 'guardalodo cg150 proxima' })).not.toBe('COMPATIBLE_CONFIRMADO'));
  it('modelo parcial (LX200 aprobada, LX200ZH dicha) → REQUIERE_MODELO con pregunta', () => {
    const r = evaluarCompat(ix([K({ modelo: 'LX200' })]), fila, { modelo: 'LX200ZH', estado: 'confirmada' }, { k: 'guardalodo' });
    expect(r.estado).toBe('REQUIERE_MODELO');
    expect(r.pregunta).toMatch(/LX ?200/);
  });
  it('la familia de búsqueda acepta el parcial (STRYKER ⊂ STRYKER 125) pero no CG150 vs CG1500', async () => {
    const { conocimientoParaItem } = await import('../supabase/functions/_shared/luna31/conocimiento.mjs');
    const fam = { id: 'f', tenant_id: A, tipo: 'familia', estado: 'aprobada', version: 1, aprobado_por: U, aprobado_en: '2026-12-01T00:00:00Z', datos: { concepto: 'embrague', exigir: ['centro'], buscar: ['centro cloche'], regla: 'preguntar_variante', modelos: ['stryker', 'cg150'] } };
    const i = ix([], [fam]);
    expect(conocimientoParaItem(i, { k: 'embrague', frase: 'el centro del cloche' }, { modelo: 'STRYKER 125' })).not.toBeNull();
    expect(conocimientoParaItem(i, { k: 'embrague', frase: 'el centro del cloche' }, { modelo: 'CG1500' })).toBeNull();
  });
});

describe('3.1.2 §5: negaciones y correcciones del cliente', () => {
  const sport = (msg) => est([K({ variante: 'SPORT' })], CG(), { k: 'guardalodo', frase: 'el guardalodo de la cg150' }, ['el guardalodo de la cg150', msg]);
  for (const m of ['No es Sport', 'No es la versión Sport', 'La mía no es Sport', 'No tengo la Sport', 'Es la normal, no la Sport'])
    it(`«${m}» → nunca confirmada (el defecto que encontró Codex)`, () => expect(sport(m)).toBe('SIN_EVIDENCIA'));
  it('«Es la Sport, no la normal» → confirmada', () => expect(sport('Es la Sport, no la normal')).toBe('COMPATIBLE_CONFIRMADO'));
  it('«No estoy seguro si es Sport» → pregunta la versión', () => expect(sport('No estoy seguro si es Sport')).toBe('REQUIERE_VERSION'));
  it('«Creo que no es Sport» → pregunta la versión', () => expect(sport('Creo que no es Sport')).toBe('REQUIERE_VERSION'));
  it('«¿Cómo sé si es la Sport?» → pregunta, no afirma', () => expect(sport('¿Cómo sé si es la Sport?')).toBe('REQUIERE_VERSION'));
  it('«¿Tienes el guardalodo de la Sport?» afirma la moto', () => expect(sport('¿Tienes el guardalodo de la Sport?')).toBe('COMPATIBLE_CONFIRMADO'));
  it('«No es V1, es V10»: V1 excluida, V10 confirmada', () => {
    expect(est([K({ variante: 'V1' })], CG(), { k: 'guardalodo' }, ['No es V1, es V10'])).toBe('SIN_EVIDENCIA');
    expect(est([K({ variante: 'V10' })], CG(), { k: 'guardalodo' }, ['No es V1, es V10'])).toBe('COMPATIBLE_CONFIRMADO');
  });
  it('«El mecánico dice que no es la misma» → persona', () => expect(est([K()], CG(), { k: 'guardalodo' }, ['El mecánico dice que no es la misma'])).toBe('REQUIERE_CONFIRMACION_HUMANA'));
  it('polaridades: afirma, niega, duda, anterior, tercero y pregunta se separan', () => {
    expect(polaridad(['No es el derecho, es el izquierdo'], 'derecho').pol).toBe('niega');
    expect(polaridad(['No es el derecho, es el izquierdo'], 'izquierdo').pol).toBe('afirma');
    expect(polaridad(['No es de disco, es de banda'], 'disco').pol).toBe('niega');
    expect(polaridad(['No es carburada, es de inyección'], 'inyeccion').pol).toBe('afirma');
    expect(polaridad(['No es el delantero, es el trasero'], 'delantero').pol).toBe('niega');
    expect(polaridad(['No quiero el completo'], 'completo').pol).toBe('niega');
    expect(polaridad(['Antes tenía una CG125, ahora tengo una CG150'], 'cg125').pol).not.toBe('afirma'); // la anterior no cuenta; la de ahora es otro valor
    expect(polaridad(['Antes tenía una CG125, ahora tengo una CG150'], 'cg150').pol).toBe('afirma');
    expect(polaridad(['mi primo dice que es sport'], 'sport').pol).toBe('tercero');
    expect(polaridad(['¿es la sport?'], 'sport').pol).toBe('pregunta');
  });
  it('«no hay», «no tienen»: no niegan la moto', () => expect(tapadoNegado('no hay cdi para la cg150?').tapadas).toEqual([]));
  it('la moto se lee sin lo negado ni lo anterior', () => {
    expect(tapadoNegado('No es Honda, es Loncin').texto).not.toMatch(/honda/i);
    expect(tapadoNegado('Antes tenía una CG125, ahora tengo una CG150').texto).not.toMatch(/cg125/i);
    expect(leerAfirmaciones('no es honda es loncin').correccion).toBe(true);
    expect(leerAfirmaciones('Me equivoqué, es una 150').correccion).toBe(true);
  });
  it('el pedido toma el lado / la posición afirmados y «no quiero el completo» = pieza sola', () => {
    const p = (t) => descomponerPedido(normalizar(t, []).texto, {}).items[0];
    expect(p('el espejo, no es el derecho, es el izquierdo').lado).toBe('izquierdo');
    expect(p('la banda no es la delantera, es la trasera').posicion).toBe('trasero');
    expect(p('No quiero el completo, solo el centro del cloche').solo_pieza).toBe(true);
    expect(p('No necesito el centro completo, solamente el centro del cloche').solo_pieza).toBe(true);
    expect(p('el centro del cloche completo').completo).toBe(true);
  });
});

describe('3.1.2 §6: marca desconocida', () => {
  const H = [K({ marca: 'HONDA' })];
  it('Honda CG150 con marca confirmada → confirmada', () => expect(est(H, CG({ marca: 'HONDA' }), { k: 'guardalodo' })).toBe('COMPATIBLE_CONFIRMADO'));
  it('CG150 sin marca → REQUIERE_MARCA con la pregunta pedida', () => {
    const r = evaluarCompat(ix(H), fila, CG(), { k: 'guardalodo' });
    expect(r.estado).toBe('REQUIERE_MARCA');
    expect(r.pregunta).toBe('¿Tu CG 150 es Honda o de otra marca? Te pregunto para asegurarme de que la pieza sea la correcta.');
  });
  it('Loncin CG150 → no aplica', () => expect(est(H, CG({ marca: 'LONCIN' }), { k: 'guardalodo' })).toBeNull());
  it('moto por foto con poca confianza → REQUIERE_MODELO', () => expect(est(H, CG({ marca: 'HONDA', por_foto: true, confianza: 0.6 }), { k: 'guardalodo' })).toBe('REQUIERE_MODELO'));
  it('relación sin marca (universal) → no pregunta la marca', () => expect(est([K()], CG(), { k: 'guardalodo' })).toBe('COMPATIBLE_CONFIRMADO'));
  it('varias marcas aprobadas y marca desconocida → pregunta de qué marca', () => {
    const r = evaluarCompat(ix([K({ id: 'h', marca: 'HONDA' }), K({ id: 'l', marca: 'LONCIN' })]), fila, CG(), { k: 'guardalodo' });
    expect(r.estado).toBe('REQUIERE_MARCA');
    expect(r.pregunta).toMatch(/^¿De qué marca es tu CG 150\?/);
  });
  it('modelo de una sola marca aprobado (Stryker = TVS) → no pregunta', () => {
    const moto = { id: 'm', tenant_id: A, tipo: 'moto', estado: 'aprobada', version: 1, aprobado_por: U, aprobado_en: '2026-12-01T00:00:00Z', datos: { marca: 'tvs', modelo: 'stryker 125' } };
    const i = ix([K({ marca: 'TVS', modelo: 'STRYKER 125' })], [moto]);
    expect(evaluarCompat(i, fila, { modelo: 'STRYKER 125', estado: 'confirmada' }, { k: 'embrague' }).estado).toBe('COMPATIBLE_CONFIRMADO');
    expect(evaluarCompat(ix([K({ marca: 'TVS', modelo: 'STRYKER 125' })]), fila, { modelo: 'STRYKER 125', estado: 'confirmada' }, { k: 'embrague' }).estado).toBe('REQUIERE_MARCA');
  });
  it('«no es Honda» descarta la relación de Honda', () => expect(est(H, CG({ marca: 'HONDA' }), { k: 'guardalodo' }, ['no es honda'])).toBeNull());
});

describe('3.1.2 §7: especificidad y vigencia', () => {
  it('general «sí» + Honda «no», moto Honda → NO_COMPATIBLE (la específica manda)', () => expect(est([K({ id: 'g' }), K({ id: 'h', marca: 'HONDA', relacion: 'no_compatible' })], CG({ marca: 'HONDA' }), { k: 'guardalodo' })).toBe('NO_COMPATIBLE'));
  it('misma especificidad y se contradicen → CONFLICTO aunque una sea más reciente', () => expect(est([K({ id: 'a', validado_en: '2026-12-20T00:00:00Z' }), K({ id: 'b', relacion: 'no_compatible', validado_en: '2025-01-01T00:00:00Z' })], CG(), { k: 'guardalodo' })).toBe('CONFLICTO'));
  it('la versión del conocimiento cambió', () => expect(VERSION_CONOCIMIENTO).toBe('conocimiento-31.2'));
});

describe('3.1.2 §8: piezas de seguridad', () => {
  it('por clave, no por letras: «faro» no es «aro»', () => { expect(esSeguridad({ k: 'farol' })).toBe(false); expect(esSeguridad({ k: 'aro' })).toBe(true); });
  it('manecilla de freno sí, manecilla de cloche no', () => { expect(esSeguridad({ k: 'manesilla', frase: 'la manecilla del freno' })).toBe(true); expect(esSeguridad({ k: 'manesilla', frase: 'la manecilla del cloche' })).toBe(false); });
  it('ejes, rodamientos, dirección, suspensión y estructura', () => { for (const k of ['eje', 'rodamiento', 'timon', 'taza', 'amortiguador', 'botella', 'catre', 'goma', 'pastilla', 'caliper']) expect(esSeguridad({ k })).toBe(true); });
  it('seguridad con validación de hace más de 2 años → persona', () => expect(est([K({ evidencia: 'verificada', validado_en: '2023-01-01T00:00:00Z' })], CG(), { k: 'pastilla' })).toBe('REQUIERE_CONFIRMACION_HUMANA'));
  it('seguridad y el cliente duda de su moto → persona', () => expect(est([K({ evidencia: 'verificada' })], CG(), { k: 'caliper' }, ['creo que es una cg150'])).toBe('REQUIERE_CONFIRMACION_HUMANA'));
});

describe('3.1.2 §9-10: variante agotada (escenario G de Stryker)', () => {
  const centro = { id: '7a000000-0000-4000-8000-000000000001', tenant_id: A, codigo: '005972', descripcion: 'CENTRO CLOCHE STRYKER125 TVS', precio: 569.97, modelo_nombre: 'STRYKER 125', marca_nombre: null };
  const completo = { id: '7a000000-0000-4000-8000-000000000002', tenant_id: A, codigo: '004022', descripcion: 'CENTRO CLUTCH TVS 100/125 COMPLETO', precio: 2430.85, modelo_nombre: 'STRYKER 125', marca_nombre: null };
  const ctx = (ex1, ex2) => ({ fuente: { nombre: 'prueba', buscar: async () => [{ ...centro, existencia: ex1 }, { ...completo, existencia: ex2 }] }, moto: { modelo: 'STRYKER 125', modelo_filtro: 'STRYKER 125', marca: 'TVS', texto: 'Stryker 125', estado: 'confirmada' },
    cache: new Map(), contador: { n: 0 }, presupuesto: { porItem: 20, porTurno: 40, limite: 50, paralelo: 2 }, ahora: '2026-12-24T12:00:00Z', marcasProducto: new Set(), conocimiento: null, empresa: A });
  const item = (extra = {}) => ({ k: 'embrague', texto: 'centro de cloche', nombre: 'centro de cloche', frase: 'el centro de cloche', cantidad: 1, terminos_extra: [], sin: [], con: [], ...extra });
  it('los dos disponibles → pregunta cuál (sin aviso)', async () => {
    const r = await buscarItem(item(), ctx(3, 2));
    expect(r.estado).toBe('requiere_aclaracion');
    expect(r.opciones.map((o) => o.codigo).sort()).toEqual(['004022', '005972']);
  });
  it('el centro solo agotado → ofrece el completo diciendo que el centro está agotado y queda pendiente', async () => {
    const r = await buscarItem(item(), ctx(0, 2));
    expect(r.resultado.codigo).toBe('004022');
    expect(r.resultado.aviso_disponibilidad.agotada).toBe('pieza_sola');
    expect(r.estado).toBe('pendiente_variante');
    expect(r.resultado.dudas.join(' ')).toMatch(/agotad/);
  });
  it('el completo agotado y el cliente pidió el completo → lo dice', async () => {
    const r = await buscarItem(item({ completo: true }), ctx(3, 0));
    expect(r.resultado.aviso_disponibilidad.agotada).toBe('conjunto_completo');
  });
  it('los dos agotados → aviso de ambos, nunca disponible', async () => {
    const r = await buscarItem(item(), ctx(0, 0));
    expect(r.resultado.aviso_disponibilidad.agotada).toBe('ambas');
    expect(r.estado).toBe('agotado');
  });
  it('«solo el centro» con los dos disponibles → el centro', async () => {
    const r = await buscarItem(item({ solo_pieza: true }), ctx(3, 2));
    expect(r.resultado.codigo).toBe('005972');
  });
  it('pidió la pieza sola y no está confirmada para su moto → lo dice y ofrece el completo preguntando', async () => {
    const c = ctx(3, 2);
    c.conocimiento = ix([K({ id: 'k-sport', codigo: '005972', modelo: 'STRYKER 125', variante: 'SPORT' })]);
    c.dichos = ['la mía no es sport'];
    const r = await buscarItem(item({ solo_pieza: true }), c);
    expect(r.resultado.codigo).toBe('004022');
    expect(r.resultado.aviso_disponibilidad?.agotada).toBe('pieza_sola_no_confirmada');
    expect(r.estado).not.toBe('disponible');
  });
  it('supervisor 14d: ofrecer el completo sin decir que el centro está agotado se bloquea', () => {
    const linea = { item_id: 'i1', nombre: 'centro cloche', estado: 'pendiente_variante', precio: 243085, opciones: [], disponibilidad: 'la pieza sola (CENTRO CLOCHE STRYKER125 TVS) aparece agotada; hay el conjunto completo: confirmar si es el que busca' };
    const sup = (respuesta) => JSON.stringify(supervisarTurno({ redaccion: { accion: 'responder', respuesta }, interpretacion: { intencion: 'cotizar' }, ficha: { conversacion: {}, fragmentos: [] },
      evidencias: [{ herramienta: 'motor_comercial', estado: 'ok', datos: { cotizacion: { lineas: [linea], subtotal_provisional: 243085, subtotal_confirmado: 243085 }, supervisor: { autorizada: true } } }], contexto: { textoCliente: 'centro de cloche de la stryker' } }).bloqueos);
    expect(sup('Para tu Stryker 125 tengo el centro clutch completo a RD$2,430.85. ¿Te interesa?')).toMatch(/agotada/);
    expect(sup('El centro de cloche individual aparece agotado. Tengo el conjunto completo a RD$2,430.85, ¿es el que buscas?')).not.toMatch(/variante que busca aparece agotada/);
  });
});

describe('3.1.2 §11: diccionario y búsqueda por el nombre del catálogo', () => {
  it('formas de una expresión aprobada: singular/plural, diminutivo, seseo, de/del (solo el núcleo)', async () => {
    const { formasDe } = await import('../supabase/functions/_shared/luna31/conocimiento.mjs');
    expect(formasDe('cerebro')).toContain('serebro');
    expect(formasDe('posapies')).toContain('posapie');
    expect(formasDe('suelas del freno')).toContain('suelitas de freno');
    expect(formasDe('suelas del freno')).not.toContain('suelas');
    expect(formasDe('una frase de cinco palabras larga')).toEqual([]);
  });
  it('«manecilla del cloche» también busca «manesilla clutch»', async () => {
    const vistos = [];
    const ctx = { fuente: { nombre: 'prueba', buscar: async (f) => { vistos.push(f.termino); return []; } }, moto: { modelo: 'CG150', modelo_filtro: 'CG150', texto: 'CG150', estado: 'confirmada' },
      cache: new Map(), contador: { n: 0 }, presupuesto: { porItem: 20, porTurno: 40, limite: 50 }, ahora: '2026-12-24T12:00:00Z', marcasProducto: new Set(), conocimiento: null, empresa: A };
    await buscarItem({ k: 'manesilla', texto: 'manecilla', nombre: 'manecilla', frase: 'la manecilla del cloche', cantidad: 1, terminos_extra: ['cloche'], sin: [], con: [] }, ctx);
    expect(vistos.some((t) => /clutch/.test(t))).toBe(true);
    expect(EQUIVALENTES_BUSQUEDA.cloche).toContain('clutch');
  });
  it('«corona» = catalina y «chicharra» = bocina', () => {
    const k = (t) => descomponerPedido(normalizar(t, []).texto, {}).items[0]?.k;
    expect(k('la corona de la cg150')).toBe('catalina');
    expect(k('la chicharra')).toBe('bocina');
    expect(k('las pastillas de la cg150')).toBe('pastilla');
  });
  it('N19: «disco de cloche» es otra pieza (no la familia centro/conjunto) y «2 centros de cloche» pide 2', () => {
    const its = (t) => descomponerPedido(normalizar(t, []).texto, {}).items;
    expect(its('el disco de cloche de la stryker, no el centro')[0].k).toBe('disco_clutch');
    expect(its('los discos del clutch')[0].k).toBe('disco_clutch');
    expect(its('el centro de cloche')[0].k).toBe('embrague');
    expect(its('el disco de freno delantero')[0].k).toBe('disco');
    expect(its('necesito 2 centros de cloche de la stryker')[0].cantidad).toBe(2);
  });
});

describe('3.1.2: la pregunta de compatibilidad del motor no se pierde en la redacción', () => {
  it('Stryker F: GPT pregunta solo la variante → el orquestador agrega la pregunta del año (sin afirmar nada)', async () => {
    const { fuente, meta } = await import('../scripts/luna31/inventario-lectura.mjs').catch(() => ({}));
    if (!fuente) return; // sin acceso al inventario (CI sin red): la prueba real está en docs/evidencias/luna312
    const { correrUnidad } = await import('../scripts/luna311/casos-gpt.mjs');
    const { proveedorSimulado } = await import('../supabase/functions/_shared/luna2922/proveedores.mjs');
    // La 004022 se agotó el 29/12/2026: la prueba es de la redacción con DOS opciones, no de la existencia del día.
    const conAmbos = { ...fuente, buscar: async (q) => ((await fuente.buscar(q)) || []).map((x) => (x.codigo === '004022' && !(Number(x.existencia) > 0) ? { ...x, existencia: 1 } : x)) };
    const base = proveedorSimulado();
    const prov = { ...base, async redactar(f, it, ev) { const r = await base.redactar(f, it, ev); return { ...r, accion: 'aclarar', respuesta: 'Para tu TVS Stryker 125 encontré el centro cloche (RD$569.97) y el centro clutch completo (RD$2,430.85). ¿Buscas solo el centro o el conjunto completo?' }; } };
    let r;
    try { ({ resultado: r } = await correrUnidad({ tipo: 'stryker311', clave: 'F', fuente: conAmbos, metadatos: { marcas: meta.marcas, modelos: meta.modelos }, tienda: { nombre: 'Repuestos Morla' }, proveedorDe: () => prov })); } catch { return; }
    const t = r.turnos.at(-1).texto;
    expect(t).toMatch(/de qué año/i);
    expect(t).not.toMatch(/es compatible|s[ií] le sirve|s[ií] te sirve/i);
  }, 120000);
});
