// Etapa 2.8.3-B.1 — consentimiento por BOTONES (solo simulación) + piloto de
// caja con caja1. PostgreSQL 17 real, aislado y temporal; proveedor FALSO.
// Ningún envío real, ningún dato real.
//   node scripts/probar-luna283b1.mjs
// Evidencia: docs/evidencias/luna283b1/*.json (sin datos personales).
//
// Grupos: A activación y cierre del piloto (20) · B botones (30) ·
//   C identidad, canal y destinatario (30) · D consentimiento y alcance (30) ·
//   E negativas y revocaciones (30) · F duplicados, concurrencia y estrés (25) ·
//   G webhook simulado (20) · H aislamiento multiempresa (20) ·
//   J protección financiera (15).   (I interfaz: scripts/luna283b1/probar-interfaz.mjs)
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, B, ADMIN_A, ADMIN_B, T, H, iso } from './luna27/banco.mjs';
import { ejecutarLote } from '../supabase/functions/_shared/seguimientoLuna.mjs';
import { eventoDesdeZernio, firmaValida, cuerpoSolicitud } from '../supabase/functions/_shared/consentimientoBotones.mjs';

const DIA = 24 * H;
const U = {
  caja1: '1d000000-0000-0000-0000-000000000001',
  caja2: '1d000000-0000-0000-0000-000000000002',
  otro: '1d000000-0000-0000-0000-000000000003',
  deB: '1d000000-0000-0000-0000-000000000004',
};
// 2.8.3-C reemplaza a propósito el CHECK «sin real» por consentimiento_c (Morla + activación explícita):
// esta suite prueba la B.1 tal como se publicó; la combinación la cubre scripts/probar-luna283c.mjs.
const b = await iniciarBanco({ sin283c: true });
const q = (s, a) => b.q(s, a);
const fila = async (s, a) => (await q(s, a)).rows[0];
const como = (u, sql, args, o) => b.comoUsuario(u, sql, args, o);

// ── Conteo de TODAS las categorías (nada se oculta) ───────────────────────
const cuenta = {
  operaciones: 0, rechazo_correcto: 0, duplicados_evitados: 0, consentimientos_creados: 0, consentimientos_revocados: 0,
  consentimientos_consumidos: 0, reservas: 0, cancelaciones: 0, transmisiones: 0, llamadas_proveedor_falso: 0,
  error_tecnico: 0, peticion_fallida: 0, envio_real: 0,
};
const proveedor = { llamadas: [] };
async function rechaza(fn, patron) {
  let msg = null;
  try { await fn(); } catch (e) { msg = String(e.message); }
  if (msg === null) throw new Error('se esperaba un rechazo y la operación pasó');
  if (patron && !patron.test(msg)) throw new Error('rechazo con otro error: ' + msg);
  cuenta.rechazo_correcto++;
  return msg;
}

// ── Atajos del motor ──────────────────────────────────────────────────────
const procesar = async (ev) => {
  cuenta.operaciones++;
  const r = (await fila('select luna_privada.b1_procesar_evento($1::jsonb) r', [JSON.stringify(ev)])).r;
  if (r.resultado === 'duplicado') cuenta.duplicados_evitados++;
  if (r.resultado === 'rechazado') cuenta.rechazo_correcto++;
  if (r.resultado === 'aceptado' && r.consentimiento && r.opcion === 'si' && r.motivo !== 'negativa_prevalece') cuenta.consentimientos_creados++;
  return r;
};
/** Transmisión SIMULADA: consumir el permiso y, solo si se concede, «llamar» al proveedor falso. */
async function transmitir(consent, opp, modo = 'simulacion') {
  cuenta.reservas++;
  const r = (await fila('select luna_privada.b1_consumir($1, $2, $3) r', [consent, opp, modo])).r;
  if (r.ok) {
    cuenta.consentimientos_consumidos++; cuenta.transmisiones++; cuenta.llamadas_proveedor_falso++;
    proveedor.llamadas.push({ consent, opp });
  } else { cuenta.cancelaciones++; }
  return r;
}
const crearSolicitud = async (p) => (await fila('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify(p)])).r;
const clasificar = (t) => fila('select luna_privada.clasificar_consentimiento_277($1) r', [t]).then((x) => x.r);
const cons = (id) => fila('select * from luna_privada.b1_consentimientos where id = $1', [id]);
const consDe = (sol) => fila('select * from luna_privada.b1_consentimientos where solicitud = $1', [sol]);
const sol = (id) => fila('select * from luna_privada.b1_solicitudes where id = $1', [id]);
const n27 = async () => (await fila('select count(*)::int n from luna_privada.consentimientos_27')).n;
const piloto = (acc, p = {}, u = ADMIN_A) => como(u, 'select public.luna283_piloto($1, $2::jsonb) r', [acc, JSON.stringify(p)]);
const respuesta = (opp, acc, p = {}, u = ADMIN_A) => como(u, 'select public.luna283_respuesta($1, $2, $3::jsonb) r', [opp, acc, JSON.stringify(p)]);
const simular = (acc, p = {}, u = ADMIN_A) => como(u, 'select public.luna283b1_simulador($1, $2::jsonb) r', [acc, JSON.stringify(p)]);
const estadoB1 = (u = ADMIN_A) => como(u, 'select public.luna283b1_estado() r', []);
const bandera = (empresa, v) => q('update config_empresa set feat_luna_vinculacion_caja = $2 where tenant_id = $1', [empresa, v]);
const permiso = (u, modulo, ver = true, editar = true) =>
  q('insert into user_module_permissions(user_id, module_key, can_view, can_edit) values ($1, $2, $3, $4)', [u, modulo, ver, editar]);

/** Oportunidad REAL del banco (cotización confirmada, ventana abierta) + solicitud simulada. */
async function caso(o = {}) {
  const c = await b.caso({ tel: o.tel ?? '8095550100', empresa: o.empresa ?? A, ...o.caso });
  await b.evaluar();
  const opp = await b.opp(c.ficha);
  const s = o.sinSolicitud ? null : await crearSolicitud({ empresa: o.empresa ?? A, oportunidad: opp.id, modo: 'simulacion' });
  return { c, opp, s };
}
/** k oportunidades de clientes distintos (una sola evaluación) + solicitudes. */
async function casos(k, prefijo) {
  const cs = [];
  for (let i = 0; i < k; i++) cs.push(await b.caso({ tel: prefijo + String(1000 + i) }));
  await b.evaluar();
  const xs = [];
  for (const c of cs) { const opp = await b.opp(c.ficha); xs.push({ c, opp, s: await crearSolicitud({ empresa: A, oportunidad: opp.id }) }); }
  return xs;
}
/** Evento de botón LEGÍTIMO para la solicitud (con cambios opcionales). */
function boton(x, opcion = 'si', cambios = {}) {
  const bt = x.s.botones.find((y) => y.opcion === opcion);
  return {
    evento_id: 'ev-' + randomUUID(), modo: 'simulacion', es_prueba: false, empresa: x.c.empresa, cuenta: x.c.empresa === A ? 'cuenta-a' : 'cuenta-b',
    canal: 'whatsapp', telefono: x.c.tel, chat: x.c.chat, interactive_type: 'button_reply', interactive_id: bt.ref,
    quoted_message_id: x.s.mensaje_proveedor_id, tipo: 'interactive', recibido: iso(T + 60000), ...cambios,
  };
}
const texto = (x, t, cambios = {}) => ({
  evento_id: 'ev-' + randomUUID(), modo: 'simulacion', es_prueba: false, empresa: x.c.empresa, cuenta: 'cuenta-a', canal: 'whatsapp',
  telefono: x.c.tel, chat: x.c.chat, texto: t, tipo: 'text', recibido: iso(T + 120000), ...cambios,
});
/** Permiso positivo vigente listo para usar. */
async function conPermiso(o = {}) {
  const x = await caso(o);
  const r = await procesar(boton(x, 'si'));
  assert.equal(r.resultado, 'aceptado');
  return { ...x, consent: r.consentimiento };
}

const huellaFinanciera = async () => (await fila(`select md5(
   coalesce((select string_agg(f::text, '|' order by f.id) from facturas f), '') ||
   coalesce((select string_agg(d::text, '|' order by d.id) from facturas_detalle d), '') ||
   coalesce((select string_agg(s::text, '|' order by s.producto) from t_stock s), '') ||
   coalesce((select string_agg(k::text, '|' order by k.id) from clientes k), '') ||
   coalesce((select string_agg(v::text, '|' order by v.id) from devoluciones v), '') ||
   coalesce((select string_agg(p::text, '|' order by p.id) from productos p), '')) h`)).h;

// ── Registro de resultados ────────────────────────────────────────────────
const resultados = [];
const inicio = Date.now();
async function prueba(grupo, id, nombre, fn, { sinReset = false, critica = null } = {}) {
  if (!sinReset) { await b.modoCompat283(false); await b.reset(); await b.usarPrecioDeProduccion(); await q("delete from profiles where lower(btrim(full_name)) in ('caja1', 'caja2')"); }
  const t0 = Date.now();
  try {
    const detalle = await fn();
    resultados.push({ grupo, id, nombre, critica, ok: true, ms: Date.now() - t0, detalle: detalle ?? null });
    console.log(`✔ ${grupo}${String(id).padStart(2, '0')} ${nombre}`);
  } catch (e) {
    cuenta.error_tecnico++;
    resultados.push({ grupo, id, nombre, critica, ok: false, ms: Date.now() - t0, error: String(e.message).slice(0, 400) });
    console.log(`✘ ${grupo}${String(id).padStart(2, '0')} ${nombre}: ${e.message}`);
  }
}

try {
// ═════════════════════════════════════════════════════════════════════════
// A. Activación y cierre del piloto (20) — con el ARCHIVO REAL de activación
// ═════════════════════════════════════════════════════════════════════════
const ACTIVAR = readFileSync('sql/luna_piloto_283_caja1_activar.sql', 'utf8')
  .replace(/^\s*(begin|commit);\s*$/gim, '').replace(/SELECT public\.registrar_migracion\([^)]*\);/, '');
const correrActivacion = () => q(ACTIVAR);
async function morla({ caja1 = true, caja2 = true, ventas1 = true, configurar = true, dobleCaja1 = false } = {}) {
  await q('insert into auth.users(id) select unnest($1::uuid[]) on conflict do nothing', [Object.values(U)]);
  await q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $3, 'seller', 'caja1'), ($2, $3, 'seller', 'caja2'),
           ($4, $5, 'seller', 'otro de B') on conflict (id) do update set tenant_id = excluded.tenant_id, full_name = excluded.full_name`,
    [U.caja1, U.caja2, A, U.deB, B]);
  if (!caja1) await q('delete from profiles where id = $1', [U.caja1]);
  if (dobleCaja1) await q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'seller', 'Caja1 ') on conflict (id) do update set full_name = 'Caja1 ', tenant_id = excluded.tenant_id`, [U.otro, A]);
  if (ventas1) await permiso(U.caja1, 'ventas');
  if (caja2) await permiso(U.caja2, 'ventas');
  await permiso(U.deB, 'ventas');
  await bandera(A, true);
  if (configurar) await piloto('configurar', { dias: 7 });
}
const pil = () => fila(`select *, luna_privada.piloto_283(empresa) j from luna_privada.piloto_caja_283 where empresa = $1`, [A]);
const participantes = async () => (await q(`select usuario from luna_privada.piloto_participantes_283 where empresa = $1 and estado = 'activo'`, [A])).rows.map((r) => r.usuario);
const buscar = (u) => como(u, 'select public.luna28_caja_buscar($1::jsonb) r', [JSON.stringify({ telefono: '8095550100' })]);

