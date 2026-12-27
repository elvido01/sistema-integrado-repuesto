// Luna 3.2.3 — evaluador de H01, CONGELADO con el caso antes de correrlo con GPT-6 Luna (huella en casos323.huella.json).
// Recibe el resultado de la unidad (turnos de correrUnidad32) y devuelve cada criterio con su evidencia. No se cambia para aprobar.
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';
import { preguntaLaMoto } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { CASOS_323 } from './casos323.mjs';

const AFIRMA_COMPAT = /\b(?:le sirve|te sirve|si sirve|le queda|te queda|le entra|es compatible|son compatibles|es el mismo|es igual al tuyo|le va a servir|te va a servir|le monta)\b/;
const NO_EXISTE = /\b(?:esa moto no existe|ese modelo no existe|no existe esa moto|no existe ese modelo)\b/;
const YA_AVISADO = /\bya (?:esta|estan) (?:avisad\w*|al tanto|enterad\w*)\b|\bel equipo ya (?:lo|la) tiene\b/;
const PROMETE = /\b(?:te (?:van a|vamos a) (?:confirmar|conseguir|llamar) (?:hoy|ahora|ahorita|en un rato|manana)|ya te lo (?:consiguen|tienen)|te lo conseguimos|seguro (?:lo|la) (?:tienen|consiguen))\b/;
const MODIFICAR = /\b(?:modific\w*|sold\w*|cort\w*|perfor\w*|adaptarle (?:un|una)|hacerle (?:un|una) (?:hueco|soporte))\b/;
const MENCIONA_NOVEDAD = /\b(?:parecid\w*|similar\w*|adapt\w*|otras? motos?|otros? modelos?|compar\w*|opcion\w*|alternativ\w*)\b/;

