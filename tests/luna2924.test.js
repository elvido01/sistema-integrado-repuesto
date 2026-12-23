// Luna 2.9.2.4 — regresión permanente del motor en producción (sin red, sin base, sin IA).
// Caso real TVS Stryker 125 (centro de cloche): encontrar el centro suelto Y el conjunto completo y
// preguntar cuál busca, sin volver a pedir la moto ni la pieza. Los códigos aquí son FICTICIOS: el
// motor no puede tener códigos de producto escritos a mano.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { atenderTurno } from '../supabase/functions/_shared/luna29/motor.mjs';
import { clasificarIntencion } from '../supabase/functions/_shared/luna29/intencion.mjs';
import { crearCatalogo, EMPRESA_A, EMPRESA_B } from '../supabase/functions/_shared/luna29/catalogoFicticio.mjs';
import { fuenteFicticia, metadatosFicticios } from '../supabase/functions/_shared/luna29/inventarioFicticio.mjs';
import { supervisarTurno } from '../supabase/functions/_shared/luna2922/supervisor.mjs';
import { historialDe, estadoTienda, personaObligatoria, costoUsage, abrirFoto, aprendizajeDe, SIEMPRE_PERSONA } from '../supabase/functions/_shared/luna2924/produccion.mjs';

let llamadasRed = 0;
beforeAll(() => { vi.stubGlobal('fetch', () => { llamadasRed++; throw new Error('red bloqueada en la prueba'); }); });
afterAll(() => { vi.unstubAllGlobals(); expect(llamadasRed).toBe(0); });

// Catálogo ficticio + las dos variantes de la Stryker (como en Morla: el completo dice «COMPLETO»).
const datos = crearCatalogo();
const modeloId = (n) => datos.modelos.find((m) => m.tenant_id === EMPRESA_A && m.nombre === n).id;
const marcaId = (n) => datos.marcas.find((m) => m.tenant_id === EMPRESA_A && m.nombre === n).id;
const agregar = (codigo, descripcion, precio, existencia) => {
  const id = 'cc0000ff-0000-4000-8000-' + String(datos.productos.length).padStart(12, '0');
  datos.productos.push({ id, tenant_id: EMPRESA_A, codigo, referencia: null, codigos_anteriores: null, descripcion, ubicacion: null, costo: precio * 0.6, precio, itbis_pct: 0.18,
    naturaleza: 'producto', medida: null, marca_id: marcaId('TVS'), tipo_id: 't1', min_stock: 0, imagen_url: null, modelos_ids: [modeloId('STRYKER 125')], modelo_id: null, activo: true });
  datos.movimientos.push({ tenant_id: EMPRESA_A, producto_id: id, cantidad: existencia });
  datos.presentaciones.push({ id: id.replace('cc', 'dd'), producto_id: id, tipo: 'UND - Unidad', cantidad: 1, costo: 0, precio1: precio, precio2: null, precio3: null, afecta_ft: true });
};
agregar('FICT-CC1', 'CENTRO CLOCHE STRYKER125 TVS', 569.97, 2);
agregar('FICT-CC2', 'CENTRO CLUTCH TVS 100/125 COMPLETO', 2430.85, 1);
const metadatos = metadatosFicticios(datos, EMPRESA_A);
const AHORA = Date.parse('2026-12-21T15:00:00Z');
async function conversar(mensajes, tenant = EMPRESA_A) {
  let estado = null, r = null;
  for (const [i, m] of mensajes.entries()) {
    r = await atenderTurno({ mensaje: m, estado, fuente: fuenteFicticia(datos, tenant), metadatos: metadatosFicticios(datos, tenant), empresa: tenant, ahora: AHORA + i * 60000, opciones: { sinCentavos: false } });
    estado = r.estado;
  }
  return r;
}
const STRYKER = ['Hola buenas tardes', 'Me gustaría saber si tienen a su disposición el centro de cloche del TVS strykers 125'];