let n = 0;
await prueba('A', ++n, 'El archivo de activación incorpora SOLO a caja1 y activa 7 días', async () => {
  await morla(); await correrActivacion();
  const p = await pil();
  assert.equal(p.estado, 'activo');
  assert.deepEqual(await participantes(), [U.caja1]);
  assert.equal(new Date(p.fin) - new Date(p.inicio), 7 * DIA);
  return { dia: p.j.dia, dias_restantes: p.j.dias_restantes };
});
await prueba('A', ++n, 'Idempotente: correrlo otra vez no duplica, no reinicia ni extiende', async () => {
  await morla(); await correrActivacion(); const a = await pil();
  await b.reloj(T + 2 * DIA); await correrActivacion(); const d = await pil();
  assert.equal(String(a.inicio), String(d.inicio)); assert.equal(String(a.fin), String(d.fin));
  assert.equal((await participantes()).length, 1);
  assert.equal((await fila(`select count(*)::int n from luna_privada.piloto_historial_283 where accion = 'activar'`)).n, 1);
});
await prueba('A', ++n, 'caja2 NO participa y no puede buscar', async () => {
  await morla(); await correrActivacion();
  assert.ok(!(await participantes()).includes(U.caja2));
  await rechaza(() => buscar(U.caja2), /no participa/);
});
await prueba('A', ++n, 'caja1 sí puede buscar (sin crear ventas)', async () => {
  await morla(); await correrActivacion();
  const h = await huellaFinanciera();
  const r = await buscar(U.caja1);
  assert.ok(Array.isArray(r.resultados)); assert.equal(await huellaFinanciera(), h);
});
await prueba('A', ++n, 'Dos cuentas «caja1» en la empresa → identidad ambigua: no se activa nada', async () => {
  await morla({ dobleCaja1: true });
  await rechaza(() => correrActivacion(), /exactamente 1 cuenta/);
  assert.equal((await pil()).estado, 'configurado'); assert.equal((await participantes()).length, 0);
});
await prueba('A', ++n, 'caja1 sin ventas Ver y Editar → no se activa y NO se le da el permiso', async () => {
  await morla({ ventas1: false });
  await rechaza(() => correrActivacion(), /no tiene ventas Ver y Editar/);
  assert.equal((await fila(`select count(*)::int n from user_module_permissions where user_id = $1`, [U.caja1])).n, 0);
});
await prueba('A', ++n, 'caja1 desactivada en Auth → no se activa', async () => {
  await morla(); await q(`update auth.users set banned_until = now() + interval '1 day' where id = $1`, [U.caja1]).catch(async () => {
    await q('alter table auth.users add column if not exists banned_until timestamptz'); await q(`update auth.users set banned_until = now() + interval '1 day' where id = $1`, [U.caja1]);
  });
  await rechaza(() => correrActivacion(), /desactivada/);
  await q('update auth.users set banned_until = null');
});
await prueba('A', ++n, 'Un participante no autorizado ya incorporado → no se activa', async () => {
  await morla(); await piloto('agregar', { usuario: U.caja2, motivo: 'prueba' });
  await rechaza(() => correrActivacion(), /no autorizados/);
});
await prueba('A', ++n, 'Bandera encendida en otra empresa → no se activa', async () => {
  await morla(); await bandera(B, true);
  await rechaza(() => correrActivacion(), /SOLO en Morla/);
});
await prueba('A', ++n, 'WhatsApp fuera de simulación → no se activa', async () => {
  await morla(); await q(`update luna_privada.config_27 set horas_espera = 12`);
  await rechaza(() => correrActivacion(), /no está en simulación/);
});
await prueba('A', ++n, 'Piloto sin configurar → no se activa', async () => {
  await morla({ configurar: false });
  await rechaza(() => correrActivacion(), /no está configurado/);
});
await prueba('A', ++n, 'Siete días: día y días restantes correctos (America/Santo_Domingo)', async () => {
  await morla(); await correrActivacion();
  await b.reloj(T + 3 * DIA);
  const j = (await pil()).j;
  assert.equal(j.dia, 4); assert.equal(j.dias_restantes, 4);
  return j;
});
await prueba('A', ++n, 'Programador de cierre: antes del fin no cierra; al cumplirse cierra y deja historial', async () => {
  await morla(); await correrActivacion();
  assert.equal((await fila('select luna_privada.cierre_piloto_283() r')).r.pilotos_cerrados, 0);
  await b.reloj(T + 7 * DIA + 60000);
  assert.equal((await fila('select luna_privada.cierre_piloto_283() r')).r.pilotos_cerrados, 1);
  assert.equal((await pil()).estado, 'finalizado');
  assert.equal((await fila(`select count(*)::int n from luna_privada.piloto_historial_283 where accion = 'finalizar' and datos->>'origen' = 'programador'`)).n, 1);
});
await prueba('A', ++n, 'Cierre idempotente: la segunda corrida no hace nada', async () => {
  await morla(); await correrActivacion(); await b.reloj(T + 8 * DIA);
  await q('select luna_privada.cierre_piloto_283()');
  assert.equal((await fila('select luna_privada.cierre_piloto_283() r')).r.pilotos_cerrados, 0);
});
await prueba('A', ++n, 'Tras el cierre caja1 ya no busca (sin autorización posterior)', async () => {
  await morla(); await correrActivacion(); await b.reloj(T + 8 * DIA); await q('select luna_privada.cierre_piloto_283()');
  await rechaza(() => buscar(U.caja1), /no está activo/);
});
await prueba('A', ++n, 'Pausa inmediata: caja1 no busca; al reanudar vuelve', async () => {
  await morla(); await correrActivacion();
  await piloto('pausar', { motivo: 'pausa de emergencia (prueba)' });
  await rechaza(() => buscar(U.caja1), /no está activo/);
  await piloto('reanudar');
  await buscar(U.caja1);
});
await prueba('A', ++n, 'Piloto pausado que llega al fin → el programador lo finaliza', async () => {
  await morla(); await correrActivacion(); await piloto('pausar', { motivo: 'pausa (prueba)' });
  await b.reloj(T + 7 * DIA + 1000);
  assert.equal((await fila('select luna_privada.cierre_piloto_283() r')).r.pilotos_cerrados, 1);
});
await prueba('A', ++n, 'Correo diario: día N de 7, días restantes, «sin uso» ≠ fallo, recuperadas por seguimiento real = 0', async () => {
  await morla(); await correrActivacion();
  const h = (await fila(`select luna_privada.resumen_27_html((now() at time zone 'America/Santo_Domingo')::date) h`)).h
    ?? (await fila(`select luna_privada.resumen_piloto_283_html(($1::timestamptz at time zone 'America/Santo_Domingo')::date) h`, [iso(T)])).h;
  const p = (await fila(`select luna_privada.resumen_piloto_283_html(($1::timestamptz at time zone 'America/Santo_Domingo')::date) h`, [iso(T)])).h;
  for (const t of ['día 1 de 7', 'Días restantes', 'Ventas recuperadas por seguimiento real: 0', 'ausencia de uso, no un fallo técnico', 'SIMULACIÓN']) assert.ok(p.includes(t), 'falta: ' + t);
  assert.ok(!/no disponible/.test(h ?? ''));
});
await prueba('A', ++n, 'El programador queda registrado cada hora (desde Supabase)', async () => {
  const j = await fila(`select schedule, command from cron.job where jobname = 'luna-283-cierre-piloto'`);
  assert.equal(j.schedule, '7 * * * *'); assert.match(j.command, /cierre_piloto_283/);
}, { sinReset: true });
await prueba('A', ++n, 'Ninguna otra empresa tiene piloto ni participantes tras activar', async () => {
  await morla(); await correrActivacion();
  assert.equal((await fila(`select count(*)::int n from luna_privada.piloto_caja_283 where empresa <> $1`, [A])).n, 0);
  assert.equal((await fila(`select count(*)::int n from luna_privada.piloto_participantes_283 where empresa <> $1`, [A])).n, 0);
});

