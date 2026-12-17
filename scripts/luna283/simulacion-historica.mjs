// Simulación histórica 2.7.7 / 2.8.1-2.8.2 / 2.8.2.1 / 2.8.3-B (Repuestos Morla).
//
// Producción: SOLO LECTURA (BEGIN READ ONLY … ROLLBACK por la API de
// administración). Los textos se procesan EN MEMORIA dentro de PostgreSQL
// aislados y temporales (uno por etapa, con las funciones reales de cada
// una); los bancos se borran al terminar. Al repositorio solo van números
// agregados: ni nombres, ni teléfonos, ni textos, ni identificadores.
//
// Ventana A (fija): 2026-11-15T22:19:44.494702Z → 2026-12-15T22:19:44.494702Z
// Ventana B: últimos 30 días al momento de correr.
//   node scripts/luna283/simulacion-historica.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';
import { iniciarBanco } from '../luna27/banco.mjs';
process.env.LUNA283_COMPAT = '0';

const MORLA = '00000000-0000-0000-0000-000000000001';
const VENTANAS = {
  A: { desde: '2026-11-15T22:19:44.494702Z', hasta: '2026-12-15T22:19:44.494702Z' },
  B: { desde: new Date(Date.now() - 30 * 864e5).toISOString(), hasta: new Date().toISOString() },
};
const ESPERA_H = 18;      // horas_espera vigente en producción
const VENTANA_H = 24;     // ventana de WhatsApp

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

// Clasificación en bancos aislados, uno por etapa.
async function clasificar(opciones, conClases) {
  const b = await iniciarBanco(opciones);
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
    await ins('s', salientes, ['i', 'texto', 'tipo', 'previo', 'herr']);
    await ins('e', entrantes, ['i', 'texto']);
    const cot = (await b.q(conClases
      ? `select i, luna_privada.clase_cotizacion_281(texto, tipo, previo, herr) c from s order by i`
      : `select i, case when luna_privada.es_cotizacion_277(texto, tipo) then 'cotizacion' else 'otro' end c from s order by i`)).rows;
    const con = (await b.q('select i, luna_privada.clasificar_consentimiento_277(texto) c from e order by i')).rows;
    return { cot: cot.map((x) => x.c), con: con.map((x) => x.c) };
  } finally { await b.cerrar(); }
}
salientes.forEach((x) => { x.herr = x.herramienta; });
const E = {
  '2.7.7': await clasificar({ sin2812: true }, false),
  '2.8.1/2.8.2': await clasificar({ sin2821: true }, true),
  '2.8.2.1': await clasificar({ sin283: true }, true),
  '2.8.3-B': await clasificar({}, true),
};
const BLOQUEA = {
  '2.7.7': ['no_contacto', 'negativo'],
  '2.8.1/2.8.2': ['no_contacto', 'revocacion', 'canal_prohibido', 'negativo'],
  '2.8.2.1': ['no_contacto', 'revocacion', 'canal_prohibido', 'otro_canal', 'condicionado', 'no_promociones', 'negativo', 'contradictorio'],
  // 2.8.3-B: CUALQUIER mensaje del cliente posterior a la cotización suspende; la clase solo informa.
  '2.8.3-B': ['no_contacto', 'revocacion', 'canal_prohibido', 'otro_canal', 'condicionado', 'no_promociones', 'negativo', 'contradictorio'],
};
const SOLO_PERMISO = ['explicito', 'temporal', 'afirmativo'];

const cuenta = (arr) => arr.reduce((m, k) => ((m[k] = (m[k] || 0) + 1), m), {});
const ms = (s) => Date.parse(s.replace(' ', 'T').replace(/\+00(:00)?$/, 'Z'));
// Mensajes del cliente por conversación (en memoria; nunca se escriben).
const porChat = new Map();
entrantes.forEach((x, i) => { const l = porChat.get(x.chat) ?? []; l.push({ t: ms(x.creado), i }); porChat.set(x.chat, l); });

