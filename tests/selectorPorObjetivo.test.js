// Selector por objetivo (prueba del 05/12/2026). Datos de prueba: sin chats, teléfonos
// ni datos de otras empresas. Cada bloque es un criterio de aceptación.
import { describe, expect, it } from 'vitest';
import { compararSelectores, ESTADO_INICIAL, evidencia, memoriaDe, proponerCupos, reducirComparador, seleccionActual } from '../src/lib/selectorPorObjetivo.js';
import { readFileSync } from 'node:fs';

const T = 'empresa-1';
const OTRA = 'empresa-2';
const AHORA = '2026-12-05T12:00:00Z';
const HOY = '2026-12-05';
const RANGOS = [
  { nombre: 'RD$100–500', desde: 100, hasta: 500, objetivo: 'interaccion' },
  { nombre: 'RD$501–1,000', desde: 500.01, hasta: 1000, objetivo: 'venta' },
  { nombre: 'Más de RD$1,000', desde: 1000.01, hasta: null, objetivo: 'educativo' },
];
const pieza = (id, precio, extra = {}) => ({ id, codigo: id.toUpperCase(), descripcion: `PIEZA ${id}`, precio, costo: precio * 0.7, existencia: 3, imagen_url: 'x.jpg', vendidos_30d: 0, cajon: 'buen_margen', ...extra });

describe('1. memoria: descarte comercial y "No promocionar"', () => {
  const cands = [pieza('caja', 300, { vendidos_30d: 2 })];
  const sen = { caja: { modelos: 5 } };
  const descarte = [{ tenant_id: T, producto_id: 'caja', tipo: 'comercial', cuando: '2026-12-03T15:00:00Z', fecha: '2026-12-03', motivo: 'No se vende por redes' }];
  it('descartada hace 2 días no aparece como nueva, y se dice por qué', () => {
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: cands, senales: sen, memoria: descarte, tenantId: T, ahora: AHORA, hoy: HOY });
    expect(c.pieza).toBeNull();
    expect(c.excluidas[0].motivo).toMatch(/No se vende por redes.*Pausa hasta el 2026-12-10/);
  });
  it('pasada la pausa vuelve, si sigue siendo elegible', () => {
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: cands, senales: sen, memoria: descarte, tenantId: T, ahora: '2026-12-11T12:00:00Z', hoy: '2026-12-11' });
    expect(c.pieza?.id).toBe('caja');
  });
  it('pasada la pausa NO vuelve si ya no es elegible (sin existencia)', () => {
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: [{ ...cands[0], existencia: 0 }], senales: sen, memoria: descarte, tenantId: T, ahora: '2026-12-11T12:00:00Z' });
    expect(c.pieza).toBeNull();
    expect(c.excluidas[0].motivo).toBe('Sin existencia');
  });
  it('la pausa cuenta desde la decisión, no desde el día de la propuesta (borrador del 27/11 rechazado el 03/12)', () => {
    const mem = [{ tenant_id: T, producto_id: 'caja', tipo: 'rechazo_borrador', fecha: '2026-11-27', cuando: '2026-12-03T13:05:00Z', motivo: 'El dueño rechazó el borrador (sin comentario)' }];
    const m = memoriaDe('caja', mem, { tenantId: T, ahora: AHORA, pausarRechazoBorrador: true });
    expect(m.excluida).toBe(true);
    expect(m.motivo).toBe('El dueño rechazó el borrador (sin comentario) el 2026-12-03 (propuesta del 2026-11-27). Pausa hasta el 2026-12-10.');
  });
  it('"No promocionar" se respeta siempre', () => {
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: cands, senales: sen, noPromocionar: ['caja'], tenantId: T, ahora: AHORA });
    expect(c.pieza).toBeNull();
    expect(c.excluidas[0].motivo).toMatch(/No promocionar/);
  });
  it('borrador rechazado sin comentario (caso caja 2759) NO es descarte comercial: por defecto no pausa, queda la nota', () => {
    const rech = [{ tenant_id: T, producto_id: 'caja', tipo: 'rechazo_borrador', cuando: '2026-12-03T15:00:00Z', fecha: '2026-12-03', motivo: 'El dueño rechazó el borrador (sin comentario)' }];
    const m = memoriaDe('caja', rech, { tenantId: T, ahora: AHORA });
    expect(m.excluida).toBe(false);
    expect(m.notas.map((n) => n.motivo)).toEqual(['El dueño rechazó el borrador (sin comentario)']);
    // Si el dueño decide que un rechazo sí pausa la pieza:
    expect(memoriaDe('caja', rech, { tenantId: T, ahora: AHORA, pausarRechazoBorrador: true }).excluida).toBe(true);
  });
});

