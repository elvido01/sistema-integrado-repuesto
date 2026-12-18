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
//   equivalentes:{ producto_id: [producto_id…] }, suplidor:{ codigo: { confirmado, actualizado_at } } }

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
const ilike = (valor, filtro) => String(valor ?? '').toLowerCase().includes(String(filtro).toLowerCase());

/** public.get_productos_paginados (para la empresa `tenant`). */
export function getProductosPaginados(datos, tenant, { p_limit = 50, p_offset = 0, p_search_term = null, p_marca_filter = null,
  p_modelo_filter = null, p_include_zero_stock = true, p_tipo_filter = null } = {}) {
  if (!tenant) return [];
  let pal = buscadorPalabras(p_search_term);
  if (!pal.length) pal = null;
  const varias = !!pal && pal.length > 1;
  const llave = pal ? [...pal].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0))[0] : null;
  const medida = medidaPatron(p_search_term);
  const exacto = (sinTildes(p_search_term ?? '').trim()) || null;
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
  filas.sort((a, b) => a.rExacto - b.rExacto || b.rDesc - a.rDesc || (a.p.descripcion < b.p.descripcion ? -1 : a.p.descripcion > b.p.descripcion ? 1 : 0) || (a.p.id < b.p.id ? -1 : 1));
  const total = filas.length;
  return filas.slice(p_offset, p_offset + p_limit).map(({ p, ma, tp, stk }) => {
    const nombres = (p.modelos_ids || []).map((id) => modelos.get(id)?.nombre).filter(Boolean).sort().join(', ');
    const med = (p.medida ?? '').trim();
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
export function fuenteFicticia(datos, tenant, { fallos = {}, retraso = 0, alConsultar } = {}) {
  let n = 0;
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  return {
    nombre: 'ficticio',
    get consultas() { return n; },
    async buscar({ termino, marca, modelo, incluirCero = true, limite = 50 }) {
      n++;
      alConsultar?.({ termino, marca, modelo, n });
      if (retraso) await esperar(retraso);
      if (fallos.conexion && fallos.conexion(termino, n)) throw new Error('conexión rechazada (simulada)');
      if (fallos.tiempo && fallos.tiempo(termino, n)) { await esperar(5); throw new Error('tiempo de espera agotado (simulado)'); }
      const filas = getProductosPaginados(datos, tenant, { p_limit: limite, p_offset: 0, p_search_term: termino || null,
        p_marca_filter: marca || null, p_modelo_filter: modelo || null, p_include_zero_stock: incluirCero });
      if (fallos.incompleta && fallos.incompleta(termino, n)) return filas.map((f) => ({ ...f, precio: null, presentaciones: null, existencia: null }));
      return filas;
    },
    async presentaciones(ids) {
      return new Map(ids.map((id) => [id, datos.presentaciones.filter((x) => x.producto_id === id)
        .map((x) => ({ tipo: x.tipo, cantidad: x.cantidad, precio1: x.precio1, afecta_ft: !!x.afecta_ft }))]));
    },
    async equivalentes(productoId) {
      const ids = datos.equivalentes?.[productoId] || [];
      return ids.map((id) => datos.productos.find((p) => p.id === id && p.tenant_id === tenant)).filter(Boolean).map((p) => ({
        id: p.id, codigo: p.codigo, descripcion: p.descripcion, precio: p.precio,
        existencia: datos.movimientos.filter((m) => m.producto_id === p.id && m.tenant_id === tenant).reduce((s, m) => s + Number(m.cantidad), 0),
      }));
    },
    async suplidor(lineas) {
      return new Map(lineas.map((l) => [l.codigo, datos.suplidor?.[l.codigo] || null]).filter(([, v]) => v));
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
