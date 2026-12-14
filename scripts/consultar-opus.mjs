// Una consulta por ejecución. Solo se envía el texto recibido por stdin.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const pregunta = readFileSync(0, 'utf8').trim();
if (!pregunta || pregunta.length > 16000) throw new Error('Envía entre 1 y 16000 caracteres por stdin.');
const dir = join(homedir(), '.vscode', 'extensions');
const binarios = existsSync(dir) ? readdirSync(dir)
  .filter(nombre => nombre.startsWith('anthropic.claude-code-'))
  .map(nombre => join(dir, nombre, 'resources', 'native-binary', 'claude.exe'))
  .filter(ruta => existsSync(ruta))
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs) : [];
const cli = binarios[0] ?? 'claude';
const resultado = spawnSync(cli, [
  '-p', '--model', 'opus', '--output-format', 'json', '--safe-mode',
  '--tools', '', '--no-session-persistence', '--no-chrome',
], {
  input: pregunta, encoding: 'utf8', cwd: tmpdir(), windowsHide: true,
  timeout: 120000, maxBuffer: 2 ** 20,
});
if (resultado.error) throw resultado.error;
let respuesta;
try {
  respuesta = JSON.parse(resultado.stdout);
} catch {
  throw new Error(resultado.stderr.trim() || 'Claude Code no devolvió JSON.');
}
if (resultado.status !== 0 || respuesta.is_error || !respuesta.result) {
  throw new Error(respuesta.result || resultado.stderr || 'Consulta fallida.');
}
const modelos = Object.keys(respuesta.modelUsage ?? {});
if (!modelos.some(m => m.includes('opus'))) throw new Error('No se pudo verificar Opus: ' + modelos.join(', '));
console.log(JSON.stringify({ modelos, respuesta: respuesta.result }, null, 2));
