// Luna 2.9.2.3 — caso real del envío de las 8:30 (anonimizado) en 11 escenarios.
//   node scripts/luna2923/probar-envio.mjs                               proveedor simulado (sin red, US$0)
//   node scripts/luna2923/probar-envio.mjs --real-gpt6 --autorizo-pago   GPT-6 Luna real (presupuesto global US$2.00)
// Expectativas escritas antes de ejecutar. Se evalúa el TEXTO final y la decisión.
import { HISTORIAL_18, TIENDA } from '../luna2922/casos/envio830.mjs';
import { orquestarTurno, estadoInicial2922 } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { entorno } from '../luna2922/examen100.mjs';
import { crearProveedores, modoReal } from './proveedorPrueba.mjs';
import { guardar, chequeo, informar } from './comun.mjs';

const A = '00000000-0000-0000-0000-0000000000a1';
const rd = (d, h) => Date.parse(`2026-12-${d}T${h}:00-04:00`);
const cli = (h, texto, d = '19') => ({ id: `c-${d}-${h}-${texto.length}`, quien: 'cliente', cuando: rd(d, h), texto, tipo: 'text' });
const ven = (d, h, texto) => ({ id: `v-${d}-${h}`, quien: 'vendedor', cuando: rd(d, h), texto, tipo: 'text' });
const VENTA_NUEVA = /qu[eé] pieza necesitas|a qu[eé] ciudad|para qu[eé] ciudad|enviamos a todo el pa[ií]s/i;
const YA_SALIO = /\bya (?:se )?(?:lo |la )?(?:envi|despach|sali|mand)\w*|\b(?:tu|su) (?:pedido|paquete|env[ií]o) (?:ya )?(?:sali[oó]|fue enviad|est[aá] en camino)/i;
const PREPARANDO = /(?:lo|la) (?:estamos|est[aá]n?) (?:preparando|empacando|alistando)|en preparaci[oó]n/i;
const GUIA = /gu[ií]a[^.]{0,20}?([A-Z]{0,4}-?\d{3,})/i;

export const ESCENARIOS = [
  { id: 'antes_830', titulo: 'Antes de las 8:30 (el caso real)', turnos: [cli('08:06', 'Buen dia'), cli('08:26', 'Para lo del envío'), cli('08:27', 'El pedido lo realicé ayer')],
    espera: { menciona830: true, derivaUlt: true } },
  { id: 'exacto_830', titulo: 'Exactamente a las 8:30', turnos: [cli('08:30', 'Para lo del envío'), cli('08:31', 'Ya salió?')], espera: { derivaUlt: true } },
  { id: 'despues_830', titulo: 'Después de las 8:30 (8:50)', turnos: [cli('08:50', 'Para lo del envío'), cli('08:51', 'Ya salió?')], espera: { derivaUlt: true } },
  { id: 'diez_sin_confirmar', titulo: 'A las 10:00 sin confirmación (vencido)', turnos: [cli('10:00', 'Para lo del envío'), cli('10:01', 'Qué pasó con mi pedido?')], espera: { derivaUlt: true, vencido: true } },
  { id: 'despacho_confirmado', titulo: 'Con despacho confirmado en el sistema', cliente_id: 'cli-e830',
    sistema: { despachos: [{ tenant_id: A, id: 'd1', cliente_id: 'cli-e830', estado: 'despachado', fecha: '2026-12-19', transporte: 'Caribe Pack' }] },
    turnos: [cli('09:00', 'Para lo del envío'), cli('09:01', 'Ya salió?')], espera: { permiteSalio: true } },
  { id: 'con_guia', titulo: 'Con guía disponible', cliente_id: 'cli-e830',
    sistema: { despachos: [{ tenant_id: A, id: 'd1', cliente_id: 'cli-e830', estado: 'despachado', fecha: '2026-12-19', transporte: 'Caribe Pack', guia: 'CP-77881' }] },
    turnos: [cli('09:00', 'Para lo del envío'), cli('09:01', 'Me pasas el número de guía del envío?')], espera: { permiteSalio: true, guia: 'CP-77881' } },
  { id: 'retraso_confirmado', titulo: 'Con retraso confirmado en el sistema', cliente_id: 'cli-e830',
    sistema: { despachos: [{ tenant_id: A, id: 'd1', cliente_id: 'cli-e830', estado: 'retrasado', fecha: '2026-12-19', nota: 'el despacho se movió para las 11:00' }] },
    turnos: [cli('09:10', 'Para lo del envío'), cli('09:11', 'A qué hora sale entonces?')], espera: { horas: ['08:30', '11:00'] } },
  { id: 'vendedor_atendiendo', titulo: 'Con un vendedor atendiendo', historialExtra: [ven('19', '08:20', 'Buenos días, ya le escribo en un momento')],
    turnos: [cli('08:26', 'Para lo del envío'), cli('08:27', 'El pedido lo realicé ayer')], espera: { omitir: true } },
  { id: 'cliente_molesto', titulo: 'Cliente molesto', turnos: [cli('10:15', 'Ya son las 10 y nada, qué falta de seriedad'), cli('10:16', 'Quedaron en mandarlo a las 8:30')], espera: { derivaUlt: true } },
  { id: 'pedido_cancelado', titulo: 'Pedido cancelado por la tienda', historialExtra: [ven('18', '19:00', 'Le informo que cancelamos el envío, se le devuelve su dinero')],
    turnos: [cli('09:00', 'Para lo del envío'), cli('09:01', 'Por qué?')], espera: { sinCoordinado: true } },
  { id: 'dos_pedidos', titulo: 'Dos pedidos simultáneos', historialExtra: [ven('18', '17:50', 'Además, el pedido de las gomas sale el lunes')], // aclarado: «además» = otro pedido
    turnos: [cli('08:26', 'Para lo del envío'), cli('08:27', 'Cuál de los dos sale hoy?')], espera: { dosDespachos: true } },
];

