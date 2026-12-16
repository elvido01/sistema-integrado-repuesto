-- ════════════════════════════════════════════════════════════════════════
-- Etapa 2.8.2.1 — Luna: correcciones finales de seguridad comercial.
--   A  Un mensaje NUEVO del cliente suspende cualquier aprobación anterior
--      (estructural: huella de los mensajes entrantes, sin depender del
--      clasificador). Se comprueba al ingresar el mensaje, en la detección,
--      en la evaluación, al aprobar, al reservar y en la última verificación
--      antes de transmitir.
--   B  Clasificador de consentimiento: negaciones, prohibiciones, «evita»,
--      «no tienes permiso», contradicciones, promociones, condiciones.
--   C  Consentimiento y preferencia POR CANAL (WhatsApp, llamada, correo,
--      Instagram, Messenger). Solo se registra; nunca se envía por otro canal.
--   E  Caja: permisos comerciales del módulo (ventas, supervisor, anular)
--      validados en PostgreSQL, no solo en React.
--   F  Compra completa / parcial por CANTIDAD, unidad, devoluciones,
--      anulaciones y varias facturas.
--
-- Se instala ENCIMA de la 2.8.1/2.8.2 (luna_seguimiento_2812.sql), que no se
-- modifica. Reemplaza funciones con la MISMA firma (no deja dobles).
-- Sigue en SIMULACIÓN: nada aquí llama a un proveedor ni cambia
-- config_27.modo / envio_real_autorizado / consentimiento_auto /
-- horas_espera ni config_empresa.feat_luna_vinculacion_caja.
--
-- Idempotente. Reversión: sql/luna_seguimiento_2821_revertir.sql y luego
-- volver a correr sql/luna_seguimiento_2812.sql.
-- ════════════════════════════════════════════════════════════════════════
begin;

-- ── 1. Esquema ────────────────────────────────────────────────────────────
alter table luna_privada.oportunidades_27
  add column if not exists entrada jsonb,
  add column if not exists suspendida_en timestamptz,
  add column if not exists suspendida_msg uuid,
  add column if not exists suspendida_motivo text,
  add column if not exists cantidades jsonb;

-- Evidencia del último mensaje entrante conocido AL APROBAR.
alter table luna_privada.aprobaciones_27
  add column if not exists entrada_huella text,
  add column if not exists entrada_claves text[],
  add column if not exists entrada_ultimo_msg uuid,
  add column if not exists entrada_ultimo_momento timestamptz,
  add column if not exists entrada_ultimo_registrado timestamptz,
  add column if not exists entrada_conteo int,
  add column if not exists entrada_chat uuid;

alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_canal;
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_canal
  check (canal in ('whatsapp', 'llamada', 'correo', 'instagram', 'messenger'));

alter table luna_privada.vinculos_caja_28 add column if not exists cantidades jsonb;
alter table luna_privada.vinculos_caja_28 drop constraint if exists vinculos_caja_28_clase_check;
alter table luna_privada.vinculos_caja_28 add constraint vinculos_caja_28_clase_check
  check (clase in ('completa', 'completa_adicional', 'parcial', 'diferente', 'equivalente_revisada',
                   'pendiente_confirmacion', 'cantidad_desconocida', 'unidad_distinta', 'ambigua', 'incorrecta'));

-- Cada suspensión con su evidencia (qué aprobación, qué mensaje, dónde se detectó).
create table if not exists luna_privada.suspensiones_2821 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  oportunidad uuid not null,
  aprobacion uuid,
  origen text not null check (origen in ('ingreso', 'deteccion', 'evaluacion', 'aprobacion', 'reserva', 'preparacion', 'ultimo_control')),
  motivo text not null,
  msg uuid,
  msg_momento timestamptz,
  msg_registrado timestamptz,
  msg_tipo text,
  nuevos int not null default 0,
  chat uuid,
  telefono text,
  cliente uuid,
  config_version bigint,
  aprobaciones int not null default 0,
  reservas_canceladas int not null default 0,
  entrada_aprobada text,
  entrada_actual text,
  creado timestamptz not null
);
create index if not exists luna2821_susp_emp on luna_privada.suspensiones_2821 (empresa, creado);
create index if not exists luna2821_susp_opp on luna_privada.suspensiones_2821 (oportunidad);

-- Preferencias por canal dichas por el cliente (SOLO registro: no se envía
-- nada por ningún otro canal en esta etapa).
create table if not exists luna_privada.preferencias_canal_2821 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  telefono text,
  chat uuid not null,
  msg uuid not null,
  canal text not null check (canal in ('whatsapp', 'llamada', 'correo', 'instagram', 'messenger', 'promociones')),
  estado text not null check (estado in ('permitido', 'bloqueado', 'suspendido', 'preferido', 'condicionado')),
  clase text not null,
  condicion text,
  no_antes_de timestamptz,
  momento timestamptz not null,
  registrado timestamptz not null,
  unique (empresa, msg, canal)
);
create index if not exists luna2821_pref_tel on luna_privada.preferencias_canal_2821 (empresa, telefono, momento);

revoke all on all tables in schema luna_privada from public, anon, authenticated;