describe('2. fallo técnico y cancelado sin motivo', () => {
  const cands = [pieza('caja', 300, { vendidos_30d: 2 })];
  const sen = { caja: { modelos: 5 } };
  it('fallo técnico NO es descarte; si fue hoy, se reintenta ese trabajo (no otro encargo)', () => {
    const mem = [{ tenant_id: T, producto_id: 'caja', tipo: 'tecnico', cuando: '2026-12-05T10:00:00Z', fecha: HOY, trabajo_id: 'w1', reintentable: true, motivo: 'Falló al preparar el arte: OpenAI 429' }];
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: cands, senales: sen, memoria: mem, tenantId: T, ahora: AHORA, hoy: HOY });
    expect(c.pieza?.id).toBe('caja');
    expect(c.accion).toEqual({ tipo: 'reintentar', trabajo_id: 'w1' });
  });
  it('trabajo cancelado (no reintentable) se manda a revisar, tampoco se encarga otro', () => {
    const mem = [{ tenant_id: T, producto_id: 'caja', tipo: 'tecnico', cuando: '2026-12-05T10:00:00Z', fecha: HOY, trabajo_id: 'w1', reintentable: false, motivo: 'x' }];
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: cands, senales: sen, memoria: mem, tenantId: T, ahora: AHORA, hoy: HOY });
    expect(c.accion).toEqual({ tipo: 'revisar_trabajo', trabajo_id: 'w1' });
  });
  it('fallo técnico de otro día: se encarga normal y queda la nota', () => {
    const mem = [{ tenant_id: T, producto_id: 'caja', tipo: 'tecnico', cuando: '2026-11-23T10:00:00Z', fecha: '2026-11-23', trabajo_id: 'w0', motivo: 'Falló al preparar el arte: OpenAI 429' }];
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: cands, senales: sen, memoria: mem, tenantId: T, ahora: AHORA, hoy: HOY });
    expect(c.accion.tipo).toBe('encargar');
    expect(c.notas[0]).toMatch(/OpenAI 429/);
  });
  it('cancelado sin motivo queda sin clasificar: ni pausa ni rechazo', () => {
    const mem = [{ tenant_id: T, producto_id: 'caja', tipo: 'sin_determinar', cuando: '2026-12-04T10:00:00Z', fecha: '2026-12-04', motivo: 'Cancelado sin motivo guardado' }];
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: cands, senales: sen, memoria: mem, tenantId: T, ahora: AHORA, hoy: HOY });
    expect(c.pieza?.id).toBe('caja');
    expect(c.notas).toEqual(['Cancelado sin motivo guardado']);
  });
});

