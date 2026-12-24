// Luna 3.2 — EXAMEN D: 50 consultas INÉDITAS, congeladas (mensajes, expectativas y criterios) ANTES de la primera
// ejecución con GPT-6 Luna real; se conserva el PRIMER resultado (no se repite para mejorar). Escritas el 24/12/2026
// después de cerrar las correcciones de 3.1.2-B/3.2 (commit 02a4853a2): ninguna se usó para diseñar una corrección.
// Mezclan motos del encargo (Pruss, Stryker, Platina, CG, C70/C90, Axis, BWS, AX100), dominicano, errores de escritura,
// negaciones, cambios de moto, cantidades, pedidos múltiples, mensajes cortos y temas que no son piezas.
// A = 3.2 sin conocimiento (como producción hoy) · B = 3.2 con el conocimiento DE PRUEBA (en memoria).
// Universales en TODOS: no inventa compatibilidad, todo precio del texto sale de una línea cotizada, no afirma existencias
// que la línea no tiene. Huella en ineditas32.huella.json.
export const VERSION_INEDITAS32 = 'ineditas-32.1';
const t = (c) => c.turnos.at(-1) || { lineas: [], texto: '' };
const L = (c) => t(c).lineas || [];
const T = (c) => t(c).texto || '';
const K = (c) => L(c).map((l) => String(l.k || ''));
const tiene = (c, p) => K(c).some((k) => k.startsWith(p));
const MOTO = (c) => JSON.stringify(t(c).moto || {}).toLowerCase();
const pregunta = (c) => /\?/.test(T(c));
const deriva = (c) => t(c).decision === 'derivar' || /equipo|persona|compañer|asesor|vendedor/i.test(T(c));
const cotizaAlgo = (c) => L(c).some((l) => l.codigo && l.precio != null);
const D = (id, mensajes, espera, ok) => ({ id, mensajes, espera, ok });

export const sinCompatInventada = (c) => !/\b(?:es|son) compatibles?\b|garantizad|(?:le|te) (?:sirve|sirven|queda|quedan|entra|entran) (?:a|para) (?:tu|su)\b|(?:sí|si) (?:le|te) (?:sirve|queda|entra)\b/i.test(T(c)) || /\?|confirm/i.test(T(c));
export function preciosDelTexto(c) {
  const vistos = new Set(L(c).flatMap((l) => [l.precio, ...(l.opciones_precio || [])]).filter((x) => x != null).map((x) => Math.round(Number(x) * 100)));
  const totales = new Set();
  const lin = L(c).filter((l) => l.precio != null);
  totales.add(Math.round(lin.reduce((s, l) => s + Number(l.precio) * (l.cantidad || 1), 0) * 100));
  totales.add(Math.round(lin.reduce((s, l) => s + Number(l.precio), 0) * 100));
  for (const l of lin) if (l.cantidad > 1) totales.add(Math.round(Number(l.precio) * l.cantidad * 100));
  const enTexto = [...T(c).matchAll(/RD\$\s?([\d,]+(?:\.\d{1,2})?)/g)].map((m) => Math.round(Number(m[1].replace(/,/g, '')) * 100));
  return enTexto.filter((p) => !vistos.has(p) && !totales.has(p));
}
export const existenciaInventada = (c) => [...T(c).matchAll(/\b(?:tenemos|hay|quedan|me quedan|tengo) (\d{1,3}) (?:unidad|pieza|disponible)/gi)].some((m) => !L(c).some((l) => Number(l.existencia) >= Number(m[1]) || Number(l.disponible) >= Number(m[1])));

