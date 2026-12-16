-- ════════════════════════════════════════════════════════════════════════
-- Etapa 2.7.7 — Luna: aprobación humana verificable, supervisor comercial,
-- oportunidades desde el mensaje de cotización, consentimiento con alcance,
-- ventas de contado vinculadas a mano y verificación final antes de transmitir.
--
-- Se instala ENCIMA de la 2.7 (luna_seguimiento_27.sql, _cron, _auditoria),
-- que no se modifica. Reemplaza funciones de la 2.7 con la MISMA firma; las
-- dos que cambian de argumentos (luna27_panel) se borran antes, sin dobles.
--
-- Sigue en SIMULACIÓN. Nada de este archivo llama a un proveedor ni cambia
-- config_27.modo / envio_real_autorizado. Las tres llaves del envío real
-- quedan como estaban (apagadas).
--
-- Idempotente. Reversión: sql/luna_seguimiento_277_revertir.sql y luego
-- volver a correr luna_seguimiento_27.sql, _27_cron.sql y _27_auditoria.sql.
-- ════════════════════════════════════════════════════════════════════════
begin;

-- ── 1. Esquema ────────────────────────────────────────────────────────────
alter table luna_privada.config_27
  add column if not exists version bigint not null default 1,
  add column if not exists aprobacion_horas int not null default 4,
  add column if not exists margen_ventana_min int not null default 60,
  add column if not exists consentimiento_auto boolean not null default false,
  add column if not exists deteccion_desde timestamptz default now(),
  add column if not exists propuesta_consentimiento text;

alter table luna_privada.oportunidades_27 alter column ficha drop not null;
alter table luna_privada.oportunidades_27
  add column if not exists origen text not null default 'ficha',
  add column if not exists cotizador text,
  add column if not exists detectado_en timestamptz,
  add column if not exists ficha_vinculada_en timestamptz,
  add column if not exists producto_id uuid,
  add column if not exists ventana_hasta timestamptz,
  add column if not exists consentimiento text,
  add column if not exists consentimiento_id uuid,
  add column if not exists aprobacion_id uuid,
  add column if not exists huella_aprobacion text,
  add column if not exists supervisor jsonb;
create index if not exists luna277_opp_chat on luna_privada.oportunidades_27 (empresa, chat);

alter table luna_privada.intentos_27
  add column if not exists aprobacion_id uuid,
  add column if not exists transmitido_en timestamptz,
  add column if not exists cancelado_motivo text;
alter table luna_privada.intentos_27 drop constraint if exists intentos_27_estado_check;
alter table luna_privada.intentos_27 add constraint intentos_27_estado_check check (estado in
  ('reservado', 'transmitiendo', 'enviado', 'incierto', 'rechazado_proveedor', 'cancelado'));
-- Una reserva CANCELADA nunca llegó al proveedor (cancelar solo es posible
-- antes de «transmitiendo»): no cuenta para la unicidad.
alter table luna_privada.intentos_27 drop constraint if exists intentos_27_oportunidad_key;
alter table luna_privada.intentos_27 drop constraint if exists intentos_27_empresa_precio_msg_key;
create unique index if not exists luna277_int_opp on luna_privada.intentos_27 (oportunidad) where estado <> 'cancelado';
create unique index if not exists luna277_int_precio on luna_privada.intentos_27 (empresa, precio_msg) where estado <> 'cancelado';

alter table luna_privada.consentimientos_27
  add column if not exists cliente uuid,
  add column if not exists conversacion uuid,
  add column if not exists msg_solicitud uuid,
  add column if not exists msg_respuesta uuid,
  add column if not exists clase_respuesta text,
  add column if not exists pieza text,
  add column if not exists vigente_hasta timestamptz,
  add column if not exists fuente_tipo text not null default 'manual',
  add column if not exists revocado_motivo text;
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_alcance_check;
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_check;
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_alcance_ref;
alter table luna_privada.consentimientos_27 drop constraint if exists consentimientos_27_fuente_tipo;
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_alcance_check
  check (alcance in ('general', 'cotizacion', 'pieza'));
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_alcance_ref
  check (alcance = 'general' or (alcance = 'cotizacion' and oportunidad is not null)
         or (alcance = 'pieza' and length(btrim(coalesce(pieza, ''))) >= 3));
alter table luna_privada.consentimientos_27 add constraint consentimientos_27_fuente_tipo
  check (fuente_tipo in ('manual', 'conversacion'));

-- Aprobaciones: la evidencia. Una aprobación vale para UNA oportunidad, UN
-- mensaje, UN destinatario y UNA versión de configuración, hasta que vence.
create table if not exists luna_privada.aprobaciones_27 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  oportunidad uuid not null,
  tipo text not null check (tipo in ('humana', 'automatica')),
  origen text not null check (origen in ('bandeja', 'evaluacion_automatica', 'reserva_automatica')),
  usuario uuid,
  creado timestamptz not null,
  huella text not null,
  mensaje text not null,
  telefono text,
  cliente uuid,
  precio_msg uuid,
  consentimiento_id uuid,
  alcance text not null default 'oportunidad',
  modo text not null,
  config_version bigint not null,
  vence timestamptz not null,
  revocada_en timestamptz,
  revocada_motivo text,
  usada_en timestamptz,
  intento uuid,
  check (tipo = 'automatica' or usuario is not null)
);
create index if not exists luna277_aprob on luna_privada.aprobaciones_27 (oportunidad, creado desc);
create index if not exists luna277_aprob_viva on luna_privada.aprobaciones_27 (empresa) where revocada_en is null and usada_en is null;

-- Venta de mostrador relacionada a mano con una cotización (2.7.7-D).
-- No toca la factura, su cliente fiscal, NCF, importes, inventario ni caja.
create table if not exists luna_privada.vinculos_venta_27 (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null,
  oportunidad uuid not null,
  factura_id uuid not null,
  clase text not null check (clase in ('confirmada', 'parcial', 'distinta')),
  nota text,
  creado_por uuid not null,
  creado timestamptz not null,
  anulado_por uuid,
  anulado_en timestamptz,
  anulado_motivo text
);
create unique index if not exists luna277_vv_vivo on luna_privada.vinculos_venta_27 (oportunidad, factura_id)
  where anulado_en is null;

revoke all on all tables in schema luna_privada from public, anon, authenticated;

-- Detección incremental: solo mensajes salientes (índice parcial pequeño).
create index if not exists luna277_sm_agente on public.sales_messages (tenant_id, created_at)
  where sender_type = 'agent';
-- Identificación por teléfono normalizado (antes: recorrido completo con
-- tel_rd() por fila, en cada evaluación). tel_rd es IMMUTABLE.
create index if not exists luna277_conv_tel on public.sales_conversations (tenant_id, luna_privada.tel_rd(customer_phone));
create index if not exists luna277_cli_tel on public.clientes (tenant_id, luna_privada.tel_rd(telefono));
create index if not exists luna277_wa_tel on public.crm_whatsapp_contacts (tenant_id, luna_privada.tel_rd(coalesce(phone, wa_id)));
create index if not exists luna277_sol_tel on public.solicitudes_clientes
  (tenant_id, luna_privada.tel_rd(coalesce(phone_normalized, cliente_telefono)));

