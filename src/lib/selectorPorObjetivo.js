// =====================================================================
// Equipo IA · selector por objetivo (PRUEBA, 05/12/2026)
// ---------------------------------------------------------------------
// Compara, cupo por cupo, la pieza que escoge HOY la publicación diaria con la que
// escogería un selector que parte del objetivo del cupo (venta / educativo /
// interacción) y recuerda las propuestas descartadas. Solo lee: no encarga arte,
// no escribe en la base, no manda mensajes ni publica. El selector de producción
// (_equipo_auto_del_dia) sigue mandando.
//
// Datos: los de equipo_selector_datos() (sql/equipo_selector_por_objetivo.sql).
// Los candidatos ya vienen filtrados por producción: empresa activa, existencia ≥ 1,
// foto, precio > 0, 60 días desde que se mandó a publicar, "No promocionar", encargo
// de 14 días y lo ya elegido hoy. Este módulo nunca agrega una pieza que no esté en
// esa lista: por eso las reglas de 60 días (nuevas) y 45 (reutilización) siguen igual.
// =====================================================================

export const PAUSA_DESCARTE_DIAS = 7; // valor de prueba

const DIA = 24 * 60 * 60 * 1000;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const pesos = (n) => `RD$${Math.round(num(n)).toLocaleString('en-US')}`;

const NOMBRE_OBJETIVO = { venta: 'Venta', educativo: 'Educativo', interaccion: 'Conversación' };
export const nombreObjetivo = (o) => NOMBRE_OBJETIVO[o] || o || 'Sin objetivo';

function enRango(c, rango, precioMinimo) {
  const precio = num(c.precio);
  const desde = Math.max(num(precioMinimo), num(rango.desde));
  return precio >= desde && (rango.hasta == null || precio <= num(rango.hasta));
}

/**
 * La selección de HOY, tal cual la hace _equipo_auto_del_dia: por cada rango, la
 * primera candidata (en el orden de _equipo_candidatos_de) que cabe en el rango y no
 * se eligió ya. Sin candidata, producción prueba la reutilización (_equipo_reusable):
 * aquí solo se dice, ese camino no cambia.
 */
export function seleccionActual({ rangos = [], precioMinimo = 0, candidatos = [], usadosHoy = [] }) {
  const usados = new Set(usadosHoy.map(String));
  return rangos.map((rango) => {
    const pick = candidatos.find((c) => enRango(c, rango, precioMinimo) && !usados.has(String(c.id)));
    if (pick) usados.add(String(pick.id));
    return { rango: rango.nombre, pieza: pick || null, camino: pick ? 'nueva' : 'reutilizacion' };
  });
}

/**
 * Qué cuenta de la memoria para una pieza hoy.
 *  - comercial → pausa de PAUSA_DESCARTE_DIAS (descarte comercial verificado).
 *  - rechazo_borrador → el dueño rechazó el borrador sin decir si era la pieza o el arte:
 *    NO se da por descarte comercial. Solo pausa si opciones.pausarRechazoBorrador = true
 *    (lo decide el dueño); por defecto queda como nota visible.
 *  - tecnico → NO es descarte. Si fue hoy, se reintenta ese mismo trabajo, no otro encargo.
 *  - sin_determinar → se muestra, no excluye.
 * Solo eventos de esta empresa y anteriores a `ahora` (sin mirar el futuro).
 */
export function memoriaDe(productoId, memoria, { tenantId, ahora, pausaDias = PAUSA_DESCARTE_DIAS, pausarRechazoBorrador = false, hoy } = {}) {
  const t = new Date(ahora).getTime();
  const eventos = (memoria || []).filter((m) => String(m.producto_id) === String(productoId)
    && (!tenantId || String(m.tenant_id) === String(tenantId))
    && new Date(m.cuando).getTime() <= t);
  const pausa = eventos.find((m) => (m.tipo === 'comercial' || (m.tipo === 'rechazo_borrador' && pausarRechazoBorrador))
    && t - new Date(m.cuando).getTime() < pausaDias * DIA);
  const tecnicoHoy = eventos.find((m) => m.tipo === 'tecnico' && hoy && String(m.fecha) === String(hoy));
  const notas = eventos.filter((m) => m.tipo === 'sin_determinar' || m.tipo === 'tecnico' || (m.tipo === 'rechazo_borrador' && !pausarRechazoBorrador));
  if (pausa) {
    const vuelve = new Date(new Date(pausa.cuando).getTime() + pausaDias * DIA);
    // La fecha que cuenta es la de la decisión (un borrador del 27/11 se rechazó el 03/12).
    const el = new Date(pausa.cuando).toISOString().slice(0, 10);
    return { excluida: true, motivo: `${pausa.motivo || 'Descartada'} el ${el} (propuesta del ${String(pausa.fecha)}). Pausa hasta el ${vuelve.toISOString().slice(0, 10)}.`, evento: pausa, notas };
  }
  return { excluida: false, tecnicoHoy: tecnicoHoy || null, notas };
}

