-- =====================================================================
-- Videos IA — la moto atada al catálogo con VARIOS modelos (13/12/2026)
-- ---------------------------------------------------------------------
-- El dueño: "marca y modelo átalo al catálogo ya existente para que así
-- haya compatibilidad al elegir las fotos".
-- En el catálogo de Morla la misma moto vive repartida: TVS «STRYKER»
-- (8 artículos) y «STRYKER 125» (295). Con un solo modelo_id se perdían
-- artículos compatibles. Ahora la moto guarda modelos_ids (todos los que
-- son ella) y la compatibilidad es «el artículo sirve para alguno».
-- modelo_id queda como el principal (el primero) para lo que ya lo lee.
-- Solo se aceptan modelos de la misma empresa que la moto.
-- =====================================================================

ALTER TABLE public.videos_ia_motos ADD COLUMN IF NOT EXISTS modelos_ids uuid[] NOT NULL DEFAULT '{}';

UPDATE public.videos_ia_motos
   SET modelos_ids = ARRAY[modelo_id]
 WHERE modelo_id IS NOT NULL AND modelos_ids = '{}';

-- Los modelos de otra empresa (o borrados) se descartan; el principal es el primero.
CREATE OR REPLACE FUNCTION public.videos_ia_moto_modelos()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  -- Si cambió la lista, manda la lista (si no, un modelo quitado volvería por modelo_id).
  -- Si solo llegó modelo_id (lo viejo), se suma a la lista.
  IF NEW.modelo_id IS NOT NULL AND NOT (NEW.modelo_id = ANY (NEW.modelos_ids))
     AND (TG_OP = 'INSERT' OR NEW.modelos_ids IS NOT DISTINCT FROM OLD.modelos_ids) THEN
    NEW.modelos_ids := array_prepend(NEW.modelo_id, NEW.modelos_ids);
  END IF;
  SELECT COALESCE(array_agg(x.id ORDER BY x.n), '{}')
    INTO NEW.modelos_ids
    FROM (SELECT DISTINCT ON (u.id) u.id, u.n
            FROM unnest(NEW.modelos_ids) WITH ORDINALITY AS u(id, n)
            JOIN public.modelos m ON m.id = u.id AND m.tenant_id = NEW.tenant_id
           ORDER BY u.id, u.n) x;
  NEW.modelo_id := NEW.modelos_ids[1];
  RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS videos_ia_moto_modelos ON public.videos_ia_motos;
CREATE TRIGGER videos_ia_moto_modelos BEFORE INSERT OR UPDATE ON public.videos_ia_motos
  FOR EACH ROW EXECUTE FUNCTION public.videos_ia_moto_modelos();

-- Candidatas: «compatible» si el artículo sirve para ALGUNO de los modelos de la moto.
CREATE OR REPLACE FUNCTION public.videos_ia_candidatos(p_foto uuid)
RETURNS TABLE (zona_id uuid, zona text, revisar boolean, producto_id uuid, codigo text, descripcion text, precio numeric,
               imagen_url text, existencia numeric, activo boolean, compatible boolean, vendidos_30d numeric,
               dias_sin_venta integer, dias_sin_promo integer, no_promocionar boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE v_t uuid := public.get_user_tenant(); v_modelos uuid[];
BEGIN
  IF NOT public.equipo_ia_permitido() THEN RAISE EXCEPTION 'Este módulo es del dueño.'; END IF;
  SELECT m.modelos_ids INTO v_modelos FROM public.videos_ia_fotos f JOIN public.videos_ia_motos m ON m.id = f.moto_id
   WHERE f.id = p_foto AND f.tenant_id = v_t;
  RETURN QUERY
  SELECT z.id, z.nombre, z.revisar, p.id, p.codigo, p.descripcion, p.precio, p.imagen_url,
         COALESCE(public.get_stock_actual(p.id), 0)::numeric, p.activo,
         (COALESCE(v_modelos, '{}'::uuid[]) && COALESCE(p.modelos_ids, '{}'::uuid[])),
         COALESCE((SELECT SUM(fd.cantidad) FROM public.facturas_detalle fd JOIN public.facturas f ON f.id = fd.factura_id
                    WHERE fd.producto_id = p.id AND f.tenant_id = v_t AND f.estado <> 'Anulada'
                      AND f.fecha >= CURRENT_DATE - INTERVAL '30 days'), 0)::numeric,
         (SELECT (CURRENT_DATE - MAX(f.fecha)::date)::integer FROM public.facturas_detalle fd JOIN public.facturas f ON f.id = fd.factura_id
           WHERE fd.producto_id = p.id AND f.tenant_id = v_t AND f.estado <> 'Anulada'),
         (SELECT (CURRENT_DATE - MAX(j.created_at)::date)::integer FROM public.hermes_publication_jobs j
           WHERE j.producto_id = p.id AND j.tenant_id = v_t),
         EXISTS (SELECT 1 FROM hermes.productos_no_promocionar n WHERE n.producto_id = p.id AND n.permanente)
    FROM public.videos_ia_zonas z
    JOIN public.videos_ia_zona_productos zp ON zp.zona_id = z.id
    JOIN public.productos p ON p.id = zp.producto_id AND p.tenant_id = v_t
   WHERE z.foto_id = p_foto AND z.tenant_id = v_t
   ORDER BY z.orden, p.descripcion;
END $fn$;

SELECT public.registrar_migracion('videos_ia_modelos.sql');