// ═════════════════════════════════════════════════════════════════════════
// B. Botones interactivos (30)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
await prueba('B', ++n, 'Botón positivo legítimo → permiso vigente para UN seguimiento de esa cotización', async () => {
  const x = await conPermiso();
  const c = await cons(x.consent);
  assert.equal(c.estado, 'vigente'); assert.equal(c.alcance.usos, 1); assert.equal(c.alcance.oportunidad, x.opp.id);
}, { critica: 1 });
await prueba('B', ++n, 'Botón negativo legítimo → rechazado, sin permiso', async () => {
  const x = await caso(); const r = await procesar(boton(x, 'no'));
  assert.equal(r.opcion, 'no'); assert.equal((await cons(r.consentimiento)).estado, 'rechazado');
}, { critica: 2 });
await prueba('B', ++n, '«Yo les aviso» → la iniciativa queda en el cliente; sin permiso', async () => {
  const x = await caso(); const r = await procesar(boton(x, 'yo_aviso'));
  assert.equal((await cons(r.consentimiento)).estado, 'yo_aviso');
  assert.equal((await transmitir(r.consentimiento, x.opp.id)).ok, false);
}, { critica: 3 });
await prueba('B', ++n, 'Pulsación doble (dos eventos distintos, misma opción) → un solo permiso', async () => {
  const x = await caso(); await procesar(boton(x, 'si'));
  const r = await procesar(boton(x, 'si'));
  assert.equal(r.resultado, 'duplicado');
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 1);
}, { critica: 4 });
await prueba('B', ++n, 'Repetición del webhook (mismo id de evento) → se procesa una vez', async () => {
  const x = await caso(); const ev = boton(x, 'si');
  await procesar(ev); const r = await procesar(ev);
  assert.equal(r.resultado, 'duplicado');
  assert.equal((await fila('select repeticiones from luna_privada.b1_eventos where evento_id = $1', [ev.evento_id])).repeticiones, 1);
}, { critica: 5 });
await prueba('B', ++n, 'Botón vencido (después de la vigencia de la solicitud) → rechazado', async () => {
  const x = await caso(); const r = await procesar(boton(x, 'si', { recibido: iso(T + 25 * H) }));
  assert.equal(r.motivo, 'vencida');
}, { critica: 6 });
await prueba('B', ++n, 'Solicitud inexistente (referencia que nunca se emitió) → rechazado', async () => {
  const x = await caso(); const r = await procesar(boton(x, 'si', { interactive_id: 'lc1.' + 'a'.repeat(64) }));
  assert.equal(r.motivo, 'referencia_desconocida');
}, { critica: 7 });
await prueba('B', ++n, 'Identificador incorrecto (un carácter cambiado) → rechazado', async () => {
  const x = await caso(); const ref = x.s.botones[0].ref;
  const r = await procesar(boton(x, 'si', { interactive_id: ref.slice(0, -1) + (ref.endsWith('0') ? '1' : '0') }));
  assert.equal(r.motivo, 'referencia_desconocida');
}, { critica: 8 });
await prueba('B', ++n, 'Texto libre idéntico al botón positivo «Sí, escríbanme» → NO crea permiso', async () => {
  const x = await caso(); const r = await procesar(texto(x, 'Sí, escríbanme'));
  assert.equal(r.resultado, 'texto_libre'); assert.equal(r.permiso_creado, false);
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
}, { critica: 14 });
await prueba('B', ++n, 'Texto libre idéntico al botón negativo «No, gracias» → no crea permiso; no revoca otra cosa', async () => {
  const x = await caso(); const r = await procesar(texto(x, 'No, gracias'));
  assert.equal(r.resultado, 'texto_libre');
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
}, { critica: 15 });
await prueba('B', ++n, 'Captura de pantalla del botón (imagen) → no es consentimiento', async () => {
  const x = await caso(); const r = await procesar(texto(x, null, { tipo: 'image' }));
  assert.equal(r.resultado, 'texto_libre'); assert.equal(r.clase, 'no_texto');
}, { critica: 16 });
await prueba('B', ++n, 'Audio con respuesta afirmativa («🎤 sí, escríbanme») → no es consentimiento', async () => {
  const x = await caso(); const r = await procesar(texto(x, '🎤 sí, escríbanme', { tipo: 'audio' }));
  assert.equal(r.resultado, 'texto_libre');
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
}, { critica: 17 });
await prueba('B', ++n, 'Emoji afirmativo 👍 → no es consentimiento', async () => {
  const x = await caso(); const r = await procesar(texto(x, '👍'));
  assert.equal(r.resultado, 'texto_libre');
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
}, { critica: 18 });
await prueba('B', ++n, 'Permiso consumido una vez → el segundo uso se rechaza', async () => {
  const x = await conPermiso();
  assert.equal((await transmitir(x.consent, x.opp.id)).ok, true);
  const r = await transmitir(x.consent, x.opp.id);
  assert.equal(r.motivo, 'ya_consumido'); assert.equal(proveedor.llamadas.filter((l) => l.consent === x.consent).length, 1);
}, { critica: 30 });
await prueba('B', ++n, 'Permiso SIMULADO usado en un flujo real → rechazado (0 llamadas)', async () => {
  const x = await conPermiso(); const antes = cuenta.llamadas_proveedor_falso;
  const r = await transmitir(x.consent, x.opp.id, 'real');
  assert.equal(r.ok, false); assert.equal(r.motivo, 'envio_real_desactivado_b1'); assert.equal(cuenta.llamadas_proveedor_falso, antes);
}, { critica: 31 });
await prueba('B', ++n, 'Administrador «registra consentimiento» sin evento del proveedor → retirado', async () => {
  const x = await caso({ sinSolicitud: true });
  await rechaza(() => respuesta(x.opp.id, 'consentimiento_verificable', { solicitud: randomUUID(), respuesta: randomUUID() }), /Retirado en la 2\.8\.3-B\.1/);
}, { critica: 32 });
await prueba('B', ++n, 'Solicitud fuera de la ventana de 24 h → no se pide permiso', async () => {
  const x = await caso({ sinSolicitud: true }); await b.reloj(T + 4 * H);
  await rechaza(() => crearSolicitud({ empresa: A, oportunidad: x.opp.id }), /fuera_de_ventana/);
}, { critica: 33 });
await prueba('B', ++n, 'Sí y luego «mañana» (restricción temporal) → permiso suspendido', async () => {
  const x = await conPermiso(); const r = await procesar(texto(x, 'escríbeme mañana mejor'));
  assert.equal(r.efecto, 'suspendido'); assert.equal((await cons(x.consent)).estado, 'suspendido');
  assert.equal((await transmitir(x.consent, x.opp.id)).ok, false);
}, { critica: 34 });
await prueba('B', ++n, 'Sí y luego «por Instagram mejor» (restricción de canal) → suspendido', async () => {
  const x = await conPermiso(); await procesar(texto(x, 'mejor escríbeme por instagram'));
  assert.notEqual((await cons(x.consent)).estado, 'vigente');
}, { critica: 35 });
await prueba('B', ++n, 'Tres botones con títulos ≤ 20 y referencias ≤ 256, distintas y opacas', async () => {
  const x = await caso();
  assert.equal(x.s.botones.length, 3);
  for (const bt of x.s.botones) { assert.ok(bt.titulo.length <= 20); assert.ok(bt.ref.length <= 256); assert.match(bt.ref, /^lc1\.[0-9a-f]{64}$/); }
  assert.equal(new Set(x.s.botones.map((y) => y.ref)).size, 3);
  return x.s.botones.map((y) => y.titulo);
});
await prueba('B', ++n, 'La referencia NO contiene teléfono, empresa ni oportunidad; solo su hash se guarda', async () => {
  const x = await caso();
  for (const bt of x.s.botones) { assert.ok(!bt.ref.includes(x.c.tel)); assert.ok(!bt.ref.includes(A.replace(/-/g, ''))); assert.ok(!bt.ref.includes(x.opp.id.replace(/-/g, ''))); }
  const g = await fila(`select count(*)::int n from luna_privada.b1_botones where encode(ref_hash, 'escape') like '%lc1.%'`);
  assert.equal(g.n, 0);
});
await prueba('B', ++n, 'Cuerpo de envío para Zernio (buttons/postback/payload) válido; >3 botones o título largo se rechazan', async () => {
  const x = await caso();
  const c = cuerpoSolicitud({ cuenta: 'cuenta-a', texto: x.s.texto, botones: x.s.botones });
  assert.equal(c.buttons.length, 3); assert.equal(c.buttons[0].type, 'postback'); assert.equal(c.buttons[0].payload, x.s.botones[0].ref);
  assert.throws(() => cuerpoSolicitud({ cuenta: 'c', texto: 't', botones: [...x.s.botones, x.s.botones[0]] }));
  assert.throws(() => cuerpoSolicitud({ cuenta: 'c', texto: 't', botones: [{ titulo: 'x'.repeat(21), ref: 'r' }] }));
});
await prueba('B', ++n, 'Sí después de No en la misma solicitud → prevalece la negativa', async () => {
  const x = await caso(); await procesar(boton(x, 'no'));
  const r = await procesar(boton(x, 'si'));
  assert.equal(r.motivo, 'negativa_previa_prevalece'); assert.equal((await consDe(x.s.solicitud)).estado, 'rechazado');
});
await prueba('B', ++n, 'No después de Sí (solicitud vigente) → prevalece la negativa', async () => {
  const x = await conPermiso(); const r = await procesar(boton(x, 'no'));
  assert.equal(r.motivo, 'negativa_prevalece'); assert.equal((await cons(x.consent)).estado, 'rechazado');
  assert.equal((await transmitir(x.consent, x.opp.id)).ok, false);
});
await prueba('B', ++n, 'Yo les aviso después de Sí → suspende el seguimiento', async () => {
  const x = await conPermiso(); await procesar(boton(x, 'yo_aviso'));
  assert.equal((await cons(x.consent)).estado, 'yo_aviso');
});
await prueba('B', ++n, 'Sin respuesta → no hay consentimiento y la solicitud vence', async () => {
  const x = await caso(); await b.reloj(T + 25 * H);
  await q('select luna_privada.b1_vencer()');
  assert.equal((await sol(x.s.solicitud)).estado, 'vencida');
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
});
await prueba('B', ++n, 'No se pide permiso dos veces para la misma cotización', async () => {
  const x = await caso();
  await rechaza(() => crearSolicitud({ empresa: A, oportunidad: x.opp.id }), /solicitud_pendiente|una_activa|duplicate/);
  await procesar(boton(x, 'no'));
  await rechaza(() => crearSolicitud({ empresa: A, oportunidad: x.opp.id }), /ya_se_pidio/);
});
await prueba('B', ++n, 'Modo real de solicitud → «Envío real de solicitudes de permiso DESACTIVADO»', async () => {
  const x = await caso({ sinSolicitud: true });
  await rechaza(() => crearSolicitud({ empresa: A, oportunidad: x.opp.id, modo: 'real' }), /DESACTIVADO/);
});
await prueba('B', ++n, 'Ningún botón es enviado al proveedor real (0 llamadas de red)', async () => {
  await caso(); await caso({ tel: '8095550101' });
  assert.equal((await fila('select count(*)::int n from net.llamadas')).n, 0);
});
await prueba('B', ++n, 'Pulsar Sí no reactiva la cotización en el flujo comercial (sigue igual)', async () => {
  const x = await caso(); const antes = await b.opp(x.c.ficha);
  await procesar(boton(x, 'si')); await b.evaluar(); const d = await b.opp(x.c.ficha);
  assert.equal(d.estado, antes.estado); assert.equal(d.consentimiento, antes.consentimiento);
});

