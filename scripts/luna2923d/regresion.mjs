// Luna 2.9.2.3-D — regresión completa de Luna en grupos paralelos (sin red, sin IA). --guardar deja regresion.json
import { spawn } from 'node:child_process';
import { guardar } from './evidencia.mjs';
const V = (...t) => ['npx', ['vitest', 'run', '--maxWorkers=2', '--minWorkers=1', ...t.map((x) => `tests/${x}.test.js`)]];
const N = (f, ...a) => ['node', [`scripts/${f}.mjs`, ...a]];
const GRUPOS = {
  'vitest etapa D': V('luna2923d'), 'vitest 2.9.2.2': V('luna2922'), 'vitest 2.9.2.3 A-B-C': V('luna2923', 'luna2923b', 'luna2923c'),
  'vitest resto de Luna': V('luna29', 'luna2921', 'lunaPrivada', 'seguimientoLuna', 'lunaFuenteVentas', 'luna30Prototipo'),
  'migración D en PostgreSQL local': N('luna2923d/probar-base-d'), 'función empaquetada': N('luna2923c/probar-funcion'),
  '100 simuladas': N('luna2923d/simC'), 'variantes simuladas': N('luna2923d/simVariantes'), determinismo: N('luna2923d/determinismo'),
};
const correr = ([n, [cmd, args]]) => new Promise((ok) => {
  const t0 = Date.now(), p = spawn(cmd, args, { shell: process.platform === 'win32' }); let s = '';
  p.stdout.on('data', (d) => (s += d)); p.stderr.on('data', (d) => (s += d));
  p.on('close', (codigo) => {
    const limpio = s.replace(/\u001b\[[0-9;]*m/g, '');
    const resumen = (limpio.match(/Tests .*|.*PASS, .*FAIL|aprobadas \d+|variantes simuladas.*|\d+ peticiones, .*/g) || []).slice(-1)[0]?.trim() || '';
    console.log(codigo ? 'FALLA' : 'ok   ', n, '·', resumen, '·', Math.round((Date.now() - t0) / 1000) + ' s');
    if (codigo) console.log((limpio.match(/.*(?:FAIL|AssertionError|Error:).*/g) || []).slice(0, 12).map((x) => '    ' + x.slice(0, 260)).join('\n'));
    ok({ grupo: n, codigo, resumen });
  });
});
const cola = Object.entries(GRUPOS), R = [];
await Promise.all(Array.from({ length: 3 }, async () => { while (cola.length) R.push(await correr(cola.shift())); }));
const mal = R.filter((r) => r.codigo).length;
if (process.argv.includes('--guardar')) guardar('regresion.json', { grupos: R, fallan: mal });
process.exitCode = mal ? 1 : 0;
