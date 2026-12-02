-- =====================================================================
-- EL REEL SOLO SI LO PIDES (02/12/2026)
-- =====================================================================
-- La publicación diaria pedía el reel pagado (tomas + voz) apenas llegaba
-- el arte, sin que el dueño lo viera: del 03/11 al 02/12, 40 reels hechos y
-- solo 16 publicados. Ahora Hermes avisa con el arte y el reel se arma solo
-- si el dueño pulsa «Hacer el reel» en el Paso 2 (GuionReel).
-- Base: la versión de producción de _equipo_auto_avanzar del 02/12.
-- =====================================================================

CREATE OR REPLACE FUNCTION public._equipo_auto_avanzar(p_tenant uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  cfg public.equipo_auto_publicacion;
  v_hoy date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_ahora time := (now() AT TIME ZONE 'America/Santo_Domingo')::time;
  e record;
  v_ap record;
  v_reel record;
  v_prod record;
  v_trabajo uuid;
  v_pedido uuid;
  v_hechos jsonb := '[]'::jsonb;
  v_txt text;
  v_hora12 text;
  v_estado_reel text;
  v_precio_arte numeric;
BEGIN
  SELECT * INTO cfg FROM public.equipo_auto_publicacion WHERE tenant_id = p_tenant;
  IF NOT FOUND THEN RETURN v_hechos; END IF;

  FOR e IN
    SELECT * FROM public.equipo_auto_elegidas
     WHERE tenant_id = p_tenant AND fecha = v_hoy AND producto_id IS NOT NULL AND avisado_at IS NULL
     ORDER BY hora_publicar NULLS LAST
  LOOP
    -- Ya se mandó a publicar por otra vía: nada más que hacer.
    IF EXISTS (SELECT 1 FROM public.hermes_publication_jobs j
                WHERE j.tenant_id = p_tenant AND j.producto_id = e.producto_id
                  AND j.status NOT IN ('draft', 'failed', 'cancelled', 'rejected')
                  AND j.created_at >= e.created_at) THEN
      UPDATE public.equipo_auto_elegidas
         SET avisado_at = now(), nota = COALESCE(nota, '') || ' · ya publicada'
       WHERE id = e.id;
      CONTINUE;
    END IF;

    -- (21/11/2026) Reutilizada: el arte ya existe. Se avisa 30 minutos antes
    -- de su hora para que el dueño revise el texto nuevo y la programe.
    IF e.reuso_bundle_id IS NOT NULL THEN
      IF v_ahora < COALESCE(e.hora_publicar, '08:00'::time) - interval '30 minutes' THEN
        CONTINUE;
      END IF;
      SELECT descripcion, precio, codigo INTO v_prod FROM public.productos WHERE id = e.producto_id;
      SELECT j.precio_mostrado INTO v_precio_arte
        FROM public.hermes_publication_jobs j
       WHERE j.publication_bundle_id = e.reuso_bundle_id AND j.precio_mostrado IS NOT NULL
       ORDER BY j.created_at DESC LIMIT 1;
      v_hora12 := to_char(e.hora_publicar, 'FMHH12:MI') || CASE WHEN e.hora_publicar < '12:00' THEN ' am' ELSE ' pm' END;
      v_txt := format(
        E'♻️ **Lista para publicar (reutilizada)** — %s (RD$%s)\nHora prevista: %s · rango %s.\nMismo arte de la publicación anterior, texto nuevo.%s\n\nEntra a Equipo IA → Hoy → "Revisar y publicar", revisa el texto y pulsa **Programar** (la hora ya viene puesta). Sin descuento.',
        v_prod.descripcion, to_char(v_prod.precio, 'FM999G999G990'), v_hora12, e.rango,
        CASE WHEN v_precio_arte IS NOT NULL AND round(v_precio_arte) <> round(v_prod.precio)
             THEN format(E'\n⚠️ El arte dice RD$%s y hoy cuesta RD$%s.', to_char(v_precio_arte, 'FM999G999G990'), to_char(v_prod.precio, 'FM999G999G990'))
             ELSE '' END);
      PERFORM public.hermes_decir(p_tenant, v_txt, NULL, 'publicacion_diaria');
      INSERT INTO public.notificaciones (tenant_id, user_id, tipo, titulo, mensaje, producto_id)
      SELECT p_tenant, pr.id, 'promo_lista', '♻️ Lista para publicar: ' || left(v_prod.descripcion, 60),
             format('Reutilizada (mismo arte, texto nuevo). Sale a las %s. Equipo IA → Hoy → Revisar y publicar.', v_hora12), e.producto_id
        FROM public.profiles pr
       WHERE pr.tenant_id = p_tenant AND pr.role IN ('owner', 'admin');
      UPDATE public.equipo_auto_elegidas SET avisado_at = now() WHERE id = e.id;
      v_hechos := v_hechos || jsonb_build_object('avisada', e.rango, 'reuso', true);
      CONTINUE;
    END IF;

    -- 1) Encargar el arte 30 minutos antes de su hora.
    IF e.trabajo_id IS NULL THEN
      IF v_ahora >= COALESCE(e.hora_publicar, '08:00'::time) - interval '30 minutes' THEN
        v_trabajo := public._equipo_auto_encargar(p_tenant, e.producto_id, e.rango, cfg.formato);
        UPDATE public.equipo_auto_elegidas SET trabajo_id = v_trabajo, encargada_at = now() WHERE id = e.id;
        v_hechos := v_hechos || jsonb_build_object('encargada', e.rango);
      END IF;
      CONTINUE;
    END IF;

    -- El borrador del Creativo (arte + guion del reel).
    v_ap := NULL;
    SELECT a.mensaje_id, a.contenido, a.creado_en INTO v_ap
      FROM public.equipo_aprobaciones a
     WHERE a.trabajo_id = e.trabajo_id AND a.tenant_id = p_tenant AND a.contenido ? 'arte_imagen_id'
     ORDER BY a.revision_num DESC, a.creado_en DESC NULLS LAST
     LIMIT 1;
    IF v_ap.mensaje_id IS NULL THEN CONTINUE; END IF;  -- el arte todavía no llega

    -- 2) (02/12/2026) El reel YA NO se pide solo: 24 de 40 reels pagados
    -- no se publicaron (el dueño usó el del suplidor o uno suyo). Se avisa
    -- con el arte; el reel se hace solo si él pulsa "Hacer el reel" en el Paso 2.
    IF e.reel_pedido_at IS NULL THEN
      UPDATE public.equipo_auto_elegidas SET reel_pedido_at = now() WHERE id = e.id;
    END IF;

    -- 3) Avisar cuando el reel está (o falló, o tarda más de 25 minutos).
    v_estado_reel := NULL;
    IF e.reel_pedido_id IS NOT NULL THEN
      SELECT estado INTO v_estado_reel FROM public.equipo_reels_pedidos WHERE id = e.reel_pedido_id;
      IF COALESCE(v_estado_reel, '') NOT IN ('listo', 'error') AND now() < e.reel_pedido_at + interval '25 minutes' THEN
        CONTINUE;
      END IF;
    END IF;

    SELECT descripcion, precio, codigo INTO v_prod FROM public.productos WHERE id = e.producto_id;
    v_hora12 := to_char(e.hora_publicar, 'FMHH12:MI') || CASE WHEN e.hora_publicar < '12:00' THEN ' am' ELSE ' pm' END;
    v_txt := format(
      E'📣 **Lista para publicar** — %s (RD$%s)\nHora prevista: %s · rango %s.%s\n%s\n\nEntra a Equipo IA → Hoy → Publicación diaria → "Revisar en el Paso 2", acepta y pulsa **Programar** (la hora ya viene puesta). Sin descuento.',
      v_prod.descripcion, to_char(v_prod.precio, 'FM999G999G990'), v_hora12, e.rango,
      COALESCE(E'\nObjetivo: ' || public._equipo_auto_objetivo_nombre(e.objetivo) || '.', ''),
      CASE WHEN v_estado_reel = 'listo' THEN '🎬 Arte y reel listos.'
           WHEN v_estado_reel = 'error' THEN '🎨 Arte listo. ⚠️ El reel falló: puedes rehacerlo en el Paso 2 o publicar sin él.'
           WHEN e.reel_pedido_id IS NOT NULL THEN '🎨 Arte listo. 🎬 El reel todavía se está armando.'
           ELSE '🎨 Arte listo. 🎬 El reel no se hace solo: si lo quieres, pulsa «Hacer el reel» en el Paso 2; si usas el video del suplidor o uno tuyo, elígelo en el Paso 3.' END);
    PERFORM public.hermes_decir(p_tenant, v_txt, NULL, 'publicacion_diaria');
    -- La campanita es por persona: a los dueños y administradores de la empresa.
    INSERT INTO public.notificaciones (tenant_id, user_id, tipo, titulo, mensaje, producto_id)
    SELECT p_tenant, pr.id, 'promo_lista', '📣 Lista para publicar: ' || left(v_prod.descripcion, 60),
           format('Sale a las %s. Equipo IA → Hoy → Publicación diaria → Revisar en el Paso 2.', v_hora12), e.producto_id
      FROM public.profiles pr
     WHERE pr.tenant_id = p_tenant AND pr.role IN ('owner', 'admin');
    UPDATE public.equipo_auto_elegidas SET avisado_at = now() WHERE id = e.id;
    v_hechos := v_hechos || jsonb_build_object('avisada', e.rango);
  END LOOP;

  RETURN v_hechos;
END $function$;

SELECT public.registrar_migracion('reel_solo_si_lo_pides.sql');
