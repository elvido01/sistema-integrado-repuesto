-- ============================================================
-- LA MEDIDA DE LA GOMA ESCRITA CON ESPACIOS (Repuestos Morla, 28/12/2026)
-- ============================================================
-- Sigue a gomas_medida_en_modelo.sql. "90 90 18" no se reconocía como medida
-- (solo con / - x), así que se buscaban las cifras sueltas y salían también
-- 110/90-18 y 80/90-18. Ahora tres números seguidos separados solo por
-- espacios, de 1 a 3 cifras cada uno (el primero puede llevar decimal:
-- "2.75 17 ..."), se leen como una medida: "90 90 18" = "90/90-18".
--
-- Solo tres o más: "300 18", "aceite 20 50" o "cadena 428 120" siguen como
-- palabras. Números de 4 cifras (cajas de bola 6301 6302 6303) no se juntan.
-- Solo cambia cómo se lee lo escrito; get_productos_paginados no se toca.

-- "90 90 18" -> "90/90-18" (solo la primera vez que aparece).
CREATE OR REPLACE FUNCTION public._medida_espacios(p_texto text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT regexp_replace(public._sin_tildes(COALESCE(p_texto, '')),
           '(^|[^0-9.,/-])([0-9]{1,3}(?:[.,][0-9]{1,2})?)[[:space:]]+([0-9]{1,3})[[:space:]]+([0-9]{1,3})(?![0-9.,/-])',
           '\1\2/\3-\4');
$function$;

CREATE OR REPLACE FUNCTION public._medida_buscar(p_texto text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN m IS NOT NULL AND m <> '' THEN '(^|[^0-9])' || m || '([^0-9]|$)' END
  FROM (SELECT public._medida_patron(public._medida_texto(public._medida_espacios(p_texto))) AS m) s;
$function$;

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
                regexp_replace(public._medida_espacios(p_texto),
                               '(?<=[0-9])[[:space:]]*x[[:space:]]*(?=[0-9])', '/', 'g'),
                '[0-9]+(?:[/.,-][0-9]+)+'))[1], '[^0-9]+')) AS d
  ) s;
$function$;

SELECT public.registrar_migracion('gomas_medida_con_espacios.sql');
