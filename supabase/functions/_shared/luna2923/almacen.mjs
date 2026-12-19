// Luna 2.9.2.3 — almacenamiento LOCAL aislado y persistente del estado comercial (simulador).
//
// Un archivo JSON por empresa y conversación: <dir>/<empresa>/<conversación>.json, escrito de
// forma atómica (tmp + rename). Otro proceso puede leerlo al día siguiente sin depender de
// variables en memoria. Las claves se validan: una empresa no puede leer la carpeta de otra
// ni salir del directorio (sin «..», sin barras). Contrato equivalente al de
// sql/luna_2922_compromisos_borrador.sql (que sigue SIN aplicar).

import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const SEGURO = /^[A-Za-z0-9_-]{1,80}$/;

export class AlmacenLocal {
  constructor(dir) { this.dir = resolve(dir); mkdirSync(this.dir, { recursive: true }); }
  _ruta(tenant, conversacion) {
    if (!SEGURO.test(String(tenant)) || !SEGURO.test(String(conversacion))) throw new Error('clave de almacén inválida');
    const r = resolve(join(this.dir, tenant, conversacion + '.json'));
    if (!r.startsWith(this.dir + sep)) throw new Error('ruta fuera del almacén');
    return r;
  }
  leer(tenant, conversacion) {
    const r = this._ruta(tenant, conversacion);
    return existsSync(r) ? JSON.parse(readFileSync(r, 'utf8')) : null;
  }
  guardar(tenant, conversacion, estado) {
    if (estado?.memoria?.tenant_id && estado.memoria.tenant_id !== tenant) throw new Error('el estado es de otra empresa');
    const r = this._ruta(tenant, conversacion);
    mkdirSync(join(this.dir, tenant), { recursive: true });
    writeFileSync(r + '.tmp', JSON.stringify({ ...estado, guardado_en: new Date().toISOString() }));
    renameSync(r + '.tmp', r);
  }
  conversaciones(tenant) {
    if (!SEGURO.test(String(tenant))) throw new Error('clave de almacén inválida');
    const d = join(this.dir, tenant);
    return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [];
  }
}
