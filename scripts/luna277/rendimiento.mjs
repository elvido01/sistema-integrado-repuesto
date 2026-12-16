// Rendimiento 2.7.7 — MEDIDO en el banco aislado (PostgreSQL 17 local) con
// volúmenes de 100 / 500 / 1.000 / 5.000 conversaciones por día y 30 días de
// historia. Lo PROYECTADO (varias empresas, producción) va aparte y marcado.
//   node scripts/luna277/rendimiento.mjs
// Resultado: docs/evidencias/luna277/rendimiento.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';

const b = await iniciarBanco();
const medir = async (sql, args) => { const t0 = process.hrtime.bigint(); const r = await b.q(sql, args); return { ms: Number(process.hrtime.bigint() - t0) / 1e6, r }; };
const VOLUMENES = [100, 500, 1000, 5000];
const DIAS = 30;
const MSJ_POR_CHAT = 10;
const medidas = [];

try {
  for (const n of VOLUMENES) {
    await b.reset();
    await b.usarPrecioDeProduccion();
    await b.q('update luna_privada.config_27 set deteccion_desde = $1', [iso(T - 72 * H)]);
    const t0 = Date.now();
    // n conversaciones por día durante 30 días; cada una: 1 pregunta, 1 precio, 8 mensajes más.
    await b.q(`insert into sales_conversations(id, tenant_id, platform, customer_name, customer_phone, metadata)
      select md5('c' || d || '-' || i)::uuid, $1, 'whatsapp', 'Cliente', '809' || lpad(((d * $2 + i) % 9999999)::text, 7, '0'),
             jsonb_build_object('source','zernio','zernio_conversation_id','zc-' || d || '-' || i,'zernio_account_id','cuenta-a')
        from generate_series(0, $3 - 1) d, generate_series(1, $2) i`, [A, n, DIAS]);
    await b.q(`insert into sales_messages(tenant_id, conversation_id, sender_type, status, message_text, raw_data, created_at)
      select $1, md5('c' || d || '-' || i)::uuid,
             case when k = 2 then 'agent' when k % 2 = 1 then 'user' else 'agent' end,
             case when k % 2 = 1 then 'received' else 'sent' end,
             case when k = 2 then 'Le sale en RD$ 1,450' when k % 2 = 1 then 'buenas, tienen la pieza?' else 'Claro, ¿para qué moto?' end,
             case when k % 2 = 0 then '{"autor":"agente"}'::jsonb end,
             $4::timestamptz - (d || ' days')::interval - ((i % 600) || ' minutes')::interval - ((${MSJ_POR_CHAT} - k) || ' minutes')::interval
        from generate_series(0, $3 - 1) d, generate_series(1, $2) i, generate_series(1, ${MSJ_POR_CHAT}) k
       where not (k > 2 and d < 2)`, [A, n, DIAS, iso(T - 20 * H)]);
    await b.q('analyze sales_messages; analyze sales_conversations');
    const carga = Date.now() - t0;
    const filas = (await b.q('select count(*)::int n from sales_messages')).rows[0].n;
    const det1 = await medir('select luna_privada.detectar_277() r');
    const det2 = await medir('select luna_privada.detectar_277() r');
    const opps = (await b.q('select count(*)::int n from luna_privada.oportunidades_27')).rows[0].n;
    const ev1 = await medir('select luna_privada.evaluar_27() r');
    const ev2 = await medir('select luna_privada.evaluar_27() r');
    const plan = (await b.q(`explain (analyze, buffers, format json)
      select m.id from public.sales_messages m
       where m.tenant_id = $1 and m.sender_type = 'agent' and m.created_at >= $2 and m.created_at <= $3
         and m.status in ('sent','delivered','read')`, [A, iso(T - 48 * H), iso(T)])).rows[0]['QUERY PLAN'][0];
    const tp = process.hrtime.bigint();
    await b.comoUsuario(ADMIN_A, `select public.luna27_panel(null, null, null, null, '{}'::jsonb) r`);
    const panel = { ms: Number(process.hrtime.bigint() - tp) / 1e6 };
    medidas.push({
      conversaciones_por_dia: n, dias: DIAS, mensajes_en_tabla: filas, oportunidades_abiertas: opps, carga_ms: carga,
      deteccion_ms: { primera: Math.round(det1.ms), incremental: Math.round(det2.ms), nuevas: det1.r.rows[0].r.nuevas_desde_mensaje },
      evaluacion_ms: { primera: Math.round(ev1.ms), siguiente: Math.round(ev2.ms), por_oportunidad: opps ? +(ev2.ms / opps).toFixed(2) : null },
      indice_deteccion: JSON.stringify(plan.Plan).includes('luna277_sm_agente') ? 'luna277_sm_agente' : plan.Plan['Node Type'],
      plan_deteccion_ms: plan['Execution Time'],
      panel_ms: Math.round(panel.ms),
    });
    console.log(JSON.stringify(medidas[medidas.length - 1]));
    escribir(false);
  }
} finally {
  await b.cerrar();
}

// Proyección (NO medida): el costo por empresa es lineal en sus conversaciones;
// cada empresa corre su propio ciclo dentro de evaluar_27 cada 15 minutos.
function escribir(completo) {
  const m1000 = medidas.find((x) => x.conversaciones_por_dia === 1000);
  const m5000 = medidas.find((x) => x.conversaciones_por_dia === 5000);
  const proy = m1000 ? [1, 5, 20].map((empresas) => ({
    empresas, conversaciones_por_dia_cada_una: 1000,
    evaluacion_ms_por_ciclo_estimada: Math.round(m1000.evaluacion_ms.siguiente * empresas),
    deteccion_ms_por_ciclo_estimada: Math.round(m1000.deteccion_ms.incremental * empresas),
  })) : null;
  mkdirSync('docs/evidencias/luna277', { recursive: true });
  writeFileSync('docs/evidencias/luna277/rendimiento.json', JSON.stringify({
    generado: new Date().toISOString(),
    corrida_completa: completo,
    volumenes_pedidos: VOLUMENES,
    entorno_medido: 'PostgreSQL 17 local aislado (Windows, banco de pruebas), 30 días de historia; NO es la base de producción',
    medido: medidas,
    proyectado: {
      nota: 'ESTIMACIÓN lineal a partir de lo medido, no una medición. Producción tiene otro hardware.',
      varias_empresas: proy,
      cinco_mil_por_dia_una_empresa: m5000 ? { evaluacion_ms: m5000.evaluacion_ms.siguiente, deteccion_ms: m5000.deteccion_ms.incremental } : null,
    },
    costo: { llamadas_ia: 0, dependencias_nuevas: 0, nota: 'Todo es SQL; la detección usa el índice parcial luna277_sm_agente y una ventana de 48 h.' },
  }, null, 2) + '\n');
}
escribir(medidas.length === VOLUMENES.length);
console.log('docs/evidencias/luna277/rendimiento.json');
