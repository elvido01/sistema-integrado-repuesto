const CLAVES = ['foto', 'modelo', 'envio', 'variante', 'cierre', 'alternativa', 'medida'];
export const UMBRAL_HILOS = 5;
export const RELACION = 2;

const ETIQUETAS = {
  foto: 'foto del producto',
  modelo: 'modelo exacto',
  envio: 'datos de envío',
  variante: 'variante (color o lado)',
  cierre: 'confirmación de cierre',
  alternativa: 'alternativa disponible',
  medida: 'medida'
};

const SEGURIDAD = ' Mantén las comprobaciones de seguridad, precio, existencia y compatibilidad.';

const plantillaAgregar = (c) =>
  'Cuando corresponda y falte el dato, pregunta por ' + ETIQUETAS[c] + ' antes de continuar.' + SEGURIDAD;
const plantillaReducir = (c) =>
  'Evita insistir. Procura no repetir la pregunta por ' + ETIQUETAS[c] + ' si el cliente ya la respondió en el hilo.' + SEGURIDAD;

const esConteo = (n) => Number.isInteger(n) && n >= 0;

export function propuestasHermes(filas) {
  if (!Array.isArray(filas)) return [];
  const acc = new Map();
  for (const f of filas) {
    if (!f || typeof f !== 'object') continue;
    const { clave, a_favor, en_contra } = f;
    if (!CLAVES.includes(clave) || !esConteo(a_favor) || !esConteo(en_contra)) continue;
    const p = acc.get(clave) || { a: 0, e: 0 };
    acc.set(clave, { a: p.a + a_favor, e: p.e + en_contra });
  }
  return CLAVES.filter((c) => acc.has(c)).map((clave) => {
    const { a, e } = acc.get(clave);
    const total = a + e;
    let estado = 'insuficiente';
    let texto = null;
    if (total >= UMBRAL_HILOS) {
      if (a > e && a >= RELACION * e) {
        estado = 'agregar';
        texto = plantillaAgregar(clave);
      } else if (e > a && e >= RELACION * a) {
        estado = 'reducir';
        texto = plantillaReducir(clave);
      } else {
        estado = 'revision';
      }
    }
    return { clave, a_favor: a, en_contra: e, total, estado, texto };
  });
}