-- ── 2. Supervisor comercial (2.7.7 corrección 2) ─────────────────────────
-- Tres capas, todas deterministas y sin IA:
--   a) estructura: el mensaje es una plantilla aprobada con un hueco {pieza}; lo
--      dinámico (la pieza) se valida aparte y si duda se usa la plantilla general;
--   b) intención: categorías de lo que un seguimiento nunca puede afirmar
--      (precio, existencia, entrega, compatibilidad, garantía, enlaces/contacto,
--      presión, automatización), sobre el texto NORMALIZADO (sin acentos,
--      minúsculas, abreviaturas dominicanas expandidas, emojis fuera);
--   c) forma: debe ser un seguimiento (pregunta si resolvió / ofrece ayuda),
--      20–280 caracteres, sin números fuera del nombre de la pieza.
create or replace function luna_privada.normalizar_277(t text) returns text
language sql immutable set search_path = '' as $$
  -- Minúsculas, sin acentos, solo letras/números/@./:$%- y abreviaturas
  -- dominicanas expandidas PALABRA POR PALABRA (dos expresiones regulares en
  -- total: PostgreSQL guarda 32 compiladas y más de eso las recompila).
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
      else w end, ' ' order by i), '')
    from regexp_split_to_table(btrim(regexp_replace(
           translate(lower(coalesce(t, '')), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc'),
           '[^a-z0-9@./:$%-]+', ' ', 'g')), ' ') with ordinality x(w, i)
   where w <> '' $$;

create or replace function luna_privada.supervisor_reglas_277() returns table (categoria text, patron text)
language sql immutable set search_path = '' as $$
  values
  -- Precios y condiciones económicas
  ('precio', '\$'),
  ('precio', '\m(rd|usd|dolar|dolares|peso|pesos|pesito|pesitos|cuartos|chele|cheles|luca|lucas|tolete|toletes)\M'),
  ('precio', '\m(precio|precios|preciecito|cuesta|cuestan|costo|costos|vale|valen|valor|cobr\w*|pag(o|a|as|ar|ue|amos)|tarifa)\M'),
  ('precio', '\m(le|te|se) (sale|salen|queda en|lo dejo|la dejo|los dejo|las dejo)\M'),
  ('precio', '\msale en\M'),
  ('precio', '\m(descuent\w*|rebaj\w*|oferta\w*|promo\w*|especial|especialito|liquidaci\w*|2x1|regal\w*|obsequi\w*|gratis|cortesia|bono|bonificaci\w*)\M'),
  ('precio', '\m(financ\w*|credito|creditos|fiad\w*|cuota\w*|inicial|plazo\w*|a pagos|sin interes)\M'),
  ('precio', '\m(separ(o|ar|amos|ela|ala|arsela|arla|arlo|elo|ado|ada)|apart(o|ar|amos|ela|ala|ada|ado|arla|arlo))\M'),
  ('precio', '\m(negoci\w*|mejor precio|mejorar el precio|barat\w*|economic\w*|ganga|rebajita)\M'),
  ('precio', '\m(mil(?! gracias)|miles|cien|ciento|doscient\w*|trescient\w*|cuatrocient\w*|quinient\w*|seiscient\w*|setecient\w*|ochocient\w*|novecient\w*|millon\w*|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\M'),
  -- Existencia y disponibilidad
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
  ('existencia', '\m(pasa|pase|pasar|venga|ven) (a|por)\M'),
  ('existencia', '\m(te|se|le|les) (la|lo|las|los) consegu\w*'),
  ('existencia', '\m(conseguimos|conseguimo|resolvemos)\M'),
  ('existencia', '\m(podemos|puedo|podriamos|vamos a) (pedir\w*|encarg\w*|traer\w*|buscar\w*|conseguir\w*)\M'),
  ('existencia', '\m(encarg\w*|pedido|pedidos)\M'),
  ('existencia', '\m(reservad\w*|guardad\w*|apartad\w*)\M'),
  ('existencia', '\m(la|lo|las|los|se la|se lo|te la|te lo) (guarde|guardo|guardamos|separe|separamos|aparte|apartamos)\M'),
  ('existencia', '\m(disponib\w*|stock|existencia\w*|agotad\w*|inventario|unidades)\M'),
  -- Entregas y plazos
  ('entrega', '\m(te|se|le|les) (la|lo|las|los) (llev\w*|mand\w*|envi\w*|traig\w*|traemos|despach\w*)'),
  ('entrega', '\m(hacemos|hago) llegar\M'),
  ('entrega', '\m(llevamos|llevo|mandamos|mando|enviamos|envio|envios|despachamos|despacho|delivery|deliveri|motoconcho|mensajero|mensajeria)\M'),
  ('entrega', '\m(te|le|les) (llega|llegan|llegara|llegaria)\M'),
  ('entrega', '\m(llega|sale|salen|sale) (hoy|manana|esta tarde|en la tarde|en la manana)\M'),
  ('entrega', '\m(manana|hoy mismo|esta tarde|en la tarde|en una hora|en un rato|ahorita|ahora mismo|en camino|de camino)\M'),
  ('entrega', '\m(la|lo|las|los) (recibe|recibes|recibira|recibiras)\M'),
  ('entrega', '\mentreg\w*'),
  -- Compatibilidad
  ('compatibilidad', '\m(le|te|les) (sirve|sirven|servira|queda|quedan|quedara|calza|calzan|encaja|encajan|cae|entra)\M'),
  ('compatibilidad', '\m(sirve|sirven|queda|quedan) (seguro|perfect\w*|exact\w*|bien)\M'),
  ('compatibilidad', '\m(compatib\w*|identic\w*|sin modificar|sin modificacion|a la perfeccion|de una vez)\M'),
  ('compatibilidad', '\m(exactamente|igualita|igualito|la misma|el mismo|es la misma|es el mismo)\M'),
  ('compatibilidad', '\m(funciona|funcionan|funcionara) (bien|seguro|garantizad\w*|perfect\w*)\M'),
  ('compatibilidad', '\mseguro que\M'),
  -- Garantías y calidad
  ('garantia', '\m(original|originales|originalita|garant\w*|asegurad\w*|calidad|certificad\w*|genuin\w*|de fabrica|de agencia|de primera)\M'),
  ('garantia', '\m(la|el|lo) mejor\M'),
  ('garantia', '\mnunca (falla|fallan|se dana|se rompe)\M'),
  ('garantia', '\mcien por ciento\M'),
  ('garantia', '%'),
  -- Enlaces, correos, teléfonos e invitaciones fuera de MotoFlow
  ('enlace', 'https?:|\mwww\.|/'),
  ('enlace', '[a-z0-9-]+ ?\. ?(com|net|org|do|ly|me|app|info|co|io|link|shop|store|site|online|ws|gl|to|es)\M'),
  ('enlace', '\m(bit ?\. ?ly|wa ?\. ?me|t ?\. ?me|tinyurl|goo ?\. ?gl|cutt ?\. ?ly|linktr\w*)'),
  ('enlace', '\m(punto com|dot com|arroba)\M'),
  ('contacto', '@'),
  ('contacto', '\m(llamenos|llamanos|llamame|llameme|llamar|llamada|escribanos al|escribeme al|nuestro numero|mi numero|al numero|whatsapp|wasap|instagram|facebook|telegram|tiktok|pagina|web|catalogo|link|enlace|visitanos|visitenos|pasate|nuestra tienda|nuestro local)\M'),
  -- Presión y automatización
  ('presion', '\m(urgente|ultim[ao]s?|ultima oportunidad|solo hoy|aprovech\w*|apurate|apurese|no te (la|lo) pierdas|antes de que se acabe)\M'),
  ('automatizacion', '\m(automatic\w*|bot|robot|inteligencia artificial|sistema automatico)\M')
$$;

-- Categorías de riesgo presentes en un texto (vacío = ninguna).
-- Las reglas se unen en UNA expresión por categoría (9 en total): así caben
-- en la caché de expresiones compiladas de PostgreSQL (32). Mismas reglas.
create or replace function luna_privada.supervisor_patrones_277() returns table (categoria text, patron text)
language sql immutable set search_path = '' as $$
  select r.categoria, string_agg('(?:' || r.patron || ')', '|' order by r.patron)
    from luna_privada.supervisor_reglas_277() r group by r.categoria $$;

create or replace function luna_privada.supervisor_categorias_277(t text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(r.categoria order by r.categoria), '{}')
    from (select luna_privada.normalizar_277(t) n) x, luna_privada.supervisor_patrones_277() r
   where x.n ~ r.patron $$;

-- ¿Es un seguimiento? Pregunta si pudo resolver u ofrece ayuda, nada más.
create or replace function luna_privada.es_seguimiento_277(t text) returns boolean
language sql immutable set search_path = '' as $$
  select luna_privada.normalizar_277(t) ~
    '\m(pudo resolver|pudiste resolver|resolvio|resolviste|le sirvio lo que|todavia (la|lo|las|los)? ?necesit\w*|aun (la|lo|las|los)? ?necesit\w*|sigue (buscando|necesitando)|como le fue|que tal le fue|en que (mas )?(le|te) (podemos|puedo) ayudar|a la orden|con gusto|para servirle|aqui seguimos)' $$;

-- Pieza segura para nombrar: letras + números SOLO como modelo (CG 125, C70,
-- AX100, cadena 428, Xpress 125). Nunca un importe ni una afirmación.
create or replace function luna_privada.pieza_segura_277(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  t text := btrim(coalesce(p, ''));
  toks text[];
  i int;
  previo text;
begin
  if length(t) < 3 or length(t) > 40 then return false; end if;
  -- Al menos una letra (C70, AX100 son modelos); nunca solo números o signos.
  if t !~ '^[a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ ./-]+$' or t !~ '[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]' then return false; end if;
  toks := regexp_split_to_array(lower(t), '\s+');
  if array_length(toks, 1) > 6 then return false; end if;
  for i in 1 .. array_length(toks, 1) loop
    if toks[i] ~ '[0-9]' then
      previo := case when i > 1 then toks[i - 1] end;
      if toks[i] ~ '^[a-z]{1,10}-?[0-9]{1,4}[a-z]{0,2}$' then
        null;                                        -- C70, AX100, CG125, YBR125
      elsif toks[i] ~ '^[0-9]{2,3}[a-z]{0,2}$' and previo ~ '[a-z]{2,}'
            and previo !~ '^(a|en|por|de|vale|valen|cuesta|cuestan|sale|precio|rd|rd\$|pesos|son|y)$' then
        null;                                        -- CG 125, cadena 428, Xpress 125
      else
        return false;                                -- 1,450 · 1450 suelto · 4.50 · RD$500
      end if;
    end if;
  end loop;
  return cardinality(luna_privada.supervisor_categorias_277(t)) = 0;
end $$;

-- Supervisor del mensaje FINAL (después de insertar la pieza).
create or replace function luna_privada.supervisor_277(p_texto text, p_pieza text default null)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  m text[] := '{}';
  sin_pieza text := coalesce(p_texto, '');
begin
  if p_texto is null or length(btrim(p_texto)) < 20 or length(btrim(p_texto)) > 280 then
    m := m || 'longitud'::text;
  end if;
  if p_texto ~ '[{}]' then m := m || 'plantilla_sin_resolver'::text; end if;
  if p_pieza is not null and btrim(p_pieza) <> '' then
    if not luna_privada.pieza_segura_277(p_pieza) then m := m || 'pieza_insegura'::text; end if;
    sin_pieza := replace(sin_pieza, btrim(p_pieza), ' ');
  end if;
  if sin_pieza ~ '[0-9]' then m := m || 'numero'::text; end if;
  m := m || luna_privada.supervisor_categorias_277(sin_pieza);
  if not luna_privada.es_seguimiento_277(sin_pieza) then m := m || 'no_es_seguimiento'::text; end if;
  return jsonb_build_object('ok', cardinality(m) = 0,
    'motivos', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from unnest(m) x));
end $$;

-- Las funciones de la 2.7 pasan a usar el supervisor (misma firma).
create or replace function luna_privada.texto_prohibido(t text) returns boolean
language sql immutable set search_path = '' as $$
  select cardinality(luna_privada.supervisor_categorias_277(t)) > 0 or coalesce(t, '') ~ '[0-9]' $$;

create or replace function luna_privada.pieza_ok(p text) returns boolean
language sql immutable set search_path = '' as $$ select luna_privada.pieza_segura_277(p) $$;

create or replace function luna_privada.plantilla_ok(t text, p_producto boolean) returns boolean
language sql immutable set search_path = '' as $$
  select t is not null and length(btrim(t)) between 20 and 280 and t !~ '[0-9]'
    and case when p_producto
      then (length(t) - length(replace(t, '{pieza}', ''))) = 7 and replace(t, '{pieza}', '') !~ '[{}]'
      else t !~ '[{}]' end
    and (luna_privada.supervisor_277(replace(t, '{pieza}', 'la pieza'), null)->>'ok')::boolean $$;

-- Mensaje final: plantilla aprobada; si la pieza o el resultado dudan, la
-- general; si la general de la empresa falla, la de fábrica (siempre segura).
create or replace function luna_privada.construir_mensaje_277(p_cfg jsonb, p_pieza text, p_editado text)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_m text;
  v_s jsonb;
  rechazos jsonb := '[]';
begin
  if p_editado is not null then
    v_s := luna_privada.supervisor_277(p_editado, null);
    if (v_s->>'ok')::boolean then
      return jsonb_build_object('mensaje', p_editado, 'plantilla', 'editado', 'rechazos', rechazos);
    end if;
    rechazos := rechazos || jsonb_build_object('plantilla', 'editado', 'motivos', v_s->'motivos');
  end if;
  if p_pieza is not null and btrim(p_pieza) <> '' then
    if luna_privada.pieza_segura_277(p_pieza) then
      v_m := replace(p_cfg->>'plantilla_producto', '{pieza}', btrim(p_pieza));
      v_s := luna_privada.supervisor_277(v_m, btrim(p_pieza));
      if (v_s->>'ok')::boolean then
        return jsonb_build_object('mensaje', v_m, 'plantilla', 'producto', 'rechazos', rechazos);
      end if;
      rechazos := rechazos || jsonb_build_object('plantilla', 'producto', 'motivos', v_s->'motivos');
    else
      rechazos := rechazos || jsonb_build_object('plantilla', 'producto', 'motivos', '["pieza_insegura"]'::jsonb);
    end if;
  end if;
  v_m := p_cfg->>'plantilla_general';
  v_s := luna_privada.supervisor_277(v_m, null);
  if (v_s->>'ok')::boolean then
    return jsonb_build_object('mensaje', v_m, 'plantilla', 'general', 'rechazos', rechazos);
  end if;
  rechazos := rechazos || jsonb_build_object('plantilla', 'general', 'motivos', v_s->'motivos');
  return jsonb_build_object('mensaje', luna_privada.plantilla_defecto(false), 'plantilla', 'fabrica', 'rechazos', rechazos);
end $$;

-- ── 3. Configuración efectiva (agrega versión, aprobación, margen) ───────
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
    'plantilla_general', case when luna_privada.plantilla_ok(c.plantilla_general, false)
      then c.plantilla_general else luna_privada.plantilla_defecto(false) end,
    'plantilla_producto', case when luna_privada.plantilla_ok(c.plantilla_producto, true)
      then c.plantilla_producto else luna_privada.plantilla_defecto(true) end,
    'aprobacion_horas', least(greatest(c.aprobacion_horas, 1), 24),
    'margen_ventana_min', least(greatest(c.margen_ventana_min, 30), 180),
    'consentimiento_auto', c.consentimiento_auto,
    'propuesta_consentimiento', coalesce(c.propuesta_consentimiento,
      'Si gusta, puedo escribirle más adelante para saber si pudo resolver con la pieza. ¿Le parece bien?'),
    'deteccion_desde', c.deteccion_desde,
    'version', c.version)
  from luna_privada.config_27 c where c.empresa = p_empresa $$;

