// Luna 2.9.2 — fuente de SOLO LECTURA para el laboratorio (modalidad 2).
// Las mismas funciones que Ventas con la sesión del administrador (RLS de la
// empresa activa). No escribe nada: solo rpc/select de lectura.
import { supabase } from '@/lib/customSupabaseClient';
import { verificarSuplidores } from '../../supabase/functions/_shared/validacionComercial.mjs';

export function crearFuenteVentas(tenantId) {
  let consultas = 0;
  return {
    nombre: 'ventas_solo_lectura',
    get consultas() { return consultas; },
    async buscar({ termino, marca, modelo, incluirCero = true, limite = 50 }) {
      consultas++;
      const { data, error } = await supabase.rpc('get_productos_paginados', {
        p_limit: limite, p_offset: 0, p_search_term: termino || null, p_marca_filter: marca || null,
        p_modelo_filter: modelo || null, p_include_zero_stock: incluirCero,
      });
      if (error) throw new Error(error.message);
      return data || [];
    },
    async presentaciones(ids) {
      consultas++;
      const { data, error } = await supabase.from('presentaciones').select('producto_id, tipo, cantidad, precio1, afecta_ft').in('producto_id', ids);
      if (error) throw new Error(error.message);
      const m = new Map(ids.map((id) => [id, []]));
      for (const p of data || []) m.get(p.producto_id)?.push({ tipo: p.tipo, cantidad: p.cantidad, precio1: p.precio1, afecta_ft: !!p.afecta_ft });
      return m;
    },
    async equivalentes(productoId) {
      consultas++;
      const { data, error } = await supabase.rpc('sugerir_equivalentes_disponibles', { p_producto_id: productoId });
      if (error) throw new Error(error.message);
      return data || [];
    },
    async suplidor(lineas) {
      consultas++;
      // Mismo control publicado (validacionComercial.verificarSuplidores): indicador, sin nombres ni costos.
      const piezas = await verificarSuplidores(supabase, tenantId, lineas.map((l) => ({ codigo: l.codigo, existencia: 0 })));
      // PENDIENTE (revisión high 2.9.2.1): verificarSuplidores no distingue «consulta fallida» de «sin respaldo».
      // Corregirlo exige cambiar validacionComercial.mjs (módulo del agente publicado): queda para una etapa con
      // autorización. Mientras tanto, una falla se anota como «sin respaldo» (nunca como respaldo confirmado).
      return new Map(piezas.filter((p) => p.suplidor_confirmado).map((p) => [p.codigo, { confirmado: true }]));
    },
  };
}

// PostgREST corta cada pedido en su «Max rows» (1000 por defecto, puede ser menos) sin dar error:
// se pide por tramos y se avanza por lo que REALMENTE llegó, hasta una página vacía.
async function todosLosNombres(tabla, tenantId) {
  const PAGINA = 1000;
  const TOPE = 50000;
  const nombres = [];
  for (;;) {
    const desde = nombres.length;
    const { data, error } = await supabase.from(tabla).select('nombre').eq('tenant_id', tenantId).order('nombre').order('id').range(desde, desde + PAGINA - 1);
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    nombres.push(...data.map((x) => x.nombre));
    if (nombres.length > TOPE) throw new Error(`${tabla}: más de ${TOPE} registros; el laboratorio no los carga todos`);
  }
  return nombres;
}
/** Marcas y modelos de la empresa activa (para reconocer la moto). */
export async function leerMetadatos(tenantId) {
  const [marcas, modelos] = await Promise.all([todosLosNombres('marcas', tenantId), todosLosNombres('modelos', tenantId)]);
  return { marcas, modelos };
}

/** Diccionario aprobado de la empresa (sql/luna_291_292.sql). Sin la migración → base. */
export async function leerDiccionarioEmpresa() {
  const { data, error } = await supabase.rpc('luna29_diccionario');
  // Solo «la función no existe» significa migración pendiente; otro error se informa tal cual.
  if (error && error.code === 'PGRST202') return { entradas: [], aviso: 'Diccionario de la empresa sin publicar (migración 2.9 pendiente): se usa el diccionario base.' };
  if (error) return { entradas: [], aviso: 'No se pudo leer el diccionario de la empresa (' + error.message + '): se usa el diccionario base.', error: true };
  return { entradas: data || [], aviso: null };
}

/** Propone una corrección (nunca la aprueba). Sin la migración → queda solo en la sesión. */
export async function proponerCorreccion(p) {
  const { data, error } = await supabase.rpc('luna29_proponer', {
    p_tipo: p.tipo, p_expresion: p.expresion, p_interpretacion: p.interpretacion || null, p_ambito: p.ambito || null,
    p_producto_codigo: p.codigo || null, p_sesion: p.sesion || null, p_evidencia: p.evidencia || {},
  });
  if (error) return { guardada: false, motivo: error.message };
  return { guardada: true, id: data };
}
