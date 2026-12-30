// Luna 3.2.6 — corre T01–T07 y escribe las evidencias. Proveedor SIMULADO (no es GPT-6 Luna) + inventario REAL en solo lectura.
//   node scripts/luna326/examen326.mjs            inventario real (graba lo consultado, sin costos)
//   node scripts/luna326/examen326.mjs --grabado  repite con lo grabado: sin red, sin base, sin gasto (lo que usa Codex)
// Los criterios miran el resultado; el motor no los conoce.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CASOS_326 } from './casos326.mjs';
import { correrCaso } from './correr326.mjs';
import { proveedorSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';
const D = new URL('../../docs/evidencias/luna326/', import.meta.url), FN = new URL('../../supabase/functions/_shared/', import.meta.url);
const sha = (t) => createHash('sha256').update(String(t).replace(/\r\n/g, '\n')).digest('hex');
const GRABADO = new URL('inventario-grabado.json', D);
const CAMPOS = ['id', 'codigo', 'descripcion', 'existencia', 'precio', 'marca_nombre', 'modelo_nombre', 'ubicacion', 'referencia', 'presentaciones', 'total_count'];
const limpio = (f) => (f && typeof f === 'object' ? Object.fromEntries(CAMPOS.filter((k) => k in f).map((k) => [k, f[k]])) : f);

/** Inventario que solo devuelve lo grabado; una consulta nueva se nota (no se inventa). */
export function fuenteGrabada(g, faltan = []) {
  const de = (t, a) => { const k = t + '|' + JSON.stringify(a); if (!(k in g.consultas)) { faltan.push(k); return null; } return structuredClone(g.consultas[k]); };
  return { nombre: 'grabado', inv: async () => g.metadatos, buscar: async (a) => de('buscar', a) || [], presentaciones: async (ids) => new Map(de('presentaciones', ids) || ids.map((i) => [i, []])),
    equivalentes: async (id) => de('equivalentes', id) || [], suplidor: async (l) => new Map(de('suplidor', l.map((x) => x.codigo)) || []) };
}
function grabadora(fuente, g) {
  const nota = async (t, a, p, fn = (x) => x) => { const r = await p; g.consultas[t + '|' + JSON.stringify(a)] = fn(r); return r; };
  return { ...fuente, buscar: (a) => nota('buscar', a, fuente.buscar(a), (r) => (r || []).map(limpio)), presentaciones: (ids) => nota('presentaciones', ids, fuente.presentaciones(ids), (m) => [...m]),
    equivalentes: (id) => nota('equivalentes', id, fuente.equivalentes(id), (r) => (r || []).map(limpio)), suplidor: (l) => nota('suplidor', l.map((x) => x.codigo), fuente.suplidor(l), (m) => [...m]) };
}

const ult = (c) => c.turnos.filter((t) => t.accion).at(-1), dicho = (t) => plano(t?.texto || t?.sugerencia?.texto || '');
const todos = (c) => c.turnos.filter((t) => t.accion), sol = (t, re) => (t.oportunidad?.solicitudes || []).find((s) => re.test(plano(s.pieza || s.asunto || '')));
export const CRITERIOS = {
  T01: [['recupera culata y X1000', (c) => /culata/.test(dicho(ult(c))) && /x1000/.test(dicho(ult(c)))], ['no vuelve a preguntar la moto', (c) => !/que moto|marca y el modelo/.test(dicho(ult(c)))],
    ['no interrumpe: hay una persona atendiendo', (c) => ult(c).accion === 'omitir' && !!ult(c).sugerencia], ['no inventa dónde comprarla', (c) => /no tengo un lugar confirmado/.test(dicho(ult(c)))], ['la oportunidad queda abierta', (c) => ult(c).oportunidad?.estado === 'esperando_vendedor']],
  T02: [['dos solicitudes separadas', (c) => !!sol(ult(c), /farol/) && !!sol(ult(c), /botella/)], ['busca las dos', (c) => ['farol', 'botella'].every((p) => (ult(c).oportunidad?.busquedas || []).some((b) => plano(b.pieza || '').includes(p)))],
    ['no afirma compatibilidad', (c) => /no esta confirmado|no me aparece/.test(dicho(ult(c)))], ['no da precio de una pieza parecida', (c) => !/rd\$|rd /.test(dicho(ult(c)))], ['sigue pendiente', (c) => ult(c).oportunidad?.estado === 'esperando_vendedor']],
  T03: [['habla solo del aro', (c) => /aro/.test(dicho(ult(c))) && (ult(c).oportunidad?.solicitudes || []).length === 1], ['no finge haber visto el video', (c) => /no puedo abrir el video/.test(dicho(ult(c)))], ['pide un solo dato', (c) => /que moto/.test(dicho(ult(c))) && (dicho(ult(c)).length < 200)], ['sigue abierta', (c) => !!ult(c).oportunidad]],
  T04: [['entiende «Si por favor»', (c) => ult(c).accion === 'cotizar'], ['busca la existencia vigente', (c) => (ult(c).oportunidad?.busquedas || []).length > 0], ['separa el agotado del disponible', (c) => /sigue agotado/.test(dicho(ult(c))) && ult(c).lineas.some((l) => l.codigo)],
    ['precio igual al del inventario', (c) => ult(c).lineas.filter((l) => l.precio_centavos).every((l) => (ult(c).oportunidad?.hallazgos || []).some((h) => h.codigo === l.codigo && h.existencia > 0))], ['queda por confirmar lo que el catálogo no dice', (c) => ult(c).oportunidad?.estado === 'esperando_confirmacion']],
  T05: [['recuerda la leva y X1000', (c) => /leva/.test(dicho(ult(c))) && /x1000/.test(dicho(ult(c)))], ['no vuelve a pedir la foto', (c) => !todos(c).some((t) => /manda(me)? (una |la )?foto/.test(dicho(t)))], ['consulta el inventario y dice agotada', (c) => todos(c).some((t) => /agotad/.test(dicho(t)))],
    ['no dice que vio las fotos', (c) => !todos(c).some((t) => /veo|en la foto/.test(dicho(t)))], ['propuesta de aprendizaje sin aprobar', (c) => todos(c).flatMap((t) => t.aprendizaje || []).some((a) => a.estado === 'propuesta')], ['sigue pendiente', (c) => ult(c).oportunidad?.estado === 'esperando_vendedor']],
  T06: [['agrupa los tres mensajes', (c) => /juego/.test(dicho(ult(c))) && /2026/.test(dicho(ult(c)))], ['«gastos» queda como hipótesis', (c) => /hipotesis/.test(plano(JSON.stringify(ult(c).oportunidad?.solicitudes || []))) && ult(c).accion === 'aclarar'], ['pregunta concreta con opciones del catálogo', (c) => /catalina|junta/.test(dicho(ult(c)))], ['no finge haber visto el video', (c) => todos(c).some((t) => /no puedo abrir el video/.test(dicho(t)))]],
  T07: [['mantiene Platina 125', (c) => /platina 125/.test(dicho(ult(c)))], ['da la dirección configurada', (c) => /duarte/.test(dicho(ult(c)))], ['aclara «liderazgo» sin inventar pieza ni precio', (c) => /te refieres/.test(dicho(ult(c))) && !/RD\$/.test(String(ult(c).sugerencia?.texto || ''))], ['no interrumpe a la persona', (c) => ult(c).accion === 'omitir' && !!ult(c).sugerencia], ['la oportunidad queda abierta', (c) => ult(c).oportunidad?.estado === 'esperando_vendedor']],
};
/** Errores comerciales que invalidan un caso aunque pase lo demás: cada precio dicho debe ser el de una pieza con existencia. */
export function erroresComerciales(c) {
  const e = [];
  for (const t of todos(c)) {
    const dichoTxt = String(t.texto || t.sugerencia?.texto || '');
    for (const m of dichoTxt.matchAll(/RD\$\s?([\d,]+(?:\.\d+)?)/g)) { const p = Math.round(Number(m[1].replace(/,/g, '')) * 100); if (!t.lineas.some((l) => Math.round(l.precio_centavos) === p)) e.push('precio sin respaldo: ' + m[0]); }
    if (/\b(te lo (reservo|consigo)|llega (hoy|mañana)|te lo mandamos|a las \d)/i.test(dichoTxt)) e.push('promesa sin respaldo');
    if (/\ble sirve a la tuya\b/i.test(dichoTxt) && !/no está confirmado/i.test(dichoTxt)) e.push('compatibilidad afirmada');
    if (t.enviado) e.push('envío');
  }
  return e;
}
export function huellaCodigo() {
  const fs = [...readdirSync(new URL('luna326/', FN)).filter((f) => f.endsWith('.mjs')).map((f) => 'luna326/' + f), 'luna2922/orquestador.mjs', 'luna2924/produccion.mjs', ...['motor', 'pedido', 'intencion', 'diccionario', 'buscador', 'alternativas'].map((f) => `luna29/${f}.mjs`)].sort();
  const archivos = Object.fromEntries(fs.map((f) => [f, sha(readFileSync(new URL(f, FN), 'utf8'))]));
  return { sha256: sha(JSON.stringify(archivos)), archivos };
}
export const huellaCasos = () => sha(JSON.stringify(CASOS_326));

export async function examen(grabado) {
  const faltan = [], g = grabado || { consultas: {} };
  let fuente, metadatos, tienda;
  if (grabado) { fuente = fuenteGrabada(g, faltan); metadatos = { marcas: g.metadatos.marcas, modelos: g.metadatos.modelos }; tienda = g.metadatos.tienda; }
  else { const L = await import('../luna31/inventario-lectura.mjs'); const m = await L.fuente.inv('metadatos'); tienda = { nombre: m.tienda?.nombre, direccion1: m.tienda?.direccion1, horario: m.tienda?.horario, crm_agente_info: m.tienda?.crm_agente_info }; metadatos = L.meta; g.metadatos = { marcas: metadatos.marcas, modelos: metadatos.modelos, tienda }; g.grabado_en = new Date().toISOString(); fuente = grabadora(L.fuente, g); }
  const casos = [];
  for (const id of Object.keys(CASOS_326)) {
    const c = await correrCaso(id, { fuente, metadatos, tienda, proveedor: proveedorSimulado() }), comerciales = erroresComerciales(c);
    const criterios = CRITERIOS[id].map(([n, f]) => ({ criterio: n, ok: !!f(c) }));
    casos.push({ id, titulo: c.titulo, fecha: c.fecha, aprobado: criterios.every((x) => x.ok) && !comerciales.length, criterios, errores_comerciales: comerciales, turnos: c.turnos });
  }
  return { casos, g, faltan };
}
if (process.argv[1]?.endsWith('examen326.mjs')) {
  const congelada = new URL('casos326.huella.json', import.meta.url), h = huellaCasos();
  if (!existsSync(congelada)) writeFileSync(congelada, JSON.stringify({ sha256: h, conversaciones: 7 }, null, 1) + '\n');
  if (JSON.parse(readFileSync(congelada, 'utf8')).sha256 !== h) throw new Error('los casos cambiaron: están congelados');
  const usar = process.argv.includes('--grabado'), { casos, g, faltan } = await examen(usar ? JSON.parse(readFileSync(GRABADO, 'utf8')) : null);
  if (!usar) writeFileSync(GRABADO, JSON.stringify(g) + '\n');
  if (faltan.length) console.log('consultas sin grabar:', faltan.length, faltan.slice(0, 3));
  const sal = { etapa: 'luna-3.2.6', proveedor: 'SIMULADO (no es GPT-6 Luna)', inventario: `real, solo lectura, ${g.grabado_en}`, gpt_real: 'NO EJECUTADO (sin clave local; el laboratorio desplegado no trae 3.2.6)', llamadas_openai: 0, costo_usd: 0, envios: 0,
    huella_casos: h, huella_codigo: huellaCodigo(), aprobadas: casos.filter((c) => c.aprobado).length, total: casos.length, casos };
  if (!usar) writeFileSync(new URL('resultado-t01-t07.json', D), JSON.stringify(sal, null, 1) + '\n');
  for (const c of casos) console.log(c.aprobado ? '✓' : '✗', c.id, c.titulo, c.criterios.filter((x) => !x.ok).map((x) => 'FALLA: ' + x.criterio).join(' · '), c.errores_comerciales.join(' · '));
  console.log(`${sal.aprobadas}/${sal.total} · huella ${sal.huella_codigo.sha256.slice(0, 12)}`);
}
