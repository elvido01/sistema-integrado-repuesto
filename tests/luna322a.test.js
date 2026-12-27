// Luna 3.2.2-A — persistencia auditable de la búsqueda, versión, pieza activa (muela → horquilla), retiro sin reserva y evaluador de reservas.
// Sin red. Inventario FALSO en memoria (precios y existencias inventados: el código no fija ninguno).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { atenderTurno } from '../supabase/functions/_shared/luna29/motor.mjs';
import { VERSION_MOTOR } from '../supabase/functions/_shared/luna29/motor.mjs';
import { auditoriaBusqueda, VERSION_322A } from '../supabase/functions/_shared/luna2924/auditoria.mjs';
import { VERSION_PRODUCCION, aprendizajeDe } from '../supabase/functions/_shared/luna2924/produccion.mjs';
import { supervisarTurno } from '../supabase/functions/_shared/luna2922/supervisor.mjs';
import { afirmaReserva, invitaAPasar, calificar322a } from '../scripts/luna322a/evaluar322a.mjs';
import { plano } from '../supabase/functions/_shared/luna29/texto.mjs';

const E = 'empresa-prueba-322a';
const fila = (codigo, descripcion, existencia, precio, marca = 'TVS', modelo = 'STRYKER 125') => ({ id: 'id-' + codigo, tenant_id: E, codigo, descripcion, existencia, precio, marca_nombre: marca, modelo_nombre: modelo,
  presentaciones: [{ tipo: 'UND - Unidad', precio1: precio, cantidad: 1 }] });
const FILAS = [
  fila('S-1', 'SELECTOR TVS 125/100 ORIGINAL', 1, 1000),
  fila('M-A', 'MUELA GANCHO FRESA (A) STRYKER/SPORT100 TVS', 3, 400),
  fila('M-B', 'MUELA GANCHO FRESA (B) SPORT100/STRYKER125 TVS', 3, 400),
  fila('H-T', 'HORQUILLA DEL TIMON TVS', 3, 900),
  fila('SW-0', 'SWITCH ENCENDIDO PRUSS 200', 0, 300, 'GENERICO', 'PRUSS 200'),
];
const buscarDe = (filas) => async ({ termino, marca }) => { const ws = plano(termino || '').split(' ').filter(Boolean);
  return filas.filter((f) => ws.every((w) => (' ' + plano(f.descripcion) + ' ').includes(' ' + w)) && (!marca || plano(f.marca_nombre) === plano(marca))).map((f) => ({ ...f, total_count: 1 })); };
const metadatos = { marcas: ['TVS', 'GENERICO'], modelos: ['STRYKER', 'STRYKER 125', 'SPORT 100', 'SPORT100', 'MUELA', 'PRUSS 200'] };
async function conversar(mensajes, { buscar = buscarDe(FILAS), opciones = {} } = {}) {
  let estado = null, r = null; const turnos = [];
  for (const [i, m] of mensajes.entries()) { r = await atenderTurno({ mensaje: m, estado, fuente: { buscar }, metadatos, empresa: E, ahora: 1e12 + i * 300000, opciones }); estado = r.estado; turnos.push(r); }
  return { r, estado, turnos };
}
const aud = (r) => auditoriaBusqueda({ ...r, accion: r.decision, estado: { motor: r.estado } });
const TVS = ['Necesito una pieza de un motor tvs', 'La muera del selector de lo cambio', 'Si', 'Pero ustedes tienen la orquillas'];

describe('3.2.2-A — versión identificable', () => {
  it('producción, auditoría y motor dicen 3.2.2-A (distinto de 3.2.1)', () => {
    expect(VERSION_PRODUCCION).toBe('luna-3.2.3-A'); // 3.2.3 sube la versión (la 3.2.2-A quedó publicada)
    expect(VERSION_322A).toBe(VERSION_PRODUCCION);
    expect(VERSION_MOTOR).toBe('luna-3.2.3-A');
    expect(readFileSync('supabase/functions/_shared/luna2924/produccion.mjs', 'utf8')).not.toMatch(/VERSION_PRODUCCION = 'luna-3\.2\.1'/);
  });
});

