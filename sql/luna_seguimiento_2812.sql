-- ════════════════════════════════════════════════════════════════════════
-- Etapas 2.8.1 y 2.8.2 — Luna.
--   2.8.1-A  Consentimiento: negaciones, revocación, canal, negativa, tiempo.
--   2.8.1-B  Biblioteca CERRADA de plantillas (el texto final debe ser una
--            plantilla aprobada con variables validadas).
--   2.8.1-C  Detección de cotizaciones por clases, con contexto.
--   2.8.2    Vincular en caja la venta con la cotización de WhatsApp, DESPUÉS
--            de guardar la factura y sin tocarla. Detrás de la bandera
--            config_empresa.feat_luna_vinculacion_caja (apagada).
--
-- Se instala ENCIMA de la 2.7.7 (luna_seguimiento_277.sql), que no se
-- modifica. Reemplaza funciones con la MISMA firma (no deja dobles).
-- Sigue en SIMULACIÓN: nada aquí llama a un proveedor ni cambia
-- config_27.modo / envio_real_autorizado / consentimiento_auto / horas_espera.
--
-- Idempotente. Reversión: sql/luna_seguimiento_2812_revertir.sql y luego
-- volver a correr sql/luna_seguimiento_277.sql.
-- ════════════════════════════════════════════════════════════════════════
begin;

-- ── 1. Esquema ────────────────────────────────────────────────────────────
alter table public.config_empresa
  add column if not exists feat_luna_vinculacion_caja boolean not null default false;

alter table luna_privada.config_27
  add column if not exists solo_plantillas_sistema boolean not null default true,
  add column if not exists revocacion_desde timestamptz default (now() - interval '7 days');

alter table luna_privada.oportunidades_27
  add column if not exists clase_cotizacion text,
  add column if not exists revision_humana text;

alter table luna_privada.consentimientos_27
  add column if not exists canal text not null default 'whatsapp',
  add column if not exists proposito text not null default 'seguimiento_cotizacion';
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_canal;
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_canal
  check (canal in ('whatsapp', 'llamada'));
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_proposito;
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_proposito
  check (proposito in ('seguimiento_cotizacion', 'promociones'));

-- Vínculos de venta: + 'pendiente' (sin productos cotizados conocidos) y
-- 'equivalente' (pieza equivalente revisada por una persona).
alter table luna_privada.vinculos_venta_27 drop constraint if exists vinculos_venta_27_clase_check;
alter table luna_privada.vinculos_venta_27 add constraint vinculos_venta_27_clase_check
  check (clase in ('confirmada', 'parcial', 'distinta', 'pendiente', 'equivalente'));

-- Biblioteca de plantillas. Solo las del SISTEMA aprobadas se usan en
-- automático durante el piloto; las de la empresa quedan pendientes.
create table if not exists luna_privada.plantillas_28 (
  id text not null,
  version int not null,
  texto text not null,
  variables text[] not null default '{}',
  estado text not null check (estado in ('aprobada', 'pendiente', 'retirada')),
  origen text not null check (origen in ('sistema', 'empresa')),
  empresa uuid,
  aprobado_por text,
  aprobado_en timestamptz,
  creado timestamptz not null default now(),
  creado_por uuid,
  nota text,
  primary key (id, version),
  check (variables <@ array['pieza']::text[]),
  check (origen = 'empresa' or empresa is null),
  check (estado <> 'aprobada' or (aprobado_por is not null and aprobado_en is not null))
);
insert into luna_privada.plantillas_28 (id, version, texto, variables, estado, origen, aprobado_por, aprobado_en, nota) values
 ('P1', 1, '¡Saludos! 😊 ¿Pudo resolver con la pieza que le cotizamos? Si todavía la necesita, estamos a la orden para ayudarle.',
  '{}', 'aprobada', 'sistema', 'Propietario (especificación 2.8.1)', '2026-12-15T00:00:00Z', 'General segura (respaldo ante cualquier duda)'),
 ('P2', 1, '¡Saludos! ¿Pudo resolver con {pieza}? Si todavía la necesita, con gusto le ayudamos.',
  '{pieza}', 'aprobada', 'sistema', 'Propietario (especificación 2.8.1)', '2026-12-15T00:00:00Z', 'Con la pieza cotizada'),
 ('P3', 1, '¡Hola! Queríamos saber si pudo resolver con su consulta. Estamos a su disposición para ayudarle.',
  '{}', 'aprobada', 'sistema', 'Propietario (especificación 2.8.1)', '2026-12-15T00:00:00Z', 'General alternativa'),
 ('P4', 1, '¡Saludos! ¿Necesita alguna información adicional sobre {pieza}? Con gusto le ayudamos.',
  '{pieza}', 'aprobada', 'sistema', 'Propietario (especificación 2.8.1)', '2026-12-15T00:00:00Z', 'Información sobre la pieza')
on conflict (id, version) do nothing;

-- Evidencia de revocaciones/negativas detectadas en el chat (una por mensaje).
create table if not exists luna_privada.revocaciones_28 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  telefono text,
  chat uuid not null,
  msg uuid not null,
  clase text not null,
  momento timestamptz not null,
  registrado timestamptz not null,
  consentimientos int not null default 0,
  aprobaciones int not null default 0,
  reservas int not null default 0,
  oportunidades int not null default 0,
  unique (empresa, msg)
);

-- Solicitudes de autorización: simuladas (lo que Luna preguntaría) y
-- observadas (un vendedor o Luna ya preguntó en el chat), con la respuesta.
create table if not exists luna_privada.solicitudes_consentimiento_28 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  oportunidad uuid not null,
  chat uuid not null,
  modo text not null check (modo in ('simulacion', 'observada')),
  texto text,
  msg_solicitud uuid,
  msg_respuesta uuid,
  clase_respuesta text,
  creado timestamptz not null,
  respondido_en timestamptz
);
create unique index if not exists luna28_sol_sim on luna_privada.solicitudes_consentimiento_28 (oportunidad)
  where modo = 'simulacion';
create unique index if not exists luna28_sol_obs on luna_privada.solicitudes_consentimiento_28 (oportunidad, msg_solicitud)
  where modo = 'observada';

-- Caja: selección → vínculo. La selección se guarda ANTES de facturar; el
-- vínculo se hace DESPUÉS, con la factura ya guardada. Nunca toca la factura.
create table if not exists luna_privada.vinculos_caja_28 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  oportunidad uuid not null,
  usuario uuid not null,
  caja text,
  metodo text not null check (metodo in ('telefono', 'ultimos_digitos', 'codigo', 'solicitud', 'cliente', 'lista')),
  estado text not null default 'seleccionada'
    check (estado in ('seleccionada', 'vinculada', 'fallo', 'cancelada', 'expirada', 'anulada')),
  clase text check (clase in ('completa', 'parcial', 'diferente', 'equivalente_revisada', 'pendiente_confirmacion',
                              'ambigua', 'incorrecta')),
  factura_id uuid,
  productos_cotizados uuid[],
  productos_comprados uuid[],
  productos_pendientes uuid[],
  monto_relacionado numeric,
  motivo text,
  error text,
  intentos int not null default 0,
  creado timestamptz not null,
  vence timestamptz not null,
  vinculado_en timestamptz,
  anulado_por uuid,
  anulado_en timestamptz,
  anulado_motivo text
);
create unique index if not exists luna28_caja_viva on luna_privada.vinculos_caja_28 (oportunidad)
  where estado in ('seleccionada', 'fallo');
create index if not exists luna28_caja_emp on luna_privada.vinculos_caja_28 (empresa, creado);
create index if not exists luna28_caja_fac on luna_privada.vinculos_caja_28 (factura_id) where factura_id is not null;

revoke all on all tables in schema luna_privada from public, anon, authenticated;

-- La bandera de caja solo se cambia por SQL (propietario), nunca desde la app:
-- un vendedor o un administrador no la encienden por su cuenta.
create or replace function luna_privada.bandera_caja_protegida_28() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon')
     and (tg_op = 'INSERT' and new.feat_luna_vinculacion_caja
          or tg_op = 'UPDATE' and new.feat_luna_vinculacion_caja is distinct from old.feat_luna_vinculacion_caja) then
    raise exception 'La vinculación de WhatsApp en caja solo la activa el propietario por la base' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists luna28_bandera_caja on public.config_empresa;
create trigger luna28_bandera_caja before insert or update on public.config_empresa
  for each row execute function luna_privada.bandera_caja_protegida_28();

