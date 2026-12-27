// Luna 3.2.3 — búsqueda comercial progresiva, memoria de la moto declarada, alternativas por revisar e intervención actualizada.
// Sin red. Inventario FALSO en memoria (DATOS SINTÉTICOS: códigos, precios y existencias inventados; el código no fija ninguno).
// B1–B6 del encargo + revisión final y supervisor. La conversación real (H01) se prueba en el laboratorio con GPT-6 Luna.
import { describe, it, expect } from 'vitest';
import { atenderTurno, VERSION_MOTOR } from '../supabase/functions/_shared/luna29/motor.mjs';
import { detectarMoto, prepararMetadatos } from '../supabase/functions/_shared/luna29/moto.mjs';
import { leerPreferencia, explorarAlternativas } from '../supabase/functions/_shared/luna29/alternativas.mjs';
import { conceptoDeDescripcion } from '../supabase/functions/_shared/luna29/diccionario.mjs';
import { decidirIntervencion } from '../supabase/functions/_shared/luna2922/intervenciones.mjs';
import { supervisarTurno } from '../supabase/functions/_shared/luna2922/supervisor.mjs';
import { revisarAntesDeEnviar, preguntaLaMoto } from '../supabase/functions/_shared/luna2925/contexto.mjs';
import { auditoriaBusqueda, VERSION_LUNA } from '../supabase/functions/_shared/luna2924/auditoria.mjs';
import { VERSION_PRODUCCION, aprendizajeDe } from '../supabase/functions/_shared/luna2924/produccion.mjs';
import { plano } from '../supabase/functions/_shared/luna29/texto.mjs';

const E = 'empresa-prueba-323';
// SINTÉTICO: una marca «ZUMA» y su abreviatura de catálogo «ZUM»; el modelo «QX150» no existe en el catálogo.
const fila = (codigo, descripcion, existencia, precio, marca = 'ZUM', modelo = '') => ({ id: 'id-' + codigo, tenant_id: E, codigo, descripcion, existencia, precio, marca_nombre: marca, modelo_nombre: modelo,
  presentaciones: [{ tipo: 'UND - Unidad', precio1: precio, cantidad: 1 }] });
const ACCESORIOS = [
  fila('T-TAP', 'TAPON TANQUE GASOLINA UNIVERSAL', 9, 150, 'GENERICO'),
  fila('T-FOR', 'FORRO DE TANQUE NEGRO', 4, 300, 'GENERICO'),
  fila('T-COV', 'COVER DE TANQUE ROJO', 2, 250, 'GENERICO'),
  fila('T-SEN', 'SENSOR FLOTA TANQUE GASOLINA', 3, 500, 'GENERICO'),
  fila('T-SOP', 'SOPORTE DE TANQUE TRASERO', 5, 120, 'GENERICO'),
  fila('T-ACE', 'TANQUE POTE ACEITE 2T COMPLETO', 1, 700, 'ZUM', 'AB100'),
];
const TANQUES_OTRAS = [
  fila('T-AB1', 'TANQUE GASOLINA AB100 ROJO ZUM', 2, 4000, 'ZUM', 'AB100'),
  fila('T-CX1', 'TANQUE GASOLINA CX200 NEGRO', 0, 5000, 'GENERICO', 'CX200'),
];
const metadatos = { marcas: ['ZUM', 'GENERICO', 'TVS'], modelos: ['AB100', 'CX200', 'STRYKER 125', 'SPORT 100'] };
const buscarDe = (filas, log = []) => async ({ termino, marca, modelo }) => {
  log.push([plano(termino || ''), marca || null, modelo || null].join('|'));
  const ws = plano(termino || '').split(' ').filter(Boolean);
  return filas.filter((f) => ws.every((w) => (' ' + plano(f.descripcion) + ' ').includes(' ' + w)) && (!marca || plano(f.marca_nombre) === plano(marca))
    && (!modelo || plano(f.modelo_nombre).replace(/ /g, '').includes(plano(modelo).replace(/ /g, '')))).map((f) => ({ ...f, total_count: 1 }));
};
async function conversar(mensajes, { filas = [...ACCESORIOS, ...TANQUES_OTRAS], log = [] } = {}) {
  let estado = null, r = null; const turnos = [];
  for (const [i, m] of mensajes.entries()) { r = await atenderTurno({ mensaje: m, estado, fuente: { buscar: buscarDe(filas, log) }, metadatos, empresa: E, ahora: 1e12 + i * 60000 }); estado = r.estado; turnos.push(r); }
  return { r, estado, turnos, log };
}

