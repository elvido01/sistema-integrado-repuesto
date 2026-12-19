// Luna 2.9.2.3-B — AUDITORÍA LOCAL sin consumo: recalcula las métricas desde los resultados guardados.
//   node scripts/luna2923/auditar.mjs
// No llama al modelo ni a la base: instala una guardia que BLOQUEA toda salida de red y lo comprueba.
// Verifica: (1) métricas recalculadas = métricas publicadas en la evidencia; (2) el registro de llamadas
// cuadra con el presupuesto acumulado; (3) todas las respuestas reales son del modelo autorizado;
// (4) ninguna evidencia versionada contiene claves ni datos personales; (5) las huellas del manifiesto.
import { join } from 'node:path';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { metricasD, PILOTO } from './examen100.mjs';
import { guardiaRed } from '../../supabase/functions/_shared/luna2923/aislamiento.mjs';
import { CONFIG, EVID, EJEC, LIMITE_USD, huellas, leerJSON, chequeo, informar } from './comun.mjs';

const CLAVE = /sk-[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{30,}|sbp_[A-Za-z0-9]{20,}/;
const PII = /\b\d{3}-\d{7}-\d\b|\b(?:809|829|849)-(?!555-0100)\d{3}-\d{4}\b|[\w.+-]+@(?!example\.)[\w-]+\.(?:com|net|org|do)\b/;

export async function auditar() {
  const g = guardiaRed({ permitidos: [], fetchOriginal: async () => { throw new Error('sin red'); } });
  const C = [];
  try {
    const H = huellas();
    const man = leerJSON(join(EVID, 'manifiesto.json'));
    C.push(chequeo('el conjunto de pruebas y el evaluador coinciden con el manifiesto congelado', !!man && man.huellas.conjunto_casos === H.conjunto_casos && man.huellas.evaluador === H.evaluador, man ? `casos ${H.conjunto_casos.slice(0, 12)}…` : 'sin manifiesto'));
    const registro = existsSync(join(EJEC, 'registro-llamadas.jsonl')) ? readFileSync(join(EJEC, 'registro-llamadas.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    const pagadas = registro.filter((r) => r.usage && !r.reutilizada);
    const cobradas = registro.filter((r) => (r.usage && !r.reutilizada) || r.cobrado_por_precaucion); // incluye tiempos agotados
    const presupuesto = leerJSON(join(EJEC, 'presupuesto.json'));
    C.push(chequeo('hay llamadas reales registradas', pagadas.length > 0 ? true : 'omitido', `${pagadas.length} llamadas pagadas en el registro`));
    if (pagadas.length) {
      C.push(chequeo('todas las respuestas reales son del modelo autorizado', pagadas.every((r) => String(r.modelo_respuesta).startsWith(CONFIG.modelo) && r.modelo_pedido === CONFIG.modelo), [...new Set(pagadas.map((r) => r.modelo_respuesta))].join(', ')));
      const suma = cobradas.reduce((s, r) => s + (r.costo_oficial_usd || 0), 0);
      C.push(chequeo('el registro cuadra con el presupuesto (llamadas y costo oficial)', !!presupuesto && presupuesto.llamadas === cobradas.length && Math.abs(presupuesto.gastado_oficial_usd - suma) < 1e-4,
        `registro ${cobradas.length} llamadas / US$${suma.toFixed(6)} · presupuesto ${presupuesto?.llamadas} / US$${presupuesto?.gastado_oficial_usd}`));
      C.push(chequeo(`gasto acumulado dentro del límite de US$${LIMITE_USD}`, !!presupuesto && presupuesto.gastado_usd <= LIMITE_USD, `conservador US$${presupuesto?.gastado_usd} · oficial US$${presupuesto?.gastado_oficial_usd}`));
      C.push(chequeo('sin reservas abiertas (ningún proceso quedó a medias)', !!presupuesto && Object.keys(presupuesto.reservas || {}).length === 0));
    }
    const recalculo = {};
    for (const [archivo, evidencia, ids] of [['progreso-piloto.json', 'piloto-real.json', PILOTO], ['progreso.json', 'resultados-reales-100.json', null]]) {
      const p = leerJSON(join(EJEC, archivo));
      if (!p) { C.push(chequeo(`${evidencia}: recalculable desde ${archivo}`, 'omitido', 'no hay ejecución')); continue; }
      const m = metricasD(p);
      const publicada = leerJSON(join(EVID, evidencia))?.metricas;
      const claves = ['conversaciones_ejecutadas', 'aprobadas', 'parciales', 'fallidas', 'errores_criticos', 'errores_originales_del_modelo', 'llamadas_reales', 'costo_total_oficial_usd'];
      const difs = claves.filter((k) => JSON.stringify(m[k]) !== JSON.stringify(publicada?.[k]));
      C.push(chequeo(`${evidencia}: métricas recalculadas = publicadas`, !!publicada && !difs.length, difs.length ? 'difieren: ' + difs.join(', ') : claves.map((k) => `${k}=${m[k]}`).join(' · ')));
      if (ids) C.push(chequeo('el piloto corresponde a las 5 conversaciones obligatorias', JSON.stringify(p.ids) === JSON.stringify(ids)));
      C.push(chequeo(`${evidencia}: todas las conversaciones con llamadas reales`, Object.values(p.resultados).every((c) => c.llamadas > 0 && (c.modelos_respuesta || []).length), `${Object.keys(p.resultados).length} conversaciones`));
      recalculo[evidencia] = Object.fromEntries(claves.map((k) => [k, m[k]]));
    }
    const archivos = readdirSync(EVID).filter((f) => /\.(json|md)$/.test(f)).map((f) => join(EVID, f));
    if (existsSync(EJEC)) archivos.push(...readdirSync(EJEC).filter((f) => /\.(json|jsonl)$/.test(f)).map((f) => join(EJEC, f)));
    const conClave = archivos.filter((f) => CLAVE.test(readFileSync(f, 'utf8')));
    const conPII = archivos.filter((f) => PII.test(readFileSync(f, 'utf8')));
    C.push(chequeo('ninguna evidencia contiene claves', !conClave.length, conClave.map((f) => f.split(/[\\/]/).pop()).join(', ')));
    C.push(chequeo('ninguna evidencia contiene cédulas, teléfonos o correos reales', !conPII.length, conPII.map((f) => f.split(/[\\/]/).pop()).join(', ')));
    C.push(chequeo('la auditoría no salió a la red', g.permitidas.length === 0 && g.bloqueados.length === 0));
    const res = informar('AUDITORÍA LOCAL 2.9.2.3-B (sin consumo)', C);
    return { resumen: res, comprobaciones: C, recalculo };
  } finally { g.restaurar(); }
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await auditar(); console.log(JSON.stringify(r.resumen)); if (r.resumen.FAIL) process.exitCode = 1; }
