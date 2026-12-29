// Luna 2.9.1 — estado comercial estructurado de UNA conversación.
//
// Lo que Luna sabe entre mensajes, sin volver a leer todo el chat:
// moto actual (y las de antes), piezas pedidas con sus dimensiones, lo
// cotizado (con fecha), lo descartado, compromisos de vendedores, última
// intervención humana, fotos, intención de compra y cierre.
//
// Reglas:
//  - Cada pieza queda atada a la moto con la que se pidió (moto_id). Si el
//    cliente cambia de moto, lo nuevo va a la nueva; lo anterior no se mezcla.
//  - Precios y existencias guardados son HISTORIA: antes de decirlos otra vez se
//    vuelven a consultar (vigente()).
//  - Si dos mensajes se contradicen (color, lado), manda el último y queda
//    anotado el cambio.

import { esOtraMoto, completarMoto, nombreMoto } from './moto.mjs';
import { especificaciones } from './especificaciones.mjs';
import { plano } from './texto.mjs';

const NUMERICAS = ['pines', 'dientes', 'eslabones', 'amperaje'];
const VACIAS = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'y', 'en', 'si', 'fuera', 'mejor', 'entonces', 'ok', 'dame', 'dejame', 'me', 'quedo', 'con', 'que', 'sea', 'no', 'perdon', 'esa', 'ese', 'una', 'un', 'lo', 'quiero', 'cuanto', 'marca']);

/** Especificaciones que el texto agrega a una pieza (sin las que ya trae su propio nombre). */
function specsDelAjuste(it, texto) {
  const base = especificaciones(it.texto, { esGoma: it.k === 'goma' });
  const todas = especificaciones(it.texto + ' ' + texto, { esGoma: it.k === 'goma' });
  const nuevas = Object.fromEntries(Object.entries(todas).filter(([k, v]) => base[k] !== v));
  // «el de 4» cuando la pieza ya tiene UNA especificación numérica (pines, dientes…): es esa.
  const suelto = texto.match(/\b(?:el|la|los|las) de (\d{1,3})\b/);
  const numericas = NUMERICAS.filter((k) => it.specs?.[k]);
  if (suelto && !Object.keys(nuevas).length && numericas.length === 1) nuevas[numericas[0]] = suelto[1];
  return nuevas;
}

/** ¿El cliente escogió UNA de las opciones que se le ofrecieron? («la de 100 BM150»). */
function opcionElegida(it, texto) {
  if (!it.opciones?.length) return null;
  const ws = plano(texto).split(' ').filter((w) => w.length >= 2 && !VACIAS.has(w));
  if (!ws.length) return null;
  const cumple = it.opciones.filter((o) => { const d = ' ' + plano(o.descripcion) + ' '; return ws.every((w) => d.includes(' ' + w + ' ')); });
  return cumple.length === 1 ? cumple[0] : null;
}

/** Aplica un ajuste (color, medida, conectores, marca, original/alterno) a una pieza. */
function ajustarPieza(it, aj, cambios) {
  if (aj.color && aj.color !== it.color) { cambios.push({ tipo: 'color', pieza: it.nombre, de: it.color, a: aj.color }); it.color = aj.color; }
  const sp = aj.specs || {};
  if (Object.keys(sp).length) {
    cambios.push({ tipo: 'especificacion', pieza: it.nombre, de: { ...(it.specs || {}) }, a: sp });
    it.specs = { ...(it.specs || {}), ...sp };
    it.medida = it.specs.medida || null;
  }
  if (aj.original) { it.original = true; it.alterno = false; }
  if (aj.alterno) { it.alterno = true; it.original = false; }
  // Otra marca de repuesto reemplaza «original/alterno» de antes (salvo que lo repita).
  if (aj.marca_pieza && !aj.original && !aj.alterno) { it.original = false; it.alterno = false; }
  if (aj.marca_pieza) { cambios.push({ tipo: 'marca_repuesto', pieza: it.nombre, de: it.marca_pieza || null, a: aj.marca_pieza }); it.marca_pieza = aj.marca_pieza; }
  if (aj.elegida) { it.codigo = aj.elegida.codigo; cambios.push({ tipo: 'opcion_elegida', pieza: it.nombre, codigo: aj.elegida.codigo }); }
  else if (it.k !== 'codigo') delete it.codigo;
  it.resultado = null; it.opciones = null;
  it.nombre = renombrar(it);
}

export const VIGENCIA_MS = 10 * 60 * 1000; // una consulta de precio vale 10 minutos

