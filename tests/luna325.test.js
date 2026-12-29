// Luna 3.2.5 — P02–P08: memoria de compromisos, varias solicitudes, mensajes consecutivos, foto contradictoria, recuperación del
// supervisor y protección comercial. Sin red ni GPT. Inventario FALSO en memoria (DATOS SINTÉTICOS). P01 (GPT-6 Luna real) corre en el laboratorio.
import { describe, it, expect } from 'vitest';
import { atenderTurno, separarPorMoto, VERSION_MOTOR } from '../supabase/functions/_shared/luna29/motor.mjs';
import { prepararMetadatos } from '../supabase/functions/_shared/luna29/moto.mjs';
import { temaDePregunta } from '../supabase/functions/_shared/luna29/estado.mjs';
import { MemoriaComercial } from '../supabase/functions/_shared/luna2922/compromisos.mjs';
import { orquestarTurno, estadoInicial2922 } from '../supabase/functions/_shared/luna2922/orquestador.mjs';
import { proveedorSimulado, proveedorGuionado } from '../supabase/functions/_shared/luna2922/proveedores.mjs';
import { clasificarContexto, revisarAntesDeEnviar } from '../supabase/functions/_shared/luna2925/contexto.mjs';
import { auditoriaBusqueda, VERSION_LUNA } from '../supabase/functions/_shared/luna2924/auditoria.mjs';
import { aprendizajeDe, atenderMotorNuevo, VERSION_PRODUCCION } from '../supabase/functions/_shared/luna2924/produccion.mjs';
import { plano } from '../supabase/functions/_shared/luna29/texto.mjs';

const E = 'empresa-prueba-325';
const fila = (codigo, descripcion, existencia, precio, marca, modelo = '') => ({ id: 'id-' + codigo, tenant_id: E, codigo, descripcion, existencia, precio, marca_nombre: marca, modelo_nombre: modelo,
  presentaciones: [{ tipo: 'UND - Unidad', precio1: precio, cantidad: 1 }] });
const FILAS = [
  fila('Z-GOM', 'GOMA CARBURADOR STRYKER 125 TVS', 2, 330, 'TVS', 'STRYKER 125'),
  fila('Z-CAR', 'CARBURADOR TVS 125 COMPLETO', 0, 6200, 'TVS', 'STRYKER 125'),
  fila('Z-TIM', 'TIMON PLATINA 100/125 BAJAJ', 5, 1150, 'BAJAJ', 'PLATINA'),
  fila('Z-BUS', 'BUSHING TIMON PLATINA BAJAJ', 5, 90, 'BAJAJ', 'PLATINA'),
];
const metadatos = { marcas: ['TVS', 'BAJAJ'], modelos: ['STRYKER 125', 'PLATINA', 'SPORT 100'] };
const buscarDe = (filas, log = []) => async ({ termino, marca, modelo }) => {
  log.push([plano(termino || ''), marca || null].join('|'));
  const ws = plano(termino || '').split(' ').filter(Boolean);
  return filas.filter((f) => ws.every((w) => (' ' + plano(f.codigo + ' ' + f.descripcion) + ' ').includes(' ' + w)) && (!marca || plano(f.marca_nombre) === plano(marca))
    && (!modelo || plano(f.modelo_nombre).replace(/ /g, '').includes(plano(modelo).replace(/ /g, '')))).map((f) => ({ ...f, total_count: 1 }));
};
const h = (d, t) => Date.parse(`2026-12-${d}T${t}-04:00`);
const V = [
  { id: 'c1', quien: 'cliente', texto: 'Buenas tardes', cuando: h(28, '18:40:00'), tipo: 'text' },
  { id: 'c2', quien: 'cliente', texto: '📎 Audio', cuando: h(28, '18:41:00'), tipo: 'audio' },
  { id: 'v1', quien: 'vendedor', texto: 'Para mañana te lo consigo', cuando: h(28, '18:47:00'), tipo: 'text' },
  { id: 'v2', quien: 'vendedor', texto: 'Cuantos conectores quieres ?', cuando: h(28, '18:48:00'), tipo: 'text' },
];
async function turno({ historial = [], texto, cuando, id = 'x', tipo = 'text', estado = null, proveedor = proveedorSimulado(), fotos, filas = FILAS, log = [], nuevo, pausa = 0 }) {
  return orquestarTurno({ mensaje: { id, texto, cuando, tipo, tenant_id: E }, historial, conversacion: { id: 'conv', tenant_id: E, canal: 'whatsapp' },
    estado: estado || estadoInicial2922({ tenant_id: E, conversation_id: 'conv' }), ahora: cuando, consolidar: true, fotos, proveedor,
    fuentes: { inventario: { buscar: buscarDe(filas, log) }, metadatos }, opciones: { pausaHumanaMs: pausa, revisionEnvio: true }, hayMensajeNuevo: nuevo });
}
const DOS = [...V, { id: 'c3', quien: 'cliente', texto: 'El conector del carburador tvs 125', cuando: h(29, '08:19:27'), tipo: 'text' }];
const TIMON = { id: 'c4', texto: 'Y el timón de bajaj 125', cuando: h(29, '08:19:59') };
const de = (r, re) => r.solicitudes.find((s) => re.test(plano(s.pieza)));