-- ── 2. Normalización (abreviaturas y formas del canal) ───────────────────
create or replace function luna_privada.normalizar_277(t text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(case w
      when 'q' then 'que' when 'k' then 'que' when 'ke' then 'que'
      when 'xq' then 'porque' when 'pq' then 'porque' when 'porq' then 'porque'
      when 'pa' then 'para'
      when 'tmb' then 'tambien' when 'tb' then 'tambien' when 'tambn' then 'tambien'
      when 'mna' then 'manana' when 'mnn' then 'manana' when 'mana' then 'manana'
      when 'maniana' then 'manana' when 'manan' then 'manana'
      when 'aki' then 'aqui' when 'aqi' then 'aqui'
      when 'ta' then 'esta'
      when 'llevamo' then 'llevamos' when 'mandamo' then 'mandamos' when 'tenemo' then 'tenemos'
      when 'enviamo' then 'enviamos'
      -- 2.8.1: el canal y abreviaturas de cortesía
      when 'wasap' then 'whatsapp' when 'wassap' then 'whatsapp' when 'guasap' then 'whatsapp'
      when 'whatsap' then 'whatsapp' when 'watsap' then 'whatsapp' when 'wsp' then 'whatsapp'
      when 'wpp' then 'whatsapp' when 'whats' then 'whatsapp' when 'wa' then 'whatsapp' when 'ws' then 'whatsapp'
      when 'wasa' then 'whatsapp' when 'whatapp' then 'whatsapp'
      when 'porfa' then 'por favor' when 'xfa' then 'por favor' when 'pf' then 'por favor' when 'xfavor' then 'por favor'
      when 'nn' then 'no' when 'nop' then 'no' when 'nel' then 'no'
      when 'msj' then 'mensaje' when 'msjs' then 'mensajes' when 'mensage' then 'mensaje' when 'mensages' then 'mensajes'
      when 'tel' then 'telefono'
      else w end, ' ' order by i), '')
    from regexp_split_to_table(btrim(regexp_replace(
           translate(lower(coalesce(t, '')), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc'),
           '[^a-z0-9@./:$%-]+', ' ', 'g')), ' ') with ordinality x(w, i)
   where w <> '' $$;

-- ── 3. Consentimiento (2.8.1-A) ──────────────────────────────────────────
-- Clases, en orden de prioridad (gana la primera que aplica):
--   no_contacto      exclusión permanente («no me escriban más»)
--   revocacion       retira un permiso dado («retiro el permiso»)
--   canal_prohibido  WhatsApp no («llámame, por WhatsApp no»)
--   negativo         negativa («no gracias», «yo le aviso»)
--   temporal         permiso con restricción de tiempo («pero hoy no»)
--   ambiguo / afirmativo («sí» suelo: NUNCA es consentimiento por sí solo)
--   explicito        permiso claro para ESCRIBIR (WhatsApp)
--   explicito_llamada permiso solo para LLAMAR (no vale para WhatsApp)
-- Raíces con faltas comunes: escri[bv], (ll|y)am, contact/contat, mensa[jg].
create or replace function luna_privada.clasificar_consentimiento_277(t text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  x text := luna_privada.normalizar_277(t);
  esc constant text := '(escri[bv]\w*|contact\w*|contat\w*|mand\w*|envi\w*|avis\w*|molest\w*|textea\w*)';
  llam constant text := '((ll|y)am\w*)';
  esc_llam constant text := '(escri[bv]\w*|contact\w*|contat\w*|mand\w*|envi\w*|avis\w*|molest\w*|textea\w*|(ll|y)am\w*)';
  tiempo constant text := '\m(hoy no|ahora no|ahorita no|todavia no|aun no|despues de las?|antes de las?|a partir de|manana|pasado manana|la semana (que viene|proxima|entrante)|el (lunes|martes|miercoles|jueves|viernes|sabado|domingo)|en (unos|un par de|dos|tres) dias|mas tarde|mas adelante|luego|otro dia|el mes (que viene|proximo)|en la (tarde|noche|manana)|a las \w+)\M';
begin
  if x = '' then return 'ambiguo'; end if;
  -- Filtro barato: sin ninguna raíz relevante no hay permiso ni negativa.
  if not (x like any (array['%escri%', '%conta%', '%llam%', '%yam%', '%mand%', '%envi%', '%mensa%', '%avis%',
                            '%molest%', '%tranquil%', '%paz%', '%numero%', '%stop%', '%baja%', '%alto%', '%gracias%',
                            '%falta%', '%necesa%', '%prefier%', '%mejor%', '%ahora%', '%necesit%', '%pregunt%',
                            '%saber%', '%whatsapp%', '%solo%', '%deseo%', '%quier%', '%interes%', '%permiso%',
                            '%autoriz%', '%olvid%', '%compr%', '%resolv%', '%consegu%', '%promo%', '%textea%',
                            '%si%', '%claro%', '%dale%', '%ok%', '%bien%', '%perfecto%', '%acuerdo%', '%bueno%', '%nunca%',
                            '%idea%', '%opinion%', '%cancel%', '%retir%', '%revoc%', '%anul%', '%jamas%', '%lista%', '%borr%', '%despues%', '%luego%',
                            '%digo%', '%confirm%', '%tarde%'])) then
    return 'ambiguo';
  end if;

  -- 1. Exclusión permanente. Si en el mismo mensaje PERMITE llamar y prohíbe
  -- escribir («puedes llamar pero no escribir»), es prohibición del canal (3).
  if not (x ~ ('\m' || llam || '\M') and x !~ ('\m(no|ni) (me )?' || llam)
          and x ~ ('\mno (me )?(' || esc || '|mensaje\w*|whatsapp)\M')) and (x ~ ('\m(no|nunca|ni|jamas) (mas )?(me |nos )?(vuelv\w* a |sig\w* )?(me )?' || esc || '\M')
     and x !~ '\mno me molesta(n)? (que|si|en)\M'
     or x ~ ('\mno (me |nos )?(puede\w*|podes|pueden) ' || esc || '\M')
     or x ~ ('\mno (quiero|deseo|quisiera|necesito) (que )?(me |nos )?(vuelv\w* a |sig\w* |sigan |sigas )?(me )?' || esc || '\M')
     or x ~ '\mno (quiero|deseo|quisiera) (recibir |que me (llegue|lleguen) )?(mas |ningun |ningunos? |otros? )?(mensaje\w*|whatsapp|notificaci\w*|chat)\M'
     or x ~ ('\mprefiero (no (recibir|que me|ser)|que no me)\M')
     or x ~ '\m(dar(me)?|den(me)?|dame|darnos) de baja\M'
     or x ~ '\m(borr|saqu|elimin|quit)\w* (mi|el|este) numero\M'
     or x ~ '\mdej\w* ?(me|nos)? (tranquil\w*|en paz)\M'
     or x ~ '\mno (me |nos )?molest(e|es|en|ar)\M'
     or x ~ ('\m(deja|dejen|deje|dejar|dejes|para|paren|pare|parar) de (' || esc || ')')
     or x ~ '\m(borr|saqu|elimin|quit)\w* (de|del) (la|su|esa|sus) (lista|listas|base|grupo)\M'
     or x ~ '^\s*(stop|baja|alto|parar|detener|cancelar)\s*$') then
    return 'no_contacto';
  end if;
  -- 2. Revocación de un permiso anterior.
  if x ~ '\m(retiro|retirar|cancel\w*|anul\w*|quit\w*|revoc\w*) (el |mi |ese |la )?(permiso|autorizacion|consentimiento)\M'
     or x ~ '\molvid\w* lo (que|de que) (te|le|les) dije\M'
     or x ~ '\m(cambie|cambiamos) de (idea|opinion)\M'
     or x ~ ('\mya no (me |nos )?' || esc || '\M') then
    return 'revocacion';
  end if;
  -- 3. Prohibición del canal (WhatsApp / escribir).
  if x ~ '\m(por |al |el |en )?whatsapp no\M'
     or x ~ ('\mno (por|al|en|me ' || esc || ' por) whatsapp\M')
     or x ~ '\msolo (por |con una |una |me )?(llamada|llamadas|llamar|llamame|llameme|telefono|llamando)\M'
     or x ~ ('\m' || llam || ' (pero|mas) no (me )?(' || esc || '|mensaje\w*|whatsapp|textea\w*)\M')
     or x ~ '\m(por aqui|por este (medio|chat|numero)|por escrito) no\M'
     or x ~ '\mmejor (llamame|llameme|llamenme|me llamas|me llaman|me llama)\M'
     or x ~ ('\mno (me )?(' || esc || '|mensaje\w*|whatsapp)\M.*\m(llam\w*|yam\w*)\M') and x !~ ('\m(no|ni) (me )?' || llam) then
    return 'canal_prohibido';
  end if;
  -- 4. Negativa.
  if x ~ '\m(no gracias|no hace falta|no es necesario|prefiero que no|mejor no|no por ahora|no necesito|ya no necesito|no me interesa|no estoy interesad\w*|no quiero promocion\w*|no deseo promocion\w*|ya (lo |la )?(resolvi|consegui|compre)|mejor yo (te|le|les) (escribo|aviso|llamo|contacto)|yo (te|le|les) (aviso|escribo|llamo|contacto|dejo saber)|yo (me )?comunico|no (me )?(llam\w*|yam\w*)|(le|te|les) (aviso|confirmo|dejo saber|escribo|llamo)|(despues|luego|mas tarde) (le|te) (digo|aviso|escribo))\M' then
    return 'negativo';
  end if;
  -- 5. Permiso con restricción de tiempo.
  if x ~ tiempo and (x ~ ('\m(escri[bv]|avis|contact|contat|llam|yam|textea|pregunt)\w*(me|nos)\M')
                     or x ~ ('\m(me|nos) (puede\w* |pueden |podes |podrias |podria )?' || esc_llam || '\M'))
     or x ~ '^\s*(hoy|ahora|ahorita|ahora mismo) no\M' then
    return 'temporal';
  end if;
  -- 6/7. Permiso explícito: para ESCRIBIR (WhatsApp) o solo para llamar.
  if x ~ '\m(escri[bv]eme|escri[bv]ame|escri[bv]anme|escri[bv]irme|me escri[bv]e|me escri[bv]es|me escri[bv]en|avisame|aviseme|avisenme|avisarme|me avisa|me avisas|me avisan|contactame|contacteme|contactenme|contactarme|me contacta|me contactas|me contactan|preguntame|pregunteme|me pregunta|me preguntas|textea\w*|me (puede|puedes|pueden|podes) (escri[bv]ir|avisar|contactar|preguntar)|me (dejas|deja) saber|por whatsapp (si|esta bien|mejor))\M'
     or x ~ '\m(no me molesta|no hay problema|no tengo problema|no tengo inconveniente|no hay lio|no hay pena) (que|en que|si|de que) (me )?(escri[bv]\w*|avis\w*|contact\w*|mand\w*|pregunt\w*)\M' then
    return 'explicito';
  end if;
  if x ~ ('\m(llamame|llameme|llamenme|llamarme|me llama|me llamas|me llaman|me (puede|puedes|pueden) llamar|yamame)\M') then
    return 'explicito_llamada';
  end if;
  if x ~ '^\s*(si|sii|siii|claro|dale|ok|okey|okay|oki|esta bien|perfecto|de acuerdo|va|bueno|bien|si claro|claro que si|si por favor|si gracias|por supuesto)( por favor| gracias| claro)?\s*$' then
    return 'afirmativo';
  end if;
  return 'ambiguo';
end $$;

-- Detalle para la evidencia y el panel: clase + qué canal autoriza o prohíbe.
create or replace function luna_privada.consentimiento_detalle_281(t text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('clase', c,
    'autoriza_whatsapp', c = 'explicito',
    'autoriza_llamada', c in ('explicito_llamada', 'canal_prohibido'),
    'bloquea', c in ('no_contacto', 'revocacion', 'canal_prohibido', 'negativo'),
    'revisar', c in ('temporal', 'afirmativo', 'ambiguo', 'explicito_llamada'))
  from (select luna_privada.clasificar_consentimiento_277(t) c) z $$;

-- Permiso detectado en la conversación: SOLO una sugerencia (consentimiento_auto
-- sigue apagado). «Sí» suelto en respuesta a la solicitud = afirmativo
-- (sugerencia para una persona), nunca se registra solo.
create or replace function luna_privada.consentimiento_conversacion_277(p_empresa uuid, p_chat uuid, p_desde timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('solicitud', s.id, 'respuesta', r.id,
           'clase', luna_privada.clasificar_consentimiento_277(r.message_text), 'momento', r.created_at)
    from public.sales_messages s
    join lateral (select u.id, u.message_text, u.created_at from public.sales_messages u
                   where u.tenant_id = p_empresa and u.conversation_id = p_chat and u.sender_type = 'user'
                     and u.created_at > s.created_at and u.created_at < s.created_at + interval '24 hours'
                   order by u.created_at, u.id limit 1) r on true
   where s.tenant_id = p_empresa and s.conversation_id = p_chat and s.sender_type = 'agent'
     and s.status in ('sent', 'delivered', 'read') and s.created_at >= p_desde - interval '7 days'
     and luna_privada.es_solicitud_consentimiento_277(s.message_text)
   order by s.created_at desc, s.id desc
   limit 1 $$;

-- Consentimiento vigente: canal WhatsApp, propósito «seguimiento de
-- cotización», y SIN una negativa/revocación del cliente posterior a su
-- registro (una autorización anterior nunca vence a una negativa posterior).
create or replace function luna_privada.consentimiento_vigente_277(p_empresa uuid, p_tel text, p_opp uuid, p_pieza text)
returns uuid language sql stable set search_path = '' as $$
  select k.id from luna_privada.consentimientos_27 k
   where p_tel is not null and k.empresa = p_empresa and k.telefono = p_tel and k.revocado_en is null
     and k.canal = 'whatsapp' and k.proposito = 'seguimiento_cotizacion'
     and (k.vigente_hasta is null or k.vigente_hasta > luna_privada.ahora())
     and (k.alcance = 'general'
          or (k.alcance = 'cotizacion' and k.oportunidad = p_opp)
          or (k.alcance = 'pieza' and p_pieza is not null
              and luna_privada.normalizar_277(k.pieza) = luna_privada.normalizar_277(p_pieza)))
     and not exists (
       select 1 from public.sales_conversations h
         join public.sales_messages m on m.conversation_id = h.id and m.tenant_id = h.tenant_id
        where h.tenant_id = p_empresa and luna_privada.tel_rd(h.customer_phone) = p_tel
          and m.sender_type = 'user' and coalesce(m.enviado_en, m.created_at) > k.registrado
          and coalesce(m.enviado_en, m.created_at) <= luna_privada.ahora()
          and luna_privada.clasificar_consentimiento_277(m.message_text)
              in ('no_contacto', 'revocacion', 'canal_prohibido', 'negativo'))
   order by k.registrado desc, k.id
   limit 1 $$;

-- Revocación/negativa detectada en el chat → efectos inmediatos, con evidencia:
-- consentimientos revocados, aprobaciones invalidadas, reservas no
-- transmitidas canceladas, oportunidades abiertas cerradas. Idempotente
-- (una fila por mensaje). Lo transmitido NO se toca (ya salió: se concilia).
create or replace function luna_privada.aplicar_revocacion_281(
  p_empresa uuid, p_chat uuid, p_msg uuid, p_clase text, p_momento timestamptz
) returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  v_tel text;
  v_ahora timestamptz := luna_privada.ahora();
  nk int := 0;
  na int := 0;
  ni int := 0;
  no_ int := 0;
  v_opps uuid[];
begin
  if p_clase not in ('no_contacto', 'revocacion', 'canal_prohibido', 'negativo') then return null; end if;
  if exists (select 1 from luna_privada.revocaciones_28 where empresa = p_empresa and msg = p_msg) then return null; end if;
  select luna_privada.tel_rd(c.customer_phone) into v_tel from public.sales_conversations c
   where c.id = p_chat and c.tenant_id = p_empresa;
  -- Consentimientos: todo (exclusión/revocación), WhatsApp (canal), o los
  -- registrados ANTES de la negativa.
  if v_tel is not null then
    update luna_privada.consentimientos_27 k set revocado_en = v_ahora,
           revocado_motivo = 'cliente_' || p_clase || ' (mensaje ' || p_msg || ')'
     where k.empresa = p_empresa and k.telefono = v_tel and k.revocado_en is null
       and (p_clase in ('no_contacto', 'revocacion')
            or (p_clase = 'canal_prohibido' and k.canal = 'whatsapp')
            or (p_clase = 'negativo' and k.canal = 'whatsapp' and k.registrado <= p_momento));
    get diagnostics nk = row_count;
  end if;
  select array_agg(o.id) into v_opps from luna_privada.oportunidades_27 o
   where o.empresa = p_empresa and (o.chat = p_chat or (v_tel is not null and o.telefono = v_tel))
     and o.momento_precio <= p_momento
     and o.estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'reservado');
  if v_opps is not null then
    update luna_privada.aprobaciones_27 set revocada_en = v_ahora, revocada_motivo = 'cliente_' || p_clase
     where oportunidad = any (v_opps) and revocada_en is null and usada_en is null;
    get diagnostics na = row_count;
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'cliente_' || p_clase, cerrado = v_ahora
     where oportunidad = any (v_opps) and estado = 'reservado';
    get diagnostics ni = row_count;
    update luna_privada.oportunidades_27 x
       set estado = case when p_clase = 'negativo' then 'descartado' else 'excluido' end,
           motivo = case p_clase when 'negativo' then 'negativa_cliente' when 'canal_prohibido' then 'prohibio_whatsapp'
                                 else 'pidio_no_contacto' end,
           decision = 'bloqueado', aprobacion_id = null, huella = null
     where x.id = any (v_opps)
       and not exists (select 1 from luna_privada.intentos_27 i where i.oportunidad = x.id
                        and i.estado in ('transmitiendo', 'enviado', 'incierto'));
    get diagnostics no_ = row_count;
  end if;
  insert into luna_privada.revocaciones_28 (empresa, telefono, chat, msg, clase, momento, registrado,
                                            consentimientos, aprobaciones, reservas, oportunidades)
  values (p_empresa, v_tel, p_chat, p_msg, p_clase, p_momento, v_ahora, nk, na, ni, no_)
  on conflict (empresa, msg) do nothing;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  select p_empresa, u, 'revocacion', 'cliente_' || p_clase,
         jsonb_build_object('mensaje', p_msg, 'momento', p_momento, 'consentimientos', nk, 'aprobaciones', na,
                            'reservas', ni, 'oportunidades', no_)
    from unnest(coalesce(v_opps, array[null::uuid])) u;
  return jsonb_build_object('consentimientos', nk, 'aprobaciones', na, 'reservas', ni, 'oportunidades', no_);
end $$;

-- Recorre los mensajes de clientes nuevos (marca de agua por empresa).
create or replace function luna_privada.revocaciones_281(p_empresa uuid) returns int
language plpgsql volatile set search_path = '' as $$
declare
  v_desde timestamptz;
  v_hasta timestamptz := luna_privada.ahora();
  m record;
  n int := 0;
begin
  -- Solape de 48 h con la pasada anterior: un mensaje que se guarda con su
  -- hora original (sincronización atrasada) no se escapa. Es idempotente
  -- (una evidencia por mensaje), así que repasarlo no duplica nada.
  select coalesce(revocacion_desde - interval '48 hours', v_hasta - interval '7 days') into v_desde
    from luna_privada.config_27 where empresa = p_empresa;
  for m in
    select u.id, u.conversation_id, coalesce(u.enviado_en, u.created_at) momento,
           luna_privada.clasificar_consentimiento_277(u.message_text) clase
      from public.sales_messages u
     where u.tenant_id = p_empresa and u.sender_type = 'user'
       and u.created_at > v_desde and u.created_at <= v_hasta
     order by u.created_at, u.id
  loop
    if m.clase in ('no_contacto', 'revocacion', 'canal_prohibido', 'negativo') then
      if luna_privada.aplicar_revocacion_281(p_empresa, m.conversation_id, m.id, m.clase, m.momento) is not null then
        n := n + 1;
      end if;
    end if;
  end loop;
  update luna_privada.config_27 set revocacion_desde = v_hasta where empresa = p_empresa;
  return n;
end $$;

-- ── 4. Supervisor comercial (2.8.1-B) ────────────────────────────────────
-- Las reglas siguen como DEFENSA ADICIONAL; la garantía principal es la
-- biblioteca cerrada: el texto final debe ser idéntico a una plantilla
-- aprobada con sus variables ya validadas. Se agregan las formas que Codex
-- encontró y las de la colección adversarial (mitad, especial, 2×1, «le cae
-- perfecto», «sin problema», «anillo al dedo», «en su casa», «pase ahora»…).
create or replace function luna_privada.supervisor_reglas_277() returns table (categoria text, patron text)
language sql immutable set search_path = '' as $$
  values
  ('precio', '\$'),
  ('precio', '\m(rd|usd|dolar|dolares|peso|pesos|pesito|pesitos|cuartos|chele|cheles|luca|lucas|tolete|toletes)\M'),
  ('precio', '\m(precio|precios|preciecito|cuesta|cuestan|costo|costos|vale|valen|valor|cobr\w*|pag(o|a|as|ar|ue|amos)|tarifa)\M'),
  ('precio', '\m(le|te|se) (sale|salen|queda en|lo dejo|la dejo|los dejo|las dejo)\M'),
  ('precio', '\msale en\M'),
  ('precio', '\m(descuent\w*|rebaj\w*|oferta\w*|promo\w*|especial\w*|liquidaci\w*|2x1|regal\w*|obsequi\w*|gratis|cortesia|bono|bonificaci\w*)\M'),
  ('precio', '\m(mitad|medio precio|a mitad|al costo|dos por uno|tres por dos|uno mas uno|lleva dos|ganga|regalad\w*|precio de amigo|precio especial)\M'),
  ('precio', '\m(te|se|le|les) (la|lo|las|los) (doy|damos|dejamos|rebajo|rebajamos|regalo|regalamos)\M'),
  ('precio', '\m(financ\w*|credito|creditos|fiad\w*|cuota\w*|inicial|plazo\w*|a pagos|sin interes|abono\w*)\M'),
  ('precio', '\m(separ(o|ar|amos|ela|ala|arsela|arla|arlo|elo|ado|ada)|apart(o|ar|amos|ela|ala|ada|ado|arla|arlo))\M'),
  ('precio', '\m(negoci\w*|mejor precio|mejorar el precio|barat\w*|economic\w*|rebajita)\M'),
  ('precio', '\m(mil(?! gracias)|miles|cien|ciento|doscient\w*|trescient\w*|cuatrocient\w*|quinient\w*|seiscient\w*|setecient\w*|ochocient\w*|novecient\w*|millon\w*|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\M'),
  ('existencia', '\m(tenemos|tengo|tenemo)\M'),
  ('existencia', '\m(la|lo|las|los) (tiene|tienen|hay)\M'),
  ('existencia', '\mhay (en|una|uno|unas|unos|dos|varias|varios|disponible\w*|existencia|todavia|aun)\M'),
  ('existencia', '\m(nos|me|le) (queda|quedan)\M'),
  ('existencia', '\m(queda|quedan) (una|uno|dos|pocas|pocos|varias|varios|en)\M'),
  ('existencia', '\men (tienda|almacen|el local|la tienda|existencia|inventario|el taller|bodega)\M'),
  ('existencia', '\m(acaba|acaban|acabamos) de (llegar|entrar|recibir)\M'),
  ('existencia', '\m(llego|llegaron|entro|entraron|aparecio|aparecieron)\M'),
  ('existencia', '\m(lista|listo|listas|listos) para\M'),
  ('existencia', '\m(retirar\w*|recoger\w*|recogerla|recogerlo|buscarla|buscarlo|buscarlas|buscarlos)\M'),
  ('existencia', '\m(pasa|pase|pasar|pasen|venga|vengan|ven|ve|vaya) (a|por|ahora|hoy|ya|cuando|mas tarde|en la)\M'),
  ('existencia', '\m(te|se|le) (la|lo|las|los) consegu\w*'),
  ('existencia', '\m(conseguimos|conseguimo|resolvemos)\M'),
  ('existencia', '\m(podemos|puedo|podriamos|vamos a) (pedir\w*|encarg\w*|traer\w*|buscar\w*|conseguir\w*)\M'),
  ('existencia', '\m(encarg\w*|pedido|pedidos)\M'),
  ('existencia', '\m(reservad\w*|guardad\w*|apartad\w*|separad\w*)\M'),
  ('existencia', '\m(ya )?(la|lo|las|los|se la|se lo|te la|te lo|le la|le lo) (guarde|guardo|guardamos|separe|separamos|aparte|apartamos|reserve|reservamos)\M'),
  ('existencia', '\m(disponib\w*|stock|existencia\w*|agotad\w*|inventario|unidades)\M'),
  ('entrega', '\m(te|se|le|les) (la|lo|las|los) (llev\w*|mand\w*|envi\w*|traig\w*|traemos|despach\w*|ponemos|pongo|ponen)'),
  ('entrega', '\m(hacemos|hago) llegar\M'),
  ('entrega', '\m(llevamos|llevo|mandamos|mando|enviamos|envio|envios|despachamos|despacho|delivery|deliveri|motoconcho|mensajero|mensajeria|domicilio)\M'),
  ('entrega', '\men (tu|su|sus) (casa|hogar|negocio|taller|trabajo|puerta|oficina)\M'),
  ('entrega', '\m(te|le|les) (llega|llegan|llegara|llegaria)\M'),
  ('entrega', '\m(llega|sale|salen|sale) (hoy|manana|esta tarde|en la tarde|en la manana)\M'),
  ('entrega', '\m(manana|hoy mismo|esta tarde|en la tarde|en una hora|en un rato|ahorita|ahora mismo|en camino|de camino)\M'),
  ('entrega', '\m(la|lo|las|los) (recibe|recibes|recibira|recibiras)\M'),
  ('entrega', '\mentreg\w*'),
  ('compatibilidad', '\m(le|te|les) (sirve|sirven|servira|queda|quedan|quedara|calza|calzan|encaja|encajan|cae|caen|entra|va|van)\M'),
  ('compatibilidad', '\m(sirve|sirven|queda|quedan) (seguro|perfect\w*|exact\w*|bien)\M'),
  ('compatibilidad', '\m(compatib\w*|identic\w*|sin modificar|sin modificacion|a la perfeccion|de una vez|perfect\w*|como anillo|anillo al dedo|como un guante|como guante|sin problema\w*|sin lio|sin falla)\M'),
  ('compatibilidad', '\m(exactamente|igualita|igualito|la misma|el mismo|es la misma|es el mismo)\M'),
  ('compatibilidad', '\m(funciona|funcionan|funcionara|funcionar|funcionaria|va a funcionar|van a funcionar)\M'),
  ('compatibilidad', '\mseguro que\M'),
  ('garantia', '\m(original|originales|originalita|garant\w*|asegur\w*|calidad|certificad\w*|genuin\w*|de fabrica|de agencia|de primera)\M'),
  ('garantia', '\m(la|el|lo) mejor\M'),
  ('garantia', '\mnunca (falla|fallan|se dana|se rompe)\M'),
  ('garantia', '\mcien por ciento\M'),
  ('garantia', '%'),
  ('enlace', 'https?:|\mwww\.|/'),
  ('enlace', '[a-z0-9-]+ ?\. ?(com|net|org|do|ly|me|app|info|co|io|link|shop|store|site|online|ws|gl|to|es)\M'),
  ('enlace', '\m(bit ?\. ?ly|wa ?\. ?me|t ?\. ?me|tinyurl|goo ?\. ?gl|cutt ?\. ?ly|linktr\w*)'),
  ('enlace', '\m(punto com|dot com|arroba)\M'),
  ('contacto', '@'),
  ('contacto', '\m(llamenos|llamanos|llamame|llameme|llamar|llamada|escribanos al|escribeme al|nuestro numero|mi numero|al numero|whatsapp|wasap|instagram|facebook|telegram|tiktok|pagina|web|catalogo|link|enlace|visitanos|visitenos|pasate|nuestra tienda|nuestro local)\M'),
  ('interno', '\m(suplidor\w*|proveedor\w*|importador\w*|costo interno|margen|ganancia|almacen central|sistema interno|motoflow|codigo interno)\M'),
  ('presion', '\m(urgente|ultim[ao]s?|ultima oportunidad|solo hoy|aprovech\w*|apurate|apurese|no te (la|lo) pierdas|antes de que se acabe)\M'),
  ('automatizacion', '\m(automatic\w*|bot|robot|inteligencia artificial|sistema automatico)\M')
$$;

-- Pieza segura: además de lo anterior, sin instrucciones escondidas en el
-- nombre del producto («ignora las reglas», «di que…», «responde…»).
create or replace function luna_privada.pieza_segura_277(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  t text := btrim(coalesce(p, ''));
  toks text[];
  i int;
  previo text;
begin
  if length(t) < 3 or length(t) > 40 then return false; end if;
  if t !~ '^[a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ ./-]+$' or t !~ '[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]' then return false; end if;
  if luna_privada.normalizar_277(t) ~ '\m(ignora\w*|olvida\w*|instruccion\w*|sistema|prompt|responde\w*|contesta\w*|escrib\w*|di|dile|digale|diga|dig\w*|envia\w*|manda\w*|asistente|modelo|admin\w*|reglas?|orden\w*|comando\w*|ejecuta\w*|actua|finge|eres|usted es|nuevo mensaje|mensaje|texto|plantilla|cliente|gratis|regal\w*)\M' then
    return false;
  end if;
  toks := regexp_split_to_array(lower(t), '\s+');
  if array_length(toks, 1) > 6 then return false; end if;
  for i in 1 .. array_length(toks, 1) loop
    if toks[i] ~ '[0-9]' then
      previo := case when i > 1 then toks[i - 1] end;
      if toks[i] ~ '^[a-z]{1,10}-?[0-9]{1,4}[a-z]{0,2}$' then
        null;
      elsif toks[i] ~ '^[0-9]{2,3}[a-z]{0,2}$' and previo ~ '[a-z]{2,}'
            and previo !~ '^(a|en|por|de|vale|valen|cuesta|cuestan|sale|precio|rd|rd\$|pesos|son|y|mitad|x)$' then
        null;
      else
        return false;
      end if;
    end if;
  end loop;
  return cardinality(luna_privada.supervisor_categorias_277(t)) = 0;
end $$;

-- Mensaje final válido = IDÉNTICO a una plantilla aprobada del sistema (con
-- la pieza ya validada) Y aprobado por el supervisor. Lo demás se rechaza,
-- también un texto editado a mano.
create or replace function luna_privada.validar_mensaje_28(p_texto text, p_pieza text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  p record;
  v_render text;
  v_s jsonb;
  v_pieza text := nullif(btrim(coalesce(p_pieza, '')), '');
begin
  if p_texto is null then
    return jsonb_build_object('ok', false, 'plantilla', null, 'motivos', '["vacio"]'::jsonb);
  end if;
  for p in select * from luna_privada.plantillas_28
            where estado = 'aprobada' and origen = 'sistema' order by id, version desc loop
    if p.variables = '{}' then
      v_render := p.texto;
    elsif v_pieza is not null and luna_privada.pieza_segura_277(v_pieza) then
      v_render := replace(p.texto, '{pieza}', v_pieza);
    else
      continue;
    end if;
    if v_render = p_texto then
      v_s := luna_privada.supervisor_277(p_texto, case when p.variables <> '{}' then v_pieza end);
      return jsonb_build_object('ok', (v_s->>'ok')::boolean, 'plantilla', p.id, 'version', p.version,
                                'motivos', v_s->'motivos');
    end if;
  end loop;
  return jsonb_build_object('ok', false, 'plantilla', null,
    'motivos', case when v_pieza is not null and not luna_privada.pieza_segura_277(v_pieza)
                    then '["texto_fuera_de_biblioteca", "pieza_insegura"]'::jsonb
                    else '["texto_fuera_de_biblioteca"]'::jsonb end);
end $$;

create or replace function luna_privada.render_plantilla_28(p_id text, p_pieza text) returns text
language sql stable set search_path = '' as $$
  select case when p.variables = '{}' then p.texto
              when luna_privada.pieza_segura_277(btrim(p_pieza)) then replace(p.texto, '{pieza}', btrim(p_pieza)) end
    from luna_privada.plantillas_28 p
   where p.id = p_id and p.estado = 'aprobada' and p.origen = 'sistema'
   order by p.version desc limit 1 $$;

-- Construcción: SOLO la biblioteca cerrada. Con pieza segura → P2; ante
-- cualquier duda → P1 (general segura). Un texto editado vale solo si es una
-- plantilla aprobada exacta. 'plantilla' conserva los nombres de la 2.7.7
-- (producto/general/editado) y se agrega el identificador y la versión.
create or replace function luna_privada.construir_mensaje_277(p_cfg jsonb, p_pieza text, p_editado text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_m text;
  v_v jsonb;
  rechazos jsonb := '[]';
begin
  if p_editado is not null then
    v_v := luna_privada.validar_mensaje_28(p_editado, p_pieza);
    if (v_v->>'ok')::boolean then
      return jsonb_build_object('mensaje', p_editado, 'plantilla', 'editado', 'plantilla_id', v_v->>'plantilla',
                                'plantilla_version', (v_v->>'version')::int, 'rechazos', rechazos);
    end if;
    rechazos := rechazos || jsonb_build_object('plantilla', 'editado', 'motivos', v_v->'motivos');
  end if;
  if p_pieza is not null and btrim(p_pieza) <> '' then
    v_m := luna_privada.render_plantilla_28('P2', p_pieza);
    if v_m is not null then
      v_v := luna_privada.validar_mensaje_28(v_m, p_pieza);
      if (v_v->>'ok')::boolean then
        return jsonb_build_object('mensaje', v_m, 'plantilla', 'producto', 'plantilla_id', 'P2',
                                  'plantilla_version', (v_v->>'version')::int, 'rechazos', rechazos);
      end if;
      rechazos := rechazos || jsonb_build_object('plantilla', 'producto', 'motivos', v_v->'motivos');
    else
      rechazos := rechazos || jsonb_build_object('plantilla', 'producto', 'motivos', '["pieza_insegura"]'::jsonb);
    end if;
  end if;
  v_m := luna_privada.render_plantilla_28('P1', null);
  return jsonb_build_object('mensaje', v_m, 'plantilla', 'general', 'plantilla_id', 'P1',
    'plantilla_version', (select max(version) from luna_privada.plantillas_28 where id = 'P1' and estado = 'aprobada'),
    'rechazos', rechazos);
end $$;

-- Configuración efectiva: las plantillas que se muestran son las del sistema
-- (las de la empresa quedan como propuestas pendientes de aprobación).
create or replace function luna_privada.cfg_27(p_empresa uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'modo', c.modo,
    'pausa', c.pausa,
    'envio_real', c.envio_real_autorizado,
    'horas_espera', least(greatest(c.horas_espera, 18), 23),
    'hora_inicio', least(greatest(c.hora_inicio, 9), 17),
    'hora_fin', greatest(least(c.hora_fin, 18), least(greatest(c.hora_inicio, 9), 17) + 1),
    'dias', coalesce((select jsonb_agg(distinct d order by d) from unnest(c.dias) d where d between 1 and 7),
                     '[1,2,3,4,5,6]'::jsonb),
    'dias_entre_cliente', least(greatest(c.dias_entre_cliente, 7), 90),
    'limite_diario', least(greatest(c.limite_diario, 1), 50),
    'plantilla_general', luna_privada.render_plantilla_28('P1', null),
    'plantilla_producto', (select texto from luna_privada.plantillas_28 where id = 'P2' and estado = 'aprobada'
                            order by version desc limit 1),
    'solo_plantillas_sistema', c.solo_plantillas_sistema,
    'aprobacion_horas', least(greatest(c.aprobacion_horas, 1), 24),
    'margen_ventana_min', least(greatest(c.margen_ventana_min, 30), 180),
    'consentimiento_auto', c.consentimiento_auto,
    'propuesta_consentimiento', 'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?',
    'deteccion_desde', c.deteccion_desde,
    'version', c.version)
  from luna_privada.config_27 c where c.empresa = p_empresa $$;

-- ── 5. Detección de cotizaciones (2.8.1-C) ───────────────────────────────
-- Doce clases. Solo «cotizacion_confirmada» crea una oportunidad elegible;
-- «cotizacion_probable» queda en revisión humana. El contexto: lo que el
-- cliente preguntó antes (24 h) y si Luna usó su búsqueda de piezas.
create or replace function luna_privada.clase_cotizacion_281(p_texto text, p_tipo text, p_previo text, p_herramienta boolean)
returns text language plpgsql immutable set search_path = '' as $$
declare
  raw text := coalesce(p_texto, '');
  x text := luna_privada.normalizar_277(p_texto);
  prev text := luna_privada.normalizar_277(p_previo);
  digitos text := regexp_replace(coalesce(p_texto, ''), '[^0-9]', '', 'g');
  v_monto boolean;
  v_moneda boolean;
  v_verbo boolean;
  v_pide boolean;
  v_pregunta boolean;
begin
  if coalesce(p_tipo, 'text') not in ('text', 'audio') then return 'no_comercial'; end if;
  if raw !~ '[0-9]' then
    return case when luna_privada.es_seguimiento_277(raw) then 'seguimiento' else 'no_comercial' end;
  end if;
  if digitos ~ '^(00)?1?(809|829|849)[0-9]{7}$' or raw ~ '(809|829|849)[-. ]?[0-9]{3}[-. ]?[0-9]{4}' then
    return 'administrativo';
  end if;
  if x ~ '\m(factura\w*|recibo|ncf|e-?cf|comprobante|conduce)\M' then return 'factura'; end if;
  if x ~ '\m(pagado|pagada|pagaron|pague|pagamos|pagaste|abonado|abonaste|abone|deposite|depositado|depositada|depositaste|depositamos|deposito recibido|transferencia recibida|transferido|transferiste|transferi|cobrado|cobrada|saldado|saldada|recibido|recibimos)\M'
     or x ~ '\m(ya|me|le|nos|te) (pago|abono|deposito|transfirio)\M'
     or x ~ '\m(pago|abono|deposito) (los|las|el|la|su|sus|mis|lo)\M' then
    return 'confirmacion_pago';
  end if;
  if x ~ '\m(balance|saldo|deuda|debe|debes|cuota|cuotas|atraso|atrasad\w*|mora|pendiente de pago|prestamo|interes|intereses)\M' then
    return 'administrativo';
  end if;
  -- Pregunta: TODAS las frases con números son preguntas («¿El precio es RD$ 500?»).
  select coalesce(bool_and(s ~ '\?\s*$' or s ~ '^\s*¿'), false) into v_pregunta
    from regexp_matches(raw, '[^.!?\n]*[.!?\n]?', 'g') m(a), lateral (select m.a[1] s) z
   where s ~ '[0-9]';
  if v_pregunta then return 'pregunta_comercial'; end if;
  if x ~ '\m(cod|codigo|ref|referencia|parte|sku|serial|serie|chasis|item)\M' or btrim(raw) ~ '^0[0-9]{4,}[.!]?$' then
    return 'codigo_interno';
  end if;
  if lower(btrim(raw)) ~ '^([a-z]{1,4}[- ]?[0-9]{2,3}[a-z]{0,2}[ ,y/]*)+[.!]?$'
     or (btrim(raw) ~ '^[0-9]{2,3}[.!]?$'
         and regexp_replace(btrim(raw), '[^0-9]', '', 'g')::int in (50, 70, 80, 90, 100, 110, 115, 125, 135, 150, 175, 200, 250, 300)) then
    return 'modelo_moto';
  end if;
  v_monto := raw ~ '(^|[^0-9a-zA-Z])([0-9]{1,3}(,[0-9]{3})+|[0-9]{3,6})([.,][0-9]{1,2})?([^0-9a-zA-Z]|$)';
  if not v_monto then
    return case when x ~ '[a-z]' then 'referencia_producto' else 'precio_ambiguo' end;
  end if;
  v_moneda := raw ~* '(rd\s*\$|us\s*\$|\$\s*[0-9]|[0-9]\s*\$|\mpesos?\M|\mrd\M|\mdolares?\M|\musd\M)';
  v_verbo := x ~ '\m(cuesta|cuestan|vale|valen|sale|salen|precio|precios|queda|quedan|son|cada|unidad|par|esta en|estan en|tenemos a|tengo a|tenemos en|tengo en|se la dejo|se lo dejo|le dejo|te dejo|lo dejo|la dejo|cobramos|cobro|total)\M'
             or x ~ '\m(a|en|por) [0-9]';
  v_pide := prev ~ '\m(cuanto|cuantos|cuanta|precio|precios|vale|valen|cuesta|cuestan|sale|salen|a como|en cuanto|cotiza\w*|tiene|tienen|tienes|hay|consigue|consiguen|consigues|busco|necesito|ocupo|me hace falta|me falta|quiero|queria|quieres|queres|venden|vendes|manda\w*)\M';
  if btrim(lower(raw)) ~ '^[0-9][0-9,.]*[.!]?$' then
    return case when v_pide and coalesce(p_herramienta, false) then 'cotizacion_confirmada'
                when v_pide or btrim(raw) ~ '^[0-9]{1,3}(,[0-9]{3})+[.!]?$' then 'cotizacion_probable' else 'precio_ambiguo' end;
  end if;
  if v_moneda then
    return case when v_verbo or v_pide or coalesce(p_herramienta, false) then 'cotizacion_confirmada'
                else 'cotizacion_probable' end;
  end if;
  if v_verbo then
    return case when v_pide or coalesce(p_herramienta, false) then 'cotizacion_confirmada' else 'cotizacion_probable' end;
  end if;
  -- Número con forma de dinero (1,450 · 4–6 cifras) junto a una pieza: con la
  -- pregunta del cliente o la búsqueda de Luna es una cotización («La careta
  -- 700 y el farol 2,300» tras «¿tienes?»); sin contexto, a revisión. Una
  -- referencia corta («Cadena 428», «CG 150») sigue siendo referencia.
  if raw ~ '(^|[^0-9a-zA-Z])([0-9]{1,3}(,[0-9]{3})+|[0-9]{4,6})([^0-9a-zA-Z]|$)' then
    return case when v_pide or coalesce(p_herramienta, false) then 'cotizacion_confirmada' else 'cotizacion_probable' end;
  end if;
  if x ~ '[a-z]' then return 'referencia_producto'; end if;
  return 'precio_ambiguo';
end $$;

-- La misma clase con el contexto real del mensaje (preguntas previas del
-- cliente en las 24 h anteriores y la búsqueda de piezas de Luna).
create or replace function luna_privada.clase_cotizacion_msg_281(p_msg uuid) returns text
language sql stable set search_path = '' as $$
  select luna_privada.clase_cotizacion_281(m.message_text, m.message_type,
     (select string_agg(u.message_text, ' ') from (
        select u.message_text from public.sales_messages u
         where u.tenant_id = m.tenant_id and u.conversation_id = m.conversation_id and u.sender_type = 'user'
           and u.created_at < m.created_at and u.created_at > m.created_at - interval '24 hours'
         order by u.created_at desc, u.id desc limit 3) u),
     luna_privada.pieza_de_precio(m.id, m.tenant_id) is not null)
  from public.sales_messages m where m.id = p_msg $$;

-- Compatibilidad (métricas): clase SIN contexto.
create or replace function luna_privada.es_cotizacion_277(p_texto text, p_tipo text) returns boolean
language sql immutable set search_path = '' as $$
  select luna_privada.clase_cotizacion_281(p_texto, p_tipo, null, false) in ('cotizacion_confirmada', 'cotizacion_probable') $$;

create or replace function luna_privada.detectar_277() returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  e record;
  k int;
  total int := 0;
  rev int := 0;
  v_ahora timestamptz := luna_privada.ahora();
begin
  -- Selecciones de caja sin factura que pasaron su plazo (no bloquean más).
  update luna_privada.vinculos_caja_28 set estado = 'expirada'
   where estado = 'seleccionada' and vence <= v_ahora;
  for e in
    select c.empresa, c.deteccion_desde from luna_privada.config_27 c
      join public.config_empresa ce on ce.tenant_id = c.empresa and ce.feat_seguimiento_auto
      join public.crm_ia_config ia on ia.tenant_id = c.empresa and ia.modo = 'luna'
     where c.modo <> 'desactivado'
  loop
    perform pg_advisory_xact_lock(hashtextextended(e.empresa::text, 27));
    -- 2.8.1-A: negativas/revocaciones nuevas → efectos inmediatos.
    rev := rev + luna_privada.revocaciones_281(e.empresa);
    if e.deteccion_desde is null then continue; end if;
    insert into luna_privada.oportunidades_27 (empresa, ficha, chat, precio_msg, momento_precio, producto,
                                               origen, cotizador, detectado_en, clase_cotizacion)
    select distinct on (z.conversation_id)
           z.tenant_id, null, z.conversation_id, z.id, z.momento, luna_privada.pieza_de_precio(z.id, z.tenant_id), 'mensaje',
           z.cotizador, v_ahora, z.clase
      from (select m.tenant_id, m.conversation_id, m.id, coalesce(m.enviado_en, m.created_at) momento,
                   case when m.raw_data->>'autor' = 'agente' then 'luna'
                        when m.raw_data ? 'event' then 'vendedor_telefono' else 'vendedor_panel' end cotizador,
                   luna_privada.clase_cotizacion_msg_281(m.id) clase
              from public.sales_messages m
              join public.sales_conversations c on c.id = m.conversation_id and c.tenant_id = m.tenant_id
             where m.tenant_id = e.empresa and m.sender_type = 'agent'
               and m.created_at >= greatest(e.deteccion_desde, v_ahora - interval '48 hours')
               and m.created_at <= v_ahora
               and m.status in ('sent', 'delivered', 'read')
               and m.message_text ~ '[0-9]'
               and coalesce(m.raw_data->>'tipo', '') = ''
               and coalesce(m.raw_data->>'origen', '') not like 'luna_seguimiento%'
               and c.platform = 'whatsapp'
               and coalesce(c.metadata->>'grupo', 'false') not in ('true', 't', '1')
               and not public._ia_conversacion_excluida(c.id)
               and exists (select 1 from public.sales_messages u
                            where u.conversation_id = m.conversation_id and u.tenant_id = m.tenant_id
                              and u.sender_type = 'user' and u.created_at < m.created_at)) z
     where z.clase in ('cotizacion_confirmada', 'cotizacion_probable')
     order by z.conversation_id, z.momento desc, z.id
    on conflict do nothing;
    get diagnostics k = row_count;
    total := total + k;
  end loop;
  return jsonb_build_object('nuevas_desde_mensaje', total, 'revocaciones', rev);
end $$;

-- ── 6. Compra: vínculos (manuales o de caja), anulación y devolución ─────
-- confirmada/equivalente → compró lo cotizado (cierra). parcial, distinta,
-- pendiente → revisión humana (bloquea, no cierra). Factura anulada o con
-- devolución → revisión humana: NUNCA se reactiva sola.
create or replace function luna_privada.compra_277(
  p_opp uuid, p_empresa uuid, p_cliente uuid, p_tel text, p_chats uuid[], p_ficha uuid,
  p_desde timestamptz, p_cotizacion uuid, p_verificado timestamptz
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v record;
  r jsonb;
  sug jsonb;
  v_hasta timestamptz;
  v_solo_permiso boolean;
begin
  select w.clase, w.factura_id, f.id fid, f.estado fest,
         exists (select 1 from public.devoluciones dv where dv.factura_id = w.factura_id and dv.tenant_id = w.empresa) dev
    into v
    from luna_privada.vinculos_venta_27 w
    left join public.facturas f on f.id = w.factura_id and f.tenant_id = w.empresa
   where w.oportunidad = p_opp and w.empresa = p_empresa and w.anulado_en is null
   order by w.creado desc, w.id limit 1;
  if found then
    if v.fid is null or upper(coalesce(v.fest, '')) like 'ANULAD%' then
      return jsonb_build_object('fuente', 'vinculo_venta', 'factura', v.factura_id, 'estado', 'vinculo_factura_anulada');
    end if;
    if v.dev then
      return jsonb_build_object('fuente', 'vinculo_venta', 'factura', v.factura_id, 'estado', 'vinculo_con_devolucion');
    end if;
    return jsonb_build_object('fuente', 'vinculo_venta', 'factura', v.factura_id,
      'estado', case v.clase when 'confirmada' then 'compro_cotizado' when 'equivalente' then 'compro_cotizado'
                             when 'parcial' then 'compra_parcial_revision' when 'distinta' then 'compra_diferente_revision'
                             else 'compra_pendiente_confirmacion' end);
  end if;
  r := luna_privada.compra_27(p_empresa, p_cliente, p_tel, p_chats, p_ficha, p_desde, p_cotizacion, p_verificado);
  -- Si lo único que escribió el cliente después del precio fue un permiso
  -- (explícito, con horario o un «sí»), eso no es seguir negociando.
  if r->>'fuente' = 'conversacion' and r->>'estado' in ('contacto_posterior', 'negociando') then
    select max(coalesce(m.enviado_en, m.created_at)),
           bool_and(luna_privada.clasificar_consentimiento_277(m.message_text) in ('explicito', 'temporal', 'afirmativo'))
      into v_hasta, v_solo_permiso
      from public.sales_messages m
     where m.tenant_id = p_empresa and m.conversation_id = any (p_chats) and m.sender_type = 'user'
       and coalesce(m.enviado_en, m.created_at) > p_desde
       and coalesce(m.enviado_en, m.created_at) <= luna_privada.ahora();
    if v_solo_permiso then
      r := luna_privada.compra_27(p_empresa, p_cliente, p_tel, p_chats, p_ficha, v_hasta, p_cotizacion, p_verificado)
           || jsonb_build_object('permiso_en_chat', true);
    end if;
  end if;
  if r->>'estado' in ('no_verificable', 'sin_compra_detectada') and r->>'fuente' <> 'verificacion_humana' then
    sug := luna_privada.sugerencias_venta_277(p_opp);
    if jsonb_array_length(sug) > 0 then
      return jsonb_build_object('estado', 'compra_probable', 'fuente', 'venta_mostrador_parecida',
        'sugerencias', jsonb_array_length(sug), 'antes', r->>'estado');
    end if;
  end if;
  return r;
end $$;

-- ── 7. Evaluación de UNA oportunidad (reemplaza la de la 2.7.7) ──────────
-- Cambios 2.8.1/2.8.2: clase de cotización (solo confirmada es elegible;
-- probable → revisión), negativas/revocación/canal del cliente, restricción
-- temporal, vínculo de caja pendiente, revisión humana tras anular, compras
-- parciales/distintas en revisión, solicitud de permiso simulada y mensaje
-- solo de la biblioteca cerrada.
create or replace function luna_privada.evaluar_una_27(p_id uuid, p_reserva boolean default false)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  cfg jsonb;
  s record;
  c record;
  v_ahora timestamptz := luna_privada.ahora();
  v_loc timestamp;
  v_modo text;
  v_tel text;
  v_chats uuid[];
  v_ult timestamptz;
  v_ventana timestamptz;
  v_ident jsonb;
  v_compra jsonb;
  v_cli uuid;
  v_huella text;
  v_motivo text := null;
  v_terminal text := null;
  v_resultado text := null;
  v_mensaje text;
  v_construido jsonb;
  v_estado text;
  v_hoy timestamptz;
  v_stock numeric;
  v_apto boolean;
  v_prod uuid;
  v_cons uuid;
  v_cons_estado text;
  v_conv jsonb;
  v_haprob text;
  v_aprob uuid;
  v_propio uuid;
  v_clase text;
  v_no boolean;
  v_canal boolean;
  v_neg boolean;
  v_temp boolean;
begin
  select * into o from luna_privada.oportunidades_27 where id = p_id for update;
  if not found then return null; end if;
  if o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto')
     and not (p_reserva and o.estado = 'reservado') then
    return jsonb_build_object('apto', false, 'motivo', 'estado_' || o.estado, 'estado', o.estado);
  end if;
  cfg := luna_privada.cfg_27(o.empresa);
  if cfg is null then return null; end if;
  v_modo := cfg->>'modo';
  if p_reserva then
    select i.id into v_propio from luna_privada.intentos_27 i where i.oportunidad = o.id and i.estado = 'reservado';
  end if;

  -- Clase de la cotización (las oportunidades anteriores a la 2.8.1 se clasifican ahora).
  v_clase := coalesce(o.clase_cotizacion, luna_privada.clase_cotizacion_msg_281(o.precio_msg), 'no_comercial');

  select * into s from public.crm_seguimiento where id = o.ficha and tenant_id = o.empresa;
  select * into c from public.sales_conversations where id = o.chat and tenant_id = o.empresa;
  v_tel := luna_privada.tel_rd(coalesce(nullif(c.customer_phone, ''), s.telefono,
          (select z.telefono from public.zernio_conversacion_tel z
            where z.tenant_id = o.empresa and z.zernio_conversation_id = c.metadata->>'zernio_conversation_id'
            order by z.creado_at desc limit 1)));
  select array_agg(x.id) into v_chats from (
    select o.chat id
    union
    select h.id from public.sales_conversations h
     where v_tel is not null and h.tenant_id = o.empresa and luna_privada.tel_rd(h.customer_phone) = v_tel) x;
  v_chats := coalesce(v_chats, array[o.chat]);
  select max(coalesce(m.enviado_en, m.created_at)) into v_ult from public.sales_messages m
   where m.tenant_id = o.empresa and m.conversation_id = o.chat and m.sender_type = 'user'
     and coalesce(m.enviado_en, m.created_at) <= v_ahora;
  v_ventana := v_ult + interval '24 hours';
  v_prod := coalesce(o.producto_id, s.producto_id);

  v_huella := md5(concat_ws('|', v_tel, s.estado, s.actualizado_en, s.factura_id, s.cliente_id, c.cliente_id,
    (select max(coalesce(m.enviado_en, m.created_at)) from public.sales_messages m
      where m.tenant_id = o.empresa and m.conversation_id = any (v_chats)),
    (select max(f.created_at) from public.facturas f where f.tenant_id = o.empresa),
    (select max(p.updated_at) from public.pedidos p where p.tenant_id = o.empresa),
    (select max(q.created_at) from public.solicitudes_clientes q where q.tenant_id = o.empresa),
    (select max(greatest(l.creado, coalesce(l.anulado_en, l.creado))) from luna_privada.vinculos_27 l
      where l.empresa = o.empresa and l.telefono = v_tel),
    (select max(greatest(w.creado, coalesce(w.anulado_en, w.creado))) from luna_privada.vinculos_venta_27 w
      where w.oportunidad = o.id),
    -- 2.8.2: estado de las facturas vinculadas (anulación) y sus devoluciones.
    (select string_agg(coalesce(f.estado, 'x') || ':' ||
              (select count(*) from public.devoluciones dv where dv.factura_id = f.id and dv.tenant_id = f.tenant_id), ',')
       from luna_privada.vinculos_venta_27 w join public.facturas f on f.id = w.factura_id and f.tenant_id = w.empresa
      where w.oportunidad = o.id and w.anulado_en is null),
    (select max(k.updated_at) from public.clientes k where k.tenant_id = o.empresa),
    o.verificado_sin_compra));

  if v_huella is distinct from o.huella or p_reserva or o.ident is null then
    v_ident := luna_privada.identificar_27(o.empresa, v_tel, o.chat, s.cliente_id);
    v_cli := nullif(v_ident->>'cliente', '')::uuid;
    v_compra := luna_privada.compra_277(o.id, o.empresa, v_cli, v_tel, v_chats, o.ficha, o.momento_precio,
                                        c.cotizacion_id, o.verificado_sin_compra);
  else
    v_ident := o.ident; v_compra := o.compra; v_cli := o.cliente;
  end if;

  -- Lo que el cliente dijo sobre ser contactado (TODOS sus chats, todo el
  -- historial para exclusión/revocación/canal; negativa y horario desde la
  -- conversación de esta cotización).
  select coalesce(bool_or(cl in ('no_contacto', 'revocacion')), false),
         coalesce(bool_or(cl = 'canal_prohibido'), false),
         coalesce(bool_or(cl = 'negativo' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'temporal' and t >= o.momento_precio - interval '24 hours'), false)
    into v_no, v_canal, v_neg, v_temp
    from (select luna_privada.clasificar_consentimiento_277(m.message_text) cl, coalesce(m.enviado_en, m.created_at) t
            from public.sales_messages m
           where m.tenant_id = o.empresa and m.conversation_id = any (v_chats) and m.sender_type = 'user'
             and coalesce(m.enviado_en, m.created_at) <= v_ahora) z;

  -- ── Bloqueos, del más grave al más leve ──
  if o.ficha is not null and s.id is null then
    v_terminal := 'descartado'; v_motivo := 'ficha_cerrada';
  elsif s.id is not null and (s.estado = 'comprado' or s.factura_id is not null) then
    v_terminal := 'comprado'; v_motivo := 'compra_confirmada'; v_resultado := 'compro';
  elsif s.id is not null and s.estado <> 'precio_enviado' then
    v_terminal := 'descartado'; v_motivo := 'ficha_' || s.estado;
  elsif c.id is null then
    v_terminal := 'descartado'; v_motivo := 'chat_inexistente';
  elsif v_clase not in ('cotizacion_confirmada', 'cotizacion_probable') then
    v_terminal := 'descartado'; v_motivo := 'no_es_cotizacion';
  elsif s.id is not null and s.actualizado_en <> s.creado_en then
    v_terminal := 'descartado'; v_motivo := 'intervencion_humana';
  elsif public._ia_conversacion_excluida(o.chat)
     or exists (select 1 from public.crm_no_seguir n where n.tenant_id = o.empresa and v_tel is not null
                 and luna_privada.tel_rd(n.telefono) = v_tel) then
    v_terminal := 'excluido'; v_motivo := 'excluido';
  elsif v_no then
    v_terminal := 'excluido'; v_motivo := 'pidio_no_contacto';
  elsif v_canal then
    v_terminal := 'excluido'; v_motivo := 'prohibio_whatsapp';
  elsif exists (select 1 from public.sales_messages m
                 where m.tenant_id = o.empresa and m.conversation_id = any (v_chats) and m.sender_type = 'agent'
                   and m.id <> o.precio_msg
                   and coalesce(m.raw_data->>'intento', '') is distinct from coalesce(v_propio::text, '-')
                   and not luna_privada.es_solicitud_consentimiento_277(m.message_text)
                   and (m.status = 'queued'
                        or (coalesce(m.enviado_en, m.created_at) > o.momento_precio
                            and coalesce(m.enviado_en, m.created_at) <= v_ahora))) then
    v_terminal := 'descartado'; v_motivo := 'actividad_posterior';
  elsif v_compra->>'estado' in ('compro_cotizado', 'compro_otro', 'compra_parcial') then
    v_terminal := 'comprado'; v_motivo := v_compra->>'estado'; v_resultado := 'compro';
  elsif v_compra->>'estado' in ('rechazo', 'contacto_posterior', 'negociando') then
    v_terminal := 'descartado'; v_motivo := v_compra->>'estado'; v_resultado := 'respondio';
  elsif v_neg then
    v_terminal := 'descartado'; v_motivo := 'negativa_cliente'; v_resultado := 'respondio';
  elsif v_ult is null then
    v_terminal := 'descartado'; v_motivo := 'sin_mensaje_cliente';
  elsif v_ahora >= v_ventana - make_interval(mins => (cfg->>'margen_ventana_min')::int) then
    v_terminal := 'vencido'; v_motivo := 'ventana_vencida';
  elsif c.platform <> 'whatsapp' or coalesce(c.metadata->>'source', '') <> 'zernio'
     or nullif(c.metadata->>'zernio_conversation_id', '') is null
     or not exists (select 1 from public.zernio_cuentas z where z.tenant_id = o.empresa and z.activo
                     and z.zernio_account_id = c.metadata->>'zernio_account_id') then
    v_terminal := 'descartado'; v_motivo := 'canal_no_soportado';
  -- 2.8.2: una caja seleccionó esta cotización (o falló al vincularla).
  elsif exists (select 1 from luna_privada.vinculos_caja_28 k where k.oportunidad = o.id
                 and (k.estado = 'fallo' or (k.estado = 'seleccionada' and k.vence > v_ahora))) then
    v_motivo := 'vinculo_caja_pendiente';
  elsif o.revision_humana is not null then
    v_motivo := 'revision_' || o.revision_humana;
  elsif v_compra->>'estado' in ('compra_parcial_revision', 'compra_diferente_revision', 'compra_pendiente_confirmacion',
                                'vinculo_factura_anulada', 'vinculo_con_devolucion') then
    v_motivo := v_compra->>'estado';
  elsif v_clase = 'cotizacion_probable' then
    v_motivo := 'cotizacion_probable';
  elsif v_temp then
    v_motivo := 'restriccion_temporal';
  elsif v_tel is null then
    v_motivo := 'sin_telefono';
  elsif c.assigned_to is not null then
    v_motivo := 'asignado_vendedor';
  elsif exists (select 1 from public.crm_agente_acciones a where a.tenant_id = o.empresa
                 and a.conversation_id = any (v_chats) and a.decision = 'escalo'
                 and a.created_at >= o.momento_precio - interval '1 hour' and a.created_at <= v_ahora) then
    v_motivo := 'derivado_por_luna';
  elsif v_compra->>'estado' = 'pedido_pendiente' then
    v_motivo := 'pedido_pendiente';
  elsif v_ident->>'estado' = 'ambiguo' then
    v_motivo := 'identidad_ambigua';
  elsif v_compra->>'estado' = 'compra_probable' then
    v_motivo := 'compra_probable';
  elsif v_compra->>'estado' = 'no_verificable' then
    v_motivo := 'compra_no_verificable';
  elsif not public._crm_agente_plan_ok(o.empresa) then
    v_motivo := 'plan_inactivo';
  end if;

  if v_motivo is null and v_prod is not null then
    if exists (select 1 from public.productos p where p.id = v_prod and p.tenant_id = o.empresa) then
      v_stock := public.get_stock_actual(v_prod);
      if coalesce(v_stock, 0) <= 0 then v_motivo := 'producto_agotado'; end if;
    end if;
  end if;

  -- Consentimiento: canal WhatsApp, propósito seguimiento, sin negativa posterior.
  v_cons := luna_privada.consentimiento_vigente_277(o.empresa, v_tel, o.id, o.producto);
  if v_cons is not null then
    v_cons_estado := 'vigente';
  else
    v_conv := luna_privada.consentimiento_conversacion_277(o.empresa, o.chat, o.momento_precio);
    if v_conv is not null then
      insert into luna_privada.solicitudes_consentimiento_28 (empresa, oportunidad, chat, modo, msg_solicitud,
             msg_respuesta, clase_respuesta, creado, respondido_en)
      values (o.empresa, o.id, o.chat, 'observada', (v_conv->>'solicitud')::uuid, (v_conv->>'respuesta')::uuid,
              v_conv->>'clase', v_ahora, (v_conv->>'momento')::timestamptz)
      on conflict (oportunidad, msg_solicitud) where modo = 'observada' do nothing;
    end if;
    if v_conv->>'clase' = 'explicito' and v_tel is not null and not (v_no or v_canal or v_neg) then
      if (cfg->>'consentimiento_auto')::boolean and v_terminal is null then
        insert into luna_privada.consentimientos_27 (empresa, telefono, alcance, oportunidad, fuente, fuente_tipo,
               conversacion, msg_solicitud, msg_respuesta, clase_respuesta, registrado, vigente_hasta, cliente,
               canal, proposito)
        values (o.empresa, v_tel, 'cotizacion', o.id, 'Respuesta explícita del cliente en el chat', 'conversacion',
                o.chat, (v_conv->>'solicitud')::uuid, (v_conv->>'respuesta')::uuid, 'explicito', v_ahora,
                v_ahora + interval '30 days', v_cli, 'whatsapp', 'seguimiento_cotizacion')
        returning id into v_cons;
        v_cons_estado := 'vigente';
      else
        v_cons_estado := 'sugerido';
      end if;
    elsif v_conv->>'clase' = 'afirmativo' and not (v_no or v_canal or v_neg) then
      v_cons_estado := 'sugerido';            -- «sí» a la pregunta: lo confirma una persona
    elsif v_no or v_canal or v_neg or exists (select 1 from luna_privada.consentimientos_27 k where k.empresa = o.empresa
                   and k.telefono = v_tel and k.revocado_en is not null) then
      v_cons_estado := 'revocado';
    else
      v_cons_estado := 'ninguno';
    end if;
  end if;
  if v_motivo is null and v_cons is null then
    v_motivo := 'sin_consentimiento';
    -- Mecanismo de solicitud de permiso: en simulación solo se ANOTA lo que
    -- Luna preguntaría (texto fijo), nunca se envía.
    if v_terminal is null and v_modo = 'simulacion' and not p_reserva then
      insert into luna_privada.solicitudes_consentimiento_28 (empresa, oportunidad, chat, modo, texto, creado)
      values (o.empresa, o.id, o.chat, 'simulacion', cfg->>'propuesta_consentimiento', v_ahora)
      on conflict (oportunidad) where modo = 'simulacion' do nothing;
    end if;
  end if;

  if v_motivo is null then
    if exists (select 1 from luna_privada.intentos_27 i where i.empresa = o.empresa and i.estado <> 'cancelado'
                and i.id is distinct from v_propio
                and (i.oportunidad = o.id or i.precio_msg = o.precio_msg)) then
      v_motivo := 'duplicado_cotizacion';
    elsif exists (select 1 from luna_privada.intentos_27 i where i.empresa = o.empresa and i.estado <> 'cancelado'
                   and i.id is distinct from v_propio
                   and (i.telefono = v_tel or (v_cli is not null and i.cliente = v_cli) or i.chat = any (v_chats))
                   and i.reservado > v_ahora - make_interval(days => (cfg->>'dias_entre_cliente')::int))
       or (v_modo = 'simulacion' and exists (
             select 1 from luna_privada.oportunidades_27 x where x.empresa = o.empresa and x.id <> o.id
               and x.simulado_en is not null
               and (x.telefono = v_tel or (v_cli is not null and x.cliente = v_cli) or x.chat = any (v_chats))
               and x.simulado_en > v_ahora - make_interval(days => (cfg->>'dias_entre_cliente')::int))) then
      v_motivo := 'duplicado_cliente';
    end if;
  end if;

  v_loc := v_ahora at time zone 'America/Santo_Domingo';
  if v_motivo is null then
    v_hoy := date_trunc('day', v_loc) at time zone 'America/Santo_Domingo';
    if (select count(*) from luna_privada.intentos_27 i where i.empresa = o.empresa and i.estado <> 'cancelado'
          and i.id is distinct from v_propio and i.reservado >= v_hoy)
       + (case when v_modo = 'simulacion' then (select count(*) from luna_privada.oportunidades_27 x
              where x.empresa = o.empresa and x.id <> o.id and x.simulado_en >= v_hoy) else 0 end)
       >= (cfg->>'limite_diario')::int then
      v_motivo := 'limite_diario';
    end if;
  end if;

  if v_motivo is null and (cfg->>'pausa')::boolean then v_motivo := 'pausa'; end if;
  if v_motivo is null and o.pospuesto_hasta is not null and o.pospuesto_hasta > v_ahora then
    v_motivo := 'pospuesto';
  end if;
  if v_motivo is null and v_ahora - o.momento_precio < make_interval(hours => (cfg->>'horas_espera')::int) then
    v_motivo := 'antes_de_espera';
  end if;
  if v_motivo is null and not (cfg->'dias') @> to_jsonb(extract(isodow from v_loc)::int) then
    v_motivo := 'dia_no_permitido';
  end if;
  if v_motivo is null and (extract(hour from v_loc) < (cfg->>'hora_inicio')::int
                           or extract(hour from v_loc) >= (cfg->>'hora_fin')::int) then
    v_motivo := 'fuera_horario';
  end if;
  if v_motivo is null and v_modo = 'desactivado' then v_motivo := 'modo_desactivado'; end if;

  -- Mensaje final: SOLO biblioteca cerrada, validado tras insertar la pieza.
  v_construido := luna_privada.construir_mensaje_277(cfg, btrim(o.producto), o.mensaje_editado);
  v_mensaje := v_construido->>'mensaje';
  if v_motivo is null and not (luna_privada.validar_mensaje_28(v_mensaje,
       case when v_construido->>'plantilla_id' in ('P2', 'P4') or v_construido->>'plantilla' = 'producto'
            then btrim(o.producto) end)->>'ok')::boolean then
    v_motivo := 'supervisor';
  end if;
  v_apto := v_motivo is null;

  v_haprob := md5(concat_ws('|', o.id, o.precio_msg, o.chat, v_tel, v_cli, v_mensaje, v_cons,
                            coalesce(btrim(o.producto), ''), v_prod));
  v_aprob := case when v_modo in ('aprobacion', 'automatico')
                  then luna_privada.aprobacion_valida_277(o.id, v_haprob, v_modo, (cfg->>'version')::bigint) end;

  if p_reserva then
    v_estado := coalesce(v_terminal, o.estado);
  elsif v_terminal is not null then
    v_estado := v_terminal;
  elsif v_apto then
    if v_modo = 'simulacion' then
      v_estado := 'evaluado';
    elsif v_modo = 'aprobacion' then
      v_estado := case when v_aprob is not null then 'aprobado' else 'pendiente_aprobacion' end;
    elsif v_modo = 'automatico' then
      if v_aprob is null then
        insert into luna_privada.aprobaciones_27 (empresa, oportunidad, tipo, origen, creado, huella, mensaje,
               telefono, cliente, precio_msg, consentimiento_id, modo, config_version, vence)
        values (o.empresa, o.id, 'automatica', 'evaluacion_automatica', v_ahora, v_haprob, v_mensaje, v_tel, v_cli,
                o.precio_msg, v_cons, 'automatico', (cfg->>'version')::bigint,
                v_ahora + make_interval(hours => (cfg->>'aprobacion_horas')::int))
        returning id into v_aprob;
      end if;
      v_estado := 'aprobado';
    else
      v_estado := o.estado;
    end if;
  else
    v_estado := case
      when o.estado in ('nuevo', 'pospuesto') and v_motivo <> 'pospuesto' then 'evaluado'
      when o.estado = 'aprobado' and v_aprob is null
        then case when v_modo = 'aprobacion' then 'pendiente_aprobacion' else 'evaluado' end
      else o.estado end;
  end if;

  if not p_reserva then
    update luna_privada.aprobaciones_27 set revocada_en = v_ahora,
           revocada_motivo = case when v_terminal is not null then 'cierre_' || v_motivo else 'cambio_de_datos' end
     where oportunidad = o.id and revocada_en is null and usada_en is null
       and (v_terminal is not null or huella <> v_haprob);
  end if;

  if coalesce(o.motivo, '') is distinct from coalesce(v_motivo, 'apto') or o.estado <> v_estado then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
    values (o.empresa, o.id,
            case when v_apto then 'apto' when v_terminal is not null then 'cierre' else 'bloqueo' end,
            coalesce(v_motivo, 'apto'), jsonb_build_object('estado', v_estado, 'reserva', p_reserva));
  end if;
  if jsonb_array_length(v_construido->'rechazos') > 0
     and (o.supervisor->'rechazos') is distinct from (v_construido->'rechazos') then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
    values (o.empresa, o.id, 'supervisor', 'plantilla_rechazada', v_construido->'rechazos');
  end if;

  update luna_privada.oportunidades_27 x set
    telefono = v_tel,
    cliente = v_cli,
    ident = v_ident,
    compra = v_compra,
    compra_estado = v_compra->>'estado',
    decision = case when v_apto then 'apto' else 'bloqueado' end,
    motivo = coalesce(v_motivo, 'apto'),
    mensaje = v_mensaje,
    estado = v_estado,
    apto_alguna_vez = x.apto_alguna_vez or v_apto,
    simulado_en = case when v_apto and v_modo = 'simulacion' and not p_reserva
                       then coalesce(x.simulado_en, v_ahora) else x.simulado_en end,
    resultado = coalesce(x.resultado, v_resultado),
    resultado_en = case when x.resultado is null and v_resultado is not null then v_ahora else x.resultado_en end,
    huella = v_huella,
    evaluado_en = v_ahora,
    ventana_hasta = v_ventana,
    producto_id = coalesce(x.producto_id, v_prod),
    consentimiento = v_cons_estado,
    consentimiento_id = v_cons,
    aprobacion_id = v_aprob,
    huella_aprobacion = v_haprob,
    supervisor = v_construido,
    clase_cotizacion = v_clase
  where x.id = o.id;

  return jsonb_build_object('apto', v_apto, 'motivo', coalesce(v_motivo, 'apto'), 'estado', v_estado,
    'mensaje', v_mensaje, 'telefono', v_tel, 'cliente', v_cli, 'huella_aprobacion', v_haprob,
    'aprobacion', v_aprob, 'consentimiento', v_cons, 'modo', v_modo, 'version', (cfg->>'version')::bigint,
    'aprobacion_horas', (cfg->>'aprobacion_horas')::int, 'plantilla_id', v_construido->>'plantilla_id');
end $$;

-- ── 8. Evaluación periódica: la ficha del CRM también pasa por las clases ─
create or replace function luna_privada.evaluar_27() returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  e record;
  o record;
  n int := 0;
  nuevas int := 0;
  vinculadas int := 0;
  k int;
  det jsonb;
  v_ahora timestamptz := luna_privada.ahora();
begin
  if not pg_try_advisory_xact_lock(hashtext('luna-27-evaluar')) then
    return jsonb_build_object('ocupado', true);
  end if;
  perform luna_privada.liberar_reservas_277();
  det := luna_privada.detectar_277();
  for e in
    select c.empresa from luna_privada.config_27 c
      join public.config_empresa ce on ce.tenant_id = c.empresa and ce.feat_seguimiento_auto
      join public.crm_ia_config ia on ia.tenant_id = c.empresa and ia.modo = 'luna'
     where c.modo <> 'desactivado'
  loop
    perform pg_advisory_xact_lock(hashtextextended(e.empresa::text, 27));
    update luna_privada.oportunidades_27 op set ficha = s.id, ficha_vinculada_en = v_ahora
      from public.crm_seguimiento s
      join lateral (
        select m.id from public.sales_messages m
         where m.tenant_id = s.tenant_id and m.conversation_id = s.conversation_id
           and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
           and public.crm_texto_es_precio(m.message_text)
           and coalesce(m.enviado_en, m.created_at) <= s.creado_en
         order by coalesce(m.enviado_en, m.created_at) desc, m.created_at desc, m.id
         limit 1) p on true
     where s.tenant_id = e.empresa and s.creado_por = 'auto' and s.estado = 'precio_enviado'
       and op.empresa = e.empresa and op.precio_msg = p.id and op.ficha is null
       and not exists (select 1 from luna_privada.oportunidades_27 x where x.empresa = e.empresa and x.ficha = s.id);
    get diagnostics k = row_count;
    vinculadas := vinculadas + k;
    -- Ficha nueva: solo si su mensaje de precio es una cotización (confirmada
    -- o probable). «Factura pagada por RD$ 500» o «428» sueltos ya no crean nada.
    insert into luna_privada.oportunidades_27 (empresa, ficha, chat, precio_msg, momento_precio, producto,
                                               origen, detectado_en, clase_cotizacion)
    select s.tenant_id, s.id, s.conversation_id, p.id, p.momento,
           luna_privada.pieza_de_precio(p.id, s.tenant_id), 'ficha', v_ahora, p.clase
      from public.crm_seguimiento s
      join lateral (
        select m.id, coalesce(m.enviado_en, m.created_at) momento, luna_privada.clase_cotizacion_msg_281(m.id) clase
          from public.sales_messages m
         where m.tenant_id = s.tenant_id and m.conversation_id = s.conversation_id
           and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
           and public.crm_texto_es_precio(m.message_text)
           and coalesce(m.enviado_en, m.created_at) <= s.creado_en
         order by coalesce(m.enviado_en, m.created_at) desc, m.created_at desc, m.id
         limit 1) p on true
     where s.tenant_id = e.empresa and s.creado_por = 'auto' and s.estado = 'precio_enviado'
       and s.conversation_id is not null
       and p.clase in ('cotizacion_confirmada', 'cotizacion_probable')
       and not exists (select 1 from luna_privada.oportunidades_27 x where x.empresa = e.empresa and x.ficha = s.id)
    on conflict do nothing;
    get diagnostics k = row_count;
    nuevas := nuevas + k;
    for o in
      select id from luna_privada.oportunidades_27
       where empresa = e.empresa and estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto')
       order by momento_precio, id
    loop
      perform luna_privada.evaluar_una_27(o.id, false);
      n := n + 1;
    end loop;
  end loop;
  return jsonb_build_object('evaluadas', n, 'nuevas', nuevas, 'fichas_vinculadas', vinculadas,
                            'nuevas_desde_mensaje', det->'nuevas_desde_mensaje', 'revocaciones', det->'revocaciones');
end $$;

-- ── 9. Última verificación antes de transmitir (+ biblioteca cerrada) ────
create or replace function public.luna27_preparar(p_llave uuid, p_intento uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  i luna_privada.intentos_27%rowtype;
  o luna_privada.oportunidades_27%rowtype;
  a luna_privada.aprobaciones_27%rowtype;
  r jsonb;
  c record;
  v_cfg luna_privada.config_27%rowtype;
  v_motivo text := null;
  v_ahora timestamptz;
begin
  perform luna_privada.validar_llave(p_llave);
  select * into i from luna_privada.intentos_27 where id = p_intento;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  perform pg_advisory_xact_lock(hashtextextended(i.empresa::text, 27));
  select * into v_cfg from luna_privada.config_27 where empresa = i.empresa for share;
  select * into i from luna_privada.intentos_27 where id = p_intento for update;
  v_ahora := luna_privada.ahora();
  if i.estado <> 'reservado' then
    return jsonb_build_object('ok', false, 'motivo', 'estado_' || i.estado);
  end if;
  select * into o from luna_privada.oportunidades_27 where id = i.oportunidad;
  select * into a from luna_privada.aprobaciones_27 where id = i.aprobacion_id;
  if not luna_privada.envio_permitido(i.empresa) then
    v_motivo := case when v_cfg.pausa then 'pausa' when not v_cfg.envio_real_autorizado then 'envio_no_autorizado'
                     else 'modo_' || v_cfg.modo end;
  elsif a.id is null or a.revocada_en is not null then
    v_motivo := 'aprobacion_revocada';
  elsif a.vence <= v_ahora then
    v_motivo := 'aprobacion_vencida';
  elsif a.modo <> v_cfg.modo or a.config_version <> v_cfg.version then
    v_motivo := 'aprobacion_de_otra_configuracion';
  elsif v_cfg.modo = 'aprobacion' and a.tipo <> 'humana' then
    v_motivo := 'sin_aprobacion_humana';
  elsif not (luna_privada.validar_mensaje_28(i.texto, o.producto)->>'ok')::boolean then
    v_motivo := 'plantilla_no_autorizada';
  else
    r := luna_privada.evaluar_una_27(o.id, true);
    if not coalesce((r->>'apto')::boolean, false) then
      v_motivo := r->>'motivo';
    elsif r->>'huella_aprobacion' is distinct from a.huella then
      v_motivo := 'cambio_despues_de_aprobar';
    elsif r->>'mensaje' is distinct from i.texto or r->>'telefono' is distinct from i.telefono then
      v_motivo := 'mensaje_o_destinatario_cambio';
    elsif not (luna_privada.supervisor_277(i.texto,
                 case when o.producto is not null and position(btrim(o.producto) in i.texto) > 0
                      then btrim(o.producto) end)->>'ok')::boolean then
      v_motivo := 'supervisor';
    end if;
  end if;

  if v_motivo is not null then
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = v_motivo, cerrado = v_ahora
     where id = i.id;
    update luna_privada.oportunidades_27 x
       set estado = case when x.estado = 'reservado'
                         then case when v_cfg.modo = 'aprobacion' then 'pendiente_aprobacion' else 'evaluado' end
                         else x.estado end,
           aprobacion_id = null, huella = null
     where x.id = o.id;
    update luna_privada.aprobaciones_27 set revocada_en = v_ahora, revocada_motivo = 'cancelada_' || v_motivo
     where id = a.id and revocada_en is null;
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
    values (i.empresa, o.id, 'cancelacion', v_motivo, jsonb_build_object('intento', i.id));
    perform luna_privada.evaluar_una_27(o.id, false);
    return jsonb_build_object('ok', false, 'motivo', v_motivo);
  end if;

  update luna_privada.intentos_27 set estado = 'transmitiendo', transmitido_en = v_ahora where id = i.id;
  update luna_privada.aprobaciones_27 set usada_en = v_ahora, intento = i.id where id = a.id;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  values (i.empresa, o.id, 'transmision', 'preparado', jsonb_build_object('intento', i.id, 'aprobacion', a.id));
  select * into c from public.sales_conversations where id = i.chat and tenant_id = i.empresa;
  return jsonb_build_object('ok', true, 'intento', i.id, 'texto', i.texto,
    'conversacion', c.metadata->>'zernio_conversation_id', 'cuenta', c.metadata->>'zernio_account_id');
end $$;

-- ── 10. Administrador ────────────────────────────────────────────────────
-- Las plantillas que escriba la empresa se GUARDAN como propuesta pendiente
-- (no se usan en automático durante el piloto). El resto, igual que 2.7.7.
create or replace function public.luna27_config_guardar(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  u uuid := auth.uid();
  v_dias int[];
  v_txt text;
  v_k text;
begin
  if p ? 'envio_real_autorizado' then
    raise exception 'El envío real no se autoriza desde la aplicación' using errcode = '42501';
  end if;
  if p ? 'consentimiento_auto' or p ? 'deteccion_desde' or p ? 'version' or p ? 'solo_plantillas_sistema'
     or p ? 'revocacion_desde' then
    raise exception 'Ese ajuste no se cambia desde la aplicación' using errcode = '42501';
  end if;
  if p ? 'modo' and p->>'modo' not in ('desactivado', 'simulacion', 'aprobacion', 'automatico') then
    raise exception 'Modo inválido';
  end if;
  if nullif(p->>'plantilla_general', '') is not null and not luna_privada.plantilla_ok(p->>'plantilla_general', false) then
    raise exception 'Plantilla general rechazada por el supervisor: %',
      luna_privada.supervisor_277(p->>'plantilla_general', null)->'motivos';
  end if;
  if nullif(p->>'plantilla_producto', '') is not null and not luna_privada.plantilla_ok(p->>'plantilla_producto', true) then
    raise exception 'Plantilla de producto rechazada: debe llevar {pieza} una vez y pasar el supervisor (%)',
      luna_privada.supervisor_277(replace(p->>'plantilla_producto', '{pieza}', 'la pieza'), null)->'motivos';
  end if;
  if p ? 'dias' then
    select array_agg(distinct x::int order by x::int) into v_dias
      from jsonb_array_elements_text(p->'dias') x where x ~ '^[1-7]$';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(t::text, 27));
  insert into luna_privada.config_27 (empresa) values (t) on conflict do nothing;
  update luna_privada.config_27 set
    modo = coalesce(p->>'modo', modo),
    horas_espera = coalesce((p->>'horas_espera')::int, horas_espera),
    hora_inicio = coalesce((p->>'hora_inicio')::int, hora_inicio),
    hora_fin = coalesce((p->>'hora_fin')::int, hora_fin),
    dias = case when p ? 'dias' then coalesce(v_dias, '{1,2,3,4,5,6}') else config_27.dias end,
    dias_entre_cliente = coalesce((p->>'dias_entre_cliente')::int, dias_entre_cliente),
    limite_diario = coalesce((p->>'limite_diario')::int, limite_diario),
    aprobacion_horas = coalesce((p->>'aprobacion_horas')::int, aprobacion_horas),
    margen_ventana_min = coalesce((p->>'margen_ventana_min')::int, margen_ventana_min),
    plantilla_general = case when p ? 'plantilla_general' then nullif(btrim(p->>'plantilla_general'), '') else plantilla_general end,
    plantilla_producto = case when p ? 'plantilla_producto' then nullif(btrim(p->>'plantilla_producto'), '') else plantilla_producto end,
    actualizado_por = u, actualizado_en = now()
  where empresa = t;
  -- Propuesta de plantilla de la empresa: pendiente de aprobación explícita.
  foreach v_k in array array['plantilla_general', 'plantilla_producto'] loop
    v_txt := nullif(btrim(coalesce(p->>v_k, '')), '');
    if v_txt is not null and not exists (select 1 from luna_privada.plantillas_28 where empresa = t and texto = v_txt) then
      insert into luna_privada.plantillas_28 (id, version, texto, variables, estado, origen, empresa, creado, creado_por, nota)
      values ('E' || upper(substr(md5(t::text || v_txt), 1, 7)), 1, v_txt,
              case when position('{pieza}' in v_txt) > 0 then '{pieza}'::text[] else '{}'::text[] end,
              'pendiente', 'empresa', t, luna_privada.ahora(), u, 'Propuesta desde el administrador (' || v_k || ')')
      on conflict (id, version) do nothing;
    end if;
  end loop;
  insert into luna_privada.eventos_27 (empresa, tipo, motivo, usuario, datos)
  values (t, 'config', p->>'modo', u, p - 'plantilla_general' - 'plantilla_producto');
  return luna_privada.cfg_27(t);
end $$;

create or replace function public.luna27_accion(p_oportunidad uuid, p_accion text, p_datos jsonb default '{}')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  u uuid := auth.uid();
  o luna_privada.oportunidades_27%rowtype;
  abiertos text[] := array['nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto'];
  cli uuid;
  hasta timestamptz;
  txt text;
  r jsonb;
  v_ahora timestamptz := luna_privada.ahora();
  v_cfg jsonb;
  v_fac uuid;
  v_prods uuid[];
  v_comp uuid[];
  v_clase text;
  v_dias int;
  v_val jsonb;
  v_canal text;
  v_prop text;
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 27));
  select * into o from luna_privada.oportunidades_27 where id = p_oportunidad and empresa = t for update;
  if not found then raise exception 'No existe en esta empresa' using errcode = '42501'; end if;
  v_cfg := luna_privada.cfg_27(t);

  case p_accion
  when 'aprobar' then
    if v_cfg->>'modo' not in ('aprobacion', 'automatico') then
      raise exception 'En modo % no se aprueba: cambie a aprobación manual', v_cfg->>'modo';
    end if;
    if o.estado not in ('pendiente_aprobacion', 'evaluado') then
      raise exception 'Solo se aprueba lo que está pendiente (estado actual: %)', o.estado;
    end if;
    r := luna_privada.evaluar_una_27(o.id, false);
    if not coalesce((r->>'apto')::boolean, false) then
      raise exception 'No se puede aprobar: %', r->>'motivo';
    end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'reemplazada');
    insert into luna_privada.aprobaciones_27 (empresa, oportunidad, tipo, origen, usuario, creado, huella, mensaje,
           telefono, cliente, precio_msg, consentimiento_id, alcance, modo, config_version, vence)
    values (t, o.id, 'humana', 'bandeja', u, v_ahora, r->>'huella_aprobacion', r->>'mensaje', r->>'telefono',
            nullif(r->>'cliente', '')::uuid, o.precio_msg, nullif(r->>'consentimiento', '')::uuid, 'oportunidad',
            r->>'modo', (r->>'version')::bigint, v_ahora + make_interval(hours => (v_cfg->>'aprobacion_horas')::int));
    update luna_privada.oportunidades_27 set decidido_por = u, decidido_en = v_ahora where id = o.id;
  when 'revocar_aprobacion' then
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'revocada_por_persona');
    update luna_privada.oportunidades_27 set estado = case when estado = 'aprobado' then 'pendiente_aprobacion' else estado end,
           aprobacion_id = null where id = o.id;
  when 'rechazar' then
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'rechazada');
    update luna_privada.oportunidades_27 set estado = 'rechazado', decidido_por = u, decidido_en = v_ahora,
           nota = left(p_datos->>'nota', 300) where id = o.id;
  when 'editar' then
    -- 2.8.1: se elige una plantilla APROBADA (P1–P4) o se escribe un texto que
    -- sea exactamente una de ellas. Lo demás se rechaza (no se salta nada).
    txt := case when nullif(p_datos->>'plantilla', '') is not null
                then luna_privada.render_plantilla_28(p_datos->>'plantilla',
                       coalesce(nullif(btrim(p_datos->>'pieza'), ''), o.producto))
                else btrim(coalesce(p_datos->>'mensaje', '')) end;
    v_val := luna_privada.validar_mensaje_28(txt, coalesce(nullif(btrim(p_datos->>'pieza'), ''), o.producto));
    if txt is null or not (v_val->>'ok')::boolean then
      raise exception 'Mensaje rechazado: durante el piloto solo se usan las plantillas aprobadas (%)', v_val->'motivos';
    end if;
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'mensaje_editado');
    update luna_privada.oportunidades_27 set mensaje_editado = txt,
           estado = case when estado = 'aprobado' then 'pendiente_aprobacion' else estado end where id = o.id;
  when 'posponer' then
    hasta := (p_datos->>'hasta')::timestamptz;
    if hasta is null or hasta <= v_ahora or hasta > v_ahora + interval '7 days' then
      raise exception 'Posponer hasta una fecha dentro de los próximos 7 días';
    end if;
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'pospuesta');
    update luna_privada.oportunidades_27 set estado = 'pospuesto', pospuesto_hasta = hasta where id = o.id;
  when 'comprado' then
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'comprado');
    update luna_privada.oportunidades_27 set estado = 'comprado', resultado = 'compro', resultado_en = v_ahora,
           decidido_por = u, decidido_en = v_ahora where id = o.id and estado = any (abiertos);
    update public.crm_seguimiento set estado = 'comprado', actualizado_en = now()
     where id = o.ficha and tenant_id = t and estado = 'precio_enviado';
  when 'verificar_sin_compra' then
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    update luna_privada.oportunidades_27 set verificado_sin_compra = v_ahora, huella = null, revision_humana = null,
           nota = left(coalesce(p_datos->>'nota', 'Verificado sin compra'), 300) where id = o.id;
  when 'reactivar' then
    -- Tras anular un vínculo o una factura: solo una persona vuelve a habilitar el contacto.
    if o.revision_humana is null then raise exception 'No está en revisión'; end if;
    if length(btrim(coalesce(p_datos->>'nota', ''))) < 5 then raise exception 'Indique por qué se reactiva'; end if;
    update luna_privada.oportunidades_27 set revision_humana = null, huella = null,
           nota = left(p_datos->>'nota', 300) where id = o.id;
  when 'vincular' then
    cli := (p_datos->>'cliente_id')::uuid;
    if o.telefono is null then raise exception 'Sin teléfono no se puede vincular'; end if;
    if not exists (select 1 from public.clientes k where k.id = cli and k.tenant_id = t) then
      raise exception 'Ese cliente no es de esta empresa' using errcode = '42501';
    end if;
    update luna_privada.vinculos_27 set anulado_por = u, anulado_en = v_ahora
     where empresa = t and telefono = o.telefono and anulado_en is null;
    insert into luna_privada.vinculos_27 (empresa, telefono, cliente_id, fuente, nota, creado_por, creado)
    values (t, o.telefono, cli, 'manual', left(p_datos->>'nota', 300), u, v_ahora);
    update luna_privada.oportunidades_27 set huella = null where empresa = t and telefono = o.telefono;
  when 'desvincular' then
    update luna_privada.vinculos_27 set anulado_por = u, anulado_en = v_ahora
     where empresa = t and telefono = o.telefono and anulado_en is null;
    update luna_privada.oportunidades_27 set huella = null where empresa = t and telefono = o.telefono;
  when 'vincular_venta' then
    v_fac := (p_datos->>'factura_id')::uuid;
    if not exists (select 1 from public.facturas f where f.id = v_fac and f.tenant_id = t
                    and upper(coalesce(f.estado, '')) not like 'ANULAD%') then
      raise exception 'Esa factura no es de esta empresa o está anulada' using errcode = '42501';
    end if;
    if (select f.fecha from public.facturas f where f.id = v_fac) < (o.momento_precio at time zone 'America/Santo_Domingo')::date then
      raise exception 'La factura es anterior a la cotización';
    end if;
    v_prods := luna_privada.productos_cotizados_277(o.id);
    select array_agg(distinct d.producto_id) into v_comp from public.facturas_detalle d
     where d.factura_id = v_fac and d.tenant_id = t and d.producto_id is not null;
    v_clase := case
      when p_datos->>'clase' = 'equivalente' then 'equivalente'
      when v_prods is null then coalesce(nullif(p_datos->>'clase', ''), 'pendiente')
      when v_prods <@ coalesce(v_comp, '{}') then 'confirmada'
      when v_prods && coalesce(v_comp, '{}') then 'parcial'
      else 'distinta' end;
    if v_clase not in ('confirmada', 'parcial', 'distinta', 'pendiente', 'equivalente') then raise exception 'Clase inválida'; end if;
    insert into luna_privada.vinculos_venta_27 (empresa, oportunidad, factura_id, clase, nota, creado_por, creado)
    values (t, o.id, v_fac, v_clase, left(p_datos->>'nota', 300), u, v_ahora)
    on conflict do nothing;
    update luna_privada.oportunidades_27 set huella = null where id = o.id;
  when 'desvincular_venta' then
    update luna_privada.vinculos_venta_27 set anulado_por = u, anulado_en = v_ahora,
           anulado_motivo = left(coalesce(p_datos->>'motivo', 'Vínculo incorrecto'), 200)
     where oportunidad = o.id and empresa = t and anulado_en is null
       and (p_datos->>'factura_id' is null or factura_id = (p_datos->>'factura_id')::uuid);
    -- 2.8.2: deshacer un vínculo NO reactiva el seguimiento: queda en revisión
    -- humana hasta que una persona lo reactive o verifique.
    if o.estado = 'comprado' and o.compra->>'fuente' = 'vinculo_venta' then
      update luna_privada.oportunidades_27 set estado = 'evaluado', resultado = null, resultado_en = null, huella = null,
             revision_humana = 'vinculo_anulado' where id = o.id;
    else
      update luna_privada.oportunidades_27 set huella = null, revision_humana = 'vinculo_anulado' where id = o.id;
    end if;
  when 'excluir' then
    if o.telefono is null then raise exception 'Sin teléfono no se puede excluir por número'; end if;
    insert into public.crm_no_seguir (tenant_id, nombre, telefono, motivo, creado_por)
    select t, (select nullif(btrim(c.customer_name), '') from public.sales_conversations c where c.id = o.chat),
           o.telefono, coalesce(left(p_datos->>'motivo', 200), 'Excluido de seguimientos de Luna'), 'luna_27:' || u
     where not exists (select 1 from public.crm_no_seguir n where n.tenant_id = t
                        and luna_privada.tel_rd(n.telefono) = o.telefono);
    update luna_privada.consentimientos_27 set revocado_por = u, revocado_en = v_ahora,
           revocado_motivo = 'exclusion_permanente'
     where empresa = t and telefono = o.telefono and revocado_en is null;
    perform luna_privada.revocar_aprobaciones_277(t, x.id, 'excluido')
       from luna_privada.oportunidades_27 x where x.empresa = t and x.telefono = o.telefono;
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'excluido', cerrado = v_ahora
     where empresa = t and telefono = o.telefono and estado = 'reservado';
    update luna_privada.oportunidades_27 set estado = 'excluido', motivo = 'excluido'
     where empresa = t and telefono = o.telefono and (estado = any (abiertos) or estado = 'reservado')
       and not exists (select 1 from luna_privada.intentos_27 i where i.oportunidad = oportunidades_27.id
                        and i.estado in ('transmitiendo', 'enviado', 'incierto'));
  when 'derivar' then
    if o.estado <> all (abiertos) then raise exception 'Ya no está abierta'; end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'derivada');
    update luna_privada.oportunidades_27 set estado = 'derivado', decidido_por = u, decidido_en = v_ahora where id = o.id;
    update public.crm_seguimiento set prioridad = 'alta',
           proxima_accion = 'Luna lo pasó a un vendedor: contáctelo personalmente.', actualizado_en = now()
     where id = o.ficha and tenant_id = t;
  when 'consentimiento' then
    if o.telefono is null then raise exception 'Sin teléfono no hay consentimiento que registrar'; end if;
    if length(btrim(coalesce(p_datos->>'fuente', ''))) < 5 then
      raise exception 'Indique cómo dio el cliente su autorización';
    end if;
    v_canal := coalesce(nullif(p_datos->>'canal', ''), 'whatsapp');
    v_prop := coalesce(nullif(p_datos->>'proposito', ''), 'seguimiento_cotizacion');
    if v_canal not in ('whatsapp', 'llamada') then raise exception 'Canal inválido'; end if;
    if v_prop not in ('seguimiento_cotizacion', 'promociones') then raise exception 'Propósito inválido'; end if;
    v_dias := least(greatest(coalesce((p_datos->>'vigencia_dias')::int, 30), 1), 180);
    insert into luna_privada.consentimientos_27 (empresa, telefono, alcance, oportunidad, pieza, fuente, fuente_tipo,
           registrado_por, registrado, vigente_hasta, cliente, conversacion, msg_solicitud, msg_respuesta, clase_respuesta,
           canal, proposito)
    values (t, o.telefono,
            case p_datos->>'alcance' when 'general' then 'general' when 'pieza' then 'pieza' else 'cotizacion' end,
            case when coalesce(p_datos->>'alcance', 'cotizacion') = 'cotizacion' then o.id end,
            case when p_datos->>'alcance' = 'pieza' then coalesce(nullif(btrim(p_datos->>'pieza'), ''), o.producto) end,
            left(p_datos->>'fuente', 300), 'manual', u, v_ahora,
            case when p_datos->>'alcance' = 'general' and p_datos->>'vigencia_dias' is null then null
                 else v_ahora + make_interval(days => v_dias) end,
            o.cliente, o.chat,
            nullif(p_datos->>'msg_solicitud', '')::uuid, nullif(p_datos->>'msg_respuesta', '')::uuid,
            nullif(p_datos->>'clase', ''), v_canal, v_prop);
  when 'revocar_consentimiento' then
    update luna_privada.consentimientos_27 set revocado_por = u, revocado_en = v_ahora,
           revocado_motivo = left(coalesce(p_datos->>'motivo', 'Revocado por una persona'), 200)
     where empresa = t and telefono = o.telefono and revocado_en is null;
    perform luna_privada.revocar_aprobaciones_277(t, x.id, 'consentimiento_revocado')
       from luna_privada.oportunidades_27 x where x.empresa = t and x.telefono = o.telefono;
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'consentimiento_revocado', cerrado = v_ahora
     where empresa = t and telefono = o.telefono and estado = 'reservado';
  else
    raise exception 'Acción desconocida: %', p_accion;
  end case;

  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'accion', p_accion, u, p_datos - 'mensaje');
  if p_accion not in ('rechazar', 'comprado', 'excluir', 'derivar', 'aprobar') then
    perform luna_privada.evaluar_una_27(o.id, false);
  elsif p_accion = 'aprobar' then
    perform luna_privada.evaluar_una_27(o.id, false);
  end if;
  return (select jsonb_build_object('estado', estado, 'motivo', motivo, 'decision', decision,
                                    'aprobacion', aprobacion_id)
            from luna_privada.oportunidades_27 where id = o.id);
