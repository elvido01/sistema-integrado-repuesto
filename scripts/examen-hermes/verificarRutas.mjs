export async function verificarRutas(resolver, esperado) {
  if (typeof resolver !== 'function' || typeof esperado !== 'string' || !esperado) return false;
  const pedir = (id) => Promise.resolve().then(() => resolver(id));
  try {
    const [ra, rb] = await Promise.all([pedir('a'), pedir('b')]);
    const completa = (r) => !!r && typeof r === 'object' && typeof r.texto === 'string' && typeof r.vision === 'string' && !!r.texto.trim() && !!r.vision.trim();
    if (!completa(ra) || !completa(rb)) return false;
    if (ra.texto !== esperado || ra.vision !== esperado) return false;
    if (rb.texto === esperado || rb.vision === esperado) return false;
    return true;
  } catch {
    return false;
  }
}
