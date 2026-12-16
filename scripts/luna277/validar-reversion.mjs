// Ensayo de la reversión 2.7.7 en el banco aislado (nunca en producción).
//   1. Instala 2.7 + 2.7.7 y crea datos de todo tipo (oportunidades sin ficha,
//      aprobaciones, reservas transmitiendo/canceladas, consentimientos por pieza,
//      ventas vinculadas).
//   2. Corre sql/luna_seguimiento_277_revertir.sql y vuelve a correr los
//      archivos de la 2.7, como dice el procedimiento.
//   3. Verifica que quedó la 2.7 tal cual (funciones, tablas, restricciones,
//      programador) y que la 2.7 sigue funcionando.
//   4. Vuelve a instalar la 2.7.7 encima (dos veces: idempotente).
//   node scripts/luna277/validar-reversion.mjs
// Resultado: docs/evidencias/luna277/validacion-reversion.json
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, ADMIN_A, T, H } from '../luna27/banco.mjs';

// Desde la 2.8.1/2.8.2 este ensayo corre sobre una instalación 2.7.7 pura: con
// la 2.8 instalada, primero va luna_seguimiento_2812_revertir.sql
// (ensayado en scripts/luna2812/validar-reversion.mjs).
const b = await iniciarBanco({ sin2812: true });
const pasos = [];
const paso = async (nombre, fn) => {
  const t0 = Date.now();
  try {
    const detalle = await fn();
    pasos.push({ nombre, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log('✔', nombre);
  } catch (e) {
    pasos.push({ nombre, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) });
    console.log('✘', nombre, e.message);
  }
};
const n = async (sql, args) => (await b.q(sql, args)).rows[0].n;
const funciones277 = () => n(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname in ('luna_privada', 'public') and (p.proname like '%\\_277' or p.proname in ('luna27_preparar', 'luna27_sugerencias_venta'))`);
const panelArgs = async () => (await b.q(`select pg_get_function_identity_arguments(p.oid) a from pg_proc p
  join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'luna27_panel'`)).rows.map((r) => r.a);

try {
  await paso('Datos de 2.7.7 en uso (todas las formas nuevas)', async () => {
    await b.reset();
    await b.usarPrecioDeProduccion();
    await b.q('update luna_privada.config_27 set deteccion_desde = $1', [new Date(T - 72 * H).toISOString()]);
    await b.casoMensaje({ tel: '8095550401', precioMs: T - 20 * H });              // oportunidad sin ficha
    const sm = await b.casoMensaje({ tel: '8095550405', precioMs: T - 20 * H });   // sin ficha y YA enviada
    await b.evaluar();
    const os = (await b.q('select id, precio_msg, chat from luna_privada.oportunidades_27 where precio_msg = $1', [sm.precioMsg])).rows[0];
    await b.q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto, estado, externo)
               values ($1, $2, $3, $4, '8095550405', 'x', 'enviado', 'wamid.reversion')`, [A, os.id, os.precio_msg, os.chat]);
    await b.permitirEnvio('aprobacion');
    const c = await b.caso({ tel: '8095550402' });
    await b.evaluar();
    const o = await b.opp(c.ficha);
    await b.comoUsuario(ADMIN_A, `select public.luna27_accion($1, 'aprobar', '{}') r`, [o.id]);
    const llave = await b.llave();
    const r = (await b.q('select public.luna27_reservar($1, $2) r', [llave, o.id])).rows[0].r;
    await b.q('select public.luna27_preparar($1, $2) r', [llave, r.intento]);      // queda «transmitiendo»
    const c2 = await b.caso({ tel: '8095550403', consentimiento: false, producto: 'cadena 428' });
    await b.evaluar();
    const o2 = await b.opp(c2.ficha);
    await b.comoUsuario(ADMIN_A, `select public.luna27_accion($1, 'consentimiento', $2) r`,
      [o2.id, JSON.stringify({ alcance: 'pieza', fuente: 'Por teléfono (prueba)' })]);
    await b.q(`insert into luna_privada.vinculos_venta_27(empresa, oportunidad, factura_id, clase, creado_por, creado)
               values ($1, $2, gen_random_uuid(), 'confirmada', $3, now())`, [A, o2.id, ADMIN_A]);
    await b.q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto, estado)
               values ($1, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), '8095550409', 'x', 'cancelado')`, [A]);
    return {
      sin_ficha: await n('select count(*)::int n from luna_privada.oportunidades_27 where ficha is null'),
      aprobaciones: await n('select count(*)::int n from luna_privada.aprobaciones_27'),
      transmitiendo: await n(`select count(*)::int n from luna_privada.intentos_27 where estado = 'transmitiendo'`),
      cancelados: await n(`select count(*)::int n from luna_privada.intentos_27 where estado = 'cancelado'`),
      consentimientos_pieza: await n(`select count(*)::int n from luna_privada.consentimientos_27 where alcance = 'pieza'`),
    };
  });

  await paso('Reversión: 277_revertir + 2.7 + cron (procedimiento documentado)', async () => {
    await b.q(readFileSync('sql/luna_seguimiento_277_revertir.sql', 'utf8'));
    await b.q(readFileSync('sql/luna_seguimiento_27.sql', 'utf8'));
    await b.q(readFileSync('sql/luna_seguimiento_27_cron.sql', 'utf8'));
    await b.q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile
               set search_path = '' as $$ select ahora from public.t_reloj $$`);
  });

  await paso('Quedó la 2.7: sin funciones ni tablas nuevas, panel de 4 argumentos, ficha obligatoria', async () => {
    assert.equal(await funciones277(), 0);
    assert.deepEqual(await panelArgs(), ['p_desde date, p_hasta date, p_vendedor uuid, p_estado text']);
    assert.equal(await n(`select count(*)::int n from information_schema.tables where table_schema = 'luna_privada'
                          and table_name in ('aprobaciones_27', 'vinculos_venta_27')`), 0);
    assert.equal(await n(`select count(*)::int n from information_schema.columns where table_schema = 'luna_privada'
                          and table_name = 'oportunidades_27' and column_name = 'ficha' and is_nullable = 'NO'`), 1);
    assert.equal(await n(`select count(*)::int n from information_schema.columns where table_schema = 'luna_privada'
                          and table_name = 'config_27' and column_name in ('version', 'aprobacion_horas', 'deteccion_desde')`), 0);
    const jobs = (await b.q('select jobname from cron.job order by 1')).rows.map((r) => r.jobname);
    assert.ok(!jobs.includes('luna-277-detectar')); assert.ok(jobs.includes('luna-27-evaluar')); assert.ok(jobs.includes('luna-27-enviar'));
    return {
      estados_intentos: (await b.q('select estado, count(*)::int n from luna_privada.intentos_27 group by 1 order by 1')).rows,
      oportunidades: await n('select count(*)::int n from luna_privada.oportunidades_27'),
      cron: jobs,
    };
  });

  await paso('Lo transmitido no se pierde al revertir (queda incierto, se concilia)', async () => {
    assert.equal(await n(`select count(*)::int n from luna_privada.intentos_27 where estado = 'incierto'`), 1);
    assert.equal(await n(`select count(*)::int n from luna_privada.intentos_27 where estado = 'cancelado'`), 0);
  });

  await paso('Oportunidad sin ficha YA enviada: se conserva con su intento (bloquea el duplicado)', async () => {
    const r = (await b.q(`select o.ficha = o.id propia, i.estado from luna_privada.intentos_27 i
                            join luna_privada.oportunidades_27 o on o.id = i.oportunidad where i.externo = 'wamid.reversion'`)).rows[0];
    assert.ok(r, 'el intento enviado desapareció');
    assert.equal(r.propia, true); assert.equal(r.estado, 'enviado');
    await b.evaluar();
    const e = (await b.q(`select o.estado from luna_privada.oportunidades_27 o join luna_privada.intentos_27 i on i.oportunidad = o.id
                          where i.externo = 'wamid.reversion'`)).rows[0].estado;
    assert.notEqual(e, 'aprobado');
    return { estado_oportunidad: e };
  });

  await paso('Consentimientos con vencimiento o por pieza quedan revocados (no se vuelven permanentes)', async () => {
    assert.equal(await n(`select count(*)::int n from luna_privada.consentimientos_27 where telefono = luna_privada.tel_rd('8095550403') and revocado_en is null`), 0);
    assert.ok(await n(`select count(*)::int n from luna_privada.consentimientos_27 where telefono = luna_privada.tel_rd('8095550403')`) >= 1);
  });

  await paso('La 2.7 funciona después de revertir (evalúa en simulación)', async () => {
    await b.q(`update luna_privada.config_27 set modo = 'simulacion', envio_real_autorizado = false`);
    const c = await b.caso({ tel: '8095550410' });
    await b.evaluar();
    const o = await b.opp(c.ficha);
    assert.equal(o.decision, 'apto'); assert.ok(o.simulado_en);
    return { decision: o.decision };
  });

  await paso('Reinstalar la 2.7.7 encima (dos veces seguidas: idempotente)', async () => {
    const m = readFileSync('sql/luna_seguimiento_277.sql', 'utf8');
    await b.q(m);
    await b.q(m);
    await b.q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile
               set search_path = '' as $$ select ahora from public.t_reloj $$`);
    assert.ok(await funciones277() > 10);
    assert.deepEqual(await panelArgs(), ['p_desde date, p_hasta date, p_vendedor uuid, p_estado text, p_filtros jsonb']);
    assert.equal(await n(`select count(*)::int n from cron.job where jobname = 'luna-277-detectar'`), 1);
    await b.evaluar();
    return { funciones_277: await funciones277() };
  });
} finally {
  await b.cerrar();
}

mkdirSync('docs/evidencias/luna277', { recursive: true });
const ok = pasos.every((p) => p.ok);
writeFileSync('docs/evidencias/luna277/validacion-reversion.json', JSON.stringify({
  generado: new Date().toISOString(), entorno: 'PostgreSQL 17 aislado y temporal (banco); nunca en producción',
  procedimiento: ['sql/luna_seguimiento_277_revertir.sql', 'sql/luna_seguimiento_27.sql', 'sql/luna_seguimiento_27_cron.sql',
    'sql/luna_seguimiento_27_auditoria.sql (en producción; el banco no tiene el correo)', 'volver a publicar la función luna-seguimiento del commit 5c7176e91'],
  ok, pasos,
}, null, 2) + '\n');
console.log(ok ? 'reversión validada' : 'reversión con fallas');
process.exit(ok ? 0 : 1);
