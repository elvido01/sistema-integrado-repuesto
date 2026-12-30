-- Recupera lo que guardó luna_326b_cierre_retiro_estructural.sql: devuelve cada tabla a su esquema y comprueba que están todas las filas.
-- Después, para reactivar: luna_326_canales.sql → luna_326a_cierre.sql → luna_326b_cierre_sombra.sql.
begin;
do $r$
declare x record; b bigint;
begin
  if to_regclass('luna_resguardo.actas') is null then raise exception 'no hay nada guardado'; end if;
  for x in select * from luna_resguardo.actas where restaurada_en is null order by id loop
    if to_regclass(x.origen || '.' || x.tabla) is not null then raise exception '%.% ya existe: no se pisa', x.origen, x.tabla; end if;
    execute format('alter table luna_resguardo.%I set schema %I', x.tabla, x.origen);
    execute format('select count(*) from %I.%I', x.origen, x.tabla) into b;
    if b <> x.filas then raise exception '%: se guardaron % y volvieron %', x.tabla, x.filas, b; end if;
    update luna_resguardo.actas set restaurada_en = now() where id = x.id;
  end loop;
end $r$;
commit;
