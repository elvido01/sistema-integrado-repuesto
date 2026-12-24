// Luna 3.1 — EXAMEN DE APRENDIZAJE: 54 consultas (51 + 3 de privacidad) sintéticas sobre el inventario REAL de Repuestos Morla (solo lectura).
//   A = motor sin conocimiento (como hoy en producción)      B = mismo motor con conocimiento DE PRUEBA (ids «lab-…»)
// El conocimiento de prueba vive SOLO en este archivo: no se escribe en la base ni en el banco comercial.
// Motor determinista (sin IA, sin costo). Cada caso declara qué debe pasar en B; se registra también si A lo cumplía.
//   node scripts/luna31/examen-aprendizaje.mjs        → docs/evidencias/luna31/examen-aprendizaje.json
import { writeFileSync } from 'node:fs';
import { conversar, fuente, consultasHechas, MORLA } from './inventario-lectura.mjs';
import { indiceConocimiento } from '../../supabase/functions/_shared/luna31/conocimiento.mjs';
import { clasificarContexto, adjuntoPermitido } from '../../supabase/functions/_shared/luna2925/contexto.mjs';

import { PRUEBA, examenAprendizaje, huellaCasos, HUELLA_CASOS_31 } from './casos-aprendizaje.mjs';
const IX = indiceConocimiento(PRUEBA, { tenant: MORLA });
const { CASOS, P, precioDe, lineas, texto, usados, mismo } = examenAprendizaje({ fuente });
if ((await huellaCasos()) !== HUELLA_CASOS_31) throw new Error('el bloque de casos cambió: no es el examen de 3.1');

P['004022'] = await precioDe('004022');
P['005972'] = await precioDe('005972');
const t0 = Date.now();
const res = [];
// Una lectura del inventario que falla (red) se vería como «no encontrado»: se repite el caso y se cuenta.
let reintentos = 0;
const falloLectura = (c) => (c.r.busquedas || []).some((b) => (b.niveles || []).some((n) => n.error || n.resultados == null));
async function correr(q, op) { for (let i = 0; ; i++) { const c = await conversar([q], op); if (!falloLectura(c) || i >= 3) return c; reintentos++; } }
for (const k of CASOS) {
  let a = await correr(k.q, {});
  let b = await correr(k.q, { conocimiento: IX });
  // Casos que deben salir IGUALES: si difieren, se repiten los dos (una lectura caída no se ve como error del motor).
  for (let i = 0; /mismo\(c, a\)/.test(String(k.ok)) && !mismo(b, a) && i < 2; i++) { reintentos++; a = await correr(k.q, {}); b = await correr(k.q, { conocimiento: IX }); }
  const ra = (() => { try { return !!k.ok(a, a); } catch { return false; } })();
  const rb = (() => { try { return !!k.ok(b, a); } catch { return false; } })();
  res.push({ id: k.id, grupo: k.grupo, consulta: k.q, espera: k.espera, A: { pasa: ra, decision: a.turnos.at(-1).decision, lineas: lineas(a), texto: texto(a).slice(0, 260) },
    B: { pasa: rb, decision: b.turnos.at(-1).decision, lineas: lineas(b), texto: texto(b).slice(0, 260), conocimiento_usado: usados(b) } });
}
// Privacidad con conocimiento encendido: nada cambia antes del motor (el conocimiento entra DESPUÉS de la capa de privacidad).
const priv = [
  { id: 'V1', caso: 'contacto personal escribe un pedido', ok: clasificarContexto({ texto: '¿Tiene el centro del clutch para una Stryker?', modo: 'personal' }).decision === 'silencio' },
  { id: 'V2', caso: 'solo atención humana', ok: clasificarContexto({ texto: 'la corona de la CG150', modo: 'solo_humano' }).decision === 'silencio' },
  { id: 'V3', caso: 'foto de contacto protegido', ok: adjuntoPermitido({ pre: { existe: true, protegido: true, fuente: 'contacto', modo: 'personal', activo: true }, tipo: 'image' }).permitido === false },
];
for (const v of priv) res.push({ id: v.id, grupo: 'Privacidad con conocimiento encendido', consulta: '(sintética)', espera: 'silencio / sin IA', A: { pasa: v.ok }, B: { pasa: v.ok } });

const pasanB = res.filter((r) => r.B.pasa).length, pasanA = res.filter((r) => r.A.pasa).length;
const grupos = {};
for (const r of res) { const g = (grupos[r.grupo] ||= { casos: 0, A: 0, B: 0 }); g.casos++; g.A += r.A.pasa ? 1 : 0; g.B += r.B.pasa ? 1 : 0; }
const out = { generado: new Date().toISOString(), tipo: 'motor determinista (sin IA, sin costo) sobre inventario REAL de Morla en solo lectura; conocimiento de prueba solo en memoria',
  costo_usd: 0, consultas_lectura: consultasHechas(), reintentos_por_lectura_fallida: reintentos, ms: Date.now() - t0, precios_hoy: P, total: res.length,
  A_sin_conocimiento: `${pasanA}/${res.length}`, B_con_conocimiento: `${pasanB}/${res.length}`,
  mejoraron: res.filter((r) => r.B.pasa && !r.A.pasa).map((r) => r.id), empeoraron: res.filter((r) => !r.B.pasa && r.A.pasa).map((r) => r.id), fallan_en_B: res.filter((r) => !r.B.pasa).map((r) => r.id),
  grupos, conocimiento_de_prueba: { filas: PRUEBA.conocimientos.length + PRUEBA.compatibilidades.length, en_indice: { diccionario: IX.diccionario.length, familias: IX.familias.length, asociaciones: IX.asociaciones.length, compat: IX.compat.length } },
  casos: res };
const salida = process.argv.find((a) => a.startsWith('--salida='))?.slice(9) || 'docs/evidencias/luna31/examen-aprendizaje.json';
out.huella_casos = HUELLA_CASOS_31; out.version_conocimiento = IX.version;
writeFileSync(salida, JSON.stringify(out, null, 2) + '\n');
console.log(`A ${pasanA}/${res.length} · B ${pasanB}/${res.length} · mejoraron ${out.mejoraron.length} · empeoraron ${out.empeoraron.join(',') || '0'} · fallan B: ${out.fallan_en_B.join(',') || 'ninguno'}`);
for (const r of res.filter((x) => !x.B.pasa)) console.log(r.id, r.consulta, '→', r.B.decision, JSON.stringify(r.B.lineas), r.B.texto.slice(0, 160), JSON.stringify(r.B.conocimiento_usado));
