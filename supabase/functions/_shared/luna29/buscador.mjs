// Luna 2.9.2 — buscador comercial universal (por pieza, progresivo).
//
// Usa la MISMA función que Ventas (get_productos_paginados) a través de una
// «fuente» inyectada, así el laboratorio y el agente buscan igual:
//   fuente.buscar({ termino, marca, modelo, incluirCero, limite }) → filas de Ventas
//   fuente.presentaciones?(ids) → Map(id → [{ tipo, cantidad, precio1, afecta_ft }])
//   fuente.equivalentes?(productoId) → filas de sugerir_equivalentes_disponibles
//   fuente.suplidor?(productos) → Map(codigo → { confirmado, actualizado_at })
//
// Niveles (se detiene en cuanto hay una pieza correcta con existencia):
//   1 código/referencia exacta · 2 descripción + modelo (+ marca de la moto) ·
//   2b sin la marca (repuestos de otra marca que sí son de esa moto) ·
//   3 alias confirmados · 4 palabra parcial · 5 modelo en la descripción ·
//   6 equivalentes del grupo · 7 registrado sin existencia · 8 suplidor con
//   respaldo · 9 aclaración o persona.
// Ampliar la búsqueda NUNCA vuelve compatible una pieza: cada candidato se
// evalúa contra la moto, la posición, el lado, el color y el «sin/con».

import { plano, singular, aCentavos } from './texto.mjs';
import { compararId, tokensId } from '../luna312/afirmaciones.mjs';
import { conceptoPorClave, conceptoDeDescripcion } from './diccionario.mjs';
import { compararEspecificaciones } from './especificaciones.mjs';

import { conocimientoParaItem, evaluarCompat } from '../luna31/conocimiento.mjs';
export const PRESUPUESTO = { porItem: 7, porTurno: 40, limite: 50, paralelo: 3 };

const COLORES_DESC = [
  ['blanco', /\bblanc[oa]s?\b/], ['negro', /\bnegr[oa]s?\b|\bng\b/], ['rojo', /\broj[oa]s?\b/], ['azul', /\bazul\b/],
  ['gris', /\bgris\b/], ['dorado', /\bdorad[oa]s?\b/], ['plateado', /\bplatead[oa]s?\b/], ['amarillo', /\bamarill[oa]s?\b/],
  ['verde', /\bverdes?\b/], ['naranja', /\bnaranja\b/], ['cromado', /\bcromad[oa]s?\b|\bniq\b/], ['transparente', /\bclear\b|\btransparente\b/],
  ['ahumado', /\bahumad[oa]\b/],
];
const POS = { delantero: /\b(?:delanter\w*|front\w*)\b/, trasero: /\b(?:traser\w*|tras|rear)\b/ };
const LADO = { derecho: /\b(?:derech\w*|der|rh)\b/, izquierdo: /\b(?:izquierd\w*|izq|lh)\b/ };
const AMBOS_LADOS = /\bl r\b|\br l\b|\bizq der\b|\bder izq\b|\bpar\b/;
// Presentación que ya trae los dos lados (juego, par, kit, set).
const JUEGO_DESC = /\b(?:jgo|juego|jgos|par|kit|set)\b/;
/** «CENTRO CLUTCH TVS 100/125 COMPLETO»: el conjunto armado, no la pieza sola. */
const esCompleto = (a) => /\b(?:complet[oa]s?|comp)\b/.test(plano(a.fila.descripcion));
const ANIO = /^(?:19[89]\d|20[0-3]\d)$/;
const AMBAS_POS = /\bdel tras\b|\bdelantero trasero\b/;

// Lo que empieza así es un accesorio DE la pieza («GOMITA PEDAL FRENO» no es el pedal).
const PIEZAS_MENORES = new Set(['gomita', 'goma', 'tornillo', 'resorte', 'buje', 'bocina', 'arandela', 'tuerca', 'eje', 'pasador', 'soporte', 'base',
  'cable', 'abrazadera', 'perno', 'esparrago', 'balinera', 'rodamiento', 'retenedor', 'empaque', 'tapon', 'gancho', 'clip', 'grapa', 'hule',
  'cauchito', 'bushing', 'regulador', 'flota', 'piñon', 'pinon', 'guia', 'ajustador', 'muelle', 'rotula', 'terminal', 'conector', 'socket', 'protector', 'cover', 'tapa']);
const claveModelo = (s) => plano(s).replace(/ /g, '');
const numero = (x) => (x === null || x === undefined || String(x).trim() === '' ? NaN : Number(x));

/** Precio como lo pone Ventas: presentación con afecta_ft, si no la primera; si no hay, productos.precio. */
export function precioVenta(fila, presentacionesDetalle) {
  const pres = presentacionesDetalle || fila.presentaciones || [];
  if (pres.length > 1 && !presentacionesDetalle) {
    return { centavos: NaN, origen: 'varias_presentaciones', nota: 'Varias presentaciones: falta saber cuál usa Ventas' };
  }
  const principal = pres.find((p) => p.afecta_ft) || pres[0];
  const valor = principal ? numero(principal.precio1) : numero(fila.precio);
  const c = aCentavos(valor);
  return {
    centavos: Number.isFinite(valor) && valor > 0 ? c : NaN,
    origen: principal ? 'presentacion' + (principal.afecta_ft ? '_afecta_ft' : '') : 'producto',
    presentacion: principal ? { tipo: principal.tipo || null, cantidad: numero(principal.cantidad) || 1 } : null,
    nota: !(valor > 0) ? 'Precio nulo o cero' : principal && numero(principal.cantidad) > 1 ? `Precio por ${principal.tipo || 'presentación'} de ${principal.cantidad}` : null,
  };
}

