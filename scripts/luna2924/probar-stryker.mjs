// Luna 2.9.2.4 — caso real TVS Stryker 125 (centro de cloche) contra el inventario REAL de Morla (solo lectura, sin IA).
//   node scripts/luna2924/probar-stryker.mjs          → inventario real (requiere token local)
// El cliente ya dio marca, modelo, cilindrada y pieza: el motor no debe preguntar la moto y debe
// encontrar el centro individual Y el conjunto completo, y preguntar cuál busca.
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { crearLectura, MORLA } from '../luna2912/lecturaMorla.mjs';

export const MENSAJES = ['Hola buenas tardes', 'Me gustaría saber si tienen a su disposición el centro de cloche del TVS strykers 125'];

export async function probarStryker({ fuente, metadatos, empresa, ahora = Date.now() }) {
  let estado = null, r = null;
  const turnos = [];
  for (const [i, m] of MENSAJES.entries()) {
    r = await atenderTurno({ mensaje: m, estado, fuente, metadatos, empresa, ahora: ahora + i * 60000 });
    estado = r.estado;
    turnos.push({ mensaje: m, decision: r.decision, texto: r.texto });
  }
  const lineas = (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, estado: l.estado, codigo: l.codigo, descripcion: l.descripcion, opciones: (l.opciones || []).map((o) => `${o.codigo} ${o.descripcion}`) }));
  return { turnos, moto: r.estado.moto, lineas, texto: r.texto };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('probar-stryker.mjs')) {
  const lectura = crearLectura();
  if (!lectura) { console.log('OMITIDO: sin token local'); process.exit(0); }
  const md = await lectura.metadatos();
  const r = await probarStryker({ fuente: lectura, metadatos: md, empresa: MORLA });
  console.log(JSON.stringify(r, null, 1));
  // Lo que el buscador de facturación encuentra con «centro clutch / centro cloche» + modelo «str»:
  for (const [termino, modelo] of [['centro clutch', 'str'], ['centro cloche', 'str'], ['centro clutch', null], ['centro cloche', null]]) {
    const f = await lectura.buscar({ termino, modelo, incluirCero: true, limite: 20 });
    console.log(`buscar «${termino}» modelo=${modelo}:`, f.map((x) => `${x.codigo} ${x.descripcion} ex=${x.existencia} $${x.precio}`).join(' | '));
  }

}
