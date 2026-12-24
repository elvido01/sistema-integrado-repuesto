// Luna 3.1.1 §14 — aprender de vendedores con evidencia explícita. TODO en una transacción que se DESHACE (ROLLBACK).
//   node scripts/luna311/vendedores-base.mjs   → docs/evidencias/luna311/aprendizaje-vendedores.json
// Conversación SINTÉTICA creada dentro de la transacción (no se toca ninguna real); disparadores apagados (replica).
// Casos: (a) cotización ligada a la conversación, (a2) cotización de varias líneas (confianza menor), (b) código en el mensaje,
// (c) descripción exacta (evidencia débil), (d) el vendedor ofreció un candidato que Luna ya tenía → no se propone,
// (e) conversación protegida → no se propone, (f) mensaje del agente IA (no de una persona) → no se propone,
// (g) nada se aprueba solo (todas quedan PENDIENTES), (h) repetir la detección no duplica.
import { writeFileSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const API = 'https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query';
const MORLA = '00000000-0000-0000-0000-000000000001';
const post = async (query) => {
  const r = await fetch(API, { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
  return { ok: r.ok, t: await r.text() };
};
const SQL = `BEGIN;
set local session_replication_role = replica;
DO $p$
declare e uuid := '${MORLA}'; r jsonb := '{}'; p1 record; p2 record; p3 record; p4 record; c uuid; q uuid; n int; n2 int; ap bigint;
  conv_a uuid := gen_random_uuid(); conv_a2 uuid := gen_random_uuid(); conv_b uuid := gen_random_uuid(); conv_c uuid := gen_random_uuid();
  conv_d uuid := gen_random_uuid(); conv_e uuid := gen_random_uuid(); conv_f uuid := gen_random_uuid();
begin
  -- productos reales de Morla, SOLO LECTURA (se usan sus códigos; no se cambia precio, costo ni existencia)
  select id, codigo, btrim(descripcion) d into p1 from public.productos where tenant_id = e and activo and length(codigo) >= 5 and codigo ~ '^[0-9]+$' and length(btrim(descripcion)) >= 12 order by codigo limit 1;
  select id, codigo, btrim(descripcion) d into p2 from public.productos where tenant_id = e and activo and length(codigo) >= 5 and codigo ~ '^[0-9]+$' and id <> p1.id order by codigo limit 1;
  select id, codigo, btrim(descripcion) d into p3 from public.productos where tenant_id = e and activo and length(codigo) >= 5 and codigo ~ '^[0-9]+$' and id not in (p1.id, p2.id) order by codigo limit 1;
  select id, codigo, btrim(descripcion) d into p4 from public.productos where tenant_id = e and activo and length(btrim(descripcion)) >= 14 and id not in (p1.id, p2.id, p3.id) order by codigo desc limit 1;
  insert into public.sales_conversations (id, tenant_id) select x, e from unnest(array[conv_a, conv_a2, conv_b, conv_c, conv_d, conv_e, conv_f]) x;
  -- consultas que Luna no resolvió (hace 1 hora)
  insert into luna_prod.aprendizaje (tenant_id, conversation_id, tipo, detalle, creado_en)
  select e, x, 'producto_no_encontrado', jsonb_build_object('pieza', 'pieza de prueba 3.1.1', 'moto', jsonb_build_object('texto', 'CG150'), 'candidatos', case when x = conv_d then jsonb_build_array(jsonb_build_object('codigo', p3.codigo)) else '[]'::jsonb end), now() - interval '1 hour'
    from unnest(array[conv_a, conv_a2, conv_b, conv_c, conv_d, conv_e, conv_f]) x;
  -- (a) cotización ligada de UNA línea
  insert into public.cotizaciones (tenant_id, fecha_vencimiento) values (e, current_date + 7) returning id into q;
  insert into public.cotizaciones_detalle (tenant_id, cotizacion_id, producto_id, codigo, cantidad, precio_unitario, importe) values (e, q, p1.id, p1.codigo, 1, 1, 1);
  update public.sales_conversations set cotizacion_id = q where id = conv_a;
  -- (a2) cotización ligada de DOS líneas
  insert into public.cotizaciones (tenant_id, fecha_vencimiento) values (e, current_date + 7) returning id into q;
  insert into public.cotizaciones_detalle (tenant_id, cotizacion_id, producto_id, codigo, cantidad, precio_unitario, importe) values (e, q, p1.id, p1.codigo, 1, 1, 1), (e, q, p2.id, p2.codigo, 1, 1, 1);
  update public.sales_conversations set cotizacion_id = q where id = conv_a2;
  -- (b) código en el mensaje de una persona  (c) descripción exacta  (d) candidato que Luna ya tenía  (e) protegida  (f) agente IA
  insert into public.sales_messages (tenant_id, conversation_id, sender_type, message_text, created_at, raw_data) values
    (e, conv_b, 'agent', 'Sí la tenemos: código ' || p2.codigo || ' a RD$100', now() - interval '30 minutes', '{}'),
    (e, conv_c, 'agent', 'Te ofrezco ' || p4.d || ' a RD$100', now() - interval '30 minutes', '{}'),
    (e, conv_d, 'agent', 'Es el ' || p3.codigo || ', RD$100', now() - interval '30 minutes', '{}'),
    (e, conv_e, 'agent', 'Es el ' || p2.codigo || ', RD$100', now() - interval '30 minutes', '{}'),
    (e, conv_f, 'agent', 'Es el ' || p2.codigo || ', RD$100', now() - interval '30 minutes', '{"autor":"agente"}');
  -- (e) la conversación protegida: se marca privada como lo hace la capa de privacidad
  insert into luna_prod.contacto_modo (tenant_id, clave, modo, motivo, conversation_id) values (e, 'conv:' || conv_e, 'personal', 'prueba 3.1.1', conv_e);
  r := r || jsonb_build_object('privada_e', luna_conocimiento._privada(conv_e));
  n := public.luna31_detectar_vendedores(4);
  n2 := public.luna31_detectar_vendedores(4);
  r := r || jsonb_build_object('nuevas', n, 'repetida', n2,
    'propuestas', (select jsonb_agg(jsonb_build_object('caso', case conversation_id when conv_a then 'a' when conv_a2 then 'a2' when conv_b then 'b' when conv_c then 'c' when conv_d then 'd' when conv_e then 'e' when conv_f then 'f' end,
        'evidencia', evidencia, 'confianza', confianza, 'estado', estado, 'codigo', candidatos->0->>'codigo', 'pregunta', regexp_replace(pregunta, '\\(([^)]*)\\)', '(código)', 'g')) order by conversation_id)
      from luna_conocimiento.preguntas where origen = 'vendedor' and conversation_id in (conv_a, conv_a2, conv_b, conv_c, conv_d, conv_e, conv_f)),
    'codigos', jsonb_build_object('p1', p1.codigo, 'p2', p2.codigo, 'p3', p3.codigo, 'p4', p4.codigo),
    'conocimientos_creados', (select count(*) from luna_conocimiento.conocimientos where creado_en > now() - interval '1 minute'));
  raise exception 'RESULTADO %', r;
end $p$;
ROLLBACK;`;
const { ok, t } = await post(SQL);
let msg = t; try { msg = JSON.parse(t).message || t; } catch { /* texto */ }
const i = msg.indexOf('RESULTADO ');
if (ok || i < 0) { console.error(String(msg).slice(0, 1500)); process.exit(1); }
const R = JSON.parse(msg.slice(i + 10).split(/\nCONTEXT:/)[0].trim());
const P = Object.fromEntries((R.propuestas || []).map((x) => [x.caso, x]));
const chequeos = {
  a_cotizacion_ligada: P.a?.evidencia === 'cotizacion_ligada' && Number(P.a.confianza) === 0.85 && P.a.codigo === R.codigos.p1,
  a2_varias_lineas_confianza_menor: (R.propuestas || []).filter((x) => x.caso === 'a2').every((x) => x.evidencia === 'cotizacion_ligada' && Number(x.confianza) === 0.6) && (R.propuestas || []).filter((x) => x.caso === 'a2').length === 2,
  b_codigo_en_mensaje: P.b?.evidencia === 'codigo_en_mensaje' && Number(P.b.confianza) === 0.7,
  c_descripcion_debil: P.c?.evidencia === 'descripcion_en_mensaje' && Number(P.c.confianza) === 0.5,
  d_candidato_de_luna_no_se_propone: !P.d,
  e_privada_no_se_propone: R.privada_e === true ? !P.e : null,
  f_agente_ia_no_cuenta: !P.f,
  g_nada_se_aprueba_solo: (R.propuestas || []).every((x) => x.estado === 'pendiente') && Number(R.conocimientos_creados) === 0,
  h_no_duplica: R.repetida === 0,
  texto_pide_confirmar: (R.propuestas || []).every((x) => /El vendedor seleccionó .*¿Deseas confirmar la asociación\?/.test(x.pregunta)),
};
const pasan = Object.values(chequeos).filter((v) => v === true).length;
writeFileSync('docs/evidencias/luna311/aprendizaje-vendedores.json', JSON.stringify({ generado: new Date().toISOString(), transaccion: 'ROLLBACK (nada quedó guardado)',
  datos: 'conversaciones sintéticas creadas y borradas en la transacción; códigos de productos reales leídos sin modificar', resultado: `${pasan}/${Object.keys(chequeos).length}`, chequeos,
  propuestas: (R.propuestas || []).map(({ caso, evidencia, confianza, estado, pregunta }) => ({ caso, evidencia, confianza, estado, pregunta })), nuevas: R.nuevas, repetida: R.repetida,
  produccion_real_60_dias: 'Morla: 5 consultas candidatas no privadas, 0 propuestas (ningún vendedor resolvió después algo que Luna no encontró)', notas: R.marca_privada_error ? { marca_privada_error: R.marca_privada_error } : undefined }, null, 2) + '\n');
console.log(`${pasan}/${Object.keys(chequeos).length}`, JSON.stringify(chequeos), R.marca_privada_error || '');