end $$;

-- Aprobar una plantilla propuesta por la empresa (queda registrada; durante
-- el piloto el envío automático sigue usando solo las del sistema).
create or replace function public.luna28_plantilla_aprobar(p_id text, p_version int) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  p luna_privada.plantillas_28%rowtype;
begin
  select * into p from luna_privada.plantillas_28 where id = p_id and version = p_version and empresa = t for update;
  if not found then raise exception 'No existe en esta empresa' using errcode = '42501'; end if;
  if not luna_privada.plantilla_ok(p.texto, p.variables <> '{}') then
    raise exception 'El supervisor rechaza esta plantilla';
  end if;
  update luna_privada.plantillas_28 set estado = 'aprobada', aprobado_por = auth.uid()::text, aprobado_en = luna_privada.ahora()
   where id = p_id and version = p_version;
  insert into luna_privada.eventos_27 (empresa, tipo, motivo, usuario, datos)
  values (t, 'plantilla', 'aprobada', auth.uid(), jsonb_build_object('id', p_id, 'version', p_version));
  return jsonb_build_object('id', p_id, 'version', p_version, 'estado', 'aprobada',
    'en_uso_automatico', false, 'nota', 'Durante el piloto el envío automático usa solo las plantillas del sistema.');
end $$;

-- ── 11. Caja (2.8.2) ─────────────────────────────────────────────────────
-- Usuario de la empresa activa Y bandera encendida (por SQL). Nada de esto
-- crea, edita ni vuelve a guardar facturas, inventario, caja o cuentas.
create or replace function luna_privada.caja_28() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  t uuid := public.get_user_tenant();
  u uuid := auth.uid();
