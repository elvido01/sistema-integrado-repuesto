// Luna 3.2 — corrida EN SECO (US$0, sin GPT): proveedor simulado + inventario REAL de Morla en solo lectura.
// Sirve para comprobar que las unidades nuevas corren sin errores ANTES de pagar. NO es una ejecución de GPT-6 Luna:
// sus resultados nunca se presentan como tales. node scripts/luna32/seco32.mjs [ineditas32|casos32]
import { fuente, meta } from '../luna31/inventario-lectura.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { correrUnidad32, UNIDADES_32 } from './casos-gpt32.mjs';
import { INEDITAS32 } from './ineditas32.mjs';
import { CASOS32 } from './casos32.mjs';
import { writeFileSync } from 'node:fs';
const salida = { nota: 'CORRIDA EN SECO: proveedor simulado, US$0, NO es GPT-6 Luna', cuando: new Date().toISOString(), tipos: {} };
const tipos = process.argv.slice(2).length ? process.argv.slice(2) : ['ineditas32', 'casos32'];
const m = { ...meta, tienda: (await fuente.inv("metadatos")).tienda };
for (const tipo of tipos) {
  let ok = 0, n = 0;
  for (const clave of UNIDADES_32[tipo]) {
    const { resultado } = await correrUnidad32({ tipo, clave, fuente, metadatos: { marcas: m.marcas, modelos: m.modelos }, tienda: m.tienda, proveedorDe: () => proveedorSimulado() });
    const id = tipo === 'ineditas32' ? clave.split('-')[1] : clave;
    const caso = (tipo === 'ineditas32' ? INEDITAS32 : CASOS32).find((x) => x.id === id);
    const pasa = caso.ok(resultado);
    n++; if (pasa) ok++;
    (salida.tipos[tipo] ||= []).push({ clave, pasa, espera: caso.espera, lineas: resultado.turnos.at(-1)?.lineas.map((l) => [l.k, l.estado, l.codigo]) });
    if (!pasa) console.log('  ✗', clave, '|', caso.espera, '|', resultado.turnos.at(-1)?.lineas.map((l) => `${l.k}:${l.estado}:${l.codigo}`).join(' '), '|', (resultado.turnos.at(-1)?.texto || '').slice(0, 140).replace(/\n/g, ' '));
  }
  salida.tipos[tipo + '_resumen'] = `${ok}/${n}`;
  console.log(tipo, `${ok}/${n} (seco, proveedor simulado)`);
}
writeFileSync('docs/evidencias/luna32/seco32.json', JSON.stringify(salida, null, 1));
