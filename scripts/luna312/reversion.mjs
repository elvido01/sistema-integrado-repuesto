// Luna 3.1.2 §21 — pruebas de reversión en la base REAL dentro de UNA transacción que termina en ROLLBACK.
//   node scripts/luna312/reversion.mjs
// Datos sintéticos (grupo «reversion312»): nada queda guardado; al final se comprueba fuera de la transacción que no quedó
// ninguna fila sintética y que el modo, el piloto y la privacidad siguen como estaban.
// Recorre: desactivar UN conocimiento · desactivar una CATEGORÍA (tipo) · bloquear UNA compatibilidad · volver a sombra,
// a solo laboratorio y a desactivado · el piloto no cambia · la privacidad (contacto_modo) no se toca.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const E = '00000000-0000-0000-0000-000000000001';
const ADMIN = '0a751661-5ec4-4136-a75c-b4d8493beae0'; // administrador de Morla (no el dueño): las funciones exigen owner/admin
const api = async (query) => {
  const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 600));
  return JSON.parse(t);
};
const foto = `select jsonb_build_object('modo', conocimiento_modo, 'porcentaje', porcentaje, 'motor', motor,
  'sinteticos', (select count(*) from luna_conocimiento.conocimientos where tenant_id = '${E}' and grupo = 'reversion312') + (select count(*) from luna_conocimiento.compatibilidades where tenant_id = '${E}' and observacion = 'reversion312'),
  'contacto_modo', (select count(*) from luna_prod.contacto_modo where tenant_id = '${E}'),
  'contacto_modo_huella', (select md5(coalesce(string_agg(modo || coalesce(pausa_hasta::text, ''), ',' order by modo, pausa_hasta), '')) from luna_prod.contacto_modo where tenant_id = '${E}')) f
  from luna_prod.config where tenant_id = '${E}'`;
const antes = (await api(foto))[0].f;

const vig = `(select jsonb_build_object('k', (select count(*) from jsonb_array_elements(v->'conocimientos') x where x->>'grupo' = 'reversion312' or (x->'datos'->>'expresion') like 'rev312%'),
  'c', (select count(*) from jsonb_array_elements(v->'compatibilidades') x where x->>'observacion' = 'reversion312' or x->>'codigo' = 'REV312')) from (select luna_conocimiento._vigente('${E}') v) z)`;
const sqlPrueba = `BEGIN;
insert into luna_conocimiento.conocimientos (tenant_id, tipo, grupo, clave, datos, estado, version, fuente, aprobado_por, aprobado_en) values
  ('${E}', 'expresion', 'reversion312', 'rev312-a', '{"expresion":"rev312a","interpretacion":"cdi","relacion":"sinonimo_exacto","ambito":"pieza"}', 'aprobada', 1, 'administrador', '${ADMIN}', now()),
  ('${E}', 'expresion', 'reversion312', 'rev312-b', '{"expresion":"rev312b","interpretacion":"bujia","relacion":"sinonimo_exacto","ambito":"pieza"}', 'aprobada', 1, 'administrador', '${ADMIN}', now()),
  ('${E}', 'expresion', 'reversion312', 'rev312-c', '{"expresion":"rev312c","interpretacion":"bocina","relacion":"sinonimo_exacto","ambito":"pieza"}', 'aprobada', 1, 'administrador', '${ADMIN}', now());
insert into luna_conocimiento.compatibilidades (tenant_id, codigo, modelo, relacion, fuente, estado, version, responsable, validado_en, observacion, critica)
  values ('${E}', 'REV312', 'CG150', 'compatible', 'administrador', 'aprobada', 1, '${ADMIN}', now(), 'reversion312', false);
create temp table _r (paso text, dato jsonb) on commit drop;
insert into _r select '1 sembrado (3 expresiones + 1 compatibilidad aprobadas)', ${vig};
update luna_conocimiento.conocimientos set estado = 'desactivada' where tenant_id = '${E}' and clave = 'rev312-a';
insert into _r select '2 desactivar UN conocimiento (rev312-a)', ${vig};
update luna_conocimiento.conocimientos set estado = 'desactivada' where tenant_id = '${E}' and grupo = 'reversion312' and tipo = 'expresion';
insert into _r select '3 desactivar la CATEGORÍA expresion', ${vig};
update luna_conocimiento.compatibilidades set estado = 'desactivada' where tenant_id = '${E}' and codigo = 'REV312';
insert into _r select '4 bloquear UNA compatibilidad (REV312)', ${vig};
grant all on _r to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"${ADMIN}","role":"authenticated"}';
insert into _r select '5 modo sombra', public.luna31_config_modo('sombra');
insert into _r select '6 modo solo_laboratorio', public.luna31_config_modo('solo_laboratorio');
insert into _r select '7 modo desactivado', public.luna31_config_modo('desactivado');
insert into _r select '8 activo_en_piloto con 0 reales vigentes (debe negarse)', public.luna31_config_modo('activo_en_piloto');
reset role;
insert into _r select '9 privacidad intacta y piloto', jsonb_build_object('contacto_modo', (select count(*) from luna_prod.contacto_modo where tenant_id = '${E}'), 'piloto', (select porcentaje from luna_prod.config where tenant_id = '${E}'));
select jsonb_agg(jsonb_build_object('paso', paso, 'dato', dato) order by paso) r from _r;
ROLLBACK;`;
const pasos = (await api(sqlPrueba))[0].r;
const despues = (await api(foto))[0].f;
const P = Object.fromEntries(pasos.map((p) => [p.paso[0], p.dato]));
const C = [
  ['sembrado: los 3 + 1 sintéticos quedan vigentes dentro de la transacción', P['1']?.k === 3 && P['1']?.c === 1],
  ['desactivar UN conocimiento lo saca (quedan 2)', P['2']?.k === 2 && P['2']?.c === 1],
  ['desactivar la CATEGORÍA saca todas las expresiones', P['3']?.k === 0 && P['3']?.c === 1],
  ['bloquear UNA compatibilidad la saca', P['4']?.c === 0],
  ['volver a sombra', P['5']?.ok === true && P['5']?.modo === 'sombra'],
  ['volver a solo laboratorio', P['6']?.ok === true && P['6']?.modo === 'solo_laboratorio'],
  ['volver a desactivado', P['7']?.ok === true && P['7']?.modo === 'desactivado'],
  ['el piloto no cambia (10 % tras los tres cambios de modo)', P['9']?.piloto === antes.porcentaje],
  ['sin conocimiento real vigente no se puede activar en el piloto', P['8']?.ok === false],
  ['la reversión no toca la privacidad (contacto_modo)', P['9']?.contacto_modo === antes.contacto_modo && despues.contacto_modo_huella === antes.contacto_modo_huella],
  ['nada quedó guardado (ROLLBACK): 0 sintéticos y el mismo modo', despues.sinteticos === 0 && despues.modo === antes.modo && despues.porcentaje === antes.porcentaje],
];
const salida = { generado: new Date().toISOString(), transaccion: 'BEGIN … ROLLBACK en la base real; datos sintéticos «reversion312»', antes, despues, pasos,
  comprobaciones: C.map(([nombre, ok]) => ({ nombre, ok })), aprobadas: C.filter(([, ok]) => ok).length, total: C.length };
mkdirSync('docs/evidencias/luna312', { recursive: true });
writeFileSync('docs/evidencias/luna312/reversion.json', JSON.stringify(salida, null, 1) + '\n');
for (const [n, ok] of C) console.log(ok ? 'PASS' : 'FAIL', n);
console.log(`${salida.aprobadas}/${salida.total}`);
