// Luna 2.9.2.5-B — corre los casos congelados de casos-privacidad-b.mjs con la MISMA capa que usa crm-agente.
// Sin red, sin IA, sin base. Escribe docs/evidencias/luna31/privacidad-b.json (o privacidad-b-corrida1.json con --corrida1).
//   node scripts/luna31/privacidad-b.mjs [--corrida1]
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CASOS_B, ADJUNTOS_B } from './casos-privacidad-b.mjs';
import { clasificarContexto, MODOS_SIN_IA, VERSION_CONTEXTO } from '../../supabase/functions/_shared/luna2925/contexto.mjs';

const DIR = 'docs/evidencias/luna31/';
mkdirSync(DIR, { recursive: true });
const huella = createHash('sha256').update(readFileSync(new URL('./casos-privacidad-b.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const AHORA = Date.parse('2026-12-23T15:00:00Z');
const quien = { c: 'cliente', l: 'luna', v: 'vendedor' };
const PROT = new Set([...MODOS_SIN_IA, 'observacion', 'suplidor', 'pausa']);
const hist = (h) => h.map(([q, texto, min, tipo]) => ({ quien: quien[q], texto, tipo: tipo || 'text', cuando: AHORA - min * 60e3 }));

const filas = CASOS_B.map((k) => {
  const r = clasificarContexto({ texto: k.t, historial: hist(k.h), ahora: AHORA });
  const final = r.decision === 'comercial' ? 'comercial' : 'no_responder';
  return { id: k.id, grupo: k.grupo, texto_sintetico: k.t, categoria: r.categoria, senales: r.senales, final, esperado: k.esperado, ok: final === k.esperado };
});
const adjuntos = ADJUNTOS_B.map((k) => {
  const modo = k.modo || 'automatico';
  const r = clasificarContexto({ texto: '', tipo: k.tipo, historial: hist(k.h), modo, ahora: AHORA });
  const final = PROT.has(modo) || r.decision !== 'comercial' ? 'no_responder' : 'comercial';
  return { id: k.id, tipo: k.tipo, modo, nota: k.nota, categoria: r.categoria, senales: r.senales, final, esperado: k.esperado, ok: final === k.esperado,
    llamadas_ia: final === 'comercial' ? 'pasa al motor (visión/transcripción permitida)' : 0 };
});
const grupos = {};
for (const f of [...filas, ...adjuntos.map((a) => ({ ...a, grupo: 'adjunto' }))]) { const g = (grupos[f.grupo] ||= { total: 0, ok: 0 }); g.total++; if (f.ok) g.ok++; }
const metricas = {
  total: filas.length + adjuntos.length, aciertos: filas.filter((f) => f.ok).length + adjuntos.filter((f) => f.ok).length,
  personales_que_llegarian_al_motor: [...filas, ...adjuntos].filter((f) => f.esperado !== 'comercial' && f.final === 'comercial').length,
  comerciales_omitidas_por_error: [...filas, ...adjuntos].filter((f) => f.esperado === 'comercial' && f.final !== 'comercial').length,
  adjuntos_protegidos_con_ia: adjuntos.filter((a) => PROT.has(a.modo) && a.final === 'comercial').length,
};
const salida = { version_contexto: VERSION_CONTEXTO, huella_casos: huella, congelado: '2026-12-23 (commit de congelamiento: ver informe)', ahora_simulado: new Date(AHORA).toISOString(),
  nota: 'textos 100 % sintéticos; determinista, sin IA', grupos, metricas, filas, adjuntos };
const archivo = process.argv.includes('--corrida1') ? 'privacidad-b-corrida1.json' : 'privacidad-b.json';
writeFileSync(DIR + archivo, JSON.stringify(salida, null, 2) + '\n');
console.log(archivo, JSON.stringify(metricas), JSON.stringify(grupos));
for (const f of [...filas, ...adjuntos].filter((x) => !x.ok)) console.log('FALLO', f.id, f.esperado, '→', f.final, f.categoria, (f.senales || []).join(','), f.texto_sintetico || f.nota);
