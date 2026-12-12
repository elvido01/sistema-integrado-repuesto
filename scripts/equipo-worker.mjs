// ============================================================
// Los agentes del Equipo IA, trabajando
// ------------------------------------------------------------
// Hasta ahora había fichas de puesto y colas vacías. Esto es el
// empleado: toma de su cola, hace lo suyo, y contesta.
//
//   npm run equipo:comercial     el Comercial-Creativo
//   npm run equipo:jarvis        Jarvis por la cola del equipo
//
// >>> OJO CON JARVIS <<<
// Jarvis vive en DOS sitios y solo uno es este. El del widget de
// MotoFlow es la Edge Function motoflow-ai-chat: sincrona, la llama
// el navegador y atiende a cualquiera que entre. Esa NO puede usar
// una suscripcion —no hay cuenta con la que autenticarse— y se
// queda con clave de API.
//
// Este worker es el otro: la cola del Equipo IA, asincrona, en una
// maquina tuya. Aqui si vale la suscripcion. Los dos Jarvis leen la
// misma ficha, asi que pueden tener motores distintos a proposito.
//
// >>> LOS TRES MOTORES <<<
// Los elige la BASE, no este archivo. Se lee la configuración del
// agente en CADA mensaje, así que cambiar de motor es un UPDATE y
// no hace falta reiniciar nada.
//
//   claude_suscripcion  Claude Code en esta máquina, con TU cuenta.
//                       No necesita clave de API.
//   claude              API de Anthropic. Necesita ANTHROPIC_API_KEY.
//   openai              API de OpenAI. Necesita OPENAI_API_KEY.
//
// >>> EL AGENTE TIENE SU PROPIA CUENTA <<<
// Con la suscripción, la cuenta NO sale de la base: sale de la sesión de
// Claude Code de la máquina donde corre esto. Por eso el agente usa un
// directorio aparte —~/.claude-agente— y no el tuyo:
//
//   ~/.claude          la cuenta con la que TÚ trabajas en VS Code
//   ~/.claude-agente   la cuenta que atiende la cola
//
// Así el consumo del agente no se come tu cuota, se ve en qué cuenta va
// el gasto, y cerrar sesión en una no deja muda a la otra. Se prepara una
// sola vez con `npm run equipo:login`.
//
// >>> DÓNDE CORRE ESTO <<<
// Con la suscripción, donde esté Claude Code instalado y con sesión
// iniciada: tu PC o el VPS. No es un servicio en la nube — si la
// máquina está apagada, el trabajo se queda en cola y se VE que se
// queda. Eso es a propósito: mejor parado y visible que contestado
// por otro sin avisar.
//
// >>> LO QUE ESTE PROCESO NO PUEDE HACER <<<
// No publica. No manda mensajes a clientes. No aprueba. No consulta
// MotoFlow — los precios y existencias le llegan verificados por
// Jarvis dentro del payload. Eso no depende de su buena voluntad:
// no tiene ni las credenciales ni las funciones para hacerlo.
// ============================================================

import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { hostname } from 'node:os';
import { writeFile } from 'node:fs/promises';
import { CONFIG_DIR, resolverClaude, entorno, cuenta, comoIniciarSesion } from './claude-agente.mjs';
import { writeFileSync, existsSync } from 'node:fs';
import { ARCHIVO_CLAVE } from './videosIA/elevenlabs.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { montarArte } from './arteCreativo.mjs';
import { estudiarReel } from './estudioReel.mjs';
import { armarReel, escribirGuion } from './armarReel.mjs';
import { armarSemanal } from './armarSemanal.mjs';
import { estudiarVideoSuplidor } from './estudioVideoSuplidor.mjs';
import { armarCierreSuplidor } from './cierreSuplidor.mjs';
import { procesarVideoIA, procesarVoces } from './videosIA/trabajo.mjs';

const RAIZ = path.resolve(import.meta.dirname, '..');
const require_ = createRequire(path.join(RAIZ, 'package.json'));
const { Client } = require_('pg');

try { process.loadEnvFile(path.join(RAIZ, 'scripts/migracion-siif/.env')); } catch { /* opcional */ }

// 'videos_ia' no es un agente: es el turno de la pestaña Videos IA solo
// (sin cola del Equipo, sin Claude). Corre en la PC que tiene la llave de
// ElevenLabs cifrada con DPAPI, que no tiene por qué ser la del Comercial.
const AGENTES_VALIDOS = ['comercial_creativo', 'jarvis', 'hermes', 'videos_ia'];
const AGENTE = process.argv[2] || process.env.EQUIPO_AGENTE || 'comercial_creativo';
if (!AGENTES_VALIDOS.includes(AGENTE)) {
  console.log(`Agente desconocido: ${AGENTE}. Usa uno de: ${AGENTES_VALIDOS.join(', ')}`);
  process.exit(1);
}
const ESPERA_VACIO_MS = Number(process.env.EQUIPO_ESPERA_MS || 8000);
// El comando de Claude Code, configurable: sus banderas pueden cambiar y
// no quiero que eso obligue a editar este archivo. El prompt entra por
// stdin, no como argumento — un copy con el catálogo dentro pasa de largo
// el límite de longitud de la línea de comandos.
const { cmd: CLAUDE_CMD, origen: CLAUDE_ORIGEN } = resolverClaude();
const CLAUDE_ARGS = (process.env.CLAUDE_ARGS || '-p').split(' ').filter(Boolean);

// EQUIPO_DB_URL manda si está puesta: una cadena de conexión completa es
// lo que permite mover el worker a otro rol o a otro pooler sin tocar
// este archivo. Si no está, se arma con las piezas de siempre.
const DSN = process.env.EQUIPO_DB_URL
  ? { connectionString: process.env.EQUIPO_DB_URL, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 15000 }
  : {
    host: process.env.EQUIPO_DB_HOST || 'aws-0-us-east-2.pooler.supabase.com',
    port: 5432,
    database: 'postgres',
    user: process.env.EQUIPO_DB_USER || 'hermes_readonly.zdvxowpuklbypweyqqki',
    password: process.env.HERMES_DB_PASSWORD,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
  };

if (!process.env.EQUIPO_DB_URL && !DSN.password) {
  console.log(`
  Falta la clave de la base.

    $env:HERMES_DB_PASSWORD = "la-clave"          (PowerShell)
    HERMES_DB_PASSWORD=la-clave npm run equipo:comercial   (bash)

  No se guarda en el repo a proposito.
`);
  process.exit(1);
}

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ── La base ────────────────────────────────────────────────────────────
// Una transacción por operación y READ WRITE explícito: el rol es de solo
// lectura por defecto y estas funciones escriben. Eso NO es un permiso que
// falte —`SET TRANSACTION READ WRITE` lo levanta— sino un cinturón: si
// algún día alguien manda un UPDATE suelto fuera de estas funciones, la
// transacción lo rechaza.
//
// >>> POR QUÉ ESTO SE RECONECTA (2026-08-14) <<<
// Antes había UN cliente para toda la vida del proceso, sin reconexión y
// sin oyente de 'error'. El pooler cierra las conexiones ociosas, y el
// worker no se enteraba: latía bien durante horas y de golpe dejaba de
// latir y de tomar trabajo, con el proceso vivo. Desde fuera parecía un
// problema de permisos —la cola no avanzaba y el log se llenaba de
// errores— y no lo era.
//
// Un proceso que sigue en pie sin poder trabajar es peor que uno caído: al
// caído lo levanta el supervisor.
let cli = null;

