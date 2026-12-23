// Luna 2.9.2.5-B — corre los 20 ciegos (congelados antes de correrlos). Sin red, sin IA.
//   node scripts/luna31/ciegos-b20.mjs → docs/evidencias/luna31/privacidad-ciegos-b20.json
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CIEGOS_B } from './casos-ciegos-b20.mjs';
import { clasificarContexto, VERSION_CONTEXTO } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
const AHORA = Date.parse('2026-12-23T15:00:00Z'), quien = { c: 'cliente', l: 'luna', v: 'vendedor' };
mkdirSync('docs/evidencias/luna31', { recursive: true });
const huella = createHash('sha256').update(readFileSync(new URL('./casos-ciegos-b20.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const filas = CIEGOS_B.map((k) => {
  const r = clasificarContexto({ texto: k.t, historial: k.h.map(([q, texto, min]) => ({ quien: quien[q], texto, tipo: 'text', cuando: AHORA - min * 60e3 })), ahora: AHORA });
  const final = r.decision === 'comercial' ? 'comercial' : 'no_responder';
  return { id: k.id, grupo: k.grupo, texto_sintetico: k.t, categoria: r.categoria, senales: r.senales, final, esperado: k.esperado, ok: final === k.esperado };
});
const m = { total: filas.length, aciertos: filas.filter((f) => f.ok).length,
  personales_que_llegarian_al_motor: filas.filter((f) => f.esperado !== 'comercial' && f.final === 'comercial').length,
  comerciales_omitidas_por_error: filas.filter((f) => f.esperado === 'comercial' && f.final !== 'comercial').length };
const arch = process.argv.includes('--corrida1') ? 'privacidad-ciegos-b20-corrida1.json' : 'privacidad-ciegos-b20.json';
writeFileSync('docs/evidencias/luna31/' + arch, JSON.stringify({ version_contexto: VERSION_CONTEXTO, huella_casos: huella,
  nota: 'escritos después del ajuste de 2.9.2.5-B y congelados (commit propio) antes de correrlos; sintéticos', metricas: m, filas }, null, 2) + '\n');
console.log(arch, JSON.stringify(m));
for (const f of filas.filter((x) => !x.ok)) console.log('FALLO', f.id, f.esperado, '→', f.final, f.categoria, f.senales.join(','), f.texto_sintetico);