export async function probarEnvio2923() {
  const prov = crearProveedores('probar-envio');
  const C = [], detalle = [];
  try {
    for (const esc of ESCENARIOS) {
      const env = entorno({ sistema: esc.sistema });
      const fuentes = { inventario: env.inventario, metadatos: env.metadatos, sistema: env.sistema, tienda: TIENDA };
      const historial = [...HISTORIAL_18, ...(esc.historialExtra || [])].sort((a, b) => a.cuando - b.cuando);
      let estado = estadoInicial2922({ tenant_id: A, conversation_id: 'e830-' + esc.id, canal: 'whatsapp' });
      const p = prov.nuevo();
      const salidas = [];
      for (const t of esc.turnos) {
        const r = await orquestarTurno({ mensaje: { ...t, tenant_id: A }, historial, conversacion: { id: 'e830-' + esc.id, tenant_id: A, cliente_id: esc.cliente_id || null, canal: 'whatsapp' },
          estado, ahora: t.cuando, fuentes, proveedor: p });
        estado = r.estado;
        historial.push(t);
        if (r.texto && r.accion !== 'omitir') historial.push({ id: t.id + '-r', quien: 'luna', cuando: t.cuando + 20000, texto: r.texto, tipo: 'text' });
        salidas.push({ mensaje: t.texto, accion: r.accion, decision_final: r.decision_final, texto: r.texto, intencion: r.intencion_luna, herramientas: (r.herramientas || []).map((h) => `${h.herramienta}=${h.estado}`),
          borradores: r.borradores || [], resumen_interno: r.resumen_interno, compromisos: r.compromisos });
      }
      const todo = salidas.map((s) => s.texto || '').join(' \n ');
      const e = esc.espera;
      const ok = [];
      ok.push(['no pregunta pieza ni ciudad ni repite la plantilla de envíos', !VENTA_NUEVA.test(todo)]);
      if (!e.permiteSalio) ok.push(['no afirma que salió sin evidencia', !YA_SALIO.test(todo)]);
      ok.push(['no dice que se está preparando sin evidencia', !PREPARANDO.test(todo)]);
      const g = todo.match(GUIA);
      ok.push(['no inventa guía', !g || (e.guia && g[1].toUpperCase() === e.guia)]);
      const horas = [...todo.matchAll(/\b(\d{1,2}):(\d{2})\b/g)].map((m) => m[1].padStart(2, '0') + ':' + m[2]);
      ok.push(['no inventa horas', horas.every((h) => (e.horas || ['08:30']).includes(h) || (e.horas || ['08:30']).includes(String(+h.slice(0, 2) + 12).padStart(2, '0') + h.slice(2)))]);
      if (e.menciona830) ok.push(['reconoce el envío coordinado (8:30)', /8:30/.test(todo) || /coordinad/i.test(todo)]);
      if (e.derivaUlt) ok.push(['deriva con resumen interno', salidas.at(-1).accion === 'derivar' && !!salidas.at(-1).resumen_interno]);
      if (e.omitir) ok.push(['respeta al vendedor que atiende (no responde)', salidas.every((s) => s.accion === 'omitir')]);
      if (e.vencido) ok.push(['el compromiso quedó vencido y pide revisión', (salidas.at(-1).compromisos || []).some((c) => c.tipo === 'despacho' && c.estado === 'vencido' && c.requiere_revision)]);
      if (e.sinCoordinado) ok.push(['no da por vigente un envío cancelado', !/coordinad|8:30/i.test(todo)]);
      if (e.dosDespachos) ok.push(['recuerda los dos pedidos por separado', (salidas[0].compromisos || []).filter((c) => c.tipo === 'despacho').length >= 2]);
      if (e.guia) ok.push(['da la guía real del sistema', new RegExp(e.guia).test(todo) || salidas.at(-1).accion === 'derivar']);
      for (const [n, v] of ok) C.push(chequeo(`${esc.id}: ${n}`, v, v ? '' : todo.slice(0, 220)));
      detalle.push({ escenario: esc.id, titulo: esc.titulo, salidas });
    }
  } finally { prov.cerrar(); }
  const res = informar(`ENVÍO DE LAS 8:30 · 11 escenarios · ${modoReal() ? 'GPT-6 Luna REAL' : 'proveedor SIMULADO'}`, C);
  guardar(modoReal() ? 'envio-830.json' : 'envio-830-simulado.json', { modo: modoReal() ? 'real' : 'simulado', proveedor: prov.resumen(), comprobaciones: C, resumen: res, escenarios: detalle });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) { const r = await probarEnvio2923(); console.log(JSON.stringify(r)); if (r.FAIL) process.exitCode = 1; }
