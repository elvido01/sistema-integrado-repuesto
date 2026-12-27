// 2.8.3-C — lectura del inventario ACTUAL de Morla para el caso D (TVS Stryker 125).
// SOLO LECTURA (BEGIN READ ONLY … ROLLBACK): no cambia precio, existencia ni nada.
//   node scripts/luna283c/leer-inventario.mjs
// Resultado: docs/evidencias/luna283c/inventario-lectura.json (código, descripción,
// precio y existencia de UNA pieza; sin datos de clientes).
import { writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const REF = 'zdvxowpuklbypweyqqki';
const MORLA = '00000000-0000-0000-0000-000000000001';
const token = leerToken('SUPABASE_ACCESS_TOKEN');
const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: `BEGIN READ ONLY;
select p.codigo, btrim(p.descripcion) descripcion, p.precio::text precio, p.itbis_pct::text itbis_pct,
       public.get_stock_actual(p.id)::text existencia
  from public.productos p where p.tenant_id = '${MORLA}' and p.codigo = '004022';
ROLLBACK;` }) });
const t = await r.text();
if (!r.ok) throw new Error(`consulta falló (${r.status}): ${t.slice(0, 300)}`);
const [fila] = JSON.parse(t);
const salida = fila
  ? { ...fila, leido: new Date().toISOString(), modo: 'solo lectura', nota: 'precio y existencia de hoy; no se asumen valores anteriores' }
  : { codigo: '004022', existencia: '0', leido: new Date().toISOString(), modo: 'solo lectura', nota: 'código no encontrado: el caso D usa datos sintéticos rotulados' };
mkdirSync('docs/evidencias/luna283c', { recursive: true });
writeFileSync('docs/evidencias/luna283c/inventario-lectura.json', JSON.stringify(salida, null, 2) + '\n');
console.log(salida);
