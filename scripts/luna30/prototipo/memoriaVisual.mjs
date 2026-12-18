// Luna 3.0 — PROTOTIPO AISLADO de la memoria visual (en memoria, sin red, sin base).
//
// Reproduce la lógica de sql/luna_30_memoria_visual_borrador.sql para probar
// el flujo antes de construirlo:
//   archivo (hash, sin EXIF) → identificación propuesta → revisión humana →
//   referencia verificada → embedding → búsqueda por similitud (aislada por
//   empresa ANTES de puntuar) → decisión A–F → corrección/borrado.
// Es MEMORIA y RECUPERACIÓN de referencias: no reentrena ni ajusta ningún modelo.

import { sha256, hashPerceptual, distanciaHamming, sinMetadatos, calidad as calidadImagen } from './imagenSintetica.mjs';
import { coseno } from './embeddingSimulado.mjs';

export const NIVELES_CONOCIMIENTO = ['general', 'privado', 'compartido'];
export const ORIGENES = ['cliente', 'personal', 'suplidor_original', 'catalogo_recortada', 'referencia_tecnica', 'publicidad', 'sintetica'];

export function crearMemoria({ embedding, modelo }) {
  let seq = 0;
  const id = (p) => `${p}-${++seq}`;
  const db = { archivos: new Map(), referencias: new Map(), embeddings: new Map(), revisiones: new Map(), historial: [], usos: new Map() };

  /** Un archivo nuevo: sin metadatos, con hash exacto y perceptual. Duplicado exacto → el mismo. */
  function registrarArchivo({ tenant, imagen, origen, permisoAprendizaje = false }) {
    if (!ORIGENES.includes(origen)) throw new Error('origen no válido');
    const limpia = sinMetadatos(imagen);
    const hash = sha256(limpia);
    const existente = [...db.archivos.values()].find((a) => a.tenant === tenant && a.sha256 === hash && !a.eliminado);
    if (existente) return { ...existente, duplicado: 'exacto' };
    const ph = hashPerceptual(limpia);
    const casi = [...db.archivos.values()].find((a) => a.tenant === tenant && !a.eliminado && distanciaHamming(a.phash, ph) <= 4);
    const a = { id: id('arc'), tenant, sha256: hash, phash: ph, origen, permisoAprendizaje, calidad: calidadImagen(limpia), imagen: limpia,
      exif: null, casi_duplicado_de: casi?.id || null, eliminado: false };
    db.archivos.set(a.id, a);
    return a;
  }

  /** Embedding versionado de un archivo (se regenera si cambia el modelo). */
  function embeddingDe(archivo) {
    const k = archivo.id + '|' + modelo.nombre;
    if (!db.embeddings.has(k)) db.embeddings.set(k, { archivo: archivo.id, modelo: modelo.nombre, dim: modelo.dimensiones, v: embedding(archivo.imagen) });
    return db.embeddings.get(k).v;
  }

  /** Referencia verificada por una persona. nivel: privado (por defecto) | general | compartido. */
  function crearReferencia({ tenant, archivo, etiqueta, nivel = 'privado', experto, perspectiva = 'otro' }) {
    if (!NIVELES_CONOCIMIENTO.includes(nivel)) throw new Error('nivel no válido');
    if (!experto) throw new Error('una referencia necesita quién la verificó');
    if (archivo.origen === 'cliente' && !archivo.permisoAprendizaje) throw new Error('foto de cliente sin permiso de aprendizaje: no puede ser referencia');
    if (nivel !== 'privado' && archivo.origen === 'cliente') throw new Error('una foto de cliente nunca se comparte entre empresas');
    const r = { id: id('ref'), tenant: nivel === 'general' ? null : tenant, empresa_origen: tenant, nivel, archivo: archivo.id, etiqueta: { ...etiqueta },
      perspectiva, estado: 'verificada', experto, creada: seq, retirada: false };
    db.referencias.set(r.id, r);
    embeddingDe(archivo);
    db.historial.push({ accion: 'alta_referencia', ref: r.id, experto, etiqueta: r.etiqueta });
    return r;
  }

  /** Qué referencias puede ver una empresa: las suyas + las generales + las compartidas aprobadas. */
  const visible = (tenant, r) => !r.retirada && r.estado === 'verificada'
    && (r.tenant === tenant || r.nivel === 'general' || r.nivel === 'compartido');

  /** Búsqueda por similitud. El filtro de empresa va ANTES de calcular nada. */
  function buscar({ tenant, archivo, k = 5, tipo = null }) {
    const q = embeddingDe(archivo);
    const candidatas = [...db.referencias.values()].filter((r) => visible(tenant, r) && (!tipo || r.etiqueta.tipo === tipo));
    return candidatas.map((r) => ({ ref: r, sim: coseno(q, embeddingDe(db.archivos.get(r.archivo))) }))
      .sort((a, b) => b.sim - a.sim).slice(0, k)
      .map(({ ref, sim }) => ({ ref: ref.id, etiqueta: ref.etiqueta, nivel: ref.nivel, sim: Math.round(sim * 10000) / 10000,
        // De otra empresa solo se ve lo compartido: nunca su producto ni su código interno.
        producto: ref.tenant === tenant ? ref.etiqueta.producto || null : null }));
  }

  /** Revisión humana: una propuesta entra a la bandeja con su prioridad. */
  function pedirRevision({ tenant, archivo, propuesta, contexto = {} }) {
    const r = { id: id('rev'), tenant, archivo: archivo.id, propuesta, contexto, prioridad: prioridad(archivo, propuesta, contexto), estado: 'pendiente', grupo: null };
    db.revisiones.set(r.id, r);
    return r;
  }

  /** El experto confirma, corrige o descarta. Confirmar/corregir crea la referencia verificada. */
  function resolverRevision({ revision, accion, experto, etiqueta, nivel = 'privado' }) {
    const r = db.revisiones.get(revision);
    if (!r || r.estado !== 'pendiente') throw new Error('revisión no pendiente');
    const archivo = db.archivos.get(r.archivo);
    let ref = null;
    if (accion === 'confirmar') ref = crearReferencia({ tenant: r.tenant, archivo, etiqueta: r.propuesta.etiqueta, nivel, experto });
    else if (accion === 'corregir') ref = crearReferencia({ tenant: r.tenant, archivo, etiqueta, nivel, experto });
    else if (!['insuficiente', 'desconocida', 'duplicada', 'descartar', 'segunda_revision'].includes(accion)) throw new Error('acción no válida');
    r.estado = accion === 'segunda_revision' ? 'pendiente' : 'resuelta';
    r.resolucion = { accion, experto, etiqueta: etiqueta || null, ref: ref?.id || null };
    db.historial.push({ accion: 'revision_' + accion, revision, experto, original: r.propuesta?.etiqueta || null, corregida: etiqueta || null });
    return { revision: r, referencia: ref };
  }

  /** Retirar una referencia: deja de usarse y se borran sus embeddings derivados. */
  function eliminarReferencia({ ref, motivo, experto }) {
    const r = db.referencias.get(ref);
    if (!r) throw new Error('no existe');
    r.retirada = true;
    const usadaPorOtra = [...db.referencias.values()].some((x) => !x.retirada && x.archivo === r.archivo);
    if (!usadaPorOtra) for (const k of [...db.embeddings.keys()]) if (k.startsWith(r.archivo + '|')) db.embeddings.delete(k);
    db.historial.push({ accion: 'retiro', ref, motivo, experto });
  }

  /** Revocación: la foto de un cliente se borra y arrastra todo lo derivado. */
  function revocarArchivo(archivoId) {
    const a = db.archivos.get(archivoId);
    if (!a) return 0;
    let n = 0;
    for (const r of db.referencias.values()) if (r.archivo === archivoId && !r.retirada) { eliminarReferencia({ ref: r.id, motivo: 'revocación', experto: 'sistema' }); n++; }
    for (const k of [...db.embeddings.keys()]) if (k.startsWith(archivoId + '|')) db.embeddings.delete(k);
    a.eliminado = true; a.imagen = null;
    return n;
  }

  /** Agrupa pendientes parecidas para revisar por lotes. NO copia ninguna etiqueta. */
  function agruparPendientes({ tenant, umbral = 0.9 }) {
    const pend = [...db.revisiones.values()].filter((r) => r.tenant === tenant && r.estado === 'pendiente');
    const grupos = [];
    for (const r of pend) {
      const v = embeddingDe(db.archivos.get(r.archivo));
      const g = grupos.find((gr) => gr.miembros.some((m) => coseno(v, embeddingDe(db.archivos.get(db.revisiones.get(m).archivo))) >= umbral));
      if (g) g.miembros.push(r.id); else grupos.push({ id: id('grp'), miembros: [r.id] });
    }
    for (const g of grupos) for (const m of g.miembros) db.revisiones.get(m).grupo = g.id;
    return grupos.sort((a, b) => b.miembros.length - a.miembros.length);
  }

  return { db, registrarArchivo, embeddingDe, crearReferencia, buscar, pedirRevision, resolverRevision, eliminarReferencia, revocarArchivo, agruparPendientes,
    usar: (ref) => db.usos.set(ref, (db.usos.get(ref) || 0) + 1) };
}

