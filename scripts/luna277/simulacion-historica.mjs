// Simulación histórica 2.7 vs 2.7.7 (Repuestos Morla, últimos 30 días).
// SOLO LECTURA: la consulta corre dentro de BEGIN READ ONLY … ROLLBACK por la
// API de administración de Supabase. No escribe nada, no contacta a nadie.
// Resultado (solo números agregados, sin datos personales):
//   docs/evidencias/luna277/simulacion-historica.json
//   docs/evidencias/luna277/comparacion-27-vs-277.json
//   node scripts/luna277/simulacion-historica.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const sql = readFileSync('scripts/luna277/simulacion-historica.sql', 'utf8');
const t0 = Date.now();
const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', {
  method: 'POST',
  headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: `BEGIN READ ONLY;\n${sql}\n;ROLLBACK;` }),
});
const texto = await r.text();
if (!r.ok) {
  console.error('La consulta falló:', texto.slice(0, 1500));
  process.exit(1);
}
const filas = JSON.parse(texto);
const d = filas[0]?.r;
if (!d) {
  console.error('Respuesta sin datos:', texto.slice(0, 500));
  process.exit(1);
}
const ms = Date.now() - t0;
const esp = Object.fromEntries(d.por_espera.map((x) => [x.w, x]));
const e18 = esp[18];

mkdirSync('docs/evidencias/luna277', { recursive: true });
const nota = 'Datos REALES de Repuestos Morla (lectura). Simulación: nadie fue contactado. «Por tiempo» = sin respuesta, sin actividad, sin compra verificada, ventana abierta y teléfono; NO incluye consentimiento. «Con consentimiento real» usa solo consentimientos registrados (hoy: ninguno). Los «volvieron/compraron» son lo que pasó SIN seguimiento, no un efecto de Luna.';
writeFileSync('docs/evidencias/luna277/simulacion-historica.json', JSON.stringify({
  generado: new Date().toISOString(), fuente: 'producción, solo lectura (BEGIN READ ONLY … ROLLBACK)', ms_consulta: ms, nota,
  metodo: {
    deteccion: 'reglas de es_cotizacion_277 (texto o audio con precio, sin teléfonos ni cilindradas, WhatsApp, sin grupos ni chats excluidos, con mensaje previo del cliente, sin avisos automáticos ni seguimientos)',
    momento: 'precio + espera, movido al siguiente horario permitido (lun–sáb 9:00–18:00, pasos de 15 min)',
    punto_en_el_tiempo: 'solo mensajes y facturas con created_at <= momento',
    ventana: 'último mensaje del cliente + 24 h − 60 min de margen',
    duplicados: 'mismo teléfono con otro contacto elegible en los 7 días anteriores',
    limitaciones: ['La identificación del cliente usa la tabla de clientes de hoy.',
      'Las ventas de contado no se pueden atribuir a un cliente: «compra verificada» solo cuenta facturas del cliente identificado.',
      'Los duplicados se aproximan por teléfono y no encadenan.'],
  },
  ...d,
}, null, 2) + '\n');

const fila = (w) => ({
  espera_horas: w, cotizaciones: esp[w].cotizaciones, contactables_por_tiempo: esp[w].contactables_por_tiempo,
  con_consentimiento_real: esp[w].contactables_con_consentimiento_real, ventana_vencida: esp[w].ventana_vencida_sin_respuesta,
  cliente_respondio_antes: esp[w].cliente_respondio_antes, compra_verificada_antes: esp[w].compra_verificada_antes,
  margen_ventana_promedio_min: esp[w].margen_ventana_promedio_min,
});
writeFileSync('docs/evidencias/luna277/comparacion-27-vs-277.json', JSON.stringify({
  generado: new Date().toISOString(), nota,
  v27: {
    fuente: 'solo cotizaciones con ficha automática del CRM; espera 18 h',
    cotizaciones_visibles: d.cotizaciones.con_ficha_27,
    deteccion_minutos_mediana: d.deteccion.v27_ficha_minutos_mediana,
    produccion_real: d.produccion_27_real,
  },
  v277: {
    fuente: 'toda cotización saliente confirmada (Luna o vendedor), detectada en ≤ 5 min; espera vigente 18 h (sin cambios)',
    cotizaciones_visibles: d.cotizaciones.detectadas_277,
    solo_visibles_en_277: d.cotizaciones.sin_ficha_solo_277,
    deteccion_minutos_maximo: d.deteccion.v277_minutos_maximo_por_diseno,
    con_espera_18h: fila(18),
  },
  esperas: [2, 4, 6, 8, 12, 16, 18].map(fila),
  recomendacion_espera: 'Ver docs/CRM_LUNA_ETAPA_2_7_7_AUDITORIA_CODEX.md §22. La espera de producción NO se cambia sin autorización del dueño.',
}, null, 2) + '\n');

console.log(JSON.stringify({ cotizaciones: d.cotizaciones, deteccion: d.deteccion, ms }, null, 1));
console.table(d.por_espera.map((x) => ({ w: x.w, cot: x.cotizaciones, resp: x.cliente_respondio_antes, act: x.actividad_vendedor_antes,
  compra: x.compra_verificada_antes, venc: x.ventana_vencida_sin_respuesta, eleg: x.elegibles_por_tiempo, dup: x.duplicados_evitados,
  cont: x.contactables_por_tiempo, ident: x.contactables_identificados, cons: x.contactables_con_consentimiento_real,
  obs7: x.observables_7d, volv: x.sin_seguimiento_volvieron_7d, compr: x.sin_seguimiento_compraron_7d,
  margen: x.margen_ventana_promedio_min, maxdia: x.max_por_dia })));
console.log(e18 ? 'ok' : 'sin fila 18 h');
