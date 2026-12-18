// Auditoría RÁPIDA de la 2.8.3-B.3.1 para Codex (bajo consumo, ~1–2 min).
//   node scripts/luna283b31/auditoria-rapida.mjs                   banco aislado + producción (solo lectura)
//   node scripts/luna283b31/auditoria-rapida.mjs --sin-produccion  solo el banco aislado (PostgreSQL 17 embebido)
//   node scripts/luna283b31/auditoria-rapida.mjs --solo-produccion solo producción, BEGIN READ ONLY … ROLLBACK
// Nunca envía nada: el proveedor es FALSO, la red real queda bloqueada en el
// proceso (fetch global) y la parte de producción solo lee.
// Resultado legible: docs/evidencias/luna283b31/auditoria-rapida.json (sin datos sensibles).
// Código de salida ≠ 0 si falla una comprobación.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const soloProd = process.argv.includes('--solo-produccion');
const sinProd = process.argv.includes('--sin-produccion');
const t0 = Date.now();
const checks = [];
const ok = async (nombre, fn) => {
  const t = Date.now();
  try { const d = await fn(); checks.push({ nombre, resultado: 'PASS', ms: Date.now() - t, detalle: d ?? null }); console.log('PASS', nombre); }
  catch (e) { checks.push({ nombre, resultado: 'FAIL', ms: Date.now() - t, error: String(e.message).slice(0, 300) }); console.log('FAIL', nombre, '—', e.message); }
};
let llamadasFalsas = 0;
let llamadasReales = 0;

