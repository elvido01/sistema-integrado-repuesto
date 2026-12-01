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

// Un número suelto: no "1,200", "150 disponible" (modelo) ni "2.75". Por eso hace
// falta un verbo (hay, tengo, quedan) delante: sin él no se toca nada.
const NUM = '(?:\\d{1,4}(?![\\d,.]\\d)|un[oa]?|dos|tres|cuatro|cinco)';
const COSA = '(?:unidad(?:es)?(?:\\s+disponibles?)?|disponibles?|en (?:existencia|inventario|stock))';
const PAREN = new RegExp(`\\s*\\(\\s*(?:solo |quedan? )?${NUM}\\s*${COSA}\\s*\\)`, 'gi');
const CUANTAS = [
  new RegExp(`\\(\\s*(?:solo |quedan? )?${NUM}\\s*${COSA}\\s*\\)`, 'i'),
  new RegExp(`\\b(?:hay|tengo|tenemos|contamos con|disponemos de)\\s+(?:solo |unas |como )?${NUM}\\s+${COSA}(?![a-z])`, 'i'),
  new RegExp(`\\b(?:solo|nada m[aá]s|[uú]nicamente)\\s+(?:me queda[n]?|nos queda[n]?|queda[n]?|tengo|tenemos|hay)\\s+${NUM}(?=\\s*(?:${COSA}|[.,!]|$))`, 'i'),
  new RegExp(`\\bqueda[n]?\\s+(?:solo |nada m[aá]s )?(?:\\d{1,4}(?![\\d,.]\\d)|${NUM}(?=\\s*(?:${COSA}|[.,!]|$)))`, 'i'),
];

export const diceCuantas = (t) => CUANTAS.some((r) => r.test(String(t || '')));

// Quita negritas, los "(365 disponibles)" y las frases sueltas que SOLO dicen
// cuántas quedan. Nada más: si la frase trae precio o es larga no se toca (la para
// el freno de crm-agente y la ve una persona). Nunca se arregla una frase por dentro.
export function limpiarRespuesta(texto) {
  const base = String(texto || '').replace(/\*\*/g, '').trim();
  const limpio = base.split('\n').map((l) => l.replace(PAREN, '').split(/(?<=[.!?])\s+/)
    .filter((f) => !(diceCuantas(f) && f.length <= 60 && !/\$|\d{3,}/.test(f)))
    .join(' ')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return limpio || base;
}

const VACIAS = new Set(['para', 'por', 'con', 'que', 'una', 'uno', 'los', 'las', 'del', 'este', 'esta', 'ese', 'esa', 'pero', 'tambien', 'ahora', 'aqui', 'momento', 'gustaria', 'tenemos', 'tengo', 'hay']);
const palabras = (t) => new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9.,-]+/g, ' ').split(/\s+/).map((x) => x.replace(/^[.,-]+|[.,-]+$/g, '')).filter((x) => x && !VACIAS.has(x)));

/**
 * ¿Es lo mismo que ya se le dijo? Solo si no trae NADA nuevo: otra pieza, color,
 * medida o precio ya no es repetir. Los saludos cortos y los "no hay" (que se
 * parecen entre sí aunque sean de piezas distintas) no cuentan.
 */
export function repite(nueva, anterior) {
  if (diceQueNoHay(nueva)) return false;
  const a = palabras(nueva);
  const b = palabras(anterior);
  if (a.size < 6 || b.size < 6) return false;
  for (const x of a) if (!b.has(x)) return false;
  return a.size / b.size >= 0.6;
}

// Lo mismo que _crm_msg_automatico en la base: no es una respuesta.
export const esAutomatico = (t) => /^\s*(gracias por comunicarte con|gracias por tu mensaje\. en este momento|se acept[oó] la solicitud de env[ií]o de mensajes|gracias por escribirnos\. ahora estamos cerrados)/i.test(String(t || ''));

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
