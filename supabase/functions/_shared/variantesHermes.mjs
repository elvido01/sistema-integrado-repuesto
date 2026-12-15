const MAX = 120;
const SIN = {
  embrague: 'cloche',
  clutch: 'cloche',
  guardafango: 'guardalodo',
  mofle: 'silenciador',
  mofles: 'silenciadores',
  cloche: 'embrague',
  clochi: 'embrague',
  guardalodo: 'guardafango',
  guardalodos: 'guardafangos',
  pito: 'bocina',
  pitos: 'bocinas'
};
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function varianteBusqueda(texto) {
  if (typeof texto !== 'string') return null;
  const t = texto.trim().replace(/\s+/g, ' ');
  if (!t || t.length > MAX) return null;
  let cambio = false;
  const out = t.split(' ').map((w) => {
    const m = w.match(/^([^\p{L}\d]*)([\p{L}\d]+)([^\p{L}\d]*)$/u);
    if (!m) return w;
    const r = SIN[norm(m[2])];
    if (typeof r !== 'string') return w;
    cambio = true;
    return m[1] + r + m[3];
  }).join(' ');
  return cambio && out.length <= MAX ? out : null;
}

const OBJ = '(?:pieza|parte|moto|repuesto|modelo)';
const Q = new RegExp(
  '^¿?(?:' +
    'de qu[eé] ' + OBJ + ' se trata' +
    '|qu[eé] ' + OBJ + ' es(?: (?:esta|esa|esto|eso))?' +
    '|qu[eé] ' + OBJ + ' (?:sale|aparece|se ve) en la foto' +
    '|cu[aá]l es (?:la pieza|la parte|la moto|el modelo|el repuesto)(?: de la foto)?' +
  ')\\?$',
  'i'
);

export function preguntaSimple(borrador) {
  if (typeof borrador !== 'string') return false;
  const t = borrador.trim().replace(/\s+/g, ' ');
  if (!t || t.length > 60 || /[\d$]/.test(t)) return false;
  return Q.test(t);
}

// Un reintento solo ante una lista vacía real. La alternativa debe aparecer
// en la descripción, además de pasar el filtro de compatibilidad del CRM.
export async function reintentarVacio(datos, texto, consultar) {
  if (datos?.error || !Array.isArray(datos?.piezas) || datos.piezas.length) return datos;
  const alternativa = varianteBusqueda(texto);
  if (!alternativa) return datos;
  const tokens = s => norm(s).replace(/([a-z])(?=\d)|(\d)(?=[a-z])/g, '$1$2 ').match(/[a-z0-9]+/g) || [];
  const exigidos = tokens(alternativa).filter(t => !/^(de|del|la|el|para|un|una)$/.test(t));
  if (!exigidos.length) return datos;
  try {
    const nuevo = await consultar(alternativa);
    if (nuevo?.error || !Array.isArray(nuevo?.piezas)) return datos;
    const piezas = nuevo.piezas.filter(p => {
      const palabras = tokens(String(p?.descripcion || ''));
      return exigidos.every(t => palabras.includes(t));
    });
    return piezas.length ? { ...nuevo, piezas, encontradas: piezas.length, alternativa } : datos;
  } catch {
    return datos;
  }
}
