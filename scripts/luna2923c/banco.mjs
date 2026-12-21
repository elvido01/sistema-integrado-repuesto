// Luna 2.9.2.3-C — banco local del laboratorio en la nube: PostgreSQL 17 real y temporal + la MISMA función
// empaquetada que se despliega. Imita PostgREST (rol, sesión, READ ONLY para funciones STABLE), pg_net (guarda
// la llamada y el banco la entrega), pg_cron (tabla) y OpenAI (respuestas simuladas, NUNCA cuentan como reales).
import { readFileSync } from 'node:fs';
import { iniciarBanco, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A } from '../luna27/banco.mjs';
import { interpretarSimulado, redactarSimulado } from '../../supabase/functions/_shared/luna2922/proveedores.mjs';
export { A, B, ADMIN_A, ADMIN_B, VENDEDOR_A };

export const URL_BASE = 'https://zdvxowpuklbypweyqqki.supabase.co', SERVICIO = 'llave-servicio-prueba', ANON = 'llave-anon-prueba';
const COMERCIO = `
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
  returns bigint language sql as $$ insert into net.llamadas(url, headers, body) values (url, headers, body) returning id $$;
create table usuario_tenant_activo(user_id uuid primary key, tenant_id uuid, updated_at timestamptz default now());
insert into usuario_tenant_activo values ('${ADMIN_A}','${A}'), ('${ADMIN_B}','${B}');
alter table config_empresa add column direccion1 text, add column crm_agente_info text;
create table marcas(tenant_id uuid, nombre text); create table modelos(tenant_id uuid, nombre text);
create table presentaciones(producto_id uuid, tipo text, cantidad numeric, precio1 numeric, afecta_ft boolean);
create table producto_suplidor_equivalencias(producto_id uuid, tenant_id uuid, suplidor_local_id uuid, disponible boolean, existencia_suplidor numeric, actualizado_at timestamptz);
create table suplidores_locales(id uuid, tenant_id uuid, activo boolean);
insert into productos(tenant_id, descripcion, codigo) values ('${A}','PISTON STD PLATINA 100','Y-6221'), ('${B}','PRODUCTO DE OTRA EMPRESA','AJENO-1');
insert into marcas values ('${A}','BAJAJ'); insert into modelos values ('${A}','PLATINA 100');
-- Igual que producción: la empresa sale de la sesión, no de un argumento. Si el término es «ESCRIBE», intenta escribir (debe fallar).
create function escribe_prueba() returns int language sql volatile as $$ update public.productos set descripcion = 'X' returning 1 $$;
create function get_productos_paginados(p_limit int, p_offset int, p_search text, p_marca text, p_modelo text, p_cero boolean, p_x text default null)
  returns table(id uuid, codigo text, descripcion text, precio numeric, existencia numeric) language plpgsql stable security definer as $$
begin if p_search = 'ESCRIBE' then perform public.escribe_prueba(); end if;
  return query select p.id, p.codigo, p.descripcion, 549.99::numeric, 2::numeric from public.productos p where p.tenant_id = public.get_user_tenant() limit p_limit; end $$;
create function sugerir_equivalentes_disponibles(p uuid) returns table(id uuid) language sql stable as $$ select null::uuid where false $$;
`;

