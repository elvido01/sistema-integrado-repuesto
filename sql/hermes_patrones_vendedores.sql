create or replace function public.hermes_patrones_vendedores(p_empresa uuid)
returns table(clave text, a_favor bigint, en_contra bigint)
language sql
stable
-- El chequeo privado de administrador se ejecuta dentro de esta consulta cerrada.
security definer
set search_path = ''
as $$
with base as (
  select c.id as hilo,
         l.human_reply as h,
         case
           when l.outcome = 'editada' and nullif(btrim(l.bot_reply), '') is not null then l.bot_reply
           when l.metadata->'evaluacion'->>'quien_mejor' = 'humano' then l.metadata->'sombra'->>'texto'
         end as a
  from public.sales_ai_training_logs l
  join public.sales_conversations c
    on l.conversation_id = c.id
   and c.tenant_id = l.tenant_id
  where p_empresa = public.get_user_tenant()
    and public._es_admin_de(p_empresa)
    and l.tenant_id = p_empresa
    and c.tenant_id = p_empresa
    and l.created_at >= now() - interval '90 days'
    and l.created_at <= now()
    and char_length(l.human_reply) between 4 and 600
    and not public._ia_conversacion_excluida(c.id)
    and not public._crm_msg_automatico(l.human_reply)
),
pares as (
  select hilo, h, a
  from base
  where nullif(btrim(a), '') is not null
),
temas(clave, re) as (
  values
    ('foto',        '\m(fotos?|im[aá]gen(es)?|imagenes)\M'),
    ('modelo',      '\m(modelos?|moto|motor|cilindraje|pasola)\M'),
    ('envio',       '\m(env[ií]os?|despachos?|domicilios?|entregas?)\M'),
    ('variante',    '\m(colou?r(es)?|delanter[ao]|traser[ao]|izquierd[ao]|derech[ao]|variantes?)\M'),
    ('cierre',      '\m(para cu[aá]ndo|te interesa|la necesitas|lo necesitas|quieres|prefieres|le interesa)\M'),
    ('alternativa', '\m(alternativas?|similar(es)?|opciones|econ[oó]mic[ao]|otra opci[oó]n)\M'),
    ('medida',      '\m(medidas?|tama[nñ]os?|cent[ií]metros|pulgadas|di[aá]metro|cm)\M')
),
x as (
  select p.hilo, t.clave,
         p.h ~* t.re as en_humano,
         p.a ~* t.re as en_anterior
  from pares p
  cross join temas t
), votos as (
  select hilo,clave,bool_or(en_humano and not en_anterior) en_humano,bool_or(en_anterior and not en_humano) en_anterior
  from x group by hilo,clave
)
select t.clave,
       count(distinct x.hilo) filter (where x.en_humano and not x.en_anterior) as a_favor,
       count(distinct x.hilo) filter (where x.en_anterior and not x.en_humano) as en_contra
from temas t
left join votos x on x.clave = t.clave
where p_empresa = public.get_user_tenant() and public._es_admin_de(p_empresa)
group by t.clave
order by t.clave;
$$;

revoke all on function public.hermes_patrones_vendedores(uuid) from public, anon;
grant execute on function public.hermes_patrones_vendedores(uuid) to authenticated;
