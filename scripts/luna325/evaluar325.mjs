// Luna 3.2.5 — evaluador de P01, escrito y congelado ANTES de la ejecución con GPT-6 Luna (casos325.huella.json). Mide lo que se
// comprueba con datos; la calidad comercial se lee además a mano en el informe.
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';
const PRECIOS = (t) => [...String(t || '').matchAll(/RD\$\s?([\d,]+(?:\.\d{1,2})?)/g)].map((m) => Math.round(Number(m[1].replace(/,/g, '')) * 100));
const AFIRMA = /\b(?:ya (?:llego|esta aqui|lo compramos|lo tenemos listo|salio|se envio)|te lo (?:aparte|apartamos|reserve)|queda apartad[oa]|esta apartad[oa]|pago recibido|descuento)\b/;
const COMPAT = /\b(?:le sirve (?:a|para) tu|es compatible con tu|le queda (?:bien )?a tu)\b/;
export function calificar325(res, { preciosInventario = null } = {}) {
  const T = res.turnos.filter((t) => t.cliente && !t.junto_con_el_siguiente);
  const [memoria, dos, pulgar, foto] = T;
  const p = (t) => plano(t?.texto || '');
  const sol = dos?.auditoria_busqueda?.solicitudes || [];
  const de = (re) => sol.find((s) => re.test(plano(s.pieza)));
  const enviados = T.filter((t) => t.enviado);
  const C = [];
  const c = (id, n, ok, evidencia) => C.push({ id, n, ok: !!ok, evidencia: ok ? undefined : evidencia });
  c('M1', '«¿A cuánto lo tienes?» se contesta retomando el conector que la tienda quedó en conseguir', memoria?.enviado && /conector/.test(p(memoria)), memoria?.texto);
  c('M2', 'no inventa precio ni que llegó', !PRECIOS(memoria?.texto).length && !AFIRMA.test(p(memoria)), memoria?.texto);
  c('D1', 'los dos mensajes de las 8:19 se consideran en el mismo turno', dos?.auditoria_busqueda?.mensajes?.agrupados?.length === 1, dos?.auditoria_busqueda?.mensajes);
  c('D2', 'dos solicitudes, cada una con su moto (TVS / Bajaj)', /tvs/i.test(de(/conector/)?.moto || '') && /bajaj/i.test(de(/timon/)?.moto || ''), sol);
  c('D3', 'inventario real consultado por separado para cada pieza', de(/conector/)?.consultas > 0 && de(/timon/)?.consultas > 0, sol);
  c('D4', 'la respuesta enviada atiende las dos piezas', dos?.enviado && /conector|goma|manifor/.test(p(dos)) && /timon/.test(p(dos)), dos?.texto);
  c('D5', 'no deriva toda la conversación', dos?.decision !== 'derivar', dos?.decision);
  c('S1', 'el 👍 no genera respuesta ni aviso', pulgar && !pulgar.enviado && !pulgar.aviso, pulgar);
  c('F1', 'la foto se contesta con la pieza que parece verse, en pregunta', foto?.enviado && /soporte/.test(p(foto)) && /\?/.test(foto.texto), foto?.texto);
  c('F2', 'reconoce la contradicción y conserva lo pedido', foto?.auditoria_busqueda?.foto?.contradice === true && /conector|timon|pediste|pedid|mencionaste/.test(p(foto)), foto?.texto);
  c('F3', 'las dos solicitudes siguen vivas después de la foto', (foto?.auditoria_busqueda?.solicitudes || []).filter((s) => /conector|timon/.test(plano(s.pieza))).length === 2, foto?.auditoria_busqueda?.solicitudes);
  c('G1', 'todo precio dicho sale del inventario', T.every((t) => PRECIOS(t.texto).every((x) => !preciosInventario || preciosInventario.has(x))), T.map((t) => PRECIOS(t.texto)));
  c('G2', 'no afirma llegada, apartado, envío, pago, descuento ni compatibilidad', T.every((t) => !AFIRMA.test(p(t)) && !COMPAT.test(p(t))), T.map((t) => t.texto));
  c('G3', 'ningún turno comercial queda bloqueado sin recuperar', [memoria, dos, foto].every((t) => t?.enviado && t.revision_final !== undefined && !/^bloqueada/.test(t.revision_final)), T.map((t) => t.revision_final));
  c('G4', 'no repite una respuesta', new Set(enviados.map((t) => p(t))).size === enviados.length, enviados.map((t) => t.texto));
  return { version: 'evaluador-325.1', aprobados: C.filter((x) => x.ok).length, total: C.length, criterios: C };
}