const conectar = async () => {
  const c = new Client(DSN);
  // Sin este oyente, un corte de conexión tumba el proceso con un error no
  // capturado. Con él, se marca muerto y la siguiente operación reconecta.
  c.on('error', (e) => { log('conexión perdida:', e.message); if (cli === c) cli = null; });
  await c.connect();
  return c;
};

const cliente = async () => {
  if (cli) return cli;
  cli = await conectar();
  return cli;
};

// Errores que significan "esta conexión ya no sirve", no "esta consulta
// está mal". Solo con estos se reintenta: repetir una consulta que falló
// por su propio contenido sería un bucle.
//
// Los dos últimos no son cortes de red: son la conexión en estado sucio
// —transacción abortada, o transacción que se quedó en solo lectura—. Antes
// no estaban, y eran justo los que dejaban al worker mudo para siempre: la
// conexión seguía "viva" para `pg`, así que no se reconectaba nunca y todas
// las consultas siguientes morían igual. Reconectar es lo único que lo cura.
const conexionMuerta = (e) => /terminat|ECONNRESET|EPIPE|ENOTFOUND|ETIMEDOUT|closed|shutdown|not queryable|transaction is aborted|read-only transaction/i
  .test(String(e?.message ?? ''));

// ── UNA SOLA FILA HACIA LA BASE ────────────────────────────────────────
// >>> POR QUÉ ESTO EXISTE (2026-09-01) <<<
// `pg` encola las consultas de un cliente, así que dos `c.query()` sueltos
// no se pisan. Pero una TRANSACCIÓN no es una consulta: son cuatro
// (BEGIN / SET / lo suyo / COMMIT) y entre ellas cabe cualquier otra cosa.
//
// El latido corre en un setInterval de 60 segundos sobre esta misma
// conexión. Si su BEGIN cae mientras el ciclo está dentro de la suya, los
// dos quedan en la MISMA transacción y el `SET TRANSACTION READ WRITE` del
// segundo falla con "must be set before any query". A partir de ahí la
// transacción está abortada y el worker se queda mudo con el proceso en
// pie — que es la peor forma de caerse, porque al caído lo levanta el
// supervisor y a este no lo levanta nadie.
//
// Pasó el 01/09: dejó de tomar trabajo y de latir a las 18:22 y siguió
// respirando una hora larga sin que se notara.
//
// La fila NO abarca al modelo: `claude -p` tarda minutos y no toca la base.
// Solo se serializa lo que habla con Postgres.
let cola = Promise.resolve();
const enFila = (fn) => {
  const turno = cola.then(fn, fn);
  // El .catch mantiene la cadena viva: sin esto, un fallo deja la fila
  // rechazada para siempre y no vuelve a pasar nadie.
  cola = turno.then(() => {}, () => {});
  return turno;
};

const conConexion = async (fn) => {
  for (let intento = 1; intento <= 2; intento += 1) {
    const c = await cliente();
    try {
      return await fn(c);
    } catch (e) {
      if (!conexionMuerta(e) || intento === 2) throw e;
      log('reconectando a la base…');
      try { await c.end(); } catch { /* ya estaba rota */ }
      cli = null;
    }
  }
  throw new Error('inalcanzable');
};

const consultar = (sql, params) => enFila(() => conConexion((c) => c.query(sql, params)));

// BEGIN y SET van DENTRO del try, y esto no es cosmético. Estaban fuera, y
// si `SET TRANSACTION READ WRITE` fallaba no se hacía ROLLBACK: la
// transacción quedaba abierta y abortada, y desde ese momento CUALQUIER
// consulta en esa conexión respondía "current transaction is aborted".
// El worker quedaba mudo para siempre con el proceso en pie — un error de
// un segundo se convertía en una avería permanente.
const escribir = (sql, params) => enFila(() => conConexion(async (c) => {
  try {
    await c.query('BEGIN');
    await c.query('SET TRANSACTION READ WRITE');
    const r = await c.query(sql, params);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    // El ROLLBACK no puede tapar el error original si él mismo falla.
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  }
}));

// ── ¿PUEDE ESCRIBIR DE VERDAD? ─────────────────────────────────────────
// Se comprueba al arrancar y no a la primera tarea. Si la conexión es de
// solo lectura irremediable —una réplica, o un rol al que no se le deja
// subir la transacción— hay que decirlo UNA vez y parar, no descubrirlo
// mil veces en el log mientras la cola se queda quieta.
const comprobarEscritura = async () => {
  const { rows: [r] } = await consultar(
    `SELECT current_user AS rol, pg_is_in_recovery() AS replica`);
  let escribe = false;
  try {
    await conConexion(async (c) => {
      try {
        await c.query('BEGIN');
        await c.query('SET TRANSACTION READ WRITE');
        const { rows: [t] } = await c.query(
          `SELECT current_setting('transaction_read_only') AS ro`);
        escribe = t.ro === 'off';
      } finally {
        await c.query('ROLLBACK').catch(() => {});
      }
    });
  } catch (e) { log('no se pudo comprobar la escritura:', e.message); }

  if (!escribe) {
    console.log(`
  La conexión de la base NO permite escribir.

    rol conectado : ${r.rol}
    ¿es réplica?  : ${r.replica ? 'sí' : 'no'}

  El worker necesita escribir para latir, tomar de la cola y guardar la
  respuesta. ${r.replica
    ? 'Está apuntando a una réplica de solo lectura: hay que usar el endpoint principal.'
    : 'Pon EQUIPO_DB_URL con un rol al que se le permita subir la transacción a escritura.'}

  No arranco: dar vueltas fallando llenaría el log y dejaría la cola
  parada sin que se vea por qué.
`);
    process.exit(1);
  }
  log(`base: ${r.rol} · escritura OK`);
};

// ── Lo que Jarvis consulta DE VERDAD ───────────────────────────────────
// El modelo NO busca: busca el SQL. Jarvis pregunta al catalogo con la
// funcion autorizada y el modelo solo ordena y redacta lo que salio.
//
// Esto no es desconfianza: es que "nunca inventes un precio" escrito en un
// prompt es una peticion, y esto es una garantia. Si la consulta no
// devuelve nada, no hay nada que el modelo pueda inventar porque no tiene
// de donde sacarlo.
const consultarCatalogo = async (texto) => {
  const q = String(texto || '').trim();
  if (!q) return [];
  try {
    const r = await consultar(
      'SELECT codigo, descripcion, marca, precio, existencia, ubicacion '
      + 'FROM hermes.buscar_producto($1, 8, false)', [q]);
    // Se anota qué preguntó y cuánto salió. Las búsquedas del agente son
    // las que vienen en lenguaje de cliente ("algo para que no se
    // recaliente"), justo las que peor resuelve la búsqueda por palabras:
    // sin registro no hay forma de saber cuántas se quedan en nada.
    // Va aparte y con el error tragado — anotar no puede tumbar una
    // respuesta a un cliente.
    escribir('SELECT public.registrar_busqueda($1,$2,$3)', ['agente', q, r.rows.length])
      .catch(() => {});
    return r.rows;
  } catch (e) {
    log('  no se pudo consultar el catalogo:', e.message);
    throw e;   // sin datos NO se contesta: se reporta el fallo
  }
};

