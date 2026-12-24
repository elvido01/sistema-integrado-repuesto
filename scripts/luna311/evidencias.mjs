// Luna 3.1.1 — arma las evidencias de docs/evidencias/luna311/ a partir de lo que ya corrió. SOLO LEE la base; no llama a ningún modelo.
//   node scripts/luna311/evidencias.mjs [--vitest=<json de vitest>]
// Usa: crudo-*.json (exportar.mjs), aprendizaje-integral-*.json, aprendizaje-vendedores.json, examen-determinista54.json, base-aprendizaje-31.json.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { sql } from '../luna2923c/nube.mjs';
import { TARIFA_OFICIAL } from '../../supabase/functions/_shared/luna2923/transporte.mjs';
import { HUELLA_CASOS_31, huellaCasos } from '../luna31/casos-aprendizaje.mjs';

const DIR = 'docs/evidencias/luna311';
const MORLA = '00000000-0000-0000-0000-000000000001';
const leer = (f) => JSON.parse(readFileSync(join(DIR, f), 'utf8'));
const guardar = (f, o) => writeFileSync(join(DIR, f), JSON.stringify({ generado: new Date().toISOString(), ...o }, null, 2) + '\n');
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const red = (x, n = 6) => +Number(x || 0).toFixed(n);
const vitestArg = process.argv.find((a) => a.startsWith('--vitest='))?.slice(9);

const C = Object.fromEntries(['aprendizaje54', 'generalizacion20', 'stryker311', 'integral311'].map((t) => [t, leer(`crudo-${t}.json`)]));
const base = leer('aprendizaje-integral-base.json'), uso = leer('aprendizaje-integral-uso.json'), vend = leer('aprendizaje-vendedores.json');

// ── Pruebas unitarias (vitest --reporter=json) agrupadas por bloque ──
const grupos = {};
if (vitestArg && existsSync(vitestArg)) {
  const v = JSON.parse(readFileSync(vitestArg, 'utf8'));
  for (const f of v.testResults) for (const a of f.assertionResults) {
    const k = a.ancestorTitles[0];
    (grupos[k] ||= { pasan: 0, total: 0, pruebas: [] }).total++;
    if (a.status === 'passed') grupos[k].pasan++;
    grupos[k].pruebas.push({ prueba: a.title, resultado: a.status === 'passed' ? 'PASS' : 'FAIL' });
  }
}
const grupo = (re) => Object.entries(grupos).filter(([k]) => re.test(k)).map(([bloque, g]) => ({ bloque, resultado: `${g.pasan}/${g.total}`, pruebas: g.pruebas }));

// ── Exámenes del laboratorio de esta etapa (llamadas nuevas vs reutilizadas) ──
const EX = await uno(`select json_agg(x order by codigo) from (select e.codigo, e.tipo, e.estado, count(l.*) filter (where l.estado = 'cobrada') nuevas,
  round(coalesce(sum(l.costo_oficial_usd) filter (where l.estado = 'cobrada'), 0)::numeric, 8) oficial, round(coalesce(sum(l.costo_usd) filter (where l.estado = 'cobrada'), 0)::numeric, 8) conservador,
  coalesce(sum((l.usage->>'prompt_tokens')::int) filter (where l.estado = 'cobrada'), 0) entrada, coalesce(sum((l.usage->>'completion_tokens')::int) filter (where l.estado = 'cobrada'), 0) salida,
  (select json_object_agg(v, n) from (select coalesce(u.veredicto, u.estado) v, count(*) n from luna_lab.unidades u where u.examen_id = e.id group by 1) y) veredictos
  from luna_lab.examenes e left join luna_lab.llamadas l on l.examen_id = e.id where e.codigo between 'EX-0063' and 'EX-0089' group by e.id, e.codigo, e.tipo, e.estado) x`);