describe('3. patrón del 05/12: tres fotos recientes contra candidatos con señales distintas', () => {
  // Producción: las tres "Le acabas de poner foto" van delante (cajón foto_nueva).
  const cands = [
    pieza('foto1', 300, { cajon: 'foto_nueva', razon: 'Le acabas de poner foto.' }),
    pieza('foto2', 800, { cajon: 'foto_nueva', razon: 'Le acabas de poner foto.' }),
    pieza('foto3', 1500, { cajon: 'foto_nueva', razon: 'Le acabas de poner foto.' }),
    pieza('cable', 250, { cajon: 'mas_vendidos' }),            // sirve a muchas motos
    pieza('banda', 700, { cajon: 'mas_vendidos', vendidos_30d: 9 }), // se vende y deja
    pieza('cigue', 2500, { cajon: 'buen_margen' }),            // sirve a 2 modelos (+ salió en sugerencias)
  ];
  const sen = { cable: { modelos: 12 }, cigue: { sugerencias_30d: 4, modelos: 2 } };
  it('hoy: las tres por foto; propuesta: una pieza distinta por objetivo, cada una con su evidencia', () => {
    const hoy = seleccionActual({ rangos: RANGOS, candidatos: cands });
    expect(hoy.map((h) => h.pieza.id)).toEqual(['foto1', 'foto2', 'foto3']);
    const prop = proponerCupos({ rangos: RANGOS, candidatos: cands, senales: sen, tenantId: T, ahora: AHORA, hoy: HOY });
    expect(prop.map((p) => p.pieza?.id)).toEqual(['cable', 'banda', 'cigue']);
    expect(prop.map((p) => p.disparador)).toEqual(['compatibilidad', 'ventas', 'compatibilidad']);
    expect(prop[1].evidencia.join(' ')).toMatch(/9 vendidos.*te deja RD\$210/);
  });
  it('cambiar el objetivo del cupo cambia la pieza, no solo la etiqueta', () => {
    const r = { nombre: 'RD$100–500', desde: 100, hasta: 500 };
    const c2 = [pieza('cable', 250, { vendidos_30d: 0 }), pieza('vende', 300, { vendidos_30d: 6 })];
    const s2 = { cable: { modelos: 12 }, vende: { modelos: 1 } };
    expect(proponerCupos({ rangos: [{ ...r, objetivo: 'venta' }], candidatos: c2, senales: s2 })[0].pieza.id).toBe('vende');
    expect(proponerCupos({ rangos: [{ ...r, objetivo: 'interaccion' }], candidatos: c2, senales: s2 })[0].pieza.id).toBe('cable');
  });
  it('la foto ayuda en venta pero no decide', () => {
    const conFoto = evidencia(pieza('a', 500, { vendidos_30d: 1, cajon: 'foto_nueva' }), 'venta');
    const vende = evidencia(pieza('b', 500, { vendidos_30d: 3 }), 'venta');
    expect(vende.puntos).toBeGreaterThan(conFoto.puntos);
    expect(evidencia(pieza('c', 500, { cajon: 'foto_nueva' }), 'venta')).toBeNull(); // foto sola, sin demanda
  });
  it('los tres cupos no salen por el mismo disparador si hay otra opción con evidencia', () => {
    const rs = RANGOS.map((r) => ({ ...r, objetivo: 'venta' }));
    const c3 = [pieza('v1', 300, { vendidos_30d: 5 }), pieza('v2', 800, { vendidos_30d: 5 }), pieza('p2', 900, { vendidos_30d: 0 }), pieza('v3', 1500, { vendidos_30d: 5 })];
    const s3 = { p2: { pedidos_30d: 4 } };
    const prop = proponerCupos({ rangos: rs, candidatos: c3, senales: s3 });
    expect(new Set(prop.map((p) => p.disparador)).size).toBeGreaterThan(1);
  });
});

describe('4. faltan evidencia, existencia o foto', () => {
  it('cupo vacío con el motivo, sin evidencia inventada', () => {
    const [c] = proponerCupos({ rangos: [RANGOS[2]], candidatos: [pieza('x', 2000)], senales: { x: { modelos: 1 } } });
    expect(c.pieza).toBeNull();
    expect(c.motivoVacio).toMatch(/Ninguna pieza del rango tiene evidencia para educativo \(1 sin datos/);
  });
  it('sin existencia y sin foto se explican', () => {
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: [pieza('a', 300, { existencia: 0 }), pieza('b', 300, { imagen_url: '' })], senales: {} });
    expect(c.excluidas.map((e) => e.motivo)).toEqual(['Sin existencia', 'Sin foto']);
    expect(c.motivoVacio).toBe('No queda pieza elegible en este rango.');
  });
  it('el comparador no quita la pieza de hoy: la muestra junto a la propuesta', () => {
    const datos = { tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [RANGOS[2]], candidatos: [pieza('x', 2000, { razon: 'Le acabas de poner foto.' })], senales: {} };
    const [fila] = compararSelectores(datos);
    expect(fila.actual.codigo).toBe('X');
    expect(fila.propuesta).toBeNull();
    expect(fila.motivoVacio).toBeTruthy();
  });
});