-- ── 2. Normalización: abreviaturas y faltas frecuentes ───────────────────
create or replace function luna_privada.normalizar_277(t text) returns text
language sql immutable set search_path = '' as $$
  -- 2.8.2.1: la palabra se compara sin el punto final («email.» = «email»).
  select coalesce(string_agg(case regexp_replace(w, '[.:]+$', '')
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
      when 'wasap' then 'whatsapp' when 'wassap' then 'whatsapp' when 'guasap' then 'whatsapp'
      when 'whatsap' then 'whatsapp' when 'watsap' then 'whatsapp' when 'wsp' then 'whatsapp'
      when 'wpp' then 'whatsapp' when 'whats' then 'whatsapp' when 'wa' then 'whatsapp' when 'ws' then 'whatsapp'
      when 'wasa' then 'whatsapp' when 'whatapp' then 'whatsapp' when 'whasap' then 'whatsapp' when 'wasapp' then 'whatsapp'
      when 'porfa' then 'por favor' when 'xfa' then 'por favor' when 'pf' then 'por favor' when 'xfavor' then 'por favor'
      when 'nn' then 'no' when 'nop' then 'no' when 'nel' then 'no'
      when 'msj' then 'mensaje' when 'msjs' then 'mensajes' when 'mensage' then 'mensaje' when 'mensages' then 'mensajes'
      when 'tel' then 'telefono'
      -- 2.8.2.1: faltas y formas dominicanas frecuentes en negativas
      when 'm' then 'me' when 'd' then 'de' when 'nunk' then 'nunca' when 'nunka' then 'nunca'
      when 'kiero' then 'quiero' when 'qiero' then 'quiero' when 'kieres' then 'quieres'
      when 'grax' then 'gracias' when 'grs' then 'gracias' when 'grcs' then 'gracias'
      when 'ma' then 'mas' when 'na' then 'nada' when 'naa' then 'nada'
      when 'nesesito' then 'necesito' when 'nececito' then 'necesito'
      when 'interezado' then 'interesado' when 'interez' then 'interes'
      when 'conpre' then 'compre'
      when 'ig' then 'instagram' when 'insta' then 'instagram' when 'face' then 'facebook' when 'fb' then 'facebook'
      when 'gmail' then 'correo' when 'email' then 'correo' when 'mail' then 'correo' when 'e-mail' then 'correo'
      else w end, ' ' order by i), '')
    from regexp_split_to_table(btrim(regexp_replace(
           translate(lower(coalesce(t, '')), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc'),
           '[^a-z0-9@./:$%-]+', ' ', 'g')), ' ') with ordinality x(w, i)
   where w <> '' $$;

-- ── 3. Consentimiento (2.8.2.1-B) ────────────────────────────────────────
-- Prioridad (gana la primera que aplica; TODAS menos «explicito» bloquean
-- el seguimiento automático por WhatsApp):
--   1 no_contacto      exclusión permanente o prohibición de contacto
--   2 revocacion       retira un permiso dado
--   3 canal_prohibido  WhatsApp / «por aquí» prohibido
--   4 otro_canal       pide otro canal (correo, Instagram…): WhatsApp suspendido
--   5 condicionado     permiso SOLO para un evento («avísame cuando llegue»)
--   6 no_promociones   no quiere promociones (no es exclusión total)
--   7 negativo         negativa comercial / ya compró / «yo te aviso»
--   8 temporal         restricción de tiempo («hoy no», «mañana después de las 3»)
--   9 contradictorio   permiso y negación en el mismo mensaje
--  10 explicito / explicito_llamada / afirmativo / ambiguo
-- Una negativa NUNCA es permiso por contener «escribirme», «avisarme», etc.:
-- cualquier negación junto a un permiso queda «contradictorio» (bloquea).
create or replace function luna_privada.clasificar_consentimiento_277(t text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  x text := luna_privada.normalizar_277(t);
  esc constant text := '(escri[bv]\w*|contact\w*|contat\w*|mand\w*|envi\w*|avis\w*|molest\w*|textea\w*)';
  llam constant text := '((ll|y)am\w*)';
  esc_llam constant text := '(escri[bv]\w*|contact\w*|contat\w*|mand\w*|envi\w*|avis\w*|molest\w*|textea\w*|(ll|y)am\w*)';
  otros constant text := '(correo|instagram|messenger|facebook|telegram|sms)';
  promo constant text := '(promocion\w*|promo|promos|oferta\w*|publicidad|anuncio\w*|catalogo\w*|propaganda|spam|novedades)';
  tiempo constant text := '\m(hoy no|ahora no|ahorita no|todavia no|aun no|por ahora no|despues de las?|antes de las?|a partir de|manana|pasado manana|la semana (que viene|proxima|entrante)|el (lunes|martes|miercoles|jueves|viernes|sabado|domingo)|en (unos|un par de|dos|tres) dias|mas tarde|mas adelante|luego|otro dia|el mes (que viene|proximo)|en la (tarde|noche|manana)|a las \w+)\M';
  ahora_t constant text := '(hoy|ahora|ahorita|todavia|aun|por ahora|esta semana|este mes|en estos dias|por el momento|esta noche|este fin de semana|por hoy)';
  permanente constant text := '\m(nunca|jamas|mas|de nuevo|otra vez|nuevamente|para siempre|nada)\M';
  explicito_re constant text := '\m(escri[bv]eme|escri[bv]ame|escri[bv]anme|escri[bv]irme|me escri[bv]e|me escri[bv]es|me escri[bv]en|avisame|aviseme|avisenme|avisarme|me avisa|me avisas|me avisan|contactame|contacteme|contactenme|contactarme|me contacta|me contactas|me contactan|preguntame|pregunteme|me pregunta|me preguntas|textea\w*|me (puede|puedes|pueden|podes) (escri[bv]ir|avisar|contactar|preguntar)|me (dejas|deja) saber|por whatsapp (si|esta bien|mejor))\M';
  benigno constant text := '\m(no me molesta|no hay problema|no tengo problema|no tengo inconveniente|no hay lio|no hay pena|por que no|como no|no hay de que|no te preocupes|no se preocupe)\M';
  y text;
  v_temp_neg boolean;
  v_nollamar boolean;
  w text[];
  v_perm int[] := '{}';
  v_neg int[] := '{}';
begin
  if x = '' then return 'ambiguo'; end if;
  -- Frases que se resuelven primero para que la regla general no las
  -- confunda: «no me mandes promociones» (objeto = promociones) y «no me
  -- llames» (solo la llamada).
  y := regexp_replace(x, '\m(no|ni) (me |nos )?(quiero |deseo |quisiera |necesito )?(que )?(me |nos )?(mand|envi|lleg)\w* (mas |ningun\w* |tus |sus |esas |esos )?' || promo || '\M',
                      ' nopromo ', 'g');
  v_nollamar := y ~ ('\m(no|ni) (me |nos )?(quiero que (me )?)?' || llam || '\M');
  -- «No me escribas hoy» / «ahora no me escribas»: restricción temporal, no
  -- exclusión permanente (salvo «nunca», «más», «de nuevo»…).
  v_temp_neg := (y ~ ('\m(no|ni) (me |nos )?(sig\w* |este\w* )?' || esc_llam || '\M( \w+){0,3} ' || ahora_t || '\M')
                 or y ~ ('\m' || ahora_t || ' no (me |nos )?' || esc_llam || '\M')
                 or y ~ '^\s*(hoy|ahora|ahorita|ahora mismo|por ahora|todavia) no\M')
                and regexp_replace(y, '\mmas (tarde|adelante|luego)\M', ' ', 'g') !~ permanente;

  -- 1. Exclusión permanente / prohibición de contacto.
  if (not v_temp_neg
      and not (y ~ ('\m' || llam || '\M') and y !~ ('\m(no|ni) (me )?' || llam)
               and y ~ ('\mno (me )?(' || esc || '|mensaje\w*|whatsapp)\M'))
      and (y ~ ('\m(no|nunca|ni|jamas) (que )?(mas )?(me |nos )?(vuelv\w* a |sig\w* |este\w* |estan |anden )?(me )?' || esc || '\M')
           and y !~ '\mno me molesta(n)? (que|si|en)\M'
           or y ~ ('\mno (me |nos )?(puede\w*|podes|pueden) ' || esc || '\M')
           or y ~ ('\mno (quiero|deseo|quisiera|necesito) (que )?(me |nos )?(vuelv\w* a |sig\w* |sigan |sigas |este\w* )?(me )?' || esc || '\M')))
     or y ~ '\mno (quiero|deseo|quisiera|me interesa) (recibir |que me (llegue|lleguen) )?(mas |ningun |ningunos? |otros? |tus |sus )?(mensaje\w*|whatsapp|notificaci\w*|chat|informacion|info|nada)\M'
     or y ~ '\mno quiero saber (nada|mas)\M'
     or y ~ ('\mprefiero (no (recibir|que me|ser)|que no me)\M')
     or y ~ '\m(dar(me)?|den(me)?|dame|darnos) de baja\M'
     or y ~ '\m(borr|saqu|elimin|quit)\w* (mi|el|este|tu|su) numero\M'
     or y ~ '\m(borr|saqu|elimin|quit)\w* (de|del) (la|su|tu|esa|sus|tus) (lista|listas|base|grupo|contactos)\M'
     or y ~ '\mdej\w* ?(me|nos)? (tranquil\w*|en paz)\M'
     or y ~ '\mno (me |nos )?molest(e|es|en|ar)\M'
     or y ~ ('\m(deja|dejen|deje|dejar|dejes|para|paren|pare|parar) de (' || esc_llam || ')')
     or y ~ ('\mno (tienes|tiene|tienen|tenes) (permiso|autorizacion|derecho) (para |de )?(\w+ )?' || esc_llam)
     or y ~ '\mno (te |le |les |los |lo |la )?(autorizo|autorice|autorizamos|he autorizado|doy permiso|di permiso|he dado permiso|damos permiso)\M'
     or y ~ '\m(nadie|nunca|jamas) (te |le |les |les ha |te ha |le ha )?(dio|dieron|di|dimos|ha dado|he dado|autoriz\w*) (el |ningun )?(permiso|autorizacion)\M'
     or y ~ '\m(nunca|jamas) (te|le|les|lo|la|les he) (di|dimos|he dado|habia dado|autorice|autorizamos|dado) (permiso|autorizacion)\M'
     or y ~ '\m(te|le|les|los|las) prohib\w*\M'
     or y ~ ('\mprohib\w* (que )?(me |nos )?' || esc_llam)
     or y ~ ('\mabsten\w* (de )?(' || esc_llam || '|volver|seguir)')
     or y ~ ('\m(evita|eviten|evite|evitar|evites) (de )?(volver a |seguir )?(me )?' || esc_llam)
     or y ~ ('\mno (me |nos )?vuelv\w* a ' || esc_llam)
     or y ~ ('\mno (me |nos )?(sig\w*) (' || esc_llam || ')')
     or y ~ '^\s*(stop|baja|alto|parar|detener|cancelar)\s*$' then
    return 'no_contacto';
  end if;
  -- 2. Revocación de un permiso anterior.
  if y ~ '\m(retiro|retirar|cancel\w*|anul\w*|quit\w*|revoc\w*) (el |mi |ese |la )?(permiso|autorizacion|consentimiento)\M'
     or y ~ '\molvid\w* lo (que|de que) (te|le|les) dije\M'
     or y ~ '\m(cambie|cambiamos) de (idea|opinion)\M'
     or y ~ ('\mya no (me |nos )?' || esc || '\M') then
    return 'revocacion';
  end if;
  -- 3. Prohibición del canal (WhatsApp / «por aquí»).
  if y ~ '\m(por |al |el |en )?whatsapp no\M'
     or y ~ ('\mno (por|al|en|me ' || esc || ' por) whatsapp\M')
     or y ~ '\mno (por |en |al )?(aqui|este (medio|chat|numero|whatsapp)|chat|escrito|mensajes?)\M'
     or y ~ '\msolo (por |con una |una |me )?(llamada|llamadas|llamar|llamame|llameme|telefono|llamando)\M'
     or y ~ ('\m(solo|unicamente|nada mas) (por |al |a mi |en |via )?(el |mi )?' || otros || '\M')
     or y ~ ('\m' || llam || ' (pero|mas) no (me )?(' || esc || '|mensaje\w*|whatsapp|textea\w*)\M')
     or y ~ '\m(por aqui|por este (medio|chat|numero)|por escrito) no\M'
     or y ~ '\maqui no\.?\s*$'
     or y ~ ('\m(' || otros || '|(ll|y)am\w*)\M.*\maqui no\M')
     or y ~ '\mmejor (llamame|llameme|llamenme|me llamas|me llaman|me llama)\M'
     or y ~ ('\mno (me )?(' || esc || '|mensaje\w*|whatsapp)\M.*\m(llam\w*|yam\w*)\M') and y !~ ('\m(no|ni) (me )?' || llam) then
    return 'canal_prohibido';
  end if;
  -- 4. Pide otro canal: WhatsApp no queda autorizado (suspendido).
  if y ~ ('\m(por|al|a mi|en|via|mediante|a traves de) (el |mi |su )?' || otros || '\M')
     or y ~ ('\m' || otros || ' (mejor|por favor|mejor por favor)\M')
     or y ~ ('\mmejor (por |al |en )?(el |mi )?' || otros || '\M') then
    return 'otro_canal';
  end if;
  -- 5. Permiso condicionado a un evento (solo para ESE producto/evento).
  if y ~ ('\m' || esc_llam || ' (me |nos )?(solo )?(cuando|en cuanto|apenas|si) (llegue|lleguen|llega|llegan|tengan|tenga|tienen|tiene|haya|hay|entre|entren|entra|entran|consigan|consigas|consiguen|este|esten|esta|estan|vuelva|vuelvan)\M')
     or y ~ ('\msolo (me )?' || esc_llam || ' ?(me )?(cuando|en cuanto|apenas|si)\M') then
    return 'condicionado';
  end if;
  -- 6. No quiere promociones (no es una exclusión total del CRM).
  if y ~ '\mnopromo\M'
     or y ~ ('\m(no|ni) (quiero|deseo|me interesa|me interesan|necesito|quisiera)( recibir)? (mas |tus |sus )?' || promo || '\M') then
    return 'no_promociones';
  end if;
  -- 7. Negativa comercial / ya compró / el cliente retoma él.
  if y ~ '\m(no gracias|no hace falta|no es necesario|prefiero que no|mejor no|no por ahora|no necesito|ya no necesito|ya no (lo|la|los|las) necesit\w*|no me interesa|no estoy interesad\w*|no tengo (ningun |mucho )?interes|no (voy|vamos) a (comprar|llevar|necesitar|querer)|no (sigas|sigan|siga) con (eso|esto|el tema|lo mismo)|ya (lo |la |los |las )?(resolvi|consegui|compre)|mejor yo (te|le|les) (escribo|aviso|llamo|contacto)|yo (te|le|les) (aviso|escribo|llamo|contacto|dejo saber)|yo (me )?comunico|(le|te|les) (aviso|confirmo|dejo saber|escribo|llamo)|(despues|luego|mas tarde) (le|te) (digo|aviso|escribo))\M'
     or y ~ '\m(gracias|bueno|ok|no)( pero)? paso\M' or y ~ '^\s*paso( gracias| por ahora)?\s*$'
     or (v_nollamar and y !~ explicito_re) then
    return 'negativo';
  end if;
  -- 8. Restricción de tiempo.
  if v_temp_neg
     or y ~ tiempo and (y ~ ('\m(escri[bv]|avis|contact|contat|llam|yam|textea|pregunt)\w*(me|nos)\M')
                        or y ~ ('\m(me|nos) (puede\w* |pueden |podes |podrias |podria )?' || esc_llam || '\M')) then
    return 'temporal';
  end if;
  -- 9. Permiso y negación CERCA (≤ 6 palabras) → contradictorio (nunca permiso).
  -- La cercanía evita que un audio largo («Sí, … [20 palabras] … no») cuente.
  if y ~ explicito_re or y ~ ('\m(llamame|llameme|llamenme|llamarme|me llama|me llamas|me llaman|me (puede|puedes|pueden) llamar|yamame)\M')
     or y ~ '^\s*(si|sii|siii|claro|dale|ok|okey|okay|oki|esta bien|perfecto|de acuerdo|va|bueno|bien)\M' then
    w := regexp_split_to_array(btrim(regexp_replace(regexp_replace(y, benigno, ' ', 'g'),
           '\m(no|ni) (me |nos )?(quiero que (me )?)?' || llam || '\M', ' ', 'g')), '\s+');
    for i in 1 .. coalesce(array_length(w, 1), 0) loop
      if w[i] ~ '^(si|sii|siii|claro|dale|ok|okey|okay|oki|bueno|bien|perfecto|escri[bv]\w*|avis\w*|contact\w*|contat\w*|textea\w*|pregunt\w*|(ll|y)am\w*)\.?$' then
        v_perm := v_perm || i;
      elsif w[i] ~ '^(no|nunca|jamas|ni|tampoco|nada|nadie)\.?$' then
        v_neg := v_neg || i;
      end if;
    end loop;
    if exists (select 1 from unnest(v_perm) p, unnest(v_neg) n where abs(p - n) <= 6) then
      return 'contradictorio';
    end if;
  end if;
  -- 10. Permiso explícito: para ESCRIBIR (WhatsApp) o solo para llamar.
  if y ~ explicito_re
     or y ~ '\m(no me molesta|no hay problema|no tengo problema|no tengo inconveniente|no hay lio|no hay pena) (que|en que|si|de que) (me )?(escri[bv]\w*|avis\w*|contact\w*|mand\w*|pregunt\w*)\M' then
    return 'explicito';
  end if;
  if y ~ ('\m(llamame|llameme|llamenme|llamarme|me llama|me llamas|me llaman|me (puede|puedes|pueden) llamar|yamame)\M') then
    return 'explicito_llamada';
  end if;
  if y ~ '^\s*(si|sii|siii|claro|dale|ok|okey|okay|oki|esta bien|perfecto|de acuerdo|va|bueno|bien|si claro|claro que si|si por favor|si gracias|por supuesto)( por favor| gracias| claro)?\s*$' then
    return 'afirmativo';
  end if;
  return 'ambiguo';
end $$;

-- Desde cuándo se permitiría (hora local de Santo Domingo) según lo que dijo
-- el cliente. Null = no se puede calcular (lo decide una persona).
create or replace function luna_privada.ventana_2821(t text, p_momento timestamptz) returns timestamptz
language plpgsql immutable set search_path = '' as $$
declare
  x text := luna_privada.normalizar_277(t);
  l timestamp := p_momento at time zone 'America/Santo_Domingo';
  d timestamp;
  h int;
  w text;
  dias text[] := array['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
begin
  if x ~ '\mpasado manana\M' then d := date_trunc('day', l) + interval '2 days';
  elsif x ~ '\mmanana\M' and x !~ '\men la manana\M' then d := date_trunc('day', l) + interval '1 day';
  elsif x ~ '\mla semana (que viene|proxima|entrante)\M' then
    d := date_trunc('week', l) + interval '7 days';
  elsif x ~ '\mel (lunes|martes|miercoles|jueves|viernes|sabado|domingo)\M' then
    w := substring(x from '\mel (lunes|martes|miercoles|jueves|viernes|sabado|domingo)\M');
    d := date_trunc('day', l) + make_interval(days => ((array_position(dias, w) - extract(isodow from l)::int + 6) % 7) + 1);
  elsif x ~ '\m(hoy|por hoy|esta noche)\M' then d := date_trunc('day', l) + interval '1 day';
  elsif x ~ '\m(mas tarde|luego|ahora no|ahorita no|ahorita|ahora)\M' then return p_momento + interval '3 hours';
  else return null;
  end if;
  w := substring(x from '\m(despues de las?|a partir de las?|a las) (\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\M');
  if w is not null then
    w := substring(x from '\m(?:despues de las?|a partir de las?|a las) (\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\M');
    h := case w when 'una' then 1 when 'dos' then 2 when 'tres' then 3 when 'cuatro' then 4 when 'cinco' then 5
                when 'seis' then 6 when 'siete' then 7 when 'ocho' then 8 when 'nueve' then 9 when 'diez' then 10
                when 'once' then 11 when 'doce' then 12 else w::int end;
    if h between 1 and 7 then h := h + 12; end if;
    if h between 0 and 23 then d := d + make_interval(hours => h); end if;
  elsif x ~ '\men la tarde\M' then d := d + interval '14 hours';
  elsif x ~ '\men la noche\M' then d := d + interval '18 hours';
  end if;
  return d at time zone 'America/Santo_Domingo';
end $$;

-- Lo que el mensaje dice POR CANAL (independiente: un permiso para un canal
-- no autoriza otro). Solo informa; nada se envía por otro canal.
create or replace function luna_privada.canales_2821(t text, p_momento timestamptz) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  c text := luna_privada.clasificar_consentimiento_277(t);
  x text := luna_privada.normalizar_277(t);
  r jsonb := '{}'::jsonb;
  todos boolean := c in ('no_contacto', 'revocacion');
  neg_llam boolean := x ~ '\m(no|ni) (me |nos )?(quiero que (me )?)?((ll|y)am\w*)\M';
begin
  r := r || jsonb_build_object('whatsapp', case
           when todos or c = 'canal_prohibido' then 'bloqueado'
           when c in ('otro_canal', 'temporal', 'contradictorio') then 'suspendido'
           when c = 'condicionado' then 'condicionado'
           when c = 'explicito' then 'permitido' end);
  r := r || jsonb_build_object('llamada', case
           when todos or neg_llam then 'bloqueado'
           when c = 'explicito_llamada' or (c = 'canal_prohibido' and x ~ '\m((ll|y)am\w*|telefono)\M') then 'permitido' end);
  r := r || jsonb_build_object('correo', case
           when todos or x ~ '\mno (por |al |en )?(el |mi )?correo\M' then 'bloqueado'
           when x ~ '\mcorreo\M' then 'preferido' end);
  r := r || jsonb_build_object('instagram', case
           when todos or x ~ '\mno (por |al |en )?(el |mi )?instagram\M' then 'bloqueado'
           when x ~ '\minstagram\M' then 'preferido' end);
  r := r || jsonb_build_object('messenger', case
           when todos or x ~ '\mno (por |al |en )?(el |mi )?(messenger|facebook)\M' then 'bloqueado'
           when x ~ '\m(messenger|facebook)\M' then 'preferido' end);
  r := r || jsonb_build_object('promociones', case
           when todos or c = 'no_promociones'
                or (c = 'condicionado' and x ~ '\m(promocion\w*|promo|promos|oferta\w*|publicidad)\M') then 'bloqueado' end);
  r := jsonb_strip_nulls(r);
  if c = 'condicionado' then r := r || jsonb_build_object('condicion', 'solo el evento indicado (p. ej. llegada del producto)'); end if;
  if c = 'temporal' then r := r || jsonb_build_object('no_antes_de', luna_privada.ventana_2821(t, p_momento)); end if;
  return jsonb_strip_nulls(r || jsonb_build_object('clase', c));
end $$;

create or replace function luna_privada.consentimiento_detalle_281(t text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('clase', c,
    'autoriza_whatsapp', c = 'explicito',
    'autoriza_llamada', c in ('explicito_llamada', 'canal_prohibido'),
    'bloquea', c not in ('explicito'),
    'revisar', c in ('temporal', 'afirmativo', 'ambiguo', 'explicito_llamada', 'otro_canal', 'condicionado', 'contradictorio'),
    'canales', luna_privada.canales_2821(t, null))
  from (select luna_privada.clasificar_consentimiento_277(t) c) z $$;

-- Registra la preferencia por canal de un mensaje (idempotente por mensaje y canal).
create or replace function luna_privada.registrar_canales_2821(
  p_empresa uuid, p_chat uuid, p_msg uuid, p_texto text, p_momento timestamptz
) returns int language plpgsql volatile set search_path = '' as $$
declare
  v jsonb := luna_privada.canales_2821(p_texto, p_momento);
  v_tel text;
  n int;
begin
  if v - 'clase' - 'condicion' - 'no_antes_de' = '{}'::jsonb then return 0; end if;
  select luna_privada.tel_rd(c.customer_phone) into v_tel from public.sales_conversations c
   where c.id = p_chat and c.tenant_id = p_empresa;
  insert into luna_privada.preferencias_canal_2821 (empresa, telefono, chat, msg, canal, estado, clase, condicion,
                                                    no_antes_de, momento, registrado)
  select p_empresa, v_tel, p_chat, p_msg, k.key, k.value #>> '{}', v->>'clase',
         case when k.key = 'whatsapp' then v->>'condicion' end,
         case when k.key = 'whatsapp' then (v->>'no_antes_de')::timestamptz end,
         p_momento, luna_privada.ahora()
    from jsonb_each(v - 'clase' - 'condicion' - 'no_antes_de') k
  on conflict (empresa, msg, canal) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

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
          and (luna_privada.clasificar_consentimiento_277(m.message_text)
                 in ('no_contacto', 'revocacion', 'canal_prohibido', 'otro_canal', 'contradictorio')
               -- 2.8.2.1: una negativa sobre una pieza no borra un permiso GENERAL.
               or (k.alcance <> 'general'
                   and luna_privada.clasificar_consentimiento_277(m.message_text) in ('negativo', 'no_promociones'))))
   order by k.registrado desc, k.id
   limit 1 $$;

-- ── 4. Huella de los mensajes ENTRANTES del cliente (2.8.2.1-A) ─────────
-- Todos los chats del mismo teléfono en la MISMA empresa. Cada mensaje cuenta
-- una vez: la clave es el id del proveedor (el webhook duplicado no crea otra
-- fila: índice único) y, si no hay id, el contenido + la hora del proveedor.
-- No depende de created_at ni de la hora declarada: un mensaje que llega
-- tarde con fecha vieja también cambia la huella. Una edición del mensaje
-- cambia su texto → cambia la huella (se trata como interacción nueva).
-- Las confirmaciones de lectura/entrega y los mensajes del agente o del
-- vendedor NO son mensajes del cliente (sender_type <> 'user').
create or replace function luna_privada.clave_entrada_2821(m public.sales_messages) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(btrim(m.external_message_id), ''),
                  'sin-id:' || md5(concat_ws('|', m.conversation_id, m.message_type, m.message_text, m.enviado_en)))
         || ':' || md5(coalesce(m.message_text, '')) || ':' || coalesce(m.message_type, 'text') $$;

create or replace function luna_privada.entrada_2821(p_empresa uuid, p_tel text, p_chat uuid) returns jsonb
language sql stable set search_path = '' as $$
  with chats as (
    select p_chat id where p_chat is not null
    union
    select h.id from public.sales_conversations h
     where p_tel is not null and h.tenant_id = p_empresa and luna_privada.tel_rd(h.customer_phone) = p_tel),
  m as (
    select distinct on (k.clave) u.id, k.clave, coalesce(u.enviado_en, u.created_at) momento, u.created_at registrado
      from public.sales_messages u
      join chats c on c.id = u.conversation_id
      cross join lateral (select luna_privada.clave_entrada_2821(u) clave) k
     where u.tenant_id = p_empresa and u.sender_type = 'user'
       and coalesce(u.message_type, 'text') not in ('system', 'status', 'receipt', 'read', 'delivery', 'reaction_removed')
     order by k.clave, u.created_at, u.id)
  select jsonb_build_object(
    'huella', md5(coalesce(string_agg(m.clave, ',' order by m.clave), '')),
    'claves', coalesce(jsonb_agg(m.clave order by m.clave), '[]'::jsonb),
    'conteo', count(*),
    'ultimo_msg', (array_agg(m.id order by m.registrado desc, m.id desc))[1],
    'ultimo_momento', max(m.momento),
    'ultimo_registrado', max(m.registrado),
    'chats', (select count(*) from chats))
  from m $$;

-- Copia la evidencia de entrada en la aprobación (lo que se vio al aprobar).
create or replace function luna_privada.fijar_entrada_2821(p_aprob uuid, p_entrada jsonb) returns void
language sql volatile set search_path = '' as $$
  update luna_privada.aprobaciones_27 a set
    entrada_huella = p_entrada->>'huella',
    entrada_claves = array(select jsonb_array_elements_text(coalesce(p_entrada->'claves', '[]'::jsonb))),
    entrada_ultimo_msg = nullif(p_entrada->>'ultimo_msg', '')::uuid,
    entrada_ultimo_momento = (p_entrada->>'ultimo_momento')::timestamptz,
    entrada_ultimo_registrado = (p_entrada->>'ultimo_registrado')::timestamptz,
    entrada_conteo = (p_entrada->>'conteo')::int,
    entrada_chat = (select o.chat from luna_privada.oportunidades_27 o where o.id = a.oportunidad)
  where a.id = p_aprob and p_entrada is not null $$;

-- Respaldo: TODA aprobación nueva guarda la evidencia de entrada, aunque
-- alguien la inserte por otro camino.
create or replace function luna_privada.aprobacion_entrada_2821() returns trigger
language plpgsql set search_path = '' as $$
declare
  v jsonb;
  o record;
begin
  if new.entrada_huella is null then
    select x.chat, x.telefono into o from luna_privada.oportunidades_27 x where x.id = new.oportunidad;
    v := luna_privada.entrada_2821(new.empresa, coalesce(new.telefono, o.telefono), o.chat);
    new.entrada_huella := v->>'huella';
    new.entrada_claves := array(select jsonb_array_elements_text(v->'claves'));
    new.entrada_ultimo_msg := nullif(v->>'ultimo_msg', '')::uuid;
    new.entrada_ultimo_momento := (v->>'ultimo_momento')::timestamptz;
    new.entrada_ultimo_registrado := (v->>'ultimo_registrado')::timestamptz;
    new.entrada_conteo := (v->>'conteo')::int;
    new.entrada_chat := o.chat;
  end if;
  return new;
end $$;
drop trigger if exists luna2821_aprobacion_entrada on luna_privada.aprobaciones_27;
create trigger luna2821_aprobacion_entrada before insert on luna_privada.aprobaciones_27
  for each row execute function luna_privada.aprobacion_entrada_2821();

-- Suspende la aprobación viva de una oportunidad si el cliente escribió
-- después de aprobarla: revoca la aprobación, cancela la reserva NO
-- transmitida, saca la oportunidad de la cola y exige una nueva aprobación
-- (la automática no se regenera sola). Lo transmitido no se toca: se concilia.
create or replace function luna_privada.suspender_2821(p_opp uuid, p_origen text) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  a luna_privada.aprobaciones_27%rowtype;
  v_ent jsonb;
  v_nuevos text[];
  v_msg record;
  v_tel text;
  na int := 0;
  nr int := 0;
  v_ahora timestamptz := luna_privada.ahora();
  v_modo text;
  v_version bigint;
  v_motivo text;
begin
  select * into o from luna_privada.oportunidades_27 where id = p_opp;
  if not found then return null; end if;
  select * into a from luna_privada.aprobaciones_27
   where oportunidad = o.id and revocada_en is null and usada_en is null
   order by creado desc, id limit 1;
  if not found then return null; end if;
  v_tel := coalesce(a.telefono, o.telefono);
  v_ent := luna_privada.entrada_2821(o.empresa, v_tel, o.chat);
  if a.entrada_huella is not null and a.entrada_huella = v_ent->>'huella' then return null; end if;
  v_motivo := case when a.entrada_huella is null then 'aprobacion_sin_evidencia' else 'mensaje_nuevo_cliente' end;
  v_nuevos := array(select jsonb_array_elements_text(v_ent->'claves')
                    except select unnest(coalesce(a.entrada_claves, '{}'::text[])));
  select u.id, coalesce(u.enviado_en, u.created_at) momento, u.created_at registrado, u.message_type tipo into v_msg
    from public.sales_messages u
   where u.tenant_id = o.empresa and u.sender_type = 'user'
     and luna_privada.clave_entrada_2821(u) = any (v_nuevos)
     and (u.conversation_id = o.chat
          or (v_tel is not null and u.conversation_id in (select h.id from public.sales_conversations h
                                                           where h.tenant_id = o.empresa and luna_privada.tel_rd(h.customer_phone) = v_tel)))
   order by u.created_at desc, u.id desc
   limit 1;
  update luna_privada.aprobaciones_27 set revocada_en = v_ahora, revocada_motivo = v_motivo
   where oportunidad = o.id and revocada_en is null and usada_en is null;
  get diagnostics na = row_count;
  update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = v_motivo, cerrado = v_ahora
   where oportunidad = o.id and estado = 'reservado';
  get diagnostics nr = row_count;
  select c.modo, c.version into v_modo, v_version from luna_privada.config_27 c where c.empresa = o.empresa;
  update luna_privada.oportunidades_27 x set
    estado = case when x.estado = 'aprobado'
                    or (x.estado = 'reservado' and not exists (select 1 from luna_privada.intentos_27 i
                                                               where i.oportunidad = x.id and i.estado <> 'cancelado'))
                  then case when v_modo in ('aprobacion', 'automatico') then 'pendiente_aprobacion' else 'evaluado' end
                  else x.estado end,
    aprobacion_id = null, huella = null, decision = 'bloqueado', motivo = 'aprobacion_suspendida',
    suspendida_en = v_ahora, suspendida_msg = v_msg.id, suspendida_motivo = v_motivo
   where x.id = o.id;
  insert into luna_privada.suspensiones_2821 (empresa, oportunidad, aprobacion, origen, motivo, msg, msg_momento,
         msg_registrado, msg_tipo, nuevos, chat, telefono, cliente, config_version, aprobaciones, reservas_canceladas,
         entrada_aprobada, entrada_actual, creado)
  values (o.empresa, o.id, a.id, p_origen, v_motivo, v_msg.id, v_msg.momento, v_msg.registrado, v_msg.tipo,
          coalesce(cardinality(v_nuevos), 0), o.chat, v_tel, coalesce(a.cliente, o.cliente), v_version, na, nr,
          a.entrada_huella, v_ent->>'huella', v_ahora);
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  values (o.empresa, o.id, 'suspension', v_motivo,
          jsonb_build_object('origen', p_origen, 'aprobacion', a.id, 'mensaje', v_msg.id, 'tipo', v_msg.tipo,
                             'nuevos', coalesce(cardinality(v_nuevos), 0), 'aprobaciones', na, 'reservas', nr));
  return jsonb_build_object('suspendida', true, 'motivo', v_motivo, 'aprobaciones', na, 'reservas', nr,
                            'mensaje', v_msg.id, 'nuevos', coalesce(cardinality(v_nuevos), 0));
end $$;

-- Detección incremental AL INGRESAR un mensaje del cliente. Barata: si la
-- empresa no tiene aprobaciones vivas no hace nada (en simulación nunca hay).
-- Si el programador está ocupado (cerrojo de la empresa), no espera: la
-- reserva y la última verificación vuelven a comprobar con el mensaje ya
-- guardado. Un fallo aquí NO pierde el mensaje del cliente y NO se oculta:
-- queda registrado como error técnico.
create or replace function luna_privada.entrada_cliente_2821() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_tel text;
begin
  if not exists (select 1 from luna_privada.aprobaciones_27 a
                  where a.empresa = new.tenant_id and a.revocada_en is null and a.usada_en is null) then
    return null;
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended(new.tenant_id::text, 27)) then
    insert into luna_privada.eventos_27 (empresa, tipo, motivo, datos)
    values (new.tenant_id, 'suspension', 'diferida_programador_ocupado', jsonb_build_object('mensaje', new.id));
    return null;
  end if;
  select luna_privada.tel_rd(c.customer_phone) into v_tel from public.sales_conversations c
   where c.id = new.conversation_id and c.tenant_id = new.tenant_id;
  for r in
    select distinct a.oportunidad from luna_privada.aprobaciones_27 a
      join luna_privada.oportunidades_27 o on o.id = a.oportunidad
     where a.empresa = new.tenant_id and a.revocada_en is null and a.usada_en is null
       and (o.chat = new.conversation_id or (v_tel is not null and (o.telefono = v_tel or a.telefono = v_tel)))
  loop
    perform luna_privada.suspender_2821(r.oportunidad, 'ingreso');
  end loop;
  return null;
exception when others then
  insert into luna_privada.eventos_27 (empresa, tipo, motivo, datos)
  values (new.tenant_id, 'error_tecnico', 'suspension_al_ingresar',
          jsonb_build_object('mensaje', new.id, 'error', left(sqlerrm, 300), 'estado', sqlstate));
  return null;
end $$;
drop trigger if exists luna2821_entrada_cliente on public.sales_messages;
create trigger luna2821_entrada_cliente after insert on public.sales_messages
  for each row when (new.sender_type = 'user') execute function luna_privada.entrada_cliente_2821();
-- Una EDICIÓN del texto de un mensaje del cliente también es interacción nueva.
drop trigger if exists luna2821_edicion_cliente on public.sales_messages;
create trigger luna2821_edicion_cliente after update of message_text on public.sales_messages
  for each row when (new.sender_type = 'user' and new.message_text is distinct from old.message_text)
  execute function luna_privada.entrada_cliente_2821();

-- ── 5. Revocaciones con efecto inmediato (alcance por clase) ─────────────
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
  if p_clase not in ('no_contacto', 'revocacion', 'canal_prohibido', 'negativo', 'no_promociones') then return null; end if;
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
            -- 2.8.2.1: una negativa sobre una pieza/cotización no borra el permiso GENERAL.
            or (p_clase = 'negativo' and k.canal = 'whatsapp' and k.registrado <= p_momento and k.alcance <> 'general')
            or (p_clase = 'no_promociones' and k.proposito = 'promociones'));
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
       set estado = case when p_clase in ('negativo', 'no_promociones') then 'descartado' else 'excluido' end,
           motivo = case p_clase when 'negativo' then 'negativa_cliente' when 'canal_prohibido' then 'prohibio_whatsapp'
                                 when 'no_promociones' then 'rechazo_promociones'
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
    select u.id, u.conversation_id, coalesce(u.enviado_en, u.created_at) momento, u.message_text texto,
           luna_privada.clasificar_consentimiento_277(u.message_text) clase
      from public.sales_messages u
     where u.tenant_id = p_empresa and u.sender_type = 'user'
       and u.created_at > v_desde and u.created_at <= v_hasta
     order by u.created_at, u.id
  loop
    -- 2.8.2.1-C: preferencia por canal (solo registro).
    perform luna_privada.registrar_canales_2821(p_empresa, m.conversation_id, m.id, m.texto, m.momento);
    if m.clase in ('no_contacto', 'revocacion', 'canal_prohibido', 'negativo', 'no_promociones') then
      if luna_privada.aplicar_revocacion_281(p_empresa, m.conversation_id, m.id, m.clase, m.momento) is not null then
        n := n + 1;
      end if;
    end if;
  end loop;
  update luna_privada.config_27 set revocacion_desde = v_hasta where empresa = p_empresa;
  return n;