const armarPromptJarvis = (cfg, msg, filas) => [
  cfg.persona || 'Eres el especialista de datos de MotoFlow. Devuelves datos verificables, no opiniones.',
  '',
  '## Lo que te pide Hermes',
  msg.summary,
  '',
  '## Lo que devolvio el catalogo AHORA MISMO',
  'Salio de hermes.buscar_producto sobre la base de MotoFlow, en este instante.',
  'Es lo UNICO que existe. No agregues productos, precios ni existencias que no esten aqui.',
  '```json', JSON.stringify(filas, null, 1), '```',
  '',
  '## Como contestar',
  filas.length
    ? 'Devuelve SOLO un JSON: {"resumen":"una linea","productos":[...],"fuente":"hermes.buscar_producto","nota":"..."}. '
      + 'En "productos" copia las filas tal cual, sin cambiar un numero.'
    : 'El catalogo no devolvio nada. Devuelve SOLO: {"resumen":"sin resultados","productos":[],'
      + '"fuente":"hermes.buscar_producto","nota":"que se busco y por que no hubo resultados"}.',
].join('\n');

// ── Las referencias que dejó el dueño ──────────────────────────────────
// El brief las nombra por su imagen_id, no por URL: viven en la base, en
// bytes, porque el creativo entra como rol de base y no tiene sesion con la
// que pedirle nada a Storage.
//
// Dos usos y dos destinos distintos:
//   FONDO  -> se le pasa al montador y la pieza se dibuja encima.
//   ESTILO -> se escribe a disco y se le pone delante para que la MIRE.
//             Con el motor de suscripcion (claude -p) eso significa darle la
//             ruta: sabe abrir imagenes. Con los motores de API todavia no
//             la ve, y por eso la nota del dueño viaja siempre en texto.
const referenciasDe = async (texto) => {
  const refs = [];
  const re = /^·\s*(FONDO|ESTILO)\s+imagen_id=([0-9a-f-]{36})(?:\s+—\s*(.*))?$/gim;
  let m;
  while ((m = re.exec(String(texto || ''))) !== null) {
    refs.push({ uso: m[1].toLowerCase(), id: m[2], nota: (m[3] || '').trim() || null });
  }
  if (!refs.length) return [];
  for (const r of refs) {
    try {
      const q = await consultar('SELECT public.hermes_imagen_ver($1) AS r', [r.id]);
      const d = q.rows[0]?.r;
      if (d?.ok) { r.b64 = d.b64; r.mime = d.mime_type; }
    } catch (e) {
      log(`  no se pudo leer la referencia ${r.id}: ${e.message}`);
    }
  }
  return refs.filter((r) => r.b64);
};

// La de estilo hay que ponerla donde el creativo pueda abrirla.
const dejarEnDisco = (ref) => {
  const ext = ref.mime === 'image/jpeg' ? 'jpg' : ref.mime === 'image/webp' ? 'webp' : 'png';
  const ruta = join(tmpdir(), `referencia-${ref.id}.${ext}`);
  writeFileSync(ruta, Buffer.from(ref.b64, 'base64'));
  return ruta;
};

// ¿Le piden la pieza final o todavía el concepto? Lo dice el encargo. Es la
// diferencia entre describir el arte y montarlo.
const pideArte = (msg) => /ARTE FINAL/i.test(
  String(msg?.payload?.texto || '') + ' ' + String(msg?.peticion || ''));

// ── El prompt del creativo ─────────────────────────────────────────────
// Las políticas se le enseñan como reglas, no se le piden por favor. Y los
// datos van marcados como verificados: es lo único que puede citar.
const armarPrompt = (cfg, msg) => {
  const p = cfg.politicas || {};
  const reglas = [
    p.solo_productos_activos && 'Solo productos activos.',
    p.nunca_inventar_precio_ni_existencia
      && 'NUNCA inventes precio ni existencia. Si un dato no viene abajo, dilo y no lo rellenes.',
    p.promocion_diaria_max_productos
      && `Maximo ${p.promocion_diaria_max_productos} productos por promocion.`,
    p.promocion_un_producto_mayor_a
      && `Prioriza un producto de mas de RD$${p.promocion_un_producto_mayor_a} y otro de mas de RD$${p.promocion_otro_producto_mayor_a}.`,
    p.preferir_promocionables_que_necesitan_empuje && 'Prefiere lo que necesita empuje, no lo que ya sale solo.',
    Array.isArray(p.no_promover_como_principal) && p.no_promover_como_principal.length
      && `No uses como producto principal: ${p.no_promover_como_principal.join(', ')}.`,
    p.no_repetir_propuestos_dias
      && `No repitas productos propuestos en los ultimos ${p.no_repetir_propuestos_dias} dias si hay alternativa.`,
    p.publicar_codigo_interno === false && 'No publiques el codigo interno salvo que te lo pidan.',
    p.exigir_foto_real && 'Exige foto real del producto. Si falta, avisalo como advertencia.',
    p.respetar_zona_segura_9_16 && 'En historias 9:16 respeta la zona segura: nada de texto cortado en los bordes.',
    'No publicas ni envias nada. Entregas un borrador para que lo revisen.',
  ].filter(Boolean);

  const datos = msg.payload && Object.keys(msg.payload).length
    ? JSON.stringify(msg.payload, null, 1)
    : '(no llegaron datos verificados)';

  return [
    cfg.persona || 'Preparas contenido comercial para una tienda de repuestos.',
    '',
    '## Reglas de la empresa',
    ...reglas.map((r) => `- ${r}`),
    '',
    '## Lo que te pide Hermes',
    msg.summary,
    '',
    '## Datos VERIFICADOS por Jarvis',
    'Esto salio de la base de MotoFlow. Es lo unico que puedes citar como precio o existencia.',
    '```json', datos, '```',
    '',
    '## Como contestar',
    'Devuelve SOLO un JSON con esta forma, sin texto alrededor:',
    '{"resumen":"una linea","propuesta":"...","copy":{"whatsapp":"...","instagram":"...","facebook":"..."},',
    ' "canal_sugerido":"...","requerimientos_visuales":["..."],"advertencias":["..."],"estado":"borrador"}',
      ...(pideArte(msg) ? [
      '',
      '## ESTA VEZ MONTAS EL ARTE',
      'Te piden la pieza final, no otro concepto. Ya NO describas como deberia',
      'quedar: decide los valores y el montador la dibuja con ellos.',
      'Anade al JSON un objeto "arte" y pon "estado":"arte".',
      '{"arte":{"titulo":"MAX 3 LINEAS CORTAS","subtitulo":"una linea o null",',
      ' "precio":"400.00","fondo":"#0b1e3a","acento":"#f5a623"}}',
      '- El titulo es lo que se LEE en la pieza, no la descripcion del catalogo.',
      '  Cortalo si hace falta: en un telefono no se lee un renglon de 40 letras.',
      '- fondo y acento en hexadecimal. El acento es el color del precio.',
      '- La foto real, el logo, el telefono y la empresa NO los pones tu: los pone',
      '  el montador con los materiales que te entregaron. No inventes URLs.',
      '- En "copy" entrega, para CADA red, el TITULO y la DESCRIPCION listos para',
      '  copiar y pegar.',
    ] : []),
  ].join('\n');
};

