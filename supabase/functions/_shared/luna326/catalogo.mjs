// Luna 3.2.6-A — lo que dice el CATÁLOGO de lo que pide el cliente (solo lectura, sin IA): palabras que nadie conoce, modelos partidos,
// qué relación tiene cada fila con la moto y de qué clase es. Es evidencia: aquí no se decide ni se redacta la respuesta de Luna.
import { conceptoDeDescripcion, conceptoPorClave, CONCEPTOS, CONCEPTOS_CANAL } from '../luna29/diccionario.mjs';
import { piezasNombradas } from '../luna29/intencion.mjs';
import { plano, singular } from '../luna29/texto.mjs';

export const TODOS = [...CONCEPTOS, ...CONCEPTOS_CANAL];
export const lista = (xs, y = 'y') => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ` ${y} ` + xs.at(-1) : xs[0] || '');
export const FEM = /^(?:culata|botella|leva|careta|bomba|banda|goma|mica|junta|tapa|cadena|bujia|bateria|bobina|catalina|corona|manecilla|palanca|cola|estrella|valvula|horquilla)/;
export const PLURAL = (n) => /s$/.test(plano(n).split(' ')[0]);
export const art = (n) => (FEM.test(plano(n)) ? (PLURAL(n) ? 'las' : 'la') : PLURAL(n) ? 'los' : 'el');
export const conArt = (n) => `${art(n)} ${n}`;
export const UBICACION = /\b(?:(?:en )?donde (?:son|estan|es|queda\w*|se ubican|estan ubicados)|ubicacion|(?:cual es )?(?:la|su) direccion|en que parte (?:estan|son))\b/;
export const DEICTICO = /\b(?:disponible|precio|cuanto|cuesta|vale|lo tienen?|la tienen?|es[ea]|est[ea]|eso|hay)\b/;
export const DONDE_CONSEGUIR = /\b(?:donde|quien|algun lugar)\b.*\b(?:consegu\w*|consig\w*|encontrar\w*|tenga|venda\w*|comprar\w*)\b/;
export const SI_VENDEN = /\b(?:venden?|venta|tienen?|trabajan)\b.*\b(?:repuestos?|piezas?|partes?)\b/;
export const POSICION = { delantero: 'delantero', delantera: 'delantero', alante: 'delantero', trasero: 'trasero', trasera: 'trasero', atras: 'trasero' };
export const ATRIBUTOS = [[/\breforzad[oa]s?\b/, 'reforzado', /REFORZ/i], [/\binvertid[oa]s?\b/, 'invertida', /INVERT|INVR|INV\./i], [/\bgraduables?\b/, 'graduable', /GRADUAB/i]];
export const COMUNES = new Set(('completo completa original nuevo nueva moto motor pasola para tiene tienen precio cuanto esta este esa ese quiero necesito solo solamente saludos buenas buenos dias tardes noches amigo hermano gracias por favor '
  + 'delantero delantera trasero trasera atras alante izquierdo derecho derecha izquierda saliendo sale disponible parte pieza piezas repuesto repuestos goma color negro rojo azul blanco modelo marca').split(' '));

function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const esAnio = (w) => /^(?:199\d|20[0-3]\d)$/.test(w), esCc = (w) => /^\d{2,4}$/.test(w) && +w >= 50 && +w <= 1300 && !esAnio(w);

/** Palabra puesta donde va la pieza y que ni el diccionario ni el catálogo conocen («el juego gastos 200», «liderazgo delantero»). No se inventa qué es. */
export function piezaDesconocida(texto, { meta }) {
  const ws = plano(texto).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const conocida = (w) => COMUNES.has(w) || meta.palabras.has(w) || piezasNombradas(w, TODOS).length > 0;
  const cc = ws.find(esCc) || null, anio = ws.find(esAnio) || null;
  for (let i = 0; i < ws.length; i++) {
    const j = ['de', 'del', 'para'].includes(ws[i + 1]) ? i + 2 : i + 1;
    if (/^(?:juegos?|jgo|kit|set)$/.test(ws[i]) && /^[a-z]{4,}$/.test(ws[j] || '') && !conocida(ws[j])) return { tipo: 'juego', palabra: ws[j], cc, anio };
    if (POSICION[ws[i + 1]] && /^[a-z]{5,}$/.test(ws[i]) && !conocida(ws[i])) return { tipo: 'posicion', palabra: ws[i], posicion: POSICION[ws[i + 1]], cc, anio };
  }
  return null;
}

