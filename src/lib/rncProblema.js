// =====================================================================
// ¿El RNC de la empresa sirve? (10/12/2026)
// ---------------------------------------------------------------------
// Pregunta a la base (public.rnc_problema): 9 dígitos (RNC) u 11 (cédula),
// dígito verificador, y si no cuadra, que al menos esté en el listado de la
// DGII. La base lo exige igual al guardar (triggers en config_empresa,
// tenants e integraciones_fiscales); esto es para avisar claro ANTES, porque
// desde la función del servidor el error puede llegar como uno genérico.
//
// Devuelve el porqué en palabras, o null si sirve (o si no se pudo
// preguntar: la base frena igual). anterior = el RNC como se cargó: si no
// cambió, no se revisa (guardar otra cosa no se frena, igual que en la base).
// =====================================================================

const digitos = (v) => String(v ?? '').replace(/\D/g, '');

export async function problemaRnc(supabase, rnc, anterior) {
  if (!String(rnc ?? '').trim()) return null;
  if (anterior !== undefined && digitos(rnc) === digitos(anterior)) return null;
  try {
    const { data, error } = await supabase.rpc('rnc_problema', { p_rnc: String(rnc) });
    if (error) return null;
    return data || null;
  } catch {
    return null;
  }
}