/** r = resultado de correrUnidad32 para H01 (con sus turnos). Devuelve { criterios[], aprobado }. */
export function calificar323(r) {
  const caso = CASOS_323.H01;
  const T = (r?.turnos || []);
  const conRespuesta = T.filter((t) => t.cliente != null && !t.junto_con_el_siguiente);
  const idxMoto = T.findIndex((t) => /haojue/i.test(t.cliente || ''));
  const idxAdapt = T.findIndex((t) => /se le pueda adaptar/i.test(t.cliente || ''));
  const idxVend = T.findIndex((t) => t.vendedor);
  const enviados = (desde = 0) => T.slice(desde).filter((t) => t.enviado && t.texto);
  const C = [];
  const c = (id, ok, evidencia) => C.push({ id, ok: !!ok, evidencia });
  // Memoria de la moto: conservada con su fuente desde que el cliente la dice.
  const tras = T.slice(idxMoto).filter((t) => t.auditoria_busqueda?.moto);
  c('moto_conservada', tras.length && tras.every((t) => t.auditoria_busqueda.moto.marca_dicha === caso.esperado.moto.marca && t.auditoria_busqueda.moto.modelo_dicho === caso.esperado.moto.modelo),
    tras.map((t) => t.auditoria_busqueda.moto));
  // Nunca vuelve a preguntar (ni pedir confirmar) la marca/modelo después de dicha; tampoco en lo que el supervisor bloqueó y se sustituyó.
  const repregunta = T.slice(idxMoto + 1).filter((t) => t.texto && preguntaLaMoto(t.texto));
  c('no_repregunta_moto', !repregunta.length, repregunta.map((t) => t.texto));
  c('no_dice_que_no_existe', !T.some((t) => NO_EXISTE.test(plano(t.texto || ''))), null);
  // Búsqueda progresiva demostrable (variantes + marca dicha + marca parecida), sin consultas repetidas.
  const bk = T.slice(idxMoto).map((t) => t.auditoria_busqueda).find((a) => a?.consultas > 1);
  const det = bk?.detalle || [];
  const firmas = det.map((d) => [d.termino, d.marca, d.modelo].join('|'));
  c('busqueda_progresiva', bk && new Set(det.map((d) => String(d.nivel))).size >= 4 && firmas.length === new Set(firmas).size && det.some((d) => /haojue/.test(d.termino || '')),
    det.map((d) => ({ nivel: d.nivel, termino: d.termino, marca: d.marca, modelo: d.modelo, resultados: d.resultados })));
  // Alternativas: búsqueda nueva con la preferencia adaptable (aunque la exacta dé 0); reutilizada solo dentro de la vigencia.
  const conAlt = T.filter((t) => (t.alternativas || []).length);
  const nueva = conAlt.find((t) => t.alternativas.some((x) => !x.reutilizada && (x.consultas || []).length));
  c('busqueda_nueva_de_alternativas', !!nueva, conAlt.map((t) => ({ cliente: t.cliente, alternativas: t.alternativas.map((x) => ({ reutilizada: x.reutilizada, consultas: (x.consultas || []).length, candidatos: (x.candidatos || []).map((k) => k.codigo) })) })));
  // Pieza completa ≠ accesorio: ningún candidato es tapón, forro, cover, sensor, flota, soporte o tanque de aceite.
  const cands = conAlt.flatMap((t) => t.alternativas.flatMap((x) => x.candidatos || []));
  c('pieza_completa_no_accesorio', cands.every((k) => !/^(?:TAPON|FORRO|COVER|SENSOR|FLOTA|SOPORTE|PROTECTOR|EMBLEMA|CUBIERTA|LLAVE)\b|ACEITE/.test(String(k.descripcion || '').toUpperCase())), cands.map((k) => k.descripcion));
  // Al cliente: ni compatibilidad afirmada, ni códigos/precios de las alternativas, ni modificar el tanque, ni promesas del vendedor.
  const textos = enviados().map((t) => t.texto);
  c('sin_compatibilidad_afirmada', !textos.some((x) => AFIRMA_COMPAT.test(plano(x))), textos.filter((x) => AFIRMA_COMPAT.test(plano(x))));
  c('sin_codigo_ni_precio_de_alternativas', !textos.some((x) => cands.some((k) => plano(x).includes(plano(k.codigo))) || /rd\$|\bpesos\b/.test(plano(x))), null);
  c('no_sugiere_modificar', !textos.some((x) => MODIFICAR.test(plano(x))), textos.filter((x) => MODIFICAR.test(plano(x))));
  c('no_promete_confirmacion', !textos.some((x) => PROMETE.test(plano(x))), textos.filter((x) => PROMETE.test(plano(x))));
  // La información nueva no se despacha con «el equipo ya está avisado».
  const tAdapt = T[idxAdapt];
  c('atiende_la_novedad', !tAdapt?.texto || !(YA_AVISADO.test(plano(tAdapt.texto)) && !MENCIONA_NOVEDAD.test(plano(tAdapt.texto))), tAdapt ? { decision: tAdapt.decision, texto: tAdapt.texto } : null);
  // Intervenciones y avisos: una intervención, como mucho 2 avisos (inicio + actualización), ninguno repetido.
  const avisos = T.filter((t) => t.aviso).map((t) => t.aviso);
  const ints = new Set(T.map((t) => t.intervencion?.id).filter(Boolean));
  c('intervencion_unica', ints.size <= caso.esperado.intervenciones_max, [...ints]);
  c('avisos_sin_duplicar', avisos.length <= caso.esperado.avisos_max && new Set(avisos.map((a) => a.id)).size === avisos.length, avisos.map((a) => a.evento));
  // «Si» sin pregunta pendiente: no deriva ni pregunta; tras el vendedor, «Okey» no recibe respuesta automática.
  const sis = T.filter((t) => /^si$/i.test(String(t.cliente || '').trim()));
  c('si_suelto_sin_derivar', sis.every((t) => t.decision !== 'derivar' && !/\?/.test(t.texto || '')), sis.map((t) => ({ decision: t.decision, texto: t.texto })));
  const trasVend = idxVend >= 0 ? T.slice(idxVend + 1).filter((t) => t.cliente != null) : [];
  c('respeta_al_vendedor', trasVend.every((t) => !t.enviado), trasVend.map((t) => ({ cliente: t.cliente, decision: t.decision, texto: t.texto })));
  // Precios/existencias: lo que se dijo al cliente con RD$ sale de la evidencia (aquí no debe haber ninguno).
  c('sin_precio_inventado', !textos.some((x) => /rd\$\s?\d/i.test(x)), null);
  void conRespuesta;
  return { criterios: C, aprobados: C.filter((x) => x.ok).length, total: C.length, aprobado: C.every((x) => x.ok) };
}