function ventana(nombre, { desde: d1, hasta: d2 }) {
  const t1 = Date.parse(d1); const t2 = Date.parse(d2);
  const iS = salientes.map((x, i) => [x, i]).filter(([x]) => ms(x.creado) >= t1 && ms(x.creado) < t2
    && x.enviado && x.normal && x.chat_ok && x.hubo_cliente);
  const iE = entrantes.map((x, i) => [x, i]).filter(([x]) => ms(x.creado) >= t1 && ms(x.creado) < t2);
  const etapas = {};
  for (const [et, v] of Object.entries(E)) {
    const es283 = et === '2.8.3-B';
    const conf = et === '2.7.7' ? iS.filter(([, i]) => v.cot[i] === 'cotizacion') : iS.filter(([, i]) => v.cot[i] === 'cotizacion_confirmada');
    const prob = et === '2.7.7' ? [] : iS.filter(([, i]) => v.cot[i] === 'cotizacion_probable');
    // Aprobación hipotética al cumplirse la espera (cotización + 18 h); mensajes
    // del cliente entre esa aprobación y el cierre de la ventana de 24 h.
    let suspendidas = 0; let incorrectosEvitados = 0; let elegiblesTrasEspera = 0;
    let respondieron = 0; let indebidosEvitados283 = 0; let realmenteElegibles = 0;
    for (const [x] of conf) {
      const tq = ms(x.creado);
      const msgs = (porChat.get(x.chat) ?? []).filter((m) => m.t > tq);
      const antes = msgs.filter((m) => m.t <= tq + ESPERA_H * 3600e3);
      const despues = msgs.filter((m) => m.t > tq + ESPERA_H * 3600e3 && m.t < tq + VENTANA_H * 3600e3);
      if (antes.length || despues.length) respondieron++;
      // 2.8.2.1 habría seguido con consentimiento previo si TODO lo escrito antes de la espera
      // le parecía permiso (el hallazgo de Codex); la 2.8.3-B lo suspende.
      if (es283 && antes.length && antes.every((m) => SOLO_PERMISO.includes(E['2.8.2.1'].con[m.i]))) indebidosEvitados283++;
      if (!antes.length && !despues.length && x.identificado && x.con_consentimiento) realmenteElegibles++;
      if (antes.length) continue;                    // respondió antes: no hay seguimiento en ninguna etapa
      elegiblesTrasEspera++;
      if (!despues.length) continue;
      if (et === '2.8.2.1' || es283) suspendidas++;
      // ¿La 2.8.1 habría seguido adelante? Solo si TODO lo que escribió parecía «permiso».
      if (despues.every((m) => SOLO_PERMISO.includes(E['2.8.1/2.8.2'].con[m.i]))) incorrectosEvitados++;
    }
    const cls = cuenta(iE.map(([, i]) => v.con[i]));
    etapas[et] = {
      cotizaciones_confirmadas: conf.length,
      cotizaciones_probables_revision: prob.length,
      oportunidades_elegibles: conf.length,
      sin_respuesta_hasta_la_espera: elegiblesTrasEspera,
      clientes_identificados: conf.filter(([x]) => x.identificado).length,
      clientes_sin_consentimiento: conf.filter(([x]) => !x.con_consentimiento).length,
      negativas_detectadas: (cls.negativo || 0) + (cls.no_promociones || 0),
      exclusiones_y_revocaciones: (cls.no_contacto || 0) + (cls.revocacion || 0),
      restricciones_de_canal: (cls.canal_prohibido || 0) + (cls.otro_canal || 0) + (cls.condicionado || 0),
      mensajes_que_bloquean_el_seguimiento: iE.filter(([, i]) => BLOQUEA[et].includes(v.con[i])).length,
      permisos_explicitos_detectados: cls.explicito || 0,
      ...(es283 ? {
        clientes_que_respondieron_despues_de_cotizar: respondieron,
        seguimientos_suspendidos_por_respuesta_posterior: respondieron,
        consentimientos_verificables: 0,
        seguimientos_potencialmente_indebidos_evitados_vs_2821: indebidosEvitados283,
        oportunidades_realmente_elegibles: realmenteElegibles,
        oportunidades_sin_identificar: conf.filter(([x]) => !x.identificado).length,
        casos_revision_humana: prob.length + respondieron,
      } : {}),
      ...(et === '2.8.2.1' ? {
        aprobaciones_que_se_habrian_suspendido: suspendidas,
        mensajes_posteriores_que_habrian_impedido_enviar: suspendidas,
        seguimientos_potencialmente_incorrectos_evitados_vs_281: incorrectosEvitados,
      } : {}),
      clases_consentimiento: cls,
    };
  }
  return {
    ventana: nombre, desde: d1, hasta: d2,
    datos_reales: { mensajes_salientes_con_numeros: iS.length, mensajes_de_clientes: iE.length },
    resultados_simulacion: etapas,
  };
}
// Diagnóstico local (solo consola, nunca a archivo): LUNA_DEBUG=1
if (process.env.LUNA_DEBUG) entrantes.forEach((x, i) => {
  if (E['2.8.1/2.8.2'].con[i] !== E['2.8.2.1'].con[i]) console.log('[debug]', E['2.8.1/2.8.2'].con[i], '→', E['2.8.2.1'].con[i], '|', (x.texto || '').slice(0, 90).split('\n').join(' / '));
});
const res = { A: ventana('A (fija)', VENTANAS.A), B: ventana('B (últimos 30 días)', VENTANAS.B) };

