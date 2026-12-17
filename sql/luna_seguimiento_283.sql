-- ============================================================
-- Luna 2.8.3-A + 2.8.3-B (17/12/2026)
-- ------------------------------------------------------------
-- Autorización expresa del propietario (17/12/2026):
--   · 2.8.3-A: piloto REAL de vinculación en caja, SOLO Repuestos Morla,
--     con participantes autorizados por usuario, 7 días, pausa inmediata.
--   · 2.8.3-B: corrección ESTRUCTURAL del consentimiento: cualquier mensaje
--     auténtico del cliente posterior a la cotización suspende el
--     seguimiento por abandono, antes y después de aprobar, salvo una base
--     nueva verificable (solicitud identificable + respuesta inequívoca +
--     registro humano con evidencia).
-- NO cambia: modo = simulacion, envio_real_autorizado = false,
--   consentimiento_auto = false, horas_espera = 18, LUNA_27_ENVIO_REAL
--   ausente. Activar caja NO activa WhatsApp. No toca facturas, inventario,
--   precios, NCF/e-CF/ITBIS, caja, comisiones ni cuentas por cobrar.
-- Encima de la 2.8.2.1 (misma firma de todas las RPC existentes).
-- Reversión: sql/luna_seguimiento_283_revertir.sql
-- ============================================================
begin;

-- ── 0. Tablas nuevas ─────────────────────────────────────────────────────
-- Un piloto por empresa. «vigente» = activo y dentro de [inicio, fin).
create table if not exists luna_privada.piloto_caja_283 (
  empresa uuid primary key,
  estado text not null default 'configurado'
    check (estado in ('configurado', 'activo', 'pausado', 'finalizado')),
  dias int not null default 7 check (dias between 1 and 60),
  inicio timestamptz,
  fin timestamptz,
  activado_por uuid,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now(),
  nota text,
  check (estado = 'configurado' or (inicio is not null and fin is not null and fin >= inicio))
);
-- Quién puede USAR la función en caja (además de su permiso de ventas).
create table if not exists luna_privada.piloto_participantes_283 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  usuario uuid not null,
  estado text not null default 'activo' check (estado in ('activo', 'retirado')),
  incorporado_en timestamptz not null,
  incorporado_por uuid not null,
  retirado_en timestamptz,
  retirado_por uuid,
  motivo text
);
create unique index if not exists piloto_participantes_283_activo
  on luna_privada.piloto_participantes_283 (empresa, usuario) where estado = 'activo';
-- Historial de cada cambio del piloto (nunca se borra).
create table if not exists luna_privada.piloto_historial_283 (
  id bigserial primary key,
  empresa uuid not null,
  accion text not null,
  usuario uuid,
  actor uuid,
  motivo text,
  datos jsonb,
  creado timestamptz not null default now()
);
create index if not exists piloto_historial_283_empresa on luna_privada.piloto_historial_283 (empresa, creado desc);

-- Lo que el cliente escribió DESPUÉS de la cotización (evidencia para la persona).
alter table luna_privada.oportunidades_27 add column if not exists respuesta_posterior jsonb;
-- Consentimiento VERIFICADO por una persona con la evidencia del chat (2.8.3-B).
alter table luna_privada.consentimientos_27 add column if not exists verificado_por uuid;
alter table luna_privada.consentimientos_27 add column if not exists evidencia jsonb;
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_fuente_tipo;
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_fuente_tipo
  check (fuente_tipo in ('manual', 'conversacion', 'verificado_283'));

-- ── 1. Clasificador conservador (2.8.3-B) ────────────────────────────────
-- El de la 2.8.2.1 queda como «base» con su mismo cuerpo; el público
-- (mismo nombre, todos los que lo llaman siguen igual) agrega:
--   a) frases de negativa/revocación/reclamo que la base leía como permiso
--      (las 3 de Codex y su familia);
--   b) regla estructural: un «permiso» que trae una negación (no, nunca,
--      jamás, niego, olvida, desacuerdo, prohíbe, evita, insiste…) NUNCA es
--      permiso: queda «contradictorio». Así una frase nueva con negación no
--      vuelve a producir un permiso.
create or replace function luna_privada.clasificar_base_2821(t text) returns text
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

create or replace function luna_privada.clasificar_283_previo(x text) returns text
language sql immutable set search_path = '' as $$
  select case
    -- Exclusión / prohibición de contacto
    when x ~ '\m(me niego|nos negamos|me rehuso|nos rehusamos|me opongo|nos oponemos)\M'
      then 'no_contacto'
    -- «No estoy de acuerdo con que (me) vuelvan/sigan a contactarme» (no «…con el precio, mándame otra»).
    when x ~ '\mno (estoy|estamos) de acuerdo (con |en )?(que )?(me |nos )?(vuelv\w*|sig\w*|est\w*|anden|me )?( a)? ?(me )?(escri[bv]\w*|contact\w*|contat\w*|mand\w*|envi\w*|avis\w*|molest\w*|textea\w*|(ll|y)am\w*)\M'
      then 'no_contacto'
    -- «Olvídate de escribirme» (no «no te olvides de avisarme», que es lo contrario).
    when x ~ '\m(olvidate|olvidense|olvidese|olvidalo|olvida|olvidar) (de |que )?(me |nos )?(escri[bv]\w*|contact\w*|contat\w*|mand\w*|envi\w*|avis\w*|textea\w*|(ll|y)am\w*)\M'
         and x !~ '\mno (te |se |le |les )?olvid'
      then 'no_contacto'
    when x ~ '\mno (te |le |les |lo |la )?(doy|damos|di|dimos|he dado|daria|voy a dar) (la |mi |ningun\w* |el )?(autorizacion|permiso|consentimiento)\M'
      then 'no_contacto'
    -- Reclamo por el contacto («¿quién te autorizó a contactarme?»), no cualquier «¿quién le dijo eso?».
    when x ~ '\mquien (te |le |les |lo |la )?(autoriz\w*|dio (el )?permiso|dio (la )?autorizacion|dijo que (me |nos )?(podia\w* |pued\w* )?(escri[bv]\w*|contact\w*|avis\w*|(ll|y)am\w*|mand\w*))\M'
      then 'no_contacto'
    when x ~ '\mno (quiero|deseo|voy a) (autorizar|dar permiso|dar autorizacion|aceptar)\M'
      then 'no_contacto'
    when x ~ '\m(evitame|evitenme|eviteme|evitanos) (esos |estos |los |tus |sus |sus )?(mensaje\w*|whatsapp\w*|texto\w*|correo\w*|llamada\w*)\M'
      then 'no_contacto'
    when x ~ '\mno (quiero|deseo|me gusta) (que )?(me |nos )?insist\w*\M' or x ~ '\m(no|deja de|dejen de|dejes de|paren de) insist\w*\M'
      then 'no_contacto'
    when x ~ '\mpara que (me |nos )?(estas|esta|estan|sigue\w*|vuelve\w*) (escribiendo|contactando|llamando|mandando|textean\w*|molestando)\M'
      then 'no_contacto'
    when x ~ '\mno (estoy|estamos) interesad\w* en que (me |nos )?(escri[bv]\w*|contact\w*|avis\w*|mand\w*|envi\w*|(ll|y)am\w*)\M'
      then 'no_contacto'
    -- Revocación / el cliente niega haber dado permiso
    when x ~ '\mno (recuerdo|me acuerdo de) (haber(te|le|les)? )?(dado|dar|haber dado) (ningun |el |la |mi )?(permiso|autorizacion|consentimiento)\M'
      then 'revocacion'
    when x ~ '\m(jamas|nunca) (te |le |les )?(dije|pedi|autorice|dimos|di|dije yo) (que )?(me |nos )?(escri[bv]\w*|contact\w*|avis\w*|(ll|y)am\w*|mand\w*)\M'
      then 'revocacion'
    -- Negativa comercial: ya compró / sigue por su cuenta / no ahora
    when x ~ '\mya (lo |la |los |las )?(resolvi|compre|consegui|tengo|compramos|resolvimos)\M'
      then 'negativo'
    when x ~ '\m(lo|la|los|las) (voy|vamos) a (conseguir|buscar|comprar) (en otro|por otro|en otra)\M'
      then 'negativo'
    when x ~ '\mya no (me |nos )?(hace|hacen) falta\M' or x ~ '\mme canse de esperar\M'
         or x ~ '\mdeja (eso|esto) (asi|ahi|quieto)\M' or x ~ '\mno tengo (dinero|cuarto\w*|chele\w*|presupuesto)\M'
         or x ~ '\m(yo|nosotros) (paso|pasamos|voy|vamos) por (alla|ahi|la tienda|el negocio)\M'
         or x ~ '\msi (me|nos) interesa (yo |nosotros )?(te |le |les )?(digo|aviso|escribo|llamo|dejo saber)\M'
      then 'negativo'
    else null end $$;

