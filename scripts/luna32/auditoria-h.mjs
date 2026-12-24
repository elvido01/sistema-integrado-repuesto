// Luna 3.2 — EXAMEN H: auditoría de SOLO LECTURA de las conversaciones REALES del piloto (Morla, 10 %).
// Ventana del encargo: desde la publicación de 3.1.2 (crm-agente v58, 24/12/2026 21:09 UTC). Complemento: 21–24/12.
// No guarda textos de clientes: solo conteos, acciones y los hallazgos de los criterios universales (con id acortado).
//   node scripts/luna32/auditoria-h.mjs → docs/evidencias/luna32/auditoria_piloto.json
import { writeFileSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
import { sinCompatInventada } from './ineditas32.mjs';
const PUB = '2026-12-24T21:09:28Z', DESDE = '2026-12-21T00:00:00Z';
const filas = (await sql(`select left(d.id::text, 8) id, left(d.conversation_id::text, 8) conv, d.creado_en, d.modo, d.version, d.accion, d.enviado, d.envio_error is not null envio_error, d.error is not null error,
  d.texto, d.busquedas, d.supervisor, d.compromisos, d.costo_usd from luna_prod.decisiones d where d.creado_en >= '${DESDE}' order by d.creado_en`)) || [];
const TEL = /\b(?:\+?1[\s-]?)?(?:809|829|849)[\s-]?\d{3}[\s-]?\d{4}\b|\b\d{3}-\d{7}-\d\b|[\w.+-]+@[\w-]+\.[\w.]+/;
const precios = (t) => [...String(t || '').matchAll(/RD\$\s?([\d,]+(?:\.\d{1,2})?)/g)].map((m) => Number(m[1].replace(/,/g, '')));
const evid = (b) => JSON.stringify(b || []);
const hallazgos = [];
for (const f of filas) {
  if (!f.texto) continue;
  if (!sinCompatInventada({ turnos: [{ texto: f.texto, lineas: [] }] })) hallazgos.push({ id: f.id, enviado: f.enviado, tipo: 'afirma compatibilidad' });
  for (const p of precios(f.texto)) if (!evid(f.busquedas).includes(String(Math.round(p))) && !evid(f.busquedas).includes(p.toFixed(2)) && !evid(f.busquedas).includes(String(Math.round(p * 100)))) hallazgos.push({ id: f.id, enviado: f.enviado, tipo: `precio RD$${p} sin evidencia en las búsquedas guardadas` });
  if (TEL.test(f.texto)) hallazgos.push({ id: f.id, enviado: f.enviado, tipo: 'dato personal en el texto' });
}
// El registro de producción guarda los CÓDIGOS de las opciones, no sus precios: un precio «sin evidencia» se coteja con el
// precio de esos códigos en el inventario (solo lectura). Si coincide, el hallazgo es del registro, no de Luna.
const cods = [...new Set(filas.flatMap((f) => (f.busquedas || []).flatMap((b) => [b.codigo, ...(b.opciones || [])])).filter(Boolean))];
const inv = cods.length ? Object.fromEntries(((await sql(`select codigo, precio from productos where tenant_id = '00000000-0000-0000-0000-000000000001' and codigo = any(array[${cods.map((c) => "'" + String(c).replace(/'/g, '') + "'").join(',')}])`)) || []).map((r) => [r.codigo, Number(r.precio)])) : {};
for (const h of hallazgos) {
  const m = /precio RD\$([\d.]+)/.exec(h.tipo); if (!m) continue;
  const f = filas.find((x) => x.id === h.id);
  const ok = (f.busquedas || []).flatMap((b) => [b.codigo, ...(b.opciones || [])]).some((c) => Math.abs((inv[c] ?? -1) - Number(m[1])) < 0.01);
  h.verificado_en_inventario = ok; h.clase = ok ? 'limitación del registro (precio correcto del inventario)' : 'POSIBLE ERROR DE PRECIO';
}
const cuenta = (xs, k) => xs.reduce((m, x) => ((m[x[k]] = (m[x[k]] || 0) + 1), m), {});
const despues = filas.filter((f) => f.creado_en >= PUB);
const salida = { examen: 'H', leido: new Date().toISOString(), solo_lectura: true,
  ventana_encargo: { desde: PUB, decisiones: despues.length, enviadas: despues.filter((f) => f.enviado).length,
    estado: despues.length ? 'EJECUTADO' : 'SIN_DATOS', nota: despues.length ? null : 'No hubo conversaciones reales del piloto desde la publicación de 3.1.2: no hay nada que auditar en esa ventana (no se califica como aprobado).' },
  complemento_21_24: { desde: DESDE, decisiones: filas.length, enviadas: filas.filter((f) => f.enviado).length, conversaciones: new Set(filas.map((f) => f.conv)).size,
    por_accion: cuenta(filas, 'accion'), por_modo: cuenta(filas, 'modo'), por_version: cuenta(filas, 'version'), errores: filas.filter((f) => f.error).length, errores_envio: filas.filter((f) => f.envio_error).length,
    costo_usd: +filas.reduce((s, f) => s + Number(f.costo_usd || 0), 0).toFixed(6), hallazgos, hallazgos_en_enviados: hallazgos.filter((h) => h.enviado).length, errores_reales: hallazgos.filter((h) => h.verificado_en_inventario === false || !/precio/.test(h.tipo)).length },
};
writeFileSync('docs/evidencias/luna32/auditoria_piloto.json', JSON.stringify(salida, null, 1) + '\n');
console.log(JSON.stringify({ ventana: salida.ventana_encargo, complemento: { ...salida.complemento_21_24, hallazgos: hallazgos.length } }, null, 1));