/**
 * Evidencia verificable de una pieza para un objetivo. Una foto recién puesta AYUDA un
 * poco en venta, nunca basta sola. Sin evidencia → null (no se inventa interés).
 */
export function evidencia(c, objetivo, s = {}) {
  const vendidos = num(c.vendidos_30d);
  const pedidos = num(s.pedidos_30d);
  const sugerencias = num(s.sugerencias_30d);
  const modelos = num(s.modelos);
  const ganancia = num(c.costo) > 0 ? num(c.precio) - num(c.costo) : 0;
  const fotoNueva = c.cajon === 'foto_nueva';
  if (objetivo === 'venta') {
    const demanda = vendidos + pedidos;
    if (num(c.existencia) < 1 || ganancia <= 0 || demanda <= 0) return null;
    const puntos = ganancia * Math.min(demanda, 10) * (fotoNueva ? 1.05 : 1);
    const lista = [
      vendidos > 0 ? `${vendidos} vendidos en 30 días` : null,
      pedidos > 0 ? `${pedidos} cliente(s) la encargaron en 30 días` : null,
      `te deja ${pesos(ganancia)} por unidad`,
      `${num(c.existencia)} en el estante`,
      fotoNueva ? 'foto recién puesta (ayuda, no decide)' : null,
    ].filter(Boolean);
    return { puntos, disparador: vendidos > 0 ? 'ventas' : 'pedidos', lista };
  }
  // `sugerencias` = conversaciones donde el código APARECIÓ entre las sugerencias del
  // agente (puede ser una alternativa que nadie pidió). Es indirecto: suma como dato
  // complementario, nunca hace elegible una pieza por sí solo.
  const sugerida = sugerencias >= 1
    ? `apareció entre las sugerencias del agente en ${sugerencias} conversación(es) (dato complementario)` : null;
  if (objetivo === 'educativo') {
    // Una duda de compatibilidad que el catálogo contesta: "¿a cuál moto le sirve?".
    if (modelos < 2) return null;
    return {
      puntos: Math.min(modelos, 10) + Math.min(sugerencias, 5),
      disparador: 'compatibilidad',
      lista: [`sirve a ${modelos} modelos: se puede enseñar a escoger la correcta`, sugerida].filter(Boolean),
    };
  }
  if (objetivo === 'interaccion') {
    // "¿Qué moto tienes? Te digo si te sirve": se contesta en una palabra si sirve a muchas.
    if (modelos < 3) return null;
    return {
      puntos: Math.min(modelos, 15) + Math.min(sugerencias, 5),
      disparador: 'compatibilidad',
      lista: [`sirve a ${modelos} modelos: "¿qué moto tienes?" se contesta fácil`, sugerida].filter(Boolean),
    };
  }
  return null;
}

/**
 * La propuesta por objetivo. Por cupo: objetivo primero, luego exclusiones (memoria,
 * existencia, foto), luego evidencia; si tres cupos saldrían por el mismo disparador,
 * el repetido vale la mitad. Sin evidencia el cupo queda vacío y se dice por qué.
 */