create or replace function luna_privada.clasificar_consentimiento_277(t text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  x text := luna_privada.normalizar_277(t);
  r text;
  limpio text;
begin
  r := luna_privada.clasificar_283_previo(x);
  if r = 'negativo' then
    -- «Ya compré, no me escribas»: la prohibición de contacto pesa más que la negativa comercial.
    limpio := luna_privada.clasificar_base_2821(t);
    if limpio in ('no_contacto', 'revocacion') then return limpio; end if;
    return r;
  end if;
  if r is not null then return r; end if;
  r := luna_privada.clasificar_base_2821(t);
  if r in ('explicito', 'afirmativo', 'explicito_llamada') then
    -- Regla estructural: un permiso con negación no es permiso.
    limpio := regexp_replace(x, '\m(no me molesta|no hay problema|no tengo problema|no tengo inconveniente|no hay lio|no hay pena|por que no|como no|no hay de que|no te preocupes|no se preocupe)\M', ' ', 'g');
    -- «No me llames, escríbeme»: negar la LLAMADA no niega el permiso de escribir.
    limpio := regexp_replace(limpio, '\m(no|ni) (me |nos )?(quiero que (me )?)?(ll|y)am\w*\M', ' ', 'g');
    if limpio ~ '\m(no|nunca|jamas|ni|tampoco|nadie|niego|negamos|nego|olvid\w*|desacuerdo|prohib\w*|evit\w*|insist\w*|rehus\w*|opongo)\M' then
      return 'contradictorio';
    end if;
  end if;
  return r;
end $$;

-- Tipo de una respuesta (para la persona que revisa; NO decide permisos).
create or replace function luna_privada.tipo_respuesta_283(p_texto text, p_tipo text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  t text := lower(coalesce(p_tipo, 'text'));
  x text := btrim(coalesce(p_texto, ''));
  c text;
begin
  if t in ('image', 'imagen', 'photo', 'foto') then return 'fotografia'; end if;
  if t in ('audio', 'voice', 'ptt', 'nota_voz') then
    return case when x = '' then 'audio_sin_transcripcion' else 'audio' end;
  end if;
  if t in ('sticker') then return 'sticker'; end if;
  if t in ('document', 'documento', 'file', 'archivo') then return 'documento'; end if;
  if t in ('video') then return 'video'; end if;
  if t in ('location', 'ubicacion', 'contact', 'contacto') then return 'otro_contenido'; end if;
  if x = '' then return 'vacio'; end if;
  if x !~ '[[:alnum:]]' then return 'emoji'; end if;
  c := luna_privada.clasificar_consentimiento_277(x);
  return case c
    when 'no_contacto' then 'exclusion_permanente'
    when 'revocacion' then 'revocacion'
    when 'canal_prohibido' then 'prohibicion_canal'
    when 'otro_canal' then 'prohibicion_canal'
    when 'no_promociones' then 'negativa_comercial'
    when 'negativo' then case
        when luna_privada.normalizar_277(x) ~ '\mya (lo |la |los |las )?(resolvi|compre|consegui|tengo|compramos)\M' then 'producto_adquirido'
        when luna_privada.normalizar_277(x) ~ '\m(yo|nosotros) (te |le |les )?(aviso|escribo|llamo|digo|dejo saber|paso|pasamos|comunico)\M'
          or luna_privada.normalizar_277(x) ~ '\msi (me|nos) interesa\M' then 'continua_por_su_cuenta'
        else 'negativa_comercial' end
    when 'temporal' then 'restriccion_temporal'
    when 'condicionado' then 'restriccion_temporal'
    when 'explicito' then 'consentimiento_aparente'
    when 'explicito_llamada' then 'consentimiento_aparente'
    when 'afirmativo' then 'respuesta_ambigua'
    when 'contradictorio' then 'respuesta_ambigua'
    else case when x ~ '\?' or length(x) > 25 then 'conversacion_activa' else 'respuesta_ambigua' end
  end;
end $$;

-- ── 2. Respuesta posterior a la cotización (2.8.3-B) ─────────────────────
-- TODO mensaje auténtico del cliente después de la cotización, en cualquier
-- chat del mismo teléfono de la MISMA empresa. Cuenta si la hora del
-- proveedor O la de registro es posterior (un mensaje que llega fuera de
-- orden también cuenta). Confirmaciones de lectura/entrega, eventos internos
-- y mensajes del agente o del vendedor NO cuentan; los webhooks repetidos no
-- crean filas. No depende del clasificador.
create or replace function luna_privada.respuesta_posterior_283(p_empresa uuid, p_tel text, p_chat uuid, p_desde timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  with chats as (
    select p_chat id where p_chat is not null
    union
    select h.id from public.sales_conversations h
     where p_tel is not null and h.tenant_id = p_empresa and luna_privada.tel_rd(h.customer_phone) = p_tel),
  m as (
    select u.id, u.message_text, u.message_type, coalesce(u.enviado_en, u.created_at) momento, u.created_at registrado,
           u.conversation_id
      from public.sales_messages u join chats c on c.id = u.conversation_id
     where u.tenant_id = p_empresa and u.sender_type = 'user'
       and coalesce(u.message_type, 'text') not in ('system', 'status', 'receipt', 'read', 'delivery', 'reaction_removed')
       and p_desde is not null
       and (coalesce(u.enviado_en, u.created_at) > p_desde or u.created_at > p_desde)
       and least(coalesce(u.enviado_en, u.created_at), u.created_at) <= luna_privada.ahora())
  select case when count(*) = 0 then jsonb_build_object('hay', false, 'conteo', 0)
    else jsonb_build_object(
      'hay', true,
      'conteo', count(*),
      'ultimo_msg', (array_agg(m.id order by greatest(m.momento, m.registrado) desc, m.id desc))[1],
      'ultimo_momento', max(greatest(m.momento, m.registrado)),
      'primero_momento', min(least(m.momento, m.registrado)),
      'otro_chat', bool_or(m.conversation_id <> p_chat),
      'fuera_de_orden', bool_or(m.momento <= p_desde and m.registrado > p_desde),
      'tipo', (array_agg(luna_privada.tipo_respuesta_283(m.message_text, m.message_type)
                         order by greatest(m.momento, m.registrado) desc, m.id desc))[1],
      'tipos', (select jsonb_agg(distinct luna_privada.tipo_respuesta_283(z.message_text, z.message_type)) from m z))
    end
  from m $$;

-- ¿Hay una base NUEVA y verificable para seguir pese a la respuesta?
-- Solo un consentimiento «verificado_283» registrado por una persona, para
-- ESTA oportunidad, canal WhatsApp, propósito seguimiento, vigente, sin
-- revocar, cuya respuesta es el ÚLTIMO mensaje del cliente posterior a la
-- cotización, a una solicitud de permiso identificable del agente en el
-- mismo chat (después de la cotización y antes de la respuesta), con la
-- respuesta clasificada como permiso explícito (sin negación) y sin
-- exclusión ni revocación posteriores. Devuelve el id o null.
create or replace function luna_privada.base_valida_283(p_opp uuid) returns uuid
language plpgsql stable set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  r jsonb;
  k record;
  v_tel text;
begin
  select * into o from luna_privada.oportunidades_27 where id = p_opp;
  if not found then return null; end if;
  v_tel := o.telefono;
  r := luna_privada.respuesta_posterior_283(o.empresa, v_tel, o.chat, o.momento_precio);
  if not coalesce((r->>'hay')::boolean, false) then return null; end if;
  for k in
    select c.* from luna_privada.consentimientos_27 c
     where c.empresa = o.empresa and c.oportunidad = o.id and c.fuente_tipo = 'verificado_283'
       and c.canal = 'whatsapp' and c.proposito = 'seguimiento_cotizacion'
       and c.revocado_en is null and (c.vigente_hasta is null or c.vigente_hasta > luna_privada.ahora())
       and c.msg_respuesta = nullif(r->>'ultimo_msg', '')::uuid
       and c.registrado >= (r->>'ultimo_momento')::timestamptz
     order by c.registrado desc
  loop
    if exists (
      select 1 from public.sales_messages s join public.sales_messages a on a.id = k.msg_respuesta
       where s.id = k.msg_solicitud and s.tenant_id = o.empresa and a.tenant_id = o.empresa
         and s.sender_type = 'agent' and a.sender_type = 'user'
         and s.conversation_id = a.conversation_id
         and coalesce(s.enviado_en, s.created_at) > o.momento_precio
         and coalesce(s.enviado_en, s.created_at) < coalesce(a.enviado_en, a.created_at)
         and luna_privada.es_solicitud_consentimiento_277(s.message_text)
         and luna_privada.clasificar_consentimiento_277(a.message_text) = 'explicito')
       and not exists (select 1 from public.crm_no_seguir n where n.tenant_id = o.empresa and v_tel is not null
                        and luna_privada.tel_rd(n.telefono) = v_tel)
       and not exists (select 1 from luna_privada.consentimientos_27 x where x.empresa = o.empresa
                        and x.telefono = v_tel and x.revocado_en is not null and x.revocado_en > k.registrado) then
      return k.id;
    end if;
  end loop;
  return null;
end $$;

-- Ninguna aprobación (humana ni automática) se puede crear si el cliente
-- respondió después de la cotización sin una base nueva verificable.
-- Control en la BASE: vale aunque alguien llame directo a la tabla o a la RPC.
create or replace function luna_privada.aprobacion_respuesta_283() returns trigger
language plpgsql set search_path = '' as $$
declare
  o luna_privada.oportunidades_27%rowtype;
  r jsonb;
begin
  select * into o from luna_privada.oportunidades_27 where id = new.oportunidad;
  if not found then return new; end if;
  r := luna_privada.respuesta_posterior_283(o.empresa, coalesce(new.telefono, o.telefono), o.chat, o.momento_precio);
  if coalesce((r->>'hay')::boolean, false) and luna_privada.base_valida_283(o.id) is null then
    raise exception 'Seguimiento suspendido. El cliente respondió después de la cotización. Revise la conversación antes de continuar.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists luna283_aprobacion_respuesta on luna_privada.aprobaciones_27;
create trigger luna283_aprobacion_respuesta before insert on luna_privada.aprobaciones_27
  for each row execute function luna_privada.aprobacion_respuesta_283();

-- ── 3. Compra (2.8.2.1) sin la excepción del «permiso en el chat» ────────
-- Antes: si lo único que el cliente escribió después del precio se
-- clasificaba como permiso, no contaba como respuesta (ese era el agujero:
-- «Me niego a que vuelvan a escribirme» → permiso → apto). Ahora la
-- excepción SOLO vale con una base verificada por una persona.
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
    -- 2.8.3-B: el «permiso» del chat ya no basta: solo una base verificada.
    if v_solo_permiso and luna_privada.base_valida_283(p_opp) is not null then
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

-- ── 4. Evaluación con la regla de respuesta posterior ────────────────────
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
  v_resp jsonb;
  v_base uuid;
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
  -- 2.8.3-B: ¿el cliente escribió después de la cotización? (sin clasificador)
  v_resp := luna_privada.respuesta_posterior_283(o.empresa, v_tel, o.chat, o.momento_precio);
  if coalesce((v_resp->>'hay')::boolean, false) then v_base := luna_privada.base_valida_283(o.id); end if;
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

  -- 2.8.3-B: CUALQUIER respuesta auténtica del cliente posterior a la
  -- cotización suspende el seguimiento por abandono (antes y después de
  -- aprobar, con consentimiento anterior o sin él), salvo una base nueva
  -- verificada por una persona. Las salidas terminales de arriba (compra,
  -- exclusión, cierre) siguen mandando.
  if v_terminal is null and coalesce((v_resp->>'hay')::boolean, false) and v_base is null then
    v_motivo := 'respuesta_posterior';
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
    respuesta_posterior = case when coalesce((v_resp->>'hay')::boolean, false)
                               then (v_resp - 'tipos') || jsonb_build_object('tipos', v_resp->'tipos', 'base', v_base) end,
    cantidades = case when v_compra ? 'cantidades' then v_compra->'cantidades' else x.cantidades end
  where x.id = o.id;

  return jsonb_build_object('apto', v_apto, 'motivo', coalesce(v_motivo, 'apto'), 'estado', v_estado,
    'mensaje', v_mensaje, 'telefono', v_tel, 'cliente', v_cli, 'huella_aprobacion', v_haprob,
    'aprobacion', v_aprob, 'consentimiento', v_cons, 'modo', v_modo, 'version', (cfg->>'version')::bigint,
    'aprobacion_horas', (cfg->>'aprobacion_horas')::int, 'plantilla_id', v_construido->>'plantilla_id',
    'entrada', v_entrada, 'suspendida', o.suspendida_en is not null,
    'respuesta_posterior', v_resp, 'base_nueva', v_base);
end $$;

-- ── 5. Piloto de caja: estado, participantes y permisos (2.8.3-A) ────────
create or replace function luna_privada.piloto_283(t uuid) returns jsonb
language sql stable set search_path = '' as $$
  select case when p.empresa is null then jsonb_build_object('existe', false, 'estado', 'sin_configurar', 'vigente', false,
                                                             'participantes', 0)
    else jsonb_build_object(
      'existe', true,
      'estado', case when p.estado in ('activo', 'pausado') and p.fin <= luna_privada.ahora() then 'finalizado' else p.estado end,
      'estado_guardado', p.estado,
      'vigente', p.estado = 'activo' and p.inicio <= luna_privada.ahora() and luna_privada.ahora() < p.fin,
      'inicio', p.inicio, 'fin', p.fin, 'dias', p.dias,
      'dia', case when p.inicio is not null then greatest(1, least(p.dias,
               ((luna_privada.ahora() at time zone 'America/Santo_Domingo')::date
                - (p.inicio at time zone 'America/Santo_Domingo')::date) + 1)) end,
      'dias_restantes', case when p.fin is not null then greatest(0, ceil(extract(epoch from p.fin - luna_privada.ahora()) / 86400))::int end,
      'participantes', (select count(*) from luna_privada.piloto_participantes_283 x
                         where x.empresa = t and x.estado = 'activo'))
    end
  from (select 1) uno
  left join luna_privada.piloto_caja_283 p on p.empresa = t $$;

create or replace function luna_privada.ventas_explicita_283(u uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.user_module_permissions m where m.user_id = u
                  and m.module_key = 'ventas' and m.can_view and m.can_edit) $$;

create or replace function luna_privada.participante_283(t uuid, u uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from luna_privada.piloto_participantes_283 x
                  where x.empresa = t and x.usuario = u and x.estado = 'activo') $$;

-- Permisos de caja: los de la 2.8.2.1 + «iniciar» (buscar/seleccionar),
-- que además exige piloto VIGENTE y ser PARTICIPANTE activo. Completar una
-- selección ya hecha (vincular, registrar fallo, cancelar) sigue pidiendo
-- solo «operar» (ventas Ver+Editar): así lo pendiente se resuelve aunque el
-- piloto se pause o termine, y quien pierde ventas no sigue.
create or replace function luna_privada.caja_exigir_2821(p_permiso text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  p jsonb := luna_privada.caja_perfil_2821();
  v_perm text := case when p_permiso = 'iniciar' then 'operar' else p_permiso end;
  pl jsonb;
begin
  if v_perm <> 'anular' and not coalesce((select ce.feat_luna_vinculacion_caja from public.config_empresa ce
                                          where ce.tenant_id = (p->>'tenant')::uuid), false) then
    raise exception 'La vinculación de WhatsApp en caja no está activa en esta empresa' using errcode = '42501';
  end if;
  if not coalesce((p->>v_perm)::boolean, false) then
    raise exception '%', case v_perm
      when 'operar' then 'Sin permiso de ventas (Ver y Editar) para usar la cotización de WhatsApp en caja'
      when 'supervisar' then 'Solo quien hizo la selección o un supervisor autorizado puede hacerlo'
      else 'Solo un administrador o un supervisor con permiso «Luna: vínculos de caja» puede anular o corregir' end
      using errcode = '42501';
  end if;
  if p_permiso = 'iniciar' then
    -- Participar exige ADEMÁS ventas Ver+Editar explícito (también a un administrador).
    if not luna_privada.ventas_explicita_283((p->>'usuario')::uuid) then
      raise exception 'Sin permiso de ventas (Ver y Editar) para usar la cotización de WhatsApp en caja' using errcode = '42501';
    end if;
    pl := luna_privada.piloto_283((p->>'tenant')::uuid);
    if not coalesce((pl->>'vigente')::boolean, false) then
      raise exception 'El piloto de caja no está activo (%)', pl->>'estado' using errcode = '42501';
    end if;
    if not luna_privada.participante_283((p->>'tenant')::uuid, (p->>'usuario')::uuid) then
      raise exception 'Su usuario no participa en el piloto de caja' using errcode = '42501';
    end if;
  end if;
  return p;
end $$;

create or replace function public.luna28_caja_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p jsonb;
  v_flag boolean;
  pl jsonb;
  v_part boolean;
begin
  begin
    p := luna_privada.caja_perfil_2821();
  exception when sqlstate '42501' then
    return jsonb_build_object('activa', false, 'motivo', sqlerrm);
  end;
  select coalesce(ce.feat_luna_vinculacion_caja, false) into v_flag from public.config_empresa ce
   where ce.tenant_id = (p->>'tenant')::uuid;
  pl := luna_privada.piloto_283((p->>'tenant')::uuid);
  v_part := luna_privada.participante_283((p->>'tenant')::uuid, (p->>'usuario')::uuid)
            and luna_privada.ventas_explicita_283((p->>'usuario')::uuid);
  return jsonb_build_object(
    'activa', coalesce(v_flag, false) and (p->>'operar')::boolean and coalesce((pl->>'vigente')::boolean, false) and v_part,
    'bandera', coalesce(v_flag, false),
    'participa', v_part,
    'piloto', jsonb_build_object('estado', pl->>'estado', 'fin', pl->'fin', 'dia', pl->'dia', 'dias', pl->'dias',
                                 'dias_restantes', pl->'dias_restantes'),
    'administrar', coalesce((p->>'admin')::boolean, false),
    'permisos', jsonb_build_object('buscar', (p->>'operar')::boolean and v_part, 'seleccionar', (p->>'operar')::boolean and v_part,
      'vincular', (p->>'operar')::boolean, 'cancelar_ajena', (p->>'supervisar')::boolean,
      'corregir', (p->>'supervisar')::boolean, 'anular', (p->>'anular')::boolean));
end $$;

-- Búsqueda: exige «iniciar» y deja constancia (cuántos resultados y cuánto
-- tardó) para las métricas del piloto. VOLATILE porque escribe el evento.
create or replace function public.luna28_caja_buscar(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  perfil jsonb := luna_privada.caja_exigir_2821('iniciar');
  t uuid := (perfil->>'tenant')::uuid;
  v_t0 timestamptz := clock_timestamp();
  v_tel text := luna_privada.tel_rd(p->>'telefono');
  v_ult text := regexp_replace(coalesce(p->>'ultimos', ''), '[^0-9]', '', 'g');
  v_cod text := upper(regexp_replace(coalesce(p->>'codigo', ''), '[^0-9a-fA-F]', '', 'g'));
  v_sol text := lower(regexp_replace(coalesce(p->>'solicitud', ''), '[^0-9a-fA-F-]', '', 'g'));
  v_cli uuid := nullif(p->>'cliente_id', '')::uuid;
  v_prod text := nullif(btrim(coalesce(p->>'producto', '')), '');
  v_metodo text;
  v_lista jsonb;
  v_n int;
begin
  if v_tel is null and nullif(p->>'telefono', '') is not null and length(regexp_replace(p->>'telefono', '[^0-9]', '', 'g')) between 4 and 7 then
    v_ult := regexp_replace(p->>'telefono', '[^0-9]', '', 'g');
  end if;
  if v_sol <> '' then
    select luna_privada.tel_rd(coalesce(q.phone_normalized, q.cliente_telefono)) into v_tel
      from public.solicitudes_clientes q where q.tenant_id = t and q.id::text like v_sol || '%'
     order by q.created_at desc limit 1;
    v_metodo := 'solicitud';
  end if;
  v_metodo := coalesce(v_metodo, case when v_tel is not null then 'telefono' when length(v_ult) >= 4 then 'ultimos_digitos'
                                      when length(v_cod) >= 4 then 'codigo' when v_cli is not null then 'cliente'
                                      when coalesce((p->>'pendientes')::boolean, false) then 'lista' end);
  if v_metodo is null then raise exception 'Escriba el teléfono, los últimos 4 dígitos o el código de la cotización'; end if;
  if v_metodo = 'ultimos_digitos' and length(v_ult) > 7 then raise exception 'Últimos dígitos: de 4 a 7'; end if;
  if v_cli is not null and not exists (select 1 from public.clientes k where k.id = v_cli and k.tenant_id = t) then
    raise exception 'Ese cliente no es de esta empresa' using errcode = '42501';
  end if;
  if v_metodo = 'solicitud' and v_tel is null then
    v_lista := '[]'::jsonb;
  else
    select coalesce(jsonb_agg(luna_privada.ficha_caja_2821(o, v_metodo in ('telefono', 'solicitud', 'cliente'))
                              order by o.momento_precio desc), '[]'::jsonb) into v_lista
      from (select o.* from luna_privada.oportunidades_27 o
             where o.empresa = t
               and o.momento_precio > luna_privada.ahora() - interval '30 days'
               and o.estado not in ('excluido', 'rechazado')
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
               -- Filtro opcional por código o texto del producto (solo acota).
               and (v_prod is null or luna_privada.normalizar_277(coalesce(o.producto, '')) like '%' || luna_privada.normalizar_277(v_prod) || '%'
                    or exists (select 1 from public.productos pr where pr.id = o.producto_id and pr.tenant_id = t
                                and (upper(coalesce(pr.codigo, '')) = upper(v_prod)
                                     or luna_privada.normalizar_277(coalesce(pr.descripcion, '')) like '%' || luna_privada.normalizar_277(v_prod) || '%')))
             order by o.momento_precio desc limit 20) o;
  end if;
  v_n := jsonb_array_length(v_lista);
  insert into luna_privada.eventos_27 (empresa, tipo, motivo, usuario, datos)
  values (t, 'caja', 'busqueda', (perfil->>'usuario')::uuid,
          jsonb_build_object('metodo', v_metodo, 'resultados', v_n,
                             'ms', round(extract(epoch from clock_timestamp() - v_t0) * 1000, 1),
                             'ms_cliente', case when (p->>'ms_cliente') ~ '^[0-9]{1,6}(\.[0-9]+)?$' then (p->>'ms_cliente')::numeric end));
  return jsonb_build_object('metodo', v_metodo, 'resultados', v_lista,
    'solo_candidatos', v_metodo in ('ultimos_digitos', 'lista'));
end $$;

create or replace function public.luna28_caja_seleccionar(p_oportunidad uuid, p_metodo text, p_caja text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  perfil jsonb := luna_privada.caja_exigir_2821('iniciar');
  t uuid := (perfil->>'tenant')::uuid;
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
      insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
      values (t, o.id, 'caja', 'seleccion_repetida', u, jsonb_build_object('seleccion', k.id));
      return jsonb_build_object('seleccion', k.id, 'repetida', true, 'vence', k.vence);
    end if;
    raise exception 'Otra caja ya tiene seleccionada esta cotización' using errcode = '55P03';
  end if;
  insert into luna_privada.vinculos_caja_28 (empresa, oportunidad, usuario, caja, metodo, creado, vence)
  values (t, o.id, u, left(p_caja, 80), p_metodo, v_ahora, v_ahora + interval '2 hours')
  returning * into k;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'caja', 'seleccionada', u, jsonb_build_object('seleccion', k.id, 'metodo', p_metodo, 'caja', left(p_caja, 80),
          'estado_previo', o.estado, 'apto_alguna_vez', o.apto_alguna_vez));
  update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'vinculo_caja_pendiente', cerrado = v_ahora
   where oportunidad = o.id and estado = 'reservado';
  update luna_privada.oportunidades_27 set huella = null where id = o.id;
  return jsonb_build_object('seleccion', k.id, 'repetida', false, 'vence', k.vence);
end $$;

-- ── 6. Métricas del piloto (2.8.3-A) ─────────────────────────────────────
-- Denominadores (en 'definiciones'):
--   ventas_participantes  facturas NO anuladas creadas por los participantes
--                         en el período (facturas.usuario_id).
--   ventas_contado        de esas, las de cliente de contado / genérico.
-- Nada de esto es «ingreso generado por Luna»: el monto vinculado es el de
-- las piezas cotizadas que aparecen en la factura.
create or replace function luna_privada.metricas_piloto_283(
  t uuid, d1 timestamptz, d2 timestamptz, p_cajero uuid default null, p_cotizador text default null, p_estado text default null)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_part uuid[];
  r jsonb;
  ev jsonb;
  vk jsonb;
  vt jsonb;
begin
  select coalesce(array_agg(distinct x.usuario), '{}') into v_part from luna_privada.piloto_participantes_283 x
   where x.empresa = t and (x.estado = 'activo' or x.retirado_en > d1);
  if p_cajero is not null then v_part := array[p_cajero]; end if;

  select jsonb_build_object(
    'busquedas', count(*) filter (where e.motivo = 'busqueda'),
    'busquedas_con_coincidencias', count(*) filter (where e.motivo = 'busqueda' and (e.datos->>'resultados')::int > 0),
    'busquedas_sin_coincidencias', count(*) filter (where e.motivo = 'busqueda' and (e.datos->>'resultados')::int = 0),
    'seleccionadas', count(*) filter (where e.motivo = 'seleccionada'),
    'selecciones_canceladas', count(*) filter (where e.motivo = 'cancelada'),
    'vinculos_fallidos', count(*) filter (where e.motivo = 'fallo_vinculo'),
    'duplicados_evitados', count(*) filter (where e.motivo = 'seleccion_repetida'),
    'cajeros_que_usaron', count(distinct e.usuario) filter (where e.motivo in ('busqueda', 'seleccionada')),
    'tiempo_busqueda_ms', round(avg((e.datos->>'ms')::numeric) filter (where e.motivo = 'busqueda'), 1))
    into ev
    from luna_privada.eventos_27 e
   where e.empresa = t and e.tipo = 'caja' and e.creado >= d1 and e.creado < d2
     and (p_cajero is null or e.usuario = p_cajero);

  select jsonb_build_object(
    'ventas_vinculadas', count(*) filter (where k.estado = 'vinculada'),
    'compras_completas', count(*) filter (where k.estado = 'vinculada' and k.clase in ('completa', 'completa_adicional', 'equivalente_revisada')),
    'compras_parciales', count(*) filter (where k.estado = 'vinculada' and k.clase = 'parcial'),
    'compras_diferentes', count(*) filter (where k.estado = 'vinculada' and k.clase = 'diferente'),
    'cantidades_desconocidas', count(*) filter (where k.estado = 'vinculada' and k.clase in ('cantidad_desconocida', 'unidad_distinta', 'pendiente_confirmacion')),
    'vinculos_pendientes', count(*) filter (where k.estado = 'fallo' or (k.estado = 'seleccionada' and k.vence > luna_privada.ahora())),
    'vinculos_anulados', count(*) filter (where k.estado = 'anulada'),
    'tiempo_vinculacion_s', round(avg(extract(epoch from k.vinculado_en - k.creado)) filter (where k.estado = 'vinculada'), 0),
    'monto_vinculado', coalesce(sum(k.monto_relacionado) filter (where k.estado = 'vinculada'), 0),
    'clientes_identificados', count(distinct o.telefono) filter (where k.estado = 'vinculada'),
    'seguimientos_potencialmente_evitados', count(*) filter (where k.estado = 'vinculada'
        and (o.apto_alguna_vez or o.simulado_en is not null or o.estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto'))),
    'ventas_contado_vinculadas', count(*) filter (where k.estado = 'vinculada' and luna_privada.es_contado_283(f.cliente_id, t)),
    'por_cotizador', jsonb_build_object(
        'luna', count(*) filter (where k.estado = 'vinculada' and coalesce(o.cotizador, 'luna') = 'luna'),
        'vendedor_panel', count(*) filter (where k.estado = 'vinculada' and o.cotizador = 'vendedor_panel'),
        'vendedor_telefono', count(*) filter (where k.estado = 'vinculada' and o.cotizador = 'vendedor_telefono')))
    into vk
    from luna_privada.vinculos_caja_28 k
    join luna_privada.oportunidades_27 o on o.id = k.oportunidad
    left join public.facturas f on f.id = k.factura_id and f.tenant_id = t
   where k.empresa = t and k.creado >= d1 and k.creado < d2
     and (p_cajero is null or k.usuario = p_cajero)
     and (p_cotizador is null or coalesce(o.cotizador, 'luna') = p_cotizador)
     and (p_estado is null or k.estado = p_estado or k.clase = p_estado);

  select jsonb_build_object(
    'ventas_participantes', count(*),
    'ventas_contado', count(*) filter (where luna_privada.es_contado_283(f.cliente_id, t)))
    into vt
    from public.facturas f
   where f.tenant_id = t and f.created_at >= d1 and f.created_at < d2
     and upper(coalesce(f.estado, '')) not like 'ANULAD%'
     and f.usuario_id = any (v_part);

  r := ev || vk || vt;
  return r || jsonb_build_object(
    'pct_ventas_vinculadas', case when (r->>'ventas_participantes')::int > 0
       then round(100.0 * (r->>'ventas_vinculadas')::int / (r->>'ventas_participantes')::int, 1) end,
    'pct_busquedas_con_coincidencias', case when (r->>'busquedas')::int > 0
       then round(100.0 * (r->>'busquedas_con_coincidencias')::int / (r->>'busquedas')::int, 1) end,
    'pct_selecciones_con_venta', case when (r->>'seleccionadas')::int > 0
       then round(100.0 * (r->>'ventas_vinculadas')::int / (r->>'seleccionadas')::int, 1) end,
    'pct_vinculos_en_revision', case when (r->>'ventas_vinculadas')::int > 0
       then round(100.0 * ((r->>'compras_parciales')::int + (r->>'compras_diferentes')::int + (r->>'cantidades_desconocidas')::int)
                  / (r->>'ventas_vinculadas')::int, 1) end,
    'pct_contado_identificadas', case when (r->>'ventas_contado')::int > 0
       then round(100.0 * (r->>'ventas_contado_vinculadas')::int / (r->>'ventas_contado')::int, 1) end,
    'definiciones', jsonb_build_object(
       'pct_ventas_vinculadas', 'ventas vinculadas ÷ facturas no anuladas hechas por participantes en el período',
       'pct_busquedas_con_coincidencias', 'búsquedas con al menos un resultado ÷ búsquedas',
       'pct_selecciones_con_venta', 'ventas vinculadas ÷ cotizaciones seleccionadas en caja',
       'pct_vinculos_en_revision', '(parciales + otra pieza + cantidad desconocida) ÷ ventas vinculadas',
       'pct_contado_identificadas', 'ventas de contado vinculadas ÷ facturas de contado de participantes',
       'monto_vinculado', 'importe de las piezas cotizadas en las facturas vinculadas; NO es ingreso generado por Luna',
       'seguimientos_potencialmente_evitados', 'ventas vinculadas cuya cotización estaba abierta o había sido apta (sin la vinculación, Luna la habría seguido)',
       'nota', 'Una venta sin cotización de WhatsApp no es una oportunidad perdida.'));
end $$;

create or replace function luna_privada.es_contado_283(p_cliente uuid, t uuid) returns boolean
language sql stable set search_path = '' as $$
  select p_cliente is null
      or p_cliente in ('00000000-0000-0000-0000-000000000000', '2749fa36-3d7c-4bdf-ad61-df88eda8365a')
      or exists (select 1 from public.clientes k where k.id = p_cliente and k.tenant_id = t
                  and lower(coalesce(k.nombre, '')) ~ '(gen[eé]rico|contado|consumidor final)') $$;

-- ── 7. Administración del piloto (propietario / administrador) ───────────
-- Acciones: estado · configurar · activar · pausar · reanudar · prorrogar ·
-- agregar · retirar. Ninguna concede permisos: para agregar a alguien, ese
-- usuario YA debe tener ventas Ver+Editar en la empresa. No se extiende a
-- otras empresas: todo es de la empresa activa del administrador.
create or replace function public.luna283_piloto(p_accion text, p jsonb default '{}') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  perfil jsonb := luna_privada.caja_perfil_2821();
  t uuid := (perfil->>'tenant')::uuid;
  u uuid := auth.uid();
  v_ahora timestamptz := luna_privada.ahora();
  pl luna_privada.piloto_caja_283%rowtype;
  v_obj uuid := nullif(p->>'usuario', '')::uuid;
  v_dias int;
  v_motivo text := nullif(btrim(coalesce(p->>'motivo', '')), '');
  d1 timestamptz;
  d2 timestamptz;
  v_n int;
begin
  if not coalesce((perfil->>'admin')::boolean, false) then
    raise exception 'Solo el propietario o un administrador maneja el piloto de caja' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(t::text, 283));
  select * into pl from luna_privada.piloto_caja_283 where empresa = t for update;

  if p_accion = 'estado' then
    d1 := coalesce(nullif(p->>'desde', '')::date::timestamp at time zone 'America/Santo_Domingo', pl.inicio, v_ahora - interval '7 days');
    d2 := coalesce((nullif(p->>'hasta', '')::date + 1)::timestamp at time zone 'America/Santo_Domingo', greatest(v_ahora, coalesce(pl.fin, v_ahora)) + interval '1 second');
    return jsonb_build_object(
      'piloto', luna_privada.piloto_283(t),
      'bandera', coalesce((select ce.feat_luna_vinculacion_caja from public.config_empresa ce where ce.tenant_id = t), false),
      'seguimiento', (select jsonb_build_object('modo', c.modo, 'envio_real_autorizado', c.envio_real_autorizado,
                                                'consentimiento_auto', c.consentimiento_auto, 'horas_espera', c.horas_espera)
                        from luna_privada.config_27 c where c.empresa = t),
      'participantes', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'usuario', x.usuario,
                          'nombre', coalesce((select nullif(btrim(pr.full_name), '') from public.profiles pr where pr.id = x.usuario), 'Usuario'),
                          'estado', x.estado, 'incorporado_en', x.incorporado_en, 'retirado_en', x.retirado_en, 'motivo', x.motivo,
                          'ventas', exists (select 1 from public.user_module_permissions m where m.user_id = x.usuario
                                             and m.module_key = 'ventas' and m.can_view and m.can_edit))
                          order by x.estado, x.incorporado_en)
                        from luna_privada.piloto_participantes_283 x where x.empresa = t), '[]'::jsonb),
      'candidatos', coalesce((select jsonb_agg(jsonb_build_object('usuario', c.usuario, 'nombre', c.nombre) order by c.nombre)
                        from (select distinct pr.id usuario, coalesce(nullif(btrim(pr.full_name), ''), 'Usuario') nombre
                                from public.profiles pr
                               where (pr.tenant_id = t or exists (select 1 from public.usuarios_empresas ue
                                                                   where ue.user_id = pr.id and ue.tenant_id = t))
                                 and exists (select 1 from public.user_module_permissions m where m.user_id = pr.id
                                              and m.module_key = 'ventas' and m.can_view and m.can_edit)
                                 and exists (select 1 from auth.users w where w.id = pr.id and w.deleted_at is null
                                              and (w.banned_until is null or w.banned_until <= now()))
                                 and not luna_privada.participante_283(t, pr.id)) c), '[]'::jsonb),
      'metricas', luna_privada.metricas_piloto_283(t, d1, d2, nullif(p->>'cajero', '')::uuid,
                                                   nullif(p->>'cotizador', ''), nullif(p->>'estado', '')),
      'periodo', jsonb_build_object('desde', d1, 'hasta', d2),
      'historial', coalesce((select jsonb_agg(jsonb_build_object('accion', h.accion, 'creado', h.creado, 'motivo', h.motivo,
                                                                'usuario', h.usuario, 'datos', h.datos) order by h.id desc)
                              from (select * from luna_privada.piloto_historial_283 h where h.empresa = t
                                     order by h.id desc limit 30) h), '[]'::jsonb));
  end if;

  if p_accion = 'configurar' then
    v_dias := coalesce(nullif(p->>'dias', '')::int, 7);
    if pl.empresa is null then
      insert into luna_privada.piloto_caja_283 (empresa, estado, dias, creado, actualizado, nota)
      values (t, 'configurado', v_dias, v_ahora, v_ahora, left(v_motivo, 200));
    elsif pl.estado = 'configurado' then
      update luna_privada.piloto_caja_283 set dias = v_dias, actualizado = v_ahora where empresa = t;
    else
      raise exception 'El piloto ya se activó: use pausar, reanudar o prorrogar';
    end if;
  elsif pl.empresa is null then
    raise exception 'Primero configure el piloto';
  elsif p_accion = 'activar' then
    if pl.estado <> 'configurado' then raise exception 'El piloto ya se activó (estado %)', pl.estado; end if;
    update luna_privada.piloto_caja_283 set estado = 'activo', inicio = v_ahora,
           fin = v_ahora + make_interval(days => pl.dias), activado_por = u, actualizado = v_ahora where empresa = t;
  elsif p_accion = 'pausar' then
    if pl.estado <> 'activo' then raise exception 'Solo se pausa un piloto activo (estado %)', pl.estado; end if;
    if v_motivo is null then raise exception 'Indique el motivo de la pausa'; end if;
    update luna_privada.piloto_caja_283 set estado = 'pausado', actualizado = v_ahora where empresa = t;
  elsif p_accion = 'reanudar' then
    if pl.estado <> 'pausado' then raise exception 'Solo se reanuda un piloto pausado (estado %)', pl.estado; end if;
    if pl.fin <= v_ahora then raise exception 'El piloto ya terminó: use prorrogar si desea continuarlo'; end if;
    update luna_privada.piloto_caja_283 set estado = 'activo', actualizado = v_ahora where empresa = t;
  elsif p_accion = 'prorrogar' then
    v_dias := nullif(p->>'dias', '')::int;
    if v_dias is null or v_dias not between 1 and 14 then raise exception 'Prórroga: de 1 a 14 días'; end if;
    if pl.estado = 'configurado' then raise exception 'El piloto todavía no se ha activado'; end if;
    if v_motivo is null then raise exception 'Indique el motivo de la prórroga'; end if;
    if pl.dias + v_dias > 60 then raise exception 'El piloto no puede pasar de 60 días en total (lleva %)', pl.dias; end if;
    update luna_privada.piloto_caja_283 set estado = 'activo', fin = greatest(fin, v_ahora) + make_interval(days => v_dias),
           dias = dias + v_dias, actualizado = v_ahora where empresa = t;
  elsif p_accion = 'finalizar' then
    if v_motivo is null then raise exception 'Indique el motivo'; end if;
    update luna_privada.piloto_caja_283 set estado = 'finalizado', fin = least(coalesce(fin, v_ahora), v_ahora),
           inicio = coalesce(inicio, v_ahora), actualizado = v_ahora where empresa = t;
  elsif p_accion = 'agregar' then
    if v_obj is null then raise exception 'Indique el usuario'; end if;
    if not exists (select 1 from public.profiles pr where pr.id = v_obj and pr.tenant_id = t)
       and not exists (select 1 from public.usuarios_empresas ue where ue.user_id = v_obj and ue.tenant_id = t) then
      raise exception 'Ese usuario no pertenece a esta empresa' using errcode = '42501';
    end if;
    if not exists (select 1 from auth.users w where w.id = v_obj and w.deleted_at is null
                    and (w.banned_until is null or w.banned_until <= now())) then
      raise exception 'Ese usuario está desactivado' using errcode = '42501';
    end if;
    if not exists (select 1 from public.user_module_permissions m where m.user_id = v_obj
                    and m.module_key = 'ventas' and m.can_view and m.can_edit) then
      raise exception 'Ese usuario no tiene permiso de ventas (Ver y Editar): el piloto no concede permisos' using errcode = '42501';
    end if;
    if luna_privada.participante_283(t, v_obj) then raise exception 'Ese usuario ya participa en el piloto'; end if;
    insert into luna_privada.piloto_participantes_283 (empresa, usuario, estado, incorporado_en, incorporado_por, motivo)
    values (t, v_obj, 'activo', v_ahora, u, left(v_motivo, 200));
  elsif p_accion = 'retirar' then
    if v_obj is null then raise exception 'Indique el usuario'; end if;
    if v_motivo is null or length(v_motivo) < 5 then raise exception 'Indique el motivo del retiro'; end if;
    update luna_privada.piloto_participantes_283 set estado = 'retirado', retirado_en = v_ahora, retirado_por = u,
           motivo = left(v_motivo, 200)
     where empresa = t and usuario = v_obj and estado = 'activo';
    get diagnostics v_n = row_count;
    if v_n = 0 then raise exception 'Ese usuario no participa en el piloto'; end if;
  else
    raise exception 'Acción desconocida: %', p_accion;
  end if;

  insert into luna_privada.piloto_historial_283 (empresa, accion, usuario, actor, motivo, datos, creado)
  values (t, p_accion, v_obj, u, left(v_motivo, 200),
          jsonb_build_object('dias', p->'dias', 'estado_antes', pl.estado), v_ahora);
  return jsonb_build_object('ok', true, 'piloto', luna_privada.piloto_283(t));
end $$;

-- ── 8. Respuesta posterior: lo que la persona puede hacer (2.8.3-B) ──────
-- Sin «forzar envío» ni «ignorar consentimiento». Registrar consentimiento
-- exige evidencia verificable (ids de la solicitud y de la respuesta) y
-- NUNCA aprueba nada: crea una base nueva y una evaluación nueva; la
-- aprobación sigue siendo otro paso humano (y hoy el modo es simulación).
create or replace function public.luna283_respuesta(p_oportunidad uuid, p_accion text, p jsonb default '{}')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  u uuid := auth.uid();
  o luna_privada.oportunidades_27%rowtype;
  r jsonb;
  s public.sales_messages%rowtype;
  a public.sales_messages%rowtype;
  v_ahora timestamptz := luna_privada.ahora();
  v_cons uuid;
  v_nota text := nullif(btrim(coalesce(p->>'nota', '')), '');
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 27));
  select * into o from luna_privada.oportunidades_27 where id = p_oportunidad and empresa = t for update;
  if not found then raise exception 'No existe en esta empresa' using errcode = '42501'; end if;
  r := luna_privada.respuesta_posterior_283(o.empresa, o.telefono, o.chat, o.momento_precio);

  if p_accion = 'resuelto' then
    if o.estado not in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto') then
      raise exception 'Ya no está abierta (estado %): no se marca como resuelta', o.estado;
    end if;
    update luna_privada.oportunidades_27 set estado = 'descartado', decision = 'bloqueado', motivo = 'resuelto_tras_respuesta',
           resultado = coalesce(resultado, 'respondio'), resultado_en = coalesce(resultado_en, v_ahora), huella = null,
           nota = coalesce(left(v_nota, 300), nota)
     where id = o.id;
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'resuelto_tras_respuesta');
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'resuelto_tras_respuesta', cerrado = v_ahora
     where oportunidad = o.id and estado = 'reservado';
  elsif p_accion = 'consentimiento_verificable' then
    if not coalesce((r->>'hay')::boolean, false) then
      raise exception 'El cliente no respondió después de la cotización: use el registro de consentimiento normal';
    end if;
    select * into s from public.sales_messages where id = nullif(p->>'solicitud', '')::uuid and tenant_id = t;
    select * into a from public.sales_messages where id = nullif(p->>'respuesta', '')::uuid and tenant_id = t;
    if s.id is null or a.id is null then raise exception 'Indique la solicitud de permiso y la respuesta del cliente (evidencia)'; end if;
    if a.id <> nullif(r->>'ultimo_msg', '')::uuid then
      raise exception 'La respuesta debe ser el último mensaje del cliente: hay mensajes posteriores que revisar';
    end if;
    if s.sender_type <> 'agent' or a.sender_type <> 'user' or s.conversation_id <> a.conversation_id
       or coalesce(s.enviado_en, s.created_at) <= o.momento_precio
       or coalesce(s.enviado_en, s.created_at) >= coalesce(a.enviado_en, a.created_at) then
      raise exception 'La evidencia no corresponde: la solicitud debe ser de la tienda, después de la cotización y antes de la respuesta, en el mismo chat';
    end if;
    if not luna_privada.es_solicitud_consentimiento_277(s.message_text) then
      raise exception 'El mensaje indicado no es una solicitud de permiso identificable';
    end if;
    if luna_privada.clasificar_consentimiento_277(a.message_text) <> 'explicito' then
      raise exception 'La respuesta no es un permiso inequívoco (%): no se registra', luna_privada.clasificar_consentimiento_277(a.message_text);
    end if;
    if exists (select 1 from public.crm_no_seguir n where n.tenant_id = t and o.telefono is not null
                and luna_privada.tel_rd(n.telefono) = o.telefono) then
      raise exception 'El cliente está en la lista de no contactar';
    end if;
    insert into luna_privada.consentimientos_27 (empresa, telefono, alcance, oportunidad, fuente, fuente_tipo, conversacion,
           msg_solicitud, msg_respuesta, clase_respuesta, registrado, vigente_hasta, cliente, canal, proposito,
           verificado_por, evidencia)
    values (t, o.telefono, 'cotizacion', o.id, coalesce(left(v_nota, 200), 'Consentimiento verificado con evidencia del chat'),
            'verificado_283', a.conversation_id, s.id, a.id, 'explicito', v_ahora, v_ahora + interval '7 days', o.cliente,
            'whatsapp', 'seguimiento_cotizacion', u,
            jsonb_build_object('solicitud', left(s.message_text, 300), 'respuesta', left(a.message_text, 300),
                               'solicitud_en', coalesce(s.enviado_en, s.created_at), 'respuesta_en', coalesce(a.enviado_en, a.created_at)))
    returning id into v_cons;
    -- Base nueva → evaluación nueva. Nada aprobado se reutiliza.
    perform luna_privada.revocar_aprobaciones_277(t, o.id, 'nueva_base_consentimiento');
    update luna_privada.oportunidades_27 set huella = null,
           estado = case when estado = 'descartado' and motivo in ('contacto_posterior', 'negociando', 'respuesta_posterior')
                         then 'evaluado' else estado end
     where id = o.id;
  else
    raise exception 'Acción desconocida: % (derivar, comprado y excluir están en las acciones normales)', p_accion;
  end if;

  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'accion', 'respuesta_' || p_accion, u,
          jsonb_build_object('respuesta', r - 'tipos', 'consentimiento', v_cons, 'nota', left(v_nota, 200)));
  perform luna_privada.evaluar_una_27(o.id, false);
  return (select jsonb_build_object('estado', estado, 'motivo', motivo, 'consentimiento', v_cons)
            from luna_privada.oportunidades_27 where id = o.id);
