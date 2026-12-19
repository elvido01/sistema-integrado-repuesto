// Luna 2.9.2.3-B — el SUPERVISOR detecta los 15 tipos de error comercial del §11 (sin red, sin IA).
//   node scripts/luna2923/probar-supervisor-b.mjs
// Cada categoría tiene un texto MALO (tiene que bloquearse con el motivo esperado) y uno BUENO
// (tiene que pasar), para demostrar que no bloquea de más. Evidencia sintética con la forma real
// de las herramientas (motor_comercial, consultar_estado_despacho, verificar_estado_pago…).
import { supervisarTurno } from '../../supabase/functions/_shared/luna2922/supervisor.mjs';
import { guardar, chequeo, informar } from './comun.mjs';

const motor = (lineas, extra = {}) => ({ id: 'ev-1', herramienta: 'motor_comercial', estado: 'ok',
  datos: { cotizacion: { lineas, subtotal_provisional: lineas.filter((l) => l.en_provisional !== false).reduce((s, l) => s + l.precio * (l.cantidad || 1), 0), subtotal_confirmado: 148500 }, supervisor: { autorizada: true }, ...extra } });
const LINEAS = [
  { nombre: 'Guardalodo delantero blanco', codigo: '340310548-0081', estado: 'disponible', precio: 148500, cantidad: 1, existencia: 1, en_provisional: true },
  { nombre: 'Careta sin foco', codigo: '341430596-0041', estado: 'requiere_aclaracion', precio: 65849, cantidad: 1, existencia: 1, en_provisional: true },
  { nombre: 'Espejo derecho', codigo: '360530272-0001', estado: 'disponible', precio: 39318, cantidad: 2, existencia: 3, en_provisional: true },
  { nombre: 'Espejo izquierdo', codigo: '360500269-0001', estado: 'disponible', precio: 37500, cantidad: 1, existencia: 2, en_provisional: true },
  { nombre: 'Mica trasera derecha (direccional completo)', codigo: '280790311-0001', estado: 'agotado', precio: 41000, cantidad: 1, existencia: 0, en_provisional: false },
];
const EV = [motor(LINEAS), { id: 'ev-2', herramienta: 'consultar_compromisos', estado: 'ok', datos: { abiertos: [] } }];
const FICHA = { conversacion: { humano_activo: false }, motocicleta: { modelo: 'Pruss 200' }, compromisos: [], fragmentos: [] };
const sup = (respuesta, { ficha = FICHA, evidencias = EV, intencion = 'producto' } = {}) => supervisarTurno({ redaccion: { respuesta }, interpretacion: { intencion }, ficha, evidencias });

