-- Luna 3.1 — caso práctico obligatorio (TVS Stryker 125) como pregunta PENDIENTE en «Luna me pregunta» de Repuestos Morla.
-- Solo la pregunta: la enseñanza la aprueba una persona desde el Centro. Sin precios (se leen al responder). Idempotente.
insert into luna_conocimiento.preguntas (tenant_id, tipo, pregunta, pieza, concepto, moto, candidatos, motivo, confianza, tipo_conocimiento, origen, huella)
values ('00000000-0000-0000-0000-000000000001', 'caso_practico',
  'Encontré una consulta de centro de cloche para Stryker. Encontré estos productos: 004022 CENTRO CLUTCH TVS 100/125 COMPLETO y 005972 CENTRO CLOCHE STRYKER125 TVS. ¿Cuál debería ofrecer primero, o debo preguntar al cliente si necesita la pieza sola o el conjunto completo?',
  'Centro de cloche', 'embrague', '{"texto":"Stryker","marca":"TVS","modelo":"STRYKER 125"}',
  '[{"codigo":"004022","producto_id":"534c7b98-c767-42eb-bf9d-6f751d85aaa7","descripcion":"CENTRO CLUTCH TVS 100/125 COMPLETO"},{"codigo":"005972","producto_id":"621a0490-1992-4e80-ae89-3ae4989e18e7","descripcion":"CENTRO CLOCHE STRYKER125 TVS"}]',
  'dos productos posibles (pieza sola y conjunto completo) y «Stryker» no coincide exacto con el modelo STRYKER 125', 0.5, 'familia', 'caso_practico', 'caso-practico-stryker-125')
on conflict on constraint preguntas_tenant_id_huella_key do nothing;

SELECT public.registrar_migracion('luna_31_caso_stryker.sql');