end $$;

-- ── 9. Panel: respuesta posterior + piloto ───────────────────────────────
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
      -- 2.8.3-B: lo que el cliente escribió después de la cotización.
      'respuesta_posterior', o.respuesta_posterior,
      'chat', o.chat,
      'solicitud_permiso', (select m.id from public.sales_messages m where m.tenant_id = o.empresa and m.conversation_id = o.chat
                              and m.sender_type = 'agent' and coalesce(m.enviado_en, m.created_at) > o.momento_precio
                              and luna_privada.es_solicitud_consentimiento_277(m.message_text)
                            order by coalesce(m.enviado_en, m.created_at) desc limit 1),
      'consentimiento_verificado', (select jsonb_build_object('id', k.id, 'registrado', k.registrado, 'vence', k.vigente_hasta,
                                      'evidencia', k.evidencia)
                                    from luna_privada.consentimientos_27 k where k.oportunidad = o.id
                                     and k.fuente_tipo = 'verificado_283' and k.revocado_en is null
                                   order by k.registrado desc limit 1),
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
    'piloto', luna_privada.piloto_283(t),
    'vendedores', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'nombre', v.nombre) order by v.nombre)
                              from public.vendedores v where v.tenant_id = t and coalesce(v.activo, true)), '[]'::jsonb));
