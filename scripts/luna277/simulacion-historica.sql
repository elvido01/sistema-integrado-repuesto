-- Simulación histórica de Luna 2.7 vs 2.7.7 sobre REPUESTOS MORLA.
-- SOLO LECTURA (el script la corre dentro de BEGIN READ ONLY … ROLLBACK).
-- Devuelve únicamente números agregados: ni nombres, ni teléfonos, ni textos.
--
-- Punto en el tiempo: para cada cotización y cada espera W se calcula el
-- momento en que Luna habría podido escribir (precio + W, movido al siguiente
-- horario permitido lun–sáb 9:00–18:00) y SOLO se usa lo que existía en ese
-- momento (mensajes y facturas con created_at <= momento).
-- Limitación: la identificación del cliente usa la ficha de clientes de hoy.
with
p as (
  select '00000000-0000-0000-0000-000000000001'::uuid t,
         now() fin,
         now() - interval '30 days' d1
),
esperas(w) as (values (2), (4), (6), (8), (12), (16), (18)),
-- Cotizaciones según las reglas de detección de la 2.7.7 (es_cotizacion_277 en línea).
cot as (
  select m.id, m.conversation_id chat, coalesce(m.enviado_en, m.created_at) momento_precio,
         case when m.raw_data->>'autor' = 'agente' then 'luna'
              when m.raw_data ? 'event' then 'vendedor_telefono' else 'vendedor_panel' end cotizador,
         luna_privada.tel_rd(coalesce(nullif(c.customer_phone, ''),
           (select z.telefono from public.zernio_conversacion_tel z
             where z.tenant_id = m.tenant_id and z.zernio_conversation_id = c.metadata->>'zernio_conversation_id'
             order by z.creado_at desc limit 1))) tel
    from p, public.sales_messages m
    join public.sales_conversations c on c.id = m.conversation_id and c.tenant_id = m.tenant_id
   where m.tenant_id = p.t and m.sender_type = 'agent'
     and m.created_at >= p.d1 and m.created_at < p.fin
     and m.status in ('sent', 'delivered', 'read')
     and coalesce(m.raw_data->>'tipo', '') = ''
     and coalesce(m.raw_data->>'origen', '') not like 'luna_seguimiento%'
     and coalesce(m.message_type, 'text') in ('text', 'audio')
     and public.crm_texto_es_precio(m.message_text)
     and regexp_replace(coalesce(m.message_text, ''), '[^0-9]', '', 'g') !~ '^(00)?1?(809|829|849)[0-9]{7}$'
     and coalesce(m.message_text, '') !~ '(809|829|849)[-. ]?[0-9]{3}[-. ]?[0-9]{4}'
     and not (btrim(coalesce(m.message_text, '')) ~ '^[0-9]{2,4}$'
              and btrim(m.message_text)::int in (50, 70, 80, 90, 100, 110, 115, 125, 135, 150, 175, 200, 250, 300))
     and c.platform = 'whatsapp'
     and coalesce(c.metadata->>'grupo', 'false') not in ('true', 't', '1')
     and not public._ia_conversacion_excluida(c.id)
     and exists (select 1 from public.sales_messages u
                  where u.conversation_id = m.conversation_id and u.tenant_id = m.tenant_id
                    and u.sender_type = 'user' and u.created_at < m.created_at)
),
-- La 2.7 solo veía las cotizaciones que tenían ficha automática del CRM.
ficha as (
  select distinct on (pm.id) pm.id precio_id, s.creado_en
    from p, public.crm_seguimiento s
    join lateral (
      select m.id from public.sales_messages m
       where m.tenant_id = s.tenant_id and m.conversation_id = s.conversation_id
         and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
         and public.crm_texto_es_precio(m.message_text)
         and coalesce(m.enviado_en, m.created_at) <= s.creado_en
       order by coalesce(m.enviado_en, m.created_at) desc, m.created_at desc, m.id
       limit 1) pm on true
   where s.tenant_id = p.t and s.creado_por = 'auto' and s.creado_en >= p.d1 - interval '2 days'
   order by pm.id, s.creado_en
),
cot2 as (
  select k.*, f.creado_en ficha_en, (f.precio_id is not null) con_ficha,
         i.ident->>'estado' ident_estado, nullif(i.ident->>'cliente', '')::uuid cliente,
         exists (select 1 from public.crm_no_seguir n where n.tenant_id = (select t from p) and k.tel is not null
                  and luna_privada.tel_rd(n.telefono) = k.tel) excluido
    from cot k
    left join ficha f on f.precio_id = k.id
    left join lateral (select luna_privada.identificar_27((select t from p), k.tel, k.chat, null) ident) i on true
),
sim as (
  select k.*, e.w,
         (select min(s) from generate_series(k.momento_precio + make_interval(hours => e.w),
                                             k.momento_precio + make_interval(hours => e.w) + interval '4 days',
                                             interval '15 minutes') s
           where extract(isodow from s at time zone 'America/Santo_Domingo') between 1 and 6
             and extract(hour from s at time zone 'America/Santo_Domingo') between 9 and 17) momento
    from cot2 k cross join esperas e
),
hechos as (
  select s.*,
    s.momento > (select fin from p) en_curso,
    s.momento > s.momento_precio + make_interval(hours => s.w) + interval '15 minutes' movido_por_horario,
    exists (select 1 from public.sales_messages u where u.tenant_id = (select t from p) and u.conversation_id = s.chat
             and u.sender_type = 'user' and u.created_at > s.momento_precio and u.created_at <= s.momento) respondio,
    exists (select 1 from public.sales_messages a where a.tenant_id = (select t from p) and a.conversation_id = s.chat
             and a.sender_type = 'agent' and a.id <> s.id
             and a.created_at > s.momento_precio and a.created_at <= s.momento) actividad,
    (select max(u.created_at) from public.sales_messages u where u.tenant_id = (select t from p) and u.conversation_id = s.chat
      and u.sender_type = 'user' and u.created_at <= s.momento) ult_cliente,
    (s.cliente is not null and exists (
       select 1 from public.facturas f where f.tenant_id = (select t from p) and f.cliente_id = s.cliente
          and f.fecha >= s.momento_precio and f.created_at <= s.momento
          and upper(coalesce(f.estado, '')) not like 'ANULAD%')) compro_antes,
    exists (select 1 from luna_privada.consentimientos_27 k where k.empresa = (select t from p) and k.telefono = s.tel
             and k.registrado <= s.momento and (k.revocado_en is null or k.revocado_en > s.momento)) con_consentimiento,
    exists (select 1 from public.sales_messages u where u.tenant_id = (select t from p) and u.conversation_id = s.chat
             and u.sender_type = 'user' and u.created_at > s.momento and u.created_at <= s.momento + interval '7 days') volvio_7d,
    (s.cliente is not null and exists (
       select 1 from public.facturas f where f.tenant_id = (select t from p) and f.cliente_id = s.cliente
          and f.created_at > s.momento and f.created_at <= s.momento + interval '7 days'
          and upper(coalesce(f.estado, '')) not like 'ANULAD%')) compro_7d,
    (s.momento + interval '7 days' <= (select fin from p)) observable_7d
  from sim s
),
clas as (
  select h.*,
    (not h.en_curso and h.tel is not null and not h.excluido and not h.respondio and not h.actividad and not h.compro_antes
     and h.ult_cliente is not null and h.momento < h.ult_cliente + interval '24 hours' - interval '60 minutes') elegible_tiempo,
    (h.ult_cliente is null or h.momento >= h.ult_cliente + interval '24 hours' - interval '60 minutes') ventana_vencida
  from hechos h
),
dup as (
  select c.*,
    c.elegible_tiempo and exists (
      select 1 from clas x where x.w = c.w and x.elegible_tiempo and x.tel = c.tel and x.id <> c.id
         and x.momento < c.momento and x.momento > c.momento - interval '7 days') duplicado
  from clas c
),
por_espera as (
  select w,
    count(*) cotizaciones,
    count(*) filter (where en_curso) en_curso,
    count(*) filter (where movido_por_horario) movidas_por_horario,
    count(*) filter (where respondio) cliente_respondio_antes,
    count(*) filter (where actividad) actividad_vendedor_antes,
    count(*) filter (where compro_antes) compra_verificada_antes,
    count(*) filter (where ventana_vencida and not respondio and not actividad) ventana_vencida_sin_respuesta,
    count(*) filter (where tel is null) sin_telefono,
    count(*) filter (where excluido) excluidos,
    count(*) filter (where elegible_tiempo) elegibles_por_tiempo,
    count(*) filter (where elegible_tiempo and duplicado) duplicados_evitados,
    count(*) filter (where elegible_tiempo and not duplicado) contactables_por_tiempo,
    count(*) filter (where elegible_tiempo and not duplicado and ident_estado = 'identificado') contactables_identificados,
    count(*) filter (where elegible_tiempo and not duplicado and con_consentimiento) contactables_con_consentimiento_real,
    count(*) filter (where elegible_tiempo and not duplicado and observable_7d) observables_7d,
    count(*) filter (where elegible_tiempo and not duplicado and observable_7d and volvio_7d) sin_seguimiento_volvieron_7d,
    count(*) filter (where elegible_tiempo and not duplicado and observable_7d and compro_7d) sin_seguimiento_compraron_7d,
    round(avg(extract(epoch from (ult_cliente + interval '24 hours' - interval '60 minutes') - momento) / 60)
          filter (where elegible_tiempo and not duplicado)) margen_ventana_promedio_min,
    (select max(n) from (select count(*) n from dup d2 where d2.w = dup.w and d2.elegible_tiempo and not d2.duplicado
                           group by (d2.momento at time zone 'America/Santo_Domingo')::date) z) max_por_dia
  from dup group by w
)
select jsonb_build_object(
  'periodo', jsonb_build_object('desde', (select d1 from p), 'hasta', (select fin from p)),
  'cotizaciones', jsonb_build_object(
    'detectadas_277', (select count(*) from cot2),
    'por_cotizador', (select jsonb_object_agg(cotizador, n) from (select cotizador, count(*) n from cot2 group by 1) x),
    'con_ficha_27', (select count(*) from cot2 where con_ficha),
    'sin_ficha_solo_277', (select count(*) from cot2 where not con_ficha),
    'sin_ficha_por_cotizador', (select jsonb_object_agg(cotizador, n) from (select cotizador, count(*) n from cot2 where not con_ficha group by 1) x),
    'identificacion', (select jsonb_object_agg(coalesce(ident_estado, 'sin_dato'), n) from (select ident_estado, count(*) n from cot2 group by 1) x),
    'sin_telefono', (select count(*) from cot2 where tel is null),
    'clientes_distintos', (select count(distinct tel) from cot2 where tel is not null)),
  'deteccion', jsonb_build_object(
    'v27_ficha_minutos_mediana', (select round((percentile_cont(0.5) within group (order by extract(epoch from ficha_en - momento_precio) / 60))::numeric)
                                    from cot2 where con_ficha),
    'v27_ficha_minutos_promedio', (select round(avg(extract(epoch from ficha_en - momento_precio) / 60)) from cot2 where con_ficha),
    'v277_minutos_maximo_por_diseno', 5),
  'por_espera', (select jsonb_agg(to_jsonb(x) order by w) from por_espera x),
  'produccion_27_real', jsonb_build_object(
    'oportunidades', (select jsonb_object_agg(estado || '/' || coalesce(motivo, '-'), n) from
       (select estado, motivo, count(*) n from luna_privada.oportunidades_27 where empresa = (select t from p) group by 1, 2) x),
    'intentos', (select count(*) from luna_privada.intentos_27 where empresa = (select t from p)),
    'consentimientos', (select count(*) from luna_privada.consentimientos_27 where empresa = (select t from p)),
    'mensajes_seguimiento', (select count(*) from public.sales_messages where tenant_id = (select t from p)
                               and raw_data->>'origen' = 'luna_seguimiento_27'))
) r;
