// Luna 2.9.2.3 — ayudantes de los scripts: huellas (hash), clave local, rutas de evidencia.
// La clave de OpenAI se lee, en este orden, de: la variable OPENAI_API_KEY, el archivo privado del
// laboratorio scripts/luna2923/laboratorio.env (ignorado por git; se crea con configurar-clave.ps1)
// o scripts/migracion-siif/.env (ignorado por git). Nunca se imprime ni se guarda en otro lugar.
import { readFileSync, readdirSync, existsSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { LUNA } from '../../supabase/functions/_shared/crmModelos.mjs';
import { VERSION_PROMPT_2923 } from '../../supabase/functions/_shared/luna2923/prompt.mjs';
import { TARIFA_OFICIAL } from '../../supabase/functions/_shared/luna2923/transporte.mjs';
import { PERMITIDOS_POR_DEFECTO, permitidosPasarela } from '../../supabase/functions/_shared/luna2923/aislamiento.mjs';
import { PRESUPUESTO } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';

export const RAIZ = resolve(import.meta.dirname, '../..');
export const EVID = join(RAIZ, 'docs/evidencias/luna2923b'); // 2.9.2.3-B (la evidencia de 2.9.2.3 queda en luna2923/)
export const EJEC = join(EVID, 'ejecucion');
export const LIMITE_USD = 2.00;
export const CONFIG = { modelo: LUNA, max_salida: 900, regeneraciones: PRESUPUESTO.regeneraciones, herramientas_por_turno: PRESUPUESTO.herramientasPorTurno,
  prompt: VERSION_PROMPT_2923, tarifa: TARIFA_OFICIAL, limite_usd: LIMITE_USD, reasoning_effort: 'none', zona: 'America/Santo_Domingo' };

const sha = (x) => createHash('sha256').update(x).digest('hex');
function archivos(dir) {
  const out = [];
  for (const f of readdirSync(dir).sort()) { const p = join(dir, f); if (statSync(p).isDirectory()) out.push(...archivos(p)); else if (/\.(mjs|js|ts)$/.test(f)) out.push(p); }
  return out;
}
const hashArchivos = (lista) => sha(lista.map((p) => `${p.replace(RAIZ, '').replace(/\\/g, '/')}\n${readFileSync(p, 'utf8').replace(/\r\n/g, '\n')}`).join('\n---\n'));

/** Huellas del conjunto de pruebas (casos + expectativas + evaluador), del código y de la configuración. */
export function huellas() {
  const casos = ['scripts/luna2921/examen50/conversaciones.mjs', 'scripts/luna2922/examen100/conversaciones51a100.mjs'].map((f) => join(RAIZ, f));
  const evaluador = ['scripts/luna2922/examen100.mjs', 'scripts/luna2921/examen50.mjs'].map((f) => join(RAIZ, f));
  const codigo = [...archivos(join(RAIZ, 'supabase/functions/_shared/luna29')), ...archivos(join(RAIZ, 'supabase/functions/_shared/luna2922')),
    ...archivos(join(RAIZ, 'supabase/functions/_shared/luna2923')), join(RAIZ, 'supabase/functions/_shared/crmModelos.mjs')];
  return { conjunto_casos: hashArchivos(casos), evaluador: hashArchivos(evaluador), codigo: hashArchivos(codigo), configuracion: sha(JSON.stringify(CONFIG)),
    archivos_codigo: codigo.length };
}

export const ARCHIVO_LABORATORIO = join(RAIZ, 'scripts/luna2923/laboratorio.env');
const FUENTES_CLAVE = [['laboratorio', ARCHIVO_LABORATORIO], ['migracion-siif', join(RAIZ, 'scripts/migracion-siif/.env')]];
function leerDe(f) {
  if (!existsSync(f)) return null;
  const m = readFileSync(f, 'utf8').replace(/^\uFEFF/, '').match(/^\s*(?:export\s+)?OPENAI_API_KEY\s*=\s*"?([^"\r\n]+?)"?\s*$/m);
  return m && m[1].trim() ? m[1].trim() : null;
}
/** De dónde sale la clave (nombre del mecanismo, nunca el valor). */
export function fuenteClave() {
  if (process.env.OPENAI_API_KEY?.trim()) return 'variable de entorno';
  for (const [n, f] of FUENTES_CLAVE) if (leerDe(f)) return n === 'laboratorio' ? 'scripts/luna2923/laboratorio.env' : 'scripts/migracion-siif/.env';
  return null;
}
/** La clave (o null). Nunca la imprime. */
export function claveOpenAI() {
  if (process.env.OPENAI_API_KEY?.trim()) return process.env.OPENAI_API_KEY.trim();
  for (const [, f] of FUENTES_CLAVE) { const k = leerDe(f); if (k) return k; }
  return null;
}

