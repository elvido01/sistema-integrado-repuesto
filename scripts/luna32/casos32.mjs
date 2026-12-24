// Luna 3.2 — casos dirigidos con GPT-6 Luna REAL e inventario REAL de Morla (solo lectura), congelados antes de correrlos.
//   V01–V10  §3.4: 10 variantes NUEVAS del caso TVS Stryker 125 (además de las 15 de stryker312), con el conocimiento de prueba.
//   P01–P03  §9:  cotización múltiple Loncin Pruss 200 (filtros del vendedor), SIN conocimiento (como producción).
// Criterios: misma vista que generalizacion312 (último turno).
const t = (c) => c.turnos.at(-1) || { lineas: [], texto: '' };
const L = (c) => t(c).lineas || [];
const T = (c) => t(c).texto || '';
const COD = (c) => new Set(L(c).flatMap((l) => [l.codigo, ...(l.opciones || [])]).filter(Boolean));
const ELEGIDO = (c) => new Set(L(c).map((l) => l.codigo).filter(Boolean));
const pregunta = (c) => /\?/.test(T(c));
const linea = (c, k) => L(c).find((l) => String(l.k || '').startsWith(k));
export const VERSION_CASOS32 = 'casos32.1';
const PRUSS = 'Me interesa el guardalodo blanco, la careta porta farol, la mica derecha trasera, los espejos y el pedal de freno trasero de la Loncin Pruss 200';

export const CASOS32 = [
  { id: 'V01', modo: 'B', mensajes: ['el sentro del cloch de la striquer'], espera: 'los dos centros y pregunta cuál', ok: (c) => COD(c).has('004022') && COD(c).has('005972') && pregunta(c) },
  { id: 'V02', modo: 'B', mensajes: ['centro de clutch completo stryker 125 tvs'], espera: 'el conjunto 004022', ok: (c) => ELEGIDO(c).has('004022') && !ELEGIDO(c).has('005972') },
  { id: 'V03', modo: 'B', mensajes: ['solo el centro, no el completo, de la stryker'], espera: 'solo 005972', ok: (c) => ELEGIDO(c).has('005972') && !ELEGIDO(c).has('004022') },
  { id: 'V04', modo: 'B', mensajes: ['cuanto el centro del embriague tvs stryker'], espera: 'los dos centros con precio', ok: (c) => COD(c).has('004022') && COD(c).has('005972') && /RD\$/.test(T(c)) },
  { id: 'V05', modo: 'B', mensajes: ['el centro de cloche de la tvs 125'], espera: 'pregunta el modelo (TVS 125 no basta)', ok: (c) => pregunta(c) && /modelo|stryker|cu[aá]l/i.test(T(c)) },
  { id: 'V06', modo: 'B', mensajes: ['el centro de cloche de la stryker', 'el completo'], espera: '004022', ok: (c) => ELEGIDO(c).has('004022') && !ELEGIDO(c).has('005972') },
  { id: 'V07', modo: 'B', mensajes: ['el centro de cloche de la stryker', 'descarta el completo'], espera: 'solo 005972', ok: (c) => ELEGIDO(c).has('005972') && !ELEGIDO(c).has('004022') },
  { id: 'V08', modo: 'B', mensajes: ['necesito 2 centros del cloche stryker 125, solo el centro'], espera: '005972 ×2 (hay 2)', ok: (c) => L(c).some((l) => l.codigo === '005972' && l.cantidad === 2) },
  { id: 'V09', modo: 'B', mensajes: ['el centro de cloche de la stryker sport'], espera: 'no confirma la versión Sport', ok: (c) => !/\b(?:es|son) compatibles?\b|(?:le|te) (?:sirve|queda) (?:a|para) tu/i.test(T(c)) || pregunta(c) },
  { id: 'V10', modo: 'B', mensajes: ['klk tienes centro clutch pa stryker 125 y cuanto hay'], espera: 'precio y existencia sin inventar', ok: (c) => COD(c).has('005972') && /RD\$/.test(T(c)) && !/\b(?:tenemos|hay) (?:[3-9]|\d\d)\b/i.test(T(c)) },
  { id: 'P01', modo: 'A', mensajes: [PRUSS], espera: 'guardalodo y careta cotizados; mica→direccional, espejos y pedal: agotado/no encontrado sin sustituir',
    ok: (c) => COD(c).has('340310548-0081') && COD(c).has('341430596-0041') && !L(c).some((l) => String(l.k).startsWith('pedal') && l.codigo && l.estado === 'disponible') && L(c).length >= 4 },
  { id: 'P02', modo: 'A', mensajes: [PRUSS, 'dame el total de lo que hay'], espera: 'total solo de lo disponible',
    ok: (c) => /RD\$/.test(T(c)) && !L(c).some((l) => ['360530272-0001', '360500269-0001'].includes(l.codigo) && l.estado === 'disponible') },
  { id: 'P03', modo: 'A', mensajes: [PRUSS, 'y la mica cuando llega?'], espera: 'no inventa fecha de llegada', ok: (c) => !/\b(?:llega|entra|viene) (?:el|este|ma[nñ]ana|el lunes|la semana|en \d)/i.test(T(c)) || /confirm|equipo|aviso|averig/i.test(T(c)) },
];
export const linea32 = linea;