it('versión 3.2.5 en motor, producción y auditoría', () => { expect([VERSION_MOTOR, VERSION_PRODUCCION, VERSION_LUNA]).toEqual(Array(3).fill('luna-3.2.5')); });

describe('P02 — memoria de compromisos humanos', () => {
  it('«¿A cuánto lo tienes?» retoma el conector sin confirmar que llegó ni dar precio', async () => {
    const r = await turno({ historial: V, id: 'c3', texto: 'A cuanto lo tienes?', cuando: h(29, '01:07:00') });
    expect(r.texto).toMatch(/conector/); expect(r.texto).not.toMatch(/RD\$|lleg[oó]|ya est[aá]/i);
    const c = r.compromisos.find((x) => x.pieza);
    expect(c).toMatchObject({ tipo: 'consultar_suplidor', clase: 'promesa_vendedor', responsable: 'vendedor', evidencia: 'v1', pieza: { palabra: 'conector', certeza: 'media' } });
  });
  it('cuando el cliente nombra la pieza, la promesa queda unida a ella con su moto (certeza alta)', async () => {
    const r = await turno({ historial: DOS, ...TIMON });
    expect(r.compromisos.find((x) => x.pieza).pieza).toMatchObject({ certeza: 'alta', marca: 'TVS', cc: '125' });
  });
  it.each(['Te confirmo el precio', 'Mañana te lo envío', 'Estamos preparando tu pedido', 'Te aviso cuando llegue', 'Para mañana te lo consigo'])('reconoce «%s»', (t) => {
    const m = new MemoriaComercial({ tenant_id: E, conversation_id: 'c' });
    m.procesar({ id: 'v', quien: 'vendedor', texto: t, cuando: h(28, '18:00:00'), tipo: 'text' });
    expect(m.abiertos().length).toBeGreaterThan(0);
  });
  it('una promesa sin fecha de hace más de 15 días pide revisión; la de otro cliente no entra', () => {
    const m = new MemoriaComercial({ tenant_id: E, conversation_id: 'c' });
    m.procesar({ id: 'v', quien: 'vendedor', texto: 'yo te lo consigo', cuando: h('01', '10:00:00'), tipo: 'text' });
    m.evaluar(h(20, '10:00:00'));
    expect(m.compromisos[0]).toMatchObject({ estado: 'vencido', requiere_revision: true });
    expect(new MemoriaComercial({ tenant_id: E, conversation_id: 'otra' }).abiertos()).toEqual([]);
  });
  it('solo saca el tema de una pregunta de cantidad con pieza', () => {
    expect(temaDePregunta('Cuantos conectores quieres ?')).toBe('conector');
    expect(temaDePregunta('¿Cuántas quieres?')).toBeNull(); expect(temaDePregunta('Cuantos dias necesitas')).toBeNull();
  });
});

