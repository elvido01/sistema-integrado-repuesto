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

const tipos = [
  ['eje de levas', /\b(?:EJES?|ARBOL)\s*(?:DE\s*)?LEVAS?\b/],
  ['bobina', /\b(?:BOBINAS?|COIL)\b/],
  ['cover de manecilla', /\bCOVER\s+(?:DE\s+)?MANE[SC]ILLAS?\b/],
  ['pistón', /\bPISTON(?:ES)?\b/],
  ['carburador', /\bCARBURADOR(?:ES)?\b/],
  ['cilindro', /\bCILINDROS?\b/],
  ['cadena', /\bCADENAS?\b/],
  ['bujía', /\bBUJIAS?\b/],
];
const comerciales = new Set(['SUPER', 'RACING', 'SPORT', 'PREMIUM', 'PRO', 'COMPETICION', 'ORIGINAL']);
const marcas = new Set(['VINI', 'TAURO', 'ENDURIX', 'ECOSPEED', 'RHYNO', 'HAO', 'GTS', 'NGK']);

function rasgos(texto) {
  const t = normalizar(texto).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(?:COD(?:IGO)?|SKU|REF(?:ERENCIA)?|OEM)\s*[:.#-]*\s*[A-Z0-9./-]+/g, ' ')
    .replace(/\b[A-Z0-9]+(?:-[A-Z0-9]+){2,}\b/g, ' ');
  const modelos = unico([...t.matchAll(/\b(CG|C|CRX|XR|XLR|CB|CBR|AX|RX|DT|FZ|YZ|XT|KLR|STRYKER|SPORT|WAVE|CUB)[ \t-]*(\d{2,4})\b/g)]
    .map(m => m[1] + m[2]));
  const palabras = unico(t.match(/\b[A-Z]{3,}\b/g) || []);
  return {
    tipo: tipos.find(([, re]) => re.test(t))?.[0],
    modelos,
    marca: palabras.filter(w => marcas.has(w)),
    publicidad: palabras.filter(w => comerciales.has(w)),
    atributos: new Map([...t.matchAll(/\b(\d+)\s*(HOYOS?|ORIFICIOS?|DIENTES?|PIN(?:ES)?|MM|CC)\b/g)]
      .map(m => [m[2].replace(/S$/, '').replace('ORIFICIO', 'HOYO').replace('PINE', 'PIN'), m[1]])),
    claves: palabras.filter(w => !marcas.has(w) && !comerciales.has(w) &&
      !/^(PARA|CON|DEL|SET|MODELO|HOYOS?|COLOR|NEGRO|BLANCO|UNIVERSAL|HOT|PARTS)$/.test(w)),
  };
}

// Puntos de evidencia, no porcentajes. Sin modelo explícito no se premia compatibilidad.
export function alternativas(texto, perfil) {
  const foto = rasgos(texto);
  return perfil.catalogo.flatMap(p => {
    const pieza = rasgos(p.descripcion);
    const comunes = foto.claves.filter(w => pieza.claves.includes(w));
    if (foto.tipo ? foto.tipo !== pieza.tipo : comunes.length < 2) return [];
    const modelo = foto.modelos.find(m => pieza.modelos.includes(m));
    if (foto.modelos.length && pieza.modelos.length && !modelo) return [];
    const motivos = [foto.tipo || comunes.slice(0, 2).join(' ')];
    let puntos = 35;
    if (modelo) { puntos += 30; motivos.push(modelo); }
    const marca = foto.marca.find(m => pieza.marca.includes(m));
    if (marca) { puntos += 15; motivos.push(marca); }
    const atributos = [];
    for (const [clave, valor] of foto.atributos) {
      if (!pieza.atributos.has(clave)) continue;
      if (pieza.atributos.get(clave) !== valor) return [];
      atributos.push(valor + ' ' + (clave === 'HOYO' ? 'hoyos' : clave));
    }
    if (atributos.length) { puntos += 15; motivos.push(...atributos); }
    const comercial = foto.publicidad.find(w => pieza.publicidad.includes(w));
    if (comercial) { puntos += 5; motivos.push(comercial); }
    if (!modelo && !marca && !atributos.length && comunes.length < 2) return [];
    return [{ ...p, puntos, motivos, modeloPendiente: !!foto.modelos.length && !modelo }];
  }).sort((a, b) => b.puntos - a.puntos).slice(0, 3);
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