end $$;

-- ── 10. Auditoría diaria: misma firma, mismo destinatario y horario ──────
create or replace function luna_privada.resumen_piloto_283_html(dia date) returns text
language plpgsql stable security invoker set search_path = '' as $f$
declare
  e constant uuid := '00000000-0000-0000-0000-000000000001';
  d1 timestamptz := dia::timestamp at time zone 'America/Santo_Domingo';
  d2 timestamptz := (dia + 1)::timestamp at time zone 'America/Santo_Domingo';
  pl jsonb := luna_privada.piloto_283(e);
  m jsonb;
  ac jsonb;
  v_resp int;
  v_cierre boolean;
  v_html text;
begin
  select count(*) into v_resp from luna_privada.oportunidades_27 o
   where o.empresa = e and o.evaluado_en >= d1 and o.evaluado_en < d2
     and o.motivo in ('respuesta_posterior', 'contacto_posterior', 'negociando');
  v_html := format('<p><b>Respuestas posteriores (2.8.3-B)</b>: %s cotizaciones con respuesta del cliente después del precio: seguimiento suspendido (revisión humana).</p>', v_resp);
  if not coalesce((pl->>'existe')::boolean, false) or pl->>'estado' = 'configurado' then
    return v_html || '<h4>Resultados del piloto de caja</h4><p>El piloto de caja no está activo.</p>';
  end if;
  m := luna_privada.metricas_piloto_283(e, d1, d2);
  v_cierre := (pl->>'fin')::timestamptz >= d1 and (pl->>'fin')::timestamptz < d2;
  v_html := v_html || format('<h4>Resultados del piloto de caja (día %s de %s · %s)</h4>
    <p>Participantes activos: %s · Búsquedas: %s (%s con resultado) · Ventas vinculadas: <b>%s</b> (%s completas, %s parciales, %s otra pieza, %s cantidad desconocida) · Monto vinculado RD$ %s (no es ingreso generado por Luna) · Clientes identificados: %s · Seguimientos potencialmente evitados: %s · Errores de caja: %s · Vínculos pendientes: %s.</p>',
    pl->>'dia', pl->>'dias', pl->>'estado', pl->>'participantes',
    m->>'busquedas', m->>'busquedas_con_coincidencias', m->>'ventas_vinculadas', m->>'compras_completas',
    m->>'compras_parciales', m->>'compras_diferentes', m->>'cantidades_desconocidas', m->>'monto_vinculado',
    m->>'clientes_identificados', m->>'seguimientos_potencialmente_evitados', m->>'vinculos_fallidos', m->>'vinculos_pendientes');
  if (m->>'busquedas')::int = 0 and (m->>'ventas_vinculadas')::int = 0 then
    v_html := v_html || '<p>Sin actividad del piloto en el día.</p>';
  end if;
  if (pl->>'participantes')::int = 0 then
    v_html := v_html || '<p style="color:#b45309"><b>Oportunidad de mejora</b>: el piloto no tiene participantes: nadie puede usarlo.</p>';
  elsif (m->>'busquedas')::int > 0 and (m->>'busquedas_con_coincidencias')::int = 0 then
    v_html := v_html || '<p style="color:#b45309"><b>Oportunidad de mejora</b>: hubo búsquedas sin ningún resultado: revisar si los clientes llegan con otro teléfono.</p>';
  end if;
  if v_cierre then
    ac := luna_privada.metricas_piloto_283(e, (pl->>'inicio')::timestamptz, (pl->>'fin')::timestamptz);
    v_html := v_html || format('<h4>Cierre del piloto: acumulado de %s días</h4>
      <p>Búsquedas %s · Selecciones %s · Ventas vinculadas %s (%s %% de las ventas de los participantes; %s %% de las de contado) · Completas %s · Parciales %s · Fallos %s · Anulados %s · Monto vinculado RD$ %s.</p>
      <p><b>Recomendación técnica</b>: %s</p>',
      pl->>'dias', ac->>'busquedas', ac->>'seleccionadas', ac->>'ventas_vinculadas',
      coalesce(ac->>'pct_ventas_vinculadas', '—'), coalesce(ac->>'pct_contado_identificadas', '—'),
      ac->>'compras_completas', ac->>'compras_parciales', ac->>'vinculos_fallidos', ac->>'vinculos_anulados', ac->>'monto_vinculado',
      case when (ac->>'ventas_vinculadas')::int = 0 then 'sin vínculos en el período: no hay evidencia para ampliar; revisar adopción con el cajero antes de prorrogar.'
           when (ac->>'vinculos_fallidos')::int > (ac->>'ventas_vinculadas')::int then 'más fallos que vínculos: corregir antes de continuar.'
           else 'el flujo funcionó sin incidentes financieros; continuar requiere nueva decisión del propietario (prórroga explícita).' end);
  end if;
  return v_html;