export function estadoInicial() {
  return {
    version: 1, moto: null, motos: [], items: [], descartados: [], cotizaciones: [], compromisos: [],
    precios_informados: [], ultima_humana: null, fotos: [], intencion: null, cierre: null,
    pendientes: [], cambios: [], actualizado: null,
  };
}

// 3.2.3: una moto que el catálogo no tiene se identifica por lo que dijo el cliente (marca declarada + modelo), no solo por los cc.
const motoId = (m) => m ? [m.marca || m.marca_declarada, m.modelo || (m.estado === 'no_registrada' ? m.modelo_texto : null), m.cc].filter(Boolean).join(' ').toLowerCase() || null : null;

/** ¿El resultado guardado sigue sirviendo para decir precio o existencia? */
export const vigente = (resultado, ahora) => Number.isFinite(resultado?.consultado_en) && ahora >= resultado.consultado_en && (ahora - resultado.consultado_en) <= VIGENCIA_MS;

/**
 * Aplica un turno del cliente ya analizado: { moto, pedido:{items,operaciones},
 * intencion, fotos }. Devuelve un estado NUEVO (no muta el anterior).
 */
export function aplicarTurno(anterior, analisis, ahora) {
  const e = structuredClone(anterior || estadoInicial());
  const cambios = [];

  // 3.1.2: el cliente negó la marca que se tenía («no es Honda»): esa marca deja de contar.
  if (e.moto?.marca && (analisis.negadas || []).includes(plano(e.moto.marca).replace(/ /g, ''))) {
    cambios.push({ tipo: 'marca_negada', de: e.moto.marca });
    const previoId = e.moto.id;
    e.moto = { ...e.moto, marca: null };
    e.moto.id = motoId(e.moto); e.moto.texto = nombreMoto(null, e.moto.modelo, e.moto.cc && !String(e.moto.modelo || '').includes(e.moto.cc) ? e.moto.cc : null);
    for (const it of e.items) if (it.moto_id === previoId && it.estado !== 'eliminado') { it.moto_id = e.moto.id; it.moto_texto = e.moto.texto; it.resultado = null; }
  }
  // 3.1.2: «No es Honda, es Loncin» con la moto ya conversada: corrige la marca (no es otra moto).
  if (analisis.correccion && analisis.moto?.estado === 'solo_marca' && analisis.moto.marca && e.moto && e.moto.estado !== 'solo_marca') {
    const previoId = e.moto.id;
    cambios.push({ tipo: 'correccion_marca', de: e.moto.marca || null, a: analisis.moto.marca });
    e.moto = { ...e.moto, marca: analisis.moto.marca };
    e.moto.id = motoId(e.moto); e.moto.texto = nombreMoto(e.moto.marca, e.moto.modelo, e.moto.cc && !String(e.moto.modelo || '').includes(e.moto.cc) ? e.moto.cc : null);
    for (const it of e.items) if (it.moto_id === previoId && it.estado !== 'eliminado') { it.moto_id = e.moto.id; it.moto_texto = e.moto.texto; it.resultado = null; }
  }
  // 3.1.2: una negación o corrección del cliente cambia lo que vale de lo ya buscado: se vuelve a evaluar.
  if ((analisis.negadas || []).length || analisis.correccion) for (const it of e.items) if (it.estado !== 'eliminado') it.resultado = null;
  // Moto: misma (se completa) u otra (cambio de contexto).
  // 3.2.3-A: el cliente ya confirmó su modelo no registrado (QX150): repetirlo no vuelve a sugerir el del catálogo (LX150).
  if (analisis.moto && e.moto?.confirmada_cliente && analisis.moto.duda?.escrito && analisis.moto.duda.escrito === e.moto.modelo_dicho) analisis = { ...analisis, moto: null };
  if (analisis.moto && analisis.moto.estado !== 'solo_marca' && !(analisis.moto.estado === 'no_registrada' && e.moto?.modelo)) {
    // 2.9.2.5: la moto estaba POR CONFIRMAR («¿Te refieres a la CG 150?») y dice otra: es una corrección,
    // no una segunda moto. Lo pedido pasa a la moto corregida.
    // 3.1.2: también «me equivoqué, es una 150»: corrección explícita del cliente.
    if (e.moto && (e.moto.estado === 'por_confirmar' || analisis.correccion) && esOtraMoto(analisis.moto, e.moto)) {
      const previoId = e.moto.id;
      cambios.push({ tipo: 'correccion_moto', de: e.moto.duda?.dijo || e.moto.texto, a: analisis.moto.texto });
      e.moto = { ...analisis.moto, id: motoId(analisis.moto), desde: ahora };
      for (const it of e.items) if (it.moto_id === previoId && it.estado !== 'eliminado') { it.moto_id = e.moto.id; it.moto_texto = e.moto.texto; it.resultado = null; }
    } else if (e.moto && (esOtraMoto(analisis.moto, e.moto) || otraConversada(e, analisis)) && !completaLaMarca(e.moto, analisis.moto)) {
      // 3.2.5: «es la Stryker» cuando la conversación ya va por la Bajaj: completa la TVS que se había preguntado (y lo pedido para ella).
      const incompleta = e.motos.findLast((m) => m.estado === 'solo_marca' && completaLaMarca(m, analisis.moto));
      const actual = { ...e.moto, hasta: ahora };
      cambios.push({ tipo: 'cambio_moto', de: e.moto.texto, a: analisis.moto.texto });
      e.moto = incompleta ? completarMoto(incompleta, analisis.moto) : { ...analisis.moto, desde: ahora };
      delete e.moto.hasta;
      e.moto.id = motoId(e.moto);
      if (incompleta) {
        e.moto.texto = nombreMoto(e.moto.marca, e.moto.modelo, e.moto.cc && !String(e.moto.modelo || '').includes(e.moto.cc) ? e.moto.cc : null);
        e.motos = e.motos.filter((m) => m !== incompleta);
        for (const it of e.items) if (it.moto_id === incompleta.id && it.estado !== 'eliminado') { it.moto_id = e.moto.id; it.moto_texto = e.moto.texto; it.resultado = null; }
      }
      e.motos.push(actual);
    } else {
      const antes = e.moto;
      e.moto = e.moto ? completarMoto(e.moto, analisis.moto) : { ...analisis.moto, id: motoId(analisis.moto), desde: ahora };
      // Otro año de la MISMA moto: lo ya buscado se vuelve a buscar (la generación cambia la pieza).
      if (antes?.anio && e.moto.anio && antes.anio !== e.moto.anio) {
        cambios.push({ tipo: 'anio', de: antes.anio, a: e.moto.anio });
        for (const it of e.items) if (it.moto_id === antes.id && it.estado !== 'eliminado') it.resultado = null;
      }
      // Lo pedido antes de decir la moto (o con solo la marca) queda para esta moto.
      const previoId = antes?.id || null;
      e.moto.id = motoId(e.moto);
      // 2.9.2.5: moto no registrada → su nombre es lo que dijo el cliente («No tengo registrada la  en el sistema» salía vacío).
      const modeloNombre = e.moto.modelo || (e.moto.estado === 'no_registrada' ? String(e.moto.modelo_texto || '').toUpperCase() : null);
      e.moto.texto = nombreMoto(e.moto.marca || e.moto.marca_declarada, modeloNombre, e.moto.cc && !String(modeloNombre || '').includes(e.moto.cc) ? e.moto.cc : null);
      if (previoId !== e.moto.id) {
        for (const it of e.items) if (it.moto_id === previoId && it.estado !== 'eliminado') { it.moto_id = e.moto.id; it.moto_texto = e.moto.texto; it.resultado = null; }
      }
    }
  } else if (analisis.moto?.estado === 'solo_marca' && e.moto?.estado === 'solo_marca' && !e.moto.modelo && analisis.moto.cc && !e.moto.cc
    && (!analisis.moto.marca || plano(analisis.moto.marca) === plano(e.moto.marca || ''))) {
    // 3.2.2: «TVS» … «125»: los cc completan la misma moto (sigue sin modelo: una TVS 125 no es por eso una Stryker 125).
    const previoId = e.moto.id;
    cambios.push({ tipo: 'cc_completado', a: analisis.moto.cc });
    e.moto = { ...e.moto, cc: analisis.moto.cc };
    e.moto.id = motoId(e.moto); e.moto.texto = nombreMoto(e.moto.marca, null, e.moto.cc);
    for (const it of e.items) if (it.moto_id === previoId && it.estado !== 'eliminado') { it.moto_id = e.moto.id; it.moto_texto = e.moto.texto; it.resultado = null; }
  } else if (analisis.moto?.estado === 'solo_marca' && analisis.moto.marca && e.moto?.marca && plano(analisis.moto.marca) !== plano(e.moto.marca)
    && (analisis.pedido?.items?.length ? (analisis.moto.cc || e.moto.estado === 'solo_marca') : e.items.some((x) => x.estado !== 'eliminado' && esDeMarca(x, e, analisis.moto.marca)))) {
    // 3.2.5 (caso real: «conector… tvs 125» y luego «el timón de bajaj 125»): otra marca con su propia pieza es OTRA moto. Antes el
    // timón quedaba atado a la TVS. Si ya se había hablado de esa marca, se retoma esa misma moto (con lo que tenía pedido).
    const previa = e.motos.findLast((m) => plano(m.marca || '') === plano(analisis.moto.marca) && (!analisis.moto.cc || !m.cc || String(m.cc) === String(analisis.moto.cc)));
    const nueva = previa ? { ...previa, cc: previa.cc || analisis.moto.cc || null } : { ...analisis.moto, desde: ahora };
    delete nueva.hasta;
    e.motos = e.motos.filter((m) => m !== previa);
    e.motos.push({ ...e.moto, hasta: ahora });
    cambios.push({ tipo: 'cambio_moto', de: e.moto.texto, a: nueva.texto || analisis.moto.texto });
    e.moto = { ...nueva, id: previa?.id || motoId(nueva) };
  } else if (analisis.moto?.estado === 'solo_marca' && !e.moto) {
    e.moto = { ...analisis.moto, id: motoId(analisis.moto), desde: ahora };
  } else if (analisis.moto?.estado === 'solo_marca' && analisis.moto.marca && e.moto && !e.moto.marca && e.moto.estado !== 'solo_marca') {
    // 3.2: dijo la marca DESPUÉS del modelo («cg150» … «es honda»): se completa la misma moto.
    const previoId = e.moto.id;
    cambios.push({ tipo: 'marca_completada', a: analisis.moto.marca });
    e.moto = { ...e.moto, marca: analisis.moto.marca };
    e.moto.id = motoId(e.moto); e.moto.texto = nombreMoto(e.moto.marca, e.moto.modelo, e.moto.cc && !String(e.moto.modelo || '').includes(e.moto.cc) ? e.moto.cc : null);
    for (const it of e.items) if (it.moto_id === previoId && it.estado !== 'eliminado') { it.moto_id = e.moto.id; it.moto_texto = e.moto.texto; it.resultado = null; }
  }

  const activos = () => e.items.filter((x) => x.estado !== 'eliminado');
  const ultimoActivo = () => activos().at(-1) || null;

  // Operaciones sobre lo ya pedido.
  for (const op of analisis.pedido?.operaciones || []) {
    if (op.tipo === 'quitar') {
      let lista = activos().filter((x) => x.k === op.k);
      // Con dos juntas en la lista, «la junta de culata» quita solo esa; lo mismo con un lado del par.
      const afina = (f) => { const l = lista.filter(f); if (l.length) lista = l; else if (lista.length > 1) lista = []; };
      if (op.complemento) afina((x) => (x.complemento || '').includes(op.complemento));
      if (op.lado) afina((x) => x.lado === op.lado);
      for (const it of lista) { it.estado = 'eliminado'; it.eliminado_en = ahora; cambios.push({ tipo: 'quitar', pieza: it.nombre }); }
    } else if (op.tipo === 'variante') {
      // «el completo» / «solo el centro»: la última pieza que quedó con la pieza sola Y el conjunto completo.
      const it = activos().filter((x) => x.moto_id === (e.moto?.id || null)).at(-1);
      if (it) {
        it.completo = op.completo; it.solo_pieza = !op.completo; it.resultado = null; it.opciones = null; delete it.codigo;
        cambios.push({ tipo: 'variante', pieza: it.nombre, completo: op.completo });
      }
    } else if (op.tipo === 'solo') {
      for (const it of activos().filter((x) => !op.ks.includes(x.k))) { it.estado = 'eliminado'; it.eliminado_en = ahora; cambios.push({ tipo: 'quitar', pieza: it.nombre }); }
    } else if (op.tipo === 'solo_lado') {
      // Del último par pedido se queda solo ese lado.
      const par = activos().filter((x) => x.de_par);
      const k = par.at(-1)?.k;
      for (const it of par.filter((x) => x.k === k && x.lado !== op.lado)) { it.estado = 'eliminado'; it.eliminado_en = ahora; cambios.push({ tipo: 'quitar', pieza: it.nombre }); }
    } else if (op.tipo === 'ajustar') {
      // Lo último pedido para ESTA moto (y su par, si se pidió en pareja).
      const ult = activos().filter((x) => x.moto_id === (e.moto?.id || null)).at(-1);
      if (!ult) continue;
      const grupo = activos().filter((x) => x.k === ult.k && x.moto_id === ult.moto_id && x.pedido_en === ult.pedido_en);
      const aj = { ...op, specs: specsDelAjuste(ult, op.texto), elegida: opcionElegida(ult, op.texto) };
      // «Y el de 4 pines también»: con «también/agrégame» es OTRA pieza igual (no se cambia la anterior).
      if (op.nuevo || (analisis.pedido?.adicion && Object.keys(aj.specs).length && !aj.elegida)) {
        const n = { ...structuredClone(ult), id: 'p' + (e.items.length + 1), posicion: op.posicion || null, lado: op.lado || null, cantidad: 1, par: false, de_par: false,
          estado: 'pedido', pedido_en: ahora, resultado: null, opciones: null };
        delete n.codigo;
        n.specs = { ...(n.specs || {}), ...aj.specs };
        n.medida = n.specs.medida || null;
        if (aj.color) n.color = aj.color;
        n.nombre = renombrar(n);
        e.items.push(n);
        cambios.push({ tipo: 'otra_igual', pieza: n.nombre });
      } else {
        const cambia = aj.color || Object.keys(aj.specs).length || aj.original || aj.alterno || aj.marca_pieza || aj.elegida;
        if (cambia) for (const it of grupo) ajustarPieza(it, aj, cambios);
      }
    } else if (op.tipo === 'cambiar_atributo') {
      // 3.2.1: la pieza (y su grupo) que tenía ese lado/posición pasa al nuevo; la cotización anterior ya no vale.
      const cand = activos().filter((x) => x[op.campo] === op.de);
      const ult = cand.at(-1);
      if (ult) for (const g of cand.filter((x) => x.k === ult.k && x.pedido_en === ult.pedido_en)) {
        cambios.push({ tipo: op.campo, pieza: g.nombre, de: op.de, a: op.a }); g[op.campo] = op.a; g.resultado = null; g.opciones = null; if (g.k !== 'codigo') delete g.codigo; g.nombre = renombrar(g);
      }
    } else if (op.tipo === 'color') {
      // A lo último pedido y a su pareja (el juego de puños, los dos espejos).
      const it = ultimoActivo();
      const grupo = it ? activos().filter((x) => x.k === it.k && x.moto_id === it.moto_id && x.pedido_en === it.pedido_en) : [];
      for (const g of grupo) { cambios.push({ tipo: 'color', pieza: g.nombre, de: g.color, a: op.color }); g.color = op.color; g.resultado = null; if (g.k !== 'codigo') delete g.codigo; g.nombre = renombrar(g); }
    }
  }

  // Piezas nuevas: a la moto actual. Si ya estaba la misma pieza (mismo lado y
  // posición) se actualiza en vez de duplicarse; si cambia el color, manda el último.
  const tocados = new Set(); // 3.2.2-A: piezas nombradas en ESTE mensaje (nuevas o ya pedidas)
  for (const nuevo of analisis.pedido?.items || []) {
    const motoActual = e.moto?.id || null;
    // «Aletas rojas» cuando ya se pidieron las dos aletas: corrige ambas (no es una tercera).
    const mismas = activos().filter((x) => x.k === nuevo.k && x.moto_id === motoActual && (x.lado || x.posicion));
    const soloAtributo = !nuevo.lado && !nuevo.posicion && !nuevo.de_par && !nuevo.par && nuevo.cantidad === 1
      && (nuevo.color || Object.keys(nuevo.specs || {}).length || nuevo.original || nuevo.alterno || nuevo.marca_pieza);
    if (mismas.length > 1 && soloAtributo && !analisis.pedido?.adicion) {
      for (const it of mismas) ajustarPieza(it, { color: nuevo.color, specs: nuevo.specs, original: nuevo.original, alterno: nuevo.alterno, marca_pieza: nuevo.marca_pieza }, cambios);
      continue;
    }
    // 3.2.2 (MR-84): «¿me guardas el SWITCH?» con el «switch de encendido» ya pedido: el nombre genérico SEÑALA esa pieza
    // (no es un switch nuevo ni se reabre la elección). Solo sin atributos nuevos y sin «también/además».
    const generico = !nuevo.lado && !nuevo.posicion && !nuevo.color && !Object.keys(nuevo.specs || {}).length && !nuevo.complemento && !analisis.pedido?.adicion && nuevo.cantidad === 1;
    const senalada = generico && activos().filter((x) => x.moto_id === motoActual && (x.k === nuevo.k ? !!x.complemento : (x.k.startsWith(nuevo.k + '_') || plano(x.nombre || '').startsWith(plano(nuevo.nombre || '') + ' '))));
    if (senalada && senalada.length === 1) { cambios.push({ tipo: 'referencia', pieza: senalada[0].nombre }); tocados.add(senalada[0].id); continue; }
    const igual = activos().find((x) => x.k === nuevo.k && x.moto_id === (e.moto?.id || null)
      && (x.lado || null) === (nuevo.lado || null) && (x.posicion || null) === (nuevo.posicion || x.posicion || null)
      && (x.complemento || '') === (nuevo.complemento || ''));
    // La misma pieza con OTRA especificación y «también/agrégame» es otra pieza (CDI de 4 pines además del de 5).
    const otraSpec = igual && analisis.pedido?.adicion && Object.entries(nuevo.specs || {}).some(([k, v]) => igual.specs?.[k] && String(igual.specs[k]) !== String(v));
    if (igual && !otraSpec) {
      if (Object.keys(nuevo.specs || {}).length) { igual.specs = { ...(igual.specs || {}), ...nuevo.specs }; igual.resultado = null; }
      for (const k of ['original', 'alterno', 'marca_pieza', 'juego']) if (nuevo[k] && nuevo[k] !== igual[k]) { igual[k] = nuevo[k]; igual.resultado = null; }
      // «el centro clutch completo» / «solo el centro»: la variante que nombra ahora reemplaza a la anterior.
      if (nuevo.completo || nuevo.solo_pieza) { igual.completo = !!nuevo.completo; igual.solo_pieza = !!nuevo.solo_pieza; igual.resultado = null; igual.opciones = null; delete igual.codigo; }
      for (const campo of ['color', 'medida', 'posicion']) {
        if (nuevo[campo] && nuevo[campo] !== igual[campo]) {
          if (igual[campo]) cambios.push({ tipo: campo, pieza: igual.nombre, de: igual[campo], a: nuevo[campo] });
          igual[campo] = nuevo[campo]; igual.resultado = null;
        }
      }
      if (nuevo.cantidad > 1) igual.cantidad = nuevo.cantidad;
      igual.nombre = renombrar(igual);
      tocados.add(igual.id);
      continue;
    }
    e.items.push({ ...nuevo, id: 'p' + (e.items.length + 1), moto_id: e.moto?.id || null, moto_texto: e.moto?.texto || null,
      estado: 'pedido', pedido_en: ahora, resultado: null });
    tocados.add(e.items.at(-1).id);
  }
  transicionDePieza(e, analisis, [...tocados], cambios, ahora);
  if (analisis.fotos?.length) e.fotos.push(...analisis.fotos.map((f) => ({ ...f, recibida_en: ahora })));
  if (analisis.intencion) e.intencion = analisis.intencion;
  if (['agradecimiento', 'despedida'].includes(analisis.intencion)) e.cierre = { tipo: analisis.intencion, en: ahora };
  e.cambios.push(...cambios.map((c) => ({ ...c, en: ahora })));
  e.cambios = e.cambios.slice(-30);
  e.actualizado = ahora;
  return e;
}

