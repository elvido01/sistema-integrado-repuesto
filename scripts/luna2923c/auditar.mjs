// Luna 2.9.2.3-C — auditor local SIN PAGO, sin red y sin escribir nada.
//   node scripts/luna2923c/auditar.mjs
// Comprueba: congelados intactos, paquete = código, evidencia limpia y coherente consigo misma. No corre modelos.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { huellas } from '../luna2923/comun.mjs';
import { empaquetar } from './empaquetar.mjs';
import { EVID, RAIZ, leerEvid, limpia } from './evidencia.mjs';

const C = [];
const ok = (n, v, d = '') => C.push([v === null ? 'PENDIENTE' : v ? 'PASS' : 'FAIL', n, v ? '' : d]);
const H = huellas();
ok('conjunto de 100 casos sin cambios', H.conjunto_casos === '880a727556d9f98c0713910ce2584e367148b062c7157eabe00859b587f105dd');
ok('evaluador sin cambios', H.evaluador === 'e00e0eb708a54abb1b4459c3c6e9fc26ad66542f5f4204dd0d57ea4d680a6f1d');
const p = await empaquetar(), enDisco = readFileSync(join(RAIZ, 'supabase/functions/luna-laboratorio/paquete.mjs'), 'utf8').replace(/\r\n/g, '\n');
ok('el paquete de la función corresponde al código', enDisco === p.texto);
ok('el paquete no contiene claves', limpia(enDisco.replace(/\b[0-9a-f]{64}\b/g, '')));
for (const n of ['pruebas-base.json', 'pruebas-funcion-cadena.json', 'pruebas-funcion-fallos.json']) { const e = leerEvid(n); ok(`${n}: sin fallas`, e ? e.FAIL === 0 && e.PASS > 0 : null); }
const archivos = existsSync(EVID) ? readdirSync(EVID) : [];
ok('la evidencia no tiene claves ni teléfonos', archivos.every((f) => limpia(readFileSync(join(EVID, f), 'utf8'))));
const M = leerEvid('manifiesto.json'), R = leerEvid('resultados-reales-100.json'), K = leerEvid('costos.json'), V = leerEvid('conversaciones-anonimizadas.json'), X = leerEvid('recuperacion.json');
const real = R?.estado === 'REAL';
ok('examen real ejecutado', real ? true : null);
if (real) {
  const v = Object.values(R.veredictos), cuenta = (x) => v.filter((y) => y === x).length, turnos = V.conversaciones.flatMap((c) => c.turnos);
  ok('huella del examen = huella del paquete', M.coincide === true);
  ok('100 conversaciones y 417 turnos', v.length === 100 && turnos.length === 417, `${v.length}/${turnos.length}`);
  ok('el resumen coincide con los veredictos', R.metricas.aprobadas === cuenta('APROBADA') && R.metricas.fallidas === cuenta('FALLIDA'));
  ok('los críticos coinciden con las conversaciones', R.metricas.errores_criticos === turnos.flatMap((t) => t.fallas || []).filter((f) => f.critica).length);
  ok('llamadas verificables: modelo, consumo e identificador en cada una', K.por_examen_y_estado.filter((x) => x.estado === 'cobrada').every((x) => x.modelos.every((m) => String(m).startsWith('gpt-6-luna')) && x.entrada > 0 && Number(x.respuestas_distintas) === Number(x.n)));
  ok('el libro suma lo mismo que el presupuesto', Math.abs(K.por_examen_y_estado.filter((x) => x.estado !== 'liberada').reduce((s, x) => s + Number(x.conservador), 0) - Number(K.presupuesto.gastado_usd)) < 1e-4);
  ok('gasto ≤ US$2.00', Number(K.presupuesto.gastado_usd) <= 2);
  ok('ninguna petición cobrada dos veces', X.peticiones_cobradas_dos_veces === 0);
}
for (const [r, n, d] of C) console.log(r.padEnd(10), n, d);
console.log('SHA-256 de los archivos principales:');
for (const f of ['sql/luna_lab_2923c.sql', 'sql/luna_lab_2923c_revertir.sql', 'supabase/functions/luna-laboratorio/index.ts', 'supabase/functions/luna-laboratorio/paquete.mjs', 'supabase/functions/luna-laboratorio/fuente/laboratorio.mjs']) console.log(' ', createHash('sha256').update(readFileSync(join(RAIZ, f), 'utf8').replace(/\r\n/g, '\n')).digest('hex'), f);
process.exitCode = C.some(([r]) => r === 'FAIL') ? 1 : 0;
