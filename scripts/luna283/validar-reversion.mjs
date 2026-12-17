// Ensayo de la reversión 2.8.3 en el banco aislado (nunca en producción).
//   1. Instala 2.7 → 2.8.2.1 → 2.8.3 y crea datos de todas las formas nuevas
//      (piloto activo, participante, búsqueda, vínculo de caja, respuesta
//      posterior, consentimiento verificado con evidencia).
//   2. Corre el procedimiento: sql/luna_seguimiento_2821.sql y después
//      sql/luna_seguimiento_283_revertir.sql. Prueba también que el candado
//      frena la reversión si se salta el paso 1.
//   3. Verifica que quedó la 2.8.2.1 (sin funciones/disparador 2.8.3, bandera
//      apagada, piloto cerrado con historial, consentimiento verificado
//      respaldado, facturas intactas, la búsqueda de caja vuelve a ser STABLE).
//   4. Vuelve a instalar la 2.8.3 dos veces (idempotente) y comprueba que la
//      corrección de Codex funciona otra vez.
//   node scripts/luna283/validar-reversion.mjs
// Resultado: docs/evidencias/luna283ab/validacion-reversion.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';

process.env.LUNA283_COMPAT = '0';
// La 2.8.3-B.1 se revierte ANTES (sql/luna_consentimiento_283b1_revertir.sql): aquí se ensaya la 2.8.3 sola.
const b = await iniciarBanco({ sin283b1: true });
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
const exigir = (c, m) => { if (!c) throw new Error(m); };
const n = async (sql, args) => (await b.q(sql, args)).rows[0].n;
const CAJERO = '1c000000-0000-0000-0000-0000000000c1';
const funciones283 = () => n(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname in ('luna_privada', 'public') and (p.proname like '%283%' or p.proname = 'clasificar_base_2821')
    and p.proname not like 't\\_compat283%'`);   // andamiaje del banco, no es de la migración
const disparador = () => n(`select count(*)::int n from pg_trigger where tgname = 'luna283_aprobacion_respuesta'`);
const reloj = () => b.q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile
                         set search_path = '' as $$ select ahora from public.t_reloj $$`);
const firmaFacturas = async () => (await b.q(`select md5(coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') ||
  coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '')) h`)).rows[0].h;
const clasificar = async (t) => (await b.q('select luna_privada.clasificar_consentimiento_277($1) c', [t])).rows[0].c;
const como = (u, sql, args) => b.comoUsuario(u, sql, args);
let huella = null;