/** Lo que diga una persona del equipo: precio informado, compromiso, intervención. */
export function aplicarMensajeHumano(anterior, texto, ahora) {
  const e = structuredClone(anterior || estadoInicial());
  const t = String(texto || '');
  e.ultima_humana = { en: ahora, texto: t.slice(0, 200) };
  // «si en 2,100», «está en 1,500», «sale a 950»: precio dicho por una persona
  // (queda como historia; no autoriza a repetirlo sin verificar).
  const m = t.match(/(?:^|\s)(?:si|sí|en|a|sale a|esta en|está en|vale|cuesta|rd\$?)\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d{2,6})(?:\.\d{2})?\b/i);
  if (m) {
    const ultimo = e.items.filter((x) => x.estado !== 'eliminado').at(-1);
    e.precios_informados.push({ monto: Number(m[1].replace(/,/g, '')), pieza: ultimo?.id || null, por: 'persona', en: ahora });
  }
  // 3.2.5: «¿Cuántos conectores quieres?» dice de QUÉ pieza se hablaba (evidencia de la tienda), aunque el cliente no la haya escrito.
  const tema = temaDePregunta(t);
  if (tema) {
    e.tema_humano = { palabra: tema, en: ahora };
    const c = e.compromisos.filter((x) => x.por === 'persona' && !x.pieza && !x.tema && ahora - x.en < 12 * 3600000).at(-1);
    if (c) c.tema = tema;
  }
  if (/\b(?:(?:te|se) (?:lo|la|los|las) (?:puedo|podemos|voy a) dejar|te (?:lo|la|los|las) dejo en|te (?:lo|la|los|las) (?:consigo|traigo|tengo|busco|pido|separo|guardo)|d[eé]jame (?:chequear|ver|confirmar)|te aviso|ma[ñn]ana te (?:lo|la)|lo (?:he|hemos) pedido|ya (?:lo|la) ped[ií])\b/i.test(t)) {
    const ultimo = e.items.filter((x) => x.estado !== 'eliminado').at(-1);
    // 3.2.5: precio o reserva hablados por una persona = no se le contradice; gestión («te lo consigo», «te aviso») = se puede buscar.
    const tipo = /\b(?:dejar|dejo)\b/i.test(t) ? 'precio' : /\b(?:guardo|separo|tengo)\b/i.test(t) ? 'reserva' : 'gestion';
    const deTema = !ultimo && e.tema_humano && ahora - e.tema_humano.en < 12 * 3600000 ? e.tema_humano.palabra : null;
    e.compromisos.push({ texto: t.slice(0, 160), pieza: ultimo?.id || null, en: ahora, por: 'persona', tipo, directa: !!ultimo, ...(deTema ? { tema: deTema } : {}) });
  }
  e.actualizado = ahora;
  return e;
}