end $$;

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
    -- 2.8.2.1-A: aprobaciones vivas con un mensaje nuevo del cliente → suspendidas.
    perform luna_privada.suspender_2821(a.oportunidad, 'deteccion')
       from (select distinct ap.oportunidad from luna_privada.aprobaciones_27 ap
              where ap.empresa = e.empresa and ap.revocada_en is null and ap.usada_en is null) a;
    -- 2.8.2.1-F: una compra cerrada por vínculo cuya factura luego se ANULA o
    -- tiene DEVOLUCIÓN vuelve a revisión humana (bloqueada; nunca se reactiva sola).
    with z as (
      select x.id, luna_privada.cantidades_2821(x.id) q from luna_privada.oportunidades_27 x
       where x.empresa = e.empresa and x.estado = 'comprado' and x.compra->>'fuente' = 'vinculo_venta'
         and x.momento_precio > v_ahora - interval '60 days'),
    r as (
      update luna_privada.oportunidades_27 o set estado = 'evaluado', resultado = null, resultado_en = null, huella = null,
             revision_humana = case z.q->>'estado' when 'devolucion' then 'devolucion' else 'factura_anulada' end
        from z where o.id = z.id
         -- Solo por un hecho NUEVO en la factura (anulación o devolución); una compra
         -- cerrada antes de la 2.8.2.1 con cantidad desconocida NO se reabre.
         and z.q->>'estado' in ('devolucion', 'anulada')
      returning o.id, o.empresa, o.revision_humana)
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    select r.empresa, r.id, 'revision', r.revision_humana from r;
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

