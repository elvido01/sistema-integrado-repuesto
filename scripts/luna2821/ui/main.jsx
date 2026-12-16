// Banco de interfaz (2.8.2.1): monta los componentes REALES con datos ficticios.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@/index.css';
import { Toaster } from '@/components/ui/toaster';
import VincularWhatsAppCaja from '@/components/ventas/VincularWhatsAppCaja.jsx';
import { LunaSeguimiento } from '@/components/whatsapp/LunaSeguimiento.jsx';

const p = new URLSearchParams(location.search);
const vista = p.get('vista') || 'caja';
const esc = p.get('esc') || 'normal';
const lineas = [
  { id: 'p1', descripcion: 'Cadena 428', cotizada: 4, comprada: 1, pendiente: 3, unidad: 'unidad' },
  { id: 'p2', descripcion: 'Catalina 41T', cotizada: 1, comprada: 0, pendiente: 1, unidad: 'unidad' },
];
const fichaCaja = { oportunidad: 'o1', codigo: 'A1B2C3', nombre: 'Cliente Prueba', telefono: '809***0100', fecha: '2026-12-16T15:00:00Z',
  producto: 'Kit de arrastre', productos: lineas, compra: 'parcial', precio_cotizado: 'RD$ 1,450', cotizador: 'luna', seleccionada: false };
const permisosCajero = { buscar: true, seleccionar: true, vincular: true, cancelar_ajena: false, corregir: false, anular: false };
const tarjeta = (extra) => ({ id: 'o1', codigo: 'A1B2C3', estado: 'pendiente_aprobacion', decision: 'apto', motivo: 'apto', origen: 'mensaje',
  cotizador: 'luna', cliente: 'Cliente Prueba', cliente_vinculado: true, telefono: '809***0100', producto: 'Kit de arrastre',
  momento_precio: '2026-12-15T19:00:00Z', horas: 20, minutos_ventana: 120, consentimiento: 'vigente', mensaje: '¡Saludos! ¿Pudo resolver con el kit?',
  plantilla_id: 'P2', entrada: 'huella-vista-123', historial: [], ...extra });
const panel = (bandeja) => ({ config: { existe: true, modo: 'aprobacion', horas_espera: 18, hora_inicio: 9, hora_fin: 18, dias: [1, 2, 3, 4, 5, 6],
  dias_entre_cliente: 7, limite_diario: 20, pausa: false, aprobacion_horas: 4, margen_ventana_min: 60, envio_real_autorizado: false,
  consentimiento_auto: false, solo_plantillas_sistema: true, version: 1, efectiva: {}, plantillas: [], caja_activa: false },
  bandeja, metricas: { aprobaciones_suspendidas: 2, requieren_nueva_aprobacion: 1, restricciones_canal: 1, compras_parciales_cantidad: 1,
    compras_cantidad_desconocida: 0 }, vendedores: [] });

window.__respuestas = async (nombre, args) => {
  if (nombre === 'luna28_caja_estado') {
    if (esc === 'inactiva') return { data: { activa: false, motivo: 'Sin permiso de ventas' }, error: null };
    return { data: { activa: true, bandera: true, permisos: esc === 'sinpermiso' ? { ...permisosCajero, seleccionar: false } : permisosCajero }, error: null };
  }
  if (nombre === 'luna28_caja_buscar') {
    if (esc === 'falla') return { data: null, error: { message: 'Luna no respondió (prueba)', code: '' } };
    return { data: { metodo: 'telefono', solo_candidatos: false, resultados: [fichaCaja] }, error: null };
  }
  if (nombre === 'luna28_caja_seleccionar') return { data: { seleccion: 's1', repetida: false }, error: null };
  if (nombre === 'luna27_panel') {
    if (esc === 'suspendida') return { data: panel([tarjeta({ suspendida: { en: '2026-12-16T14:00:00Z', motivo: 'mensaje_nuevo_cliente', tipo_mensaje: 'audio' },
      decision: 'bloqueado', motivo: 'aprobacion_suspendida' })]), error: null };
    if (esc === 'canales') return { data: panel([tarjeta({ canales: { whatsapp: 'bloqueado', correo: 'preferido' }, decision: 'bloqueado', motivo: 'prohibio_whatsapp', estado: 'excluido' })]), error: null };
    if (esc === 'cantidades') return { data: panel([tarjeta({ cantidades: { estado: 'parcial', lineas: lineas.map((l) => ({ ...l, neta: l.comprada })) },
      decision: 'bloqueado', motivo: 'compra_parcial_revision', estado: 'evaluado' })]), error: null };
    return { data: panel([tarjeta({})]), error: null };
  }
  if (nombre === 'luna27_accion') return { data: { estado: 'aprobado' }, error: null };
  return null;
};

function Caja() {
  const [sel, setSel] = useState(null);
  return <div className="p-4 max-w-3xl"><h1 className="text-sm font-semibold">Ventas (banco)</h1>
    <VincularWhatsAppCaja seleccion={sel} onSeleccion={setSel} clienteId={null} empresaId="E-PRUEBA" />
    <div id="venta-sigue" className="mt-2 text-xs">La venta sigue disponible</div></div>;
}
createRoot(document.getElementById('root')).render(<>{vista === 'caja' ? <Caja /> : <div className="p-2"><LunaSeguimiento /></div>}<Toaster /></>);
window.__listo = true;
