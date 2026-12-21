// Luna 2.9.2.3-D — la misma conversación, dos veces, debe producir peticiones IDÉNTICAS (si no, lo ya pagado se vuelve a cobrar).
// Usa respuestas simuladas; no hay red ni cobro. No toca las 20 inéditas.
import { correrConversacion } from '../luna2922/examen100.mjs';
import { proveedorGPT6LunaReal } from '../../supabase/functions/_shared/luna2923/proveedor.mjs';
import { conBorradorDelCaso, TODAS } from '../luna2923/criterios.mjs';
import { respuestaSimulada } from '../luna2923c/banco.mjs';
import { conversacionDe, CONV } from './criteriosD.mjs';
const usage = { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 0 } };
async function correr(id) {
  const { c, nueva } = conversacionDe(id), P = [];
  const transporte = async (p) => { P.push(JSON.stringify(p)); return { json: { model: 'gpt-6-luna', choices: [{ message: { content: JSON.stringify(respuestaSimulada(p)) }, finish_reason: 'stop' }], usage }, modelo: 'gpt-6-luna', usage, costo: { oficial: 0, conservador: 0 }, ms: 1 }; };
  await correrConversacion(c, 'D', nueva, { proveedor: () => conBorradorDelCaso(c, proveedorGPT6LunaReal({ autorizacion: true, transporte, empresa: { nombre: 'Repuestos Morla' } })) });
  return P;
}
const ids = [...TODAS, ...CONV.variantes].map((x) => x.c.id); let mal = 0, total = 0;
for (const id of ids) {
  const a = await correr(id); await new Promise((r) => setTimeout(r, 5)); const b = await correr(id); total += a.length;
  a.forEach((x, i) => { if (x === b[i]) return; if (mal++ < 6) { let k = 0; while (x[k] === b[i]?.[k]) k++; console.log(id, 'petición', i, '\n  1:', x.slice(Math.max(0, k - 90), k + 60), '\n  2:', b[i]?.slice(Math.max(0, k - 90), k + 60)); } });
}
console.log(`${total} peticiones, ${mal} cambian al repetir`);
process.exitCode = mal || !total ? 1 : 0;
