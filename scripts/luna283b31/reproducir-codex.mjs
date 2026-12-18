// Etapa 2.8.3-B.3.1 — reproducción de los DOS fallos que Codex encontró en el
// laboratorio privado B.3. PostgreSQL 17 aislado, datos ficticios, NINGÚN envío.
//   node scripts/luna283b31/reproducir-codex.mjs antes     (B.2/B.3 sin la B.3.1)
//   node scripts/luna283b31/reproducir-codex.mjs despues   (con la B.3.1)
// Evidencia: docs/evidencias/luna283b31/reproduccion-<etapa>.json
//
// Fallo 1: reservar para la conversación remota «zc-d», cambiar el id remoto a
//          «zc-nueva» (mismo chat local, teléfono y cuenta) → control final.
// Fallo 2: reservar en la sesión A, cerrar A (control = sin_sesion), abrir la
//          sesión B → control final de la operación de A.
// «antes» usa el contrato viejo (control genérico). «despues» prueba el viejo
// (sin identificadores) Y el nuevo con los identificadores exactos de la reserva.
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, A, T, iso } from '../luna27/banco.mjs';

process.env.LUNA283_COMPAT = '0';
process.env.LUNA283B2_COMPAT = '0';
const etapa = process.argv[2] === 'antes' ? 'antes' : 'despues';
const b = await iniciarBanco({ sin283b31: etapa === 'antes' });
if (etapa === 'despues' && !b.con283b31) throw new Error('Falta sql/luna_seguimiento_283b31.sql');
const q = (s, a) => b.q(s, a);
const fila = async (s, a) => (await q(s, a)).rows[0];
const MIN = 60000;
const OWNER = '1e100000-0000-0000-0000-0000000000a1';
const TEL = '8095550123';            // ficticio
const nuevo = b.con283b31;

const srv = (acc, p = {}) => fila('select public.luna283b3_servicio($1, $2, $3::jsonb) r', [acc, OWNER, JSON.stringify(p)]).then((x) => x.r);
const lab = (acc) => b.comoUsuario(OWNER, 'select public.luna283b3_laboratorio($1, $2::jsonb) r', [acc, '{}']);
const reservar = () => nuevo ? srv('reservar', { tipo: 'solicitud' }) : srv('solicitud');
const idDe = (r) => ({ mensaje: r.mensaje, sesion: r.sesion, clave: r.clave });

async function preparar(zc) {
  await b.reset(); await b.modoCompat283(false); await b.modoCompat283b2(false);
  await b.reloj(T);
  await q('insert into auth.users(id) values ($1) on conflict do nothing', [OWNER]);
  await q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'admin', 'Dueño (ficticio)')
           on conflict (id) do update set tenant_id = excluded.tenant_id, role = excluded.role`, [OWNER, A]);
  const chat = (await fila(`insert into sales_conversations(tenant_id, platform, customer_name, customer_phone, metadata)
     values ($1, 'whatsapp', 'Dueño (ficticio)', $2, jsonb_build_object('source', 'zernio', 'zernio_conversation_id', $3::text, 'zernio_account_id', 'cuenta-a'))
     returning id`, [A, TEL, zc])).id;
  await b.mensaje(A, chat, 'user', 'hola (prueba interna ficticia)', T - 10 * MIN);
  await q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, TEL, OWNER]);
  await q('select luna_privada.b3_autorizar($1, 60)', [A]);
  await lab('iniciar');
  return chat;
}
const estadoReserva = (id) => fila('select estado, resultado->>\'motivo\' motivo from luna_privada.b3_mensajes where id = $1', [id]);

const salida = { etapa, contrato: nuevo ? 'B.3.1 (control con identidad de la operación)' : 'B.3 (control genérico)',
  generado: new Date().toISOString(), envios_reales: 0, llamadas_proveedor: 0, fallos: {} };
try {
  // ── Fallo 1 ─────────────────────────────────────────────────────────────
  {
    const chat = await preparar('zc-d');
    const r = await reservar();
    await q(`update sales_conversations set metadata = jsonb_set(metadata, '{zernio_conversation_id}', '"zc-nueva"') where id = $1`, [chat]);
    const generico = await srv('control');
    const conIdentidad = nuevo ? await srv('control', idDe(r)) : null;
    const autorizo = generico?.ok === true || conIdentidad?.ok === true;
    salida.fallos.conversacion_remota_cambiada = {
      pasos: ['destinatario ficticio autorizado', 'sesión iniciada', 'reserva para zc-d', 'id remoto → zc-nueva (mismo chat local, teléfono y cuenta)', 'control final'],
      reserva_ok: r?.ok === true, reserva_conversacion: r?.conversacion ?? r?.zernio_conversacion ?? null,
      control_generico: generico, control_con_identidad: conIdentidad,
      reserva_despues: nuevo ? await estadoReserva(r.mensaje) : await estadoReserva(r.mensaje),
      habria_transmitido: autorizo, reproducido: autorizo,
    };
  }
  // ── Fallo 2 ─────────────────────────────────────────────────────────────
  {
    await preparar('zc-dueno');
    const r = await reservar();
    await lab('cerrar');
    const trasCerrar = nuevo ? await srv('control', idDe(r)) : await srv('control');
    await b.reloj(T + MIN);
    await b.mensaje(A, (await fila(`select id from sales_conversations where tenant_id = $1`, [A])).id, 'user', 'otra vez (ficticio)', T + MIN / 2);
    let sesionB = 'abierta';
    try { await lab('iniciar'); } catch (e) { sesionB = 'no se pudo abrir: ' + e.message; }
    const generico = await srv('control');
    const conIdentidad = nuevo ? await srv('control', idDe(r)) : null;
    const autorizo = generico?.ok === true || conIdentidad?.ok === true;
    salida.fallos.reserva_de_sesion_anterior = {
      pasos: ['sesión A', 'reserva en A', 'cierre de A', 'control final (sin_sesion esperado)', 'sesión B abierta', 'control final de la operación de A'],
      reserva_ok: r?.ok === true, control_tras_cerrar_A: trasCerrar, sesion_B: sesionB,
      control_generico_en_B: generico, control_con_identidad_de_A_en_B: conIdentidad,
      reserva_despues: await estadoReserva(r.mensaje),
      habria_transmitido: autorizo, reproducido: autorizo,
    };
  }
} finally {
  await b.cerrar();
}
salida.resumen = Object.fromEntries(Object.entries(salida.fallos).map(([k, v]) => [k, v.reproducido ? 'VULNERABLE (control ok:true)' : 'BLOQUEADO (control ok:false)']));
mkdirSync('docs/evidencias/luna283b31', { recursive: true });
writeFileSync(`docs/evidencias/luna283b31/reproduccion-${etapa}.json`, JSON.stringify(salida, null, 2) + '\n');
console.log(JSON.stringify(salida.resumen, null, 2));
console.log(`Evidencia: docs/evidencias/luna283b31/reproduccion-${etapa}.json`);
