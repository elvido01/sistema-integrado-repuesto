export function validarPares(filas, n, modelos) {
  const f = (m) => { throw new Error(m); };
  if (!Array.isArray(modelos) || modelos.length !== 2 || modelos.some((m) => typeof m !== 'string' || !m) || modelos[0] === modelos[1]) f('modelos inválidos');
  if (!Number.isInteger(n) || n < 1) f('n inválido');
  if (!Array.isArray(filas) || filas.length !== 2 * n) f('cantidad de pares incorrecta');
  const vistos = new Set();
  for (const r of filas) {
    if (!r || typeof r !== 'object') f('fila inválida');
    const { i, b, ms, llamadas } = r;
    if (!Number.isInteger(i) || i < 0 || i >= n) f('i fuera de rango');
    if (b !== 0 && b !== 1) f('b inválido');
    const clave = 2 * i + b;
    if (vistos.has(clave)) f('caso y modelo duplicados');
    vistos.add(clave);
    if (!Number.isFinite(ms) || ms <= 0) f('ms inválido');
    if (!Array.isArray(llamadas) || llamadas.length === 0) f('llamadas vacías');
    const base = modelos[b];
    for (const c of llamadas) {
      const m = c && typeof c === 'object' ? c.model : undefined;
      const ok = typeof m === 'string' && (m === base || (m.startsWith(base + '-') && /^\d{4}-\d{2}-\d{2}$/.test(m.slice(base.length + 1))));
      if (!ok) f('modelo no coincide');
    }
  }
  return true;
}