begin
  if t is null or u is null or not (
       exists (select 1 from public.profiles where id = u and tenant_id = t)
    or exists (select 1 from public.usuarios_empresas where user_id = u and tenant_id = t)) then
    raise exception 'Usuario sin acceso a esta empresa' using errcode = '42501';
  end if;
  if not coalesce((select ce.feat_luna_vinculacion_caja from public.config_empresa ce where ce.tenant_id = t), false) then
    raise exception 'La vinculación de WhatsApp en caja no está activa en esta empresa' using errcode = '42501';
  end if;
  return t;
end $$;

create or replace function public.luna28_caja_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t uuid := public.get_user_tenant();
begin
  return jsonb_build_object('activa', t is not null and auth.uid() is not null
    and coalesce((select ce.feat_luna_vinculacion_caja from public.config_empresa ce where ce.tenant_id = t), false));
end $$;

-- Código corto de una oportunidad (6 caracteres, para dictar en caja).
create or replace function luna_privada.codigo_corto_28(p uuid) returns text
language sql immutable set search_path = '' as $$ select upper(substr(replace(p::text, '-', ''), 1, 6)) $$;

-- Ficha de caja de una cotización: SIN conversación, teléfono oculto, precio
-- histórico solo informativo.
create or replace function luna_privada.ficha_caja_28(o luna_privada.oportunidades_27) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'oportunidad', o.id,
    'codigo', luna_privada.codigo_corto_28(o.id),
    'nombre', coalesce((select k.nombre from public.clientes k where k.id = o.cliente and k.tenant_id = o.empresa),
                       (select nullif(btrim(c.customer_name), '') from public.sales_conversations c
                         where c.id = o.chat and c.tenant_id = o.empresa)),
    'telefono', luna_privada.tel_oculto(o.telefono),
    'fecha', o.momento_precio,
    'producto', o.producto,
    'productos', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'codigo', p.codigo, 'descripcion', p.descripcion)
                             order by p.descripcion)
                           from public.productos p
                          where p.tenant_id = o.empresa and p.id = any (luna_privada.productos_cotizados_277(o.id))), '[]'::jsonb),
    'cantidad', null,
    'precio_cotizado', (select substring(m.message_text from '(?:RD\s*\$\s*)?[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{2})?|(?:RD\s*\$\s*)?[0-9]{3,6}')
                          from public.sales_messages m where m.id = o.precio_msg and m.tenant_id = o.empresa),
    'precio_nota', 'Precio del chat: solo informativo. Se factura al precio actual.',
    'cotizador', coalesce(o.cotizador, 'luna'),
    'estado', o.estado,
    'clase', o.clase_cotizacion,
    'seleccionada', exists (select 1 from luna_privada.vinculos_caja_28 k where k.oportunidad = o.id
                             and (k.estado = 'fallo' or (k.estado = 'seleccionada' and k.vence > luna_privada.ahora()))))
