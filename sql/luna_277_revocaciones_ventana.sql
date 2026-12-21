-- Luna 2.7: menos carga en revocaciones_281 (llamada por detectar_277 cada 5 min). Revertir: sql/luna_277_revocaciones_ventana_revertir.sql
CREATE OR REPLACE FUNCTION luna_privada.revocaciones_281(p_empresa uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_desde timestamptz;
  v_hasta timestamptz := luna_privada.ahora();
  m record;
  n int := 0;
begin
  -- Solape de 48 h con la pasada anterior: un mensaje que se guarda con su
  -- hora original (sincronización atrasada) no se escapa. Es idempotente
  -- (una evidencia por mensaje), así que repasarlo no duplica nada.
  -- 21/12 (carga): el repaso de 48 h se hace UNA vez por hora (minutos 0-4); las demás pasadas
  -- (cada 5 min) miran solo 30 min hacia atrás. Antes las 48 h se reclasificaban cada 5 min (≈7 s)
  -- y le quitaban la base a la búsqueda de productos («canceling statement due to statement timeout»).
  select case when revocacion_desde is null or extract(minute from v_hasta) < 5
              then coalesce(revocacion_desde - interval '48 hours', v_hasta - interval '7 days')
              else revocacion_desde - interval '30 minutes' end into v_desde
    from luna_privada.config_27 where empresa = p_empresa;
  for m in
    select u.id, u.conversation_id, coalesce(u.enviado_en, u.created_at) momento, u.message_text texto,
           luna_privada.clasificar_consentimiento_277(u.message_text) clase
      from public.sales_messages u
     where u.tenant_id = p_empresa and u.sender_type = 'user'
       and u.created_at > v_desde and u.created_at <= v_hasta
     order by u.created_at, u.id
  loop
    -- 2.8.2.1-C: preferencia por canal (solo registro).
    perform luna_privada.registrar_canales_2821(p_empresa, m.conversation_id, m.id, m.texto, m.momento);
    if m.clase in ('no_contacto', 'revocacion', 'canal_prohibido', 'negativo', 'no_promociones') then
      if luna_privada.aplicar_revocacion_281(p_empresa, m.conversation_id, m.id, m.clase, m.momento) is not null then
        n := n + 1;
      end if;
    end if;
  end loop;
  update luna_privada.config_27 set revocacion_desde = v_hasta where empresa = p_empresa;
  return n;
end $function$;

SELECT public.registrar_migracion('luna_277_revocaciones_ventana.sql');