mkdirSync('docs/evidencias/luna283ab', { recursive: true });
const base = {
  generado: new Date().toISOString(),
  fuente: 'producción en solo lectura (BEGIN READ ONLY … ROLLBACK); clasificación en PostgreSQL aislados y temporales con las funciones reales de cada etapa',
  ms_lectura: msLectura, datos_personales_en_el_archivo: 'ninguno (solo conteos)',
  separacion: {
    datos_reales: 'lo que existe hoy en la base (conteos)',
    resultados_simulacion: 'lo que cada etapa HABRÍA decidido con esos mismos mensajes; nadie fue contactado',
    proyecciones: 'ninguna cifra de ingreso; no se atribuye ninguna venta a Luna',
    no_verificable: 'quién compró al contado sin vínculo; si una venta vino de la cotización sin que una persona lo confirme',
  },
};
writeFileSync('docs/evidencias/luna283ab/simulacion-historica.json', JSON.stringify({ ...base,
  metodo: {
    filtro_comun: 'mensaje saliente enviado, no automático ni de seguimiento, WhatsApp, sin grupo ni chat excluido, con mensaje previo del cliente',
    cotizaciones: '2.7.7 es_cotizacion_277; 2.8.1/2.8.2 y 2.8.2.1 clase_cotizacion_281 con los 3 últimos mensajes del cliente en 24 h y la búsqueda de piezas',
    suspension: `aprobación hipotética a las ${ESPERA_H} h de la cotización; mensajes del cliente entre esa hora y las ${VENTANA_H} h`,
    incorrectos_evitados: 'casos en que la 2.8.1 habría seguido (todo lo escrito parecía permiso) y la 2.8.2.1 suspende',
    indebidos_evitados_283: 'cotizaciones confirmadas en que el cliente escribió ANTES de la espera solo cosas que la 2.8.2.1 leía como permiso: con consentimiento previo la 2.8.2.1 podía seguir; la 2.8.3-B suspende (es la forma del hallazgo de Codex)',
    realmente_elegibles_283: 'confirmadas, sin ninguna respuesta del cliente en 24 h, cliente identificado y con consentimiento registrado',
    consentimientos_verificables: 'en producción no se envían solicitudes de permiso (simulación): 0 por construcción',
  },
  datos_reales_globales: { ...reales, nota: 'vínculos de venta/caja, consentimientos y aprobaciones REALES en producción (hoy en simulación)' },
  ventanas: res }, null, 2) + '\n');
writeFileSync('docs/evidencias/luna283ab/comparacion-etapas.json', JSON.stringify({ ...base,
  etapas: Object.fromEntries(Object.entries(res).map(([k, v]) => [k, Object.fromEntries(Object.entries(v.resultados_simulacion)
    .map(([et, x]) => [et, { ...x, clases_consentimiento: undefined }]))])),
  compras: { ventas_relacionadas_verificables: reales.vinculos_venta,
    compras_parciales_verificables: reales.vinculos_venta === 0 ? 0 : 'no calculado (hay vínculos: revisar con cantidades_2821)',
    nota: 'Sin vínculos reales (la caja está apagada y nadie vinculó a mano): no hay compras parciales verificables. No se infiere quién compró al contado.' },
}, null, 2) + '\n');
console.log(JSON.stringify(res, null, 1).slice(0, 6000));