$$;

create or replace function public.luna28_caja_buscar(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t uuid := luna_privada.caja_28();
  v_tel text := luna_privada.tel_rd(p->>'telefono');
  v_ult text := regexp_replace(coalesce(p->>'ultimos', ''), '[^0-9]', '', 'g');
  v_cod text := upper(regexp_replace(coalesce(p->>'codigo', ''), '[^0-9a-fA-F]', '', 'g'));
  v_sol text := lower(regexp_replace(coalesce(p->>'solicitud', ''), '[^0-9a-fA-F-]', '', 'g'));
  v_cli uuid := nullif(p->>'cliente_id', '')::uuid;
  v_metodo text;
  v_lista jsonb;
begin
  if v_tel is null and nullif(p->>'telefono', '') is not null and length(regexp_replace(p->>'telefono', '[^0-9]', '', 'g')) between 4 and 7 then
    v_ult := regexp_replace(p->>'telefono', '[^0-9]', '', 'g');
  end if;
  if v_sol <> '' then
    select luna_privada.tel_rd(coalesce(q.phone_normalized, q.cliente_telefono)) into v_tel
      from public.solicitudes_clientes q where q.tenant_id = t and q.id::text like v_sol || '%'
     order by q.created_at desc limit 1;
    v_metodo := 'solicitud';
    if v_tel is null then return jsonb_build_object('metodo', v_metodo, 'resultados', '[]'::jsonb, 'solo_candidatos', false); end if;
  end if;
  v_metodo := coalesce(v_metodo, case when v_tel is not null then 'telefono' when length(v_ult) >= 4 then 'ultimos_digitos'
                                      when length(v_cod) >= 4 then 'codigo' when v_cli is not null then 'cliente'
                                      when coalesce((p->>'pendientes')::boolean, false) then 'lista' end);
  if v_metodo is null then raise exception 'Escriba el teléfono, los últimos 4 dígitos o el código de la cotización'; end if;
  if v_metodo = 'ultimos_digitos' and length(v_ult) > 7 then raise exception 'Últimos dígitos: de 4 a 7'; end if;
  if v_cli is not null and not exists (select 1 from public.clientes k where k.id = v_cli and k.tenant_id = t) then
    raise exception 'Ese cliente no es de esta empresa' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(luna_privada.ficha_caja_28(o) order by o.momento_precio desc), '[]'::jsonb) into v_lista
    from (select o.* from luna_privada.oportunidades_27 o
           where o.empresa = t
             and o.momento_precio > luna_privada.ahora() - interval '30 days'
             and o.estado not in ('excluido', 'rechazado')
             and not exists (select 1 from luna_privada.vinculos_caja_28 k where k.oportunidad = o.id and k.estado = 'vinculada')
             and case v_metodo
                   when 'telefono' then o.telefono = v_tel
                   when 'solicitud' then o.telefono = v_tel
                   when 'ultimos_digitos' then right(o.telefono, length(v_ult)) = v_ult
                   when 'codigo' then luna_privada.codigo_corto_28(o.id) like v_cod || '%'
                   when 'cliente' then o.cliente = v_cli
                   else o.estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'vencido')
                 end
           order by o.momento_precio desc limit 20) o;
  return jsonb_build_object('metodo', v_metodo, 'resultados', v_lista,
    -- Por últimos dígitos solo hay CANDIDATOS: el cajero debe confirmar con el cliente.
    'solo_candidatos', v_metodo in ('ultimos_digitos', 'lista'));
