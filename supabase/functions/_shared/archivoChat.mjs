// Reglas del puente de archivos del chat (30/12/2026). Las usan la función
// crm-archivo y la pantalla. Sin red ni secretos: se prueban solas.

// Única dirección que se puede pedir con la llave de Zernio. Exacta a propósito:
// quien atiende puede escribir filas en sales_messages, y con una regla floja
// podría apuntar la llave a otra ruta de la API.
const FORMA = /^https:\/\/zernio\.com\/api\/v1\/whatsapp\/media\/([A-Za-z0-9_-]{1,128})\?accountId=([A-Za-z0-9]{1,64})$/;

export function archivoDeZernio(url) {
  const m = FORMA.exec(String(url || ''));
  return m ? { media: m[1], cuenta: m[2] } : null;
}

export const MAX_ARCHIVO = 40 * 1024 * 1024;

// Lo que el navegador puede abrir sin riesgo. Un HTML o un SVG con código,
// abierto desde MotoFlow, correría con la sesión del usuario: esos (y lo
// desconocido) salen como descarga. null = no es un archivo (error con 200).
const ABRIBLES = /^(audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+|image\/(jpeg|png|webp|gif|heic|heif|avif)|application\/pdf)$/;
export function tipoSeguro(contentType) {
  const mime = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (mime === 'application/json' || mime === 'text/html') return null;
  return ABRIBLES.test(mime) ? mime : 'application/octet-stream';
}

// Los textos automáticos «📎 Audio», «📎 Imagen», «[image]» sobran cuando el
// archivo ya se ve. Lo que escribió la persona se queda.
const ETIQUETA = /^(?:(?:📎|🎤)\s*(?:audio|imagen|video|archivo|documento|sticker|video compartido)|\[(?:audio|image|video|document|sticker|file|unknown|mensaje)\])$/iu;
export function textoDelMensaje(contenido, tieneArchivo) {
  const t = String(contenido || '');
  return tieneArchivo && ETIQUETA.test(t.trim()) ? '' : t;
}
