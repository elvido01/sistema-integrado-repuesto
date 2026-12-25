// Luna 3.2.1 — banco determinista del ANÁLISIS del motor (sin red, sin GPT, sin base): qué pieza, qué moto y qué se descarta.
//   node scripts/luna321/banco-motor.mjs ["texto" ...]
import { analizarMensaje } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { prepararMetadatos } from '../../supabase/functions/_shared/luna29/moto.mjs';
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';
import { meta as metaCruda } from '../luna31/inventario-lectura.mjs';
const meta = prepararMetadatos({ marcas: metaCruda.marcas, modelos: metaCruda.modelos });
meta.palabras = new Set([...meta.modelos, ...meta.marcas].flatMap((m) => plano(m.nombre).split(' ')).filter((w) => w.length >= 2));
export function analizar(texto, contexto = {}) {
  const a = analizarMensaje(texto, { meta, contexto });
  return { moto: a.moto ? [a.moto.marca, a.moto.modelo, a.moto.cc, a.moto.estado].filter(Boolean).join(' ') : null,
    piezas: (a.pedido?.items || []).map((x) => [x.k, x.lado, x.posicion, x.color, x.cantidad, x.medida].filter((v) => v != null && v !== 1).join(':')),
    descartes: (a.pedido?.descartes || a.pedido?.negados || []).map((x) => x.k || x), intencion: a.intencion?.intencion };
}
if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('banco-motor.mjs')) {
  const textos = process.argv.slice(2);
  for (const t of textos) console.log(JSON.stringify(analizar(t)), '←', t);
}
