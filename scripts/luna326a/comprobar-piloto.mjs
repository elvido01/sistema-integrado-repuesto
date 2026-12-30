// Luna 3.2.6-A — ANTES de desplegar luna-laboratorio: ¿las 5 validaciones técnicas (piloto) saldrían íntegras de respuestas ya pagadas?
// Corre el piloto en esta PC con el código nuevo y busca cada petición en la caché del laboratorio (SOLO LECTURA). No llama a OpenAI.
import { sql } from '../luna2923c/nube.mjs';
import { UNIDADES, CORRER_PARA_PRUEBAS as CORRER, transporteNube } from '../../supabase/functions/luna-laboratorio/fuente/laboratorio.mjs';
let hay = 0; const faltan = [];
const rpc = async (n, p) => {
  if (n === 'luna_lab_reservar') { if (!/^[0-9a-f]{64}$/.test(p.p_clave)) throw new Error('clave rara');
    const v = (await sql(`select to_jsonb(x) r from (select respuesta, usage, modelo_respuesta modelo, meta from luna_lab.llamadas where clave = '${p.p_clave}' and estado = 'cobrada' limit 1) x`))[0]?.r;
    if (v) { hay++; return { estado: 'guardada', ...v }; } faltan.push(p.p_fase); return { estado: 'rechazada', motivo: 'no está en la caché' }; }
  if (n === 'luna_lab_avance' || n === 'luna_lab_aviso') return true;
  throw new Error('no permitido: ' + n);
};
const trabajo = { examen: 'x', trabajador: 'x', tenant: '00000000-0000-0000-0000-000000000001' }, red = { fetch: () => { throw new Error('sin red'); }, bloqueados: [] };
const V = {};
for (const clave of UNIDADES.piloto) { const s = await CORRER.conversacion({ clave, rpc, red, trabajo, transporte: transporteNube({ rpc, red, leerClave: () => '', trabajo, limiteMs: Date.now() + 6e5 }) }); V[clave] = s.veredicto; }
console.log(JSON.stringify({ en_cache: hay, faltan: faltan.length, veredictos: V })); if (faltan.length) process.exitCode = 1;
