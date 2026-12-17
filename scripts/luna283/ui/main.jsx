// Banco de interfaz (2.8.3-A/B): monta los componentes REALES con datos FICTICIOS.
// Ningún nombre, teléfono ni dato real: «Cliente Prueba», 809***0100, etc.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@/index.css';
import { Toaster } from '@/components/ui/toaster';
import VincularWhatsAppCaja from '@/components/ventas/VincularWhatsAppCaja.jsx';
import { LunaSeguimiento } from '@/components/whatsapp/LunaSeguimiento.jsx';

document.title = 'Banco de interfaz Luna 2.8.3';
const p = new URLSearchParams(location.search);
const vista = p.get('vista') || 'caja';
const esc = p.get('esc') || 'normal';
// Las ventanas del navegador (motivos, confirmaciones) se responden solas en el banco.
window.prompt = () => 'Motivo de prueba';
window.confirm = () => true;

const kit = { id: 'p1', descripcion: 'Kit de arrastre CG 125', cotizada: 2, comprada: 0, pendiente: 2, unidad: 'unidad' };
const ficha = (extra = {}) => ({ oportunidad: 'o1', codigo: 'A1B2C3', nombre: 'Cliente P.', telefono: '809***0100', fecha: '2026-12-16T15:00:00Z',
  producto: 'Kit de arrastre CG 125', productos: [kit], compra: 'sin_vinculo', precio_cotizado: 'RD$ 1,450', cotizador: 'luna', seleccionada: false, ...extra });
const permisos = { buscar: true, seleccionar: true, vincular: true, cancelar_ajena: false, corregir: false, anular: false };
const tarjeta = (extra) => ({ id: 'o1', codigo: 'A1B2C3', estado: 'evaluado', decision: 'bloqueado', motivo: 'respuesta_posterior', origen: 'mensaje',
  cotizador: 'luna', cliente: 'Cliente Prueba', cliente_vinculado: true, telefono: '809***0100', producto: 'Kit de arrastre CG 125',
  momento_precio: '2026-12-15T19:00:00Z', horas: 20, minutos_ventana: 120, consentimiento: 'vigente', mensaje: '¡Saludos! ¿Pudo resolver con el kit?',
  plantilla_id: 'P2', chat: 'chat-1', solicitud_permiso: null, historial: [],
  respuesta_posterior: { hay: true, tipo: 'exclusion_permanente', ultimo_momento: '2026-12-16T13:00:00Z', ultimo_msg: 'm9', conteo: 1, base: null }, ...extra });
const panel = (bandeja) => ({ config: { existe: true, modo: 'simulacion', horas_espera: 18, hora_inicio: 9, hora_fin: 18, dias: [1, 2, 3, 4, 5, 6],
  dias_entre_cliente: 7, limite_diario: 20, pausa: false, aprobacion_horas: 4, margen_ventana_min: 60, envio_real_autorizado: false,
  consentimiento_auto: false, solo_plantillas_sistema: true, version: 1, efectiva: {}, plantillas: [], caja_activa: true },
  bandeja, metricas: {}, vendedores: [] });
const metricas = { busquedas: 14, busquedas_con_coincidencias: 9, busquedas_sin_coincidencias: 5, seleccionadas: 6, selecciones_canceladas: 1,
  ventas_vinculadas: 5, compras_completas: 3, compras_parciales: 1, compras_diferentes: 1, cantidades_desconocidas: 0, vinculos_pendientes: 0,
  vinculos_fallidos: 0, vinculos_anulados: 0, duplicados_evitados: 1, cajeros_que_usaron: 1, clientes_identificados: 5,
  seguimientos_potencialmente_evitados: 4, monto_vinculado: 7250, tiempo_busqueda_ms: 18.4, tiempo_vinculacion_s: 240,
  pct_ventas_vinculadas: 4.2, pct_busquedas_con_coincidencias: 64.3, pct_selecciones_con_venta: 83.3, pct_vinculos_en_revision: 40,
  pct_contado_identificadas: 5.1, por_cotizador: { luna: 3, vendedor_panel: 0, vendedor_telefono: 2 },
  definiciones: { pct_ventas_vinculadas: 'ventas vinculadas ÷ facturas no anuladas hechas por participantes en el período',
    monto_vinculado: 'importe de las piezas cotizadas en las facturas vinculadas; NO es ingreso generado por Luna' } };
