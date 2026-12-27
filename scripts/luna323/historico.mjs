// Luna 3.2.3 — evidencia HISTÓRICA (solo lectura, sin GPT): cómo atendió la versión publicada (luna-3.2.2-A) la conversación real del
// tanque Haojue KA150. No se vuelve a pagar para repetirla: se leen las decisiones guardadas. Sin teléfono, nombre ni foto; los ids
// se acortan. → docs/evidencias/luna323/historico_produccion.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
const CONV = '0f0195cf-5503-45ff-9119-3379cfc2ad3d', E = '00000000-0000-0000-0000-000000000001';
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const mensajes = await uno(`select json_agg(json_build_object('hora', to_char(created_at at time zone 'America/Santo_Domingo', 'HH24:MI:SS'), 'quien', case sender_type when 'user' then 'cliente' when 'agent' then 'tienda' else sender_type end,
  'tipo', message_type, 'texto', case when message_type = 'image' and message_text not like '📎%' then message_text when message_type = 'image' then '(foto)' else message_text end, 'estado', status) order by created_at)
  from public.sales_messages where conversation_id = '${CONV}' and tenant_id = '${E}'`);
const decisiones = await uno(`select json_agg(json_build_object('hora', to_char(creado_en at time zone 'America/Santo_Domingo', 'HH24:MI:SS'), 'version', version, 'accion', accion, 'texto', texto, 'enviado', enviado,
  'envio_error', envio_error, 'motivo', left(motivo, 200), 'resumen_interno', left(resumen_interno, 300), 'aviso', aviso, 'intervencion', intervencion->>'id', 'correcciones', correcciones,
  'auditoria', auditoria_busqueda, 'costo_usd', costo_usd) order by creado_en) from luna_prod.decisiones where conversation_id = '${CONV}' and tenant_id = '${E}'`);
const avisos = await uno(`select coalesce(json_agg(json_build_object('evento', evento, 'en', to_char(creado_en at time zone 'America/Santo_Domingo', 'HH24:MI:SS'))), '[]') from luna_prod.avisos where conversation_id = '${CONV}'`).catch(() => null);
const pregunta = await uno(`select json_agg(json_build_object('tipo', tipo, 'estado', estado, 'veces', veces, 'pregunta', pregunta, 'respuesta', respuesta)) from luna_conocimiento.preguntas where conversation_id = '${CONV}' and tenant_id = '${E}'`);
const salida = { leido: new Date().toISOString(), conversacion: CONV.slice(0, 8) + '…', canal: 'whatsapp', empresa: 'Repuestos Morla', nota: 'lectura de lo guardado en producción; no se repitió con GPT', mensajes, decisiones, avisos, propuestas_de_aprendizaje: pregunta };
mkdirSync('docs/evidencias/luna323', { recursive: true });
writeFileSync('docs/evidencias/luna323/historico_produccion.json', JSON.stringify(salida, null, 1) + '\n');
console.log(`${mensajes?.length} mensajes · ${decisiones?.length} decisiones · avisos ${JSON.stringify(avisos)}`);
for (const d of decisiones || []) console.log(d.hora, d.accion, d.enviado ? 'enviado' : 'NO enviado ' + (d.envio_error || ''), '|', (d.texto || '').slice(0, 160), '| consultas', d.auditoria?.consultas ?? '-');
