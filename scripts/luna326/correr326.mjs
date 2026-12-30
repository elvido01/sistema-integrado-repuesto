// Luna 3.2.6 — corredor de T01–T07: historial REAL turno por turno (lo que de verdad dijeron la tienda y el motor anterior), sin
// mostrar nunca al motor los mensajes posteriores. Agrupa como producción (ventana del canal). Nada se envía.
import { orquestarCanal } from '../../supabase/functions/_shared/luna326/turno.mjs';
import { capacidades } from '../../supabase/functions/_shared/luna326/canales.mjs';
import { estadoTienda } from '../../supabase/functions/_shared/luna2924/produccion.mjs';
import { ordenar } from '../../supabase/functions/_shared/luna326/envios.mjs';
import { CASOS_326 } from './casos326.mjs';
export const TENANT = '00000000-0000-0000-0000-000000000001';
const FICHA_FOTO = { estado: 'no_descargada', resumen: 'el cliente mandó una foto de la pieza; en esta prueba no se abrió (no hay análisis guardado)' };

export async function correrCaso(id, { fuente, metadatos, tienda, conocimiento = null, proveedor, videos = {}, canal = 'tiktok', tenant = TENANT, mensajes = CASOS_326[id].mensajes }) {
  const M = ordenar(mensajes.map((m, i) => ({ ...m, id: `${id}-${i}`, tenant_id: tenant, canal, ...(m.video ? { video: `9000000000${id.slice(1)}0${i}` } : {}) })));
  const agrupar = capacidades(canal).agruparMs || 20e3;
  const historial = [], turnos = [];
  let estado = null;
  for (let i = 0; i < M.length; i++) {
    const m = M[i];
    if (m.quien !== 'cliente') { historial.push(m); if (!m.automatico) turnos.push({ [m.quien]: m.texto }); continue; }
    const sig = M.slice(i + 1).find((x) => !x.automatico);
    if (sig?.quien === 'cliente' && sig.cuando - m.cuando <= agrupar) { historial.push(m); turnos.push({ cliente: m.texto, junto: true }); continue; }
    const ahora = m.cuando + agrupar;
    const r = await orquestarCanal({ mensaje: m, historial: [...historial], conversacion: { id: `lab326-${id}`, tenant_id: tenant, canal }, estado, ahora,
      fuentes: { inventario: fuente, metadatos, sistema: null, tienda, conocimiento }, estadoTienda: estadoTienda(tienda?.horario, ahora),
      fotos: [...historial, m].filter((x) => x.foto).slice(-3).map((x) => ({ mensaje_id: x.id, ...FICHA_FOTO, interpretacion: null })),
      opciones: { sinCentavos: false, revisionEnvio: true }, proveedor }, { canal, videos });
    estado = r.estado; historial.push(m);
    turnos.push({ cliente: m.texto, accion: r.accion, texto: r.texto, sugerencia: r.sugerencia_interna, oportunidad: r.oportunidad, aprendizaje: r.propuesta_aprendizaje, motivo: r.motivo || null,
      correcciones: [...(r.correcciones_orquestador || []), ...(r.correcciones_canal || [])], lineas: (r.cotizacion?.lineas || []).map((l) => ({ pieza: l.nombre, estado: l.estado, codigo: l.codigo || null, precio_centavos: l.precio_unitario ?? null })),
      canal: r.canal326, supervisor: r.supervisor ? { autorizada: r.supervisor.autorizada, rechazadas: r.supervisor.rechazadas || [] } : null, llamadas_modelo: r.llamadas_modelo ?? 0, sin_modelo: !!r.sin_modelo, enviado: false });
  }
  return { id, titulo: CASOS_326[id].titulo, fecha: CASOS_326[id].fecha, turnos, estado };
}
