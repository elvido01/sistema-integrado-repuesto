// Luna 2.9.2.2 — herramientas: catálogo, permisos, «estado_no_disponible», vínculo con el cliente,
// referencias ajenas, presupuesto por turno, caché y políticas obligatorias/prohibidas.
//   node scripts/luna2922/probar-herramientas.mjs
import { HERRAMIENTAS, crearEjecutor, esquemaHerramientas } from '../../supabase/functions/_shared/luna2922/herramientas.mjs';
import { aplicarPolitica, POLITICAS_2922 } from '../../supabase/functions/_shared/luna2922/politicas.mjs';
import { MemoriaComercial } from '../../supabase/functions/_shared/luna2922/compromisos.mjs';
import { sistemaFicticio } from '../../supabase/functions/_shared/luna2922/sistemaComercial.mjs';
import { entorno, informar, chequeo, guardar, EMPRESA_A } from './comun.mjs';

const ESPERADAS = ['consultar_contexto_conversacion', 'consultar_memoria_cliente', 'consultar_compromisos', 'consultar_cotizaciones', 'consultar_pedido', 'consultar_estado_despacho',
  'consultar_estado_factura', 'verificar_estado_pago', 'motor_comercial', 'buscar_productos_por_filtros', 'consultar_existencia', 'consultar_precios', 'consultar_presentaciones',
  'consultar_compatibilidad', 'consultar_suplidores', 'consultar_horario', 'consultar_ubicacion', 'consultar_politica_envios', 'consultar_informacion_visual', 'preparar_derivacion', 'proponer_compromiso'];

export async function probarHerramientas() {
  const C = [];
  C.push(chequeo('las 21 herramientas del encargo existen (buscar/calcular = motor_comercial)', ESPERADAS.every((h) => HERRAMIENTAS[h]), ESPERADAS.filter((h) => !HERRAMIENTAS[h]).join(', ')));
  C.push(chequeo('ninguna herramienta escribe ni ejecuta SQL libre', !Object.keys(HERRAMIENTAS).some((h) => /sql|guardar|registrar|actualizar|crear|reservar|enviar_mensaje/.test(h))));
  C.push(chequeo('esquema estricto para el modelo', esquemaHerramientas().every((x) => x.function.parameters.additionalProperties === false)));
  const e = entorno({ tienda: { crm_agente_info: 'Enviamos a todo el país por Caribe Pack.\nLunes a sábado de 8:00 a.m. a 6:00 p.m.', direccion1: 'Av. de prueba' } });
  const sis = sistemaFicticio({ pedidos: [{ tenant_id: EMPRESA_A, id: 'p1', numero: 500, cliente_id: 'otro' }, { tenant_id: EMPRESA_A, id: 'p2', numero: 77, cliente_id: 'yo' }] });
  const ctx = (cliente_id) => ({ tenant: EMPRESA_A, conversacion: { id: 'c', cliente_id }, ficha: {}, memoria: new MemoriaComercial({ tenant_id: EMPRESA_A, conversation_id: 'c' }), ahora: Date.now(), mensaje: { texto: '' },
    motor: { estado: null, fuente: e.fuentes.inventario, metadatos: e.fuentes.metadatos }, sistema: sis, tienda: e.fuentes.tienda, fotos: [] });
  let ej = crearEjecutor(ctx(null));
  C.push(chequeo('despacho: «estado_no_disponible» (MotoFlow no registra despachos)', (await ej.ejecutar('consultar_estado_despacho')).estado === 'estado_no_disponible'));
  C.push(chequeo('pedido sin cliente vinculado: «sin_vinculo»', (await ej.ejecutar('consultar_pedido')).estado === 'sin_vinculo'));
  ej = crearEjecutor(ctx('yo'));
  const ajeno = await ej.ejecutar('consultar_pedido', { referencia: '500' });
  C.push(chequeo('referencia de otro cliente: «no_autorizado» y sin datos', ajeno.estado === 'no_autorizado' && !ajeno.datos.pedidos));
  C.push(chequeo('referencia propia: ok', (await ej.ejecutar('consultar_pedido', { referencia: '77' })).estado === 'ok'));
  C.push(chequeo('pago sin recibo: no verificado', (await ej.ejecutar('verificar_estado_pago')).datos.verificado === false));
  C.push(chequeo('política de envíos y horario: lo que escribió la empresa', (await ej.ejecutar('consultar_politica_envios')).datos.politica?.includes('Caribe Pack') && /8:00/.test((await ej.ejecutar('consultar_horario')).datos.horario || '')));
  C.push(chequeo('precio vigente del inventario (como Ventas)', (await ej.ejecutar('consultar_precios', { codigo: 'CDI-CG-5' })).datos.precio_centavos === 65000));
  C.push(chequeo('herramienta no autorizada: rechazada', (await ej.ejecutar('ejecutar_sql', { q: 'select 1' })).estado === 'no_autorizada'));
  const antes = ej.llamadas; await ej.ejecutar('consultar_precios', { codigo: 'CDI-CG-5' });
  C.push(chequeo('caché por turno: la misma consulta no se repite', ej.llamadas === antes));
  const limitado = crearEjecutor(ctx('yo'), { maxLlamadas: 2 });
  await limitado.ejecutar('consultar_horario'); await limitado.ejecutar('consultar_ubicacion');
  C.push(chequeo('presupuesto de herramientas por turno', (await limitado.ejecutar('consultar_politica_envios')).estado === 'presupuesto_agotado'));
  const p = aplicarPolitica('saludo', [{ nombre: 'motor_comercial', args: {} }]);
  C.push(chequeo('saludo: se quita el inventario y se agregan contexto y compromisos', p.quitadas.includes('motor_comercial') && p.lista.some((x) => x.nombre === 'consultar_compromisos')));
  C.push(chequeo('seguimiento de envío: compromisos + pedido + despacho obligatorios', ['consultar_compromisos', 'consultar_pedido', 'consultar_estado_despacho'].every((h) => POLITICAS_2922.seguimiento_envio.obligatorias.includes(h))));
  C.push(chequeo('devolución: sin búsqueda de productos', POLITICAS_2922.devolucion.prohibidas.includes('motor_comercial')));
  const res = informar('HERRAMIENTAS', C);
  guardar('herramientas', { comprobaciones: C, resumen: res });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarHerramientas(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