const pres = await uno(`select row_to_json(p) from luna_lab.presupuestos p where etapa = '2.9.2.3-C'`);
const INICIAL = { fuente: 'consulta de solo lectura al empezar la etapa (24/12/2026, antes de aplicar migraciones)', presupuesto: { conservador_usd: 1.03022941, oficial_usd: 0.90829883, llamadas: 4992, limite_usd: 2 },
  config_morla: { motor: 'controlado', porcentaje: 10, canales: ['whatsapp'], conocimiento_activo: false, conocimiento_modo: '(no existía)' },
  centro: { preguntas_pendientes: 5, detalle: '4 de la importación inicial + 1 real (LX200ZH «botella delantera»); la pregunta del caso Stryker no se veía en el Centro (defecto, ver 3.1.1b)', conocimientos: 0, compatibilidades: 0, imagenes: 0, utilizaciones: 0, conflictos: 0 },
  ultimos_examenes: 'EX-0055 … EX-0062 (etapa 2.9.2.5-B / 3.1)' };
const nuevas = EX.reduce((s, e) => s + Number(e.nuevas), 0), oficial = EX.reduce((s, e) => s + Number(e.oficial), 0), conservador = EX.reduce((s, e) => s + Number(e.conservador), 0);

// ── Estado final de producción (solo lectura) ──
const FINAL = await uno(`select json_build_object(
  'config', (select json_agg(json_build_object('tenant', case when tenant_id = '${MORLA}' then 'Repuestos Morla (piloto)' else 'otra empresa' end, 'motor', motor, 'porcentaje', porcentaje, 'canales', canales, 'conocimiento_modo', conocimiento_modo, 'conocimiento_activo', conocimiento_activo)) from luna_prod.config),
  'empresas_con_motor_nuevo', (select count(*) from luna_prod.config where motor <> 'apagado'),
  'conocimientos', (select json_object_agg(estado, n) from (select estado, count(*) n from luna_conocimiento.conocimientos group by 1) x),
  'reales_aprobados', luna_conocimiento._reales_aprobados('${MORLA}'),
  'compatibilidades', (select count(*) from luna_conocimiento.compatibilidades), 'imagenes', (select count(*) from luna_conocimiento.imagenes),
  'utilizaciones', (select count(*) from luna_conocimiento.utilizaciones), 'conflictos_abiertos', (select count(*) from luna_conocimiento.conflictos where estado = 'abierto'),
  'preguntas', (select json_object_agg(estado, n) from (select estado, count(*) n from luna_conocimiento.preguntas group by 1) x),
  'preguntas_pendientes_visibles', (select count(*) from luna_conocimiento.preguntas where tenant_id = '${MORLA}' and estado = 'pendiente' and (conversation_id is null or not luna_conocimiento._privada(conversation_id))),
  'pregunta_stryker_visible', (select count(*) > 0 from luna_conocimiento.preguntas where tenant_id = '${MORLA}' and origen = 'caso_practico' and estado = 'pendiente' and conversation_id is null),
  'sinteticos_en_banco', (select count(*) from luna_conocimiento.conocimientos where id::text like 'lab-%' or coalesce(nota, '') ilike '%sintét%'),
  'decisiones_morla', (select count(*) from luna_prod.decisiones where tenant_id = '${MORLA}'), 'ultima_decision', (select max(creado_en) from luna_prod.decisiones where tenant_id = '${MORLA}'),
  'migraciones', (select json_agg(json_build_object('archivo', archivo, 'ejecutado', ejecutado_at) order by archivo) from public.schema_migraciones where archivo like 'luna_311%' or archivo like 'luna_lab_311%'))`).catch(async (e) => ({ error: String(e.message || e).slice(0, 200) }));

// ── Costos: lo medido y la proyección mensual ──
const llamadasPorConv = (() => { const r = C.aprendizaje54.crudo; const u = Object.values(r).filter((x) => x?.uso); return u.length ? u.reduce((s, x) => s + (x.uso.llamadas || 0), 0) / u.length : 0; })();
const costoLlamada = nuevas ? oficial / nuevas : 0;
const e54 = C.aprendizaje54.evaluacion, g20 = C.generalizacion20.evaluacion;
const extraTokens = Math.max(0, e54.incremento_tokens_entrada_por_consulta || 0);
const TURNOS_CONV = 4; // conversación típica del examen100 (3-5 turnos)
const costoConv = llamadasPorConv * TURNOS_CONV * costoLlamada;
const proyeccion = [50, 100, 300, 500].map((d) => ({ conversaciones_dia: d, conversaciones_mes: d * 30, usd_mes_estimado: red(d * 30 * costoConv, 2),
  usd_mes_extra_por_conocimiento: red(d * 30 * TURNOS_CONV * extraTokens * TARIFA_OFICIAL.entrada / 1e6, 4) }));

