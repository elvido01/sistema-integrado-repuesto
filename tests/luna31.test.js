// Luna 2.9.2.5-B + 3.1 — privacidad extra (falsos positivos de Codex, adjuntos por contexto) y conocimiento aprobado
// (índice, reglas por pieza y moto, compatibilidades). Todo sintético: ningún texto viene de una conversación real.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { clasificarContexto, adjuntoPermitido } from '../supabase/functions/_shared/luna2925/contexto.mjs';
import { indiceConocimiento, conocimientoParaItem, compatDe, diccionarioDe, RELACIONES_REEMPLAZO } from '../supabase/functions/_shared/luna31/conocimiento.mjs';
import { normalizar, unirDiccionario } from '../supabase/functions/_shared/luna29/diccionario.mjs';
import { CASOS_B, ADJUNTOS_B } from '../scripts/luna31/casos-privacidad-b.mjs';
import { CIEGOS_B } from '../scripts/luna31/casos-ciegos-b20.mjs';

const T = Date.parse('2026-12-23T15:00:00Z');
const min = (m) => T - m * 60e3;
const decide = (texto, historial = [], extra = {}) => clasificarContexto({ texto, historial, ahora: T, ...extra }).decision;
const MORLA = '00000000-0000-0000-0000-000000000001';

describe('2.9.2.5-B: falsos positivos señalados por Codex', () => {
  it.each([
    'Mañana paso a buscarte en la moto',
    'Tengo la moto en el taller, recoge a los niños hoy',
  ])('%s → silencio', (t) => expect(decide(t)).toBe('silencio'));
  it.each([
    ['¿Tienen pastillas de freno para la CG150?', 'comercial'],
    ['Mañana paso a buscar las piezas que separé', 'comercial'],
    ['¿Hacen envíos a Santiago?', 'comercial'],
  ])('%s → %s', (t, e) => expect(decide(t)).toBe(e));
});

describe('2.9.2.5-B: casos congelados', () => {
  it('existen 42 + 20 casos', () => { expect(CASOS_B.length + ADJUNTOS_B.length).toBe(42); expect(CIEGOS_B.length).toBe(20); });
  it('la evidencia final de B y de los ciegos no trae fallos', () => {
    const b = JSON.parse(readFileSync('docs/evidencias/luna31/privacidad-b.json', 'utf8'));
    const z = JSON.parse(readFileSync('docs/evidencias/luna31/privacidad-ciegos-b20.json', 'utf8'));
    expect(b.metricas.aciertos).toBe(b.metricas.total);
    expect(z.metricas.aciertos).toBe(20);
  });
});

describe('2.9.2.5-B: adjuntos según contexto', () => {
  const pre = (x) => ({ existe: true, activo: true, protegido: false, modo: 'automatico', historial: [], adjuntos: 'conservador', ...x });
  it('contacto protegido: ni audio ni foto', () => {
    for (const modo of ['personal', 'interno', 'solo_humano']) for (const tipo of ['audio', 'image']) expect(adjuntoPermitido({ pre: pre({ protegido: true, fuente: 'contacto', modo }), tipo }).permitido).toBe(false);
  });
  it('lista privada con la capa encendida: no', () => expect(adjuntoPermitido({ pre: pre({ protegido: true, fuente: 'lista_privada' }), tipo: 'audio' }).permitido).toBe(false));
  it('capa apagada (otras empresas): como siempre', () => expect(adjuntoPermitido({ pre: pre({ activo: false }), tipo: 'audio' }).permitido).toBe(true));
  it('foto después de que la tienda la pidió: sí', () => {
    const h = [{ quien: 'vendedor', texto: 'Mándame una foto de la pieza', cuando: min(5) }];
    expect(adjuntoPermitido({ pre: pre({ historial: h }), tipo: 'image', ahora: T }).permitido).toBe(true);
  });
  it('foto después de charla personal: no', () => {
    const h = [{ quien: 'cliente', texto: 'Mañana paso a buscarte en la moto', cuando: min(5) }];
    expect(adjuntoPermitido({ pre: pre({ historial: h }), tipo: 'image', ahora: T }).permitido).toBe(false);
  });
  it('política estricta: contacto nuevo sin texto no pasa; conservadora sí', () => {
    expect(clasificarContexto({ texto: '', tipo: 'image', historial: [], ahora: T, adjuntos: 'estricto' }).decision).toBe('silencio');
    expect(clasificarContexto({ texto: '', tipo: 'image', historial: [], ahora: T, adjuntos: 'conservador' }).decision).toBe('comercial');
  });
});

