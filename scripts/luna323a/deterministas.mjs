// Luna 3.2.3-A — A4: pruebas DETERMINISTAS con el inventario REAL de Morla en solo lectura (sin GPT, US$0).
// Es el motor comercial (la herramienta que usa GPT-6 Luna), no una ejecución de GPT. Las fotos no se mandan (el motor no las ve).
//   node scripts/luna323a/deterministas.mjs → docs/evidencias/luna323a/deterministas.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { conversar, consultasHechas, fuente, meta, MORLA } from '../luna31/inventario-lectura.mjs';
import { atenderTurno } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { detectarMoto, prepararMetadatos } from '../../supabase/functions/_shared/luna29/moto.mjs';
import { preguntaLaMoto } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';

const conRegistro = (log) => ({ ...fuente, buscar: (q) => { log.push(JSON.stringify([q.termino, q.marca || null, q.modelo || null])); return fuente.buscar(q); } });
const salida = { modo: 'determinista (motor real + inventario real de Morla en solo lectura; sin GPT; sin fotos)', fecha: new Date().toISOString(), pruebas: {} };
const resumen = (r) => ({ decision: r.decision, texto: r.texto, motivo_omision: r.motivo_omision || null, preferencia: r.preferencia?.detalle || null,
  alternativas: (r.alternativas || []).map((x) => ({ pieza: x.nombre, reutilizada: !!x.cache, consultas: x.consultas.length, candidatos: x.candidatos.length, descartados: x.descartados.length })) });
const ok = (nombre, cond, detalle) => { salida.pruebas[nombre] = { ok: !!cond, ...detalle }; console.log(cond ? '✓' : '✗', nombre); };
const ofrece = (t) => /parecid|similar|de otra moto|adapt/.test(plano(t || '')) && !/nada adaptado|sin modificar|no ofrezco|solo te ofrezco/.test(plano(t || ''));

