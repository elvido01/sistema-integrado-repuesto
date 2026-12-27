// Luna 3.2.3-A — corrida EN SECO de H01-A (US$0, sin GPT): proveedor SIMULADO + inventario real de Morla en solo lectura.
// Sirve para revisar el flujo antes de gastar. NO es una ejecución de GPT-6 Luna (la real la hace el laboratorio).
//   node scripts/luna323a/seco323a.mjs [--json salida.json]
import fs from 'node:fs';
import { fuente, meta } from '../luna31/inventario-lectura.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { correrUnidad32 } from '../luna32/casos-gpt32.mjs';
import { indiceConocimiento } from '../../supabase/functions/_shared/luna31/conocimiento.mjs';
import { leerToken } from '../secretoLocal.mjs';
// Conocimiento APROBADO vigente de Morla (lectura): el mismo que usa el laboratorio (luna_lab_conocimiento).
const MORLA = '00000000-0000-0000-0000-000000000001';
const rq = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: `BEGIN; SET TRANSACTION READ ONLY; select public.luna_lab_conocimiento('${MORLA}'::uuid) j; COMMIT;` }) });
const aprobado = indiceConocimiento((await rq.json())[0].j, { tenant: MORLA });
const m = { ...meta, tienda: (await fuente.inv('metadatos')).tienda };
const { resultado } = await correrUnidad32({ tipo: 'casos32', clave: 'H01-A', fuente, metadatos: { marcas: m.marcas, modelos: m.modelos }, tienda: m.tienda, aprobado, proveedorDe: () => proveedorSimulado() });
console.log('conocimiento aprobado:', aprobado.total, 'filas · proveedor SIMULADO (sin GPT)');
for (const t of resultado.turnos) {
  if (t.vendedor) { console.log('VENDEDOR:', t.vendedor); continue; }
  console.log('C:', t.cliente, t.foto_simulada ? `[foto SIMULADA: ${t.foto_simulada}]` : '');
  if (t.junto_con_el_siguiente) { console.log('   (se contesta junto con el siguiente)'); continue; }
  const a = t.auditoria_busqueda || {};
  console.log('   ->', t.decision, t.enviado === false && t.texto ? '(NO ENVIADO: ' + t.revision_final + ')' : '', '|', t.texto || '(sin respuesta)');
  console.log('      moto', JSON.stringify(a.moto), '| consultas', a.consultas, '+alt', a.consultas_alternativas, '| esc', (a.escenarios || []).join(','), '| aviso', t.aviso?.evento || '-', '| int', t.intervencion?.id || '-', t.intervencion?.actualizada ? '(actualizada)' : '', '| corr', (t.correcciones || []).join('; '));
  for (const x of t.alternativas || []) console.log('      ALT', x.pieza, x.reutilizada ? '(reutilizada)' : '', x.candidatos.map((c) => `${c.codigo}/${c.existencia}/${c.precio}`).join(' '), '| descartados', x.descartados.length);
}
import { calificar323a } from './evaluar323a.mjs';
const ev = calificar323a(resultado);
for (const x of ev.criterios) console.log(x.ok ? '✓' : '✗', x.n, x.id, x.ok ? '' : JSON.stringify(x.evidencia).slice(0, 300));
console.log('evaluador (en seco, proveedor simulado):', ev.aprobados + '/' + ev.total);
const i = process.argv.indexOf('--json');
if (i > 0) fs.writeFileSync(process.argv[i + 1], JSON.stringify(resultado, null, 1));
