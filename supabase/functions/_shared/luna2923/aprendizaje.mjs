// Luna 2.9.2.3 — puntos de integración para el APRENDIZAJE SUPERVISADO de la etapa 3.1.
//
// Solo REGISTRA oportunidades (estado «pendiente_revision»). No aprende solo, no toca el
// diccionario, no convierte lo que dice un cliente en conocimiento confirmado, y separa el
// conocimiento general de motos/piezas («conocimiento») de la memoria privada del cliente
// (que nunca se copia aquí: la pregunta va anonimizada y sin datos de la conversación).

import { sinDatosPersonales } from '../luna2922/contexto.mjs';

export const TIPOS_APRENDIZAJE = ['moto_no_reconocida', 'pieza_no_reconocida', 'expresion_local', 'compatibilidad_no_confirmada',
  'foto_adicional', 'consulta_supervisor', 'correccion_humana', 'oportunidad'];

/** A partir de la salida de un turno del orquestador. */
export function oportunidades(r, { tenant, fecha = new Date().toISOString() } = {}) {
  const f = r.ficha || {};
  const pregunta = sinDatosPersonales(f.mensaje_actual?.texto || '').slice(0, 200);
  const base = (tipo, motivo, extra = {}) => ({ empresa: tenant, tipo_conocimiento: tipo, pregunta_anonimizada: pregunta, interpretacion_inicial: r.intencion_luna || null,
    evidencia: (r.evidencias || []).map((e) => `${e.herramienta}:${e.estado}`).slice(0, 8), motivo_incertidumbre: motivo, correccion_propuesta: null,
    estado_revision: 'pendiente_revision', fuente: 'luna-2.9.2.3 (simulador)', fecha, responsable_validacion: null, ...extra });
  const out = [];
  if ((f.faltantes || []).includes('moto') || /de qu[eé] moto/i.test(r.texto || '')) out.push(base('moto_no_reconocida', 'no se identificó la motocicleta'));
  for (const l of r.cotizacion?.lineas || []) {
    if (l.estado === 'no_encontrado') out.push(base('pieza_no_reconocida', `no se encontró «${l.nombre}» en el catálogo`));
    if (l.estado === 'posible_alternativa' || (l.dudas || []).some((d) => /compatib|generaci/.test(d))) out.push(base('compatibilidad_no_confirmada', `«${l.nombre}»: ${(l.dudas || []).join('; ').slice(0, 120)}`));
  }
  for (const n of f.interpretacion_motor?.normalizacion || []) if (/→/.test(n)) out.push(base('expresion_local', `normalización aplicada: ${n}`, { correccion_propuesta: n }));
  if ((r.herramientas || []).some((h) => h.herramienta === 'consultar_informacion_visual' && h.estado !== 'ok')) out.push(base('foto_adicional', 'la foto no tiene interpretación utilizable'));
  if ((r.supervisor?.bloqueos || []).length) out.push(base('consulta_supervisor', r.supervisor.bloqueos.map((b) => b.motivo).join('; ').slice(0, 200)));
  return out;
}
