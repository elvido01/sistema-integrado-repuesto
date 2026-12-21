// Luna 2.9.2.3-D — seguridad en vivo (sin costo): la función rechaza a quien no tiene permiso y el laboratorio no escribió nada comercial.
import { sql } from '../luna2923c/nube.mjs';
import { readFileSync } from 'node:fs';
import { guardar } from './evidencia.mjs';
const URL_F = 'https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/luna-laboratorio';
const llamar = async (body, h = {}) => (await fetch(URL_F, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) })).status;
const pruebas = [['sin sesión', await llamar({ accion: 'conversar', conversacion: 'LAB-MORLA-1', texto: 'x' }), [401, 403]], ['boleto inventado', await llamar({ boleto: 'f'.repeat(64) }), [401, 403]],
  ['sesión falsa', await llamar({ accion: 'conversar', conversacion: 'LAB-MORLA-1', texto: 'x' }, { authorization: 'Bearer falsa' }), [401, 403]], ['acción inexistente', await llamar({ accion: 'borrar' }, { authorization: 'Bearer falsa' }), [400, 401, 403]]];
const uno = async (c) => (await sql(`select (${c}) r`))[0].r, desde = (await uno(`select min(creado_en) from luna_lab.examenes where codigo = 'EX-0007'`));
// Rastro: los identificadores del laboratorio (conv-NN, LAB-MORLA-, EX-NNNN) no pueden aparecer en tablas comerciales.
const marca = (t) => uno(`select count(*) from public.${t} x where ${t === 'crm_seguimiento' ? 'true' : `x.created_at >= '${desde}'`} and to_jsonb(x)::text ~ '(LAB-MORLA-|luna-laboratorio|"conv-[0-9NV]|EX-00[0-9]{2})'`).then(Number).catch((e) => 'NO VERIFICABLE: ' + String(e.message).slice(0, 80));
const tablas = {}; for (const t of ['sales_messages', 'sales_conversations', 'crm_whatsapp_messages', 'crm_whatsapp_conversations', 'crm_whatsapp_contacts', 'crm_seguimiento', 'crm_agente_acciones', 'facturas', 'pedidos', 'cotizaciones', 'inventario_movimientos']) tablas[t] = await marca(t);
const paquete = readFileSync('supabase/functions/luna-laboratorio/paquete.mjs', 'utf8'), hosts = [...new Set([...paquete.matchAll(/https?:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]))];
const r = { llamadas_sin_permiso: pruebas.map(([caso, http, esperado]) => ({ caso, http, resultado: esperado.includes(http) ? 'PASS' : 'FAIL' })), filas_comerciales_con_marca_del_laboratorio: tablas, desde,
  direcciones_en_el_paquete: hosts, escrituras_comerciales_en_el_paquete: /graph\.facebook|zernio|whatsapp-oficial|meta-send/i.test(paquete) ? 'REVISAR' : 'ninguna dirección de WhatsApp, Meta ni Zernio',
  permisos: 'aislamiento.json', antes_y_despues: 'produccion-antes.json, produccion-despues.json, produccion-diferencias.json',
  no_verificable: ['Lo que ocurre dentro de Meta, WhatsApp o Zernio no se puede mirar desde aquí; lo verificable es que el laboratorio no tiene sus direcciones ni sus llaves y que no dejó filas.', 'La factura de OpenAI.'] };
guardar('seguridad.json', r); console.log(JSON.stringify({ p: r.llamadas_sin_permiso, tablas, hosts, e: r.escrituras_comerciales_en_el_paquete }));
