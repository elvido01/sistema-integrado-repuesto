// Genera sql/luna_seguimiento_283b31.sql y sql/luna_seguimiento_283b31_revertir.sql.
//   node scripts/luna283b31/armar-sql.mjs
// La migración = scripts/luna283b31/plantilla.sql + dos parches mínimos sobre
// funciones de la B.3 (copiadas LITERALMENTE de sql/luna_seguimiento_283b23.sql).
// La reversión restaura las versiones LITERALES de la B.3 y deja el laboratorio
// BLOQUEADO con un CHECK (la B.3 sola es vulnerable a los dos fallos de Codex).
import { readFileSync, writeFileSync } from 'node:fs';

const B23 = readFileSync('sql/luna_seguimiento_283b23.sql', 'utf8');
const plantilla = readFileSync('scripts/luna283b31/plantilla.sql', 'utf8');

function funcion(nombre) {
  const ini = B23.indexOf(`create or replace function ${nombre}(`);
  if (ini < 0) throw new Error('No encuentro ' + nombre);
  const fin = B23.indexOf('\nend $$;', ini);
  if (fin < 0) throw new Error('Sin fin: ' + nombre);
  return B23.slice(ini, fin + '\nend $$;'.length);
}
function parche(texto, ancla, nuevo) {
  const i = texto.indexOf(ancla);
  if (i < 0 || texto.indexOf(ancla, i + 1) >= 0) throw new Error('Ancla ausente o repetida: ' + ancla.slice(0, 60));
  return texto.slice(0, i) + nuevo + texto.slice(i + ancla.length);
}

// Laboratorio: barrido (reservas vencidas, envíos sin resultado, sesión vencida) antes de todo.
const labOrig = funcion('public.luna283b3_laboratorio');
const ancLab = "  perform pg_advisory_xact_lock(hashtextextended(t::text, 2833));\n";
const lab = parche(labOrig, ancLab, ancLab + '  perform luna_privada.b3_barrer(t);   -- B.3.1\n');

// Webhook: un botón de la prueba interna solo vale desde la MISMA conversación remota de Zernio.
const evOrig = funcion('luna_privada.b1_procesar_evento');
const ancEv = "        when s.chat is not null and s.chat is distinct from nullif(ev->>'chat', '')::uuid then 'otra_conversacion'\n";
const ev = parche(evOrig, ancEv, ancEv +
  "        -- B.3.1: luna283b2_boton_webhook ya resolvió el chat POR el id remoto del evento; aquí ese chat debe\n" +
  "        -- seguir teniendo el MISMO id remoto con el que salió la solicitud interna.\n" +
  "        when s.modo = 'interno' and s.zernio_conversation_id is distinct from\n" +
  "             (select h.metadata->>'zernio_conversation_id' from public.sales_conversations h where h.id = s.chat) then 'otra_conversacion'\n");

// Funciones del PROPIETARIO (solo SQL): mismo candado que el servicio y el laboratorio, para que un
// apagado o un cambio de destinatario no se cuele en medio de un control final.
const candado = "  perform pg_advisory_xact_lock(hashtextextended(p_empresa::text, 2833));   -- B.3.1\n";
const conCandado = (nombre) => { const t = funcion(nombre); return parche(t, '\nbegin\n', '\nbegin\n' + candado); };
const propietario = ['luna_privada.b3_registrar_destinatario', 'luna_privada.b3_autorizar', 'luna_privada.b3_desactivar'];

const sql = plantilla
  .replace('--@@LABORATORIO@@', () => '-- Copia literal de la B.3 + barrido inicial.\n' + lab)
  .replace('--@@PROCESAR_EVENTO@@', () => '-- Copia literal de la B.3 + id remoto de la conversación para la prueba interna.\n' + ev)
  .replace('--@@PROPIETARIO@@', () => '-- Copias literales de la B.3 + candado de la empresa.\n' + propietario.map(conCandado).join('\n\n'));
if (sql.includes('--@@')) throw new Error('Quedó un marcador');
writeFileSync('sql/luna_seguimiento_283b31.sql', sql);