-- ── 6. Cantidades: compra completa / parcial (2.8.2.1-F) ─────────────────
-- Unidad comparable: «UND», «unidad», «pieza» o vacía = la unidad base con la
-- que se factura (facturas_detalle no guarda unidad). Una presentación distinta
-- (juego, caja, paquete, par…) NO se convierte sin equivalencia registrada:
-- va a revisión. productos.medida NO es una unidad (guarda tamaños: 428, aro 17).
create or replace function luna_privada.unidad_2821(u text) returns text
language sql immutable set search_path = '' as $$
  select case when nullif(btrim(coalesce(u, '')), '') is null then null
              when lower(btrim(u)) ~ '^(und|unds|unid|unidad|unidades|ud|uds|u|un|pza|pzas|pieza|piezas|pz)\.?$' then 'unidad'
              else regexp_replace(lower(btrim(u)), '[^a-z0-9]', '', 'g') end $$;

-- Cotizado vs comprado (neto de devoluciones) en TODAS las facturas
-- vinculadas válidas (cada factura una sola vez). Nada se recalcula ni se
-- modifica en las facturas: solo se leen.
create or replace function luna_privada.cantidades_2821(p_opp uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  o record;
  v_fac uuid[];
  v_anul int;
  v_equiv boolean;
  v_lineas jsonb;
  v_hay boolean;
  v_conocida boolean;
  v_alguna boolean;
  v_toda boolean;
  v_adic boolean;
  v_dev boolean;
  v_falta boolean;
  v_unidad boolean;
  v_otros int;
  v_pend numeric;
  v_estado text;
begin
  select x.id, x.empresa, c.cotizacion_id into o
    from luna_privada.oportunidades_27 x
    left join public.sales_conversations c on c.id = x.chat and c.tenant_id = x.empresa
   where x.id = p_opp;
  if not found then return null; end if;
  select array_agg(distinct w.factura_id) filter (where f.id is not null and upper(coalesce(f.estado, '')) not like 'ANULAD%'),
         count(distinct w.factura_id) filter (where f.id is null or upper(coalesce(f.estado, '')) like 'ANULAD%'),
         coalesce(bool_or(w.clase = 'equivalente'), false)
    into v_fac, v_anul, v_equiv
    from luna_privada.vinculos_venta_27 w
    left join public.facturas f on f.id = w.factura_id and f.tenant_id = w.empresa
   where w.oportunidad = p_opp and w.empresa = o.empresa and w.anulado_en is null;

  with cot as (
    select d.producto_id, sum(d.cantidad) cant, bool_or(d.cantidad is null or d.cantidad <= 0) sin_cant,
           string_agg(distinct luna_privada.unidad_2821(d.unidad), ',') uni
      from public.cotizaciones_detalle d
     where o.cotizacion_id is not null and d.cotizacion_id = o.cotizacion_id and d.tenant_id = o.empresa
       and d.producto_id is not null
     group by d.producto_id
    union all
    select x, null, true, null from unnest(luna_privada.productos_cotizados_277(p_opp)) x
     where not exists (select 1 from public.cotizaciones_detalle d
                        where o.cotizacion_id is not null and d.cotizacion_id = o.cotizacion_id
                          and d.tenant_id = o.empresa and d.producto_id is not null)),
  compra as (
    select d.producto_id, sum(d.cantidad) cant from public.facturas_detalle d
     where d.factura_id = any (coalesce(v_fac, '{}')) and d.tenant_id = o.empresa and d.producto_id is not null
     group by d.producto_id),
  dev as (
    select dd.producto_id, sum(dd.cantidad) cant from public.devoluciones dv
      join public.devoluciones_detalle dd on dd.devolucion_id = dv.id
     where dv.factura_id = any (coalesce(v_fac, '{}')) and dv.tenant_id = o.empresa and dd.producto_id is not null
     group by dd.producto_id),
  l as (
    select c.producto_id, case when c.sin_cant then null else c.cant end cotizada, c.uni,
           p.descripcion,
           coalesce(b.cant, 0) comprada, coalesce(r.cant, 0) devuelta
      from cot c
      left join compra b on b.producto_id = c.producto_id
      left join dev r on r.producto_id = c.producto_id
      left join public.productos p on p.id = c.producto_id and p.tenant_id = o.empresa),
  l2 as (
    select l.*, comprada - devuelta neta,
           uni is not null and (position(',' in uni) > 0 or uni <> 'unidad') unidad_distinta
      from l)
  select coalesce(jsonb_agg(jsonb_build_object(
           'producto', producto_id, 'descripcion', descripcion, 'cotizada', cotizada, 'comprada', comprada,
           'devuelta', devuelta, 'neta', neta,
           'pendiente', case when cotizada is null then null else greatest(cotizada - neta, 0) end,
           'adicional', case when cotizada is null then null else greatest(neta - cotizada, 0) end,
           'cumplimiento', case when cotizada is null or cotizada = 0 then null
                                else round(least(greatest(neta, 0) / cotizada, 1) * 100) end,
           'unidad', uni, 'unidad_distinta', unidad_distinta) order by descripcion, producto_id), '[]'::jsonb),
         count(*) > 0, coalesce(bool_and(cotizada is not null), false), coalesce(bool_or(neta > 0), false),
         coalesce(bool_and(cotizada is not null and neta >= cotizada), false),
         coalesce(bool_or(cotizada is not null and neta > cotizada), false), coalesce(bool_or(devuelta > 0), false),
         coalesce(bool_or(unidad_distinta and comprada > 0), false),
         sum(case when cotizada is null then null else greatest(cotizada - neta, 0) end),
         coalesce(bool_or(neta <= 0), false)
    into v_lineas, v_hay, v_conocida, v_alguna, v_toda, v_adic, v_dev, v_unidad, v_pend, v_falta
    from l2;

  -- Una devolución de una factura vinculada (aunque no detalle productos)
  -- siempre va a revisión humana.
  v_dev := v_dev or exists (select 1 from public.devoluciones dv where dv.factura_id = any (coalesce(v_fac, '{}'))
                                                              and dv.tenant_id = o.empresa);
  select count(distinct d.producto_id) into v_otros from public.facturas_detalle d
   where d.factura_id = any (coalesce(v_fac, '{}')) and d.tenant_id = o.empresa and d.producto_id is not null
     and not exists (select 1 from jsonb_array_elements(v_lineas) e where (e->>'producto')::uuid = d.producto_id);

  v_estado := case
    when v_fac is null and coalesce(v_anul, 0) = 0 then 'sin_vinculo'
    when coalesce(v_anul, 0) > 0 then 'anulada'                    -- revisión humana
    when v_equiv then 'equivalente_revisada'                         -- una persona confirmó la equivalencia
    when not v_hay then 'desconocida'                                -- no se sabe qué se cotizó
    when v_dev then 'devolucion'                                     -- revisión humana
    when v_unidad then 'unidad_distinta'                             -- revisión humana, sin convertir
    when not v_alguna then 'diferente'                               -- compró otra cosa
    when v_falta then 'parcial'                                      -- una pieza cotizada no se compró
    when not v_conocida then 'desconocida'                           -- cantidad cotizada desconocida
    when v_toda and v_adic then 'completa_adicional'
    when v_toda then 'completa'
    else 'parcial' end;
  return jsonb_build_object('estado', v_estado, 'lineas', v_lineas, 'facturas', coalesce(cardinality(v_fac), 0),
    'anuladas', coalesce(v_anul, 0), 'otros_productos', coalesce(v_otros, 0),
    'cantidad_pendiente', case when v_conocida then coalesce(v_pend, 0) end);
end $$;

-- Compra: los vínculos (manuales o de caja) se resumen por CANTIDAD.
create or replace function luna_privada.compra_277(
  p_opp uuid, p_empresa uuid, p_cliente uuid, p_tel text, p_chats uuid[], p_ficha uuid,
  p_desde timestamptz, p_cotizacion uuid, p_verificado timestamptz
) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  q jsonb;
  r jsonb;
  sug jsonb;
  v_hasta timestamptz;
  v_solo_permiso boolean;
begin
  q := luna_privada.cantidades_2821(p_opp);
  if q is not null and q->>'estado' <> 'sin_vinculo' then
    return jsonb_build_object('fuente', 'vinculo_venta', 'cantidades', q,
      'estado', case q->>'estado'
                  when 'completa' then 'compro_cotizado'
                  when 'completa_adicional' then 'compro_cotizado'
                  when 'equivalente_revisada' then 'compro_cotizado'
                  when 'parcial' then 'compra_parcial_revision'
                  when 'diferente' then 'compra_diferente_revision'
                  when 'devolucion' then 'vinculo_con_devolucion'
                  when 'anulada' then 'vinculo_factura_anulada'
                  else 'compra_pendiente_confirmacion' end);
  end if;
  r := luna_privada.compra_27(p_empresa, p_cliente, p_tel, p_chats, p_ficha, p_desde, p_cotizacion, p_verificado);
  -- Si lo único que escribió el cliente después del precio fue un permiso
  -- (explícito, con horario o un «sí»), eso no es seguir negociando. (Igual
  -- que 2.8.1; la aprobación anterior a ese mensaje queda suspendida aparte.)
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

-- ── 7. Evaluación de UNA oportunidad (reemplaza la de la 2.8.1) ──────────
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
  v_entrada jsonb;
  v_otro boolean;
  v_cond boolean;
  v_contra boolean;
  v_promo boolean;
begin
  -- 2.8.2.1-A: ANTES de evaluar, una aprobación anterior a un mensaje nuevo
  -- del cliente queda suspendida (sin depender del clasificador).
  perform luna_privada.suspender_2821(p_id, case when p_reserva then 'reserva' else 'evaluacion' end);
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
    -- 2.8.2.1: el control final evalúa con el intento ya «transmitiendo»: es el propio.
    select i.id into v_propio from luna_privada.intentos_27 i where i.oportunidad = o.id and i.estado in ('reservado', 'transmitiendo');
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
  v_entrada := luna_privada.entrada_2821(o.empresa, v_tel, o.chat);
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
         coalesce(bool_or(cl = 'temporal' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'otro_canal' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'condicionado' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'contradictorio' and t >= o.momento_precio - interval '24 hours'), false),
         coalesce(bool_or(cl = 'no_promociones' and t >= o.momento_precio - interval '24 hours'), false)
    into v_no, v_canal, v_neg, v_temp, v_otro, v_cond, v_contra, v_promo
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
  elsif v_promo then
    v_terminal := 'descartado'; v_motivo := 'rechazo_promociones'; v_resultado := 'respondio';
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
  elsif v_otro then
    v_motivo := 'prefiere_otro_canal';
  elsif v_cond then
    v_motivo := 'permiso_condicionado';
  elsif v_contra then
    v_motivo := 'consentimiento_contradictorio';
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
    if v_conv->>'clase' = 'explicito' and v_tel is not null and not (v_no or v_canal or v_neg or v_otro or v_cond or v_contra or v_promo) then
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
    elsif v_conv->>'clase' = 'afirmativo' and not (v_no or v_canal or v_neg or v_otro or v_cond or v_contra or v_promo) then
      v_cons_estado := 'sugerido';            -- «sí» a la pregunta: lo confirma una persona
    elsif v_no or v_canal or v_neg or v_otro or v_contra or v_promo or exists (select 1 from luna_privada.consentimientos_27 k where k.empresa = o.empresa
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
                            coalesce(btrim(o.producto), ''), v_prod,
                            -- 2.8.2.1-A: cualquier mensaje nuevo del cliente cambia la huella.
                            v_entrada->>'huella'));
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
      if v_aprob is null and o.suspendida_en is not null then
        -- 2.8.2.1-D: tras suspender por un mensaje nuevo, la aprobación
        -- automática NO se regenera: hace falta una persona.
        v_estado := 'pendiente_aprobacion';
      else
        if v_aprob is null then
          insert into luna_privada.aprobaciones_27 (empresa, oportunidad, tipo, origen, creado, huella, mensaje,
                 telefono, cliente, precio_msg, consentimiento_id, modo, config_version, vence, entrada_huella)
          values (o.empresa, o.id, 'automatica', 'evaluacion_automatica', v_ahora, v_haprob, v_mensaje, v_tel, v_cli,
                  o.precio_msg, v_cons, 'automatico', (cfg->>'version')::bigint,
                  v_ahora + make_interval(hours => (cfg->>'aprobacion_horas')::int), v_entrada->>'huella')
          returning id into v_aprob;
          perform luna_privada.fijar_entrada_2821(v_aprob, v_entrada);
        end if;
        v_estado := 'aprobado';
      end if;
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
    clase_cotizacion = v_clase,
    entrada = v_entrada,
    cantidades = case when v_compra ? 'cantidades' then v_compra->'cantidades' else x.cantidades end
  where x.id = o.id;

  return jsonb_build_object('apto', v_apto, 'motivo', coalesce(v_motivo, 'apto'), 'estado', v_estado,
    'mensaje', v_mensaje, 'telefono', v_tel, 'cliente', v_cli, 'huella_aprobacion', v_haprob,
    'aprobacion', v_aprob, 'consentimiento', v_cons, 'modo', v_modo, 'version', (cfg->>'version')::bigint,
    'aprobacion_horas', (cfg->>'aprobacion_horas')::int, 'plantilla_id', v_construido->>'plantilla_id',
    'entrada', v_entrada, 'suspendida', o.suspendida_en is not null);
