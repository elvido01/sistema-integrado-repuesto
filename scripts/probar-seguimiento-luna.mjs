// Windows. npm install --prefix node_modules/bench/pg27 --ignore-scripts --no-save @embedded-postgres/windows-x64@17.12.0-beta.19 pg@8
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg from '../node_modules/bench/pg27/node_modules/pg/lib/index.js'
import { procesarSeguimiento } from '../supabase/functions/_shared/seguimientoLuna.mjs'
const root = resolve('node_modules/bench/pg27')
const dir = mkdtempSync(root + '/test-')
const port = 49000 + Math.floor(Math.random()*10000)
const password = randomUUID()
const run = (cmd,...args) => execFileSync(resolve(root,'node_modules/@embedded-postgres/windows-x64/native/bin',cmd+'.exe'),
  ['-D',dir+'/data',...args],{windowsHide:true,stdio:'inherit'})
writeFileSync(dir+'/pw', password+'\n')
try {
  run('initdb','-U','postgres','-A','scram-sha-256','--pwfile='+dir+'/pw','-E','UTF8','--locale=C')
} finally { unlinkSync(dir+'/pw') }
run('pg_ctl','-l',dir+'/log','-o','-h 127.0.0.1 -p '+port+' -F','-w','start')
const pool = new pg.Pool({host:'127.0.0.1',port,user:'postgres',database:'postgres',password,max:12})
const q = (sql,args) => pool.query(sql,args)
try {
  await q(`
    create role anon; create role authenticated; create role service_role;
    create table config_empresa(tenant_id uuid,feat_seguimiento_auto boolean,crm_agente_modo text);
    create table crm_ia_config(tenant_id uuid,modo text);
    create table zernio_cuentas(tenant_id uuid,activo boolean,zernio_account_id text);
    create table sales_conversations(id uuid,tenant_id uuid,metadata jsonb,cliente_id uuid,customer_phone text,assigned_to uuid,platform text);
    create table sales_messages(id uuid default gen_random_uuid(),tenant_id uuid,conversation_id uuid,sender_type text,status text,message_text text,created_at timestamptz default now(),enviado_en timestamptz,external_message_id text,platform text,message_type text,raw_data jsonb);
    create table crm_seguimiento(id uuid,tenant_id uuid,conversation_id uuid,cliente_id uuid,creado_por text,estado text,creado_en timestamptz,actualizado_en timestamptz,factura_id uuid,solicitud_id uuid,telefono text);
    create table clientes(id uuid,tenant_id uuid,telefono text);
    create table facturas(tenant_id uuid,cliente_id uuid,fecha timestamptz);
    create table crm_agente_acciones(tenant_id uuid,conversation_id uuid,decision text,created_at timestamptz);
    create function _ia_conversacion_excluida(uuid) returns boolean language sql as 'select false';
    create function _crm_agente_plan_ok(uuid) returns boolean language sql as 'select true';
    create function crm_texto_es_precio(text) returns boolean language sql as $$select $1 like '%RD$%'$$;
  `)
  const sql = readFileSync('sql/luna_seguimiento_27.sql','utf8').replace(/\b(?:clock_timestamp|now)\(\)/g,"timestamptz '2026-12-16 15:00:00+00'")
  await q(sql)
  await q(`
    insert into config_empresa select empresa,true,'auto' from luna_privada.config_27;
    insert into crm_ia_config select tenant_id,'luna' from config_empresa;
    insert into zernio_cuentas select tenant_id,true,'cuenta' from config_empresa;
    insert into sales_conversations select gen_random_uuid(),tenant_id,
      jsonb_build_object('source','zernio','zernio_conversation_id',i,'zernio_account_id','cuenta'),null,
      case i when 1 then '+1 809-555-0100' else '8095550100' end,null,'whatsapp' from config_empresa,generate_series(1,2) i;
    insert into sales_messages(tenant_id,conversation_id,sender_type,status,message_text,created_at)
      select tenant_id,id,'user','received','precio','2026-12-15 19:00Z'::timestamptz from sales_conversations
      union all select tenant_id,id,'agent','sent','RD$ 90','2026-12-15 20:00Z' from sales_conversations;
    insert into crm_seguimiento select gen_random_uuid(),tenant_id,id,null,'auto','precio_enviado','2026-12-16 14:55Z','2026-12-16 14:55Z',null,null,customer_phone from sales_conversations;
  `)
  const rpc = async (...params) => (await q('select luna_seguimiento_27((select llave from luna_privada.config_27),$1,$2,$3,$4,$5) r',Array.from({length:5},(_,i)=>params[i]??null))).rows[0].r
  const reservar = c=>rpc(c.ficha,c.precio)
  const [a]=(await rpc()).filas
  assert.equal(a.datos.consentimiento,false)
  assert.equal(await reservar(a),null)
  await q('update luna_privada.config_27 set activo=true')
  assert.equal(await reservar(a),null)
  await q("insert into luna_privada.permiso_27 select empresa,precio,telefono,'2026-12-16 14:57Z',true,false from luna_privada.candidatos_27")
  const simultaneas=(await rpc()).filas
  assert.equal(simultaneas.length,2)
  // Dos cotizaciones simultáneas se bloquean mutuamente por actividad.
  assert.ok(simultaneas.every(f=>f.datos.pendiente))
  await q("update sales_messages set created_at=created_at-interval '1 minute' where sender_type='agent' and conversation_id=(select id from sales_conversations where customer_phone='8095550100')")
  const filas=(await rpc()).filas
  assert.equal(filas.filter(f=>!f.datos.pendiente).length,1)
  let envios=0
  const deps={activo:true,ahora:()=>Date.parse('2026-12-16T15:00Z'),reservar,
    enviar:async()=>{envios++;return {ok:true,body:{data:{messageId:'fake1'}}}},
    confirmar:(id,ext,txt)=>rpc(null,null,id,ext,txt)}
  const lote=()=>Promise.all(Array.from({length:40},(_,i)=>procesarSeguimiento(filas[i%2],deps)))
  const resultados=await lote()
  assert.equal(resultados.filter(x=>x==='enviado').length,1,JSON.stringify([...new Set(resultados)]))
  assert.ok((await rpc()).filas.every(f=>f.datos.duplicado))
  await lote()
  assert.equal(envios,1)
  assert.equal((await q('select * from luna_privada.intentos_27')).rowCount,1)
  assert.equal((await q("select * from sales_messages where external_message_id='fake1'")).rowCount,1)
  console.log('2 chats, 40 llamadas + 40 repeticiones, 1 envío simulado')
  await q("truncate luna_privada.intentos_27; delete from sales_messages where external_message_id='fake1'")
  await q("insert into sales_messages(tenant_id,conversation_id,sender_type,status,message_text,created_at) select tenant_id,id,'user','received','gracias','2026-12-16 14:59Z' from sales_conversations where customer_phone='8095550100'")
  await lote()
  assert.equal(envios,1)
  await q("delete from sales_messages where message_text='gracias'")
  await q("insert into clientes select gen_random_uuid(),tenant_id,'8095550100' from config_empresa; insert into facturas select tenant_id,id,'2026-12-16 14:59Z' from clientes")
  await lote()
  assert.equal(envios,1)
  await q('truncate facturas')
  deps.enviar=async()=>{envios++;throw Error('timeout')}
  await lote()
  await lote()
  assert.equal(envios,2)
  console.log('Respuesta tardía bloqueada. Timeout sin reenvío.')
} finally {
  await pool.end()
  run('pg_ctl','-m','fast','-w','stop')
}
