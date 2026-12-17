-- ============================================================
-- Buscador de productos: preciso y por parecido (17/12/2026)
-- ------------------------------------------------------------
-- Pedido del dueño ("el filtro debería ser más rápido y preciso", foto de
-- «bateria 20 tr» mostrando BATERIA 4, BATERIA 5...).
--
-- La causa: get_productos_paginados partía lo escrito con _hermes_palabras,
-- el de Hermes para el chat, que TIRA las palabras de 1-2 letras y los
-- números de 2 cifras ("20", "tr"). «bateria 20 tr» buscaba solo "bateria"
-- y salían todas las baterías en orden alfabético.
--
-- Ahora (solo el buscador; Hermes sigue con lo suyo):
--  · _buscador_palabras: TODAS las palabras cuentan, también las cortas.
--  · _buscador_cae: cómo cae una palabra en un texto:
--      - número de hasta 3 cifras junto a otras palabras: ENTERO
--        ("20" = "BATERIA 20" o "GT20L", no "200" ni "2020");
--      - 1-2 letras: inicio de palabra ("tr" = "TRONIC", no "ESTRELLA");
--      - lo demás (r6, g2, números de 4+ cifras, palabras largas), en
--        cualquier parte como antes ("pastilla 1087" encuentra 108734).
--    Las muletillas (de, para, con, x...) no cuentan, como antes.
--  · Orden por parecido: código/referencia exacta primero, después los que
--    tienen más palabras al principio de una palabra de la descripción, y
--    luego alfabético.
--    Lo escrito sin espacios también vale entero ("y-886" encuentra Y-8867).
--  · Más rápido: con búsqueda, la existencia se suma solo de los productos
--    que pasan el filtro (antes, de todo el inventario en cada tecla), y los nombres de
--    modelos y las presentaciones solo de la página que se muestra.
-- Misma firma y mismas columnas: nadie que la llame cambia.
-- ============================================================

CREATE OR REPLACE FUNCTION public._buscador_palabras(p_texto text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  WITH texto AS (
    -- La x entre cifras separa una medida (90x18 o 90 x 18 = 90/18).
    SELECT regexp_replace(public._sin_tildes(COALESCE(p_texto, '')),
                          '(?<=[0-9])[[:space:]]*x[[:space:]]*(?=[0-9])', '/', 'g') AS t
  )
  SELECT COALESCE(array_agg(DISTINCT CASE
           WHEN length(u) >= 5 AND u LIKE '%s' AND u !~ '^[0-9]' THEN left(u, -1)
           ELSE u END), '{}')
  FROM texto, unnest(regexp_split_to_array(t, '[^[:alnum:]]+')) AS u
  WHERE u <> ''
    -- Las muletillas no son parte del producto ("filtro DE aceite", "pastilla PARA cg").
    AND u NOT IN (
      'de','del','la','el','lo','los','las','y','e','o','u','a','al','en','con','sin','para','por',
      'x','un','una','uno','unos','unas','que','se','su','mi','me',
      'hola','buenas','buenos','dias','tardes','noches','saludo','saludos',
      'como','tiene','tienen','tienes','hay','esta','este','esa','ese','eso','esto',
      'precio','cuanto','cuesta','vale','favor','gracias','usted','ustedes',
      'mande','manda','dime','decir','saber','quiero','necesito','busco','tengo',
      'ahi','alla','aqui','senor','amigo','hermano','lider',
      'okay','bien','claro','ver','tambien','pero','porque','cual','disponible'
    );
$$;

CREATE OR REPLACE FUNCTION public._buscador_cae(p_texto text, p_palabra text, p_varias boolean)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    -- Número de hasta 3 cifras junto a otras palabras: ENTERO (20 no es 200).
    -- De 4 o más es un pedazo de código: en cualquier parte (1087 = 108734).
    WHEN p_varias AND p_palabra ~ '^[0-9]{1,3}$'
      THEN p_texto ~ ('(^|[^0-9])' || p_palabra || '([^0-9]|$)')
    -- 1-2 letras solas: inicio de palabra (tr = TRONIC, no ESTRELLA).
    WHEN p_palabra ~ '^[[:alpha:]]{1,2}$'
      THEN p_texto ~ ('(^|[^[:alnum:]])' || p_palabra)
    -- Lo demás (también r6, g2, números sueltos): en cualquier parte.
    ELSE strpos(p_texto, p_palabra) > 0
  END;
$$;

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
BEGIN
  v_tenant := public.get_user_tenant();
  IF v_tenant IS NULL THEN
    RETURN;
  END IF;

  v_palabras := public._buscador_palabras(p_search_term);
  IF cardinality(v_palabras) = 0 THEN v_palabras := NULL; END IF;
  v_varias := cardinality(v_palabras) > 1;
  -- La palabra más larga va primero contra el índice: es la que más descarta.
  SELECT w INTO v_llave FROM unnest(v_palabras) w ORDER BY length(w) DESC, w LIMIT 1;
  -- Si lo escrito es una medida (100/90-10, 2.75x17), su patrón; si no, NULL.
  v_medida := public._medida_patron(p_search_term);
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
              OR EXISTS (SELECT 1 FROM mod_hit mh
                          WHERE mh.palabra = w
                            AND (mh.id = c.modelo_id OR mh.id = ANY(COALESCE(c.modelos_ids, '{}'::uuid[])))))
            FROM unnest(v_palabras) AS w))
      -- Una MEDIDA se busca ENTERA y con el separador que sea: quien escribe
      -- "100/90-10" quiere esa goma, no las mil piezas que llevan un 100.
      AND (v_medida IS NULL OR c.todo ~ v_medida)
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

SELECT public.registrar_migracion('buscador_productos_preciso.sql');
