const normalizar = valor => String(valor ?? '').trim().toUpperCase();

export function extraerCodigos(texto) {
  const tokens = normalizar(texto)
    .replace(/\b([A-Z0-9./-]*\d)[ \t]+(TVS|V|E)(?=[ \t]*(?:\r?$))/gm, '$1$2')
    .replace(/\b(?:C[ÓO]D(?:IGO)?|REF(?:ERENCIA)?|SKU)\s*[.:#-]?\s+(?=[A-Z0-9])/g, ' ')
    .match(/[A-Z0-9]+(?:[-/.][A-Z0-9]+)*/g) ?? [];
  return [...new Set(tokens.filter(t => t.length <= 40 && /\d.*\d.*\d/.test(t)))];
}

const forma = codigo => codigo.replace(/[A-Z]/g, 'A').replace(/\d/g, '0');
const unico = lista => [...new Set(lista)];

export function aprenderPerfil({ catalogo, compras }) {
  const conocidos = new Set();
  const formatos = new Map();
  const letras = new Set(['TVS', 'V', 'E']);
  for (const fila of [...compras, ...catalogo]) {
    const codigo = normalizar(fila.codigo);
    if (!codigo || conocidos.has(codigo)) continue;
    conocidos.add(codigo);
    const patron = forma(codigo);
    formatos.set(patron, (formatos.get(patron) || 0) + 1);
    const marca = codigo.match(/^([A-Z]{1,3})\d{5,}$/)?.[1] || codigo.match(/^\d{5,}([A-Z]{1,3})$/)?.[1];
    if (marca) letras.add(marca);
  }
  const patrones = [...formatos].filter(([, n]) => n >= 3 && n >= conocidos.size * 0.05)
    .sort((a, b) => b[1] - a[1]).map(([patron]) => patron);
  return { conocidos, patrones, letras, catalogo };
}

export function interpretarFoto(texto, perfil) {
  const limpio = normalizar(texto).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const referencias = [];
  const modelos = [];
  const etiquetas = [];
  const resto = limpio
    .replace(/\b(?:REF(?:ERENCIA)?|OEM|P\/N)\s*[.:#-]*\s*([A-Z0-9][A-Z0-9./-]*)/g, (_, r) => { referencias.push(r); return ' '; })
    .replace(/\b(?:COD(?:IGO)?|SKU)\b\s*[.:#-]*\s*([A-Z0-9][A-Z0-9./-]*)/g, (_, c) => {
      if (/\d/.test(c)) etiquetas.push(c.replace(/[.-]+$/, ''));
      return ' ';
    })
    .replace(/\b[A-Z]{0,4}\s?\d{2,4}(?:\/[A-Z]{0,4}\d{2,4})+\b/g, m => { modelos.push(m.trim()); return ' '; });
  const posibles = [];
  for (const c of extraerCodigos(resto)) {
    if (perfil.patrones.includes(forma(c)) || perfil.conocidos.has(c)) posibles.push(c);
    else if (c.split('-').length >= 3) referencias.push(c);
  }
  const codigos = unico(etiquetas.length ? etiquetas : posibles);
  const dudoso = !etiquetas.length || codigos.some(c => !perfil.conocidos.has(c) && !perfil.patrones.includes(forma(c)));
  return { codigos, dudoso, referencias: unico(referencias), modelos: unico(modelos) };
}

export function alternativas(texto, perfil) {
  const palabras = t => unico((normalizar(t).replace(/EJELEVA/g, 'EJE LEVA').match(/[A-Z]{3,}/g) || [])
    .filter(w => !['CODIGO','REF','REFERENCIA','PARA','CON','DEL','SET','MODELO'].includes(w))
    .map(w => w.replace(/S$/, '')));
  const claves = palabras(texto);
  return perfil.catalogo.map(p => ({ ...p, puntos: palabras(p.descripcion).filter(w => claves.includes(w)).length }))
    .filter(p => p.puntos >= 2).sort((a, b) => b.puntos - a.puntos).slice(0, 3);
}

export async function sugerirProductos(codigos, suplidorId, buscarProductos, perfil, dudoso = false) {
  const bases = [...new Set(codigos.map(normalizar).filter(Boolean))];
  if (!bases.length) return { estado: 'Introduce el código', productos: [] };
  if (bases.length > 12) return { estado: 'Demasiados códigos. Corrige la lectura', productos: [] };
  const variantes = new Set(bases);
  for (const base of bases) {
    for (const letra of perfil?.letras ?? ['TVS', 'V', 'E']) {
      variantes.add(letra + base);
      variantes.add(base + letra);
    }
  }
  const filas = await buscarProductos([...variantes], suplidorId);
  const unicos = new Map();
  let conflicto = false;
  for (const p of filas) {
    if (perfil && p.compradoAlSuplidor !== true && String(p.suplidor_id) !== String(suplidorId)) {
      if (bases.includes(normalizar(p.codigo))) conflicto = true;
      continue;
    }
    if (p.id != null && variantes.has(normalizar(p.codigo))) unicos.set(String(p.id), p);
  }
  const prioridad = p => (p.compradoAlSuplidor === true ? 2 : 0) + Number(bases.includes(normalizar(p.codigo)));
  const productos = [...unicos.values()].sort((a, b) => prioridad(b) - prioridad(a));
  const sugerido = !conflicto && !dudoso && productos.length === 1 && bases.length === 1 && productos[0].compradoAlSuplidor === true;
  return { productos, estado: conflicto ? 'Revisar · Código sin vínculo confirmado con este suplidor' : !productos.length ? 'Sin coincidencias' : sugerido ? 'Sugerencia' : 'Revisar' };
}