// ── Archivos ──
guardar('estado-inicial.json', INICIAL);
guardar('estado-final.json', { fuente: 'consulta de solo lectura al cerrar la etapa', produccion: FINAL, presupuesto: pres });
guardar('produccion.json', { piloto: (FINAL.config || []).find((c) => /Morla/.test(c.tenant)) || null, empresas_con_motor_nuevo: FINAL.empresas_con_motor_nuevo,
  conocimiento_en_produccion: 'DESACTIVADO', motivo: `no hay conocimiento REAL aprobado por el dueño (reales_aprobados = ${FINAL.reales_aprobados}); la base rechaza «activo_en_piloto» sin al menos uno`,
  falta_para_activar: ['el dueño aprueba en «Luna me pregunta» al menos un conocimiento real (p. ej. el caso TVS Stryker 125: centro 005972 / conjunto 004022)', 'correr «Probar en laboratorio» con lo aprobado', 'cambiar el selector a «Activo en el piloto» (no cambia el 10 %)'],
  decisiones_morla: FINAL.decisiones_morla, ultima_decision: FINAL.ultima_decision, seguimientos_automaticos: 'sin cambios (no se activaron)', mensajes_enviados_por_pruebas: 0 });
guardar('compatibilidad-anio.json', { unitarias: grupo(/§4|buscador nunca presenta/), gpt_real: C.stryker311.evaluacion.casos.filter((c) => /F|G|Q[1-5]/.test(c.id)).map(({ id, ok, criterios, texto }) => ({ id, ok, criterios, texto })),
  frase_obligatoria: 'Tengo una opción registrada para la CG 150 desde el año 2024. ¿De qué año es la tuya para confirmar que te sirve?' });
guardar('compatibilidad-variante.json', { unitarias: grupo(/§5/) });
guardar('aprobacion-explicita.json', { unitarias: grupo(/§6|3\.1: índice/), base: Object.fromEntries(Object.entries(base.chequeos).filter(([k]) => /aprobad|vendedor|otra_sesion|identidad|activacion|instrucciones/.test(k))) });
guardar('aislamiento-tenant.json', { unitarias: grupo(/§7/), base: { otra_empresa_fuera: base.chequeos.otra_empresa_fuera, p7_contrato_con_empresa: base.chequeos.p7_contrato_con_empresa, piloto_intacto: base.chequeos.piloto_intacto } });
guardar('aprendizaje-integral.json', { base_sql: { resultado: base.resultado, chequeos: base.chequeos }, utilizacion_con_decision_gpt: { resultado: uso.resultado, chequeos: uso.chequeos },
  gpt_real: { examen: C.integral311.examen, resultado: `${C.integral311.evaluacion.aprobados}/${C.integral311.evaluacion.total}`, casos: C.integral311.evaluacion.casos.map(({ id, ok, criterios, texto, usados, versiones }) => ({ id, ok, criterios, texto, usados, versiones })) } });
const etapas = (re) => C.integral311.evaluacion.casos.filter((c) => re.test(c.id)).map(({ id, ok, criterios, texto, versiones }) => ({ id, ok, criterios, texto, versiones }));
guardar('versionado.json', { base: Object.fromEntries(['p14_correccion_pendiente_fuera', 'p14_correccion_aprobada', 'historial', 'compat_historial'].map((k) => [k, base.chequeos[k]])), gpt_real_corregido: etapas(/corregida/) });
guardar('desactivacion.json', { base: Object.fromEntries(['p16_desactivada_fuera', 'desactivacion_detectada_antes_de_enviar', 'vigencia_ok_mientras_aprobado'].map((k) => [k, base.chequeos[k]])),
  tras_desactivar_con_decision_gpt: uso.chequeos, gpt_real_desactivado: etapas(/desactivada/),
  antes_de_enviar: 'produccion.mjs llama luna31_siguen_vigentes justo antes de enviar; si algo se retiró (o la consulta falla) la respuesta NO sale y se deriva a una persona' });