const estadoPiloto = (sinParticipantes) => ({
  piloto: sinParticipantes
    ? { existe: true, estado: 'configurado', vigente: false, dias: 7, participantes: 0 }
    : { existe: true, estado: 'activo', vigente: true, inicio: '2026-12-17T15:00:00Z', fin: '2026-12-24T15:00:00Z', dias: 7, dia: 2, dias_restantes: 6, participantes: 1 },
  bandera: true, seguimiento: { modo: 'simulacion', envio_real_autorizado: false, consentimiento_auto: false, horas_espera: 18 },
  participantes: sinParticipantes ? [] : [{ id: 'x1', usuario: 'u1', nombre: 'Cajero Prueba', estado: 'activo', incorporado_en: '2026-12-17T15:00:00Z', ventas: true }],
  candidatos: [{ usuario: 'u2', nombre: 'Cajero Dos (prueba)' }], metricas, historial: [{ accion: 'activar', creado: '2026-12-17T15:00:00Z' }] });

window.__respuestas = async (nombre, args) => {
  if (nombre === 'luna28_caja_estado') {
    if (esc === 'fuera') return { data: { activa: false, participa: false, motivo: 'no participa' }, error: null };
    return { data: { activa: true, participa: true, bandera: true, permisos, piloto: { estado: 'activo', dia: 2, dias: 7 } }, error: null };
  }
  if (nombre === 'luna28_caja_buscar') {
    if (esc === 'falla') return { data: null, error: { message: 'Luna no respondió (prueba)', code: '' } };
    if (esc === 'vacio') return { data: { metodo: 'telefono', solo_candidatos: false, resultados: [] }, error: null };
    return { data: { metodo: 'telefono', solo_candidatos: false, resultados: [ficha(), ficha({ oportunidad: 'o2', codigo: 'D4E5F6', producto: 'Catalina 41T',
      productos: [{ id: 'p2', descripcion: 'Catalina 41T', cotizada: 1, comprada: 0, pendiente: 1 }] })] }, error: null };
  }
  if (nombre === 'luna28_caja_seleccionar') return { data: { seleccion: 's-' + args?.p_oportunidad, repetida: false }, error: null };
  if (nombre === 'luna28_caja_cancelar') return { data: true, error: null };
  if (nombre === 'luna27_panel') return { data: panel([tarjeta(esc === 'verificado' ? { solicitud_permiso: 'm8',
    respuesta_posterior: { hay: true, tipo: 'consentimiento_aparente', ultimo_momento: '2026-12-16T13:00:00Z', ultimo_msg: 'm9', base: null } } : {})]), error: null };
  if (nombre === 'luna283_piloto') return { data: estadoPiloto(esc === 'sinparticipantes'), error: null };
  if (nombre === 'luna283_respuesta' || nombre === 'luna27_accion') return { data: { estado: 'descartado' }, error: null };
  return null;
};

function Caja() {
  const [sel, setSel] = useState(null);
  // Venta en curso con 1 kit (para «En esta venta»).
  const items = [{ producto_id: 'p1', cantidad: 1 }];
  return <div className="p-4 max-w-3xl"><h1 className="text-sm font-semibold">FACTURACIÓN · REPUESTOS MORLA (banco)</h1>
    <div className="text-xs">Cliente: CLIENTE DE CONTADO</div>
    <VincularWhatsAppCaja seleccion={sel} onSeleccion={setSel} clienteId={null} empresaId="E-PRUEBA" usuarioId="u1" items={items} />
    <div id="venta-sigue" className="mt-2 text-xs">La venta sigue disponible</div></div>;
}
createRoot(document.getElementById('root')).render(<>{vista === 'caja' ? <Caja /> : <div className="p-2"><LunaSeguimiento /></div>}<Toaster /></>);
window.__listo = true;