describe('3.2.3 — versión', () => {
  it('motor, producción y auditoría dicen luna-3.2.3', () => {
    expect(VERSION_MOTOR).toBe('luna-3.2.3-A'); expect(VERSION_PRODUCCION).toBe('luna-3.2.3-A'); expect(VERSION_LUNA).toBe('luna-3.2.3-A');
  });
});

describe('B1 — el modelo escrito de varias formas es el mismo (sintético: «Zuma QX150»)', () => {
  const meta = prepararMetadatos(metadatos);
  it('QX150 / QX 150 / QX-150 / qx150 → mismo modelo dicho, marca declarada conservada, cc inferido (no confirmado)', () => {
    for (const t of ['Zuma QX150', 'zuma qx 150', 'Zuma QX-150', 'zuma qx150']) {
      const m = detectarMoto(t, meta);
      expect(m).toMatchObject({ estado: 'no_registrada', modelo_texto: 'qx150', marca_declarada: 'Zuma', marca_parecida: 'ZUM', cc: '150', cc_inferido: true });
      expect(m.texto).toBe('Zuma QX150');
    }
  });
  it('una referencia o código con guiones no se convierte en moto («43251-KTE-901»)', () => {
    expect(detectarMoto('referencia 43251-KTE-901', meta)?.modelo_texto).not.toBe('kte901');
  });
  it('búsqueda progresiva: variantes, filtro de modelo, marca dicha, marca parecida y prefijo, sin repetir la misma consulta', async () => {
    const { log, turnos } = await conversar(['Necesito el tanque de una Zuma QX 150']);
    expect(new Set(log).size).toBe(log.length); // ninguna consulta repetida tras normalizar
    expect(log).toEqual(expect.arrayContaining(['tanque qx150||', 'tanque qx 150||', 'tanque||QX150', 'tanque zuma||', 'tanque|ZUM|']));
    const niveles = turnos[0].busquedas[0].niveles.map((n) => String(n.nivel));
    expect(niveles).toEqual(expect.arrayContaining(['5', '5v', '5m', '5d', '5p']));
    // El tanque AB100 de la marca parecida NO es su tanque (es de otra moto): no sale como su pieza, ni agotado ni disponible.
    expect(turnos[0].cotizacion.lineas[0].estado).toBe('no_encontrado');
    expect(turnos[0].busquedas[0].descartados.find((d) => d.codigo === 'T-AB1')?.motivo).toMatch(/otra moto/);
  });
  it('no vuelve a preguntar la marca que dijo el cliente aunque el catálogo no la tenga', async () => {
    const { r } = await conversar(['Necesito el tanque de una Zuma QX150']);
    expect(preguntaLaMoto(r.texto)).toBe(false);
    expect(plano(r.texto)).toMatch(/zuma qx150/); expect(plano(r.texto)).not.toMatch(/no existe/);
  });
});

describe('B2 — el cliente quiere solo la pieza original (sin adaptaciones)', () => {
  it('lee la preferencia y no busca ni ofrece alternativas', async () => {
    expect(leerPreferencia('solo el original, no quiero nada adaptado')).toBe('solo_exacta');
    expect(leerPreferencia('no quiero algo parecido')).toBe('solo_exacta');
    expect(leerPreferencia('si aparece uno similar que se le pueda adaptar también me funciona')).toBe('adaptable');
    const { r, estado, log } = await conversar(['Necesito el tanque de una Zuma QX150, tiene que ser el original, nada adaptado']);
    expect(estado.preferencias.alternativa).toBe('solo_exacta');
    expect(r.alternativas).toBeUndefined();
    expect(log.some((q) => q.startsWith('tanque gasolina||'))).toBe(false);
    expect(plano(r.texto)).not.toMatch(/parecid|otra moto/);
  });
});

