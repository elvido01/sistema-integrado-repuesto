import {describe,it,expect} from 'vitest'
import {validarComercio,suplidorVigente,verificarSuplidores} from '../supabase/functions/_shared/validacionComercial.mjs'
import {vistaParaModelo} from '../supabase/functions/_shared/agenteRespuesta.mjs'
const a={codigo:'01',descripcion:'CULATA 110 VINI',precio:3359.91,existencia:1}
const b={codigo:'02',descripcion:'ASIENTO CG',precio:900,existencia:0}
const ok=(borrador,piezas=[a],promo)=>validarComercio({enviar:true,intencion:'precio'},{borrador,herramientas:[{herramienta:'buscar_piezas',piezas}],promo}).enviar

describe('Validación comercial de Hermes',()=>{
 it('no deduce la pieza a partir de una moto y un número',()=>{
   const probar=(pregunta,borrador)=>validarComercio({enviar:true,intencion:'existencia'},
     {pregunta,borrador,herramientas:[{herramienta:'buscar_piezas',piezas:[a]}]})
   expect(probar('tiene 42 TVS 125','Tenemos la catalina a RD$ 525').motivo).toContain('identificar la pieza')
   expect(probar('la de la pasola Gato','La válvula está agotada').motivo).toContain('identificar la pieza')
   expect(probar('tiene 42 TVS 125','¿Qué pieza necesitas?').enviar).toBe(true)
   expect(probar('tiene la culata 110 TVS','RD$ 3360').enviar).toBe(true)
 })
 it('separa una caja de cloche de su reparación y permite pedir aclaración',()=>{
   const pieza={codigo:'R',descripcion:'REPARACION CAJA CLOCHE C90',precio:400,existencia:1}
   const probar=(pregunta,borrador)=>validarComercio({enviar:true,intencion:'precio'},
     {pregunta,borrador,herramientas:[{herramienta:'buscar_piezas',piezas:[pieza]}]}).enviar
   expect(probar('caja de cloche de 90','La reparación cuesta RD$ 400')).toBe(false)
   expect(probar('caja clutch','Hay caja completa')).toBe(false)
   expect(probar('caja de cloche','¿Buscas la caja o su reparación?')).toBe(true)
   expect(probar('reparación de caja de cloche','La reparación cuesta RD$ 400')).toBe(true)
 })
 it.each(['RD$ 3,360','$3360','Cuesta 3360 pesos'])('precio correcto %s',s=>expect(ok(s)).toBe(true))
 it.each(['RD$ 3,359','RD$ 0','RD$ 3.359','Cuesta 1150 pesos','Vale 3000','No la tengo','Agotada','Te la consigo','Llega mañana','La puedo conseguir con mi suplidor'])('rechaza %s',s=>expect(ok(s)).toBe(false))
 it('acepta aclaraciones sin inventario',()=>expect(ok('¿Para qué moto es?',[])).toBe(true))
 it('no confunde sin resultados con agotado',()=>expect(ok('No la tengo',[])).toBe(false))
 it('respeta una promoción del mismo código',()=>expect(ok('RD$ 2000',[a],{codigo:'01',precio:2000})).toBe(true))
 it('no mezcla promociones',()=>expect(ok('RD$ 2000',[a],{codigo:'02',precio:2000})).toBe(false))
 it('no intercambia precios',()=>expect(ok('Asiento CG RD$ 3,360',[a,b])).toBe(false))
 it('descarta una pieza distinta con el mismo importe',()=>expect(ok('Asiento CG RD$ 3,360',[a])).toBe(false))
 it('contradicciones de stock para el mismo código se derivan',()=>expect(ok('Tenemos culata RD$ 3,360',[a,{...a,existencia:0}])).toBe(false))
 it('no promete entregas garantizadas',()=>expect(ok('Te garantizo que lo consigo',[{...b,suplidor_confirmado:true}])).toBe(false))
 it('no presupone que una cantidad sin moneda es correcta',()=>expect(ok('Precio: 2300',[a])).toBe(false))
 it('consulta equivalencias sin revelar costos ni cruzar empresas',async()=>{
   const mock=tenant=>{
     const db={from:tabla=>{
       const query={select:()=>query,eq:()=>query,in:async()=>({data:tabla==='productos'?[{id:1,codigo:'02'}]:[{producto_id:1,...f,costo_suplidor:270,suplidores_locales:{activo:true,tenant_id:tenant}}]})}
       return query
     }}
     return db
   }
   expect(await verificarSuplidores(mock('morla'),'morla',[b])).toEqual([{...b,suplidor_confirmado:true}])
   expect(await verificarSuplidores(mock('otra'),'morla',[b])).toEqual([{...b,suplidor_confirmado:false}])
 })
 it('no ofrece una pieza agotada',()=>expect(ok('Tenemos asiento a RD$ 900',[b])).toBe(false))
 it('acepta importe histórico con advertencia',()=>expect(ok('Último precio RD$ 900, ahora está agotada. Puede cambiar.',[b])).toBe(true))
 it('rechaza stock desconocido',()=>expect(ok('Agotada',[{...a,existencia:null}])).toBe(false))
 it('exige confirmación de suplidor',()=>expect(ok('¿Te lo consigo?',[b])).toBe(false))
 it('no propone consultar el encargo sin respaldo',()=>expect(ok('¿Quieres que consultemos el encargo?',[b])).toBe(false))
 it('sí permite consultar con evidencia',()=>expect(ok('¿Quieres que consultemos el encargo?',[{...b,suplidor_confirmado:true}])).toBe(true))
 it('permite gestionar encargo cuando hay respaldo',()=>expect(ok('¿Te lo consigo?',[{...b,suplidor_confirmado:true}])).toBe(true))
 it('no promete fecha aun con respaldo',()=>expect(ok('Llega en dos días',[{...b,suplidor_confirmado:true}])).toBe(false))
 it('no autoriza una decisión previamente denegada',()=>expect(validarComercio({enviar:false},{}).enviar).toBe(false))
 it.each([null,'',-1,undefined])('no inventa agotados para %s',n=>expect(vistaParaModelo({existencia:n}).disponible).toBe('SIN CONFIRMAR'))
 const ahora=Date.now()
 const f={activo:true,disponible:true,existencia_suplidor:1,actualizado_at:new Date(ahora).toISOString()}
 it('acepta existencia externa confirmada',()=>expect(suplidorVigente(f,ahora)).toBe(true))
 it.each([{activo:false},{disponible:false},{existencia_suplidor:null},{existencia_suplidor:0},{actualizado_at:'error'},{actualizado_at:new Date(ahora+1).toISOString()},{actualizado_at:new Date(ahora-86400001).toISOString()}])('rechaza %j',c=>expect(suplidorVigente({...f,...c},ahora)).toBe(false))
 it('no presume existencia por fallo de red',async()=>expect(await verificarSuplidores({},'morla',[b])).toEqual([b]))
})