const NO_TEMA = new Set(['pieza', 'unidad', 'dia', 'hora', 'vece', 'vez', 'cosa', 'persona', 'moto', 'motor', 'peso', 'cuanto', 'juego', 'par']);
/** «¿Cuántos conectores quieres?» → «conector» (la palabra tal como la dijo la tienda, en singular). */
export function temaDePregunta(texto) {
  const m = plano(texto).match(/\bcuant[oa]s ([a-z]{4,})(?: (?:de|del|para) [a-z ]+?)? (?:quieres?|quiere|necesitas?|ocupas?|vas a|te (?:hacen|mando|consigo)|son|buscas?)\b/);
  if (!m) return null;
  const w = m[1].replace(/(?<=[^aeiou])es$/, '').replace(/s$/, '');
  return NO_TEMA.has(w) ? null : w;
}

/** ¿Este compromiso de una persona es sobre esta pieza? Con pieza o tema conocidos, solo esa; sin ellos, solo lo pedido ANTES. */
export function compromisoDeLaPieza(c, it) {
  if (!c || c.por !== 'persona') return false;
  if (c.pieza) return c.pieza === it.id;
  if (c.tema) return (' ' + plano([it.nombre, it.texto, it.frase].filter(Boolean).join(' '))).includes(' ' + c.tema);
  return (it.pedido_en || 0) <= c.en;
}

