// Luna 2.9.2.3-C — convierte lo guardado en luna_lab en evidencia anonimizada. Solo lee; no llama a ningún modelo.
// Cada archivo dice si la fuente son llamadas REALES o simuladas. Si algo no se ejecutó, dice NO EJECUTADO.
import { correrConversacion, metricas100 } from '../luna2922/examen100.mjs';
import { TODAS, PILOTO, metricasD, evaluarPiloto } from '../luna2923/criterios.mjs';
import { extraComun, metricasB } from '../luna2923/metricasB.mjs';
import { TARIFA_OFICIAL } from '../../supabase/functions/_shared/luna2923/transporte.mjs';
import { sinDatosPersonales } from '../../supabase/functions/_shared/luna2922/contexto.mjs';
import { huellas } from '../luna2923/comun.mjs';
import { empaquetar } from './empaquetar.mjs';
import { guardarEvid } from './evidencia.mjs';

const NE = 'NO EJECUTADO';
const q = (a, p) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0);
const suma = (a) => a.reduce((s, x) => s + x, 0);
/** Supabase (documentación oficial, 19/12/2026): 2 M de invocaciones incluidas en Pro y US$2 por millón extra; 250 GB de salida. */
const SUPABASE = { incluidas: 2e6, usd_millon: 2 };

export function proyectar({ usdConv, usdTurno, turnosConv }) {
  return [50, 100, 300, 500, 1000].map((dia) => {
    const mes = dia * 30, inv = mes * turnosConv;
    return { conversaciones_dia: dia, conversaciones_mes: mes, openai_usd: +(mes * usdConv).toFixed(2), supabase_usd: +(Math.max(0, inv - SUPABASE.incluidas) / 1e6 * SUPABASE.usd_millon).toFixed(2), otros_usd: 0, total_usd: +(mes * usdConv + Math.max(0, inv - SUPABASE.incluidas) / 1e6 * SUPABASE.usd_millon).toFixed(2), costo_turno_usd: usdTurno };
  });
}

/** Un turno sin llamadas (pausa humana, duplicado) conservaba en el registro el consumo del turno anterior: aquí se quita. No cambia veredictos. */
const sinArrastre = (t) => (Number(t.llamadas) === 0 ? { ...t, llamadas_modelo_reales: [], ms_modelo: 0, costo_oficial_usd: 0, tokens_reales: { entrada: 0, cache: 0, salida: 0 } } : t);

