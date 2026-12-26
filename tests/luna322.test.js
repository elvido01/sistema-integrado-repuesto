// Luna 3.2.2 — buscar antes de derivar, mecanismo de cambios, intervención única, aprendizaje y MR-84/MR-48. Sin red.
// Inventario FALSO en memoria con descripciones del tipo de las de Morla (precios y existencias inventados: el código no fija ninguno).
import { describe, it, expect } from 'vitest';
import { atenderTurno, analizarMensaje, exploracionPorMarca } from '../supabase/functions/_shared/luna29/motor.mjs';
import { prepararMetadatos, completarMoto } from '../supabase/functions/_shared/luna29/moto.mjs';
import { piezasNombradas } from '../supabase/functions/_shared/luna29/intencion.mjs';
import { conceptoDeDescripcion } from '../supabase/functions/_shared/luna29/diccionario.mjs';
import { asuntoDe } from '../supabase/functions/_shared/luna2922/intervenciones.mjs';
import { aprendizajeDe, motivoSinBusqueda } from '../supabase/functions/_shared/luna2924/produccion.mjs';
import { clasificarContexto } from '../supabase/functions/_shared/luna2925/contexto.mjs';
import { plano } from '../supabase/functions/_shared/luna29/texto.mjs';

const E = 'empresa-prueba-322';
const fila = (codigo, descripcion, existencia, precio, marca = 'TVS', modelo = 'STRYKER 125') => ({ id: 'id-' + codigo, tenant_id: E, codigo, descripcion, existencia, precio, marca_nombre: marca, modelo_nombre: modelo,
  presentaciones: [{ tipo: 'UND - Unidad', precio1: precio, cantidad: 1 }] });
const FILAS = [
  fila('S-1', 'SELECTOR TVS 125/100 ORIGINAL', 1, 1000),
  fila('M-A', 'MUELA GANCHO FRESA (A) STRYKER/SPORT100 TVS', 3, 400),
  fila('M-B', 'MUELA GANCHO FRESA (B) SPORT100/STRYKER125 TVS', 3, 400),
  fila('H-T', 'HORQUILLA DEL TIMON TVS', 3, 900),
  fila('E-0', 'ESTRELLA SELECTOR CAMBIO CG125 LONCIN', 0, 100, 'LONCIN', 'CG125'),
  fila('B-1', 'BRAZO SELECTOR CAMBIO CG125 FRESA', 5, 60, 'GENERICO', 'CG125'),
];
let consultas = 0;
const fuente = { buscar: async ({ termino, marca }) => { consultas++; const ws = plano(termino || '').split(' ').filter(Boolean);
  return FILAS.filter((f) => ws.every((w) => (' ' + plano(f.descripcion) + ' ').includes(' ' + w)) && (!marca || plano(f.marca_nombre) === plano(marca))).map((f) => ({ ...f, total_count: 1 })); } };
const metadatos = { marcas: ['TVS', 'LONCIN', 'GENERICO'], modelos: ['STRYKER', 'STRYKER 125', 'SPORT 100', 'SPORT100', 'CG125', 'MUELA'] };
async function conversar(mensajes) {
  let estado = null, r = null; const turnos = [];
  for (const [i, m] of mensajes.entries()) { r = await atenderTurno({ mensaje: m, estado, fuente, metadatos, empresa: E, ahora: 1e12 + i * 300000 }); estado = r.estado; turnos.push(r); }
  return { r, estado, turnos };
}
const meta = prepararMetadatos(metadatos);
meta.palabras = new Set([...meta.modelos, ...meta.marcas].flatMap((m) => plano(m.nombre).split(' ')));

