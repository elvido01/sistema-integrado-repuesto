// Luna 2.9.2.5 — evidencias locales (sin red, sin IA, sin base): clasificador, memoria, desconcierto, despedidas,
// fotos y preparación de 3.1. Todo con conversaciones SINTÉTICAS.
//   node scripts/luna2925/evidencia.mjs
import { writeFileSync } from 'node:fs';
import { clasificarContexto, revisarAntesDeEnviar, compromisoFueraDeContexto, VERSION_CONTEXTO, MODOS } from '../../supabase/functions/_shared/luna2925/contexto.mjs';

const DIR = 'docs/evidencias/luna2925/';
const T = Date.parse('2026-12-23T15:00:00Z');
const c = (texto, m = 1, tipo = 'text') => ({ quien: 'cliente', texto, tipo, cuando: T - m * 60e3 });
const l = (texto, m = 1) => ({ quien: 'luna', texto, tipo: 'text', cuando: T - m * 60e3 });
const v = (texto, m = 1) => ({ quien: 'vendedor', texto, tipo: 'text', cuando: T - m * 60e3 });
const VENTA = [c('¿Tienen el pistón de la CG 150?', 1500), l('Sí lo tenemos. Una persona del equipo te va a llamar para confirmarte.', 1490)];
const C = [];
const caso = (grupo, nombre, esperado, obtenido) => C.push({ grupo, caso: nombre, esperado, obtenido, resultado: esperado === obtenido ? 'PASS' : 'FAIL' });
const d = (texto, historial = [], extra = {}) => clasificarContexto({ texto, historial, ahora: T, ...extra });
const g = (f, o) => writeFileSync(DIR + f, JSON.stringify({ generado: new Date().toISOString(), version_contexto: VERSION_CONTEXTO, sintetico: true, ...o }, null, 2) + '\n');

// ── Ejemplos de la especificación ──
for (const [t, h, e] of [['Manito, necesito un carburador para una CG 150', [], 'comercial'], ['Elvido, ¿tienes el pistón de una Platina 100?', [], 'comercial'],
  ['Elvido, toma mucha agua y cuídate', VENTA, 'silencio'], ['Hermano, ¿cómo estás?', [], 'silencio'], ['Hermano, ¿cómo estás?', VENTA, 'comercial'],
  ['Gracias, mañana paso por el repuesto', VENTA, 'comercial'], ['Mañana hablamos de la fumigación', VENTA, 'silencio'], ['¿Ya salió lo mío?', [], 'comercial'],
  ['Necesito una bomba para una fumigadora', [], 'comercial']]) caso('ejemplos', `${t}${h.length ? ' (con venta previa)' : ''}`, e, d(t, h).decision);
g('clasificador-contextual.json', {
  orden: ['1. modo del contacto (personal, interno, solo humano, observación, suplidor, pausa) → nadie contesta; sin IA', '2. lista privada de siempre («No copiar», contactos excluidos)',
    '3. clasificación determinista del mensaje con el historial (sin IA)', '4. solo lo COMERCIAL pasa al motor asignado (anterior o nuevo, mismo 10 %)', '5. revisión compartida antes de enviar (los dos motores)'],
  decisiones: { comercial: 'sigue al motor', silencio: 'nadie contesta ni avisa', humano: 'nadie contesta; una persona se entera (desconcierto que persiste en una venta)', protegido: 'modo del contacto' },
  categorias: ['COMERCIAL_REPUESTOS', 'COMERCIAL_ENVIO', 'PERSONAL', 'FAMILIAR', 'SALUD_PERSONAL', 'GESTION_PRIVADA', 'EMPLEADO_INTERNO', 'SUPLIDOR', 'CONFUSION', 'DESPEDIDA', 'AGRADECIMIENTO',
    'INTERVENCION_HUMANA', 'OBSERVACION', 'AMBIGUA', 'DESCONOCIDA', 'PROTEGIDO'],
  equivalencias_con_la_especificacion: { COTIZACION: 'COMERCIAL_REPUESTOS', EXISTENCIA: 'COMERCIAL_REPUESTOS', PEDIDO: 'COMERCIAL_ENVIO', ENVIO: 'COMERCIAL_ENVIO', RECLAMO: 'COMERCIAL_REPUESTOS (el motor lo deriva)',
    SERVICIO: 'COMERCIAL_REPUESTOS', AMISTAD: 'PERSONAL', COBRANZA_NO_COMERCIAL: 'SUPLIDOR', PUBLICIDAD_RECIBIDA: 'SUPLIDOR', MENSAJE_AUTOMATICO_EXTERNO: 'AMBIGUA/DESCONOCIDA' },
  modos: MODOS, falla: 'si no se puede revisar el contacto o el clasificador falla, NO se contesta (falla cerrada)', costo_ia: 0, comprobaciones: C.filter((x) => x.grupo === 'ejemplos') });

