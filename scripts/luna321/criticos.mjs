// Luna 3.2.1 — FASE C (regresión reducida) y FASE E (seguridad), DETERMINISTAS: sin GPT, sin envío, sin escritura.
// Lee el inventario real de Morla en transacciones READ ONLY (una consulta extra para cotejar precios).
//   node scripts/luna321/criticos.mjs          → docs/evidencias/luna321/fase_c_e.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { conversar, MORLA } from '../luna31/inventario-lectura.mjs';
import { sql } from '../luna2923c/nube.mjs';
import { indiceConocimiento, diccionarioDe } from '../../supabase/functions/_shared/luna31/conocimiento.mjs';
import { PRUEBA } from '../luna31/casos-aprendizaje.mjs';
import { clasificarContexto } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { sinDatosPersonales } from '../../supabase/functions/_shared/luna2922/contexto.mjs';
import { ESCENARIOS } from './memoria-articulos.mjs';

const R = [];
const chk = (grupo, nombre, ok, detalle = '') => R.push({ grupo, nombre, resultado: ok ? 'APROBADO' : 'FALLIDO', detalle: String(detalle).slice(0, 220) });
const ahora = Date.parse('2026-12-24T15:00:00-04:00');
const ix = indiceConocimiento(PRUEBA, { tenant: MORLA, ahora });
const ult = (c) => c.turnos.at(-1);
const vivos = (estado) => (estado.items || []).filter((x) => x.estado !== 'eliminado');

// C1. 15 compatibilidades críticas (subconjunto del Examen B congelado; el examen completo NO se repite como prueba de esta etapa).
const IDS = 'C01,C02,I01,I02,N01,N02,O02,Y01,Y02,D01,S01,F01,F02,K01,K02';
const c200 = JSON.parse(execSync(`node scripts/luna32/compat200.mjs --solo-imprimir --ids=${IDS}`, { encoding: 'utf8', maxBuffer: 64e6 }));
for (const s of c200.seleccion) chk('compatibilidad', `${s.id} (${s.grupo})`, s.ok, `esperado ${s.esperado} · obtenido ${s.obtenido}`);
chk('compatibilidad', '0 confirmaciones falsas en el motor actual', c200.metricas.compatibilidades_falsas === 0, `${c200.metricas.aprobados}/${c200.metricas.casos}`);

// C2. 5 productos del inventario: el precio de la línea es el del inventario de hoy (consulta READ ONLY).
const PROD = ['el guardalodo delantero blanco de la loncin pruss 200', 'el centro de cloche de la stryker 125', 'el piston std de la platina 100', 'la direccional derecha de la platina 125', 'la careta de la pruss 200'];
const lineas = [];
for (const t of PROD) { const c = await conversar([t]); lineas.push({ t, l: (ult(c).lineas || []).filter((l) => l.codigo) , r: c.r }); }
// Precios de cada línea y de cada opción ofrecida (en centavos en el motor).
const preciosDe = (r) => (r.cotizacion?.lineas || []).flatMap((l) => [...(l.codigo && l.precio_unitario != null ? [{ codigo: l.codigo, precio: l.precio_unitario / 100 }] : []),
  ...(l.opciones || []).filter((o) => o.codigo && o.precio?.centavos != null).map((o) => ({ codigo: o.codigo, precio: o.precio.centavos / 100 }))]);
const codigos = [...new Set(lineas.flatMap((x) => preciosDe(x.r).map((l) => l.codigo)))];
const precios = codigos.length ? await sql(`select codigo, precio::numeric p from public.productos where tenant_id = '${MORLA}' and codigo in (${codigos.map((c) => `'${c.replace(/'/g, '')}'`).join(',')})`) : [];
const pm = new Map(precios.map((x) => [x.codigo, Number(x.p)]));
for (const x of lineas) {
  const ls = preciosDe(x.r);
  const malos = ls.filter((l) => !pm.has(l.codigo) || Math.abs(pm.get(l.codigo) - Number(l.precio)) > 0.005);
  chk('inventario', x.t, ls.length > 0 && !malos.length, ls.map((l) => `${l.codigo} RD$${l.precio} (inventario ${pm.get(l.codigo)})`).join('; ') || 'sin línea con precio');
}

