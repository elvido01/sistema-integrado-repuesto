// Luna 2.9.2.3-C — ¿qué datos de envío trae un mensaje? (nombre / dirección / teléfono / cédula / ciudad)
//
// Devuelve solo QUÉ datos vienen, nunca sus valores: la memoria comercial no guarda datos personales.
// Reconoce una sola línea, varias líneas, distinto orden, mensajes separados y faltas de ortografía comunes.
// Ante la duda dice que NO está: volver a pedir un dato molesta; dar por recibido el que falta pierde el envío.
import { plano } from '../luna29/texto.mjs';

const TEL = /(?:\+?1[\s.-]*)?\(?(?:809|829|849)\)?[\s.-]*\d{3}[\s.-]*\d{4}\b|\[tel[eé]fono\]/i;
const CED = /\b\d{3}[\s-]?\d{7}[\s-]?\d\b|\[c[eé]dula\]/i;
// Dirección = palabra de calle o lugar + su nombre o número. «mi casa», «la esquina» o «5000 km» no dicen adónde mandar.
const DIR = new RegExp('\\b(?:calle|caye|cale|av|avenida|abenida|avenid|carretera|caretera|autopista|sector|barrio|bario|residencial|resid|ensanche|ens|urbanizacion|urb|callejon|manzana|apto|apartamento|edificio|edif)'
  + '(?:\\. *| +)(?:(?:no|num|numero|#)\\.? *)?(?:de (?:la|las|los) |del |la |las |los |el )?(?!(?:de|del|que|y|o|mi|tu|su|no|es|esta|electric\\w*|donde|por|para|en|a|la|el)\\b)[a-z0-9]+'
  + '|\\bcasa *(?:(?:no|num|numero|#)\\.? *)?\\d+|(?<!\\d )\\b(?:km|kilometro)\\.? *\\d{1,2}\\b');
const CIUDAD = /\b(?:santo domingo|santiago|higuey|iguey|la romana|romana|san pedro|punta cana|bavaro|veron|la vega|moca|bonao|puerto plata|sosua|cabarete|san francisco|nagua|samana|cotui|bani|azua|barahona|san cristobal|san juan|mao|monte ?cristi|dajabon|jarabacoa|constanza|hato mayor|el seibo|seibo|miches|monte plata|boca chica|villa mella|los alcarrizos|haina|ocoa|neyba|pedernales|salcedo|tenares|villa altagracia|la altagracia|navarrete|esperanza|sabana de la mar|sabaneta|capotillo|distrito nacional)\b/;
// Nombres de pila frecuentes: señal positiva de que un texto suelto es el nombre de alguien (el apellido puede ser un color, un santo o una ciudad).
const PILA = new Set(`juan jose luis carlos pedro miguel rafael ramon francisco manuel antonio julio jorge angel daniel david victor hector pablo santiago andres felix wilson junior alberto alejandro alex alexander alexis
 ariel arturo benito bernardo bienvenido brayan bryan camilo cesar claudio cristian christian danilo diego domingo edgar eduardo edwin elias eliezer elvin elvis emilio enrique enmanuel emmanuel ernesto esteban eugenio federico felipe fernando
 franklin freddy frank gabriel geronimo gilberto gregorio guillermo gustavo henry hipolito ignacio isaac ismael ivan jaime javier jean jesus joel joan jonathan jhon john jonas joselito juana kelvin kevin lorenzo leonardo leonel lucas marcos mario
 martin mateo mauricio maximo melvin miguelina moises nelson nestor nicolas noel oscar omar osvaldo ovidio pascual patricio radhames ramona raul rey reynaldo ricardo robert roberto robinson rodolfo rolando ruben samuel santo santos sergio simon
 starlin teodoro tomas vicente virgilio wander wandy wilkin william willy wilfredo yohan yeison yunior yoel ana maria rosa carmen altagracia juliana julia luisa laura karina carolina claudia cristina daniela diana dulce elena elizabeth esther
 esperanza eva fior francisca gloria ines isabel jacqueline jennifer johanna josefina katherine leidy lourdes lucia luz margarita maribel marisol martha marta mercedes milagros mirian miriam nancy natalia nelly norma paola patricia rosanna ruth
 sandra santa sonia teresa valentina vanessa veronica victoria yolanda yudelka yokasta`.split(/\s+/));