describe('B3 — hay tapones, forros y covers pero ningún tanque completo', () => {
  it('los accesorios y el tanque de aceite no cuentan como el tanque', async () => {
    for (const [d, k] of [['TAPON TANQUE GASOLINA', 'tapon'], ['FORRO DE TANQUE', 'forro'], ['COVER DE TANQUE', 'cover'], ['SOPORTE DE TANQUE', 'soporte'], ['TANQUE POTE ACEITE AX100', 'tanque_aceite'], ['TANQUE GASOLINA AX100', 'tanque']]) expect(conceptoDeDescripcion(d).k).toBe(k);
    const r = await explorarAlternativas({ k: 'tanque', nombre: 'Tanque' }, { fuente: { buscar: buscarDe(ACCESORIOS) } });
    expect(r.realizada).toBe(true); expect(r.candidatos).toEqual([]);
    expect(r.descartados.map((d) => d.codigo).sort()).toEqual(['T-ACE', 'T-COV', 'T-FOR', 'T-SEN', 'T-SOP', 'T-TAP'].filter((c) => r.descartados.some((d) => d.codigo === c)).sort());
    expect(r.descartados.every((d) => /otra pieza|no es la pieza completa/.test(d.motivo))).toBe(true);
    const { r: t } = await conversar(['Necesito el tanque de una Zuma QX150', 'algo parecido que le sirva'], { filas: ACCESORIOS });
    expect(t.alternativas[0].candidatos).toEqual([]);
    expect(plano(t.texto)).toMatch(/no aparecio/); expect(plano(t.texto)).not.toMatch(/rd\$|\d{3,}/);
  });
});

describe('B4 — tanque parecido de otra moto, sin compatibilidad confirmada', () => {
  it('queda como candidato POR REVISAR para el vendedor; al cliente no se le nombra ni se le dice que sirve', async () => {
    const { r, turnos } = await conversar(['Necesito el tanque de una Zuma QX150', 'Si aparece uno similar que se le pueda adaptar también me funciona']);
    expect(turnos[1].preferencia).toMatchObject({ alternativa: 'adaptable', cambio: true });
    const alt = r.alternativas[0];
    expect(alt.cache).toBeFalsy(); // búsqueda NUEVA al aceptar (aunque la exacta dio cero)
    expect(alt.candidatos.map((c) => c.codigo)).toEqual(['T-AB1']); // el CX200 está agotado: descartado
    expect(alt.candidatos[0]).toMatchObject({ estado: 'por_verificar', existencia: 2, precio: 4000 });
    expect(alt.descartados.find((d) => d.codigo === 'T-CX1').motivo).toBe('agotado');
    const t = plano(r.texto);
    expect(t).not.toMatch(/t-ab1|ab100|4,?000|rd\$/); expect(t).not.toMatch(/\b(?:le sirve|te sirve|es compatible|le queda)\b/);
    expect(t).toMatch(/otras motos/); expect(t).toMatch(/foto de los soportes/);
    expect(r.decision).toBe('derivar');
    // Auditoría: escenario H con la búsqueda nueva y los candidatos por revisar.
    const a = auditoriaBusqueda({ ...r, accion: r.decision, estado: { motor: r.estado } });
    expect(a.escenarios).toContain('H'); expect(a.consultas_alternativas).toBeGreaterThan(0);
    expect(a.alternativas[0].candidatos).toEqual([{ codigo: 'T-AB1', existencia: 2, estado: 'por_verificar' }]);
    expect(a.moto).toMatchObject({ marca_dicha: 'Zuma', modelo_dicho: 'QX150', cc_inferido: true });
    // Propuesta de aprendizaje con los códigos reales encontrados, pendiente de aprobación humana.
    const ap = aprendizajeDe({ ...r, accion: r.decision, estado: { motor: r.estado } }, []);
    const p = ap.find((x) => x.tipo === 'producto_no_encontrado');
    expect(p.detalle.pregunta).toMatch(/acepta una alternativa adaptable/); expect(p.detalle.pregunta).toMatch(/T-AB1/);
    expect(p.detalle.alternativas[0]).toMatchObject({ codigo: 'T-AB1', estado: 'por_verificar' });
  });
  it('repetir la aceptación dentro de 10 minutos reutiliza la búsqueda (sin consultas nuevas) y no repite el párrafo', async () => {
    const { turnos, log } = await conversar(['Necesito el tanque de una Zuma QX150', 'algo similar me sirve', 'aunque no sea original, algo parecido']);
    const n = log.length;
    expect(turnos[2].alternativas[0].cache).toBe(true);
    expect(turnos[2].rendimiento.consultas).toBe(0);
    expect(turnos[2].texto).not.toBe(turnos[1].texto);
    expect(n).toBe(log.length);
  });
  it('«sí» a «¿te sirve uno parecido de otra moto?» es aceptarlo; un «sí» sin pregunta pendiente no confirma nada', async () => {
    const a = await conversar(['Necesito el tanque de una Zuma QX150', 'si']);
    expect(plano(a.turnos[0].texto)).toMatch(/si te sirve uno parecido de otra moto/);
    expect(a.r.alternativas?.length).toBe(1);
    expect(a.estado.preferencias.fuente).toMatch(/sí a la oferta/);
    const b = await conversar(['Necesito el tanque de una Zuma QX150', 'algo parecido me sirve', 'si']);
    expect(b.r.decision).toBe('omitir');
  });
});