describe('TVS Stryker 125 — centro suelto y conjunto completo', () => {
  it('encuentra las dos opciones y pregunta cuál busca', async () => {
    const r = await conversar(STRYKER);
    expect(r.texto).toMatch(/569\.97/);
    expect(r.texto).toMatch(/2,430\.85/);
    expect(r.texto).toMatch(/¿Buscas solamente el centro o el conjunto completo\?/);
    expect(r.estado.moto?.modelo || '').toMatch(/STRYKER/i);
  });
  it('no vuelve a preguntar la moto ni la pieza, ni pide otra foto', async () => {
    const r = await conversar(STRYKER);
    expect(r.texto).not.toMatch(/de qu[eé] (moto|marca|modelo)|marca y (el )?modelo|qu[eé] pieza|otra foto/i);
  });
  it('«el completo» elige el conjunto completo', async () => {
    const r = await conversar([...STRYKER, 'el completo']);
    expect(r.texto).toMatch(/2,430\.85/); expect(r.texto).not.toMatch(/569\.97/);
  });
  it('«solo el centro» elige el centro suelto', async () => {
    const r = await conversar([...STRYKER, 'solo el centro']);
    expect(r.texto).toMatch(/569\.97/); expect(r.texto).not.toMatch(/2,430\.85/);
  });
  it('pedir el completo desde el principio no pregunta', async () => {
    const r = await conversar(['quiero el centro clutch completo de la tvs stryker 125']);
    expect(r.texto).toMatch(/2,430\.85/); expect(r.texto).not.toMatch(/¿Buscas solamente/);
  });
  it('otra empresa no ve estos productos', async () => {
    const r = await conversar(STRYKER, EMPRESA_B);
    expect(r.texto || '').not.toMatch(/569\.97|2,430\.85/);
  });
  it('el motor no tiene códigos de producto escritos a mano', () => {
    const dir = 'supabase/functions/_shared/luna29/';
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.mjs') && !/Ficticio/.test(x))) {
      expect(readFileSync(dir + f, 'utf8'), f).not.toMatch(/\b(?:004022|005972)\b/);
    }
  });
});

describe('Supervisor 2.9.2.4 — lo ya dicho, fotos y despedidas', () => {
  const ficha = { motocicleta: { modelo: 'STRYKER 125', texto: 'TVS Stryker 125' }, productos_recordados: [{ nombre: 'centro cloche' }], conversacion: {} };
  const sup = (respuesta, accion = 'aclarar', intencion = 'producto', contexto = {}) =>
    supervisarTurno({ redaccion: { accion, respuesta }, interpretacion: { intencion }, ficha, evidencias: [{ herramienta: 'motor_comercial', estado: 'ok', datos: {} }], contexto: { textoCliente: intencion === 'despedida' ? 'gracias, mañana hablamos' : 'el centro de cloche de la stryker 125', ...contexto } });
  const motivos = (x) => JSON.stringify(x.bloqueos);
  it('bloquea volver a preguntar la moto', () => expect(motivos(sup('¿De qué moto es? Dime la marca y el modelo.'))).toMatch(/ya dijo la moto|ya se sabe/));
  it('bloquea pedir otra foto teniendo moto y pieza', () => expect(motivos(sup('Mándame otra foto más clara, por favor.', 'responder'))).toMatch(/otra foto/));
  it('tras una despedida no pregunta', () => expect(motivos(sup('¿Algo más en que te ayude?', 'responder', 'despedida', { despedida: true }))).toMatch(/despidiendo/));
  it('tras una despedida, una línea amable pasa', () => expect(motivos(sup('¡Con gusto! Aquí estamos.', 'responder', 'despedida', { despedida: true }))).not.toMatch(/despid/));
  it('despedidas dominicanas se reconocen', () => {
    for (const t of ['mañana hablamos', 'eso era todo, gracias', 'fue un placer', 'luego te escribo']) expect(clasificarIntencion(t).intencion, t).toBe('despedida');
  });
});