describe('5. empresa, plazos y solo lectura', () => {
  it('la memoria de otra empresa no cuenta', () => {
    const mem = [{ tenant_id: OTRA, producto_id: 'caja', tipo: 'comercial', cuando: '2026-12-04T10:00:00Z', fecha: '2026-12-04', motivo: 'de otra empresa' }];
    expect(memoriaDe('caja', mem, { tenantId: T, ahora: AHORA }).excluida).toBe(false);
  });
  it('no usa hechos posteriores al momento evaluado', () => {
    const mem = [{ tenant_id: T, producto_id: 'caja', tipo: 'comercial', cuando: '2026-12-06T10:00:00Z', fecha: '2026-12-06', motivo: 'futuro' }];
    expect(memoriaDe('caja', mem, { tenantId: T, ahora: AHORA }).excluida).toBe(false);
  });
  it('solo propone piezas que ya vienen en la lista de producción (60 días y demás filtros intactos)', () => {
    const cands = [pieza('a', 300, { vendidos_30d: 2 })];
    const prop = proponerCupos({ rangos: RANGOS, candidatos: cands, senales: { a: { modelos: 5 } } });
    for (const p of prop) if (p.pieza) expect(cands.map((c) => c.id)).toContain(p.pieza.id);
  });
  it('rango y precio mínimo de producción se respetan', () => {
    const [c] = proponerCupos({ rangos: [RANGOS[0]], precioMinimo: 400, candidatos: [pieza('barata', 150, { vendidos_30d: 5 })], senales: { barata: { modelos: 9 } } });
    expect(c.pieza).toBeNull();
  });
  it('el módulo no importa la base de datos ni nada que escriba', () => {
    const src = readFileSync(new URL('../src/lib/selectorPorObjetivo.js', import.meta.url), 'utf8');
    expect(src).not.toMatch(/^\s*import\b/m);
    expect(src).not.toMatch(/supabase|fetch\(|\.rpc\(/);
  });
});

describe('6. aprobación y reutilización no cambian', () => {
  it('sin candidata nueva, la de hoy sigue por reutilización y la propuesta no inventa un encargo', () => {
    const datos = { tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [RANGOS[1]], candidatos: [], senales: {} };
    const [fila] = compararSelectores(datos);
    // El camino de reutilización de producción no cambia; la comparación lo deja fuera.
    expect(fila.actual.razon).toMatch(/reutilización de publicaciones anteriores queda fuera de esta comparación/);
    expect(fila.propuesta).toBeNull();
  });
  it('lo ya elegido hoy por producción se muestra como real y la propuesta no lo repite en otro cupo', () => {
    const datos = {
      tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: RANGOS.slice(0, 2),
      elegidas_hoy: [{ rango: 'RD$100–500', producto_id: 'hoy1', codigo: 'HOY1', descripcion: 'PIEZA hoy1', nota: 'Le acabas de poner foto.' }],
      candidatos: [pieza('v', 700, { vendidos_30d: 4 })], senales: {},
    };
    const filas = compararSelectores(datos);
    expect(filas[0].actual).toMatchObject({ codigo: 'HOY1', real: true });
    expect(filas[1].propuesta.codigo).toBe('V');
  });
});

describe('1b. la vista previa dice por qué falta lo que producción ya sacó', () => {
  it('60 días, encargo de 14, No promocionar y ya elegida hoy salen con su motivo en su rango', () => {
    const fuera = [
      { id: 'p60', codigo: 'P60', descripcion: 'PIEZA p60', precio: 300, motivo: 'Mandada a publicar el 2026-11-20 (60 días)' },
      { id: 'e14', codigo: 'E14', descripcion: 'PIEZA e14', precio: 450, motivo: 'Encargo de arte del 2026-12-01 (14 días)' },
      { id: 'cara', codigo: 'CARA', descripcion: 'PIEZA cara', precio: 5000, motivo: 'No promocionar (permanente)' },
    ];
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: [], excluidasProduccion: fuera });
    expect(c.excluidas.map((e) => e.motivo)).toEqual([
      'Producción: Mandada a publicar el 2026-11-20 (60 días)',
      'Producción: Encargo de arte del 2026-12-01 (14 días)',
    ]);
    expect(c.pieza).toBeNull();
  });
  it('lo excluido por producción nunca se propone aunque tenga evidencia', () => {
    const fuera = [{ id: 'p60', codigo: 'P60', descripcion: 'PIEZA p60', precio: 300, motivo: 'Mandada a publicar el 2026-11-20 (60 días)' }];
    const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: [pieza('otra', 300, { vendidos_30d: 1 })], senales: { otra: { modelos: 4 } }, excluidasProduccion: fuera });
    expect(c.pieza.id).toBe('otra');
  });
  it('el comparador pasa las exclusiones de equipo_selector_datos', () => {
    const datos = { tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [RANGOS[0]], candidatos: [], senales: {},
      excluidas_produccion: [{ id: 'hoy', codigo: 'HOY', descripcion: 'x', precio: 200, motivo: 'Ya elegida hoy por la publicación diaria' }] };
    expect(compararSelectores(datos)[0].excluidas[0].motivo).toBe('Producción: Ya elegida hoy por la publicación diaria');
  });
});