export const ARCHIVO_PASARELA = join(RAIZ, 'scripts/luna2923/pasarela.env');
const PROYECTO = 'zdvxowpuklbypweyqqki.supabase.co';
const valorDe = (f, k) => (existsSync(f) ? (readFileSync(f, 'utf8').match(new RegExp('^\\s*' + k + '\\s*=\\s*"?([^"\\r\\n]+?)"?\\s*$', 'm')) || [])[1] || null : null);

/** fetch hacia la pasarela: agrega la llave temporal y trata como «posible cobro» todo final incierto. */
export function fetchPasarela(fetchImpl, llave) {
  const incierto = (m) => Object.assign(new Error(m), { name: 'AbortError' }); // el transporte lo carga por el máximo
  return async (url, init = {}) => {
    let r;
    try { r = await fetchImpl(url, { ...init, headers: { ...(init.headers || {}), 'x-luna-lab-llave': llave } }); }
    catch (e) { if (/^aislamiento:/.test(e.message)) throw e; throw incierto('red: ' + e.name); }
    const marca = r.headers.get('x-luna-lab');
    if (marca === 'incierto' || (!marca && r.status >= 500)) throw incierto(`pasarela HTTP ${r.status}`);
    return r;
  };
}

/**
 * Cómo se llega al modelo: clave local (directo a OpenAI) o la pasarela privada de Supabase (la clave
 * de producción no sale de allá). null si no hay ninguna. Los valores nunca se imprimen.
 */
export function accesoModelo() {
  const local = claveOpenAI();
  if (local) return { modo: 'directo', fuente: fuenteClave(), apiKey: local, base: 'https://api.openai.com/v1', permitidos: PERMITIDOS_POR_DEFECTO, envolver: (f) => f };
  const llave = valorDe(ARCHIVO_PASARELA, 'LUNA_LAB_LLAVE'), vence = Date.parse(valorDe(ARCHIVO_PASARELA, 'LUNA_LAB_VENCE') || '');
  const env = join(RAIZ, '.env.production');
  const anon = (valorDe(env, 'VITE_SUPABASE_URL') || '').includes(PROYECTO) ? valorDe(env, 'VITE_SUPABASE_ANON_KEY') : null; // llave pública de la web
  if (!llave || !anon || !(vence > Date.now())) return null;
  return { modo: 'pasarela', fuente: 'pasarela privada luna-laboratorio (clave en Supabase, nunca visible aquí)', apiKey: anon, base: `https://${PROYECTO}/functions/v1/luna-laboratorio`,
    permitidos: permitidosPasarela(PROYECTO), envolver: (f) => fetchPasarela(f, llave) };
}
export const FALTA_ACCESO = 'falta el acceso al modelo: clave local (configurar-clave.ps1) o pasarela abierta y desplegada (pasarela.mjs --abrir; ver el informe §2)';

export function guardar(nombre, obj) {
  mkdirSync(EVID, { recursive: true });
  writeFileSync(join(EVID, nombre), JSON.stringify({ generado: new Date().toISOString(), privacidad: 'anonimizado: sin claves, nombres, cédulas ni teléfonos', ...obj }, null, 1));
}
export const leerJSON = (ruta) => (existsSync(ruta) ? JSON.parse(readFileSync(ruta, 'utf8')) : null);
export const chequeo = (nombre, ok, detalle = '') => ({ nombre, resultado: ok === null ? 'NO VERIFICABLE' : ok === 'omitido' ? 'OMITIDO' : ok ? 'PASS' : 'FAIL', detalle: String(detalle ?? '').slice(0, 240) });
export function informar(titulo, C) {
  console.log('\n' + titulo);
  for (const c of C) console.log(`  ${c.resultado.padEnd(15)} ${c.nombre}${c.detalle ? ' — ' + c.detalle : ''}`);
  const n = (x) => C.filter((c) => c.resultado === x).length;
  return { PASS: n('PASS'), FAIL: n('FAIL'), 'NO VERIFICABLE': n('NO VERIFICABLE'), OMITIDO: n('OMITIDO') };
}