try {
  await b.reset();
  await b.usarPrecioDeProduccion();
  await paso('Instalación completa 2.7 → 2.8.2.1 → 2.8.3', async () => {
    exigir(b.con283, 'la 2.8.3 no se instaló');
    return { funciones_283: await funciones283(), disparador: await disparador() };
  });
  await paso('Datos de todas las formas nuevas (piloto, participante, búsqueda, vínculo, respuesta, consentimiento verificado)', async () => {
    await b.q(`insert into profiles values ($1, $2, 'cajero', 'Cajero de prueba') on conflict (id) do nothing`, [CAJERO, A]);
    await b.q(`insert into auth.users(id) values ($1) on conflict do nothing`, [CAJERO]);
    await b.q(`insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, 'ventas', true, true)`, [CAJERO]);
    await b.q(`update config_empresa set feat_luna_vinculacion_caja = true where tenant_id = $1`, [A]);
    await como(ADMIN_A, `select public.luna283_piloto('configurar', '{}'::jsonb) r`);
    await como(ADMIN_A, `select public.luna283_piloto('agregar', $1::jsonb) r`, [JSON.stringify({ usuario: CAJERO })]);
    await como(ADMIN_A, `select public.luna283_piloto('activar', '{}'::jsonb) r`);
    const c = await b.caso(); await b.evaluar();
    const o = await b.opp(c.ficha);
    await como(CAJERO, `select public.luna28_caja_buscar($1::jsonb) r`, [JSON.stringify({ telefono: '8095550100' })]);
    const s = await como(CAJERO, `select public.luna28_caja_seleccionar($1, 'telefono', 'caja-1') r`, [o.id]);
    const f = (await b.q(`insert into facturas(tenant_id, fecha, created_at, numero) values ($1, $2, $2, 'FT-REV') returning id`, [A, iso(T + 60000)])).rows[0].id;
    await como(CAJERO, `select public.luna28_caja_vincular($1, $2) r`, [s.seleccion, f]);
    // Respuesta posterior + consentimiento verificado en otra cotización.
    await b.permitirEnvio('aprobacion');
    const c2 = await b.caso({ tel: '8295550111', consentimiento: false }); await b.evaluar();
    const o2 = await b.opp(c2.ficha);
    const sol = await b.mensaje(A, c2.chat, 'agent', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?', T - 19 * H, { raw: { autor: 'agente' } });
    const resp = await b.mensaje(A, c2.chat, 'user', 'Sí, me puedes escribir sobre esa pieza.', T - 18 * H);
    await como(ADMIN_A, `select public.luna283_respuesta($1, 'consentimiento_verificable', $2::jsonb) r`, [o2.id, JSON.stringify({ solicitud: sol, respuesta: resp })]);
    huella = await firmaFacturas();
    return {
      vinculos: await n(`select count(*)::int n from luna_privada.vinculos_caja_28 where estado = 'vinculada'`),
      verificados: await n(`select count(*)::int n from luna_privada.consentimientos_27 where fuente_tipo = 'verificado_283'`),
    };
  });
  await paso('Candado: la reversión sin el paso 1 se detiene sin cambiar nada', async () => {
    let msg = null;
    try { await b.q(readFileSync('sql/luna_seguimiento_283_revertir.sql', 'utf8')); } catch (e) { msg = e.message; await b.q('rollback').catch(() => null); }
    exigir(msg && /Primero vuelva a correr/.test(msg), 'no se detuvo: ' + msg);
    exigir((await funciones283()) > 0, 'borró funciones');
    exigir((await n(`select count(*)::int n from config_empresa where feat_luna_vinculacion_caja`)) === 1, 'cambió la bandera');
    return { mensaje: msg };
  });
  await paso('Procedimiento: 2821.sql y luego 283_revertir.sql', async () => {
    await b.q(readFileSync('sql/luna_seguimiento_2821.sql', 'utf8'));
    await b.q(readFileSync('sql/luna_seguimiento_283_revertir.sql', 'utf8'));
    await reloj();
  });
  await paso('Quedó la 2.8.2.1: sin funciones ni disparador 2.8.3, búsqueda STABLE otra vez', async () => {
    exigir((await funciones283()) === 0, 'quedan funciones 2.8.3');
    exigir((await disparador()) === 0, 'queda el disparador');
    const v = (await b.q(`select provolatile v from pg_proc where proname = 'luna28_caja_buscar'`)).rows[0].v;
    exigir(v === 's', 'la búsqueda no volvió a STABLE');
    return { volatilidad_busqueda: v };
  });
  await paso('Bandera de caja apagada en TODAS las empresas; piloto cerrado con historial', async () => {
    exigir((await n(`select count(*)::int n from config_empresa where feat_luna_vinculacion_caja`)) === 0, 'bandera encendida');
    const p = (await b.q(`select estado from luna_privada.piloto_caja_283`)).rows[0];
    exigir(p.estado === 'finalizado', 'piloto ' + p.estado);
    exigir((await n(`select count(*)::int n from luna_privada.piloto_historial_283 where accion = 'revertido'`)) === 1, 'sin historial');
  });
  await paso('Consentimiento verificado respaldado y retirado; datos del piloto y vínculos conservados', async () => {
    exigir((await n(`select count(*)::int n from luna_privada.consentimientos_verificados_283`)) === 1, 'sin respaldo');
    exigir((await n(`select count(*)::int n from luna_privada.consentimientos_27 where fuente_tipo = 'verificado_283'`)) === 0, 'sigue en la tabla');
    exigir((await n(`select count(*)::int n from luna_privada.vinculos_caja_28 where estado = 'vinculada'`)) === 1, 'se perdió el vínculo');
    exigir((await n(`select count(*)::int n from luna_privada.piloto_participantes_283`)) === 1, 'se perdió el participante');
  });
  await paso('Facturas intactas', async () => { exigir((await firmaFacturas()) === huella, 'cambiaron las facturas'); });
  await paso('La 2.8.2.1 funciona: el clasificador vuelve al de antes (evidencia de que se revirtió)', async () => {
    const r = await clasificar('Me niego a que vuelvan a escribirme.');
    exigir(r === 'explicito', 'clasificó ' + r);
    return { clase: r, nota: 'con la 2.8.2.1 esta frase era «explicito» (el hallazgo de Codex)' };
  });
  await paso('Reinstalar la 2.8.3 dos veces (idempotente) y la corrección vuelve', async () => {
    const m = readFileSync('sql/luna_seguimiento_283.sql', 'utf8');
    await b.q(m); await b.q(m); await reloj();
    const r = await clasificar('Me niego a que vuelvan a escribirme.');
    exigir(r === 'no_contacto', 'clasificó ' + r);
    exigir((await disparador()) === 1, 'sin disparador');
    exigir((await n(`select count(*)::int n from luna_privada.piloto_caja_283`)) === 1, 'duplicó el piloto');
    return { clase: r };
  });
} finally {
  await b.cerrar();
}
const ok = pasos.filter((p) => p.ok).length;
mkdirSync('docs/evidencias/luna283ab', { recursive: true });
writeFileSync('docs/evidencias/luna283ab/validacion-reversion.json', JSON.stringify({ etapa: '2.8.3-A/B', generado: new Date().toISOString(),
  motor: 'PostgreSQL 17 embebido (aislado)', total: pasos.length, aprobadas: ok, pasos }, null, 1) + '\n');
console.log(`\n${ok}/${pasos.length} pasos`);
if (ok !== pasos.length) process.exitCode = 1;
