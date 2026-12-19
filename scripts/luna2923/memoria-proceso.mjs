// Luna 2.9.2.3 — UN turno en un proceso independiente: lee el estado del almacén local, atiende,
// guarda y termina. Lo usa probar-memoria-persistente.mjs (cada llamada es un proceso nuevo).
// Entrada: argv[2] = JSON en base64 { dir, tenant, conv, historial, mensaje, ahora, cliente_id }.
import { AlmacenLocal } from '../../supabase/functions/_shared/luna2923/almacen.mjs';
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { crearProveedores } from './proveedorPrueba.mjs';
import { entorno } from '../luna2922/examen100.mjs';
import { TIENDA } from '../luna2922/casos/envio830.mjs';

const e = JSON.parse(Buffer.from(process.argv[2], 'base64').toString('utf8'));
const almacen = new AlmacenLocal(e.dir);
const previo = almacen.leer(e.tenant, e.conv);
const estado = previo || estadoInicial2922({ tenant_id: e.tenant, conversation_id: e.conv, canal: 'whatsapp' });
const env = entorno({});
// --real-gpt6 --autorizo-pago (heredados del proceso padre) → GPT-6 Luna real con el presupuesto GLOBAL
// (archivo con bloqueo entre procesos); si no, proveedor simulado.
const prov = crearProveedores('memoria');
const proveedor = prov.nuevo();
const r = await orquestarTurno({ mensaje: { ...e.mensaje, tenant_id: e.tenant }, historial: e.historial || [], conversacion: { id: e.conv, tenant_id: e.tenant, cliente_id: e.cliente_id || null, canal: 'whatsapp' },
  estado, ahora: e.ahora, fuentes: { inventario: env.inventario, metadatos: env.metadatos, sistema: env.sistema, tienda: TIENDA }, proveedor });
prov.cerrar();
almacen.guardar(e.tenant, e.conv, r.estado);
process.stdout.write(JSON.stringify({ pid: process.pid, habia_estado: !!previo, accion: r.accion, texto: r.texto, motivo: r.motivo || null, duplicado: !!r.duplicado,
  decision_final: r.decision_final || null, real: prov.real, llamadas: prov.resumen().llamadas || 0, modelos: prov.resumen().modelos_respuesta || [], costo_usd: prov.resumen().costo_oficial_usd || 0,
  compromisos: (r.estado.memoria?.compromisos || []).map((c) => ({ tipo: c.tipo, clase: c.clase, estado: c.estado, fecha: c.fecha_prevista, hora: c.hora_prevista, objeto: c.objeto || null, verificacion: c.verificacion_cumplimiento || null })),
  hechos: (r.estado.memoria?.hechos || []).map((h) => h.tipo), moto: r.estado.motor?.moto?.texto || null, cotizacion: r.cotizacion ? r.cotizacion.subtotal_provisional : null }));