describe('3.2.2 — mecanismo de cambios en el diccionario (piezas distintas, no sinónimos)', () => {
  it('«la muera del selector de lo cambio» es UNA pieza: la muela (no muela + selector, ni la moto «MUELA»)', () => {
    const a = analizarMensaje('La muera del selector de lo cambio', { meta, contexto: {} });
    expect(a.pedido.items.map((x) => x.k)).toEqual(['muela_cambio']);
    expect(a.moto).toBeNull();
    expect(piezasNombradas('la muela del selector')).toEqual(['muela_cambio']);
  });
  it('horquilla de cambios ≠ horquilla del timón ≠ estrella ≠ brazo ≠ selector', () => {
    expect(piezasNombradas('la orquilla de los cambios')).toEqual(['horquilla_cambio']);
    expect(piezasNombradas('la horquilla del timon')).toEqual(['horquilla_timon']);
    expect(piezasNombradas('la estrella del selector')).toEqual(['estrella_selectora']);
    expect(piezasNombradas('el brazo selector de cambio')).toEqual(['brazo_selector']);
    expect(piezasNombradas('el selector de cambio')).toEqual(['selector_cambio']);
    expect(conceptoDeDescripcion('HORQUILLA DEL TIMON TVS').k).toBe('horquilla_timon');
    expect(conceptoDeDescripcion('MUELA GANCHO FRESA (B) SPORT100/STRYKER125 TVS').k).toBe('muela_cambio');
    expect(piezasNombradas('bombillo muela led')).toEqual(['bombillo']);
  });
  it('«teves» es TVS (solo la marca)', () => {
    const a = analizarMensaje('la muera de lo cambio de una teves 125', { meta, contexto: {} });
    expect(a.moto?.marca).toBe('TVS'); expect(a.moto?.cc).toBe('125'); expect(a.moto?.modelo || null).toBeNull();
  });
});

describe('3.2.2 — buscar antes de preguntar o derivar (caso real 98d93)', () => {
  it('solo la marca: consulta el inventario de la marca y pregunta el modelo con los candidatos reales', async () => {
    consultas = 0;
    const { r } = await conversar(['Necesito una pieza de un motor tvs', 'La muera del selector de lo cambio']);
    expect(consultas).toBeGreaterThan(0);
    expect(r.decision).toBe('aclarar');
    expect(r.exploracion.candidatos.sort()).toEqual(['M-A', 'M-B', 'S-1']);
    expect(r.texto).toMatch(/Stryker/); expect(r.texto).toMatch(/\?/);
    expect(r.texto).not.toMatch(/TIMON|timon/i);
    // Opciones por aclarar: precio de la fila, sin elegir ni sumar.
    const l = r.cotizacion.lineas[0];
    expect(l.estado).toBe('requiere_aclaracion'); expect(l.en_provisional).toBe(false); expect(r.cotizacion.subtotal_provisional).toBe(0);
  });
  it('«125» conserva marca + cc + pieza y NO convierte la moto en Stryker', async () => {
    const { estado } = await conversar(['Necesito una muela del selector para TVS', '125']);
    expect(estado.moto.marca).toBe('TVS'); expect(String(estado.moto.cc)).toBe('125'); expect(estado.moto.modelo || null).toBeNull();
    expect(estado.items.filter((x) => x.estado !== 'eliminado').map((x) => x.k)).toEqual(['muela_cambio']);
  });
  it('el modelo que apareció en los candidatos completa la misma moto y cotiza', async () => {
    const { r, estado } = await conversar(['Necesito una muela del selector para TVS', 'es una stryker 125']);
    expect(estado.moto.modelo).toMatch(/STRYKER/); expect(estado.moto.marca).toBe('TVS');
    expect((r.cotizacion?.lineas || []).length).toBeGreaterThan(0);
  });
  it('horquilla de cambios para TVS: dice que buscó, que no aparece, y excluye la del timón', async () => {
    const { r } = await conversar(['Tienen la orquilla de los cambios para TVS?']);
    expect(r.exploracion.resultado).toBe('no_registrado');
    expect(r.exploracion.descartados.map((d) => d.codigo)).toContain('H-T');
    expect(r.texto).toMatch(/Busqué/); expect(r.texto).not.toMatch(/RD\$/);
  });
  it('«la muela tipo B» prioriza la (B)', async () => {
    const { r } = await conversar(['Necesito la muela tipo B para mi Stryker 125']);
    const l = r.cotizacion.lineas[0];
    expect(l.codigo).toBe('M-B');
  });
  it('agotado: lo dice (existe en el catálogo, no se ofrece como disponible)', async () => {
    const { r } = await conversar(['¿Tienen la estrella del selector de cambio para CG125?']);
    expect(r.cotizacion.lineas[0].estado).toBe('agotado');
    expect(r.texto).toMatch(/agotad/);
  });
  it('exploracionPorMarca no ofrece existencia cero ni precio cero', () => {
    const ex = exploracionPorMarca({ lineas: [{ item_id: 'p1', k: 'muela_cambio', nombre: 'Muela', opciones: [{ codigo: 'A', descripcion: 'MUELA STRYKER', existencia: 0, precio: 100 }, { codigo: 'B', descripcion: 'MUELA STRYKER', existencia: 2, precio: 0 }, { codigo: 'C', descripcion: 'MUELA STRYKER', existencia: 2, precio: 100 }] }] }, { marca: 'TVS' });
    expect(ex.candidatos.map((x) => x.codigo)).toEqual(['C']);
  });
});

