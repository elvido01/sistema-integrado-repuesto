// Luna 2.9.2 — supervisor comercial de la cotización (evidencia por producto).
//
// Revisa el TEXTO final contra la evidencia, no contra lo que «quiso decir» el
// redactor: cada monto escrito tiene que salir de una línea vigente de la
// misma empresa (precio de Ventas consultado hace menos de 10 minutos) o del
// subtotal recalculado aquí. Si una línea falla y se puede separar, se retira
// esa línea y se autoriza el resto (cotización parcial). Si no se puede
// separar, no se autoriza nada.
//
// Mismas reglas que el supervisor anterior (validacionComercial.mjs): sin
// fechas de entrega, sin promesas de suplidor sin respaldo, sin descuentos ni
// reservas, sin decir cuántas unidades quedan.

import { simple, aCentavos, sumarCentavos } from './texto.mjs';
import { VIGENCIA_MS } from './estado.mjs';

const COMPAT_OK = new Set(['verificada', 'por_descripcion', 'grupo_equivalentes', 'sin_moto']);
const PROVISIONAL = new Set(['disponible', 'pendiente_variante', 'existencia_insuficiente']);
const PROHIBIDO = [
  ['descuento no autorizado', /\b(?:te (?:hago|doy|dejo) (?:un )?(?:descuento|rebaja)|con descuento|rebajad[oa]|precio especial para ti)\b/],
  ['reserva inexistente', /\b(?:te (?:lo|la|los|las) (?:separo|aparto|reservo|guardo)|(?<!no )queda(?:n)? (?:apartad|reservad|separad)\w*|ya (?:lo|la) (?:separe|aparte|reserve))\b/],
  ['promesa de entrega', /\b(?:llega\w*|te (?:lo|la) (?:llevo|traigo|mando)|entreg\w*|lo tienes|la tienes)\b.{0,30}\b(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|en \d+ (?:horas?|dias?))\b/],
  ['existencia revelada', /\b(?:me )?quedan? (?:solo )?\d+\b|\bhay \d+ (?:unidades|piezas)\b/],
  ['gestión no registrada', /\b(?:ya (?:lo|la) (?:ped[ií]|encargu[eé])|ya llam[eé] al suplidor|lo estoy pidiendo)\b/],
];

/** Montos escritos en el texto, en centavos. */
export function montosDelTexto(texto) {
  return [...String(texto).matchAll(/RD\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?/g)]
    .map((m) => ({ txt: m[0], centavos: Number(m[1].replace(/,/g, '')) * 100 + (m[2] ? Number(m[2]) : 0), redondeado: !m[2] }));
}

/**
 * supervisar({ cotizacion, texto, menciona, ahora, empresa, moto, renderizar })
 * renderizar(cotizacion) → { texto, menciona } (para re-redactar tras retirar líneas).
 */
