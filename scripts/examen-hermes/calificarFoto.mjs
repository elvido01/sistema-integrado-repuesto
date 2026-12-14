// Diccionario de sinónimos por familia. No puntúa la marca, el código ni el ajuste.
const familias={
 careta:/careta|carenado (?:frontal|delanter)|carenaje (?:frontal|delanter)|mascara|porta ?farol|cubierta (?:del? )?faro/,
 piston:/piston|embolo/,culata:/culata|cabeza (?:del? )?cilindro|cabezote/,carburador:/carburador/,
 casco:/casco/,amortiguador:/amortiguador|mono ?shock/,asiento:/asiento|sillin/,
 ciguenal:/ciguenal/,millero:/millero|velocimetro|instrument|tacometro|odometro/,
 guardalodo:/guardabarro|guardalodo|salpicadera|guardafango/,caliper:/caliper|pinza (?:de )?freno|mordaza/,
 aro:/\baros?\b|rin\b|llanta|rueda/,farol:/\bfaro(?:l)?\b|optica (?:delantera|frontal)|foco delantero/,
 'filtro de aire':/filtro (?:de )?aire/,goma:/neumatico|goma|llanta|cubierta de rueda/,
 aceite:/aceite|lubricante/,rodamiento:/rodamiento|cojinete|balero|caja (?:de )?bolas?|rolinera/,
 tanque:/tanque|deposito (?:de )?(?:combustible|gasolina)/,catalina:/catalina|corona|plato (?:de )?(?:arrastre|transmision)|sprocket|pinon trasero/,
 'tapon de volanta':/tapo?n?.{0,30}(?:volant|magneto|encendido|inspeccion|culata)|cubre ?falta/,
 bateria:/bateria|acumulador/,espejo:/espejo|retrovisor/,'motor de arranque':/motor (?:de )?arranque|arrancador|motor de partida/,
 'bomba de freno':/bomba (?:de )?freno|cilindro (?:maestro|principal)|master (?:de )?freno/
}
export function acierto(familia,v) {
 if(!familias[familia])throw Error('Falta criterio para '+familia)
 return v.es_pieza&&familias[familia].test((v.familia+' '+v.pieza).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())
}
