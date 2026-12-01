-- 01/12/2026: "También se lleva" en Ventas.
-- Al agregar una pieza se sugieren hasta 3 complementos CON existencia, de la misma
-- moto. Dos fuentes: (1) lo que de verdad se vendió junto en 12 meses, (2) reglas por
-- tipo de pieza (aceite → filtro) que arrancan con las de Repuestos Morla.
-- No cambia precios, existencias ni facturas: solo lee y sugiere.

-- Faltaba: sin él, "qué más llevaba esta factura" recorría toda la tabla.
CREATE INDEX IF NOT EXISTS idx_facturas_detalle_factura ON public.facturas_detalle (factura_id);

CREATE TABLE IF NOT EXISTS public.complementos_reglas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  tipo_a      uuid NOT NULL REFERENCES public.tipos_producto(id) ON DELETE CASCADE,
  tipo_b      uuid NOT NULL REFERENCES public.tipos_producto(id) ON DELETE CASCADE,
  misma_moto  boolean NOT NULL DEFAULT true,
  contiene_a  text,  -- la descripción de lo que lleva tiene que cumplir esto
  contiene_b  text,  -- y la de lo que se sugiere, esto
  orden       int NOT NULL DEFAULT 100,
  activo      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, tipo_a, tipo_b)
);
ALTER TABLE public.complementos_reglas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS complementos_reglas_ver ON public.complementos_reglas;
CREATE POLICY complementos_reglas_ver ON public.complementos_reglas FOR SELECT TO authenticated
  USING (tenant_id = public.get_user_tenant());

-- Parejas puestas o quitadas a mano.
CREATE TABLE IF NOT EXISTS public.complementos_producto (
  tenant_id   uuid NOT NULL,
  producto_a  uuid NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
  producto_b  uuid NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
  estado      text NOT NULL CHECK (estado IN ('fijo', 'oculto')),
  creado_por  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, producto_a, producto_b),
  CHECK (producto_a <> producto_b)
);
ALTER TABLE public.complementos_producto ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS complementos_producto_ver ON public.complementos_producto;
CREATE POLICY complementos_producto_ver ON public.complementos_producto FOR SELECT TO authenticated
  USING (tenant_id = public.get_user_tenant());
REVOKE INSERT, UPDATE, DELETE ON public.complementos_reglas, public.complementos_producto FROM anon, authenticated;

-- "PLATINA 125" → PLATINA125. Lo que no es una moto (UNIVERSAL, LED…) → NULL.
CREATE OR REPLACE FUNCTION public._complemento_moto(p_nombre text)
RETURNS text LANGUAGE sql IMMUTABLE
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT CASE WHEN n IN ('', 'UNIVERSAL', 'LED', 'BATERIA', 'BATERIAS', 'PC', 'HAO', 'VARIOS', 'GENERAL', 'TODAS', 'TODOS') THEN NULL ELSE n END
    FROM (SELECT regexp_replace(upper(COALESCE(p_nombre, '')), '[^A-Z0-9]', '', 'g') AS n) x
$$;

-- Las motos de un producto.
CREATE OR REPLACE FUNCTION public._complemento_motos(p_modelo uuid, p_modelos uuid[])
RETURNS text[] LANGUAGE sql STABLE
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT COALESCE(array_agg(DISTINCT m) FILTER (WHERE m IS NOT NULL), '{}')
    FROM (SELECT public._complemento_moto(nombre) AS m FROM public.modelos
           WHERE id = p_modelo OR id = ANY (COALESCE(p_modelos, '{}'))) x
$$;

-- ¿Comparten moto? PLATINA cuenta con PLATINA125; CG200 no cuenta con CG150.
CREATE OR REPLACE FUNCTION public._complemento_misma_moto(a text[], b text[])
RETURNS boolean LANGUAGE sql IMMUTABLE
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM unnest(a) x, unnest(b) y
                  WHERE x = y
                     OR (length(x) >= 4 AND left(y, length(x)) = x AND x !~ '[0-9]$')
                     OR (length(y) >= 4 AND left(x, length(y)) = y AND y !~ '[0-9]$'))
$$;

