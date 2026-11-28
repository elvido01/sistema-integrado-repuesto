-- 28/11/2026: el dueño pidió borrar un chat PRIVADO (familiar, en la lista
-- 'No copiar') que entró por Zernio antes de que la entrada respetara esa
-- lista. Se van sus mensajes y lo aprendido (cascada). Ya corrido.
DO $$
DECLARE v_n int;
BEGIN
  DELETE FROM public.sales_conversations
   WHERE id = '42663cba-4624-41d0-b2f8-2434e9d29bdd'
     AND tenant_id = '00000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 1 THEN RAISE EXCEPTION 'se esperaba como mucho 1 conversación, hubo %', v_n; END IF;
END $$;
SELECT public.registrar_migracion('borrar_chat_privado_zernio.sql');
