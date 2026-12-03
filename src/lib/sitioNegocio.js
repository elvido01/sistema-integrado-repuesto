// (03/12/2026) PÁGINA PÚBLICA DEL NEGOCIO EN SU DOMINIO PROPIO.
// TikTok rechazó el perfil de desarrollador: "https://repuestosmorla.com tiene que
// mostrar, sin iniciar sesión, qué vende el negocio y quién es la empresa". La raíz
// del dominio enseñaba el login. Ahora un visitante SIN sesión ve la página del
// negocio; quien ya tiene sesión sigue directo al sistema (el personal no nota nada)
// y "Entrar al sistema" lleva a /entrar.
//
// La tienda pública busca la empresa por tenants.dominio, que sigue siendo el
// dominio viejo de Pages: aquí se traduce, sin tocar la base.

const NEGOCIOS = {
  'repuestosmorla.com': { tienda: 'repuestos-morla.pages.dev' },
};

const limpio = (hostname) => String(hostname || '').toLowerCase().replace(/^www\./, '');

/** El negocio con página pública en este dominio, o null. */
export function negocioDelDominio(hostname) {
  return NEGOCIOS[limpio(hostname)] || null;
}

/** El dominio con el que la tienda pública encuentra la empresa. */
export function dominioDeTienda(hostname) {
  return negocioDelDominio(hostname)?.tienda || String(hostname || '');
}

/** ¿Hay una sesión guardada en este navegador? (supabase-js la guarda en localStorage) */
export function haySesionGuardada(storage = globalThis.localStorage) {
  try {
    for (let i = 0; i < storage.length; i++) {
      if (/^sb-.+-auth-token$/.test(storage.key(i) || '')) return true;
    }
  } catch { /* sin localStorage: se trata como sin sesión */ }
  return false;
}