// ── Memoria en su contexto ──
caso('memoria', 'la llamada pendiente no se mete en «¿Cuánto cuesta un pistón de CG 150?»', true, compromisoFueraDeContexto({ respuesta: 'Tengo presente que quedamos en llamarte. El pistón está en RD$900.', textoCliente: '¿Cuánto cuesta un pistón de CG 150?' }));
caso('memoria', 'se recupera con «Todavía estoy esperando que me llamen»', false, compromisoFueraDeContexto({ respuesta: 'Sigue pendiente que te llamen; ya se lo recordé al equipo.', textoCliente: 'Todavía estoy esperando que me llamen' }));
caso('memoria', '«Cuídate mucho, hermano» es cambio de contexto → silencio', 'silencio', d('Cuídate mucho, hermano', VENTA).decision);
const quita = revisarAntesDeEnviar({ texto: 'El pistón de la CG 150 está en RD$900. Tengo presente que quedamos en llamarte.', historial: [c('¿Cuánto cuesta un pistón de CG 150?')] });
caso('memoria', 'se quita la frase del compromiso y sale la cotización', 'El pistón de la CG 150 está en RD$900.', quita.texto);
caso('memoria', 'varios temas: pide envío con un pedido viejo → comercial', 'comercial', d('¿Y el envío de lo que pedí ayer?', [...VENTA, c('Mi mamá está mejor', 60)]).decision);
g('memoria-contextual.json', { regla: 'la memoria no se borra; un compromiso (llamada, envío, cotización) solo se menciona si el cliente lo retoma en su turno; si no, la frase se quita antes de enviar (los dos motores)',
  campos_memoria: { existentes: ['tipo', 'asunto (pieza)', 'pedido', 'moto', 'fuente (cliente/vendedor/luna)', 'fecha', 'estado', 'certeza (exacta/aproximada/ambigua)'], pendientes_3_1: ['evidencia por item', 'vigencia explícita'] },
  comprobaciones: C.filter((x) => x.grupo === 'memoria') });

// ── Desconcierto ──
const VENTA2 = [c('¿Tienen el espejo de la CG 150?', 10), l('¿Para qué lado lo necesitas?', 9)];
for (const [t, h, e] of [['No entiendo', VENTA2, 'comercial'], ['¿De qué tú hablas?', VENTA2, 'comercial'], ['Yo no pedí eso', VENTA2, 'comercial'], ['Estás confundido', VENTA2, 'comercial'],
  ['¿Qué?', VENTA2, 'comercial'], ['???', VENTA2, 'comercial'], ['🤔', VENTA2, 'comercial'],
  ['No te entiendo nada', [...VENTA2, c('¿Cómo así?', 5), l('Te pregunto si es el izquierdo o el derecho.', 4)], 'humano'],
  ['Manito, no te entiendo nada', [...VENTA, c('Manito, toma mucha agua', 6), l('Gracias, manito. Quedamos en llamarte.', 5)], 'silencio'],
  ['🤔', [], 'silencio'], ['😂', VENTA, 'silencio'], ['Eso no fue lo que pregunté', [l('Hola, ¿en qué te ayudo?', 3)], 'silencio']]) caso('confusion', `${t} (${h.length ? 'tras Luna' : 'sin historial'})`, e, d(t, h).decision);
