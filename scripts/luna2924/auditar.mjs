// Luna 2.9.2.4 — auditor local del informe para Codex. Sin red, sin IA, sin base: solo archivos y git.
//   node scripts/luna2924/auditar.mjs        → sale 1 si algo no cuadra
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const INF = 'docs/CRM_LUNA_ETAPA_2_9_2_4_AUDITORIA_CODEX.md', E = 'docs/evidencias/luna2924/';
const R = { PASS: 0, FAIL: 0, AVISOS: [], fallos: [] };
const ok = (c, que) => { if (c) R.PASS++; else { R.FAIL++; R.fallos.push(que); } };
const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

const TITULOS = ['Resumen ejecutivo', 'Estado anterior', 'Arquitectura nueva', 'Motor integrado', 'Reglas retiradas o modificadas', 'Protecciones conservadas',
  'Integración GPT-6 Luna', 'Memoria', 'Buscador', 'Familias', 'Fotos', 'TVS', 'Loncin', '8:30', 'Despedidas y horarios', 'Intervenciones', 'Duplicados',
  'Supervisor', '100', '20 inéditas', 'Comparación de motores', 'Resultados de producción', 'Porcentaje alcanzado', 'Canales', 'Costos',
  'Seguridad y permisos', 'Aislamiento', 'Migraciones', 'Funciones y versiones', 'Web publicada', 'Procedimiento de reversión', 'Prueba de reversión',
  'Seguimientos', 'Auditoría diaria', 'Riesgos', 'Plan 3.1', 'Commits y hashes', 'Comandos de solo lectura'];

const md = fs.existsSync(INF) ? fs.readFileSync(INF, 'utf8') : '';
ok(md.length > 0, 'falta el informe');
const encabezados = [...md.matchAll(/^## (\d+)\. (.+)$/gm)].map((m) => [Number(m[1]), m[2].trim()]);
ok(encabezados.length === 38, `el informe tiene ${encabezados.length} secciones, no 38`);
TITULOS.forEach((t, i) => ok(encabezados[i]?.[0] === i + 1 && encabezados[i]?.[1] === t, `sección ${i + 1} debería ser «${t}» y es «${encabezados[i]?.[1]}»`));

// Datos personales y secretos: ni en el informe ni en la evidencia.
const PROHIBIDO = [[/\b(?:809|829|849)[-\s.]?\d{3}[-\s.]?\d{4}\b/, 'teléfono'], [/\b\d{3}-\d{7}-\d\b/, 'cédula'], [/[\w.+-]+@[\w-]+\.[\w.]+/, 'correo'],
  [/sk-[A-Za-z0-9_-]{20,}/, 'clave OpenAI'], [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, 'JWT'], [/sbp_[A-Za-z0-9]{20,}/, 'token de Supabase']];
const archivos = [INF, ...fs.readdirSync(E).filter((f) => f.endsWith('.json')).map((f) => E + f)];
for (const f of archivos) {
  const t = fs.readFileSync(f, 'utf8');
  for (const [re, que] of PROHIBIDO) ok(!re.test(t), `${f}: aparece un ${que}`);
}

// Las cifras del informe salen de la evidencia.
const P = leer(E + 'produccion-estado.json');
ok(!!P, 'falta produccion-estado.json (corre exportar.mjs)');
if (P) {
  const s1 = md.split(/^## 2\. /m)[0];
  ok(s1.includes('`' + P.config?.motor + '`'), 'el resumen no dice el motor configurado');
  if (P.config?.motor === 'controlado') ok(s1.includes(`**${P.config.porcentaje} %**`), 'el resumen no dice el porcentaje configurado');
  ok(s1.includes(`**${Number(P.mensajes_enviados_nuevo ?? 0).toLocaleString('es-DO')}**`), 'el resumen no cuadra con los mensajes enviados por el motor nuevo');
  ok(P.otras_empresas_habilitadas === 0, 'hay otras empresas habilitadas para el motor nuevo');
  ok((P.mensajes_duplicados_nuevo ?? 0) === 0, 'el motor nuevo mandó mensajes duplicados');
  ok((P.avisos_repetidos ?? 0) === 0, 'hay avisos repetidos');
  ok((P.eventos || []).some((e) => e.tipo === 'prueba_reversion'), 'no hay prueba de reversión registrada');
  const edad = (Date.now() - Date.parse(P.consultado)) / 3600e3;
  if (edad > 24) R.AVISOS.push(`produccion-estado.json tiene ${edad.toFixed(1)} h: vuelve a correr exportar.mjs`);
  if (P.config?.motor === 'controlado' || P.config?.motor === 'activo') ok(!/sombra/.test(P.config?.motor), 'config inconsistente');
}
for (const [f, min] of [['migracion-pruebas.json', 100], ['adaptador-pruebas.json', 40], ['produccion-inventario-real.json', 10]]) {
  const j = leer(E + f);
  ok(j && j.FAIL === 0 && j.PASS >= min, `${f}: ${j ? j.PASS + ' PASS / ' + j.FAIL + ' FAIL' : 'no existe'}`);
}

// TVS Stryker: las dos opciones en la evidencia y en el informe, sin códigos en el motor.
const INV = leer(E + 'produccion-inventario-real.json');
ok(INV?.evidencia?.stryker?.vigentes?.length === 2, 'TVS Stryker: no hay dos opciones en la evidencia real');
ok(/¿Buscas solamente el centro o el conjunto completo\?/.test(INV?.evidencia?.stryker?.texto || ''), 'TVS Stryker: falta la pregunta del centro o el conjunto');
const motor = fs.readdirSync('supabase/functions/_shared/luna29').filter((f) => f.endsWith('.mjs') && !/Ficticio/.test(f)).map((f) => fs.readFileSync('supabase/functions/_shared/luna29/' + f, 'utf8')).join('\n');
ok(!/\b00(?:4022|5972)\b/.test(motor), 'el motor tiene códigos de TVS escritos a mano');

// crm-agente: lo que no puede faltar.
const agente = fs.readFileSync('supabase/functions/crm-agente/index.ts', 'utf8');
ok(/luna_prod_motor_para/.test(agente) && /tipo_mensaje === 'comment' \? \{ motor: 'anterior' \}/.test(agente), 'crm-agente sin selector o sin excluir comentarios');
ok(!/OPENAI_API_KEY[^\n]*console\./.test(agente), 'crm-agente imprime la clave');

// Commits citados existen.
for (const h of [...md.matchAll(/^- `([0-9a-f]{7,12}) /gm)].map((m) => m[1])) {
  let existe = false; try { existe = execSync(`git cat-file -t ${h}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'commit'; } catch { existe = false; }
  ok(existe, `commit ${h} citado y no existe`);
}

const pendientes = (md.match(/PENDIENTE/g) || []).length;
if (pendientes) R.AVISOS.push(`${pendientes} punto(s) PENDIENTE en el informe (esperan evidencia real; no son fallos)`);
console.log(`AUDITOR 2.9.2.4: ${R.PASS} PASS, ${R.FAIL} FAIL`);
for (const f of R.fallos) console.log('  ✗', f);
for (const a of R.AVISOS) console.log('  ·', a);
process.exit(R.FAIL ? 1 : 0);
