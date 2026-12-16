// Simulación histórica 2.7 / 2.7.7 / 2.8.1 / 2.8.2 potencial (Repuestos Morla).
//
// Producción: SOLO LECTURA (BEGIN READ ONLY … ROLLBACK por la API de
// administración). Los textos se procesan EN MEMORIA dentro de un PostgreSQL
// aislado y temporal (el banco), donde están instaladas las funciones reales
// de clasificación de cada etapa; el banco se borra al terminar. Al
// repositorio solo van números agregados: ni nombres, ni teléfonos, ni textos.
//
// Ventana A (fija, la del informe 2.7.7): 2026-11-15T22:19:44.494702Z → 2026-12-15T22:19:44.494702Z
// Ventana B: últimos 30 días al momento de correr.
//   node scripts/luna2812/simulacion-historica.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';
import { iniciarBanco } from '../luna27/banco.mjs';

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
// Mensajes salientes con números (candidatos a cotización) con el contexto que usa la detección.
const salientes = await leer(`
  select m.created_at::text creado, m.message_text texto, coalesce(m.message_type, 'text') tipo,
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
         exists (select 1 from public.crm_seguimiento s where s.tenant_id = m.tenant_id and s.conversation_id = m.conversation_id
                  and s.creado_por = 'auto' and s.creado_en >= m.created_at and s.creado_en < m.created_at + interval '2 days') con_ficha
    from public.sales_messages m
    join public.sales_conversations c on c.id = m.conversation_id and c.tenant_id = m.tenant_id
   where m.tenant_id = '${MORLA}' and m.sender_type = 'agent'
     and m.created_at >= '${desde}' and m.created_at < '${hasta}'
     and m.message_text ~ '[0-9]'`);
// Mensajes de clientes (para el consentimiento: qué diría cada etapa).
const entrantes = await leer(`
  select m.created_at::text creado, m.message_text texto from public.sales_messages m
   where m.tenant_id = '${MORLA}' and m.sender_type = 'user'
     and m.created_at >= '${desde}' and m.created_at < '${hasta}' and coalesce(m.message_text, '') <> ''`);
// Universo de la caja (2.8.2 potencial): facturas del periodo, sin atribuir nada.
const facturas = await leer(`
  select f.created_at::text creado, f.cliente_id is null contado,
         upper(coalesce(f.estado, '')) in ('ANULADA', 'ANULADO', 'CANCELADA') anulada
    from public.facturas f where f.tenant_id = '${MORLA}' and f.created_at >= '${desde}' and f.created_at < '${hasta}'`);
const msLectura = Date.now() - t0;

// Clasificación en bancos aislados: 2.7.7 tal cual y 2.8.1 tal cual.
async function clasificar(sin2812) {
  const b = await iniciarBanco({ sin2812 });
  try {
    await b.usarPrecioDeProduccion();
    await b.q('create temp table s(i int, texto text, tipo text, previo text, herr boolean)');
    await b.q('create temp table e(i int, texto text)');
    const ins = async (tabla, filas, cols) => {
      for (let k = 0; k < filas.length; k += 500) {
        const trozo = filas.slice(k, k + 500);
        const vals = trozo.map((_, j) => '(' + cols.map((__, c) => `$${j * cols.length + c + 1}`).join(',') + ')').join(',');
        await b.q(`insert into ${tabla} values ${vals}`, trozo.flatMap((f, j) => cols.map((c) => (c === 'i' ? k + j : f[c]))));
      }
    };
    await ins('s', salientes, ['i', 'texto', 'tipo', 'previo', 'herr']);
    await ins('e', entrantes, ['i', 'texto']);
    const cot = (await b.q(sin2812
      ? `select i, luna_privada.es_cotizacion_277(texto, tipo) c from s order by i`
      : `select i, luna_privada.clase_cotizacion_281(texto, tipo, previo, herr) c from s order by i`)).rows;
    const con = (await b.q('select i, luna_privada.clasificar_consentimiento_277(texto) c from e order by i')).rows;
    return { cot: cot.map((x) => x.c), con: con.map((x) => x.c) };
  } finally { await b.cerrar(); }
}
salientes.forEach((x) => { x.herr = x.herramienta; });
const v277 = await clasificar(true);
const v281 = await clasificar(false);

