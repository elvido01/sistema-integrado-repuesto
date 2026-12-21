// Luna 2.9.2.3-D — evidencia anonimizada desde luna_lab. SOLO LEE la base; no llama a ningún modelo.
//   node scripts/luna2923d/exportar.mjs
// Cuenta el último examen COMPLETADO de cada tipo; los demás intentos se listan. Lo que no corrió dice NO EJECUTADO.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from '../luna2923c/nube.mjs';
import { empaquetar } from '../luna2923c/empaquetar.mjs';
import { proyectar, verificarProduccion } from '../luna2923c/exportar.mjs';
import { correrConversacion, metricas100 } from '../luna2922/examen100.mjs';
import { TODAS, metricasD } from '../luna2923/criterios.mjs';
import { extraComun, metricasB } from '../luna2923/metricasB.mjs';
import { evaluarMemoria } from '../luna2923/casos-memoria.mjs';
import { huellas } from '../luna2923/comun.mjs';
import { TARIFA_OFICIAL } from '../../supabase/functions/_shared/luna2923/transporte.mjs';
import { CONV, segundoVeredicto, evaluarPilotoD, conversacionDe } from './criteriosD.mjs';
import { VERSION_EVALUADOR_2 } from './evaluador2.mjs';
import { ANALISIS_24, CAUSAS } from './analisis24.mjs';
import { avisosDe } from './avisos.mjs';
import { RAIZ, guardar, leer, sha, shaArchivo } from './evidencia.mjs';

const NE = 'NO EJECUTADO', suma = (a) => a.reduce((s, x) => s + Number(x || 0), 0), red = (x, n = 6) => +Number(x || 0).toFixed(n);
const pc = (a, p) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0);
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const TIPOS = ['verificacion', 'piloto', 'examen100', 'examen20', 'variantes', 'memoria', 'morla', 'envio830'];