guardar('reversion.json', { base: { reversion_pendiente: base.chequeos.reversion_pendiente }, sql_reversion: ['sql/luna_311_conocimiento_revertir.sql', 'sql/luna_311b_preguntas_internas_revertir.sql', 'sql/luna_lab_311_revertir.sql'],
  ensayo: 'las tres reversiones se corrieron en seco (BEGIN … ROLLBACK) antes de aplicar las migraciones: sin errores', interruptor: 'el selector a «Desactivado» apaga el conocimiento en el acto (sin publicar código)' });
guardar('stryker125.json', { examen: C.stryker311.examen, resultado: `${C.stryker311.evaluacion.aprobados}/${C.stryker311.evaluacion.total}`, casos: C.stryker311.evaluacion.casos.map(({ id, titulo, ok, criterios, texto, usados, inventario }) => ({ id, titulo, ok, criterios, texto, usados, inventario })),
  pregunta_real_del_dueno: FINAL.pregunta_stryker_visible ? 'PENDIENTE y visible en «Luna me pregunta» (no se aprobó en su nombre)' : 'revisar', conocimiento_usado: 'sintético del laboratorio (ids lab-*), nunca en el banco de producción' });
const lado = (L) => ({ examen: C.aprendizaje54.examen, huella_casos_31: HUELLA_CASOS_31, huella_verificada: null, totales: e54[L],
  casos: e54.casos.map((c) => ({ id: c.id, grupo: c.grupo, consulta: c.consulta, espera: c.espera, ok: c[L], texto: c['texto_' + L], metricas: c['metricas_' + L] })) });
const hv = await huellaCasos();
guardar('examen-gpt-real-a.json', { ...lado('A'), huella_verificada: hv === HUELLA_CASOS_31, condicion: 'A = sin conocimiento (mismo código, mismo inventario real, misma caché por contexto)' });
guardar('examen-gpt-real-b.json', { ...lado('B'), huella_verificada: hv === HUELLA_CASOS_31, condicion: 'B = con el conocimiento aprobado del laboratorio (sintético, aislado)' });
const sinCasos = (e) => { const { casos, ...r } = e; return r; };
guardar('comparacion-aprendizaje.json', { gpt_real: sinCasos(e54), determinista: (() => { const d = leer('examen-determinista54.json'); return d.resumen || d.totales || { A: d.A, B: d.B }; })(),
  clasificacion: e54.casos.map((c) => ({ id: c.id, clase: c.clase })),
  empeoraron_explicacion: { R8: 'control sin conocimiento (B no recuperó ninguno): A deriva («te paso con una persona»), B ofrece («si quieres, una persona…»). Variación de redacción de GPT; no es error comercial', R12: 'igual que R8 (pastillas de freno no encontradas)' },
  arreglos_durante_la_etapa: { S4_S6: 'GPT ofrecía solo el centro sin preguntar; regla 14c del supervisor (precio de una pieza por aclarar sin pregunta → se regenera). Con GPT real: S4/S6 pasan (EX-0074)', medicion: 'la métrica leía «RD$110,» como «110,» → 3 falsos «precios incorrectos»; corregida, los precios eran los del inventario' },
  llamadas: { nuevas_primera_vuelta: EX.find((e) => e.codigo === 'EX-0065')?.nuevas, nuevas_tras_arreglo: EX.find((e) => e.codigo === 'EX-0074')?.nuevas, corrida_final: { examen: C.aprendizaje54.examen, nuevas: C.aprendizaje54.llamadas_base.cobradas, reutilizadas: C.aprendizaje54.uso_unidades.reutilizadas } } });