/** Respuesta con forma de la API, a partir de lo que de verdad viaja en la petición. */
export function respuestaSimulada(peticion) {
  const u = peticion.messages.at(-1).content, esquema = peticion.response_format?.json_schema?.name;
  if (esquema === 'verificacion') return { intencion: 'listo' };
  const ficha = JSON.parse(u.match(/FICHA COMERCIAL[^\n]*\n(\{[\s\S]*?\})\n\nHISTORIAL/)[1]);
  const texto = (u.match(/MENSAJE ACTUAL DEL CLIENTE[^\n]*\n<<<\n([\s\S]*?)\n>>>/) || [])[1] || '';
  ficha.mensaje_actual = { texto, texto_completo: texto }; ficha.fragmentos = [];
  const i = interpretarSimulado(ficha);
  if (esquema === 'interpretacion') {
    const nulos = { mensaje: null, referencia: null, codigo: null, termino: null, marca: null, modelo: null, motivo: null, tipo: null, descripcion: null };
    return { intencion: i.intencion, objetivo: i.objetivo || '', faltante: i.faltante || [], herramientas: (i.herramientas || []).map((h) => ({ nombre: h.nombre, args: { ...nulos, ...h.args } })) };
  }
  const evid = [...u.matchAll(/^(\S+) (\w+) \[(\w+)\] → (.*)$/gm)].map((m) => { let datos = {}; try { datos = JSON.parse(m[4]); } catch { /* recortada */ } return { id: m[1], herramienta: m[2], estado: m[3], datos }; });
  const r = redactarSimulado(ficha, i, evid, u.includes('EL SUPERVISOR BLOQUEÓ') ? [1] : []);
  return { accion: r.accion, respuesta: r.respuesta ?? null, afirmaciones: r.afirmaciones || [], resumen_interno: r.resumen_interno ?? null, justificacion: 'simulado' };
}