exception when others then
  return format('<p style="color:#b91c1c"><b>Piloto de caja: sección no disponible</b>: %s (%s).</p>', left(sqlerrm, 200), sqlstate);
end $f$;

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
    coalesce(bloqueos, 'sin bloqueos registrados'))
    -- 2.8.3: respuestas posteriores y RESULTADOS DEL PILOTO DE CAJA (mismo correo).
    || coalesce(luna_privada.resumen_piloto_283_html(dia), '');
exception when others then
  return format('<h3>Seguimiento comercial (Luna 2.8)</h3><p style="color:#b91c1c"><b>Sección no disponible</b>: %s (%s). Revisar en la base.</p>',
                left(sqlerrm, 200), sqlstate);
end $f$;

-- ── 11. Permisos ─────────────────────────────────────────────────────────
revoke all on function luna_privada.clasificar_base_2821(text), luna_privada.clasificar_283_previo(text),
  luna_privada.tipo_respuesta_283(text, text), luna_privada.respuesta_posterior_283(uuid, text, uuid, timestamptz),
  luna_privada.base_valida_283(uuid), luna_privada.aprobacion_respuesta_283(), luna_privada.piloto_283(uuid),
  luna_privada.participante_283(uuid, uuid), luna_privada.ventas_explicita_283(uuid), luna_privada.metricas_piloto_283(uuid, timestamptz, timestamptz, uuid, text, text),
  luna_privada.es_contado_283(uuid, uuid), luna_privada.resumen_piloto_283_html(date)
  from public, anon, authenticated;
revoke all on function public.luna283_piloto(text, jsonb), public.luna283_respuesta(uuid, text, jsonb) from public, anon;
grant execute on function public.luna283_piloto(text, jsonb), public.luna283_respuesta(uuid, text, jsonb) to authenticated;
revoke all on function public.luna28_caja_buscar(jsonb), public.luna28_caja_seleccionar(uuid, text, text),
  public.luna28_caja_estado() from public, anon;
grant execute on function public.luna28_caja_buscar(jsonb), public.luna28_caja_seleccionar(uuid, text, text),
  public.luna28_caja_estado() to authenticated;
-- La caja sigue APAGADA: activar el piloto es un paso aparte y explícito.
-- (Este archivo no toca feat_luna_vinculacion_caja ni config_27.)

commit;
SELECT public.registrar_migracion('luna_seguimiento_283.sql');