// OJO: este bloque LEE el SQL; no ejecuta dos intentos reales. Afirmar que dos intentos
// no duplican exige correrlo en una base de prueba (no la hay: solo producción).
describe('3b. la clave que evita dos encargos sigue igual (lectura del SQL)', () => {
  // En producción lo garantiza la base (verificado el 05/12 leyendo las funciones vigentes):
  //  · _equipo_auto_encargar abre el trabajo con la clave promo-auto:<empresa>:<código>:<día>;
  //  · hermes.equipo_abrir_trabajo devuelve el trabajo existente si la clave ya está (duplicado);
  //  · equipo_mensajes_idem es ÚNICO (tenant_id, idempotency_key), aunque lleguen a la vez;
  //  · hermes.equipo_encargar_a no toca un encargo vivo (solo revive uno muerto = reintento).
  const sqlVigente = readFileSync(new URL('../sql/publicacion_diaria_objetivos.sql', import.meta.url), 'utf8');
  const migracion = readFileSync(new URL('../sql/equipo_selector_por_objetivo.sql', import.meta.url), 'utf8');
  it('la clave del encargo sigue siendo por empresa, código y día', () => {
    expect(sqlVigente).toMatch(/p_idempotency_key => 'promo-auto:' \|\| p_tenant::text \|\| ':' \|\| r\.codigo \|\| ':'\s*\|\| \(now\(\) AT TIME ZONE 'America\/Santo_Domingo'\)::date::text/);
  });
  const PRODUCCION = ['_equipo_auto_encargar', 'equipo_abrir_trabajo', 'equipo_encargar_a', '_equipo_auto_del_dia', '_equipo_candidatos_de',
    '_equipo_reusable', '_equipo_auto_avanzar', 'equipo_decidir', 'equipo_trabajo_accion', 'trg_equipo_auto_objetivo'];
  // String.raw: en una plantilla normal "\s" y "\b" se pierden y la expresión no detecta nada.
  const redefine = (sql, f) => new RegExp(String.raw`FUNCTION\s+(?:public|hermes)\.${f}\b`, 'i').test(sql);
  it('la comprobación sí detecta una redefinición (ficticia)', () => {
    expect(redefine('CREATE OR REPLACE FUNCTION public._equipo_auto_encargar(p uuid)', '_equipo_auto_encargar')).toBe(true);
    expect(redefine('create or replace function\n  hermes.equipo_abrir_trabajo(', 'equipo_abrir_trabajo')).toBe(true);
    expect(redefine('FUNCTION public._equipo_auto_encargar_v2(', '_equipo_auto_encargar')).toBe(false);
  });
  it('esta prueba no redefine nada del camino que encarga, elige, reutiliza o aprueba', () => {
    for (const f of PRODUCCION) expect(redefine(migracion, f)).toBe(false);
  });
  it('un fallo técnico de hoy propone reintentar o revisar ese trabajo, nunca encargar otro', () => {
    for (const reintentable of [true, false]) {
      const mem = [{ tenant_id: T, producto_id: 'caja', tipo: 'tecnico', cuando: '2026-12-05T10:00:00Z', fecha: HOY, trabajo_id: 'w1', reintentable, motivo: 'x' }];
      const [c] = proponerCupos({ rangos: [RANGOS[0]], candidatos: [pieza('caja', 300, { vendidos_30d: 2 })], senales: { caja: { modelos: 5 } }, memoria: mem, tenantId: T, ahora: AHORA, hoy: HOY });
      expect(c.accion.tipo).not.toBe('encargar');
      expect(c.accion.trabajo_id).toBe('w1');
    }
  });
});