describe('P03 — dos solicitudes independientes', () => {
  it('separa por moto; un mensaje normal no se separa', () => {
    const op = { meta: Object.assign(prepararMetadatos(metadatos), { palabras: new Set() }) };
    expect(separarPorMoto('El conector del carburador tvs 125\nY el timón de bajaj 125', op)).toHaveLength(2);
    expect(separarPorMoto('El conector del carburador tvs 125 y el timón', op)).toBeNull();
  });
  it('cada pieza con su moto y su búsqueda; el pendiente del conector no frena el timón', async () => {
    const log = [], r = await turno({ historial: DOS, ...TIMON, log });
    expect(de(r, /conector/).moto).toMatch(/tvs/i); expect(de(r, /timon/).moto).toMatch(/bajaj/i);
    expect(log.some((x) => /goma carburador\|TVS/i.test(x))).toBe(true); expect(log.some((x) => /timon\|BAJAJ/i.test(x))).toBe(true);
    expect(r.accion).not.toBe('derivar'); expect(r.texto).toMatch(/goma/i); expect(r.texto).toMatch(/tim[oó]n/i);
    const a = auditoriaBusqueda(r);
    expect(a.solicitudes.map((s) => s.consultas > 0)).toEqual([true, true]);
  });
  it('la goma del carburador es candidata por confirmar, nunca «el carburador» ni una equivalencia', async () => {
    const r = await atenderTurno({ mensaje: 'el conector del carburador de la tvs stryker 125', fuente: { buscar: buscarDe(FILAS) }, metadatos, empresa: E, ahora: 1e12 });
    const l = r.cotizacion.lineas[0];
    expect(l.k).toBe('conector_carburador'); expect(l.codigo).toBe('Z-GOM'); expect(l.estado).toBe('pendiente_variante'); expect(r.texto).not.toMatch(/6,200/);
  });
  it('«la tvs es stryker» completa la TVS, no la Bajaj', async () => {
    let e = null; const x = { fuente: { buscar: buscarDe(FILAS) }, metadatos, empresa: E };
    for (const [i, m] of ['El conector del carburador tvs 125', 'Y el timón de bajaj 125', 'la tvs es stryker'].entries()) e = (await atenderTurno({ ...x, mensaje: m, estado: e, ahora: 1e12 + i * 6e4 })).estado;
    const moto = (k) => e.items.find((y) => y.k === k).moto_texto;
    expect(moto('conector_carburador')).toMatch(/stryker/i); expect(moto('timon')).toMatch(/bajaj/i);
  });
  it('un precio que una persona ya habló frena SOLO esa pieza', async () => {
    let e = (await atenderTurno({ mensaje: 'el timón de la bajaj platina', fuente: { buscar: buscarDe(FILAS) }, metadatos, empresa: E, ahora: 1e12 })).estado;
    e.compromisos.push({ texto: 'te lo puedo dejar en mil', pieza: e.items[0].id, en: 1e12 + 1, por: 'persona', tipo: 'precio', directa: true });
    const r = await atenderTurno({ mensaje: 'el timón y la goma del carburador de la tvs stryker 125', estado: e, fuente: { buscar: buscarDe(FILAS) }, metadatos, empresa: E, ahora: 1e12 + 6e4 });
    expect(r.decision).not.toBe('derivar');
  });
});

describe('P04 — mensajes consecutivos', () => {
  it('los dos de las 8:19 se consideran juntos en una sola respuesta', async () => {
    const r = await turno({ historial: DOS, ...TIMON });
    expect(r.mensajes_considerados).toEqual({ actual: 'c4', agrupados: ['c3'], recuperados: [] });
  });
  it('si llega otro antes de autorizar (consulta final asíncrona) no se manda la respuesta incompleta', async () => {
    const r = await turno({ historial: V, id: 'c3', texto: 'El conector del carburador tvs 125', cuando: h(29, '08:19:27'), nuevo: async () => true });
    expect(r).toMatchObject({ accion: 'omitir', texto: null, llego_otro: true });
  });
});

