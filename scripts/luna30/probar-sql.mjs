// Luna 3.0 — pruebas del BORRADOR sql/luna_30_memoria_visual_borrador.sql en PostgreSQL aislado.
//
// El banco no trae pgvector: los bloques <VECTOR> se sustituyen por un equivalente
// DECLARADO (real[] + coseno en SQL) que prueba la LÓGICA de aislamiento de la
// búsqueda, y <STORAGE> se omite. El SQL de pgvector y de Storage queda
// «NO VERIFICABLE» aquí. Resultado: docs/evidencias/luna30/pruebas-sql.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { iniciarBanco, A, B, ADMIN_A, ADMIN_B, VENDEDOR_A } from '../luna27/banco.mjs';

const ORIGINAL = readFileSync('sql/luna_30_memoria_visual_borrador.sql', 'utf8');
const REV = readFileSync('sql/luna_30_memoria_visual_borrador_revertir.sql', 'utf8');
const SUSTITUTO = `
create table if not exists public.luna_vis_embeddings (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null,
  archivo_id uuid not null references public.luna_vis_archivos(id) on delete cascade,
  modelo_embedding text not null references public.luna_vis_modelos_embedding(id),
  embedding real[] not null, creado_en timestamptz not null default now(), unique (archivo_id, modelo_embedding));
create or replace function public.luna_vis_coseno(a real[], b real[]) returns real language sql immutable as
  $c$ select (sum(x * y) / nullif(sqrt(sum(x * x)) * sqrt(sum(y * y)), 0))::real from unnest(a, b) u(x, y) $c$;
create or replace function public.luna_vis_buscar(p_embedding real[], p_modelo text, p_tipo text default null, p_k integer default 5)
returns table (referencia_id uuid, similitud real, nivel text, tipo text, modelo_id uuid, categoria_id uuid, producto_id uuid)
language sql stable security definer set search_path = public as $f$
  select r.id, public.luna_vis_coseno(e.embedding, p_embedding), r.nivel, r.tipo, r.modelo_id, r.categoria_id,
         case when r.tenant_id = public.get_user_tenant() then r.producto_id end
    from public.luna_vis_embeddings e
    join public.luna_vis_referencia_archivos ra on ra.archivo_id = e.archivo_id
    join public.luna_vis_referencias r on r.id = ra.referencia_id
   where public.luna_vis_es_miembro() and e.modelo_embedding = p_modelo and r.estado = 'verificada'
     and (p_tipo is null or r.tipo = p_tipo)
     and (r.tenant_id = public.get_user_tenant() or r.nivel in ('general', 'compartido'))
     and (e.tenant_id = public.get_user_tenant() or r.nivel in ('general', 'compartido'))
   order by public.luna_vis_coseno(e.embedding, p_embedding) desc
   limit least(greatest(p_k, 1), 20) $f$;
grant execute on function public.luna_vis_buscar(real[], text, text, integer) to authenticated;`;
let n = 0;
const MIG = ORIGINAL.replace(/-- <VECTOR>[\s\S]*?-- <\/VECTOR>/g, () => (n++ === 0 ? SUSTITUTO : '')).replace(/-- <STORAGE>[\s\S]*?-- <\/STORAGE>/g, '');

const resultados = [];
async function prueba(id, nombre, fn, estado = 'PASS') {
  try { await fn(); resultados.push({ id, nombre, resultado: estado }); }
  catch (e) { resultados.push({ id, nombre, resultado: 'FAIL', error: String(e?.message || e).slice(0, 300) }); }
}
const debe = (c, m) => { if (!c) throw new Error(m); };
async function falla(p, re) { try { await p; } catch (e) { if (re && !re.test(e.message)) throw new Error('otro error: ' + e.message); return; } throw new Error('debía fallar'); }

