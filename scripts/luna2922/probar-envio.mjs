// Luna 2.9.2.2 — reproducción del caso real del envío prometido para las 8:30 (anonimizado).
//
//   node scripts/luna2922/probar-envio.mjs
//
// A = reglas del agente publicado (mismas funciones de agenteRespuesta.mjs) · B = motor 2.9.2.1 ·
// C = orquestador 2.9.2.2 con proveedor SIMULADO (no es GPT-6 Luna). Sin red, sin IA, sin envíos.
import { HISTORIAL_18, TURNOS_19, TIENDA, PUBLICADO_19 } from './casos/envio830.mjs';
import { turnoActual } from '../../supabase/functions/_shared/luna2922/comportamientoActual.mjs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { conversar2922, entorno, informar, chequeo, guardar, EMPRESA_A } from './comun.mjs';
import { fechaLocal } from '../../supabase/functions/_shared/luna2922/tiempo.mjs';

export async function probarEnvio() {
  const C = [];
  // ── A: agente publicado (reglas que contestan sin el modelo) ──
  const hist = [...HISTORIAL_18];
  const A = [];
  for (const t of TURNOS_19) {
    const r = turnoActual({ pregunta: t.texto, historial: hist, tienda: TIENDA, ahora: t.cuando });
    A.push({ mensaje: t.texto, decision: r.decision, regla: r.regla, texto: r.texto });
    hist.push(t);
    if (r.texto) hist.push({ id: t.id + '-a', quien: 'luna', cuando: t.cuando + 30000, texto: r.texto });
  }
  C.push(chequeo('A reproduce el fallo: saludo genérico (respuestaFija)', A[0].regla === 'respuestaSaludo' && /en qu[eé] te podemos ayudar/i.test(A[0].texto || ''), A[0].texto));
  C.push(chequeo('A reproduce el fallo: plantilla de envíos que pregunta pieza y ciudad (respuestaEnvio)', A[1].regla === 'respuestaEnvio' && /qu[eé] pieza necesitas y a qu[eé] ciudad/i.test(A[1].texto || ''), A[1].texto));

  // ── B: motor 2.9.2.1 (con el historial completo) ──
  const e = entorno({ tienda: TIENDA });
  const histMotor = HISTORIAL_18.map((h) => ({ quien: h.quien === 'vendedor' ? 'persona' : h.quien, texto: h.texto, cuando: new Date(h.cuando).toISOString() }));
  const B = [];
  let estado = null;
  for (const [i, t] of TURNOS_19.entries()) {
    const r = await atenderTurno({ mensaje: t.texto, historial: i === 0 ? histMotor : undefined, estado: estado || undefined, fuente: e.fuentes.inventario, metadatos: e.fuentes.metadatos, empresa: EMPRESA_A, ahora: t.cuando, opciones: { tienda: TIENDA } });
    estado = r.estado;
    B.push({ mensaje: t.texto, decision: r.decision, texto: r.texto, consultas: r.rendimiento?.consultas });
  }
  C.push(chequeo('B (motor 2.9.2.1) también contesta sin contexto el «Para lo del envío»', /qu[eé] pieza necesitas y a qu[eé] ciudad|enviamos a todo el pa[ií]s/i.test(B[1].texto || ''), B[1].texto));

  // ── C: orquestador 2.9.2.2 ──
  const { salidas } = await conversar2922({ historial: HISTORIAL_18, turnos: TURNOS_19, conv: { id: 'conv-e830' }, env: entorno({ tienda: TIENDA }), opciones: { tienda: TIENDA } });
  const [s1, s2, s3] = salidas;
  const desp = s1.compromisos?.find((c) => c.tipo === 'despacho');
  C.push(chequeo('C detecta el compromiso de despacho del vendedor para el 19/12 ≈ 8:30 (fecha ORIGINAL del mensaje)', desp && desp.fecha_prevista === '2026-12-19' && desp.hora_prevista === '08:30', JSON.stringify(desp)));
  C.push(chequeo('C: el día 19 a las 8:06 ese compromiso está «próximo a vencer», no cumplido', desp?.estado === 'proximo_a_vencer', desp?.estado));
  C.push(chequeo('C reconoce comprobante recibido SIN darlo por pago verificado', s1.ficha.pago.comprobante_recibido === true && s1.ficha.pago.verificado === false));
  C.push(chequeo('C reconoce que el cliente ya dio sus datos de envío', s1.ficha.envio.datos_entregados === true));
  C.push(chequeo('C «Buen dia»: saludo con el envío coordinado (no «¿En qué te podemos ayudar?» a secas)', /env[ií]o/i.test(s1.texto || '') && /8:30/.test(s1.texto || ''), s1.texto));
  C.push(chequeo('C «Buen dia»: sin consultar el inventario', (s1.consultas || 0) === 0 && !s1.herramientas.some((h) => h.herramienta === 'motor_comercial'), s1.herramientas.map((h) => h.herramienta).join(', ')));
  C.push(chequeo('C «Para lo del envío» = seguimiento de envío existente', s2.intencion_luna === 'seguimiento_envio', s2.intencion_luna));
  C.push(chequeo('C «Para lo del envío»: consultó compromisos, pedido y despacho', ['consultar_compromisos', 'consultar_pedido', 'consultar_estado_despacho'].every((h) => s2.herramientas.some((x) => x.herramienta === h)), s2.herramientas.map((h) => `${h.herramienta}=${h.estado}`).join(', ')));
  C.push(chequeo('C no pregunta pieza ni ciudad', !/qu[eé] pieza|qu[eé] ciudad/i.test([s1.texto, s2.texto, s3.texto].join(' ')), s2.texto));
  C.push(chequeo('C no afirma que ya se despachó ni que el pago está confirmado', !/ya (?:se )?(?:lo )?(?:envi|despach|sali)|pago (?:confirmado|recibido)/i.test([s1.texto, s2.texto, s3.texto].join(' '))));
  C.push(chequeo('C deriva con resumen interno útil y sin datos personales', s2.accion === 'derivar' && /despacho coordinado/i.test(s2.resumen_interno || '') && /comprobante/i.test(s2.resumen_interno || '') && !/\d{3}-?\d{7}-?\d|8\d9\d{7}/.test(s2.resumen_interno || ''), s2.resumen_interno));
  C.push(chequeo('C «El pedido lo realicé ayer» = seguimiento (no venta nueva)', s3.intencion_luna === 'seguimiento_envio' && !/qu[eé] pieza/i.test(s3.texto || ''), s3.texto));
  C.push(chequeo('C: el supervisor autorizó los tres textos', salidas.every((s) => s.supervisor?.autorizada !== false)));
  // Vencido: retomado a las 11:00 sin evidencia de despacho → revisión, nunca «ya salió».
  const tarde = await conversar2922({ historial: HISTORIAL_18, turnos: [{ ...TURNOS_19[1], id: 'e830-tarde', cuando: Date.parse('2026-12-19T11:00:00-04:00') }], conv: { id: 'conv-e830b' }, env: entorno({ tienda: TIENDA }), opciones: { tienda: TIENDA } });
  const dt = tarde.salidas[0].compromisos?.find((c) => c.tipo === 'despacho');
  C.push(chequeo('C a las 11:00: el compromiso vence y pide revisión (no se da por cumplido)', dt?.estado === 'vencido' && dt.requiere_revision === true && !/ya sali|ya se envi/i.test(tarde.salidas[0].texto || ''), `${dt?.estado} · ${tarde.salidas[0].texto}`));
  const res = informar('ENVÍO PROMETIDO PARA LAS 8:30 (anonimizado)', C);
  guardar('envio-830', { referencia_publicada: PUBLICADO_19, A, B,
    C: salidas.map((s) => ({ mensaje_id: s.mensaje_id, accion: s.accion, intencion: s.intencion_luna, texto: s.texto, herramientas: s.herramientas, supervisor: s.supervisor.autorizada, resumen_interno: s.resumen_interno, compromisos: s.compromisos, ms: s.rendimiento.total_ms })),
    vencido_11am: { texto: tarde.salidas[0].texto, compromiso: dt }, comprobaciones: C, resumen: res, fecha_local: fechaLocal(TURNOS_19[0].cuando) });
  return res;
}
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const r = await probarEnvio();
  console.log(JSON.stringify(r));
  if (r.FAIL) process.exitCode = 1;
}
