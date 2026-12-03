-- =====================================================================
-- CAMPANITA (2): "Cliente esperando" y "Dale seguimiento" AMARRADOS A SU CHAT (03/12/2026)
-- =====================================================================
-- Se creaban sin conversation_id y la limpieza automática no sabía de qué chat
-- eran (quedaban 20 + 6 viejos sin leer). Ahora se guardan con su chat, y los
-- viejos sin chat se marcan vistos a las 24 h (ya no se le puede escribir).
-- Tomado de prod. Ver campanita_limpieza_crm.sql.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.crm_avisos_a_motoflow()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb; v_tenant uuid; v_que text; v_extra text; v_etapa text;
  v_calientes int := 0; v_reportes int := 0;
BEGIN
  -- 🔥 Cliente caliente esperando
  FOR k IN SELECT * FROM jsonb_array_elements(public.crm_calientes_tomar()) LOOP
    BEGIN
      SELECT tenant_id INTO v_tenant FROM public.sales_conversations WHERE id = (k->>'conversation_id')::uuid;
      v_que := NULLIF(concat_ws(' · ', NULLIF(k->>'producto', ''), NULLIF(k->>'moto', '')), '');
      v_extra := CASE k->>'cuando' WHEN 'hoy' THEN 'lo necesita HOY' WHEN 'esta_semana' THEN 'lo quiere esta semana' END;
      v_etapa := CASE k->>'etapa' WHEN 'listo_para_comprar' THEN 'listo para comprar'
                                  WHEN 'cotizado' THEN 'ya tiene precio'
                                  ELSE COALESCE(k->>'puntaje', '0') || '/100' END;
      PERFORM public._crm_notificar_admins(v_tenant, 'crm_caliente',
        '🔥 Cliente esperando: ' || (k->>'cliente') || ' (' || initcap(k->>'plataforma') || ')',
        'Lleva ' || (k->>'minutos') || ' min sin respuesta (' || v_etapa || ').' ||
        COALESCE(' Busca: ' || v_que || '.', '') ||
        COALESCE(' ' || upper(left(v_extra, 1)) || substr(v_extra, 2) || '.', '') ||
        COALESCE(' Último mensaje: «' || NULLIF(k->>'ultimo', '') || '».', '') ||
        COALESCE(' → ' || NULLIF(k->>'siguiente_paso', ''), ''));
      -- (03/12/2026) Amarrado a su chat: así se limpia solo cuando se contesta o pasan 24 h.
      UPDATE public.notificaciones SET conversation_id = (k->>'conversation_id')::uuid
       WHERE tenant_id = v_tenant AND tipo = 'crm_caliente' AND conversation_id IS NULL
         AND created_at > now() - interval '5 minutes'
         AND titulo = left('🔥 Cliente esperando: ' || (k->>'cliente') || ' (' || initcap(k->>'plataforma') || ')', 120);
      v_calientes := v_calientes + 1;
    EXCEPTION WHEN OTHERS THEN
      -- No salió: se suelta para la próxima vuelta.
      PERFORM public.crm_calientes_soltar((k->>'conversation_id')::uuid, (k->>'user_msg_at')::timestamptz);
      RAISE WARNING '[crm_avisos_a_motoflow] caliente: %', SQLERRM;
    END;
  END LOOP;

  -- 📊 Dónde se te caen las ventas
  FOR k IN SELECT * FROM jsonb_array_elements(public.crm_reporte_tomar()) LOOP
    BEGIN
      PERFORM public._crm_notificar_admins((k->>'tenant_id')::uuid, 'crm_reporte',
        CASE k->>'periodo' WHEN 'mes' THEN '📊 Tu mes en el CRM' ELSE '📊 Tu semana en el CRM' END,
        public._crm_reporte_texto(k->'actual', k->'anterior'));
      v_reportes := v_reportes + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.crm_reporte_soltar((k->>'tenant_id')::uuid, k->>'periodo', (k->>'desde')::date);
      RAISE WARNING '[crm_avisos_a_motoflow] reporte: %', SQLERRM;
    END;
  END LOOP;

  RETURN jsonb_build_object('calientes', v_calientes, 'reportes', v_reportes);
END $function$;

CREATE OR REPLACE FUNCTION public._crm_seguimiento_avisar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_titulo text;
  v_precio text;
BEGIN
  IF NEW.creado_por IS DISTINCT FROM 'auto' OR NEW.estado IS DISTINCT FROM 'precio_enviado' THEN
    RETURN NEW;
  END IF;
  BEGIN
    v_titulo := left('🔁 Dale seguimiento: ' || COALESCE(NULLIF(btrim(NEW.cliente_nombre), ''), 'un cliente'), 120);
    v_precio := left(substring(NEW.notas FROM '«(.*)»'), 120);

    INSERT INTO public.notificaciones (tenant_id, user_id, tipo, titulo, mensaje, conversation_id)
    SELECT NEW.tenant_id, u.user_id, 'crm_seguimiento', v_titulo,
           'Le diste precio' || COALESCE(' («' || v_precio || '»)', '') ||
           ' y no volvió a escribir. Doble clic para abrir Seguimientos de Hoy: ahí está el mensaje listo para mandarle.',
           NEW.conversation_id  -- (03/12/2026) amarrado a su chat
      FROM (SELECT p.id AS user_id FROM public.profiles p
             WHERE p.tenant_id = NEW.tenant_id AND p.role IN ('owner', 'admin')
            UNION
            SELECT ue.user_id FROM public.usuarios_empresas ue
             WHERE ue.tenant_id = NEW.tenant_id AND ue.rol IN ('owner', 'admin')) u
     WHERE NOT EXISTS (SELECT 1 FROM public.notificaciones n
                        WHERE n.user_id = u.user_id AND n.tenant_id = NEW.tenant_id
                          AND n.tipo = 'crm_seguimiento' AND n.titulo = v_titulo
                          AND n.created_at > now() - interval '24 hours');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[crm_seguimiento_avisar] %', SQLERRM;   -- el aviso nunca tumba el seguimiento
  END;
  RETURN NEW;
END $function$;

-- Los que no tienen chat: a las 24 h.
CREATE OR REPLACE FUNCTION public._crm_avisos_sin_chat_viejos()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE n int;
BEGIN
  UPDATE public.notificaciones SET visto_at = now()
   WHERE visto_at IS NULL AND conversation_id IS NULL
     AND tipo IN ('crm_caliente', 'crm_seguimiento')
     AND created_at < now() - interval '24 hours';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $f$;
REVOKE ALL ON FUNCTION public._crm_avisos_sin_chat_viejos() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule('crm-avisos-autolimpiar') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'crm-avisos-autolimpiar');
  PERFORM cron.schedule('crm-avisos-autolimpiar', '*/15 * * * *', 'SELECT public.crm_avisos_autolimpiar(), public._crm_avisos_sin_chat_viejos()');
END $$;

SELECT public.crm_avisos_autolimpiar() AS con_chat, public._crm_avisos_sin_chat_viejos() AS sin_chat;

SELECT public.registrar_migracion('campanita_avisos_con_chat.sql');
