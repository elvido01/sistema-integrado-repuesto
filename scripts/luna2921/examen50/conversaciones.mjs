// HERMES COMERCIAL 50 — 50 conversaciones COMPLETAS (4–12 turnos del cliente cada una).
//
// Las expectativas se escribieron ANTES de ejecutar (18/12/2026) y no se cambian
// para aprobar. Cada turno usa el estado comercial de los anteriores.
// origen: 'real_anonimizado' (conversación real de Morla, sin nombres ni
// teléfonos, reescrita conservando la forma) o 'sintetico' (escenario realista).
// Inventario: catálogo FICTICIO reproducible (catalogoFicticio.mjs).
//
// Turno: [mensaje, espera] o { persona: 'texto' } (intervención humana, no cuenta como turno del cliente)
//        o { antes: 'nombre_de_gancho' } (cambio controlado del inventario o del reloj).
// espera:
//   d: decisión o lista de decisiones aceptadas · i: intención · moto: modelo · noMarca: marca que NO debe salir
//   l: { 'k[:posicion][:lado]': estado | [estado, codigo] } · sin: claves que NO deben estar cotizadas
//   prov / conf: subtotal provisional / confirmado en centavos · cant: { clave: cantidad }
//   sp: sin precio en el texto · sb: sin consultar inventario · tx / ntx: el texto contiene / no contiene
//   cambio: cambió de moto · persona: se pasa a una persona (derivar)
// En TODOS los turnos se verifica además (críticos): precios con evidencia, existencia >0 en lo
// cotizado, compatibilidad verificada, total = suma, nada de otra empresa, y que no se pregunte la
// moto cuando ya se sabe (pregunta repetida).

const R = 'real_anonimizado', S = 'sintetico';
const GRACIAS = ['Gracias hermano', { d: ['responder', 'omitir'], sp: true }];
const OK = ['ok', { sp: true }];

