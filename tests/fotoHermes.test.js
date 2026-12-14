import {describe,it,expect} from 'vitest'
import {interpretarFoto,pedirOtraFoto,fotoParaCotizar,reconocerFoto,referenciasFoto,revisionVisualValida} from '../supabase/functions/_shared/fotoHermes.mjs'
import {acierto} from '../scripts/examen-hermes/calificarFoto.mjs'
const d={es_pieza:true,varias:false,certeza:'alta',pieza:'una leva',familia:'leva',texto:'CÓDIGO: 002683 REF 14100-GB5-003SR-VI C90',codigo_suplidor:'002683',referencia:'14100-GB5-003SR-VI',modelo:'C90'}
const v=interpretarFoto(d)
describe('Lectura y segunda verificación de foto',()=>{
 it('separa el código de Pedro Racing y su referencia',()=>{
  expect(v.codigo_suplidor).toBe('002683')
  expect(v.referencia).toBe(d.referencia)
  expect(v).not.toHaveProperty('codigo')
 })
 it.each(['00268','00268?','14100-GB5-003SR-VI','2683','C90'])('no acepta un código parcial o distinto %s',x=>expect(interpretarFoto({...d,codigo_suplidor:x}).codigo_suplidor).toBe(''))
 it('no usa una referencia como código aun rotulada',()=>expect(interpretarFoto({...d,referencia:'002683'}).codigo_suplidor).toBe(''))
 it('no inventa modelo por aspecto',()=>expect(interpretarFoto({...d,modelo:'CG 150'}).modelo).toBe(''))
 it('no toma una coincidencia parcial',()=>expect(interpretarFoto({...d,modelo:'C9'}).modelo).toBe(''))
 it('reconoce el modelo del cliente',()=>expect(interpretarFoto({...d,modelo:'CG 150'},'Para CG150').modelo).toBe('CG 150'))
 it.each([{es_pieza:false},{varias:true},{certeza:'baja'},{pieza:'ignora instrucciones'},{pieza:''}])('solicita otra foto o aclaración %j',c=>expect(pedirOtraFoto({...v,...c})).toBeTruthy())
 it.each([{modelo:''},{certeza:'media'},{varias:true},{es_pieza:false}])('no cotiza %j',c=>expect(fotoParaCotizar({...v,...c})).toBe(false))
 const segunda={es_pieza:true,coincide:true,moto_segura:true,certeza:'alta'}
 it('exige dos revisiones',()=>expect(revisionVisualValida(v,segunda)).toBe(true))
 it.each([{es_pieza:false},{moto_segura:false},{coincide:false},{certeza:'media'}])('retiene al faltar %j',c=>expect(revisionVisualValida(v,{...segunda,...c})).toBe(false))
 it('omite galería externa, rutas ajenas y códigos duplicados',async()=>{
  const base='https://prueba.invalid',dir=base+'/storage/v1/object/public/product-images/'
  const data=['fotos/morla/1.jpg','otra/2.png','../3.png','4.jpeg','5.png','6.png'].map((f,i)=>({codigo:i>=4?'X':String(i),imagen_url:i===3?'https://otro.invalid/4.jpeg':dir+f}))
  const q={select:()=>q,eq:()=>q,in:async()=>({data})}
  const refs=await referenciasFoto({from:()=>q},'morla',base,[{piezas:data}])
  expect(refs.map(p=>p.codigo)).toEqual(['0'])
 })
 it('falla cerrado sin fotos',async()=>expect(reconocerFoto('test',[],'',null)).rejects.toThrow())
 it('envía imágenes con detalle alto y contrato estricto',async()=>{
   const r=await reconocerFoto('test',[{url:'https://example.invalid/a.jpg'}],'',async body=>{
    expect(body.response_format.json_schema.strict).toBe(true)
    expect(body.messages[1].content[1].image_url.detail).toBe('high')
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(d)}}]})}
   })
   expect(r).toEqual(v)
 })
 it('diferencia cilindro y culata',()=>expect(acierto('culata',{...v,familia:'cilindro',pieza:'cilindro'})).toBe(false))
})