describe('3.2.2 — MR-84: la pieza ya elegida se conserva', () => {
  it('«¿me guardas el switch?» señala el switch de encendido pedido (no abre otro switch)', async () => {
    const FILAS2 = [fila('SW-E', 'SWITCH DE ENCENDIDO PRUSS 200', 2, 500, 'LONCIN', 'PRUSS 200'), fila('SW-L', 'SWITCH DE LUZ PRUSS 200', 2, 300, 'LONCIN', 'PRUSS 200')];
    const f2 = { buscar: async ({ termino }) => { const ws = plano(termino || '').split(' ').filter(Boolean); return FILAS2.filter((f) => ws.every((w) => plano(f.descripcion).includes(w))); } };
    let estado = null;
    for (const [i, m] of ['Tienes el swiche de encendido de la pruss 200?', 'Me guardas el switch?', 'Paso mañana a buscarlo'].entries()) {
      const r = await atenderTurno({ mensaje: m, estado, fuente: f2, metadatos: { marcas: ['LONCIN'], modelos: ['PRUSS 200'] }, empresa: E, ahora: 1e12 + i * 300000 });
      estado = r.estado;
      if (i > 0) expect(r.texto || '').not.toMatch(/varias opciones/);
    }
    expect(estado.items.filter((x) => x.estado !== 'eliminado')).toHaveLength(1);
  });
});

describe('3.2.2 — una solicitud, una intervención', () => {
  it('la foto y el audio de la pieza son el mismo asunto que el producto', () => {
    expect(asuntoDe({ intencion: 'foto', texto: '' }).asunto).toBe('producto');
    expect(asuntoDe({ intencion: 'audio', texto: '' }).asunto).toBe('producto');
    expect(asuntoDe({ intencion: 'producto', texto: 'la muela' }).asunto).toBe('producto');
  });
});

