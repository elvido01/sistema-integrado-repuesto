// Luna 2.9.2.1 — Fallo 2 de Codex: «…el guardalodo delantero blanco y dos espejos» cotizaba solo el derecho.
//
//   node scripts/luna2921/probar-pares.mjs              inventario REAL de Morla, solo lectura
//   node scripts/luna2921/probar-pares.mjs --ficticio   catálogo ficticio (sin red)
//
// 1) Interpretación de cantidades (sin buscar): dos / los dos / de cada lado / dos derechos /
//    dos izquierdos / un par / dos pares / juego completo / tres (se pregunta) / cuatro direccionales / dos aletas.
// 2) Búsqueda: los dos lados, un lado, ninguno, cantidad insuficiente, agotado.
import { prepararFuente, conversar, lineasDe, informar, chequeo, guardar } from './comun.mjs';
import { analizarMensaje } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { prepararMetadatos } from '../../supabase/functions/_shared/luna29/moto.mjs';
import { unirDiccionario } from '../../supabase/functions/_shared/luna29/diccionario.mjs';

const ESPEJOS_REAL = { derecho: '360530272-0001', izquierdo: '360500269-0001' };
// [frase, lo esperado: lista «pieza:lado:posición×cantidad» o 'pregunta']
const FRASES = [
  ['necesito dos espejos', ['espejo:derecho×1', 'espejo:izquierdo×1']],
  ['necesito los dos espejos', ['espejo:derecho×1', 'espejo:izquierdo×1']],
  ['y los espejos', ['espejo:derecho×1', 'espejo:izquierdo×1']],
  ['un espejo de cada lado', ['espejo:derecho×1', 'espejo:izquierdo×1']],
  ['dos espejos derechos', ['espejo:derecho×2']],
  ['dos espejos izquierdos', ['espejo:izquierdo×2']],
  ['un par de espejos', ['espejo:derecho×1', 'espejo:izquierdo×1']],
  ['dos pares de espejos', ['espejo:derecho×2', 'espejo:izquierdo×2']],
  ['el juego completo de espejos', ['espejo:derecho×1', 'espejo:izquierdo×1']],
  ['tres espejos', 'pregunta'],
  ['un espejo', ['espejo×1']],
  ['cuatro direccionales', ['direccional:derecho:delantero×1', 'direccional:izquierdo:delantero×1', 'direccional:derecho:trasero×1', 'direccional:izquierdo:trasero×1']],
  ['las dos aletas', ['aleta:derecho×1', 'aleta:izquierdo×1']],
  ['dos aletas del tanque', ['aleta:derecho×1', 'aleta:izquierdo×1']],
];
const clave = (p) => [p.k, p.lado, p.posicion].filter(Boolean).join(':') + '×' + p.cantidad;

async function main() {
  const f = await prepararFuente();
  if (!f) { console.log('OMITIDO: no hay token local de solo lectura (usa --ficticio).'); return; }
  const C = [];
  const meta = prepararMetadatos(f.metadatos);
  meta.palabras = new Set();
  for (const [frase, esp] of FRASES) {
    const a = analizarMensaje(frase, { meta, diccionario: unirDiccionario(), contexto: {} });
    const got = a.pedido.items.map((p) => p.ambiguo_cantidad ? 'pregunta' : clave(p));
    const ok = esp === 'pregunta' ? got.length === 1 && got[0] === 'pregunta' : JSON.stringify([...got].sort()) === JSON.stringify([...esp].sort());
    C.push(chequeo(`«${frase}»`, ok, got.join(', ')));
  }
  // El caso de Codex con búsqueda.
  const [t] = await conversar(['Para Loncin Pruss 200 necesito el guardalodo delantero blanco y dos espejos'], f);
  const L = lineasDe(t.r);
  const der = L.find((l) => /espejo derecho/i.test(l.pieza)), izq = L.find((l) => /espejo izquierdo/i.test(l.pieza));
  C.push(chequeo('dos espejos → derecho e izquierdo', !!der && !!izq, L.map((l) => l.pieza).join(' | ')));
  if (f.modo !== 'ficticio') {
    C.push(chequeo('derecho = ' + ESPEJOS_REAL.derecho, der?.codigo === ESPEJOS_REAL.derecho, der?.codigo));
    C.push(chequeo('izquierdo = ' + ESPEJOS_REAL.izquierdo, izq?.codigo === ESPEJOS_REAL.izquierdo, izq?.codigo));
  }
  C.push(chequeo('ningún espejo agotado entra al total', L.filter((l) => /espejo/i.test(l.pieza)).every((l) => !(l.en_subtotal && !(l.existencia > 0)))));
  C.push(chequeo('supervisor autoriza', t.r.supervisor?.autorizada === true));
  // Variantes con búsqueda (CG200 en el ficticio: der 4, izq 1; en el real se informa lo que haya).
  const moto = f.modo === 'ficticio' ? 'cg200' : 'loncin pruss 200';
  const casos = [
    ['ambos lados', `para la ${moto} los dos espejos`, (L) => L.filter((l) => /espejo/i.test(l.pieza)).length === 2],
    ['un lado', `para la ${moto} el espejo derecho`, (L) => L.length === 1 && /derecho/i.test(L[0].pieza)],
    ['ninguno (no se inventa)', `para la ${moto} el pedal de los frenos de atrás`, (L) => L.every((l) => !l.en_subtotal || l.existencia > 0)],
    ['cantidad insuficiente', `para la ${moto} dos pares de espejos`, (L) => f.modo === 'ficticio' ? L.some((l) => l.estado === 'existencia_insuficiente') : null],
    ['agotado', `para la ${moto} los dos espejos`, (L) => f.modo === 'ficticio' ? null : L.every((l) => l.estado !== 'agotado' || !l.en_subtotal)],
  ];
  const detalle = [];
  for (const [n, m, ok] of casos) {
    const [x] = await conversar([m], f);
    const LL = lineasDe(x.r);
    detalle.push({ caso: n, mensaje: m, decision: x.r.decision, lineas: LL, provisional: (x.r.cotizacion?.subtotal_provisional ?? 0) / 100 });
    C.push(chequeo(`búsqueda: ${n}`, ok(LL), LL.map((l) => `${l.pieza}=${l.estado}`).join(', ')));
  }
  const res = informar(`PARES Y CANTIDADES (${f.modo})`, C);
  guardar(`pares-${f.modo === 'ficticio' ? 'ficticio' : 'real'}`, { modo: f.modo, caso_codex: { texto: t.r.texto, lineas: L, provisional: (t.r.cotizacion?.subtotal_provisional ?? 0) / 100 }, detalle, comprobaciones: C, resumen: res });
  console.log(JSON.stringify(res));
  if (res.FAIL) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exit(1); });
