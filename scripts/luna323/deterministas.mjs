// Luna 3.2.3 — pruebas DETERMINISTAS con el inventario REAL de Morla en solo lectura (sin GPT, US$0).
// No es una ejecución de GPT-6 Luna: es el motor comercial (las mismas funciones que usa GPT-6 Luna como herramienta).
//   node scripts/luna323/deterministas.mjs → docs/evidencias/luna323/deterministas.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { conversar, consultasHechas, fuente, meta, MORLA } from '../luna31/inventario-lectura.mjs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
// Lectura con registro de cada consulta (para probar que no se repite ninguna tras normalizar).
const conRegistro = (log) => ({ ...fuente, buscar: (q) => { log.push(JSON.stringify([q.termino, q.marca || null, q.modelo || null])); return fuente.buscar(q); } });
import { auditoriaBusqueda } from '../../supabase/functions/_shared/luna2924/auditoria.mjs';
import { preguntaLaMoto } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';

const salida = { modo: 'determinista (motor real + inventario real de Morla en solo lectura; sin GPT; sin fotos)', fecha: new Date().toISOString(), pruebas: {} };
const resumen = (r) => ({ decision: r.decision, texto: r.texto, consultas: r.consultas,
  lineas: r.lineas.map((l) => `${l.pieza}:${l.estado}:${l.codigo || '-'}`),
  alternativas: (r.alternativas || []).map((x) => ({ pieza: x.nombre, reutilizada: !!x.cache, consultas: x.consultas, candidatos: x.candidatos, descartados: x.descartados })) });
const ok = (nombre, cond, detalle) => { salida.pruebas[nombre] = { ok: !!cond, ...detalle }; console.log(cond ? '✓' : '✗', nombre); };

// H01 (texto, en el orden real; las fotos no se mandan: el motor no las ve) — búsqueda progresiva y alternativas.
{
  const n0 = consultasHechas();
  const c = await conversar(['Hola Repuestos Morla 👋 Vengo de su Instagram. Ando buscando un repuesto para mi moto.',
    'Buenos días, quería saber si ustedes tenían algún Tanque similar o que se parezca a ese ya que el que tengo no lo encuentro',
    'Haojue kA150', 'Ese es la foto', 'Si', 'Si', 'Si aparece uno similar que se le pueda adaptar también me funciona', 'Okey gracias']);
  const t = c.turnos.map(resumen);
  const a = auditoriaBusqueda({ ...c.r, accion: c.r.decision, estado: { motor: c.estado } });
  const hk = c.turnos[2];
  const niveles = (hk.consultas != null) ? null : null; void niveles;
  ok('H01_motor_real', c.estado.moto?.marca_declarada === 'Haojue' && c.estado.moto?.modelo_texto === 'ka150' && (hk.alternativas || [])[0]?.candidatos.length > 0
    && !c.turnos.some((x) => preguntaLaMoto(x.texto || '') && c.turnos.indexOf(x) >= 2),
    { turnos: c.turnos.map((x, i) => ({ cliente: x.cliente, ...t[i] })), moto_final: c.estado.moto, preferencia: c.estado.preferencias || null, auditoria_ultimo: a,
      consultas_inventario: consultasHechas() - n0 });
}
// B1 real: KA150 / KA 150 / KA-150 / ka150 → mismo modelo y la misma búsqueda (sin repetir consultas).
{
  const res = {};
  for (const v of ['Haojue KA150', 'haojue ka 150', 'Haojue KA-150', 'haojue ka150']) {
    const hechas = [];
    const r = await atenderTurno({ mensaje: `Necesito el tanque de una ${v}`, estado: null, fuente: conRegistro(hechas), metadatos: meta, empresa: MORLA, ahora: Date.now() });
    res[v] = { moto: { marca_dicha: r.estado.moto?.marca_declarada, modelo_dicho: r.estado.moto?.modelo_texto, cc: r.estado.moto?.cc, cc_inferido: r.estado.moto?.cc_inferido },
      consultas: hechas.length, repetidas: hechas.length - new Set(hechas).size, lista: hechas, texto: r.texto, pregunta_moto: preguntaLaMoto(r.texto || '') };
  }
  const vals = Object.values(res);
  ok('B1_variantes_modelo', vals.every((x) => x.moto.modelo_dicho === 'ka150' && x.moto.marca_dicha === 'Haojue' && x.repetidas === 0 && !x.pregunta_moto), { variantes: res });
}
// B2 real: solo original → sin alternativas.
{
  const c = await conversar(['Necesito el tanque de una Haojue KA150, tiene que ser original, nada adaptado']);
  ok('B2_solo_original', c.estado.preferencias?.alternativa === 'solo_exacta' && !c.turnos[0].alternativas && !/parecid|otra moto/.test(plano(c.r.texto || '')), { ...resumen(c.turnos[0]), preferencia: c.estado.preferencias });
}
// B3 real: lo que el inventario devuelve para «tanque» (accesorios) no cuenta como el tanque completo.
{
  const c = await conversar(['Necesito el tanque de una Haojue KA150', 'algo parecido que le sirva']);
  const alt = c.turnos[1].alternativas?.[0];
  const acc = (alt?.descartados || []).filter((d) => /otra pieza|no es la pieza completa/.test(d.motivo));
  ok('B3_accesorios_no_son_tanque', alt && acc.length > 0 && alt.candidatos.every((x) => /^TANQUE GASOLINA|^KIT TANQUE|^TANQUE /.test(String(x.descripcion).toUpperCase()) && !/ACEITE/.test(String(x.descripcion).toUpperCase())),
    { accesorios_descartados: acc, candidatos: alt?.candidatos });
}
// B4 real: candidatos de otras motos → por revisar, sin nombrarlos al cliente ni decir que sirven.
{
  const c = await conversar(['Necesito el tanque de una Haojue KA150', 'Si aparece uno similar que se le pueda adaptar también me funciona']);
  const alt = c.turnos[1].alternativas?.[0];
  const t = plano(c.r.texto || '');
  const nombra = (alt?.candidatos || []).some((x) => t.includes(plano(x.codigo)) || t.includes(String(x.precio)));
  ok('B4_parecido_sin_compatibilidad', alt?.candidatos.length > 0 && alt.candidatos.every((x) => x.estado === 'por_verificar') && !nombra && !/\b(?:le sirve|te sirve|es compatible|le queda)\b/.test(t),
    { texto: c.r.texto, candidatos: alt?.candidatos, nota: 'precios y existencias leídos en vivo del inventario (solo lectura); no se muestran al cliente' });
}
// B6 real: TVS 125 muela → horquilla (A01 de 3.2.2-A).
{
  const c = await conversar(['Hola', 'Bueno día hermano', 'Necesito una pieza de un motor tvs', 'La muera del selector de lo cambio', 'Si', 'Pero ustedes tienen la orquillas', 'Es 125']);
  const u = c.turnos.at(-1);
  ok('B6_tvs_pieza_activa', /horquilla/.test(plano(u.texto || '')) && c.estado.moto?.marca === 'TVS' && !c.turnos.slice(-2).some((x) => x.alternativas), { ultimo: resumen(u), activa: c.estado.activa || null });
}
salida.total = { pasan: Object.values(salida.pruebas).filter((x) => x.ok).length, de: Object.keys(salida.pruebas).length };
mkdirSync('docs/evidencias/luna323', { recursive: true });
writeFileSync('docs/evidencias/luna323/deterministas.json', JSON.stringify(salida, null, 1) + '\n');
console.log(`${salida.total.pasan}/${salida.total.de} (determinista, inventario real solo lectura, US$0)`);