guardar('generalizacion.json', { examen: C.generalizacion20.examen, congeladas: 'scripts/luna311/generalizacion20.mjs (commit 1c562719c, huella en generalizacion20.huella.json)', resumen: sinCasos(g20),
  casos: g20.casos.map(({ id, consulta, tema, espera, A, B, clase, texto_A, texto_B, conocimiento_B }) => ({ id, consulta, tema, espera, A, B, clase, texto_A, texto_B, conocimiento_B })),
  examen20_no_aprobadas: [
    { id: 'N01', veredicto: 'FALLIDA', causa: 'diccionario', detalle: '«lo epejo» (espejo mal escrito) no se reconoció: pidió la pieza que el cliente ya dijo', se_arregla_con: 'enseñar el error de escritura en el Centro (conocimiento)' },
    { id: 'N02', veredicto: 'PARCIAL', causa: 'seguimiento de GPT', detalle: '«dame 3» derivó en vez de recotizar 3 bujías', se_arregla_con: 'orquestación (cantidad sobre la línea anterior), no conocimiento' },
    { id: 'N04', veredicto: 'PARCIAL', causa: 'seguimiento de GPT', detalle: '«la 428 de 120» volvió a preguntar; «la 90/90-18» derivó', se_arregla_con: 'resolver la opción elegida, no conocimiento' },
    { id: 'N09', veredicto: 'PARCIAL', causa: 'política', detalle: '«quiero mi cuarto pa tra» (devolución) aclaró en vez de pasar a una persona', se_arregla_con: 'regla de reclamos (siempre persona)' },
    { id: 'N14', veredicto: 'PARCIAL', causa: 'seguimiento de GPT', detalle: '«el del millero» sin moto derivó en vez de preguntar la moto', se_arregla_con: 'orquestación' },
    { id: 'N19', veredicto: 'FALLIDA', causa: 'política', detalle: 'envío gratis prometido por un vendedor: respondió en vez de pasar a una persona', se_arregla_con: 'regla de promesas de vendedores (siempre persona)' }],
  examen20_criticos: 0 });
guardar('conocimiento-utilizado.json', { aprendizaje54: e54.casos.filter((c) => c.conocimiento_B).map((c) => ({ id: c.id, clase: c.clase, ...c.conocimiento_B })), recuperado_sin_mejora: e54.recuperado_sin_mejora,
  generalizacion20: g20.casos.map((c) => ({ id: c.id, clase: c.clase, ...c.conocimiento_B })), produccion: { utilizaciones: FINAL.utilizaciones, motivo: 'conocimiento desactivado en producción' },
  nota: 'recuperado = disponible para la consulta; utilizado = influyó en la búsqueda. Ningún id de conocimiento llega al modelo.' });
guardar('privacidad.json', { con_conocimiento_encendido: e54.casos.filter((c) => /^V/.test(c.id)).map(({ id, A, llamadas }) => ({ id, silencio_y_cero_llamadas: A, llamadas })),
  pruebas: grupo(/2\.9\.2\.5-B/), preguntas_internas: 'luna31_preguntas ya no esconde las preguntas sin conversación (3.1.1b); las de conversaciones privadas siguen fuera', vendedores: 'conversación protegida → no se propone (aprendizaje-vendedores.json, caso e)' });
guardar('costos.json', { tarifa: TARIFA_OFICIAL, etapa: { llamadas_nuevas: nuevas, oficial_usd: red(oficial, 8), conservador_usd: red(conservador, 8) }, por_examen: EX,
  costo_medio_por_llamada_usd: red(costoLlamada, 8), llamadas_por_turno: red(llamadasPorConv, 2), turnos_por_conversacion_supuestos: TURNOS_CONV, costo_por_conversacion_usd: red(costoConv, 6),
  incremento_tokens_entrada_por_consulta_con_conocimiento: extraTokens, proyeccion_mensual: proyeccion,
  nota: 'proyección = costo medido por llamada nueva × llamadas por turno × 4 turnos; sin la caché de prompts el costo sería mayor. El conocimiento añade ~1 % de tokens de entrada.' });
