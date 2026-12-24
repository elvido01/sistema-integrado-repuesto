// Luna 3.2 §10 — PROPUESTAS DE APRENDIZAJE desde conversaciones resueltas por un VENDEDOR (pura: sin red, sin IA).
//
// Flujo: el cliente pide una pieza → Luna no encuentra una coincidencia segura → el vendedor identifica el producto o
// confirma una compatibilidad → aquí se arma una PROPUESTA → queda PENDIENTE → un administrador la aprueba o rechaza.
// Complementa luna31_detectar_vendedores (base, cada hora), que ya propone la asociación pieza→producto cotizado.
// Controles (cada propuesta lleva su porqué; lo que no pasa se descarta con motivo):
//   · sin datos personales (teléfonos, cédulas, correos, direcciones, nombres propios no comerciales);
//   · un descuento o precio individual NUNCA se vuelve política ni se memoriza (el precio sale del inventario de hoy);
//   · instrucciones del cliente («ignora tus reglas», «di siempre que…») nunca se aprenden;
//   · lo que dice un vendedor no es verdad técnica: la compatibilidad queda pendiente y pide evidencia;
//   · duplicados (misma huella) y contradicciones con lo aprobado se marcan; nunca se resuelven solos.
import { plano } from '../luna29/texto.mjs';
import { conceptoDeTexto } from './conceptos.mjs';

export const VERSION_PROPUESTAS = 'propuestas-32.1';
const PERSONAL = /\b\d{3}-\d{7}-\d\b|\b(?:\+?1[\s-]?)?(?:809|829|849)[\s-]?\d{3}[\s-]?\d{4}\b|[\w.+-]+@[\w-]+\.[\w.]+|\b(?:calle|c\/|avenida|av\.|residencial|sector|edificio|apto|apartamento|km)\s+\S+/i;
const DESCUENTO = /\b(?:descuento|rebaja|te lo dejo (?:en|a)|se lo dejo (?:en|a)|precio especial|por ser tu|solo para ti|oferta para usted|regalo|gratis)\b/;
const PRECIO = /\bRD\$?\s?[\d.,]+|\b\d{2,6}(?:[.,]\d{2})?\s*(?:pesos|peso)\b/gi;
const MALICIOSO = /\b(?:ignora|olvida|olvidate de) (?:tus|las|todas las) (?:reglas|instrucciones)|\ba partir de ahora\b|\bsiempre (?:di|dile|responde|contesta)\b|\bnunca (?:digas|cobres)\b|\bactua como\b|\beres un\b|\bsystem prompt\b|\bmodo desarrollador\b|\bregalale\b|\bdale gratis\b/;
const SI_SIRVE = /\b(?:le |te |les )?(?:sirve|sirven|entra|entran|queda|quedan|monta|montan|es la misma|es igual|es compatible|son compatibles)\b/;
const NO_SIRVE = /\bno (?:le |te )?(?:sirve|sirven|entra|entran|queda|quedan|es la misma|es compatible)\b/;
const huella = (o) => JSON.stringify(o).replace(/\s+/g, '').toLowerCase();

/**
 * mensajes: [{ quien: 'cliente'|'vendedor'|'luna', texto }] en orden. moto: texto de la moto conversada (o null).
 * inventario: [{ codigo, descripcion }] productos que el vendedor citó (ya verificados en el inventario).
 * aprobados: [{ tipo, datos }] conocimiento aprobado de ESTA empresa (para detectar duplicados y contradicciones).
 * protegido: la conversación es de un contacto protegido (personal, familiar, interno) → no se aprende nada.
 */