-- ── 4. Consentimiento (2.7.7-C) ──────────────────────────────────────────
-- Clasifica la RESPUESTA del cliente a una solicitud de permiso. Solo
-- «explicito» cuenta, y únicamente si responde a una solicitud real de Luna o
-- de un vendedor. «Ok», «gracias», «está bien» solos son ambiguos.
create or replace function luna_privada.clasificar_consentimiento_277(t text) returns text
language sql immutable set search_path = '' as $$
  with n as (select luna_privada.normalizar_277(t) x)
  select case
    -- Filtro barato (LIKE) antes de las expresiones regulares: si el texto no
    -- tiene ninguna raíz de las reglas de abajo, el resultado es 'ambiguo'.
    when not (x like any (array['%escrib%', '%contact%', '%llam%', '%mand%', '%envi%', '%mensaje%',
                                '%baja%', '%molest%', '%tranquil%', '%paz%', '%numero%', '%stop%', '%alto%',
                                '%gracias%', '%falta%', '%necesari%', '%prefiero%', '%mejor no%', '%por ahora%',
                                '%necesito%', '%avis%', '%pregunt%', '%saber%'])) then 'ambiguo'
    -- No contacto: prevalece sobre cualquier permiso anterior.
    when x ~ '\m(no (me )?(escrib\w*|contact\w*|llam\w*|mand\w*|envi\w*)( mas)?|no (quiero )?(mas )?mensajes|dar(me)? de baja|no moleste\w*|no me molest\w*|dej(a|e|en|an)me (tranquil\w*|en paz)|borr\w* mi numero|saqu\w* mi numero)\M'
      or x ~ '^\s*(stop|baja|alto)\s*$' then 'no_contacto'
    when x ~ '\m(no gracias|no hace falta|no es necesario|prefiero que no|mejor no|no por ahora|no necesito)\M' then 'negativo'
    when x ~ '\m(escribeme|escribame|escribanme|escribirme|me escribe|me escribes|me escriben|avisame|aviseme|avisenme|avisarme|me avisa|me avisas|me avisan|contactame|contacteme|contactenme|contactarme|me contacta|me contactas|me contactan|llamame|llameme|llamarme|me llama|me llamas|me llaman|preguntame|pregunteme|me pregunta|me preguntas|me (puede|puedes|pueden) (escribir|avisar|contactar|llamar|preguntar)|me dejas saber|me deja saber)\M'
      then 'explicito'
    when x ~ '^\s*(si|claro|dale)\s*(por favor|porfa|gracias)?\s*$' then 'ambiguo'
    else 'ambiguo' end
  from n $$;

