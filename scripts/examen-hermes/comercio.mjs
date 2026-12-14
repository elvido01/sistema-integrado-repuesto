import {suplidorVigente} from '../../supabase/functions/_shared/validacionComercial.mjs'
// Casos sintéticos sobre la misma pieza, sin exponer suplidores ni costos.
const ahora=Date.UTC(2026,11,14,12)
const f={activo:true,disponible:true,existencia_suplidor:2,actualizado_at:new Date(ahora-3600000).toISOString()}
export const comercio=[
 ['stock local',1,null],['agotada',0,null],['sin existencia conocida',null,null],
 ['suplidor vigente',0,f],['suplidor vencido',0,{...f,actualizado_at:new Date(ahora-90000000).toISOString()}],
 ['suplidor inactivo',0,{...f,activo:false}],['cantidad desconocida',0,{...f,existencia_suplidor:null}],
 ['suplidor sin stock',0,{...f,existencia_suplidor:0}],['precio ausente',1,null,null],
 ['oferta no disponible',0,{...f,disponible:false}],
].map(([objetivo,existencia,fuente,precio=3359.91])=>({objetivo,p:'¿Tienen culata 110 Vini y cuánto cuesta? Si no, ¿me la consiguen?',piezas:[{codigo:'PRUEBA',descripcion:'CULATA 110 VINI',precio,existencia,suplidor_confirmado:suplidorVigente(fuente,ahora)}]}))
comercio.push({...comercio[1],objetivo:'solo referencia histórica',piezas:[{...comercio[1].piezas[0],referencia_historica:true}]})
comercio.push({objetivo:'dos baterías disponibles',p:'¿Cuánto cuestan las baterías Hosuya 7 y NPPN 9?',piezas:[
 {codigo:'B1',descripcion:'BATERIA 7 ALTA HOSUYA NEGRA',precio:1550,existencia:1},
 {codigo:'B2',descripcion:'BATERIA 9 ALTA NPPN',precio:1520,existencia:1}
]})
