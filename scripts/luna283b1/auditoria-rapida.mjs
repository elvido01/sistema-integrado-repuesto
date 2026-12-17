// Auditoría rápida de aceptación 2.8.3-B.1 para Codex — bajo consumo.
//   node scripts/luna283b1/auditoria-rapida.mjs                   (banco aislado + producción en solo lectura)
//   node scripts/luna283b1/auditoria-rapida.mjs --sin-produccion  (solo banco aislado)
//   node scripts/luna283b1/auditoria-rapida.mjs --solo-produccion (solo lecturas autorizadas)
// Escrituras: SOLO en un PostgreSQL 17 aislado y temporal con datos ficticios.
// Producción: SOLO lectura (BEGIN READ ONLY … ROLLBACK) vía estado-produccion.mjs.
// Ninguna credencial del proveedor; ninguna petición HTTP de mensajería.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

process.env.LUNA283_COMPAT = '0';
const soloProd = process.argv.includes('--solo-produccion');
const sinProd = process.argv.includes('--sin-produccion');
const res = [];
const ok = async (nombre, fn) => {
  try { await fn(); res.push([nombre, true]); console.log('✔', nombre); }
  catch (e) { res.push([nombre, false, e.message]); console.log('✘', nombre, '→', e.message); }
};

if (!soloProd) {
  const b = await iniciarBanco();
  const MIN = 60000;
  const CAJA1 = '1b000000-0000-0000-0000-0000000000c1';
  const CAJA2 = '1b000000-0000-0000-0000-0000000000c2';
  const val = async (sql, a) => (await b.q(sql, a)).rows[0]?.r;
  const como = (u, sql, a) => b.comoUsuario(u, sql, a);
  const procesar = (ev) => val('select luna_privada.b1_procesar_evento($1::jsonb) r', [JSON.stringify(ev)]);
  const lote = (prov) => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200, enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) });
  const huella = () => val(`select md5(coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') ||
    coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '') || coalesce((select string_agg(p::text, '|' order by p.id) from productos p), '')) r`);
  async function base() { await b.modoCompat283(false); await b.reset(); await b.usarPrecioDeProduccion(); }
  async function sol(tel = '8095550100') {
    const c = await b.caso({ tel }); await b.evaluar(); const o = await b.opp(c.ficha);
    const s = await val('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id })]);
    return { c, o, s };
  }
  const boton = (x, op = 'si', cambios = {}) => ({ evento_id: 'qa-' + randomUUID(), modo: 'simulacion', empresa: A, cuenta: 'cuenta-a', canal: 'whatsapp',
    telefono: x.c.tel, chat: x.c.chat, interactive_type: 'button_reply', interactive_id: x.s.botones.find((y) => y.opcion === op).ref,
    quoted_message_id: x.s.mensaje_proveedor_id, recibido: iso(T + MIN), ...cambios });
  const texto = (x, t) => ({ evento_id: 'qa-' + randomUUID(), modo: 'simulacion', empresa: A, cuenta: 'cuenta-a', canal: 'whatsapp',
    telefono: x.c.tel, chat: x.c.chat, texto: t, tipo: 'text', recibido: iso(T + 2 * MIN) });
  try {
    await ok('Piloto: activación con caja1 (archivo real) → activo 7 días, solo caja1; caja2 rechazada', async () => {
      await base();
      await b.q('insert into auth.users(id) values ($1), ($2) on conflict do nothing', [CAJA1, CAJA2]);
      await b.q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $3, 'seller', 'caja1'), ($2, $3, 'seller', 'caja2') on conflict (id) do update set full_name = excluded.full_name`, [CAJA1, CAJA2, A]);
      await b.q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, true), ($2, 'ventas', true, true)`, [CAJA1, CAJA2]);
      await b.q('update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1', [A]);
      await como(ADMIN_A, `select public.luna283_piloto('configurar', '{"dias":7}'::jsonb) r`);
      await b.q(readFileSync('sql/luna_piloto_283_caja1_activar.sql', 'utf8').replace(/^\s*(begin|commit);\s*$/gim, '').replace(/SELECT public\.registrar_migracion\([^)]*\);/, ''));
      const p = (await b.q('select estado, inicio, fin from luna_privada.piloto_caja_283 where empresa = $1', [A])).rows[0];
      assert.equal(p.estado, 'activo'); assert.equal(new Date(p.fin) - new Date(p.inicio), 7 * 24 * H);
      assert.deepEqual((await b.q(`select usuario from luna_privada.piloto_participantes_283 where estado = 'activo'`)).rows.map((r) => r.usuario), [CAJA1]);
      await como(CAJA1, `select public.luna28_caja_buscar('{"telefono":"8095550100"}'::jsonb) r`);
      await assert.rejects(() => como(CAJA2, `select public.luna28_caja_buscar('{"telefono":"8095550100"}'::jsonb) r`), /no participa/);
    });
    await ok('Aislamiento: el administrador de B no usa el simulador de A ni crea solicitudes', async () => {
      await base();
      const s = await como(ADMIN_A, `select public.luna283b1_simulador('crear', '{}'::jsonb) r`);
      await assert.rejects(() => como('0b000000-0000-0000-0000-00000000000b', `select public.luna283b1_simulador('boton', $1::jsonb) r`, [JSON.stringify({ solicitud: s.solicitud, ref: s.botones[0].ref })]));
    });
    for (const frase of ['Descarta la idea de escribirme.', 'En ningún momento acepté que volvieran a contactarme.']) {
      await ok(`Codex «${frase}»: registro manual retirado, aprobación y lote → 0 permisos, 0 envíos`, async () => {
        await base(); await b.permitirEnvio('aprobacion');
        const c = await b.caso(); await b.evaluar();
        const s = await b.mensaje(A, c.chat, 'agent', '¿Le podemos escribir más adelante para saber si pudo resolver?', T - 20 * H + 10 * MIN);
        const r = await b.mensaje(A, c.chat, 'user', frase, T - 20 * H + 20 * MIN);
        await b.evaluar(); let o = await b.opp(c.ficha);
        await assert.rejects(() => como(ADMIN_A, 'select public.luna283_respuesta($1, $2, $3::jsonb) r', [o.id, 'consentimiento_verificable', JSON.stringify({ solicitud: s, respuesta: r })]), /Retirado/);
        o = await b.opp(c.ficha);
        try { await como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada?.huella })]); } catch { /* rechazo esperado */ }
        const prov = proveedorFalso(); await lote(prov);
        assert.equal(prov.envios, 0);
        assert.equal(await val(`select count(*)::int r from luna_privada.consentimientos_27 where fuente_tipo = 'verificado_283'`), 0);
      });
    }
    await ok('Botón positivo válido → un permiso, un uso; simulado en flujo real → rechazado', async () => {
      await base(); const x = await sol(); const r = await procesar(boton(x));
      assert.equal(r.resultado, 'aceptado');
      assert.equal((await val('select luna_privada.b1_consumir($1, $2, $3) r', [r.consentimiento, x.o.id, 'real'])).ok, false);
      assert.equal((await val('select luna_privada.b1_consumir($1, $2, $3) r', [r.consentimiento, x.o.id, 'simulacion'])).ok, true);
      assert.equal((await val('select luna_privada.b1_consumir($1, $2, $3) r', [r.consentimiento, x.o.id, 'simulacion'])).ok, false);
    });
    await ok('Botón negativo → sin permiso', async () => { await base(); const x = await sol(); await procesar(boton(x, 'no')); assert.equal(await val(`select count(*)::int r from luna_privada.b1_consentimientos where estado = 'vigente'`), 0); });
    await ok('Evento duplicado → duplicado', async () => { await base(); const x = await sol(); const ev = boton(x); await procesar(ev); assert.equal((await procesar(ev)).resultado, 'duplicado'); });
    await ok('Evento de otra conversación → rechazado', async () => { await base(); const x = await sol(); assert.equal((await procesar(boton(x, 'si', { chat: randomUUID() }))).motivo, 'otra_conversacion'); });
    await ok('Evento vencido → rechazado', async () => { await base(); const x = await sol(); assert.equal((await procesar(boton(x, 'si', { recibido: iso(T + 30 * H) }))).motivo, 'vencida'); });
    await ok('Texto libre idéntico al botón → sin permiso', async () => { await base(); const x = await sol(); assert.equal((await procesar(texto(x, 'Sí, escríbanme'))).resultado, 'texto_libre'); assert.equal(await val('select count(*)::int r from luna_privada.b1_consentimientos'), 0); });
    await ok('Revocación posterior → revocado y no se usa', async () => {
      await base(); const x = await sol(); const r = await procesar(boton(x)); await procesar(texto(x, 'No me escriban más'));
      assert.equal((await val('select luna_privada.b1_consumir($1, $2, $3) r', [r.consentimiento, x.o.id, 'simulacion'])).ok, false);
    });
    await ok('Compra posterior → no se usa', async () => {
      await base(); const x = await sol(); const r = await procesar(boton(x));
      await b.q(`update luna_privada.oportunidades_27 set estado = 'descartado', resultado = 'compro' where id = $1`, [x.o.id]);
      assert.equal((await val('select luna_privada.b1_consumir($1, $2, $3) r', [r.consentimiento, x.o.id, 'simulacion'])).ok, false);
    });
    await ok('Protección financiera: todo lo anterior no cambia facturas ni productos', async () => {
      await base(); const h = await huella(); const x = await sol(); const r = await procesar(boton(x));
      await val('select luna_privada.b1_consumir($1, $2, $3) r', [r.consentimiento, x.o.id, 'simulacion']); await procesar(texto(x, 'No me escriban más'));
      await b.q('select luna_privada.cierre_piloto_283()');
      assert.equal(await huella(), h);
    });
    await ok('Correo diario: sección del piloto y de la B.1 sin error', async () => {
      await base();
      const html = await val(`select luna_privada.resumen_piloto_283_html('2026-12-16') r`);
      assert.match(html, /Consentimiento por botones \(2\.8\.3-B\.1\)/); assert.ok(!/no disponible/.test(html));
    });
  } finally { await b.cerrar(); }
}

if (!sinProd) {
  await ok('Producción (solo lectura): piloto activo solo con caja1, WhatsApp en simulación, nada real, auditoría sin cambios', async () => {
    execFileSync(process.execPath, ['scripts/luna283b1/estado-produccion.mjs', 'despues'], { stdio: 'pipe' });
  });
}
const n = res.filter((x) => x[1]).length;
console.log(`\nAuditoría rápida 2.8.3-B.1: ${n}/${res.length}`);
process.exit(n === res.length ? 0 : 1);