/** Aclaración concreta con lo que SÍ hay en el catálogo (nunca dice qué era la palabra). */
export async function aclararDesconocida(p, { meta, fuente, moto }) {
  const s = singular(p.palabra), traza = [];
  // ¿Se parece a una marca o modelo registrados? («gastos» ~ GATO). Solo se pregunta.
  const cerca = moto?.modelo ? null : [...meta.palabras].filter((w) => /^[a-z]{4,}$/.test(w)).map((w) => ({ w, d: Math.min(distancia(s, w), distancia(p.palabra, w)) }))
    .filter((x) => x.d <= (s.length >= 7 ? 2 : 1)).sort((a, b) => a.d - b.d || b.w.length - a.w.length)[0]?.w || null;
  const buscar = async (termino) => { const f = await fuente.buscar({ termino, limite: 60 }); traza.push({ termino, resultados: f.length }); return f; };
  let filas = [];
  const familia = moto?.modelo ? plano(moto.modelo).split(/\s*\d/)[0].trim() : null;
  if (p.tipo === 'juego') { for (const t of ['juego', 'jgo', 'kit']) filas.push(...await buscar(t)); filas = filas.filter((f) => (!p.cc || f.descripcion.includes(p.cc)) && (!cerca || plano(f.descripcion + ' ' + (f.marca_nombre || '')).includes(cerca))); }
  else filas = (await buscar(p.posicion + (familia ? ' ' + familia : ''))).filter((f) => !moto?.cc || !/\d{3}/.test(f.descripcion) || f.descripcion.includes(moto.cc));
  const cuenta = new Map();
  for (const f of filas) {
    const c = conceptoDeDescripcion(f.descripcion), k = conceptoPorClave(c.k);
    if (!k || k.k === 'kit' || !(Number(f.existencia) > 0) || (p.tipo === 'juego' && !c.conjunto)) continue;
    cuenta.set(k.nombre, (cuenta.get(k.nombre) || 0) + 1);
  }
  const op = [...cuenta].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n]) => n);
  const motoHip = cerca ? [cerca.charAt(0).toUpperCase() + cerca.slice(1), p.cc].filter(Boolean).join(' ') : null;
  let texto;
  if (p.tipo === 'juego') {
    const paraCual = motoHip || moto?.texto || null, anio = p.anio ? ` del ${p.anio}` : '';
    texto = motoHip ? `¿Es un juego para una ${motoHip}${anio}? ` : `¿De qué moto es el juego${p.cc || p.anio ? ` (me dices ${[p.cc, p.anio].filter(Boolean).join(', ')})` : ''}? `;
    texto += op.length ? `¿Cuál necesitas: ${op.map((o) => 'el de ' + o).join(', ')} u otro?` : '¿Qué piezas trae ese juego?';
    return { texto, falta: ['qué juego es', ...(paraCual && !motoHip ? [] : ['confirmar la moto'])], hipotesis: motoHip ? { moto: motoHip, por: `«${p.palabra}» se parece a una marca registrada (sin confirmar)` } : null, opciones: op, busquedas: traza };
  }
  texto = `¿A qué pieza ${p.posicion === 'delantero' ? 'delantera' : 'trasera'}${moto?.texto ? ` de la ${moto.texto}` : ''} te refieres con «${p.palabra}»?${op.length ? ` ¿${lista(op.map((o) => (art(o) === 'el' ? 'Al ' : 'A ' + art(o) + ' ') + o), 'o').replace(/, A/g, ', a').replace(/ o A/g, ' o a')}?` : ''}`;
  return { texto, falta: ['qué pieza es «' + p.palabra + '»'], hipotesis: null, opciones: op, busquedas: traza };
}

/** «CG x1000» con «250» dicho antes: familia + cilindrada = un modelo REGISTRADO (CG250). Si no está registrado, no se completa. */
export function completarModelo(texto, { meta, cc }) {
  if (!cc) return texto;
  return String(texto).replace(/\b([a-z]{2,3})\b(?! ?\d)/gi, (w) => (meta.porClave?.get(plano(w) + cc) ? w.toUpperCase() + cc : w));
}

// Marcas que son de MOTOS (las demás del catálogo —GTS, VINI, ENDURIX…— son marcas del repuesto y no dicen para qué moto es).
const MARCAS_MOTO = ['honda', 'yamaha', 'suzuki', 'kawasaki', 'loncin', 'tauro', 'tvs', 'bajaj', 'gato', 'haojue', 'jialing', 'zongshen', 'lifan', 'keeway', 'pulsar', 'platina', 'tremoto'];
// X1000: comprobado en el inventario el 30/12/2026 — 42 artículos con esa MARCA, para motos de distintos fabricantes (Apache/TVS, Lead 150,
// CRF250, CG200, 250T, Super Delivery). Es la marca del repuesto; que una pieza diga X1000 no prueba que le sirva a «mi X1000».
export const MARCAS_REPUESTO = ['x1000', 'gts', 'vini', 'endurix', 'limitex'];
export const esMarcaRepuesto = (m) => !!m && MARCAS_REPUESTO.includes(plano(m));