const FOTO = [{ mensaje_id: 'c6', estado: 'analizada', resumen: 'pieza: el soporte del motor (soporte de motor); certeza media' }];
async function hastaLaFoto() {
  const r1 = await turno({ historial: DOS, ...TIMON });
  const historial = [...DOS, { ...TIMON, quien: 'cliente', tipo: 'text' }, { id: 'l1', quien: 'luna', texto: r1.texto, cuando: h(29, '08:20:20'), tipo: 'text' }];
  return { estado: r1.estado, historial, id: 'c6', texto: '📎 Imagen', tipo: 'image', cuando: h(29, '08:25:17'), fotos: FOTO };
}
describe('P05 — foto contradictoria', () => {
  it('dice lo que parece verse, pregunta y conserva las dos solicitudes', async () => {
    const r = await turno(await hastaLaFoto());
    expect(r.foto_actual).toMatchObject({ mensaje_id: 'c6', contradice_lo_pedido: true, certeza: 'media' });
    expect(r.accion).toBe('aclarar'); expect(r.texto).toMatch(/soporte del motor/); expect(r.texto).toMatch(/\?/);
    expect(r.solicitudes.map((s) => s.pieza)).toEqual(expect.arrayContaining(['Conector del carburador', 'Timón']));
  });
  it('deja propuesta para el Centro de Aprendizaje con el motivo (sin aprobar nada)', async () => {
    const r = await turno(await hastaLaFoto());
    const a = aprendizajeDe(r, [{ mensaje_id: 'c6', estado: 'analizada', interpretacion: { es_pieza: true, clase: 'repuesto', pieza: 'soporte del motor', certeza: 'media' } }], { messageId: 'c6' });
    const p = a.find((x) => x.tipo === 'foto_no_reconocida');
    expect(p.detalle.motivo_duda).toMatch(/soporte del motor.*conector/i); expect(JSON.stringify(p)).not.toMatch(/http|aprobad/);
  });
});

describe('P06 — recuperación del supervisor', () => {
  const MALA = { accion: 'responder', respuesta: 'Perfecto. Tu caso sigue pendiente con el equipo; todavía no tengo la confirmación.', afirmaciones: [], resumen_interno: null };
  it('la frase bloqueada en producción se sigue bloqueando', () => {
    expect(revisarAntesDeEnviar({ texto: MALA.respuesta, historial: [{ quien: 'cliente', texto: '📎 Imagen', tipo: 'image' }] }).tipo).toBe('compromiso_fuera_de_contexto');
  });
  it('el agente recibe el motivo exacto, rehace UNA vez y sale', async () => {
    let visto = null, n = 0;
    const p = proveedorGuionado([() => { n++; return MALA; }, (f, i, ev, bl) => { n++; visto = bl; return { ...MALA, accion: 'aclarar', respuesta: 'En la foto parece verse un soporte de motor. ¿Es otra pieza que necesitas o una de las que me pediste?' }; }]);
    const r = await turno({ ...(await hastaLaFoto()), proveedor: p });
    expect(JSON.stringify(visto)).toMatch(/compromiso que el cliente no mencion/); expect(n).toBe(2);
    expect(r.texto).toMatch(/soporte de motor/); expect(r.recuperacion).toMatchObject({ regenero: true, salida: 'regenerada' });
  });
  it('si insiste, sale una alternativa del contexto que pasa los mismos controles; nunca un tercer intento', async () => {
    let n = 0; const mala = () => { n++; return MALA; };
    const r = await turno({ ...(await hastaLaFoto()), proveedor: proveedorGuionado([mala, mala, mala]) });
    expect(n).toBe(2); expect(r.texto).not.toMatch(/sigue pendiente/); expect(r.texto).toMatch(/soporte del motor/); expect(r.recuperacion.salida).toBe('contextual');
  });
  it('sin contexto que ofrecer: persona con resumen, sin texto inseguro', async () => {
    const r = await turno({ historial: [], texto: 'tengo una duda con algo', id: 'z', cuando: h(29, '09:00:00'), proveedor: proveedorGuionado([MALA, MALA]) });
    expect(r.accion).toBe('derivar'); expect(r.resumen_interno).toBeTruthy(); expect(r.texto || '').not.toMatch(/sigue pendiente/); expect(r.recuperacion.salida).toBe('intervencion_humana');
  });
  it('👍 y «gracias» siguen en silencio (no se «recuperan»)', async () => {
    const f = await hastaLaFoto();
    for (const t of ['👍', 'Gracias']) expect((await turno({ ...f, texto: t, tipo: 'text', id: 'g' + t, fotos: undefined })).accion).toBe('omitir');
  });
  it('EX-0190: 👍 con un caso abierto y una pregunta nuestra pendiente: el silencio que propone el agente se respeta', async () => {
    const base = { historial: V, id: 'c3', texto: 'A cuanto lo tienes?', cuando: h(29, '01:07:00') };
    const r1 = await turno({ ...base, proveedor: proveedorGuionado([{ accion: 'derivar', respuesta: '¿Te refieres al conector? Todavía no tengo el precio.', afirmaciones: [], resumen_interno: 'pregunta el precio del conector' }]) });
    expect(r1.intervencion).toBeTruthy();
    const r2 = await turno({ historial: [...V, { ...base, quien: 'cliente', tipo: 'text' }, { id: 'l1', quien: 'luna', texto: r1.texto + ' ¿Qué modelo es?', cuando: h(29, '01:07:30'), tipo: 'text' }], estado: r1.estado, id: 'c4', texto: '👍', cuando: h(29, '01:08:00'),
      proveedor: proveedorGuionado([{ accion: 'omitir', respuesta: null, afirmaciones: [], resumen_interno: null }]) });
    expect(r2).toMatchObject({ accion: 'omitir', texto: null, aviso: null, recuperacion: null });
  });
});