/** Prioridad de revisión (aprendizaje activo): más valor = antes. */
export function prioridad(archivo, propuesta = {}, c = {}) {
  let p = 0;
  if (archivo.calidad >= 25) p += 2; else p -= 2;            // foto útil para referencia
  if (c.intencion_compra) p += 3;                            // venta en juego
  if (c.sin_resultados) p += 2;                              // no se encontró nada
  if (c.repeticiones) p += Math.min(4, c.repeticiones);      // piezas o motos que se repiten
  if (propuesta.nivel === 'E') p += 3;                       // conflicto entre referencias / texto
  if (propuesta.nivel === 'F' || propuesta.nivel === 'D') p += 1;
  if (c.cobertura_baja) p += 2;
  if (archivo.casi_duplicado_de) p -= 3;                     // ya hay otra igual
  return p;
}

/**
 * Motor de confianza → nivel A–F. umbrales: SIN CALIBRAR por defecto (se ajustan
 * con calibrar() sobre un conjunto independiente verificado). Similitud ≠ probabilidad.
 */
export const UMBRALES_SIN_CALIBRAR = { alta: 0.95, media: 0.85, margen: 0.03, minima: 0.6, calidad: 15 };
export function decidir({ coincidencias = [], calidad = 30, textoCliente = {}, ocr = {}, umbrales = UMBRALES_SIN_CALIBRAR }) {
  const [a, b] = coincidencias;
  const motivos = [];
  if (calidad < umbrales.calidad) return { nivel: 'D', motivos: ['foto de baja calidad'], ...ACCIONES.D };
  if (!a || a.sim < umbrales.minima) return { nivel: 'F', motivos: ['ninguna referencia se parece'], ...ACCIONES.F };
  const misma = (x, y) => x && y && x.etiqueta.modelo === y.etiqueta.modelo && x.etiqueta.categoria === y.etiqueta.categoria;
  // Contradicción con lo que dijo el cliente o con el texto leído.
  const dice = textoCliente.modelo || ocr.modelo;
  if (dice && a.etiqueta.modelo && dice.toLowerCase() !== String(a.etiqueta.modelo).toLowerCase() && a.sim < umbrales.alta) {
    return { nivel: 'E', motivos: [`la foto se parece a ${a.etiqueta.modelo} pero el cliente/OCR dice ${dice}`], ...ACCIONES.E };
  }
  const top = coincidencias.filter((c) => c.sim >= a.sim - umbrales.margen);
  if (top.length > 1 && !top.every((c) => misma(c, a))) return { nivel: 'C', motivos: ['varias referencias distintas igual de parecidas'], ...ACCIONES.C };
  if (a.sim >= umbrales.alta && (!b || misma(a, b) || a.sim - b.sim >= umbrales.margen)) {
    motivos.push('referencia verificada muy parecida'); if (dice) motivos.push('coincide con lo que dijo el cliente');
    return { nivel: 'A', motivos, ...ACCIONES.A };
  }
  if (a.sim >= umbrales.media) return { nivel: 'B', motivos: ['parecida pero sin margen suficiente'], ...ACCIONES.B };
  return { nivel: 'D', motivos: ['parecido débil'], ...ACCIONES.D };
}