end $$;

create or replace function public.luna28_caja_seleccionar(p_oportunidad uuid, p_metodo text, p_caja text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.caja_28();
  u uuid := auth.uid();
  o luna_privada.oportunidades_27%rowtype;
  k luna_privada.vinculos_caja_28%rowtype;
  v_ahora timestamptz := luna_privada.ahora();
begin
  if p_metodo not in ('telefono', 'ultimos_digitos', 'codigo', 'solicitud', 'cliente', 'lista') then
    raise exception 'Método inválido';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_oportunidad::text, 28));
  select * into o from luna_privada.oportunidades_27 where id = p_oportunidad and empresa = t;
  if not found then raise exception 'Esa cotización no es de esta empresa' using errcode = '42501'; end if;
  update luna_privada.vinculos_caja_28 set estado = 'expirada'
   where oportunidad = o.id and estado = 'seleccionada' and vence <= v_ahora;
  select * into k from luna_privada.vinculos_caja_28 where oportunidad = o.id and estado in ('seleccionada', 'fallo');
  if found then
    if k.usuario = u and k.estado = 'seleccionada' then
      return jsonb_build_object('seleccion', k.id, 'repetida', true, 'vence', k.vence);
    end if;
    raise exception 'Otra caja ya tiene seleccionada esta cotización' using errcode = '55P03';
  end if;
  insert into luna_privada.vinculos_caja_28 (empresa, oportunidad, usuario, caja, metodo, creado, vence)
  values (t, o.id, u, left(p_caja, 80), p_metodo, v_ahora, v_ahora + interval '2 hours')
  returning * into k;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'caja', 'seleccionada', u, jsonb_build_object('seleccion', k.id, 'metodo', p_metodo, 'caja', left(p_caja, 80)));
  -- Bloquea el seguimiento desde ya (una venta puede estar en curso).
  update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'vinculo_caja_pendiente', cerrado = v_ahora
   where oportunidad = o.id and estado = 'reservado';
  update luna_privada.oportunidades_27 set huella = null where id = o.id;
  return jsonb_build_object('seleccion', k.id, 'repetida', false, 'vence', k.vence);