if (!soloProd) {
  // La red real queda bloqueada ANTES de cargar nada que pudiera transmitir.
  const fetchReal = globalThis.fetch;
  globalThis.fetch = async (url) => { llamadasReales++; throw new Error('red real bloqueada: ' + String(url).slice(0, 30)); };
  process.env.LUNA283_COMPAT = '0'; process.env.LUNA283B2_COMPAT = '0';
  const { iniciarBanco, A, B, ADMIN_A, ADMIN_B, T, iso } = await import('../luna27/banco.mjs');
  const { ejecutarPruebaInterna } = await import('../../supabase/functions/_shared/pruebaInterna.mjs');
  const MIN = 60000; const OWNER = '1e100000-0000-0000-0000-0000000000a1'; const TEL = '8095550123'; const TEL2 = '8095550188';   // ficticios
  const b = await iniciarBanco();
  const q = (s, a) => b.q(s, a);
  const fila = async (s, a) => (await q(s, a)).rows[0];
  const srv = (acc, p = {}, u = OWNER) => fila('select public.luna283b3_servicio($1, $2, $3::jsonb) r', [acc, u, JSON.stringify(p)]).then((x) => x.r);
  const lab = (acc, u = OWNER) => b.comoUsuario(u, 'select public.luna283b3_laboratorio($1, $2::jsonb) r', [acc, '{}']);
  const idOp = (r) => ({ mensaje: r.mensaje, sesion: r.sesion, clave: r.clave });
  const chatDueno = async () => (await fila(`select id from sales_conversations where tenant_id = $1 and customer_phone = $2 order by id limit 1`, [A, TEL])).id;
  const meta = (k, v) => q(`update sales_conversations set metadata = jsonb_set(metadata, $1::text[], to_jsonb($2::text)) where customer_phone = $3`, [`{${k}}`, v, TEL]);
  const utilizables = async () => (await fila(`select count(*)::int n from luna_privada.b3_mensajes where estado in ('reservado', 'transmitiendo')`)).n;
  function zernio(modo = 'ok') {
    const z = { llamadas: 0, ultimo: null, async enviar(x) { z.llamadas++; llamadasFalsas++; z.ultimo = x;
      if (modo === 'timeout') return { status: null, timeout: true };
      return { status: 200, body: { success: true, data: { messageId: 'wamid.' + x.clave, conversationId: x.conversacion } } }; } };
    return z;
  }
  const edge = (accion, z = zernio(), entre = {}) => ejecutarPruebaInterna({ accion, enviar: (x) => z.enviar(x),
    servicio: async (a, p) => { if (entre[a]) await entre[a](); return srv(a, p); } }).then((r) => ({ ...r, z }));
  async function base() {
    await b.modoCompat283(false); await b.reset(); await b.modoCompat283b2(false); await b.reloj(T);
    await q('update zernio_cuentas set activo = true');
  }
  async function dueno() {
    await q('insert into auth.users(id) values ($1) on conflict do nothing', [OWNER]);
    await q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'admin', 'Dueño (ficticio)') on conflict (id) do update set tenant_id = excluded.tenant_id, role = excluded.role`, [OWNER, A]);
    const chat = (await fila(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', $2,
       jsonb_build_object('zernio_conversation_id', 'zc-d', 'zernio_account_id', 'cuenta-a')) returning id`, [A, TEL])).id;
    await b.mensaje(A, chat, 'user', 'hola', T - 10 * MIN);
    await q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, TEL, OWNER]);
    await q('select luna_privada.b3_autorizar($1, 60)', [A]); await lab('iniciar');
  }
  async function pulsar(e, opcion, ms) {
    const i = { si: 0, no: 1 }[opcion]; const chat = await chatDueno(); const msg = await b.mensaje(A, chat, 'user', e.z.ultimo.botones[i].titulo, ms);
    return (await fila('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify({ evento_id: 'zev-' + randomUUID(), cuenta: 'cuenta-a',
      zernio_conversacion: 'zc-d', chat, mensaje_id: msg, telefono: '+1' + TEL, interactive_type: 'button_reply', interactive_id: e.z.ultimo.botones[i].ref,
      quoted_message_id: 'wamid.' + e.z.ultimo.clave, recibido: iso(ms) })])).r;
  }
  try {
    assert.ok(b.con283b31, 'el banco no instaló la B.3.1');
    await ok('Fallo 1 de Codex: id remoto zc-d → zc-nueva tras reservar → control ok:false y reserva invalidada', async () => {
      await base(); await dueno(); const r = await srv('reservar', { tipo: 'solicitud' }); await meta('zernio_conversation_id', 'zc-nueva');
      const c = await srv('control', idOp(r)); assert.equal(c.ok, false); assert.equal(c.motivo, 'conversacion_remota_cambio');
      assert.equal(await utilizables(), 0); return c;
    });
    await ok('Fallo 2 de Codex: reserva de la sesión A cerrada → con la sesión B abierta, control ok:false', async () => {
      await base(); await dueno(); const r = await srv('reservar', { tipo: 'solicitud' }); await lab('cerrar');
      await b.reloj(T + MIN); await b.mensaje(A, await chatDueno(), 'user', 'otra', T + MIN / 2); await lab('iniciar');
      const c = await srv('control', idOp(r)); assert.equal(c.ok, false); assert.equal((await srv('control')).ok, false); return c;
    });
    await ok('Cambio del id remoto antes de reservar → no reserva y apaga el laboratorio (nueva autorización)', async () => {
      await base(); await dueno(); await meta('zernio_conversation_id', 'zc-nueva'); const z = zernio(); const e = await edge('solicitud', z);
      assert.equal(e.ok, false); assert.equal(z.llamadas, 0);
      assert.equal((await fila('select habilitada from luna_privada.b3_config where empresa = $1', [A])).habilitada, false);
    });
    await ok('Control sin identificadores (o el contrato viejo) → falla de forma segura', async () => {
      await base(); await dueno(); const r = await srv('reservar', { tipo: 'solicitud' });
      assert.equal((await srv('control')).motivo, 'faltan_identificadores');
      assert.equal((await srv('control', { mensaje: r.mensaje })).motivo, 'faltan_identificadores');
      assert.equal((await srv('solicitud')).motivo, 'contrato_obsoleto');
    });
    await ok('Concurrencia: 50 controles de UNA reserva → 1; 50 flujos completos → 1 llamada al proveedor', async () => {
      await base(); await dueno(); const r = await srv('reservar', { tipo: 'solicitud' });
      const cs = await Promise.all(Array.from({ length: 50 }, () => srv('control', idOp(r)))); assert.equal(cs.filter((x) => x.ok).length, 1);
      await base(); await dueno(); const z = zernio(); const fs = await Promise.all(Array.from({ length: 50 }, () => edge('solicitud', z)));
      assert.equal(z.llamadas, 1); assert.equal(fs.filter((x) => x.ok).length, 1); return { llamadas: z.llamadas };
    });
    await ok('Consentimiento: el «Sí» por botón habilita UN seguimiento; el «No» durante la preparación lo impide', async () => {
      await base(); await dueno(); const e = await edge('solicitud'); await b.reloj(T + 2 * MIN);
      assert.equal((await pulsar(e, 'si', T + MIN)).resultado, 'aceptado');
      const z = zernio(); const s = await edge('seguimiento', z, { control: () => pulsar(e, 'no', T + 90000) });
      assert.equal(s.ok, false); assert.equal(z.llamadas, 0); assert.equal(s.motivo, 'permiso_rechazado');
      await base(); await dueno(); const e2 = await edge('solicitud'); await b.reloj(T + 2 * MIN); await pulsar(e2, 'si', T + MIN);
      const ok1 = await edge('seguimiento'); const ok2 = await edge('seguimiento'); assert.equal(ok1.estado, 'enviado'); assert.equal(ok2.ok, false);
    });
    await ok('Texto libre «Sí, escríbanme» no crea permiso', async () => {
      await base(); await dueno(); await edge('solicitud'); const chat = await chatDueno(); const m = await b.mensaje(A, chat, 'user', 'Sí, escríbanme', T);
      await fila('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify({ evento_id: 'zev-t', cuenta: 'cuenta-a', zernio_conversacion: 'zc-d', chat, mensaje_id: m, telefono: '+1' + TEL, texto: 'Sí, escríbanme', recibido: iso(T) })]);
      assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
    });
    await ok('Cambio de destinatario durante el proceso → no transmite', async () => {
      await base(); await dueno(); const z = zernio();
      const e = await edge('solicitud', z, { control: () => q(`update vault.decrypted_secrets set decrypted_secret = $1 where name like 'luna_prueba_interna%'`, [TEL2]) });
      assert.equal(e.ok, false); assert.equal(z.llamadas, 0); assert.equal(await utilizables(), 0);
    });
    await ok('Aislamiento entre empresas: otra empresa no inicia ni controla; su operación no se toca', async () => {
      await base(); await dueno(); const r = await srv('reservar', { tipo: 'solicitud' });
      await assert.rejects(() => lab('iniciar', ADMIN_B)); assert.equal((await srv('control', idOp(r), ADMIN_B)).ok, false);
      const s = (await fila(`insert into luna_privada.b3_sesiones (empresa, estado, creada, vence, max_mensajes, autorizado_por, destinatario_hash, cuenta, zernio_conversacion, chat)
         values ($1, 'cerrada', $2, $3, 5, $4, 'h', 'cuenta-b', 'zc-b', gen_random_uuid()) returning id`, [B, iso(T), iso(T + 10 * MIN), ADMIN_B])).id;
      const m = (await fila(`insert into luna_privada.b3_mensajes (sesion, empresa, tipo, estado, clave, creado) values ($1, $2, 'solicitud', 'reservado', 'b3-ajena', $3) returning id`, [s, B, iso(T)])).id;
      assert.equal((await srv('control', { mensaje: m, sesion: s, clave: 'b3-ajena' })).motivo, 'reserva_inexistente');
    });
    await ok('Límite de cinco mensajes por sesión', async () => {
      await base(); await dueno();
      for (let i = 0; i < 5; i++) { assert.equal((await edge('solicitud')).estado, 'enviado'); await q(`update luna_privada.b1_solicitudes set estado = 'respondida' where estado = 'enviada'`); }
      assert.equal((await srv('reservar', { tipo: 'solicitud' })).motivo, 'limite_de_mensajes');
    });
    await ok('Vencimiento: reserva a los 2 min y sesión a los 30 min', async () => {
      await base(); await dueno(); const r = await srv('reservar', { tipo: 'solicitud' }); await b.reloj(T + 2 * MIN + 1000);
      assert.equal((await srv('control', idOp(r))).motivo, 'reserva_no_disponible'); await b.reloj(T + 31 * MIN);
      assert.equal((await srv('reservar', { tipo: 'solicitud' })).ok, false);
    });
    await ok('Timeout del proveedor → incierto, sin reenvío', async () => {
      await base(); await dueno(); const z = zernio('timeout'); const e = await edge('solicitud', z); assert.equal(e.estado, 'incierto');
      const z2 = zernio(); assert.equal((await edge('solicitud', z2)).ok, false); assert.equal(z.llamadas + z2.llamadas, 1);
    });
    await ok('Laboratorio desactivado por defecto; seguimientos comerciales en simulación', async () => {
      await base(); assert.equal((await fila('select bool_or(habilitada) h from luna_privada.b3_config')).h, false);
      await assert.rejects(() => lab('iniciar', ADMIN_A));
      const c = await fila('select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27 where empresa = $1', [A]);
      assert.deepEqual([c.modo, c.envio_real_autorizado, c.consentimiento_auto, c.horas_espera], ['simulacion', false, false, 18]);
    });
    await ok('Controles anteriores íntegros: nota manual retirada; servicio y tablas no accesibles a anon/authenticated', async () => {
      await base(); await b.permitirEnvio('aprobacion'); const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
      await assert.rejects(() => b.comoUsuario(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'consentimiento', JSON.stringify({ fuente: 'Nota manual de prueba' })]), /Retirado/);
      const p = await fila(`select bool_or(has_function_privilege(r, 'public.luna283b3_servicio(text,uuid,jsonb)', 'execute')) e,
        bool_or(has_table_privilege(r, 'luna_privada.b3_mensajes', 'select')) t from unnest(array['anon', 'authenticated']) r`);
      assert.equal(p.e, false); assert.equal(p.t, false);
    });
    await ok('Cero llamadas HTTP reales (red del proceso bloqueada)', async () => { assert.equal(llamadasReales, 0); return { llamadas_reales: llamadasReales }; });
  } finally {
    await b.cerrar(); globalThis.fetch = fetchReal;
  }
}