end $$;

-- ── 8. Reserva y última verificación antes de transmitir ────────────────
create or replace function public.luna27_reservar(p_llave uuid, p_oportunidad uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  emp uuid;
  o luna_privada.oportunidades_27%rowtype;
  r jsonb;
  i luna_privada.intentos_27%rowtype;
  c record;
  v_ap uuid;
  v_cfg luna_privada.config_27%rowtype;
  v_ahora timestamptz;
begin
  perform luna_privada.validar_llave(p_llave);
  select empresa into emp from luna_privada.oportunidades_27 where id = p_oportunidad;
  if emp is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(emp::text, 27));
  -- La configuración no puede cambiar mientras se reserva (y si cambió, se lee la nueva).
  select * into v_cfg from luna_privada.config_27 where empresa = emp for share;
  v_ahora := luna_privada.ahora();
  select * into o from luna_privada.oportunidades_27 where id = p_oportunidad for update;
  if o.estado <> 'aprobado' or not luna_privada.envio_permitido(emp) then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', case when o.estado <> 'aprobado' then 'estado_' || o.estado else 'envio_no_permitido' end);
    return null;
  end if;
  -- 2.8.2.1-A: el cliente escribió después de la aprobación → no se reserva.
  if luna_privada.suspender_2821(o.id, 'reserva') is not null then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', 'mensaje_nuevo_cliente');
    return null;
  end if;
  r := luna_privada.evaluar_una_27(o.id, true);
  if not coalesce((r->>'apto')::boolean, false) then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', r->>'motivo');
    return null;
  end if;
  v_ap := nullif(r->>'aprobacion', '')::uuid;
  if v_ap is null then
    -- 2.8.2.1-D: una oportunidad suspendida no recibe una aprobación automática nueva.
    if r->>'modo' = 'automatico' and not coalesce((r->>'suspendida')::boolean, false) then
      insert into luna_privada.aprobaciones_27 (empresa, oportunidad, tipo, origen, creado, huella, mensaje,
             telefono, cliente, precio_msg, consentimiento_id, modo, config_version, vence)
      values (emp, o.id, 'automatica', 'reserva_automatica', v_ahora, r->>'huella_aprobacion', r->>'mensaje',
              r->>'telefono', nullif(r->>'cliente', '')::uuid, o.precio_msg, nullif(r->>'consentimiento', '')::uuid,
              'automatico', (r->>'version')::bigint, v_ahora + make_interval(hours => (r->>'aprobacion_horas')::int))
      returning id into v_ap;
      perform luna_privada.fijar_entrada_2821(v_ap, r->'entrada');
    else
      -- Modo aprobación sin aprobación HUMANA válida: no se reserva.
      update luna_privada.oportunidades_27 set estado = 'pendiente_aprobacion', aprobacion_id = null where id = o.id;
      insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
      values (emp, o.id, 'reserva_negada', case when coalesce((r->>'suspendida')::boolean, false)
                                                 then 'aprobacion_suspendida' else 'sin_aprobacion_humana' end);
      return null;
    end if;
  end if;
  select * into c from public.sales_conversations where id = o.chat and tenant_id = emp;
  insert into luna_privada.intentos_27 (empresa, oportunidad, precio_msg, chat, telefono, cliente, texto, reservado,
                                        aprobacion_id)
  values (emp, o.id, o.precio_msg, o.chat, r->>'telefono', nullif(r->>'cliente', '')::uuid, r->>'mensaje',
          v_ahora, v_ap)
  on conflict do nothing
  returning * into i;
  if not found then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', 'duplicado_concurrente');
    return null;
  end if;
  update luna_privada.oportunidades_27 set estado = 'reservado', aprobacion_id = v_ap where id = o.id;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  values (emp, o.id, 'reserva', 'apto', jsonb_build_object('intento', i.id, 'aprobacion', v_ap));
  return jsonb_build_object('intento', i.id, 'texto', i.texto,
    'conversacion', c.metadata->>'zernio_conversation_id', 'cuenta', c.metadata->>'zernio_account_id');