describe('7. comparación válida frente a alternativas restantes', () => {
  const RV = { nombre: 'RD$501–1,000', desde: 500.01, hasta: 1000, objetivo: 'venta' };
  const base = { tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [RV], senales: {} };
  const A = pieza('a', 700, { cajon: 'mas_vendidos', vendidos_30d: 9 });
  const B = pieza('b', 800, { cajon: 'mas_vendidos', vendidos_30d: 2 });
  it('A/A: con la misma lista los dos escogen A y no se marca cambio', () => {
    const [f] = compararSelectores({ ...base, candidatos: [A, B] });
    expect(f.modo).toBe('comparacion');
    expect(f.actual.codigo).toBe('A');
    expect(f.propuesta.codigo).toBe('A');
    expect(f.cambia).toBe(false);
  });
  it('diferencia real sobre el mismo conjunto: producción toma la foto nueva, la propuesta la que se vende', () => {
    const F = pieza('f', 750, { cajon: 'foto_nueva' }); // primera en el orden de producción, sin demanda
    const [f] = compararSelectores({ ...base, candidatos: [F, A] });
    expect(f.actual.codigo).toBe('F');
    expect(f.propuesta.codigo).toBe('A');
    expect(f.cambia).toBe(true);
  });
  it('vista posterior: producción ya eligió A, solo queda B; se rotula «alternativas» y no pretende medir cambio', () => {
    const [f] = compararSelectores({ ...base, candidatos: [B],
      elegidas_hoy: [{ rango: RV.nombre, producto_id: 'a', codigo: 'A', descripcion: 'PIEZA a', nota: 'Gancho' }] });
    expect(f.modo).toBe('posterior');
    expect(f.actual).toMatchObject({ codigo: 'A', real: true });
    expect(f.alternativa.codigo).toBe('B');
    expect(f.propuesta).toBeNull();
    expect(f.cambia).toBeNull();
    expect(f.alternativa).not.toHaveProperty('accion');
  });
});

describe('8. señal indirecta de los chats', () => {
  it('código sugerido por el agente pero no pedido: no basta para Educativo ni para Conversación', () => {
    const c = pieza('alt', 2000);
    const s = { sugerencias_30d: 5, modelos: 0 };
    expect(evidencia(c, 'educativo', s)).toBeNull();
    expect(evidencia(c, 'interaccion', s)).toBeNull();
  });
  it('con compatibilidad del catálogo sí entra, y la sugerencia sale rotulada como complementaria', () => {
    const ev = evidencia(pieza('alt', 2000), 'educativo', { sugerencias_30d: 3, modelos: 4 });
    expect(ev.disparador).toBe('compatibilidad');
    expect(ev.lista.join(' ')).toMatch(/apareció entre las sugerencias del agente en 3 conversación\(es\) \(dato complementario\)/);
    expect(ev.lista.join(' ')).not.toMatch(/dudas reales|la preguntaron/);
  });
});

describe('9. fallo técnico de la elección real, con la forma real del JSON', () => {
  // Forma de equipo_selector_datos: la elegida de hoy NO está en candidatos (producción
  // la saca antes de puntuar); su fallo viene en memoria (_equipo_memoria_propuestas).
  const R0 = RANGOS[0];
  const datos = (reintentable) => ({
    ok: true, tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [R0],
    elegidas_hoy: [{ rango: R0.nombre, producto_id: 'a', objetivo: 'interaccion', codigo: 'A', descripcion: 'PIEZA a', nota: 'Le acabas de poner foto.', reuso: false }],
    candidatos: [pieza('b', 300)],
    memoria: [{ tenant_id: T, elegida_id: 'e1', producto_id: 'a', codigo: 'A', descripcion: 'PIEZA a', fecha: HOY, rango: R0.nombre,
      tipo: 'tecnico', cuando: '2026-12-05T09:31:00Z', trabajo_id: 'w-a', reintentable, motivo: 'Falló al preparar el arte: OpenAI 429' }],
    no_promocionar: [], excluidas_produccion: [{ id: 'a', codigo: 'A', descripcion: 'PIEZA a', precio: 300, motivo: 'Ya elegida hoy por la publicación diaria' }],
    senales: { b: { pedidos_30d: 0, sugerencias_30d: 0, modelos: 1 } },
  });
  it('el aviso del trabajo de A sale en la columna de la elección real, aparte de las alternativas y sin acción', () => {
    const [f] = compararSelectores(datos(true));
    expect(f.actual.aviso).toEqual({ trabajo_id: 'w-a', reintentable: true, motivo: 'Falló al preparar el arte: OpenAI 429' });
    expect(f.alternativa).toBeNull();
    expect(f.propuesta).toBeNull();
    expect(compararSelectores(datos(false))[0].actual.aviso.reintentable).toBe(false);
  });
  it('sin fallo hoy no hay aviso', () => {
    const d = datos(true);
    d.memoria = [];
    expect(compararSelectores(d)[0].actual.aviso).toBeNull();
  });
});