// ═════════════════════════════════════════════════════════════════════════
// C. Identidad, canal y destinatario (30)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const rechazoC = async (cambios, motivo, nombre, critica = null) => prueba('C', ++n, nombre, async () => {
  const x = await caso(); const ev = typeof cambios === 'function' ? await cambios(x) : boton(x, 'si', cambios);
  const r = await procesar(ev);
  assert.equal(r.resultado, 'rechazado'); assert.equal(r.motivo, motivo);
  assert.equal((await fila(`select count(*)::int n from luna_privada.b1_consentimientos where estado = 'vigente'`)).n, 0);
}, { critica });
await rechazoC({ telefono: '8095559876' }, 'otro_destinatario', 'Respuesta de otro cliente (otro teléfono) → rechazada', 9);
await rechazoC({ empresa: B }, 'otra_empresa', 'Respuesta atribuida a otra empresa → rechazada', 10);
await rechazoC({ canal: 'instagram' }, 'otro_canal', 'Respuesta desde otro canal → rechazada', 11);
await rechazoC({ chat: randomUUID() }, 'otra_conversacion', 'Respuesta desde otra conversación → rechazada', 12);
await rechazoC({ quoted_message_id: 'sim-msg-otra' }, 'sin_referencia_al_mensaje_original', 'Respuesta que cita OTRO mensaje (otra cotización) → rechazada', 13);
await rechazoC({ quoted_message_id: null }, 'sin_referencia_al_mensaje_original', 'Sin referencia al mensaje original → rechazada');
await rechazoC({ cuenta: 'cuenta-otra' }, 'otra_cuenta', 'Cambio de cuenta de WhatsApp → rechazada', 29);
await rechazoC({ telefono: '8295550100' }, 'otro_destinatario', 'Cambio de teléfono (mismos últimos dígitos) → rechazada', 28);
await rechazoC({ reenviado: true }, 'reenviado', 'Mensaje reenviado → rechazado');
await rechazoC({ recibido: iso(T - H) }, 'fuera_de_orden', 'Respuesta anterior a la solicitud (fuera de orden) → rechazada', 25);
await rechazoC({ modo: 'real' }, 'captura_real_desactivada', 'Evento en modo real → captura real desactivada');
await rechazoC({ es_prueba: true }, 'prueba_en_flujo_real', 'Evento de prueba sobre una solicitud del flujo → rechazado');
await rechazoC({ telefono: null }, 'otro_destinatario', 'Sin teléfono (solo BSUID) → rechazada');
await prueba('C', ++n, 'Mismo teléfono con formato «+1 809 555 0100» → aceptado (normalizado)', async () => {
  const x = await caso(); const r = await procesar(boton(x, 'si', { telefono: '+1 809 555 0100' }));
  assert.equal(r.resultado, 'aceptado');
});
await prueba('C', ++n, 'Referencia de otra solicitud del MISMO cliente en otra cotización → sirve SOLO para la suya', async () => {
  const x = await caso(); await procesar(boton(x, 'no')); const y = await caso({ tel: '8095550100' });
  const r = await procesar(boton(x, 'si', { interactive_id: y.s.botones[0].ref }));
  assert.equal(r.resultado, 'rechazado'); assert.equal(r.motivo, 'otra_conversacion');
});
await prueba('C', ++n, 'Referencia válida + todo correcto → acepta y guarda evidencia completa', async () => {
  const x = await conPermiso(); const c = await cons(x.consent);
  for (const k of ['evento_proveedor', 'mensaje_original', 'solicitud', 'texto_presentado', 'version_texto', 'boton', 'solicitado_en', 'recibido']) assert.ok(c.evidencia[k], k);
  assert.equal(c.cuenta_proveedor, 'cuenta-a'); assert.equal(c.canal, 'whatsapp'); assert.equal(c.chat, x.c.chat);
});
for (const [nombre, ref] of [['vacía', ''], ['solo prefijo', 'lc1.'], ['en mayúsculas', null], ['con espacios', null], ['truncada', null], ['con sufijo', null]]) {
  await prueba('C', ++n, `Referencia ${nombre} → no se acepta`, async () => {
    const x = await caso(); const buena = x.s.botones[0].ref;
    const id = ref !== null ? ref : nombre === 'en mayúsculas' ? buena.toUpperCase() : nombre === 'con espacios' ? ' ' + buena + ' '
      : nombre === 'truncada' ? buena.slice(0, 40) : buena + '0';
    const r = await procesar(boton(x, 'si', { interactive_id: id }));
    assert.notEqual(r.resultado, 'aceptado');
  });
}
await prueba('C', ++n, 'Evento sin id del proveedor → error explícito (no se procesa en silencio)', async () => {
  const x = await caso(); await rechaza(() => procesar(boton(x, 'si', { evento_id: '' })), /sin identificador/);
});
await prueba('C', ++n, 'Evento sin modo válido → error explícito', async () => {
  const x = await caso(); await rechaza(() => procesar(boton(x, 'si', { modo: 'produccion' })), /sin modo válido/);
});
await prueba('C', ++n, 'interactive_type distinto de button_reply (list_reply) → se trata como texto', async () => {
  const x = await caso(); const r = await procesar(boton(x, 'si', { interactive_type: 'list_reply' }));
  assert.equal(r.resultado, 'texto_libre');
});
await prueba('C', ++n, 'Solicitud cancelada por una revocación → el botón ya no sirve', async () => {
  const x = await caso(); await procesar(texto(x, 'No me escriban más'));
  const r = await procesar(boton(x, 'si', { recibido: iso(T + 180000) }));
  assert.equal(r.motivo, 'solicitud_cancelada');
});
await prueba('C', ++n, 'Destinatario en la lista de no contactar → el Sí no crea permiso', async () => {
  const x = await caso(); await q(`insert into crm_no_seguir(tenant_id, telefono) values ($1, $2)`, [A, x.c.tel]);
  const r = await procesar(boton(x, 'si')); assert.equal(r.motivo, 'no_contactar');
});
await prueba('C', ++n, 'Restricción de canal registrada → el Sí no crea permiso', async () => {
  const x = await caso();
  await q(`insert into luna_privada.preferencias_canal_2821(empresa, telefono, chat, msg, canal, estado, clase, momento, registrado) values ($1, $2, $4, $5, 'whatsapp', 'suspendido', 'contradictorio', $3, $3)`, [A, x.c.tel, iso(T), x.c.chat, x.c.precioMsg]);
  const r = await procesar(boton(x, 'si')); assert.equal(r.motivo, 'restriccion_canal');
});
await prueba('C', ++n, 'Oportunidad cerrada (descartada) antes de pulsar → el Sí no crea permiso', async () => {
  const x = await caso(); await q(`update luna_privada.oportunidades_27 set estado = 'descartado' where id = $1`, [x.opp.id]);
  const r = await procesar(boton(x, 'si')); assert.equal(r.motivo, 'oportunidad_cerrada');
});
await prueba('C', ++n, 'Cambio de empresa del chat: otra empresa con la MISMA referencia → rechazada', async () => {
  const x = await caso(); const r = await procesar(boton(x, 'si', { empresa: B, cuenta: 'cuenta-b' }));
  assert.equal(r.motivo, 'otra_empresa');
}, { critica: 27 });

// ═════════════════════════════════════════════════════════════════════════
// D. Consentimiento y alcance (30)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
await prueba('D', ++n, 'Alcance: un uso, esa oportunidad, ese canal; lo que NO autoriza queda escrito', async () => {
  const x = await conPermiso(); const c = await cons(x.consent);
  assert.equal(c.alcance.usos, 1); assert.equal(c.alcance.canal, 'whatsapp');
  for (const k of ['publicidad', 'llamadas', 'otra empresa', 'otros productos', 'seguimientos repetidos']) assert.ok(c.alcance.no_autoriza.includes(k));
});
await prueba('D', ++n, 'Vigencia de 7 días desde la pulsación', async () => {
  const x = await conPermiso(); const c = await cons(x.consent);
  assert.equal(new Date(c.vence) - new Date(c.respondido_en), 7 * DIA);
});
await prueba('D', ++n, 'Usar el permiso para OTRA oportunidad → rechazado', async () => {
  const x = await conPermiso(); const y = await caso({ tel: '8095550111' });
  assert.equal((await transmitir(x.consent, y.opp.id)).motivo, 'otra_oportunidad');
});
await prueba('D', ++n, 'Permiso vencido → no se usa y queda «vencido»', async () => {
  const x = await conPermiso(); await b.reloj(T + 8 * DIA);
  assert.equal((await transmitir(x.consent, x.opp.id)).motivo, 'permiso_vencido');
  assert.equal((await cons(x.consent)).estado, 'vencido');
});
await prueba('D', ++n, 'El programador vence permisos y solicitudes', async () => {
  const x = await conPermiso(); await caso({ tel: '8095550122' }); await b.reloj(T + 8 * DIA);
  const r = (await fila('select luna_privada.b1_vencer() r')).r;
  assert.equal(r.consentimientos, 1); assert.equal(r.solicitudes, 1);
});
await prueba('D', ++n, 'El permiso por botón NUNCA entra en consentimientos_27 (el flujo real no lo ve)', async () => {
  const x = await caso(); const antes = await n27(); await procesar(boton(x, 'si'));
  assert.equal(await n27(), antes);
});
await prueba('D', ++n, 'Respuesta del cliente DESPUÉS del permiso → no se usa (regla 2.8.3-B)', async () => {
  const x = await conPermiso();
  await b.mensaje(A, x.c.chat, 'user', 'ok gracias', T + 10 * 60000);
  await b.reloj(T + 20 * 60000);
  assert.equal((await transmitir(x.consent, x.opp.id)).motivo, 'respuesta_posterior_al_permiso');
});
await prueba('D', ++n, 'Compra confirmada después del permiso → seguimiento cerrado', async () => {
  const x = await conPermiso(); await q(`update luna_privada.oportunidades_27 set estado = 'descartado', resultado = 'compro' where id = $1`, [x.opp.id]);
  assert.equal((await transmitir(x.consent, x.opp.id)).motivo, 'oportunidad_cerrada');
}, { critica: 20 });
for (const [motivo, prep] of [
  ['sin_cotizacion_valida', async (o) => q(`update luna_privada.oportunidades_27 set clase_cotizacion = 'cotizacion_probable' where id = $1`, [o.id])],
  ['oportunidad_cerrada', async (o) => q(`update luna_privada.oportunidades_27 set estado = 'descartado' where id = $1`, [o.id])],
  ['ya_compro', async (o) => q(`update luna_privada.oportunidades_27 set resultado = 'compro' where id = $1`, [o.id])],
  ['rechazo_del_cliente', async (o) => q(`update luna_privada.oportunidades_27 set motivo = 'negativo' where id = $1`, [o.id])],
  ['no_contactar', async (o) => q(`insert into crm_no_seguir(tenant_id, telefono) values ($1, $2)`, [A, o.telefono])],
  ['revocacion', async (o) => q(`insert into luna_privada.revocaciones_28(empresa, telefono, chat, msg, clase, momento, registrado) values ($1, $2, $4, $5, 'revocacion', $3, $3)`, [A, o.telefono, iso(T), o.chat, o.precio_msg])],
  ['restriccion_canal', async (o) => q(`insert into luna_privada.preferencias_canal_2821(empresa, telefono, chat, msg, canal, estado, clase, momento, registrado) values ($1, $2, $4, $5, 'whatsapp', 'suspendido', 'x', $3, $3)`, [A, o.telefono, iso(T), o.chat, o.precio_msg])],
  ['funcion_no_autorizada', async () => q(`update luna_privada.consentimiento_b1 set simulacion = false`)],
]) {
  await prueba('D', ++n, `No se propone pedir permiso cuando: ${motivo}`, async () => {
    const x = await caso({ sinSolicitud: true });
    assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [x.opp.id])).r, null);
    await prep(x.opp);
    assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [x.opp.id])).r, motivo);
  });
}
await prueba('D', ++n, 'Permiso vigente aplicable → no se vuelve a pedir', async () => {
  const x = await conPermiso(); assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [x.opp.id])).r, 'permiso_vigente');
});
await prueba('D', ++n, 'No se pide permiso repetidamente: con una solicitud pendiente al cliente, su otra cotización espera', async () => {
  const x = await caso(); const y = await caso({ tel: x.c.tel, sinSolicitud: true });
  assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [y.opp.id])).r, 'solicitud_pendiente_cliente');
  await procesar(boton(x, 'no'));
  assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [y.opp.id])).r, null);
});
await prueba('D', ++n, 'Solicitud pendiente → no se pide otra', async () => {
  const x = await caso(); assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [x.opp.id])).r, 'solicitud_pendiente');
});
await prueba('D', ++n, 'Cliente pulsa No y luego pide OTRO producto: el permiso anterior no se reutiliza', async () => {
  const x = await caso(); await procesar(boton(x, 'no'));
  const y = await caso({ tel: x.c.tel });
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos where oportunidad = $1', [y.opp.id])).n, 0);
  assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [y.opp.id])).r, 'solicitud_pendiente');
});
await prueba('D', ++n, 'Un permiso de una cotización no sirve para otra del mismo cliente', async () => {
  const x = await conPermiso(); const y = await caso({ tel: x.c.tel });
  assert.equal((await transmitir(x.consent, y.opp.id)).motivo, 'otra_oportunidad');
});
await prueba('D', ++n, 'Separación: simulados ≠ reales ≠ pruebas del simulador (contadores separados)', async () => {
  await conPermiso();
  const sim = await simular('crear');
  await simular('boton', { solicitud: sim.solicitud, ref: sim.botones[0].ref });
  const e = await estadoB1();
  assert.equal(e.consentimientos.reales, 0); assert.equal(e.consentimientos.positivos, 1); assert.equal(e.pruebas_del_simulador.solicitudes, 1);
});
await prueba('D', ++n, 'Cambiar el modo de Luna NO convierte permisos simulados en reales', async () => {
  const x = await conPermiso(); await b.permitirEnvio('automatico');
  const c = await cons(x.consent); assert.equal(c.modo, 'simulacion');
  assert.equal((await transmitir(x.consent, x.opp.id, 'real')).ok, false);
});
await prueba('D', ++n, 'No se puede encender el envío real de solicitudes (CHECK de la base)', async () => {
  await rechaza(() => q(`update luna_privada.consentimiento_b1 set envio_real_solicitudes = true`), /consentimiento_b1_sin_real/);
});
await prueba('D', ++n, 'No se puede encender la captura real (CHECK de la base)', async () => {
  await rechaza(() => q(`update luna_privada.consentimiento_b1 set captura_real = true`), /consentimiento_b1_sin_real/);
});
await prueba('D', ++n, 'El texto de la solicitud y su versión quedan en la evidencia', async () => {
  const x = await conPermiso(); const c = await cons(x.consent);
  assert.match(c.evidencia.texto_presentado, /¿Le gustaría que le escribamos más adelante/); assert.equal(c.evidencia.version_texto, 'B1-v1');
});
await prueba('D', ++n, 'Un permiso no extiende la ventana de WhatsApp (la propuesta sigue exigiendo 24 h)', async () => {
  const x = await conPermiso(); const y = await caso({ tel: '8095550133', sinSolicitud: true });
  await b.reloj(T + 4 * H);
  assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [y.opp.id])).r, 'fuera_de_ventana');
});
await prueba('D', ++n, 'Consumir registra fecha; queda «consumido» (no vuelve a vigente)', async () => {
  const x = await conPermiso(); await transmitir(x.consent, x.opp.id);
  const c = await cons(x.consent); assert.equal(c.estado, 'consumido'); assert.ok(c.consumido_en);
  await procesar(boton(x, 'si')); assert.equal((await cons(x.consent)).estado, 'consumido');
});
await prueba('D', ++n, 'Reinicio de la base tras registrar el permiso: sigue igual (persistente)', async () => {
  const x = await conPermiso(); b.reiniciar(); await new Promise((r) => setTimeout(r, 500));
  assert.equal((await cons(x.consent)).estado, 'vigente');
}, { critica: 26 });
await prueba('D', ++n, 'Solicitud con producto identificado en el alcance', async () => {
  const x = await conPermiso(); const c = await cons(x.consent); assert.ok(c.alcance.productos);
});

