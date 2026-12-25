// Luna 3.2.1 — memoria de los artículos de una cotización (§9). Determinista: motor + inventario real de Morla en SOLO LECTURA.
// Sin GPT, sin escritura. Cada escenario: conversación base + corrección; se mira qué queda pedido (estado del motor).
//   node scripts/luna321/memoria-articulos.mjs
import { conversar } from '../luna31/inventario-lectura.mjs';
const vivos = (estado) => (estado.items || []).filter((x) => x.estado !== 'eliminado').map((x) => [x.k, x.lado, x.posicion, x.color, x.cantidad > 1 ? 'x' + x.cantidad : null].filter(Boolean).join(':'));
export const ESCENARIOS = [
  { id: 'M01', msgs: ['quiero el espejo y la direccional derecha de la platina 125', 'la direccional derecha, olvida el espejo'], ok: (v) => v.some((x) => x.startsWith('direccional:derecho')) && !v.some((x) => x.startsWith('espejo')) },
  { id: 'M02', msgs: ['quiero el espejo y la direccional derecha de la platina 125', 'olvida el espejo'], ok: (v) => v.some((x) => x.startsWith('direccional')) && !v.some((x) => x.startsWith('espejo')) },
  { id: 'M03', msgs: ['el guardalodo delantero y la careta de la pruss 200', 'quita el guardalodo'], ok: (v) => v.some((x) => x.startsWith('careta')) && !v.some((x) => x.startsWith('guardalodo')) },
  { id: 'M04', msgs: ['el guardalodo delantero y la careta de la pruss 200', 'solamente quiero la careta'], ok: (v) => v.length === 1 && v[0].startsWith('careta') },
  { id: 'M05', msgs: ['los dos espejos y la careta de la pruss 200', 'dejame nada mas los dos espejos'], ok: (v) => v.every((x) => x.startsWith('espejo')) && v.length >= 1 },
  { id: 'M06', msgs: ['el guardalodo delantero negro de la pruss 200', 'ya no quiero el negro, mejor el blanco'], ok: (v) => v.some((x) => x.startsWith('guardalodo') && x.includes('blanco')) && !v.some((x) => x.includes('negro')) },
  { id: 'M07', msgs: ['el guardalodo delantero negro de la pruss 200', 'mejor el blanco'], ok: (v) => v.some((x) => x.startsWith('guardalodo') && x.includes('blanco')) },
  { id: 'M08', msgs: ['el guardalodo delantero de la pruss 200', 'cambia el delantero por el trasero'], ok: (v) => v.some((x) => x.startsWith('guardalodo') && x.includes('trasero')) && !v.some((x) => x.includes('delantero')) },
  { id: 'M09', msgs: ['el espejo derecho de la platina 125', 'el derecho no, el izquierdo'], ok: (v) => v.some((x) => x.startsWith('espejo') && x.includes('izquierdo')) && !v.some((x) => x.includes('derecho')) },
  { id: 'M10', msgs: ['los dos espejos de la platina 125', 'de esos dos solamente uno'], ok: (v, txt) => /cu[aá]l de los dos/i.test(txt) || v.filter((x) => x.startsWith('espejo')).length === 1 },
  { id: 'M11', msgs: ['la careta de la pruss 200', 'agrega tambien la palanca de cambio'], ok: (v) => v.some((x) => x.startsWith('careta')) && v.some((x) => /palanca|pedal_cambio/.test(x)) },
  { id: 'M12', msgs: ['el guardalodo delantero y la careta de la pruss 200', 'quita el guardalodo', 'lo otro dejalo asi'], ok: (v, txt, d) => d !== 'derivar' && v.some((x) => x.startsWith('careta')) && !v.some((x) => x.startsWith('guardalodo')) },
  { id: 'M13', msgs: ['quiero el espejo y la direccional derecha de la platina 125', 'olvida el espejo', 'al final si quiero el espejo'], ok: (v) => v.some((x) => x.startsWith('espejo')) && v.some((x) => x.startsWith('direccional')) },
];
if (process.argv[1]?.endsWith('memoria-articulos.mjs')) {
  let ok = 0;
  for (const e of ESCENARIOS) {
    const { estado, turnos } = await conversar(e.msgs);
    const v = vivos(estado), pasa = !!e.ok(v, turnos.at(-1).texto || '', turnos.at(-1).decision); if (pasa) ok++;
    console.log(pasa ? '✓' : '✗', e.id, JSON.stringify(e.msgs.at(-1)), '→', v.join(' | '), '|', (turnos.at(-1).texto || '').slice(0, 90).replace(/\n/g, ' '));
  }
  console.log(`${ok}/${ESCENARIOS.length}`);
}