async function main() {
  const b = await iniciarBanco({ sinInstalar: true });
  const como = (u, sql, args) => b.comoUsuario(u, sql, args);
  try {
    await b.q(`insert into tenants values ('${A}','A'),('${B}','B') on conflict do nothing;
      insert into profiles values ('${ADMIN_A}','${A}','admin'),('${ADMIN_B}','${B}','admin'),('${VENDEDOR_A}','${A}','vendedor') on conflict do nothing;`);
    // Solo en el banco: auth.uid() tolera un claims vacío (conexiones reutilizadas del pool).
    await b.q(`create or replace function auth.uid() returns uuid language sql stable as $u$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid $u$`);
    await prueba('V01', 'el borrador se instala (sin pgvector/Storage, sustituidos) y es repetible', async () => { await b.q(MIG); await b.q(MIG); });
    // Datos de prueba (como lo haría una Edge Function con service_role).
    const archivo = async (t, origen, extra = '') => (await b.q(`insert into luna_vis_archivos (tenant_id, ruta, sha256, mime, ancho, alto, bytes, origen, base_tratamiento, exif_eliminado${extra ? ', ' + extra.split('=')[0] : ''})
      values ($1, $4, encode(gen_random_bytes(32), 'hex'), 'image/jpeg', 640, 480, 1000, $2, $3, true${extra ? ', ' + extra.split('=')[1] : ''}) returning id`,
      [t, origen, origen === 'cliente' ? 'atencion_cliente' : 'propio', t + '/x.jpg'])).rows[0].id;
    await b.q(`insert into luna_vis_modelos_embedding (id, proveedor, dimensiones) values ('simulado@3', 'prueba-sustituto', 64) on conflict do nothing`);
    await b.q(`create extension if not exists pgcrypto`);
    let refA, archA, archB;
    await prueba('V02', 'una foto con EXIF no se acepta (exif_eliminado debe ser true)', () => falla(b.q(`insert into luna_vis_archivos (tenant_id, ruta, sha256, mime, ancho, alto, bytes, origen, base_tratamiento, exif_eliminado)
      values ('${A}', '${A}/y.jpg', repeat('a',64), 'image/jpeg', 640, 480, 10, 'personal', 'propio', false)`), /check/i));
    await prueba('V03', 'HEIC no se guarda tal cual (se convierte antes)', () => falla(b.q(`insert into luna_vis_archivos (tenant_id, ruta, sha256, mime, ancho, alto, bytes, origen, base_tratamiento, exif_eliminado)
      values ('${A}', '${A}/y.heic', repeat('b',64), 'image/heic', 640, 480, 10, 'personal', 'propio', true)`), /check/i));
    await prueba('V04', 'una foto de cliente no puede marcarse para compartir', () => falla(b.q(`insert into luna_vis_archivos (tenant_id, ruta, sha256, mime, ancho, alto, bytes, origen, base_tratamiento, exif_eliminado, permiso_compartir)
      values ('${A}', '${A}/z.jpg', repeat('c',64), 'image/jpeg', 640, 480, 10, 'cliente', 'atencion_cliente', true, true)`), /check/i));
    await prueba('V05', 'la ruta tiene que empezar con la carpeta de la empresa', () => falla(b.q(`insert into luna_vis_archivos (tenant_id, ruta, sha256, mime, ancho, alto, bytes, origen, base_tratamiento, exif_eliminado)
      values ('${A}', 'publico/x.jpg', repeat('d',64), 'image/jpeg', 640, 480, 10, 'personal', 'propio', true)`), /check/i));
    await prueba('V06', 'el mismo archivo (hash) no se duplica en la empresa', async () => {
      await b.q(`insert into luna_vis_archivos (tenant_id, ruta, sha256, mime, ancho, alto, bytes, origen, base_tratamiento, exif_eliminado) values ('${A}', '${A}/h.jpg', repeat('e',64), 'image/jpeg', 640, 480, 10, 'personal', 'propio', true)`);
      await falla(b.q(`insert into luna_vis_archivos (tenant_id, ruta, sha256, mime, ancho, alto, bytes, origen, base_tratamiento, exif_eliminado) values ('${A}', '${A}/h2.jpg', repeat('e',64), 'image/jpeg', 640, 480, 10, 'personal', 'propio', true)`), /duplicate|unique/i);
    });
    await prueba('V07', 'experto resuelve una revisión: confirmar crea referencia PRIVADA', async () => {
      archA = await archivo(A, 'personal');
      const rev = (await b.q(`insert into luna_vis_revisiones (tenant_id, archivo_id, propuesta, motivo) values ($1, $2, '{"tipo":"repuesto","color":"rojo"}', 'nivel C') returning id`, [A, archA])).rows[0].id;
      const r = await como(ADMIN_A, `select public.luna_vis_resolver_revision('${rev}', 'confirmar') r`);
      refA = r.referencia_id;
      const ref = (await b.q(`select nivel, tenant_id from luna_vis_referencias where id = $1`, [refA])).rows[0];
      debe(ref.nivel === 'privado' && ref.tenant_id === A, JSON.stringify(ref));
      await b.q(`insert into luna_vis_embeddings (tenant_id, archivo_id, modelo_embedding, embedding) values ($1, $2, 'simulado@3', '{1,0,0}')`, [A, archA]);
    });
    await prueba('V08', 'un vendedor sin permiso no puede resolver', async () => {
      const a = await archivo(A, 'personal');
      const rev = (await b.q(`insert into luna_vis_revisiones (tenant_id, archivo_id, propuesta, motivo) values ($1, $2, '{"tipo":"repuesto"}', 'x') returning id`, [A, a])).rows[0].id;
      await falla(como(VENDEDOR_A, `select public.luna_vis_resolver_revision('${rev}', 'confirmar') r`), /experto/);
    });
    await prueba('V09', 'un vendedor CON permiso «luna_aprendizaje» sí puede', async () => {
      await b.q(`insert into user_module_permissions (user_id, module_key, can_view, can_edit) values ($1, 'luna_aprendizaje', true, true)`, [VENDEDOR_A]);
      const a = await archivo(A, 'personal');
      const rev = (await b.q(`insert into luna_vis_revisiones (tenant_id, archivo_id, propuesta, motivo) values ($1, $2, '{"tipo":"moto"}', 'x') returning id`, [A, a])).rows[0].id;
      const r = await como(VENDEDOR_A, `select public.luna_vis_resolver_revision('${rev}', 'confirmar') r`);
      debe(r.ok, 'no resolvió');
    });
    await prueba('V10', 'foto de cliente sin base autorizada: no se vuelve referencia', async () => {
      const a = await archivo(A, 'cliente');
      const rev = (await b.q(`insert into luna_vis_revisiones (tenant_id, archivo_id, propuesta, motivo) values ($1, $2, '{"tipo":"repuesto"}', 'x') returning id`, [A, a])).rows[0].id;
      await falla(como(ADMIN_A, `select public.luna_vis_resolver_revision('${rev}', 'confirmar') r`), /base autorizada/);
    });
    await prueba('V11', '«insuficiente», «desconocida» y «descartar» no crean referencias', async () => {
      for (const ac of ['insuficiente', 'desconocida', 'descartar']) {
        const a = await archivo(A, 'personal');
        const rev = (await b.q(`insert into luna_vis_revisiones (tenant_id, archivo_id, propuesta, motivo) values ($1, $2, '{"tipo":"repuesto"}', 'x') returning id`, [A, a])).rows[0].id;
        const r = await como(ADMIN_A, `select public.luna_vis_resolver_revision('${rev}', '${ac}') r`);
        debe(r.referencia_id === null, ac);
      }
    });
    await prueba('V12', 'otra empresa no ve ni resuelve la bandeja de A', async () => {
      const nB = await como(ADMIN_B, `select count(*)::int r from public.luna_vis_revisiones`);
      debe(nB === 0, 'B ve ' + nB);
      const rev = (await b.q(`select id from luna_vis_revisiones where tenant_id = $1 and estado = 'pendiente' limit 1`, [A])).rows[0]?.id;
      if (rev) await falla(como(ADMIN_B, `select public.luna_vis_resolver_revision('${rev}', 'descartar') r`), /no encontrada/);
    });
    await prueba('V13', 'búsqueda: B no recupera la referencia PRIVADA de A (aislamiento antes de ordenar)', async () => {
      archB = await archivo(B, 'personal');
      const r = await como(ADMIN_B, `select count(*)::int r from public.luna_vis_buscar('{1,0,0}'::real[], 'simulado@3')`);
      debe(r === 0, 'B recuperó ' + r);
      const a = await como(ADMIN_A, `select json_agg(x) r from public.luna_vis_buscar('{1,0,0}'::real[], 'simulado@3') x`);
      debe(a?.[0]?.referencia_id === refA, JSON.stringify(a));
    });
    await prueba('V14', 'lo GENERAL se comparte sin producto; lo privado lleva producto solo para su empresa', async () => {
      const a = await archivo(A, 'referencia_tecnica');
      const ref = (await b.q(`insert into luna_vis_referencias (tenant_id, empresa_origen, nivel, tipo, verificada_por) values (null, $1, 'general', 'moto', $2) returning id`, [A, ADMIN_A])).rows[0].id;
      await b.q(`insert into luna_vis_referencia_archivos (referencia_id, archivo_id) values ($1, $2)`, [ref, a]);
      await b.q(`insert into luna_vis_embeddings (tenant_id, archivo_id, modelo_embedding, embedding) values ($1, $2, 'simulado@3', '{0,1,0}')`, [A, a]);
      const r = await como(ADMIN_B, `select json_agg(x) r from public.luna_vis_buscar('{0,1,0}'::real[], 'simulado@3') x`);
      debe(r?.length === 1 && r[0].nivel === 'general' && r[0].producto_id === null, JSON.stringify(r));
    });
    await prueba('V15', 'lo general no puede llevar empresa ni producto (CHECK)', async () => {
      await falla(b.q(`insert into luna_vis_referencias (tenant_id, empresa_origen, nivel, tipo, verificada_por) values ($1, $1, 'general', 'moto', $2)`, [A, ADMIN_A]), /check/i);
      await falla(b.q(`insert into luna_vis_referencias (tenant_id, empresa_origen, nivel, tipo, producto_id, verificada_por) values (null, $1, 'general', 'moto', gen_random_uuid(), $2)`, [A, ADMIN_A]), /check/i);
    });
    await prueba('V16', 'lo compartido no lleva código de suplidor ni producto', () => falla(b.q(`insert into luna_vis_referencias (tenant_id, empresa_origen, nivel, tipo, codigo_suplidor, verificada_por) values ($1, $1, 'compartido', 'repuesto', 'SUP-1', $2)`, [A, ADMIN_A]), /check/i));
    await prueba('V17', 'retirar una referencia la saca de la búsqueda y queda en el historial', async () => {
      debe(await como(ADMIN_A, `select public.luna_vis_retirar_referencia('${refA}') r`) === true, 'no retiró');
      const n = await como(ADMIN_A, `select count(*)::int r from public.luna_vis_buscar('{1,0,0}'::real[], 'simulado@3') x where x.referencia_id = '${refA}'`);
      const h = (await b.q(`select count(*)::int n from luna_vis_historial where entidad_id = $1`, [refA])).rows[0].n;
      debe(n === 0 && h >= 2, `n=${n} h=${h}`);
    });
    await prueba('V18', 'revocar una foto: queda eliminada, sin permiso y con purga encolada', async () => {
      const a = await archivo(A, 'personal');
      const r = await como(ADMIN_A, `select public.luna_vis_revocar_archivo('${a}') r`);
      const x = (await b.q(`select eliminado_en is not null e, permiso_aprendizaje p, (select count(*)::int from luna_vis_cola where archivo_id = $1 and tarea = 'purgar') c from luna_vis_archivos where id = $1`, [a])).rows[0];
      debe(r.ok && x.e && !x.p && x.c === 1, JSON.stringify(x));
    });
    await prueba('V19', 'borrar el archivo borra sus embeddings (cascada)', async () => {
      await b.q(`delete from luna_vis_archivos where id = $1`, [archB]);
      const a = await archivo(A, 'personal');
      await b.q(`insert into luna_vis_embeddings (tenant_id, archivo_id, modelo_embedding, embedding) values ($1, $2, 'simulado@3', '{0,0,1}')`, [A, a]);
      await b.q(`delete from luna_vis_archivos where id = $1`, [a]);
      const n = (await b.q(`select count(*)::int n from luna_vis_embeddings where archivo_id = $1`, [a])).rows[0].n;
      debe(n === 0, 'quedaron ' + n);
    });
    await prueba('V20', 'nadie escribe directo (solo funciones / service_role)', async () => {
      await falla(como(ADMIN_A, `insert into public.luna_vis_referencias (tenant_id, empresa_origen, tipo, verificada_por) values ('${A}','${A}','moto','${ADMIN_A}') returning 1 r`), /permission denied/);
      await falla(como(ADMIN_A, `delete from public.luna_vis_historial returning 1 r`), /permission denied/);
    });
    await prueba('V21', 'la configuración no puede encenderse en este borrador', () => falla(b.q(`insert into luna_vis_config (tenant_id, activo) values ('${A}', true)`), /check/i));
    await prueba('V22', 'reversión con datos: tablas conservadas sin acceso; funciones fuera', async () => {
      await b.q(REV);
      const f = (await b.q(`select coalesce(json_agg(proname order by proname), '[]') n from pg_proc where proname like 'luna_vis\\_%'`)).rows[0].n;
      const t = (await b.q(`select count(*)::int n from pg_class where relname = 'luna_vis_referencias'`)).rows[0].n;
      // Solo quedan los SUSTITUTOS del banco (real[]), que no son parte del borrador.
      debe(t === 1 && f.every((x) => ['luna_vis_coseno', 'luna_vis_buscar'].includes(x)), `f=${JSON.stringify(f)} t=${t}`);
    });
    resultados.push({ id: 'V23', nombre: 'SQL real de pgvector (vector(768), HNSW, operador <=>) y Storage', resultado: 'NO VERIFICABLE', motivo: 'el banco aislado no trae pgvector ni el esquema storage' });
  } finally { await b.cerrar(); }
  const pass = resultados.filter((r) => r.resultado === 'PASS').length, fail = resultados.filter((r) => r.resultado === 'FAIL').length;
  mkdirSync('docs/evidencias/luna30', { recursive: true });
  writeFileSync('docs/evidencias/luna30/pruebas-sql.json', JSON.stringify({ generado: new Date().toISOString(), borrador: 'sql/luna_30_memoria_visual_borrador.sql',
    banco: 'PostgreSQL 17 aislado sin pgvector', total: resultados.length, pass, fail, no_verificable: resultados.length - pass - fail, resultados }, null, 1));
  for (const r of resultados) console.log(`${r.resultado.padEnd(14)} ${r.id} ${r.nombre}${r.error ? ' — ' + r.error : ''}`);
  console.log(`SQL 3.0: ${pass} PASS · ${fail} FAIL · ${resultados.length - pass - fail} NO VERIFICABLE`);
  process.exitCode = fail ? 1 : 0;
}
main().catch((e) => { console.error(e); process.exit(1); });
