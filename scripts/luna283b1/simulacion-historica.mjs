// Simulación histórica 2.8.3-B.1 (Repuestos Morla): solicitudes de permiso por
// botón que Luna HABRÍA propuesto. Producción SOLO LECTURA; clasificación en
// PostgreSQL aislado con las funciones reales; al repositorio solo conteos.
// No se inventan pulsaciones ni consentimientos.
// Ventana A (fija): 2026-11-15T22:19:44.494702Z → 2026-12-15T22:19:44.494702Z
// Ventana B: últimos 30 días al momento de correr.
//   node scripts/luna283b1/simulacion-historica.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';
import { iniciarBanco } from '../luna27/banco.mjs';
process.env.LUNA283_COMPAT = '0';

const MORLA = '00000000-0000-0000-0000-000000000001';
const VENTANAS = {
  A: { desde: '2026-11-15T22:19:44.494702Z', hasta: '2026-12-15T22:19:44.494702Z' },
  B: { desde: new Date(Date.now() - 30 * 864e5).toISOString(), hasta: new Date().toISOString() },
};
async function leer(sql) {
  const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', {
    method: 'POST',
    headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `BEGIN READ ONLY;\n${sql}\n;ROLLBACK;` }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error('La consulta de lectura falló: ' + t.slice(0, 800));
  return JSON.parse(t);
}

const desde = VENTANAS.A.desde < VENTANAS.B.desde ? VENTANAS.A.desde : VENTANAS.B.desde;
const hasta = VENTANAS.A.hasta > VENTANAS.B.hasta ? VENTANAS.A.hasta : VENTANAS.B.hasta;
const t0 = Date.now();
const salientes = await leer(`
  select m.conversation_id::text chat, m.created_at::text creado, m.message_text texto, coalesce(m.message_type, 'text') tipo,
         m.status in ('sent', 'delivered', 'read') enviado,
         coalesce(m.raw_data->>'tipo', '') = '' and coalesce(m.raw_data->>'origen', '') not like 'luna_seguimiento%' normal,
         c.platform = 'whatsapp' and coalesce(c.metadata->>'grupo', 'false') not in ('true', 't', '1')
           and not public._ia_conversacion_excluida(c.id) chat_ok,
         (select string_agg(u.message_text, ' ') from (
            select u.message_text from public.sales_messages u
             where u.tenant_id = m.tenant_id and u.conversation_id = m.conversation_id and u.sender_type = 'user'
               and u.created_at < m.created_at and u.created_at > m.created_at - interval '24 hours'
             order by u.created_at desc, u.id desc limit 3) u) previo,
         exists (select 1 from public.sales_messages u where u.tenant_id = m.tenant_id and u.conversation_id = m.conversation_id
                  and u.sender_type = 'user' and u.created_at < m.created_at) hubo_cliente,
         exists (select 1 from public.crm_agente_acciones a where a.tenant_id = m.tenant_id and a.enviado_message_id = m.id
                  and a.herramientas::text like '%buscar_piezas%') herramienta,
         (c.cliente_id is not null or exists (select 1 from public.clientes k where k.tenant_id = c.tenant_id
            and right(regexp_replace(coalesce(k.telefono, ''), '[^0-9]', '', 'g'), 10) = right(regexp_replace(coalesce(c.customer_phone, ''), '[^0-9]', '', 'g'), 10)
            and length(regexp_replace(coalesce(c.customer_phone, ''), '[^0-9]', '', 'g')) >= 10)) identificado,
         exists (select 1 from luna_privada.consentimientos_27 k where k.empresa = c.tenant_id and k.revocado_en is null
            and k.telefono = right(regexp_replace(coalesce(c.customer_phone, ''), '[^0-9]', '', 'g'), 10)) con_consentimiento
    from public.sales_messages m
    join public.sales_conversations c on c.id = m.conversation_id and c.tenant_id = m.tenant_id
   where m.tenant_id = '${MORLA}' and m.sender_type = 'agent'
     and m.created_at >= '${desde}' and m.created_at < '${hasta}'
     and m.message_text ~ '[0-9]'`);