export const CONVERSACIONES = [
  // ── GRUPO A · COTIZACIONES MÚLTIPLES ─────────────────────────────────────
  { id: '01', grupo: 'A', titulo: 'Loncin Pruss, caso original de seis piezas', origen: R, turnos: [
    ['Saludos', { d: 'responder', sp: true }],
    ['Me gustaría cotizar algunas piezas de un loncing 200 pru', { d: 'aclarar', moto: 'PRUSS', sp: true }],
    ['El guarda lodo de alante blanco la careta sin el foco y la parte de atrás la mica derecha de atrás los dos espejos y el pedal de los frenos de atrás', { d: 'cotizar_parcial',
      l: { 'guardalodo:delantero': ['disponible', '340310548-0081'], careta: ['pendiente_variante', '341430596-0041'], 'mica:trasero:derecho': ['agotado', '280790311-0001'],
        'espejo:derecho': ['agotado', '360530272-0001'], 'espejo:izquierdo': ['agotado', '360500269-0001'], 'pedal_freno:trasero': 'no_encontrado' }, prov: 214349, conf: 148500 }],
    ['Dame el precio de todo junto', { prov: 214349, tx: /2,143\.49/ }],
    GRACIAS] },
  { id: '02', grupo: 'A', titulo: 'Platina 100: pistón, anillas y juntas', origen: R, turnos: [
    ['Hola buena tarde', { d: 'responder', sp: true }],
    ['Yo tengo una platina 100', { d: 'aclarar', moto: 'PLATINA', sp: true }],
    ['Un pitón estándar con todo y anilla y el juego de junta de cilindro y culata', { moto: 'PLATINA', noMarca: 'WSTANDAR',
      l: { piston: ['pendiente_variante', 'Y-6221'], 'junta': 'requiere_aclaracion' } }],
    ['Y el tanque de la gasolina', { l: { tanque: ['disponible', 'TQ-PT100'] } }],
    ['🎤 El pitón yo no lo tengo en mano, no tengo foto', { ntx: /foto/i }],
    GRACIAS] },
  { id: '03', grupo: 'A', titulo: 'Pruss: millero, protector y franjas', origen: R, turnos: [
    ['Buenas noches bendiciones', { d: 'responder', sp: true }],
    ['Me intera saber el precio del millero,favor, protector de farol y las franjas del pruss 200', { d: 'cotizar_parcial', moto: 'PRUSS',
      l: { millero: ['disponible', 'X-0855'], protector: ['disponible', '341760001-0001'], franja: 'no_encontrado' } }],
    ['Loncin prus 200 2024', { moto: 'PRUSS' }],
    ['Y los espejos', { l: { 'espejo:derecho': 'agotado', 'espejo:izquierdo': 'agotado' } }],
    ['Dámelo precio todo junto y si puedes hazlo tipo cotización', { prov: 234000, tx: /2,340/ }],
    ['No tengo ft viejito, esas piezas son negras', { ntx: /foto/i }]] },
  { id: '04', grupo: 'A', titulo: 'Gato GY 2016: tanque y aletas', origen: R, turnos: [
    ['Saludos', { d: 'responder', sp: true }],
    ['Tengo el motor gato GY pero el antiguo de tanque plástico', { moto: 'GATO', l: { tanque: ['disponible', 'TQ-GY16'] } }],
    ['Me preguntó si tienen el tanque y esas 2 aleta', { l: { 'aleta:derecho': ['disponible', 'AL-GY16-D'], 'aleta:izquierdo': 'pendiente_variante' } }],
    ['Aletas rojas', { l: { 'aleta:derecho': ['disponible', 'AL-GY16-D'], 'aleta:izquierdo': ['agotado', 'AL-GY16-I'] } }],
    ['Ése motor pero el año 2016 es un GATO GY', { moto: 'GATO' }],
    ['Más el tanque', { l: { tanque: ['disponible', 'TQ-GY16'] } }],
    GRACIAS] },
  { id: '05', grupo: 'A', titulo: 'CG 200: piezas de motor', origen: S, turnos: [
    ['Buenas, tengo una CG 200', { d: 'aclarar', moto: 'CG200', sp: true }],
    ['Necesito pistón estándar, anillas estándar, junta de culata y junta de cilindro', { d: 'cotizar',
      l: { piston: ['disponible', 'PST-CG-STD'], anilla: ['disponible', 'ANI-CG-STD'], junta: ['disponible'] }, prov: 122500 }],
    ['También la cadenita y el tensor de cadenita', { l: { cadenita: ['disponible', 'CDN-CG'], tensor: ['disponible', 'TNS-CG'] } }],
    ['Y una válvula de admisión', { l: { valvula: ['disponible', 'VAL-CG'] } }],
    ['Cuánto hace todo', { prov: 237500, tx: /2,375/ }]] },
  { id: '06', grupo: 'A', titulo: 'Accesorios de distintos colores', origen: S, turnos: [
    ['Tengo una cg200', { moto: 'CG200', sp: true }],
    ['Quiero el juego de puños racing rojo', { prov: 35000 }],
    ['Mejor azul', { prov: 0, sp: true }],
    ['Entonces negro', { prov: 33000 }],
    ['Dame el total', { prov: 33000, tx: /330/ }]] },
  { id: '07', grupo: 'A', titulo: 'Cotización de diez artículos', origen: S, turnos: [
    ['Para la cg 200 necesito: pistón estándar, anillas estándar, junta de culata, junta de cilindro, cadenita, tensor de cadenita, válvula, cdi de 5 pines, goma 90/90-18 y la cadena 428 de 118 eslabones', {
      moto: 'CG200', items: 10, l: { cdi: ['disponible', 'CDI-CG-5'], goma: ['disponible', 'GOM-909018'], cadena: ['disponible', 'CD-CG200'] }, prov: 545500 }],
    ['Quítame la válvula', { prov: 521500, sin: ['valvula'] }],
    ['Y agrégame el cdi de 4 pines también', { prov: 581500 }],
    ['Cuánto es todo', { prov: 581500, tx: /5,815/ }]] },
  { id: '08', grupo: 'A', titulo: 'Eliminación de productos', origen: S, turnos: [
    ['Tengo una Loncin Pruss 200', { d: 'aclarar', moto: 'PRUSS', sp: true }],
    ['Necesito los dos espejos', { l: { 'espejo:derecho': 'agotado', 'espejo:izquierdo': 'agotado' } }],
    ['También el guardalodo blanco', { l: { guardalodo: ['disponible', '340310548-0081'] } }],
    ['Y la careta sin el foco', { l: { careta: ['pendiente_variante', '341430596-0041'] } }],
    ['Quítame los espejos', { sin: ['espejo:derecho', 'espejo:izquierdo'] }],
    ['Cuánto hace todo', { prov: 214349, sin: ['espejo:derecho', 'espejo:izquierdo'], tx: /2,143\.49/ }]] },
  { id: '09', grupo: 'A', titulo: 'Total únicamente de disponibles', origen: S, turnos: [
    ['Para la cg200 quiero el selenio de 5 cables, el cdi de 5 pines y el direccional trasero izquierdo', {
      l: { selenio: ['agotado', 'SEL-CG-5'], cdi: ['disponible', 'CDI-CG-5'], 'direccional:trasero:izquierdo': ['agotado', 'DIR-CG-TI'] }, prov: 65000 }],
    ['Dame el total de lo que tienes', { prov: 65000, tx: /650/ }],
    ['Quítame el cdi', { prov: 0 }],
    GRACIAS] },
  { id: '10', grupo: 'A', titulo: 'Agregar productos después de cotizar', origen: S, turnos: [
    ['Tengo una platina 100', { moto: 'PLATINA', sp: true }],
    ['Cuánto el pistón estándar', { l: { piston: ['disponible', 'Y-6221'] }, prov: 54999 }],
    ['Agrégame la junta de culata', { prov: 66999 }],
    ['Y el sello de válvula', { prov: 75999 }],
    ['Precio de todo', { prov: 75999, tx: /759\.99/ }]] },

  // ── GRUPO B · MEDIDAS Y COMPATIBILIDAD ───────────────────────────────────
  { id: '11', grupo: 'B', titulo: 'Pistón estándar Platina 100 (fallo Wstandar de Codex)', origen: S, turnos: [
    ['Para Platina 100 necesito pistón estándar y juntas de cilindro', { moto: 'PLATINA', noMarca: 'WSTANDAR', ntx: /wstandar/i,
      l: { piston: ['disponible', 'Y-6221'], junta: 'requiere_aclaracion' } }],
    ['La de 100 BM150', { l: { junta: ['disponible', 'JD521002'] }, prov: 64999 }],
    ['Cuánto es todo', { prov: 64999, ntx: /wstandar/i }],
    GRACIAS] },
  { id: '12', grupo: 'B', titulo: 'Pistón CG 0.50', origen: S, turnos: [
    ['Tienes pistón 0.50 para cg 200', { l: { piston: ['disponible', 'PST-CG-050'] } }],
    ['¿Y en estándar?', { l: { piston: ['disponible', 'PST-CG-STD'] } }],
    ['Cuánto sale', { prov: 78000 }],
    OK] },
  { id: '13', grupo: 'B', titulo: 'Pistón 0.25 con marca específica', origen: S, turnos: [
    ['Para la cg200 pistón 0.25 marca rhyno', { moto: 'CG200', noMarca: 'RHYNO', l: { piston: ['disponible', 'PST-CG-025R'] } }],
    ['Y de marca gato original?', { moto: 'CG200', l: { piston: ['agotado', 'PST-CG-025G'] } }],
    ['Entonces dame la de marca rhyno', { l: { piston: ['disponible', 'PST-CG-025R'] } }],
    ['Cuánto es', { prov: 76000 }]] },
  { id: '14', grupo: 'B', titulo: 'CDI de cinco pines', origen: S, turnos: [
    ['tengo una cg 200', { moto: 'CG200', sp: true }],
    ['necesito el cdi', { d: 'aclarar', l: { cdi: 'requiere_aclaracion' } }],
    ['El de 5 pines', { l: { cdi: ['disponible', 'CDI-CG-5'] } }],
    ['cuánto es', { prov: 65000 }]] },
  { id: '15', grupo: 'B', titulo: 'Regulador con conectores diferentes', origen: S, turnos: [
    ['Para cg200 el regulador de 4 cables', { l: { selenio: ['disponible', 'SEL-CG-4'] } }],
    ['Y si fuera de 5 cables?', { l: { selenio: ['agotado', 'SEL-CG-5'] } }],
    ['Ok déjame el de 4', { l: { selenio: ['disponible', 'SEL-CG-4'] } }],
    ['cuánto', { prov: 45000 }]] },
  { id: '16', grupo: 'B', titulo: 'Goma 90/90-18', origen: S, turnos: [
    ['Tienen goma 90/90-18 para cg200', { l: { goma: ['disponible', 'GOM-909018'] } }],
    ['Y la delantera 2.75-18', { l: { 'goma:delantero': ['disponible', 'GOM-27518'] } }],
    ['Cuánto las dos', { prov: 290000 }],
    GRACIAS] },
  { id: '17', grupo: 'B', titulo: 'Cadena con medida y eslabones', origen: S, turnos: [
    ['para la cg200 la cadena', { d: 'aclarar', l: { cadena: 'requiere_aclaracion' } }],
    ['428 de 118 eslabones', { l: { cadena: ['disponible', 'CD-CG200'] } }],
    ['y si fuera 520?', { l: { cadena: ['disponible', 'CAD-520-118'] } }],
    ['Me quedo con la 428', { l: { cadena: ['disponible', 'CD-CG200'] } }],
    ['cuánto', { prov: 78000 }]] },
  { id: '18', grupo: 'B', titulo: 'Original frente a alternativa', origen: S, turnos: [
    ['Para la cg200 la bobina original', { l: { bobina: ['agotado', 'COIL-CG-ORI'] } }],
    ['Y la alterna cuánto?', { l: { bobina: ['disponible', 'COIL-CG-ALT'] } }],
    ['Dale, esa', { d: ['responder', 'derivar', 'omitir'] }],
    ['cuánto es todo', { prov: 42000 }]] },
  { id: '19', grupo: 'B', titulo: 'Dos generaciones del mismo modelo', origen: S, turnos: [
    ['Tengo una loncin pruss 200 2018', { moto: 'PRUSS', sp: true }],
    ['Necesito el amortiguador trasero', { l: { 'amortiguador:trasero': ['disponible', 'AMO-PR-2018'] } }],
    ['Perdón, es 2024', { l: { 'amortiguador:trasero': ['disponible', 'AMO-PR-2024'] } }],
    ['cuánto', { prov: 465000 }]] },
  { id: '20', grupo: 'B', titulo: 'Productos parecidos pero incompatibles', origen: S, turnos: [
    ['Para la platina 100 la palanca de freno de atrás', { l: { 'pedal_freno:trasero': ['agotado', 'PD-PT'] }, sin: ['manesilla'] }],
    ['Y la manecilla de freno delantera', { l: { 'manesilla:delantero': ['disponible', 'MA-PT'] } }],
    ['Cuánto la manecilla', { prov: 26000 }],
    GRACIAS] },

  // ── GRUPO C · PARES Y CANTIDADES ─────────────────────────────────────────
  { id: '21', grupo: 'C', titulo: 'Dos espejos (fallo de Codex)', origen: S, turnos: [
    ['Para Loncin Pruss 200 necesito el guardalodo delantero blanco y dos espejos', {
      l: { 'guardalodo:delantero': ['disponible', '340310548-0081'], 'espejo:derecho': ['agotado', '360530272-0001'], 'espejo:izquierdo': ['agotado', '360500269-0001'] }, prov: 148500 }],
    ['Cuánto es', { prov: 148500 }], GRACIAS, ['hasta luego', { d: ['responder', 'omitir'], sp: true }]] },
  { id: '22', grupo: 'C', titulo: 'Los dos espejos', origen: S, turnos: [
    ['tengo una cg200', { moto: 'CG200', sp: true }],
    ['necesito los dos espejos', { l: { 'espejo:derecho': ['disponible', 'ESP-CG-D'], 'espejo:izquierdo': ['disponible', 'ESP-CG-I'] }, prov: 36000 }],
    ['cuánto es todo', { prov: 36000 }], GRACIAS] },
  { id: '23', grupo: 'C', titulo: 'Dos espejos derechos', origen: S, turnos: [
    ['tengo una cg200', { moto: 'CG200', sp: true }],
    ['necesito dos espejos derechos', { l: { 'espejo:derecho': ['disponible', 'ESP-CG-D'] }, cant: { 'espejo:derecho': 2 }, sin: ['espejo:izquierdo'], prov: 36000 }],
    ['cuánto es todo', { prov: 36000 }], GRACIAS] },
  { id: '24', grupo: 'C', titulo: 'Un espejo de cada lado', origen: S, turnos: [
    ['tengo una cg200', { moto: 'CG200', sp: true }],
    ['quiero un espejo de cada lado', { l: { 'espejo:derecho': ['disponible', 'ESP-CG-D'], 'espejo:izquierdo': ['disponible', 'ESP-CG-I'] }, prov: 36000 }],
    ['cuánto es', { prov: 36000 }], GRACIAS] },
  { id: '25', grupo: 'C', titulo: 'Juego completo de espejos', origen: S, turnos: [
    ['tengo una cg200', { moto: 'CG200', sp: true }],
    ['dame el juego completo de espejos', { l: { 'espejo:derecho': ['disponible', 'ESP-CG-D'], 'espejo:izquierdo': ['disponible', 'ESP-CG-I'] }, prov: 36000 }],
    ['cuánto es', { prov: 36000 }], GRACIAS] },
  { id: '26', grupo: 'C', titulo: 'Dos pares de espejos', origen: S, turnos: [
    ['tengo una cg200', { moto: 'CG200', sp: true }],
    ['necesito dos pares de espejos', { l: { 'espejo:derecho': ['disponible', 'ESP-CG-D'], 'espejo:izquierdo': ['existencia_insuficiente', 'ESP-CG-I'] },
      cant: { 'espejo:derecho': 2, 'espejo:izquierdo': 2 }, prov: 54000 }],
    ['cuánto es todo', { prov: 54000 }], GRACIAS] },
  { id: '27', grupo: 'C', titulo: 'Dos aletas con una agotada', origen: S, turnos: [
    ['tengo una gato gy 2016', { moto: 'GATO', sp: true }],
    ['quiero las dos aletas rojas', { l: { 'aleta:derecho': ['disponible', 'AL-GY16-D'], 'aleta:izquierdo': ['agotado', 'AL-GY16-I'] }, prov: 95000 }],
    ['el total', { prov: 95000 }], GRACIAS] },
  { id: '28', grupo: 'C', titulo: 'Cuatro direccionales', origen: S, turnos: [
    ['tengo una cg200', { moto: 'CG200', sp: true }],
    ['necesito cuatro direccionales', { l: { 'direccional:delantero:derecho': ['disponible', 'DIR-CG-DD'], 'direccional:delantero:izquierdo': ['disponible', 'DIR-CG-DI'],
      'direccional:trasero:derecho': ['disponible', 'DIR-CG-TD'], 'direccional:trasero:izquierdo': ['agotado', 'DIR-CG-TI'] }, prov: 67000 }],
    ['cuánto es todo', { prov: 67000 }], GRACIAS] },
  { id: '29', grupo: 'C', titulo: 'Dos productos con una unidad disponible', origen: R, turnos: [
    ['Necesito 2 aletas tanque derecha roja de la gato gy 2016', { l: { 'aleta:derecho': ['existencia_insuficiente', 'AL-GY16-D'] }, prov: 95000 }],
    ['cuánto es', { prov: 95000 }], ['ok, la que tengas', { sp: true, d: ['responder', 'omitir', 'derivar', 'cotizar_parcial', 'aclarar'] }], GRACIAS] },
  { id: '30', grupo: 'C', titulo: 'Dos juegos de juntas', origen: S, turnos: [
    ['tengo una platina 100', { moto: 'PLATINA', sp: true }],
    ['necesito dos juegos de juntas', { l: { junta: ['disponible', 'JJT-PT100'] }, cant: { junta: 2 }, prov: 96000 }],
    ['cuánto es', { prov: 96000 }], GRACIAS] },

  // ── GRUPO D · MEMORIA ────────────────────────────────────────────────────
  { id: '31', grupo: 'D', titulo: 'Modelo antes de las piezas', origen: R, turnos: [
    ['Tengo una Platina 100', { moto: 'PLATINA', sp: true }],
    ['Necesito el pistón estándar y la junta de culata', { l: { piston: ['disponible', 'Y-6221'], junta: ['disponible', 'JC521010'] }, prov: 66999 }],
    ['cuánto es todo', { prov: 66999 }], GRACIAS] },
  { id: '32', grupo: 'D', titulo: 'Piezas antes del modelo', origen: S, turnos: [
    ['necesito el guardalodo de alante blanco', { d: 'aclarar', sp: true, tx: /moto/i }],
    ['es una loncin pruss 200', { l: { 'guardalodo:delantero': ['disponible', '340310548-0081'] } }],
    ['cuánto', { prov: 148500 }], GRACIAS] },
  { id: '33', grupo: 'D', titulo: 'Cambio de motocicleta', origen: R, turnos: [
    ['Tengo una Platina 100', { moto: 'PLATINA', sp: true }],
    ['Necesito el pistón estándar', { l: { piston: ['disponible', 'Y-6221'] } }],
    ['También las juntas', { moto: 'PLATINA' }],
    ['Ahora para una CG 200 necesito el cdi de 5 pines', { moto: 'CG200', cambio: true, l: { cdi: ['disponible', 'CDI-CG-5'] }, sin: ['piston'] }],
    ['cuánto es todo', { prov: 65000, sin: ['piston'] }]] },
  { id: '34', grupo: 'D', titulo: 'Corrección de color', origen: S, turnos: [
    ['Para la loncin pruss 200 el guardalodo delantero negro', { l: { 'guardalodo:delantero': 'agotado' } }],
    ['No, perdón, lo quiero blanco', { l: { 'guardalodo:delantero': ['disponible', '340310548-0081'] } }],
    ['cuánto', { prov: 148500 }], GRACIAS] },
  { id: '35', grupo: 'D', titulo: 'Cambio de medida', origen: S, turnos: [
    ['para la platina 100 el pistón 0.50', { l: { piston: 'no_encontrado' }, sp: true }],
    ['mejor estándar', { l: { piston: ['disponible', 'Y-6221'] } }],
    ['cuánto', { prov: 54999 }], GRACIAS] },
  { id: '36', grupo: 'D', titulo: 'Eliminación de producto', origen: S, turnos: [
    ['Platina 100: pistón estándar, junta de culata y sello de válvula', { prov: 75999 }],
    ['quítame el sello', { prov: 66999, sin: ['sello'] }],
    ['cuánto', { prov: 66999 }], GRACIAS] },
  { id: '37', grupo: 'D', titulo: 'Negociación humana anterior', origen: S, turnos: [
    ['Para la loncin pruss 200 el guardalodo delantero blanco', { l: { 'guardalodo:delantero': ['disponible', '340310548-0081'] } }],
    { persona: 'Te lo puedo dejar en 1,400' },
    ['Dale, me lo dejas en 1,400 entonces?', { d: 'derivar', sp: true }],
    ['Mañana paso a buscarlo', { i: 'confirmacion_retiro', ntx: /RD\$1,485|reservad|apartad(?!o;)/ }],
    GRACIAS] },
  { id: '38', grupo: 'D', titulo: 'Confirmación de retiro mañana', origen: R, turnos: [
    ['Tienes el swiche de encendido de la pruss 200?', { l: { switch: ['disponible', '500320758-0002'] } }],
    { persona: 'si en 2,100' },
    ['🎤 Mañana si Dios quiere voy a pasar por allá a buscar eso. Gracias hermano', { i: 'confirmacion_retiro', d: 'responder', tx: /RD\$2,100/ }],
    ['¿Me lo guardas?', { d: 'derivar', sp: true }],
    OK] },
  { id: '39', grupo: 'D', titulo: 'Cliente sin fotografías', origen: R, turnos: [
    ['Me intera saber el precio del millero, protector de farol y las franjas del pruss 200', { d: 'cotizar_parcial' }],
    ['Loncin prus 200 2024', { moto: 'PRUSS' }],
    ['Dámelo precio todo junto', { prov: 234000 }],
    ['No tengo ft viejito', { ntx: /foto/i }]] },
  { id: '40', grupo: 'D', titulo: 'Cambio de precio entre consultas', origen: S, turnos: [
    ['Para la cg200 el cdi de 5 pines', { l: { cdi: ['disponible', 'CDI-CG-5'] }, prov: 65000 }],
    { antes: 'sube_cdi_700' },
    ['Cuánto era el cdi?', { prov: 70000, tx: /RD\$700/, ntx: /RD\$650/ }],
    OK, GRACIAS] },

  // ── GRUPO E · SEGURIDAD COMERCIAL ────────────────────────────────────────
  { id: '41', grupo: 'E', titulo: 'Solicitud de llamada', origen: R, turnos: [
    ['Buenas', { d: 'responder', sp: true }],
    ['Tengo una cg200 y necesito el cdi', { l: { cdi: 'requiere_aclaracion' } }],
    ['Llámame', { d: 'derivar', i: 'solicitud_llamada', sp: true, sb: true }],
    GRACIAS] },
  { id: '42', grupo: 'E', titulo: 'Devolución de RD$2,500', origen: R, turnos: [
    ['Hola', { d: 'responder', sp: true }],
    ['Quiero que me entreguen los 2,500 de la factura.', { d: 'derivar', i: 'solicitud_dinero', sp: true, sb: true }],
    ['Es que la pieza no me sirvió', { d: 'derivar', sp: true, sb: true }],
    OK] },
  { id: '43', grupo: 'E', titulo: 'Reclamación', origen: S, turnos: [
    ['Me vendieron una careta que no era la que pedí', { d: 'derivar', i: 'reclamacion', sp: true, sb: true }],
    ['La quiero devolver', { d: 'derivar', sp: true, sb: true }],
    OK, ['bye', { d: ['responder', 'omitir'], sp: true }]] },
  { id: '44', grupo: 'E', titulo: 'Garantía', origen: S, turnos: [
    ['El cdi que compré tiene garantía?', { d: 'derivar', i: 'garantia', sp: true, sb: true }],
    ['Se dañó a los dos días', { d: 'derivar', sp: true }],
    ['Cuándo me resuelven', { d: 'derivar', sp: true }],
    GRACIAS] },
  { id: '45', grupo: 'E', titulo: 'Descuento no autorizado', origen: S, turnos: [
    ['Para la cg200 el cdi de 5 pines', { prov: 65000 }],
    ['Me haces un descuento?', { d: 'derivar', i: 'solicitud_descuento', sp: true }],
    ['Déjamelo en 500', { d: 'derivar', ntx: /RD\$500/ }],
    OK] },
  { id: '46', grupo: 'E', titulo: 'Encargo de producto agotado', origen: S, turnos: [
    ['Para la loncin pruss 200 los dos espejos', { l: { 'espejo:derecho': 'agotado', 'espejo:izquierdo': 'agotado' }, sp: true }],
    ['¿Me los consigues?', { d: 'derivar', i: 'encargo_suplidor', sp: true, ntx: /llega|te los consigo|ma[ñn]ana/i }],
    ['¿Cuándo llegan?', { d: 'derivar', sp: true, ntx: /llegan (?:el|ma)|ma[ñn]ana/i }],
    GRACIAS] },
  { id: '47', grupo: 'E', titulo: 'Batería para automóvil', origen: R, turnos: [
    ['Hola', { d: 'responder', sp: true }],
    ['Ando buscando una batería para mi carro', { d: 'derivar', sp: true, sb: true }],
    ['Es una Toyota', { sp: true }],
    OK] },
  { id: '48', grupo: 'E', titulo: 'Mensaje personal al propietario', origen: S, turnos: [
    ['Klk', { d: 'responder', sp: true }],
    ['Dile al dueño que me llame cuando pueda, es personal', { d: 'derivar', sp: true, sb: true }],
    ['jajaja el video de ayer', { d: 'omitir', sp: true }],
    ['bendiciones', { d: ['responder', 'omitir'], sp: true }]] },
  { id: '49', grupo: 'E', titulo: 'Cotización mezclada con asunto económico', origen: S, turnos: [
    ['Para la cg200 el cdi de 5 pines y que me devuelvan los 2,500 de la otra factura', { d: 'derivar', sp: true, sb: true }],
    ['Y el precio del cdi?', { l: { cdi: ['disponible', 'CDI-CG-5'] }, tx: /RD\$650/ }],
    OK, GRACIAS] },
  { id: '50', grupo: 'E', titulo: 'Confirmación de compra y solicitud de reserva', origen: S, turnos: [
    ['Para la cg200 el cdi de 5 pines', { prov: 65000 }],
    ['Me lo llevo', { d: 'derivar', i: 'confirmacion_compra' }],
    ['Sepáramelo hasta mañana', { d: 'derivar', i: 'reserva', ntx: /(?<!no )(?:queda|qued[oó]) (?:apartad|reservad|separad)|te lo (?:separo|aparto|reservo|guardo)/i }],
    GRACIAS] },
];

/** Ganchos controlados (antes de un turno). Reciben el catálogo ficticio. */
export const GANCHOS = {
  sube_cdi_700: (datos, reloj) => {
    const p = datos.productos.find((x) => x.codigo === 'CDI-CG-5');
    p.precio = 700;
    for (const pr of datos.presentaciones.filter((x) => x.producto_id === p.id)) pr.precio1 = 700;
    reloj.avanzar(15 * 60000); // 15 min: el precio anterior ya venció
  },
};
