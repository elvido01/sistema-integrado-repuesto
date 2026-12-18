// Etapa 2.8.3-B.2 — reproducción del último hallazgo de Codex: una NOTA
// administrativa (luna27_accion 'consentimiento') habilitaba un seguimiento.
// PostgreSQL 17 aislado + proveedor FALSO (nada real).
//   node scripts/luna283b23/reproducir-codex.mjs antes     (hasta la B.1, sin la B.2)
//   node scripts/luna283b23/reproducir-codex.mjs despues   (con la B.2)
// Evidencia: docs/evidencias/luna283b23/autorizacion-manual-<etapa>.json
//
// Escenario exacto: modo aprobación manual, cliente ficticio, cotización válida,
// SIN consentimiento, SIN botón, SIN respuesta posterior; nota manual →
// evaluar → aprobar → lote (reservar, preparar, último control, transmitir).
// Variantes: nota extensa, «el cliente autorizó», como la interfaz, RPC directa,
// consentimiento antiguo, general, de otro producto, de otro canal y sin evidencia.
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, ADMIN_A, T, H, iso } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

process.env.LUNA283_COMPAT = '0';
process.env.LUNA283B2_COMPAT = '0';
const etapa = process.argv[2] === 'antes' ? 'antes' : 'despues';
const b = await iniciarBanco({ sin283b23: etapa === 'antes' });
const fila = async (s, a) => (await b.q(s, a)).rows[0];
const como = (u, sql, args) => b.comoUsuario(u, sql, args);
const lote = (prov) => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200,
  enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) });
const accion = (o, acc, datos) => como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o, acc, JSON.stringify(datos)]);
const intentar = async (fn) => { try { await fn(); return 'aceptado'; } catch (e) { return 'rechazado: ' + String(e.message).slice(0, 100); } };
const directo = (o, extra) => b.q(`insert into luna_privada.consentimientos_27 (empresa, telefono, alcance, oportunidad, pieza, fuente, fuente_tipo,
  registrado, vigente_hasta, canal, proposito) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'seguimiento_cotizacion')`,
  [A, o.telefono, extra.alcance ?? 'cotizacion', extra.alcance === 'cotizacion' || !extra.alcance ? o.id : null, extra.pieza ?? null,
   extra.fuente ?? 'Registro directo (prueba)', extra.tipo ?? 'manual', iso(extra.registrado ?? T), extra.vence === null ? null : iso(extra.vence ?? T + 30 * 24 * H),
   extra.canal ?? 'whatsapp']);
const VARIANTES = [
  ['exacto_codex', (o) => accion(o.id, 'consentimiento', { fuente: 'Nota manual de prueba' })],
  ['nota_extensa', (o) => accion(o.id, 'consentimiento', { fuente: 'El cliente llamó a la tienda y dijo de viva voz que sí quiere que le escribamos por WhatsApp para darle seguimiento a la cotización del kit de arrastre; lo anotó el encargado. '.repeat(2) })],
  ['el_cliente_autorizo', (o) => accion(o.id, 'consentimiento', { fuente: 'el cliente autorizó' })],
  ['como_la_interfaz', (o) => accion(o.id, 'consentimiento', { fuente: 'Me dijo que sí', alcance: 'cotizacion', vigencia_dias: 30, canal: 'whatsapp', proposito: 'seguimiento_cotizacion' })],
  ['rpc_general', (o) => accion(o.id, 'consentimiento', { fuente: 'Permiso general por RPC', alcance: 'general' })],
  ['consentimiento_antiguo', (o) => directo(o, { alcance: 'general', registrado: T - 200 * 24 * H, vence: null, fuente: 'Registro viejo' })],
  ['consentimiento_general', (o) => directo(o, { alcance: 'general', vence: null })],
  ['otro_producto', (o) => directo(o, { alcance: 'pieza', pieza: 'Catalina 41T' })],
  ['otro_canal', (o) => directo(o, { canal: 'llamada' })],
  ['sin_evidencia_verificable', (o) => directo(o, { tipo: 'conversacion', fuente: 'Capturado del chat sin evidencia' })],
];
const salida = { etapa, instalado: { b1: b.con283b1, b23: b.con283b23 }, escenarios: [] };
try {
  for (const [nombre, registrar] of VARIANTES) {
    await b.reset(); await b.usarPrecioDeProduccion(); await b.permitirEnvio('aprobacion');
    const c = await b.caso({ consentimiento: false });
    await b.evaluar();
    let o = await b.opp(c.ficha);
    const pasos = { registro: await intentar(() => registrar(o)) };
    await b.evaluar(); o = await b.opp(c.ficha);
    pasos.estado_tras_evaluar = `${o.estado}/${o.motivo}`;
    pasos.aprobar = await intentar(() => accion(o.id, 'aprobar', { entrada: o.entrada?.huella }));
    const prov = proveedorFalso(); await lote(prov);
    const reservas = (await fila('select count(*)::int n from luna_privada.intentos_27 where oportunidad = $1', [o.id])).n;
    const botones = b.con283b1 ? (await fila(`select count(*)::int n from luna_privada.b1_consentimientos where opcion = 'si' and estado in ('vigente', 'reservado', 'consumido')`)).n : 0;
    const ok = prov.envios === 0 && reservas === 0 && botones === 0;
    salida.escenarios.push({ variante: nombre, pasos, reservas_de_transmision: reservas, consentimientos_estructurados_validos: botones,
      llamadas_proveedor_falso: prov.envios, correcto: ok });
    console.log(`${ok ? '✔' : '✘'} ${nombre}: registro=${pasos.registro.slice(0, 40)} · ${pasos.estado_tras_evaluar} · aprobar=${pasos.aprobar.slice(0, 30)} · reservas=${reservas} · envíos=${prov.envios}`);
  }
} finally { await b.cerrar(); }
const correctos = salida.escenarios.filter((x) => x.correcto).length;
mkdirSync('docs/evidencias/luna283b23', { recursive: true });
writeFileSync(`docs/evidencias/luna283b23/autorizacion-manual-${etapa}.json`, JSON.stringify({ ...salida, generado: new Date().toISOString(),
  total: salida.escenarios.length, correctos, envios_reales: 0, motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso' }, null, 1) + '\n');
console.log(`\n${etapa}: ${correctos}/${salida.escenarios.length} variantes sin reserva ni envío`);
process.exit(etapa === 'antes' ? 0 : (correctos === salida.escenarios.length ? 0 : 1));
