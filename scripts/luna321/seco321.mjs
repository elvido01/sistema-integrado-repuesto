// Luna 3.2.1 — corrida EN SECO (US$0, sin GPT): proveedor SIMULADO + inventario real de Morla en solo lectura.
// Muestra lo que el MOTOR entrega en casos puntuales. NO es una ejecución de GPT-6 Luna.
//   node scripts/luna321/seco321.mjs D03 D04 ...      (ids del Examen D; modo B = con conocimiento de prueba)
import { fuente, meta } from '../luna31/inventario-lectura.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { correrUnidad32 } from '../luna32/casos-gpt32.mjs';
import { INEDITAS32 } from '../luna32/ineditas32.mjs';
const m = { ...meta, tienda: (await fuente.inv('metadatos')).tienda };
const ids = process.argv.slice(2);
let ok = 0;
for (const id of ids) {
  const { resultado } = await correrUnidad32({ tipo: 'ineditas32', clave: 'B-' + id, fuente, metadatos: { marcas: m.marcas, modelos: m.modelos }, tienda: m.tienda, proveedorDe: () => proveedorSimulado() });
  const g = INEDITAS32.find((x) => x.id === id), u = resultado.turnos.at(-1);
  const pasa = !!g.ok(resultado); if (pasa) ok++;
  console.log(pasa ? '✓' : '✗', id, '|', g.espera, '| moto', JSON.stringify(u.moto?.modelo || u.moto || null)?.slice(0, 60), '|', (u.lineas || []).map((l) => `${l.k}:${l.estado}:${l.codigo || '-'}`).join(' '), '|', (u.texto || '').slice(0, 120).replace(/\n/g, ' '));
}
console.log(`${ok}/${ids.length} (seco, proveedor simulado)`);
