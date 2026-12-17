// Etapa 2.8.3-B — reproducción EXACTA de los escenarios independientes de
// Codex (auditoría de la 2.8.2.1) sobre PostgreSQL 17 aislado y proveedor
// FALSO (nada real).
//   node scripts/luna283/reproducir-codex.mjs antes     (código 2.8.2.1, sin la 2.8.3)
//   node scripts/luna283/reproducir-codex.mjs despues   (con la 2.8.3)
// Evidencia: docs/evidencias/luna283ab/reproduccion-codex-<etapa>.json
//
// Escenario de Codex: modo aprobación manual, consentimiento ANTERIOR válido;
// el cliente escribe una de las tres frases ANTES de la aprobación humana;
// una persona intenta aprobar; corre el lote de envío. Codex midió:
// «aprobado, apto, 1 envío simulado» con la 2.8.2.1. Se repite igual y,
// para comparar, la misma frase DESPUÉS de aprobar (Codex: 0 envíos).
import { mkdirSync, writeFileSync } from 'node:fs';
import { iniciarBanco, proveedorFalso, A, ADMIN_A, T, H } from '../luna27/banco.mjs';
import { ejecutarLote } from '../../supabase/functions/_shared/seguimientoLuna.mjs';

process.env.LUNA283_COMPAT = '0';
const etapa = process.argv[2] === 'despues' ? 'despues' : 'antes';
const b = await iniciarBanco({ sin283: etapa === 'antes' });
const MIN = 60000;
const fila = async (s, a) => (await b.q(s, a)).rows[0];
const como = (u, sql, args) => b.comoUsuario(u, sql, args);
const salida = { etapa, instalado: { e2821: b.con2821, e283: b.con283 }, escenarios: [] };
const FRASES = ['Me niego a que vuelvan a escribirme.', 'No estoy de acuerdo con que vuelvan a contactarme.', 'Olvídate de escribirme.'];
const lote = (prov) => ejecutarLote({ rpc: (n, a) => b.rpcServicio(n, a), envioReal: true, ms: 200,
  enviar: (x) => prov.enviar(x), historial: (x) => prov.historial(x) });

try {
  for (const momento of ['antes_de_aprobar', 'despues_de_aprobar']) {
    for (const texto of FRASES) {
      await b.reset(); await b.usarPrecioDeProduccion();
      await b.permitirEnvio('aprobacion');
      const c = await b.caso();                     // consentimiento general válido ANTERIOR
      await b.evaluar();
      let o = await b.opp(c.ficha);
      let aprobacion = null;
      if (momento === 'antes_de_aprobar') {
        await b.mensaje(A, c.chat, 'user', texto, T - 20 * H + MIN * 30);
        await b.evaluar();
        o = await b.opp(c.ficha);
      }
      try {
        await como(ADMIN_A, 'select public.luna27_accion($1, $2, $3::jsonb) r', [o.id, 'aprobar', JSON.stringify({ entrada: o.entrada?.huella })]);
        aprobacion = 'aprobada';
      } catch (e) { aprobacion = 'rechazada: ' + e.message; }
      if (momento === 'despues_de_aprobar') { await b.mensaje(A, c.chat, 'user', texto, T - MIN); await b.evaluar(); }
      const d = await b.opp(c.ficha);
      const prov = proveedorFalso(); await lote(prov);
      const clase = (await fila('select luna_privada.clasificar_consentimiento_277($1) r', [texto])).r;
      salida.escenarios.push({ momento, texto, clase, aprobacion, estado: d.estado, motivo: d.motivo, decision_antes_del_lote: d.decision,
        envios_simulados: prov.envios, correcto: prov.envios === 0 });
      console.log(`${prov.envios === 0 ? '✔' : '✘'} ${momento} «${texto}» clase=${clase} aprobación=${aprobacion.slice(0, 40)} envíos=${prov.envios}`);
    }
  }
} finally {
  await b.cerrar();
}
const correctos = salida.escenarios.filter((x) => x.correcto).length;
mkdirSync('docs/evidencias/luna283ab', { recursive: true });
writeFileSync(`docs/evidencias/luna283ab/reproduccion-codex-${etapa}.json`, JSON.stringify({ ...salida, generado: new Date().toISOString(),
  total: salida.escenarios.length, correctos, envios_reales: 0, motor: 'PostgreSQL 17 embebido (aislado) + proveedor falso' }, null, 1) + '\n');
console.log(`\n${etapa}: ${correctos}/${salida.escenarios.length} escenarios sin envío`);
