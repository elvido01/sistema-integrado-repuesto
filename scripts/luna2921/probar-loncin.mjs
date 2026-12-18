// Luna 2.9.2.1 — caso Loncin Pruss 200 original (2 mensajes) + conversación de memoria (sección 5).
//
//   node scripts/luna2921/probar-loncin.mjs              inventario REAL de Morla, solo lectura
//   node scripts/luna2921/probar-loncin.mjs --ficticio   catálogo ficticio (sin red)
//
// Compara con la referencia histórica de Codex (18/12/2026) y documenta lo que cambió en el inventario.
import { prepararFuente, conversar, lineasDe, informar, chequeo, guardar } from './comun.mjs';
import { probarLoncin, REFERENCIA_CODEX } from '../luna2912/probar-loncin.mjs';

const MEMORIA = ['Tengo una Loncin Pruss 200', 'Necesito los dos espejos', 'También el guardalodo blanco', 'Y la careta sin el foco',
  'Quítame los espejos', 'Cuánto hace todo', 'Ahora para una Platina 100 necesito el pistón estándar', 'Cuánto hace todo'];

async function main() {
  const f = await prepararFuente();
  if (!f) { console.log('OMITIDO: no hay token local de solo lectura (usa --ficticio).'); return; }
  const C = [];
  // 1) Caso original (dos mensajes), con centavos (2.9.2.1: precio exacto por defecto).
  const o = await probarLoncin({ fuente: f.fuente, metadatos: f.metadatos, empresa: f.empresa, sinCentavos: false });
  for (const [k, v] of Object.entries(o.invariantes)) C.push(chequeo('original: ' + k, v));
  const sinCambios = !o.diferencias.length;
  C.push(chequeo('original: igual a la referencia de Codex (códigos, precios, existencias, RD$2,143.49)', sinCambios ? true : f.modo === 'ficticio' ? false : null,
    sinCambios ? '' : o.diferencias.map((d) => `${d.pieza || d.campo}: ${d.campo || ''} ${d.referencia} → ${d.ahora ?? d.diferencia}`).join('; ')));
  C.push(chequeo('original: confirmado RD$1,485.00', o.subtotal_confirmado === 1485 ? true : f.modo === 'ficticio' ? false : null, String(o.subtotal_confirmado)));
  C.push(chequeo('original: el texto dice 2,143.49 o el total vigente', new RegExp(o.subtotal_provisional.toLocaleString('en-US', { minimumFractionDigits: 2 }).replace('.', '\\.')).test(o.texto || '')));
  // 2) Memoria: quitar espejos, total sin espejos, cambio a Platina sin mezclar.
  const T = await conversar(MEMORIA, f);
  const total = T[5].r, platina = T[6].r, totalPlatina = T[7].r;
  const L5 = lineasDe(total);
  const esperado = L5.filter((l) => l.en_subtotal).reduce((s, l) => s + l.importe, 0);
  C.push(chequeo('memoria: «los dos espejos» → derecho + izquierdo', lineasDe(T[1].r).filter((l) => /espejo/i.test(l.pieza)).length === 2));
  C.push(chequeo('memoria: el total final NO incluye los espejos', !L5.some((l) => /espejo/i.test(l.pieza)), L5.map((l) => l.pieza).join(' | ')));
  C.push(chequeo('memoria: total = guardalodo + careta disponibles', Math.round(esperado * 100) === total.cotizacion?.subtotal_provisional && L5.length === 2,
    `RD$${(total.cotizacion?.subtotal_provisional ?? 0) / 100}`));
  C.push(chequeo('memoria: revalida el inventario antes de cotizar el total', (total.rendimiento?.consultas || 0) > 0, `${total.rendimiento?.consultas} consultas`));
  C.push(chequeo('memoria: cambio a Platina 100 detectado', platina.interpretacion?.moto_cambio === true && platina.estado?.moto?.modelo === 'PLATINA'));
  const LP = lineasDe(totalPlatina);
  C.push(chequeo('memoria: el total de la Platina no mezcla piezas de la Loncin', LP.length > 0 && LP.every((l) => !/guardalodo|careta|espejo/i.test(l.pieza)), LP.map((l) => l.pieza).join(' | ')));
  C.push(chequeo('memoria: no vuelve a preguntar la moto', T.every((x, i) => i === 0 || !/de qu[eé] moto|para qu[eé] moto/i.test(x.r.texto || ''))));
  const res = informar(`LONCIN PRUSS 200 (${f.modo})`, C);
  guardar(`loncin-${f.modo === 'ficticio' ? 'ficticio' : 'real'}`, { modo: f.modo, referencia_codex: REFERENCIA_CODEX,
    original: { turnos: o.turnos, lineas: o.lineas, subtotal_confirmado: o.subtotal_confirmado, subtotal_provisional: o.subtotal_provisional, diferencias: o.diferencias, texto: o.texto },
    memoria: T.map((x) => ({ mensaje: x.mensaje, decision: x.r.decision, moto: x.r.estado?.moto?.texto, texto: x.r.texto, lineas: lineasDe(x.r), provisional: (x.r.cotizacion?.subtotal_provisional ?? 0) / 100 })),
    comprobaciones: C, resumen: res });
  console.log(JSON.stringify(res));
  if (res.FAIL) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exit(1); });
