-- =====================================================================
-- Tornillo 10 cab. 8 ref. 96000-06020 y farol AX100 con el código de Almonte
-- (Repuestos Morla, 05/12/2026, autorizado por el dueño)
-- ---------------------------------------------------------------------
-- El dueño confirmó en la gaveta que I-9703 (578 u) e I-7409 (392 u) son el
-- mismo tornillo. Almonte lo factura como I-1308, y su I-7409 es el farol
-- direccional AX100, que aquí tenía el I-1308 (códigos cruzados).
--   1. fusionar_productos: I-7409 se queda y absorbe I-9703 (la existencia se
--      muda con AJUSTE; I-9703 queda inactivo con reemplazado_por).
--   2. Intercambio de códigos: tornillo → I-1308, farol → I-7409. Los viejos van
--      a codigos_anteriores; ventas y compras viejas no se tocan.
-- El espejo de Morla Vieja copia todo por sus triggers.
-- =====================================================================
DO $$
DECLARE
  v_t constant uuid := '00000000-0000-0000-0000-000000000001';
  v_u uuid; v_torn uuid; v_dup uuid; v_farol uuid; n int;
BEGIN
  SELECT user_id INTO STRICT v_u FROM public.hermes_sombra_config WHERE tenant_id = v_t AND activo;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  IF public.get_user_tenant() IS DISTINCT FROM v_t THEN RAISE EXCEPTION 'empresa equivocada'; END IF;

  SELECT id INTO STRICT v_torn  FROM public.productos WHERE tenant_id = v_t AND codigo = 'I-7409' AND activo AND referencia = '96000-06020';
  SELECT id INTO STRICT v_dup   FROM public.productos WHERE tenant_id = v_t AND codigo = 'I-9703' AND activo AND referencia = '96000-06020';
  SELECT id INTO STRICT v_farol FROM public.productos WHERE tenant_id = v_t AND codigo = 'I-1308' AND activo AND descripcion ILIKE 'FAROL DIRECCIONAL AX100%';

  -- 1) Un solo tornillo
  PERFORM public.fusionar_productos(v_torn, v_dup, NULL);

  -- 2) Códigos de Almonte (por un código de paso, para no chocar)
  UPDATE public.productos SET codigo = 'PASO-I-1308' WHERE id = v_farol;
  UPDATE public.productos
     SET codigo = 'I-1308',
         codigos_anteriores = concat_ws(', ', NULLIF(btrim(codigos_anteriores), ''), 'I-7409', 'I-9703')
   WHERE id = v_torn;
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'tornillo %', n; END IF;
  UPDATE public.productos
     SET codigo = 'I-7409',
         codigos_anteriores = concat_ws(', ', NULLIF(btrim(codigos_anteriores), ''), 'I-1308')
   WHERE id = v_farol;
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'farol %', n; END IF;

  -- La memoria de Almonte para estos códigos sobra: ahora empareja por código exacto.
  DELETE FROM public.compras_codigos_suplidor
   WHERE tenant_id = v_t AND suplidor_id = '08984d08-81f9-4659-a7a9-fb85e9c098cb'
     AND upper(codigo_suplidor) IN ('I-1308', 'I-7409', 'I-9703');
END $$;

SELECT public.registrar_migracion('tornillo_06020_codigo_almonte.sql');

SELECT json_agg(json_build_object('emp', right(p.tenant_id::text, 1), 'cod', p.codigo, 'desc', p.descripcion, 'activo', p.activo,
         'anteriores', p.codigos_anteriores,
         'existencia', (SELECT SUM(m.cantidad) FROM public.inventario_movimientos m WHERE m.producto_id = p.id)) ORDER BY p.tenant_id, p.codigo)
  FROM public.productos p
 WHERE p.tenant_id IN ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002')
   AND (p.codigo IN ('I-1308', 'I-7409', 'I-9703', 'PASO-I-1308') OR p.referencia = '96000-06020' AND p.descripcion ILIKE 'TORNILLO%');
