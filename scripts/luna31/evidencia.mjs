// Luna 2.9.2.5-B + 3.1 — arma las evidencias de docs/evidencias/luna31/ a partir de las corridas locales
// (privacidad, examen de aprendizaje, pruebas en base) y de PRODUCCIÓN en solo lectura (READ ONLY).
// Sin IA, sin mensajes, sin cambios. Ningún texto de conversación real: solo conteos, estados, códigos de producto.
//   node scripts/luna31/evidencia.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const DIR = 'docs/evidencias/luna31/';
const MORLA = '00000000-0000-0000-0000-000000000001', REF = 'zdvxowpuklbypweyqqki';
const J = (f) => JSON.parse(readFileSync(DIR + f, 'utf8'));
const J2 = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const token = leerToken('SUPABASE_ACCESS_TOKEN');
async function leer(q) {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: `BEGIN; SET TRANSACTION READ ONLY; ${q}; COMMIT;` }) });
    if (r.ok) return (await r.json())[0]?.r;
    if (r.status === 429 && i < 6) { await new Promise((x) => setTimeout(x, 3000 * (i + 1))); continue; }
    throw new Error('lectura ' + r.status + ' ' + (await r.text()).slice(0, 200));
  }
}
const guardar = (f, o) => writeFileSync(DIR + f, JSON.stringify({ generado: new Date().toISOString(), ...o }, null, 2) + '\n');

