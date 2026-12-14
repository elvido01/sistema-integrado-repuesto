import {describe,it,expect} from 'vitest'
import {filtrarHermes,revisarCompatibilidad} from '../supabase/functions/_shared/compatibilidadHermes.mjs'

describe('Hermes · compatibilidad en los resultados del MCP',()=>{
 const ficha=descripcion=>({descripcion,precio:325.50,existencia:1})
 const vacia={herramienta:'buscar_piezas',compatibilidad:'Sin coincidencia',piezas:[]}
 const dec={enviar:true,intencion:'pedido'}
 it.each(['No la tengo','Hay una en RD$ 820','Te la puedo conseguir','Está agotado','Cuesta 280 pesos'])('deriva al vendedor si no hay respaldo para %s',texto=>{
   expect(revisarCompatibilidad(dec,texto,[vacia]).enviar).toBe(false)
 })
 it('permite pedir datos adicionales',()=>{
   expect(revisarCompatibilidad(dec,'Hay varios modelos. ¿Cuál es el tuyo?',[vacia])).toBe(dec)
 })
 it('una búsqueda posterior con evidencia desbloquea la consulta',()=>{
   expect(revisarCompatibilidad(dec,'Hay una',[vacia,{...vacia,piezas:[ficha('BANDA')]}])).toBe(dec)
 })
 it('no convierte una derivación en aprobación',()=>{
   expect(revisarCompatibilidad({enviar:false},'¿De qué moto es?',[vacia]).enviar).toBe(false)
 })
 it.each([
  ['goma 140/70','GOMA 140-70-17','GOMA 70-140-17'],
  ['goma aro 17','GOMA 110/80-17','JGO PUÑOS GOMAS ARO 17'],
  ['goma','NEUMATICO 100/70','CAJA BOLA SELLO GOMA'],
  ['aro delantero','ARO DELANTERO','ARO TRASERO'],
  ['aro izquierdo','ARO LH','ARO RH'],
  ['tapa catalina','TAPA CATALINA DELANTERA','SOPORTE TAPA LATERAL'],
  ['bujía','BUJIA NGK','LLAVE BUJIA'],
  ['llave de bujía','LLAVE BUJIA CG','BUJIA CG'],
  ['carburador ax100','CARBURADOR AX-100','KIT CARBURADOR AX100'],
  ['culata 110','CULATA 110','CULATA 1100'],
  ['caja de cloche','CAJA CLOCHE CG','CAJA BOLA'],
  ['asiento loncin 200','ASIENTO LONCIN LX200','ASIENTO LONCIN 150'],
  ['tanque negro','TANQUE NEGRO','CUBIERTA TANQUE NEGRA'],
  ['banda Platina 125','BANDA PLATINA 100/125','BANDA PLATINA 100'],
  ['bomba original','BOMBA ORIGINAL','COPA BOMBA ORIGINAL'],
  ['defensa negra','DEFENSA NEGRA','DEFENSA ROJA'],
  ['cilindro CG 2020','CILINDRO CG 2020','CILINDRO CG 2019'],
  ['eje cambio 20 mm','EJE CAMBIO 20MM','EJE CAMBIO 20 PULGADAS'],
 ])('%s conserva solo el candidato respaldado',(q,si,no)=>{
   const piezas=[ficha(no),ficha(si)]
   const resultado=filtrarHermes({piezas},q)
   expect(resultado.piezas).toEqual([piezas[1]])
   expect(piezas).toHaveLength(2)
 })
 it('no pierde el modelo del cliente al abreviar una búsqueda',()=>{
   const r=filtrarHermes({piezas:[ficha('CULATA CG200')]},'culata TVS 125','culata')
   expect(r.piezas).toEqual([])
   expect(r.compatibilidad).toContain('No afirmes')
 })
 it('acepta modelo documentado y conserva agotados y precio',()=>{
   const r={piezas:[{...ficha('CULATA'),modelos:'CG125/150',existencia:0}]}
   expect(filtrarHermes(r,'culata CG 150')).toBe(r)
 })
 it('respeta datos del término ante una pregunta de seguimiento',()=>{
   expect(filtrarHermes({piezas:[ficha('BUJIA CG 150')]},'y esa','bujía CG125').piezas).toEqual([])
 })
 it('conserva errores y herramientas sin piezas',()=>{
   for(const r of [null,{error:'timeout'},{tipos:[]},{piezas:[]}])expect(filtrarHermes(r,'goma')).toBe(r)
 })
})