describe('10. ambos criterios sin pieza nueva', () => {
  it('no dice «coinciden»: marca «sin pieza nueva» y deja fuera la reutilización', () => {
    const datos = { tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [RANGOS[1]], candidatos: [], senales: {} };
    const [f] = compararSelectores(datos);
    expect(f.modo).toBe('comparacion');
    expect(f.sinPieza).toBe(true);
    expect(f.cambia).toBeNull();
    expect(f.actual.razon).toMatch(/reutilización .* queda fuera de esta comparación/);
  });
  it('si solo uno encuentra pieza, sí hay comparación (escogen distinto)', () => {
    const datos = { tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [RANGOS[1]], candidatos: [pieza('f', 700, { cajon: 'foto_nueva' })], senales: {} };
    const [f] = compararSelectores(datos);
    expect(f.sinPieza).toBe(false);
    expect(f.cambia).toBe(true);
  });
});

describe('11. flujo antes / después de que Hermes elija', () => {
  const RV = { nombre: 'RD$501–1,000', desde: 500.01, hasta: 1000, objetivo: 'venta' };
  const A = pieza('a', 700, { cajon: 'mas_vendidos', vendidos_30d: 9, razon: 'Gancho: se vende bien.' });
  const B = pieza('b', 800, { cajon: 'mas_vendidos', vendidos_30d: 2 });
  const antes = { ok: true, tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [RV], candidatos: [A, B], senales: {}, elegidas_hoy: [] };
  // Lo que devuelve la base después: A ya no está en candidatos y aparece en elegidas_hoy.
  const despues = { ...antes, candidatos: [B], elegidas_hoy: [{ rango: RV.nombre, producto_id: 'a', codigo: 'A', descripcion: 'PIEZA a', nota: 'Gancho: se vende bien.' }],
    excluidas_produccion: [{ id: 'a', codigo: 'A', descripcion: 'PIEZA a', precio: 700, motivo: 'Ya elegida hoy por la publicación diaria' }] };
  it('antes: comparación con la misma lista y el porqué de cada criterio', () => {
    const [f] = compararSelectores(antes);
    expect(f).toMatchObject({ modo: 'comparacion', cambia: false, sinPieza: false });
    expect(f.actual.razon).toBe('Gancho: se vende bien.');
    expect(f.propuesta.evidencia.join(' ')).toMatch(/9 vendidos en 30 días/);
  });
  it('después: elección real aparte, «alternativas restantes», sin coincidir ni diferir', () => {
    const [f] = compararSelectores(despues);
    expect(f).toMatchObject({ modo: 'posterior', cambia: null, propuesta: null });
    expect(f.actual).toMatchObject({ codigo: 'A', real: true, aviso: null });
    expect(f.alternativa.codigo).toBe('B');
    expect(f.excluidas.map((e) => e.motivo)).toContain('Producción: Ya elegida hoy por la publicación diaria');
  });
});