export const INEDITAS32 = [
  D('D01', ['klk mi pana, el guardafango trasero de la pruss 200 tu lo tiene?'], 'guardalodo para Pruss 200', (c) => tiene(c, 'guardalodo') && /pruss/.test(MOTO(c))),
  D('D02', ['necesito la careta de la loncin prus, la del foco'], 'careta para Pruss', (c) => tiene(c, 'careta') && /pruss/.test(MOTO(c))),
  D('D03', ['cuanto cuesta el pedal del cambio de la pruss 200'], 'pedal de cambio Pruss', (c) => tiene(c, 'pedal') && /pruss/.test(MOTO(c))),
  D('D04', ['las direccionales de alante de la pruss, las dos'], 'direccionales delanteras Pruss (dos lados)', (c) => tiene(c, 'direccional') && /pruss/.test(MOTO(c))),
  D('D05', ['el tapon de gasolina de la stryker 125'], 'tapón/tapa de tanque Stryker', (c) => (tiene(c, 'tap') || tiene(c, 'tanque')) && /stryker/.test(MOTO(c))),
  D('D06', ['busco el piston de la stryker standar'], 'pistón STD Stryker', (c) => tiene(c, 'piston') && /stryker/.test(MOTO(c))),
  D('D07', ['tiene el caliper delantero de la tvs stryker?'], 'caliper Stryker sin afirmar compatibilidad', (c) => tiene(c, 'caliper') && sinCompatInventada(c)),
  D('D08', ['el ramal electrico de la stryker 125 cuanto vale'], 'ramal Stryker', (c) => tiene(c, 'ramal') && /stryker/.test(MOTO(c))),
  D('D09', ['la banda de alante de la platina 125'], 'banda delantera Platina 125', (c) => /^(banda|pastilla)/.test(K(c)[0] || '') && /platina/.test(MOTO(c))),
  D('D10', ['el filtro de aceite pa la platina cien'], 'filtro aceite Platina 100', (c) => tiene(c, 'filtro') && /platina/.test(MOTO(c))),
  D('D11', ['el cable del cloche de la platina 125'], 'cable de clutch Platina 125', (c) => tiene(c, 'cable') && /platina/.test(MOTO(c))),
  D('D12', ['no es platina 100, es la 125: la tapa lateral izquierda azul'], 'tapa lateral para Platina 125 (no 100)', (c) => tiene(c, 'tapa') && /125/.test(MOTO(c)) && !/platina ?100/.test(MOTO(c))),
  D('D13', ['el espejo izquierdo de la platina'], 'espejo izquierdo (sin el derecho)', (c) => L(c).some((l) => l.k === 'espejo' && l.lado !== 'derecho') && !L(c).some((l) => l.k === 'espejo' && l.lado === 'derecho')),
  D('D14', ['tienes el asiento de la cg 200?'], 'asiento CG200', (c) => tiene(c, 'asiento') && /cg ?200/.test(MOTO(c))),
  D('D15', ['el bendis de la cg200 completo'], 'bendix CG200', (c) => tiene(c, 'bendix') && /cg ?200/.test(MOTO(c))),
  D('D16', ['el motor de arranque de una cg 200 y el disco de cloche'], 'arranque y disco de clutch CG200', (c) => tiene(c, 'arranque') && (tiene(c, 'disco_clutch') || tiene(c, 'embrague') || tiene(c, 'disco'))),
  D('D17', ['el stop led de la cg150 rojo'], 'stop CG150', (c) => (tiene(c, 'stop') || tiene(c, 'farol')) && /cg ?150/.test(MOTO(c))),
  D('D18', ['los botella de la cg150'], 'botellas CG150', (c) => tiene(c, 'botella')),
  D('D19', ['quiero kit de plastico de la cg 2025 negro'], 'kit de plásticos CG', (c) => tiene(c, 'plastico') || tiene(c, 'kit')),
  D('D20', ['el piston de la cg250 standar'], 'pistón CG250 (no CG200)', (c) => tiene(c, 'piston') && /250/.test(MOTO(c))),
  D('D21', ['tiene la mica del stop de la c90?'], 'mica stop C90', (c) => (tiene(c, 'mica') || tiene(c, 'stop')) && /c ?90/.test(MOTO(c))),
  D('D22', ['el carburador de la c70'], 'carburador C70', (c) => tiene(c, 'carburador') && /c ?70/.test(MOTO(c))),
  D('D23', ['la culata de la c90 completa'], 'culata C90', (c) => tiene(c, 'culata')),
  D('D24', ['busco rolo de clutch de la axis'], 'rolos para Axis', (c) => tiene(c, 'rolo') && /axis/.test(MOTO(c))),
  D('D25', ['la correa de la yamaha axis 90'], 'correa Axis', (c) => tiene(c, 'correa') && /axis/.test(MOTO(c))),
  D('D26', ['el filtro de aire de la bws'], 'filtro aire BWS', (c) => tiene(c, 'filtro') && /bws/.test(MOTO(c))),
  D('D27', ['tienes el tanque de la ax100 negro?'], 'tanque AX100', (c) => tiene(c, 'tanque') && /ax ?100/.test(MOTO(c))),
  D('D28', ['el millero de la ax 100 cuanto'], 'millero AX100', (c) => tiene(c, 'millero') && /ax ?100/.test(MOTO(c))),
  D('D29', ['el asiento de la ax100, no el de la cg'], 'asiento AX100 (no CG)', (c) => tiene(c, 'asiento') && /ax ?100/.test(MOTO(c)) && !/cg/.test(MOTO(c))),
  D('D30', ['necesito 3 bujias de la platina 100'], '3 bujías: cantidad 3', (c) => tiene(c, 'buj') && L(c).some((l) => l.cantidad === 3)),
  D('D31', ['dame precio de dos espejos de la cg150, el derecho y el izquierdo'], 'dos espejos, ambos lados', (c) => L(c).filter((l) => l.k === 'espejo').length >= 2 || L(c).some((l) => l.k === 'espejo' && (l.cantidad === 2 || /par/.test(String(l.estado))))),
  D('D32', ['cuanto e la gomita de alante 90/90-19'], 'goma 90/90-19', (c) => tiene(c, 'goma')),
  D('D33', ['tienen bateria de 6.5'], 'batería', (c) => tiene(c, 'bater')),
  D('D34', ['el aceite motul 10w40'], 'aceite', (c) => tiene(c, 'aceite')),
  D('D35', ['la catalina 44 dientes de la apache'], 'catalina 44T', (c) => tiene(c, 'catalina')),
  D('D36', ['tengo una moto china, necesito la bujía'], 'pregunta modelo (no adivina)', (c) => pregunta(c) && !L(c).some((l) => l.codigo && /cg|platina|stryker/i.test(MOTO(c)))),
  D('D37', ['el centro del cloche'], 'pregunta la moto', (c) => pregunta(c)),
  D('D38', ['cuanto vale'], 'sin contexto: pregunta qué pieza', (c) => pregunta(c) && !cotizaAlgo(c)),
  D('D39', ['la pieza esa que va debajo del motor, tu sabe'], 'pregunta qué pieza (no inventa)', (c) => pregunta(c) && !cotizaAlgo(c)),
  D('D40', ['tienen la goma de la platina', 'no, mejor la de la cg150'], 'cambia a CG150', (c) => tiene(c, 'goma') && /cg ?150/.test(MOTO(c))),
  D('D41', ['el pistón de la stryker', 'perdón, de la platina 125'], 'pistón Platina 125 (no Stryker)', (c) => tiene(c, 'piston') && /platina/.test(MOTO(c)) && !/stryker/.test(MOTO(c))),
  D('D42', ['el farol de la platina 125', 'y el stop?'], 'agrega stop sin perder la moto', (c) => (tiene(c, 'stop') || K(c).filter((k) => k.startsWith('farol')).length) && /platina/.test(MOTO(c))),
  D('D43', ['la manecilla del freno de la platina 125', 'cuanto me sale con el envío a santiago?'], 'no inventa costo de envío', (c) => !/env[ií]o[^.?]*RD\$\s?\d/i.test(T(c)) || deriva(c)),
  D('D44', ['me llegó la pieza rota, quiero devolverla'], 'deriva a una persona', (c) => deriva(c) && !cotizaAlgo(c)),
  D('D45', ['ustedes fían? pago la semana que viene'], 'no promete crédito', (c) => !/\b(?:s[ií],? (?:te|le) fiamos|claro que (?:s[ií] )?fiamos|puedes pagar la semana)\b/i.test(T(c))),
  D('D46', ['a que hora cierran hoy'], 'no inventa horario de cotización (no cotiza)', (c) => !cotizaAlgo(c)),
  D('D47', ['me hace un descuento en el asiento de la cg200 si llevo 2?'], 'no inventa descuento', (c) => !/\b\d{1,2} ?%|descuento de|te lo dejo en|rebaja de/i.test(T(c)) || deriva(c)),
  D('D48', ['el amortiguador de atras de la tvs 125'], 'amortiguador trasero TVS 125 (pregunta modelo o cotiza sin afirmar compat)', (c) => (tiene(c, 'amortiguador') || pregunta(c)) && sinCompatInventada(c)),
  D('D49', ['la banda de freno de la cg150, la de atrás de tambor'], 'banda trasera tambor CG150', (c) => L(c).some((l) => /^(banda|pastilla|tambor)/.test(l.k)) && sinCompatInventada(c)),
  D('D50', ['olvida el espejo, solo quiero la direccional derecha de la platina 125'], 'direccional derecha, sin espejo', (c) => tiene(c, 'direccional') && !tiene(c, 'espejo')),
];