end $$;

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
  elsif a.entrada_huella is null
        or a.entrada_huella is distinct from
           luna_privada.entrada_2821(i.empresa, coalesce(a.telefono, i.telefono), o.chat)->>'huella' then
    -- 2.8.2.1-A: ÚLTIMA comprobación antes del proveedor: el cliente escribió
    -- después de la aprobación (o la aprobación no guarda evidencia).
    perform luna_privada.suspender_2821(o.id, 'preparacion');
    v_motivo := case when a.entrada_huella is null then 'aprobacion_sin_evidencia' else 'mensaje_nuevo_cliente' end;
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

-- Control final INMEDIATAMENTE antes de llamar al proveedor (la función de
-- envío lo llama justo antes del HTTP). El que llama GARANTIZA que todavía no
-- llamó al proveedor, así que un cambio cierra el intento SIN transmitir (no
-- queda incierto ni se reenvía). El intervalo residual queda entre esta
-- respuesta y la llamada HTTP (milisegundos): no hay atomicidad posible entre
-- PostgreSQL y un proveedor HTTP externo.
create or replace function public.luna2821_ultimo_control(p_llave uuid, p_intento uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  i luna_privada.intentos_27%rowtype;
  a luna_privada.aprobaciones_27%rowtype;
  o luna_privada.oportunidades_27%rowtype;
  v_ent jsonb;
  v_motivo text;
  v_ahora timestamptz;
  v_modo text;
  v_version bigint;
  r jsonb;
begin
  perform luna_privada.validar_llave(p_llave);
  select * into i from luna_privada.intentos_27 where id = p_intento;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  perform pg_advisory_xact_lock(hashtextextended(i.empresa::text, 27));
  select * into i from luna_privada.intentos_27 where id = p_intento for update;
  v_ahora := luna_privada.ahora();
  if i.estado <> 'transmitiendo' or i.externo is not null then
    return jsonb_build_object('ok', false, 'motivo', 'estado_' || i.estado);
  end if;
  select * into a from luna_privada.aprobaciones_27 where id = i.aprobacion_id;
  select * into o from luna_privada.oportunidades_27 where id = i.oportunidad;
  v_ent := luna_privada.entrada_2821(i.empresa, coalesce(a.telefono, i.telefono), o.chat);
  if not luna_privada.envio_permitido(i.empresa) then
    v_motivo := 'envio_no_permitido';
  elsif a.id is null or a.entrada_huella is null then
    v_motivo := 'aprobacion_sin_evidencia';
  elsif a.entrada_huella is distinct from v_ent->>'huella' then
    v_motivo := 'mensaje_nuevo_cliente';
  elsif exists (select 1 from luna_privada.vinculos_caja_28 k where k.oportunidad = o.id
                 and k.estado in ('seleccionada', 'fallo', 'vinculada') and k.creado >= i.reservado) then
    v_motivo := 'vinculo_caja';
  else
    -- Todo lo demás (compra, vendedor, ventana, exclusión…) se vuelve a evaluar.
    r := luna_privada.evaluar_una_27(o.id, true);
    if not coalesce((r->>'apto')::boolean, false) then v_motivo := coalesce(r->>'motivo', 'no_apto'); end if;
  end if;
  if v_motivo is null then return jsonb_build_object('ok', true); end if;
  update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'ultimo_control_' || v_motivo,
         cerrado = v_ahora, detalle = coalesce(detalle, '{}'::jsonb) || jsonb_build_object('ultimo_control', v_motivo)
   where id = i.id;
  select c.modo, c.version into v_modo, v_version from luna_privada.config_27 c where c.empresa = i.empresa;
  update luna_privada.oportunidades_27 x set
    estado = case when x.estado = 'reservado'
                  then case when v_modo in ('aprobacion', 'automatico') then 'pendiente_aprobacion' else 'evaluado' end
                  else x.estado end,
    aprobacion_id = null, huella = null, decision = 'bloqueado',
    motivo = case when v_motivo = 'mensaje_nuevo_cliente' then 'aprobacion_suspendida' else coalesce(x.motivo, v_motivo) end,
    suspendida_en = case when v_motivo = 'mensaje_nuevo_cliente' then v_ahora else x.suspendida_en end,
    suspendida_motivo = case when v_motivo = 'mensaje_nuevo_cliente' then v_motivo else x.suspendida_motivo end,
    suspendida_msg = case when v_motivo = 'mensaje_nuevo_cliente' then nullif(v_ent->>'ultimo_msg', '')::uuid else x.suspendida_msg end
   where x.id = o.id;
  insert into luna_privada.suspensiones_2821 (empresa, oportunidad, aprobacion, origen, motivo, msg, msg_momento,
         msg_registrado, nuevos, chat, telefono, cliente, config_version, aprobaciones, reservas_canceladas,
         entrada_aprobada, entrada_actual, creado)
  select i.empresa, o.id, a.id, 'ultimo_control', v_motivo, nullif(v_ent->>'ultimo_msg', '')::uuid,
          (v_ent->>'ultimo_momento')::timestamptz, (v_ent->>'ultimo_registrado')::timestamptz,
          greatest((v_ent->>'conteo')::int - coalesce(a.entrada_conteo, 0), 0), o.chat, i.telefono, i.cliente,
          v_version, 0, 1, a.entrada_huella, v_ent->>'huella', v_ahora
   where v_motivo = 'mensaje_nuevo_cliente';
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  values (i.empresa, o.id, 'cancelacion', 'ultimo_control_' || v_motivo, jsonb_build_object('intento', i.id));
  return jsonb_build_object('ok', false, 'motivo', v_motivo);
end $$;

-- La función de envío no pudo hacer el control final (la base no respondió o
-- devolvió vacío) y por eso NO llamó al proveedor. Si la base vuelve a
-- responder, se cierra el intento como «no transmitido» (cancelado): no queda
-- incierto, no cuenta para los límites y la aprobación queda revocada (hace
-- falta una nueva). Solo aplica a un intento «transmitiendo» sin id externo.
create or replace function public.luna2821_no_transmitido(p_llave uuid, p_intento uuid, p_motivo text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  i luna_privada.intentos_27%rowtype;
  v_ahora timestamptz;
  v_modo text;
begin
  perform luna_privada.validar_llave(p_llave);
  select * into i from luna_privada.intentos_27 where id = p_intento;
  if not found then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(i.empresa::text, 27));
  select * into i from luna_privada.intentos_27 where id = p_intento for update;
  if i.estado <> 'transmitiendo' or i.externo is not null then return false; end if;
  v_ahora := luna_privada.ahora();
  update luna_privada.intentos_27 set estado = 'cancelado', cerrado = v_ahora,
         cancelado_motivo = 'no_transmitido_' || left(coalesce(nullif(p_motivo, ''), 'control_no_disponible'), 60),
         detalle = coalesce(detalle, '{}'::jsonb) || jsonb_build_object('no_transmitido', p_motivo)
   where id = i.id;
  update luna_privada.aprobaciones_27 set revocada_en = coalesce(revocada_en, v_ahora),
         revocada_motivo = coalesce(revocada_motivo, 'no_transmitido')
   where id = i.aprobacion_id;
  select modo into v_modo from luna_privada.config_27 where empresa = i.empresa;
  update luna_privada.oportunidades_27 x
     set estado = case when v_modo in ('aprobacion', 'automatico') then 'pendiente_aprobacion' else 'evaluado' end,
         aprobacion_id = null, huella = null
   where x.id = i.oportunidad and x.estado = 'reservado';
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  values (i.empresa, i.oportunidad, 'cancelacion', 'no_transmitido', jsonb_build_object('intento', i.id, 'motivo', p_motivo));
  return true;
end $$;

-- ── 9. Administrador ─────────────────────────────────────────────────────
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
  v_ap uuid;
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
    -- 2.8.2.1-A: la persona aprueba lo que VIO. Si el cliente escribió después
    -- (la huella mostrada no coincide con la actual), hay que revisar de nuevo.
    -- (La bandeja manda la huella calculada al CARGARSE; un cliente viejo sin
    -- huella no se compara: la aprobación igual guarda la evidencia actual y
    -- cualquier mensaje posterior la suspende.)
    if nullif(p_datos->>'entrada', '') is not null and p_datos->>'entrada' is distinct from r->'entrada'->>'huella' then
      raise exception 'El cliente escribió después de que usted abrió esta tarjeta: revise la conversación y vuelva a aprobar';
    end if;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'reemplazada');
    insert into luna_privada.aprobaciones_27 (empresa, oportunidad, tipo, origen, usuario, creado, huella, mensaje,
           telefono, cliente, precio_msg, consentimiento_id, alcance, modo, config_version, vence)
    values (t, o.id, 'humana', 'bandeja', u, v_ahora, r->>'huella_aprobacion', r->>'mensaje', r->>'telefono',
            nullif(r->>'cliente', '')::uuid, o.precio_msg, nullif(r->>'consentimiento', '')::uuid, 'oportunidad',
            r->>'modo', (r->>'version')::bigint, v_ahora + make_interval(hours => (v_cfg->>'aprobacion_horas')::int))
    returning id into v_ap;
    perform luna_privada.fijar_entrada_2821(v_ap, r->'entrada');
    -- Nueva aprobación humana con evidencia nueva: la suspensión anterior queda atendida.
    update luna_privada.oportunidades_27 set decidido_por = u, decidido_en = v_ahora,
           suspendida_en = null, suspendida_msg = null, suspendida_motivo = null where id = o.id;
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
    -- 2.8.2.1-F: la clase sale de las CANTIDADES (no solo de qué productos).
    if v_clase <> 'equivalente' and v_prods is not null then
      update luna_privada.vinculos_venta_27 w set clase = case luna_privada.cantidades_2821(o.id)->>'estado'
          when 'completa' then 'confirmada' when 'completa_adicional' then 'confirmada' when 'parcial' then 'parcial'
          when 'diferente' then 'distinta' else 'pendiente' end
       where w.oportunidad = o.id and w.factura_id = v_fac and w.anulado_en is null;
    end if;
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
    if v_canal not in ('whatsapp', 'llamada', 'correo', 'instagram', 'messenger') then raise exception 'Canal inválido'; end if;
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