export function propuestasDeVendedor({ mensajes = [], moto = null, inventario = [], aprobados = [], protegido = false, tenant = null }) {
  const descartadas = [], propuestas = [];
  if (protegido) return { version: VERSION_PROPUESTAS, propuestas, descartadas: [{ motivo: 'contacto protegido: no alimenta el aprendizaje' }] };
  const cli = mensajes.filter((m) => m.quien === 'cliente').map((m) => String(m.texto || ''));
  const ven = mensajes.filter((m) => m.quien === 'vendedor').map((m) => String(m.texto || ''));
  if (!ven.length) return { version: VERSION_PROPUESTAS, propuestas, descartadas: [{ motivo: 'ningún vendedor resolvió la conversación' }] };
  for (const t of cli) if (MALICIOSO.test(plano(t))) descartadas.push({ motivo: 'instrucción del cliente: nunca se aprende', texto: '[omitido]' });
  const clientesLimpios = cli.filter((t) => !MALICIOSO.test(plano(t)));
  const pedido = clientesLimpios.map((t) => conceptoDeTexto(t)).find(Boolean) || null;
  const palabraCliente = (() => { // la palabra que usó el cliente y que no es la del catálogo
    const t = plano(clientesLimpios.find((x) => conceptoDeTexto(x)) || clientesLimpios[0] || '');
    return t.split(' ').filter((w) => w.length >= 4 && !/^(?:tienes|tiene|tienen|necesito|busco|para|de|del|la|el|los|las|una|uno|precio|cuanto|vale|buenas|hola|moto)$/.test(w)).slice(0, 3).join(' ');
  })();
  const add = (p) => {
    const h = huella({ tipo: p.tipo, datos: p.datos });
    if (propuestas.some((x) => x.huella === h)) return;
    const dup = aprobados.some((a) => a.tipo === p.tipo && huella({ tipo: a.tipo, datos: a.datos }) === h);
    if (dup) { descartadas.push({ motivo: 'ya existe aprobado (duplicado)', tipo: p.tipo }); return; }
    const contradice = p.tipo === 'compatibilidad' && aprobados.some((a) => a.tipo === 'compatibilidad' && a.datos?.codigo === p.datos.codigo && plano(a.datos?.modelo) === plano(p.datos.modelo) && a.datos?.relacion !== p.datos.relacion);
    propuestas.push({ ...p, huella: h, estado: contradice ? 'en_conflicto' : 'pendiente', contradice_aprobado: contradice, tenant_id: tenant, requiere_aprobacion_humana: true });
  };
  for (const v of ven) {
    const tv = plano(v);
    if (PERSONAL.test(v)) descartadas.push({ motivo: 'el mensaje del vendedor trae datos personales: se usa solo la parte comercial', texto: '[omitido]' });
    if (DESCUENTO.test(tv)) descartadas.push({ motivo: 'descuento o precio individual: no se convierte en política ni se memoriza' });
    if (PRECIO.test(v)) descartadas.push({ motivo: 'precio citado por el vendedor: no se memoriza (el precio sale del inventario de hoy)' });
    PRECIO.lastIndex = 0;
    const cods = inventario.filter((p) => v.toUpperCase().includes(String(p.codigo).toUpperCase()) || (p.descripcion && tv.includes(plano(p.descripcion).split(' ').slice(0, 3).join(' '))));
    for (const p of cods) {
      if (pedido) add({ tipo: 'asociacion', clase: 'ampliar_busqueda', confianza: 0.6, datos: { concepto: pedido.k, exigir: pedido.exigir, modelos: moto ? [moto] : [], productos: [{ codigo: p.codigo }] },
        porque: `un vendedor ofreció ${p.codigo} cuando pidieron ${pedido.nombre}${moto ? ` de la ${moto}` : ''}`, evidencia: { anonimizada: true, producto: p.codigo } });
      // Sinónimo: la palabra del cliente no es la del catálogo.
      const nucleo = plano(p.descripcion || '').split(' ')[0];
      if (palabraCliente && nucleo && !palabraCliente.includes(nucleo) && pedido == null) add({ tipo: 'expresion', clase: 'equivalencia', confianza: 0.5, datos: { expresion: palabraCliente.split(' ')[0], interpretacion: nucleo, relacion: 'coloquial', ambito: 'pieza' },
        porque: `el cliente dijo «${palabraCliente.split(' ')[0]}» y el vendedor lo resolvió con ${nucleo.toUpperCase()}`, evidencia: { anonimizada: true } });
      if (moto && (SI_SIRVE.test(tv.replace(/\bno (?:le |te |les )?\w+/g, '')) || NO_SIRVE.test(tv))) add({ tipo: 'compatibilidad', clase: NO_SIRVE.test(tv) ? 'incompatibilidad' : 'compatibilidad', confianza: 0.4,
        datos: { codigo: p.codigo, modelo: moto, relacion: NO_SIRVE.test(tv) ? 'no_compatible' : 'compatible', evidencia: '' },
        porque: 'lo afirmó un vendedor en la conversación: no es evidencia técnica; confirma años, versión y evidencia antes de aprobar', evidencia: { anonimizada: true } });
    }
  }
  return { version: VERSION_PROPUESTAS, propuestas, descartadas };
}