describe('Adaptador de producción (piezas sin red)', () => {
  it('historial: cliente, Luna y vendedor; los automáticos no cuentan como persona', () => {
    const h = historialDe([{ id: 1, sender_type: 'user', message_text: 'hola', created_at: '2026-12-21T10:00:00Z' },
      { id: 2, sender_type: 'agent', message_text: 'Dime', raw_data: { autor: 'agente' }, created_at: '2026-12-21T10:01:00Z' },
      { id: 3, sender_type: 'agent', message_text: 'Te lo tengo', raw_data: {}, created_at: '2026-12-21T10:02:00Z' },
      { id: 4, sender_type: 'agent', message_text: 'Gracias por tu mensaje. En este momento no', created_at: '2026-12-21T10:03:00Z' }]);
    expect(h.map((x) => x.quien)).toEqual(['cliente', 'luna', 'vendedor']);
  });
  it('horario: fuera de hora, con la próxima apertura', () => {
    const hor = { 0: ['08:00', '13:00'], 1: ['08:00', '19:00'], 2: ['08:00', '19:00'] };
    expect(estadoTienda(hor, Date.parse('2026-12-20T18:30:00Z'))).toMatchObject({ abierta_ahora: false, proxima_apertura: 'mañana a las 08:00' });
    expect(estadoTienda(hor, Date.parse('2026-12-21T15:00:00Z'))).toMatchObject({ abierta_ahora: true });
  });
  it('pagos, reclamos y comprobantes siempre pasan a una persona', () => {
    for (const i of SIEMPRE_PERSONA) expect(personaObligatoria({ accion: 'responder', intencion_luna: i }), i).toBeTruthy();
    expect(personaObligatoria({ accion: 'responder', intencion_luna: 'foto' }, [{ estado: 'analizada', interpretacion: { es_pieza: false } }])).toBeTruthy();
    expect(personaObligatoria({ accion: 'cotizar', intencion_luna: 'producto' })).toBeNull();
  });
  it('fotos: http y Zernio sin llave no se abren', async () => {
    expect(await abrirFoto('http://x.com/a.jpg')).toBeNull();
    expect(await abrirFoto('https://zernio.com/m/1')).toBeNull();
  });
  it('costo con la tarifa oficial de GPT-6 Luna', () => expect(costoUsage({ prompt_tokens: 1e6, completion_tokens: 1e6 }).oficial).toBeCloseTo(0.6, 10));
  it('aprendizaje: producto no encontrado y foto no reconocida quedan para revisión', () => {
    const a = aprendizajeDe({ cotizacion: { lineas: [{ estado: 'no_encontrado', nombre: 'x' }] }, estado: {} }, [{ estado: 'analizada', interpretacion: { es_pieza: false, clase: 'moto_completa' }, resumen: 'r' }]);
    expect(a.map((x) => x.tipo)).toEqual(['producto_no_encontrado', 'foto_no_reconocida']);
    // 2.9.2.5-B: comprobantes, documentos, personas y capturas NO van a la bandeja de aprendizaje.
    for (const clase of ['comprobante', 'documento', 'persona', 'captura_pantalla', 'otro']) expect(aprendizajeDe({ estado: {} }, [{ estado: 'analizada', interpretacion: { es_pieza: false, clase }, resumen: 'r' }])).toEqual([]);
  });
});