describe('B5 — derivación previa + información nueva: la intervención se actualiza, no se duplica', () => {
  const base = { tenant: E, conversacion: 'c-323', compromisos: [], historial: [] };
  const novedad = { clave: 'alternativas-tanque', datos: { pieza: 'Tanque', candidatos_por_revisar: [{ codigo: 'T-AB1', estado: 'por_verificar' }] } };
  it('misma intervención, un solo aviso de actualización, idempotente al repetir', () => {
    const d1 = decidirIntervencion({ ...base, casos: [], accion: 'derivar', intencion: 'producto', texto: 'necesito el tanque', ahora: 1000 });
    expect(d1.aviso.evento).toBe('inicio');
    const d2 = decidirIntervencion({ ...base, casos: d1.casos, accion: 'derivar', intencion: 'producto', texto: 'si aparece uno similar me funciona', ahora: 2000, novedad });
    expect(d2.intervencion.id).toBe(d1.intervencion.id); expect(d2.intervencion.nueva).toBe(false); expect(d2.intervencion.actualizada).toBe(true);
    expect(d2.aviso).toMatchObject({ evento: 'actualizacion-alternativas-tanque', actualizacion: 'alternativas-tanque' });
    expect(d2.aviso.datos.candidatos_por_revisar[0].codigo).toBe('T-AB1');
    expect(d2.casos.length).toBe(1);
    const d3 = decidirIntervencion({ ...base, casos: d2.casos, accion: 'derivar', intencion: 'producto', texto: 'algo parecido', ahora: 3000, novedad });
    expect(d3.aviso).toBeNull(); expect(d3.casos.length).toBe(1); expect(d3.casos[0].avisos.length).toBe(2);
    // Mismo id de aviso si se reintenta el turno (sin aviso nuevo): idempotencia por id.
    const d2b = decidirIntervencion({ ...base, casos: d1.casos, accion: 'derivar', intencion: 'producto', texto: 'x', ahora: 2000, novedad });
    expect(d2b.aviso.id).toBe(d2.aviso.id);
  });
  it('si un vendedor ya lo atiende: se agregan los datos, sin aviso (control humano)', () => {
    const d1 = decidirIntervencion({ ...base, casos: [], accion: 'derivar', intencion: 'producto', texto: 'necesito el tanque', ahora: 1000 });
    const hist = [{ quien: 'vendedor', texto: 'déjame ver', cuando: 1500 }];
    const d2 = decidirIntervencion({ ...base, historial: hist, casos: d1.casos, accion: 'derivar', intencion: 'producto', texto: 'algo similar me sirve', ahora: 2000, novedad });
    expect(d2.aviso).toBeNull(); expect(d2.intervencion.actualizada).toBe(true); expect(d2.casos[0].datos.pieza).toBe('Tanque');
  });
  it('el supervisor no deja despachar la novedad con «el equipo ya está avisado»', () => {
    const ficha = { motocicleta: { modelo: null, modelo_dicho: 'QX150' }, compromisos: [], conversacion: {} };
    const ctx = { textoCliente: 'si aparece uno similar me funciona', novedad: true, intervencionAbierta: true, avisoNuevo: true };
    const malo = supervisarTurno({ redaccion: { accion: 'responder', respuesta: 'Entendido. El equipo ya está avisado.', afirmaciones: [] }, interpretacion: { intencion: 'producto' }, ficha, evidencias: [], contexto: ctx });
    expect(malo.bloqueos.some((b) => /información nueva/.test(b.motivo))).toBe(true);
    const bueno = supervisarTurno({ redaccion: { accion: 'derivar', respuesta: 'No encontré el tanque exacto. Hay algunos de otras motos que el equipo tiene que comparar con el tuyo.', afirmaciones: [] }, interpretacion: { intencion: 'producto' }, ficha, evidencias: [], contexto: ctx });
    expect(bueno.bloqueos.some((b) => /información nueva/.test(b.motivo))).toBe(false);
  });
  it('un «sí» suelto sin pregunta pendiente no se deriva ni se contesta con otra pregunta', () => {
    const ficha = { motocicleta: {}, compromisos: [], conversacion: {} };
    const s = supervisarTurno({ redaccion: { accion: 'derivar', respuesta: 'Perfecto, el equipo ya está avisado.', afirmaciones: [] }, interpretacion: { intencion: 'otro' }, ficha, evidencias: [], contexto: { textoCliente: 'Si', afirmacionSuelta: true } });
    expect(s.bloqueos.some((b) => /solo dijo «sí»/.test(b.motivo))).toBe(true);
  });
});