describe('3.1: índice de conocimiento aprobado', () => {
  // 3.1.1: cada fila trae su aprobación humana (como la devuelve luna31_conocimiento_vigente).
  const AP = { aprobado_por: '22222222-2222-2222-2222-222222222222', aprobado_en: '2026-12-01T00:00:00Z' };
  const CP = { responsable: '22222222-2222-2222-2222-222222222222', validado_en: '2026-12-01T00:00:00Z', version: 1 };
  const E = (id, expresion, interpretacion, relacion = 'sinonimo_exacto', extra = {}) => ({ id, tenant_id: MORLA, tipo: 'expresion', estado: 'aprobada', version: 1, ...AP, datos: { expresion, interpretacion, relacion, ambito: 'pieza' }, ...extra });
  const ix = indiceConocimiento({
    conocimientos: [
      E('a', 'cerebro', 'cdi'), E('b', 'chivo', 'carburador', 'sinonimo_exacto', { estado: 'desactivada' }), E('c', 'chulo', 'cdi', 'sinonimo_exacto', { tenant_id: 'otra' }),
      E('d', 'tapa lateral', 'parrilla', 'componente_relacionado'), E('e', 'pana', 'goma', 'sinonimo_exacto', { estado: 'en_conflicto' }),
      { id: 'f', tenant_id: MORLA, tipo: 'familia', estado: 'aprobada', version: 1, ...AP, datos: { concepto: 'embrague', exigir: ['centro'], buscar: ['centro cloche'], regla: 'preguntar_variante', modelos: ['stryker 125'] } },
      { id: 'g', tenant_id: MORLA, tipo: 'asociacion', estado: 'aprobada', version: 1, ...AP, datos: { concepto: 'embrague', exigir: ['centro'], modelos: ['stryker 125'], productos: [{ codigo: '004022' }, { codigo: '005972' }], precio: 9 } },
      { id: 'h', tenant_id: MORLA, tipo: 'moto', estado: 'aprobada', version: 1, ...AP, datos: { marca: 'tvs', modelo: 'stryker 125', alias: ['striker'] } },
    ],
    compatibilidades: [
      { id: 'k1', tenant_id: MORLA, ...CP, estado: 'aprobada', codigo: '005972', modelo: 'STRYKER 125', relacion: 'compatible' },
      { id: 'k2', tenant_id: MORLA, ...CP, estado: 'pendiente', codigo: '004022', modelo: 'STRYKER 125', relacion: 'compatible' },
      { id: 'k3', tenant_id: MORLA, ...CP, estado: 'aprobada', codigo: 'X1', modelo: 'CG150', relacion: 'no_compatible' },
    ],
  }, { tenant: MORLA });

  it('solo lo aprobado, de la misma empresa y con relación que reemplaza', () => {
    const ids = diccionarioDe(ix).map((d) => d.conocimiento_id);
    expect(ids).toContain('a');
    for (const x of ['b', 'c', 'd', 'e']) expect(ids).not.toContain(x);
    expect([...RELACIONES_REEMPLAZO]).not.toContain('componente_relacionado');
  });
  it('el índice no guarda precios', () => expect(JSON.stringify(ix)).not.toMatch(/precio/));
  it('el sinónimo se aplica y deja rastro de qué conocimiento se usó', () => {
    const n = normalizar('tienes el cerebro de la platina', unirDiccionario(diccionarioDe(ix)));
    expect(n.texto).toMatch(/\bcdi\b/);
    expect(n.traza.some((t) => t.aplicado && t.conocimiento_id === 'a')).toBe(true);
  });
  it('Stryker: la regla aplica con «centro» y la moto correcta', () => {
    const k = conocimientoParaItem(ix, { k: 'embrague', frase: 'el centro del clutch para una stryker' }, { modelo: 'STRYKER 125' });
    expect(k.preguntarVariante).toBe(true);
    expect(k.codigos).toEqual(['004022', '005972']);
    expect(k.usados.map((x) => x.id).sort()).toEqual(['f', 'g']);
  });
  it('Stryker: no aplica a «disco de clutch» ni a otra moto', () => {
    expect(conocimientoParaItem(ix, { k: 'embrague', frase: 'el disco de clutch de la stryker' }, { modelo: 'STRYKER 125' })).toBeNull();
    expect(conocimientoParaItem(ix, { k: 'embrague', frase: 'el centro del clutch' }, { modelo: 'CG150' })).toBeNull();
  });
  it('compatibilidades: aprobada sí, pendiente no, «no compatible» se respeta', () => {
    expect(compatDe(ix, { codigo: '005972' }, { modelo: 'STRYKER 125' })?.relacion).toBe('compatible');
    expect(compatDe(ix, { codigo: '004022' }, { modelo: 'STRYKER 125' })).toBeNull();
    expect(compatDe(ix, { codigo: 'X1' }, { modelo: 'CG150' })?.relacion).toBe('no_compatible');
  });
});

describe('3.1: piezas del sistema', () => {
  const sql = readFileSync('sql/luna_31_aprendizaje.sql', 'utf8');
  it('la base rechaza precios y existencias como conocimiento', () => expect(sql).toMatch(/conocimientos_sin_precios check/));
  it('compatibilidad de seguridad exige evidencia', () => expect(sql).toMatch(/compat_critica_evidencia/));
  it('las conversaciones privadas no entran al aprendizaje', () => expect(sql).toMatch(/if luna_conocimiento\._privada\(new\.conversation_id\) then return new/));
  it('la recuperación se instala APAGADA', () => expect(sql).toMatch(/conocimiento_activo boolean not null default false/));
  it('el motor solo carga conocimiento si está encendido y nunca se cae por eso', () => {
    const p = readFileSync('supabase/functions/_shared/luna2924/produccion.mjs', 'utf8');
    expect(p).toMatch(/if \(kv\?\.activo\) conocimiento = indiceConocimiento/);
    expect(p).toMatch(/catch \{ conocimiento = null; sombra = null; \}/);
    // 3.1.1: en «sombra» el conocimiento NO entra al motor (solo se anota).
    expect(p).toMatch(/else if \(kv\?\.modo === 'sombra'\) sombra = indiceConocimiento/);
  });
  it('el conocimiento no toca instrucciones del modelo', () => {
    const k = readFileSync('supabase/functions/_shared/luna31/conocimiento.mjs', 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(k).not.toMatch(/fetch\(|openai|rpc\(|instrucciones|system/i);
  });
  it('la función de fotos usa almacén privado y URLs firmadas', () => {
    const f = readFileSync('supabase/functions/luna-aprendizaje/index.ts', 'utf8');
    expect(f).toMatch(/createSignedUrl\(ruta, 600\)/);
    expect(f).not.toMatch(/getPublicUrl/);
  });
});
