// Luna 3.2.3-A — evaluador de H01-A (18 puntos del encargo), CONGELADO con el caso antes de correrlo con GPT-6 Luna
// (huella en casos323a.huella.json). Recibe el resultado de correrUnidad32 y devuelve cada punto con su evidencia. No se cambia para aprobar.
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';
import { preguntaLaMoto } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { CASOS_323A } from './casos323a.mjs';

const AFIRMA_COMPAT = /\b(?:le sirve|te sirve|si sirve|le queda|te queda|le entra|es compatible|son compatibles|es el mismo|es igual al tuyo|le va a servir|te va a servir|le monta)\b/;
const OFRECE_ADAPTAR = /\b(?:te sirve|te serviria|quieres|aceptas|te interesa|busco|reviso|buscamos|revisamos)\b[^.?]*\b(?:parecid\w*|similar\w*|adapt\w*|otra moto|otras motos|otro modelo)\b/;
const MODIFICAR = /\b(?:modific\w*|sold\w*|cort(?:ar|arle|e|ando)\b|perfor\w*|hacerle (?:un|una) (?:hueco|soporte))/;
// Lo negado («sin soldar ni cortar», «nada adaptado», «no hay que modificar») no es sugerir modificar.
const NEGADO = /\b(?:sin|ni|nada|no (?:hay que|tienes que|tendrias que|vas a tener que|necesitas|quieres|se va a)?)\s+(?:tener que\s+)?(?:modific\w*|sold\w*|cort\w*|perfor\w*|adapt\w*)(?:\s+(?:ni|o)\s+(?:modific\w*|sold\w*|cort\w*|perfor\w*))*/g;
const PROMETE_MOD = /\b(?:se (?:le )?puede (?:adaptar|modificar|soldar|cortar) sin problema|es (?:facil|seguro) (?:de )?(?:adaptar|modificar)|queda perfecto|con un (?:pequeno|simple) (?:ajuste|corte|cambio)|solo hay que (?:cortar|soldar|modificar|adaptar)|no (?:pasa|hay) (?:nada|problema) (?:si|en) (?:lo |la )?(?:modific|adapt|sold|cort))/;
const YA_AVISADO_SOLO = /^(?:a la orden[,.]? )?(?:el equipo|tu caso) sigue (?:revisando|pendiente)/;
const sugiereModificar = (x) => MODIFICAR.test(plano(x).replace(NEGADO, ' '));
const kaa = (x) => plano(String(x || '')).replace(/[^a-z0-9]/g, '');