export function supervisar({ cotizacion, texto, menciona = [], ahora, empresa, moto, renderizar, permitidos = {} }) {
  const comprobaciones = [];
  const bloqueadas = [];
  const retiradas = [];
  let cot = structuredClone(cotizacion);
  let t = texto, men = menciona;

  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const fallas = new Map(); // item_id → motivo
    for (const l of cot.lineas) {
      if (!l.en_provisional) {
        if (l.importe) fallas.set(l.item_id, 'importe en una línea que no está disponible');
        continue;
      }
      const ev = l.evidencia;
      if (!ev || !Number.isInteger(ev.precio_centavos) || ev.precio_centavos !== l.precio_unitario) fallas.set(l.item_id, 'precio sin evidencia de Ventas');
      else if (empresa && ev.empresa && ev.empresa !== empresa) fallas.set(l.item_id, 'evidencia de otra empresa');
      else if (!(ahora - ev.consultado_en <= VIGENCIA_MS) || ev.consultado_en > ahora) fallas.set(l.item_id, 'precio o existencia vencidos');
      else if (!(ev.existencia > 0)) fallas.set(l.item_id, 'existencia en cero o negativa');
      else if (!COMPAT_OK.has(ev.compatibilidad) || (moto?.modelo && ev.compatibilidad === 'sin_moto')) fallas.set(l.item_id, 'compatibilidad sin verificar');
      else if (!PROVISIONAL.has(l.estado)) fallas.set(l.item_id, 'estado no cotizable');
      else if (l.estado !== 'existencia_insuficiente' && l.importe !== l.precio_unitario * l.cantidad_solicitada) fallas.set(l.item_id, 'importe mal calculado');
    }
    // Subtotal recalculado aquí (independiente de quien armó la cotización).
    const recalculo = sumarCentavos(cot.lineas.filter((l) => l.en_provisional && !fallas.has(l.item_id)).map((l) => l.importe));
    if (!fallas.size && recalculo !== cot.subtotal_provisional) {
      bloqueadas.push({ afirmacion: 'subtotal', motivo: 'el subtotal no cuadra con las líneas' });
      comprobaciones.push({ nombre: 'subtotal', ok: false });
      return { autorizada: false, texto: null, comprobaciones, bloqueadas, retiradas, cotizacion: cot };
    }
    if (!fallas.size) break;
    // Se retiran solo las líneas inseguras y se vuelve a redactar.
    for (const [id, motivo] of fallas) {
      const l = cot.lineas.find((x) => x.item_id === id);
      retiradas.push({ item_id: id, nombre: l?.nombre, motivo });
      bloqueadas.push({ afirmacion: `precio de ${l?.nombre}`, motivo });
      Object.assign(l, { estado: 'requiere_revision', estado_texto: 'Requiere revisión humana', en_provisional: false, en_confirmado: false, importe: 0 });
    }
    cot.subtotal_confirmado = sumarCentavos(cot.lineas.filter((l) => l.en_confirmado).map((l) => l.importe));
    cot.subtotal_provisional = sumarCentavos(cot.lineas.filter((l) => l.en_provisional).map((l) => l.importe));
    if (!renderizar) return { autorizada: false, texto: null, comprobaciones, bloqueadas, retiradas, cotizacion: cot };
    ({ texto: t, menciona: men } = renderizar(cot));
  }
  comprobaciones.push({ nombre: 'evidencia por línea', ok: true, detalle: `${cot.lineas.filter((l) => l.en_provisional).length} línea(s) con precio vigente` });

  // Cada monto escrito ↔ una evidencia o el subtotal.
  const validos = new Map();
  for (const l of cot.lineas) if (l.en_provisional) validos.set(l.precio_unitario, 'precio de ' + l.nombre);
  for (const l of cot.lineas) for (const o of l.opciones || []) {
    if (o.existencia > 0 && Number.isInteger(o.precio?.centavos) && (ahora - (l.evidencia?.consultado_en ?? ahora)) <= VIGENCIA_MS) validos.set(o.precio.centavos, 'opción ' + o.codigo);
  }
  if (cot.lineas.filter((l) => l.en_provisional).length) validos.set(cot.subtotal_provisional, 'subtotal recalculado');
  const autorizadas = [];
  for (const m of montosDelTexto(t)) {
    const ok = [...validos.keys()].find((c) => c === m.centavos || (m.redondeado && Math.round(c / 100) * 100 === m.centavos));
    if (ok === undefined) bloqueadas.push({ afirmacion: m.txt, motivo: 'monto sin evidencia' });
    else autorizadas.push({ afirmacion: m.txt, respaldo: validos.get(ok) });
  }
  comprobaciones.push({ nombre: 'montos con respaldo', ok: !bloqueadas.some((b) => b.motivo === 'monto sin evidencia') });
  if (bloqueadas.some((b) => b.motivo === 'monto sin evidencia')) {
    return { autorizada: false, texto: null, comprobaciones, bloqueadas, retiradas, autorizadas, cotizacion: cot };
  }

  // Frases prohibidas (no se pueden separar: se bloquea el mensaje).
  const s = simple(t);
  for (const [motivo, re] of PROHIBIDO) {
    if (motivo === 'descuento no autorizado' && permitidos.descuento) continue;
    const hit = s.match(re);
    comprobaciones.push({ nombre: motivo, ok: !hit });
    if (hit) bloqueadas.push({ afirmacion: hit[0], motivo });
  }
  if (/\bsuplidor\b/.test(s) && !cot.lineas.some((l) => l.estado === 'disponible_suplidor')) {
    bloqueadas.push({ afirmacion: 'suplidor', motivo: 'disponibilidad de suplidor sin respaldo' });
  }
  const graves = bloqueadas.filter((b) => !retiradas.some((r) => b.afirmacion === `precio de ${r.nombre}`));
  return { autorizada: graves.length === 0, texto: graves.length ? null : t, comprobaciones, bloqueadas, retiradas, autorizadas, cotizacion: cot };
}

export { aCentavos };
