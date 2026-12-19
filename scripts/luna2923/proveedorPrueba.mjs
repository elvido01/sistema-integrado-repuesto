// Luna 2.9.2.3 — proveedor para los scripts de casos sueltos (8:30, inventario real de Morla).
// --real-gpt6 --autorizo-pago → GPT-6 Luna real con el MISMO presupuesto global (US$2.00), la misma
// caché de respuestas pagadas y la misma guardia de red que el examen. Sin esos flags → simulado.
import { join } from 'node:path';
import { appendFileSync, mkdirSync } from 'node:fs';
import { proveedorGPT6LunaReal } from '../../supabase/functions/_shared/luna2923/proveedor.mjs';
import { crearTransporte, Presupuesto, CacheRespuestas } from '../../supabase/functions/_shared/luna2923/transporte.mjs';
import { guardiaRed } from '../../supabase/functions/_shared/luna2923/aislamiento.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { accesoModelo, FALTA_ACCESO, leerJSON, CONFIG, EJEC, EVID, LIMITE_USD } from './comun.mjs';

export function modoReal() { return process.argv.includes('--real-gpt6') && process.argv.includes('--autorizo-pago'); }

export function crearProveedores(etiqueta) {
  if (!modoReal()) return { real: false, nuevo: () => proveedorSimulado(), cerrar: () => {}, resumen: () => ({ modo: 'simulado' }) };
  const acceso = accesoModelo();
  if (!acceso) throw new Error(FALTA_ACCESO);
  const seg = leerJSON(join(EVID, 'seguridad.json'));
  if (!seg || seg.resumen?.FAIL !== 0) throw new Error('aislamiento sin comprobar: corre probar-seguridad.mjs antes de gastar');
  mkdirSync(EJEC, { recursive: true });
  const presupuesto = new Presupuesto({ limiteUSD: LIMITE_USD, archivo: join(EJEC, 'presupuesto.json'), modalidad: etiqueta });
  const cache = new CacheRespuestas(join(EJEC, 'cache-respuestas.jsonl'));
  const registro = [];
  const guardia = guardiaRed({ permitidos: acceso.permitidos });
  const transporte = crearTransporte({ apiKey: acceso.apiKey, base: acceso.base, presupuesto, cache, registro, fetchImpl: acceso.envolver(guardia.fetch), espacioNombres: CONFIG.modelo, maxSalida: CONFIG.max_salida });
  const creados = [];
  return {
    real: true, guardia, presupuesto,
    nuevo: () => { const p = proveedorGPT6LunaReal({ autorizacion: true, transporte, empresa: { nombre: 'Repuestos (empresa de prueba)' }, maxSalida: CONFIG.max_salida }); creados.push(p); return p; },
    cerrar: () => { guardia.restaurar(); if (registro.length) appendFileSync(join(EJEC, 'registro-llamadas.jsonl'), registro.map((r) => JSON.stringify({ ...r, script: etiqueta })).join('\n') + '\n'); },
    resumen: () => ({ modo: 'real', modelos_respuesta: [...new Set(creados.flatMap((p) => [...p.modelos_respuesta]))], llamadas: creados.reduce((s, p) => s + p.llamadas, 0),
      reutilizadas: creados.reduce((s, p) => s + p.reutilizadas, 0), costo_oficial_usd: +creados.reduce((s, p) => s + p.costo_oficial, 0).toFixed(6),
      tokens: creados.reduce((s, p) => ({ entrada: s.entrada + p.tokens.entrada, cache: s.cache + p.tokens.entrada_cache, salida: s.salida + p.tokens.salida }), { entrada: 0, cache: 0, salida: 0 }),
      gastado_acumulado_usd: +presupuesto.gastado.toFixed(6), errores: creados.map((p) => p.errorFatal).filter(Boolean), red_bloqueada: guardia.bloqueados }),
  };
}
