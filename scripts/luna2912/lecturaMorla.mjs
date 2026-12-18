// Luna 2.9.2 — fuente de SOLO LECTURA sobre el inventario real de Repuestos Morla.
//
// Cada consulta va en una transacción `SET TRANSACTION READ ONLY` (PostgreSQL
// rechaza cualquier escritura) y usa las MISMAS funciones que Ventas
// (get_productos_paginados, sugerir_equivalentes_disponibles), con la identidad
// de un usuario cuya empresa activa es Morla (solo para que get_user_tenant()
// resuelva la empresa; no se cambia nada de ese usuario).
//
// Requiere el token local de administración (scripts/secretoLocal.mjs). Sin token
// → la fuente no se crea y los scripts marcan OMITIDO.

import { leerToken } from '../secretoLocal.mjs';

export const MORLA = '00000000-0000-0000-0000-000000000001';
const REF = 'zdvxowpuklbypweyqqki';
const TAG = '$luna29q$';

/** Texto seguro como literal SQL (dólar-citado); rechaza lo que pueda cerrar la cita. */
function lit(v) {
  if (v === null || v === undefined) return 'null';
  const s = String(v);
  if (s.includes(TAG) || s.length > 200) throw new Error('valor no permitido en la consulta de lectura');
  return TAG + s + TAG;
}

export function crearLectura({ tenant = MORLA } = {}) {
  let token;
  try { token = leerToken('SUPABASE_ACCESS_TOKEN'); } catch { return null; }
  if (!token) return null;
  const estadistica = { consultas: 0, ms: 0 };

  // La API de administración corta las conexiones en paralelo: una consulta a la vez,
  // con hasta 3 reintentos ante cortes de red o 429 (una lectura repetida no cambia nada).
  let cola = Promise.resolve();
  function sql(cuerpo) {
    const turno = cola.then(() => conReintentos(() => sqlUnaVez(cuerpo)));
    cola = turno.catch(() => {});
    return turno;
  }
  async function conReintentos(fn) {
    for (let intento = 1; ; intento++) {
      try { return await fn(); }
      catch (e) {
        const red = /fetch failed|ECONNRESET|ETIMEDOUT|429|502|503|504/.test(String(e?.message || e) + String(e?.cause?.code || ''));
        if (!red || intento >= 4) throw e;
        await new Promise((r) => setTimeout(r, 400 * intento));
      }
    }
  }
  async function sqlUnaVez(cuerpo) {
    if (/;\s*\S/.test(cuerpo.replace(new RegExp('\\' + TAG.replace(/\$/g, '\\$') + '[\\s\\S]*?\\' + TAG.replace(/\$/g, '\\$'), 'g'), ''))) {
      throw new Error('una sola sentencia por consulta');
    }
    const t0 = Date.now();
    const query = `BEGIN;
SET TRANSACTION READ ONLY;
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT uta.user_id FROM public.usuario_tenant_activo uta WHERE uta.tenant_id = '${tenant}' ORDER BY uta.user_id LIMIT 1))::text, true);
SELECT (${cuerpo}) AS r, public.get_user_tenant() = '${tenant}' AS empresa_ok;
COMMIT;`;
    const resp = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }),
    });
    const texto = await resp.text();
    estadistica.consultas++; estadistica.ms += Date.now() - t0;
    if (!resp.ok) throw new Error('lectura rechazada (' + resp.status + '): ' + texto.slice(0, 200));
    const filas = JSON.parse(texto);
    const fila = Array.isArray(filas) ? filas.at(-1) : null;
    if (!fila || fila.empresa_ok !== true) throw new Error('la identidad de lectura no resolvió la empresa esperada');
    return fila.r;
  }

  return {
    nombre: 'ventas_solo_lectura',
    estadistica,
    sql,
    async buscar({ termino, marca, modelo, incluirCero = true, limite = 50 }) {
      return (await sql(`SELECT coalesce(json_agg(g), '[]'::json) FROM public.get_productos_paginados(${Number(limite) | 0}, 0, ${lit(termino)}, ${lit(marca)}, ${lit(modelo)}, ${incluirCero ? 'true' : 'false'}) g`)) || [];
    },
    async presentaciones(ids) {
      const lista = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
      if (!lista.length) return new Map();
      const filas = await sql(`SELECT coalesce(json_agg(json_build_object('producto_id', pr.producto_id, 'tipo', pr.tipo, 'cantidad', pr.cantidad, 'precio1', pr.precio1, 'afecta_ft', pr.afecta_ft)), '[]'::json)
        FROM public.presentaciones pr JOIN public.productos p ON p.id = pr.producto_id
        WHERE p.tenant_id = '${tenant}' AND pr.producto_id = ANY(ARRAY[${lista.map((x) => `'${x}'`).join(',')}]::uuid[])`);
      const m = new Map(lista.map((id) => [id, []]));
      for (const f of filas || []) m.get(f.producto_id)?.push({ tipo: f.tipo, cantidad: f.cantidad, precio1: f.precio1, afecta_ft: !!f.afecta_ft });
      return m;
    },
    async equivalentes(productoId) {
      if (!/^[0-9a-f-]{36}$/i.test(productoId)) return [];
      return (await sql(`SELECT coalesce(json_agg(e), '[]'::json) FROM public.sugerir_equivalentes_disponibles('${productoId}') e`)) || [];
    },
    async suplidor(lineas) {
      // Mismo criterio que validacionComercial.suplidorVigente: activo, disponible, ≥1 y de menos de 24 h.
      const cods = lineas.map((l) => l.codigo).filter(Boolean);
      if (!cods.length) return new Map();
      const filas = await sql(`SELECT coalesce(json_agg(json_build_object('codigo', p.codigo, 'confirmado', true)), '[]'::json)
        FROM public.productos p JOIN public.producto_suplidor_equivalencias e ON e.producto_id = p.id AND e.tenant_id = p.tenant_id
        JOIN public.suplidores_locales s ON s.id = e.suplidor_id AND s.tenant_id = p.tenant_id
        WHERE p.tenant_id = '${tenant}' AND p.codigo = ANY(ARRAY[${cods.map(lit).join(',')}]) AND s.activo AND e.disponible
          AND e.existencia_suplidor >= 1 AND e.actualizado_at > now() - interval '24 hours'`).catch(() => []);
      return new Map((filas || []).map((f) => [f.codigo, { confirmado: true }]));
    },
    async metadatos() {
      return await sql(`SELECT json_build_object(
        'marcas', (SELECT coalesce(json_agg(nombre), '[]'::json) FROM public.marcas WHERE tenant_id = '${tenant}'),
        'modelos', (SELECT coalesce(json_agg(nombre), '[]'::json) FROM public.modelos WHERE tenant_id = '${tenant}'))`);
    },
    /** Prueba de que la transacción es de solo lectura: un INSERT tiene que fallar. */
    async probarSoloLectura() {
      // Una tabla TEMPORAL (inofensiva aunque pasara) tampoco se puede crear en READ ONLY.
      const resp = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'BEGIN;\nSET TRANSACTION READ ONLY;\nCREATE TEMP TABLE luna29_prueba_lectura (x int);\nROLLBACK;' }),
      });
      estadistica.consultas++;
      const texto = await resp.text();
      return !resp.ok && /read-only transaction/i.test(texto);
    },
  };
}
