// Estado corto del laboratorio (solo lectura). --esperar: vuelve cuando no quede nada corriendo.
import { sql, ESTADO } from '../luna2923c/nube.mjs';
const VIVO = ['PENDIENTE', 'VALIDANDO', 'PILOTO', 'EN_EJECUCION'];
for (;;) {
  const e = (await sql(ESTADO))[0].r, D = e.examenes.slice(6);
  if (!process.argv.includes('--esperar') || !D.some((x) => VIVO.slice(1).includes(x.estado)) && (!D.some((x) => x.estado === 'PENDIENTE') || !e.despachador)) {
    for (const x of D) console.log(x.codigo, x.tipo, x.estado, x.aprobado ?? '', x.motivo || '', JSON.stringify(x.unidades), JSON.stringify(x.veredictos), 'US$' + (x.usd ?? 0), x.huella);
    console.log('presupuesto', e.presupuesto.gastado_usd, 'oficial', e.presupuesto.gastado_oficial_usd, 'llamadas', e.presupuesto.llamadas, 'despachador', e.despachador); break;
  }
  await new Promise((r) => setTimeout(r, 15000));
}
