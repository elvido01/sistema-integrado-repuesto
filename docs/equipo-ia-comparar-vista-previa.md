# Equipo IA · «Comparar»: despliegue y reversión de la vista previa

Rama: `revision/equipo-ia-selector-objetivo`. Es una vista previa de solo lectura: no
encarga arte, no escribe y no publica. Hermes sigue eligiendo como hoy.

**Nada de esto se ejecuta sin la autorización del dueño ("publica").**

## Qué se instala

| Pieza | Archivo | Efecto |
|---|---|---|
| Base | `sql/equipo_selector_por_objetivo.sql` | 4 columnas vacías de descarte en `equipo_auto_elegidas` + 3 funciones nuevas. No reemplaza ninguna función de Hermes. |
| Web | `src/components/equipo/ComparadorSelector.jsx`, `src/lib/selectorPorObjetivo.js`, montaje en `PublicacionDiaria.jsx` | Botón «Comparar» en Publicación diaria, solo para el dueño. |

`equipo_descartar_propuesta` queda instalada pero ninguna pantalla la llama todavía.

## Despliegue (en este orden)

1. Mezclar la rama en `feat/mercancias-filtros` y volver a correr `npx vitest run --maxWorkers=2`.
2. Antes de instalar, anotar los conteos (solo lectura):
   ```sql
   SELECT (SELECT count(*) FROM equipo_trabajos) AS trabajos,
          (SELECT count(*) FROM equipo_mensajes) AS mensajes,
          (SELECT count(*) FROM equipo_auto_elegidas) AS elegidas;
   ```
3. Instalar la base: `node scripts/correr-sql.mjs sql/equipo_selector_por_objetivo.sql`.
4. Publicar la web: `npm run deploy`. Confirmar que el hash `index-*.js` es el mismo en los dos dominios y luego hacer `git add -f dist/`.
5. Comprobar en pantalla, como dueño: «Comparar» abre, «Volver a comparar» recarga y «Cerrar» cierra. Con un usuario que no es el dueño debe salir «Esta vista es solo del dueño».
6. Abrir y recargar la vista varias veces, y repetir la consulta del paso 2. Los tres números deben quedar iguales, salvo lo que Hermes haya hecho por su cuenta a su hora.

## Reversión

**Solo la pantalla (lo más rápido):** revertir el commit que monta `<ComparadorSelector />`
en `PublicacionDiaria.jsx` y correr `npm run deploy`. La base puede quedarse: nadie
llama sus funciones.

**La base:** si se quita la base y la pantalla sigue publicada, el botón dice «La
comparación todavía no está instalada» sin romper nada. Guardar esto como archivo y
correrlo con `correr-sql.mjs`:

```sql
BEGIN;
DROP FUNCTION IF EXISTS public.equipo_selector_datos();
DROP FUNCTION IF EXISTS public.equipo_descartar_propuesta(uuid, text, text);
DROP FUNCTION IF EXISTS public._equipo_memoria_propuestas(uuid, timestamptz);
-- Las columnas solo se borran si nadie anotó un descarte (hoy ninguna pantalla lo hace).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.equipo_auto_elegidas WHERE descarte_tipo IS NOT NULL) THEN
    RAISE EXCEPTION 'Hay descartes anotados: no se borran las columnas';
  END IF;
END $$;
ALTER TABLE public.equipo_auto_elegidas
  DROP CONSTRAINT IF EXISTS equipo_auto_elegidas_descarte_tipo_chk,
  DROP COLUMN IF EXISTS descarte_tipo,
  DROP COLUMN IF EXISTS descarte_motivo,
  DROP COLUMN IF EXISTS descarte_at,
  DROP COLUMN IF EXISTS descarte_por;
SELECT public.registrar_migracion('equipo_selector_por_objetivo_revertir.sql');
COMMIT;
```

Ni la reversión ni la instalación tocan `_equipo_auto_del_dia`, `_equipo_candidatos_de`,
`_equipo_auto_encargar`, `equipo_decidir` ni el disparador del objetivo.