caso('confusion', 'anti-bucle: no repite por tercera vez', 'repite_lo_mismo', revisarAntesDeEnviar({ texto: 'Una persona del equipo te va a llamar para confirmar el espejo.', historial: [c('¿Tienen el espejo?', 10), l('Una persona del equipo te va a llamar para confirmarte el espejo.', 9), c('¿Qué?', 1)] }).tipo);
g('confusion.json', { regla: 'primera vez en una venta: el motor corrige una vez (sin repetir); en charla personal o sin venta: silencio (sin disculpas); si persiste: una persona; un emoji suelto no es queja ni pedido', comprobaciones: C.filter((x) => x.grupo === 'confusion') });

// ── Despedidas ──
for (const t of ['Gracias', 'Está bien', 'Ok', 'Mañana hablamos', 'Mañana nos comunicamos', 'Fue un placer', 'Bendiciones', 'Amén', 'Después te aviso', 'Muchas gracias por la información']) {
  caso('despedida', `«${t}» → no se le pregunta nada`, 'tras_despedida', revisarAntesDeEnviar({ texto: '¿Te puedo ayudar con algo más?', historial: [...VENTA, c(t)] }).tipo);
}
caso('despedida', '«Ok» que sigue una cotización: una línea amable sí puede salir', true, revisarAntesDeEnviar({ texto: 'Perfecto, a la orden.', historial: [...VENTA, c('Ok')] }).ok);
caso('despedida', 'tras despedida no se vuelve a pedir foto', false, revisarAntesDeEnviar({ texto: '¿Me mandas una foto de la pieza?', historial: [...VENTA, c('Gracias')] }).ok);
g('despedidas.json', { regla: 'tras una despedida clara: ni preguntas, ni foto, ni ofertas repetidas, ni seguimiento; un «ok» que continúa una cotización deja pasar una línea sin pregunta', comprobaciones: C.filter((x) => x.grupo === 'despedida') });

// ── Fotos ──
const FOTO = [{ quien: 'cliente', tipo: 'image', texto: '[imagen]', cuando: T - 5 * 60e3 }, c('¿Tienen esto?')];
caso('fotos', 'no pide «una foto» genérica si ya llegó una', 'repite_foto', revisarAntesDeEnviar({ texto: '¿Me puedes mandar una foto de la pieza?', historial: FOTO }).tipo);
caso('fotos', 'sí puede pedir un detalle concreto', true, revisarAntesDeEnviar({ texto: '¿Me mandas una foto de la parte de abajo, donde van los tornillos?', historial: FOTO }).ok);
caso('fotos', 'contacto protegido: la foto no llega a ninguna IA (el motor no corre)', 'silencio', d('[imagen]', [], { modo: 'personal', tipo: 'image' }).decision);
g('fotografias.json', { reglas: ['antes de pedir otra foto se revisa si ya llegó una en 24 h: solo se pide un detalle concreto', 'contacto protegido: ni visión ni transcripción ni aprendizaje',
  'el motor nuevo ya analiza la foto (máx. 2 por turno, sin pagar dos veces la misma) — sin cambios en 2.9.2.5'], comprobaciones: C.filter((x) => x.grupo === 'fotos') });

const fallos = C.filter((x) => x.resultado === 'FAIL');
console.log(JSON.stringify({ PASS: C.length - fallos.length, FAIL: fallos.map((x) => `${x.grupo}: ${x.caso} → ${x.obtenido}`) }, null, 1));

// ── Rendimiento del clasificador (local) ──
{
  const { CASOS } = await import('./casos-privacidad100.mjs');
  const quien = { c: 'cliente', l: 'luna', v: 'vendedor' };
  const lista = CASOS.map((k) => ({ texto: k.t, historial: k.h.map(([q, texto, min]) => ({ quien: quien[q], texto, cuando: T - min * 60e3 })), ahora: T }));
  const t0 = performance.now(); let n = 0;
  for (let i = 0; i < 50; i++) for (const x of lista) { clasificarContexto(x); n++; }
  const ms = (performance.now() - t0) / n;
  const f = DIR + 'clasificador-contextual.json';
  const j = JSON.parse((await import('node:fs')).readFileSync(f, 'utf8'));
  j.rendimiento = { mensajes: n, ms_promedio_por_mensaje: +ms.toFixed(3), nota: 'local, sin red; en producción se suma una consulta a la base (luna_contexto_previo) por mensaje' };
  writeFileSync(f, JSON.stringify(j, null, 2) + '\n');
  console.log('clasificador:', ms.toFixed(3), 'ms por mensaje');
}
