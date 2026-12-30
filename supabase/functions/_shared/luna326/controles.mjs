// Luna 3.2.6-A — CONTROLES DEL CANAL sobre lo que escribió GPT-6 Luna. No redactan: dicen QUÉ está mal y por qué, para que el modelo lo rehaga
// una vez (la regeneración única del orquestador). Solo hay controles de verdad comercial: identidad, existencia, precio, compatibilidad,
// lo que no se vio (video/foto), lo que no se sabe (un lugar, una palabra) y no repetir una pregunta. El estilo es del modelo.
import { plano } from '../luna29/texto.mjs';
import { situacion } from './productos.mjs';

const CONTINUA = /\b(?:sigue|siguen|continua|continuan|todavia|aun)\b[^.?!]{0,30}\b(?:agotad\w*|sin existencia|sin inventario|no (?:hay|esta disponible))/;
const AGOTADO = /\b(?:agotad\w*|sin existencia|no (?:hay|tenemos|queda\w*)\b)/, REGRESO = /\b(?:ya (?:llego|hay|esta disponible|volvio)|volvio a|de nuevo disponible)\b/;
const DUDA = /\b(?:confirm\w*|verific\w*|revis\w*|asegur\w*|no (?:dice|indica|especifica|aparece|consta|se)|falta|depende|si es|si (?:le|te) sirve|no estoy segur\w*)\b/;
const OTRA = /\b(?:otr[oa]s?|opcion(?:es)?|alternativa\w*|diferentes?|distint[oa]s?)\b/;
const MODELO = /\bmodelo\b|\b(?:que|cual) (?:es (?:la|tu) )?(?:marca|moto|pasola)\b/;
const LUGAR = /\b(?:prueba|busca\w*|pregunta|ve|puedes ir|consiguela|la consigues|lo consigues|la puedes (?:conseguir|encontrar)|lo puedes (?:conseguir|encontrar)|te recomiendo)\b[^.?!]{0,30}\ben\b (?!existencia|inventario|cuanto|este|esta conversacion)/;
const FOTO = /\b(?:manda\w*|envia\w*|pasa\w*|compart\w*|otra)\b[^.?!]{0,25}\bfotos?\b/, DETALLE = /\b(?:codigo|numero|grabad\w*|etiqueta|medida|dientes|lado|referencia|empaque|caja)\b/;
const VE_VIDEO = /\b(?:vi|veo|vimos|vemos|revise|mire|observ\w+|se ve|aparece|muestra|sale)\b[^.?!]{0,35}\bvideo\b|\b(?:en el|tu|el) video\b[^.?!]{0,25}\b(?:se ve|muestra|aparece|sale|veo)\b/;
const VE_FOTO = /\b(?:veo|vi|se ve|se aprecia|parece|muestra\w*)\b[^.?!]{0,35}\b(?:fotos?|imagen(?:es)?)\b|\b(?:fotos?|imagen(?:es)?)\b[^.?!]{0,20}\b(?:se ve|se aprecia|parece|veo|muestra\w*)\b/;
const NO_VE = /\bno (?:puedo|pude|podemos|me deja|logro|alcanzo|se (?:puede|pudo))\b|\bsin (?:poder )?ver\b/;
const NO_ENTIENDE = /\bno (?:me|te|lo|la|se|estoy|reconozco|entiend\w*|entend\w*|identific\w*|ubico)\b|\brefieres\b/;
const partes = (t) => String(t).split(/\n+|(?<=[.!?])\s+/).filter((s) => s.trim());

/**
 * c = { video: 'sin_ver'|null, fotos: { hay, vistas }, historico: { estado, producto, hoy }, acepta, lineas, dudosas, exploraciones, clase, moto, atributos: [nombre],
 *       rara, dondeConseguir, direccion, modeloPreguntado }
 * → [{ afirmacion, motivo, tipo }]
 */
