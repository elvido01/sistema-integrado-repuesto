// Luna 2.9.2.3-D — congela la PRIMERA ejecución real de la etapa C (EX-0001…EX-0006). Solo lee la base.
// Se escribe UNA vez: si la línea base ya existe, no se toca (para compararla: --comprobar).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { sql } from '../luna2923c/nube.mjs';
import { empaquetar } from '../luna2923c/empaquetar.mjs';
import { huellas } from '../luna2923/comun.mjs';
import { EVID, guardar, leer, sha } from './evidencia.mjs';

const CODIGOS = "'EX-0001','EX-0002','EX-0003','EX-0004','EX-0005','EX-0006'";
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
async function traer() {
  const examenes = await uno(`select json_agg(to_jsonb(e) - 'boleto_hash' - 'trabajador' - 'creado_por' - 'tenant_id' order by codigo) from luna_lab.examenes e where codigo in (${CODIGOS})`);
  const unidades = [], llamadas = [];
  for (let i = 0; ; i += 20) { const f = await uno(`select coalesce(json_agg(x), '[]') from (select e.codigo, u.orden, u.clave, u.contacto, u.estado, u.huella, u.veredicto, u.critica, u.error, u.resultado from luna_lab.unidades u join luna_lab.examenes e on e.id = u.examen_id where e.codigo in (${CODIGOS}) order by e.codigo, u.orden limit 20 offset ${i}) x`); unidades.push(...f); if (f.length < 20) break; }
  for (let i = 0; ; i += 200) { const f = await uno(`select coalesce(json_agg(x), '[]') from (select e.codigo, l.clave, l.fase, l.estado, l.costo_usd, l.costo_oficial_usd, l.modelo_respuesta, l.usage, l.respuesta, l.meta, l.creado_en, l.cerrado_en from luna_lab.llamadas l join luna_lab.examenes e on e.id = l.examen_id where e.codigo in (${CODIGOS}) order by l.creado_en, l.clave limit 200 offset ${i}) x`); llamadas.push(...f); if (f.length < 200) break; }
  return { examenes, unidades, llamadas, presupuesto: await uno(`select row_to_json(p) from luna_lab.presupuestos p where etapa = '2.9.2.3-C'`) };
}
const comprobar = process.argv.includes('--comprobar');
if (!comprobar && existsSync(join(EVID, 'linea-base-etapa-c.json'))) { console.error('La línea base ya existe: es inmutable.'); process.exit(1); }
const d = await traer();
const contenido = { examenes: d.examenes, unidades: d.unidades, llamadas: d.llamadas };
const huella = sha(JSON.stringify(contenido));
if (comprobar) {
  const b = leer('linea-base-etapa-c.json'), propia = sha(JSON.stringify(b.contenido));
  console.log(propia === b.sha256_contenido ? 'PASS el archivo no se ha tocado' : 'FAIL el archivo cambió', huella === b.sha256_contenido ? '· PASS la base conserva los mismos resultados' : '· FAIL la base cambió');
  if (propia !== b.sha256_contenido || huella !== b.sha256_contenido) process.exitCode = 1;
} else {
  const p = await empaquetar(), H = huellas();
  guardar('linea-base-etapa-c.json', { etapa: '2.9.2.3-C', que_es: 'primera ejecución REAL de GPT-6 Luna en el laboratorio, antes de cualquier corrección de 2.9.2.3-D. INMUTABLE.', sha256_contenido: huella,
    commit: execSync('git rev-parse HEAD').toString().trim(), huella_paquete: p.huella, huellas: H, presupuesto_al_congelar: d.presupuesto, conteo: { examenes: d.examenes.length, unidades: d.unidades.length, llamadas: d.llamadas.length }, contenido }, { compacto: true });
  console.log(huella, d.examenes.length, d.unidades.length, d.llamadas.length, p.huella.slice(0, 12), JSON.stringify(d.presupuesto));
}