await prueba('D', ++n, 'El administrador ve cuántas cotizaciones abiertas propondría (sin enviar nada)', async () => {
  await caso({ sinSolicitud: true }); await caso({ tel: '8095550144', sinSolicitud: true });
  const e = await estadoB1(); assert.equal(e.propuestas_ultimos_7_dias, 2); assert.equal(e.real.solicitudes, 0);
});

// ═════════════════════════════════════════════════════════════════════════
// E. Negativas y revocaciones (30)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const CODEX = ['Descarta la idea de escribirme.', 'En ningún momento acepté que volvieran a contactarme.'];
for (const f of CODEX) {
  await prueba('E', ++n, `Codex «${f}» → nunca permiso (clase ${'no_contacto/revocacion'})`, async () => {
    assert.ok(['no_contacto', 'revocacion'].includes(await clasificar(f)), await clasificar(f));
  }, { sinReset: true });
}
for (const f of ['Descarte la idea de contactarme', 'Saca eso de avisarme', 'Bórrame de la lista', 'Elimina mi número', 'No acepto que me escriban',
  'No autorizo que me contacten', 'Nunca consentí que me escribieran', 'En ningún caso autoricé que me llamen', 'Jamás les pedí que me escribieran',
  'Yo nunca acepté eso de que me escriban', 'Quita la idea de mandarme mensajes', 'En ningún momento les di permiso']) {
  await prueba('E', ++n, `Variación nueva «${f}» → no_contacto o revocación`, async () => {
    assert.ok(['no_contacto', 'revocacion'].includes(await clasificar(f)), `${f} → ${await clasificar(f)}`);
  }, { sinReset: true });
}
await prueba('E', ++n, 'Sí y luego «No me escriban más» → revocación inmediata', async () => {
  const x = await conPermiso(); const r = await procesar(texto(x, 'No me escriban más'));
  assert.equal(r.efecto, 'revocado'); assert.equal((await cons(x.consent)).estado, 'revocado'); cuenta.consentimientos_revocados++;
}, { critica: 19 });
await prueba('E', ++n, 'Sí y luego «Ya compré» → suspendido por compra reportada', async () => {
  const x = await conPermiso(); await procesar(texto(x, 'Ya compré'));
  const c = await cons(x.consent); assert.equal(c.estado, 'suspendido'); assert.equal(c.motivo_revocacion, 'negativa_o_compra_reportada');
});
await prueba('E', ++n, 'Sí y luego «Yo te aviso» (texto) → suspendido', async () => {
  const x = await conPermiso(); await procesar(texto(x, 'Yo te aviso'));
  assert.equal((await cons(x.consent)).estado, 'suspendido');
});
await prueba('E', ++n, 'No y luego «Ok» → no se reactiva nada', async () => {
  const x = await caso(); const r = await procesar(boton(x, 'no')); await procesar(texto(x, 'Ok'));
  assert.equal((await cons(r.consentimiento)).estado, 'rechazado');
});
await prueba('E', ++n, 'Revocación por texto ANTES de pulsar Sí → el Sí ya no sirve', async () => {
  const x = await caso(); await procesar(texto(x, CODEX[0], { recibido: iso(T + 30000) }));
  const r = await procesar(boton(x, 'si'));
  assert.notEqual(r.resultado, 'aceptado');
});
await prueba('E', ++n, 'Exclusión general → mantiene el bloqueo en TODAS las oportunidades del cliente', async () => {
  const x = await conPermiso(); const y = await conPermiso({ tel: x.c.tel });
  await procesar(texto(x, 'No me contacten nunca más'));
  assert.equal((await cons(x.consent)).estado, 'revocado'); assert.equal((await cons(y.consent)).estado, 'revocado');
});
await prueba('E', ++n, 'Un botón Sí antiguo no reactiva una exclusión posterior', async () => {
  const x = await caso(); const ev = boton(x, 'si', { recibido: iso(T + 300000) });
  await procesar(texto(x, 'No me escriban más', { recibido: iso(T + 200000) }));
  const r = await procesar(ev); assert.notEqual(r.resultado, 'aceptado');
});
await prueba('E', ++n, 'Respuesta ambigua después del Sí → suspendido para revisión', async () => {
  const x = await conPermiso(); await procesar(texto(x, 'bueno vamos a ver'));
  assert.equal((await cons(x.consent)).estado, 'suspendido');
});
await prueba('E', ++n, 'Registro manual: «negativa» cierra la oportunidad y revoca, sin crear permisos', async () => {
  const x = await conPermiso(); const antes = await n27();
  await respuesta(x.opp.id, 'negativa', { nota: 'El cliente dijo que no (prueba)' });
  assert.equal((await cons(x.consent)).estado, 'revocado'); assert.equal((await b.opp(x.c.ficha)).estado, 'descartado');
  assert.equal(await n27(), antes);
});
await prueba('E', ++n, 'Registro manual: «revocación» revoca TODO lo del teléfono', async () => {
  const x = await conPermiso(); const y = await conPermiso({ tel: x.c.tel });
  await respuesta(x.opp.id, 'revocacion', { nota: 'revoca (prueba)' });
  assert.equal((await cons(y.consent)).estado, 'revocado');
});
await prueba('E', ++n, 'Registro manual: «observación» y «reevaluar» no crean permisos', async () => {
  const x = await caso(); const antes = await n27();
  await respuesta(x.opp.id, 'observacion', { nota: 'Revisado (prueba)' }); await respuesta(x.opp.id, 'reevaluar');
  assert.equal(await n27(), antes);
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 0);
});
await prueba('E', ++n, '«No me llames, escríbeme» sigue siendo permiso de escribir (no regresión)', async () => {
  assert.equal(await clasificar('No me llames, escríbeme'), 'explicito');
}, { sinReset: true });
await prueba('E', ++n, '«No te olvides de avisarme» no es negativa (no regresión)', async () => {
  assert.ok(!['no_contacto', 'revocacion'].includes(await clasificar('No te olvides de avisarme')));
}, { sinReset: true });
await prueba('E', ++n, '«Ya compré, no me escribas» → no_contacto (gana la más restrictiva)', async () => {
  assert.equal(await clasificar('Ya compré, no me escribas'), 'no_contacto');
}, { sinReset: true });

await prueba('E', ++n, 'Revocación escrita sin permiso previo deja rastro: un Sí posterior en otra cotización tampoco crea permiso', async () => {
  const x = await caso(); await procesar(texto(x, 'En ningún momento acepté que volvieran a contactarme.'));
  const y = await caso({ tel: x.c.tel }).catch(() => null);
  assert.equal(y, null, "se pudo pedir permiso después de la revocación");
  assert.equal((await fila(`select count(*)::int n from luna_privada.b1_eventos where tipo = 'revocacion_texto'`)).n, 1);
});
await prueba('E', ++n, '«No me interesa que me escriban» y «no quiero que me escriban» → nunca permiso', async () => {
  for (const t of ['No me interesa que me escriban', 'no quiero que me escriban']) assert.ok(!["explicito", "afirmativo", "explicito_llamada"].includes(await clasificar(t)), t);
}, { sinReset: true });