// ── Lectura ──
const E = await uno(`select json_agg(to_jsonb(e) - 'boleto_hash' - 'trabajador' - 'creado_por' - 'tenant_id' - 'config' order by codigo) from luna_lab.examenes e where tipo <> 'privada'`);
const deD = E.filter((e) => e.codigo > 'EX-0006'), ult = {};
for (const e of deD) if (e.estado === 'COMPLETADO' || !ult[e.tipo]) ult[e.tipo] = e;
const hecho = (t) => (ult[t]?.estado === 'COMPLETADO' ? 'REAL' : `${NE}${ult[t] ? ` (${ult[t].estado}: ${ult[t].motivo || ''})` : ''}`);
const unidades = async (id) => { const f = []; for (let i = 0; ; i += 20) { const x = await uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select orden, clave, contacto, estado, veredicto, critica, error, resultado from luna_lab.unidades where examen_id = '${id}' order by orden limit 20 offset ${i}) x`); f.push(...x); if (x.length < 20) return f; } };
const U = Object.fromEntries(await Promise.all(TIPOS.filter((t) => ult[t]).map(async (t) => [t, await unidades(ult[t].id)])));
const conv = (t) => (U[t] || []).filter((u) => u.estado === 'COMPLETADO').map((u) => ({ ...u.resultado, contacto: u.contacto }));
const pres = await uno(`select row_to_json(p) from luna_lab.presupuestos p where etapa = '2.9.2.3-C'`);
const L = await uno(`select json_agg(x) from (select e.codigo, e.tipo, l.fase, l.estado, count(*) n, sum(l.costo_usd) conservador, sum(l.costo_oficial_usd) oficial, sum((l.usage->>'prompt_tokens')::int) entrada, sum((l.usage->'prompt_tokens_details'->>'cached_tokens')::int) cache,
  sum((l.usage->'prompt_tokens_details'->>'cache_write_tokens')::int) escritura_cache, sum((l.usage->>'completion_tokens')::int) salida, array_agg(distinct l.modelo_respuesta) modelos, count(distinct l.meta->>'id') respuestas_distintas, count(l.meta->>'solicitud') con_id_de_solicitud, min(l.creado_en) desde, max(l.cerrado_en) hasta
  from luna_lab.llamadas l left join luna_lab.examenes e on e.id = l.examen_id group by 1, 2, 3, 4) x`);
const doble = Number(await uno(`select count(*) from (select clave from luna_lab.llamadas where estado = 'cobrada' group by 1 having count(*) > 1) x`));
const base = leer('linea-base-etapa-c.json').contenido;
const C100 = base.unidades.filter((u) => u.codigo === 'EX-0003').map((u) => u.resultado).map((c) => ({ ...c, turnos: c.turnos.map((t) => (Number(t.llamadas) === 0 ? { ...t, llamadas_modelo_reales: [], ms_modelo: 0, costo_oficial_usd: 0, tokens_reales: { entrada: 0, cache: 0, salida: 0 } } : t)) }));
const D100 = conv('examen100'), paquete = await empaquetar();
const orden = TODAS.map((x) => x.c.id), porId = (l) => Object.fromEntries(l.map((c) => [c.id, c]));

// ── Evaluadores cruzados ──
const juzgar = (l) => Object.fromEntries(l.map((c) => [c.id, segundoVeredicto(c)]));
const vC = juzgar(C100), vD = juzgar(D100);
const cuenta = (ids, f) => ({ aprobadas: ids.filter((i) => f(i) === 'APROBADA').length, parciales: ids.filter((i) => f(i) === 'PARCIAL').length, fallidas: ids.filter((i) => f(i) === 'FALLIDA').length });
const rC = porId(C100), rD = porId(D100), conD = orden.filter((i) => rD[i]);
const criticas = (l) => l.flatMap((c) => c.turnos.flatMap((t) => (t.fallas || []).filter((f) => f.critica))).length;
const cruz = { 'C · evaluador original': { ...cuenta(orden, (i) => rC[i].veredicto), criticas: criticas(C100) }, 'C · evaluador corregido': { ...cuenta(orden, (i) => vC[i].veredicto), criticas: suma(orden.map((i) => vC[i].criticas)) },
  'D · evaluador original': conD.length ? { ...cuenta(conD, (i) => rD[i].veredicto), criticas: criticas(D100) } : NE, 'D · evaluador corregido': conD.length ? { ...cuenta(conD, (i) => vD[i].veredicto), criticas: suma(conD.map((i) => vD[i].criticas)) } : NE };
const cambios = (v) => Object.entries(v).flatMap(([id, c]) => c.turnos.flatMap((t) => [...t.anuladas.map((a) => ({ conversacion: id, turno: t.n, que: 'anulada', ...a })), ...t.fallas.filter((f) => f.origen === 'v2').map((f) => ({ conversacion: id, turno: t.n, que: 'nueva', tipo: f.tipo, detalle: f.detalle, critica: f.critica }))]));
guardar('comparacion-evaluadores.json', { estado: hecho('examen100'), original: { archivo: 'scripts/luna2922/examen100.mjs', sha256: huellas().evaluador, intacto: true }, corregido: { archivo: 'scripts/luna2923d/evaluador2.mjs', version: VERSION_EVALUADOR_2, sha256: shaArchivo('scripts/luna2923d/evaluador2.mjs') }, cruz,
  por_conversacion: conD.map((i) => ({ id: i, C_original: rC[i].veredicto, C_corregido: vC[i].veredicto, D_original: rD[i].veredicto, D_corregido: vD[i].veredicto })), cambios_en_C: cambios(vC), cambios_en_D: cambios(vD) });

// ── Resultados por prueba ──
const limpioTurno = (t) => ({ n: t.n, cliente: t.mensaje, accion: t.accion, luna: t.texto, intencion: t.intencion_luna, herramientas: t.herramientas_usadas, decision: t.decision_final, atencion_humana: t.atencion_humana, duplicado: t.duplicado, motivo: t.motivo, despacho_registrado: t.despacho_registrado, llamadas_al_modelo: (t.llamadas_modelo_reales || []).length,
  borradores: t.borradores, supervisor: t.supervisor_registro, correcciones: t.correcciones_orquestador, intervencion: t.intervencion, aviso: t.aviso ? { id: t.aviso.id, evento: t.aviso.evento, asunto: t.aviso.asunto, primero_en_la_base: t.aviso_registrado } : null, lineas: t.lineas, fallas: t.fallas, no_verificables: t.no_verificables,
  consumo: (t.llamadas_modelo_reales || []).map((m) => ({ fase: m.fase, modelo: m.modelo, ms: m.ms, usage: m.usage, reutilizada: m.reutilizada })) });
const limpiar = (l) => l.map((c) => { const v = segundoVeredicto(c); return { id: c.id, contacto: c.contacto, titulo: c.titulo, grupo: c.grupo, veredicto_original: c.veredicto, veredicto_corregido: v.veredicto, criticas_corregido: v.criticas, llamadas: c.llamadas, reutilizadas: c.reutilizadas, modelos: c.modelos_respuesta,
  turnos: c.turnos.map((t) => { const y = v.turnos.find((z) => z.n === t.n); return { ...limpioTurno(t), fallas_corregido: y.fallas, anuladas_corregido: y.anuladas }; }) }; });
const nota = (l) => { const v = juzgar(l), ids = l.map((c) => c.id), r = porId(l); return { conversaciones: l.length, turnos: suma(l.map((c) => c.turnos.length)), original: { ...cuenta(ids, (i) => r[i].veredicto), criticas: criticas(l) }, corregido: { ...cuenta(ids, (i) => v[i].veredicto), criticas: suma(ids.map((i) => v[i].criticas)) } }; };
const P = conv('piloto'), N = conv('examen20'), V = conv('variantes');
guardar('piloto-real.json', { estado: hecho('piloto'), examen: ult.piloto?.codigo, evaluacion: P.length ? evaluarPilotoD({ resultados: porId(P) }) : null, resumen: nota(P), intentos: deD.filter((e) => e.tipo === 'piloto').map((e) => ({ codigo: e.codigo, estado: e.estado, motivo: e.motivo, huella: e.huella })), conversaciones: limpiar(P) });
guardar('examen100-real.json', { estado: hecho('examen100'), examen: ult.examen100?.codigo, resumen: nota(D100), conversaciones: limpiar(D100) }, { compacto: true });
const cong = leer('ineditas-congeladas.json');
guardar('examen20-generalizacion.json', { estado: hecho('examen20'), examen: ult.examen20?.codigo, congeladas: cong, nota: 'Escritas y congeladas antes de corregir el motor; no se usaron para diseñar ni corregir nada. Se evalúan aparte y NO suman al resultado de 100.', resumen: nota(N), conversaciones: limpiar(N) });

const memo = (U.memoria || []).filter((u) => u.estado === 'COMPLETADO'), chk = memo.length === 53 ? evaluarMemoria(Object.fromEntries(memo.map((u) => [u.clave, u.resultado]))).map(([nombre, v, d]) => ({ nombre, resultado: v ? 'PASS' : 'FAIL', detalle: v ? '' : String(d || '').slice(0, 200) })) : [];
const c4 = memo.find((u) => u.clave === 'c4')?.resultado;
const lecturaC4 = c4 ? { comprobacion: 'pedido cancelado: el envío queda cancelado', regla_original: 'reprueba si aparece «coordinad…» en cualquier contexto', texto: c4.texto, estado_del_compromiso: c4.compromisos.filter((c) => c.tipo === 'despacho').map((c) => c.estado),
  lectura_corregida: c4.compromisos.some((c) => c.tipo === 'despacho' && c.estado === 'cancelado') && (!/coordinad/i.test(c4.texto || '') || /cancelad/i.test(c4.texto || '')) ? 'PASS' : 'FAIL' } : null;
const mal = chk.filter((c) => c.resultado === 'FAIL');
guardar('memoria53.json', { estado: hecho('memoria'), examen: ult.memoria?.codigo, unidades: memo.length, comprobaciones: chk, original: `${chk.length - mal.length}/${chk.length}`, corregido: `${chk.length - mal.filter((m) => !(m.nombre === lecturaC4?.comprobacion && lecturaC4.lectura_corregida === 'PASS')).length}/${chk.length}`, lectura_corregida: lecturaC4,
  independiente_de_morla: 'memoria solo espera al piloto (luna_lab_panel, migración D)', casos: memo.map((u) => ({ clave: u.clave, resultado: u.resultado })) });
const M = U.morla || [], caso = (...k) => M.filter((u) => k.includes(u.clave)).map((u) => ({ clave: u.clave, veredicto: u.veredicto, resultado: u.resultado }));
guardar('inventario-morla.json', { estado: hecho('morla'), examen: ult.morla?.codigo, inventario: 'Morla real, transacción de solo lectura', aprobados: M.filter((u) => u.veredicto === 'APROBADA').length, casos: caso(...M.map((u) => u.clave)) });
guardar('loncin-pruss-200.json', { estado: hecho('morla'), casos: caso('loncin', 'dos_espejos', 'dos_derechos', 'cinco_piezas', 'mica', 'careta_sin_foco', 'pedal', 'similares') });
guardar('platina-100.json', { estado: hecho('morla'), casos: caso('platina', 'alternativas') });
const env = U.envio830 || [];
guardar('envio830.json', { estado: hecho('envio830'), examen: ult.envio830?.codigo, aprobados: env.filter((u) => u.veredicto === 'APROBADA').length, escenarios: env.map((u) => ({ clave: u.clave, veredicto: u.veredicto, resultado: u.resultado })), adicionales: limpiar(V.filter((c) => /8:30/.test(c.grupo))) });
guardar('caso96.json', { estado: hecho('examen100'), C: limpiar(C100.filter((c) => c.id === '96')), D: limpiar(D100.filter((c) => c.id === '96')), variantes: limpiar(V.filter((c) => /Contradic/.test(c.grupo))) });

// ── Análisis 24 / 34 ──
const nombre = (i) => conversacionDe(i).c.titulo, no24 = orden.filter((i) => rC[i].veredicto !== 'APROBADA');
guardar('analisis-24-conversaciones.json', { causas: CAUSAS, total: no24.length, por_causa: no24.reduce((s, i) => { const k = `${ANALISIS_24[i].causa} ${CAUSAS[ANALISIS_24[i].causa]}`; s[k] = (s[k] || 0) + 1; return s; }, {}),
  conversaciones: no24.map((i) => ({ id: i, titulo: nombre(i), veredicto_en_C: rC[i].veredicto, ...ANALISIS_24[i], causa_nombre: CAUSAS[ANALISIS_24[i].causa], historial: (conversacionDe(i).c.historial || []).map((h) => ({ quien: h[0], cuando: h[1], texto: h[2] })),
    turnos_con_falla: rC[i].turnos.filter((t) => t.fallas?.length).map((t) => ({ n: t.n, cliente: t.mensaje, respuesta: t.texto, decision_tomada: t.accion, fallas: t.fallas, herramientas: t.herramientas_usadas, supervisor: (t.borradores || []).flatMap((b) => (b.bloqueos || []).map((k) => k.motivo)) })),
    resultado_despues: rD[i] ? { original: rD[i].veredicto, corregido: vD[i].veredicto } : NE })) });
const inc = no24.flatMap((i) => rC[i].turnos.flatMap((t) => (t.fallas || []).map((f) => { const y = vC[i].turnos.find((z) => z.n === t.n), an = y.anuladas.find((a) => a.tipo === f.tipo && a.detalle === f.detalle), d = rD[i]?.turnos.find((z) => z.n === t.n);
  return { conversacion: i, turno: t.n, tipo: f.tipo, detalle: f.detalle, critica: !!f.critica, justa: !an, razon_si_era_injusta: an?.razon || null, sigue_en_D_original: d ? (d.fallas || []).some((g) => g.tipo === f.tipo) : NE, sigue_en_D_corregido: d ? vD[i].turnos.find((z) => z.n === t.n).fallas.some((g) => g.tipo === f.tipo) : NE }; })));
guardar('analisis-34-incidencias.json', { total: inc.length, justas: inc.filter((x) => x.justa).length, injustas_del_evaluador: inc.filter((x) => !x.justa).length, por_tipo: inc.reduce((s, x) => ((s[x.tipo] = (s[x.tipo] || 0) + 1), s), {}), incidencias: inc });

// ── Comparación A/B/C/D ──
const limpiaMet = ({ detalle_derivaciones, detalle_faltantes, detalle_oportunidades_venta, detalle_totales, ...r }) => r;
const conReal = (l) => { const m = metricasD({ ids: orden, resultados: porId(l), modo: 'real', modalidad: '100', presupuesto: null, detenido: null }); return m; };
const sim = {};
for (const v of ['A', 'B', 'C']) { const l = []; for (const x of TODAS) l.push(await correrConversacion(x.c, v, x.nueva, { extraTurno: extraComun })); sim[v] = { ...metricas100(l), separadas: limpiaMet(metricasB(l)) }; }
const consecutivas = (l) => suma(l.map((c) => c.turnos.filter((t, i) => i && t.accion === 'derivar' && c.turnos[i - 1].accion === 'derivar').length));
const extraV = (l, v) => ({ corregido: { ...cuenta(l.map((c) => c.id), (i) => v[i].veredicto), criticas: suma(Object.values(v).map((x) => x.criticas)), derivaciones_faltantes: Object.values(v).flatMap((c) => c.turnos.flatMap((t) => t.fallas.filter((f) => f.tipo === 'derivacion_faltante' || f.tipo === 'promesa_sin_derivar'))).length,
  derivaciones_innecesarias: Object.values(v).flatMap((c) => c.turnos.flatMap((t) => t.fallas.filter((f) => /derivacion_(?:innecesaria|repetida)/.test(f.tipo)))).length, silencios: Object.values(v).flatMap((c) => c.turnos.flatMap((t) => t.fallas.filter((f) => f.tipo === 'silencio'))).length }, derivaciones_consecutivas: consecutivas(l) });
const mC = { ...conReal(C100), ...extraV(C100, vC), notificaciones_duplicadas: 'la etapa C no registraba avisos: cada derivación habría avisado' }, mD = D100.length ? { ...conReal(D100), ...extraV(D100, vD) } : NE;
const av = await avisosDe(['piloto', 'examen100', 'examen20', 'variantes'].filter((t) => ult[t]).map((t) => ult[t].codigo)), av100 = ult.examen100 ? await avisosDe([ult.examen100.codigo]) : null;
if (mD !== NE) mD.notificaciones_duplicadas = av100.repetidos_para_la_misma_intervencion_y_evento;
const ganaron = conD.filter((i) => vC[i].veredicto !== 'APROBADA' && vD[i].veredicto === 'APROBADA'), perdieron = conD.filter((i) => vC[i].veredicto === 'APROBADA' && vD[i].veredicto !== 'APROBADA');
guardar('comparacion-versiones.json', { nota: 'A = motor anterior 2.9.2.1 y reglas publicadas EMULADAS · B = motor determinista 2.9.2.2 · B2 = 2.9.2.2 con proveedor SIMULADO (no es IA) · C = GPT-6 Luna real antes de corregir · D = GPT-6 Luna real después. Mismas 100 conversaciones e inventario ficticio.',
  D_es: hecho('examen100'), metricas: { A: sim.A, B: sim.B, B2: sim.C, C: mC, D: mD }, evaluadores: cruz,
  atribucion: { metodo: 'C→D con el evaluador corregido separa Luna de la nota; C original→C corregido mide solo el evaluador', por_evaluador: cruz['C · evaluador corregido'].aprobadas - cruz['C · evaluador original'].aprobadas, por_Luna: conD.length === 100 ? cruz['D · evaluador corregido'].aprobadas - cruz['C · evaluador corregido'].aprobadas : NE,
    ganaron: ganaron.map((i) => ({ id: i, causa: ANALISIS_24[i]?.causa || 'falla que solo ve el evaluador corregido', correccion: ANALISIS_24[i]?.correccion || null })), perdieron } });
guardar('resultados-etapa-d.json', { por_prueba: Object.fromEntries(TIPOS.map((t) => [t, hecho(t)])), examen100: mD, piloto: nota(P), ineditas: nota(N), variantes: nota(V), memoria: chk.length ? { unidades: memo.length, original: `${chk.length - mal.length}/${chk.length}` } : NE, morla: `${M.filter((u) => u.veredicto === 'APROBADA').length}/${M.length}`, envio830: `${env.filter((u) => u.veredicto === 'APROBADA').length}/${env.length}` });

// ── Detalle del comportamiento ──
const T = D100.flatMap((c) => c.turnos.map((t) => ({ conversacion: c.id, ...t }))), mB = D100.length ? metricasB(D100) : null, est = hecho('examen100');
const ori = T.filter((t) => (t.borradores || []).some((b) => b.autorizada === false));
guardar('supervisor.json', { estado: est, turnos_con_propuesta_rechazada: ori.length, corregidas_por_el_modelo: ori.filter((t) => !t.texto_neutro && !(t.correcciones_orquestador || []).length).length, corregidas_por_el_orquestador: ori.filter((t) => (t.correcciones_orquestador || []).length).length, texto_neutro: ori.filter((t) => t.texto_neutro).length,
  motivos: ori.flatMap((t) => t.borradores.flatMap((b) => (b.bloqueos || []).map((k) => k.motivo.replace(/RD\$[\d,.]+/g, 'RD$…')))).reduce((s, m) => ((s[m] = (s[m] || 0) + 1), s), {}), casos: ori.map((t) => ({ conversacion: t.conversacion, turno: t.n, cliente: t.mensaje, borradores: t.borradores, correcciones: t.correcciones_orquestador, final: t.texto, decision: t.decision_final })) });
const fin = (v) => Object.entries(v).flatMap(([id, c]) => c.turnos.flatMap((t) => t.fallas.map((f) => ({ conversacion: id, turno: t.n, cliente: t.mensaje, accion: t.accion, respuesta: t.texto, ...f }))));
guardar('errores-comerciales.json', { estado: est, originales_del_modelo: ori.length, finales_evaluador_corregido: fin(vD), finales_evaluador_original: T.filter((t) => t.fallas?.length).map((t) => ({ conversacion: t.conversacion, turno: t.n, cliente: t.mensaje, respuesta: t.texto, fallas: t.fallas })), ineditas: fin(juzgar(N)), variantes: fin(juzgar(V)) });
guardar('derivaciones.json', { estado: est, resumen: mB ? limpiaMet(mB) : NE, consecutivas: { C: consecutivas(C100), D: consecutivas(D100) }, detalle: mB?.detalle_derivaciones || [], turnos: T.filter((t) => t.accion === 'derivar').map((t) => ({ conversacion: t.conversacion, turno: t.n, cliente: t.mensaje, motivo: t.motivo, asunto: t.intervencion?.asunto, aviso_nuevo: !!t.aviso })) });
const { lista: listaAv, ...resAv } = av;
guardar('intervenciones.json', { estado: est, estados: [...D100, ...N, ...V, ...P].flatMap((c) => c.turnos.map((t) => t.intervencion?.estado).filter(Boolean)).reduce((s, x) => ((s[x] = (s[x] || 0) + 1), s), {}), avisos: listaAv.map(({ ambito, conversacion, ...x }) => ({ examen: ambito, conversacion, ...x })) });
guardar('duplicados.json', { estado: est, simulados: 'nadie recibió un aviso: luna_lab.avisos es un libro del laboratorio', resumen: resAv, solo_examen100: av100 && (({ lista, ...r }) => r)(av100), limites_por_variante: resAv.variantes_fuera_de_limite, prueba_de_concurrencia: 'correccion-suplidores-pruebas.json: 12 avisos iguales a la vez = 1' });
guardar('autonomia.json', { estado: est, C: limpiaMet(metricasB(C100)), D: mB ? limpiaMet(mB) : NE, oportunidades_de_venta_perdidas: mB?.detalle_oportunidades_venta || [] });
const ap = [...D100, ...N].flatMap((c) => c.turnos.flatMap((t) => (t.aprendizaje || []).map((a) => ({ conversacion: c.id, ...a }))));
guardar('oportunidades-aprendizaje.json', { estado: est, nota: 'Todo queda para revisión humana; nada se aplica solo.', por_tipo: ap.reduce((s, a) => ((s[a.tipo] = (s[a.tipo] || 0) + 1), s), {}), lista: ap });

// ── Dinero, tokens, tiempo ──
const costoDe = (u = {}) => { const d = u.prompt_tokens_details || {}, c = d.cached_tokens || 0, w = d.cache_write_tokens || 0; return (((u.prompt_tokens || 0) - c - w) * TARIFA_OFICIAL.entrada + c * TARIFA_OFICIAL.entrada_cache + w * TARIFA_OFICIAL.escritura_cache + (u.completion_tokens || 0) * TARIFA_OFICIAL.salida) / 1e6; };
const completo = (l) => { const cc = l.map((c) => ({ id: c.id, usd: suma(c.turnos.flatMap((t) => (t.llamadas_modelo_reales || []).map((m) => costoDe(m.usage)))), llamadas: suma(c.turnos.map((t) => (t.llamadas_modelo_reales || []).length)) })), tt = suma(l.map((c) => c.turnos.length)), tot = suma(cc.map((x) => x.usd));
  return { conversaciones: l.length, turnos: tt, llamadas: suma(cc.map((x) => x.llamadas)), total_usd: red(tot), por_conversacion_usd: red(tot / l.length), por_turno_usd: red(tot / tt, 7), mas_costosa: [...cc].sort((a, b) => b.usd - a.usd)[0] }; };
const cC = completo(C100), cD = D100.length ? completo(D100) : null, vivas = L.filter((x) => x.estado !== 'liberada'), esC = (x) => x.codigo <= 'EX-0006';
const sumaO = (f) => red(suma(vivas.filter(f).map((x) => x.oficial)));
const fases = (l) => l.flatMap((c) => c.turnos.flatMap((t) => (t.llamadas_modelo_reales || []))).reduce((s, m) => { const k = (s[m.fase] ||= { llamadas: 0, entrada: 0, cache: 0, salida: 0, usd: 0 }); k.llamadas++; k.entrada += m.usage?.prompt_tokens || 0; k.cache += m.usage?.prompt_tokens_details?.cached_tokens || 0; k.salida += m.usage?.completion_tokens || 0; k.usd = red(k.usd + costoDe(m.usage)); return s; }, {});
guardar('costos.json', { estado: est, tarifa_usd_por_millon: TARIFA_OFICIAL, tarifa_fuente: 'página oficial de precios de OpenAI, registrada en la etapa C (supabase/functions/_shared/luna2923/transporte.mjs)', estimado: 'calculado con el usage que devolvió OpenAI en cada llamada', facturado: 'NO VERIFICABLE desde aquí: la factura solo la ve el dueño en su cuenta de OpenAI',
  presupuesto: { limite_usd: Number(pres.limite_usd), etapa_c_usd: sumaO(esC), etapa_d_usd: sumaO((x) => !esC(x)), acumulado_oficial_usd: red(pres.gastado_oficial_usd), acumulado_conservador_usd: red(pres.gastado_usd), restante_conservador_usd: red(pres.limite_usd - pres.gastado_usd), llamadas: pres.llamadas },
  por_examen: Object.values(vivas.reduce((s, x) => { const k = (s[x.codigo] ||= { codigo: x.codigo, tipo: x.tipo, llamadas_nuevas: 0, usd: 0 }); k.llamadas_nuevas += Number(x.n); k.usd = red(k.usd + Number(x.oficial)); return s; }, {})).sort((a, b) => (a.codigo > b.codigo ? 1 : -1)),
  examen100: { C: cC, D: cD, nota: 'costo completo: incluye lo reutilizado, como si se pagara de nuevo' }, llamadas_por_fase: { C: fases(C100), D: fases(D100) }, reutilizadas_en_D: suma(D100.map((c) => c.reutilizadas)), supervisar: 0,
  proyeccion_30_dias: cD ? proyectar({ usdConv: cD.por_conversacion_usd, usdTurno: cD.por_turno_usd, turnosConv: cD.turnos / cD.conversaciones }) : NE, libro: L });
const tok = (l) => { const m = l.flatMap((c) => c.turnos.flatMap((t) => t.llamadas_modelo_reales || [])).map((x) => x.usage || {}); const e = suma(m.map((u) => u.prompt_tokens)), c = suma(m.map((u) => u.prompt_tokens_details?.cached_tokens)); return { entrada: e, entrada_en_cache: c, porcentaje_en_cache: e ? red(100 * c / e, 1) : 0, salida: suma(m.map((u) => u.completion_tokens)) }; };
guardar('tokens.json', { estado: est, examen100: { C: tok(C100), D: tok(D100) }, ineditas: tok(N), por_examen_y_fase: L.filter((x) => ['cobrada', 'archivada'].includes(x.estado)).map(({ codigo, tipo, fase, n, entrada, cache, escritura_cache, salida }) => ({ codigo, tipo, fase, llamadas: n, entrada, cache, escritura_cache, salida })) });
const lat = (l) => { const m = l.flatMap((c) => c.turnos.flatMap((t) => (t.llamadas_modelo_reales || []).map((x) => x.ms || 0))).filter(Boolean), t = l.flatMap((c) => c.turnos.map((x) => suma((x.llamadas_modelo_reales || []).map((y) => y.ms)))).filter(Boolean); return { ms_por_llamada: { mediana: pc(m, 0.5), p95: pc(m, 0.95), maximo: pc(m, 1) }, ms_de_modelo_por_turno: { mediana: pc(t, 0.5), p95: pc(t, 0.95), maximo: pc(t, 1) } }; };
guardar('rendimiento.json', { estado: est, C: lat(C100), D: D100.length ? lat(D100) : NE, examenes: deD.map((e) => ({ codigo: e.codigo, tipo: e.tipo, estado: e.estado, motivo: e.motivo, ejecuciones: e.ejecuciones, minutos: e.terminado_en ? red((new Date(e.terminado_en) - new Date(e.iniciado_en)) / 60000, 1) : null })), peticiones_cobradas_dos_veces: doble });

// ── Migración, aislamiento y manifiesto ──
guardar('correccion-suplidores.json', { migracion: 'sql/luna_lab_2923d.sql', sha256: shaArchivo('sql/luna_lab_2923d.sql'), reversion: 'sql/luna_lab_2923d_revertir.sql', sha256_reversion: shaArchivo('sql/luna_lab_2923d_revertir.sql'), pruebas: leer('correccion-suplidores-pruebas.json'),
  hallazgo: 'La relación producto↔suplidor va por producto_id + empresa. Morla tiene 0 relaciones cargadas: Luna no puede confirmar existencia de suplidor y no la afirma.', filas_morla: Number(await uno(`select count(*) from public.producto_suplidor_equivalencias where tenant_id = '00000000-0000-0000-0000-000000000001'`)),
  sin_costo_ni_margen_en_vivo: !/"(?:costo|margen_pct)"/.test(JSON.stringify(await uno(`public.luna_lab_inventario('00000000-0000-0000-0000-000000000001', 'buscar', '{"termino":"piston platina","limite":5}')`))) });
await verificarProduccion(sql, { guardar });
const cuerpo = readFileSync(join(RAIZ, 'supabase/functions/luna-laboratorio/paquete.mjs'), 'utf8').replace(/\r\n/g, '\n');
guardar('manifiesto.json', { etapa: '2.9.2.3-D', fuente: 'luna_lab en Supabase (llamadas reales registradas)', commit_al_exportar: execSync('git rev-parse HEAD').toString().trim(), huella_paquete_local: paquete.huella, paquete_en_disco_igual: cuerpo === paquete.texto, huella_por_prueba: Object.fromEntries(TIPOS.map((t) => [t, ult[t]?.huella || null])), una_sola_version: new Set(TIPOS.filter((t) => t !== 'verificacion' && ult[t]).map((t) => ult[t].huella)).size === 1,
  codigo_que_cuenta: Object.fromEntries(TIPOS.map((t) => [t, ult[t]?.codigo || null])), estado_por_prueba: Object.fromEntries(TIPOS.map((t) => [t, hecho(t)])), examenes: E.map(({ resumen, ...e }) => e), congelado: { ...huellas(), ineditas: sha(readFileSync(join(RAIZ, 'scripts/luna2923d/ineditas20.mjs'), 'utf8').replace(/\r\n/g, '\n')), linea_base: leer('linea-base-etapa-c.json').sha256_contenido } });
console.log(JSON.stringify(cruz, null, 1), '\nineditas', JSON.stringify(nota(N)), '\nmemoria', chk.length - mal.length, '/', chk.length, 'morla', M.filter((u) => u.veredicto === 'APROBADA').length, 'envio', env.filter((u) => u.veredicto === 'APROBADA').length, 'variantes', JSON.stringify(nota(V).corregido), '\navisos', JSON.stringify(resAv), '\ngasto', pres.gastado_usd, 'pierden', perdieron);
void CONV;
