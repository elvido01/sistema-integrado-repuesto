// Luna 2.9.2.3-C — guardar evidencia (siempre anonimizada y sin claves).
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
export const RAIZ = resolve(import.meta.dirname, '../..');
export const EVID = join(RAIZ, 'docs/evidencias/luna2923c');
const CLAVE = /sk-[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{20,}\.|sbp_[a-f0-9]{20,}/;
// 809/829/849 + 7 dígitos que no sea el número ficticio 555-01XX de las pruebas.
const TEL = /(?<![\d-])(?:\+?1[-\s]?)?(?:809|829|849)[-\s.]?(?!555[-\s.]?01)\d{3}[-\s.]?\d{4}(?!\d)/;
export function limpia(texto) { return !CLAVE.test(texto) && !TEL.test(texto); }
export function guardarEvid(nombre, datos) {
  mkdirSync(EVID, { recursive: true });
  const texto = JSON.stringify({ generado: new Date().toISOString(), privacidad: 'anonimizado: sin claves, nombres de clientes, cédulas ni teléfonos', ...datos }, null, 1);
  if (!limpia(texto)) throw new Error(`${nombre}: contiene algo con forma de clave o teléfono; no se guarda`);
  writeFileSync(join(EVID, nombre), texto + '\n');
}
export const leerEvid = (nombre) => (existsSync(join(EVID, nombre)) ? JSON.parse(readFileSync(join(EVID, nombre), 'utf8')) : null);
