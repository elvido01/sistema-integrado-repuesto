-- NIVEL 1 — EMERGENCIA INDIVIDUAL: TikTok de Repuestos Morla y nada más.
-- Con sesión de administrador, lo normal es el nivel 2: select public.luna_prod_canal_revertir('tiktok', 'motivo'); Apaga el motor nuevo y la sombra; el motor anterior sigue contestando.
-- No borra nada, no toca WhatsApp y se puede repetir. Lo mismo desde la app, con sesión de administrador:
--   select public.luna_prod_canal_cambiar('tiktok', 'anterior', 0, true, 'motivo');
-- Un mensaje que el motor nuevo ya esté preparando se revisa otra vez justo antes de enviar: no sale y queda para una persona.
-- Para volver a encenderlo: select public.luna_prod_canal_cambiar('tiktok', '<modo>', <porcentaje>, false, 'motivo');
begin;
with antes as (select * from luna_prod.canales where tenant_id = '00000000-0000-0000-0000-000000000001' and canal = 'tiktok' and not emergencia for update),
  c as (update luna_prod.canales k set emergencia = true, actualizado_en = now(), motivo = 'emergencia: apagado por SQL' from antes a where k.tenant_id = a.tenant_id and k.canal = a.canal returning k.*)
insert into luna_prod.canales_historial (tenant_id, canal, antes, despues, motivo) select a.tenant_id, a.canal, to_jsonb(a), to_jsonb(c), c.motivo from antes a join c on c.canal = a.canal;
commit;