/** ¿Este producto sirve para lo que pidió? Motivos de descarte y dudas por separado. */
export function evaluarCandidato(item, fila, moto, { nivel } = {}) {
  const desc = ' ' + plano(fila.descripcion) + ' ';
  const motivos = [], dudas = [];
  const c = conceptoPorClave(item.k);

  // 1. ¿Es esa pieza? (cómo empieza la descripción).
  if (nivel !== 1) {
    const dc = conceptoDeDescripcion(fila.descripcion, item.k);
    if (dc.k && dc.k !== item.k) {
      if (c.variantes?.[dc.k]) dudas.push(c.variantes[dc.k]);
      else motivos.push(`es otra pieza (${dc.k.replace('_', ' ')})`);
    } else if (!dc.k) {
      const t = [...c.buscar, ...c.nucleo].map((w) => plano(w)).filter(Boolean);
      const primeras = ' ' + plano(fila.descripcion).split(' ').slice(0, 2).join(' ') + ' ';
      if (PIEZAS_MENORES.has(singular(dc.cabeza || ''))) motivos.push(`es ${dc.cabeza} de la pieza, no la pieza`);
      else if (!t.some((w) => primeras.includes(' ' + w))) motivos.push(`parece otra pieza (${dc.cabeza || 'sin nombre'})`);
      else dudas.push('nombre poco común: confirmar que es la pieza');
    }
    if (dc.conjunto && !item.juego) dudas.push('es un kit o juego');
    // 3.2.5: el cliente la nombra de una forma que el catálogo no usa («conector»): candidata, por confirmar.
    if (c.nombreDudoso?.test(plano(item.texto || '')) && !c.nombreDudoso.test(desc)) dudas.push('el catálogo la llama de otra forma: confirmar que es la pieza que busca');
  }
  // 2. Complemento («junta DE CULATA», «protector DE FAROL»).
  if (item.complemento) {
    const ws = plano(item.complemento).split(' ').filter((w) => w.length > 2 && !['del', 'los', 'las', 'para'].includes(w)).map(singular);
    // 3.1.2: el catálogo puede decir el equivalente («manecilla del CLOCHE» = «MANESILLA CLUTCH»).
    if (ws.length && !ws.every((w) => desc.includes(w) || (EQUIVALENTES_BUSQUEDA[w] || []).some((y) => desc.includes(y)))) motivos.push(`es para otra parte (no dice ${item.complemento})`);
  }
  // 3. Posición, lado, color, medida.
  if (item.posicion) {
    const otra = item.posicion === 'delantero' ? 'trasero' : 'delantero';
    if (POS[otra].test(desc) && !POS[item.posicion].test(desc) && !AMBAS_POS.test(desc)) motivos.push(`posición distinta (${otra})`);
    else if (!POS[item.posicion].test(desc) && !AMBAS_POS.test(desc) && c.posicion) dudas.push('la descripción no dice la posición');
  }
  if (item.lado) {
    const otro = item.lado === 'derecho' ? 'izquierdo' : 'derecho';
    if (LADO[otro].test(desc) && !LADO[item.lado].test(desc) && !AMBOS_LADOS.test(desc)) motivos.push(`lado distinto (${otro})`);
    else if (!LADO[item.lado].test(desc) && !AMBOS_LADOS.test(desc) && !(item.de_par && JUEGO_DESC.test(desc))) dudas.push('la descripción no dice el lado');
  }
  if (item.color) {
    const colores = COLORES_DESC.filter(([, re]) => re.test(desc)).map(([n]) => n);
    if (colores.length && !colores.includes(item.color)) motivos.push(`color distinto (${colores.join('/')})`);
    else if (!colores.length) dudas.push('la descripción no dice el color');
  }
  // Especificaciones (medida, goma, cadena, pines, amperaje, dientes): otra = no es; ninguna = confirmar.
  const especPedidas = item.specs || (item.medida ? { medida: item.medida } : {});
  const esp = compararEspecificaciones(especPedidas, fila.descripcion, { esGoma: item.k === 'goma' });
  motivos.push(...esp.motivos); dudas.push(...esp.dudas);
  if (item.original && !/\borig(?:inal)?\b/.test(desc)) dudas.push('no dice que sea original');
  if (item.alterno && /\borig(?:inal)?\b/.test(desc)) motivos.push('es original (pidió alterno)');
  // Marca del REPUESTO pedida («pistón marca Rhyno»): otra marca = no es; sin marca = confirmar.
  if (item.marca_pieza) {
    const mp = plano(item.marca_pieza);
    const suya = plano(fila.marca_nombre || '');
    if (desc.includes(' ' + mp + ' ') || suya === mp) { /* es la marca pedida */ }
    else if (suya) motivos.push(`otra marca de repuesto (${fila.marca_nombre})`);
    else dudas.push('no dice la marca ' + item.marca_pieza);
  }
  // Generación: el año del producto distinto al de la moto se confirma (no se da por bueno).
  const anios = [...desc.matchAll(/\b(19[89]\d|20[0-3]\d)\b/g)].map((m) => m[1]);
  if (moto?.anio && anios.length && !anios.includes(String(moto.anio))) dudas.push(`generación por confirmar (${anios.join('/')} vs ${moto.anio})`);
  for (const sin of item.sin || []) {
    const w = plano(sin).split(' ').pop();
    if (new RegExp(`\\b(?:con|c) ${w}|\\bcompleta? con\\b`).test(desc)) motivos.push(`trae ${sin}`);
    else dudas.push(`confirmar que es sin ${sin}`);
  }
  for (const con of item.con || []) {
    const w = singular(plano(con).split(' ').pop());
    if (!desc.includes(w)) dudas.push(`confirmar que trae ${con}`);
  }

  // 4. ¿Es de su moto? Lo dice la lista de modelos del producto (como el filtro de Ventas).
  let compat = 'sin_moto';
  if (moto && !moto.modelo && !moto.modelo_texto && moto.marca) {
    compat = moto.cc && new RegExp(`(^|[^0-9])${moto.cc}([^0-9]|$)`).test(desc) ? 'por_descripcion' : 'no_verificada';
    if (compat === 'no_verificada') dudas.push('compatibilidad no verificada con ' + moto.texto);
  } else if (!moto?.modelo && moto?.modelo_texto) {
    const codigoDicho = /^([a-z]{1,4}) ?(\d{1,4})$/.exec(moto.modelo_texto);
    const coincide = codigoDicho
      ? new RegExp('\\b' + codigoDicho[1] + ' ?' + codigoDicho[2] + '\\b').test(desc)
      : desc.replace(/ /g, '').includes(moto.modelo_texto.replace(/ /g, ''));
    compat = coincide ? 'por_descripcion' : 'no_verificada';
    // 3.2.3 (caso real: «TANQUE GASOLINA AX100 … HAO» salía como «el tanque, agotado» para una Haojue KA150): si el producto nombra
    // OTRA moto (en su lista de modelos o en la descripción, «AX100», «CG125»), no es la pieza de esta moto. Queda solo como posible
    // alternativa por revisar (si el cliente la acepta), nunca como su pieza.
    const otrosModelos = String(fila.modelo_nombre || '').split(/[,·]/).map((x) => claveModelo(x)).filter((x) => x && !x.includes(moto.modelo_texto));
    const enDesc = [...desc.matchAll(/ ([a-z]{1,4}) ?(\d{2,4}) /g)].map((m) => m[1] + m[2]).filter((x) => x !== moto.modelo_texto && !ANIO.test(x.replace(/\D/g, '')) && !/^(?:x|de|para|con|mm|cc|ml|lt|no)\d/.test(x));
    if (compat === 'no_verificada' && (otrosModelos.length || enDesc.length)) motivos.push(`es de otra moto (${[...new Set([...otrosModelos, ...enDesc])].slice(0, 3).join(', ').toUpperCase()})`);
    // Sin modelo en el catálogo no hay cómo verificarla: si la descripción no nombra su modelo, no es «su» pieza (ni disponible ni
    // agotada); queda descartada y, si el cliente acepta algo parecido, la búsqueda de alternativas la presenta al vendedor por revisar.
    else if (compat === 'no_verificada') motivos.push('no dice que sea de la ' + moto.texto + ' (modelo no registrado)');
  } else if (moto?.modelo) {
    const suyos = String(fila.modelo_nombre || '').split(/[,·]/).map((x) => claveModelo(x)).filter(Boolean);
    const mio = claveModelo(moto.modelo);
    if (suyos.includes(mio)) compat = 'verificada';
    else if (desc.includes(' ' + plano(moto.modelo) + ' ') || desc.replace(/ /g, '').includes(mio)) compat = 'por_descripcion';
    // 3.1.2-B (S11 «strykers»): la lista de modelos del producto trae la versión completa del modelo dicho (STRYKER ⊂ STRYKER 125):
    // vale igual que verlo en la descripción (candidata), con la duda del modelo exacto. CG150 ≠ CG1500 sigue siendo distinto.
    else if (String(fila.modelo_nombre || '').split(/[,·]/).some((x) => x.trim() && compararId(moto.modelo, x) === 'parcial' && tokensId(x).length > tokensId(moto.modelo).length)) { compat = 'por_descripcion'; dudas.push('confirmar el modelo exacto (' + String(fila.modelo_nombre).trim() + ')'); }
    else compat = 'no_verificada';
    // Cilindraje: «PLATINA 125» no es de una Platina 100.
    if (moto.cc) {
      const base = plano(moto.modelo).replace(/\s*\d+.*$/, '').replace(/ /g, '');
      if (base.length >= 2) {
        // También abreviado: «PLAT 125», «PLATIN 100».
        const raiz = base.length > 4 ? base.slice(0, 4) + '[a-z]*' : base;
        const re = new RegExp(`\\b${raiz} ?(\\d{2,4})((?: \\d{2,4})*)`, 'g');
        const nums = [...desc.matchAll(re)].flatMap((m) => [m[1], ...(m[2] || '').trim().split(' ')]).filter(Boolean);
        // Un año («PRUSS 2018») no es cilindraje.
        const ccs = nums.filter((n) => !ANIO.test(n));
        // 3.1.2-B: si la LISTA de modelos del producto ya trae la moto (lo que ve el vendedor con el filtro), la descripción con
        // otros cc no la descarta: queda como duda («ESPEJOS OVALADO CG200/CG300» fichado para CG150, CG200, CG300).
        if (ccs.length && !ccs.includes(String(moto.cc))) { if (compat === 'verificada' && CARROCERIA.has(item.k)) dudas.push(`la descripción dice ${ccs.join('/')}: confirmar`); else motivos.push(`cilindraje distinto (${ccs.join('/')})`); }
      }
    }
    if (compat === 'no_verificada') dudas.push('compatibilidad no verificada con ' + moto.texto);
  }
  if (moto?.anio && item.version && item.version !== moto.anio) dudas.push('año distinto al de la moto');
  return { aceptado: motivos.length === 0, motivos, dudas, compat, conjunto: nivel !== 1 ? !!conceptoDeDescripcion(fila.descripcion).conjunto || JUEGO_DESC.test(desc) : JUEGO_DESC.test(desc),
    original: /\borig(?:inal)?\b/.test(desc), alterno: /\b(?:altern\w*|generic\w*)\b/.test(desc) };
}