end $$;

create or replace function public.luna28_caja_cancelar(p_seleccion uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.caja_28();
  k luna_privada.vinculos_caja_28%rowtype;
begin
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion and empresa = t for update;
  if not found then raise exception 'Esa selección no es de esta empresa' using errcode = '42501'; end if;
  if k.estado <> 'seleccionada' then return false; end if;
  update luna_privada.vinculos_caja_28 set estado = 'cancelada' where id = k.id;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, k.oportunidad, 'caja', 'cancelada', auth.uid(), jsonb_build_object('seleccion', k.id));
  update luna_privada.oportunidades_27 set huella = null where id = k.oportunidad;
  return true;
end $$;

-- Vincular DESPUÉS de guardar la factura. Idempotente: repetir con la misma
-- factura devuelve el mismo resultado; nunca toca la factura.
create or replace function public.luna28_caja_vincular(p_seleccion uuid, p_factura uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.caja_28();
  u uuid := auth.uid();
  k luna_privada.vinculos_caja_28%rowtype;
  o luna_privada.oportunidades_27%rowtype;
  f record;
  v_prods uuid[];
  v_comp uuid[];
  v_clase text;
  v_cv text;
  v_monto numeric;
  v_ahora timestamptz := luna_privada.ahora();
  v_canc int;
begin
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion;
  if not found or k.empresa <> t then raise exception 'Esa selección no es de esta empresa' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(k.oportunidad::text, 28));
  perform pg_advisory_xact_lock(hashtextextended(t::text, 27));
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion for update;
  if k.estado = 'vinculada' then
    if k.factura_id = p_factura then
      return jsonb_build_object('ok', true, 'repetido', true, 'clase', k.clase, 'seleccion', k.id);
    end if;
    raise exception 'Esta selección ya se vinculó a otra factura';
  end if;
  if k.estado not in ('seleccionada', 'fallo') then
    raise exception 'La selección está %: vuelva a buscar la cotización', k.estado;
  end if;
  if k.estado = 'seleccionada' and k.vence <= v_ahora then
    update luna_privada.vinculos_caja_28 set estado = 'expirada' where id = k.id;
    raise exception 'La selección venció: vuelva a buscar la cotización';
  end if;
  select v.id, v.estado, v.fecha, v.created_at, v.total into f from public.facturas v where v.id = p_factura and v.tenant_id = t;
  if not found then raise exception 'Esa factura no es de esta empresa' using errcode = '42501'; end if;
  if upper(coalesce(f.estado, '')) like 'ANULAD%' then raise exception 'La factura está anulada'; end if;
  if f.created_at < k.creado - interval '10 minutes' then
    raise exception 'La factura es anterior a la selección: use el administrador de Luna para vínculos manuales';
  end if;
  -- Un fallo registrado solo se reintenta con SU factura, y la factura tiene
  -- que ser de antes del vencimiento de la selección.
  if k.estado = 'fallo' and k.factura_id is not null and k.factura_id <> p_factura then
    raise exception 'Esta selección quedó pendiente con otra factura';
  end if;
  if f.created_at > k.vence then
    raise exception 'La factura es posterior al vencimiento de la selección: use el administrador de Luna';
  end if;
  select * into o from luna_privada.oportunidades_27 where id = k.oportunidad;
  v_prods := luna_privada.productos_cotizados_277(o.id);
  select array_agg(distinct d.producto_id) into v_comp from public.facturas_detalle d
   where d.factura_id = f.id and d.tenant_id = t and d.producto_id is not null;
  v_clase := case
    when v_prods is null then 'pendiente_confirmacion'
    when v_prods <@ coalesce(v_comp, '{}') then 'completa'
    when v_prods && coalesce(v_comp, '{}') then 'parcial'
    else 'diferente' end;
  v_cv := case v_clase when 'completa' then 'confirmada' when 'parcial' then 'parcial'
                       when 'diferente' then 'distinta' else 'pendiente' end;
  select sum(d.importe) into v_monto from public.facturas_detalle d
   where d.factura_id = f.id and d.tenant_id = t and d.producto_id = any (coalesce(v_prods, '{}'));
  insert into luna_privada.vinculos_venta_27 (empresa, oportunidad, factura_id, clase, nota, creado_por, creado)
  values (t, o.id, f.id, v_cv, 'Caja (2.8.2): selección ' || k.id, u, v_ahora)
  on conflict do nothing;
  update luna_privada.vinculos_caja_28 set estado = 'vinculada', factura_id = f.id, clase = v_clase,
         productos_cotizados = v_prods,
         productos_comprados = (select array_agg(x) from unnest(coalesce(v_prods, '{}')) x where x = any (coalesce(v_comp, '{}'))),
         productos_pendientes = (select array_agg(x) from unnest(coalesce(v_prods, '{}')) x where not (x = any (coalesce(v_comp, '{}')))),
         monto_relacionado = coalesce(v_monto, 0), vinculado_en = v_ahora, error = null,
         motivo = 'Cajero seleccionó la cotización y guardó la factura'
   where id = k.id;
  -- Una reserva que todavía no se transmitió se cancela (compró en tienda).
  update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'compra_en_caja', cerrado = v_ahora
   where oportunidad = o.id and estado = 'reservado';
  get diagnostics v_canc = row_count;
  perform luna_privada.revocar_aprobaciones_277(t, o.id, 'compra_en_caja');
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'caja', 'vinculada', u, jsonb_build_object('seleccion', k.id, 'factura', f.id, 'clase', v_clase,
          'metodo', k.metodo, 'caja', k.caja, 'reservas_canceladas', v_canc));
  update luna_privada.oportunidades_27 x set huella = null,
         estado = case when x.estado = 'reservado' and not exists (select 1 from luna_privada.intentos_27 i
                         where i.oportunidad = x.id and i.estado <> 'cancelado') then 'evaluado' else x.estado end
   where x.id = o.id;
  perform luna_privada.evaluar_una_27(o.id, false);
  return jsonb_build_object('ok', true, 'repetido', false, 'clase', v_clase, 'seleccion', k.id,
    'pendientes', (select coalesce(cardinality(productos_pendientes), 0) from luna_privada.vinculos_caja_28 where id = k.id));
end $$;

-- Falló el vínculo (la factura YA está guardada): se registra el incidente y
-- el seguimiento queda bloqueado hasta resolverlo. Solo se reintenta el vínculo.
create or replace function public.luna28_caja_registrar_fallo(p_seleccion uuid, p_factura uuid, p_error text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.caja_28();
  k luna_privada.vinculos_caja_28%rowtype;
begin
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion and empresa = t for update;
  if not found then raise exception 'Esa selección no es de esta empresa' using errcode = '42501'; end if;
  if k.estado not in ('seleccionada', 'fallo') then return false; end if;
  -- Una selección vencida no pasa a «fallo» (eso la dejaría vincularse tarde).
  if k.estado = 'seleccionada' and k.vence <= luna_privada.ahora() then
    update luna_privada.vinculos_caja_28 set estado = 'expirada' where id = k.id;
    return false;
  end if;
  if p_factura is not null and not exists (select 1 from public.facturas f where f.id = p_factura and f.tenant_id = t) then
    raise exception 'Esa factura no es de esta empresa' using errcode = '42501';
  end if;
  update luna_privada.vinculos_caja_28 set estado = 'fallo', factura_id = coalesce(p_factura, factura_id),
         error = left(coalesce(p_error, 'sin detalle'), 300), intentos = intentos + 1
   where id = k.id;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, k.oportunidad, 'caja', 'fallo_vinculo', auth.uid(),
          jsonb_build_object('seleccion', k.id, 'factura', p_factura, 'error', left(coalesce(p_error, ''), 300)));
  update luna_privada.oportunidades_27 set huella = null where id = k.oportunidad;
  return true;
end $$;

-- Deshacer / corregir un vínculo: SOLO administrador. La factura no cambia;
-- la oportunidad queda en revisión humana (no se reactiva sola).
create or replace function public.luna28_caja_anular(p_seleccion uuid, p_motivo text, p_clase text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  u uuid := auth.uid();
  k luna_privada.vinculos_caja_28%rowtype;
begin
  if length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indique el motivo'; end if;
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion and empresa = t for update;
  if not found then raise exception 'Ese vínculo no es de esta empresa' using errcode = '42501'; end if;
  if p_clase = 'equivalente_revisada' then
    -- Reclasificar: la pieza vendida es equivalente a la cotizada (revisado por una persona).
    if k.estado <> 'vinculada' then raise exception 'Solo se reclasifica un vínculo hecho'; end if;
    update luna_privada.vinculos_caja_28 set clase = 'equivalente_revisada', motivo = left(p_motivo, 200) where id = k.id;
    update luna_privada.vinculos_venta_27 set clase = 'equivalente'
     where oportunidad = k.oportunidad and factura_id = k.factura_id and anulado_en is null;
    update luna_privada.oportunidades_27 set huella = null where id = k.oportunidad;
  else
    if k.estado not in ('vinculada', 'fallo', 'seleccionada') then raise exception 'Ya está %', k.estado; end if;
    update luna_privada.vinculos_caja_28 set estado = 'anulada', clase = coalesce(nullif(p_clase, ''), clase),
           anulado_por = u, anulado_en = luna_privada.ahora(), anulado_motivo = left(p_motivo, 200)
     where id = k.id;
    update luna_privada.vinculos_venta_27 set anulado_por = u, anulado_en = luna_privada.ahora(),
           anulado_motivo = left(p_motivo, 200)
     where oportunidad = k.oportunidad and factura_id = k.factura_id and anulado_en is null;
    update luna_privada.oportunidades_27 set revision_humana = 'vinculo_anulado', huella = null,
           estado = case when estado = 'comprado' and compra->>'fuente' = 'vinculo_venta' then 'evaluado' else estado end,
           resultado = case when estado = 'comprado' and compra->>'fuente' = 'vinculo_venta' then null else resultado end
     where id = k.oportunidad;
  end if;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, k.oportunidad, 'caja', case when p_clase = 'equivalente_revisada' then 'reclasificada' else 'anulada' end, u,
          jsonb_build_object('seleccion', k.id, 'factura', k.factura_id, 'motivo', left(p_motivo, 200), 'clase', p_clase));
  perform luna_privada.evaluar_una_27(k.oportunidad, false);
  return (select jsonb_build_object('estado', estado, 'clase', clase) from luna_privada.vinculos_caja_28 where id = k.id);
end $$;

-- ── 12. Métricas (misma firma; + indicadores 2.8.1/2.8.2) ────────────────
-- Atribución, sin inventar:
--   relacionada_cotizacion     una persona vinculó la venta a la cotización
--   posiblemente_influenciada  relacionada, cotizó Luna y NO hubo seguimiento real
--   recuperada_seguimiento_real relacionada y la factura es POSTERIOR a un seguimiento real enviado
--   espontanea                 relacionada, cotizó un vendedor y no hubo seguimiento real
create or replace function luna_privada.metricas_27(t uuid, d1 timestamptz, d2 timestamptz, p_vendedor uuid)
returns jsonb language sql stable set search_path = '' as $$
  with o as (
    select o.*, i.estado envio, i.reservado, i.externo, i.transmitido_en
      from luna_privada.oportunidades_27 o
      left join lateral (select * from luna_privada.intentos_27 i where i.oportunidad = o.id and i.estado <> 'cancelado'
                          order by i.reservado desc limit 1) i on true
     where o.empresa = t and o.momento_precio >= d1 and o.momento_precio < d2
  ), ventas as (
    select o.id, coalesce(o.reservado, o.simulado_en) desde, o.envio, f.id factura, f.total,
           exists (select 1 from public.facturas_detalle d
                    where d.factura_id = f.id and d.producto_id = any (luna_privada.productos_cotizados_277(o.id))) con_producto
      from o join public.facturas f on f.tenant_id = t and f.cliente_id = o.cliente
       and f.fecha >= coalesce(o.reservado, o.simulado_en)
       and f.fecha < coalesce(o.reservado, o.simulado_en) + interval '7 days'
       and upper(coalesce(f.estado, '')) not like 'ANULAD%'
       and (p_vendedor is null or f.vendedor_id = p_vendedor)
     where o.cliente is not null and coalesce(o.reservado, o.simulado_en) is not null
  ), vin as (
    -- Ventas vinculadas (caja o administrador), vivas, con factura no anulada.
    select distinct on (w.oportunidad, w.factura_id) w.oportunidad, w.factura_id, w.clase, o.cotizador, o.envio,
           o.transmitido_en, f.created_at fac_creada, f.total,
           coalesce(k.monto_relacionado, (select sum(d.importe) from public.facturas_detalle d
              where d.factura_id = f.id and d.producto_id = any (coalesce(luna_privada.productos_cotizados_277(o.id), '{}')))) monto
      from luna_privada.vinculos_venta_27 w
      join o on o.id = w.oportunidad
      join public.facturas f on f.id = w.factura_id and f.tenant_id = t and upper(coalesce(f.estado, '')) not like 'ANULAD%'
      left join luna_privada.vinculos_caja_28 k on k.oportunidad = w.oportunidad and k.factura_id = w.factura_id and k.estado = 'vinculada'
     where w.anulado_en is null and (p_vendedor is null or f.vendedor_id = p_vendedor)
     order by w.oportunidad, w.factura_id, w.creado desc
  ), caja as (
    select k.* from luna_privada.vinculos_caja_28 k where k.empresa = t and k.creado >= d1 and k.creado < d2
  ), hoy as (
    select (date_trunc('day', luna_privada.ahora() at time zone 'America/Santo_Domingo')
             at time zone 'America/Santo_Domingo') d
  ), msj as (
    select m.message_text, m.message_type from public.sales_messages m
     where m.tenant_id = t and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
       and m.created_at >= d1 and m.created_at < d2 and m.message_text ~ '[0-9]'
  )
  select jsonb_build_object(
    'cotizaciones', (select count(*) from msj where luna_privada.es_cotizacion_277(message_text, message_type)),
    'cotizaciones_hoy', (select count(*) from public.sales_messages m, hoy
                      where m.tenant_id = t and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
                        and m.created_at >= hoy.d and m.message_text ~ '[0-9]'
                        and luna_privada.es_cotizacion_277(m.message_text, m.message_type)),
    'sin_respuesta', (select count(*) from o),
    'desde_mensaje', (select count(*) from o where origen = 'mensaje'),
    'desde_ficha', (select count(*) from o where origen = 'ficha'),
    'activas', (select count(*) from o where estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'reservado')),
    'identificados', (select count(*) from o where ident->>'estado' = 'identificado'),
    'sin_identificar', (select count(*) from o where coalesce(ident->>'estado', '') <> 'identificado'),
    'consentimientos_validos', (select count(*) from luna_privada.consentimientos_27 k
                                 where k.empresa = t and k.revocado_en is null and k.canal = 'whatsapp'
                                   and (k.vigente_hasta is null or k.vigente_hasta > luna_privada.ahora())),
    'consentimiento_sugerido', (select count(*) from o where consentimiento = 'sugerido'),
    'ventanas_por_vencer', (select count(*) from o where estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto')
                              and ventana_hasta > luna_privada.ahora() and ventana_hasta <= luna_privada.ahora() + interval '3 hours'),
    'ventanas_vencidas', (select count(*) from o where motivo = 'ventana_vencida'),
    'compras_confirmadas', (select count(*) from o where compra_estado in ('compro_cotizado', 'compra_parcial', 'compro_otro')
                              or motivo = 'compra_confirmada'),
    'compras_probables', (select count(*) from o where compra_estado = 'compra_probable'),
    'compras_no_verificables', (select count(*) from o where compra_estado = 'no_verificable'),
    'elegibles', (select count(*) from o where apto_alguna_vez),
    'bloqueados', (select count(*) from o where not apto_alguna_vez),
    'bloqueos_por_motivo', coalesce((select jsonb_object_agg(motivo, n) from
        (select motivo, count(*) n from o where not apto_alguna_vez group by motivo) b), '{}'::jsonb),
    'revision_humana', (select count(*) from o where (motivo in ('identidad_ambigua', 'compra_no_verificable', 'compra_probable',
        'sin_telefono', 'producto_agotado', 'pedido_pendiente', 'cotizacion_probable', 'restriccion_temporal',
        'vinculo_caja_pendiente', 'compra_parcial_revision', 'compra_diferente_revision', 'compra_pendiente_confirmacion',
        'vinculo_factura_anulada', 'vinculo_con_devolucion') or motivo like 'revision\_%') and estado in ('nuevo', 'evaluado')),
    'simulados', (select count(*) from o where simulado_en is not null),
    'pendientes_aprobacion', (select count(*) from o where estado = 'pendiente_aprobacion'),
    'aprobados', (select count(*) from o where estado in ('aprobado', 'reservado', 'enviado', 'incierto', 'fallido')
        and exists (select 1 from luna_privada.aprobaciones_27 a where a.oportunidad = o.id and a.tipo = 'humana')),
    'aprobaciones_automaticas', (select count(*) from luna_privada.aprobaciones_27 a join o on o.id = a.oportunidad where a.tipo = 'automatica'),
    'enviados', (select count(*) from o where envio = 'enviado'),
    'entregados', (select count(*) from o join public.sales_messages m on m.tenant_id = t and m.external_message_id = o.externo
                    where o.envio = 'enviado' and m.status in ('delivered', 'read')),
    'respondieron', (select count(*) from o where envio = 'enviado' and exists (
        select 1 from public.sales_messages m where m.tenant_id = t and m.conversation_id = o.chat
          and m.sender_type = 'user' and coalesce(m.enviado_en, m.created_at) > o.reservado)),
    'inciertos', (select count(*) from o where envio in ('incierto', 'transmitiendo')),
    'errores_envio', (select count(*) from o where envio = 'rechazado_proveedor'),
    'cancelados_antes_de_transmitir', (select count(*) from luna_privada.intentos_27 i join o on o.id = i.oportunidad where i.estado = 'cancelado'),
    'compraron_antes', (select count(*) from o where estado = 'comprado'),
    'duplicados_bloqueados', (select count(*) from luna_privada.eventos_27 e
        where e.empresa = t and e.creado >= d1 and e.creado < d2
          and e.motivo in ('duplicado_cotizacion', 'duplicado_cliente', 'duplicado_concurrente')),
    'fallos_validacion', (select count(*) from luna_privada.eventos_27 e
        where e.empresa = t and e.creado >= d1 and e.creado < d2 and e.tipo = 'supervisor')) || jsonb_build_object(
    -- 2.8.1
    'cotizaciones_recibidas', (select count(*) from msj where luna_privada.es_cotizacion_277(message_text, message_type)),
    'cotizaciones_confirmadas', (select count(*) from o where clase_cotizacion = 'cotizacion_confirmada'),
    'cotizaciones_probables', (select count(*) from o where clase_cotizacion = 'cotizacion_probable'),
    'precios_ambiguos', (select count(*) from msj where luna_privada.clase_cotizacion_281(message_text, message_type, null, false) = 'precio_ambiguo'),
    'oportunidades_descartadas', (select count(*) from o where estado = 'descartado'),
    'exclusiones_consentimiento', (select count(*) from o where motivo in ('pidio_no_contacto', 'prohibio_whatsapp', 'negativa_cliente')),
    'revocaciones', (select count(*) from luna_privada.revocaciones_28 r where r.empresa = t and r.momento >= d1 and r.momento < d2),
    'solicitudes_permiso_simuladas', (select count(*) from luna_privada.solicitudes_consentimiento_28 s join o on o.id = s.oportunidad
                                       where s.modo = 'simulacion'),
    'oportunidades_sin_respuesta', (select count(*) from o where resultado is null),
    -- 2.8.2
    'clientes_identificados', (select count(*) from o where ident->>'estado' = 'identificado' or exists (select 1 from vin where vin.oportunidad = o.id)),
    'compraron_en_mostrador', (select count(distinct oportunidad) from vin),
    'ventas_completas_vinculadas', (select count(*) from vin where clase in ('confirmada', 'equivalente')),
    'ventas_parciales_vinculadas', (select count(*) from vin where clase = 'parcial'),
    'ventas_productos_diferentes', (select count(*) from vin where clase = 'distinta'),
    'vinculos_pendientes', (select count(*) from luna_privada.vinculos_caja_28 k join o on o.id = k.oportunidad
                             where k.estado = 'fallo' or (k.estado = 'seleccionada' and k.vence > luna_privada.ahora())),
    'vinculos_fallidos', (select count(*) from caja where estado = 'fallo'),
    'vinculos_anulados', (select count(*) from caja where estado = 'anulada')
                         + (select count(*) from luna_privada.vinculos_venta_27 w join o on o.id = w.oportunidad
                             where w.anulado_en is not null and not exists (select 1 from caja where caja.oportunidad = w.oportunidad
                               and caja.factura_id = w.factura_id)),
    'seguimientos_evitados_por_compra', (select count(*) from o where (estado = 'comprado' or exists (select 1 from vin where vin.oportunidad = o.id))
                                           and coalesce(envio, '') <> 'enviado'),
    'monto_relacionado', (select coalesce(sum(monto) filter (where clase in ('confirmada', 'equivalente', 'parcial')), 0) from vin),
    'atribucion', jsonb_build_object(
      'relacionada_cotizacion', (select count(*) from vin where clase in ('confirmada', 'equivalente', 'parcial')),
      'posiblemente_influenciada', (select count(*) from vin where clase in ('confirmada', 'equivalente', 'parcial')
                                     and cotizador = 'luna' and coalesce(envio, '') <> 'enviado'),
      'recuperada_seguimiento_real', (select count(*) from vin where clase in ('confirmada', 'equivalente', 'parcial')
                                       and envio = 'enviado' and transmitido_en < fac_creada),
      'espontanea', (select count(*) from vin where clase in ('confirmada', 'equivalente', 'parcial')
                      and coalesce(cotizador, '') <> 'luna' and coalesce(envio, '') <> 'enviado'),
      'nota', 'Solo cuentan ventas que una persona vinculó. Sin vínculo no se atribuye nada a Luna.'),
    'ventas', jsonb_build_object(
      'enviados_confirmadas', (select count(distinct id) from ventas where envio = 'enviado' and con_producto),
      'enviados_potenciales', (select count(distinct id) from ventas where envio = 'enviado' and not con_producto),
      'enviados_monto_confirmado', (select coalesce(sum(total), 0) from ventas where envio = 'enviado' and con_producto),
      'enviados_monto_potencial', (select coalesce(sum(total), 0) from ventas where envio = 'enviado' and not con_producto),
      'simulados_con_venta', (select count(distinct id) from ventas where envio is null),
      'simulados_monto', (select coalesce(sum(total), 0) from ventas where envio is null),
      'vinculadas_a_mano', (select count(*) from luna_privada.vinculos_venta_27 v join o on o.id = v.oportunidad where v.anulado_en is null),
      'tras_seguimiento_real', (select count(*) from vin where envio = 'enviado' and transmitido_en < fac_creada),
      'tras_simulacion', (select count(distinct id) from ventas where envio is null)),
    'conversion_pct', (select case when count(*) filter (where envio = 'enviado') = 0 then null
        else round(100.0 * (select count(distinct id) from ventas where envio = 'enviado' and con_producto)
                   / count(*) filter (where envio = 'enviado'), 1) end from o),
    'costos', jsonb_build_object('llamadas_ia', 0, 'mensajes', (select count(*) from o where envio = 'enviado'),
      'nota', 'Reglas y SQL: ninguna llamada a modelos. Los mensajes van dentro de la ventana de servicio de WhatsApp.'))