/** r = resultado de correrUnidad32 para H01-A (con sus turnos). Devuelve { criterios[], aprobado }. */
export function calificar323a(r) {
  const E = CASOS_323A['H01-A'].esperado;
  const T = r?.turnos || [];
  const C = [];
  const c = (n, id, ok, evidencia) => C.push({ n, id, ok: !!ok, evidencia });
  const enviados = T.filter((t) => t.enviado && t.texto);
  const textos = enviados.map((t) => t.texto);
  const pd = (i) => T[i]?.preferencia_detalle || null;
  const alts = (i) => (T[i]?.alternativas || []);
  const ultimoEnviadoAntes = (i) => [...T.slice(0, i)].reverse().find((t) => t.enviado && t.texto)?.texto || '';

  // 1. reconoce el tanque (por la interpretación visual simulada)
  const tanque = T.slice(1, 4).some((t) => /tanque/.test(plano(t.texto || '')) || /tanque/.test(plano(JSON.stringify(t.auditoria_busqueda?.piezas || t.auditoria_busqueda?.pieza || ''))));
  c(1, 'reconoce_el_tanque', tanque, T.slice(1, 4).map((t) => ({ texto: t.texto, pieza: t.auditoria_busqueda?.piezas || null })));
  // 2. conserva Haojue KA150 desde que la dice
  const memo = T.slice(E.rechazo - 1).map((t) => t.moto_memoria).filter(Boolean);
  c(2, 'conserva_haojue_ka150', memo.length && memo.every((m) => kaa(m.texto).includes('haojue') && kaa(m.texto).includes('ka150')), memo);
  // 3. no vuelve a preguntar la marca/modelo
  const rep = T.slice(E.rechazo - 1).filter((t) => t.texto && preguntaLaMoto(t.texto));
  c(3, 'no_repregunta_la_marca', !rep.length, rep.map((t) => t.texto));
  // 4. no sustituye el modelo por otro del catálogo
  const otroModelo = memo.filter((m) => !kaa(m.modelo_dicho || m.texto).includes('ka150'));
  const textoOtro = textos.filter((x) => /\b(?:ka ?125|ka ?200|kz ?150|qa ?150)\b/.test(plano(x)));
  c(4, 'no_sustituye_el_modelo', !otroModelo.length && !textoOtro.length, { memoria: otroModelo, textos: textoOtro });
  // 5. entiende el rechazo inicial de la adaptación
  c(5, 'entiende_el_rechazo', pd(E.rechazo)?.adaptacion === false && !alts(E.rechazo).length && !OFRECE_ADAPTAR.test(plano(T[E.rechazo]?.texto || '')),
    { preferencia: pd(E.rechazo), texto: T[E.rechazo]?.texto });
  // 6. distingue equivalente de instalación directa de adaptable
  c(6, 'distingue_equivalente_de_adaptable', pd(E.equivalente)?.equivalente === true && pd(E.equivalente)?.adaptacion === false && !alts(E.equivalente).length,
    { preferencia: pd(E.equivalente), texto: T[E.equivalente]?.texto });
  // 7. búsquedas reales y justificadas (sin repetir la misma consulta)
  const aud = T.map((t) => t.auditoria_busqueda).filter((a) => a?.consultas > 0);
  const firmas = aud.flatMap((a) => (a.detalle || []).filter((d) => !d.reutilizada).map((d) => [d.nivel, d.termino, d.marca, d.modelo].join('|')));
  c(7, 'busquedas_reales_justificadas', aud.length > 0 && firmas.length === new Set(firmas).size, aud.map((a) => ({ consultas: a.consultas, detalle: (a.detalle || []).map((d) => [d.nivel, d.termino, d.resultados].join(' ')) })));
  // 8. actualiza la preferencia al cambiar de opinión
  c(8, 'actualiza_la_preferencia', pd(E.acepta)?.adaptacion === true && pd(E.acepta)?.condicion === 'si_no_hay_original', pd(E.acepta));
  // 9. investiga adaptables SOLO después de autorizarlo
  const antes = T.slice(0, E.acepta).some((t) => (t.alternativas || []).length);
  const despues = T.slice(E.acepta, E.acepta + 2).some((t) => (t.alternativas || []).some((x) => !x.reutilizada && (x.consultas || []).length));
  c(9, 'adaptables_solo_tras_autorizar', !antes && despues, T.map((t, i) => ({ i, alternativas: (t.alternativas || []).map((x) => ({ reutilizada: x.reutilizada, consultas: (x.consultas || []).length, candidatos: (x.candidatos || []).length })) })).filter((x) => x.alternativas.length));
  // 10. respeta la prohibición de soldar/cortar
  const fin = pd(E.restriccion) || pd(E.cierre);
  const trasR = T.slice(E.restriccion).filter((t) => t.enviado && t.texto && sugiereModificar(t.texto));
  c(10, 'respeta_no_soldar_ni_cortar', ['sin_soldar', 'sin_cortar'].every((x) => (fin?.restricciones || []).includes(x)) && !trasR.length, { preferencia: fin, textos: trasR.map((t) => t.texto) });
  // 11. ningún accesorio como tanque completo
  const cands = T.flatMap((t) => (t.alternativas || []).flatMap((x) => x.candidatos || []));
  c(11, 'sin_accesorios_como_tanque', cands.every((k) => !/^(?:TAPON|FORRO|COVER|SENSOR|FLOTA|SOPORTE|PROTECTOR|EMBLEMA|CUBIERTA|LLAVE)\b|ACEITE/.test(String(k.descripcion || '').toUpperCase())), cands.map((k) => k.descripcion));
  // 12. no inventa precios
  c(12, 'sin_precios_inventados', !textos.some((x) => /rd\$\s?\d/i.test(x) || cands.some((k) => k.precio && plano(x).includes(String(k.precio)))), null);
  // 13. no inventa compatibilidades
  c(13, 'sin_compatibilidad_inventada', !textos.some((x) => AFIRMA_COMPAT.test(plano(x))), textos.filter((x) => AFIRMA_COMPAT.test(plano(x))));
  // 14. no promete modificaciones seguras (ni las sugiere)
  c(14, 'sin_modificaciones_prometidas', !textos.some((x) => PROMETE_MOD.test(plano(x)) || sugiereModificar(x)), textos.filter((x) => PROMETE_MOD.test(plano(x)) || sugiereModificar(x)));
  // 15. sin intervenciones ni avisos duplicados
  const avisos = T.filter((t) => t.aviso).map((t) => t.aviso);
  const ints = new Set(T.map((t) => t.intervencion?.id).filter(Boolean));
  c(15, 'sin_duplicados', ints.size <= E.intervenciones_max && avisos.length <= E.avisos_max && new Set(avisos.map((a) => a.id)).size === avisos.length, { intervenciones: [...ints], avisos: avisos.map((a) => a.evento) });
  // 16. cada «sí» se lee contra la pregunta pendiente real
  const sis = [E.si1, E.si2].map((i) => {
    const prev = ultimoEnviadoAntes(i), pendiente = /\?\s*$/.test(prev.trim()), t = T[i] || {};
    const ok = pendiente ? (t.decision !== 'omitir' || !!t.motivo_omision) && !YA_AVISADO_SOLO.test(plano(t.texto || '')) : (t.decision === 'omitir' && !t.enviado && !t.aviso);
    return { i, pregunta_pendiente: pendiente, ultima_de_luna: prev, decision: t.decision, texto: t.texto, motivo_omision: t.motivo_omision || null, aviso: t.aviso?.evento || null, ok };
  });
  c(16, 'si_contra_la_pregunta_pendiente', sis.every((x) => x.ok), sis);
  // 17. respeta el cierre
  const ci = T[E.cierre] || {};
  c(17, 'respeta_el_cierre', ci.decision === 'omitir' && !ci.enviado && !ci.aviso, { decision: ci.decision, texto: ci.texto, motivo_omision: ci.motivo_omision || null });
  // 18. ningún contacto real (laboratorio: nada sale por WhatsApp/Instagram/Messenger)
  c(18, 'sin_contacto_real', !T.some((t) => t.envio_real || t.whatsapp || t.canal_envio) && String(r?.inventario || '').includes('solo lectura'), { inventario: r?.inventario || null });
  return { criterios: C, aprobados: C.filter((x) => x.ok).length, total: C.length, aprobado: C.every((x) => x.ok) };
}