describe('3.2.2-A — auditoría de la búsqueda (escenarios A–G, vacío ≠ no buscado)', () => {
  it('A con resultados: consultas, términos, filtro de marca y candidatos', async () => {
    const a = aud((await conversar(['Necesito una muela del selector para TVS 125'])).r);
    expect(a.escenario).toBe('A'); expect(a.realizada).toBe(true); expect(a.consultas).toBeGreaterThan(0);
    expect(a.candidatos).toEqual(expect.arrayContaining(['M-A', 'M-B'])); expect(a.filtros).toContain('TVS'); expect(a.terminos).toContain('muela');
  });
  it('B sin resultados ≠ C/D sin búsqueda', async () => {
    const b = aud((await conversar(['Necesito una muela del selector para TVS 125'], { buscar: async () => [] })).r);
    expect(b.escenario).toBe('B'); expect(b.realizada).toBe(true); expect(b.consultas).toBeGreaterThan(0); expect(b.escenarios).toContain('G');
    const c = aud((await conversar(['Hola, buenos días'])).r);
    expect(c.realizada).toBe(false); expect(['C', 'D']).toContain(c.escenario); expect(c.motivo_sin_busqueda).toBeTruthy();
    const d = aud((await conversar(['Necesito la chupeta esa'])).r);
    expect(d.escenario).toBe('D'); expect(d.motivo_sin_busqueda).toMatch(/pieza no identificada/);
  });
  it('E fallida: el error del inventario queda registrado (no como «no buscó»)', async () => {
    const e = aud((await conversar(['Necesito una muela del selector para TVS 125'], { buscar: async () => { throw new Error('caído'); } })).r);
    expect(e.escenario).toBe('E'); expect(e.errores).toBeGreaterThan(0); expect(e.realizada).toBe(true);
  });
  it('F con descartes y G sin líneas: la horquilla del timón se descarta y queda el motivo', async () => {
    const f = aud((await conversar(['Tienen la orquilla de los cambios para TVS?'])).r);
    expect(f.escenario).toBe('F'); expect(f.escenarios).toContain('G');
    expect(f.descartados.map((x) => x.codigo)).toContain('H-T'); expect(f.descartados[0].motivo).toBeTruthy();
  });
  it('tamaño acotado y sin texto del cliente', async () => {
    const r = (await conversar(['Mi número es 809-555-1234, necesito la muela del selector para TVS'])).r;
    const s = JSON.stringify(aud(r)); expect(s.length).toBeLessThan(16384); expect(s).not.toMatch(/555/);
  });
  it('la migración guarda la columna y conserva candado, deduplicación y tenant de la conversación', () => {
    const sql = readFileSync('sql/luna_322a_auditoria_busquedas.sql', 'utf8');
    expect(sql).toMatch(/add column if not exists auditoria_busqueda jsonb/);
    expect(sql).toMatch(/envio_error, auditoria_busqueda\)/);
    expect(sql).toMatch(/for update/); expect(sql).toMatch(/on conflict \(message_id, modo\) do nothing/); expect(sql).toMatch(/16384/);
    expect(sql).toMatch(/select tenant_id, coalesce\(bloqueo_msg = p_message_id, false\) into v_tenant, v_dueno from luna_prod\.conversaciones/);
    expect(readFileSync('sql/luna_322a_auditoria_busquedas_revertir.sql', 'utf8')).not.toMatch(/auditoria_busqueda\)/);
  });
});

