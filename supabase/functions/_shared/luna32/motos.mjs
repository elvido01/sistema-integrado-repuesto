// Luna 3.2 §5 — MEMORIA ESPECIALIZADA DE MOTOCICLETAS (pura: sin red, sin IA, sin base).
//
// Reutiliza el tipo de conocimiento «moto» de 3.1 (luna_conocimiento.conocimientos, datos jsonb, con versiones,
// aprobación, conflicto y reversión): aquí solo se define QUÉ campos tiene una ficha y cómo se validan, para no crear
// otra tabla. Lo que el motor ya usaba (marca, modelo, alias, errores) sigue igual.
//
// Reglas:
//   · Una FAMILIA (Pruss: PRUSS 200, LX200GY-3, GY3) solo amplía la BÚSQUEDA. Nunca es compatibilidad: que dos motos
//     sean de la misma familia no dice que una pieza le sirva a las dos (no hay propagación transitiva).
//   · Los candidatos que salen del catálogo quedan PENDIENTES: no los aprueba nadie más que una persona.
//   · Mismo cilindraje, nombre parecido o foto parecida NO son evidencia de nada.
import { plano } from '../luna29/texto.mjs';
import { compararId, claveId } from '../luna312/afirmaciones.mjs';

export const VERSION_MOTOS = 'motos-32.1';
/** Campos de la ficha (todos opcionales menos modelo). Las listas se guardan como listas. */
export const CAMPOS_MOTO = {
  marca: 'texto', modelo: 'texto', familia: 'texto', cilindrada: 'numero', anio_desde: 'anio', anio_hasta: 'anio', generacion: 'texto', variante: 'texto',
  codigo_motor: 'texto', plataforma: 'texto', alias: 'lista', errores: 'lista', diferencias_visuales: 'lista', fotos_referencia: 'lista',
  compatibilidades: 'lista', incompatibilidades: 'lista', fuente: 'texto', vigente: 'bool',
};
const texto = (v, n = 60) => String(v ?? '').replace(/[<>{}`$\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const lista = (v, n = 12) => (Array.isArray(v) ? v : String(v ?? '').split(/[,;\n]/)).map((x) => texto(x, 60)).filter(Boolean).slice(0, n);

/** Valida y limpia una ficha. { ok, ficha, errores } — nunca inventa datos que no vinieron. */
export function normalizarFicha(d = {}) {
  const errores = [];
  const f = {};
  for (const [k, tipo] of Object.entries(CAMPOS_MOTO)) {
    const v = d?.[k];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (tipo === 'texto') f[k] = texto(v, k === 'fuente' ? 120 : 60);
    else if (tipo === 'lista') f[k] = lista(v);
    else if (tipo === 'bool') f[k] = v === true || v === 'true';
    else if (tipo === 'numero') { const n = Number(String(v).replace(/[^\d.]/g, '')); if (n >= 49 && n <= 1300) f[k] = Math.round(n); else errores.push(`${k} fuera de rango`); }
    else if (tipo === 'anio') { const n = Number(v); if (n >= 1950 && n <= 2035) f[k] = n; else errores.push(`${k} inválido`); }
  }
  if (!f.modelo) errores.push('falta el modelo');
  if (f.anio_desde && f.anio_hasta && f.anio_desde > f.anio_hasta) errores.push('años invertidos');
  if (f.familia && f.modelo && claveId(f.familia) === claveId(f.modelo)) delete f.familia;
  // Los alias no pueden ser el mismo modelo ni otro modelo con cifra distinta (CG150 no es alias de CG125).
  const letras = (x) => claveId(x).replace(/[^a-z]/g, ''), cifras = (x) => claveId(x).replace(/\D/g, '');
  if (f.alias) f.alias = f.alias.filter((a) => claveId(a) !== claveId(f.modelo) && !(cifras(a) && cifras(f.modelo) && letras(a) === letras(f.modelo) && cifras(a) !== cifras(f.modelo)));
  return { ok: errores.length === 0, ficha: f, errores };
}

/** Modelos de la MISMA familia aprobada (para buscar candidatos). Nunca para confirmar una compatibilidad. */
export function familiaDe(fichas = [], modelo) {
  if (!modelo) return [];
  const yo = fichas.find((f) => compararId(f.modelo, modelo) === 'exacta' || (f.alias || []).some((a) => compararId(a, modelo) === 'exacta'));
  if (!yo?.familia) return [];
  return [...new Set(fichas.filter((f) => f !== yo && f.familia && claveId(f.familia) === claveId(yo.familia)).map((f) => f.modelo))];
}

/**
 * Candidatos de fichas desde el CATÁLOGO real (descripciones + modelos registrados). Todo queda PENDIENTE.
 * modelos = [{nombre}] · productos = [{codigo, descripcion, modelos:[nombre]}]
 * Detecta: cilindrada del nombre, códigos de plataforma que aparecen junto al modelo («LX200GY-3 PRUSS»), años.
 */
export function candidatosDesdeCatalogo({ modelos = [], productos = [] }) {
  const out = [];
  for (const m of modelos) {
    const nombre = texto(m.nombre ?? m, 40);
    if (!nombre) continue;
    const k = plano(nombre);
    const suyos = productos.filter((p) => (p.modelos || []).some((x) => plano(x) === k));
    if (suyos.length < 2) continue;
    const plataformas = new Map(), anios = new Map();
    for (const p of suyos) {
      const d = String(p.descripcion || '').toUpperCase();
      for (const c of d.match(/\b[A-Z]{1,3}\d{2,4}[A-Z]{0,3}(?:-\d{1,2}[A-Z]?)?\b/g) || []) if (plano(c) !== k.replace(/ /g, '') && !/^\d/.test(c)) plataformas.set(c, (plataformas.get(c) || 0) + 1);
      for (const a of d.match(/\b(?:19[89]\d|20[0-3]\d)\b/g) || []) anios.set(a, (anios.get(a) || 0) + 1);
    }
    const top = [...plataformas].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, n]) => ({ codigo: c, productos: n }));
    const cc = (k.match(/(\d{2,4})\s*$/) || [])[1];
    out.push({ estado: 'pendiente', fuente: 'catalogo', modelo: nombre, cilindrada: cc ? Number(cc) : null, productos: suyos.length,
      plataformas_vistas: top, anios_vistos: [...anios].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([a, n]) => ({ anio: Number(a), productos: n })),
      nota: 'Sale del catálogo: no es una compatibilidad. Una persona confirma alias, familia y años antes de aprobar.' });
  }
  return out;
}