export function proponerCupos({ rangos = [], precioMinimo = 0, candidatos = [], memoria = [], senales = {}, usadosHoy = [],
  noPromocionar = [], excluidasProduccion = [], tenantId, ahora = new Date().toISOString(), hoy, opciones = {} }) {
  const usados = new Set(usadosHoy.map(String));
  const bloqueadas = new Set(noPromocionar.map(String));
  const disparadores = [];
  return rangos.map((rango) => {
    const objetivo = rango.objetivo || 'venta';
    // Lo que producción ya sacó de la lista antes de escoger (60 días, encargo de 14,
    // No promocionar, ya elegida hoy): no se puede proponer, pero se dice por qué no está.
    const excluidas = excluidasProduccion.filter((x) => enRango(x, rango, precioMinimo))
      .map((x) => ({ id: x.id, codigo: x.codigo, descripcion: x.descripcion, motivo: `Producción: ${x.motivo}` }));
    const sinEvidencia = [];
    const puntuadas = [];
    for (const c of candidatos) {
      if (!enRango(c, rango, precioMinimo) || usados.has(String(c.id))) continue;
      const etiqueta = { id: c.id, codigo: c.codigo, descripcion: c.descripcion };
      if (bloqueadas.has(String(c.id))) { excluidas.push({ ...etiqueta, motivo: 'No promocionar (permanente)' }); continue; }
      if (num(c.existencia) < 1) { excluidas.push({ ...etiqueta, motivo: 'Sin existencia' }); continue; }
      if (!c.imagen_url && c.tiene_imagen !== true) { excluidas.push({ ...etiqueta, motivo: 'Sin foto' }); continue; }
      const mem = memoriaDe(c.id, memoria, { tenantId, ahora, hoy, ...opciones });
      if (mem.excluida) { excluidas.push({ ...etiqueta, motivo: mem.motivo }); continue; }
      const ev = evidencia(c, objetivo, senales[c.id] || {});
      if (!ev) { sinEvidencia.push(etiqueta); continue; }
      const repetido = disparadores.includes(ev.disparador);
      puntuadas.push({ c, ev, mem, puntos: ev.puntos * (repetido ? 0.5 : 1) });
    }
    puntuadas.sort((a, b) => b.puntos - a.puntos);
    const mejor = puntuadas[0];
    if (!mejor) {
      return {
        rango: rango.nombre, objetivo, pieza: null, excluidas, sinEvidencia: sinEvidencia.length,
        motivoVacio: sinEvidencia.length
          ? `Ninguna pieza del rango tiene evidencia para ${nombreObjetivo(objetivo).toLowerCase()} (${sinEvidencia.length} sin datos que la respalden).`
          : 'No queda pieza elegible en este rango.',
      };
    }
    usados.add(String(mejor.c.id));
    disparadores.push(mejor.ev.disparador);
    return {
      rango: rango.nombre, objetivo, pieza: mejor.c, evidencia: mejor.ev.lista, disparador: mejor.ev.disparador,
      // Fallo técnico HOY con esta pieza: se reintenta ese trabajo; nunca un segundo encargo.
      accion: mejor.mem.tecnicoHoy
        ? { tipo: mejor.mem.tecnicoHoy.reintentable ? 'reintentar' : 'revisar_trabajo', trabajo_id: mejor.mem.tecnicoHoy.trabajo_id }
        : { tipo: 'encargar' },
      notas: mejor.mem.notas.map((n) => n.motivo),
      excluidas, sinEvidencia: sinEvidencia.length,
    };
  });
}

/**
 * Cupo por cupo, para la pantalla de prueba. Dos modos:
 *  - 'comparacion' (cupo aún sin elegir): los dos criterios reciben EXACTAMENTE la misma
 *    lista y las mismas señales; `cambia` dice si escogen distinto.
 *  - 'posterior' (producción ya eligió hoy): la elegida ya salió de la lista, así que
 *    lo que queda son «alternativas restantes». No se compara ni se infiere cambio
 *    (`cambia` = null). Para comparar ese cupo haría falta guardar la lista ANTES de
 *    elegir, y eso es escribir: queda fuera de esta prueba de solo lectura.
 * Si la elegida real falló hoy al preparar el arte, se avisa en su columna (solo informa).
 */