// 3.2: piezas de carrocería/accesorio donde «CG200/CG300» en la descripción solo nombra motos (el cc no es la medida de la pieza).
// En piezas del motor (pistón, anillas, cilindro, válvulas…) otro cc en la descripción SÍ descarta: cambia el diámetro.
const CARROCERIA = new Set(['guardalodo', 'careta', 'direccional', 'mica', 'stop', 'farol', 'espejo', 'tapa_lateral', 'aleta', 'protector', 'franja', 'asiento', 'estribo', 'parrilla', 'plastico', 'cover', 'defensa', 'visera', 'falda', 'ribete', 'puno', 'manesilla', 'millero', 'tacometro', 'colita', 'tanque', 'forro']);
/** Clasifica lo que se encontró para UN artículo (estados de la cotización). */
export function clasificarResultado(item, elegida, opciones, extra = {}) {
  if (!elegida) {
    if (opciones?.length > 1) return 'requiere_aclaracion';
    if (extra.ambiguo) return 'requiere_aclaracion';
    return extra.sinBuscar ? 'requiere_revision' : 'no_encontrado';
  }
  const precio = elegida.precio;
  const exist = elegida.existencia;
  if (!Number.isInteger(precio?.centavos)) return 'sin_precio_valido';
  if (!(exist > 0)) {
    if (elegida.suplidor_confirmado) return 'disponible_suplidor';
    return 'agotado';
  }
  if (elegida.compat === 'no_verificada') return 'posible_alternativa';
  if (exist < item.cantidad) return 'existencia_insuficiente';
  if (elegida.dudas.length) return 'pendiente_variante';
  return 'disponible';
}

