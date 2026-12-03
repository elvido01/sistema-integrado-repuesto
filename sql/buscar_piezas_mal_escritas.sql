-- =====================================================================
-- BUSCAR PIEZAS: PALABRAS MAL ESCRITAS (03/12/2026)
-- =====================================================================
-- Un cliente escribió "Sobre las manecillas con los gachos". El GANCHO base
-- de manecilla estaba en promoción, pero buscar_piezas("gachos") salió en
-- cero (el catálogo dice GANCHO) y el agente contestó "no tengo los gachos".
--
-- Ahora: si una palabra no sale en NINGUNA pieza de la empresa, se le suma la
-- palabra del catálogo más parecida (pg_trgm, parecido >= 0.4: "gacho" →
-- gancho 0.44; "sobre" no se parece a nada, se queda sola). La respuesta dice
-- qué se corrigió ("corregidas"), para que el agente lo sepa.
-- Tomado de prod (mcp_buscar_piezas). Solo cambia el bloque marcado.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.mcp_buscar_piezas(p_texto text, p_limite integer DEFAULT 8)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_vieja  uuid;
  v_pal    text[];
  v_exp    text[];
  v_out    json;
  v_old    json := '[]'::json;
  v_n      int;
  v_corr   json;
  v_falta  text[];
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sin sesión: no se pudo determinar la empresa'; END IF;

  v_pal := public._hermes_palabras(p_texto);
  IF array_length(v_pal, 1) IS NULL THEN
    RETURN json_build_object('busqueda', p_texto, 'palabras', '[]'::json, 'piezas', '[]'::json,
      'nota', 'No quedó ninguna palabra útil para buscar. Pide la pieza y el modelo de la motocicleta.');
  END IF;

  -- Las palabras MÁS sus equivalencias, en los dos sentidos: quien escribe
  -- "clutch" tiene que encontrar también las que dicen CLOCHE.
  SELECT array_agg(DISTINCT w) INTO v_exp FROM (
    SELECT unnest(v_pal) AS w
    UNION
    SELECT s.equivale_a FROM unnest(v_pal) b(w)
      JOIN public.busqueda_sinonimos s ON s.palabra = b.w
     WHERE s.tenant_id IS NULL OR s.tenant_id = v_tenant
    UNION
    SELECT s.palabra FROM unnest(v_pal) b(w)
      JOIN public.busqueda_sinonimos s ON s.equivale_a = b.w
     WHERE s.tenant_id IS NULL OR s.tenant_id = v_tenant
  ) z;

  -- >>> (03/12/2026) PALABRAS MAL ESCRITAS <<<
  -- Las que no salen en ninguna pieza (ni ellas ni un sinónimo suyo): palabras
  -- de 4 letras o más que no son números.
  SELECT array_agg(b.w) INTO v_falta
    FROM unnest(v_pal) b(w)
   WHERE length(b.w) >= 4 AND b.w !~ '^[0-9]+$'
     AND NOT EXISTS (SELECT 1 FROM public.busqueda_sinonimos s
                      WHERE (s.palabra = b.w OR s.equivale_a = b.w)
                        AND (s.tenant_id IS NULL OR s.tenant_id = v_tenant))
     AND NOT EXISTS (SELECT 1 FROM public.productos p
                      WHERE p.tenant_id = v_tenant AND COALESCE(p.activo, true)
                        AND public._sin_tildes(p.descripcion) LIKE '%' || b.w || '%')
     -- Una marca o un modelo de moto tampoco es falta de ortografía.
     AND NOT EXISTS (SELECT 1 FROM public.marcas ma
                      WHERE ma.tenant_id = v_tenant AND public._sin_tildes(ma.nombre) LIKE '%' || b.w || '%')
     AND NOT EXISTS (SELECT 1 FROM public.modelos mo
                      WHERE mo.tenant_id = v_tenant AND public._sin_tildes(mo.nombre) LIKE '%' || b.w || '%');

  IF v_falta IS NOT NULL THEN
    -- Solo entonces se arma el vocabulario del catálogo (una pasada, ~60 ms).
    WITH voc AS (
      SELECT x AS w, count(*) AS n
        FROM public.productos p,
             regexp_split_to_table(public._sin_tildes(p.descripcion), '[^a-z0-9]+') x
       WHERE p.tenant_id = v_tenant AND COALESCE(p.activo, true) AND length(x) >= 4
       GROUP BY x
    ), mejor AS (
      SELECT DISTINCT ON (f.w) f.w AS dijo, v.w AS es
        FROM unnest(v_falta) f(w)
        JOIN voc v ON similarity(f.w, v.w) >= 0.4
       ORDER BY f.w, similarity(f.w, v.w) DESC, v.n DESC, v.w
    )
    SELECT json_agg(json_build_object('dijo', dijo, 'es', es) ORDER BY dijo) INTO v_corr FROM mejor;

    IF v_corr IS NOT NULL THEN
      SELECT array_agg(DISTINCT w) INTO v_exp FROM (
        SELECT unnest(v_exp) UNION SELECT e->>'es' FROM json_array_elements(v_corr) e
      ) u(w);
    END IF;
  END IF;
  -- <<< PALABRAS MAL ESCRITAS >>>

  v_out := public._hermes_buscar_en(v_tenant, v_exp, p_limite);

  -- El almacén viejo, si esta empresa tiene uno. Pocas y aparte: son una
  -- pista para el vendedor, no mercancía que se pueda facturar hoy.
  SELECT empresa_vieja_tenant_id INTO v_vieja
  FROM public.config_empresa WHERE tenant_id = v_tenant;

  IF v_vieja IS NOT NULL THEN
    v_old := public._hermes_buscar_en(v_vieja, v_exp, 4);
  END IF;

  v_n := COALESCE(json_array_length(v_out), 0);

  -- Lo que se buscó queda anotado, encuentre o no. Los ceros son los que
  -- enseñan: son las palabras que la gente usa y el catálogo no conoce.
  PERFORM public.registrar_busqueda('jarvis', p_texto, v_n);

  RETURN json_build_object(
    'busqueda',   p_texto,
    'palabras',   to_json(v_exp),
    'corregidas', v_corr,
    'encontradas', v_n,
    'piezas',     v_out,
    'piezas_en_la_vieja', v_old,
    'nota_vieja', CASE
      WHEN COALESCE(json_array_length(v_old), 0) > 0
        THEN 'Estas estan en el almacen VIEJO. No se pueden facturar ahi: hay que traerlas primero. Ofrecelas diciendo que las tienes en el almacen viejo y que las buscas, nunca como disponibles en el mostrador.'
      ELSE NULL END
  );
END
$function$;

NOTIFY pgrst, 'reload schema';

SELECT public.registrar_migracion('buscar_piezas_mal_escritas.sql');