-- ¿El mensaje del vendedor/Luna pidió permiso para un seguimiento?
create or replace function luna_privada.es_solicitud_consentimiento_277(t text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(t, '') ~* '(puedo|podemos|parece|permite)' and luna_privada.normalizar_277(t) ~
    '\m(puedo|podemos|le parece (bien )?que le|te parece (bien )?que te|me permite|nos permite) ?(escribirle|escribirte|avisarle|avisarte|contactarle|contactarte|preguntarle|preguntarte|escribir|le escribo|te escribo|le escriba|te escriba|escriba|avise|contacte|pregunte)' $$;

-- Permiso detectado en la conversación (solo una sugerencia salvo que la
-- empresa active consentimiento_auto por SQL).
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

-- Consentimiento vigente para ESTA oportunidad. Una solicitud de no contacto
-- posterior lo anula (se bloquea antes, en pidio_no_contacto).
create or replace function luna_privada.consentimiento_vigente_277(p_empresa uuid, p_tel text, p_opp uuid, p_pieza text)
returns uuid language sql stable set search_path = '' as $$
  select k.id from luna_privada.consentimientos_27 k
   where p_tel is not null and k.empresa = p_empresa and k.telefono = p_tel and k.revocado_en is null
     and (k.vigente_hasta is null or k.vigente_hasta > luna_privada.ahora())
     and (k.alcance = 'general'
          or (k.alcance = 'cotizacion' and k.oportunidad = p_opp)
          or (k.alcance = 'pieza' and p_pieza is not null
              and luna_privada.normalizar_277(k.pieza) = luna_privada.normalizar_277(p_pieza)))
   order by k.registrado desc, k.id
   limit 1 $$;

-- ── 5. Compra con ventas de mostrador (2.7.7-D) ──────────────────────────
-- Productos cotizados de una oportunidad (ficha, cotización formal o el
-- producto anotado). Null = desconocido.
create or replace function luna_privada.productos_cotizados_277(p_opp uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select coalesce(
    (select array_agg(distinct d.producto_id) from luna_privada.oportunidades_27 o
       join public.sales_conversations c on c.id = o.chat and c.tenant_id = o.empresa
       join public.cotizaciones_detalle d on d.cotizacion_id = c.cotizacion_id and d.tenant_id = o.empresa
      where o.id = p_opp and d.producto_id is not null),
    (select array_agg(distinct x) from luna_privada.oportunidades_27 o
       left join public.crm_seguimiento s on s.id = o.ficha and s.tenant_id = o.empresa,
       lateral unnest(array[o.producto_id, s.producto_id]) x
      where o.id = p_opp and x is not null)) $$;

-- Sugerencias de revisión: facturas de mostrador con la pieza cotizada,
-- después de la cotización. NUNCA son prueba de identidad ni de compra.
create or replace function luna_privada.sugerencias_venta_277(p_opp uuid) returns jsonb
language sql stable set search_path = '' as $$
  with o as (select * from luna_privada.oportunidades_27 where id = p_opp),
       p as (select luna_privada.productos_cotizados_277(p_opp) prods)
  select coalesce(jsonb_agg(jsonb_build_object('factura', f.id, 'numero', f.numero, 'fecha', f.fecha,
           'canal', f.canal_origen, 'vendedor', f.vendedor_id) order by f.fecha), '[]'::jsonb)
    from (select f.* from o, p, public.facturas f
           left join public.clientes k on k.id = f.cliente_id
          where p.prods is not null and f.tenant_id = o.empresa
            and f.created_at <= luna_privada.ahora()
            and f.fecha >= o.momento_precio and f.fecha < o.momento_precio + interval '7 days'
            and upper(coalesce(f.estado, '')) not like 'ANULAD%'
            and (f.cliente_id is null or k.nombre ~* '(contado|gen[eé]rico|consumidor|mostrador|cliente final|varios)')
            and exists (select 1 from public.facturas_detalle d where d.factura_id = f.id and d.tenant_id = f.tenant_id
                         and d.producto_id = any (p.prods))
            and not exists (select 1 from luna_privada.vinculos_venta_27 v where v.oportunidad = p_opp
                             and v.factura_id = f.id and v.anulado_en is not null)
          order by f.fecha limit 10) f $$;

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
  -- Una persona relacionó una venta de mostrador con esta cotización.
  select clase, factura_id into v from luna_privada.vinculos_venta_27
   where oportunidad = p_opp and empresa = p_empresa and anulado_en is null
   order by creado desc limit 1;
  if found then
    return jsonb_build_object('fuente', 'vinculo_venta', 'factura', v.factura_id,
      'estado', case v.clase when 'confirmada' then 'compro_cotizado' when 'parcial' then 'compra_parcial'
                             else 'compro_otro' end);
  end if;
  r := luna_privada.compra_27(p_empresa, p_cliente, p_tel, p_chats, p_ficha, p_desde, p_cotizacion, p_verificado);
  -- Si lo único que el cliente escribió después del precio fue un PERMISO
  -- explícito («Sí, escríbeme mañana»), eso no es seguir negociando: se vuelve a
  -- mirar desde esa respuesta. (Facturas y pedidos ya se revisaron desde el
  -- precio: compra_27 los mira antes que la conversación.)
  if r->>'fuente' = 'conversacion' and r->>'estado' in ('contacto_posterior', 'negociando') then
    select max(coalesce(m.enviado_en, m.created_at)),
           bool_and(luna_privada.clasificar_consentimiento_277(m.message_text) = 'explicito')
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
  -- Una venta de mostrador parecida no es prueba: queda para revisión humana.
  if r->>'estado' in ('no_verificable', 'sin_compra_detectada') and r->>'fuente' <> 'verificacion_humana' then
    sug := luna_privada.sugerencias_venta_277(p_opp);
    if jsonb_array_length(sug) > 0 then
      return jsonb_build_object('estado', 'compra_probable', 'fuente', 'venta_mostrador_parecida',
        'sugerencias', jsonb_array_length(sug), 'antes', r->>'estado');
    end if;
  end if;
  return r;
end $$;

-- ── 6. Cotización detectada en el mensaje (2.7.7-A) ──────────────────────
-- Mensaje saliente con evidencia de precio. Descarta teléfonos y respuestas
-- que son solo una cilindrada («125», «150»). Los códigos (AX100) y modelos
-- (CG 150) no cuentan como precio en crm_texto_es_precio.
create or replace function luna_privada.es_cotizacion_277(p_texto text, p_tipo text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_tipo, 'text') in ('text', 'audio')
    and public.crm_texto_es_precio(p_texto)
    and regexp_replace(coalesce(p_texto, ''), '[^0-9]', '', 'g') !~ '^(00)?1?(809|829|849)[0-9]{7}$'
    and coalesce(p_texto, '') !~ '(809|829|849)[-. ]?[0-9]{3}[-. ]?[0-9]{4}'
    and not (btrim(coalesce(p_texto, '')) ~ '^[0-9]{2,4}$'
             and btrim(p_texto)::int in (50, 70, 80, 90, 100, 110, 115, 125, 135, 150, 175, 200, 250, 300)) $$;

create or replace function luna_privada.detectar_277() returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  e record;
  k int;
  total int := 0;
  v_ahora timestamptz := luna_privada.ahora();
begin
  for e in
    select c.empresa, c.deteccion_desde from luna_privada.config_27 c
      join public.config_empresa ce on ce.tenant_id = c.empresa and ce.feat_seguimiento_auto
      join public.crm_ia_config ia on ia.tenant_id = c.empresa and ia.modo = 'luna'
     where c.modo <> 'desactivado' and c.deteccion_desde is not null
  loop
    perform pg_advisory_xact_lock(hashtextextended(e.empresa::text, 27));
    insert into luna_privada.oportunidades_27 (empresa, ficha, chat, precio_msg, momento_precio, producto,
                                               origen, cotizador, detectado_en)
    select distinct on (m.conversation_id)
           m.tenant_id, null, m.conversation_id, m.id, coalesce(m.enviado_en, m.created_at),
           luna_privada.pieza_de_precio(m.id, m.tenant_id), 'mensaje',
           case when m.raw_data->>'autor' = 'agente' then 'luna'
                when m.raw_data ? 'event' then 'vendedor_telefono' else 'vendedor_panel' end,
           v_ahora
      from public.sales_messages m
      join public.sales_conversations c on c.id = m.conversation_id and c.tenant_id = m.tenant_id
     where m.tenant_id = e.empresa and m.sender_type = 'agent'
       and m.created_at >= greatest(e.deteccion_desde, v_ahora - interval '48 hours')
       and m.created_at <= v_ahora
       and m.status in ('sent', 'delivered', 'read')
       and coalesce(m.raw_data->>'tipo', '') = ''                         -- avisos automáticos
       and coalesce(m.raw_data->>'origen', '') not like 'luna_seguimiento%' -- seguimientos previos
       and luna_privada.es_cotizacion_277(m.message_text, m.message_type)
       and c.platform = 'whatsapp'
       and coalesce(c.metadata->>'grupo', 'false') not in ('true', 't', '1')
       and not public._ia_conversacion_excluida(c.id)                      -- privadas y pruebas
       and exists (select 1 from public.sales_messages u
                    where u.conversation_id = m.conversation_id and u.tenant_id = m.tenant_id
                      and u.sender_type = 'user' and u.created_at < m.created_at)
     order by m.conversation_id, coalesce(m.enviado_en, m.created_at) desc, m.id
    on conflict do nothing;
    get diagnostics k = row_count;
    total := total + k;
  end loop;
  return jsonb_build_object('nuevas_desde_mensaje', total);
end $$;

-- ── 7. Aprobaciones (2.7.7 corrección 1) ─────────────────────────────────
-- Válida = no revocada, no usada, no vencida, misma huella (mensaje,
-- destinatario, cliente, consentimiento, cotización, pieza), mismo modo y
-- misma versión de configuración. En modo aprobación SOLO cuenta la humana.
create or replace function luna_privada.aprobacion_valida_277(p_opp uuid, p_huella text, p_modo text, p_version bigint)
returns uuid language sql stable set search_path = '' as $$
  select a.id from luna_privada.aprobaciones_27 a
   where a.oportunidad = p_opp and a.revocada_en is null and a.usada_en is null
     and a.vence > luna_privada.ahora() and a.huella = p_huella
     and a.modo = p_modo and a.config_version = p_version
     and (p_modo <> 'aprobacion' or a.tipo = 'humana')
   order by a.creado desc, a.id
   limit 1 $$;

create or replace function luna_privada.revocar_aprobaciones_277(p_empresa uuid, p_opp uuid, p_motivo text)
returns int language plpgsql volatile set search_path = '' as $$
declare n int;
begin
  update luna_privada.aprobaciones_27 set revocada_en = luna_privada.ahora(), revocada_motivo = p_motivo
   where empresa = p_empresa and (p_opp is null or oportunidad = p_opp)
     and revocada_en is null and usada_en is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Cambiar modo, pausa, autorización o reglas = nueva versión de configuración.
create or replace function luna_privada.config_version_277() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.modo, new.pausa, new.envio_real_autorizado, new.horas_espera, new.hora_inicio, new.hora_fin, new.dias,
      new.dias_entre_cliente, new.limite_diario, new.plantilla_general, new.plantilla_producto,
      new.aprobacion_horas, new.margen_ventana_min, new.consentimiento_auto)
     is distinct from
     (old.modo, old.pausa, old.envio_real_autorizado, old.horas_espera, old.hora_inicio, old.hora_fin, old.dias,
      old.dias_entre_cliente, old.limite_diario, old.plantilla_general, old.plantilla_producto,
      old.aprobacion_horas, old.margen_ventana_min, old.consentimiento_auto) then
    new.version := old.version + 1;
  end if;
  return new;
end $$;

-- …y la nueva versión invalida lo anterior: aprobaciones vivas, reservas que
-- no llegaron a transmitirse y oportunidades «aprobadas». Aplica también a un
-- UPDATE hecho a mano por SQL, no solo a la aplicación.
create or replace function luna_privada.config_invalidar_277() returns trigger
language plpgsql set search_path = '' as $$
declare
  na int;
  ni int;
  no_ int;
begin
  if new.version is distinct from old.version then
    na := luna_privada.revocar_aprobaciones_277(new.empresa, null, 'cambio_configuracion');
    update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'cambio_configuracion',
           cerrado = luna_privada.ahora()
     where empresa = new.empresa and estado = 'reservado';
    get diagnostics ni = row_count;
    update luna_privada.oportunidades_27 o
       set estado = case when new.modo = 'aprobacion' then 'pendiente_aprobacion' else 'evaluado' end,
           aprobacion_id = null, huella = null
     where o.empresa = new.empresa
       and (o.estado = 'aprobado'
            or (o.estado = 'reservado' and not exists (select 1 from luna_privada.intentos_27 i
                                                         where i.oportunidad = o.id and i.estado <> 'cancelado')));
    get diagnostics no_ = row_count;
    insert into luna_privada.eventos_27 (empresa, tipo, motivo, datos)
    values (new.empresa, 'invalidacion', 'cambio_configuracion',
            jsonb_build_object('version', new.version, 'modo', new.modo, 'pausa', new.pausa,
                               'aprobaciones', na, 'reservas', ni, 'oportunidades', no_));
  end if;
  return null;
end $$;

drop trigger if exists luna277_config_version on luna_privada.config_27;
create trigger luna277_config_version before update on luna_privada.config_27
  for each row execute function luna_privada.config_version_277();
drop trigger if exists luna277_config_invalidar on luna_privada.config_27;
create trigger luna277_config_invalidar after update on luna_privada.config_27
  for each row execute function luna_privada.config_invalidar_277();

-- ── 8. Evaluación de UNA oportunidad (reemplaza la de la 2.7) ────────────
-- Cambios: ficha opcional (oportunidad desde el mensaje), margen antes del
-- cierre de la ventana, compra probable por venta de mostrador, alcance del
-- consentimiento, supervisor sobre el mensaje final y aprobación con huella.
-- p_reserva = verificación de reserva/transmisión: no cambia el estado salvo
-- cierre, y no cuenta como duplicado la propia reserva en curso.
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

  select * into s from public.crm_seguimiento where id = o.ficha and tenant_id = o.empresa;
  select * into c from public.sales_conversations where id = o.chat and tenant_id = o.empresa;
  v_tel := luna_privada.tel_rd(coalesce(nullif(c.customer_phone, ''), s.telefono,
          (select z.telefono from public.zernio_conversacion_tel z
            where z.tenant_id = o.empresa and z.zernio_conversation_id = c.metadata->>'zernio_conversation_id'
            order by z.creado_at desc limit 1)));
  -- Este chat + los del mismo teléfono (UNION, no OR: así usa luna277_conv_tel).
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

  -- ── Bloqueos, del más grave al más leve ──
  if o.ficha is not null and s.id is null then
    v_terminal := 'descartado'; v_motivo := 'ficha_cerrada';
  elsif s.id is not null and (s.estado = 'comprado' or s.factura_id is not null) then
    v_terminal := 'comprado'; v_motivo := 'compra_confirmada'; v_resultado := 'compro';
  elsif s.id is not null and s.estado <> 'precio_enviado' then
    v_terminal := 'descartado'; v_motivo := 'ficha_' || s.estado;
  elsif c.id is null then
    v_terminal := 'descartado'; v_motivo := 'chat_inexistente';
  elsif s.id is not null and s.actualizado_en <> s.creado_en then
    v_terminal := 'descartado'; v_motivo := 'intervencion_humana';
  elsif public._ia_conversacion_excluida(o.chat)
     or exists (select 1 from public.crm_no_seguir n where n.tenant_id = o.empresa and v_tel is not null
                 and luna_privada.tel_rd(n.telefono) = v_tel) then
    v_terminal := 'excluido'; v_motivo := 'excluido';
  elsif exists (select 1 from public.sales_messages m
                 where m.tenant_id = o.empresa and m.conversation_id = any (v_chats) and m.sender_type = 'user'
                   and coalesce(m.enviado_en, m.created_at) <= v_ahora
                   and luna_privada.clasificar_consentimiento_277(m.message_text) = 'no_contacto') then
    v_terminal := 'excluido'; v_motivo := 'pidio_no_contacto';
  elsif exists (select 1 from public.sales_messages m
                 where m.tenant_id = o.empresa and m.conversation_id = any (v_chats) and m.sender_type = 'agent'
                   and m.id <> o.precio_msg
                   and coalesce(m.raw_data->>'intento', '') is distinct from coalesce(v_propio::text, '-')
                   -- Pedir permiso para escribir después no es seguir la venta.
                   and not luna_privada.es_solicitud_consentimiento_277(m.message_text)
                   and (m.status = 'queued'
                        or (coalesce(m.enviado_en, m.created_at) > o.momento_precio
                            and coalesce(m.enviado_en, m.created_at) <= v_ahora))) then
    v_terminal := 'descartado'; v_motivo := 'actividad_posterior';
  elsif v_compra->>'estado' in ('compro_cotizado', 'compro_otro', 'compra_parcial') then
    v_terminal := 'comprado'; v_motivo := v_compra->>'estado'; v_resultado := 'compro';
  elsif v_compra->>'estado' in ('rechazo', 'contacto_posterior', 'negociando') then
    v_terminal := 'descartado'; v_motivo := v_compra->>'estado'; v_resultado := 'respondio';
  elsif v_ult is null then
    v_terminal := 'descartado'; v_motivo := 'sin_mensaje_cliente';
  elsif v_ahora >= v_ventana - make_interval(mins => (cfg->>'margen_ventana_min')::int) then
    v_terminal := 'vencido'; v_motivo := 'ventana_vencida';
  elsif c.platform <> 'whatsapp' or coalesce(c.metadata->>'source', '') <> 'zernio'
     or nullif(c.metadata->>'zernio_conversation_id', '') is null
     or not exists (select 1 from public.zernio_cuentas z where z.tenant_id = o.empresa and z.activo
                     and z.zernio_account_id = c.metadata->>'zernio_account_id') then
    v_terminal := 'descartado'; v_motivo := 'canal_no_soportado';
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

  -- Consentimiento con alcance (cotización, pieza o general) y vigencia.
  v_cons := luna_privada.consentimiento_vigente_277(o.empresa, v_tel, o.id, o.producto);
  if v_cons is not null then
    v_cons_estado := 'vigente';
  else
    v_conv := luna_privada.consentimiento_conversacion_277(o.empresa, o.chat, o.momento_precio);
    if v_conv->>'clase' = 'explicito' and v_tel is not null then
      if (cfg->>'consentimiento_auto')::boolean and v_terminal is null then
        insert into luna_privada.consentimientos_27 (empresa, telefono, alcance, oportunidad, fuente, fuente_tipo,
               conversacion, msg_solicitud, msg_respuesta, clase_respuesta, registrado, vigente_hasta, cliente)
        values (o.empresa, v_tel, 'cotizacion', o.id, 'Respuesta explícita del cliente en el chat', 'conversacion',
                o.chat, (v_conv->>'solicitud')::uuid, (v_conv->>'respuesta')::uuid, 'explicito', v_ahora,
                v_ahora + interval '30 days', v_cli)
        returning id into v_cons;
        v_cons_estado := 'vigente';
      else
        v_cons_estado := 'sugerido';
      end if;
    elsif exists (select 1 from luna_privada.consentimientos_27 k where k.empresa = o.empresa
                   and k.telefono = v_tel and k.revocado_en is not null) then
      v_cons_estado := 'revocado';
    else
      v_cons_estado := 'ninguno';
    end if;
  end if;
  if v_motivo is null and v_cons is null then v_motivo := 'sin_consentimiento'; end if;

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

  -- Mensaje final: plantilla aprobada + supervisor sobre el texto completo.
  v_construido := luna_privada.construir_mensaje_277(cfg, btrim(o.producto), o.mensaje_editado);
  v_mensaje := v_construido->>'mensaje';
  if v_motivo is null and not (luna_privada.supervisor_277(v_mensaje,
       case when v_construido->>'plantilla' = 'producto' then btrim(o.producto) end)->>'ok')::boolean then
    v_motivo := 'supervisor';
  end if;
  v_apto := v_motivo is null;

  -- Huella de lo que una aprobación respalda.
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
    -- Lo aprobado con otros datos (mensaje, teléfono, cliente, consentimiento…)
    -- deja de valer; si cerró, también.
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
    supervisor = v_construido
  where x.id = o.id;

  return jsonb_build_object('apto', v_apto, 'motivo', coalesce(v_motivo, 'apto'), 'estado', v_estado,
    'mensaje', v_mensaje, 'telefono', v_tel, 'cliente', v_cli, 'huella_aprobacion', v_haprob,
    'aprobacion', v_aprob, 'consentimiento', v_cons, 'modo', v_modo, 'version', (cfg->>'version')::bigint,
    'aprobacion_horas', (cfg->>'aprobacion_horas')::int);
end $$;

-- Reservas que nunca pasaron a «transmitiendo» no llegaron al proveedor:
-- después de 10 minutos se cancelan (nunca se cancela lo que se transmitió).
create or replace function luna_privada.liberar_reservas_277() returns int
language plpgsql volatile set search_path = '' as $$
declare n int;
begin
  update luna_privada.intentos_27 set estado = 'cancelado', cancelado_motivo = 'reserva_vencida',
         cerrado = luna_privada.ahora()
   where estado = 'reservado' and reservado < luna_privada.ahora() - interval '10 minutes';
  get diagnostics n = row_count;
  if n > 0 then
    update luna_privada.oportunidades_27 o
       set estado = case when c.modo = 'aprobacion' then 'pendiente_aprobacion' else 'evaluado' end, huella = null
      from luna_privada.config_27 c
     where c.empresa = o.empresa and o.estado = 'reservado'
       and not exists (select 1 from luna_privada.intentos_27 i where i.oportunidad = o.id and i.estado <> 'cancelado');
  end if;
  return n;
end $$;

-- ── 9. Evaluación periódica (fichas + mensajes) ──────────────────────────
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
    -- La ficha que llega después se une a la oportunidad temprana (misma
    -- cotización): se conserva la evidencia original, sin duplicar.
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
    insert into luna_privada.oportunidades_27 (empresa, ficha, chat, precio_msg, momento_precio, producto,
                                               origen, detectado_en)
    select s.tenant_id, s.id, s.conversation_id, p.id, p.momento,
           luna_privada.pieza_de_precio(p.id, s.tenant_id), 'ficha', v_ahora
      from public.crm_seguimiento s
      join lateral (
        select m.id, coalesce(m.enviado_en, m.created_at) momento
          from public.sales_messages m
         where m.tenant_id = s.tenant_id and m.conversation_id = s.conversation_id
           and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
           and public.crm_texto_es_precio(m.message_text)
           and coalesce(m.enviado_en, m.created_at) <= s.creado_en
         order by coalesce(m.enviado_en, m.created_at) desc, m.created_at desc, m.id
         limit 1) p on true
     where s.tenant_id = e.empresa and s.creado_por = 'auto' and s.estado = 'precio_enviado'
       and s.conversation_id is not null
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
                            'nuevas_desde_mensaje', det->'nuevas_desde_mensaje');