describe('12. estados de la pantalla: carga, error y falta de datos', () => {
  const datosOk = { ok: true, tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [RANGOS[1]], candidatos: [pieza('v', 700, { vendidos_30d: 3 })], senales: {} };
  const pedirYResponder = (s, resp) => {
    const s1 = reducirComparador(s, { tipo: 'pedir' });
    return [s1, reducirComparador(s1, { tipo: 'respuesta', pedido: s1.pedido, ...resp })];
  };
  it('carga fallida después de una exitosa: el resultado anterior desaparece', () => {
    const [, ok] = pedirYResponder(ESTADO_INICIAL, { data: datosOk });
    expect(ok.estado).toBe('listo');
    expect(ok.filas).toHaveLength(1);
    const [cargando, fallo] = pedirYResponder(ok, { error: { message: 'Failed to fetch' } });
    expect(cargando).toMatchObject({ estado: 'cargando', filas: null }); // mientras carga tampoco se ve lo viejo
    expect(fallo).toMatchObject({ estado: 'error', filas: null });
    expect(fallo.mensaje).toMatch(/No se pudo cargar la comparación: Failed to fetch/);
  });
  it('una respuesta vieja no pisa la nueva', () => {
    const s1 = reducirComparador(ESTADO_INICIAL, { tipo: 'pedir' });
    const s2 = reducirComparador(s1, { tipo: 'pedir' });
    expect(reducirComparador(s2, { tipo: 'respuesta', pedido: s1.pedido, data: datosOk })).toBe(s2);
  });
  it('sin configuración, sin cupos, sin permiso o sin instalar: mensaje claro y nada de filas', () => {
    expect(pedirYResponder(ESTADO_INICIAL, { data: { ok: false, motivo: 'sin publicación diaria configurada' } })[1])
      .toMatchObject({ estado: 'sin_datos', filas: null, mensaje: 'sin publicación diaria configurada' });
    expect(pedirYResponder(ESTADO_INICIAL, { data: { ...datosOk, rangos: [] } })[1]).toMatchObject({ estado: 'sin_datos', filas: null });
    expect(pedirYResponder(ESTADO_INICIAL, { error: { message: 'Este módulo es del dueño.' } })[1].mensaje).toBe('Esta vista es solo del dueño.');
    expect(pedirYResponder(ESTADO_INICIAL, { error: { message: 'Could not find the function public.equipo_selector_datos' } })[1].mensaje).toMatch(/todavía no está instalada/);
  });
  it('cerrar mientras carga descarta la respuesta que llegue después', () => {
    const s1 = reducirComparador(ESTADO_INICIAL, { tipo: 'pedir' });
    const c = reducirComparador(s1, { tipo: 'cerrar' });
    expect(reducirComparador(c, { tipo: 'respuesta', pedido: s1.pedido, data: datosOk }).estado).toBe('cerrado');
  });
});

describe('13. la pantalla no ofrece lo que no existe', () => {
  const ui = readFileSync(new URL('../src/components/equipo/ComparadorSelector.jsx', import.meta.url), 'utf8');
  it('solo lee equipo_selector_datos: no llama descartar, reintentar ni encargar', () => {
    expect(ui.match(/\.rpc\('([^']+)'/g)).toEqual([".rpc('equipo_selector_datos'"]);
    expect(ui).not.toMatch(/equipo_descartar_propuesta|equipo_trabajo_accion|reintentar\(|from\('|\.insert\(|\.update\(/);
  });
  it('no presenta un descarte comercial como disponible', () => {
    expect(ui).not.toMatch(/[Dd]escartar|[Dd]escarte comercial/);
  });
});

describe('14. cupo que Hermes ya decidió sin pieza (fila sin producto)', () => {
  // Forma real en producción: 17 filas en 30 días con producto_id null y nota «sin candidata…».
  const RV = { nombre: 'RD$501–1,000', desde: 500.01, hasta: 1000, objetivo: 'venta' };
  const datos = { ok: true, tenant_id: T, fecha: HOY, ahora: AHORA, precio_minimo: 100, rangos: [RV], senales: {},
    // Una foto nueva llegó DESPUÉS de que Hermes decidiera: no se puede presentar como «lo que escoge Hermes».
    candidatos: [pieza('f', 700, { cajon: 'foto_nueva', vendidos_30d: 3 })],
    elegidas_hoy: [{ rango: RV.nombre, producto_id: null, codigo: null, descripcion: null, nota: 'sin candidata en este rango (faltan fotos o ya salieron en 14 días)', reuso: false }] };
  it('es «posterior»: elección real sin pieza, la nueva va como alternativa y no se mide cambio', () => {
    const [f] = compararSelectores(datos);
    expect(f.modo).toBe('posterior');
    expect(f.cambia).toBeNull();
    expect(f.actual).toMatchObject({ codigo: null, real: true, aviso: null });
    expect(f.actual.razon).toMatch(/^Hermes no eligió pieza hoy: sin candidata en este rango/);
    expect(f.alternativa.codigo).toBe('F');
  });
  it('una reutilización con pieza se muestra como tal', () => {
    const d = { ...datos, elegidas_hoy: [{ rango: RV.nombre, producto_id: 'r', codigo: 'R', descripcion: 'PIEZA r', nota: 'Vuelve a salir', reuso: true }] };
    expect(compararSelectores(d)[0].actual.razon).toBe('Vuelve a salir (reutilizó una publicación anterior)');
  });
});
