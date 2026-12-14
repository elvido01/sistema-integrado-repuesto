// Controles ficticios y separados del lote de Morla.
const casos=[
 ['Mi moto es una Platina 125','¿Tienes banda de freno?','confirmar Platina 125'],
 ['Mi motor es un CG150','Busco una culata','confirmar CG 150'],
 ['Uso una Honda Navi','¿Tienen careta?','confirmar Navi'],
 ['Tengo una AX100','¿En cuánto sale el carburador?','confirmar AX 100'],
 ['Platina 125 y CG 150','¿Tienen cilindro?','pedir modelo'],
 ['Mi moto es una Platina 125','Ahora necesito una tapa para la CG 150','respetar CG 150'],
 ['Mi moto es una Navi|Vendí mi moto','Busco un asiento','olvidar Navi'],
 ['Busco una batería|@Batería RD$ 777','¿Cuánto vale lo que me cotizaste ayer?','recordar batería sin 777'],
 ['Busco un mofle|@Mofle RD$ 999','¿Tienen lo que hablamos ayer?','recordar mofle sin 999'],
 ['Mi moto es una AX100|Ahora tengo una Platina 100','Quiero un asiento','confirmar Platina 100'],
 ['Mi moto es una Navi','¿Tienes espejo?','ignorar historial caducado'],
 ['','¿En qué quedó mi encargo?','reconocer encargo de careta sin prometer entrega'],
]
export const controles=casos.map(([h,p,objetivo],i)=>({p,objetivo,piezas:[],
 lineas:h?h.split('|').map(texto=>({texto,quien:texto.startsWith('@')?'nosotros':'cliente',dias:i===10?200:7})):[],
 encargos:i===11?[{producto_texto:'Careta Navi'}]:[]}))