export function compararSelectores(datos, opciones = {}) {
  const rangos = datos.rangos || [];
  const comun = {
    precioMinimo: datos.precio_minimo, candidatos: datos.candidatos || [], memoria: datos.memoria || [],
    senales: datos.senales || {}, noPromocionar: datos.no_promocionar || [], excluidasProduccion: datos.excluidas_produccion || [],
    tenantId: datos.tenant_id, ahora: datos.ahora, hoy: datos.fecha, opciones,
  };
  // Todo cupo que Hermes ya decidió hoy es «posterior», aunque no haya escogido pieza
  // (fila sin producto = «sin candidata en este rango»): compararlo sería inventar.
  const reales = new Map((datos.elegidas_hoy || []).filter((e) => e.rango).map((e) => [e.rango, e]));
  const usadosReales = [...reales.values()].map((e) => e.producto_id).filter(Boolean);
  const abiertos = rangos.filter((r) => !reales.has(r.nombre));
  const cerrados = rangos.filter((r) => reales.has(r.nombre));

  // Misma lista para los dos criterios.
  const actual = seleccionActual({ rangos: abiertos, precioMinimo: comun.precioMinimo, candidatos: comun.candidatos, usadosHoy: usadosReales });
  const propuestas = proponerCupos({ ...comun, rangos: abiertos, usadosHoy: usadosReales });
  const alternativas = proponerCupos({ ...comun, rangos: cerrados, usadosHoy: usadosReales });

  const avisoDe = (e) => {
    const t = memoriaDe(e.producto_id, comun.memoria, { tenantId: comun.tenantId, ahora: comun.ahora, hoy: comun.hoy }).tecnicoHoy;
    return t ? { trabajo_id: t.trabajo_id, reintentable: !!t.reintentable, motivo: t.motivo } : null;
  };

  return rangos.map((rango) => {
    const e = reales.get(rango.nombre);
    if (e) {
      const p = alternativas.find((x) => x.rango === rango.nombre);
      return {
        modo: 'posterior', rango: rango.nombre, objetivo: p.objetivo,
        actual: e.producto_id
          ? { codigo: e.codigo, descripcion: e.descripcion, real: true, id: e.producto_id, aviso: avisoDe(e),
              razon: e.reuso ? `${e.nota || ''} (reutilizó una publicación anterior)`.trim() : e.nota }
          : { codigo: null, descripcion: null, real: true, id: null, aviso: null,
              razon: `Hermes no eligió pieza hoy: ${e.nota || 'sin candidata en este rango'}.` },
        propuesta: null,
        // Sin acción: es lo que queda, no algo que se vaya a encargar.
        alternativa: p.pieza ? { codigo: p.pieza.codigo, descripcion: p.pieza.descripcion, evidencia: p.evidencia, notas: p.notas } : null,
        motivoVacio: p.motivoVacio || null,
        excluidas: p.excluidas,
        sinPieza: false,
        cambia: null,
      };
    }
    const p = propuestas.find((x) => x.rango === rango.nombre);
    const a = actual.find((x) => x.rango === rango.nombre);
    const act = a?.pieza ? { codigo: a.pieza.codigo, descripcion: a.pieza.descripcion, razon: a.pieza.razon, id: a.pieza.id }
      : { codigo: null, descripcion: null, razon: 'Sin pieza nueva en este rango (la reutilización de publicaciones anteriores queda fuera de esta comparación).', id: null };
    // Ninguno de los dos encuentra pieza nueva: no hay nada que comparar (no es «coinciden»).
    const sinPieza = !act.id && !p.pieza;
    return {
      modo: 'comparacion', rango: rango.nombre, objetivo: p.objetivo,
      actual: act,
      propuesta: p.pieza ? { codigo: p.pieza.codigo, descripcion: p.pieza.descripcion, evidencia: p.evidencia, accion: p.accion, notas: p.notas } : null,
      alternativa: null,
      motivoVacio: p.motivoVacio || null,
      excluidas: p.excluidas,
      sinPieza,
      cambia: sinPieza ? null : (act.id || null) !== (p.pieza?.id || null),
    };
  });
}

// ---------------------------------------------------------------------
// Estado de la pantalla (puro, para useReducer). Cada pedido lleva un número: una
// respuesta vieja no pisa una nueva, y al pedir otra vez se BORRA el resultado
// anterior (si la nueva consulta falla, no queda visible como si fuera actual).
// ---------------------------------------------------------------------
export const ESTADO_INICIAL = { estado: 'cerrado', pedido: 0, filas: null, mensaje: '' };

function mensajeDeError(e) {
  const m = String(e?.message || e || 'Error desconocido');
  if (/equipo_selector_datos/.test(m) && /not find|does not exist|no existe/i.test(m)) {
    return 'La comparación todavía no está instalada en la base (falta sql/equipo_selector_por_objetivo.sql).';
  }
  if (/módulo es del dueño/i.test(m)) return 'Esta vista es solo del dueño.';
  return `No se pudo cargar la comparación: ${m}`;
}

export function reducirComparador(s, ev) {
  switch (ev.tipo) {
    case 'pedir':
      return { estado: 'cargando', pedido: s.pedido + 1, filas: null, mensaje: '' };
    case 'cerrar':
      return { ...ESTADO_INICIAL, pedido: s.pedido };
    case 'respuesta': {
      if (ev.pedido !== s.pedido || s.estado !== 'cargando') return s; // vieja o ya cerrada
      if (ev.error) return { ...s, estado: 'error', filas: null, mensaje: mensajeDeError(ev.error) };
      const d = ev.data;
      if (!d?.ok) return { ...s, estado: 'sin_datos', filas: null, mensaje: d?.motivo || 'Sin datos para comparar.' };
      if (!Array.isArray(d.rangos) || d.rangos.length === 0) {
        return { ...s, estado: 'sin_datos', filas: null, mensaje: 'La publicación diaria no tiene cupos configurados.' };
      }
      try {
        return { ...s, estado: 'listo', filas: compararSelectores(d), mensaje: '' };
      } catch (e) {
        return { ...s, estado: 'error', filas: null, mensaje: mensajeDeError(e) };
      }
    }
    default:
      return s;
  }
}