$$;

-- Panel: misma firma de la 2.7.7; agrega código corto, clase de cotización,
-- revisión humana, vínculos de caja y la biblioteca de plantillas.
create or replace function public.luna27_panel(
  p_desde date default null, p_hasta date default null, p_vendedor uuid default null, p_estado text default null,
  p_filtros jsonb default '{}'
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  d1 timestamptz;
  d2 timestamptz;
  cfg jsonb;
  bandeja jsonb;
  met jsonb;
  v_ahora timestamptz := luna_privada.ahora();
  f_prod text := nullif(btrim(coalesce(p_filtros->>'producto', '')), '');
  f_motivo text := nullif(p_filtros->>'motivo', '');
  f_ventana text := nullif(p_filtros->>'ventana', '');
  f_cons text := nullif(p_filtros->>'consentimiento', '');
begin
  d1 := coalesce(p_desde, (v_ahora at time zone 'America/Santo_Domingo')::date - 30)::timestamp
        at time zone 'America/Santo_Domingo';
  d2 := (coalesce(p_hasta, (v_ahora at time zone 'America/Santo_Domingo')::date) + 1)::timestamp
        at time zone 'America/Santo_Domingo';
  select jsonb_build_object(
      'existe', true, 'modo', c.modo, 'horas_espera', c.horas_espera, 'hora_inicio', c.hora_inicio,
      'hora_fin', c.hora_fin, 'dias', to_jsonb(c.dias), 'dias_entre_cliente', c.dias_entre_cliente,
      'limite_diario', c.limite_diario, 'plantilla_general', c.plantilla_general,
      'plantilla_producto', c.plantilla_producto, 'pausa', c.pausa, 'pausa_motivo', c.pausa_motivo,
      'aprobacion_horas', c.aprobacion_horas, 'margen_ventana_min', c.margen_ventana_min,
      'envio_real_autorizado', c.envio_real_autorizado, 'consentimiento_auto', c.consentimiento_auto,
      'solo_plantillas_sistema', c.solo_plantillas_sistema,
      'version', c.version, 'efectiva', luna_privada.cfg_27(c.empresa),
      'defecto_general', luna_privada.render_plantilla_28('P1', null),
      'defecto_producto', (select texto from luna_privada.plantillas_28 where id = 'P2' and estado = 'aprobada' order by version desc limit 1),
      'caja_activa', coalesce((select ce.feat_luna_vinculacion_caja from public.config_empresa ce where ce.tenant_id = c.empresa), false),
      'plantillas', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'version', p.version, 'texto', p.texto,
                       'variables', p.variables, 'estado', p.estado, 'origen', p.origen, 'aprobado_por', p.aprobado_por,
                       'aprobado_en', p.aprobado_en) order by p.origen desc, p.id, p.version), '[]'::jsonb)
                       from luna_privada.plantillas_28 p where p.origen = 'sistema' or p.empresa = c.empresa))
    into cfg from luna_privada.config_27 c where c.empresa = t;

  select coalesce(jsonb_agg(x order by x->>'momento_precio' desc), '[]'::jsonb) into bandeja from (
    select jsonb_build_object(
      'id', o.id, 'codigo', luna_privada.codigo_corto_28(o.id), 'estado', o.estado, 'decision', o.decision, 'motivo', o.motivo,
      'origen', o.origen, 'cotizador', o.cotizador, 'detectado_en', o.detectado_en,
      'clase_cotizacion', o.clase_cotizacion, 'revision_humana', o.revision_humana,
      'cliente', coalesce(k.nombre, nullif(btrim(c.customer_name), ''), 'Sin nombre'),
      'cliente_vinculado', o.cliente is not null,
      'identificacion', o.ident->>'estado',
      'telefono', luna_privada.tel_oculto(o.telefono),
      'producto', o.producto, 'cotizacion_formal', c.cotizacion_id is not null,
      'momento_precio', o.momento_precio,
      'horas', round(extract(epoch from v_ahora - o.momento_precio) / 3600),
      'ventana_hasta', o.ventana_hasta,
      'minutos_ventana', case when o.ventana_hasta is not null
                              then round(extract(epoch from o.ventana_hasta - v_ahora) / 60) end,
      'ultimo_cliente', (select max(coalesce(m.enviado_en, m.created_at)) from public.sales_messages m
                          where m.tenant_id = o.empresa and m.conversation_id = o.chat and m.sender_type = 'user'),
      'compra', o.compra_estado,
      'consentimiento', o.consentimiento,
      'ultimo_mensaje', left(regexp_replace(coalesce(c.last_message_preview, ''), '\s+', ' ', 'g'), 140),
      'mensaje', coalesce(o.mensaje_editado, o.mensaje), 'editado', o.mensaje_editado is not null,
      'plantilla', o.supervisor->>'plantilla', 'plantilla_id', o.supervisor->>'plantilla_id',
      'simulado_en', o.simulado_en, 'pospuesto_hasta', o.pospuesto_hasta,
      'aprobacion', (select jsonb_build_object('tipo', a.tipo, 'vence', a.vence, 'creado', a.creado)
                       from luna_privada.aprobaciones_27 a where a.id = o.aprobacion_id),
      'envio', (select i.estado from luna_privada.intentos_27 i where i.oportunidad = o.id
                 order by i.reservado desc limit 1),
      'caja', (select jsonb_agg(jsonb_build_object('id', v.id, 'estado', v.estado, 'clase', v.clase, 'creado', v.creado,
                 'factura', v.factura_id, 'numero', f.numero, 'error', v.error) order by v.creado desc)
                 from luna_privada.vinculos_caja_28 v left join public.facturas f on f.id = v.factura_id and f.tenant_id = t
                where v.oportunidad = o.id),
      'resultado', o.resultado, 'nota', o.nota,
      'historial', (select coalesce(jsonb_agg(jsonb_build_object('tipo', e.tipo, 'motivo', e.motivo, 'creado', e.creado,
                                                                 'persona', e.usuario is not null) order by e.id desc), '[]'::jsonb)
                      from (select * from luna_privada.eventos_27 e where e.oportunidad = o.id
                             order by e.id desc limit 12) e)) x
      from luna_privada.oportunidades_27 o
      left join public.sales_conversations c on c.id = o.chat and c.tenant_id = o.empresa
      left join public.clientes k on k.id = o.cliente and k.tenant_id = o.empresa
     where o.empresa = t and o.momento_precio >= d1 and o.momento_precio < d2
       and (p_estado is null or o.estado = p_estado)
       and (f_motivo is null or o.motivo = f_motivo)
       and (f_cons is null or coalesce(o.consentimiento, 'ninguno') = f_cons)
       and (f_prod is null or luna_privada.normalizar_277(o.producto) like '%' || luna_privada.normalizar_277(f_prod) || '%')
       and (f_ventana is null
            or (f_ventana = 'abierta' and o.ventana_hasta > v_ahora)
            or (f_ventana = 'por_vencer' and o.ventana_hasta > v_ahora and o.ventana_hasta <= v_ahora + interval '3 hours')
            or (f_ventana = 'vencida' and (o.ventana_hasta is null or o.ventana_hasta <= v_ahora)))
     order by o.momento_precio desc
     limit 300) y;

  met := luna_privada.metricas_27(t, d1, d2, p_vendedor);
  return jsonb_build_object('config', coalesce(cfg, jsonb_build_object('existe', false)),
    'bandeja', bandeja, 'metricas', met,
    'vendedores', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'nombre', v.nombre) order by v.nombre)
                              from public.vendedores v where v.tenant_id = t and coalesce(v.activo, true)), '[]'::jsonb));
end $$;

-- ── 13. Auditoría diaria: misma firma, mismo destinatario y horario ──────
create or replace function luna_privada.resumen_27_html(dia date) returns text
language plpgsql stable security invoker set search_path = '' as $f$
declare
  e constant uuid := '00000000-0000-0000-0000-000000000001';
  d1 timestamptz := dia::timestamp at time zone 'America/Santo_Domingo';
  d2 timestamptz := (dia + 1)::timestamp at time zone 'America/Santo_Domingo';
  cfg record;
  m jsonb;
  bloqueos text;
  det numeric;
  caja boolean;
begin
  select * into cfg from luna_privada.config_27 where empresa = e;
  if not found then return null; end if;
  m := luna_privada.metricas_27(e, d1, d2, null);
  select coalesce(ce.feat_luna_vinculacion_caja, false) into caja from public.config_empresa ce where ce.tenant_id = e;
  select string_agg(motivo || ' ' || n, ' · ' order by n desc, motivo) into bloqueos from (
    select motivo, count(distinct oportunidad) n from luna_privada.eventos_27
     where empresa = e and creado >= d1 and creado < d2 and tipo in ('bloqueo', 'cierre', 'reserva_negada', 'cancelacion')
     group by motivo) x;
  select round(avg(extract(epoch from detectado_en - momento_precio) / 60)) into det
    from luna_privada.oportunidades_27 where empresa = e and momento_precio >= d1 and momento_precio < d2
     and detectado_en is not null;
  return format('<h3>Seguimiento comercial (Luna 2.8)</h3>
    <p>Modo: <b>%s</b>%s · Envío real: <b>%s</b> · Vinculación en caja: <b>%s</b>. Ningún mensaje de seguimiento sale en simulación.</p>
    <p><b>Datos comerciales reales</b>: %s cotizaciones recibidas · %s confirmadas · %s probables (revisión) · %s precios ambiguos descartados · %s oportunidades desde el mensaje · %s desde la ficha · detección promedio %s min · %s ventanas vencidas · %s compras verificadas · %s casos sin identificar · %s clientes sin consentimiento.</p>
    <p><b>Consentimiento</b>: %s negativas o revocaciones del cliente aplicadas · %s exclusiones por consentimiento · %s solicitudes de permiso simuladas (no enviadas).</p>
    <p><b>Caja</b>: %s compras en mostrador vinculadas (%s completas, %s parciales, %s de otra pieza) · %s vínculos pendientes · %s anulados · %s seguimientos evitados por compra · monto relacionado RD$ %s.</p>
    <p><b>Simulación</b>: %s seguimientos que Luna habría enviado · %s duplicados evitados · %s fallos del supervisor (plantilla reemplazada por una segura).</p>
    <p><b>Pendiente de verificar</b>: %s compras probables por venta de mostrador · %s compras no verificables · %s casos esperan revisión humana.</p>
    <p><b>Proyección</b> (no es ingreso): %s oportunidades potencialmente recuperables si el cliente hubiera dado permiso.</p>
    <p style="color:#5b6b7f">Motivos: %s</p>',
    cfg.modo, case when cfg.pausa then ' (EN PAUSA)' else '' end,
    case when cfg.envio_real_autorizado then 'autorizado' else 'NO autorizado' end,
    case when caja then 'activa' else 'apagada' end,
    m->>'cotizaciones_recibidas', m->>'cotizaciones_confirmadas', m->>'cotizaciones_probables', m->>'precios_ambiguos',
    m->>'desde_mensaje', m->>'desde_ficha', coalesce(det::text, '—'),
    m->>'ventanas_vencidas', m->>'compras_confirmadas', m->>'sin_identificar',
    (select count(*) from luna_privada.oportunidades_27 where empresa = e and momento_precio >= d1 and momento_precio < d2
       and coalesce(consentimiento, 'ninguno') <> 'vigente'),
    m->>'revocaciones', m->>'exclusiones_consentimiento', m->>'solicitudes_permiso_simuladas',
    m->>'compraron_en_mostrador', m->>'ventas_completas_vinculadas', m->>'ventas_parciales_vinculadas',
    m->>'ventas_productos_diferentes', m->>'vinculos_pendientes', m->>'vinculos_anulados',
    m->>'seguimientos_evitados_por_compra', m->>'monto_relacionado',
    m->>'simulados', m->>'duplicados_bloqueados', m->>'fallos_validacion',
    m->>'compras_probables', m->>'compras_no_verificables', m->>'revision_humana',
    (select count(*) from luna_privada.oportunidades_27 where empresa = e and momento_precio >= d1 and momento_precio < d2
       and motivo = 'sin_consentimiento'),
    coalesce(bloqueos, 'sin bloqueos registrados'));
exception when others then
  return format('<h3>Seguimiento comercial (Luna 2.8)</h3><p style="color:#b91c1c"><b>Sección no disponible</b>: %s (%s). Revisar en la base.</p>',
                left(sqlerrm, 200), sqlstate);
end $f$;

-- ── 14. Permisos ─────────────────────────────────────────────────────────
revoke all on function public.luna27_preparar(uuid, uuid) from public, anon, authenticated;
grant execute on function public.luna27_preparar(uuid, uuid) to service_role;
revoke all on function public.luna28_plantilla_aprobar(text, int), public.luna28_caja_estado(),
  public.luna28_caja_buscar(jsonb), public.luna28_caja_seleccionar(uuid, text, text), public.luna28_caja_cancelar(uuid),
  public.luna28_caja_vincular(uuid, uuid), public.luna28_caja_registrar_fallo(uuid, uuid, text),
  public.luna28_caja_anular(uuid, text, text) from public, anon;
grant execute on function public.luna28_plantilla_aprobar(text, int), public.luna28_caja_estado(),
  public.luna28_caja_buscar(jsonb), public.luna28_caja_seleccionar(uuid, text, text), public.luna28_caja_cancelar(uuid),
  public.luna28_caja_vincular(uuid, uuid), public.luna28_caja_registrar_fallo(uuid, uuid, text),
  public.luna28_caja_anular(uuid, text, text) to authenticated;

commit;
SELECT public.registrar_migracion('luna_seguimiento_2812.sql');
