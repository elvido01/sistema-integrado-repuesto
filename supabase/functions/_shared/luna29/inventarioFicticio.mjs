// Luna 2.9.2 — fuente de inventario FICTICIO (modalidad 1 y pruebas).
//
// Copia en JavaScript de public.get_productos_paginados (lectura de producción
// del 18/12/2026): mismas palabras descartadas, mismo «caer» de cada palabra,
// mismos filtros de marca/modelo (ILIKE), misma existencia (suma de
// movimientos) y mismo orden. scripts/luna2912/paridad-sql.mjs compara este
// archivo contra la función SQL real instalada en un PostgreSQL aislado.
//
// datos = { productos:[{ id, tenant_id, codigo, referencia, codigos_anteriores, descripcion,
//   ubicacion, costo, precio, itbis_pct, naturaleza, medida, marca_id, tipo_id, min_stock,
//   imagen_url, modelos_ids, modelo_id, activo }], marcas:[{id,tenant_id,nombre}],
//   modelos:[{id,tenant_id,nombre}], tipos:[{id,nombre}], movimientos:[{tenant_id,producto_id,cantidad}],
//   presentaciones:[{id,producto_id,tipo,cantidad,costo,precio1,precio2,precio3,afecta_ft}],
//   equivalentes:{ producto_id: [producto_id…] }, prioridad:{ producto_id: 1 (preferido) | 2… },
//   suplidor:{ codigo: { confirmado, actualizado_at } } }
// Diferencias conocidas con producción (documentadas para Codex):
//   · orden «en_US»: aproximación con ICU de la intercalación glibc en_US.UTF-8 (no comprobada contra un
//     PostgreSQL en_US; el banco de paridad usa «C»).
//   · suplidor: no aplica la vigencia de 24 h de suplidorVigente (actualizado_at se ignora).

const TILDES = 'áéíóúüñàèìòùäëïöâêîôûçÁÉÍÓÚÜÑÀÈÌÒÙÄËÏÖÂÊÎÔÛÇ';
const SIN = 'aeiouunaeiouaeioaeioucaeiouunaeiouaeioaeiouc';
/** public._sin_tildes */
export function sinTildes(t) {
  const s = String(t ?? '').toLowerCase();
  let out = '';
  for (const ch of s) { const i = TILDES.indexOf(ch); out += i >= 0 ? SIN[i] : ch; }
  return out;
}
const MULETILLAS = new Set(('de del la el lo los las y e o u a al en con sin para por x un una uno unos unas que se su mi me ' +
  'hola buenas buenos dias tardes noches saludo saludos como tiene tienen tienes hay esta este esa ese eso esto ' +
  'precio cuanto cuesta vale favor gracias usted ustedes mande manda dime decir saber quiero necesito busco tengo ' +
  'ahi alla aqui senor amigo hermano lider okay bien claro ver tambien pero porque cual disponible').split(' '));