export async function exportar(sql, { guardar = guardarEvid, real = true } = {}) {
  const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
  const E = await uno(`select coalesce(json_agg(to_jsonb(e) - 'boleto_hash' - 'trabajador' - 'creado_por' order by e.codigo), '[]') from luna_lab.examenes e where tipo <> 'privada'`);
  const pres = await uno(`select row_to_json(p) from luna_lab.presupuestos p where etapa = '2.9.2.3-C'`);
  // El último examen COMPLETADO de cada tipo es el que cuenta; los demás intentos se listan.
  const ultimo = {}; for (const e of E) if (e.estado === 'COMPLETADO' || !ultimo[e.tipo]) ultimo[e.tipo] = e;
  const unidades = async (tipo) => {
    if (!ultimo[tipo]) return [];
    const filas = [], total = await uno(`select count(*) from luna_lab.unidades where examen_id = '${ultimo[tipo].id}'`);
    for (let i = 0; i < total; i += 20) filas.push(...await uno(`select coalesce(json_agg(x order by x.orden), '[]') from (select orden, clave, contacto, estado, veredicto, critica, error, resultado from luna_lab.unidades where examen_id = '${ultimo[tipo].id}' order by orden limit 20 offset ${i}) x`));
    return filas;
  };
  const hecho = (tipo) => (ultimo[tipo]?.estado === 'COMPLETADO' ? (real ? 'REAL' : 'SIMULADO') : `${NE}${ultimo[tipo] ? ` (${ultimo[tipo].estado}${ultimo[tipo].motivo ? ': ' + ultimo[tipo].motivo : ''})` : ''}`);
  const paquete = await empaquetar(), H = huellas();
  const L = await uno(`select coalesce(json_agg(x), '[]') from (select e.codigo, e.tipo, l.fase, l.estado, count(*) n, sum(l.costo_usd) conservador, sum(l.costo_oficial_usd) oficial,
    sum((l.usage->>'prompt_tokens')::int) entrada, sum((l.usage->'prompt_tokens_details'->>'cached_tokens')::int) cache, sum((l.usage->>'completion_tokens')::int) salida, array_agg(distinct l.modelo_respuesta) modelos,
    count(distinct l.meta->>'id') respuestas_distintas, count(l.meta->>'solicitud') con_id_de_solicitud, min(l.creado_en) desde, max(l.cerrado_en) hasta from luna_lab.llamadas l left join luna_lab.examenes e on e.id = l.examen_id group by 1, 2, 3, 4) x`);
  const g = (nombre, datos) => guardar(nombre, datos);
  g('manifiesto.json', { etapa: '2.9.2.3-C', fuente: real ? 'luna_lab en Supabase (llamadas reales registradas)' : 'banco local SIMULADO', huella_desplegada: paquete.huella, huella_examen: ultimo.examen100?.huella || null, coincide: ultimo.examen100?.huella === paquete.huella, congelado: paquete.congelado, huellas_codigo: H,
    examenes: E.map(({ resumen, config, ...e }) => e), estado_por_prueba: Object.fromEntries(['verificacion', 'piloto', 'examen100', 'envio830', 'morla', 'memoria'].map((t) => [t, hecho(t)])) });

  const ver = (await unidades('verificacion'))[0]?.resultado;
  g('modelo-real.json', { estado: hecho('verificacion'), ...(ver || {}) });
  const conv = async (tipo) => Object.fromEntries((await unidades(tipo)).filter((u) => u.estado === 'COMPLETADO').map((u) => [u.clave, { ...u.resultado, contacto: u.contacto, ...(u.resultado?.turnos ? { turnos: u.resultado.turnos.map(sinArrastre) } : {}) }]));
  const P = await conv('piloto'), R = await conv('examen100');
  g('piloto-real.json', { estado: hecho('piloto'), conversaciones_ejecutadas: Object.keys(P).length, evaluacion: Object.keys(P).length ? evaluarPiloto({ resultados: P }) : null, pedidas: PILOTO,
    intentos: E.filter((e) => e.tipo === 'piloto').map((e) => ({ codigo: e.codigo, estado: e.estado, motivo: e.motivo, huella: e.huella?.slice(0, 12) })), resultados: P });

  const lista = TODAS.map((x) => R[x.c.id]).filter(Boolean);
  const D = lista.length ? metricasD({ ids: TODAS.map((x) => x.c.id), resultados: R, modo: real ? 'real' : 'simulado', modalidad: '100', presupuesto: pres, detenido: ultimo.examen100?.motivo || null }) : null;
  g('resultados-reales-100.json', { estado: hecho('examen100'), metricas: D || NE, veredictos: Object.fromEntries(lista.map((c) => [c.id, c.veredicto])) });
  const T = lista.flatMap((c) => c.turnos.map((t) => ({ conversacion: c.id, contacto: c.contacto, ...t })));
  g('conversaciones-anonimizadas.json', { estado: hecho('examen100'), conversaciones: lista.map((c) => ({ contacto: c.contacto, caso: c.id, titulo: c.titulo, veredicto: c.veredicto, turnos: c.turnos.map((t) => ({ n: t.n, cliente: sinDatosPersonales(t.mensaje), accion: t.accion, luna: t.texto, herramientas: t.herramientas_usadas, supervisor: t.decision_final, fallas: t.fallas, no_verificables: t.no_verificables })) })) });

  const res = {};
  for (const v of ['A', 'B', 'C']) { res[v] = []; for (const x of TODAS) res[v].push(await correrConversacion(x.c, v, x.nueva, { extraTurno: extraComun })); }
  const separar = (l) => (({ detalle_derivaciones, detalle_faltantes, detalle_oportunidades_venta, detalle_totales, ...r }) => r)(metricasB(l));
  g('comparacion-abcd.json', { nota: 'A = reglas publicadas EMULADAS (no es reproducción exacta de producción) · B = motor determinista · C = proveedor SIMULADO (no es IA) · D = GPT-6 Luna. Mismo inventario ficticio.', D_es: hecho('examen100'),
    metricas: { ...Object.fromEntries(Object.entries(res).map(([k, l]) => [k, { ...metricas100(l), separadas: separar(l) }])), D: D || NE },
    origen_de_los_turnos_D: lista.length ? { total: T.length, llamaron_al_modelo: T.filter((t) => (t.llamadas_modelo_reales || []).length).length, sin_modelo_por_pausa_humana: T.filter((t) => t.atencion_humana && !(t.llamadas_modelo_reales || []).length).length, duplicados: T.filter((t) => t.duplicado).length,
      otros_deterministas: T.filter((t) => !(t.llamadas_modelo_reales || []).length && !t.atencion_humana && !t.duplicado).length, bloqueados: T.filter((t) => t.decision_final === 'BLOQUEAR').length, con_falla: T.filter((t) => t.fallas?.length).length, no_verificables: T.filter((t) => t.no_verificables?.length).length,
      borradores_inyectados_por_el_caso_99: suma(lista.map((c) => c.borradores_inyectados_por_el_caso || 0)) } : NE });

  const mB = lista.length ? metricasB(lista) : null;
  const originales = T.filter((t) => (t.borradores || []).some((b) => b.autorizada === false));
  g('supervisor.json', { estado: hecho('examen100'), borradores_bloqueados: originales.length, corregidos_por_el_modelo: originales.filter((t) => t.decision_final !== 'BLOQUEAR').length, bloqueados_en_firme: originales.filter((t) => t.decision_final === 'BLOQUEAR').length,
    casos: originales.map((t) => ({ conversacion: t.conversacion, turno: t.n, cliente: t.mensaje, borradores: t.borradores, final: t.texto, decision: t.decision_final })) });
  g('errores-comerciales.json', { estado: hecho('examen100'), originales_del_modelo: originales.length, finales: T.filter((t) => t.fallas?.length).map((t) => ({ conversacion: t.conversacion, turno: t.n, cliente: t.mensaje, respuesta: t.texto, fallas: t.fallas })), criticos: T.flatMap((t) => (t.fallas || []).filter((f) => f.critica)).length });
  g('derivaciones.json', { estado: hecho('examen100'), detalle: (mB?.detalle_derivaciones || []), turnos: T.filter((t) => t.accion === 'derivar').map((t) => ({ conversacion: t.conversacion, turno: t.n, que_pidio: sinDatosPersonales(t.mensaje), que_sabia: t.resumen || null, herramientas: t.herramientas_usadas, decision: t.decision_final, motivo: t.motivo, conocimiento_que_falta: (t.aprendizaje || []).map((a) => a.tipo) })) });
  g('autonomia.json', { estado: hecho('examen100'), metricas: mB ? separar(lista) : NE, oportunidades_de_venta_perdidas: mB?.detalle_oportunidades_venta || [] });
  g('oportunidades-aprendizaje.json', { estado: hecho('examen100'), nota: 'Todas quedan en revisión humana; ninguna se aplica sola.', por_tipo: T.flatMap((t) => t.aprendizaje || []).reduce((s, a) => ((s[a.tipo] = (s[a.tipo] || 0) + 1), s), {}), lista: T.flatMap((t) => (t.aprendizaje || []).map((a) => ({ conversacion: t.conversacion, ...a }))) });

  for (const [tipo, nombre] of [['envio830', 'envio-830.json'], ['morla', 'inventario-morla.json'], ['memoria', 'memoria.json']]) {
    const u = await unidades(tipo);
    g(nombre, { estado: hecho(tipo), resumen: ultimo[tipo]?.resumen || null, casos: u.map((x) => ({ contacto: x.contacto, clave: x.clave, estado: x.estado, veredicto: x.veredicto, resultado: x.resultado })) });
    if (tipo === 'morla') {
      const de = (...k) => u.filter((x) => k.includes(x.clave)).map((x) => x.resultado);
      g('loncin-pruss-200.json', { estado: hecho('morla'), inventario: 'Morla real, solo lectura', casos: de('loncin', 'dos_espejos', 'dos_derechos', 'cinco_piezas', 'mica', 'careta_sin_foco', 'pedal', 'similares') });
      g('platina-100.json', { estado: hecho('morla'), inventario: 'Morla real, solo lectura', casos: de('platina', 'alternativas') });
    }
  }

  const C = L.filter((x) => x.estado !== 'liberada'), ex = L.filter((x) => x.tipo === 'examen100' || x.tipo === 'piloto');
  const convCosto = lista.map((c) => suma(c.turnos.flatMap((t) => (t.llamadas_modelo_reales || []).map((m) => costoDe(m.usage))))); // costo completo aunque salga de lo ya pagado
  const usdConv = convCosto.length ? suma(convCosto) / convCosto.length : null, usdTurno = usdConv == null ? null : suma(convCosto) / T.length;
  g('costos.json', { estado: hecho('examen100'), tarifa_usd_por_millon: TARIFA_OFICIAL, computado_desde: 'usage devuelto por el proveedor; la factura de OpenAI puede diferir', presupuesto: pres, por_examen_y_estado: L,
    gastado_total_conservador_usd: +suma(C.map((x) => Number(x.conservador))).toFixed(6), gastado_total_oficial_usd: +suma(C.map((x) => Number(x.oficial))).toFixed(6), solo_examen_y_piloto_usd: +suma(ex.map((x) => Number(x.oficial))).toFixed(6),
    promedio_conversacion_usd: usdConv == null ? NE : +usdConv.toFixed(6), promedio_turno_usd: usdTurno == null ? NE : +usdTurno.toFixed(7),
    proyeccion_30_dias: usdConv == null ? NE : proyectar({ usdConv, usdTurno: +usdTurno.toFixed(7), turnosConv: T.length / lista.length }), supuestos: 'una invocación por mensaje; sin contar WhatsApp/Meta ni el plan base de Supabase' });
  g('tokens.json', { estado: hecho('examen100'), por_fase: L.filter((x) => ['cobrada', 'archivada'].includes(x.estado)).map(({ tipo, fase, n, entrada, cache, salida }) => ({ tipo, fase, llamadas: n, entrada, cache, salida })) });
  const ms = T.flatMap((t) => (t.llamadas_modelo_reales || []).map((m) => m.ms || 0)).filter(Boolean), mt = T.map((t) => t.ms_modelo || 0).filter(Boolean);
  g('rendimiento.json', { estado: hecho('examen100'), ms_llamada: { p50: q(ms, 0.5), p95: q(ms, 0.95), maximo: q(ms, 1) }, ms_modelo_por_turno: { p50: q(mt, 0.5), p95: q(mt, 0.95), maximo: q(mt, 1) }, examenes: E.map((e) => ({ codigo: e.codigo, tipo: e.tipo, ejecuciones: e.ejecuciones, minutos: e.terminado_en ? +((new Date(e.terminado_en) - new Date(e.iniciado_en)) / 60000).toFixed(1) : null })) });
  g('recuperacion.json', { estado: hecho('examen100'), ejecuciones: E.map((e) => ({ codigo: e.codigo, ejecuciones: e.ejecuciones, estado: e.estado, motivo: e.motivo })), llamadas_repetidas_sin_costo: suma(lista.map((c) => c.reutilizadas || 0)),
    peticiones_cobradas_dos_veces: Number(await uno(`select count(*) from (select clave from luna_lab.llamadas where estado = 'cobrada' group by 1 having count(*) > 1) x`)), reservas_abandonadas: Number(await uno(`select count(*) from luna_lab.llamadas where estado = 'abandonada'`)) });
  return { estado: Object.fromEntries(['verificacion', 'piloto', 'examen100', 'envio830', 'morla', 'memoria'].map((t) => [t, hecho(t)])), D, usdConv };
}
const costoDe = (u = {}) => { const c = u.prompt_tokens_details?.cached_tokens || 0; return ((((u.prompt_tokens || 0) - c) * TARIFA_OFICIAL.entrada) + c * (TARIFA_OFICIAL.entrada_cache ?? TARIFA_OFICIAL.cache ?? 0) + (u.completion_tokens || 0) * TARIFA_OFICIAL.salida) / 1e6; };

