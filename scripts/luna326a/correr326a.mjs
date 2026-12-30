// Luna 3.2.6-A — corredor de T01–T07 (los MISMOS siete casos congelados). Lo usan la prueba local y el laboratorio privado: nunca envía nada.
// Historial: cronológico y sin mensajes futuros. Lo que contestó el motor anterior NO se le muestra como si lo hubiera dicho este motor: en su
// lugar va la respuesta simulada de este turno. Única excepción, declarada en el turno (`contexto_historico`): cuando el cliente ACEPTA una
// oferta concreta que recibió de verdad («Si por favor»), esa oferta se conserva, porque sin ella la frase no significa nada; entonces la memoria
// vuelve a como estaba antes de la respuesta simulada que NO se usó (un caso abierto por ella no existió).
import { orquestarCanal } from '../../supabase/functions/_shared/luna326/turno.mjs';
import { capacidades } from '../../supabase/functions/_shared/luna326/canales.mjs';
import { leerMensaje } from '../../supabase/functions/_shared/luna326/pendientes.mjs';
import { estadoTienda } from '../../supabase/functions/_shared/luna2924/produccion.mjs';
import { ordenar } from '../../supabase/functions/_shared/luna326/envios.mjs';
import { CASOS_326 } from '../luna326/casos326.mjs';
export const TENANT = '00000000-0000-0000-0000-000000000001';
const SIN_ANALIZAR = { estado: 'pendiente', resumen: 'foto recibida, sin analizar', interpretacion: null };

export async function correrCaso(id, { fuente, metadatos, tienda, conocimiento = null, proveedor, videos = {}, fotos = {}, canal = 'tiktok', tenant = TENANT, mensajes = CASOS_326[id].mensajes, prefijo = 'lab326a-' }) {
  const M = ordenar(mensajes.map((m, i) => ({ ...m, id: `${id}-${i}`, tenant_id: tenant, canal, ...(m.video ? { video: `9000000000${id.slice(1)}0${i}` } : {}) })));
  const agrupar = capacidades(canal).agruparMs || 20e3, historial = [], turnos = [];
  let estado = null, estadoAntes = null, propia = null; // propia = respuesta simulada pendiente de entrar al historial
  for (let i = 0; i < M.length; i++) {
    const m = M[i];
    if (m.quien !== 'cliente') {
      if (m.automatico) continue;
      const prox = M.slice(i + 1).find((x) => !x.automatico), oferta = m.quien === 'luna' && prox?.quien === 'cliente' && leerMensaje(prox, [...historial, m]).clase === 'aceptacion';
      if (m.quien === 'luna' && propia && !oferta) { historial.push({ ...propia, cuando: m.cuando }); propia = null; turnos.push({ motor_anterior: m.texto, usado: false }); continue; }
      if (m.quien === 'luna') { if (propia) estado = estadoAntes; propia = null; historial.push(m); turnos.push({ motor_anterior: m.texto, usado: true, contexto_historico: 'oferta real que el cliente acepta después' }); continue; }
      if (propia) { historial.push(propia); propia = null; }
      historial.push(m); turnos.push({ vendedor: m.texto }); continue;
    }
    if (propia && propia.cuando <= m.cuando) { historial.push(propia); propia = null; }
    const sig = M.slice(i + 1).find((x) => !x.automatico);
    if (sig?.quien === 'cliente' && sig.cuando - m.cuando <= agrupar) { historial.push(m); turnos.push({ cliente: m.texto, junto: true }); continue; }
    const ahora = m.cuando + agrupar, t0 = Date.now(), antes = { ll: proveedor.llamadas || 0, e: proveedor.tokens?.entrada || 0, s: proveedor.tokens?.salida || 0, c: proveedor.tokens?.entrada_cache || 0, u: proveedor.costo_oficial || 0 };
    const r = await orquestarCanal({ mensaje: m, historial: [...historial], conversacion: { id: prefijo + id, tenant_id: tenant, canal }, estado, ahora,
      fuentes: { inventario: fuente, metadatos, sistema: null, tienda, conocimiento }, estadoTienda: estadoTienda(tienda?.horario, ahora),
      fotos: [...historial, m].filter((x) => x.foto).slice(-3).map((x) => ({ mensaje_id: x.id, ...(fotos[x.id] || SIN_ANALIZAR) })),
      opciones: { sinCentavos: false, revisionEnvio: true }, proveedor }, { canal, videos });
    if (proveedor.errorFatal) break;
    estadoAntes = estado; estado = r.estado; historial.push(m);
    if (r.texto) propia = { id: m.id + '-sim', quien: 'luna', texto: r.texto, cuando: ahora, tipo: 'text', tenant_id: tenant, canal };
    turnos.push({ cliente: m.texto, accion: r.accion, texto: r.texto, sugerencia: r.sugerencia_interna, origen_texto: r.origen_texto, motivos_sustitucion: r.motivos_sustitucion || [], motivo: r.motivo || null,
      propuestas_del_modelo: (r.borradores || []).map((b) => ({ intento: b.intento, accion: b.accion, texto: b.respuesta, autorizada: b.autorizada, bloqueos: b.bloqueos.map((x) => x.motivo) })),
      correcciones: [...(r.correcciones_orquestador || []), ...(r.correcciones_canal || [])], supervisor: r.supervisor ? { autorizada: r.supervisor.autorizada, rechazadas: r.supervisor.rechazadas || [] } : null,
      lineas: (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, estado: l.estado, codigo: l.codigo || null, precio_centavos: l.precio_unitario ?? null })), herramientas: (r.herramientas || []).map((h) => h.herramienta), consultas_inventario: r.consultas ?? 0,
      oportunidad: r.oportunidad, aprendizaje: r.propuesta_aprendizaje, canal: r.canal326, sin_modelo: !!r.sin_modelo, ms: Date.now() - t0,
      modelo: { llamadas: (proveedor.llamadas || 0) - antes.ll, entrada: (proveedor.tokens?.entrada || 0) - antes.e, salida: (proveedor.tokens?.salida || 0) - antes.s, cache: (proveedor.tokens?.entrada_cache || 0) - antes.c, costo_usd: +((proveedor.costo_oficial || 0) - antes.u).toFixed(7) }, enviado: false });
  }
  return { id, titulo: CASOS_326[id]?.titulo, fecha: CASOS_326[id]?.fecha, turnos, estado };
}