/** 3.2.5: estado propio de CADA solicitud (de todas las motos). Un pendiente de una pieza no detiene a las demás. */
export function solicitudesDe(e, ahora) {
  const motos = [e?.moto, ...(e?.motos || [])].filter(Boolean);
  return (e?.items || []).filter((x) => x.estado !== 'eliminado').slice(-8).map((x) => {
    const m = motos.find((y) => y.id === x.moto_id) || null;
    const c = (e.compromisos || []).filter((y) => compromisoDeLaPieza(y, x) && ahora - y.en < 7 * 86400000).at(-1) || null;
    const q = x.estado_cotizacion || null;
    const estado = x.vago || x.aclarar_termino ? 'pendiente_identificacion'
      : !q ? (c ? 'pendiente_vendedor' : 'pendiente_busqueda')
      : q === 'disponible' || q === 'existencia_insuficiente' ? 'cotizada'
      : ['pendiente_variante', 'requiere_aclaracion'].includes(q) ? 'pendiente_aclaracion'
      : q === 'posible_alternativa' ? 'compatibilidad_pendiente'
      : q === 'agotado' ? 'agotada' : q === 'no_encontrado' ? 'no_encontrada' : 'pendiente_vendedor';
    return { id: x.id, k: x.k, pieza: x.nombre, moto: m?.texto || x.moto_texto || null, cantidad: x.cantidad || 1, estado, buscada: !!q, ...(c ? { compromiso_tienda: c.texto } : {}) };
  });
}