const cuenta = (arr) => arr.reduce((m, k) => ((m[k] = (m[k] || 0) + 1), m), {});
function ventana(nombre, { desde: d1, hasta: d2 }) {
  const dentro = (x) => x.creado >= d1.replace('T', ' ').replace('Z', '') && x.creado < d2.replace('T', ' ').replace('Z', '');
  const iS = salientes.map((x, i) => [x, i]).filter(([x]) => dentro(x) && x.enviado && x.normal && x.chat_ok && x.hubo_cliente);
  const iE = entrantes.map((x, i) => [x, i]).filter(([x]) => dentro(x));
  const fac = facturas.filter(dentro);
  const det277 = iS.filter(([, i]) => v277.cot[i] === true);
  const clases281 = cuenta(iS.map(([, i]) => v281.cot[i]));
  const det281 = iS.filter(([, i]) => ['cotizacion_confirmada', 'cotizacion_probable'].includes(v281.cot[i]));
  const ambas = det277.filter(([, i]) => ['cotizacion_confirmada', 'cotizacion_probable'].includes(v281.cot[i])).length;
  const desc = cuenta(det277.filter(([, i]) => !['cotizacion_confirmada', 'cotizacion_probable'].includes(v281.cot[i])).map(([, i]) => v281.cot[i]));
  return {
    ventana: nombre, desde: d1, hasta: d2,
    mensajes_salientes_con_numeros: iS.length,
    v27_cotizaciones_con_ficha: iS.filter(([x, i]) => x.con_ficha && v277.cot[i] === true).length,
    v277_cotizaciones_detectadas: det277.length,
    v281: {
      clases: clases281,
      oportunidades_elegibles_confirmadas: clases281.cotizacion_confirmada || 0,
      a_revision_probables: clases281.cotizacion_probable || 0,
      detectadas_por_ambas: ambas,
      detectadas_por_277_que_281_descarta: desc,
      nuevas_en_281_que_277_no_veia: det281.length - ambas,
    },
    consentimiento: {
      mensajes_de_clientes: iE.length,
      v277: cuenta(iE.map(([, i]) => v277.con[i])),
      v281: cuenta(iE.map(([, i]) => v281.con[i])),
      bloqueos_v277: iE.filter(([, i]) => ['no_contacto', 'negativo'].includes(v277.con[i])).length,
      bloqueos_v281: iE.filter(([, i]) => ['no_contacto', 'revocacion', 'canal_prohibido', 'negativo'].includes(v281.con[i])).length,
    },
    v282_potencial: {
      facturas: fac.length,
      facturas_de_contado: fac.filter((f) => f.contado && !f.anulada).length,
      nota: 'Universo donde la vinculación en caja podría ayudar. NO son vínculos: la integración está apagada y nadie vinculó nada. No se infiere quién compró.',
    },
  };
}
// Diagnóstico local (solo consola, nunca a archivo): LUNA_DEBUG=1
if (process.env.LUNA_DEBUG) salientes.forEach((x, i) => {
  if (v277.cot[i] === true && !['cotizacion_confirmada', 'cotizacion_probable'].includes(v281.cot[i])) console.log('[debug]', v281.cot[i], '|', (x.texto || '').slice(0, 100).split('\n').join(' / '), '| previo:', (x.previo || '').slice(0, 60));
});
const res = { A: ventana('A (fija, la del informe 2.7.7)', VENTANAS.A), B: ventana('B (últimos 30 días)', VENTANAS.B) };

mkdirSync('docs/evidencias/luna2812', { recursive: true });
const base = {
  generado: new Date().toISOString(),
  fuente: 'producción en solo lectura (BEGIN READ ONLY … ROLLBACK); clasificación en PostgreSQL aislado y temporal con las funciones reales de cada etapa',
  ms_lectura: msLectura, datos_personales_en_el_archivo: 'ninguno (solo conteos)',
  nota: 'Simulación: nadie fue contactado. Ninguna cifra es una venta atribuida a Luna. 2.8.2 aparece solo como universo potencial.',
};
writeFileSync('docs/evidencias/luna2812/simulacion-historica.json', JSON.stringify({ ...base,
  metodo: {
    filtro_comun: 'mensaje saliente enviado, no automático ni de seguimiento, WhatsApp, sin grupo ni chat excluido, con mensaje previo del cliente',
    v27: 'solo cotizaciones que además tuvieron ficha automática del CRM (≤ 2 días)',
    v277: 'luna_privada.es_cotizacion_277 (2.7.7, publicada)',
    v281: 'luna_privada.clase_cotizacion_281 con los 3 últimos mensajes del cliente en 24 h y la búsqueda de piezas de Luna',
    consentimiento: 'clasificar_consentimiento_277 de cada etapa sobre todos los mensajes de clientes',
  },
  ventanas: res }, null, 2) + '\n');
writeFileSync('docs/evidencias/luna2812/comparacion-etapas.json', JSON.stringify({ ...base,
  etapas: Object.fromEntries(Object.entries(res).map(([k, v]) => [k, {
    '2.7': { cotizaciones_visibles: v.v27_cotizaciones_con_ficha },
    '2.7.7': { cotizaciones_detectadas: v.v277_cotizaciones_detectadas, bloqueos_por_mensaje_del_cliente: v.consentimiento.bloqueos_v277 },
    '2.8.1': { elegibles_confirmadas: v.v281.oportunidades_elegibles_confirmadas, a_revision: v.v281.a_revision_probables,
      descartadas_que_277_contaba: v.v281.detectadas_por_277_que_281_descarta, bloqueos_por_mensaje_del_cliente: v.consentimiento.bloqueos_v281 },
    '2.8.2_potencial': v.v282_potencial,
  }])) }, null, 2) + '\n');
console.log(JSON.stringify(res, null, 1));