const entrantes = await leer(`
  select m.conversation_id::text chat, m.created_at::text creado, coalesce(m.message_text, '') texto, coalesce(m.message_type, 'text') tipo
    from public.sales_messages m
   where m.tenant_id = '${MORLA}' and m.sender_type = 'user'
     and m.created_at >= '${desde}' and m.created_at < (timestamptz '${hasta}' + interval '1 day')`);
const reales = (await leer(`
  select (select count(*) from luna_privada.vinculos_venta_27 where empresa = '${MORLA}' and anulado_en is null)::int vinculos_venta,
         (select count(*) from luna_privada.vinculos_caja_28 where empresa = '${MORLA}')::int vinculos_caja,
         (select count(*) from luna_privada.consentimientos_27 where empresa = '${MORLA}' and revocado_en is null)::int consentimientos_vivos,
         (select count(*) from luna_privada.aprobaciones_27 where empresa = '${MORLA}')::int aprobaciones,
         (select count(*) from luna_privada.intentos_27 where empresa = '${MORLA}' and estado in ('transmitiendo', 'enviado', 'incierto'))::int envios_reales`))[0];
const msLectura = Date.now() - t0;

// Clasificación con las funciones REALES de la 2.8.3-B.1 en un banco aislado.
const b = await iniciarBanco();
let cot; let con;
try {
  await b.usarPrecioDeProduccion();
  await b.q('create temp table s(i int, texto text, tipo text, previo text, herr boolean)');
  await b.q('create temp table e(i int, texto text)');
  const ins = async (tabla, filas, cols) => {
    for (let k = 0; k < filas.length; k += 500) {
      const trozo = filas.slice(k, k + 500);
      if (!trozo.length) continue;
      const vals = trozo.map((_, j) => '(' + cols.map((__, c) => `$${j * cols.length + c + 1}`).join(',') + ')').join(',');
      await b.q(`insert into ${tabla} values ${vals}`, trozo.flatMap((f, j) => cols.map((c) => (c === 'i' ? k + j : f[c]))));
    }
  };
  salientes.forEach((x) => { x.herr = x.herramienta; });
  await ins('s', salientes, ['i', 'texto', 'tipo', 'previo', 'herr']);
  await ins('e', entrantes, ['i', 'texto']);
  cot = (await b.q('select i, luna_privada.clase_cotizacion_281(texto, tipo, previo, herr) c from s order by i')).rows.map((x) => x.c);
  con = (await b.q('select i, luna_privada.clasificar_consentimiento_277(texto) c from e order by i')).rows.map((x) => x.c);
} finally { await b.cerrar(); }

const ms = (s) => Date.parse(s.replace(' ', 'T').replace(/\+00(:00)?$/, 'Z'));
const porChat = new Map();
entrantes.forEach((x, i) => { const l = porChat.get(x.chat) ?? []; l.push({ t: ms(x.creado), i }); porChat.set(x.chat, l); });
const EXCLUYE = ['no_contacto', 'revocacion'];