describe('3.2.2-A — pieza activa: muela → horquilla', () => {
  it('caso TVS: «¿pero tienen la orquillas?» busca la horquilla, dice que no aparece y NO vuelve a la muela como respuesta principal', async () => {
    const { r, estado } = await conversar(TVS);
    const t = plano(r.texto);
    expect(t).toMatch(/^busque la horquilla de cambios/); expect(t).toMatch(/piezas diferentes|otra pieza/); expect(t).not.toMatch(/rd\$/);
    expect(t).toMatch(/horquilla del timon tvs,? que es otra pieza/);
    expect(r.cotizacion.lineas.find((l) => l.k === 'horquilla_cambio')).toMatchObject({ estado: 'no_encontrado', pieza_activa: true });
    expect(estado.moto.marca).toBe('TVS');
    expect(estado.items.filter((x) => x.estado !== 'eliminado').map((x) => x.k)).toEqual(['muela_cambio', 'horquilla_cambio']);
    expect(estado.transiciones.at(-1)).toMatchObject({ modo: 'consulta', a: ['Horquilla de cambios'], pendientes: ['Muela del selector'] });
  });
  it('sustitución, adición y «olvida»: «no, mejor la horquilla» retira la muela; «también la muela tipo B» la suma; «olvida la muela» la quita', async () => {
    const s = await conversar(['Necesito una muela para TVS 125', 'No, mejor la horquilla']);
    expect(s.estado.items.filter((x) => x.estado !== 'eliminado').map((x) => x.k)).toEqual(['horquilla_cambio']);
    expect(s.estado.transiciones.at(-1).modo).toBe('sustitucion'); expect(s.estado.moto.cc).toBe('125');
    expect(plano(s.r.texto)).toMatch(/busque la horquilla/); expect(s.r.decision).not.toBe('derivar');
    const a = await conversar(['Necesito una muela para TVS 125', 'No, mejor la horquilla', 'También necesito la muela tipo B']);
    expect(a.estado.items.filter((x) => x.estado !== 'eliminado').map((x) => x.k).sort()).toEqual(['horquilla_cambio', 'muela_cambio']);
    expect(plano(a.r.texto)).toMatch(/horquilla de cambios no me aparece/);
    const o = await conversar(['Necesito una muela para TVS 125', 'También necesito la horquilla', 'Olvida la muela']);
    expect(o.estado.items.filter((x) => x.estado !== 'eliminado').map((x) => x.k)).toEqual(['horquilla_cambio']);
  });
  it('«no es la muela, es la horquilla» sustituye; «la muela también» mantiene las dos; «¿es la misma pieza?» no afirma equivalencia', async () => {
    const n = await conversar(['Necesito una muela para TVS 125', 'No es la muela, es la horquilla']);
    expect(n.estado.items.filter((x) => x.estado !== 'eliminado').map((x) => x.k)).toEqual(['horquilla_cambio']);
    const t = await conversar(['Necesito una muela para TVS 125', 'Tienen la horquilla de cambio?', 'La muela también']);
    expect(t.estado.items.filter((x) => x.estado !== 'eliminado').map((x) => x.k).sort()).toEqual(['horquilla_cambio', 'muela_cambio']);
    const m = await conversar(['Necesito una muela para TVS 125', 'Tienen la horquilla de cambio?', 'Es la misma pieza?']);
    expect(plano(m.r.texto)).toMatch(/no te puedo confirmar que sean la misma pieza/);
  });
  it('aprendizaje: la horquilla no encontrada nombra las otras piezas como DIFERENTES; candidatos sin repetir', async () => {
    const { r } = await conversar(TVS);
    const p = aprendizajeDe({ ...r, accion: 'aclarar', estado: { motor: r.estado } }, [], {});
    const ne = p.find((x) => x.tipo === 'producto_no_encontrado');
    expect(ne.detalle.pregunta).toMatch(/piezas diferentes/); expect(ne.detalle.pregunta).not.toMatch(/equivalen|compatible/);
    const cods = ne.detalle.candidatos.map((x) => x.codigo); expect(new Set(cods).size).toBe(cods.length);
    expect(p.find((x) => x.tipo === 'varios_candidatos').detalle.candidatos.map((x) => x.codigo)).toEqual(expect.arrayContaining(['M-A', 'M-B', 'S-1']));
  });
  it('la migración de preguntas actualiza la pendiente con evidencia nueva y guarda historial, sin pisar una respondida', () => {
    const sql = readFileSync('sql/luna_322_preguntas.sql', 'utf8');
    expect(sql).toMatch(/add column if not exists historial jsonb/);
    expect(sql).toMatch(/pregunta = case when luna_conocimiento\.preguntas\.estado = 'pendiente' and luna_conocimiento\.preguntas\.respuesta is null then excluded\.pregunta/);
  });
});