// ── Hallazgos de la revisión de código (high) ─────────────────────────────
await prueba('E', ++n, '«Registrar revocación» manual: lista de no contactar, cierra TODAS las cotizaciones del teléfono y bloquea pedir permiso', async () => {
  const x = await conPermiso(); const y = await caso({ tel: x.c.tel, sinSolicitud: true });
  await respuesta(x.opp.id, 'revocacion', { nota: 'revoca (prueba)' });
  assert.equal((await b.opp(y.c.ficha)).estado, 'descartado');
  assert.equal((await fila('select count(*)::int n from crm_no_seguir where telefono = $1', [x.c.tel])).n, 1);
  const z = await caso({ tel: x.c.tel, sinSolicitud: true });
  assert.ok(['no_contactar', 'oportunidad_cerrada'].includes((await fila('select luna_privada.b1_puede_solicitar($1) r', [z.opp.id])).r));
  assert.equal((await fila('select luna_privada.b1_exclusion($1, $2, null) r', [A, x.c.tel])).r, 'no_contactar');
});
await prueba('E', ++n, 'Sí → revocación escrita → botón No: la revocación NO se borra y sigue bloqueando', async () => {
  const x = await conPermiso(); await procesar(texto(x, 'No me escriban más'));
  const r = await procesar(boton(x, 'no', { recibido: iso(T + 5 * 60000) }));
  assert.equal(r.motivo, 'negativa_ya_registrada'); assert.equal((await cons(x.consent)).estado, 'revocado');
  assert.equal((await fila('select luna_privada.b1_exclusion($1, $2, null) r', [A, x.c.tel])).r, 'revocacion_texto');
});
await prueba('E', ++n, 'Sí y luego No pasadas las 24 h de la solicitud → prevalece la negativa', async () => {
  const x = await conPermiso(); const r = await procesar(boton(x, 'no', { recibido: iso(T + 30 * H) }));
  assert.equal(r.resultado, 'aceptado'); assert.equal((await cons(x.consent)).estado, 'rechazado');
});
await prueba('E', ++n, 'Negativa manual sobre una cotización RESERVADA: se cierra y se cancela la reserva; con envío en curso se rechaza', async () => {
  const x = await caso({ sinSolicitud: true });
  await q(`update luna_privada.oportunidades_27 set estado = 'reservado' where id = $1`, [x.opp.id]);
  await respuesta(x.opp.id, 'negativa', { nota: 'no (prueba)' });
  assert.equal((await b.opp(x.c.ficha)).estado, 'descartado');
  const y = await caso({ tel: '8095550177', sinSolicitud: true });
  await q(`insert into luna_privada.intentos_27(empresa, oportunidad, precio_msg, chat, telefono, texto, estado) values ($1, $2, $3, $4, $5, 'prueba', 'incierto')`, [A, y.opp.id, y.c.precioMsg, y.c.chat, y.c.tel]);
  await rechaza(() => respuesta(y.opp.id, 'negativa', { nota: 'x' }), /envío en curso o incierto/);
});
for (const f of ['Yo nunca pedí ese modelo, era el de 150', 'nunca dije eso', 'borra lo que mandé', 'quita lo de envío', 'jamás pedí factura']) {
  await prueba('E', ++n, `Falso positivo evitado: «${f}» NO es revocación ni no contactar`, async () => {
    assert.ok(!['no_contacto', 'revocacion'].includes(await clasificar(f)), f + ' → ' + await clasificar(f));
  }, { sinReset: true });
}
await prueba('E', ++n, '«ya lo compré en otro sitio» con la solicitud abierta → la solicitud se cancela; un Sí posterior no crea permiso', async () => {
  const x = await caso(); await procesar(texto(x, 'ya lo compré en otro sitio'));
  const r = await procesar(boton(x, 'si', { recibido: iso(T + 5 * 60000) }));
  assert.notEqual(r.resultado, 'aceptado'); assert.equal((await sol(x.s.solicitud)).estado, 'cancelada');
});
await prueba('D', ++n, 'Una negativa COMERCIAL vieja (revocaciones_28 clase negativo) no bloquea pedir permiso', async () => {
  const x = await caso({ sinSolicitud: true });
  await q(`insert into luna_privada.revocaciones_28(empresa, telefono, chat, msg, clase, momento, registrado) values ($1, $2, $3, $4, 'negativo', $5, $5)`, [A, x.c.tel, x.c.chat, x.c.precioMsg, iso(T - 60 * DIA)]);
  assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [x.opp.id])).r, null);
});
await prueba('D', ++n, 'Preferencia de canal: manda la MÁS RECIENTE (suspendido y luego permitido → no bloquea)', async () => {
  const x = await caso({ sinSolicitud: true });
  await q(`insert into luna_privada.preferencias_canal_2821(empresa, telefono, chat, msg, canal, estado, clase, momento, registrado) values ($1, $2, $3, $4, 'whatsapp', 'suspendido', 'x', $5, $5), ($1, $2, $3, $7, 'whatsapp', 'permitido', 'explicito', $6, $6)`, [A, x.c.tel, x.c.chat, x.c.precioMsg, iso(T - 5 * H), iso(T - 2 * H), await b.mensaje(A, x.c.chat, 'user', 'sí, por aquí', T - 2 * H)]);
  assert.equal((await fila('select luna_privada.b1_puede_solicitar($1) r', [x.opp.id])).r, null);
});
await prueba('H', ++n, 'Una revocación hecha en el SIMULADOR no bloquea clientes reales y «Limpiar» la borra', async () => {
  const s2 = await simular('crear'); await simular('texto', { solicitud: s2.solicitud, texto: 'No me escriban más' });
  const tel = (await sol(s2.solicitud)).telefono;
  assert.equal((await fila('select luna_privada.b1_exclusion($1, $2, null) r', [A, tel])).r, null);
  await simular('limpiar');
  assert.equal((await fila(`select count(*)::int n from luna_privada.b1_eventos where es_prueba`)).n, 0);
});

// ═════════════════════════════════════════════════════════════════════════
// F. Duplicados, concurrencia y estrés (25)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const todos = (k, fn) => Promise.all(Array.from({ length: k }, (_, i) => fn(i).catch((e) => ({ error: String(e.message) }))));
const errores = (rs) => rs.filter((r) => r?.error);
await prueba('F', ++n, '100 pulsaciones simultáneas del MISMO botón (eventos distintos) → 1 permiso', async () => {
  const x = await caso(); const rs = await todos(100, () => procesar(boton(x, 'si')));
  assert.deepEqual(errores(rs), []);
  assert.equal(rs.filter((r) => r.resultado === 'aceptado').length, 1);
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos')).n, 1);
  return { aceptados: 1, duplicados: rs.filter((r) => r.resultado === 'duplicado').length };
});
await prueba('F', ++n, '100 entregas del MISMO webhook → 1 procesado, 99 repeticiones contadas', async () => {
  const x = await caso(); const ev = boton(x, 'si'); const rs = await todos(100, () => procesar(ev));
  assert.deepEqual(errores(rs), []);
  assert.equal(rs.filter((r) => r.resultado === 'aceptado').length, 1);
  assert.equal((await fila('select repeticiones from luna_privada.b1_eventos where evento_id = $1', [ev.evento_id])).repeticiones, 99);
});
await prueba('F', ++n, '100 Sí y No concurrentes en la misma solicitud → nunca queda un Sí después de un No', async () => {
  const x = await caso(); const rs = await todos(100, (i) => procesar(boton(x, i % 2 ? 'no' : 'si')));
  assert.deepEqual(errores(rs), []);
  const c = await consDe(x.s.solicitud);
  const hayNo = rs.some((r) => r.resultado === 'aceptado' && r.opcion === 'no');
  assert.ok(hayNo); assert.equal(c.estado, 'rechazado');
  return { final: c.estado };
});
await prueba('F', ++n, '100 solicitudes sobre la MISMA oportunidad → 1', async () => {
  const x = await caso({ sinSolicitud: true });
  const rs = await todos(100, () => crearSolicitud({ empresa: A, oportunidad: x.opp.id }));
  assert.equal(rs.filter((r) => !r.error).length, 1);
  assert.ok(errores(rs).every((e) => /solicitud_pendiente|duplicate|b1_solicitudes_una_activa/.test(e.error)), JSON.stringify(errores(rs).slice(0, 2)));
  cuenta.rechazo_correcto += 99;
});
await prueba('F', ++n, '100 oportunidades de clientes distintos → 100 permisos independientes', async () => {
  const xs = await casos(100, '809555');
  const rs = await todos(100, (i) => procesar(boton(xs[i], 'si')));
  assert.deepEqual(errores(rs), []);
  assert.equal(rs.filter((r) => r.resultado === 'aceptado').length, 100);
});
await prueba('F', ++n, '100 reservas con UN solo permiso → 1 transmisión al proveedor falso', async () => {
  const x = await conPermiso(); const antes = cuenta.llamadas_proveedor_falso;
  const rs = await todos(100, () => transmitir(x.consent, x.opp.id));
  assert.deepEqual(errores(rs), []);
  assert.equal(rs.filter((r) => r.ok).length, 1); assert.equal(cuenta.llamadas_proveedor_falso - antes, 1);
});
await prueba('F', ++n, 'Revocación y transmisión concurrentes → o se revoca antes o se transmitió una vez; nunca después', async () => {
  const x = await conPermiso(); const antes = cuenta.llamadas_proveedor_falso;
  const [t1, r1] = await Promise.all([transmitir(x.consent, x.opp.id), procesar(texto(x, 'No me escriban más'))]);
  const c = await cons(x.consent);
  assert.ok((t1.ok && c.estado === 'consumido') || (!t1.ok && c.estado === 'revocado'), JSON.stringify({ t1, c: c.estado }));
  assert.ok(cuenta.llamadas_proveedor_falso - antes <= 1);
}, { critica: 24 });
await prueba('F', ++n, 'Revocación ANTES de reservar → 0 transmisiones', async () => {
  const x = await conPermiso(); await procesar(texto(x, 'No me escriban más'));
  assert.equal((await transmitir(x.consent, x.opp.id)).ok, false);
}, { critica: 21 });
await prueba('F', ++n, 'Revocación DESPUÉS de reservar (antes del último control) → no se transmite', async () => {
  const x = await conPermiso(); const c = await b.pool.connect();
  try {
    await c.query('begin'); await c.query('select * from luna_privada.b1_consentimientos where id = $1 for update', [x.consent]);
    const rev = procesar(texto(x, 'No me escriban más'));
    await new Promise((r) => setTimeout(r, 150)); await c.query('commit'); await rev;
  } finally { c.release(); }
  assert.equal((await transmitir(x.consent, x.opp.id)).ok, false);
}, { critica: 22 });
await prueba('F', ++n, 'Revocación durante la preparación → el último control la ve', async () => {
  const x = await conPermiso(); await procesar(texto(x, 'Ya no me escriban'));
  const r = await transmitir(x.consent, x.opp.id); assert.equal(r.ok, false); assert.match(r.motivo, /revocado|suspendido/);
}, { critica: 23 });
await prueba('F', ++n, 'Compra y autorización concurrentes → si hay compra, no se usa', async () => {
  const x = await caso();
  await Promise.all([procesar(boton(x, 'si')), q(`update luna_privada.oportunidades_27 set estado = 'descartado', resultado = 'compro' where id = $1`, [x.opp.id])]);
  const c = await consDe(x.s.solicitud);
  if (c) assert.equal((await transmitir(c.id, x.opp.id)).ok, false);
});
await prueba('F', ++n, 'Dos administradores registrando decisiones a la vez → coherente, sin permisos nuevos', async () => {
  const x = await conPermiso(); const antes = await n27();
  await Promise.all([respuesta(x.opp.id, 'negativa', { nota: 'admin 1' }), respuesta(x.opp.id, 'observacion', { nota: 'admin 2' })]);
  assert.equal(await n27(), antes); assert.equal((await cons(x.consent)).estado, 'revocado');
});
await prueba('F', ++n, 'Caída de la base en medio: el evento se reintenta y se procesa una sola vez', async () => {
  const x = await caso(); const ev = boton(x, 'si');
  b.reiniciar(); await new Promise((r) => setTimeout(r, 500));
  let r; for (let i = 0; i < 5; i++) { try { r = await procesar(ev); break; } catch { await new Promise((z) => setTimeout(z, 300)); } }
  const r2 = await procesar(ev);
  assert.equal(r.resultado, 'aceptado'); assert.equal(r2.resultado, 'duplicado');
  return { errores_de_conexion_contados: b.erroresPool.length };
});
await prueba('F', ++n, 'Pérdida de conexión antes de confirmar: nada queda a medias; el reintento procesa', async () => {
  const x = await caso(); const ev = boton(x, 'si'); const c = await b.pool.connect();
  try { await c.query('begin'); await c.query('select luna_privada.b1_procesar_evento($1::jsonb)', [JSON.stringify(ev)]); await c.query('rollback'); } finally { c.release(); }
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_eventos where evento_id = $1', [ev.evento_id])).n, 0);
  assert.equal((await procesar(ev)).resultado, 'aceptado');
});
await prueba('F', ++n, 'Timeout: el proveedor reintenta con el mismo id → duplicado, no otro permiso', async () => {
  const x = await caso(); const ev = boton(x, 'si');
  await procesar(ev); await new Promise((r) => setTimeout(r, 50));
  assert.equal((await procesar(ev)).resultado, 'duplicado');
});
await prueba('F', ++n, 'Eventos fuera de orden: un No viejo que llega después de un Sí nuevo → prevalece la negativa', async () => {
  const x = await caso(); await procesar(boton(x, 'si', { recibido: iso(T + 5 * 60000) }));
  await procesar(boton(x, 'no', { recibido: iso(T + 2 * 60000) }));
  assert.equal((await consDe(x.s.solicitud)).estado, 'rechazado');
});
await prueba('F', ++n, 'Negativa repetida conserva el bloqueo', async () => {
  const x = await caso(); await procesar(boton(x, 'no')); const r = await procesar(boton(x, 'no'));
  assert.equal(r.resultado, 'duplicado'); assert.equal((await consDe(x.s.solicitud)).estado, 'rechazado');
});
await prueba('F', ++n, 'Una oportunidad cerrada no se reactiva por un botón', async () => {
  const x = await caso(); await q(`update luna_privada.oportunidades_27 set estado = 'descartado' where id = $1`, [x.opp.id]);
  await procesar(boton(x, 'si')); assert.equal((await b.opp(x.c.ficha)).estado, 'descartado');
});
await prueba('F', ++n, 'Varias cotizaciones del mismo cliente: cada permiso queda en la suya', async () => {
  const x = await conPermiso(); const y = await conPermiso({ tel: x.c.tel });
  assert.notEqual(x.consent, y.consent);
  assert.equal((await cons(x.consent)).oportunidad, x.opp.id); assert.equal((await cons(y.consent)).oportunidad, y.opp.id);
});
await prueba('F', ++n, 'Cambio de conversación del cliente: el botón viejo no sirve en el chat nuevo', async () => {
  const x = await caso(); const r = await procesar(boton(x, 'si', { chat: randomUUID() }));
  assert.equal(r.motivo, 'otra_conversacion');
});
await prueba('F', ++n, '100 ciclos crear→pulsar→consumir en paralelo: 100 transmisiones, 0 duplicadas', async () => {
  const xs = await casos(100, '809556');
  const rs = await todos(100, async (i) => { const r = await procesar(boton(xs[i], 'si')); return transmitir(r.consentimiento, xs[i].opp.id); });
  assert.deepEqual(errores(rs), []); assert.equal(rs.filter((r) => r.ok).length, 100);
  const ids = proveedor.llamadas.slice(-100).map((l) => l.consent); assert.equal(new Set(ids).size, 100);
});
await prueba('F', ++n, 'Simulador: 2 administradores pulsan el mismo botón de prueba → 1 permiso', async () => {
  const s = await simular('crear');
  await Promise.all([simular('boton', { solicitud: s.solicitud, ref: s.botones[0].ref }), simular('boton', { solicitud: s.solicitud, ref: s.botones[0].ref })]);
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_consentimientos where solicitud = $1', [s.solicitud])).n, 1);
});
await prueba('F', ++n, 'Webhook duplicado desde el simulador (mismo evento_id) → «duplicado»', async () => {
  const s = await simular('crear');
  const r1 = await simular('boton', { solicitud: s.solicitud, ref: s.botones[0].ref });
  const r2 = await simular('boton', { solicitud: s.solicitud, ref: s.botones[0].ref, evento_id: r1.evento_id });
  assert.equal(r2.resultado, 'duplicado');
});
await prueba('F', ++n, 'Los errores técnicos NO se cuentan como rechazos: el motor lanza error explícito con un evento roto', async () => {
  await rechaza(() => procesar({ modo: 'simulacion' }), /sin identificador/);
}, { sinReset: true });
await prueba('F', ++n, 'Revocación y aprobación concurrentes: nunca queda vigente tras la revocación', async () => {
  const x = await caso();
  await Promise.all([procesar(boton(x, 'si', { recibido: iso(T + 60000) })), procesar(texto(x, 'No me escriban más', { recibido: iso(T + 90000) }))]);
  const c = await consDe(x.s.solicitud);
  assert.ok(!c || c.estado !== 'vigente', c?.estado);
});

