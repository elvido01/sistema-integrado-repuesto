-- (24/12/2026) Luna 3.1.2 §20 — sección «Conocimiento comercial» en la auditoría diaria de Morla.
-- NO cambia el destinatario (vault luna_morla_destino), ni la hora (cron luna-morla-auditoria-diaria), ni encolar():
-- solo agrega una función de lectura y la pega al final de resumen_2925_html (que ya va dentro del correo).
-- No se envía ningún correo de prueba: la sección sale en el informe de mañana a las 8:00 a. m.
-- Reversión: sql/luna_312_auditoria_revertir.sql
begin;
create or replace function luna_privada.resumen_312_html(dia date) returns text
 language plpgsql stable set search_path to '' as $function$
declare e constant uuid := '00000000-0000-0000-0000-000000000001'; c record; r record; v_top text;
begin
  if to_regclass('luna_conocimiento.conocimientos') is null then return null; end if;
  select * into c from luna_prod.config where tenant_id = e;
  select count(*) filter (where uso = 'aplicado') aplicados, count(*) filter (where uso = 'sombra') sombra,
         count(distinct decision_id) filter (where uso = 'aplicado') consultas, count(distinct conocimiento_id) distintos,
         count(*) filter (where uso = 'aplicado' and accion in ('cotizar', 'cotizar_parcial')) efectivos
    into r from luna_conocimiento.utilizaciones where tenant_id = e and (creado_en at time zone 'America/Santo_Domingo')::date = dia;
  select string_agg(n || '× ' || coalesce(k.datos->>'expresion', k.datos->>'concepto', k.datos->>'modelo', k.tipo), ' · ') into v_top from (
    select conocimiento_id, count(*) n from luna_conocimiento.utilizaciones where tenant_id = e and uso = 'aplicado' and (creado_en at time zone 'America/Santo_Domingo')::date = dia
    group by 1 order by 2 desc limit 5) u join luna_conocimiento.conocimientos k on k.id = u.conocimiento_id;
  return format('<h3>Conocimiento comercial (3.1.2)</h3>
    <p>Modo: %s · piloto %s %% · conocimientos reales aprobados: %s · vigentes: %s.</p>
    <p>Hoy: %s usos en %s consultas (%s conocimientos distintos) · %s terminaron en cotización · %s anotados en sombra (no aplicados).%s</p>
    <p>Preguntas para el dueño pendientes: %s · conflictos abiertos: %s · respuestas corregidas con conocimiento: %s · revisión vencida: %s.</p>
    <p>Un uso no es una venta: la venta solo se atribuye con evidencia en la conversación.</p>',
    coalesce(c.conocimiento_modo, 'desactivado'), coalesce(c.porcentaje, 0), luna_conocimiento._reales_aprobados(e),
    (select jsonb_array_length(v->'conocimientos') + jsonb_array_length(v->'compatibilidades') from (select luna_conocimiento._vigente(e) v) z),
    r.aplicados, r.consultas, r.distintos, r.efectivos, r.sombra, case when v_top is null then '' else ' Más usados: ' || v_top || '.' end,
    (select count(*) from luna_conocimiento.preguntas where tenant_id = e and estado in ('pendiente', 'en_revision', 'mas_informacion')),
    (select count(*) from luna_conocimiento.conflictos where tenant_id = e and estado = 'abierto'),
    (select count(distinct r2.id) from luna_conocimiento.utilizaciones z join luna_prod.retro r2 on r2.decision_id = z.decision_id and r2.tenant_id = e
       where z.tenant_id = e and z.uso = 'aplicado' and (r2.creado_en at time zone 'America/Santo_Domingo')::date = dia),
    (select count(*) from luna_conocimiento.conocimientos where tenant_id = e and estado = 'aprobada' and revisar_en < now()));
end $function$;
revoke all on function luna_privada.resumen_312_html(date) from public;
do $$
declare d text;
begin
  d := pg_get_functiondef('luna_privada.resumen_2925_html(date)'::regprocedure);
  if d not like '%resumen_312_html%' then
    if position('(select count(*) from luna_prod.contacto_modo where tenant_id = e and modo = ''observacion''));' in d) = 0 then raise exception 'resumen_2925_html no tiene el texto esperado'; end if;
    d := replace(d, '(select count(*) from luna_prod.contacto_modo where tenant_id = e and modo = ''observacion''));',
                    '(select count(*) from luna_prod.contacto_modo where tenant_id = e and modo = ''observacion'')) || coalesce(luna_privada.resumen_312_html(dia), '''');');
    execute d;
  end if;
end $$;
commit;
SELECT public.registrar_migracion('luna_312_auditoria.sql');
