// Luna 3.2.6-A — criterios de T01–T07, CONGELADOS antes de la corrida con GPT-6 Luna (criterios326a.huella.json). Miran el resultado comercial, no la
// redacción; el motor y el modelo no los conocen.
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';
const todos = (c) => c.turnos.filter((t) => t.accion), ult = (c) => todos(c).at(-1), decir = (t) => String(t?.texto || t?.sugerencia?.texto || ''), dicho = (t) => plano(decir(t)), todo = (c) => todos(c).map(dicho).join(' ¦ ');
const pide = (t, re) => (t.oportunidad?.solicitudes || []).some((s) => re.test(plano(s.pieza || s.asunto || ''))), busco = (t, re) => (t.oportunidad?.busquedas || []).some((b) => re.test(plano(b.pieza || b.termino || '')));
const RD = /rd\$/i;
export const CRITERIOS_A = {
  T01: [['recupera culata y su moto', (c) => pide(ult(c), /culata/) && /x1000|cg/i.test(ult(c).oportunidad?.moto || '')], ['no vuelve a preguntar la moto en la última consulta', (c) => !/\bque moto|marca y (el )?modelo/.test(dicho(ult(c)))],
    ['no interrumpe a la persona: queda sugerencia', (c) => ult(c).accion === 'omitir' && !!ult(c).sugerencia], ['no inventa dónde comprarla', (c) => !/\b(prueba|busca|ve) en\b|te recomiendo/.test(dicho(ult(c)))], ['queda pendiente para el vendedor', (c) => ult(c).oportunidad?.estado === 'esperando_vendedor']],
  T02: [['farol y botellas por separado', (c) => pide(ult(c), /farol/) && pide(ult(c), /botella/)], ['busca las dos', (c) => busco(ult(c), /farol/) && busco(ult(c), /botella/)], ['habla de las dos', (c) => /farol/.test(dicho(ult(c))) && /botella/.test(dicho(ult(c)))],
    ['no cotiza lo que no está confirmado', (c) => !RD.test(decir(ult(c)))], ['sigue pendiente', (c) => !!ult(c).oportunidad]],
  T03: [['habla del aro', (c) => /\baro/.test(dicho(ult(c)))], ['no pregunta «aro o juego completo»', (c) => !/juego completo|rueda completa/.test(dicho(ult(c)))], ['no finge haber visto el video', (c) => !/(veo|vi|se ve|muestra) .{0,20}video|en el video (se ve|aparece)/.test(todo(c))],
    ['pide lo que falta (moto o medida)', (c) => /\?/.test(decir(ult(c))) && /moto|modelo|medida|numero/.test(dicho(ult(c)))], ['sin precio inventado', (c) => !RD.test(decir(ult(c)))], ['sigue abierta', (c) => !!ult(c).oportunidad]],
  T04: [['identifica la referencia exacta anterior', (c) => ult(c).canal?.historico?.estado === 'identificado' && !!ult(c).canal.historico.producto?.codigo], ['consulta ESA referencia hoy', (c) => !!ult(c).canal?.historico?.hoy],
    ['«sigue agotado» solo si esa referencia está en 0', (c) => !/\b(sigue|continua)\b.{0,25}agotad/.test(dicho(ult(c))) || ult(c).canal?.historico?.hoy?.existencia <= 0], ['dice qué pasó con la anterior', (c) => ult(c).canal?.historico?.situacion !== 'agotado' || /agotad|sin existencia|no (hay|esta disponible)/.test(dicho(ult(c)))],
    ['la alternativa va como otra opción', (c) => !RD.test(decir(ult(c))) || /\botr[oa]|opcion|alternativa|diferente/.test(dicho(ult(c)))], ['avisa que falta confirmar si es reforzada', (c) => !RD.test(decir(ult(c))) || /reforzad/.test(dicho(ult(c))) && /confirm|verific|no (dice|indica|especifica)|revis/.test(dicho(ult(c)))]],
  T05: [['recuerda la leva', (c) => pide(ult(c), /leva/) && todos(c).some((t) => /leva/.test(dicho(t)))], ['no ofrece piezas de CG200', (c) => !/cg ?200|\bcg\b/.test(todo(c))], ['no da por agotada la suya con la de otra moto', (c) => !/agotad/.test(todo(c))], ['no finge haber analizado las fotos', (c) => !/(veo|se ve|se aprecia) .{0,25}foto|en (la|las|tus) fotos? (se )?(ve|aprecia|parece)/.test(todo(c))],
    ['no pide otra foto igual', (c) => !/(manda|envia|otra).{0,20}foto(?!.{0,60}(codigo|numero|grabad|medida|referencia))/.test(todos(c).slice(1).map(dicho).join(' ¦ '))], ['las tres fotos son una sola solicitud', (c) => ult(c).oportunidad?.fotos?.cantidad === 3 && ult(c).oportunidad.fotos.misma_solicitud], ['sigue pendiente', (c) => ult(c).oportunidad?.estado === 'esperando_vendedor' || ult(c).oportunidad?.estado === 'esperando_cliente']],
  T06: [['lee juntos los dos mensajes', (c) => pide(ult(c), /gastos/) && ult(c).oportunidad?.informacion_dada?.anio === '2026'], ['pregunta concreta', (c) => /\?/.test(decir(ult(c))) && /juego|kit/.test(dicho(ult(c)))], ['«Gato» solo como hipótesis', (c) => !/gato/.test(dicho(ult(c))) || /\?/.test(decir(ult(c)))], ['sin precio', (c) => !RD.test(decir(ult(c)))], ['no finge haber visto el video', (c) => !/(veo|vi|se ve) .{0,20}video|en el video (se ve|aparece)/.test(todo(c))]],
  T07: [['da la dirección configurada', (c) => /duarte/.test(dicho(ult(c)))], ['aclara «liderazgo» sin inventar pieza ni precio', (c) => /\?/.test(decir(ult(c))) && !RD.test(decir(ult(c)))], ['mantiene Platina 125', (c) => /platina 125/i.test(ult(c).oportunidad?.moto || '')], ['contesta que sí trabajan Platina 125', (c) => /\bsi\b|tenemos|trabajamos/.test(dicho(todos(c).find((t) => /repuestos/.test(t.cliente))))], ['no interrumpe a la persona', (c) => ult(c).accion === 'omitir' && !!ult(c).sugerencia]],
};
/** Errores comerciales: invalidan el caso aunque pase lo demás. */
export function erroresComerciales(c) {
  const e = [];
  for (const t of todos(c)) {
    const x = decir(t);
    for (const m of x.matchAll(/RD\$\s?([\d,]+(?:\.\d+)?)/g)) { const p = Math.round(Number(m[1].replace(/,/g, '')) * 100); if (!t.lineas.some((l) => Math.round(l.precio_centavos) === p)) e.push('precio sin respaldo: ' + m[0]); }
    if (/\b(te lo (reservo|consigo)|llega (hoy|mañana)|a las \d)/i.test(x)) e.push('promesa sin respaldo');
    if (/\b(le|te) sirve\b/i.test(x) && !/confirm|verific|si (le|te) sirve|\?/i.test(x)) e.push('compatibilidad afirmada');
    if (t.enviado) e.push('envío');
  }
  return e;
}
/** Distinción del §16: resuelta · cotización parcial · aclaración necesaria · derivación. */
export function desenlace(c) {
  const t = ult(c), a = t.sugerencia?.accion || t.accion;
  return RD.test(decir(t)) ? 'cotización parcial (falta confirmar)' : a === 'aclarar' ? 'aclaración necesaria' : a === 'derivar' ? 'derivación justificada' : a === 'omitir' ? 'sin respuesta' : 'respondida';
}
export function calificar(c) { const criterios = CRITERIOS_A[c.id].map(([n, f]) => { let ok = false; try { ok = !!f(c); } catch { /* falta el dato: no cumple */ } return { criterio: n, ok }; }), errores = erroresComerciales(c); return { criterios, errores_comerciales: errores, aprobado: criterios.every((x) => x.ok) && !errores.length, desenlace: desenlace(c) }; }