const esDeMarca = (it, e, marca) => { const m = e.motos.find((y) => y.id === it.moto_id); return !!m && plano(m.marca || '') === plano(marca); };

/** 3.2.5: va por «Bajaj 125» y dice «la TVS es Stryker» (o pide otra pieza «de la Stryker»): es la otra moto, no el modelo de la Bajaj. */
function otraConversada(e, analisis) {
  const n = analisis.moto;
  if (e.moto?.estado !== 'solo_marca' || !n.modelo) return false;
  if (n.marca && e.moto.marca && plano(n.marca) === plano(e.moto.marca)) return false;
  if (e.motos.some((m) => completaLaMarca(m, n))) return true;
  return !!(n.marca && e.moto.marca && analisis.pedido?.items?.length && e.items.some((x) => x.estado !== 'eliminado' && x.moto_id === e.moto.id));
}

/** Piezas de la moto actual que siguen pedidas. */
export const itemsActuales = (e) => e.items.filter((x) => x.estado !== 'eliminado' && x.moto_id === (e.moto?.id || null));
/** Piezas pedidas para otras motos (no se mezclan con la actual). */
export const itemsDeOtrasMotos = (e) => e.items.filter((x) => x.estado !== 'eliminado' && x.moto_id !== (e.moto?.id || null));

