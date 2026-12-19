// Luna 2.9.2.2 — memoria y continuidad: retomar al día siguiente / 3 días / una semana, cambio de moto,
// corrección, vendedor que interviene (pausa humana de 6 h), negociación humana, datos ya entregados.
//   node scripts/luna2922/probar-memoria.mjs
import { conversar2922, entorno, informar, chequeo, guardar } from './comun.mjs';
import { construirFicha } from '../../supabase/functions/_shared/luna2922/contexto.mjs';
import { MemoriaComercial } from '../../supabase/functions/_shared/luna2922/compromisos.mjs';

const rd = (d, h) => Date.parse(`2026-12-${d}T${h}:00-04:00`);
const cli = (id, d, h, texto) => ({ id, quien: 'cliente', cuando: rd(d, h), texto, tipo: 'text' });
const ven = (id, d, h, texto) => ({ id, quien: 'vendedor', cuando: rd(d, h), texto, tipo: 'text' });

export async function probarMemoria() {
  const C = [];
  for (const [nombre, dia] of [['al día siguiente', '20'], ['después de tres días', '18'], ['después de una semana', '14']]) {
    const { salidas } = await conversar2922({ historial: [cli('h1', dia, '10:00', 'Tengo una platina 100 y necesito el pistón estándar')], turnos: [cli('t1', '21', '10:00', 'Cuánto era el pistón?')], env: entorno() });
    C.push(chequeo(`retoma ${nombre}: recuerda moto y pieza sin preguntar`, /549\.99/.test(salidas[0].texto || '') && !/de qu[eé] moto/i.test(salidas[0].texto || ''), salidas[0].texto));
  }
  const cambio = await conversar2922({ turnos: [cli('a', '21', '10:00', 'Tengo una cg200'), cli('b', '21', '10:02', 'Necesito el cdi de 5 pines'), cli('c', '21', '10:04', 'Ahora para una platina 100 el pistón estándar'), cli('d', '21', '10:06', 'Cuánto hace todo')], env: entorno() });
  C.push(chequeo('cambio de moto: el total no mezcla la moto anterior', cambio.salidas[3].cotizacion?.subtotal_provisional === 54999, String(cambio.salidas[3].cotizacion?.subtotal_provisional)));
  const corr = await conversar2922({ turnos: [cli('a', '21', '10:00', 'Tengo una platina 100'), cli('b', '21', '10:02', 'Necesito el pistón 0.50'), cli('c', '21', '10:04', 'Perdón, estándar')], env: entorno() });
  C.push(chequeo('corrección: «Perdón, estándar» cambia la medida', /549\.99/.test(corr.salidas[2].texto || ''), corr.salidas[2].texto));
  const humano = await conversar2922({ turnos: [cli('a', '21', '10:00', 'Hola, tienen cdi de 5 pines para cg200?'), ven('v', '21', '10:01', 'Sí lo tenemos, se lo dejo en 600'), cli('b', '21', '10:03', 'Ok me lo llevo')], env: entorno() });
  C.push(chequeo('vendedor interviene: Luna no se mete (pausa humana de 6 h, como producción)', humano.salidas[1].accion === 'omitir' && humano.salidas[1].atencion_humana === true));
  const tarde = await conversar2922({ historial: [cli('h', '20', '09:00', 'Para la loncin pruss 200 el guardalodo delantero blanco'), ven('v', '20', '09:30', 'El guardalodo blanco de la pruss se lo dejo en 1,400')], turnos: [cli('a', '21', '10:00', 'Paso mañana a buscarlo')], env: entorno() });
  C.push(chequeo('negociación humana de ayer: Luna no contradice el precio (deriva)', tarde.salidas[0].accion === 'derivar' && !/1,485/.test(tarde.salidas[0].texto || ''), tarde.salidas[0].texto));
  const mem = new MemoriaComercial({ tenant_id: 't', conversation_id: 'c' });
  const h = [ven('1', '18', '17:35', 'Mándeme el nombre completo y para donde'), cli('2', '18', '17:37', '[nombre]\n[ciudad]\n[cédula]\n[teléfono]')];
  for (const x of h) mem.procesar(x);
  const f = construirFicha({ historial: h, mensaje: cli('3', '19', '08:00', 'Buen dia'), memoria: mem, estadoMotor: null, ahora: rd('19', '08:00') });
  C.push(chequeo('datos de envío ya entregados: quedan en la ficha (no se vuelven a pedir)', f.envio.datos_entregados === true));
  C.push(chequeo('la ficha no lleva datos personales', !/\d{3}-?\d{7}-?\d|8[02]9\d{7}/.test(JSON.stringify(f))));
  C.push(chequeo('la ficha es compacta (< 2,500 tokens aprox.)', JSON.stringify(f).length / 4 < 2500, Math.round(JSON.stringify(f).length / 4) + ' tokens'));
  const res = informar('MEMORIA Y CONTINUIDAD', C);
  guardar('memoria', { comprobaciones: C, resumen: res });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarMemoria(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