function ventana(nombre, { desde: d1, hasta: d2 }) {
  const t1 = Date.parse(d1); const t2 = Date.parse(d2);
  const conf = salientes.map((x, i) => [x, i]).filter(([x, i]) => ms(x.creado) >= t1 && ms(x.creado) < t2
    && x.enviado && x.normal && x.chat_ok && x.hubo_cliente && cot[i] === 'cotizacion_confirmada')
    .sort((a, z) => ms(a[0].creado) - ms(z[0].creado));
  let propuestas = 0; let respondieron = 0; let excluidos = 0; let sinIdent = 0; let dentro = 0; let fuera = 0; let duplicadas = 0;
  const pendientePorChat = new Map();   // chat → hasta cuándo seguiría pendiente una solicitud (vigencia 24 h)
  for (const [x] of conf) {
    const tq = ms(x.creado);
    const msgs = porChat.get(x.chat) ?? [];
    const ultimoCliente = Math.max(-Infinity, ...msgs.filter((m) => m.t <= tq).map((m) => m.t));
    const enVentana = tq - ultimoCliente < 24 * 3600e3;
    if (enVentana) dentro++; else fuera++;
    if (msgs.some((m) => m.t > tq && m.t < tq + 24 * 3600e3)) respondieron++;
    const excl = msgs.some((m) => m.t <= tq && EXCLUYE.includes(con[m.i]));
    if (excl) excluidos++;
    if (!x.identificado) sinIdent++;
    // Como el motor (b1_puede_solicitar): basta el teléfono del chat; la ficha de cliente no es requisito.
    if (!enVentana || excl) continue;
    if ((pendientePorChat.get(x.chat) ?? 0) > tq) { duplicadas++; continue; }
    propuestas++;
    pendientePorChat.set(x.chat, tq + 24 * 3600e3);
  }
  const p = propuestas;
  return {
    ventana: nombre, desde: d1, hasta: d2,
    datos_reales: { cotizaciones_detectadas: salientes.filter((x) => ms(x.creado) >= t1 && ms(x.creado) < t2 && x.enviado && x.normal && x.chat_ok && x.hubo_cliente).length,
      mensajes_de_clientes: entrantes.filter((x) => ms(x.creado) >= t1 && ms(x.creado) < t2).length },
    resultados_simulacion: {
      cotizaciones_confirmadas: conf.length,
      solicitudes_de_permiso_que_luna_habria_propuesto: propuestas,
      clientes_que_ya_habian_respondido_en_24h: respondieron,
      clientes_que_habrian_quedado_excluidos: excluidos,
      clientes_con_compra_verificable: reales.vinculos_venta + reales.vinculos_caja,
      clientes_sin_identificacion: sinIdent,
      oportunidades_dentro_de_la_ventana_24h: dentro,
      oportunidades_fuera_de_la_ventana_24h: fuera,
      solicitudes_duplicadas_evitadas: duplicadas,
      pulsaciones_reales: 0,
      seguimientos_realmente_autorizados: 0,
    },
    escenarios_hipoteticos: {
      nota: 'SIMULACIÓN MATEMÁTICA, no resultado comercial ni predicción: permisos = solicitudes propuestas × tasa de aceptación supuesta. Cada permiso autoriza UN seguimiento; no implica venta.',
      aceptacion_10: Math.round(p * 0.10), aceptacion_25: Math.round(p * 0.25), aceptacion_50: Math.round(p * 0.50),
    },
  };
}
const res = { A: ventana('A (fija)', VENTANAS.A), B: ventana('B (últimos 30 días)', VENTANAS.B) };
mkdirSync('docs/evidencias/luna283b1', { recursive: true });
writeFileSync('docs/evidencias/luna283b1/simulacion-historica.json', JSON.stringify({
  generado: new Date().toISOString(),
  fuente: 'producción en solo lectura (BEGIN READ ONLY … ROLLBACK); clasificación con las funciones reales de la 2.8.3-B.1 en PostgreSQL aislado y temporal',
  ms_lectura: msLectura, datos_personales_en_el_archivo: 'ninguno (solo conteos)',
  metodo: {
    confirmadas: 'mensaje saliente enviado, normal, WhatsApp sin grupo ni chat excluido, con mensaje previo del cliente, clase cotizacion_confirmada',
    propuesta: 'confirmada + teléfono del chat (no exige ficha de cliente, igual que el motor) + último mensaje del cliente hace menos de 24 h al cotizar + sin exclusión/revocación escrita antes + sin otra solicitud pendiente al mismo chat (vigencia 24 h)',
    duplicadas: 'cotizaciones del mismo chat mientras otra solicitud seguiría pendiente: no se pide otra vez',
    compra_verificable: 'vínculos reales de venta o de caja en producción',
    pulsaciones: 'no se inventan: en producción no se envía ninguna solicitud (simulación) → 0',
  },
  datos_reales_globales: { ...reales, nota: 'vínculos, consentimientos y aprobaciones REALES en producción (hoy en simulación)' },
  ventanas: res,
}, null, 2) + '\n');
console.log(JSON.stringify(res, null, 1));