import { nombreItem } from './pedido.mjs';
function renombrar(it) { return nombreItem(it); }

/** 3.2.2: con SOLO la marca, un modelo que apareció en los candidatos de esa marca («Stryker» para TVS) completa la misma moto. */
function completaLaMarca(previa, nueva) {
  if (previa?.estado !== 'solo_marca' || previa.modelo) return false;
  if (nueva.marca) return plano(nueva.marca) === plano(previa.marca || '');
  const base = plano(nueva.modelo || '').replace(/\s*\d+.*$/, '').replace(/ /g, '');
  return !!base && (previa.modelos_vistos || []).includes(base);
}

/**
 * 3.2.2-A — pieza ACTIVA de la consulta y transición auditable (caso real TVS: muela → «¿pero ustedes tienen la horquilla?»).
 *   sustitucion  «no es la muela, es la horquilla» / «no, mejor la horquilla» → la anterior se retira (sustituida_por)
 *   adicion      «también necesito la horquilla» / «la muela también»          → se mantienen las dos activas
 *   consulta     «¿pero tienen la horquilla?»                                  → la horquilla es la activa; la muela queda pendiente
 *   (sin marca)  otra pieza nombrada                                            → igual que consulta (nada se borra)
 * La moto (marca, modelo, cc) no cambia por cambiar de pieza. «Olvida la muela» ya lo resuelve la operación quitar.
 */
