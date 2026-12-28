-- ============================================================
-- LAS MEDIDAS DE LAS GOMAS SE FILTRAN (Repuestos Morla, 28/12/2026)
-- ============================================================
-- "En Repuestos Morla no se están filtrando las medidas de las gomas."
--
-- >>> EL CAMPO MODELO NO ENCONTRABA NINGUNA GOMA <<<
-- El filtro Modelo (Productos y el buscador de la venta) comparaba lo escrito
-- con los nombres de modelo y con la columna `medida`. En las gomas esa
-- columna guarda solo el aro ("18", "17"), así que "90/90-18", "3.00-18" o
-- "2.75-17" escritos en Modelo daban 0 resultados. Ahora, si lo escrito en
-- Modelo es una medida, se busca la medida entera en la descripción.
--
-- >>> 3.00-18 NO ENCONTRABA "GOMA 300/18" <<<
-- El buscador partía "3.00-18" en {3, 00, 18} y exigía cada cifra como
-- número entero; "300/18" no tiene un 3 suelto. Al revés, "275-17" no
-- encontraba "GOMA 2.75 X 17". Ahora el punto decimal entre cifras no cuenta
-- (3.00 = 300, 2.75 = 275) a los dos lados, y las cifras de la medida ya no se
-- piden sueltas: las exige el patrón de la medida entero.
--
-- La medida además ya no se pega a otras cifras: "90/90-18" no cae en
-- "190/90-18" ni en "90/90-180".
--
-- Solo cambia la búsqueda (lectura). Misma firma de get_productos_paginados.
-- _medida_patron queda igual (lo usa solo esta función).

