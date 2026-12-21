// Luna 2.9.2.4 — guardar y leer evidencia de la etapa (anonimizada y sin claves; mismo filtro que 2.9.2.3-D).
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { limpia } from '../luna2923c/evidencia.mjs';
export const RAIZ = resolve(import.meta.dirname, '../..');
export const EVID = join(RAIZ, 'docs/evidencias/luna2924');
export function guardar(nombre, datos) {
  mkdirSync(EVID, { recursive: true });
  const texto = JSON.stringify({ generado: new Date().toISOString(), privacidad: 'anonimizado: sin claves, nombres de clientes, cédulas ni teléfonos', ...datos }, null, 1);
  const sinHex = texto.replace(/[0-9a-f]{64}|h:[0-9a-f]{16}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '');
  if (!limpia(sinHex)) throw new Error(`${nombre}: contiene algo con forma de clave o teléfono; no se guarda`);
  writeFileSync(join(EVID, nombre), texto + '\n');
}
export const leer = (nombre) => (existsSync(join(EVID, nombre)) ? JSON.parse(readFileSync(join(EVID, nombre), 'utf8')) : null);