if (!sinProd) {
  await ok('Producción (solo lectura): estado seguro', async () => {
    const out = execFileSync(process.execPath, ['scripts/luna283b31/estado-produccion.mjs'], { encoding: 'utf8' });
    const j = JSON.parse(out.slice(out.indexOf('{')));
    const fallan = Object.entries(j.checks).filter(([, v]) => !v).map(([k]) => k);
    assert.deepEqual(fallan, []);
    return { comprobaciones: Object.keys(j.checks).length, veredicto: j.veredicto };
  });
}

const fallos = checks.filter((c) => c.resultado === 'FAIL').length;
const resumen = { etapa: '2.8.3-B.3.1', modo: soloProd ? 'solo-produccion' : sinProd ? 'sin-produccion' : 'completo', generado: new Date().toISOString(),
  total: checks.length, fallos, duracion_ms: Date.now() - t0, llamadas_proveedor_simulado: llamadasFalsas, llamadas_reales: llamadasReales, envios_reales: 0, checks };
mkdirSync('docs/evidencias/luna283b31', { recursive: true });
writeFileSync(`docs/evidencias/luna283b31/auditoria-rapida${soloProd ? '-produccion' : sinProd ? '-banco' : ''}.json`, JSON.stringify(resumen, null, 2) + '\n');
console.log(`\n${checks.length - fallos}/${checks.length} PASS · ${fallos} FAIL · ${((Date.now() - t0) / 1000).toFixed(1)} s · proveedor simulado: ${llamadasFalsas} llamadas · reales: ${llamadasReales}`);
process.exit(fallos ? 1 : 0);