-- El texto con el punto/coma decimal entre cifras quitado y la x entre cifras
-- como separador: "2.75 X 17" -> "275/17", "3.00-18" -> "300-18".
CREATE OR REPLACE FUNCTION public._medida_texto(p_texto text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT regexp_replace(
           regexp_replace(public._sin_tildes(COALESCE(p_texto, '')),
                          '(?<=[0-9])[[:space:]]*x[[:space:]]*(?=[0-9])', '/', 'g'),
           '(?<=[0-9])[.,](?=[0-9])', '', 'g');
$function$;

-- El patrón de la medida escrita, sobre el texto normalizado, sin pegarse a
-- otras cifras. NULL si lo escrito no es una medida.
CREATE OR REPLACE FUNCTION public._medida_buscar(p_texto text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN m IS NOT NULL AND m <> '' THEN '(^|[^0-9])' || m || '([^0-9]|$)' END
  FROM (SELECT public._medida_patron(public._medida_texto(p_texto)) AS m) s;
$function$;

-- Las cifras de la medida tal como las parte _buscador_palabras
-- ("3.00-18" -> {3, 00, 18}), para no pedirlas sueltas.
CREATE OR REPLACE FUNCTION public._medida_trozos(p_texto text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(array_agg(d) FILTER (WHERE d <> ''), '{}')
  FROM (
    SELECT unnest(regexp_split_to_array(
             (regexp_match(
                regexp_replace(public._sin_tildes(COALESCE(p_texto, '')),
                               '(?<=[0-9])[[:space:]]*x[[:space:]]*(?=[0-9])', '/', 'g'),
                '[0-9]+(?:[/.,-][0-9]+)+'))[1], '[^0-9]+')) AS d
  ) s;
$function$;

CREATE OR REPLACE FUNCTION public.get_productos_paginados(p_limit integer, p_offset integer, p_search_term text, p_marca_filter text, p_modelo_filter text, p_include_zero_stock boolean DEFAULT true, p_tipo_filter text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, codigo text, referencia text, descripcion text, ubicacion text, costo numeric, precio numeric, itbis_pct numeric, marca_nombre text, modelo_nombre text, tipo_nombre text, existencia numeric, presentaciones json, min_stock numeric, imagen_url text, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid;
  v_palabras text[];
  v_varias   boolean;
  v_llave    text;
  v_medida   text;
  v_exacto   text;
  v_trozos   text[];
  v_mod_med  text;
BEGIN
  v_tenant := public.get_user_tenant();
  IF v_tenant IS NULL THEN
    RETURN;
  END IF;

  v_palabras := public._buscador_palabras(p_search_term);
  IF cardinality(v_palabras) = 0 THEN v_palabras := NULL; END IF;
  v_varias := cardinality(v_palabras) > 1;
  -- Si lo escrito es una medida (100/90-10, 2.75x17, 3.00-18), su patrón con
  -- el punto decimal quitado (3.00 = 300) y sin pegarse a otras cifras; si no, NULL.
  v_medida := public._medida_buscar(p_search_term);
  -- Las cifras de esa medida ya las exige el patrón: no se piden sueltas.
  IF v_medida IS NOT NULL THEN v_trozos := public._medida_trozos(p_search_term); END IF;
  -- La palabra más larga va primero contra el índice: es la que más descarta.
  -- Una cifra de la medida no sirve de llave (3.00 no contiene "300").
  SELECT w INTO v_llave FROM unnest(v_palabras) w
   WHERE NOT (w = ANY(COALESCE(v_trozos, '{}'::text[])))
   ORDER BY length(w) DESC, w LIMIT 1;
  -- La medida escrita en el campo Modelo (antes solo miraba la columna medida,
  -- que en las gomas guarda el aro: "18").
  v_mod_med := public._medida_buscar(p_modelo_filter);
  v_exacto := NULLIF(btrim(public._sin_tildes(p_search_term)), '');

  RETURN QUERY
  WITH
  -- Los modelos que responden a cada palabra, resueltos una sola vez.
  mod_hit AS (
    SELECT pl.palabra, mo.id
    FROM unnest(COALESCE(v_palabras, '{}'::text[])) AS pl(palabra)
    JOIN modelos mo ON mo.tenant_id = v_tenant
     AND public._buscador_cae(public._sin_tildes(mo.nombre), pl.palabra, v_varias)
  ),
  candidatos AS (
    SELECT p.id AS prod_id, p.codigo, p.referencia, p.descripcion, p.ubicacion,
           p.costo, p.precio, p.itbis_pct, p.naturaleza, p.medida,
           ma.nombre AS marca_nombre_val, tp.nombre AS tipo_nombre_val,
           p.min_stock, p.imagen_url AS imagen_url_val, p.modelos_ids, p.modelo_id,
           -- Todo el texto junto, solo si hay algo que buscar.
           CASE WHEN v_palabras IS NOT NULL OR v_medida IS NOT NULL THEN
             public._sin_tildes(concat_ws(' ', p.codigo, p.referencia, p.codigos_anteriores,
               p.descripcion, p.ubicacion, ma.nombre, p.medida)) END AS todo
    FROM productos p
    LEFT JOIN marcas ma ON ma.id = p.marca_id
    LEFT JOIN tipos_producto tp ON tp.id = p.tipo_id
    WHERE p.tenant_id = v_tenant
      AND p.activo = true
      -- Primero la palabra más larga, en cualquier parte: descarta barato
      -- (cualquier forma de caer contiene la palabra).
      AND (v_llave IS NULL
        OR public._sin_tildes(p.descripcion)             LIKE '%' || v_llave || '%'
        OR public._sin_tildes(p.codigo)                  LIKE '%' || v_llave || '%'
        OR public._sin_tildes(COALESCE(p.referencia,'')) LIKE '%' || v_llave || '%'
        OR public._sin_tildes(COALESCE(p.codigos_anteriores,'')) LIKE '%' || v_llave || '%'
        OR public._sin_tildes(COALESCE(p.ubicacion,''))  LIKE '%' || v_llave || '%'
        OR public._sin_tildes(COALESCE(p.medida,''))     LIKE '%' || v_llave || '%'
        OR public._sin_tildes(COALESCE(ma.nombre,''))    LIKE '%' || v_llave || '%'
        OR EXISTS (SELECT 1 FROM mod_hit mh
                    WHERE mh.palabra = v_llave
                      AND (mh.id = p.modelo_id OR mh.id = ANY(COALESCE(p.modelos_ids, '{}'::uuid[])))))
      AND (p_marca_filter IS NULL OR p_marca_filter = '' OR ma.nombre ILIKE '%'||p_marca_filter||'%')
      AND (p_tipo_filter  IS NULL OR p_tipo_filter  = '' OR tp.nombre ILIKE '%'||p_tipo_filter||'%')
      AND (
        p_modelo_filter IS NULL OR p_modelo_filter = '' OR
        EXISTS (
          SELECT 1 FROM unnest(p.modelos_ids) AS mid
          JOIN modelos mo ON mo.id = mid
          WHERE mo.nombre ILIKE '%'||p_modelo_filter||'%'
        ) OR COALESCE(p.medida, '') ILIKE '%'||p_modelo_filter||'%'
        OR (v_mod_med IS NOT NULL
            AND public._medida_texto(concat_ws(' ', p.descripcion, p.referencia, p.medida)) ~ v_mod_med)
      )
  ),
  filtrados AS (
    SELECT c.*
    FROM candidatos c
    WHERE
      -- Después TODAS las palabras, cada una como le toca caer. Lo escrito
      -- sin espacios (Y-886, GT20L-B) también vale como pedazo de código entero.
      (v_palabras IS NULL
        OR (v_exacto !~ '[[:space:]]' AND strpos(c.todo, v_exacto) > 0)
        OR (SELECT bool_and(
              public._buscador_cae(c.todo, w, v_varias)
              OR w = ANY(COALESCE(v_trozos, '{}'::text[]))
              OR EXISTS (SELECT 1 FROM mod_hit mh
                          WHERE mh.palabra = w
                            AND (mh.id = c.modelo_id OR mh.id = ANY(COALESCE(c.modelos_ids, '{}'::uuid[])))))
            FROM unnest(v_palabras) AS w))
      -- Una MEDIDA se busca ENTERA y con el separador que sea: quien escribe
      -- "100/90-10" quiere esa goma, no las mil piezas que llevan un 100.
      AND (v_medida IS NULL OR public._medida_texto(c.todo) ~ v_medida)
  ),
  -- La existencia. Sin búsqueda pasan TODOS: una sola suma agrupada, como
  -- antes (optimizar_productos_paginados_stock.sql). Con búsqueda, solo los
  -- que pasaron, uno por uno por el índice tenant+producto con cantidad.
  -- Cada camino se apaga solo con la condición sobre v_palabras.
  stock_todo AS (
    SELECT im.producto_id, SUM(im.cantidad)::numeric AS stk
    FROM inventario_movimientos im
    WHERE v_palabras IS NULL AND im.tenant_id = v_tenant
    GROUP BY im.producto_id
  ),
  con_stock AS (
    SELECT f.*, COALESCE(st.stk, s.stk, 0) AS existencia_val
    FROM filtrados f
    LEFT JOIN stock_todo st ON st.producto_id = f.prod_id
    LEFT JOIN LATERAL (
      SELECT SUM(im.cantidad)::numeric AS stk
      FROM inventario_movimientos im
      WHERE v_palabras IS NOT NULL AND im.tenant_id = v_tenant AND im.producto_id = f.prod_id
    ) s ON true
    WHERE p_include_zero_stock OR COALESCE(st.stk, s.stk, 0) > 0 OR f.naturaleza = 'servicio'
  ),
  ordenados AS (
    SELECT cs.*, COUNT(*) OVER() AS total_count,
           -- 0 = el código o la referencia es justo lo escrito.
           CASE WHEN v_exacto IS NOT NULL
                 AND (public._sin_tildes(cs.codigo) = v_exacto
                   OR public._sin_tildes(COALESCE(cs.referencia, '')) = v_exacto) THEN 0 ELSE 1 END AS r_exacto,
           -- Cuántas palabras están al principio de una palabra de la descripción.
           CASE WHEN v_palabras IS NULL THEN 0 ELSE
             (SELECT count(*) FROM unnest(v_palabras) w
               WHERE public._sin_tildes(cs.descripcion) ~ ('(^|[^[:alnum:]])' || w)) END AS r_desc
    FROM con_stock cs
  ),
  pagina AS (
    SELECT o.* FROM ordenados o
    ORDER BY o.r_exacto, o.r_desc DESC, o.descripcion ASC, o.prod_id
    LIMIT p_limit OFFSET p_offset
  )
  SELECT pg.prod_id AS id, pg.codigo, pg.referencia, pg.descripcion, pg.ubicacion,
         pg.costo, pg.precio, pg.itbis_pct,
         pg.marca_nombre_val AS marca_nombre,
         concat_ws(' · ', nullif(get_nombres_modelos(pg.modelos_ids), ''),
           CASE WHEN nullif(btrim(pg.medida), '') IS NOT NULL THEN 'MEDIDA ' || btrim(pg.medida) END) AS modelo_nombre,
         pg.tipo_nombre_val AS tipo_nombre,
         pg.existencia_val AS existencia,
         (SELECT json_agg(json_build_object(
             'id', pr.id, 'tipo', pr.tipo, 'cantidad', pr.cantidad,
             'costo', pr.costo, 'precio1', pr.precio1,
             'precio2', pr.precio2, 'precio3', pr.precio3))
          FROM presentaciones pr WHERE pr.producto_id = pg.prod_id) AS presentaciones,
         pg.min_stock, pg.imagen_url_val AS imagen_url, pg.total_count
  FROM pagina pg
  ORDER BY pg.r_exacto, pg.r_desc DESC, pg.descripcion ASC, pg.prod_id;
END $function$;

SELECT public.registrar_migracion('gomas_medida_en_modelo.sql');
