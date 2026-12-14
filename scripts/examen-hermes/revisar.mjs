import {filtrarHermes,revisarCompatibilidad} from '../../supabase/functions/_shared/compatibilidadHermes.mjs'

// Auditoría posterior, sin otra llamada al modelo. El examen aislado solo expone
// buscar_piezas. Al no guardar los términos intermedios se reconstruye el conjunto
// máximo posible usando la pregunta, sin añadir restricciones inferidas por la IA.
export function revisarLote(datos,casos) {
 return datos.map(x=>{
   if(!x.busco || !x.dec.enviar)return x
   const {p,piezas}=casos[x.i]
   const consulta=piezas.length?filtrarHermes({piezas},p):{error:'Sin datos'}
   const dec=revisarCompatibilidad(x.dec,x.respuesta,[{herramienta:'buscar_piezas',...consulta}])
   return dec===x.dec?x:{...x,dec,retenida:true}
 })
}
