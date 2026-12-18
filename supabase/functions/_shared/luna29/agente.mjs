// Luna 2.9 — adaptador para la MODALIDAD 3 (atención real protegida). APAGADO.
//
// Es el punto de conexión futuro con el agente publicado (hermes-sugerir, donde
// hoy se decide «pideDato» antes de redactar). NO está conectado: el agente
// publicado sigue igual. Para encenderlo hacen falta TRES cosas que hoy no
// existen: (1) la variable LUNA_29_REAL = 'si' en las Edge Functions, (2) que
// sql/luna_291_292.sql esté aplicado y (3) una migración nueva que permita
// luna29_config.modo = 'real' para la empresa (el CHECK actual no lo deja).
// El motor es el MISMO del laboratorio; aquí solo se arma la fuente con el
// cliente de Supabase del usuario (RLS de su empresa).

import { atenderTurno } from './motor.mjs';

/** ¿Puede usarse en atención real? Hoy siempre devuelve { activo: false }. */
export async function luna29Habilitado({ env = {}, db, tenant } = {}) {
  if (env.LUNA_29_REAL !== 'si') return { activo: false, motivo: 'variable LUNA_29_REAL ausente' };
  if (!db || !tenant) return { activo: false, motivo: 'sin cliente o empresa' };
  const { data, error } = await db.from('luna29_config').select('modo').eq('tenant_id', tenant).maybeSingle();
  if (error) return { activo: false, motivo: 'configuración 2.9 no disponible' };
  if (data?.modo !== 'real') return { activo: false, motivo: 'modo ' + (data?.modo || 'sin configurar') };
  return { activo: true };
}

/** Fuente de solo lectura con el cliente de Supabase del usuario (mismas funciones que Ventas). */
export function fuenteSupabase(db) {
  return {
    nombre: 'ventas_agente',
    async buscar({ termino, marca, modelo, incluirCero = true, limite = 50 }) {
      const { data, error } = await db.rpc('get_productos_paginados', { p_limit: limite, p_offset: 0, p_search_term: termino || null,
        p_marca_filter: marca || null, p_modelo_filter: modelo || null, p_include_zero_stock: incluirCero });
      if (error) throw new Error(error.message);
      return data || [];
    },
    async presentaciones(ids) {
      const { data, error } = await db.from('presentaciones').select('producto_id, tipo, cantidad, precio1, afecta_ft').in('producto_id', ids);
      if (error) throw new Error(error.message);
      const m = new Map(ids.map((id) => [id, []]));
      for (const p of data || []) m.get(p.producto_id)?.push({ tipo: p.tipo, cantidad: p.cantidad, precio1: p.precio1, afecta_ft: !!p.afecta_ft });
      return m;
    },
    async equivalentes(id) {
      const { data, error } = await db.rpc('sugerir_equivalentes_disponibles', { p_producto_id: id });
      if (error) throw new Error(error.message);
      return data || [];
    },
  };
}

/**
 * Un turno del agente con el motor 2.9. Devuelve null si la modalidad 3 está
 * apagada (el agente sigue con su camino publicado). Nunca envía: quien lo
 * llame debe pasar el texto por el control final de transmisión existente.
 */
export async function turnoAgente({ env, db, tenant, mensaje, historial, estado, metadatos, diccionarioEmpresa, ahora }) {
  const h = await luna29Habilitado({ env, db, tenant });
  if (!h.activo) return null;
  return atenderTurno({ mensaje, historial, estado, fuente: fuenteSupabase(db), metadatos, diccionarioEmpresa, empresa: tenant, ahora });
}