export function revisarTexto(texto, c) {
  const b = [], malo = (tipo, afirmacion, motivo) => { if (!b.some((x) => x.tipo === tipo)) b.push({ tipo, afirmacion: String(afirmacion).trim().slice(0, 80), motivo }); };
  const t = plano(texto || ''), segs = partes(texto || '').map((s) => ({ s, p: plano(s) })), precio = /RD\$/.test(texto || '');
  if (!t) return b;
  for (const { s, p } of segs) {
    if (c.video === 'sin_ver' && VE_VIDEO.test(p) && !NO_VE.test(p)) malo('finge_video', s, 'el video no se pudo ver: no digas qué muestra');
    if (c.fotos?.hay && !c.fotos.vistas && VE_FOTO.test(p) && !NO_VE.test(p)) malo('finge_foto', s, 'esas fotos no se han analizado: no digas qué se ve en ellas');
    if (c.dondeConseguir && LUGAR.test(p) && !/\bno (?:tengo|tenemos|conozco|se)\b/.test(p)) malo('lugar_inventado', s, 'no hay un lugar ni suplidor confirmado: no recomiendes dónde buscarla');
    if (c.fotos?.hay && FOTO.test(p) && !DETALLE.test(p)) malo('repite_foto', s, 'ya mandó fotos: pide un dato concreto (marca y modelo, cilindraje, código grabado, medida), no otra foto igual');
  }
  // ── Identidad del producto anterior ──
  const sit = situacion(c.historico), cont = segs.find((x) => CONTINUA.test(x.p));
  if (cont && sit !== 'agotado') malo('continuidad', cont.s, sit === 'disponible' ? 'ese producto exacto HOY tiene existencia: no digas que sigue agotado' : 'no está identificado cuál era el producto anterior (que otra referencia esté agotada no lo prueba): di que falta verificar cuál era');
  if (c.historico && sit === 'disponible' && !cont) { const x = segs.find((y) => AGOTADO.test(y.p) && /\b(?:mencion\w*|consulta\w*|anterior|dijimos|hablamos)\b/.test(y.p)); if (x) malo('continuidad', x.s, 'ese producto exacto HOY tiene existencia: no digas que está agotado'); }
  if (c.historico && sit === 'agotado') { const x = segs.find((y) => REGRESO.test(y.p) && !OTRA.test(y.p)); if (x) malo('continuidad', x.s, 'ese producto exacto sigue en existencia 0: no volvió'); }
  if (c.acepta && c.historico?.agotado) {
    if (sit === 'agotado' && !AGOTADO.test(t)) malo('omite_anterior', 'producto anterior', 'aceptó que se verificara ESE producto: dile que ese sigue agotado antes de ofrecer otra cosa');
    if (sit === 'disponible' && AGOTADO.test(t) && !b.some((x) => x.tipo === 'continuidad')) malo('continuidad', 'agotado', 'el producto que aceptó verificar HOY tiene existencia');
    if (/^falta/.test(sit) && !DUDA.test(t)) malo('omite_anterior', 'producto anterior', 'no se sabe cuál era exactamente el que se le mencionó: dilo, falta verificarlo');
  }
  // ── Alternativas, atributos y compatibilidad ──
  const lineas = c.lineas || [], buenas = lineas.filter((l) => l.codigo && !(c.dudosas || []).includes(l));
  if (precio && c.historico?.producto && lineas.some((l) => l.codigo) && !lineas.some((l) => l.codigo === c.historico.producto.codigo) && !OTRA.test(t)) malo('alternativa', 'precio', 'ese precio es de OTRA referencia, no de la que se le había mencionado: preséntala como otra opción');
  for (const a of c.atributos || []) if (precio) {
    const raiz = plano(a).slice(0, 7), x = segs.filter((y) => y.p.includes(raiz));
    if (!x.length) malo('atributo', a, `la pidió «${a}» y el inventario no dice si lo es: avísale que eso falta confirmarlo`);
    else if (!x.some((y) => DUDA.test(y.p))) malo('atributo', x[0].s, `el inventario no dice que sea «${a}»: no lo afirmes, falta confirmarlo`);
  }
  if (lineas.length && !buenas.length && precio) malo('compatibilidad', 'precio', 'esa pieza el catálogo la registra para otra moto: no le des precio como si fuera la suya');
  if ((c.dudosas || []).length && !DUDA.test(t)) malo('compatibilidad', 'pieza parecida', 'esa pieza el catálogo la registra para otra moto: di que falta confirmar si le sirve');
  if (c.clase) for (const e of c.exploraciones || []) for (const f of e.filas.filter((x) => x.relacion === 'otra_clase')) {
    const m = plano([f.modelo, f.descripcion].join(' ')).match(/\b(?:cg|crf|xr|gy|ax|cd|dt) ?-?(?:\d{2,3}|r6)\b/)?.[0];
    if (m && t.replace(/ /g, '').includes(m.replace(/ /g, ''))) malo('otro_tipo_de_moto', m, `el cliente tiene una ${c.clase}: no le menciones ${m.toUpperCase()}, es de otro tipo de moto`);
  }
  const propias = (c.exploraciones || []).flatMap((e) => e.filas).filter((f) => ['misma_moto', 'misma_marca'].includes(f.relacion));
  if (!c.historico && (c.exploraciones || []).length && !propias.length && !buenas.length && segs.some((x) => /\bagotad\w*/.test(x.p))) malo('agotado_ajeno', 'agotado', 'lo agotado es de otra moto, no de la suya: no digas que la suya está agotada; di que falta confirmar cuál es');
  // ── Lo que no se sabe ──
  if (c.rara) { if (precio) malo('palabra_desconocida', c.rara, `no se sabe qué es «${c.rara}»: no des precio`); if (!/\?/.test(texto)) malo('palabra_desconocida', c.rara, `no se sabe qué es «${c.rara}»: pregúntaselo de forma concreta`);
    if (c.raraJuego && !/\b(?:juego|kit|set)s?\b/.test(t)) malo('palabra_desconocida', 'juego', 'pide un juego y no dijo cuál: pregúntale también qué juego necesita');
    const x = segs.find((y) => y.p.includes(plano(c.rara)) && !/\?/.test(y.s) && !/[«»"“”']/.test(y.s) && !NO_ENTIENDE.test(y.p)); if (x) malo('palabra_desconocida', x.s, `no se sabe qué es «${c.rara}»: no lo des por entendido`); }
  if (c.siVenden?.hay && !/\b(?:si|claro|tenemos|trabajamos|vendemos|contamos)\b/.test(t)) malo('no_contesta', 'repuestos', 'preguntó si vendemos repuestos para su moto y el catálogo dice que sí: contéstaselo');
  if (c.modeloPreguntado && segs.some((x) => /\?/.test(x.s) && MODELO.test(x.p))) malo('repite_modelo', 'modelo', 'ya se le preguntó el modelo y siguió describiendo la pieza: no lo repitas; pide otro dato concreto (cilindraje, código grabado, medida) o deja la solicitud con el equipo');
  if (c.direccion && !t.includes(plano(c.direccion).split(/[,.]/).filter((x) => x.trim().length > 3)[0]?.trim() || '')) malo('falta_direccion', 'ubicación', `también preguntó dónde estamos: contesta «${c.direccion}»`);
  return b;
}
export const preguntaModelo = (t) => partes(t || '').some((s) => /\?/.test(s) && MODELO.test(plano(s)));

/** De dónde salió el texto final (para no presentar como GPT lo que escribió el código). */
export function origenDe({ r, final, corregido }) {
  if (!final) return r.sin_modelo ? 'omision_sin_modelo' : 'omision';
  if (r.sin_modelo) return 'determinista';
  if (corregido?.sustituida) return 'sustituida_por_codigo';
  const n = (x) => plano(x || '').replace(/[^a-z0-9]+/g, ' ').trim(), f = n(final), i = (r.borradores || []).findIndex((x) => n(x.respuesta) === f), dentro = (r.borradores || []).some((x) => x.respuesta && f.includes(n(x.respuesta)));
  if (i === 0) return 'modelo'; if (i > 0) return 'modelo_regenerada';
  return dentro ? 'modelo_con_agregado_del_codigo' : 'sustituida_por_codigo';
}