/** public._buscador_palabras */
export function buscadorPalabras(texto) {
  const t = sinTildes(texto ?? '').replace(/(?<=[0-9])\s*x\s*(?=[0-9])/g, '/');
  const out = new Set();
  for (const u of t.split(/[^\p{L}\p{N}]+/u)) {
    if (!u || MULETILLAS.has(u)) continue;
    out.add(u.length >= 5 && u.endsWith('s') && !/^[0-9]/.test(u) ? u.slice(0, -1) : u);
  }
  return [...out];
}
/** public._buscador_cae */
export function buscadorCae(texto, palabra, varias) {
  const esc = palabra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (varias && /^[0-9]{1,3}$/.test(palabra)) return new RegExp(`(^|[^0-9])${esc}([^0-9]|$)`).test(texto);
  if (/^\p{L}{1,2}$/u.test(palabra)) return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}`, 'u').test(texto);
  return texto.includes(palabra);
}
/** public._medida_patron */
export function medidaPatron(texto) {
  const t = sinTildes(texto ?? '').replace(/(?<=[0-9])x(?=[0-9])/g, '/');
  const m = t.match(/[0-9]+(?:[/.,-][0-9]+)+/);
  if (!m) return null;
  return m[0].split(/[^0-9]+/).filter(Boolean).join('[^0-9]{0,3}');
}
// valor ILIKE '%' || filtro || '%': «%» y «_» del filtro son comodines, «\» escapa el siguiente
// carácter (escape por defecto de LIKE) y NULL ILIKE … no pasa.
// Se convierte el patrón COMPLETO '%' || filtro || '%' (una «\» final escapa el «%» de cierre, como en SQL).
const regexCache = new Map();
function likeARegex(filtro) {
  if (regexCache.has(filtro)) return regexCache.get(filtro);
  const f = '%' + String(filtro).toLowerCase() + '%';
  const esc = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let re = '';
  for (let i = 0; i < f.length; i++) {
    const ch = f[i];
    if (ch === '\\' && i + 1 < f.length) { re += esc(f[++i]); continue; }
    re += ch === '%' ? '.*' : ch === '_' ? '.' : esc(ch);
  }
  const r = new RegExp('^' + re + '$', 's');
  if (regexCache.size > 500) regexCache.clear();
  regexCache.set(filtro, r);
  return r;
}
const ilike = (valor, filtro) => valor !== null && valor !== undefined && likeARegex(filtro).test(String(valor).toLowerCase());
// btrim(): solo espacios (no saltos de línea ni tabuladores, como String.trim).
const btrim = (s) => String(s ?? '').replace(/^ +| +$/g, '');
// ORDER BY con la intercalación de la base. Producción: en_US.UTF-8 (consultado 18/12/2026);
// el banco de paridad usa «C» (bytes). Los NULL van al final, como en PostgreSQL (ASC).
const COLADOR_EN_US = new Intl.Collator('en-US', { ignorePunctuation: true, sensitivity: 'variant', numeric: false });
export function comparadorTexto(colacion = 'en_US') {
  // Empate sin puntuación (glibc ≥ 2.28): primero la que tiene menos puntuación («11» antes que «1-1»).
  const base = colacion === 'C' ? (a, b) => (a < b ? -1 : a > b ? 1 : 0)
    : (a, b) => COLADOR_EN_US.compare(a, b) || (a.length - b.length) || (a < b ? -1 : a > b ? 1 : 0);
  return (a, b) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : base(String(a), String(b)));
}

// (m.prioridad = 1) DESC: NULL primero, luego true, luego false.
const rangoPreferido = (x) => (x === null ? 0 : x ? 1 : 2);

/** public.get_productos_paginados (para la empresa `tenant`). */
export function getProductosPaginados(datos, tenant, { p_limit = 50, p_offset = 0, p_search_term = null, p_marca_filter = null,
  p_modelo_filter = null, p_include_zero_stock = true, p_tipo_filter = null, colacion = 'en_US' } = {}) {
  const cmp = comparadorTexto(colacion);
  if (!tenant) return [];
  let pal = buscadorPalabras(p_search_term);
  if (!pal.length) pal = null;
  const varias = !!pal && pal.length > 1;
  const llave = pal ? [...pal].sort((a, b) => b.length - a.length || cmp(a, b))[0] : null;
  const medida = medidaPatron(p_search_term);
  const exacto = btrim(sinTildes(p_search_term ?? '')) || null;
  const marcas = new Map(datos.marcas.map((m) => [m.id, m]));
  const tipos = new Map((datos.tipos || []).map((m) => [m.id, m]));
  const modelos = new Map(datos.modelos.map((m) => [m.id, m]));
  const modHit = (palabra) => datos.modelos.filter((mo) => mo.tenant_id === tenant && buscadorCae(sinTildes(mo.nombre), palabra, varias)).map((m) => m.id);
  const hitPorPalabra = new Map((pal || []).map((w) => [w, new Set(modHit(w))]));
  const tieneModelo = (p, w) => { const s = hitPorPalabra.get(w); return !!s && ([p.modelo_id, ...(p.modelos_ids || [])].some((id) => s.has(id))); };

  const filas = [];
  for (const p of datos.productos) {
    if (p.tenant_id !== tenant || p.activo !== true) continue;
    const ma = marcas.get(p.marca_id);
    const tp = tipos.get(p.tipo_id);
    if (llave) {
      const campos = [p.descripcion, p.codigo, p.referencia, p.codigos_anteriores, p.ubicacion, p.medida, ma?.nombre].map((x) => sinTildes(x ?? ''));
      if (!campos.some((c) => c.includes(llave)) && !tieneModelo(p, llave)) continue;
    }
    if (p_marca_filter && !ilike(ma?.nombre, p_marca_filter)) continue;
    if (p_tipo_filter && !ilike(tp?.nombre, p_tipo_filter)) continue;
    if (p_modelo_filter) {
      const porModelo = (p.modelos_ids || []).some((id) => ilike(modelos.get(id)?.nombre, p_modelo_filter));
      if (!porModelo && !ilike(p.medida ?? '', p_modelo_filter)) continue;
    }
    const todo = (pal || medida) ? sinTildes([p.codigo, p.referencia, p.codigos_anteriores, p.descripcion, p.ubicacion, ma?.nombre, p.medida].filter((x) => x !== null && x !== undefined).join(' ')) : null;
    if (pal) {
      const exactoPasa = exacto && !/\s/.test(exacto) && todo.includes(exacto);
      if (!exactoPasa && !pal.every((w) => buscadorCae(todo, w, varias) || tieneModelo(p, w))) continue;
    }
    if (medida && !new RegExp(medida).test(todo)) continue;
    const stk = datos.movimientos.filter((m) => m.tenant_id === tenant && m.producto_id === p.id).reduce((s, m) => s + Number(m.cantidad), 0);
    if (!(p_include_zero_stock || stk > 0 || p.naturaleza === 'servicio')) continue;
    const rExacto = exacto && (sinTildes(p.codigo) === exacto || sinTildes(p.referencia ?? '') === exacto) ? 0 : 1;
    const rDesc = pal ? pal.filter((w) => new RegExp('(^|[^\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u').test(sinTildes(p.descripcion))).length : 0;
    filas.push({ p, ma, tp, stk, rExacto, rDesc });
  }
  filas.sort((a, b) => a.rExacto - b.rExacto || b.rDesc - a.rDesc || cmp(a.p.descripcion, b.p.descripcion) || (a.p.id < b.p.id ? -1 : a.p.id > b.p.id ? 1 : 0));
  const total = filas.length;
  return filas.slice(p_offset, p_offset + p_limit).map(({ p, ma, tp, stk }) => {
    const nombres = (p.modelos_ids || []).map((id) => modelos.get(id)?.nombre).filter(Boolean).sort(cmp).join(', ');
    const med = btrim(p.medida);
    const pres = datos.presentaciones.filter((x) => x.producto_id === p.id)
      .map((x) => ({ id: x.id, tipo: x.tipo, cantidad: x.cantidad, costo: x.costo, precio1: x.precio1, precio2: x.precio2, precio3: x.precio3 }));
    return {
      id: p.id, codigo: p.codigo, referencia: p.referencia ?? null, descripcion: p.descripcion, ubicacion: p.ubicacion ?? null,
      costo: p.costo, precio: p.precio, itbis_pct: p.itbis_pct, marca_nombre: ma?.nombre ?? null,
      modelo_nombre: [nombres || null, med ? 'MEDIDA ' + med : null].filter(Boolean).join(' · '),
      tipo_nombre: tp?.nombre ?? null, existencia: stk, presentaciones: pres.length ? pres : null,
      min_stock: p.min_stock ?? null, imagen_url: p.imagen_url ?? null, total_count: total,
    };
  });
}

/**
 * Fuente para el motor sobre datos ficticios. `fallos` permite simular errores
 * de conexión, tiempos de espera y respuestas incompletas en las pruebas.
 */
export function fuenteFicticia(datos, tenant, { fallos = {}, retraso = 0, alConsultar, colacion = 'en_US' } = {}) {
  let n = 0, busquedas = 0; // n = todas las consultas (como la fuente real); busquedas = solo buscar (para «fallos»)
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  return {
    nombre: 'ficticio',
    get consultas() { return n; },
    async buscar({ termino, marca, modelo, incluirCero = true, limite = 50 }) {
      n++; busquedas++;
      alConsultar?.({ termino, marca, modelo, n: busquedas });
      if (retraso) await esperar(retraso);
      if (fallos.conexion && fallos.conexion(termino, busquedas)) throw new Error('conexión rechazada (simulada)');
      if (fallos.tiempo && fallos.tiempo(termino, busquedas)) { await esperar(5); throw new Error('tiempo de espera agotado (simulado)'); }
      const filas = getProductosPaginados(datos, tenant, { p_limit: limite, p_offset: 0, p_search_term: termino || null,
        p_marca_filter: marca || null, p_modelo_filter: modelo || null, p_include_zero_stock: incluirCero, colacion });
      if (fallos.incompleta && fallos.incompleta(termino, busquedas)) return filas.map((f) => ({ ...f, precio: null, presentaciones: null, existencia: null }));
      return filas;
    },
    async presentaciones(ids) {
      n++; // se cuentan igual que en la fuente real (crearFuenteVentas)
      return new Map(ids.map((id) => [id, datos.presentaciones.filter((x) => x.producto_id === id)
        .map((x) => ({ tipo: x.tipo, cantidad: x.cantidad, precio1: x.precio1, afecta_ft: !!x.afecta_ft }))]));
    },
    // public.sugerir_equivalentes_disponibles: sin el original, solo con existencia > 0,
    // preferido (prioridad 1) primero, luego más existencia, luego más margen.
    async equivalentes(productoId) {
      n++;
      // El original tiene que ser de la empresa (en SQL se llega al grupo por el producto).
      if (!datos.productos.some((p) => p.id === productoId && p.tenant_id === tenant)) return [];
      const ids = datos.equivalentes?.[productoId] || [];
      const margen = (p) => (Number(p.precio) > 0 && Number(p.costo) > 0 && Number(p.precio) > Number(p.costo) ? (p.precio - p.costo) / p.precio : 0);
      // ROUND((precio-costo)/precio*100, 2) sobre los valores sin redondear (mitad hacia arriba; aproximación en coma flotante).
      const margenPct = (p) => { const m = margen(p); return m > 0 ? Math.round(m * 10000 + 1e-9) / 100 : 0; };
      // prioridad: 1 por defecto (como la columna); NULL cuenta como preferido «desconocido» y va primero (NULL DESC).
      return ids.filter((id) => id !== productoId).map((id) => datos.productos.find((p) => p.id === id && p.tenant_id === tenant)).filter(Boolean).map((p) => ({
        id: p.id, codigo: p.codigo, descripcion: p.descripcion, precio: p.precio ?? 0, costo: p.costo ?? 0, itbis_pct: p.itbis_pct ?? 0.18,
        es_preferido: datos.prioridad && p.id in datos.prioridad ? (datos.prioridad[p.id] === null ? null : datos.prioridad[p.id] === 1) : true,
        margen_pct: margenPct(p), grupo_nombre: null,
        existencia: datos.movimientos.filter((m) => m.producto_id === p.id && m.tenant_id === tenant).reduce((s, m) => s + Number(m.cantidad), 0),
        _margen: margen(p),
      })).filter((x) => x.existencia > 0)
        .sort((a, b) => rangoPreferido(a.es_preferido) - rangoPreferido(b.es_preferido) || b.existencia - a.existencia || b._margen - a._margen)
        .map(({ _margen, ...x }) => x);
    },
    // Solo los confirmados (sin respaldo = no aparece). Diferencia conocida: no aplica la vigencia de 24 h.
    async suplidor(lineas) {
      n++;
      return new Map(lineas.map((l) => [l.codigo, datos.suplidor?.[l.codigo] || null]).filter(([, v]) => v?.confirmado === true));
    },
  };
}

/** Marcas y modelos de la empresa (lo que el motor usa para reconocer la moto). */
export function metadatosFicticios(datos, tenant) {
  return {
    marcas: datos.marcas.filter((m) => m.tenant_id === tenant).map((m) => m.nombre),
    modelos: datos.modelos.filter((m) => m.tenant_id === tenant).map((m) => m.nombre),
  };
}
