// Luna 3.2 — qué pieza nombra un texto, con el MISMO lector del motor (diccionario + pedido). Puro.
import { normalizar, conceptoPorClave } from '../luna29/diccionario.mjs';
import { descomponerPedido } from '../luna29/pedido.mjs';
import { plano } from '../luna29/texto.mjs';

/** → { k, nombre, exigir } o null. «exigir» = calificador de familia que dijo («centro» del cloche, «disco» del clutch). */
export function conceptoDeTexto(t) {
  const it = descomponerPedido(normalizar(String(t || ''), []).texto, {}).items?.[0];
  if (!it?.k) return null;
  const c = conceptoPorClave(it.k);
  const frase = ' ' + plano(it.frase || it.texto || '') + ' ';
  const exigir = c?.familia ? [...new Set([...(c.nucleo || []), ...(c.buscar || [])].filter((b) => b.includes(' ')).map((b) => b.split(' ')[0]))].filter((w) => frase.includes(' ' + w + ' ')) : [];
  return { k: it.k, nombre: c?.nombre || it.nombre || it.k, exigir };
}