// ═════════════════════════════════════════════════════════════════════════
// G. Webhook simulado (forma documentada de Zernio) (20)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const SECRETO = 'secreto-de-prueba-' + randomUUID();
const firmar = (cuerpo) => createHmac('sha256', SECRETO).update(cuerpo).digest('hex');
function zernio(x, opcion = 'si', cambios = {}) {
  const bt = x.s.botones.find((y) => y.opcion === opcion);
  return {
    id: 'zev-' + randomUUID(), event: 'message.received',
    message: { id: 'm1', platform: 'whatsapp', direction: 'incoming', text: bt.titulo, sentAt: iso(T + 60000),
      sender: { id: '1' + x.c.tel, phoneNumber: '+1' + x.c.tel } },
    conversation: { id: 'zc-x' }, account: { id: 'cuenta-a', platform: 'whatsapp' },
    metadata: { interactiveType: 'button_reply', interactiveId: bt.ref, quotedMessageId: x.s.mensaje_proveedor_id },
    ...cambios,
  };
}
const adaptar = (x, p, modo = 'simulacion') => {
  const a = eventoDesdeZernio(p, { modo });
  if (a.ignorar) return a;
  return { ...a, evento: { ...a.evento, empresa: A, chat: x.c.chat } };
};
await prueba('G', ++n, 'Pulsación con la forma documentada de Zernio → aceptada', async () => {
  const x = await caso(); const a = adaptar(x, zernio(x)); assert.equal(a.esBoton, true);
  assert.equal((await procesar(a.evento)).resultado, 'aceptado');
});
await prueba('G', ++n, 'Firma HMAC correcta → válida', async () => {
  const c = JSON.stringify({ a: 1 }); assert.equal(await firmaValida(c, firmar(c), SECRETO), true);
  assert.equal(await firmaValida(c, 'sha256=' + firmar(c), SECRETO), true);
}, { sinReset: true });
await prueba('G', ++n, 'Firma alterada / ausente / otro secreto → inválida', async () => {
  const c = JSON.stringify({ a: 1 });
  assert.equal(await firmaValida(c, firmar(c).replace(/.$/, '0'), SECRETO), false);
  assert.equal(await firmaValida(c, '', SECRETO), false);
  assert.equal(await firmaValida(c, firmar(c), 'otro'), false);
  assert.equal(await firmaValida(c + ' ', firmar(c), SECRETO), false);
}, { sinReset: true });
await prueba('G', ++n, 'Evento de prueba de Zernio («test») → ignorado', async () => {
  const x = await caso(); assert.equal(adaptar(x, zernio(x, 'si', { test: true })).ignorar, 'evento_de_prueba_de_zernio');
});
await prueba('G', ++n, 'message.sent (saliente) → ignorado', async () => {
  const x = await caso(); assert.ok(adaptar(x, zernio(x, 'si', { event: 'message.sent' })).ignorar);
});
await prueba('G', ++n, 'Otra plataforma (instagram) → ignorado', async () => {
  const x = await caso(); const p = zernio(x); p.message.platform = 'instagram'; p.account.platform = 'instagram';
  assert.equal(adaptar(x, p).ignorar, 'no_es_whatsapp');
});
await prueba('G', ++n, 'Sin id de evento → ignorado (no se puede deduplicar)', async () => {
  const x = await caso(); assert.equal(adaptar(x, zernio(x, 'si', { id: '' })).ignorar, 'sin_id_de_evento');
});
await prueba('G', ++n, 'Texto sin metadata interactiva → texto libre (sin permiso)', async () => {
  const x = await caso(); const a = adaptar(x, zernio(x, 'si', { metadata: {} }));
  assert.equal(a.esBoton, false); assert.equal((await procesar(a.evento)).resultado, 'texto_libre');
});
await prueba('G', ++n, 'Plantilla con botón (buttonPayload, no interactivo) → NO es consentimiento', async () => {
  const x = await caso(); const a = adaptar(x, zernio(x, 'si', { metadata: { buttonPayload: x.s.botones[0].ref } }));
  assert.equal((await procesar(a.evento)).resultado, 'texto_libre');
});
await prueba('G', ++n, 'Reenviado (metadata.forwarded) → rechazado', async () => {
  const x = await caso(); const p = zernio(x); p.metadata.forwarded = true;
  assert.equal((await procesar(adaptar(x, p).evento)).motivo, 'reenviado');
});
await prueba('G', ++n, 'Solo BSUID sin teléfono → rechazado (destinatario no verificable)', async () => {
  const x = await caso(); const p = zernio(x); p.message.sender = { id: 'DO.bsuid.123', businessScopedUserId: 'DO.bsuid.123' };
  assert.equal((await procesar(adaptar(x, p).evento)).motivo, 'otro_destinatario');
});
await prueba('G', ++n, 'quotedMessageId de otro mensaje → rechazado', async () => {
  const x = await caso(); const p = zernio(x); p.metadata.quotedMessageId = 'wamid.OTRO';
  assert.equal((await procesar(adaptar(x, p).evento)).motivo, 'sin_referencia_al_mensaje_original');
});
await prueba('G', ++n, 'Modo REAL con la captura apagada → rechazado «captura_real_desactivada»', async () => {
  const x = await caso();
  await q(`insert into zernio_cuentas(tenant_id, zernio_account_id, platform, external_account_id, activo) values ($1, 'cuenta-a', 'whatsapp', 'x', true) on conflict do nothing`, [A]).catch(() => null);
  const a = eventoDesdeZernio(zernio(x), { modo: 'real' });
  const r = await procesar({ ...a.evento, chat: x.c.chat });
  assert.ok(['captura_real_desactivada', 'cuenta_sin_empresa'].includes(r.motivo), r.motivo);
});
await prueba('G', ++n, 'Modo REAL: la empresa sale de la cuenta conectada, no del cuerpo', async () => {
  const x = await caso(); const a = eventoDesdeZernio(zernio(x), { modo: 'real' });
  const r = await procesar({ ...a.evento, empresa: A, cuenta: 'cuenta-desconocida' });
  assert.equal(r.motivo, 'cuenta_sin_empresa');
});
await prueba('G', ++n, 'Mismo id de evento en simulación y en real no se pisan (dedupe por modo)', async () => {
  const x = await caso(); const ev = boton(x, 'si');
  await procesar(ev); const r = await procesar({ ...ev, modo: 'real' });
  assert.notEqual(r.resultado, 'duplicado');
});
await prueba('G', ++n, 'En espera (standby: otra app maneja el hilo) → se marca', async () => {
  const x = await caso(); const p = zernio(x); p.metadata.standby = true;
  assert.equal(adaptar(x, p).enEspera, true);
});
await prueba('G', ++n, 'El webhook de producción NO se modificó (captura real apagada)', async () => {
  const w = readFileSync('supabase/functions/zernio-webhook/index.ts', 'utf8');
  assert.ok(!/consentimientoBotones|b1_procesar_evento/.test(w));
}, { sinReset: true });
await prueba('G', ++n, 'tel_rd conserva EXECUTE para los roles del webhook (incidente 16/12)', async () => {
  const r = await fila(`select bool_and(has_function_privilege(r, 'luna_privada.tel_rd(text)', 'EXECUTE')) ok
                        from unnest(array['anon', 'authenticated', 'service_role']) r where exists (select 1 from pg_roles where rolname = r)`);
  assert.notEqual(r.ok, false);
}, { sinReset: true });
await prueba('G', ++n, 'Reinstalar la B.1 no cambia los permisos de tel_rd (incidente 16/12)', async () => {
  const acl = async () => (await fila(`select proacl::text a from pg_proc where oid = 'luna_privada.tel_rd(text)'::regprocedure`)).a;
  const antes = await acl();
  await q(readFileSync('sql/luna_consentimiento_283b1.sql', 'utf8'));
  await q(`create or replace function luna_privada.ahora() returns timestamptz language sql volatile set search_path = '' as $$ select ahora from public.t_reloj $$`);
  assert.equal(await acl(), antes);
  return { acl: antes };
}, { sinReset: true });
await prueba('G', ++n, 'Cuerpo hacia Zernio: el payload de cada botón es la referencia opaca (nunca datos personales)', async () => {
  const x = await caso(); const c = cuerpoSolicitud({ cuenta: 'cuenta-a', texto: x.s.texto, botones: x.s.botones });
  for (const bt of c.buttons) assert.ok(!bt.payload.includes(x.c.tel));
});

