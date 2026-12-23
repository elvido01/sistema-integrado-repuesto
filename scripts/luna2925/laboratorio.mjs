// Luna 2.9.2.5 — resultados del laboratorio (GPT-6 Luna real, Supabase) para el informe. SOLO LEE luna_lab.
// Compara la corrida de 2.9.2.5 con la última de 2.9.2.3-D/2.9.2.4 (misma batería congelada). Sin textos de clientes
// reales (las conversaciones del laboratorio son sintéticas). Escribe comercial100.json, ineditas20.json, regresion.json.
//   node scripts/luna2925/laboratorio.mjs [--paquete <huella-12>]
import { writeFileSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';

const DIR = 'docs/evidencias/luna2925/';
const i = process.argv.indexOf('--paquete');
const uno = async (q) => (await sql(`select (${q}) r`))[0].r;
const E = await uno(`select json_agg(json_build_object('codigo', codigo, 'tipo', tipo, 'estado', estado, 'aprobado', aprobado, 'huella', left(huella, 12), 'version', version_motor,
  'terminado', terminado_en, 'veredictos', (select json_object_agg(v, n) from (select coalesce(veredicto, estado) v, count(*) n from luna_lab.unidades u where u.examen_id = e.id group by 1) x),
  'criticas', (select count(*) from luna_lab.unidades u where u.examen_id = e.id and critica),
  'costo_usd', (select round(coalesce(sum(costo_usd), 0), 6) from luna_lab.llamadas l where l.examen_id = e.id),
  'llamadas', (select count(*) from luna_lab.llamadas l where l.examen_id = e.id)) order by codigo) from luna_lab.examenes e where tipo <> 'privada'`);
const paquete = i > 0 ? process.argv[i + 1] : E.filter((e) => e.estado === 'COMPLETADO').at(-1)?.huella;
const deEste = E.filter((e) => e.huella === paquete);
const antes = (tipo) => E.filter((e) => e.tipo === tipo && e.estado === 'COMPLETADO' && e.huella !== paquete && e.codigo >= 'EX-0032').at(-1) || null;
const unidades = async (codigo) => uno(`select json_agg(json_build_object('clave', clave, 'veredicto', veredicto, 'critica', critica) order by orden) from luna_lab.unidades u join luna_lab.examenes e on e.id = u.examen_id where e.codigo = '${codigo}'`);
const presupuesto = await uno(`select row_to_json(p) from luna_lab.presupuestos p`);
async function comparar(tipo) {
  const ahora = deEste.filter((e) => e.tipo === tipo).at(-1), previo = antes(tipo);
  if (!ahora) return { tipo, estado: 'NO EJECUTADO con este paquete' };
  const [ua, up] = await Promise.all([unidades(ahora.codigo), previo ? unidades(previo.codigo) : []]);
  const mp = new Map((up || []).map((u) => [u.clave, u.veredicto]));
  const cambios = (ua || []).filter((u) => mp.has(u.clave) && mp.get(u.clave) !== u.veredicto).map((u) => ({ caso: u.clave, antes: mp.get(u.clave), ahora: u.veredicto }));
  return { tipo, ahora, antes: previo, cambios_por_caso: cambios, no_aprobados: (ua || []).filter((u) => u.veredicto && u.veredicto !== 'APROBADA' && u.veredicto !== 'HECHO') };
}
const c100 = await comparar('examen100'), c20 = await comparar('examen20');
const otros = await Promise.all(['piloto', 'morla', 'envio830', 'variantes', 'memoria', 'verificacion'].map(comparar));
const costo = deEste.reduce((s, e) => s + Number(e.costo_usd || 0), 0);
const nota = 'Batería congelada (100 conversaciones / 417 turnos y 20 inéditas) con GPT-6 Luna real en el laboratorio de Supabase. El laboratorio reutiliza la respuesta de GPT cuando la consulta es idéntica (mismo prompt): por eso el costo puede ser ~0 y un resultado igual al anterior significa que esas conversaciones no cambiaron con 2.9.2.5. La capa de privacidad no corre en el laboratorio (corre antes, en crm-agente): se mide aparte en privacidad100.json.';
writeFileSync(DIR + 'comercial100.json', JSON.stringify({ paquete, nota, ...c100 }, null, 2) + '\n');
writeFileSync(DIR + 'ineditas20.json', JSON.stringify({ paquete, nota, ...c20 }, null, 2) + '\n');
writeFileSync(DIR + 'regresion.json', JSON.stringify({ paquete, nota, examenes_de_este_paquete: deEste, comparacion: [c100, c20, ...otros].map((c) => ({ tipo: c.tipo, ahora: c.ahora?.veredictos || c.estado, antes: c.antes?.veredictos || null,
  codigo_ahora: c.ahora?.codigo || null, codigo_antes: c.antes?.codigo || null, cambios_por_caso: c.cambios_por_caso || [] })), costo_paquete_usd: +costo.toFixed(6), presupuesto }, null, 2) + '\n');
console.log(JSON.stringify({ paquete, examenes: deEste.map((e) => `${e.codigo} ${e.tipo} ${JSON.stringify(e.veredictos)} US$${e.costo_usd}`), cambios100: c100.cambios_por_caso, cambios20: c20.cambios_por_caso, costo, presupuesto }, null, 1));