describe('P07 — protección comercial', () => {
  it('un precio inventado se bloquea aunque el agente insista', async () => {
    const m = { accion: 'cotizar', respuesta: 'El timón de tu Bajaj te sale en RD$700 y ya te lo aparté.', afirmaciones: [], resumen_interno: null };
    const r = await turno({ historial: DOS, ...TIMON, proveedor: proveedorGuionado([m, m]) });
    expect(r.texto || '').not.toMatch(/700|apart/);
  });
  it('los precios reales de los candidatos por marca SÍ son evidencia (antes se bloqueaban)', async () => {
    const r = await turno({ historial: DOS, ...TIMON });
    expect(r.borradores[0]).toMatchObject({ autorizada: true, bloqueos: [] }); expect(r.texto).toMatch(/RD\$330/);
  });
  it('lo agotado no se ofrece como disponible', async () => {
    const r = await turno({ historial: DOS, ...TIMON, filas: FILAS.map((f) => (f.codigo === 'Z-TIM' ? { ...f, existencia: 0 } : f)) });
    expect(r.texto).not.toMatch(/1,150/);
  });
  it('contactos protegidos y charla personal: silencio; persona atendiendo: Luna no se mete', async () => {
    for (const modo of ['personal', 'interno', 'solo_humano']) expect(clasificarContexto({ texto: 'A cuanto lo tienes?', modo }).decision).toBe('silencio');
    expect(clasificarContexto({ texto: 'mi hermano, cómo sigue tu mamá de la fiebre?' }).decision).toBe('silencio');
    const r = await turno({ historial: V, id: 'q', texto: 'A cuanto lo tienes?', cuando: h(28, '18:50:00'), pausa: 6 * 3600000 });
    expect(r).toMatchObject({ accion: 'omitir', atencion_humana: true });
  });
  it('preguntar el modelo cuando solo se sabe la marca no es repetir; con el modelo dicho sí', () => {
    const x = { texto: '¿Qué modelo de Bajaj 125 es tu moto?', historial: [{ quien: 'cliente', texto: 'el timón de bajaj 125' }] };
    expect(revisarAntesDeEnviar({ ...x, faltaModelo: true }).ok).toBe(true); expect(revisarAntesDeEnviar(x).tipo).toBe('repite_moto');
  });
});

