// Luna 2.9.2.5 — corre los 30 casos ciegos (congelados antes de ajustar). Sin red, sin IA, sin base.
//   node scripts/luna2925/ciegos30.mjs   → docs/evidencias/luna2925/privacidad-ciegos30.json
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { CIEGOS } from './casos-ciegos30.mjs';
import { clasificarContexto, VERSION_CONTEXTO } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
const AHORA = Date.parse('2026-12-23T15:00:00Z');
const quien = { c: 'cliente', l: 'luna', v: 'vendedor' };
const huella = createHash('sha256').update(readFileSync(new URL('./casos-ciegos30.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const filas = CIEGOS.map((k) => {
  const r = clasificarContexto({ texto: k.t, historial: k.h.map(([q, texto, min]) => ({ quien: quien[q], texto, tipo: 'text', cuando: AHORA - min * 60e3 })), ahora: AHORA });
  const final = r.decision === 'comercial' ? 'comercial' : 'no_responder';
  return { id: k.id, grupo: k.grupo, categoria: r.categoria, senales: r.senales, final, esperado: k.esperado, ok: final === k.esperado };
});
const m = { total: filas.length, aciertos: filas.filter((f) => f.ok).length,
  personales_que_llegarian_al_motor: filas.filter((f) => f.esperado !== 'comercial' && f.final === 'comercial').length,
  comerciales_omitidas_por_error: filas.filter((f) => f.esperado === 'comercial' && f.final !== 'comercial').length };
writeFileSync('docs/evidencias/luna2925/privacidad-ciegos30.json', JSON.stringify({ version_contexto: VERSION_CONTEXTO, huella_casos: huella,
  nota: 'casos escritos y congelados (commit b3b203f03) ANTES de ajustar el clasificador; corridos por primera vez después del ajuste', metricas: m, filas }, null, 2) + '\n');
console.log(JSON.stringify(m));
for (const f of filas.filter((x) => !x.ok)) console.log('FALLO', f.id, f.esperado, '→', f.final, f.categoria, f.senales.join(','));
