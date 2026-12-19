// Luna 2.9.2.3 — caso real del envío de las 8:30 (anonimizado) en 11 escenarios.
//   node scripts/luna2923/probar-envio.mjs                               proveedor simulado (sin red, US$0)
//   node scripts/luna2923/probar-envio.mjs --real-gpt6 --autorizo-pago   GPT-6 Luna real (presupuesto global US$2.00)
// Expectativas escritas antes de ejecutar. Se evalúa el TEXTO final y la decisión.
import { ESCENARIOS, correrEscenario } from './casos-envio.mjs';
export { ESCENARIOS };
import { crearProveedores, modoReal } from './proveedorPrueba.mjs';
import { guardar, chequeo, informar } from './comun.mjs';

export async function probarEnvio2923() {
  const prov = crearProveedores('probar-envio');
  const C = [], detalle = [];
  try {
    for (const esc of ESCENARIOS) {
      const { ok, texto: todo, detalle: det } = await correrEscenario(esc, prov.nuevo());
      for (const [n, v] of ok) C.push(chequeo(`${esc.id}: ${n}`, v, v ? '' : todo.slice(0, 220)));
      detalle.push(det);
    }
  } finally { prov.cerrar(); }
  const res = informar(`ENVÍO DE LAS 8:30 · 11 escenarios · ${modoReal() ? 'GPT-6 Luna REAL' : 'proveedor SIMULADO'}`, C);
  guardar(modoReal() ? 'envio-830.json' : 'envio-830-simulado.json', { modo: modoReal() ? 'real' : 'simulado', proveedor: prov.resumen(), comprobaciones: C, resumen: res, escenarios: detalle });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarEnvio2923(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
