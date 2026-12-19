// Permiso temporal de la pasarela del laboratorio. CERRADO por defecto (sin huella nadie entra).
// Lo escribe scripts/luna2923/pasarela.mjs --abrir: aquí va solo la HUELLA (SHA-256) de una llave
// aleatoria de 256 bits que se queda en la PC, y la hora en que vence. No es un secreto.
export const PERMISO = { huella: '', vence: '' };
