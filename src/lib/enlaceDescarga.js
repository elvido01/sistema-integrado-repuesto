// (01/12/2026) Enlace que DESCARGA un archivo público de Supabase Storage (en vez de
// abrirlo): ?download=nombre. El atributo download no sirve entre dominios.
export function enlaceDescarga(url, nombre) {
  const u = String(url || '');
  if (!/^https:\/\/[^/]+\/storage\/v1\/object\/public\//.test(u)) return u;
  const ext = (u.split('?')[0].match(/\.([a-z0-9]{2,5})$/i) || [])[1] || 'png';
  const base = String(nombre || 'publicacion').replace(/\.[a-z0-9]{2,5}$/i, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 80) || 'publicacion';
  return `${u}${u.includes('?') ? '&' : '?'}download=${encodeURIComponent(`${base}.${ext.toLowerCase()}`)}`;
}
