// Luna 2.9.2.3-D — guardar y leer evidencia de la etapa D (siempre anonimizada y sin claves).
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { limpia } from '../luna2923c/evidencia.mjs';
export const RAIZ = resolve(import.meta.dirname, '../..');
export const EVID = join(RAIZ, 'docs/evidencias/luna2923d');
export const sha = (x) => createHash('sha256').update(x).digest('hex');
export const shaArchivo = (ruta) => sha(readFileSync(join(RAIZ, ruta), 'utf8').replace(/\r\n/g, '\n'));
export function guardar(nombre, datos, { compacto = false } = {}) {
  mkdirSync(EVID, { recursive: true });
  const texto = JSON.stringify({ generado: new Date().toISOString(), privacidad: 'anonimizado: sin claves, nombres de clientes, cédulas ni teléfonos', ...datos }, null, compacto ? 0 : 1);
  // Los identificadores hexadecimales (huellas, uuid) pueden contener por azar algo con forma de teléfono: se excluyen del examen.
  const sinHex = texto.replace(/[0-9a-f]{64}|h:[0-9a-f]{16}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '');
  if (!limpia(sinHex)) throw new Error(`${nombre}: contiene algo con forma de clave o teléfono; no se guarda`);
  writeFileSync(join(EVID, nombre), texto + '\n');
}
export const leer = (nombre) => (existsSync(join(EVID, nombre)) ? JSON.parse(readFileSync(join(EVID, nombre), 'utf8')) : null);
