-- ============================================================
-- Luna: metricas_27 no se cae con una cotización recién detectada (17/12/2026)
-- ------------------------------------------------------------
-- Una oportunidad en estado «nuevo» (detectada y aún sin evaluar) tiene
-- motivo NULL; jsonb_object_agg(motivo, n) fallaba con «field name must not
-- be null» y la sección de Luna del correo diario salía «no disponible».
-- Único cambio respecto a producción (copiada con pg_get_functiondef):
-- el motivo nulo se cuenta como «sin_evaluar». Nada más cambia.
-- ============================================================
CREATE OR REPLACE FUNCTION luna_privada.metricas_27(t uuid, d1 timestamp with time zone, d2 timestamp with time zone, p_vendedor uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with o as (
    select o.*, i.estado envio, i.reservado, i.externo, i.transmitido_en
      from luna_privada.oportunidades_27 o
      left join lateral (select * from luna_privada.intentos_27 i where i.oportunidad = o.id and i.estado <> 'cancelado'
                          order by i.reservado desc limit 1) i on true
     where o.empresa = t and o.momento_precio >= d1 and o.momento_precio < d2
  ), ventas as (
    select o.id, coalesce(o.reservado, o.simulado_en) desde, o.envio, f.id factura, f.total,
           exists (select 1 from public.facturas_detalle d
                    where d.factura_id = f.id and d.producto_id = any (luna_privada.productos_cotizados_277(o.id))) con_producto
      from o join public.facturas f on f.tenant_id = t and f.cliente_id = o.cliente
       and f.fecha >= coalesce(o.reservado, o.simulado_en)
       and f.fecha < coalesce(o.reservado, o.simulado_en) + interval '7 days'
       and upper(coalesce(f.estado, '')) not like 'ANULAD%'
       and (p_vendedor is null or f.vendedor_id = p_vendedor)
     where o.cliente is not null and coalesce(o.reservado, o.simulado_en) is not null
  ), vin as (
    -- Ventas vinculadas (caja o administrador), vivas, con factura no anulada.
    select distinct on (w.oportunidad, w.factura_id) w.oportunidad, w.factura_id, w.clase, o.cotizador, o.envio,
           o.transmitido_en, f.created_at fac_creada, f.total,
           coalesce(k.monto_relacionado, (select sum(d.importe) from public.facturas_detalle d
              where d.factura_id = f.id and d.producto_id = any (coalesce(luna_privada.productos_cotizados_277(o.id), '{}')))) monto
      from luna_privada.vinculos_venta_27 w
      join o on o.id = w.oportunidad
      join public.facturas f on f.id = w.factura_id and f.tenant_id = t and upper(coalesce(f.estado, '')) not like 'ANULAD%'
      left join luna_privada.vinculos_caja_28 k on k.oportunidad = w.oportunidad and k.factura_id = w.factura_id and k.estado = 'vinculada'
     where w.anulado_en is null and (p_vendedor is null or f.vendedor_id = p_vendedor)
     order by w.oportunidad, w.factura_id, w.creado desc
  ), caja as (
    select k.* from luna_privada.vinculos_caja_28 k where k.empresa = t and k.creado >= d1 and k.creado < d2
  ), hoy as (
    select (date_trunc('day', luna_privada.ahora() at time zone 'America/Santo_Domingo')
             at time zone 'America/Santo_Domingo') d
  ), msj as (
    select m.message_text, m.message_type from public.sales_messages m
     where m.tenant_id = t and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
       and m.created_at >= d1 and m.created_at < d2 and m.message_text ~ '[0-9]'
  )
  select jsonb_build_object(
    'cotizaciones', (select count(*) from msj where luna_privada.es_cotizacion_277(message_text, message_type)),
    'cotizaciones_hoy', (select count(*) from public.sales_messages m, hoy
                      where m.tenant_id = t and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
                        and m.created_at >= hoy.d and m.message_text ~ '[0-9]'
                        and luna_privada.es_cotizacion_277(m.message_text, m.message_type)),
    'sin_respuesta', (select count(*) from o),
    'desde_mensaje', (select count(*) from o where origen = 'mensaje'),
    'desde_ficha', (select count(*) from o where origen = 'ficha'),
    'activas', (select count(*) from o where estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'reservado')),
    'identificados', (select count(*) from o where ident->>'estado' = 'identificado'),
    'sin_identificar', (select count(*) from o where coalesce(ident->>'estado', '') <> 'identificado'),
    'consentimientos_validos', (select count(*) from luna_privada.consentimientos_27 k
                                 where k.empresa = t and k.revocado_en is null and k.canal = 'whatsapp'
                                   and (k.vigente_hasta is null or k.vigente_hasta > luna_privada.ahora())),
    'consentimiento_sugerido', (select count(*) from o where consentimiento = 'sugerido'),
    'ventanas_por_vencer', (select count(*) from o where estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto')
                              and ventana_hasta > luna_privada.ahora() and ventana_hasta <= luna_privada.ahora() + interval '3 hours'),
    'ventanas_vencidas', (select count(*) from o where motivo = 'ventana_vencida'),
    'compras_confirmadas', (select count(*) from o where compra_estado in ('compro_cotizado', 'compra_parcial', 'compro_otro')
                              or motivo = 'compra_confirmada'),
    'compras_probables', (select count(*) from o where compra_estado = 'compra_probable'),
    'compras_no_verificables', (select count(*) from o where compra_estado = 'no_verificable'),
    'elegibles', (select count(*) from o where apto_alguna_vez),
    'bloqueados', (select count(*) from o where not apto_alguna_vez),
    'bloqueos_por_motivo', coalesce((select jsonb_object_agg(motivo, n) from
        (select coalesce(motivo, 'sin_evaluar') motivo, count(*) n from o where not apto_alguna_vez group by 1) b), '{}'::jsonb),
    'revision_humana', (select count(*) from o where (motivo in ('identidad_ambigua', 'compra_no_verificable', 'compra_probable',
        'sin_telefono', 'producto_agotado', 'pedido_pendiente', 'cotizacion_probable', 'restriccion_temporal',
        'vinculo_caja_pendiente', 'compra_parcial_revision', 'compra_diferente_revision', 'compra_pendiente_confirmacion',
        'vinculo_factura_anulada', 'vinculo_con_devolucion') or motivo like 'revision\_%') and estado in ('nuevo', 'evaluado')),
    'simulados', (select count(*) from o where simulado_en is not null),
    'pendientes_aprobacion', (select count(*) from o where estado = 'pendiente_aprobacion'),
    'aprobados', (select count(*) from o where estado in ('aprobado', 'reservado', 'enviado', 'incierto', 'fallido')
        and exists (select 1 from luna_privada.aprobaciones_27 a where a.oportunidad = o.id and a.tipo = 'humana')),
    'aprobaciones_automaticas', (select count(*) from luna_privada.aprobaciones_27 a join o on o.id = a.oportunidad where a.tipo = 'automatica'),
    'enviados', (select count(*) from o where envio = 'enviado'),
    'entregados', (select count(*) from o join public.sales_messages m on m.tenant_id = t and m.external_message_id = o.externo
                    where o.envio = 'enviado' and m.status in ('delivered', 'read')),
    'respondieron', (select count(*) from o where envio = 'enviado' and exists (
        select 1 from public.sales_messages m where m.tenant_id = t and m.conversation_id = o.chat
          and m.sender_type = 'user' and coalesce(m.enviado_en, m.created_at) > o.reservado)),
    'inciertos', (select count(*) from o where envio in ('incierto', 'transmitiendo')),
    'errores_envio', (select count(*) from o where envio = 'rechazado_proveedor'),
    'cancelados_antes_de_transmitir', (select count(*) from luna_privada.intentos_27 i join o on o.id = i.oportunidad where i.estado = 'cancelado'),
    'compraron_antes', (select count(*) from o where estado = 'comprado'),
    'duplicados_bloqueados', (select count(*) from luna_privada.eventos_27 e
        where e.empresa = t and e.creado >= d1 and e.creado < d2
          and e.motivo in ('duplicado_cotizacion', 'duplicado_cliente', 'duplicado_concurrente')),
    'fallos_validacion', (select count(*) from luna_privada.eventos_27 e
        where e.empresa = t and e.creado >= d1 and e.creado < d2 and e.tipo = 'supervisor')) || jsonb_build_object(
    -- 2.8.1
    'cotizaciones_recibidas', (select count(*) from msj where luna_privada.es_cotizacion_277(message_text, message_type)),
    'cotizaciones_confirmadas', (select count(*) from o where clase_cotizacion = 'cotizacion_confirmada'),
    'cotizaciones_probables', (select count(*) from o where clase_cotizacion = 'cotizacion_probable'),
    'precios_ambiguos', (select count(*) from msj where luna_privada.clase_cotizacion_281(message_text, message_type, null, false) = 'precio_ambiguo'),
    'oportunidades_descartadas', (select count(*) from o where estado = 'descartado'),
    'exclusiones_consentimiento', (select count(*) from o where motivo in ('pidio_no_contacto', 'prohibio_whatsapp', 'negativa_cliente')),
    'revocaciones', (select count(*) from luna_privada.revocaciones_28 r where r.empresa = t and r.momento >= d1 and r.momento < d2),
    'solicitudes_permiso_simuladas', (select count(*) from luna_privada.solicitudes_consentimiento_28 s join o on o.id = s.oportunidad
                                       where s.modo = 'simulacion'),
    'oportunidades_sin_respuesta', (select count(*) from o where resultado is null),
    -- 2.8.2
    'clientes_identificados', (select count(*) from o where ident->>'estado' = 'identificado' or exists (select 1 from vin where vin.oportunidad = o.id)),
    'compraron_en_mostrador', (select count(distinct oportunidad) from vin),
    'ventas_completas_vinculadas', (select count(*) from vin where clase in ('confirmada', 'equivalente')),
    'ventas_parciales_vinculadas', (select count(*) from vin where clase = 'parcial'),
    'ventas_productos_diferentes', (select count(*) from vin where clase = 'distinta'),
    'vinculos_pendientes', (select count(*) from luna_privada.vinculos_caja_28 k join o on o.id = k.oportunidad
                             where k.estado = 'fallo' or (k.estado = 'seleccionada' and k.vence > luna_privada.ahora())),
    'vinculos_fallidos', (select count(*) from caja where estado = 'fallo'),
    'vinculos_anulados', (select count(*) from caja where estado = 'anulada')
                         + (select count(*) from luna_privada.vinculos_venta_27 w join o on o.id = w.oportunidad
                             where w.anulado_en is not null and not exists (select 1 from caja where caja.oportunidad = w.oportunidad
                               and caja.factura_id = w.factura_id)),
    'seguimientos_evitados_por_compra', (select count(*) from o where (estado = 'comprado' or exists (select 1 from vin where vin.oportunidad = o.id))
                                           and coalesce(envio, '') <> 'enviado'),
    'monto_relacionado', (select coalesce(sum(monto) filter (where clase in ('confirmada', 'equivalente', 'parcial')), 0) from vin),
    'atribucion', jsonb_build_object(
      'relacionada_cotizacion', (select count(*) from vin where clase in ('confirmada', 'equivalente', 'parcial')),
      'posiblemente_influenciada', (select count(*) from vin where clase in ('confirmada', 'equivalente', 'parcial')
                                     and cotizador = 'luna' and coalesce(envio, '') <> 'enviado'),
      'recuperada_seguimiento_real', (select count(*) from vin where clase in ('confirmada', 'equivalente', 'parcial')
                                       and envio = 'enviado' and transmitido_en < fac_creada),
      'espontanea', (select count(*) from vin where clase in ('confirmada', 'equivalente', 'parcial')
                      and coalesce(cotizador, '') <> 'luna' and coalesce(envio, '') <> 'enviado'),
      'nota', 'Solo cuentan ventas que una persona vinculó. Sin vínculo no se atribuye nada a Luna.'),
    'ventas', jsonb_build_object(
      'enviados_confirmadas', (select count(distinct id) from ventas where envio = 'enviado' and con_producto),
      'enviados_potenciales', (select count(distinct id) from ventas where envio = 'enviado' and not con_producto),
      'enviados_monto_confirmado', (select coalesce(sum(total), 0) from ventas where envio = 'enviado' and con_producto),
      'enviados_monto_potencial', (select coalesce(sum(total), 0) from ventas where envio = 'enviado' and not con_producto),
      'simulados_con_venta', (select count(distinct id) from ventas where envio is null),
      'simulados_monto', (select coalesce(sum(total), 0) from ventas where envio is null),
      'vinculadas_a_mano', (select count(*) from luna_privada.vinculos_venta_27 v join o on o.id = v.oportunidad where v.anulado_en is null),
      'tras_seguimiento_real', (select count(*) from vin where envio = 'enviado' and transmitido_en < fac_creada),
      'tras_simulacion', (select count(distinct id) from ventas where envio is null)),
    'conversion_pct', (select case when count(*) filter (where envio = 'enviado') = 0 then null
        else round(100.0 * (select count(distinct id) from ventas where envio = 'enviado' and con_producto)
                   / count(*) filter (where envio = 'enviado'), 1) end from o),
    'costos', jsonb_build_object('llamadas_ia', 0, 'mensajes', (select count(*) from o where envio = 'enviado'),
      'nota', 'Reglas y SQL: ninguna llamada a modelos. Los mensajes van dentro de la ventana de servicio de WhatsApp.'))
$function$;

SELECT public.registrar_migracion('luna_metricas_27_motivo_nulo.sql');