CREATE OR REPLACE FUNCTION public.get_complementos_venta(p_ids uuid[], p_limite int DEFAULT 3, p_nivel int DEFAULT 1)
RETURNS TABLE (id uuid, codigo text, descripcion text, existencia numeric, precio numeric,
               con_id uuid, con_codigo text, con_descripcion text, origen text,
               veces int, de int, confirmar_moto boolean, misma_moto boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_desde  timestamptz := now() - interval '365 days';
  v_total  int;
  v_motos  text[];
BEGIN
  IF v_tenant IS NULL OR COALESCE(cardinality(p_ids), 0) = 0 THEN RETURN; END IF;

  SELECT count(*) INTO v_total FROM public.facturas f
   WHERE f.tenant_id = v_tenant AND f.fecha >= v_desde AND COALESCE(f.estado, '') !~* 'anul';

  -- Las motos de todo lo que lleva: sirven cuando la pieza no dice la suya (un aceite).
  SELECT COALESCE(array_agg(DISTINCT m), '{}') INTO v_motos
    FROM public.productos p, unnest(public._complemento_motos(p.modelo_id, p.modelos_ids)) m
   WHERE p.tenant_id = v_tenant AND p.id = ANY (p_ids) AND btrim(p.descripcion) !~* '^aceite';

  RETURN QUERY
  WITH src AS (
    SELECT p.id, p.codigo, p.descripcion, p.tipo_id, max(u.pos)::int AS pos,
           -- El modelo de un aceite no es una moto.
           CASE WHEN btrim(p.descripcion) ~* '^aceite' THEN '{}'::text[] ELSE public._complemento_motos(p.modelo_id, p.modelos_ids) END AS motos
      FROM unnest(p_ids) WITH ORDINALITY u(pid, pos)
      JOIN public.productos p ON p.id = u.pid AND p.tenant_id = v_tenant
       AND COALESCE(p.naturaleza, 'bien') = 'bien' -- la mano de obra no se relaciona con piezas
     GROUP BY p.id
     ORDER BY 5 DESC LIMIT 12
  ),
  -- De TODA la factura, no solo de las 12 piezas que se miran.
  tipos_en AS (SELECT DISTINCT p.tipo_id FROM public.productos p
                WHERE p.tenant_id = v_tenant AND p.id = ANY (p_ids) AND p.tipo_id IS NOT NULL),
  grupos_en AS (SELECT DISTINCT m.grupo_id FROM public.producto_grupo_miembros m WHERE m.producto_id = ANY (p_ids)),
  -- 1. Lo que se vendió junto.
  fx AS (
    SELECT DISTINCT src.id AS a, d.factura_id
      FROM src JOIN public.facturas_detalle d ON d.producto_id = src.id
      JOIN public.facturas f ON f.id = d.factura_id AND f.tenant_id = v_tenant
                            AND f.fecha >= v_desde AND COALESCE(f.estado, '') !~* 'anul'
  ),
  nx AS (SELECT fx.a, count(*)::int AS n FROM fx GROUP BY 1),
  junto AS (
    SELECT fx.a, d.producto_id AS b, count(DISTINCT fx.factura_id)::int AS n
      FROM fx JOIN public.facturas_detalle d ON d.factura_id = fx.factura_id
     WHERE d.producto_id IS NOT NULL AND d.producto_id <> ALL (p_ids)
     GROUP BY 1, 2 HAVING count(DISTINCT fx.factura_id) >= 3
  ),
  par AS (
    SELECT j.a, j.b, j.n, nx.n AS de
      FROM junto j JOIN nx ON nx.a = j.a
     WHERE j.n::numeric / nx.n >= 0.08
       -- Con 3 facturas no basta (sale por un mecánico que compró para dos motos), salvo
       -- que sea 1 de cada 4. Y de otra moto, hacen falta 5 y 1 de cada 10.
       AND (j.n >= 4 OR j.n::numeric / nx.n >= 0.25)
       AND ((j.n >= 5 AND j.n::numeric / nx.n >= 0.10)
            OR EXISTS (SELECT 1 FROM public.productos pa, public.productos pb
                        WHERE pa.id = j.a AND pb.id = j.b
                          AND (cardinality(public._complemento_motos(pa.modelo_id, pa.modelos_ids)) = 0
                               OR cardinality(public._complemento_motos(pb.modelo_id, pb.modelos_ids)) = 0
                               OR public._complemento_misma_moto(public._complemento_motos(pa.modelo_id, pa.modelos_ids),
                                                                 public._complemento_motos(pb.modelo_id, pb.modelos_ids)))))
       -- Más de lo que saldría por casualidad (la calcomanía sale con todo).
       AND j.n::numeric * v_total / NULLIF(nx.n::numeric * (
             SELECT count(DISTINCT d.factura_id) FROM public.facturas_detalle d
               JOIN public.facturas f ON f.id = d.factura_id
              WHERE d.producto_id = j.b AND f.tenant_id = v_tenant AND f.fecha >= v_desde), 0) >= 3
  ),
  -- 2. Reglas por tipo.
  regla AS (
    SELECT src.id AS a, p.id AS b, r.orden, r.misma_moto,
           (r.misma_moto AND cardinality(src.motos) = 0 AND cardinality(v_motos) = 0) AS confirmar
      FROM src
      JOIN public.complementos_reglas r ON r.tenant_id = v_tenant AND r.activo AND r.tipo_a = src.tipo_id
       AND (r.contiene_a IS NULL OR src.descripcion ~* r.contiene_a)
       AND r.tipo_b NOT IN (SELECT t.tipo_id FROM tipos_en t)
      JOIN public.productos p ON p.tenant_id = v_tenant AND p.tipo_id = r.tipo_b AND COALESCE(p.activo, true)
       AND (r.contiene_b IS NULL OR p.descripcion ~* r.contiene_b)
     WHERE p.id <> ALL (p_ids)
       AND (NOT r.misma_moto
            OR (cardinality(src.motos) = 0 AND cardinality(v_motos) = 0)
            OR public._complemento_misma_moto(CASE WHEN cardinality(src.motos) > 0 THEN src.motos ELSE v_motos END,
                                              public._complemento_motos(p.modelo_id, p.modelos_ids)))
  ),
  todos AS (
    SELECT cp.producto_a AS a, cp.producto_b AS b, 1 AS pri, 0::numeric AS sub, 'fijo'::text AS origen, NULL::int AS veces, NULL::int AS de, false AS confirmar, false AS misma
      FROM public.complementos_producto cp WHERE cp.tenant_id = v_tenant AND cp.estado = 'fijo' AND cp.producto_a = ANY (p_ids)
    UNION ALL
    SELECT par.a, par.b, 2, -(par.n::numeric / par.de), 'historial', par.n, par.de, false, false FROM par
    UNION ALL
    SELECT regla.a, regla.b, CASE WHEN regla.confirmar THEN 4 ELSE 3 END, regla.orden, 'regla', NULL, NULL, regla.confirmar, (regla.misma_moto AND NOT regla.confirmar) FROM regla
  ),
  cand AS (
    SELECT t.*, p.codigo, p.descripcion, p.tipo_id, src.pos, src.codigo AS ca, src.descripcion AS da, src.tipo_id AS tipo_a,
           public.get_stock_actual(p.id) AS ex,
           -- El mismo precio que pondrá la línea (armarLinea en useVentas): por nivel.
           CASE WHEN pr.id IS NULL THEN COALESCE(p.precio, 0)
                WHEN p_nivel = 3 AND COALESCE(pr.auto_precio3, false) AND COALESCE(pr.precio3, 0) > 0 THEN pr.precio3
                WHEN p_nivel IN (2, 3) AND COALESCE(pr.auto_precio2, false) AND COALESCE(pr.precio2, 0) > 0 THEN pr.precio2
                ELSE COALESCE(pr.precio1, 0) END::numeric AS precio_venta,
           (SELECT COALESCE(sum(d.cantidad), 0) FROM public.facturas_detalle d JOIN public.facturas f ON f.id = d.factura_id
             WHERE d.producto_id = p.id AND f.tenant_id = v_tenant AND f.fecha >= now() - interval '180 days'
               AND COALESCE(f.estado, '') !~* 'anul') AS v180,
           (SELECT m.grupo_id FROM public.producto_grupo_miembros m WHERE m.producto_id = p.id ORDER BY m.grupo_id LIMIT 1) AS grupo
      FROM todos t
      JOIN src ON src.id = t.a
      JOIN public.productos p ON p.id = t.b AND p.tenant_id = v_tenant AND COALESCE(p.activo, true)
                             AND COALESCE(p.naturaleza, 'bien') = 'bien'
      LEFT JOIN LATERAL (SELECT x.id, x.precio1, x.precio2, x.precio3, x.auto_precio2, x.auto_precio3
                           FROM public.presentaciones x WHERE x.producto_id = p.id
                          ORDER BY x.afecta_ft DESC NULLS LAST, x.id LIMIT 1) pr ON true
     WHERE t.b <> ALL (p_ids)
       AND NOT EXISTS (SELECT 1 FROM public.complementos_producto o
                        WHERE o.tenant_id = v_tenant AND o.estado = 'oculto' AND o.producto_a = t.a AND o.producto_b = t.b)
       -- Otra marca de lo que ya lleva no es complemento.
       AND (t.pri = 1 OR NOT EXISTS (SELECT 1 FROM public.producto_grupo_miembros m
                        WHERE m.producto_id = t.b AND m.grupo_id IN (SELECT g.grupo_id FROM grupos_en g)))
       -- Ya lleva uno de ese tipo (el espejo izquierdo con el derecho sí: es el tipo de la misma pieza).
       AND (t.pri = 1 OR p.tipo_id IS NULL OR p.tipo_id = src.tipo_id OR p.tipo_id NOT IN (SELECT x.tipo_id FROM tipos_en x))
  ),
  -- Una sola vez cada pieza, y una por grupo de equivalentes.
  uno AS (
    -- Lo puesto a mano sale siempre, aunque comparta grupo o tipo con otro.
    SELECT DISTINCT ON (CASE WHEN c.pri = 1 THEN c.b ELSE COALESCE(c.grupo, c.b) END) c.* FROM cand c WHERE c.ex > 0 AND c.precio_venta > 0
     ORDER BY CASE WHEN c.pri = 1 THEN c.b ELSE COALESCE(c.grupo, c.b) END, c.pri, c.pos DESC, c.sub, c.v180 DESC, c.codigo
  ),
  -- De cada tipo una (dos si falta saber la moto): que no salgan tres filtros.
  num AS (
    SELECT u.*, row_number() OVER (PARTITION BY COALESCE(u.tipo_id, u.b) ORDER BY u.pri, u.pos DESC, u.sub, u.v180 DESC, u.codigo) AS rn,
           min(u.pri) OVER (PARTITION BY COALESCE(u.tipo_id, u.b)) AS mejor
      FROM uno u
  )
  SELECT n.b, n.codigo::text, n.descripcion::text, n.ex,
         n.precio_venta,
         n.a, n.ca::text, n.da::text, n.origen, n.veces, n.de, n.confirmar, n.misma
    FROM num n
   WHERE n.pri = 1 OR n.rn <= CASE WHEN n.confirmar AND n.mejor = 4 THEN 2 ELSE 1 END
   ORDER BY n.pri, n.pos DESC, n.sub, n.v180 DESC, n.codigo
   LIMIT LEAST(GREATEST(COALESCE(p_limite, 3), 1), 6);
END $function$;

-- Poner o quitar una pareja (dueño o administrador).
CREATE OR REPLACE FUNCTION public.complemento_marcar(p_a uuid, p_b uuid, p_estado text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_tenant uuid := public.get_user_tenant();
BEGIN
  IF NOT public._es_admin_empresa(auth.uid(), v_tenant) THEN
    RAISE EXCEPTION 'Solo el dueño o un administrador puede cambiar lo que se sugiere junto';
  END IF;
  IF p_a = p_b OR (SELECT count(*) FROM public.productos WHERE tenant_id = v_tenant AND id IN (p_a, p_b)
                     AND COALESCE(naturaleza, 'bien') = 'bien') <> 2 THEN
    RAISE EXCEPTION 'Tienen que ser dos piezas distintas de esta empresa (los servicios no se relacionan)';
  END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('fijo', 'oculto') THEN RAISE EXCEPTION 'Estado no válido'; END IF;
  INSERT INTO public.complementos_producto (tenant_id, producto_a, producto_b, estado, creado_por)
  VALUES (v_tenant, p_a, p_b, p_estado, auth.uid())
  ON CONFLICT (tenant_id, producto_a, producto_b)
  DO UPDATE SET estado = EXCLUDED.estado, creado_por = EXCLUDED.creado_por, created_at = now();
END $function$;

-- Si el que está en pantalla puede tocar las parejas EN LA EMPRESA ACTIVA.
CREATE OR REPLACE FUNCTION public.complementos_puedo_editar()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$ SELECT COALESCE(public._es_admin_empresa(auth.uid(), public.get_user_tenant()), false) $$;
REVOKE ALL ON FUNCTION public.complementos_puedo_editar() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complementos_puedo_editar() TO authenticated;
REVOKE ALL ON FUNCTION public.get_complementos_venta(uuid[], int, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complemento_marcar(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_complementos_venta(uuid[], int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complemento_marcar(uuid, uuid, text) TO authenticated;

-- Las parejas con que arranca Repuestos Morla (y Morla #1, que comparte inventario).
INSERT INTO public.complementos_reglas (tenant_id, tipo_a, tipo_b, misma_moto, contiene_a, contiene_b, orden)
SELECT ta.tenant_id, ta.id, tb.id, r.misma, r.ca, r.cb, r.orden
  FROM (VALUES
    -- El aceite 2T, el ATF y el de barras no llevan filtro.
    ('ACEITE',             'Filtros',            true,  '^(?!.*( 2t( |$)|atf|barra|hidraul|sea 40))', 'filtro.*aceite', 10),
    ('Filtros',            'ACEITE',             false, 'filtro.*aceite', '^(?!.*( 2t( |$)|atf|barra|hidraul|sea 40))', 10),
    ('BANDA',              'SPRING FRENO',       true,  '^(?!.*disco)',   '^(?!.*pedal)',              10),
    ('BANDA',              'SPRING',             true,  '^(?!.*disco)',   '^(?!.*pedal).*spring.*(banda|freno)', 20),
    ('CORREA',             'GRASA TRANSMICION',  false, '^correa',        'transmision',               10),
    -- 12 aceites (Havoline, Motul…) están puestos como tipo CORREA en el catálogo.
    ('CORREA',             'Filtros',            true,  '^ *aceite(?!.*( 2t( |$)|atf|barra|hidraul|sea 40))', 'filtro.*aceite', 10),
    ('PISTON',             'SELLO VALVULA',      true,  NULL,             NULL,                        10),
    ('PISTON',             'JUNTA CILINDRO',     true,  NULL,             NULL,                        20),
    ('DISCO DE CLUTCH',    'JUNTAS',             true,  NULL,             'clutch|cloche|cluth',       10),
    ('DISCO DE CLUTCH',    'SEPARADORES',        true,  NULL,             NULL,                        20),
    ('CADENA',             'CATALINA TRASERA',   true,  NULL,             NULL,                        10),
    ('CADENA',             'CATALINA DELANTERA', true,  NULL,             NULL,                        20),
    ('CATALINA TRASERA',   'CATALINA DELANTERA', true,  NULL,             NULL,                        10),
    ('JUNTAS',             'SILICON',            false, NULL,             NULL,                        10),
    ('JUNTA CILINDRO',     'SILICON',            false, NULL,             NULL,                        10),
    ('PORTA PLACA',        'PESAS',              false, NULL,             NULL,                        10)
  ) r(a, b, misma, ca, cb, orden)
  JOIN public.tipos_producto ta ON upper(btrim(ta.nombre)) = upper(r.a)
  JOIN public.tipos_producto tb ON upper(btrim(tb.nombre)) = upper(r.b) AND tb.tenant_id = ta.tenant_id
 WHERE ta.tenant_id IN ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002')
ON CONFLICT (tenant_id, tipo_a, tipo_b) DO NOTHING;

SELECT public.registrar_migracion('tambien_se_lleva_ventas.sql');