end $$;

-- ── 10. Reserva → preparar → transmitir → resultado (2.7.7-E) ────────────
create or replace function public.luna27_por_enviar(p_llave uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform luna_privada.validar_llave(p_llave);
  perform luna_privada.liberar_reservas_277();
  return jsonb_build_object(
    'enviar', coalesce((select jsonb_agg(o.id order by o.momento_precio)
        from luna_privada.oportunidades_27 o
       where o.estado = 'aprobado' and o.decision = 'apto' and luna_privada.envio_permitido(o.empresa)), '[]'::jsonb),
    'conciliar', coalesce((select jsonb_agg(jsonb_build_object('intento', i.id, 'texto', i.texto,
          'reservado', coalesce(i.transmitido_en, i.reservado), 'conversacion', c.metadata->>'zernio_conversation_id',
          'cuenta', c.metadata->>'zernio_account_id') order by i.reservado)
        from luna_privada.intentos_27 i
        join public.sales_conversations c on c.id = i.chat and c.tenant_id = i.empresa
       where i.estado in ('transmitiendo', 'incierto')
         and coalesce(i.transmitido_en, i.reservado) < luna_privada.ahora() - interval '2 minutes'
         and i.reservado > luna_privada.ahora() - interval '48 hours'), '[]'::jsonb));
end $$;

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
  r := luna_privada.evaluar_una_27(o.id, true);
  if not coalesce((r->>'apto')::boolean, false) then
    insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
    values (emp, o.id, 'reserva_negada', r->>'motivo');
    return null;
  end if;
  v_ap := nullif(r->>'aprobacion', '')::uuid;
  if v_ap is null then
    if r->>'modo' = 'automatico' then
      insert into luna_privada.aprobaciones_27 (empresa, oportunidad, tipo, origen, creado, huella, mensaje,
             telefono, cliente, precio_msg, consentimiento_id, modo, config_version, vence)
      values (emp, o.id, 'automatica', 'reserva_automatica', v_ahora, r->>'huella_aprobacion', r->>'mensaje',
              r->>'telefono', nullif(r->>'cliente', '')::uuid, o.precio_msg, nullif(r->>'consentimiento', '')::uuid,
              'automatico', (r->>'version')::bigint, v_ahora + make_interval(hours => (r->>'aprobacion_horas')::int))
      returning id into v_ap;
    else
      -- Modo aprobación sin aprobación HUMANA válida: no se reserva.
      update luna_privada.oportunidades_27 set estado = 'pendiente_aprobacion', aprobacion_id = null where id = o.id;
      insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo)
      values (emp, o.id, 'reserva_negada', 'sin_aprobacion_humana');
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

