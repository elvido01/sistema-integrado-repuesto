-- 16/12/2026 — ARREGLO URGENTE.
-- Luna 2.7.7 creó índices de expresión con luna_privada.tel_rd() sobre
-- sales_conversations, clientes, crm_whatsapp_contacts y solicitudes_clientes,
-- pero tel_rd solo era ejecutable por postgres (luna_seguimiento_27.sql revoca
-- todas las funciones del esquema). Postgres exige EXECUTE sobre la función del
-- índice a quien inserta o actualiza la fila: desde el 15/12 23:42 UTC fallaban
-- con «permission denied for function tel_rd» los mensajes que entran por
-- zernio-webhook / meta-messages-webhook y las altas/ediciones de esas tablas.
-- tel_rd es pura (solo normaliza un teléfono): darle EXECUTE no expone datos.
grant execute on function luna_privada.tel_rd(text) to anon, authenticated, service_role;

SELECT public.registrar_migracion('luna_tel_rd_permiso.sql');