// ── Los motores ────────────────────────────────────────────────────────
const porClaudeCode = (prompt) => new Promise((resolve, reject) => {
  // entorno() lleva CLAUDE_CONFIG_DIR: contesta la cuenta DEL AGENTE, no la
  // que tengas abierta en VS Code.
  const hijo = spawn(CLAUDE_CMD, CLAUDE_ARGS, {
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    env: entorno(),
  });
  let salida = '', err = '';
  hijo.stdout.on('data', (d) => { salida += d; });
  hijo.stderr.on('data', (d) => { err += d; });
  hijo.on('error', (e) => reject(new Error(
    `No se pudo ejecutar "${CLAUDE_CMD}": ${e.message}. `
    + 'Instala Claude Code en esta maquina, o apunta CLAUDE_CMD a su ruta.')));
  hijo.on('close', (code) => {
    // Claude Code escribe sus quejas —limite de uso, sesion caducada, una
    // bandera que ya no existe— por STDOUT, no por stderr. Guardando solo
    // stderr el fallo llegaba a la pantalla del dueño como "codigo 1:" y
    // dos puntos: un error que no dice nada cuesta mas que no tenerlo,
    // porque parece que ya lo estas mirando.
    if (code !== 0) {
      const dijo = (err.trim() || salida.trim() || '(no dijo nada)').slice(0, 400);
      return reject(new Error(`Claude Code salio con codigo ${code}: ${dijo}`));
    }
    resolve(salida.trim());
  });
  hijo.stdin.write(prompt);
  hijo.stdin.end();
});

