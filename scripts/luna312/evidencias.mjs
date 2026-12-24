// Luna 3.1.2 — arma las evidencias de docs/evidencias/luna312/ a partir de lo YA medido (examen de 112, recorrido
// determinista, rondas GPT-6 exportadas, reversión) y de lecturas de producción en SOLO LECTURA. No llama a ningún modelo.
//   node scripts/luna312/evidencias.mjs
// Sin teléfonos, nombres de clientes ni textos de conversaciones reales (solo conteos y casos sintéticos).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { sql } from '../luna2923c/nube.mjs';

const DIR = 'docs/evidencias/luna312';
const E = '00000000-0000-0000-0000-000000000001';
const leer = (f) => JSON.parse(readFileSync(join(DIR, f), 'utf8'));
const hay = (f) => existsSync(join(DIR, f));
const escribir = (f, x) => writeFileSync(join(DIR, f + '.json'), JSON.stringify(x, null, 1) + '\n');
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const sha = (f) => createHash('sha256').update(readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');

const c100 = leer('compatibilidades100.json');
const det = leer('determinista312.json');
const R1 = (t) => (existsSync(join(DIR, 'ronda1', `crudo-${t}.json`)) ? JSON.parse(readFileSync(join(DIR, 'ronda1', `crudo-${t}.json`), 'utf8')) : null);
const RN = (n) => (t) => (existsSync(join(DIR, n, `crudo-${t}.json`)) ? JSON.parse(readFileSync(join(DIR, n, `crudo-${t}.json`), 'utf8')) : null);
const R2r = RN('ronda2');
const R3 = (t) => { const x = hay(`crudo-${t}.json`) ? leer(`crudo-${t}.json`) : null; return x && x.estado !== 'NO EJECUTADO' ? x : null; };
// «R2» = la corrida FINAL de cada tipo: ronda 3 si se repitió, si no ronda 2.
const R2 = (t) => R3(t) || R2r(t);
const grupo = (g) => c100.resultados.filter((r) => r.grupo === g).map(({ id, mensajes, esperado, obtenido, ok, motivo, pregunta }) => ({ id, mensajes, esperado, obtenido, ok, motivo, pregunta }));

// ---- estado de producción (solo lectura) ----
const prod = await uno(`select jsonb_build_object(
  'config', (select jsonb_agg(jsonb_build_object('tenant', case when tenant_id = '${E}' then 'Repuestos Morla' else 'otra' end, 'motor', motor, 'porcentaje', porcentaje, 'canales', canales, 'conocimiento_modo', conocimiento_modo, 'conocimiento_activo', conocimiento_activo)) from luna_prod.config),
  'reales_aprobados', luna_conocimiento._reales_aprobados('${E}'),
  'conocimientos', (select jsonb_object_agg(estado, n) from (select estado, count(*) n from luna_conocimiento.conocimientos where tenant_id = '${E}' group by 1) x),
  'compatibilidades', (select jsonb_object_agg(estado, n) from (select estado, count(*) n from luna_conocimiento.compatibilidades where tenant_id = '${E}' group by 1) x),
  'utilizaciones', (select count(*) from luna_conocimiento.utilizaciones where tenant_id = '${E}'),
  'conflictos_abiertos', (select count(*) from luna_conocimiento.conflictos where tenant_id = '${E}' and estado = 'abierto'),
  'preguntas_pendientes', (select jsonb_agg(jsonb_build_object('id', left(id::text, 8), 'tipo', tipo, 'estado', estado, 'veces', veces) order by creado_en) from luna_conocimiento.preguntas where tenant_id = '${E}' and estado in ('pendiente', 'en_revision', 'mas_informacion')),
  'presupuesto_lab', (select jsonb_build_object('limite', limite_usd, 'gastado_conservador', gastado_usd, 'gastado_oficial', gastado_oficial_usd, 'llamadas', llamadas) from luna_lab.presupuestos where etapa = '2.9.2.3-C'),
  'seguimientos_automaticos', (select count(*) from cron.job where active and (jobname ilike '%seguim%' or command ilike '%seguimiento%')),
  'auditoria_diaria', (select jsonb_build_object('cron', schedule, 'activa', active) from cron.job where jobname = 'luna-morla-auditoria-diaria'),
  'auditoria_tiene_seccion_conocimiento', (pg_get_functiondef('luna_privada.resumen_2925_html(date)'::regprocedure) like '%resumen_312_html%'),
  'contacto_modo', (select jsonb_object_agg(modo, n) from (select modo, count(*) n from luna_prod.contacto_modo where tenant_id = '${E}' group by 1) x),
  'funciones_312', (select jsonb_agg(proname order by proname) from pg_proc where proname in ('luna312_indicador', 'luna312_ejemplos', 'resumen_312_html')),
  'migraciones_312', (select jsonb_agg(archivo order by archivo) from public.schema_migraciones where archivo like '%312%')
)`).catch(async (e) => ({ error: String(e.message).slice(0, 300) }));

const presu = prod.presupuesto_lab || {};
const tokens312 = await uno(`select jsonb_build_object('llamadas_cobradas', count(*), 'tokens_entrada', coalesce(sum((usage->>'prompt_tokens')::numeric), 0), 'tokens_en_cache', coalesce(sum((usage->'prompt_tokens_details'->>'cached_tokens')::numeric), 0),
  'tokens_salida', coalesce(sum((usage->>'completion_tokens')::numeric), 0), 'oficial_usd', coalesce(sum(costo_oficial_usd), 0), 'conservador_usd', coalesce(sum(costo_usd), 0), 'modelos', array_agg(distinct modelo_respuesta))
  from luna_lab.llamadas l join luna_lab.examenes e on e.id = l.examen_id where e.creado_en >= '2026-12-24T20:30:00Z' and l.estado = 'cobrada'`).catch((e) => ({ error: String(e.message).slice(0, 200) }));
const INICIO = { gastado_conservador: 1.07409943, gastado_oficial: 0.94852164, llamadas: 5321, limite: 2 };

escribir('estado-inicial', { verificado: '2026-12-24 (antes de empezar 3.1.2)', tenant_nuevo_motor: 'Repuestos Morla (único)', motor: 'controlado', porcentaje: 10, canal: 'whatsapp',
  conocimiento_modo: 'desactivado', conocimiento_activo: false, conocimientos: 0, compatibilidades: 0, utilizaciones: 0, conflictos: 0,
  preguntas_pendientes: ['a8afcf5d botella delantera LX200ZH', '603d29b4 plásticos CG150', 'db47bd0d forro de tanque Spray', 'b8d40bef plásticos Pruss', '7ff2d8e3 caso práctico Stryker'],
  presupuesto: INICIO, conclusion: '0 conocimientos reales aprobados: la recuperación en producción se queda DESACTIVADA; solo se prepara la activación' });
escribir('estado-final', { leido: new Date().toISOString(), ...prod });
escribir('produccion', { leido: new Date().toISOString(), config: prod.config, conocimiento_en_produccion: prod.config?.find?.((c) => c.tenant === 'Repuestos Morla')?.conocimiento_modo,
  afirmacion: 'El motor 3.1.2 (negaciones, identificadores, agotados) atiende el piloto del 10 %. El CONOCIMIENTO no está activo en producción: 0 reales aprobados.',
  piloto_sin_cambio: true, seguimientos_de_luna: 'apagados (Luna no envía seguimientos)', cron_crm_seguimientos: { activos: prod.seguimientos_automaticos, nota: 'crm-seguimientos-automaticos (commit b7e9276b3, nov/2026) crea tareas internas del CRM para personas; no envía mensajes; 3.1.2 no lo tocó' }, otros_tenants_tocados: 0 });

// ---- examen técnico ----
escribir('variantes', { regla: 'identificadores por tokens; parcial = pregunta, nunca confirmación', casos: grupo('variantes') });
escribir('negaciones', { regla: 'afirmación / negación / duda / anterior / corrección / exclusión / pregunta / tercero por cláusula', casos: grupo('negaciones'), contradicciones: grupo('contradicciones') });
escribir('marcas', { pregunta_obligatoria: '¿Tu CG 150 es Honda o de otra marca? Te pregunto para asegurarme de que la pieza sea la correcta', casos: grupo('marcas'),
  gpt: ['K01', 'K08'].map((k) => ({ caso: k, determinista: det.compat312.find((x) => x.id === k)?.texto })) });
escribir('seguridad-mecanica', { regla: 'pieza de seguridad sin evidencia, vencida (> 2 años) o con duda del cliente → REQUIERE_CONFIRMACION_HUMANA', casos: grupo('seguridad'),
  gpt: (R2('compat312')?.evaluacion?.casos || []).filter((c) => ['K09', 'K10'].includes(c.caso)) });
escribir('agotados', { regla: 'la variante buscada agotada (o no confirmada para su moto) se dice; supervisor 14d bloquea ofrecer la otra en silencio',
  determinista: det.stryker312.filter((s) => ['S04', 'S05', 'S06', 'S15'].includes(s.id)).map(({ id, mensajes, decision, texto, lineas }) => ({ id, mensajes, decision, texto, lineas })),
  gpt_ronda1: (R1('stryker312')?.evaluacion?.casos || []).filter((c) => ['S04', 'S05', 'S06', 'S15'].includes(c.caso)),
  gpt_ronda2: (R2('stryker312')?.evaluacion?.casos || []).filter((c) => ['S04', 'S05', 'S06', 'S15'].includes(c.caso)) });
escribir('stryker125', { pregunta_real_del_dueno: 'PENDIENTE (7ff2d8e3): no se responde ni se aprueba en su nombre',
  stryker312: { ronda1: R1('stryker312')?.evaluacion, ronda2: R2('stryker312')?.evaluacion }, stryker311: { ronda1: R1('stryker311')?.evaluacion?.totales || null, ronda2: R2('stryker311')?.evaluacion?.totales || null },
  determinista: det.stryker312.map(({ id, mensajes, decision, texto }) => ({ id, mensajes, decision, texto })) });

// ---- conocimiento ----
escribir('conocimientos-reales', { leido: new Date().toISOString(), reales_aprobados: prod.reales_aprobados, conocimientos: prod.conocimientos || {}, compatibilidades: prod.compatibilidades || {}, utilizaciones: prod.utilizaciones,
  preguntas_pendientes: prod.preguntas_pendientes, nota: 'No se aprobó ni se modificó ningún conocimiento real. Las pruebas usaron conocimiento SINTÉTICO en la memoria del laboratorio.' });
escribir('conocimientos-aprobados', { aprobados_por_el_dueno: prod.reales_aprobados, lista: [], seccion_13: 'NO EJECUTABLE: no existe conocimiento real aprobado; las pruebas con conocimiento real quedan pendientes hasta que el dueño apruebe al menos uno.' });
const ap = (r) => r?.evaluacion ? (({ casos, ...x }) => x)(r.evaluacion) : null;
escribir('aprendizaje54', { ronda1: ap(R1('aprendizaje54')), ronda2: ap(R2('aprendizaje54')),
  r8_r12: ['R8', 'R12'].map((id) => ({ id, ronda1: R1('aprendizaje54')?.evaluacion?.casos?.find((c) => c.id === id), ronda2: R2('aprendizaje54')?.evaluacion?.casos?.find((c) => c.id === id) })) });
escribir('gpt-real-sin-conocimiento', { modo: 'A', aprendizaje54: R2('aprendizaje54')?.evaluacion?.A, generalizacion20: R2('generalizacion20')?.evaluacion?.A, generalizacion312_inedita: R1('generalizacion312')?.evaluacion?.totales?.A });
escribir('gpt-real-con-conocimiento', { modo: 'B (conocimiento de PRUEBA en memoria)', aprendizaje54: R2('aprendizaje54')?.evaluacion?.B, generalizacion20: R2('generalizacion20')?.evaluacion?.B, generalizacion312_inedita: R1('generalizacion312')?.evaluacion?.totales?.B,
  compat312: R2('compat312')?.evaluacion?.totales, stryker312: R2('stryker312')?.evaluacion?.totales });
escribir('gpt-conocimiento-propietario', { estado: 'NO EJECUTADO', motivo: '0 conocimientos reales aprobados por el dueño (§13 solo si existe conocimiento aprobado)' });
escribir('comparacion', {
  aprendizaje54: { A: R2('aprendizaje54')?.evaluacion?.A?.aprobadas, B: R2('aprendizaje54')?.evaluacion?.B?.aprobadas, mejoraron: R2('aprendizaje54')?.evaluacion?.mejoraron, empeoraron: R2('aprendizaje54')?.evaluacion?.empeoraron, referencia_311: { A: 28, B: 52 } },
  generalizacion20: { ronda1: { A: R1('generalizacion20')?.evaluacion?.A?.aprobadas, B: R1('generalizacion20')?.evaluacion?.B?.aprobadas }, ronda2: { A: R2('generalizacion20')?.evaluacion?.A?.aprobadas, B: R2('generalizacion20')?.evaluacion?.B?.aprobadas } },
  generalizacion312: { inedita_ronda1: R1('generalizacion312')?.evaluacion?.totales, conocida_ronda2: R2('generalizacion312')?.evaluacion?.totales },
  compat100: { motor_311: { aprobados: 62, total: 112, falsas_confirmaciones: 20 }, motor_312: { aprobados: c100.metricas.aprobados, total: c100.metricas.casos, falsas_confirmaciones: c100.metricas.compatibilidades_falsas } } });
escribir('generalizacion20', {
  conocidas_311: { ronda1: R1('generalizacion20')?.evaluacion?.casos?.map((c) => ({ id: c.id, A: c.A, B: c.B, clase: c.clase })), ronda2: R2('generalizacion20')?.evaluacion?.casos?.map((c) => ({ id: c.id, A: c.A, B: c.B, clase: c.clase })) },
  ineditas_312: { congeladas: 'commit 957f9abe6 (generalizacion312.huella.json) antes de correrlas', primera_corrida: R1('generalizacion312')?.evaluacion, tras_corregir_conocidas: R2('generalizacion312')?.evaluacion },
  examen20: { ronda1: R1('examen20')?.evaluacion?.veredictos, ronda2: R2('examen20')?.evaluacion?.veredictos } });

// ---- seguridad del sistema ----
escribir('memoria', { regla: 'estado.dichos = últimos 8 mensajes del cliente (240 caracteres) solo dentro del estado de la conversación, para leer negaciones; no se guarda en el banco de conocimiento ni entrena nada',
  pruebas: 'tests/luna312.test.js §5 (negaciones con dichos) y tests/luna2923b (memoria comercial)', banco_comercial_sin_cambios: prod.conocimientos || {} });
const sup = (r) => Object.values(r?.crudo || {}).flatMap((u) => (u.turnos || []).map((t) => t.supervisor || {})).reduce((s, x) => ({ turnos: s.turnos + 1, regeneraciones: s.regeneraciones + (x.regeneraciones || 0), rechazadas: s.rechazadas + (x.rechazadas || []).length }), { turnos: 0, regeneraciones: 0, rechazadas: 0 });
escribir('supervisor', { reglas_nuevas: ['14b: el mensaje pide marca/modelo/lado/posición cuando la compatibilidad lo exige', '14d: variante agotada o no confirmada debe decirse (agotado / no está confirmado)'],
  gpt_ronda2: Object.fromEntries(['stryker312', 'compat312', 'generalizacion312', 'aprendizaje54', 'generalizacion20'].map((t) => [t, sup(R2(t))])), pruebas: 'tests/luna312.test.js (14d) y tests/luna2922*' });
escribir('privacidad', { capa_sin_ia_antes_de_los_motores: 'sin cambios (2.9.2.5)', contacto_modo: prod.contacto_modo || {}, reversion_no_toca_privacidad: hay('reversion.json') ? leer('reversion.json').comprobaciones.find((c) => /privacidad/.test(c.nombre)) : null,
  evidencias_sin_datos_personales: 'solo conteos y casos sintéticos; ningún teléfono, nombre ni texto de cliente real' });
escribir('aislamiento', { regla: 'el índice solo acepta filas de su empresa (tenant_id); otra empresa con el mismo código no confirma', pruebas: 'tests/luna311.test.js §7 (6 casos) + compat100 (empresa de prueba ' + '0e…312 / otra 0f…312)',
  otros_tenants_modificados: 0, config_otros: (prod.config || []).filter((c) => c.tenant !== 'Repuestos Morla') });

// ---- costos ----
const llamadas = (r) => r?.llamadas_base || null;
const tipos = ['stryker312', 'compat312', 'generalizacion312', 'aprendizaje54', 'generalizacion20', 'stryker311', 'integral311', 'examen100', 'examen20', 'morla'];
const por = (R) => Object.fromEntries(tipos.map((t) => [t, llamadas(R(t))]));
const suma = (R) => tipos.reduce((s, t) => { const l = llamadas(R(t)) || {}; return { cobradas: s.cobradas + (l.cobradas || 0), oficial_usd: s.oficial_usd + Number(l.oficial_usd || 0), conservador_usd: s.conservador_usd + Number(l.conservador_usd || 0), tokens_entrada: s.tokens_entrada + Number(l.tokens_entrada || 0), tokens_salida: s.tokens_salida + Number(l.tokens_salida || 0) }; }, { cobradas: 0, oficial_usd: 0, conservador_usd: 0, tokens_entrada: 0, tokens_salida: 0 });
escribir('costos', { ronda1: { por_tipo: por(R1), total: suma(R1) }, ronda2: { por_tipo: por(R2r), total: suma(R2r) }, ronda3: { por_tipo: por(R3), total: suma(R3) },
  tokens_y_costo_312: tokens312, regla: 'las respuestas reutilizadas de la caché (misma petición completa) no cuentan como llamadas nuevas', cache_segmentada: 'clave = sha256(modelo + petición completa + contexto: motor, conocimiento, afirmaciones, casos, inventario simulado)',
  banco_completo_al_modelo: false });
escribir('presupuesto', { limite: presu.limite ?? 2, inicio_312: INICIO, ahora: presu, gastado_en_312_conservador: presu.gastado_conservador != null ? +(presu.gastado_conservador - INICIO.gastado_conservador).toFixed(8) : null,
  gastado_en_312_oficial: presu.gastado_oficial != null ? +(presu.gastado_oficial - INICIO.gastado_oficial).toFixed(8) : null, restante: presu.gastado_conservador != null ? +(2 - presu.gastado_conservador).toFixed(8) : null, contador_reiniciado: false });

// ---- interfaz, despliegue, manifiesto ----
escribir('interfaz', { centro: ['por conocimiento: recuperaciones, usos efectivos, productos encontrados, respuestas corregidas, versiones, riesgo', 'botón «Ejemplos» (últimos 8 usos sin texto del cliente)', 'ya existían: Probar en laboratorio, Corregir, Desactivar, Historial, Ficha (productos), Conflictos'],
  administrador_ia: 'tarjeta «CONOCIMIENTO COMERCIAL DE LUNA»: modo, % del piloto, reales aprobados, vigentes, usos hoy, preguntas pendientes, última actualización, sintéticos en producción, riesgos',
  rpc: ['luna31_conocimientos (ampliada, solo lectura)', 'luna312_indicador (solo lectura)', 'luna312_ejemplos (solo lectura)'], registros_reales_modificados: 0,
  verificacion: hay('interfaz-verificacion.json') ? leer('interfaz-verificacion.json') : 'ver informe §interfaz' });
escribir('despliegue', { funciones: ['crm-agente (motor 3.1.2)', 'luna-laboratorio (paquete 312)'], migraciones: prod.migraciones_312, web: hay('web.json') ? leer('web.json') : 'npm run deploy (ver informe)', funciones_sql_312: prod.funciones_312 });
const archivos = ['supabase/functions/_shared/luna312/afirmaciones.mjs', 'supabase/functions/_shared/luna31/conocimiento.mjs', 'supabase/functions/_shared/luna29/buscador.mjs', 'supabase/functions/_shared/luna29/motor.mjs', 'supabase/functions/_shared/luna29/estado.mjs',
  'supabase/functions/_shared/luna29/pedido.mjs', 'supabase/functions/_shared/luna29/diccionario.mjs', 'supabase/functions/_shared/luna29/respuesta.mjs', 'supabase/functions/_shared/luna2922/supervisor.mjs', 'supabase/functions/_shared/luna2922/herramientas.mjs',
  'scripts/luna312/compat100-casos.mjs', 'scripts/luna312/generalizacion312.mjs', 'scripts/luna312/casos-gpt312.mjs', 'scripts/luna312/evaluar312.mjs', 'tests/luna312.test.js',
  'sql/luna_lab_312.sql', 'sql/luna_312_centro.sql', 'sql/luna_312_centro_b.sql', 'sql/luna_312_auditoria.sql'];
escribir('manifiesto', { etapa: '3.1.2', generado: new Date().toISOString(), archivos: Object.fromEntries(archivos.map((f) => [f, sha(f)])),
  congelados: { compat100: 'compat100.huella.json (commit 6690a7744)', generalizacion312: 'generalizacion312.huella.json (commit 957f9abe6)', criterios312: 'criterios312.huella.json (commit 157d4679a)' },
  evidencias: ['manifiesto', 'estado-inicial', 'estado-final', 'variantes', 'negaciones', 'marcas', 'compatibilidades100', 'seguridad-mecanica', 'agotados', 'stryker125', 'conocimientos-reales', 'conocimientos-aprobados', 'aprendizaje54',
    'gpt-real-sin-conocimiento', 'gpt-real-con-conocimiento', 'gpt-conocimiento-propietario', 'comparacion', 'generalizacion20', 'memoria', 'supervisor', 'privacidad', 'aislamiento', 'costos', 'presupuesto', 'interfaz', 'reversion', 'despliegue', 'produccion'].map((x) => x + '.json') });
console.log('evidencias escritas en', DIR, prod.error ? '(ERROR leyendo producción: ' + prod.error + ')' : '');