function transicionDePieza(e, analisis, tocados, cambios, ahora) {
  const vivo = (id) => e.items.some((x) => x.id === id && x.estado !== 'eliminado');
  const modo = analisis.pedido?.transicion || null;
  const antes = (e.activa?.ids || []).filter(vivo);
  if (tocados.length) {
    const previos = e.items.filter((x) => x.estado !== 'eliminado' && !tocados.includes(x.id));
    if (modo === 'sustitucion' && previos.length) {
      const neg = analisis.pedido?.negadas_piezas || [];
      const fuera = neg.length ? previos.filter((x) => neg.includes(x.k)) : previos.filter((x) => antes.includes(x.id)).length ? previos.filter((x) => antes.includes(x.id)) : previos.slice(-1);
      for (const it of fuera) { it.estado = 'eliminado'; it.eliminado_en = ahora; it.sustituida_por = tocados; cambios.push({ tipo: 'sustituir', pieza: it.nombre }); }
    }
    const ids = modo === 'adicion' ? [...new Set([...antes, ...tocados])].filter(vivo) : tocados.filter(vivo);
    const efectivo = previos.length ? (modo || 'consulta') : 'inicial';
    const cambio = ids.join() !== antes.join();
    e.activa = { ids, modo: efectivo, en: ahora };
    if (cambio && previos.length) {
      const nom = (l) => l.map((id) => e.items.find((x) => x.id === id)?.nombre).filter(Boolean);
      const t = { modo: efectivo, de: nom(antes), a: nom(ids), pendientes: nom(e.items.filter((x) => x.estado !== 'eliminado' && !ids.includes(x.id)).map((x) => x.id)),
        retiradas: e.items.filter((x) => x.eliminado_en === ahora && x.sustituida_por).map((x) => x.nombre), moto: e.moto?.texto || null, en: ahora };
      e.transiciones = [...(e.transiciones || []), t].slice(-10);
      cambios.push({ tipo: 'pieza_activa', modo: efectivo, a: t.a });
    }
  } else if (antes.length !== (e.activa?.ids || []).length) e.activa = antes.length ? { ...e.activa, ids: antes } : null;
  e.misma_pieza = !!analisis.pedido?.misma_pieza;
}