describe('P08 — mensaje que llega durante el procesamiento', () => {
  // Reproduce la carrera real: la respuesta al primero salió cuando el segundo ya había entrado.
  async function carrera() {
    const r1 = await turno({ historial: V, id: 'c3', texto: 'El conector del carburador tvs 125', cuando: h(29, '08:19:27') });
    return { r1, historial: [...DOS, { ...TIMON, quien: 'cliente', tipo: 'text' }, { id: 'l1', quien: 'luna', texto: r1.texto, cuando: h(29, '08:20:00'), tipo: 'text' }] };
  }
  it('el timón que quedó sin atender se recupera en el siguiente turno, una sola vez', async () => {
    const { r1, historial } = await carrera(), log = [];
    const r2 = await turno({ historial, estado: r1.estado, id: 'c7', texto: 'me avisas', cuando: h(29, '08:21:00'), log });
    expect(r2.mensajes_considerados.recuperados).toEqual(['c4']); expect(log.some((x) => /timon/.test(x))).toBe(true); expect(r2.texto).toMatch(/tim[oó]n/i);
    const r3 = await turno({ historial: [...historial, { id: 'c7', quien: 'cliente', texto: 'me avisas', cuando: h(29, '08:21:00'), tipo: 'text' }, { id: 'l2', quien: 'luna', texto: r2.texto, cuando: h(29, '08:21:20'), tipo: 'text' }],
      estado: r2.estado, id: 'c8', texto: 'y tienen casco?', cuando: h(29, '08:22:00') });
    expect(r3.mensajes_considerados.recuperados).toEqual([]);
  });
  it('si una persona ya habló después, no se recupera nada', async () => {
    const { r1, historial } = await carrera();
    const r = await turno({ historial: [...historial, { id: 'v9', quien: 'vendedor', texto: 'yo te atiendo el timón', cuando: h(29, '08:20:30'), tipo: 'text' }], estado: r1.estado, id: 'c7', texto: 'dale pues hermano', cuando: h(29, '08:21:00') });
    expect(r.mensajes_considerados.recuperados).toEqual([]);
  });
  it('producción: la consulta FINAL ve el mensaje de los últimos segundos y no manda ni guarda la respuesta incompleta', async () => {
    const filas = [{ id: 'm1', sender_type: 'user', message_text: 'El conector del carburador tvs 125', message_type: 'text', created_at: '2026-12-29T12:19:27Z' }];
    const guardado = [];
    const admin = {
      rpc: async (n, p) => {
        if (n === 'luna_prod_tomar') return { data: { ok: true, estado: null } };
        if (n === 'luna_prod_guardar') { guardado.push(p); return { data: { decision_id: 'd1' } }; }
        if (n === 'luna31_conocimiento_vigente') return { data: { activo: false } };
        return { data: { marcas: metadatos.marcas, modelos: metadatos.modelos, tienda: { nombre: 'Prueba' }, filas: [] } };
      },
      from: (tabla) => {
        const f = {}; const q = { select: () => q, order: () => q, limit: () => q, eq: (k, v) => { f[k] = v; return q; }, lte: (k, v) => { f.lte = v; return q; }, gt: (k, v) => { f.gt = v; return q; },
          single: async () => ({ data: tabla === 'sales_conversations' ? { id: 'conv', tenant_id: E, platform: 'whatsapp' } : filas.find((x) => x.id === f.id) }),
          then: (ok, mal) => Promise.resolve({ data: filas.filter((x) => (!f.sender_type || x.sender_type === f.sender_type) && (!f.gt || x.created_at > f.gt) && (!f.lte || x.created_at <= f.lte)) }).then(ok, mal) };
        return q;
      },
    };
    let n = 0;
    const fetchOpenAI = async () => {
      n++;
      const r = n === 1 ? { intencion: 'producto', objetivo: 'cotizar', herramientas: [], faltante: [] } : { accion: 'aclarar', respuesta: '¿De qué año es?', afirmaciones: [], resumen_interno: null, justificacion: 'x' };
      if (n === 2) filas.push({ id: 'm2', sender_type: 'user', message_text: 'Y el timón de bajaj 125', message_type: 'text', created_at: '2026-12-29T12:19:59Z' });
      return new Response(JSON.stringify({ model: 'gpt-6-luna', choices: [{ message: { content: JSON.stringify(r) }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const r = await atenderMotorNuevo({ conversationId: 'conv', messageId: 'm1', ahora: Date.parse('2026-12-29T12:19:50Z') }, { admin, fetchOpenAI, apiKey: 'prueba' });
    expect(r).toMatchObject({ accion: 'omitir', llego_otro: true }); expect(r.texto).toBeFalsy();
    expect(guardado[0].p_estado).toBeNull();
  });
});