/** Comprobación en producción, solo lectura: permisos del laboratorio y que nada comercial lo menciona. */
export async function verificarProduccion(sql, { guardar = guardarEvid } = {}) {
  const r = (await sql(`select json_build_object(
    'tablas_con_rls', (select json_agg(json_build_object('t', relname, 'rls', relrowsecurity)) from pg_class where relnamespace = 'luna_lab'::regnamespace and relkind = 'r'),
    'lectura_directa', (select json_agg(json_build_object('rol', r, 'puede', has_schema_privilege(r, 'luna_lab', 'usage'))) from unnest(array['anon','authenticated','service_role']) r),
    'funciones', (select json_agg(json_build_object('f', p.oid::regprocedure::text, 'anon', has_function_privilege('anon', p.oid, 'execute'), 'sesion', has_function_privilege('authenticated', p.oid, 'execute'), 'servicio', has_function_privilege('service_role', p.oid, 'execute'))) from pg_proc p where p.pronamespace = 'luna_lab'::regnamespace or p.proname like 'luna\\_lab\\_%'),
    'llaves_hacia_tablas_comerciales', (select count(*) from pg_constraint c where c.contype = 'f' and (c.conrelid::regclass::text like 'luna_lab.%') <> (c.confrelid::regclass::text like 'luna_lab.%')),
    'triggers', (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'luna_lab'::regnamespace and not t.tgisinternal),
    'otras_funciones_que_lo_mencionan', (select coalesce(json_agg(p.proname), '[]') from pg_proc p where p.prosrc ilike '%luna_lab%' and p.pronamespace <> 'luna_lab'::regnamespace and p.proname not like 'luna\\_lab\\_%'),
    'tareas', (select coalesce(json_agg(jobname), '[]') from cron.job where command ilike '%luna_lab%')) r`))[0].r;
  guardar('aislamiento.json', { fuente: 'producción, consulta de solo lectura', ...r });
  return r;
}
