-- =====================================================================
-- REVIERTE el intercambio de códigos de tornillo_06020_codigo_almonte.sql
-- (05/12/2026). Fue un error: el "cruce" salió de OC-0357, donde la lectura
-- de la foto corrió los códigos una fila. Las facturas dicen:
--   OC-0315 (15/07): I-7409 = TORNILLO 10 CAB 8 NIQ. (96000-06020) a 308
--   OC-0400 (19/11): I-1308 = FAROL DIR. AX100 (35603-23450) a 153
-- Nuestro catálogo ya tenía el código de Almonte. Se devuelven: tornillo
-- I-7409 (con I-9703 en anteriores, la fusión se queda), farol I-1308.
-- =====================================================================
DO $$
DECLARE
  v_t constant uuid := '00000000-0000-0000-0000-000000000001';
  v_torn  constant uuid := '93946c74-de84-4611-afd6-84156cd88a43';
  v_farol constant uuid := 'c249fc6f-4ffe-4246-a964-9d30968b7042';
  n int;
BEGIN
  UPDATE public.productos SET codigo = 'PASO-I-7409' WHERE id = v_farol AND tenant_id = v_t AND codigo = 'I-7409';
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'farol paso %', n; END IF;
  UPDATE public.productos SET codigo = 'I-7409', codigos_anteriores = 'I-9703'
   WHERE id = v_torn AND tenant_id = v_t AND codigo = 'I-1308';
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'tornillo %', n; END IF;
  UPDATE public.productos SET codigo = 'I-1308', codigos_anteriores = NULL
   WHERE id = v_farol AND tenant_id = v_t AND codigo = 'PASO-I-7409';
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'farol %', n; END IF;
END $$;

SELECT public.registrar_migracion('tornillo_06020_revierte_codigos.sql');

SELECT json_agg(json_build_object('emp', right(p.tenant_id::text, 1), 'cod', p.codigo, 'desc', p.descripcion, 'anteriores', p.codigos_anteriores,
         'existencia', (SELECT SUM(m.cantidad) FROM public.inventario_movimientos m WHERE m.producto_id = p.id)) ORDER BY p.tenant_id, p.codigo)
  FROM public.productos p
 WHERE p.tenant_id IN ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002')
   AND p.codigo IN ('I-1308', 'I-7409', 'PASO-I-7409', 'PASO-I-1308') AND p.activo;