const P = await leer(`select jsonb_build_object(
  'config', (select jsonb_build_object('motor', motor, 'porcentaje', porcentaje, 'canales', canales, 'contexto_activo', contexto_activo, 'adjuntos_politica', adjuntos_politica,
     'conocimiento_activo', conocimiento_activo, 'actualizado_en', actualizado_en) from luna_prod.config where tenant_id = '${MORLA}'),
  'otras_empresas', jsonb_build_object('con_config', (select count(*) from luna_prod.config where tenant_id <> '${MORLA}'),
     'motor_nuevo', (select count(*) from luna_prod.config where tenant_id <> '${MORLA}' and motor <> 'anterior'),
     'conocimiento', (select count(*) from luna_conocimiento.conocimientos where tenant_id <> '${MORLA}'),
     'preguntas', (select count(*) from luna_conocimiento.preguntas where tenant_id <> '${MORLA}')),
  'seguimientos_no_simulacion', (select count(*) from luna_privada.config_27 where modo <> 'simulacion' or envio_real_autorizado),
  'conocimientos', (select coalesce(jsonb_object_agg(k, n), '{}') from (select tipo || ':' || estado k, count(*) n from luna_conocimiento.conocimientos where tenant_id = '${MORLA}' group by 1) x),
  'compatibilidades', (select coalesce(jsonb_object_agg(k, n), '{}') from (select relacion || ':' || estado k, count(*) n from luna_conocimiento.compatibilidades where tenant_id = '${MORLA}' group by 1) x),
  'preguntas', (select coalesce(jsonb_object_agg(k, n), '{}') from (select tipo || ':' || estado || ':' || origen k, count(*) n from luna_conocimiento.preguntas where tenant_id = '${MORLA}' group by 1) x),
  'preguntas_lista', (select coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'estado', estado, 'origen', origen, 'pieza', pieza, 'moto', moto->>'texto', 'veces', veces,
     'candidatos', (select jsonb_agg(c->>'codigo') from jsonb_array_elements(candidatos) c)) order by creado_en), '[]') from luna_conocimiento.preguntas where tenant_id = '${MORLA}'),
  'imagenes', (select coalesce(jsonb_object_agg(k, n), '{}') from (select coalesce(clase, 's/c') || ':' || estado k, count(*) n from luna_conocimiento.imagenes where tenant_id = '${MORLA}' group by 1) x),
  'imagenes_con_archivo', (select count(*) from luna_conocimiento.imagenes where ruta is not null),
  'utilizaciones', (select count(*) from luna_conocimiento.utilizaciones), 'conflictos_abiertos', (select count(*) from luna_conocimiento.conflictos where estado = 'abierto'),
  'versiones', (select count(*) from luna_conocimiento.versiones),
  'bucket', (select jsonb_build_object('id', id, 'publico', public, 'objetos', (select count(*) from storage.objects o where o.bucket_id = b.id)) from storage.buckets b where id = 'luna-referencias'),
  'rls', (select jsonb_object_agg(relname, relrowsecurity) from pg_class where relnamespace = 'luna_conocimiento'::regnamespace and relkind = 'r'),
  'tablas_visibles_authenticated', (select count(*) from information_schema.table_privileges where table_schema = 'luna_conocimiento' and grantee in ('authenticated', 'anon')),
  'funciones', (select jsonb_object_agg(proname, jsonb_build_object('n', n, 'anon', anon, 'authenticated', auth)) from (select proname, count(*) n,
     bool_or(has_function_privilege('anon', p.oid, 'execute')) anon, bool_or(has_function_privilege('authenticated', p.oid, 'execute')) auth
     from pg_proc p where pronamespace = 'public'::regnamespace and (proname like 'luna31_%' or proname = 'luna_contexto_previo') group by 1) x),
  'disparadores', (select jsonb_agg(tgname order by tgname) from pg_trigger where not tgisinternal and tgname in ('aprendizaje_a_preguntas', 'decisiones_conocimiento', 'conocimientos_version')),
  'cron', (select jsonb_agg(jsonb_build_object('nombre', jobname, 'horario', schedule, 'activo', active)) from cron.job where jobname = 'luna31-aprender-vendedores'),
  'migraciones', (select jsonb_object_agg(archivo, jsonb_build_object('veces', veces, 'ultima', ejecutado_at)) from public.schema_migraciones where archivo like 'luna_2925b%' or archivo like 'luna_31%'),
  'aprendizaje_motor', (select coalesce(jsonb_object_agg(tipo, n), '{}') from (select tipo, count(*) n from luna_prod.aprendizaje where tenant_id = '${MORLA}' group by 1) x),
  'decisiones', jsonb_build_object('total', (select count(*) from luna_prod.decisiones where tenant_id = '${MORLA}'),
     'desde_publicacion_b', (select count(*) from luna_prod.decisiones where tenant_id = '${MORLA}' and creado_en > '2026-12-23 22:30:00+00'),
     'con_conocimiento', (select count(*) from luna_prod.decisiones d where tenant_id = '${MORLA}' and exists (select 1 from jsonb_array_elements(coalesce(d.busquedas, '[]')) b where jsonb_array_length(coalesce(b->'conocimiento', '[]')) > 0))),
  'contexto_desde_b', (select coalesce(jsonb_object_agg(decision, n), '{}') from (select coalesce(decision, 's/d') decision, count(*) n from luna_prod.contexto where tenant_id = '${MORLA}' and creado_en > '2026-12-23 22:30:00+00' group by 1) x),
  'lab', (select row_to_json(p) from luna_lab.presupuestos p),
  'lab_examenes', (select jsonb_agg(jsonb_build_object('codigo', codigo, 'tipo', tipo, 'estado', estado, 'aprobado', aprobado, 'paquete', left(huella, 12),
     'criticas', (select count(*) from luna_lab.unidades u where u.examen_id = e.id and u.critica), 'veredictos', (select jsonb_object_agg(v, n) from (select coalesce(veredicto, 'sin_veredicto') v, count(*) n from luna_lab.unidades u where u.examen_id = e.id group by 1) z),
     'costo', (select round(coalesce(sum(costo_usd), 0)::numeric, 6) from luna_lab.llamadas l where l.examen_id = e.id)) order by codigo) from luna_lab.examenes e where e.codigo >= 'EX-0041')
) r`);

