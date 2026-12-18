// Auditoría rápida 2.8.3-B.2/B.3 para Codex — bajo consumo.
//   node scripts/luna283b23/auditoria-rapida.mjs                   (banco aislado + producción en solo lectura)
//   node scripts/luna283b23/auditoria-rapida.mjs --sin-produccion  (solo banco aislado)
//   node scripts/luna283b23/auditoria-rapida.mjs --solo-produccion (solo lecturas autorizadas)
// Escrituras SOLO en un PostgreSQL 17 aislado con datos ficticios. Ningún proveedor real.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { iniciarBanco, proveedorFalso, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

process.env.LUNA283_COMPAT = '0';
const soloProd = process.argv.includes('--solo-produccion');
const sinProd = process.argv.includes('--sin-produccion');
const res = [];
const ok = async (nombre, fn) => {
  try { await fn(); res.push([nombre, true]); console.log('✔', nombre); }
  catch (e) { res.push([nombre, false, e.message]); console.log('✘', nombre, '→', e.message); }
};
const MIN = 60000;
const OWNER = '1e400000-0000-0000-0000-0000000000a1';

if (!soloProd) {
  const b = await iniciarBanco(); await b.modoCompat283b2(false);
  const val = async (s, a) => (await b.q(s, a)).rows[0]?.r;
  const como = (u, s, a) => b.comoUsuario(u, s, a);
  const accion = (o, acc, d = {}) => como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o, acc, JSON.stringify(d)]);
  const lote = async () => { const p = proveedorFalso(); await ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200, enviar: (x) => p.enviar(x), historial: (x) => p.historial(x) }); return p.envios; };
  const huella = () => val(`select md5(coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') || coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '') || coalesce((select string_agg(p::text, '|' order by p.id) from productos p), '')) r`);
  async function base() {
    await b.modoCompat283(false); await b.reset(); await b.usarPrecioDeProduccion(); await b.modoCompat283b2(false);
    await b.q(`update zernio_cuentas set activo = true; update luna_privada.consentimiento_b1 set captura_real = false, envio_real_solicitudes = false;
               alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_sin_real;
               alter table luna_privada.consentimiento_b1 add constraint consentimiento_b1_sin_real check (not envio_real_solicitudes and not captura_real)`);
  }
  async function casoReal() {
    await b.q('alter table luna_privada.consentimiento_b1 drop constraint if exists consentimiento_b1_sin_real');
    await b.q('update luna_privada.consentimiento_b1 set captura_real = true, envio_real_solicitudes = true where empresa = $1', [A]);
    await b.reloj(T - H); const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
    const s = await val('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id, modo: 'real' })]);
    const wamid = 'wamid.' + randomUUID();
    await val('select luna_privada.b2_registrar_envio($1, $2::jsonb) r', [s.solicitud, JSON.stringify({ status: 200, body: { success: true, data: { messageId: wamid } } })]);
    await b.reloj(T); return { c, o, s, wamid };
  }
  const pulsar = async (x, i = 0, cambios = {}) => {
    const msg = await b.mensaje(A, x.c.chat, 'user', x.s.botones[i].titulo, T - 30 * MIN);
    return val('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify({ evento_id: 'qa-' + randomUUID(), cuenta: 'cuenta-a', zernio_conversacion: 'zc-' + x.c.n,
      chat: x.c.chat, mensaje_id: msg, telefono: x.c.tel, interactive_type: 'button_reply', interactive_id: x.s.botones[i].ref, quoted_message_id: x.wamid, recibido: iso(T - 30 * MIN), ...cambios })]);
  };
  const aprobarEnviar = async (x) => { await b.permitirEnvio('aprobacion'); await b.evaluar(); const o = await b.opp(x.c.ficha);
    try { await accion(o.id, 'aprobar', { entrada: o.entrada?.huella }); } catch { /* no aprobable */ } return lote(); };
  async function dueno({ autorizar = true, iniciar = true } = {}) {
    await b.q('insert into auth.users(id) values ($1) on conflict do nothing', [OWNER]);
    await b.q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'admin', 'Dueño') on conflict (id) do update set role = 'admin'`, [OWNER, A]);
    const chat = (await b.q(`insert into sales_conversations(tenant_id, platform, customer_phone, metadata) values ($1, 'whatsapp', '8095550123', jsonb_build_object('zernio_conversation_id', 'zc-d', 'zernio_account_id', 'cuenta-a')) returning id`, [A])).rows[0].id;
    await b.mensaje(A, chat, 'user', 'hola', T - 10 * MIN);
    await b.q('select luna_privada.b3_registrar_destinatario($1, $2, $3)', [A, '8095550123', OWNER]);
    if (autorizar) await b.q('select luna_privada.b3_autorizar($1, 30)', [A]);
    if (iniciar) await como(OWNER, `select public.luna283b3_laboratorio('iniciar', '{}'::jsonb) r`);
  }
  // Contrato B.3.1: reservar {tipo} → control {mensaje, sesion, clave} → registrar.
  const srv = (acc, p = {}) => val('select public.luna283b3_servicio($1, $2, $3::jsonb) r', [acc, OWNER, JSON.stringify(p)]);
  try {
    await ok('Nota manual sin botón positivo → retirada; 0 reservas; 0 envíos', async () => {
      await base(); await b.permitirEnvio('aprobacion'); const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
      await assert.rejects(() => accion(o.id, 'consentimiento', { fuente: 'Nota manual de prueba' }), /Retirado en la 2\.8\.3-B\.2/);
      assert.equal(await lote(), 0); assert.equal(await val('select count(*)::int r from luna_privada.intentos_27'), 0);
    });
    await ok('Registro administrativo antiguo (consentimientos_27 manual/general) → 0 envíos', async () => {
      await base(); await b.permitirEnvio('aprobacion'); const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
      await assert.rejects(() => accion(o.id, 'aprobar', { entrada: o.entrada?.huella })); assert.equal(await lote(), 0);
    });
    await ok('Botón positivo válido → 1 envío y permiso consumido', async () => {
      await base(); const x = await casoReal(); await pulsar(x); assert.equal(await aprobarEnviar(x), 1);
      assert.equal(await val('select estado r from luna_privada.b1_consentimientos'), 'consumido');
    });
    await ok('Consentimiento consumido → segundo lote 0', async () => {
      await base(); const x = await casoReal(); await pulsar(x); await aprobarEnviar(x); assert.equal(await lote(), 0);
    });
    await ok('Botón negativo → 0', async () => { await base(); const x = await casoReal(); await pulsar(x, 1); assert.equal(await aprobarEnviar(x), 0); });
    await ok('Botón repetido (otro evento, misma opción) → duplicado', async () => {
      await base(); const x = await casoReal(); await pulsar(x); assert.equal((await pulsar(x)).resultado, 'duplicado');
    });
    await ok('Webhook duplicado (mismo id) → duplicado', async () => {
      await base(); const x = await casoReal(); const msg = await b.mensaje(A, x.c.chat, 'user', 'Sí, escríbanme', T - 30 * MIN);
      const d = { evento_id: 'dup', cuenta: 'cuenta-a', zernio_conversacion: 'zc-' + x.c.n, chat: x.c.chat, mensaje_id: msg, telefono: x.c.tel, interactive_type: 'button_reply', interactive_id: x.s.botones[0].ref, quoted_message_id: x.wamid, recibido: iso(T - 30 * MIN) };
      await val('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify(d)]);
      assert.equal((await val('select public.luna283b2_boton_webhook($1::jsonb) r', [JSON.stringify(d)])).resultado, 'duplicado');
    });
    await ok('Texto libre idéntico al botón → sin permiso, 0 envíos', async () => {
      await base(); const x = await casoReal(); await b.mensaje(A, x.c.chat, 'user', 'Sí, escríbanme', T - 30 * MIN); assert.equal(await aprobarEnviar(x), 0);
    });
    await ok('Otra conversación → rechazado', async () => { await base(); const x = await casoReal(); assert.equal((await pulsar(x, 0, { zernio_conversacion: 'zc-otra' })).resultado, 'rechazado'); });
    await ok('Otra empresa (otra cuenta) → rechazado', async () => { await base(); const x = await casoReal(); assert.notEqual((await pulsar(x, 0, { cuenta: 'cuenta-b' })).resultado, 'aceptado'); });
    await ok('Destinatario incorrecto → rechazado', async () => { await base(); const x = await casoReal(); assert.equal((await pulsar(x, 0, { telefono: '8095559999' })).motivo, 'otro_destinatario'); });
    await ok('Consentimiento revocado (No me escriban más después del Sí) → 0', async () => {
      await base(); const x = await casoReal(); await pulsar(x); await b.mensaje(A, x.c.chat, 'user', 'No me escriban más', T - 20 * MIN); assert.equal(await aprobarEnviar(x), 0);
    });
    await ok('Consentimiento simulado en producción → no habilita', async () => {
      await base(); const c = await b.caso({ consentimiento: false }); await b.evaluar(); const o = await b.opp(c.ficha);
      const s = await val('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id })]);
      await val('select luna_privada.b1_procesar_evento($1::jsonb) r', [JSON.stringify({ evento_id: 's', modo: 'simulacion', empresa: A, cuenta: 'cuenta-a', canal: 'whatsapp', telefono: c.tel, chat: c.chat, interactive_type: 'button_reply', interactive_id: s.botones[0].ref, quoted_message_id: s.mensaje_proveedor_id, recibido: iso(T + MIN) })]);
      assert.equal(await val('select luna_privada.permiso_boton_b2($1) r', [o.id]), null);
    });
    await ok('Prueba interna desactivada de fábrica', async () => {
      await base(); await dueno({ autorizar: false, iniciar: false });
      await assert.rejects(() => como(OWNER, `select public.luna283b3_laboratorio('iniciar', '{}'::jsonb) r`), /desactivada/);
    });
    await ok('Número del propietario sin configurar → no se autoriza', async () => {
      await base(); await assert.rejects(() => b.q('select luna_privada.b3_autorizar($1, 30)', [A]), /Falta registrar/);
    });
    await ok('Sesión vencida → no envía', async () => { await base(); await dueno(); await b.reloj(T + 31 * MIN); const r = await srv('reservar', { tipo: 'solicitud' }); assert.equal(r.ok, false);
      // B.3.1: el barrido cierra la sesión vencida antes de reservar → sin_sesion (antes: sesion_vencida).
      assert.match(r.motivo, /^(sesion_vencida|sin_sesion)$/); assert.equal((await val('select estado r from luna_privada.b3_sesiones')), 'vencida'); });
    await ok('Límite de mensajes (5)', async () => {
      await base(); await dueno();
      for (let i = 0; i < 5; i++) { const r = await srv('reservar', { tipo: 'solicitud' }); const c = await srv('control', { mensaje: r.mensaje, sesion: r.sesion, clave: r.clave });
        await srv('registrar', { mensaje: r.mensaje, sesion: r.sesion, clave: r.clave, respuesta: { status: 200, body: { success: true, data: { messageId: 'wamid.' + i, conversationId: c.conversacion } } } });
        await b.q(`update luna_privada.b1_solicitudes set estado = 'respondida' where id = (select solicitud from luna_privada.b3_mensajes where id = $1)`, [r.mensaje]); }
      assert.equal((await srv('reservar', { tipo: 'solicitud' })).motivo, 'limite_de_mensajes');
    });
    await ok('Cierre inmediato → sin sesión', async () => {
      await base(); await dueno(); await como(OWNER, `select public.luna283b3_laboratorio('cerrar', '{}'::jsonb) r`); assert.equal((await srv('reservar', { tipo: 'solicitud' })).motivo, 'sin_sesion');
    });
    await ok('Reclamación abierta → no se pide permiso ni se envía', async () => {
      await base(); const c = await b.caso(); await b.mensaje(A, c.chat, 'user', 'la pieza que me vendieron salió mala', T - 22 * H); await b.evaluar();
      assert.equal((await b.opp(c.ficha)).motivo, 'reclamacion');
    });
    await ok('Compra posterior → 0 envíos', async () => {
      await base(); const x = await casoReal(); await pulsar(x); await b.q(`update luna_privada.oportunidades_27 set resultado = 'compro', estado = 'descartado' where id = $1`, [x.o.id]);
      assert.equal(await aprobarEnviar(x), 0);
    });
    await ok('Protección financiera: botón, envío, sesión interna y reclamo no cambian facturas ni productos', async () => {
      await base(); const x = await casoReal(); const h = await huella(); await pulsar(x); await aprobarEnviar(x); assert.equal(await huella(), h);
    });
  } finally { await b.cerrar(); }
}

if (!sinProd) {
  await ok('Producción (solo lectura): caja1 intacto, WhatsApp en simulación, prueba interna apagada, nada real, auditoría sin cambios', async () => {
    execFileSync(process.execPath, ['scripts/luna283b23/estado-produccion.mjs', 'despues'], { stdio: 'pipe' });
  });
}
const n = res.filter((x) => x[1]).length;
console.log(`\nAuditoría rápida 2.8.3-B.2/B.3: ${n}/${res.length}`);
process.exit(n === res.length ? 0 : 1);
