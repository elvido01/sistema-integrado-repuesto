import {expect,it,describe} from 'vitest'
import {validarComercio,verificarSuplidores} from '../supabase/functions/_shared/validacionComercial.mjs'
import {leerExistencias,encabezadoExistencias} from '../src/lib/existenciasSuplidor.mjs'
const a={codigo:'01',descripcion:'BATERIA 7 ALTA HOSUYA NEGRA',precio:1550,existencia:1}
const b={codigo:'02',descripcion:'BATERIA 9 ALTA NPPN',precio:1520,existencia:1}
const ok=(borrador,piezas=[a,b])=>validarComercio({enviar:true},{borrador,herramientas:[{herramienta:'buscar_piezas',piezas}]}).enviar
describe('Integración comercial',()=>{
 it('separa dos cotizaciones',()=>expect(ok('Batería Hosuya 7 RD$ 1,550 y batería NPPN 9 RD$ 1,520.')).toBe(true))
 it('impide intercambiar los precios',()=>expect(ok('Hosuya RD$ 1520 y NPPN RD$ 1550')).toBe(false))
 it('impide duplicados',()=>expect(ok('Hosuya RD$ 1550 y Hosuya RD$ 1550')).toBe(false))
 it('impide totales globales',()=>expect(ok('Hosuya RD$ 1550 y NPPN RD$ 1520, total RD$ 3070')).toBe(false))
 it('no infiere una variante solo por importe',()=>expect(ok('Batería RD$ 1550 y batería RD$ 1520')).toBe(false))
 it('no permite precios de una pieza agotada',()=>expect(ok('Hosuya RD$ 1550 y NPPN RD$ 1520',[a,{...b,existencia:0}])).toBe(false))
 it('permite expresar incertidumbre sin prometer',()=>expect(ok('Está agotada y no tengo confirmación para conseguirla. ¿Quieres que verifiquemos disponibilidad?',[{...a,existencia:0}])).toBe(true))
 it('bloquea promesa adicional',()=>expect(ok('No tengo confirmación para conseguirla. Pero te la consigo.',[{...a,existencia:0}])).toBe(false))
 it('no deriva disponibilidad de compras',async()=>{
  const db={rpc:async()=>({data:[{producto_id:1,compra_anterior:true}]}),from:tabla=>{
    const q={select:()=>q,eq:()=>q,in:async()=>({data:tabla==='productos'?[{id:1,codigo:'01'}]:[]})};return q
  }}
  const [p]=await verificarSuplidores(db,'morla',[{...a,existencia:0}])
  expect(p.referencia_historica).toBe(true);expect(p.suplidor_confirmado).toBe(false)
  expect(ok('Te la consigo',[p])).toBe(false)
 })
})
const ahora=Date.parse('2026-12-14T15:00:00Z')
const fila='001;002683;0;2026-12-14T10:00:00-04:00'
const leer=s=>leerExistencias(encabezadoExistencias+'\n'+s,ahora)
it('mantiene ceros en códigos y permite declarar agotados',()=>expect(leer(fila)[0]).toMatchObject({codigo:'001',externo:'002683',cantidad:0}))
it.each([fila+'\n'+fila,fila.replace(';0;',';-1;'),fila.replace('14T','10T'),fila.replace('14T','15T'),fila.slice(0,-6),''])('rechaza archivo incorrecto %s',s=>expect(()=>leer(s)).toThrow())