/** openai: { interceptar(peticion, n) → Response | 'corte' | undefined } para inyectar fallos. */
/** soloC: instala el laboratorio como quedó en 2.9.2.3-C (para probar esa versión y la migración D). */
export async function bancoLab({ simularPaquete, lote, openai = {}, soloC = false } = {}) {
  const banco = await iniciarBanco({ sinInstalar: true, sin283: true });
  const { q, pool } = banco;
  await q('alter table net.llamadas add column body jsonb');
  await q('drop function net.http_post(text,jsonb,jsonb,integer)');
  await q(COMERCIO);
  await q(readFileSync('sql/luna_lab_2923c.sql', 'utf8'));
  await q(readFileSync('sql/luna_lab_2923c_arreglo_inventario.sql', 'utf8'));
  if (!soloC) await q(readFileSync('sql/luna_lab_2923d.sql', 'utf8'));
  const paquete = simularPaquete || await import('../../supabase/functions/luna-laboratorio/paquete.mjs');
  const leerFirmas = async () => new Map((await q(`select p.proname, p.provolatile v, p.proargnames[1:p.pronargs] n, array(select format_type(t, null) from unnest(p.proargtypes) t) t from pg_proc p where proname like 'luna\\_lab\\_%' and pronamespace = 'public'::regnamespace`)).rows.map((f) => [f.proname, f]));
  let firmas = await leerFirmas();
  const red = { openai: 0, otras: [], peticiones: [], rpc: 0, sinConsumo: 0 };

  /** Como PostgREST: rol por la llave, claims de la sesión y transacción READ ONLY si la función es STABLE. */
  async function rpc(nombre, p, { rol = 'service_role', uid = null, tenant = null } = {}) {
    const f = firmas.get(nombre);
    if (!f) return { status: 404, cuerpo: { message: 'no existe' } };
    const c = await pool.connect();
    try {
      await c.query(f.v === 'v' ? 'begin' : 'begin read only');
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(uid ? { sub: uid, role: rol, ...(tenant ? { tenant } : {}) } : { role: rol })]);
      await c.query(`set local role ${rol}`);
      const args = Object.entries(p);
      const r = await c.query(`select public.${nombre}(${args.map(([k], i) => `${k} => $${i + 1}::${f.t[f.n.indexOf(k)]}`).join(', ')}) r`, args.map(([k, v]) => (v == null ? null : f.t[f.n.indexOf(k)] === 'jsonb' ? JSON.stringify(v) : v)));
      await c.query('commit');
      return { status: 200, cuerpo: r.rows[0].r };
    } catch (e) { await c.query('rollback').catch(() => {}); return { status: e.code === '42501' ? 403 : 400, cuerpo: { message: e.message, code: e.code } }; }
    finally { c.release(); }
  }
  const sesiones = { 'jwt-admin-a': { rol: 'authenticated', uid: ADMIN_A }, 'jwt-admin-b': { rol: 'authenticated', uid: ADMIN_B }, 'jwt-vendedor-a': { rol: 'authenticated', uid: VENDEDOR_A } };
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  async function fetchImpl(url, init = {}) {
    const u = new URL(String(url));
    if (u.origin === URL_BASE) {
      red.rpc++;
      const token = String(init.headers.Authorization).replace('Bearer ', '');
      const quien = token === SERVICIO ? { rol: 'service_role' } : sesiones[token];
      if (!quien) return json({ message: 'JWT inválido' }, 401);
      const r = await rpc(u.pathname.split('/').pop(), JSON.parse(init.body), quien);
      return json(r.cuerpo, r.status);
    }
    if (u.href === 'https://api.openai.com/v1/models/gpt-6-luna') return json({ id: 'gpt-6-luna', object: 'model', owned_by: 'openai', created: 1 });
    if (u.href !== 'https://api.openai.com/v1/chat/completions') { red.otras.push(u.href); throw new Error('red no prevista'); }
    const peticion = JSON.parse(init.body), n = ++red.openai;
    red.peticiones.push(peticion);
    const x = await openai.interceptar?.(peticion, n);
    if (x === 'corte') throw new TypeError('fetch failed');
    if (x) return x;
    return json({ id: 'sim-' + n, model: 'gpt-6-luna', choices: [{ message: { content: JSON.stringify(respuestaSimulada(peticion)) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: Math.round(init.body.length / 4), completion_tokens: 120, prompt_tokens_details: { cached_tokens: 0 } } });
  }
  const tareas = [];
  const crear = (o = {}) => paquete.crearLaboratorio({ urlBase: URL_BASE, llaveServicio: SERVICIO, llaveAnon: ANON, leerClave: () => 'clave-de-prueba', huella: paquete.HUELLA, fetchImpl, enSegundoPlano: (p) => tareas.push(p), ...(lote ? { lote: { ...paquete.LOTE, ...lote } } : {}), ...o });
  let atender = crear();
  let entregado = 0;
  const pedir = (body, headers = {}) => atender(new Request('http://local/luna-laboratorio', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }));
  return {
    ...banco, rpc, refrescar: async () => { firmas = await leerFirmas(); }, red, paquete, pedir, tareas, usar: (o) => { atender = crear(o); },
    panel: async (accion, p = {}, uid = ADMIN_A, extra = {}) => rpc('luna_lab_panel', { p_accion: accion, p }, { rol: 'authenticated', uid, ...extra }),
    /** Entrega las llamadas pendientes de pg_net hasta que no quede ninguna (o hasta el máximo). */
    async mover({ max = 500, hasta } = {}) {
      let n = 0;
      while (n < max) {
        const { rows } = await q('select id, body from net.llamadas where id > $1 order by id limit 1', [entregado]);
        if (!rows.length) break;
        entregado = Number(rows[0].id); n++;
        await pedir(rows[0].body);
        await Promise.all(tareas.splice(0));
        if (await hasta?.()) break;
      }
      return n;
    },
    examenes: async () => (await q('select * from luna_lab.examenes order by codigo')).rows,
  };
}

export function contador(titulo) {
  const C = [];
  return { C, ok: (nombre, v, detalle = '') => { C.push({ nombre, resultado: v ? 'PASS' : 'FAIL', detalle: v ? '' : String(detalle ?? '').slice(0, 300) }); if (!v) console.log('  FAIL', nombre, '—', String(detalle ?? '').slice(0, 300)); },
    fin: () => { const F = C.filter((c) => c.resultado !== 'PASS').length; console.log(`${titulo}: ${C.length - F} PASS, ${F} FAIL`); return { titulo, PASS: C.length - F, FAIL: F, comprobaciones: C }; } };
}