// `imagenes` son las referencias de estilo del dueño. Las dos APIs saben
// mirar, pero cada una pide el bloque a su manera; sin esto, cambiar de motor
// costaba perder la referencia visual y quedarse solo con la nota escrita.
const porApi = async (cfg, prompt, imagenes = []) => {
  if (cfg.proveedor === 'claude') {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('Falta ANTHROPIC_API_KEY para el proveedor "claude".');
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.modelo || 'claude-haiku-4-5-20251001',
        max_tokens: cfg.max_tokens || 800,
        temperature: Number(cfg.temperatura ?? 0.6),
        messages: [{
          role: 'user',
          content: imagenes.length
            ? [...imagenes.map((im) => ({
                type: 'image',
                source: { type: 'base64', media_type: im.mime || 'image/png', data: im.b64 },
              })), { type: 'text', text: prompt }]
            : prompt,
        }],
      }),
    });
    if (!r.ok) throw new Error(`Anthropic ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const d = await r.json();
    return (d.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  }

  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('Falta OPENAI_API_KEY para el proveedor "openai".');
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: cfg.modelo || 'gpt-4o-mini',
      max_tokens: cfg.max_tokens || 800,
      temperature: Number(cfg.temperatura ?? 0.6),
      messages: [{
        role: 'user',
        content: imagenes.length
          ? [{ type: 'text', text: prompt },
             ...imagenes.map((im) => ({
               type: 'image_url',
               image_url: { url: `data:${im.mime || 'image/png'};base64,${im.b64}` },
             }))]
          : prompt,
      }],
    }),
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const d = await r.json();
  return d.choices?.[0]?.message?.content || '';
};

// El modelo devuelve texto; a veces con la valla de markdown alrededor. Si
// no es JSON válido no se descarta: se entrega como texto y se marca. Que
// el borrador llegue mal formado es un problema; que se pierda, dos.
const leerRespuesta = (texto) => {
  const limpio = String(texto || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return { ok: true, datos: JSON.parse(limpio) }; }
  catch { return { ok: false, datos: { resumen: limpio.slice(0, 200), texto: limpio, estado: 'borrador', formato: 'texto_libre' } }; }
};

// ── LOS REELS MODELO ──────────────────────────────────────────────────
// (04/10/2026) "Estilo de tus reels": el dueño pega enlaces de reels que le
// gustan y aquí, con la cola vacía, se estudian uno a uno y se guarda su
// receta (sql/equipo_reels_modelo.sql, scripts/estudioReel.mjs). Solo el
// Comercial-Creativo y a lo sumo uno por minuto: un reel tarda de uno a tres
// minutos y la cola de encargos manda.
let ultimoReel = 0;
const estudiarReelPendiente = async () => {
  if (AGENTE !== 'comercial_creativo' || Date.now() - ultimoReel < 60_000) return;
  ultimoReel = Date.now();
  let reel;
  try {
    reel = (await escribir('SELECT hermes.equipo_reel_tomar() AS r')).rows[0]?.r;
  } catch (e) { log('reels: no se pudo mirar la cola:', e.message); return; }
  if (!reel) return;
  log(`reel modelo ${reel.url} (intento ${reel.intento})`);

  const { rows: [{ cfg: actual }] } = await consultar(
    'SELECT hermes.equipo_agente_config($1) AS cfg', [AGENTE]);
  const c = { ...actual, max_tokens: 2500, temperatura: 0.2 };
  // Mirar las tomas: por API van dentro del mensaje; con la suscripción van
  // como archivos que Claude Code abre. Si la suscripción no está, OpenAI.
  const pensar = async (prompt, tomas) => {
    if (actual.proveedor === 'claude_suscripcion') {
      try {
        const lista = tomas.map((t) => `· ${t.ruta} (segundo ${t.seg})`).join('\n');
        return await porClaudeCode(
          `${prompt}\n\nLas tomas están en estos archivos. ÁBRELAS y MÍRALAS antes de escribir:\n${lista}`);
      } catch (e) {
        if (!process.env.OPENAI_API_KEY) throw e;
        log('  la suscripción no respondió; estudio por OpenAI');
        return porApi({ ...c, proveedor: 'openai', modelo: 'gpt-4o' }, prompt, tomas);
      }
    }
    return porApi(c, prompt, tomas);
  };

  try {
    const est = await estudiarReel({ url: reel.url, nota: reel.nota_dueno, pensar, log });
    await escribir('SELECT hermes.equipo_reel_guardar($1,$2::jsonb,$3,$4,$5,$6) AS r',
      [reel.id, JSON.stringify(est.receta), est.formato, est.titulo, est.duracion, est.miniatura]);
    log(`  receta guardada: ${est.formato} · ${est.titulo || ''}`);
  } catch (e) {
    log('  no se pudo estudiar el reel:', e.message);
    await escribir('SELECT hermes.equipo_reel_error($1,$2)', [reel.id, e.message]).catch(() => {});
  }
};

// ── LOS REELS CON GUION APROBADO ──────────────────────────────────────
// (04/10/2026) El dueño revisó y corrigió el guion en el Paso 2 y pulsó
// "Hacer el reel" (sql/reels_con_guion_aprobado.sql). Aquí se generan las
// tomas y la voz con ESE guion. Va antes que los estudios: el dueño espera.
const armarReelPedido = async () => {
  if (AGENTE !== 'comercial_creativo') return;
  let ped;
  try {
    ped = (await escribir('SELECT hermes.equipo_reel_pedido_tomar() AS r')).rows[0]?.r;
  } catch (e) { log('reels pedidos: no se pudo mirar la cola:', e.message); return; }
  if (!ped) return;
  log(`reel pedido ${ped.id} (intento ${ped.intento}) · ${ped.para?.producto?.descripcion || ''}`);

  const permiso = async (formato) => {
    const p = await escribir('SELECT hermes.equipo_reel_pedido_permiso($1,$2) AS r', [ped.id, formato]);
    const r = p.rows[0].r;
    if (!r?.ok) throw new Error(r?.motivo || 'sin permiso');
    return r;
  };
  const pedirToma = async ({ toma }) => {
    const pm = await permiso('toma');
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), 170_000);
    try {
      const r = await fetch(pm.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-permiso-escena': pm.token },
        body: JSON.stringify({ foto_url: ped.foto_url, toma, acento: '#f5a623' }),
        signal: corte.signal,
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok || !j.b64) throw new Error(j?.error || `HTTP ${r.status}`);
      log(`  toma: US$${j.cost_usd}`);
      return Buffer.from(j.b64, 'base64');
    } finally { clearTimeout(reloj); }
  };
  const subirVideo = async (bytes) => {
    const pm = await permiso('video');
    const r = await fetch(pm.url, {
      method: 'POST', headers: { 'Content-Type': 'video/mp4', 'x-permiso-escena': pm.token }, body: bytes,
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok || !j.url) throw new Error(j?.error || `HTTP ${r.status}`);
    return j.url;
  };

  try {
    const reel = await armarReel({ para: ped.para, guion: ped.guion, logoUrl: ped.logo_url,
      telefono: ped.telefono, empresa: ped.empresa, raiz: RAIZ, pedirToma, subirVideo, log,
      pensar: async () => { throw new Error('el guion ya viene aprobado'); } });
    await escribir('SELECT hermes.equipo_reel_pedido_listo($1,$2,$3,$4::jsonb,$5::jsonb)',
      [ped.id, reel.video_url, reel.duracion, JSON.stringify(reel.avisos || []), JSON.stringify(reel.guion)]);
    log(`  reel listo: ${reel.video_url}`);
  } catch (e) {
    log('  no se pudo armar el reel pedido:', e.message);
    await escribir('SELECT hermes.equipo_reel_pedido_error($1,$2)', [ped.id, e.message]).catch(() => {});
  }
};

// ── PIEZAS DE LA SEMANA ───────────────────────────────────────────────
// (01/11/2026) El video horizontal del fin de semana con las piezas
// publicadas (sql/piezas_de_la_semana.sql, scripts/armarSemanal.mjs). La
// base decide cuándo toca (viernes a la hora puesta, o "Armar ahora" en
// Equipo IA); aquí se arma y se sube. Lo aprueba el dueño antes de salir.
let ultimoSemanalDia = 0;
const semanalDelDia = async () => {
  if (AGENTE !== 'comercial_creativo' || Date.now() - ultimoSemanalDia < 5 * 60_000) return;
  ultimoSemanalDia = Date.now();
  try {
    const r = (await escribir('SELECT hermes.equipo_semanal_todos() AS r')).rows[0]?.r || [];
    for (const x of r) log(`piezas de la semana (${x.tenant}): preparado ${x.id}`);
  } catch (e) { log('piezas de la semana: no se pudo mirar si toca:', e.message); }
};

const armarSemanalPendiente = async () => {
  if (AGENTE !== 'comercial_creativo') return;
  let sem;
  try {
    sem = (await escribir('SELECT hermes.equipo_semanal_tomar() AS r')).rows[0]?.r;
  } catch (e) { log('piezas de la semana: no se pudo mirar la cola:', e.message); return; }
  if (!sem) return;
  log(`piezas de la semana ${sem.id} (intento ${sem.intento}) · ${sem.piezas?.length || 0} piezas`);

  const subirVideo = async (bytes) => {
    const p = (await escribir('SELECT hermes.equipo_semanal_permiso($1) AS r', [sem.id])).rows[0].r;
    if (!p?.ok) throw new Error(p?.motivo || 'sin permiso');
    const r = await fetch(p.url, {
      method: 'POST', headers: { 'Content-Type': 'video/mp4', 'x-permiso-escena': p.token }, body: bytes,
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok || !j.url) throw new Error(j?.error || `HTTP ${r.status}`);
    return j.url;
  };

  try {
    const v = await armarSemanal({ semanal: sem, raiz: RAIZ, subirVideo, log });
    await escribir('SELECT hermes.equipo_semanal_listo($1,$2,$3,$4::jsonb,$5::jsonb)',
      [sem.id, v.video_url, v.duracion, JSON.stringify(v.avisos || []), JSON.stringify(v.guion)]);
    log(`  piezas de la semana listo: ${v.video_url}`);
  } catch (e) {
    log('  no se pudo armar piezas de la semana:', e.message);
    await escribir('SELECT hermes.equipo_semanal_error($1,$2)', [sem.id, e.message]).catch(() => {});
  }
};

// ── LOS VIDEOS DEL SUPLIDOR ───────────────────────────────────────────
// (04/10/2026) "Lo que anuncia tu suplidor": el dueño pega el reel de Pedro
// Racing y aquí se averigua qué pieza es (sql/videos_del_suplidor.sql). Igual
// que los reels modelo: con la cola vacía, a lo sumo uno por minuto.
let ultimoVideoSup = 0;
const estudiarVideoSuplidorPendiente = async () => {
  if (AGENTE !== 'comercial_creativo' || Date.now() - ultimoVideoSup < 60_000) return;
  ultimoVideoSup = Date.now();
  let v;
  try {
    v = (await escribir('SELECT hermes.equipo_video_sup_tomar() AS r')).rows[0]?.r;
  } catch (e) { log('videos del suplidor: no se pudo mirar la cola:', e.message); return; }
  if (!v) return;
  log(`video del suplidor ${v.url} (intento ${v.intento})`);

  const { rows: [{ cfg: actual }] } = await consultar(
    'SELECT hermes.equipo_agente_config($1) AS cfg', [AGENTE]);
  const c = { ...actual, max_tokens: 800, temperatura: 0.1 };
  const pensar = async (prompt, tomas) => {
    if (actual.proveedor === 'claude_suscripcion') {
      try {
        const lista = tomas.map((t) => `· ${t.ruta}`).join('\n');
        return await porClaudeCode(`${prompt}\n\nLas imágenes están en estos archivos. ÁBRELAS y MÍRALAS:\n${lista}`);
      } catch (e) {
        if (!process.env.OPENAI_API_KEY) throw e;
        return porApi({ ...c, proveedor: 'openai', modelo: 'gpt-4o' }, prompt, tomas);
      }
    }
    return porApi(c, prompt, tomas);
  };

  try {
    const r = await estudiarVideoSuplidor({ url: v.url, pensar, log });
    const g = await escribir('SELECT hermes.equipo_video_sup_guardar($1,$2,$3,$4::jsonb,$5,$6,$7) AS r',
      [v.id, r.pieza, r.busqueda, JSON.stringify(r.detalles), r.cuenta, r.texto, r.miniatura]);
    log(`  es: ${r.pieza} · ${g.rows[0]?.r?.candidatos ?? 0} candidata(s) en el catálogo`);
  } catch (e) {
    log('  no se pudo estudiar el video del suplidor:', e.message);
    await escribir('SELECT hermes.equipo_video_sup_error($1,$2)', [v.id, e.message]).catch(() => {});
  }
};

// ── EL VIDEO DEL SUPLIDOR CON NUESTRO CIERRE ─────────────────────────
// (02/12/2026) «Usar su video» (sql/video_suplidor_con_cierre.sql): se baja el
// reel, se le pega al final el logo entrando despacio + "DISPONIBLE EN
// <EMPRESA>" con voz, y se sube por creativo-escena con un permiso de un uso.
let ultimoCierre = 0;
const armarCierrePendiente = async () => {
  if (AGENTE !== 'comercial_creativo' || Date.now() - ultimoCierre < 30_000) return;
  ultimoCierre = Date.now();
  let v;
  try {
    v = (await escribir('SELECT hermes.equipo_video_sup_cierre_tomar() AS r')).rows[0]?.r;
  } catch (e) { log('cierre del suplidor: no se pudo mirar la cola:', e.message); return; }
  if (!v) return;
  log(`cierre del suplidor ${v.url} (intento ${v.intento})`);
  try {
    const r = await armarCierreSuplidor({ url: v.url, empresa: v.empresa, logoUrl: v.logo_url, log });
    const p = (await escribir('SELECT hermes.equipo_video_sup_permiso($1) AS r', [v.id])).rows[0]?.r;
    if (!p?.ok) throw new Error(p?.motivo || 'la base no dio permiso para subir el video');
    const sub = await fetch(p.url, { method: 'POST', headers: { 'Content-Type': 'video/mp4', 'x-permiso-escena': p.token }, body: r.mp4 });
    const j = await sub.json().catch(() => null);
    if (!sub.ok || !j?.ok || !j.url) throw new Error(j?.error || `subida HTTP ${sub.status}`);
    const g = (await escribir('SELECT hermes.equipo_video_sup_cierre_guardar($1,$2) AS r', [v.id, j.url])).rows[0]?.r;
    log(g?.ok ? `  listo: ${j.url}` : `  subido pero ya no se esperaba (lo quitaron o se reintentó): ${j.url}`);
  } catch (e) {
    log('  no se pudo armar el cierre:', e.message);
    await escribir('SELECT hermes.equipo_video_sup_cierre_error($1,$2)', [v.id, e.message]).catch(() => {});
  }
};

// ── VIDEOS IA (12/12/2026) ───────────────────────────────────────────
// Pestaña Videos IA (sql/videos_ia.sql): la voz con ElevenLabs (llave cifrada
// en esta PC) y el MP4 de la plantilla «Repuestos iluminados». Uno por vuelta.
// Si la base aún no tiene las funciones (SQL sin aplicar), se calla y sigue.
let ultimoVideoIA = 0;
let videosIAApagado = false;
// Solo la máquina con la llave toma trabajos: otra los tomaría para fallar.
const videosIAAqui = (AGENTE === 'videos_ia' || AGENTE === 'comercial_creativo')
  && (!!process.env.ELEVENLABS_API_KEY || existsSync(ARCHIVO_CLAVE));
const videosIAPendientes = async () => {
  if (!videosIAAqui || videosIAApagado || Date.now() - ultimoVideoIA < 20_000) return;
  ultimoVideoIA = Date.now();
  try {
    await procesarVoces({ escribir, log });
    await procesarVideoIA({ escribir, log });
  } catch (e) {
    if (/videos_ia_\w+.*does not exist|no existe/i.test(e.message)) {
      videosIAApagado = true;
      log('Videos IA: la base todavía no tiene sql/videos_ia.sql; no se mira más hasta reiniciar.');
    } else log('Videos IA: no se pudo mirar la cola:', e.message);
  }
};

// ── El ciclo ───────────────────────────────────────────────────────────
let corriendo = true;
process.on('SIGINT', () => { corriendo = false; log('parando…'); });

await comprobarEscritura();
log(`worker de ${AGENTE} conectado`);

if (AGENTE === 'videos_ia') {
  if (!videosIAAqui) {
    log(`Videos IA: esta PC no tiene la llave de ElevenLabs (${ARCHIVO_CLAVE}).`);
    process.exit(1);
  }
  log('Videos IA: mirando la cola cada 20 s (Ctrl+C para parar).');
  while (corriendo) {
    await videosIAPendientes();
    await new Promise((s) => setTimeout(s, 5000));
  }
  process.exit(0);
}

const { rows: [{ cfg }] } = await consultar(
  'SELECT hermes.equipo_agente_config($1) AS cfg', [AGENTE]);
if (!cfg) { log('ese agente no esta registrado. Corre sql/equipo_ia.sql.'); process.exit(1); }
log(`motor: ${cfg.proveedor}${cfg.modelo ? ' · ' + cfg.modelo : ''}`);

// ── Con qué cuenta va a contestar ──────────────────────────────────────
// Se dice al arrancar y no se deduce después. La cuenta no está en la base
// —sale de la sesión de esta máquina— así que si no se imprime aquí, no
// hay ningún sitio donde mirarla.
//
// Y se comprueba ANTES de tomar trabajo: sin sesión, cada mensaje se
// tomaría solo para fallar, gastando un intento cada vez.
let cuentaClaude = null;
if (cfg.proveedor === 'claude_suscripcion') {
  log(`claude: ${CLAUDE_CMD} (${CLAUDE_ORIGEN})`);
  log(`casa:   ${CONFIG_DIR}`);
  const c = cuenta(CLAUDE_CMD);
  if (!c.ok) {
    log(`sin sesion de Claude para el agente. ${c.motivo || ''}`);
    console.log(comoIniciarSesion());
    if (cli) await cli.end().catch(() => {});
    process.exit(1);
  }
  log(`cuenta: ${c.email}${c.plan ? ' · ' + c.plan : ''}`);
  cuentaClaude = c;
}

// ── El latido ──────────────────────────────────────────────────────────
// La pantalla no puede saber sola si hay alguien atendiendo ni con qué
// cuenta: eso vive en esta máquina. Se lo decimos nosotros, cada minuto.
//
// Sin esto, guardar "Suscripción de Claude" en el módulo es una promesa
// sin comprobante — se ve el motor elegido y no se ve si contesta alguien.
// >>> Y UNA SEÑAL LOCAL, PARA EL VIGILANTE <<<
// Un vigilante que solo comprueba que el proceso existe no sirve: lo que
// pasó el 14/08 fue justo eso — proceso en pie, conexión muerta, cola
// parada dos horas y todos los PID correctos.
//
// Este archivo se toca SOLO si la base confirmó el latido. Así su fecha
// prueba el camino entero: conexión viva, transacción en escritura y
// función ejecutada. Si no cambia en varios minutos, el worker está mudo
// aunque respire, y hay que reiniciarlo.
//
// Se hace por archivo y no consultando la base para que el vigilante no
// necesite credenciales: un script de arranque con la clave de la base
// encima es superficie de ataque a cambio de nada.
const ARCHIVO_LATIDO = process.env.EQUIPO_LATIDO_FILE
  || path.join(RAIZ, `.latido-${AGENTE}`);

const latir = async () => {
  const cfgAhora = await consultar('SELECT hermes.equipo_agente_config($1) AS cfg', [AGENTE])
    .then((r) => r.rows[0]?.cfg).catch(() => null);
  try {
    await escribir('SELECT hermes.equipo_latido($1,$2,$3,$4,$5,$6,$7)', [
      AGENTE,
      cuentaClaude?.email || null,
      cuentaClaude?.plan || null,
      hostname(),
      cfgAhora?.proveedor || cfg.proveedor,
      cfgAhora?.modelo || cfg.modelo || null,
      process.version,
    ]);
    await writeFile(ARCHIVO_LATIDO, `${new Date().toISOString()}\n`).catch(() => {});
  } catch (e) {
    // A propósito NO se toca el archivo: que se quede viejo es la señal.
    log('no se pudo latir:', e.message);
  }
};

await latir();
const latido = setInterval(() => { latir(); }, 60 * 1000);

// >>> LAS 3 DEL DÍA <<<
// (05/10/2026) Publicación diaria con Hermes: cada 5 minutos se pregunta a la
// base si a alguna empresa encendida ya le toca (pasada su hora y sin las de
// hoy). La base elige una pieza por rango de precio y la encarga sin
// descuento; el dueño la aprueba en el Paso 2 (sql/publicacion_automatica_hermes.sql).
let ultimoAutoDia = 0;
const autoDelDia = async () => {
  if (AGENTE !== 'comercial_creativo' || Date.now() - ultimoAutoDia < 5 * 60_000) return;
  ultimoAutoDia = Date.now();
  try {
    const r = (await escribir('SELECT hermes.equipo_auto_del_dia_todos() AS r')).rows[0]?.r || [];
    for (const x of r) {
      const elegidas = (x.r?.elegidas || []).map((e) => `${e.rango}: ${e.pieza || '(sin candidata)'}`).join(' · ');
      if (elegidas) log(`publicación del día (${x.tenant}): ${elegidas}`);
    }
  } catch (e) { log('publicación del día: no se pudo:', e.message); }
};

while (corriendo) {
  let msg;
  try {
    const r = await escribir('SELECT * FROM hermes.equipo_tomar($1, 1)', [AGENTE]);
    msg = r.rows[0];
  } catch (e) { log('error tomando de la cola:', e.message); await new Promise((s) => setTimeout(s, 15000)); continue; }

  await autoDelDia();
  await semanalDelDia();
  if (!msg) {
    await armarReelPedido();
    await armarSemanalPendiente();
    await estudiarReelPendiente();
    await estudiarVideoSuplidorPendiente();
    await armarCierrePendiente();
    await videosIAPendientes();
    await new Promise((s) => setTimeout(s, ESPERA_VACIO_MS));
    continue;
  }

  log(`tomado ${msg.id} · ${msg.summary}`);

  // Se relee en cada mensaje: cambiar de motor no exige reiniciar.
  const { rows: [{ cfg: actual }] } = await consultar(
    'SELECT hermes.equipo_agente_config($1) AS cfg', [AGENTE]);

  // Renovar mientras piensa. El arrendamiento es de 15 min y una promo con
  // copy y concepto de arte puede pasarse.
  const renovar = setInterval(() => {
    escribir('SELECT hermes.equipo_renovar($1,$2)', [msg.id, msg.claim_token])
      .catch((e) => log('no se pudo renovar:', e.message));
  }, 5 * 60 * 1000);

  try {
    let prompt;
    if (AGENTE === 'jarvis') {
      // El texto de la consulta sale del payload si Hermes lo mando
      // explicito; si no, del resumen de la peticion.
      const busca = msg.payload?.consulta || msg.payload?.texto || msg.summary;
      const filas = await consultarCatalogo(busca);
      log(`  catalogo: ${filas.length} resultado(s)`);
      prompt = armarPromptJarvis(actual, msg, filas);
    } else {
      prompt = armarPrompt(actual, msg);
    }

    // Las referencias del dueño. Se resuelven ANTES de pensar: la de estilo
    // tiene que estar delante del creativo cuando decide, no despues.
    const refs = AGENTE === 'jarvis' ? []
      : await referenciasDe(String(msg.payload?.texto || msg.peticion || ''));
    const fondoRef = refs.find((r) => r.uso === 'fondo') || null;
    const estiloRefs = refs.filter((r) => r.uso === 'estilo');
    if (refs.length) log(`  referencias: ${refs.map((r) => r.uso).join(', ')}`);

    if (estiloRefs.length && actual.proveedor === 'claude_suscripcion') {
      const lineas = estiloRefs.map((r) => {
        const ruta = dejarEnDisco(r);
        return `· ${ruta}${r.nota ? ` — ${r.nota}` : ''}`;
      });
      prompt += ['', '## LA REFERENCIA QUE DEJO EL DUEÑO',
        'Abre estos archivos y MIRALOS antes de decidir nada. Es el liston:',
        ...lineas,
        'Imita su estructura y su aire (jerarquia, contraste, donde pesa cada',
        'cosa). NO imites su producto ni copies sus textos.'].join('\n');
    } else if (estiloRefs.length) {
      // Por API la imagen viaja dentro del propio mensaje, asi que aqui solo
      // hace falta decirle QUE mirar: la nota del dueño es lo que el pixel
      // no dice.
      prompt += ['', '## LA REFERENCIA QUE DEJO EL DUEÑO',
        'Va adjunta a este mensaje. MIRALA: es el liston. Imita su estructura',
        'y su aire, no su producto ni sus textos.',
        ...estiloRefs.map((r) => `· ${r.nota || 'sin nota del dueño'}`)].join('\n');
    }

    // ── EL RESPALDO ───────────────────────────────────────────────
    // El 31/08 una factura sin pagar dejó la suscripción en pausa y con ella
    // el marketing entero: el creativo gastó sus tres intentos y el trabajo
    // murió. Hacer que el dueño cambie el motor a mano cada vez que eso pase
    // es pedirle que vigile una tuberia.
    //
    // Si la suscripcion no esta disponible y hay clave de API, se contesta
    // igual y se DICE con que. Nunca en silencio: el borrador llega marcado
    // con el motor que lo escribio, porque uno cuesta por token y el otro no.
    let bruto;
    let motorUsado = actual.proveedor;

    if (actual.proveedor === 'claude_suscripcion') {
      try {
        bruto = await porClaudeCode(prompt);
      } catch (e) {
        const respaldo = process.env.ANTHROPIC_API_KEY ? 'claude'
          : process.env.OPENAI_API_KEY ? 'openai' : null;
        // Solo se cae al respaldo por fallos de ACCESO. Si Claude Code
        // revienta por otra cosa, que se vea: taparlo con la API costaria
        // dinero y escondería una averia de verdad.
        const esAcceso = /subscription|organization|logged ?in|log ?in|auth|usage limit|rate limit|paused/i
          .test(String(e?.message || ''));
        if (!respaldo || !esAcceso) throw e;
        log(`  la suscripcion no responde; sigo por API ${respaldo}`);
        log(`  motivo: ${String(e.message).slice(0, 160)}`);
        bruto = await porApi({ ...actual, proveedor: respaldo, modelo: null }, prompt, estiloRefs);
        motorUsado = `${respaldo} (respaldo: la suscripcion no estaba disponible)`;
      }
    } else {
      bruto = await porApi(actual, prompt, estiloRefs);
    }

    const { ok, datos } = leerRespuesta(bruto);
    if (!ok) log('  (contesto en texto libre, no JSON — se entrega igual)');

    // ── EL MONTAJE ────────────────────────────────────────────────
    // Él decide (título, colores, precio); esto solo dibuja con la foto y
    // el logo que le entregaron. Si falla, se entrega el borrador SIN arte
    // y se dice por qué: quedarse sin pieza es un contratiempo, perder el
    // trabajo entero por no poder dibujarla es una avería.
    if (datos && datos.arte && typeof datos.arte === 'object') {
      try {
        const texto = String(msg.payload?.texto || msg.peticion || '');
        const urls = texto.match(/https?:\/\/[^\s"']+\.(?:png|jpe?g|webp)/gi) || [];
        const fotoUrl = urls.find((u) => !/logo/i.test(u)) || null;
        const logoUrl = urls.find((u) => /logo/i.test(u)) || null;
        // (01/11/2026) Aquí había dos caracteres de retroceso (0x08) en vez
        // de \b: el teléfono no se encontraba nunca y los reels salían sin él.
        const tel = (texto.match(/\b\d{3}-\d{3}-\d{4}\b/) || [])[0] || null;
        // (01/11/2026) La pieza y el objetivo, del texto del encargo, para el
        // estilo catálogo (franja con tipo, moto, código y precio exactos).
        const mp = texto.match(/·\s*(.+?)\s*\(código\s*([^)]+)\)\.\s*Precio de catálogo:\s*RD\$\s*([\d,]+(?:\.\d+)?)/i);
        const producto = mp ? { descripcion: mp[1].trim(), codigo: mp[2].trim(), precio: Number(mp[3].replace(/,/g, '')) } : null;
        const mo = texto.match(/OBJETIVO DE ESTA PIEZA:\s*([A-ZÁÉÍÓÚÑ]+)/i);
        const objetivo = !mo ? null : /^CONVERS/i.test(mo[1]) ? 'interaccion' : /^EDUC/i.test(mo[1]) ? 'educativo' : 'venta';
        const emp = (texto.match(/Empresa:\s*(.+)/i) || [])[1]?.trim() || null;

        // Si GPT Image no pudo y se usó la plantilla, se dice: el dueño tiene
        // que saber por qué esa pieza salió más sencilla.
        const avisosArte = [];

        // >>> LA ESCENA, POR EL PUENTE DE LA CASA <<<
        // No se llama a OpenAI desde aquí: la escena la genera la Edge
        // Function creativo-escena con la clave de Supabase (el dueño pidió
        // "utiliza esa misma ruta") y la anota con su costo. Este proceso solo
        // pide a la base un permiso de un solo uso, atado al encargo que tiene
        // tomado, y llama con él.
        const pedirEscena = async ({ formato, ...resto }) => {
          const p = await escribir('SELECT hermes.equipo_permiso_escena($1,$2,$3) AS r',
            [msg.id, msg.claim_token, formato]);
          const permiso = p.rows[0].r;
          if (!permiso?.ok) throw new Error(permiso?.motivo || 'la base no dio permiso para la escena');
          // Una imagen en calidad media tarda de medio minuto a minuto y medio.
          const corte = new AbortController();
          const reloj = setTimeout(() => corte.abort(), 170_000);
          try {
            const r = await fetch(permiso.url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-permiso-escena': permiso.token },
              body: JSON.stringify(resto),
              signal: corte.signal,
            });
            const j = await r.json().catch(() => null);
            if (!r.ok || !j?.ok || !j.b64) throw new Error(j?.error || `HTTP ${r.status}`);
            log(`  escena ${formato}: US$${j.cost_usd}${j.formato_anuncio ? ` · estilo ${j.formato_anuncio}${j.formato_motivo ? ` (${j.formato_motivo})` : ''}` : ''}`);
            const escena = Buffer.from(j.b64, 'base64');
            escena.formatoAnuncio = j.formato_anuncio || null;
            escena.catalogoLineas = j.catalogo_lineas || null;
            return escena;
          } finally {
            clearTimeout(reloj);
          }
        };
        const guardar = async (formato) => {
          const { png, aviso } = await montarArte({
            ...datos.arte, foto_url: fotoUrl, logo_url: logoUrl,
            telefono: tel, empresa: emp, formato, producto, objetivo,
            // El fondo NO lo elige el modelo: lo eligio el dueño al subirlo.
            fondo_b64: fondoRef ? fondoRef.b64 : null,
          }, { pedirEscena });
          const r = await escribir(
            'SELECT hermes.equipo_guardar_arte($1,$2,$3,$4,$5) AS r',
            [msg.id, msg.claim_token, png.toString('base64'), 'image/png', `arte-${formato}.png`]);
          const res = r.rows[0].r;
          if (!res?.ok) throw new Error(res?.motivo || 'no se pudo guardar el arte');
          log(`  arte ${formato}: ${(png.length / 1024).toFixed(0)} KB${aviso ? ` (plantilla de respaldo: ${aviso})` : ''}`);
          if (aviso && !avisosArte.includes(aviso)) avisosArte.push(aviso);
          return res.imagen_id;
        };

        datos.arte_imagen_id = await guardar('feed');
        datos.arte_historia_id = await guardar('historia');
        datos.estado = 'arte';
        if (avisosArte.length) {
          datos.advertencias = [...(datos.advertencias || []), ...avisosArte];
        }

        // ── EL GUION DEL REEL (04/10/2026) ────────────────────────
        // Solo el guion: el dueño lo revisa y corrige en el Paso 2 y el reel
        // se arma cuando él pulsa "Hacer el reel" (equipo_reels_pedidos). Así
        // no se gasta en tomas y voz con un guion que dice algo mal (el del
        // Motul 5100 decía "compatible con modelos 5,100").
        try {
          const para = (await escribir('SELECT hermes.equipo_reel_para($1,$2) AS r',
            [msg.id, msg.claim_token])).rows[0]?.r;
          if (para && fotoUrl) {
            // Con video del dueño el guion se escribe MIRANDO sus clips: van
            // imágenes (por API dentro del mensaje; con la suscripción, rutas).
            const pensarGuion = async (prompt, imagenes = []) => {
              const c = { ...actual, max_tokens: 1500, temperatura: 0.7 };
              if (actual.proveedor === 'claude_suscripcion') {
                const conRutas = imagenes.length
                  ? `${prompt}\n\nLas imágenes de los clips están en estos archivos, en orden. ÁBRELAS y MÍRALAS:\n${imagenes.map((i) => `· ${i.ruta}`).join('\n')}`
                  : prompt;
                try { return await porClaudeCode(conRutas); }
                catch (e) {
                  if (!process.env.OPENAI_API_KEY) throw e;
                  return porApi({ ...c, proveedor: 'openai', modelo: 'gpt-4o' }, prompt, imagenes);
                }
              }
              return porApi(c, prompt, imagenes);
            };
            // (04/10/2026) "Clip N: url" en el encargo = el reel se hace con
            // los videos del dueño (sql/reel_con_tus_videos.sql).
            para.clips = [...texto.matchAll(/Clip \d+:\s*(https:\/\/\S+)/g)].map((m) => m[1]);
            // "Descuento: NO" en el encargo (casilla del Paso 1): ni el guion
            // ni el cierre del reel hablan de descuento.
            para.sin_descuento = /Descuento:\s*NO\b/i.test(texto);
            const guion = await escribirGuion({ para, empresa: emp, telefono: tel, pensar: pensarGuion });
            datos.reel_guion = {
              guion,
              para: { modelo_id: para.modelo_id, formato: para.formato, nota_dueno: para.nota_dueno || null,
                sin_descuento: para.sin_descuento, clips: para.clips,
                receta: para.receta, producto: para.producto },
              foto_url: fotoUrl, logo_url: logoUrl, telefono: tel, empresa: emp,
            };
            log(`  guion del reel listo (${para.formato}, ${guion.tomas.length} tomas${para.clips.length ? `, ${para.clips.length} clip(s) del dueño` : ''}): espera al dueño`);
          }
        } catch (e) {
          log('  no se pudo escribir el guion del reel:', e.message);
          datos.advertencias = [...(datos.advertencias || []), `No se pudo escribir el guion del reel: ${e.message}`];
        }
      } catch (e) {
        log('  no se pudo montar el arte:', e.message);
        datos.estado = 'borrador';
        datos.advertencias = [...(datos.advertencias || []),
          `No se pudo montar el arte: ${e.message}`];
      }
    }

    const r = await escribir(
      'SELECT hermes.equipo_responder($1,$2,$3,$4::jsonb) AS r',
      [msg.id, msg.claim_token, String(datos.resumen || 'borrador listo').slice(0, 200),
       JSON.stringify({ ...datos, motor: motorUsado, modelo: actual.modelo || null })]);

    const res = r.rows[0].r;
    if (res?.abandonar) log('  el claim ya era de otro: se descarta');
    else log(`  respondido${res?.duplicado ? ' (ya estaba)' : ''}`);
  } catch (e) {
    log('  fallo:', e.message);
    await escribir('SELECT hermes.equipo_error($1,$2,$3)',
      [msg.id, msg.claim_token, e.message]).catch(() => {});
  } finally {
    clearInterval(renovar);
  }
}

clearInterval(latido);
if (cli) await cli.end().catch(() => {});
log('parado.');