const revertir = `-- ═══════════════════════════════════════════════════════════════════════
-- REVERSIÓN de Luna 2.8.3-B.3.1 → vuelve a las funciones LITERALES de la B.3.
-- La B.3 sola es vulnerable (fallos 1 y 2 de Codex): por eso esta reversión
-- deja el laboratorio BLOQUEADO con un CHECK que impide habilitarlo. Solo una
-- nueva migración aprobada puede quitar ese candado.
-- Conserva todo el historial (no borra filas ni columnas).
-- Generado por scripts/luna283b31/armar-sql.mjs (no editar a mano).
-- ═══════════════════════════════════════════════════════════════════════
begin;

-- 1. Apagado y candado ANTES de tocar nada.
update luna_privada.b3_config set habilitada = false, autorizacion_vence = null, actualizado = now() where habilitada;
alter table luna_privada.b3_config drop constraint if exists b3_config_bloqueo_b31_revertido;
alter table luna_privada.b3_config add constraint b3_config_bloqueo_b31_revertido check (not habilitada);
update luna_privada.b3_sesiones set estado = case when vence <= now() then 'vencida' else 'cerrada' end,
       cerrada_en = now(), cierre_motivo = 'reversion_b31'
 where estado = 'abierta';

-- 2. Estados nuevos → los de la B.3 (nada queda utilizable).
drop trigger if exists b3_mensajes_transicion on luna_privada.b3_mensajes;
update luna_privada.b3_mensajes set estado = 'cancelado',
       resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('reversion_b31', 'reservado→cancelado')
 where estado = 'reservado';
update luna_privada.b3_mensajes set estado = 'incierto',
       resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('reversion_b31', 'transmitiendo→incierto')
 where estado = 'transmitiendo';
update luna_privada.b3_mensajes set estado = 'cancelado',
       resultado = coalesce(resultado, '{}'::jsonb) || jsonb_build_object('reversion_b31', 'invalidado→cancelado')
 where estado = 'invalidado';
alter table luna_privada.b3_mensajes drop constraint if exists b3_mensajes_estado_check;
alter table luna_privada.b3_mensajes add constraint b3_mensajes_estado_check
  check (estado in ('reservado', 'enviado', 'incierto', 'fallido', 'cancelado'));
update luna_privada.b1_consentimientos set estado = 'cancelado', motivo_revocacion = 'reversion_b31'
 where modo = 'interno' and estado in ('vigente', 'reservado');

-- 3. Funciones de la B.3 (literales).
${funcion('luna_privada.b3_cerrar')}

${propietario.map(funcion).join('\n\n')}

${funcion('luna_privada.b3_conversacion')}

${funcion('public.luna283b3_servicio')}

${labOrig}

${evOrig}

-- 4. Funciones nuevas de la B.3.1.
drop function if exists luna_privada.b3_mensajes_transicion();
drop function if exists luna_privada.b3_barrer(uuid);
drop function if exists luna_privada.b3_escalar(uuid, text);
drop function if exists luna_privada.b3_invalidar_reserva(uuid, text);
drop function if exists luna_privada.b3_identidad_motivo(uuid, text, text, text, jsonb);
drop function if exists luna_privada.b3_uuid(text);

-- 5. Permisos como en la B.3.
revoke all on function luna_privada.b3_cerrar(uuid, text), luna_privada.b3_conversacion(uuid) from public, anon, authenticated;
revoke all on function public.luna283b3_servicio(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.luna283b3_servicio(text, uuid, jsonb) to service_role;
revoke all on function public.luna283b3_laboratorio(text, jsonb) from public, anon;
grant execute on function public.luna283b3_laboratorio(text, jsonb) to authenticated;

do $v$
begin
  if exists (select 1 from luna_privada.b3_config where habilitada) then raise exception 'La prueba interna quedó habilitada'; end if;
  if not exists (select 1 from pg_constraint where conname = 'b3_config_bloqueo_b31_revertido') then raise exception 'Falta el candado'; end if;
  if exists (select 1 from luna_privada.b3_sesiones where estado = 'abierta') then raise exception 'Quedó una sesión abierta'; end if;
end $v$;

commit;
SELECT public.registrar_migracion('luna_seguimiento_283b31_revertir.sql');
`;
writeFileSync('sql/luna_seguimiento_283b31_revertir.sql', revertir);
console.log('sql/luna_seguimiento_283b31.sql', sql.split('\n').length, 'líneas');
console.log('sql/luna_seguimiento_283b31_revertir.sql', revertir.split('\n').length, 'líneas');
