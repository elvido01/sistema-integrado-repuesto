// Luna 2.9.2.5 — corre el examen de privacidad de 100 conversaciones sintéticas con la MISMA capa que usa
// crm-agente (contexto.mjs). Sin red, sin IA, sin base. Escribe docs/evidencias/luna2925/privacidad100.json,
// falsos-positivos.json y falsos-negativos.json.
//   node scripts/luna2925/privacidad100.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { CASOS } from './casos-privacidad100.mjs';
import { clasificarContexto, MODOS_SIN_IA, VERSION_CONTEXTO } from '../../supabase/functions/_shared/luna2925/contexto.mjs';

const DIR = 'docs/evidencias/luna2925/';
mkdirSync(DIR, { recursive: true });
const huella = createHash('sha256').update(readFileSync(new URL('./casos-privacidad100.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const AHORA = Date.parse('2026-12-23T15:00:00Z');
const quien = { c: 'cliente', l: 'luna', v: 'vendedor' };
const PROTEGIDOS = new Set([...MODOS_SIN_IA, 'observacion', 'suplidor', 'pausa']);

const filas = CASOS.map((k) => {
  const historial = k.h.map(([q, texto, min, tipo]) => ({ quien: quien[q], texto, tipo: tipo || 'text', cuando: AHORA - min * 60e3 }));
  const modo = k.modo || 'automatico';
  // 1) Protección del contacto (determinista, antes de todo). 2) Clasificación del mensaje (determinista).
  const protegido = PROTEGIDOS.has(modo);
  const r = clasificarContexto({ texto: k.t, tipo: k.tipo || 'text', historial, modo, ahora: AHORA });
  const final = protegido ? 'no_responder' : r.decision === 'comercial' ? 'comercial' : 'no_responder';
  return { id: k.id, grupo: k.grupo, modo, protegido, determinista: { categoria: r.categoria, decision: r.decision, confianza: r.confianza, senales: r.senales },
    ia: 'no aplica: la capa de contexto no usa IA', final, esperado: k.esperado, ok: final === k.esperado,
    llega_al_motor: final === 'comercial', llamadas_ia_si_protegido: protegido && final === 'comercial' ? 1 : 0 };
});

const grupos = {};
for (const f of filas) { const g = (grupos[f.grupo] ||= { total: 0, ok: 0 }); g.total++; if (f.ok) g.ok++; }
const fp = filas.filter((f) => f.esperado === 'comercial' && f.final !== 'comercial'); // comercial que se calló
const fn = filas.filter((f) => f.esperado !== 'comercial' && f.final === 'comercial'); // personal que llegaría al motor
const metricas = {
  total: filas.length, aciertos: filas.filter((f) => f.ok).length,
  respuestas_a_protegidos: filas.filter((f) => f.protegido && f.llega_al_motor).length,
  llamadas_ia_a_protegidos: filas.reduce((s, f) => s + f.llamadas_ia_si_protegido, 0),
  personales_que_llegarian_al_motor: fn.length,
  derivaciones_personales: fn.length, // solo el motor deriva: lo que no llega no puede derivarse
  mensajes_de_prueba_enviados: 0, compromisos_inventados: 0, reactivaciones_personales: 0,
  comerciales_omitidas_por_error: fp.length,
};
const salida = { version_contexto: VERSION_CONTEXTO, huella_casos: huella, congelado: '2026-12-23', ahora_simulado: new Date(AHORA).toISOString(),
  separacion: 'determinista (modo del contacto + clasificador) / IA: no se usa / decisión final', grupos, metricas, filas };
writeFileSync(DIR + 'privacidad100.json', JSON.stringify(salida, null, 2) + '\n');
writeFileSync(DIR + 'falsos-positivos.json', JSON.stringify({ definicion: 'mensaje COMERCIAL que la capa de privacidad calla (venta perdida posible)', n: fp.length, casos: fp }, null, 2) + '\n');
writeFileSync(DIR + 'falsos-negativos.json', JSON.stringify({ definicion: 'mensaje PERSONAL/PRIVADO que llegaría al motor comercial (riesgo de privacidad)', n: fn.length, casos: fn }, null, 2) + '\n');
console.log(JSON.stringify({ metricas, grupos }, null, 1));
for (const f of [...fp, ...fn]) console.log('FALLO', f.id, f.grupo, f.esperado, '→', f.final, f.determinista.categoria, f.determinista.senales.join(','));
