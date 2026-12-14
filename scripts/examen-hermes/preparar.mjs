// Genera una función efímera sin acceso a chats, envíos ni escritura en la BD.
// Desde la raíz, colocar la salida JSON de muestra.sql en node_modules/bench/casos.json.
import {readFileSync,writeFileSync} from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {buildSync} from 'esbuild'
import {controles} from './controles.mjs'
import {comercio} from './comercio.mjs'
const dir='node_modules/bench/'
const read=f=>readFileSync(f,'utf8').replaceAll('\r','')
const casos=JSON.parse(read(dir+'casos.json'))
if(process.argv.includes('--antecedentes')){
 const refs=JSON.parse(read(dir+'antecedentes.json'))
 const codigos=new Set(refs.filter(r=>r.compra_anterior===true||r.codigo_conocido===true).map(r=>r.codigo))
 for(const c of casos)for(const p of c.piezas)if(p.existencia===0&&codigos.has(p.codigo))p.referencia_historica=true
}
if(casos.length!==200||new Set(casos.map(c=>c.p)).size!==200) throw Error('Muestra inválida')
const clave=process.argv.includes('--reanudar')?read(dir+'clave'):randomBytes(32).toString('hex')
writeFileSync(dir+'clave',clave,{mode:0o600})
const hash=createHash('sha256').update(clave).digest('hex')
const base='supabase/functions/'
const h=read(base+'hermes-sugerir/index.ts'), c=read(base+'crm-agente/index.ts')
function trozo(s,a,b){
 const i=s.indexOf(a),j=s.indexOf(b,i+1)
 if(i<0||j<i) throw Error('Revisar fuente '+a)
 return s.slice(i,j)
}
const imports=[h,c].flatMap(s=>s.split('\n').filter(l=>l.startsWith('import ')&&/agenteRespuesta|promoDeLaPregunta|compatibilidadHermes/.test(l)))
const fuente=[
 ...imports,
 "import {fetchOpenAI as pedir} from '../_shared/openaiGateway.ts'",
 "import {TOOLS} from '../motoflow-mcp/tools.ts'",
 "import {modelosCRM} from '../_shared/crmModelos.mjs'",
 "import {validarComercio} from '../_shared/validacionComercial.mjs'",
 trozo(c,'const SEGURAS_LIMITADO','const corsHeaders'),
 trozo(c,'const ESQUEMA =','async function datosTienda'),
 trozo(h,'function promosRegla9','function promosDePrueba'),
 trozo(c,'const etiqueta =','function resumenHerramientas'),
 'const MAX_VUELTAS=6',
 "import {memoriaHermes,aclaracionMemoria} from '../_shared/memoriaHermes.mjs'",
 'const lote='+JSON.stringify([...casos.map(({p,piezas})=>({p,piezas})),...controles,...comercio]),
 'const huella="'+hash+'",caduca='+(Date.now()+3600000),
 read('scripts/examen-hermes/aislado.ts'),
 trozo(h,'async function redactar','const GEMINI_URL'),
 trozo(h,'async function pedirAlModelo','    const detalle = await r.text()'),
 'throw Error("HTTP "+r.status)} throw Error("Proveedor inválido")}',
 trozo(c,'function detalleConsultas','const etiqueta ='),
 '}'
].join('\n')
if(/\bfetch\(|SERVICE_ROLE|\.rpc\(|\.from\(['"]sales/.test(fuente)) throw Error('Dependencia externa inesperada')
buildSync({stdin:{contents:fuente,loader:'ts',resolveDir:base+'hermes-sugerir'},bundle:true,format:'esm',platform:'neutral',outfile:dir+'index.js'})