describe('Memoria de la moto: revisión final y supervisor (caso real: bloqueo falso y pregunta que pasó)', () => {
  const hist = [{ quien: 'cliente', texto: 'Haojue kA150' }];
  it('afirmar la moto ya dada no es preguntarla; pedir que la confirme sí', () => {
    expect(revisarAntesDeEnviar({ texto: 'Gracias, ya tengo la marca y el modelo: Haojue KA150. ¿Me confirmas el año?', historial: hist }).ok).toBe(true);
    expect(revisarAntesDeEnviar({ texto: '¿Me confirmas si la marca es Haojue para buscarte el tanque?', historial: hist })).toMatchObject({ ok: false, tipo: 'repite_moto' });
    expect(revisarAntesDeEnviar({ texto: '¿De qué marca es tu moto?', historial: hist }).ok).toBe(false);
  });
  it('el supervisor reconoce la moto declarada que no está en el catálogo', () => {
    const ficha = { motocicleta: { marca: null, modelo: null, modelo_dicho: 'KA150', marca_dicha: 'Haojue', texto: 'Haojue KA150' }, compromisos: [], conversacion: {} };
    const s = supervisarTurno({ redaccion: { accion: 'aclarar', respuesta: '¿Me confirmas si la marca es Haojue?', afirmaciones: [] }, interpretacion: { intencion: 'producto' }, ficha, evidencias: [], contexto: { textoCliente: 'ese es la foto' } });
    expect(s.bloqueos.some((b) => /ya dijo la moto/.test(b.motivo))).toBe(true);
    const ok = supervisarTurno({ redaccion: { accion: 'derivar', respuesta: 'Tengo la Haojue KA150 anotada; no encontré el tanque exacto.', afirmaciones: [] }, interpretacion: { intencion: 'producto' }, ficha, evidencias: [], contexto: { textoCliente: 'ese es la foto' } });
    expect(ok.bloqueos.some((b) => /ya dijo la moto/.test(b.motivo))).toBe(false);
  });
});

describe('B6 — regresión TVS 125: muela → horquilla conserva la pieza activa (sintético)', () => {
  const F = [
    fila('M-A', 'MUELA GANCHO FRESA (A) STRYKER/SPORT100 TVS', 3, 400, 'TVS', 'STRYKER 125'),
    fila('H-T', 'HORQUILLA DEL TIMON TVS', 3, 900, 'TVS', 'STRYKER 125'),
  ];
  it('«¿pero tienen la orquillas?» busca la horquilla de cambios; la del timón es otra pieza; no vuelve a la muela', async () => {
    const { r, estado } = await conversar(['Necesito una pieza de un motor tvs', 'La muera del selector de lo cambio', 'Si', 'Pero ustedes tienen la orquillas'], { filas: F });
    expect(plano(r.texto)).toMatch(/^busque la horquilla de cambios/);
    expect(r.cotizacion.lineas.find((l) => l.k === 'horquilla_cambio')).toMatchObject({ pieza_activa: true });
    expect(estado.moto.marca).toBe('TVS');
    expect(r.alternativas).toBeUndefined();
  });
});