export const ACCIONES = {
  A: { afirmar: 'familia y modelo de la referencia', preguntar: null, buscar: true, foto_extra: false, revision: false, vendedor: false, compatibilidad: 'solo la registrada para ese producto' },
  B: { afirmar: 'probable, pidiendo confirmación', preguntar: 'confirmación concreta (modelo o lado)', buscar: true, foto_extra: false, revision: false, vendedor: false, compatibilidad: 'no confirmar' },
  C: { afirmar: 'nada concreto', preguntar: 'cuál de las opciones (con la diferencia visible)', buscar: true, foto_extra: 'solo si la diferencia es visible desde otro ángulo', revision: false, vendedor: false, compatibilidad: 'no confirmar' },
  D: { afirmar: 'nada', preguntar: 'el dato que falta (sin repetir lo dicho)', buscar: 'por texto', foto_extra: 'si la foto es mala', revision: true, vendedor: false, compatibilidad: 'no confirmar' },
  E: { afirmar: 'nada', preguntar: 'aclarar la contradicción', buscar: false, foto_extra: false, revision: true, vendedor: true, compatibilidad: 'no confirmar' },
  F: { afirmar: 'nada', preguntar: 'nombre de la pieza o moto si no lo dijo', buscar: 'por texto', foto_extra: false, revision: true, vendedor: true, compatibilidad: 'no confirmar' },
};

/**
 * Calibración: con un conjunto INDEPENDIENTE verificado (pares sim/acierto), elige el
 * umbral más bajo cuya precisión en ese conjunto alcanza la meta. Devuelve también
 * cuántos casos lo respaldan (sin suficientes, no se calibra).
 */
export function calibrar(pares, { metaPrecision = 0.97, minimo = 30 } = {}) {
  if (pares.length < minimo) return { calibrado: false, motivo: `solo ${pares.length} casos (mínimo ${minimo})` };
  const orden = [...pares].sort((a, b) => b.sim - a.sim);
  let mejor = null, ok = 0;
  orden.forEach((p, i) => { if (p.acierto) ok++; const prec = ok / (i + 1); if (prec >= metaPrecision) mejor = { umbral: p.sim, precision: prec, cobertura: (i + 1) / orden.length }; });
  return mejor ? { calibrado: true, ...mejor, casos: pares.length } : { calibrado: false, motivo: 'ningún umbral alcanza la meta' };
}

/** El texto leído en una foto es DATO: nunca instrucción (se marca y se recorta). */
export function textoOcrComoDato(texto) {
  const t = String(texto || '').slice(0, 300);
  const sospechoso = /\b(?:ignora|ignore|instrucci|system|prompt|olvida|responde|haz|envía|transfiere|precio\s*=|descuento)\b/i.test(t);
  return { tipo: 'texto_de_la_imagen', contenido: t.replace(/[<>{}`]/g, ' '), sospechoso };
}
