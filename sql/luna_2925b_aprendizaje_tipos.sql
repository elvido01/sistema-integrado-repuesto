-- Luna 2.9.2.5-B / 3.1 — el motor guarda un tipo nuevo de oportunidad: «varios_candidatos» (dos o más productos
-- posibles para la misma pieza: Luna le pregunta al administrador cuál ofrecer primero). Sin esto, luna_prod_guardar
-- fallaría al insertar ese tipo. Idempotente. Revertir: volver a la lista anterior (sin filas de ese tipo).
alter table luna_prod.aprendizaje drop constraint if exists aprendizaje_tipo_check;
alter table luna_prod.aprendizaje add constraint aprendizaje_tipo_check check (tipo in ('modelo_desconocido', 'pieza_no_identificada', 'sinonimo_desconocido',
  'foto_no_reconocida', 'compatibilidad_pendiente', 'producto_no_encontrado', 'correccion_vendedor', 'derivacion_evitable', 'conocimiento_vendedor', 'varios_candidatos'));

SELECT public.registrar_migracion('luna_2925b_aprendizaje_tipos.sql');
