// ============================================================
// Reglas del agente que no dependen de la IA (01/12/2026)
// ------------------------------------------------------------
// El modelo las saltaba aunque estuvieran escritas en el prompt: decía cuántas
// quedaban ("365 disponibles"), repetía la misma respuesta y redactó la cartera
// de préstamos a un contacto. Aquí se cumplen a la fuerza.
// ============================================================

// Lo único que el vendedor puede consultar para contestarle a un CLIENTE. El MCP
// tiene también cartera, deudas, ventas y documentos de la empresa: ésos no.
export const HERRAMIENTAS_CLIENTE = new Set(['buscar_piezas', 'piezas_por_moto', 'ver_pieza', 'motos_disponibles']);

// Lo que ve el modelo: si hay o no, nunca cuántas, ni dónde está, ni el costo.
const FUERA = new Set(['existencia', 'ubicacion', 'costo', 'suplidor', 'suplidor_id', 'stock']);
export function vistaParaModelo(v) {
  if (Array.isArray(v)) return v.map(vistaParaModelo);
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'existencia' || k === 'stock') { out.disponible = Number(x) > 0 ? 'HAY' : 'AGOTADA'; continue; }
    if (FUERA.has(k)) continue;
    if (k === 'con_existencia' && typeof x === 'number') { out.con_existencia = x > 0 ? 'HAY' : 'AGOTADAS'; continue; }
    out[k] = vistaParaModelo(x);
  }
  return out;
}

const NUM = '(?:\\d+|un[oa]?|dos|tres|cuatro|cinco)';
// "(365 disponibles)", "12 disponibles", "3 unidades", "en existencia"
const PAREN = new RegExp(`\\s*\\(\\s*(?:solo |quedan? )?${NUM}\\s*(?:unidad(?:es)?)?\\s*(?:disponibles?|en (?:existencia|inventario|stock))?\\s*\\)`, 'gi');
const SUELTA = new RegExp(`\\b${NUM}\\s+(?:unidad(?:es)?(?:\\s+disponibles?)?|disponibles?|en (?:existencia|inventario|stock))\\b`, 'i');
const QUEDAN = new RegExp(`\\b(?:solo|nada m[aá]s|[uú]nicamente)?\\s*(?:me |nos )?(?:quedan?|queda)\\s+${NUM}\\b`, 'i');
const SOLO = new RegExp(`\\b(?:solo|nada m[aá]s|[uú]nicamente)\\s+(?:tengo|tenemos|hay)\\s+(?:${NUM})(?=\\s*(?:disponible|unidad|en (?:existencia|inventario|stock)|[.,!]|$))`, 'i');

export const diceCuantas = (t) => {
  const s = String(t || '');
  PAREN.lastIndex = 0;
  return (/\(\s*(?:solo |quedan? )?\d+\s*(?:unidad|disponible|en )/i.test(s)) || SUELTA.test(s) || QUEDAN.test(s) || SOLO.test(s);
};

// Quita negritas y las frases que dicen cuántas quedan. Si una frase trae además
// el precio, solo se le quita la cantidad.
export function limpiarRespuesta(texto) {
  const lineas = String(texto || '').replace(/\*\*/g, '').split('\n').map((l) => {
    let s = l;
    if (/\(\s*(?:solo |quedan? )?(?:\d+|un[oa]?)\s*(?:unidad|disponible|en (?:existencia|inventario|stock))/i.test(s)) s = s.replace(PAREN, '');
    const frases = s.split(/(?<=[.!?])\s+/).map((f) => {
      if (!diceCuantas(f)) return f;
      if (/RD\s*\$|\$\s*\d/.test(f)) {
        return f.replace(new RegExp(SUELTA.source, 'gi'), 'disponible').replace(new RegExp(QUEDAN.source, 'gi'), 'hay').replace(/\s{2,}/g, ' ');
      }
      return '';
    }).filter((f) => f !== '');
    return frases.join(' ');
  });
  const limpio = lineas.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return limpio || String(texto || '').replace(/\*\*/g, '').trim();
}

const palabras = (t) => new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9$ ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2));

/** ¿Es casi lo mismo que ya se le dijo? (los saludos cortos no cuentan) */
export function repite(nueva, anterior) {
  const a = palabras(nueva);
  const b = palabras(anterior);
  if (a.size < 6 || b.size < 6) return false;
  let comunes = 0;
  for (const w of a) if (b.has(w)) comunes += 1;
  return comunes / (a.size + b.size - comunes) >= 0.75;
}

/** Los mensajes del cliente que nadie ha contestado, juntos (máximo 8). */
export function pendientesDelCliente(historial) {
  const h = Array.isArray(historial) ? historial : [];
  const out = [];
  for (let i = h.length - 1; i >= 0 && out.length < 8; i -= 1) {
    if (h[i]?.quien !== 'cliente') break;
    out.unshift(String(h[i]?.texto || '').trim());
  }
  return out.filter(Boolean);
}

/** Dice que no hay. */
export const diceQueNoHay = (t) => /\bno\s+(?:la|lo|las|los|me|nos)?\s*(?:tengo|tenemos|hay|queda[n]?|aparece[n]?|encuentro|contamos)\b|agotad/i.test(String(t || ''));

/** ¿Ya buscó lo suficiente para decir que no hay? */
export function buscoBastante(usadas) {
  const buenas = (Array.isArray(usadas) ? usadas : []).filter((u) => !u?.error);
  const buscar = buenas.filter((u) => u.herramienta === 'buscar_piezas');
  if (!buscar.length) return false;
  if (buscar.some((u) => (u.piezas || []).length || (u.piezas_en_la_vieja || []).length)) return true;
  return buenas.filter((u) => ['buscar_piezas', 'piezas_por_moto'].includes(u.herramienta)).length >= 2;
}