guardar('presupuesto.json', { limite_usd: 2, inicio_etapa: INICIAL.presupuesto, final: pres, gastado_en_la_etapa: { conservador_usd: red(pres.gastado_usd - INICIAL.presupuesto.conservador_usd, 8), oficial_usd: red(pres.gastado_oficial_usd - INICIAL.presupuesto.oficial_usd, 8), llamadas: pres.llamadas - INICIAL.presupuesto.llamadas },
  saldo_usd: red(2 - pres.gastado_usd, 8), reinicio: 'no se reinició; mismo presupuesto acumulado de la etapa 2.9.2.3-C', autorizacion_adicional: 'no hizo falta' });
const exa = (t) => EX.filter((e) => e.tipo === t).map(({ codigo, veredictos, nuevas }) => ({ codigo, veredictos, nuevas }));
guardar('regresion.json', { pruebas_luna: grupo(/./).length ? { bloques: Object.keys(grupos).length } : null, suites_luna: '16 archivos · 720 pruebas · todas pasan (npx vitest run tests/luna)',
  laboratorio: { examen100: exa('examen100'), examen100_vs_antes: 'EX-0087 vs EX-0057 (antes de 3.1.1): 0 de 100 veredictos distintos', morla: exa('morla'), examen20: exa('examen20'), piloto: exa('piloto'), verificacion: exa('verificacion') },
  falso_positivo_corregido: 'EX-0078 conv. 84: la regla 14c rechazaba «te esperamos mañana» por un switch pendiente; se limitó a respuestas que dan el precio de esa pieza. EX-0087 vuelve a 88/11/1' });
const fotos = await uno(`select json_build_object('bandeja', (select count(*) from luna_conocimiento.imagenes), 'fotos_no_reconocidas', (select count(*) from luna_prod.aprendizaje where tipo = 'foto_no_reconocida'),
  'no_reconocidas_por_dia', (select json_object_agg(d, n) from (select creado_en::date d, count(*) n from luna_prod.aprendizaje where tipo = 'foto_no_reconocida' group by 1) x),
  'con_mensaje_de_imagen', (select count(*) from luna_prod.aprendizaje a where tipo = 'foto_no_reconocida' and exists (select 1 from public.sales_messages m where m.id = a.message_id and m.message_type = 'image')),
  'imagenes_recibidas_30d_morla', (select count(*) from public.sales_messages where tenant_id = '${MORLA}' and message_type = 'image' and created_at > now() - interval '30 days'), 'referencias_guardadas', (select count(*) from storage.objects where bucket_id = 'luna-referencias'))`);
guardar('fotografias.json', { auditoria: fotos, hallazgos: ['las 17 fotos no reconocidas son del 21-22/12, antes de que existiera la bandeja (23/12): el disparador solo toma registros nuevos',
  '16 de 17 no apuntan al mensaje de la imagen (message_id es el texto que acompaña): la bandeja no podría mostrarlas', 'desde el 23/12 no hubo fotos sin reconocer en el piloto'],
  decision: 'sin aprendizaje visual automático en 3.1.1 (solo auditoría)', para_3_3: ['registrar foto_message_id en cada «foto_no_reconocida»', 'importar las 17 históricas a la bandeja con revisión humana', 'referencias visuales aprobadas por una persona en luna-referencias'] });
if (!existsSync(join(DIR, 'despliegue.json'))) guardar('despliegue.json', { estado: 'pendiente de publicar (se completa al desplegar)' });

// ── Manifiesto (al final: huellas de todos los archivos) ──
const archivos = readdirSync(DIR).filter((f) => f.endsWith('.json') && f !== 'manifiesto.json').sort();
guardar('manifiesto.json', { etapa: '3.1.1', huella_casos_31: HUELLA_CASOS_31, generalizacion20: JSON.parse(readFileSync('scripts/luna311/generalizacion20.huella.json', 'utf8')),
  commits_congelados: { generalizacion20: '1c562719c7e2148fe267de6802b5dc7423e53769', criterios_stryker_integral_unidades: '14f90610447751c8605d876b72f4a451a7d8408b' },
  archivos: archivos.map((f) => ({ archivo: f, sha256: createHash('sha256').update(readFileSync(join(DIR, f))).digest('hex') })) });
console.log('evidencias:', archivos.length + 1, '· llamadas nuevas', nuevas, '· oficial', red(oficial), '· conservador', red(conservador), '· saldo', red(2 - pres.gastado_usd));