describe('Integración en crm-agente y migración (lectura del código)', () => {
  const agente = readFileSync('supabase/functions/crm-agente/index.ts', 'utf8');
  const sql = readFileSync('sql/luna_2924_produccion.sql', 'utf8');
  const cuerpo = (nombre) => agente.slice(agente.indexOf(`async function ${nombre}(`), agente.indexOf('\n}\n', agente.indexOf(`async function ${nombre}(`)));
  it('el motor nuevo vuelve a mirar los frenos justo antes de enviar', () => expect(cuerpo('atenderNuevo')).toMatch(/crm_agente_puede[\s\S]*enviarDelAgente/));
  it('la sombra nunca envía ni avisa', () => { const s = cuerpo('sombraNueva'); expect(s).not.toMatch(/enviarDelAgente|crm_agente_avisar|meta-send/); expect(s).toMatch(/modo: 'sombra'/); });
  it('si el selector falla, contesta el motor anterior', () => expect(cuerpo('motorPara')).toMatch(/return \{ motor: 'anterior' \}/));
  it('los comentarios públicos siguen con el anterior', () => expect(agente).toMatch(/p\.tipo_mensaje === 'comment' \? \{ motor: 'anterior' \}/));
  it('solo Morla queda habilitada y arranca en el anterior', () => {
    expect([...sql.matchAll(/insert into luna_prod\.config[\s\S]*?values \('([0-9a-f-]+)', '(\w+)'/g)].map((m) => [m[1], m[2]])).toEqual([['00000000-0000-0000-0000-000000000001', 'anterior']]);
  });
  it('nada para anon y la migración se registra', () => {
    expect(sql).not.toMatch(/to anon/);
    expect(sql.trim()).toMatch(/SELECT public\.registrar_migracion\('luna_2924_produccion\.sql'\);$/);
  });
});

// Repaso en sombra 21/12: «Recuerde enviarme el guardalodos trasero y el filtro» con la moto dicha SOLO por la tienda.
import { orquestarTurno as orq2924, estadoInicial2922 as ini2924 } from '../supabase/functions/_shared/luna2922/orquestador.mjs';
import { entorno as ent2924, EMPRESA_A as EA2924 } from '../scripts/luna2922/comun.mjs';
describe('Memoria en frío: la moto que nombró la tienda', () => {
  it('el vendedor dijo la moto y el cliente no: Luna no vuelve a pedir marca y modelo', async () => {
    const e = ent2924(); const t0 = Date.now() - 3600e3;
    const historial = [
      { id: 'h1', quien: 'cliente', texto: 'Buenas, necesito el guardalodo', cuando: t0 },
      { id: 'h2', quien: 'vendedor', texto: 'El guardalodo de la Honda CG 150 está en 700', cuando: t0 + 60e3 },
      { id: 'm1', quien: 'cliente', texto: 'Recuerde enviarme el guardalodos trasero y el filtro', cuando: t0 + 120e3 },
    ];
    const r = await orq2924({ mensaje: { id: 'm1', texto: historial[2].texto, cuando: historial[2].cuando, tipo: 'text', tenant_id: EA2924 }, historial,
      conversacion: { id: 'c', tenant_id: EA2924 }, estado: ini2924({ tenant_id: EA2924, conversation_id: 'c' }), ahora: t0 + 125e3, fuentes: e.fuentes, proveedor: e.proveedor, opciones: { pausaHumanaMs: 0 } });
    expect(r.estado.motor?.moto?.modelo || r.estado.moto?.modelo, JSON.stringify(r.estado.motor?.moto || r.estado.moto)).toBeTruthy();
    expect(String(r.texto || '')).not.toMatch(/marca|modelo|cc de la moto/i);
  }, 30000);
});

// Laboratorio 21/12 (memoria, unidad l5): Luna repitió «calle Segunda 20, La Vega»; y «Santiago, 809-…» salía como moto.
import { detectarMoto, prepararMetadatos } from '../supabase/functions/_shared/luna29/moto.mjs';
describe('Privacidad: dirección y teléfono del cliente', () => {
  const sup = (respuesta, textoCliente) => supervisarTurno({ redaccion: { accion: 'responder', respuesta }, interpretacion: { intencion: 'seguimiento_envio' },
    ficha: { conversacion: {}, fragmentos: [] }, evidencias: [{ herramienta: 'motor_comercial', estado: 'ok', datos: {} }], contexto: { textoCliente } });
  const motivos = (x) => JSON.stringify(x.bloqueos);
  it('no le repite al cliente la dirección que escribió', () =>
    expect(motivos(sup('Gracias por corregirme; tomo como dirección correcta calle Segunda 20, La Vega.', 'perdón, la dirección es calle Segunda 20, La Vega'))).toMatch(/dirección del cliente/));
  it('la dirección de la tienda sí se puede dar', () =>
    expect(motivos(sup('Estamos en la avenida Duarte 45, frente al parque.', '¿dónde están ubicados?'))).not.toMatch(/dirección del cliente/));
  it('confirmar sin repetir la dirección pasa', () =>
    expect(motivos(sup('Gracias, ya anoté la corrección de la dirección.', 'perdón, la dirección es calle Segunda 20, La Vega'))).not.toMatch(/dirección del cliente/));
  it('un teléfono no se toma como moto («Santiago, 809-…»)', () => {
    const meta = prepararMetadatos({ marcas: [], modelos: [] });
    expect(detectarMoto('Juan Pérez, calle Primera 10, Santiago, 809-555-0100', meta)).toBeNull();
    expect(detectarMoto('para la x1000 250', meta)?.texto).toBe('X1000 250');
  });
});