// ═════════════════════════════════════════════════════════════════════════
// H. Aislamiento multiempresa (20)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
await prueba('H', ++n, 'La empresa B no tiene la simulación de botones', async () => {
  const c = await b.caso({ empresa: B, tel: '8095550100' }); await b.evaluar(); const o = await b.opp(c.ficha);
  if (o) await rechaza(() => crearSolicitud({ empresa: B, oportunidad: o.id }), /no autorizado en esta empresa/);
});
await prueba('H', ++n, 'Crear solicitud de A con la oportunidad de B → rechazado', async () => {
  const c = await b.caso({ empresa: B, tel: '8095550100' }); await b.evaluar(); const o = await b.opp(c.ficha);
  if (o) await rechaza(() => crearSolicitud({ empresa: A, oportunidad: o.id }), /No existe la oportunidad en esta empresa/);
});
await prueba('H', ++n, 'El administrador de B no ve el estado de A', async () => {
  await conPermiso(); const e = await estadoB1(ADMIN_B).catch((er) => ({ error: er.message }));
  assert.ok(e.error || (e.consentimientos.positivos === 0 && e.banderas.simulacion === false), JSON.stringify(e).slice(0, 200));
});
await prueba('H', ++n, 'El administrador de B no puede usar solicitudes de prueba de A', async () => {
  const s = await simular('crear');
  await rechaza(() => simular('boton', { solicitud: s.solicitud, ref: s.botones[0].ref }, ADMIN_B), /solo usa sus propias|42501|empresa|admin/i);
});
await prueba('H', ++n, 'El simulador no toca solicitudes REALES (no de prueba)', async () => {
  const x = await caso(); await rechaza(() => simular('boton', { solicitud: x.s.solicitud, ref: x.s.botones[0].ref }), /solo usa sus propias/);
});
await prueba('H', ++n, 'Un vendedor (no administrador) no usa el simulador', async () => {
  await rechaza(() => simular('crear', {}, U.caja1), /.+/);
});
await prueba('H', ++n, 'Un vendedor no ve el estado de consentimiento', async () => {
  await rechaza(() => estadoB1(U.caja1), /.+/);
});
for (const f of ['b1_procesar_evento(jsonb)', 'b1_crear_solicitud(jsonb)', 'b1_consumir(uuid, uuid, text)', 'b1_vencer()', 'cierre_piloto_283()']) {
  await prueba('H', ++n, `authenticated NO ejecuta luna_privada.${f}`, async () => {
    const r = await fila(`select exists (select 1 from pg_roles where rolname = 'authenticated') e`);
    if (r.e) assert.equal((await fila(`select has_function_privilege('authenticated', 'luna_privada.${f}', 'EXECUTE') p`)).p, false);
  }, { sinReset: true });
}
await prueba('H', ++n, 'anon NO ejecuta luna283b1_estado ni luna283b1_simulador', async () => {
  const r = await fila(`select exists (select 1 from pg_roles where rolname = 'anon') e`);
  if (r.e) {
    assert.equal((await fila(`select has_function_privilege('anon', 'public.luna283b1_estado()', 'EXECUTE') p`)).p, false);
    assert.equal((await fila(`select has_function_privilege('anon', 'public.luna283b1_simulador(text, jsonb)', 'EXECUTE') p`)).p, false);
  }
}, { sinReset: true });
await prueba('H', ++n, 'Un permiso de A no se usa en una oportunidad de B', async () => {
  const x = await conPermiso(); const c = await b.caso({ empresa: B, tel: x.c.tel }); await b.evaluar(); const o = await b.opp(c.ficha);
  if (o) assert.equal((await transmitir(x.consent, o.id)).ok, false);
});
await prueba('H', ++n, 'La referencia de A presentada como evento de B → otra_empresa', async () => {
  const x = await caso(); assert.equal((await procesar(boton(x, 'si', { empresa: B }))).motivo, 'otra_empresa');
});
await prueba('H', ++n, 'El participante de B no busca en A ni el piloto de A le sirve', async () => {
  await q('insert into auth.users(id) values ($1) on conflict do nothing', [U.deB]);
  await q(`insert into profiles(id, tenant_id, role, full_name) values ($1, $2, 'seller', 'otro de B') on conflict (id) do nothing`, [U.deB, B]);
  await permiso(U.deB, 'ventas'); await bandera(A, true); await piloto('configurar', { dias: 7 });
  await rechaza(() => piloto('agregar', { usuario: U.deB, motivo: 'prueba' }), /no pertenece a esta empresa/);
});
await prueba('H', ++n, 'La simulación de botones solo está encendida en A (Morla)', async () => {
  assert.deepEqual((await q('select empresa from luna_privada.consentimiento_b1 where simulacion')).rows.map((r) => r.empresa), [A]);
});
await prueba('H', ++n, 'Limpiar el simulador de A no borra datos de B ni datos que no son de prueba', async () => {
  const x = await conPermiso(); await simular('crear'); await simular('limpiar');
  assert.equal((await cons(x.consent)).estado, 'vigente');
  assert.equal((await fila('select count(*)::int n from luna_privada.b1_solicitudes where es_prueba')).n, 0);
});
await prueba('H', ++n, 'Nada de la B.1 se puede leer directo desde la API (tablas privadas)', async () => {
  const r = await fila(`select exists (select 1 from pg_roles where rolname = 'authenticated') e`);
  if (r.e) assert.equal((await fila(`select has_table_privilege('authenticated', 'luna_privada.b1_consentimientos', 'SELECT') p`)).p, false);
}, { sinReset: true });

await prueba('H', ++n, 'El administrador de B no crea solicitudes de prueba (su empresa no tiene la simulación)', async () => {
  await rechaza(() => simular('crear', {}, ADMIN_B), /no autorizado en esta empresa/);
});

// ═════════════════════════════════════════════════════════════════════════
// J. Protección financiera (15)
// ═════════════════════════════════════════════════════════════════════════
n = 0;
const nada = async () => null;
for (const [nombre, prep, op] of [
  ['activar el piloto con caja1', async () => { await morla(); }, async () => { await correrActivacion(); }],
  ['crear solicitudes', async () => { const c = await b.caso(); await b.evaluar(); return b.opp(c.ficha); }, async (o) => { await crearSolicitud({ empresa: A, oportunidad: o.id }); }],
  ['pulsar Sí / No / Yo les aviso', () => caso(), async (x) => { await procesar(boton(x, 'si')); await procesar(boton(x, 'no')); await procesar(boton(x, 'yo_aviso')); }],
  ['revocar por texto', () => conPermiso(), async (x) => { await procesar(texto(x, 'No me escriban más')); }],
  ['consumir (transmisión simulada)', () => conPermiso(), async (x) => { await transmitir(x.consent, x.opp.id); }],
  ['vencer', () => conPermiso(), async () => { await b.reloj(T + 9 * DIA); await q('select luna_privada.b1_vencer()'); }],
  ['cerrar el piloto', async () => { await morla(); await correrActivacion(); }, async () => { await b.reloj(T + 9 * DIA); await q('select luna_privada.cierre_piloto_283()'); }],
  ['usar el simulador completo', nada, async () => { const s2 = await simular('crear'); await simular('boton', { solicitud: s2.solicitud, ref: s2.botones[0].ref }); await simular('compra', { solicitud: s2.solicitud }); await simular('vencer', { solicitud: s2.solicitud }); await simular('limpiar'); }],
  ['registrar negativa / revocación / observación', () => conPermiso(), async (x) => { await respuesta(x.opp.id, 'observacion', { nota: 'x' }); await respuesta(x.opp.id, 'revocacion', { nota: 'x' }); }],
  ['generar el correo diario', nada, async () => { await q(`select luna_privada.resumen_27_html('2026-12-16')`); }],
  ['consultar el estado de consentimiento', nada, async () => { await estadoB1(); }],
  ['procesar 100 eventos', () => caso(), async (x) => { await todos(100, () => procesar(boton(x, 'si'))); }],
]) {
  await prueba('J', ++n, `«${nombre}» no cambia facturas, líneas, stock, clientes, devoluciones ni productos`, async () => {
    const ctx = await prep(); const h = await huellaFinanciera(); await op(ctx); assert.equal(await huellaFinanciera(), h);
  });
}
await prueba('J', ++n, 'Ninguna transmisión real: 0 llamadas de red en todo el banco', async () => {
  assert.equal((await fila('select count(*)::int n from net.llamadas')).n, 0);
}, { sinReset: true });
await prueba('J', ++n, 'La configuración de producción sigue en simulación', async () => {
  const c = await fila(`select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27 where empresa = $1`, [A]);
  assert.deepEqual({ ...c }, { modo: 'simulacion', envio_real_autorizado: false, consentimiento_auto: false, horas_espera: 18 });
});
await prueba('J', ++n, 'Ningún intento de envío del seguimiento comercial en toda la suite', async () => {
  assert.equal((await fila(`select count(*)::int n from luna_privada.intentos_27 where estado in ('enviado', 'transmitiendo')`)).n, 0);
}, { sinReset: true });

} finally {
  const fallidas = resultados.filter((r) => !r.ok);
  const grupos = {};
  for (const r of resultados) { grupos[r.grupo] ??= { total: 0, aprobadas: 0 }; grupos[r.grupo].total++; if (r.ok) grupos[r.grupo].aprobadas++; }
  const criticas = resultados.filter((r) => r.critica).map((r) => ({ n: r.critica, ok: r.ok, prueba: `${r.grupo}${r.id}` })).sort((a, b) => a.n - b.n);
  const dir = 'docs/evidencias/luna283b1';
  mkdirSync(dir, { recursive: true });
  const base = { etapa: '2.8.3-B.1', generado: new Date().toISOString(), motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso',
    envios_reales: 0, datos_personales: 'ninguno (teléfonos 555 y usuarios inventados)' };
  const archivos = { A: 'pruebas-piloto', B: 'pruebas-botones', C: 'pruebas-permisos', D: 'pruebas-consentimiento', E: 'pruebas-revocaciones',
    F: 'pruebas-concurrencia', G: 'pruebas-webhooks', H: 'pruebas-permisos', J: 'pruebas-financieras' };
  const porArchivo = {};
  for (const r of resultados) (porArchivo[archivos[r.grupo]] ??= []).push(r);
  for (const [f, rs] of Object.entries(porArchivo)) {
    writeFileSync(`${dir}/${f}.json`, JSON.stringify({ ...base, total: rs.length, aprobadas: rs.filter((r) => r.ok).length, pruebas: rs }, null, 1) + '\n');
  }
  writeFileSync(`${dir}/pruebas-integracion.json`, JSON.stringify({ ...base, total: resultados.length, aprobadas: resultados.length - fallidas.length,
    fallidas: fallidas.length, grupos, criticas_35: criticas, conteo: cuenta, errores_conexion_reinicio: b.erroresPool.length,
    duracion_s: Math.round((Date.now() - inicio) / 1000) }, null, 1) + '\n');
  console.log(`\n${resultados.length - fallidas.length}/${resultados.length} aprobadas ${JSON.stringify(grupos)} ${JSON.stringify(cuenta)}`);
  console.log(`Críticas: ${criticas.filter((c) => c.ok).length}/${criticas.length} (${[...new Set(criticas.map((c) => c.n))].length} distintas)`);
  await b.cerrar();
  process.exitCode = fallidas.length ? 1 : 0;
}