/**
 * Busca UN artículo. ctx = { fuente, moto, cache, contador, presupuesto, ahora, marcasProducto }.
 * Devuelve { estado, elegida, opciones, descartados, niveles[] }.
 */
// 3.1.2: cómo escribe el CATÁLOGO lo que el cliente dice de otra forma (solo para descubrir candidatos).
export const EQUIVALENTES_BUSQUEDA = { cloche: ['clutch'], clutch: ['cloche'], embrague: ['clutch', 'cloche'], guardafango: ['guardalodo'], manubrio: ['timon'], escape: ['mofle'] };

export async function buscarItem(item, ctx) {
  const c = conceptoPorClave(item.k);
  const moto = ctx.moto;
  const niveles = [];
  // Luna 3.1: conocimiento APROBADO por una persona para esta pieza (términos, palabras exigidas, códigos asociados).
  const K = ctx.conocimiento ? conocimientoParaItem(ctx.conocimiento, item, moto) : null;
  const usadosCompat = new Map();
  // Familia con calificador dicho por el cliente («el DISCO de clutch», «el CENTRO del cloche»): se busca y se exige esa palabra.
  const fraseItem = ' ' + plano(item.frase || '') + ' ';
  const calificados = c?.familia ? [...new Set([...(c.nucleo || []), ...c.buscar])].filter((b) => b.includes(' ') && fraseItem.includes(' ' + b.split(' ')[0] + ' ')) : [];
  const exigir = [...new Set([...(K?.exigir || []), ...calificados.map((b) => b.split(' ')[0])])];
  if (item.ambiguo_cantidad) return { estado: 'requiere_aclaracion', resultado: null, opciones: [], descartados: [], niveles: [{ nivel: 9, conclusion: 'cantidad por lado ambigua: se pregunta cuántos de cada lado' }], consultas: 0 };
  if (item.aclarar_termino) return { estado: 'requiere_aclaracion', resultado: null, opciones: [], descartados: [], niveles: [{ nivel: 9, conclusion: `«${item.texto}» no está confirmado en el catálogo: se aclara antes de dar precios` }], consultas: 0 };
  if (item.vago) return { estado: 'requiere_aclaracion', resultado: null, opciones: [], descartados: [], niveles: [{ nivel: 9, conclusion: 'pedido vago: se pregunta qué piezas' }], consultas: 0 };
  const descartados = [];
  const vistos = new Map(); // id → evaluación (no se evalúa dos veces)
  let usadas = 0;

  const consultar = async (nivel, filtros) => {
    if (usadas >= ctx.presupuesto.porItem || ctx.contador.n >= ctx.presupuesto.porTurno) {
      niveles.push({ nivel, filtros, omitido: 'presupuesto de búsqueda agotado' });
      return null;
    }
    const k = JSON.stringify([filtros.termino, filtros.marca, filtros.modelo]);
    const t0 = Date.now();
    let filas, deCache = false, error = null;
    if (ctx.cache.has(k)) { filas = await ctx.cache.get(k); deCache = true; }
    else {
      usadas++; ctx.contador.n++;
      const p = Promise.resolve(ctx.fuente.buscar({ termino: filtros.termino, marca: filtros.marca, modelo: filtros.modelo,
        incluirCero: true, limite: ctx.presupuesto.limite }));
      ctx.cache.set(k, p.catch(() => null));
      try { filas = await p; } catch (e) { error = String(e?.message || e).slice(0, 160); filas = null; ctx.cache.delete(k); }
    }
    const registro = { nivel, filtros: { descripcion: filtros.termino, marca: filtros.marca || null, modelo: filtros.modelo || null, incluir_cero: true },
      resultados: filas ? filas.length : null, truncado: !!(filas && Number(filas[0]?.total_count) > filas.length), cache: deCache,
      ms: Date.now() - t0, error, aceptados: [], descartados: [] };
    niveles.push(registro);
    if (!filas) return null;
    const evals = [];
    for (const f of filas) {
      if (ctx.empresa && f.tenant_id && f.tenant_id !== ctx.empresa) { registro.descartados.push({ codigo: f.codigo, motivo: 'otra empresa' }); continue; }
      let ev = vistos.get(f.id || f.codigo);
      if (!ev) {
        const r = evaluarCandidato(item, f, moto, { nivel });
        // Compatibilidad que confirmó (o descartó) una persona: manda sobre la lista de modelos del producto.
        // 3.1.1: una relación condicionada (año, versión, medida) sin el dato del cliente NO sale como confirmada.
        const kc = evaluarCompat(ctx.conocimiento, f, moto, item, ctx.dichos || []);
        if (kc) {
          for (const x of kc.ids) usadosCompat.set(x.id, { id: x.id, version: x.version, tipo: 'compatibilidad', relacion: kc.relacion, estado: kc.estado });
          if (kc.estado === 'NO_COMPATIBLE') { r.aceptado = false; r.motivos.push('no es compatible (conocimiento aprobado)'); }
          else if (kc.estado === 'COMPATIBLE_CONFIRMADO') r.compat = 'verificada';
          // 3.1.2: el cliente dijo que NO es la versión/lado aprobado: el conocimiento no la respalda (tampoco el catálogo «verificado»).
          else if (kc.estado === 'SIN_EVIDENCIA') { if (kc.excluida) { r.compat = 'no_verificada'; r.dudas.push('no confirmada: ' + kc.motivo); } }
          else if (kc.estado === 'FUERA_DE_RANGO' || kc.estado === 'CONFLICTO') { r.compat = 'no_verificada'; r.dudas.push((kc.estado === 'CONFLICTO' ? 'revisión: ' : 'no confirmada: ') + kc.motivo); }
          else if (kc.estado === 'REQUIERE_ANIO') { if (r.compat !== 'no_verificada') r.compat = 'condicional'; r.dudas.push('confirmar el año: ' + kc.motivo); r.pregunta_compat = kc.pregunta; }
          else if (kc.estado === 'REQUIERE_CONFIRMACION_HUMANA') r.dudas.push('compatibilidad por confirmar con una persona: ' + kc.motivo);
          else { if (r.compat !== 'no_verificada') r.compat = 'condicional'; r.dudas.push('confirmar: ' + (kc.motivo || kc.relacion.replace(/_/g, ' '))); if (kc.pregunta) r.pregunta_compat = kc.pregunta; }
          r.compat_conocimiento = kc.estado;
        }
        ev = { fila: f, ...r, nivel };
        vistos.set(f.id || f.codigo, ev);
      }
      if (ev.aceptado) { registro.aceptados.push(f.codigo); evals.push(ev); }
      else {
        const d = { codigo: f.codigo, descripcion: f.descripcion, existencia: Math.max(0, numero(f.existencia) || 0), precio: numero(f.precio), motivo: ev.motivos.join('; ') };
        registro.descartados.push(d); descartados.push({ ...d, nivel });
      }
    }
    return evals;
  };

  const aceptados = [];
  const sumar = (evs) => { for (const e of evs || []) if (!aceptados.some((a) => a.fila.codigo === e.fila.codigo)) aceptados.push(e); };
  const hayConStock = () => aceptados.some((a) => numero(a.fila.existencia) > 0 && a.compat !== 'no_verificada');
  const termino = [c.buscar[0], ...(item.terminos_extra || [])].join(' ');
  // Un modelo declarado no registrado se busca por sus variantes, sin reutilizar
  // filtros de catálogo de una sesión anterior.
  const modelo = moto?.estado === 'no_registrada' ? null : moto?.modelo_filtro || null;
  const marcaMoto = moto?.marca && ctx.marcasProducto?.has(claveModelo(moto.marca)) ? moto.marca : null;

  // Nivel 1: código o referencia exacta que escribió el cliente.
  if (item.codigo) {
    const evs = await consultar(1, { termino: item.codigo, marca: null, modelo: null });
    const exactos = (evs || []).filter((e) => [e.fila.codigo, e.fila.referencia].some((x) => plano(x) === plano(item.codigo)));
    // Un código anterior o de suplidor no viene en la fila: si el buscador de Ventas devuelve UNA sola pieza, es esa.
    if (!exactos.length && evs?.length === 1) { evs[0].dudas.push('coincide por un código anterior o de suplidor'); exactos.push(evs[0]); }
    sumar(exactos);
  }
  // Un código suelto solo se busca como código.
  const soloCodigo = item.k === 'codigo';
  // Nivel C: lo que enseñó una persona. Primero los códigos asociados (precio y existencia de ahora), luego sus términos.
  for (const codigo of K?.codigos || []) {
    const evs = await consultar('C1', { termino: codigo, marca: null, modelo: null });
    sumar((evs || []).filter((e) => plano(e.fila.codigo) === plano(codigo)));
  }
  for (const term of K?.buscar || []) sumar(await consultar('C', { termino: term, marca: marcaMoto, modelo }));
  for (const term of calificados) if (!(K?.buscar || []).includes(term)) sumar(await consultar(3, { termino: term, marca: null, modelo }));
  // 3.2.2 — exploración con SOLO la marca de la moto (falta el modelo): cada nombre de la pieza con el filtro de marca de Ventas
  // y, para fichas sin marca, con la marca escrita en la descripción. Encuentra candidatos; no confirma compatibilidad ni elige.
  const explorar = !!(ctx.exploracion && marcaMoto && !modelo && !soloCodigo);
  if (explorar) {
    for (const term of [...new Set(c.buscar)].slice(0, 2)) {
      sumar(await consultar('X', { termino: [term, ...(item.terminos_extra || [])].join(' '), marca: marcaMoto, modelo: null }));
      sumar(await consultar('Xd', { termino: [term, ...(item.terminos_extra || []), plano(marcaMoto)].join(' '), marca: null, modelo: null }));
    }
    // 3.2.5: nombres alternativos de una pieza que el catálogo llama de otra forma (quedan registrados aunque den cero).
    if (c.explorarTodos) for (const term of c.buscar.slice(2)) sumar(await consultar('X', { termino: term, marca: marcaMoto, modelo: null }));
  }
  if (!explorar) {
  // Nivel 2: descripción + modelo + marca de la moto (separados, como en Ventas).
  if (!soloCodigo && !hayConStock() && (modelo || (marcaMoto && !moto.modelo_texto))) sumar(await consultar(2, { termino, marca: marcaMoto, modelo }));
  // Nivel 2b: sin la marca (la marca del filtro es la del REPUESTO, no la de la moto).
  if (!soloCodigo && !hayConStock() && marcaMoto && modelo) sumar(await consultar('2b', { termino, marca: null, modelo }));
  // Moto nombrada pero no registrada: la descripción con su nombre (nunca sin moto).
  // 3.2.3 — moto que el catálogo no tiene (caso real «tanque» + «Haojue KA150»: una sola consulta «tanque ka150», 0 resultados):
  // búsqueda PROGRESIVA y limitada, como haría un vendedor en el buscador de Ventas, con filtros SEPARADOS. Variantes del nombre
  // (KA150 / KA 150) sin repetir consultas iguales; el filtro de modelo; la marca que dijo el cliente en la descripción; la marca
  // PARECIDA del catálogo como filtro; el prefijo de letras del modelo. Para en cuanto hay candidato con existencia. Cada fila pasa
  // la misma evaluación (otra pieza, otra moto): un tapón, un forro o un cover de tanque nunca cuentan como el tanque.
  if (!soloCodigo && moto?.estado === 'no_registrada' && moto.modelo_texto) {
    const mt = plano(moto.modelo_texto).replace(/[^a-z0-9 ]/g, '');
    const junto = mt.replace(/ /g, ''), separado = junto.replace(/^([a-z]+)(\d+)$/, '$1 $2');
    const letras = (junto.match(/^([a-z]{2,4})\d/) || [])[1] || null;
    const marcaDicha = plano(moto.marca_declarada || moto.marca || '');
    const pasos = [
      ['5mm', marcaMoto ? { termino, marca: marcaMoto, modelo: junto.toUpperCase() } : null],
      [5, { termino: termino + ' ' + junto, marca: null, modelo: null }],
      ['5m', { termino, marca: null, modelo: junto.toUpperCase() }],
      ['5cc', moto.cc && !moto.cc_inferido && marcaDicha ? { termino: termino + ' ' + marcaDicha + ' ' + moto.cc, marca: null, modelo: null } : null],
      ...(item.k === 'plastico' ? ['tapa lateral', 'carenado'].map(t => ['5pieza', { termino: t + ' ' + junto, marca: null, modelo: null }]) : []),
      ['5v', { termino: termino + ' ' + separado, marca: null, modelo: null }],
      ['5mv', { termino, marca: null, modelo: separado.toUpperCase() }],
      ['5d', marcaDicha ? { termino: termino + ' ' + marcaDicha, marca: null, modelo: null } : null],
      ['5p', moto.marca_parecida && ctx.marcasProducto?.has(claveModelo(moto.marca_parecida)) ? { termino, marca: moto.marca_parecida, modelo: null } : null],
      ['5l', letras && letras !== junto ? { termino: termino + ' ' + letras, marca: null, modelo: null } : null],
    ];
    const hechas = new Set();
    for (const [nivel, fl] of pasos) {
      if (!fl || hayConStock()) continue;
      const firma = [plano(fl.termino).replace(/\s+/g, ' ').trim(), plano(fl.marca || ''), plano(fl.modelo || '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim()].join('|');
      if (hechas.has(firma)) continue; // la normalización dio la misma consulta: no se repite
      hechas.add(firma);
      sumar(await consultar(nivel, fl));
    }
  }
  // Sin moto conocida: solo la descripción (para piezas que no dependen de la moto).
  else if (!soloCodigo && !moto?.modelo && !marcaMoto && !aceptados.length) sumar(await consultar(2, { termino, marca: null, modelo: null }));
  // Nivel 3: otros nombres confirmados de la misma pieza.
  for (const alt of soloCodigo ? [] : c.buscar.slice(1)) {
    if (hayConStock() && !c.familia) break;
    sumar(await consultar(3, { termino: [alt, ...(item.terminos_extra || [])].join(' '), marca: null, modelo }));
  }
  // Nivel 3e (3.1.2): el complemento que dijo el cliente con el nombre con que lo registra el catálogo
  // («manecilla del CLOCHE» → «manesilla CLUTCH»). Solo descubre candidatos: cada uno pasa la misma evaluación
  // (moto, lado, compatibilidad); un sinónimo nunca relaja una restricción.
  for (const x of soloCodigo ? [] : item.terminos_extra || []) {
    for (const y of EQUIVALENTES_BUSQUEDA[plano(x)] || []) {
      for (const nombre of c.buscar.slice(0, 2)) {
        if (hayConStock()) break;
        sumar(await consultar('3e', { termino: [nombre, ...(item.terminos_extra || []).map((t) => (t === x ? y : t))].join(' '), marca: null, modelo }));
      }
    }
  }
  // Nivel 4: palabra parcial (errores de escritura del catálogo).
  const raiz = c.buscar[0].length >= 7 ? c.buscar[0].slice(0, -2) : null;
  if (!soloCodigo && !hayConStock() && raiz) sumar(await consultar(4, { termino: [raiz, ...(item.terminos_extra || [])].join(' '), marca: null, modelo }));
  // Nivel 5: el modelo escrito en la descripción (productos sin su lista de modelos).
  if (!soloCodigo && !hayConStock() && moto?.modelo) {
    const palabraModelo = plano(moto.modelo).split(' ')[0];
    sumar(await consultar(5, { termino: termino + ' ' + palabraModelo, marca: null, modelo: null }));
    // 3.1.2-B (R12): búsqueda progresiva con los OTROS nombres del catálogo + el modelo en la descripción
    // («BANDA FRENO DISCO CG150/200» está fichada como CG200: el filtro de modelo no la ve, la descripción sí).
    for (const alt of c.buscar.slice(1, 3)) {
      if (hayConStock()) break;
      sumar(await consultar('5b', { termino: [alt, ...(item.terminos_extra || []), palabraModelo].join(' '), marca: null, modelo: null }));
    }
  }

  }
  // Lo que el cliente pidió expresamente manda sobre lo demás (si existe en el catálogo):
  // «juego de…» → el juego; «original» → lo original; «alterno» → lo alterno.
  const preferir = (cond, motivo) => {
    const si = aceptados.filter(cond);
    if (!si.length || si.length === aceptados.length) return;
    for (const a of aceptados.filter((x) => !cond(x))) descartados.push({ codigo: a.fila.codigo, descripcion: a.fila.descripcion, existencia: Math.max(0, numero(a.fila.existencia) || 0), precio: numero(a.fila.precio), motivo, nivel: a.nivel });
    aceptados.splice(0, aceptados.length, ...si);
  };
  // Palabras que la enseñanza exige («centro»): lo que no las dice es otra pieza de la familia (disco, campana, kit).
  if (exigir.length) preferir((a) => exigir.every((w) => (' ' + plano(a.fila.descripcion) + ' ').includes(' ' + w)), 'no es ' + exigir.join(' '));
  if (item.juego) preferir((a) => a.conjunto, 'no es un juego');
  if (item.tipo_letra) preferir((a) => new RegExp(`\\(${item.tipo_letra}\\)|\\btipo ${item.tipo_letra}\\b`, 'i').test(String(a.fila.descripcion || '')), `no es el tipo ${item.tipo_letra.toUpperCase()}`);
  if (item.original) preferir((a) => a.original, 'no es original');
  if (item.alterno) preferir((a) => a.alterno, 'no es alterno');
  // Familia con la pieza sola y el conjunto COMPLETO (centro de cloche / centro clutch completo): si el cliente
  // no dijo cuál, no se elige por él: se le dan las dos con su precio y se le pregunta.
  const pideCompleto = !item.solo_pieza && (!!item.completo || /\bcomplet[oa]s?\b/.test(plano([item.texto, item.complemento, ...(item.terminos_extra || [])].join(' '))));
  let dosVariantes = false;
  if (c.familia || K?.preguntarVariante) {
    const conEx = aceptados.filter((a) => numero(a.fila.existencia) > 0 && a.compat !== 'no_verificada');
    if (conEx.some(esCompleto) && conEx.some((a) => !esCompleto(a))) {
      if (pideCompleto) preferir(esCompleto, 'no es el conjunto completo');
      else if (item.solo_pieza) preferir((a) => !esCompleto(a), 'es el conjunto completo y pidió la pieza sola');
      else dosVariantes = true;
    }
  }

  // 3.1.2 (escenario G de Stryker): en una familia pieza sola / conjunto completo, si la variante que el cliente busca
  // (o una de las dos, si no dijo) está AGOTADA, se dice expresamente; no se ofrece la otra como si fuera la misma.
  let avisoDisp = null;
  if (c.familia || K?.preguntarVariante) {
    const comp = aceptados.filter((a) => a.compat !== 'no_verificada');
    const solos = comp.filter((a) => !esCompleto(a)), completos = comp.filter(esCompleto);
    const hay = (l) => l.some((a) => numero(a.fila.existencia) > 0);
    const corta = (a) => String(a.fila.descripcion || '').replace(/\s+/g, ' ').trim();
    if (solos.length && completos.length) {
      if (!hay(solos) && hay(completos) && !pideCompleto) avisoDisp = { agotada: 'pieza_sola', codigo: solos[0].fila.codigo, descripcion: corta(solos[0]), alternativa: 'conjunto_completo',
        texto: `la pieza sola (${corta(solos[0])}) aparece agotada; hay el conjunto completo: confirmar si es el que busca` };
      else if (hay(solos) && !hay(completos) && pideCompleto) avisoDisp = { agotada: 'conjunto_completo', codigo: completos[0].fila.codigo, descripcion: corta(completos[0]), alternativa: 'pieza_sola',
        texto: `el conjunto completo (${corta(completos[0])}) aparece agotado; hay la pieza sola: confirmar si le sirve` };
      else if (!hay(solos) && !hay(completos)) avisoDisp = { agotada: 'ambas', codigos: [solos[0].fila.codigo, completos[0].fila.codigo], texto: 'la pieza sola y el conjunto completo aparecen agotados' };
    }
    // Pidió la pieza SOLA y la que hay no está confirmada para su moto (fuera de años, otra versión, conflicto): se dice,
    // y el conjunto completo se ofrece preguntando (no como si fuera lo que pidió).
    const solaNoConfirmada = aceptados.find((a) => !esCompleto(a) && a.compat === 'no_verificada');
    if (!avisoDisp && item.solo_pieza && !solos.length && solaNoConfirmada && hay(completos)) avisoDisp = { agotada: 'pieza_sola_no_confirmada', codigo: solaNoConfirmada.fila.codigo, descripcion: corta(solaNoConfirmada),
      alternativa: 'conjunto_completo', texto: `la pieza sola (${corta(solaNoConfirmada)}) no está confirmada para su moto; hay el conjunto completo: confirmar si le sirve` };
  }
  // Elegir.
  const compatibles = aceptados.filter((a) => a.compat !== 'no_verificada');
  const conStock = compatibles.filter((a) => numero(a.fila.existencia) > 0);
  const exactas = (lista) => lista.filter((a) => a.dudas.length === 0);
  let elegida = null, opciones = [];
  const explorados = explorar ? aceptados.filter((a) => numero(a.fila.existencia) > 0 && !(a.compat === 'no_verificada' && a.motivos?.length)) : [];
  if (explorados.length) {
    // Exploración: TODOS los candidatos con existencia, por aclarar (el modelo decide cuál; ninguno queda «para tu moto»).
    if (explorados.length === 1) elegida = explorados[0]; else opciones = explorados.slice(0, 4);
  } else if (dosVariantes) {
    const solo = conStock.filter((a) => !esCompleto(a)), comp = conStock.filter(esCompleto);
    const mejor = (l) => exactas(l)[0] || l[0];
    opciones = [mejor(solo), mejor(comp)];
  } else if (conStock.length === 1) elegida = conStock[0];
  else if (conStock.length > 1) {
    const ex = exactas(conStock);
    if (ex.length === 1) elegida = ex[0];
    else opciones = (ex.length ? ex : conStock).slice(0, 4);
  } else if (compatibles.length) {
    const ex = exactas(compatibles);
    elegida = (ex.length ? ex : compatibles)[0]; // agotada: la mejor registrada
    if ((ex.length ? ex : compatibles).length > 1) opciones = (ex.length ? ex : compatibles).slice(0, 4);
  } else if (aceptados.length) {
    // Solo hay piezas sin compatibilidad verificada: alternativa posible, nunca «para tu moto».
    elegida = aceptados.find((a) => numero(a.fila.existencia) > 0) || aceptados[0];
  }

  // Sin color pedido y con la misma pieza en otro color: el color se confirma, no se adivina.
  if (elegida && !item.color) {
    const colorDe = (a) => COLORES_DESC.filter(([, re]) => re.test(' ' + plano(a.fila.descripcion) + ' ')).map(([n]) => n).join('/');
    const mio = colorDe(elegida);
    const otros = [...new Set(compatibles.map(colorDe).filter((x) => x && x !== mio))];
    if (mio && otros.length && !elegida.dudas.some((d) => d.startsWith('color'))) elegida.dudas = [...elegida.dudas, `color por confirmar (hay ${[mio, ...otros].join(', ')})`];
  }
  // Nivel 6: equivalentes del grupo cuando la elegida está agotada.
  if (elegida && !(numero(elegida.fila.existencia) > 0) && ctx.fuente.equivalentes && elegida.fila.id) {
    const t0 = Date.now();
    let eq = [];
    try { eq = await ctx.fuente.equivalentes(elegida.fila.id) || []; ctx.contador.n++; } catch { eq = []; }
    const reg = { nivel: 6, filtros: { equivalentes_de: elegida.fila.codigo }, resultados: eq.length, ms: Date.now() - t0, aceptados: [], descartados: [] };
    niveles.push(reg);
    for (const f of eq) {
      if (!(numero(f.existencia) > 0)) continue;
      // Se vuelve a leer con el buscador de Ventas para tener presentaciones y modelos.
      const evs = await consultar(6, { termino: f.codigo, marca: null, modelo: null });
      const fila = (evs || []).find((e) => e.fila.codigo === f.codigo);
      if (fila) {
        fila.compat = fila.compat === 'no_verificada' ? 'grupo_equivalentes' : fila.compat;
        fila.equivalente_de = elegida.fila.codigo;
        reg.aceptados.push(f.codigo);
        elegida = fila;
        break;
      }
    }
  }
  if (elegida && !(numero(elegida.fila.existencia) > 0)) niveles.push({ nivel: 7, conclusion: 'registrado sin existencia', codigo: elegida.fila.codigo });
  // La otra variante con existencia: se ofrece, pero diciendo que la buscada está agotada y preguntando (queda pendiente).
  if (avisoDisp && elegida && numero(elegida.fila.existencia) > 0 && avisoDisp.agotada !== 'ambas' && !elegida.dudas.includes(avisoDisp.texto)) elegida.dudas = [...elegida.dudas, avisoDisp.texto];
  if (avisoDisp) niveles.push({ nivel: 7, conclusion: 'variante agotada: ' + avisoDisp.texto });

  // Precio como Ventas: se leen las presentaciones (afecta_ft) de lo elegido.
  if (!ctx.presentacionesDetalle) ctx.presentacionesDetalle = new Map();
  if (ctx.fuente.presentaciones) {
    const ids = [elegida, ...opciones].filter(Boolean).map((x) => x.fila.id).filter((id) => id && !ctx.presentacionesDetalle.has(id));
    if (ids.length) {
      try {
        const m = await ctx.fuente.presentaciones(ids);
        ctx.contador.n++;
        for (const [k, v] of m || []) ctx.presentacionesDetalle.set(k, v);
      } catch { /* sin detalle: precioVenta no adivina entre varias presentaciones */ }
    }
  }
  let resultado = null;
  if (elegida) {
    const pres = ctx.presentacionesDetalle?.get(elegida.fila.id) || null;
    resultado = {
      codigo: elegida.fila.codigo, descripcion: elegida.fila.descripcion, producto_id: elegida.fila.id || null,
      modelos: elegida.fila.modelo_nombre || null, marca_producto: elegida.fila.marca_nombre || null,
      existencia: Math.max(0, numero(elegida.fila.existencia) || 0), existencia_negativa: numero(elegida.fila.existencia) < 0,
      precio: precioVenta(elegida.fila, pres), compat: elegida.compat, dudas: elegida.dudas, nivel: elegida.nivel,
      equivalente_de: elegida.equivalente_de || null, compat_conocimiento: elegida.compat_conocimiento || null, pregunta_compat: elegida.pregunta_compat || null, aviso_disponibilidad: avisoDisp, consultado_en: ctx.ahora, fuente: ctx.fuente.nombre, empresa: ctx.empresa || null,
    };
  }
  // Nivel 8: suplidor con respaldo (solo indicador, solo si está agotada).
  if (resultado && resultado.existencia <= 0 && ctx.fuente.suplidor) {
    try {
      const m = await ctx.fuente.suplidor([resultado]);
      const s = m?.get?.(resultado.codigo);
      resultado.suplidor_confirmado = s?.confirmado === true;
      niveles.push({ nivel: 8, filtros: { codigo: resultado.codigo }, resultados: s ? 1 : 0, conclusion: s?.confirmado ? 'suplidor confirmado' : 'sin respaldo de suplidor' });
    } catch { niveles.push({ nivel: 8, conclusion: 'no se pudo consultar el suplidor' }); }
  } else if (resultado && resultado.existencia <= 0) niveles.push({ nivel: 8, omitido: 'sin datos autorizados de suplidores' });

  let estado = clasificarResultado(item, resultado && { ...resultado, existencia: resultado.existencia, dudas: resultado.dudas, compat: resultado.compat },
    opciones.map((o) => o.fila), { ambiguo: !!item.ambiguo && !resultado });
  // 3.1.2: la compatibilidad aprobada pide un dato que el cliente puede dar (marca, modelo, año, versión, lado, posición,
  // medida): se PREGUNTA ese dato. Antes la línea quedaba «condicional», el supervisor la retiraba y terminaba derivada.
  if (resultado && resultado.compat === 'condicional' && resultado.pregunta_compat && ['disponible', 'pendiente_variante', 'existencia_insuficiente'].includes(estado)) {
    estado = 'requiere_aclaracion';
    niveles.push({ nivel: 9, conclusion: 'compatibilidad condicionada: se pregunta ' + (resultado.compat_conocimiento || '').toLowerCase() });
  }
  if (['no_encontrado', 'requiere_aclaracion', 'requiere_revision'].includes(estado)) niveles.push({ nivel: 9, conclusion: estado === 'no_encontrado' ? 'no encontrado: se pide aclaración o persona' : 'aclaración específica' });
  return {
    estado, resultado,
    opciones: opciones.map((o) => ({ codigo: o.fila.codigo, descripcion: o.fila.descripcion, existencia: Math.max(0, numero(o.fila.existencia) || 0),
      precio: precioVenta(o.fila, ctx.presentacionesDetalle?.get(o.fila.id) || null), dudas: o.dudas, compat: o.compat, compat_conocimiento: o.compat_conocimiento || null, ...(o.pregunta_compat ? { pregunta_compat: o.pregunta_compat } : {}), conjunto: !!o.conjunto, completo: esCompleto(o) })),
    descartados: descartados.slice(0, 12), niveles, consultas: usadas,
    conocimiento: [...(K?.usados || []), ...usadosCompat.values()],
  };
}

/** Busca varios artículos con paralelismo limitado (misma caché para todos). */
export async function buscarVarios(items, ctx) {
  const salida = new Array(items.length);
  let i = 0;
  const trabajador = async () => {
    while (i < items.length) {
      const j = i++;
      salida[j] = await buscarItem(items[j], { ...ctx, moto: items[j].moto || ctx.moto });
    }
  };
  await Promise.all(Array.from({ length: Math.min(ctx.presupuesto.paralelo, items.length) }, trabajador));
  return salida;
}