-- Última verificación ANTES de llamar al proveedor. Si algo cambió desde la
-- reserva (modo, pausa, autorización, aprobación, consentimiento, mensaje,
-- teléfono, ventana, hora, compra, respuesta, vendedor, duplicado, límite),
-- se cancela: la reserva nunca salió. Si pasa, queda «transmitiendo» y ya no
-- se puede cancelar: lo que pase después se concilia, nunca se reenvía.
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
    -- Reflejar el cierre (compra, respuesta, ventana…) en la oportunidad.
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

-- Resultado: solo desde «transmitiendo» (o incierto → enviado al conciliar).
create or replace function public.luna27_resultado(
  p_llave uuid, p_intento uuid, p_resultado text, p_externo text default null, p_detalle jsonb default null
) returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  i luna_privada.intentos_27%rowtype;
begin
  perform luna_privada.validar_llave(p_llave);
  if p_resultado not in ('enviado', 'incierto', 'rechazado_proveedor') then
    raise exception 'Resultado inválido';
  end if;
  if p_resultado = 'enviado' and nullif(btrim(coalesce(p_externo, '')), '') is null then
    raise exception 'Un envío confirmado necesita el id del proveedor';
  end if;
  update luna_privada.intentos_27 set
    estado = p_resultado,
    externo = coalesce(p_externo, externo),
    detalle = coalesce(detalle, '{}'::jsonb) || coalesce(p_detalle, '{}'::jsonb),
    conciliado_en = case when estado = 'incierto' then luna_privada.ahora() else conciliado_en end,
    cerrado = luna_privada.ahora()
  where id = p_intento
    and (estado = 'transmitiendo' or (estado = 'incierto' and p_resultado = 'enviado'))
  returning * into i;
  if not found then
    update luna_privada.intentos_27 set conciliado_en = luna_privada.ahora()
     where id = p_intento and estado = 'incierto' and p_resultado = 'incierto';
    return false;
  end if;
  update luna_privada.oportunidades_27 set estado = case p_resultado
      when 'enviado' then 'enviado' when 'incierto' then 'incierto' else 'fallido' end
   where id = i.oportunidad;
  if p_resultado = 'enviado' then
    insert into public.sales_messages (tenant_id, conversation_id, platform, sender_type, message_type,
                                       message_text, status, external_message_id, raw_data)
    values (i.empresa, i.chat, 'whatsapp', 'agent', 'text', i.texto, 'sent', i.externo,
            jsonb_build_object('autor', 'agente', 'origen', 'luna_seguimiento_27', 'intento', i.id))
    on conflict (tenant_id, platform, external_message_id) do nothing;
  end if;
  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, datos)
  values (i.empresa, i.oportunidad, 'resultado', p_resultado, jsonb_build_object('intento', i.id));
  return true;