describe('3.2.2 — aprendizaje supervisado', () => {
  const moto = { texto: 'TVS', marca: 'TVS', cc: '125', estado: 'solo_marca' };
  const lineas = [{ item_id: 'p1', k: 'muela_cambio', nombre: 'Muela del selector', estado: 'requiere_aclaracion', opciones: [{ codigo: 'M-A', descripcion: 'MUELA A' }, { codigo: 'M-B', descripcion: 'MUELA B' }, { codigo: 'S-1', descripcion: 'SELECTOR' }] }];
  const foto = (id) => ({ mensaje_id: id, estado: 'analizada', interpretacion: { clase: 'repuesto', es_pieza: true, pieza: 'la horquilla de cambios', familia: 'horquilla selectora', certeza: 'media' } });
  it('varios candidatos + foto que sugiere otra pieza → propuesta con pregunta anonimizada, candidatos y motivo', () => {
    const a = aprendizajeDe({ accion: 'aclarar', estado: { motor: { moto } }, cotizacion: { lineas }, busquedas: [] }, [foto('m1')], { messageId: 'm2' });
    const v = a.find((x) => x.tipo === 'varios_candidatos');
    expect(v.detalle.candidatos.map((x) => x.codigo)).toEqual(['M-A', 'M-B', 'S-1']);
    expect(v.detalle.motivo_duda).toMatch(/texto y la foto/);
    expect(v.detalle.pregunta).toMatch(/muela del selector para TVS 125.*horquilla de cambios.*M-A, M-B, S-1/);
    expect(v.detalle.pregunta).not.toMatch(/RD\$|\d+ en existencia/);
    // La foto de un mensaje ANTERIOR no se vuelve a anotar en este turno (98d93: 3 filas de la misma foto).
    expect(a.filter((x) => x.tipo === 'foto_no_reconocida')).toHaveLength(0);
    expect(aprendizajeDe({ accion: 'derivar', estado: { motor: { moto } } }, [foto('m1')], { messageId: 'm1' }).filter((x) => x.tipo === 'foto_no_reconocida')).toHaveLength(1);
  });
  it('pieza que el motor no reconoce → propuesta «producto_no_encontrado» sin datos personales', () => {
    const r = { accion: 'derivar', intencion_luna: 'producto', estado: { motor: { moto, items: [], ultimo_cliente: { texto: 'la chupeta del cambio llamame al 809-555-1234' } } } };
    const a = aprendizajeDe(r, [], { messageId: 'm1' });
    const p = a.find((x) => x.tipo === 'producto_no_encontrado');
    expect(p.detalle.pieza).not.toMatch(/809/);
    expect(p.detalle.pregunta).toMatch(/¿Cómo se llama en el inventario/);
  });
  it('una conversación personal no deja propuesta', () => {
    expect(aprendizajeDe({ accion: 'omitir', intencion_luna: 'personal', estado: { motor: { items: [] } } }, [], {})).toHaveLength(0);
  });
});

describe('3.2.2 — registro: búsqueda o motivo', () => {
  it('sin búsqueda siempre hay un motivo', () => {
    expect(motivoSinBusqueda({ intencion_luna: 'saludo' })).toMatch(/no corresponde/);
    expect(motivoSinBusqueda({ intencion_luna: 'producto', estado: { motor: { items: [] } } })).toMatch(/pieza no identificada/);
    expect(motivoSinBusqueda({ accion: 'omitir' })).toMatch(/omitir/);
  });
});

describe('3.2.2 — MR-48: privacidad antes del motor', () => {
  it('recado personal y charla: silencio comercial', () => {
    for (const texto of ['Dile al dueño que me llame cuando pueda, es personal', 'Jajaja el video de ayer']) {
      const c = clasificarContexto({ texto, historial: [] });
      expect(['silencio', 'derivar_privado', 'persona']).toContain(c.decision);
    }
  });
});

describe('3.2.2 — completarMoto', () => {
  it('solo marca + modelo de esa marca = la misma moto; de otra marca no se mezcla', () => {
    const tvs = { marca: 'TVS', modelo: null, cc: null, estado: 'solo_marca', evidencias: [], modelos_vistos: ['stryker'] };
    expect(completarMoto(tvs, { marca: null, modelo: 'STRYKER 125', cc: '125', estado: 'confirmada', evidencias: [] }).marca).toBe('TVS');
    expect(completarMoto(tvs, { marca: null, modelo: 'CG150', cc: '150', estado: 'confirmada', evidencias: [] }).marca).toBeNull();
  });
});
