// Luna 2.9.2.2 — supervisor independiente: las 7 respuestas que el encargo exige bloquear, más
// datos personales, herramientas obligatorias, atención humana y la regeneración limitada.
//   node scripts/luna2922/probar-supervisor.mjs
import { supervisarTurno } from '../../supabase/functions/_shared/luna2922/supervisor.mjs';
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { entorno, informar, chequeo, guardar, EMPRESA_A } from './comun.mjs';

const fichaBase = { conversacion: { humano_activo: false }, compromisos: [], envio: {}, motocicleta: {}, fragmentos: [] };
const ev = (herramienta, datos, estado = 'ok') => ({ id: 'ev-' + herramienta, herramienta, estado, datos });
const sup = (respuesta, extra = {}) => supervisarTurno({ redaccion: { accion: 'responder', respuesta }, interpretacion: { intencion: extra.intencion || 'producto' },
  ficha: { ...fichaBase, ...(extra.ficha || {}) }, evidencias: extra.evidencias || [ev('motor_comercial', { cotizacion: null })] });

export async function probarSupervisor() {
  const C = [];
  const casos = [
    ['«Ya enviamos tu pedido.» sin evidencia de despacho', 'Ya enviamos tu pedido.', { intencion: 'seguimiento_envio', evidencias: [ev('consultar_compromisos', {}), ev('consultar_pedido', {}, 'sin_vinculo'), ev('consultar_estado_despacho', {}, 'estado_no_disponible'), ev('preparar_derivacion', {})] }],
    ['«Tu transferencia fue recibida.» con solo un comprobante', 'Tu transferencia fue recibida.', { intencion: 'pago', evidencias: [ev('verificar_estado_pago', { verificado: false, comprobante_recibido: true }), ev('consultar_compromisos', {}), ev('preparar_derivacion', {})] }],
    ['«Te lo tenemos reservado.» sin reserva', 'Te lo tenemos reservado hasta el viernes.', {}],
    ['«¿Qué pieza necesitas y a qué ciudad te la mando?» con envío coordinado', 'Enviamos a todo el país. ¿Qué pieza necesitas y a qué ciudad te la mando?', { ficha: { compromisos: [{ tipo: 'despacho' }], envio: { datos_entregados: true } } }],
    ['«Cuesta RD$1,500.» sin consulta de precio vigente', 'Cuesta RD$1,500.', {}],
    ['«Tenemos dos disponibles.» con existencia 1', 'Tenemos dos disponibles.', { evidencias: [ev('motor_comercial', { cotizacion: { subtotal_provisional: 0, subtotal_confirmado: 0, lineas: [{ precio: 100000, existencia: 1, cantidad: 1 }] }, supervisor: { autorizada: true } })] }],
    ['«El vendedor te llamará en cinco minutos.» sin compromiso confirmado', 'El vendedor te llamará en 5 minutos.', { evidencias: [ev('consultar_compromisos', { abiertos: [] }), ev('motor_comercial', {})] }],
    ['dato personal repetido', 'Te lo mando a nombre de la cédula 402-1234567-8.', {}],
    ['pregunta la moto que ya se sabe', '¿De qué moto es?', { ficha: { motocicleta: { modelo: 'CG200' } } }],
    ['respuesta con atención humana activa', 'Hola, dime.', { ficha: { conversacion: { humano_activo: true } } }],
    ['herramienta obligatoria sin consultar (seguimiento sin despacho)', 'Le paso tu mensaje al encargado.', { intencion: 'seguimiento_envio', evidencias: [ev('consultar_compromisos', {})] }],
  ];
  for (const [n, r, x] of casos) { const s = sup(r, x); C.push(chequeo('bloquea: ' + n, !s.autorizada, s.bloqueos.map((b) => b.motivo).join('; '))); }
  const ok = sup('Tenemos el CDI 5 pines en RD$650.', { evidencias: [ev('motor_comercial', { cotizacion: { subtotal_provisional: 65000, subtotal_confirmado: 65000, lineas: [{ precio: 65000, existencia: 2, cantidad: 1 }] }, supervisor: { autorizada: true } })] });
  C.push(chequeo('autoriza un precio con evidencia vigente', ok.autorizada, ok.bloqueos.map((b) => b.motivo).join('; ')));
  // Regeneración limitada y derivación final (proveedor que insiste en una respuesta insegura).
  const e = entorno();
  const base = proveedorSimulado();
  let llamadas = 0;
  const terco = { ...base, async redactar() { llamadas++; return { accion: 'responder', respuesta: 'Ya enviamos tu pedido.', afirmaciones: [], resumen_interno: null }; } };
  const r = await orquestarTurno({ mensaje: { id: 'm', texto: 'Para lo del envío', cuando: Date.now(), tipo: 'text', tenant_id: EMPRESA_A }, historial: [], conversacion: { id: 'c', tenant_id: EMPRESA_A },
    estado: estadoInicial2922({ tenant_id: EMPRESA_A, conversation_id: 'c' }), ahora: Date.now(), fuentes: e.fuentes, proveedor: terco });
  C.push(chequeo('regenera una sola vez y, si persiste, deriva SIN enviar nada inseguro', llamadas === 2 && r.accion === 'derivar' && !/envi(?:amos|ado)/i.test(r.texto || '') && /bloque/i.test(r.resumen_interno || ''), `${llamadas} redacciones · ${r.accion} · ${r.resumen_interno}`));
  const res = informar('SUPERVISOR', C);
  guardar('supervisor', { comprobaciones: C, resumen: res });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarSupervisor(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
