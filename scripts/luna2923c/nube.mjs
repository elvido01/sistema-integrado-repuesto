// Luna 2.9.2.3-C — operar el laboratorio en la nube desde la PC (la ejecución NO depende de ella: solo se pide y se mira).
//   node scripts/luna2923c/nube.mjs --estado              solo lectura
//   node scripts/luna2923c/nube.mjs --exportar            solo lectura → docs/evidencias/luna2923c/
//   node scripts/luna2923c/nube.mjs --verificar-produccion  solo lectura: permisos, tablas comerciales sin tocar
//   node scripts/luna2923c/nube.mjs --lanzar --autorizo-pago   verificación → piloto → 100 → envío → Morla → memoria
//   node scripts/luna2923c/nube.mjs --pausar|--reanudar|--cancelar EX-0003
// Usa el token local de administración (scripts/secretoLocal.mjs). Nunca lee ni muestra la clave de OpenAI.
import { leerToken } from '../secretoLocal.mjs';
import { UNIDADES } from '../../supabase/functions/luna-laboratorio/fuente/laboratorio.mjs';

const TENANT = '00000000-0000-0000-0000-000000000001';
const arg = (n) => process.argv.includes(n);
export async function sql(query, { lectura = true } = {}) {
  const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: lectura ? `BEGIN; SET TRANSACTION READ ONLY; ${query}; COMMIT;` : query }) });
  const t = await r.text();
  if (!r.ok) throw new Error(`consulta rechazada (${r.status}): ${t.slice(0, 300)}`);
  return JSON.parse(t);
}
export const ESTADO = `select json_build_object('presupuesto', (select row_to_json(p) from luna_lab.presupuestos p),
  'despachador', (select count(*) from cron.job where jobname = 'luna-lab-despachador'),
  'examenes', (select json_agg(x order by x.codigo) from (select e.codigo, e.tipo, e.estado, e.aprobado, e.motivo, e.ejecuciones, e.iniciado_en, e.terminado_en, left(e.huella, 12) huella, e.resumen->>'superado' superado,
     (select json_object_agg(estado, n) from (select estado, count(*) n from luna_lab.unidades where examen_id = e.id group by 1) u) unidades,
     (select json_object_agg(v, n) from (select veredicto v, count(*) n from luna_lab.unidades where examen_id = e.id and veredicto is not null group by 1) u) veredictos,
     (select round(sum(costo_oficial_usd), 6) from luna_lab.llamadas where examen_id = e.id) usd from luna_lab.examenes e where tipo <> 'privada') x)) r`;

async function main() {
  if (arg('--lanzar')) {
    if (!arg('--autorizo-pago')) throw new Error('falta --autorizo-pago');
    const e = (await sql(ESTADO))[0].r;
    if ((e.examenes || []).some((x) => ['PENDIENTE', 'VALIDANDO', 'PILOTO', 'EN_EJECUCION', 'PAUSADO', 'BLOQUEADO'].includes(x.estado))) throw new Error('ya hay exámenes sin terminar: reanudar o cancelar');
    const tipos = ['verificacion', 'piloto', 'examen100', 'envio830', 'morla', 'memoria'];
    const lista = (t) => `array[${UNIDADES[t].map((c) => `'${c.replace(/'/g, '')}'`).join(',')}]`;
    await sql(`begin; do $x$ declare v uuid; begin ${tipos.map((t) => `v := luna_lab.crear_examen('${TENANT}', '${t}', ${lista(t)}, v);`).join(' ')} end $x$; select luna_lab.encender(); commit;`, { lectura: false });
    console.log('Lanzado: corre solo en Supabase.');
  }
  for (const a of ['pausar', 'reanudar', 'cancelar']) if (arg('--' + a)) {
    const cod = process.argv[process.argv.indexOf('--' + a) + 1];
    if (!/^EX-\d{4}$/.test(cod || '')) throw new Error('indica el código, ej. EX-0003');
    console.log(await sql(`select luna_lab.cambiar_estado(id, '${a}') from luna_lab.examenes where codigo = '${cod}'`, { lectura: false }));
  }
  if (arg('--exportar')) { const { exportar } = await import('./exportar.mjs'); await exportar(sql); }
  if (arg('--verificar-produccion')) { const { verificarProduccion } = await import('./exportar.mjs'); await verificarProduccion(sql); }
  console.log(JSON.stringify((await sql(ESTADO))[0].r, null, 1));
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) await main().catch((e) => { console.error(e.message); process.exitCode = 1; });
