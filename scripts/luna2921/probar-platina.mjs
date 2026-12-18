// Luna 2.9.2.1 — Fallo 1 de Codex: «Para Platina 100 necesito pistón estándar y juntas de cilindro»
// salía «Para tu Wstandar Platina 100…» (la medida STD se tomó por la marca WSTANDAR).
//
//   node scripts/luna2921/probar-platina.mjs              inventario REAL de Morla, solo lectura
//   node scripts/luna2921/probar-platina.mjs --ficticio   catálogo ficticio (sin red)
import { prepararFuente, conversar, lineasDe, informar, chequeo, guardar } from './comun.mjs';

const REFERENCIA = { codigo: 'Y-6221', descripcion: 'PISTON PLATINA 100 STD RHYNO', marca_repuesto: 'BAJAJ', precio: 549.99, existencia: 2, fecha: '2026-12-18' };
const MEDIDAS = [['estándar', 'STD'], ['standard', 'STD'], ['std', 'STD'], ['0.25', '0.25'], ['0.50', '0.50'], ['0.75', '0.75'], ['1.00', '1.00']];

async function main() {
  const f = await prepararFuente();
  if (!f) { console.log('OMITIDO: no hay token local de solo lectura (usa --ficticio).'); return; }
  const [t] = await conversar(['Para Platina 100 necesito pistón estándar y juntas de cilindro'], f);
  const r = t.r;
  const lineas = lineasDe(r);
  const piston = lineas.find((l) => /pist/i.test(l.pieza));
  const textoTodo = JSON.stringify({ texto: r.texto, moto: r.estado?.moto, interp: r.interpretacion });
  const C = [
    chequeo('ninguna «Wstandar» (ni marca de moto ni texto)', !/wstandar/i.test(textoTodo)),
    chequeo('moto: Platina 100', r.estado?.moto?.modelo === 'PLATINA' && String(r.estado?.moto?.cc) === '100', r.estado?.moto?.texto),
    chequeo('marca de la moto no es una especificación', !['WSTANDAR', 'STANDARD', 'STD'].includes(String(r.estado?.moto?.marca || '').toUpperCase()), String(r.estado?.moto?.marca)),
    chequeo('pistón con medida STD', piston?.pieza?.includes('STD'), piston?.pieza),
    chequeo('pistón = ' + REFERENCIA.codigo, f.modo === 'ficticio' || piston?.codigo === REFERENCIA.codigo, piston?.codigo),
    chequeo('precio exacto con centavos (RD$549.99)', piston?.precio === REFERENCIA.precio ? true : f.modo === 'real_solo_lectura' && piston?.precio ? null : false,
      `ahora ${piston?.precio}; referencia ${REFERENCIA.precio}`),
    chequeo('el texto dice el precio con centavos', /549\.99/.test(r.texto || '') || (f.modo === 'real_solo_lectura' && piston?.precio !== REFERENCIA.precio ? null : false)),
    chequeo('juntas de cilindro: interpretadas (no se inventan)', lineas.some((l) => /junta/i.test(l.pieza)), lineas.filter((l) => /junta/i.test(l.pieza)).map((l) => l.estado).join(', ')),
    chequeo('supervisor autoriza', r.supervisor?.autorizada === true),
  ];
  // Medidas reconocidas (sin buscar): estándar, standard, STD, 0.25, 0.50, 0.75, 1.00 — nunca marca.
  for (const [w, esp] of MEDIDAS) {
    const [m] = await conversar([`Para Platina 100 el pistón ${w}`], { ...f, fuente: { buscar: async () => [], nombre: 'vacía' } });
    const p = m.r.interpretacion?.productos?.[0];
    C.push(chequeo(`«pistón ${w}» → medida ${esp}, sin marca`, p?.medida === esp && !m.r.estado?.moto?.marca?.match(/STAND|STD/i), `medida ${p?.medida}, marca ${m.r.estado?.moto?.marca}`));
  }
  const res = informar(`PLATINA 100 (${f.modo})`, C);
  guardar(`platina-${f.modo === 'ficticio' ? 'ficticio' : 'real'}`, { modo: f.modo, referencia: REFERENCIA, decision: r.decision, texto: r.texto, lineas, supervisor: r.supervisor?.autorizada,
    comprobaciones: C, resumen: res, rendimiento: { consultas: r.rendimiento.consultas, ms: Math.round(r.rendimiento.total_ms) } });
  console.log(JSON.stringify(res));
  if (res.FAIL) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exit(1); });
