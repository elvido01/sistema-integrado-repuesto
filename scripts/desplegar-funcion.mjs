// Desplegar una Edge Function sin que el token pase por ningún lado visible.
//
//   npm run deploy:funcion jarvis-transcribir
//
// >>> POR QUE UN SCRIPT Y NO EL COMANDO A PELO <<<
// La forma corta sería:
//
//     SUPABASE_ACCESS_TOKEN=sbp_... supabase functions deploy jarvis-transcribir
//
// y ahí el token queda en el historial del shell, en la lista de procesos, y
// en cualquier registro de lo que se ejecutó. Aquí entra por el entorno del
// proceso hijo y no aparece en ninguna de las tres.
//
// El CLI de npm de Supabase crashea en Windows; se usa el binario directo
// (ver la nota de siempre sobre supabase-go.exe).

import { spawn } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';
import os from 'os';
import { leerToken } from './secretoLocal.mjs';

const RAIZ = path.resolve(import.meta.dirname, '..');
const PROD = 'zdvxowpuklbypweyqqki';

const funcion = process.argv[2];
if (!funcion) {
  console.error('Uso: node scripts/desplegar-funcion.mjs <nombre-de-la-funcion>');
  process.exit(1);
}

const carpeta = path.join(RAIZ, 'supabase/functions', funcion);
if (!existsSync(carpeta)) {
  console.error(`No existe supabase/functions/${funcion}. ¿Nombre mal escrito?`);
  process.exit(1);
}

const TOKEN = leerToken('SUPABASE_ACCESS_TOKEN');

// El binario del CLI. El wrapper de npm crashea en Windows.
// (23/11/2026) En la otra PC (usuario 'user') vive en ~/supabase-cli/supabase.exe
// (copiado del paquete npm supabase@2.40.7, que sí corre ahí).
const CANDIDATOS = [
  'C:/Users/PC/supabase-cli/supabase-go.exe',
  path.join(os.homedir(), 'supabase-cli', 'supabase.exe'),
  'supabase',
];
const cli = CANDIDATOS.find((c) => c === 'supabase' || existsSync(c)) || 'supabase';

// (30/10/2026) Las funciones de dinero/DGII pasan por el mismo candado que la
// web: si cambiaron sin /code-review aprobado, no se despliegan.
{
  const { spawnSync } = await import('child_process');
  const r = spawnSync(process.execPath, [path.join(RAIZ, 'scripts', 'candado-sensible.mjs'), '--ruta', `supabase/functions/${funcion}/`], { cwd: RAIZ, stdio: 'inherit' });
  if (r.status !== 0) process.exit(1);
}

console.log(`\n  Desplegando ${funcion} a ${PROD}...\n`);

// Lo que venga despues del nombre se le pasa tal cual al CLI. Hace falta
// para --no-verify-jwt: un webhook que recibe de fuera (TikTok, Meta) no
// puede exigir un JWT que el que llama no tiene, y sin esto responde 401 a
// todo y la plataforma da la URL por muerta.
const extras = process.argv.slice(3);

// (10/10/2026) Las que reciben llamadas SIN sesión (webhooks, el receptor de
// la DGII, la escena del Creativo con su permiso de un solo uso...). Se les
// pone --no-verify-jwt solas: redesplegar creativo-escena sin el flag la dejó
// respondiendo 401 y el Creativo salió con la plantilla hasta que se notó.
// Si una función nueva va sin sesión, agrégala aquí.
const SIN_JWT = new Set([
  'cotizar-morla', 'creativo-escena', 'dgii-receptor', 'hermes-publication-bridge',
  'meta-add-ig-tester', 'meta-messages-webhook', 'meta-subscribe-pages',
  'product-image-upload-bridge', 'social-oauth', 'tiktok-legal', 'tiktok-webhook', 'whatsapp-crm-webhook',
  'zernio-webhook', 'whatsapp-oficial',
  'luna-laboratorio', // la llama la base con un boleto de un solo uso; adentro valida boleto o sesión (Luna 2.9.2.3-C)
  'luna-seguimiento', // la llama pg_cron con la llave x-luna-cron (Luna 2.7)
]);
if (SIN_JWT.has(funcion) && !extras.includes('--no-verify-jwt')) {
  extras.push('--no-verify-jwt');
  console.log('  (sin sesión: --no-verify-jwt agregado solo)\n');
}

const hijo = spawn(cli, ['functions', 'deploy', funcion, '--project-ref', PROD, ...extras], {
  cwd: RAIZ,
  // El token va SOLO aquí: ni en el comando, ni en el historial, ni en ps.
  env: { ...process.env, SUPABASE_ACCESS_TOKEN: TOKEN },
  stdio: 'inherit',
  shell: false,
});

hijo.on('error', (e) => {
  console.error(`\n  No se pudo ejecutar el CLI (${cli}): ${e.message}`);
  console.error('  Si no está instalado, se despliega desde el panel de Supabase.\n');
  process.exit(1);
});

hijo.on('exit', (codigo) => {
  console.log(codigo === 0
    ? `\n  ${funcion} desplegada.\n`
    : `\n  Falló el despliegue (código ${codigo}).\n`);
  // (03/12/2026) Capa de evaluación: el agente se mide con el examen fijo.
  if (codigo === 0 && ['crm-agente', 'hermes-sugerir'].includes(funcion)) {
    console.log('  → Corre el examen: Agente IA → Simulador → «Examen». Si la nota baja, este cambio rompió algo.\n');
  }
  process.exit(codigo ?? 1);
});