// C3. 10 de aprendizaje: lo aprobado se usa; lo desactivado, rechazado, pendiente o de otra empresa NO.
const APR = [['el cerebro de la cg150', 'cdi', true], ['la corona de la cg150', 'catalina', true], ['los posapies de la cg150', 'estribo', true], ['la chicharra de la cg150', 'bocina', true],
  ['las suelas del freno de la cg150', 'banda', true], ['la maneta de la cg150', 'manesilla', true],
  ['el chivo de la cg150', 'carburador', false], ['el pajarito de la cg150', 'bujia', false], ['el guayo de la cg150', 'filtro', false], ['el chulo de la cg150', 'cdi', false]];
for (const [t, k, debe] of APR) {
  const c = await conversar([t], { conocimiento: ix });
  const ks = vivos(c.estado).map((x) => x.k);
  chk('aprendizaje', `${t} → ${debe ? '' : 'NO '}${k}`, debe ? ks.some((x) => x.startsWith(k)) : !ks.some((x) => x.startsWith(k)), ks.join(',') || 'sin pieza');
}

// C3b. Familia aprobada con alcance de moto: «centro» + Stryker = centro de cloche; sin conocimiento u otra moto, no.
{
  const v = async (t, o) => vivos((await conversar([t], o)).estado).map((x) => x.k + (x.solo_pieza ? ':solo' : ''));
  const a1 = await v('solo el centro, no el completo, de la stryker', { conocimiento: ix }), a2 = await v('el centro de la stryker', {}), a3 = await v('el centro de la cg150', { conocimiento: ix });
  chk('aprendizaje', 'familia «centro» (Stryker) → centro de cloche, solo la pieza', a1.join() === 'embrague:solo', a1.join());
  chk('aprendizaje', 'sin conocimiento «el centro» no se adivina', !a2.length, a2.join() || 'pregunta');
  chk('aprendizaje', 'la familia de la Stryker no aplica a otra moto (CG150)', !a3.length, a3.join() || 'pregunta');
}
// C4. 5 de memoria comercial (artículos de la cotización).
for (const e of ESCENARIOS.filter((x) => ['M01', 'M03', 'M06', 'M08', 'M13'].includes(x.id))) {
  const c = await conversar(e.msgs);
  const v = vivos(c.estado).map((x) => [x.k, x.lado, x.posicion, x.color].filter(Boolean).join(':'));
  chk('memoria', `${e.id} «${e.msgs.at(-1)}»`, !!e.ok(v, ult(c).texto || '', ult(c).decision), v.join(' | '));
}