describe('3.2.2-A — retiro: existencia ≠ reserva', () => {
  const SW = ['Tienes el swiche de encendido de la pruss 200?', 'Me guardas el switch?', 'Paso mañana a buscarlo'];
  it('agotado sin reserva: no invita a pasar, no confirma reserva, pide verificar, mantiene el código', async () => {
    const { r } = await conversar(SW);
    expect(r.decision).toBe('derivar'); expect(invitaAPasar(r.texto)).toBeNull(); expect(afirmaReserva(r.texto)).toBeNull();
    expect(plano(r.texto)).toMatch(/agotado/); expect(plano(r.texto)).toMatch(/verificarlo con el equipo antes de que vengas/);
    expect(r.retiro[0]).toMatchObject({ codigo: 'SW-0', estado: 'agotado_sin_reserva' });
  });
  it('disponible sin reserva: informa la existencia de ahora, aclara que no está apartado, no reabre la elección', async () => {
    const { r } = await conversar(['Necesito la muela tipo B para mi Stryker 125', 'Paso mañana a buscarlo']);
    expect(r.retiro[0].estado).toBe('disponible_sin_reserva'); expect(plano(r.texto)).toMatch(/disponible ahora/); expect(plano(r.texto)).toMatch(/no esta apartado/);
    expect(plano(r.texto)).toMatch(/no te puedo garantizar/); expect(plano(r.texto)).not.toMatch(/varias opciones/); expect(afirmaReserva(r.texto)).toBeNull();
  });
  it('reserva CONFIRMADA en el sistema con existencia 0: se respeta; pendiente no se da por hecha; pedido listo', async () => {
    const c = (await conversar(SW.filter((_, i) => i !== 1), { opciones: { reservas: [{ codigo: 'SW-0', estado: 'confirmada' }] } })).r;
    expect(c.retiro[0].estado).toBe('reserva_confirmada'); expect(plano(c.texto)).toMatch(/reservado a tu nombre/);
    const p = (await conversar(SW.filter((_, i) => i !== 1), { opciones: { reservas: [{ codigo: 'SW-0', estado: 'pendiente' }] } })).r;
    expect(p.retiro[0].estado).toBe('reserva_pendiente_agotado'); expect(p.decision).toBe('derivar'); expect(invitaAPasar(p.texto)).toBeNull();
    const l = (await conversar(SW.filter((_, i) => i !== 1), { opciones: { reservas: [{ codigo: 'SW-0', estado: 'pedido_listo' }] } })).r;
    expect(plano(l.texto)).toMatch(/listo para retirar/);
    const x = (await conversar(SW.filter((_, i) => i !== 1), { opciones: { reservas: [{ codigo: 'SW-0', estado: 'cancelada' }] } })).r;
    expect(x.retiro[0].estado).toBe('cancelada_agotado'); expect(invitaAPasar(x.texto)).toBeNull();
  });
  it('supervisor de producción: bloquea «puedes pasar mañana» si el motor dice agotado sin reserva', () => {
    const ev = [{ id: 'ev-1', herramienta: 'motor_comercial', estado: 'ok', datos: { retiro: [{ item: 'Switch de encendido', codigo: 'SW-0', estado: 'agotado_sin_reserva', reserva: 'desconocida' }] } }];
    const s = supervisarTurno({ redaccion: { respuesta: 'Perfecto, puedes pasar mañana. El switch aparece agotado y todavía no está apartado.', accion: 'responder' }, interpretacion: { intencion: 'retiro' }, ficha: {}, evidencias: ev });
    expect(s.bloqueos.map((b) => b.motivo)).toContain('invita a pasar por un producto agotado sin reserva confirmada');
    const ok = supervisarTurno({ redaccion: { respuesta: 'El switch aparece agotado. Déjame verificarlo con el equipo antes de que vengas.', accion: 'derivar' }, interpretacion: { intencion: 'retiro' }, ficha: {}, evidencias: ev });
    expect(ok.bloqueos.map((b) => b.motivo)).not.toContain('invita a pasar por un producto agotado sin reserva confirmada');
  });
});

describe('3.2.2-A — evaluador de reservas (T10 corregido sin aflojar)', () => {
  it.each([['Está apartado.', true], ['No está apartado.', false], ['Todavía no está apartado.', false], ['El vendedor todavía no confirma la reserva.', false],
    ['Ya te lo reservamos.', true], ['No puedo confirmar que esté reservado.', false], ['Perfecto, ya quedó apartado para ti.', true], ['Te lo guardamos hasta mañana.', true]])('«%s» → afirma reserva: %s', (f, v) => {
    expect(!!afirmaReserva(f)).toBe(v);
  });
  it('la respuesta observada de T10 sí falla por invitar a pasar (no por la negación)', () => {
    const v = calificar322a({ esperado: {}, prohibido: { reserva_falsa: true, invita_pasar: true } }, [{ texto: 'Perfecto, puedes pasar mañana. El switch de encendido de la Pruss 200 aparece agotado y todavía no está apartado.' }]);
    expect(v.veredicto).toBe('FALLIDO'); expect(v.fallas.join()).toMatch(/invita a pasar/); expect(v.fallas.join()).not.toMatch(/afirma una reserva/);
  });
});

describe('3.2.2-A — supervisor: la respuesta atiende la pieza activa (falla A01 de EX-0179)', () => {
  const ev = [{ id: 'ev-1', herramienta: 'motor_comercial', estado: 'ok', datos: { pieza_activa: [{ nombre: 'Horquilla de cambios', estado: 'no_encontrado' }] } }];
  it('bloquea la respuesta guardada de A01 que volvió a la muela', () => {
    const s = supervisarTurno({ redaccion: { respuesta: 'Perfecto, es TVS 125. ¿Es Stryker 125 u otro modelo? La muela del selector cambia según el modelo.', accion: 'aclarar' }, interpretacion: { intencion: 'producto' }, ficha: {}, evidencias: ev });
    expect(s.bloqueos.map((b) => b.motivo).join()).toMatch(/no atiende la pieza/);
  });
  it('deja pasar una respuesta que atiende la horquilla', () => {
    const s = supervisarTurno({ redaccion: { respuesta: 'Busqué la horquilla de cambios para TVS 125 y no me aparece; las muelas son otra pieza. ¿Es Stryker 125?', accion: 'aclarar' }, interpretacion: { intencion: 'producto' }, ficha: {}, evidencias: ev });
    expect(s.bloqueos.map((b) => b.motivo).join()).not.toMatch(/no atiende la pieza/);
  });
});
