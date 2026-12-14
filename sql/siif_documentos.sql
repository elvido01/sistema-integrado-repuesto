-- 14/12/2026 Documentos del SiiF (facturas, compras, entradas, salidas,
-- devoluciones) para REIMPRIMIR desde Transacciones de Inventario.
--
-- Tabla de SOLO CONSULTA, aparte de facturas/compras a propósito: un
-- documento viejo dentro de facturas se sumaría a ventas, cierres de caja,
-- CxC y al 607. Aquí no lo lee ningún reporte.
-- La carga es scripts/migracion-siif/fase-caminero-documentos.mjs (desde el
-- respaldo del SiiF; idempotente por tenant + referencia_doc). La llave es la
-- misma referencia que el kardex (inventario_movimientos.referencia_doc).
--
-- Sin políticas RLS: el navegador no la lee directo. Se consulta con
-- documento_siif(), que solo deja ver la empresa del usuario o la empresa
-- con la que comparte inventario (config_empresa.inventario_compartido_con).

CREATE TABLE IF NOT EXISTS public.siif_documentos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES public.tenants(id),
  referencia_doc   text NOT NULL,
  tipo             text NOT NULL,
  numero           integer,
  fecha            date,
  cliente_codigo   text,
  cliente_nombre   text,
  cliente_rnc      text,
  suplidor_codigo  text,
  suplidor_nombre  text,
  suplidor_rnc     text,
  ncf              text,
  factura_suplidor text,
  condicion        text,
  exento           numeric,
  gravado          numeric,
  itbis            numeric,
  descuento        numeric,
  total            numeric,
  usuario          text,
  hora             text,
  caja             text,
  descripcion      text,
  estatus          text,
  lineas           jsonb NOT NULL DEFAULT '[]'::jsonb,
  respaldo         date,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT siif_documentos_tenant_ref_key UNIQUE (tenant_id, referencia_doc)
);

ALTER TABLE public.siif_documentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.siif_documentos FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.documento_siif(p_referencia text, p_hermana boolean DEFAULT false)
RETURNS SETOF public.siif_documentos
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH yo AS (
    SELECT public.get_user_tenant() AS t
  ), destino AS (
    SELECT CASE WHEN p_hermana
                THEN (SELECT ce.inventario_compartido_con FROM public.config_empresa ce, yo WHERE ce.tenant_id = yo.t)
                ELSE (SELECT t FROM yo) END AS t
  )
  SELECT s.*
    FROM public.siif_documentos s
    JOIN destino d ON s.tenant_id = d.t
   WHERE COALESCE(btrim(p_referencia), '') <> ''
     AND s.referencia_doc = btrim(p_referencia)
   ORDER BY s.id
   LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.documento_siif(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.documento_siif(text, boolean) TO authenticated;

SELECT public.registrar_migracion('siif_documentos.sql');