// H01-A en texto (el orden del examen; la foto no va al motor): rechazo → equivalente directo → acepta adaptable → prohíbe soldar/cortar → cierre.
{
  const n0 = consultasHechas();
  const c = await conversar(['Hola, ando buscando un repuesto.', 'Necesito un tanque de gasolina rojo', 'Es para una Haojue KA150.', 'No quiero uno adaptable.',
    'Puede ser de otra marca pero que le sirva sin modificar nada.', 'Sí.', 'Bueno, si no aparece el original también pueden revisar uno parecido que se le pueda adaptar.', 'Sí.',
    'No quiero tener que soldar ni cortar nada.', 'Okey gracias.']);
  const t = c.turnos.map(resumen);
  const sinAltAntes = c.turnos.slice(0, 6).every((x) => !x.alternativas);
  const rechazoOk = !ofrece(c.turnos[3].texto) && c.turnos[3].preferencia?.detalle?.adaptacion === false;
  const equivOk = c.turnos[4].preferencia?.detalle?.equivalente === true && c.turnos[4].preferencia?.detalle?.adaptacion === false && !c.turnos[4].alternativas;
  const aceptaOk = (c.turnos[6].alternativas || []).length > 0 && c.turnos[6].preferencia?.detalle?.condicion === 'si_no_hay_original';
  const restrOk = (c.estado.preferencias?.restricciones || []).join(',') === 'sin_soldar,sin_cortar';
  const moto = c.estado.moto;
  ok('H01A_motor_real', sinAltAntes && rechazoOk && equivOk && aceptaOk && restrOk && moto?.marca_declarada === 'Haojue' && moto?.modelo_texto === 'ka150'
    && !c.turnos.slice(3).some((x) => preguntaLaMoto(x.texto || '')),
    { comprobaciones: { sin_alternativas_antes_de_autorizar: sinAltAntes, rechazo_inicial: rechazoOk, equivalente_directo: equivOk, acepta_adaptable_condicionado: aceptaOk, prohibe_soldar_cortar: restrOk },
      turnos: c.turnos.map((x, i) => ({ cliente: x.cliente, ...t[i] })), moto_final: { marca_dicha: moto?.marca_declarada, modelo_dicho: moto?.modelo_texto, estado: moto?.estado },
      preferencia_final: c.estado.preferencias, consultas_inventario: consultasHechas() - n0 });
}
// KA150 variantes con el catálogo real: el mismo modelo, misma búsqueda, sin preguntar la moto.
{
  const res = {};
  for (const v of ['Haojue KA150', 'haojue ka 150', 'Haojue KA-150', 'haojue ka150']) {
    const hechas = [];
    const r = await atenderTurno({ mensaje: `Necesito el tanque de una ${v}`, estado: null, fuente: conRegistro(hechas), metadatos: meta, empresa: MORLA, ahora: Date.now() });
    res[v] = { modelo_dicho: r.estado.moto?.modelo_texto, marca_dicha: r.estado.moto?.marca_declarada, consultas: hechas.length, repetidas: hechas.length - new Set(hechas).size, pregunta_moto: preguntaLaMoto(r.texto || '') };
  }
  ok('A4_variantes_KA150', Object.values(res).every((x) => x.modelo_dicho === 'ka150' && x.marca_dicha === 'Haojue' && x.repetidas === 0 && !x.pregunta_moto), { variantes: res });
}
// Modelos del catálogo REAL: ningún código de letras+cifras se cambia solo por otro parecido.
{
  const pm = prepararMetadatos(meta);
  const lista = (meta.modelos || []).map((x) => x.nombre || x).filter((n) => /^[A-Z]{1,4}\s?-?\d{2,4}$/i.test(String(n).trim()));
  const sustituidos = [];
  for (const nombre of lista.slice(0, 400)) {
    const k = String(nombre).replace(/[\s-]/g, '');
    // Una letra distinta en el código (p. ej. QX150 a partir de LX150) que NO esté en el catálogo.
    const letras = k.replace(/\d/g, ''), cifras = k.replace(/\D/g, '');
    const alterno = (letras.length > 1 ? (letras[0] === 'Q' ? 'Z' : 'Q') + letras.slice(1) : (letras === 'Q' ? 'Z' : 'Q')) + cifras;
    if (lista.some((x) => String(x).replace(/[\s-]/g, '').toUpperCase() === alterno.toUpperCase())) continue;
    const r = detectarMoto(`tanque para ${alterno}`, pm);
    if (r?.estado === 'confirmada' || (r?.estado === 'probable' && r.modelo)) sustituidos.push({ dijo: alterno, quedo: r.modelo, estado: r.estado });
  }
  ok('A4_sin_sustitucion_de_codigos', sustituidos.length === 0, { codigos_probados: Math.min(lista.length, 400), sustituidos: sustituidos.slice(0, 10), nota: 'cada código del catálogo con la primera letra cambiada (código inexistente): nunca queda confirmado como el del catálogo' });
}
// Rechazo de adaptación con el inventario real: «uno parecido» no se ofrece ni se buscan alternativas.
{
  const c = await conversar(['Necesito el tanque de una Haojue KA150, no quiero uno adaptable']);
  ok('A4_rechazo_adaptacion', !c.turnos[0].alternativas && !ofrece(c.r.texto), resumen(c.turnos[0]));
}
// Accesorios: con adaptable aceptado, los candidatos son tanques completos (no tapón/forro/flota/tanque de aceite).
{
  const c = await conversar(['Necesito el tanque de una Haojue KA150', 'Puede ser adaptable']);
  const alt = c.turnos[1].alternativas?.[0];
  ok('A4_accesorios_no_son_tanque', alt && alt.candidatos.length > 0 && alt.candidatos.every((x) => /TANQUE/.test(String(x.descripcion).toUpperCase()) && !/ACEITE|TAPON|FORRO|FLOTA|SENSOR/.test(String(x.descripcion).toUpperCase()) && x.estado === 'por_verificar')
    && !/\b(?:le sirve|te sirve|es compatible|le queda)\b/.test(plano(c.r.texto || '')),
    { candidatos: alt?.candidatos.map((x) => ({ codigo: x.codigo, descripcion: x.descripcion, estado: x.estado })), texto: c.r.texto });
}
// TVS 125 muela → horquilla (A01 de 3.2.2-A) sigue igual.
{
  const c = await conversar(['Hola', 'Bueno día hermano', 'Necesito una pieza de un motor tvs', 'La muera del selector de lo cambio', 'Si', 'Pero ustedes tienen la orquillas', 'Es 125']);
  const u = c.turnos.at(-1);
  ok('A4_tvs_pieza_activa', /horquilla/.test(plano(u.texto || '')) && c.estado.moto?.marca === 'TVS' && !c.turnos.slice(-2).some((x) => x.alternativas), { ultimo: resumen(u) });
}
salida.total = { pasan: Object.values(salida.pruebas).filter((x) => x.ok).length, de: Object.keys(salida.pruebas).length };
mkdirSync('docs/evidencias/luna323a', { recursive: true });
writeFileSync('docs/evidencias/luna323a/deterministas.json', JSON.stringify(salida, null, 1) + '\n');
console.log(`${salida.total.pasan}/${salida.total.de} (determinista, inventario real solo lectura, US$0)`);