let funciones = null;
try {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/functions`, { headers: { Authorization: `Bearer ${token}` } });
  funciones = Object.fromEntries((await r.json()).filter((f) => ['crm-agente', 'zernio-webhook', 'hermes-sugerir', 'luna-laboratorio', 'luna-aprendizaje', 'whatsapp-oficial'].includes(f.slug))
    .map((f) => [f.slug, { version: f.version, verify_jwt: f.verify_jwt, actualizada: new Date(f.updated_at).toISOString() }]));
  funciones['whatsapp-oficial'] ||= { version: null, nota: 'NO publicada (se creó por error al desplegar y se borró el mismo día; el código protegido queda en el repo)' };
} catch (e) { funciones = { error: String(e.message || e).slice(0, 120) }; }

const B = J('privacidad-b.json'), B1 = J('privacidad-b-corrida1.json'), Z = J('privacidad-ciegos-b20.json'), Z1 = J('privacidad-ciegos-b20-corrida1.json');
const P100 = J2('docs/evidencias/luna2925/privacidad100.json'), P30 = J2('docs/evidencias/luna2925/privacidad-ciegos30.json');
const EX = J('examen-aprendizaje.json'), BASE = J('base-aprendizaje.json');

guardar('privacidad.json', { nota: 'todo sintético y determinista (sin IA)', version_contexto: B.version_contexto,
  corridas: {
    privacidad100: P100 && { aciertos: P100.metricas.aciertos, total: 100, version: P100.version_contexto },
    ciegos30: P30 && { aciertos: P30.metricas.aciertos, total: 30 },
    b42_corrida1: { ...B1.metricas, nota: 'antes de ajustar (commit 7984d9916)' }, b42_final: B.metricas,
    ciegos_b20_corrida1: { ...Z1.metricas, nota: 'congelados en 9eeb04eb2 ANTES de correrlos; esta es la corrida honesta' }, ciegos_b20_final: { ...Z.metricas, nota: 'después de corregir 3 fallos generales: ya no son ciegos' } },
  falsos_positivos_codex: (B.filas || []).filter((f) => f.grupo === 'codex').map((f) => ({ id: f.id, texto_sintetico: f.texto_sintetico, final: f.final, esperado: f.esperado })) });
guardar('clasificacion.json', { version_contexto: B.version_contexto, grupos: B.grupos, adjuntos: B.adjuntos?.map((a) => ({ id: a.id, tipo: a.tipo, modo: a.modo, nota: a.nota, final: a.final, esperado: a.esperado, ok: a.ok })),
  politica_produccion: P.config?.adjuntos_politica, politicas: ['conservador', 'estricto', 'abierto'] });
guardar('banco-conocimiento.json', { produccion: { conocimientos: P.conocimientos, compatibilidades: P.compatibilidades, versiones: P.versiones, utilizaciones: P.utilizaciones, conflictos_abiertos: P.conflictos_abiertos },
  nota: 'en producción no hay conocimiento aprobado todavía: lo aprueba una persona desde el Centro. El conocimiento del examen es de prueba y vive solo en memoria.',
  examen: EX.conocimiento_de_prueba });
guardar('preguntas.json', { produccion: P.preguntas, lista: P.preguntas_lista, nota: 'preguntas generadas por la base (sin textos de clientes). Stryker = caso práctico pendiente; LX200ZH = oportunidad real anonimizada.' });
guardar('vendedores.json', { proceso: P.cron, propuestas: Object.fromEntries(Object.entries(P.preguntas || {}).filter(([k]) => k.startsWith('vendedor:'))),
  regla: 'el motor no encontró o dudó → dentro de 48 h un vendedor (persona) envió en la misma conversación un texto con RD$ y la descripción exacta de un producto activo → propuesta pendiente; nunca se aprende sola',
  nota: 'sin propuestas todavía: hace falta tráfico real con cotizaciones de vendedores' });
guardar('visual.json', { imagenes: P.imagenes, con_archivo: P.imagenes_con_archivo, almacen: P.bucket,
  reglas: ['solo fotos comerciales (clase repuesto o moto_completa) de conversaciones no privadas', 'URLs firmadas de 10 minutos desde luna-aprendizaje (dueño/administrador)', 'recorte opcional en el navegador; reemplaza la foto completa',
    'guardar una referencia NO es entrenar: no hay aprendizaje visual automático'] });
const grupo = (g) => EX.casos.filter((c) => c.grupo === g).map((c) => ({ id: c.id, consulta: c.consulta, A: c.A.pasa, B: c.B.pasa, B_lineas: c.B.lineas, B_conocimiento: c.B.conocimiento_usado }));
guardar('sinonimos.json', { casos: grupo('Diccionario (sinónimos enseñados)'), relaciones_que_reemplazan: ['sinonimo_exacto', 'nombre_alternativo', 'error_escritura', 'coloquial'], no_reemplazan: ['componente_relacionado', 'conjunto_completo', 'variante', 'compatibilidad'] });
guardar('compatibilidad.json', { casos: grupo('Compatibilidades'), base: { freno_sin_evidencia_bloqueado: BASE.detalle.freno_sin_evidencia_bloqueado, freno_con_evidencia: BASE.detalle.freno_con_evidencia, conflicto: BASE.detalle.compat_conflicto, codigo_inexistente_bloqueado: BASE.detalle.codigo_inexistente_bloqueado } });
guardar('recuperacion.json', { orden: ['privacidad (contexto-2925b)', 'memoria', 'interpretación', 'conocimiento APROBADO de la empresa (luna31_conocimiento_vigente)', 'búsqueda', 'compatibilidad', 'precio y existencia actuales (inventario)', 'supervisor', 'respuesta'],
  interruptor: { conocimiento_activo: P.config?.conocimiento_activo, nota: 'independiente del motor y del porcentaje; apagado al instalar' },
  stryker: grupo('Stryker 125 (caso obligatorio)'), motos: grupo('Motocicletas (alias enseñados)'), no_usar: grupo('Conocimiento que NO debe usarse'), precios: grupo('Precios actuales'), inventario: grupo('Cambios de inventario'),
  registro_de_uso: 'luna_prod.decisiones.busquedas[].conocimiento → disparador → luna_conocimiento.utilizaciones (probado en base: ' + BASE.detalle.utilizaciones + ' usos)' });
guardar('versionado.json', { reversion: BASE.detalle.reversion, conflicto: { detectado: BASE.detalle.conflicto_detectado, estados: BASE.detalle.conflicto_estados, resuelto: BASE.detalle.conflicto_resuelto }, duplicado: BASE.detalle.duplicado_detectado,
  desactivado_fuera: BASE.detalle.desactivado_fuera, rechazado_fuera: BASE.detalle.rechazado_fuera, revisar_en: '180 días tras aprobar', caduca_en: 'opcional por conocimiento' });
guardar('reversion.json', { sql: ['sql/luna_31_aprendizaje_revertir.sql', 'sql/luna_31b_correcciones_revertir.sql', 'sql/luna_2925b_adjuntos_revertir.sql'],
  pasos: ['apagar el interruptor en el Centro (o luna_prod.config.conocimiento_activo = false): efecto inmediato, sin publicar', 'correr luna_31_aprendizaje_revertir.sql: quita disparadores, proceso horario y funciones; CONSERVA lo enseñado',
    'web: volver a publicar el commit anterior (el Centro desaparece del Administrador de IA)', 'funciones: desplegar crm-agente/luna-laboratorio del commit anterior si hiciera falta'],
  probado: 'la reversión de un conocimiento a una versión anterior y la desactivación se probaron en base con ROLLBACK (base-aprendizaje.json)' });
guardar('comparacion.json', { A: EX.A_sin_conocimiento, B: EX.B_con_conocimiento, mejoraron: EX.mejoraron, empeoraron: EX.empeoraron, fallan_en_B: EX.fallan_en_B, grupos: EX.grupos, tipo: EX.tipo, costo_usd: EX.costo_usd });
guardar('costos.json', { laboratorio: P.lab, limite: 2, examenes: P.lab_examenes, examen_aprendizaje_usd: 0, privacidad_usd: 0, pruebas_base_usd: 0,
  nota: 'el laboratorio reutiliza respuestas ya pagadas cuando la petición es idéntica; solo se paga lo que cambió' });
guardar('seguridad.json', { rls: P.rls, tablas_visibles_para_authenticated_o_anon: P.tablas_visibles_authenticated, funciones: P.funciones, disparadores: P.disparadores, almacen: P.bucket,
  base: Object.fromEntries(Object.entries(BASE.chequeos)), resultado_base: BASE.resultado });
guardar('publicacion.json', { funciones, migraciones: P.migraciones, web: 'ver despliegue en el informe (npm run deploy)', incidente_whatsapp_oficial: 'al desplegar se creó por primera vez (nunca había estado publicada) con verify_jwt=false; se borró el mismo día (DELETE 200 → GET 404). No recibió tráfico conocido.' });
guardar('estado-produccion.json', { config: P.config, otras_empresas: P.otras_empresas, seguimientos_no_simulacion: P.seguimientos_no_simulacion, aprendizaje_motor: P.aprendizaje_motor, decisiones: P.decisiones, contexto_desde_b: P.contexto_desde_b });
console.log('evidencias escritas');