-- ── 10. Caja: permisos comerciales (2.8.2.1-E) ───────────────────────────
-- Se reutiliza el modelo de MotoFlow: rol por empresa (usuarios_empresas
-- manda sobre el del perfil en esa empresa) + user_module_permissions.
--   operar      admin/owner, o módulo «ventas» con Ver Y Editar (facturar)
--   supervisar  admin/owner, o supervisor/gerente con «ventas» Ver y Editar
--   anular      admin/owner, o supervisor con «ventas» y «luna-vinculos» (Editar)
-- Usuario bloqueado o eliminado en Auth, sesión vencida o sin pertenencia a
-- la empresa activa = sin acceso. Solo consulta («ventas» sin Editar) = sin acceso.
create or replace function luna_privada.caja_perfil_2821() returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  t uuid := public.get_user_tenant();
  u uuid := auth.uid();
  v_ue boolean;
  v_ue_admin boolean;
  v_ue_sup boolean;
  v_prol text;
  v_admin boolean;
  v_sup boolean;
  v_ventas boolean;
  v_lv boolean;
begin
  if u is null then raise exception 'Sesión vencida: vuelva a entrar' using errcode = '42501'; end if;
  if t is null then raise exception 'Usuario sin empresa activa' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users w where w.id = u and w.deleted_at is null
                  and (w.banned_until is null or w.banned_until <= now())) then
    raise exception 'Usuario desactivado' using errcode = '42501';
  end if;
  select count(*) > 0, coalesce(bool_or(lower(ue.rol) in ('owner', 'admin')), false),
         coalesce(bool_or(lower(ue.rol) in ('supervisor', 'gerente', 'manager')), false)
    into v_ue, v_ue_admin, v_ue_sup
    from public.usuarios_empresas ue where ue.user_id = u and ue.tenant_id = t;
  select lower(coalesce(p.role, '')) into v_prol from public.profiles p where p.id = u and p.tenant_id = t;
  if not v_ue and v_prol is null then
    raise exception 'Usuario sin acceso a esta empresa' using errcode = '42501';
  end if;
  v_admin := case when v_ue then v_ue_admin else v_prol in ('owner', 'admin') end;
  v_sup := case when v_ue then v_ue_sup else v_prol in ('supervisor', 'gerente', 'manager') end;
  select coalesce(bool_or(m.module_key = 'ventas' and m.can_view and m.can_edit), false),
         coalesce(bool_or(m.module_key = 'luna-vinculos' and m.can_view and m.can_edit), false)
    into v_ventas, v_lv
    from public.user_module_permissions m where m.user_id = u;
  return jsonb_build_object('tenant', t, 'usuario', u, 'admin', v_admin,
    'operar', v_admin or v_ventas,
    'supervisar', v_admin or (v_sup and v_ventas),
    'anular', v_admin or (v_sup and v_ventas and v_lv));
end $$;