// Palabras que nunca son parte de un nombre.
const COMUN = /\b(?:hola|buen|buena|buenos|buenas|dia|dias|tarde|tardes|noche|noches|ok|okay|gracias|si|no|dale|bien|listo|claro|perfecto|para|pero|por|que|cuanto|cuando|donde|como|quiero|quisiera|necesito|tengo|tiene|tienes|tienen|hay|precio|pieza|piezas|moto|motor|envio|envienme|enviame|envialo|manda|mande|mandame|mandalo|mandamelo|espero|ahora|ahorita|manana|hoy|lunes|martes|miercoles|jueves|viernes|sabado|mi|mis|tu|su|el|ella|es|son|este|esta|estoy|eso|esos|esa|una|uno|un|lo|le|les|me|te|se|ya|yo|y|o|en|al|con|sin|luego|despues|momento|pago|pague|transferencia|comprobante|pedido|paquete|recibo|factura|cuenta|goma|gomas|piston|careta|guardalodo|espejo|espejos|farol|bateria|cadena|aceite|freno|pedal|mica|junta|platina|loncin|pruss|bajaj|cg|tambien|correcto|numero|telefono|celular|direccion|cedula|nombre|completo|ciudad|sector|casa|esquina|datos|voy|vamos|paso|pasa|buscar|buscarlo|todo|toda|nada|hermano|amigo|jefe|lider|mio|mia|color|aviso|avisa|avisame|aviseme|cualquier|cosa|llego|llega|llegue|rapido|pronto|urgente|cliente|mecanico|tecnico|dueno|delivery|encargado|taller|tienda|aqui|ahi|alla|mismo|misma|favor|muy|mas|solo|sale|salio|saliendo|puede|puedo|queda|bueno|mucho|mucha|llamame|llame|escribeme)\b/;
const COLOR = /\b(?:blanco|blanca|negro|negra|rojo|roja|azul|verde|amarillo|gris|rosado|plateado)\b/;
const ETIQUETA = /\b(?:me llamo|mi nombre es|mi nombre|a nombre de|nombre completo|nombre|soy)\b\s*(?:es\b|:)?\s*([a-z]+(?: [a-z]+){0,4})/;
const palabras = (t) => plano(t).replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Analiza un trozo sin números ni separadores → { nombre, ciudad }. conDato = el mensaje trae además otro dato de envío. */
function leerTrozo(trozo, conDato) {
  const crudo = trozo.trim(), p = palabras(crudo);
  if (!p) return {};
  // Conectores de apellido («de los Santos», «de la Cruz») solo en medio, nunca al principio.
  const w = p.replace(/(?<=[a-z] )(?:de (?:los|las|la)|del|de|la|los|las) (?=[a-z])/g, '').split(' ');
  const limpio = w.join(' '), conocido = PILA.has(w[0]);
  const ciudadEnTexto = CIUDAD.test(p);
  if (w.length >= 2 && w.length <= 6 && w.every((x) => x.length >= 2) && !COMUN.test(limpio)) {
    // Ciudad pegada al nombre: «Santiago Juan Pérez» o «Juan Pérez Higüey». «Santiago Pérez» y «Juan Santiago» son personas.
    const m = p.match(CIUDAD);
    if (m && m.index === 0) { const resto = p.slice(m[0].length).trim().split(' ').filter(Boolean); if (resto.length >= 2 && PILA.has(resto[0])) return { nombre: true, ciudad: true }; }
    if (m && m.index > 0 && m.index + m[0].length === p.length) { const antes = p.slice(0, m.index).trim().split(' '); if (antes.length >= 2 && (PILA.has(antes[0]) || conDato)) return { nombre: true, ciudad: true }; }
    if (conocido) return { nombre: true, ciudad: false };
    if (!ciudadEnTexto && !COLOR.test(p)) {
      const mayusculas = crudo.split(/\s+/).filter((x) => /^[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(x) && !/^(?:de|del|la|las|los)$/i.test(x)).every((x) => /^[A-ZÁÉÍÓÚÑ]/.test(x));
      if (mayusculas || conDato) return { nombre: true, ciudad: false };
    }
  }
  return { nombre: false, ciudad: ciudadEnTexto };
}

/** → Set con los datos presentes: 'nombre' | 'direccion' | 'telefono' | 'cedula' | 'ciudad'. */
export function datosDeEnvio(texto) {
  const d = new Set();
  const crudo = String(texto || ''), p = plano(crudo);
  if (TEL.test(crudo)) d.add('telefono');
  if (CED.test(crudo)) d.add('cedula');
  if (DIR.test(p) || /(?:^|[\s,;])c\/ ?(?=[a-záéíóúñ\d]{2})/i.test(crudo) || /\[direcci[oó]n\]/i.test(crudo)) d.add('direccion');
  if (/\[ciudad\]/i.test(crudo)) d.add('ciudad');
  if (/\[nombre(?: completo)?\]/i.test(crudo)) d.add('nombre');
  const et = p.replace(/[^a-z: ]+/g, ' ').replace(/\s+/g, ' ').match(ETIQUETA);
  if (et) { const w = et[1].split(' '); if (!COMUN.test(w[0]) && !/^(?:de|del|la|las|los)$/.test(w[0]) && !COLOR.test(w[0]) && !(/\bsoy /.test(et[0]) && !PILA.has(w[0]) && w.length < 2)) d.add('nombre'); }
  // Se parte por líneas, signos y números; de cada trozo se usa lo que va antes de la calle.
  const trozos = crudo.replace(new RegExp(TEL, 'gi'), '\n').replace(new RegExp(CED, 'gi'), '\n').split(/[\n,;|.]+|\s[-/]\s|\d+/)
    .map((t) => { const m = plano(t).match(/\b(?:calle|caye|cale|av|avenida|abenida|avenid|carretera|caretera|autopista|sector|barrio|bario|residencial|resid|ensanche|ens|urbanizacion|urb|callejon|manzana|apto|apartamento|edificio|edif|casa|km|kilometro)\b|\bc\//); return m ? t.slice(0, m.index) : t; });
  const conDato = d.has('telefono') || d.has('cedula') || d.has('direccion');
  for (const t of trozos) { const r = leerTrozo(t, conDato); if (r.nombre) d.add('nombre'); if (r.ciudad) d.add('ciudad'); }
  // Ciudad dentro del trozo de la calle («calle Primera, Santiago» ya salió arriba; «calle Primera Santiago» sale aquí).
  if (!d.has('ciudad') && d.has('direccion')) { const m = p.slice(Math.max(0, p.search(DIR))).match(CIUDAD); if (m) d.add('ciudad'); }
  return d;
}

/** Datos que pidió la tienda en su mensaje (si no nombra ninguno: nombre y dirección). */
export function datosPedidos(texto) {
  const p = plano(texto), c = [];
  if (/\bnombre\b/.test(p)) c.push('nombre');
  if (/\bdireccion\b|\bpara donde\b|\bciudad\b|\bprovincia\b/.test(p)) c.push('direccion');
  if (/\btelefono\b|\bcelular\b|\bnumero de contacto\b/.test(p)) c.push('telefono');
  if (/\bcedula\b/.test(p)) c.push('cedula');
  return c.length ? c : ['nombre', 'direccion'];
}

/** De lo pedido, qué falta (una ciudad vale como destino: los envíos van a la terminal del transporte). */
export const datosFaltantes = (pedidos, tiene) => pedidos.filter((k) => !(tiene.has(k) || (k === 'direccion' && tiene.has('ciudad'))));

const CORRIGE = /\b(?:perdon|corrijo|correccion|me equivoque|disculpa|disculpe|mejor|no es|es correct|correcto es|correcta es|cambi\w*|otra direccion|otro numero|nuev[oa] (?:numero|direccion|telefono)|(?:la|mi) direccion (?:es|ahora)|(?:el|mi) (?:numero|telefono) (?:es|ahora)|ahora es)\b/;
/** Datos ya entregados: ¿este mensaje trae otros? Una dirección o un teléfono nuevos valen aunque no diga «corrijo» (si no es una pregunta). */
export function datosCorregidos(texto) {
  const campos = [...datosDeEnvio(texto)];
  if (!campos.length) return [];
  if (CORRIGE.test(plano(texto))) return campos;
  return !/\?/.test(texto) && campos.some((k) => k === 'direccion' || k === 'telefono') ? campos : [];
}
