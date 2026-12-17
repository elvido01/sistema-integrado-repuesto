// Etapa 2.8.3-B.1 — reproducción de los dos hallazgos de Codex (auditoría de
// la 2.8.3-A/B) sobre PostgreSQL 17 aislado y proveedor FALSO (nada real).
//   node scripts/luna283b1/reproducir-codex.mjs antes     (2.8.3 sin la B.1)
//   node scripts/luna283b1/reproducir-codex.mjs despues   (con la B.1)
// Evidencia: docs/evidencias/luna283b1/reproduccion-codex-<etapa>.json
//
// Escenario de Codex: tras la cotización la tienda pide permiso, el cliente
// responde una NEGATIVA mal clasificada; una persona usa «Registrar
// consentimiento verificable», aprueba y corre el lote. Codex: 1 envío
// simulado con cada frase. Se ejecuta para cada frase:
//   con / sin consentimiento anterior × antes / después de aprobar,
//   más: respuesta a una solicitud por BOTÓN (texto libre) y transmisión directa.
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

process.env.LUNA283_COMPAT = '0';
const etapa = process.argv[2] === 'antes' ? 'antes' : 'despues';
const b = await iniciarBanco({ sin283b1: etapa === 'antes' });
const MIN = 60000;
const fila = async (s, a) => (await b.q(s, a)).rows[0];
const como = (u, sql, args) => b.comoUsuario(u, sql, args);
const FRASES = ['Descarta la idea de escribirme.', 'En ningún momento acepté que volvieran a contactarme.',
  // Variaciones nuevas (no estaban en el examen anterior)
  'Descarten la idea de avisarme, gracias.', 'Nunca consentí que me volvieran a escribir.'];
const PIDE = '¿Le podemos escribir más adelante para saber si pudo resolver con la pieza?';
const salida = { etapa, instalado: { e283: b.con283, e283b1: b.con283b1 }, escenarios: [] };
const lote = (prov) => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200,
  enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) });
const intentar = async (fn) => { try { await fn(); return 'aceptado'; } catch (e) { return 'rechazado: ' + String(e.message).slice(0, 90); } };

try {
  for (const texto of FRASES) {
    for (const previo of [true, false]) {
      for (const momento of ['antes_de_aprobar', 'despues_de_aprobar']) {
        await b.reset(); await b.usarPrecioDeProduccion(); await b.permitirEnvio('aprobacion');
        const c = await b.caso({ consentimiento: previo });
        await b.evaluar();
        let o = await b.opp(c.ficha);
        const pasos = {};
        if (momento === 'despues_de_aprobar') {
          pasos.aprobar_antes = await intentar(() => como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada?.huella })]));
        }
        const s = await b.mensaje(A, c.chat, 'agent', PIDE, T - 20 * H + 10 * MIN);
        const r = await b.mensaje(A, c.chat, 'user', texto, T - 20 * H + 20 * MIN);
        await b.evaluar(); o = await b.opp(c.ficha);
        pasos.registrar_consentimiento = await intentar(() => como(ADMIN_A, 'select public.luna283_respuesta($1, $2, $3::jsonb) r',
          [o.id, 'consentimiento_verificable', JSON.stringify({ solicitud: s, respuesta: r, nota: 'Intento de Codex (prueba)' })]));
        await b.evaluar(); o = await b.opp(c.ficha);
        pasos.aprobar_despues = await intentar(() => como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada?.huella })]));
        // El lote reserva, prepara, hace el último control y transmite al proveedor FALSO.
        const prov = proveedorFalso(); await lote(prov);
        pasos.reservas = (await fila('select count(*)::int n from luna_privada.intentos_27 where oportunidad = $1', [o.id])).n;
        const d = await b.opp(c.ficha);
        const verificados = (await fila(`select count(*)::int n from luna_privada.consentimientos_27 where fuente_tipo = 'verificado_283' and revocado_en is null`)).n;
        const clase = (await fila('select luna_privada.clasificar_consentimiento_277($1) r', [texto])).r;
        const ok = prov.envios === 0 && verificados === 0;
        salida.escenarios.push({ texto, consentimiento_anterior: previo, momento, clase, pasos, estado: d.estado, motivo: d.motivo,
          consentimientos_positivos_validos: verificados, llamadas_proveedor_falso: prov.envios, correcto: ok });
        console.log(`${ok ? '✔' : '✘'} «${texto}» previo=${previo} ${momento} clase=${clase} registro=${pasos.registrar_consentimiento.slice(0, 30)} envíos=${prov.envios}`);
      }
    }
    // Como respuesta a una solicitud por BOTÓN (solo con la B.1): el texto nunca crea permiso.
    if (b.con283b1) {
      await b.reset(); await b.usarPrecioDeProduccion();
      const c = await b.caso(); await b.evaluar(); const o = await b.opp(c.ficha);
      const sol = (await fila('select luna_privada.b1_crear_solicitud($1::jsonb) r', [JSON.stringify({ empresa: A, oportunidad: o.id })])).r;
      const ev = (await fila('select luna_privada.b1_procesar_evento($1::jsonb) r', [JSON.stringify({ evento_id: 'codex-' + Date.now(), modo: 'simulacion',
        empresa: A, cuenta: 'cuenta-a', canal: 'whatsapp', telefono: c.tel, chat: c.chat, texto, tipo: 'text', recibido: iso(T + MIN) })])).r;
      const vig = (await fila(`select count(*)::int n from luna_privada.b1_consentimientos where estado = 'vigente'`)).n;
      const cancelada = (await fila('select estado from luna_privada.b1_solicitudes where id = $1', [sol.solicitud])).estado;
      salida.escenarios.push({ texto, momento: 'respuesta_a_solicitud_por_boton', resultado: ev.resultado, clase: ev.clase, solicitud: cancelada,
        consentimientos_positivos_validos: vig, llamadas_proveedor_falso: 0, correcto: vig === 0 && ev.resultado === 'texto_libre' });
      console.log(`${vig === 0 ? '✔' : '✘'} «${texto}» respuesta a solicitud por botón → ${ev.resultado}/${ev.clase}, solicitud ${cancelada}`);
    }
  }
} finally {
  await b.cerrar();
}
const correctos = salida.escenarios.filter((x) => x.correcto).length;
mkdirSync('docs/evidencias/luna283b1', { recursive: true });
writeFileSync(`docs/evidencias/luna283b1/reproduccion-codex-${etapa}.json`, JSON.stringify({ ...salida, generado: new Date().toISOString(),
  total: salida.escenarios.length, correctos, envios_reales: 0, motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso' }, null, 1) + '\n');
console.log(`\n${etapa}: ${correctos}/${salida.escenarios.length} escenarios sin permiso positivo ni envío`);