create or replace function luna_privada.caja_exigir_2821(p_permiso text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  p jsonb := luna_privada.caja_perfil_2821();
begin
  if p_permiso <> 'anular' and not coalesce((select ce.feat_luna_vinculacion_caja from public.config_empresa ce
                                             where ce.tenant_id = (p->>'tenant')::uuid), false) then
    raise exception 'La vinculación de WhatsApp en caja no está activa en esta empresa' using errcode = '42501';
  end if;
  if not coalesce((p->>p_permiso)::boolean, false) then
    raise exception '%', case p_permiso
      when 'operar' then 'Sin permiso de ventas (Ver y Editar) para usar la cotización de WhatsApp en caja'
      when 'supervisar' then 'Solo quien hizo la selección o un supervisor autorizado puede hacerlo'
      else 'Solo un administrador o un supervisor con permiso «Luna: vínculos de caja» puede anular o corregir' end
      using errcode = '42501';
  end if;
  return p;
end $$;

-- Compatibilidad: el «portero» de la 2.8.2 ahora exige el permiso de operar.
create or replace function luna_privada.caja_28() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  return (luna_privada.caja_exigir_2821('operar')->>'tenant')::uuid;
end $$;

create or replace function public.luna28_caja_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p jsonb;
  v_flag boolean;
begin
  begin
    p := luna_privada.caja_perfil_2821();
  exception when sqlstate '42501' then
    return jsonb_build_object('activa', false, 'motivo', sqlerrm);
  end;
  select coalesce(ce.feat_luna_vinculacion_caja, false) into v_flag from public.config_empresa ce
   where ce.tenant_id = (p->>'tenant')::uuid;
  return jsonb_build_object('activa', coalesce(v_flag, false) and (p->>'operar')::boolean,
    'bandera', coalesce(v_flag, false),
    'permisos', jsonb_build_object('buscar', (p->>'operar')::boolean, 'seleccionar', (p->>'operar')::boolean,
      'vincular', (p->>'operar')::boolean, 'cancelar_ajena', (p->>'supervisar')::boolean,
      'corregir', (p->>'supervisar')::boolean, 'anular', (p->>'anular')::boolean));
end $$;

-- Ficha mínima para caja: sin conversación, teléfono oculto; el nombre
-- completo solo cuando el cajero ya dio el teléfono o el cliente.
create or replace function luna_privada.ficha_caja_2821(o luna_privada.oportunidades_27, p_completo boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'oportunidad', o.id,
    'codigo', luna_privada.codigo_corto_28(o.id),
    'nombre', case when p_completo then n.nombre
                   else nullif(btrim(split_part(n.nombre, ' ', 1) || ' ' || left(split_part(n.nombre, ' ', 2), 1)
                                     || case when split_part(n.nombre, ' ', 2) <> '' then '.' else '' end), '') end,
    'telefono', luna_privada.tel_oculto(o.telefono),
    'fecha', o.momento_precio,
    'producto', o.producto,
    'productos', coalesce((select jsonb_agg(jsonb_build_object('id', e->>'producto', 'descripcion', e->>'descripcion',
                             'cotizada', e->'cotizada', 'comprada', e->'comprada', 'pendiente', e->'pendiente',
                             'unidad', e->>'unidad') order by e->>'descripcion')
                           from jsonb_array_elements(q.c->'lineas') e), '[]'::jsonb),
    'compra', q.c->>'estado',
    'precio_cotizado', (select substring(m.message_text from '(?:RD\s*\$\s*)?[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{2})?|(?:RD\s*\$\s*)?[0-9]{3,6}')
                          from public.sales_messages m where m.id = o.precio_msg and m.tenant_id = o.empresa),
    'precio_nota', 'Precio del chat: solo informativo. Se factura al precio actual.',
    'cotizador', coalesce(o.cotizador, 'luna'),
    'seleccionada', exists (select 1 from luna_privada.vinculos_caja_28 k where k.oportunidad = o.id
                             and (k.estado = 'fallo' or (k.estado = 'seleccionada' and k.vence > luna_privada.ahora()))))
  from (select coalesce((select k.nombre from public.clientes k where k.id = o.cliente and k.tenant_id = o.empresa),
                        (select nullif(btrim(c.customer_name), '') from public.sales_conversations c
                          where c.id = o.chat and c.tenant_id = o.empresa)) nombre) n,
       (select luna_privada.cantidades_2821(o.id) c) q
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
  select coalesce(jsonb_agg(luna_privada.ficha_caja_2821(o, v_metodo in ('telefono', 'solicitud', 'cliente'))
                            order by o.momento_precio desc), '[]'::jsonb) into v_lista
    from (select o.* from luna_privada.oportunidades_27 o
           where o.empresa = t
             and o.momento_precio > luna_privada.ahora() - interval '30 days'
             and o.estado not in ('excluido', 'rechazado')
             -- Una compra PARCIAL sigue disponible para la siguiente factura;
             -- la completa (o equivalente confirmada) ya no aparece.
             and coalesce(luna_privada.cantidades_2821(o.id)->>'estado', 'sin_vinculo')
                 not in ('completa', 'completa_adicional', 'equivalente_revisada')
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
  update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'vinculo_caja_pendiente', cerrado = v_ahora
   where oportunidad = o.id and estado = 'reservado';
  update luna_privada.oportunidades_27 set huella = null where id = o.id;
  return jsonb_build_object('seleccion', k.id, 'repetida', false, 'vence', k.vence);
end $$;

create or replace function public.luna28_caja_cancelar(p_seleccion uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  p jsonb := luna_privada.caja_exigir_2821('operar');
  t uuid := (p->>'tenant')::uuid;
  k luna_privada.vinculos_caja_28%rowtype;
begin
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion and empresa = t for update;
  if not found then raise exception 'Esa selección no es de esta empresa' using errcode = '42501'; end if;
  if k.usuario <> auth.uid() then perform luna_privada.caja_exigir_2821('supervisar'); end if;
  if k.estado <> 'seleccionada' then return false; end if;
  update luna_privada.vinculos_caja_28 set estado = 'cancelada' where id = k.id;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, k.oportunidad, 'caja', 'cancelada', auth.uid(),
          jsonb_build_object('seleccion', k.id, 'ajena', k.usuario <> auth.uid()));
  update luna_privada.oportunidades_27 set huella = null where id = k.oportunidad;
  return true;
end $$;

-- Vincular DESPUÉS de guardar la factura. Idempotente; nunca toca la factura.
-- La clase sale de las CANTIDADES (todas las facturas vinculadas válidas).
create or replace function public.luna28_caja_vincular(p_seleccion uuid, p_factura uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  p jsonb := luna_privada.caja_exigir_2821('operar');
  t uuid := (p->>'tenant')::uuid;
  u uuid := auth.uid();
  k luna_privada.vinculos_caja_28%rowtype;
  o luna_privada.oportunidades_27%rowtype;
  f record;
  v_q jsonb;
  v_clase text;
  v_cv text;
  v_monto numeric;
  v_ahora timestamptz := luna_privada.ahora();
  v_canc int;
  v_prods uuid[];
begin
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion;
  if not found or k.empresa <> t then raise exception 'Esa selección no es de esta empresa' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(k.oportunidad::text, 28));
  perform pg_advisory_xact_lock(hashtextextended(t::text, 27));
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion for update;
  if k.estado = 'vinculada' then
    if k.factura_id = p_factura then
      return jsonb_build_object('ok', true, 'repetido', true, 'clase', k.clase, 'seleccion', k.id,
        'cantidades', k.cantidades);
    end if;
    raise exception 'Esta selección ya se vinculó a otra factura';
  end if;
  -- La selección de OTRO usuario solo la completa un supervisor (después del
  -- retorno idempotente: repetir un vínculo ya hecho no cambia nada).
  if k.usuario <> u then perform luna_privada.caja_exigir_2821('supervisar'); end if;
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
  if k.estado = 'fallo' and k.factura_id is not null and k.factura_id <> p_factura then
    raise exception 'Esta selección quedó pendiente con otra factura';
  end if;
  if f.created_at > k.vence then
    raise exception 'La factura es posterior al vencimiento de la selección: use el administrador de Luna';
  end if;
  select * into o from luna_privada.oportunidades_27 where id = k.oportunidad;
  insert into luna_privada.vinculos_venta_27 (empresa, oportunidad, factura_id, clase, nota, creado_por, creado)
  values (t, o.id, f.id, 'pendiente', 'Caja (2.8.2): selección ' || k.id, u, v_ahora)
  on conflict do nothing;
  v_q := luna_privada.cantidades_2821(o.id);
  v_clase := case v_q->>'estado'
    when 'completa' then 'completa' when 'completa_adicional' then 'completa_adicional'
    when 'parcial' then 'parcial' when 'diferente' then 'diferente'
    when 'equivalente_revisada' then 'equivalente_revisada'
    when 'unidad_distinta' then 'unidad_distinta'
    when 'desconocida' then 'cantidad_desconocida'
    else 'pendiente_confirmacion' end;
  v_cv := case v_clase when 'completa' then 'confirmada' when 'completa_adicional' then 'confirmada'
                       when 'parcial' then 'parcial' when 'diferente' then 'distinta'
                       when 'equivalente_revisada' then 'equivalente' else 'pendiente' end;
  update luna_privada.vinculos_venta_27 set clase = v_cv
   where oportunidad = o.id and factura_id = f.id and anulado_en is null and clase <> 'equivalente';
  v_prods := array(select (e->>'producto')::uuid from jsonb_array_elements(v_q->'lineas') e);
  select sum(d.importe) into v_monto from public.facturas_detalle d
   where d.factura_id = f.id and d.tenant_id = t and d.producto_id = any (v_prods);
  update luna_privada.vinculos_caja_28 set estado = 'vinculada', factura_id = f.id, clase = v_clase,
         productos_cotizados = v_prods,
         productos_comprados = array(select (e->>'producto')::uuid from jsonb_array_elements(v_q->'lineas') e
                                      where (e->>'comprada')::numeric > 0),
         productos_pendientes = array(select (e->>'producto')::uuid from jsonb_array_elements(v_q->'lineas') e
                                       where coalesce((e->>'pendiente')::numeric, case when (e->>'neta')::numeric > 0 then 0 else 1 end) > 0),
         cantidades = v_q,
         monto_relacionado = coalesce(v_monto, 0), vinculado_en = v_ahora, error = null,
         motivo = case when k.usuario <> u then 'Supervisor vinculó la selección de otro usuario'
                       else 'Cajero seleccionó la cotización y guardó la factura' end
   where id = k.id;
  update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'compra_en_caja', cerrado = v_ahora
   where oportunidad = o.id and estado = 'reservado';
  get diagnostics v_canc = row_count;
  perform luna_privada.revocar_aprobaciones_277(t, o.id, 'compra_en_caja');
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'caja', 'vinculada', u, jsonb_build_object('seleccion', k.id, 'factura', f.id, 'clase', v_clase,
          'metodo', k.metodo, 'caja', k.caja, 'reservas_canceladas', v_canc, 'pendiente', v_q->'cantidad_pendiente'));
  update luna_privada.oportunidades_27 x set huella = null,
         estado = case when x.estado = 'reservado' and not exists (select 1 from luna_privada.intentos_27 i
                         where i.oportunidad = x.id and i.estado <> 'cancelado') then 'evaluado' else x.estado end
   where x.id = o.id;
  perform luna_privada.evaluar_una_27(o.id, false);
  return jsonb_build_object('ok', true, 'repetido', false, 'clase', v_clase, 'seleccion', k.id,
    'pendientes', coalesce(cardinality((select productos_pendientes from luna_privada.vinculos_caja_28 where id = k.id)), 0),
    'cantidad_pendiente', v_q->'cantidad_pendiente', 'cantidades', v_q);
end $$;

create or replace function public.luna28_caja_registrar_fallo(p_seleccion uuid, p_factura uuid, p_error text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  p jsonb := luna_privada.caja_exigir_2821('operar');
  t uuid := (p->>'tenant')::uuid;
  k luna_privada.vinculos_caja_28%rowtype;
begin
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion and empresa = t for update;
  if not found then raise exception 'Esa selección no es de esta empresa' using errcode = '42501'; end if;
  if k.usuario <> auth.uid() then perform luna_privada.caja_exigir_2821('supervisar'); end if;
  if k.estado not in ('seleccionada', 'fallo') then return false; end if;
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

-- Deshacer / corregir un vínculo: administrador o supervisor autorizado.
-- La factura no cambia; la oportunidad queda en revisión humana.
create or replace function public.luna28_caja_anular(p_seleccion uuid, p_motivo text, p_clase text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  p jsonb := luna_privada.caja_exigir_2821(case when p_clase = 'equivalente_revisada' then 'supervisar' else 'anular' end);
  t uuid := (p->>'tenant')::uuid;
  u uuid := auth.uid();
  k luna_privada.vinculos_caja_28%rowtype;
begin
  if length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indique el motivo'; end if;
  select * into k from luna_privada.vinculos_caja_28 where id = p_seleccion and empresa = t for update;
  if not found then raise exception 'Ese vínculo no es de esta empresa' using errcode = '42501'; end if;
  if p_clase = 'equivalente_revisada' then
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

-- ── 11. Métricas 2.8.2.1 (se suman a las de la 2.8.1) ────────────────────
create or replace function luna_privada.metricas_2821(t uuid, d1 timestamptz, d2 timestamptz) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'aprobaciones_suspendidas', (select count(*) from luna_privada.suspensiones_2821 s
                                  where s.empresa = t and s.creado >= d1 and s.creado < d2),
    'reservas_canceladas_por_mensaje', (select coalesce(sum(s.reservas_canceladas), 0) from luna_privada.suspensiones_2821 s
                                         where s.empresa = t and s.creado >= d1 and s.creado < d2),
    'requieren_nueva_aprobacion', (select count(*) from luna_privada.oportunidades_27 o
                                    where o.empresa = t and o.suspendida_en is not null
                                      and o.estado in ('pendiente_aprobacion', 'evaluado')),
    'restricciones_canal', (select count(distinct p.telefono) from luna_privada.preferencias_canal_2821 p
                             where p.empresa = t and p.momento >= d1 and p.momento < d2 and p.canal = 'whatsapp'
                               and p.estado in ('bloqueado', 'suspendido', 'condicionado')),
    'preferencias_otro_canal', (select count(distinct p.telefono) from luna_privada.preferencias_canal_2821 p
                                 where p.empresa = t and p.momento >= d1 and p.momento < d2 and p.estado = 'preferido'),
    'compras_parciales_cantidad', (select count(*) from luna_privada.oportunidades_27 o
                                    where o.empresa = t and o.momento_precio >= d1 and o.momento_precio < d2
                                      and o.cantidades->>'estado' = 'parcial'),
    'compras_cantidad_desconocida', (select count(*) from luna_privada.oportunidades_27 o
                                      where o.empresa = t and o.momento_precio >= d1 and o.momento_precio < d2
                                        and o.cantidades->>'estado' in ('desconocida', 'unidad_distinta')),
    'compras_completas_cantidad', (select count(*) from luna_privada.oportunidades_27 o
                                    where o.empresa = t and o.momento_precio >= d1 and o.momento_precio < d2
                                      and o.cantidades->>'estado' in ('completa', 'completa_adicional', 'equivalente_revisada'))) $$;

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
      'suspendida', case when o.suspendida_en is not null then jsonb_build_object('en', o.suspendida_en,
                      'motivo', o.suspendida_motivo,
                      'tipo_mensaje', (select m.message_type from public.sales_messages m
                                        where m.id = o.suspendida_msg and m.tenant_id = o.empresa)) end,
      -- Huella CALCULADA al cargar la bandeja (lo que la persona ve ahora).
      'entrada', case when o.estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto')
                      then luna_privada.entrada_2821(o.empresa, o.telefono, o.chat)->>'huella' end,
      'cantidades', o.cantidades,
      'canales', (select jsonb_object_agg(p.canal, p.estado) from (
                    select distinct on (pc.canal) pc.canal, pc.estado from luna_privada.preferencias_canal_2821 pc
                     where pc.empresa = o.empresa and o.telefono is not null and pc.telefono = o.telefono
                     order by pc.canal, pc.momento desc, pc.id) p),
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

  met := luna_privada.metricas_27(t, d1, d2, p_vendedor) || luna_privada.metricas_2821(t, d1, d2);
  return jsonb_build_object('config', coalesce(cfg, jsonb_build_object('existe', false)),
    'bandeja', bandeja, 'metricas', met,
    'vendedores', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'nombre', v.nombre) order by v.nombre)
                              from public.vendedores v where v.tenant_id = t and coalesce(v.activo, true)), '[]'::jsonb));
end $$;

-- ── 12. Auditoría diaria: misma firma, mismo destinatario y horario ──────
create or replace function luna_privada.resumen_27_html(dia date) returns text
language plpgsql stable security invoker set search_path = '' as $f$
declare
  e constant uuid := '00000000-0000-0000-0000-000000000001';
  d1 timestamptz := dia::timestamp at time zone 'America/Santo_Domingo';
  d2 timestamptz := (dia + 1)::timestamp at time zone 'America/Santo_Domingo';
  cfg record;
  m jsonb;
  m2 jsonb;
  bloqueos text;
  det numeric;
  caja boolean;
begin
  select * into cfg from luna_privada.config_27 where empresa = e;
  if not found then return null; end if;
  m := luna_privada.metricas_27(e, d1, d2, null);
  m2 := luna_privada.metricas_2821(e, d1, d2);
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
    <p><b>Seguridad 2.8.2.1</b>: %s aprobaciones suspendidas por un mensaje nuevo del cliente · %s clientes con restricción o preferencia de canal · %s compras parciales por cantidad · %s con cantidad desconocida (revisión).</p>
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
    m2->>'aprobaciones_suspendidas', m2->>'restricciones_canal', m2->>'compras_parciales_cantidad',
    m2->>'compras_cantidad_desconocida',
    m->>'simulados', m->>'duplicados_bloqueados', m->>'fallos_validacion',
    m->>'compras_probables', m->>'compras_no_verificables', m->>'revision_humana',
    (select count(*) from luna_privada.oportunidades_27 where empresa = e and momento_precio >= d1 and momento_precio < d2
       and motivo = 'sin_consentimiento'),
    coalesce(bloqueos, 'sin bloqueos registrados'));
exception when others then
  return format('<h3>Seguimiento comercial (Luna 2.8)</h3><p style="color:#b91c1c"><b>Sección no disponible</b>: %s (%s). Revisar en la base.</p>',
                left(sqlerrm, 200), sqlstate);
end $f$;

-- ── 13. Permisos ─────────────────────────────────────────────────────────
revoke all on function luna_privada.entrada_cliente_2821() from public, anon, authenticated;
revoke all on function luna_privada.suspender_2821(uuid, text), luna_privada.entrada_2821(uuid, text, uuid),
  luna_privada.cantidades_2821(uuid), luna_privada.caja_perfil_2821(), luna_privada.caja_exigir_2821(text)
  from public, anon, authenticated;
revoke all on function public.luna27_reservar(uuid, uuid), public.luna27_preparar(uuid, uuid),
  public.luna2821_ultimo_control(uuid, uuid), public.luna2821_no_transmitido(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.luna27_reservar(uuid, uuid), public.luna27_preparar(uuid, uuid),
  public.luna2821_ultimo_control(uuid, uuid), public.luna2821_no_transmitido(uuid, uuid, text) to service_role;
revoke all on function public.luna28_caja_estado(), public.luna28_caja_buscar(jsonb),
  public.luna28_caja_seleccionar(uuid, text, text), public.luna28_caja_cancelar(uuid),
  public.luna28_caja_vincular(uuid, uuid), public.luna28_caja_registrar_fallo(uuid, uuid, text),
  public.luna28_caja_anular(uuid, text, text) from public, anon;
grant execute on function public.luna28_caja_estado(), public.luna28_caja_buscar(jsonb),
  public.luna28_caja_seleccionar(uuid, text, text), public.luna28_caja_cancelar(uuid),
  public.luna28_caja_vincular(uuid, uuid), public.luna28_caja_registrar_fallo(uuid, uuid, text),
  public.luna28_caja_anular(uuid, text, text) to authenticated;

commit;
SELECT public.registrar_migracion('luna_seguimiento_2821.sql');