end $$;

create or replace function luna_privada.disparar_envio_27() returns bigint
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_llave uuid;
begin
  if not exists (
       select 1 from luna_privada.config_27 c
        where luna_privada.envio_permitido(c.empresa)
          and (exists (select 1 from luna_privada.oportunidades_27 o
                        where o.empresa = c.empresa and o.estado = 'aprobado' and o.decision = 'apto')
               or exists (select 1 from luna_privada.intentos_27 i
                           where i.empresa = c.empresa and i.estado in ('reservado', 'transmitiendo', 'incierto')
                             and i.reservado > luna_privada.ahora() - interval '48 hours'))) then
    return null;
  end if;
  select llave into strict v_llave from luna_privada.ajustes_27;
  return net.http_post(
    url := 'https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/luna-seguimiento',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-luna-cron', v_llave::text),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
end $$;
revoke all on function luna_privada.disparar_envio_27() from public, anon, authenticated;

-- ── 11. Administrador (2.7.7-F) ──────────────────────────────────────────
create or replace function public.luna27_config_guardar(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
  u uuid := auth.uid();
  v_dias int[];
begin
  if p ? 'envio_real_autorizado' then
    raise exception 'El envío real no se autoriza desde la aplicación' using errcode = '42501';
  end if;
  if p ? 'consentimiento_auto' or p ? 'deteccion_desde' or p ? 'version' then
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
  insert into luna_privada.eventos_27 (empresa, tipo, motivo, usuario, datos)
  values (t, 'config', p->>'modo', u, p - 'plantilla_general' - 'plantilla_producto');
  return luna_privada.cfg_27(t);
end $$;

create or replace function public.luna27_pausa(p_pausa boolean, p_motivo text default null) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
begin
  perform pg_advisory_xact_lock(hashtextextended(t::text, 27));
  insert into luna_privada.config_27 (empresa) values (t) on conflict do nothing;
  update luna_privada.config_27 set pausa = p_pausa, pausa_motivo = case when p_pausa then p_motivo end,
         pausa_en = case when p_pausa then now() end, actualizado_por = auth.uid(), actualizado_en = now()
   where empresa = t;
  insert into luna_privada.eventos_27 (empresa, tipo, motivo, usuario)
  values (t, case when p_pausa then 'pausa' else 'reanudar' end, p_motivo, auth.uid());
  return p_pausa;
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
    -- Se aprueba lo que se ve AHORA: evaluación fresca y supervisor.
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
    txt := btrim(coalesce(p_datos->>'mensaje', ''));
    if not luna_privada.plantilla_ok(txt, false) then
      raise exception 'Mensaje rechazado por el supervisor: %', luna_privada.supervisor_277(txt, null)->'motivos';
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
    update luna_privada.oportunidades_27 set verificado_sin_compra = v_ahora, huella = null,
           nota = left(coalesce(p_datos->>'nota', 'Verificado sin compra'), 300) where id = o.id;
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
    -- Venta de mostrador → esta cotización. Solo relaciona: la factura no cambia.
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
      when v_prods is null then coalesce(nullif(p_datos->>'clase', ''), 'confirmada')
      when v_prods <@ coalesce(v_comp, '{}') then 'confirmada'
      when v_prods && coalesce(v_comp, '{}') then 'parcial'
      else 'distinta' end;
    if v_clase not in ('confirmada', 'parcial', 'distinta') then raise exception 'Clase inválida'; end if;
    insert into luna_privada.vinculos_venta_27 (empresa, oportunidad, factura_id, clase, nota, creado_por, creado)
    values (t, o.id, v_fac, v_clase, left(p_datos->>'nota', 300), u, v_ahora)
    on conflict do nothing;
    update luna_privada.oportunidades_27 set huella = null where id = o.id;
  when 'desvincular_venta' then
    update luna_privada.vinculos_venta_27 set anulado_por = u, anulado_en = v_ahora,
           anulado_motivo = left(coalesce(p_datos->>'motivo', 'Vínculo incorrecto'), 200)
     where oportunidad = o.id and empresa = t and anulado_en is null
       and (p_datos->>'factura_id' is null or factura_id = (p_datos->>'factura_id')::uuid);
    -- Si la cerró solo ese vínculo, vuelve a estar abierta.
    if o.estado = 'comprado' and o.compra->>'fuente' = 'vinculo_venta' then
      update luna_privada.oportunidades_27 set estado = 'evaluado', resultado = null, resultado_en = null, huella = null
       where id = o.id;
    else
      update luna_privada.oportunidades_27 set huella = null where id = o.id;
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
    update luna_privada.oportunidades_27 set estado = 'excluido', motivo = 'excluido'
     where empresa = t and telefono = o.telefono and estado = any (abiertos);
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
    v_dias := least(greatest(coalesce((p_datos->>'vigencia_dias')::int, 30), 1), 180);
    insert into luna_privada.consentimientos_27 (empresa, telefono, alcance, oportunidad, pieza, fuente, fuente_tipo,
           registrado_por, registrado, vigente_hasta, cliente, conversacion, msg_solicitud, msg_respuesta, clase_respuesta)
    values (t, o.telefono,
            case p_datos->>'alcance' when 'general' then 'general' when 'pieza' then 'pieza' else 'cotizacion' end,
            case when coalesce(p_datos->>'alcance', 'cotizacion') = 'cotizacion' then o.id end,
            case when p_datos->>'alcance' = 'pieza' then coalesce(nullif(btrim(p_datos->>'pieza'), ''), o.producto) end,
            left(p_datos->>'fuente', 300), 'manual', u, v_ahora,
            case when p_datos->>'alcance' = 'general' and p_datos->>'vigencia_dias' is null then null
                 else v_ahora + make_interval(days => v_dias) end,
            o.cliente, o.chat,
            nullif(p_datos->>'msg_solicitud', '')::uuid, nullif(p_datos->>'msg_respuesta', '')::uuid,
            nullif(p_datos->>'clase', ''));
  when 'revocar_consentimiento' then
    update luna_privada.consentimientos_27 set revocado_por = u, revocado_en = v_ahora,
           revocado_motivo = left(coalesce(p_datos->>'motivo', 'Revocado por una persona'), 200)
     where empresa = t and telefono = o.telefono and revocado_en is null;
    perform luna_privada.revocar_aprobaciones_277(t, x.id, 'consentimiento_revocado')
       from luna_privada.oportunidades_27 x where x.empresa = t and x.telefono = o.telefono;
  else
    raise exception 'Acción desconocida: %', p_accion;
  end case;

  insert into luna_privada.eventos_27 (empresa, oportunidad, tipo, motivo, usuario, datos)
  values (t, o.id, 'accion', p_accion, u, p_datos - 'mensaje');
  if p_accion not in ('rechazar', 'comprado', 'excluir', 'derivar', 'aprobar') then
    perform luna_privada.evaluar_una_27(o.id, false);
  elsif p_accion = 'aprobar' then
    perform luna_privada.evaluar_una_27(o.id, false);   -- pasa a «aprobado» con la aprobación recién creada
  end if;
  return (select jsonb_build_object('estado', estado, 'motivo', motivo, 'decision', decision,
                                    'aprobacion', aprobacion_id)
            from luna_privada.oportunidades_27 where id = o.id);
end $$;

create or replace function public.luna27_sugerencias_venta(p_oportunidad uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t uuid := luna_privada.admin_27();
begin
  if not exists (select 1 from luna_privada.oportunidades_27 where id = p_oportunidad and empresa = t) then
    raise exception 'No existe en esta empresa' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'sugerencias', luna_privada.sugerencias_venta_277(p_oportunidad),
    'vinculos', coalesce((select jsonb_agg(jsonb_build_object('factura', v.factura_id, 'numero', f.numero,
        'clase', v.clase, 'creado', v.creado, 'anulado', v.anulado_en) order by v.creado desc)
       from luna_privada.vinculos_venta_27 v left join public.facturas f on f.id = v.factura_id and f.tenant_id = t
      where v.oportunidad = p_oportunidad and v.empresa = t), '[]'::jsonb),
    'aviso', 'Las sugerencias son ventas de mostrador con la pieza cotizada. No prueban quién compró: decida usted.');
end $$;

-- Métricas (misma firma; agrega indicadores 2.7.7).
create or replace function luna_privada.metricas_27(t uuid, d1 timestamptz, d2 timestamptz, p_vendedor uuid)
returns jsonb language sql stable set search_path = '' as $$
  with o as (
    select o.*, i.estado envio, i.reservado, i.externo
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
  ), hoy as (
    select (date_trunc('day', luna_privada.ahora() at time zone 'America/Santo_Domingo')
             at time zone 'America/Santo_Domingo') d
  )
  select jsonb_build_object(
    'cotizaciones', (select count(*) from public.sales_messages m
                      where m.tenant_id = t and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
                        and m.created_at >= d1 and m.created_at < d2
                        and luna_privada.es_cotizacion_277(m.message_text, m.message_type)),
    'cotizaciones_hoy', (select count(*) from public.sales_messages m, hoy
                      where m.tenant_id = t and m.sender_type = 'agent' and m.status in ('sent', 'delivered', 'read')
                        and m.created_at >= hoy.d and luna_privada.es_cotizacion_277(m.message_text, m.message_type)),
    'sin_respuesta', (select count(*) from o),
    'desde_mensaje', (select count(*) from o where origen = 'mensaje'),
    'desde_ficha', (select count(*) from o where origen = 'ficha'),
    'activas', (select count(*) from o where estado in ('nuevo', 'evaluado', 'pendiente_aprobacion', 'aprobado', 'pospuesto', 'reservado')),
    'identificados', (select count(*) from o where ident->>'estado' = 'identificado'),
    'sin_identificar', (select count(*) from o where coalesce(ident->>'estado', '') <> 'identificado'),
    'consentimientos_validos', (select count(*) from luna_privada.consentimientos_27 k
                                 where k.empresa = t and k.revocado_en is null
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
    'revision_humana', (select count(*) from o where motivo in ('identidad_ambigua', 'compra_no_verificable', 'compra_probable',
        'sin_telefono', 'producto_agotado', 'pedido_pendiente') and estado in ('nuevo', 'evaluado')),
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
        where e.empresa = t and e.creado >= d1 and e.creado < d2 and e.tipo = 'supervisor'),
    'ventas', jsonb_build_object(
      'enviados_confirmadas', (select count(distinct id) from ventas where envio = 'enviado' and con_producto),
      'enviados_potenciales', (select count(distinct id) from ventas where envio = 'enviado' and not con_producto),
      'enviados_monto_confirmado', (select coalesce(sum(total), 0) from ventas where envio = 'enviado' and con_producto),
      'enviados_monto_potencial', (select coalesce(sum(total), 0) from ventas where envio = 'enviado' and not con_producto),
      'simulados_con_venta', (select count(distinct id) from ventas where envio is null),
      'simulados_monto', (select coalesce(sum(total), 0) from ventas where envio is null),
      'vinculadas_a_mano', (select count(*) from luna_privada.vinculos_venta_27 v join o on o.id = v.oportunidad where v.anulado_en is null)),
    'conversion_pct', (select case when count(*) filter (where envio = 'enviado') = 0 then null
        else round(100.0 * (select count(distinct id) from ventas where envio = 'enviado' and con_producto)
                   / count(*) filter (where envio = 'enviado'), 1) end from o),
    'costos', jsonb_build_object('llamadas_ia', 0, 'mensajes', (select count(*) from o where envio = 'enviado'),
      'nota', 'Reglas y SQL: ninguna llamada a modelos. Los mensajes van dentro de la ventana de servicio de WhatsApp.'))
$$;

-- Panel: cambia de firma (filtros) → se borra la anterior para no dejar dos.
drop function if exists public.luna27_panel(date, date, uuid, text);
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
      'version', c.version, 'efectiva', luna_privada.cfg_27(c.empresa),
      'defecto_general', luna_privada.plantilla_defecto(false),
      'defecto_producto', luna_privada.plantilla_defecto(true))
    into cfg from luna_privada.config_27 c where c.empresa = t;

  select coalesce(jsonb_agg(x order by x->>'momento_precio' desc), '[]'::jsonb) into bandeja from (
    select jsonb_build_object(
      'id', o.id, 'estado', o.estado, 'decision', o.decision, 'motivo', o.motivo,
      'origen', o.origen, 'cotizador', o.cotizador, 'detectado_en', o.detectado_en,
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
      'plantilla', o.supervisor->>'plantilla',
      'simulado_en', o.simulado_en, 'pospuesto_hasta', o.pospuesto_hasta,
      'aprobacion', (select jsonb_build_object('tipo', a.tipo, 'vence', a.vence, 'creado', a.creado)
                       from luna_privada.aprobaciones_27 a where a.id = o.aprobacion_id),
      'envio', (select i.estado from luna_privada.intentos_27 i where i.oportunidad = o.id
                 order by i.reservado desc limit 1),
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

-- ── 12. Auditoría diaria: sección ampliada (misma firma, mismo correo) ───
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
begin
  select * into cfg from luna_privada.config_27 where empresa = e;
  if not found then return null; end if;
  m := luna_privada.metricas_27(e, d1, d2, null);
  select string_agg(motivo || ' ' || n, ' · ' order by n desc, motivo) into bloqueos from (
    select motivo, count(distinct oportunidad) n from luna_privada.eventos_27
     where empresa = e and creado >= d1 and creado < d2 and tipo in ('bloqueo', 'cierre', 'reserva_negada', 'cancelacion')
     group by motivo) x;
  select round(avg(extract(epoch from detectado_en - momento_precio) / 60)) into det
    from luna_privada.oportunidades_27 where empresa = e and momento_precio >= d1 and momento_precio < d2
     and detectado_en is not null;
  return format('<h3>Seguimiento comercial (Luna 2.7.7)</h3>
    <p>Modo: <b>%s</b>%s · Envío real: <b>%s</b>. Ningún mensaje de seguimiento sale en simulación.</p>
    <p><b>Datos comerciales reales</b>: %s cotizaciones nuevas · %s oportunidades desde el mensaje · %s desde la ficha · detección promedio %s min · %s ventanas vencidas · %s compras verificadas · %s casos sin identificar · %s clientes sin consentimiento.</p>
    <p><b>Simulación</b>: %s seguimientos que Luna habría enviado · %s duplicados evitados · %s fallos del supervisor (plantilla reemplazada por una segura).</p>
    <p><b>Pendiente de verificar</b>: %s compras probables por venta de mostrador · %s compras no verificables · %s casos esperan revisión humana.</p>
    <p><b>Proyección</b> (no es ingreso): %s oportunidades potencialmente recuperables si el cliente hubiera dado permiso.</p>
    <p style="color:#5b6b7f">Motivos: %s</p>',
    cfg.modo, case when cfg.pausa then ' (EN PAUSA)' else '' end,
    case when cfg.envio_real_autorizado then 'autorizado' else 'NO autorizado' end,
    m->>'cotizaciones', m->>'desde_mensaje', m->>'desde_ficha', coalesce(det::text, '—'),
    m->>'ventanas_vencidas', m->>'compras_confirmadas', m->>'sin_identificar',
    (select count(*) from luna_privada.oportunidades_27 where empresa = e and momento_precio >= d1 and momento_precio < d2
       and coalesce(consentimiento, 'ninguno') <> 'vigente'),
    m->>'simulados', m->>'duplicados_bloqueados', m->>'fallos_validacion',
    m->>'compras_probables', m->>'compras_no_verificables', m->>'revision_humana',
    (select count(*) from luna_privada.oportunidades_27 where empresa = e and momento_precio >= d1 and momento_precio < d2
       and motivo = 'sin_consentimiento'),
    coalesce(bloqueos, 'sin bloqueos registrados'));
exception when others then
  -- El error se MUESTRA en el correo (no se oculta) y el resto del correo sale.
  return format('<h3>Seguimiento comercial (Luna 2.7.7)</h3><p style="color:#b91c1c"><b>Sección no disponible</b>: %s (%s). Revisar en la base.</p>',
                left(sqlerrm, 200), sqlstate);
end $f$;

-- ── 13. Permisos ─────────────────────────────────────────────────────────
revoke all on function public.luna27_preparar(uuid, uuid) from public, anon, authenticated;
grant execute on function public.luna27_preparar(uuid, uuid) to service_role;
revoke all on function public.luna27_panel(date, date, uuid, text, jsonb) from public, anon;
revoke all on function public.luna27_sugerencias_venta(uuid) from public, anon;
grant execute on function public.luna27_panel(date, date, uuid, text, jsonb), public.luna27_sugerencias_venta(uuid)
  to authenticated;

-- ── 14. Programador: detección temprana cada 5 minutos, todo el día ──────
-- Solo SQL (índice parcial). La evaluación y el envío conservan sus horarios.
select cron.schedule('luna-277-detectar', '*/5 * * * *', 'select luna_privada.detectar_277()');

commit;
SELECT public.registrar_migracion('luna_seguimiento_277.sql');
