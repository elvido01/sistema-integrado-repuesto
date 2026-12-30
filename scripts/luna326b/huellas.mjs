// Huellas (sha256, fin de línea LF) de lo que Codex debe revisar en 3.2.6-B. Solo lee. El candado se corre en modo comprobación.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim().split('\n').filter(Boolean), BASE = process.argv[2] || '65b2a77441d6ab7775ae928e3cc047cbce7234f0', DEST = process.argv[3] || 'docs/evidencias/luna326b/huellas.json';
const lista = [...new Set([...git('diff', '--name-only', BASE), ...git('ls-files', '--others', '--exclude-standard'), ...git('ls-files', 'sql/luna_326*')])].filter((f) => !/^\.codex\/|^docs\//.test(f)).sort();
const c = spawnSync('node', ['scripts/candado-sensible.mjs'], { encoding: 'utf8' }), candado = [...new Set([...(c.stdout + c.stderr).matchAll(/^\s+- (\S+)/gm)].map((m) => m[1]))];
writeFileSync(DEST, JSON.stringify({ base: BASE, candado: { bloquea: c.status !== 0, pendientes: candado, aprobado_por_claude: false }, archivos: Object.fromEntries(lista.map((f) => [f, { sha256: createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex'), en_candado: candado.includes(f) }])) }, null, 1) + '\n'); console.log(lista.length, 'archivos;', candado.length, 'en el candado');