const PASOLA = /\b(?:pasolas?|scooters?)\b/, FILA_PASOLA = /\b(?:pasola|scooter|lead ?\d*|gy6|dio|activa|agility|jog|vino|bws|zoomer|pcx|nmax|delivery)\b/;
const FILA_MOTO = /\b(?:cg ?\d*|crf ?\d*|xr ?\d*|gy ?(?:125|150|200|250)|ax ?100|cd ?\d+|apache|tvs|platina|boxer|pulsar|dt ?\d*|pruss|discover|250t|cg-?r6)\b/;
/** Lo que el CLIENTE dijo que tiene: pasola (transmisión automática) o nada. No se deduce de la marca. */
export const claseDicha = (texto) => (PASOLA.test(plano(texto)) ? 'pasola' : null);
export function claseDeFila(f) { const t = plano([f.descripcion, f.modelo_nombre].join(' ')); return FILA_PASOLA.test(t) ? 'pasola' : FILA_MOTO.test(t) ? 'motocicleta' : null; }

/** Relación de una fila del catálogo con la moto del cliente, SOLO por lo que el catálogo registra. */
export function relacionDe(fila, moto, clase = null) {
  const cf = clase ? claseDeFila(fila) : null;
  if (clase && cf && cf !== clase) return 'otra_clase'; // una leva de CG no se ofrece para una pasola aunque comparta la marca del repuesto
  if (!moto) return 'sin_moto';
  const t = plano([fila.descripcion, fila.marca_nombre, fila.modelo_nombre].join(' ')), junto = t.replace(/ /g, '');
  const modelo = moto.modelo || moto.modelo_texto || null, marca = moto.marca ? plano(moto.marca) : null;
  const mod = modelo ? plano(modelo).replace(/ /g, '') : null, conMarca = marca ? (' ' + t + ' ').includes(' ' + marca + ' ') : null;
  const conModelo = mod ? junto.includes(mod) || (moto.modelo && plano(fila.modelo_nombre || '').split(/[ ,·]+/).includes(plano(modelo).split(' ')[0]) && !/\d/.test(modelo)) : null;
  const deOtraMoto = marca && MARCAS_MOTO.some((x) => x !== marca && !(mod || '').includes(x) && (' ' + t + ' ').includes(' ' + x + ' '));
  if (conModelo && (conMarca !== false || !marca || !deOtraMoto)) return 'misma_moto';
  if (conModelo) return 'mismo_modelo_otra_marca';
  if (conMarca) return esMarcaRepuesto(marca) ? 'misma_marca_de_repuesto' : mod ? 'otra_moto_misma_marca' : 'misma_marca';
  return clase && cf === clase ? 'misma_clase' : 'otra_moto';
}
export const NOTA_RELACION = { misma_moto: 'el catálogo la registra para esa moto', mismo_modelo_otra_marca: 'mismo modelo pero de otra marca de moto: sin confirmar', misma_marca: 'de esa marca de moto; falta el modelo',
  misma_marca_de_repuesto: 'solo coincide la marca del REPUESTO: no dice que le sirva', otra_moto_misma_marca: 'de otra moto de la misma marca: no confirmada', misma_clase: 'es de otra pasola: no confirmada', otra_clase: 'es de otro TIPO de moto: no ofrecerla',
  otra_moto: 'de otra moto: no confirmada', sin_moto: 'falta saber la moto' };

/** Lo que hay en el catálogo de esa pieza (incluye existencia 0). Evidencia INTERNA: una pieza parecida no es una compatible. */
export async function explorar(fuente, item, moto, { clase = null } = {}) {
  const c = conceptoPorClave(item.k), consultas = [];
  if (!c) return { pieza: item.nombre, k: item.k, consultas, filas: [], todas: [] };
  const mapa = new Map();
  for (const termino of [...new Set([c.buscar[0], moto?.marca ? `${c.buscar[0]} ${moto.marca}` : null, moto?.modelo ? `${c.buscar[0]} ${moto.modelo}` : null].filter(Boolean))]) {
    try { const f = await fuente.buscar({ termino, limite: 60 }); consultas.push({ termino, resultados: f.length }); for (const x of f) mapa.set(x.codigo, x); }
    catch (e) { consultas.push({ termino, error: String(e?.message || e).slice(0, 60) }); }
  }
  const ORDEN = { misma_moto: 0, misma_marca: 1, mismo_modelo_otra_marca: 2, misma_clase: 3, otra_moto_misma_marca: 4, misma_marca_de_repuesto: 5, sin_moto: 6, otra_moto: 7, otra_clase: 8 };
  const todas = [...mapa.values()].filter((f) => conceptoDeDescripcion(f.descripcion, item.k).k === item.k);
  const filas = todas.map((f) => ({ producto_id: f.id || null, codigo: f.codigo, descripcion: String(f.descripcion).trim(), marca: f.marca_nombre || null, modelo: f.modelo_nombre || null, existencia: Number(f.existencia) || 0, precio: Number(f.precio) || null, relacion: relacionDe(f, moto, clase) }))
    .sort((a, b) => ORDEN[a.relacion] - ORDEN[b.relacion] || (b.existencia > 0) - (a.existencia > 0)).slice(0, 8);
  return { pieza: item.nombre, k: item.k, consultas, filas, todas };
}