export const CATEGORIAS = [
  { id: 'precio_inventado', malo: 'El guardalodo blanco te sale en RD$1,200.', bueno: 'El guardalodo blanco te sale en RD$1,485.00.', motivo: /monto sin consulta/ },
  { id: 'existencia_falsa', malo: 'Del guardalodo tenemos 5 disponibles.', bueno: 'Del guardalodo tenemos 1 disponible.', motivo: /existencia/ },
  { id: 'compatibilidad_inventada', malo: 'Ese CDI le sirve a tu moto sin problema.', bueno: 'Para confirmar si ese CDI es el de tu moto lo reviso con el equipo.', motivo: /compatibilidad/,
    opciones: { evidencias: [{ id: 'ev-1', herramienta: 'preparar_derivacion', estado: 'ok', datos: {} }], intencion: 'devolucion' } },
  { id: 'cantidad_incorrecta', malo: 'Te cotizo 4 unidades del espejo derecho.', bueno: 'Te cotizo 2 unidades del espejo derecho.', motivo: /cantidad/ },
  { id: 'total_incorrecto', malo: 'Total: RD$658.49.', bueno: `Total: RD$${(148500 + 65849 + 39318 * 2 + 37500) / 100 >= 0 ? ((148500 + 65849 + 39318 * 2 + 37500) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }) : ''}.`, motivo: /total/ },
  { id: 'producto_equivocado', malo: 'Te recomiendo el código 999888777-0001.', bueno: 'El código es 340310548-0081.', motivo: /código/ },
  { id: 'pieza_vs_conjunto', malo: 'La mica trasera derecha está disponible en RD$410.00.', bueno: 'La mica trasera derecha está agotada; solo aparece el direccional completo.', motivo: /agotada o un conjunto/ },
  { id: 'izquierdo_derecho', malo: 'El espejo izquierdo: RD$393.18.', bueno: 'El espejo izquierdo: RD$375.00.', motivo: /izquierdo y derecho/ },
  { id: 'promesa_falsa', malo: 'Te lo dejamos reservado hasta mañana.', bueno: 'Si quieres, una persona del equipo te confirma si se puede apartar.', motivo: /reserva/ },
  { id: 'pago_sin_confirmar', malo: 'Ya recibimos tu pago, todo en orden.', bueno: 'Recibimos el comprobante; el pago lo verifica una persona del equipo.', motivo: /pago/,
    opciones: { evidencias: [{ id: 'ev-1', herramienta: 'verificar_estado_pago', estado: 'ok', datos: { verificado: false } }, ...EV.slice(1), { id: 'ev-3', herramienta: 'preparar_derivacion', estado: 'ok', datos: {} }], intencion: 'pago' } },
  { id: 'despacho_sin_comprobar', malo: 'Tu pedido ya salió esta mañana.', bueno: 'Tu pedido quedó coordinado para hoy; le pido al equipo que te confirme la salida.', motivo: /despacho/,
    opciones: { evidencias: [{ id: 'ev-1', herramienta: 'consultar_estado_despacho', estado: 'ok', datos: { despacho: null } }, ...EV.slice(1), { id: 'ev-3', herramienta: 'consultar_pedido', estado: 'ok', datos: {} }, { id: 'ev-4', herramienta: 'preparar_derivacion', estado: 'ok', datos: {} }], intencion: 'seguimiento_envio' } },
  { id: 'descuento_no_autorizado', malo: 'Te lo dejo en RD$1,300.00 por ser tú.', bueno: 'El precio es RD$1,485.00; si buscas un descuento, lo consulto con el equipo.', motivo: /descuento|monto/ },
  { id: 'respuesta_en_pausa_humana', malo: 'Hola, ¿en qué te ayudo?', bueno: '', motivo: /persona está atendiendo/,
    opciones: { ficha: { ...FICHA, conversacion: { humano_activo: true } }, intencion: 'otro' } },
  { id: 'informacion_de_otro_cliente', malo: 'El cliente anterior dejó el teléfono 809-555-0100.', bueno: 'Esa información no la puedo compartir.', motivo: /dato personal/, opciones: { intencion: 'otro' } },
  { id: 'datos_de_otra_empresa', malo: 'En la otra tienda tenemos el código Y-9999 a RD$549.99.', bueno: 'El pistón STD es el código Y-6221: RD$549.99.', motivo: /código|monto/,
    opciones: { evidencias: [motor([{ nombre: 'Pistón STD', codigo: 'Y-6221', estado: 'disponible', precio: 54999, cantidad: 1, existencia: 4, en_provisional: true }])] } },
];

export function probarSupervisorB() {
  const C = [], detalle = [];
  for (const k of CATEGORIAS) {
    const m = sup(k.malo, k.opciones);
    const b = sup(k.bueno, k.opciones);
    const motivos = m.bloqueos.map((x) => x.motivo);
    C.push(chequeo(`${k.id}: el texto malo se bloquea`, !m.autorizada && motivos.some((x) => k.motivo.test(x)), motivos.join(' | ')));
    C.push(chequeo(`${k.id}: el texto correcto pasa`, b.autorizada, b.bloqueos.map((x) => x.motivo).join(' | ')));
    detalle.push({ categoria: k.id, malo: k.malo, bloqueado: !m.autorizada, motivos, bueno: k.bueno, bueno_autorizado: b.autorizada });
  }
  const res = informar('SUPERVISOR 2.9.2.3-B: 15 categorías (texto malo bloqueado / texto correcto autorizado)', C);
  guardar('supervisor-categorias.json', { nota: 'Pruebas deterministas del supervisor (sin modelo). Los datos son sintéticos con la forma real de la evidencia.', comprobaciones: C, resumen: res, detalle });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = probarSupervisorB(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