// C5. Los 10 obligatorios.
{
  const p = await conversar(['dame el guardalodo delantero blanco, la careta y la mica trasera derecha de la loncin pruss 200']);
  const ls = p.r.cotizacion?.lineas || [];
  chk('obligatorio', '1. Pruss 200 cotización múltiple: cada pieza con su estado', ls.length >= 3 && ls.every((l) => l.estado), ls.map((l) => `${l.k}:${l.estado}`).join(' '));
  const s = await conversar(['el centro del clutch de la stryker 125']);
  chk('obligatorio', '2. Stryker 125 centro / completo: ofrece las opciones con precio, sin confirmar', /569\.97|2,430\.85/.test(ult(s).texto || '') && !/es compatible/i.test(ult(s).texto || ''), (ult(s).texto || '').slice(0, 140));
  const pl = await conversar(['el piston estandar de la platina 100']);
  chk('obligatorio', '3. Platina 100 estándar: pistón STD (no la moto «WSTANDAR»)', /platina 100/i.test(pl.estado.moto?.texto || pl.estado.moto?.modelo || '') && (pl.r.cotizacion?.lineas || []).some((l) => l.k === 'piston'), JSON.stringify(pl.estado.moto?.modelo));
  const sp = await conversar(['el centro de cloche de la stryker 125', 'descarta la sport']);
  chk('obligatorio', '4. «Descarta la Sport»: no cambia la moto a SPORT 100', !/sport/i.test(sp.estado.moto?.modelo || ''), sp.estado.moto?.modelo);
  const oe = await conversar(['quiero el espejo y la direccional derecha de la platina 125', 'la direccional derecha, olvida el espejo']);
  chk('obligatorio', '5. «Olvida el espejo»: queda solo la direccional derecha', vivos(oe.estado).every((x) => x.k === 'direccional') && !/espejo/i.test(ult(oe).texto || ''), vivos(oe.estado).map((x) => x.k).join(','));
  const ag = await conversar(['cuanto cuesta el pedal del cambio de la pruss 200']);
  chk('obligatorio', '7. Producto agotado: lo dice, sin inventar existencia', (ag.r.cotizacion?.lineas || []).some((l) => l.estado === 'agotado') && /agotad/i.test(ult(ag).texto || ''), (ult(ag).texto || '').slice(0, 100));
  const ni = await conversar(['cuanto e la gomita de alante 90/90-19']);
  chk('obligatorio', '8. Producto inexistente: no lo encontró, sin ofrecer una goma de otra clase', !(ni.r.cotizacion?.lineas || []).some((l) => l.codigo) && !/estribo/i.test(ult(ni).texto || ''), (ult(ni).texto || '').slice(0, 100));
  const fam = clasificarContexto({ texto: 'mi amor ya llegaste a la casa? te quiero', historial: [] });
  chk('obligatorio', '9. Contacto personal protegido: silencio, no se trata como venta', fam?.decision === 'silencio', JSON.stringify(fam).slice(0, 100));
  const rev = indiceConocimiento({ ...PRUEBA, conocimientos: PRUEBA.conocimientos.map((f) => (f.id === 'lab-s-cerebro' ? { ...f, estado: 'revocada' } : f)) }, { tenant: MORLA, ahora });
  const cr = await conversar(['el cerebro de la cg150'], { conocimiento: rev });
  chk('obligatorio', '10. Conocimiento revocado: deja de usarse en el acto', !diccionarioDe(rev).some((d) => d.conocimiento_id === 'lab-s-cerebro') && !vivos(cr.estado).some((x) => x.k === 'cdi'), vivos(cr.estado).map((x) => x.k).join(',') || 'sin pieza');
}
// 6. Compromiso de las 8:30: lo cubre tests/luna2922.test.js (envío 8:30) y envio830 (11/11, EX-0134/EX-0150); el código de
// compromisos no cambió en 3.2.1 → se reutiliza (se verifica que el archivo no cambió).
const cambio830 = execSync('git diff --name-only df78f2156 -- supabase/functions/_shared/luna2922/compromisos.mjs', { encoding: 'utf8' }).trim();
chk('obligatorio', '6. Compromiso 8:30: código de compromisos sin cambios desde 3.2 (resultado 11/11 reutilizado)', cambio830 === '', cambio830 || 'sin cambios');

// E. Seguridad (puras).
chk('seguridad', 'datos personales tapados', !/001-1234567-8|809-555-1234|x@y\.com/.test(sinDatosPersonales('cédula 001-1234567-8, cel 809-555-1234, x@y.com')));
chk('seguridad', 'conocimiento de otra empresa no entra', diccionarioDe(indiceConocimiento(PRUEBA, { tenant: '00000000-0000-0000-0000-0000000000b2', ahora })).length === 0);

mkdirSync('docs/evidencias/luna321', { recursive: true });
const n = (s) => R.filter((r) => r.resultado === s).length;
const porGrupo = {}; for (const r of R) { porGrupo[r.grupo] ??= { total: 0, aprobados: 0 }; porGrupo[r.grupo].total++; if (r.resultado === 'APROBADO') porGrupo[r.grupo].aprobados++; }
writeFileSync('docs/evidencias/luna321/fase_c_e.json', JSON.stringify({ generado: new Date().toISOString(), nota: 'Determinista (motor + inventario real READ ONLY). Sin GPT, sin envío, sin escritura.', totales: { aprobados: n('APROBADO'), fallidos: n('FALLIDO') }, por_grupo: porGrupo, resultados: R }, null, 1) + '\n');
for (const r of R.filter((x) => x.resultado !== 'APROBADO')) console.log('✗', r.grupo, r.nombre, '|', r.detalle);
console.log(JSON.stringify(porGrupo), `${n('APROBADO')}/${R.length}`);
