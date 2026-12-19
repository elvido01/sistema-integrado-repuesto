// Luna 2.9.2.2 — fuente de REGISTROS COMERCIALES (pedidos, facturas, pagos, cotizaciones,
// despachos y reservas) para las herramientas del agente. SOLO LECTURA.
//
// Lo que existe en MotoFlow (verificado en el esquema de producción el 19/12/2026):
//   pedidos (cliente_id, estado, monto_total), facturas (cliente_id, total, monto_pendiente, estado),
//   recibos_ingreso (cliente_id, monto_pagado, anulado), cotizaciones (cliente_id, estado),
//   sales_conversations.cliente_id (hoy NULL en todas las conversaciones de Morla).
// Lo que NO existe: despachos / guías de transporte y reservas de mercancía. Para eso las
// herramientas devuelven «estado_no_disponible»: nunca se inventa un estado.
//
// Vínculo: un pedido o factura solo se muestra si pertenece al cliente VINCULADO a la
// conversación (resuelto en el servidor). Sin vínculo → «sin_vinculo». Una referencia
// escrita por el cliente que es de otro cliente → «no_autorizado», sin datos.

const NO_DISPONIBLE = (que) => ({ estado: 'estado_no_disponible', motivo: `MotoFlow no registra ${que}` });

/** Implementación en memoria (simulación y pruebas). datos: { tenant, pedidos, facturas, recibos, cotizaciones, despachos?, reservas?, tienda } */
export function sistemaFicticio(datos = {}, { fallos = {} } = {}) {
  const de = (lista, tenant) => (datos[lista] || []).filter((x) => x.tenant_id === tenant);
  const comprobar = (fila, tenant, clienteId) => {
    if (!fila || fila.tenant_id !== tenant) return { estado: 'no_encontrado' };
    if (!clienteId) return { estado: 'sin_vinculo', motivo: 'la conversación no está vinculada a un cliente del sistema' };
    if (fila.cliente_id !== clienteId) return { estado: 'no_autorizado', motivo: 'la referencia no pertenece al cliente de esta conversación' };
    return null;
  };
  const buscarRef = (lista, tenant, ref) => de(lista, tenant).find((x) => String(x.numero) === String(ref).replace(/^\D+/, '') || x.id === ref);
  return {
    nombre: 'sistema_ficticio',
    async tienda(tenant) { return datos.tienda?.[tenant] || datos.tienda || null; },
    async pedidos(tenant, clienteId, { referencia } = {}) {
      if (fallos.pedidos) throw new Error('consulta de pedidos falló (simulada)');
      if (referencia) { const f = buscarRef('pedidos', tenant, referencia); return comprobar(f, tenant, clienteId) || { estado: 'ok', pedidos: [f] }; }
      if (!clienteId) return { estado: 'sin_vinculo', motivo: 'la conversación no está vinculada a un cliente del sistema' };
      const l = de('pedidos', tenant).filter((x) => x.cliente_id === clienteId).slice(-3);
      return l.length ? { estado: 'ok', pedidos: l } : { estado: 'sin_resultados' };
    },
    async facturas(tenant, clienteId, { referencia } = {}) {
      if (referencia) { const f = buscarRef('facturas', tenant, referencia); return comprobar(f, tenant, clienteId) || { estado: 'ok', facturas: [f] }; }
      if (!clienteId) return { estado: 'sin_vinculo', motivo: 'la conversación no está vinculada a un cliente del sistema' };
      const l = de('facturas', tenant).filter((x) => x.cliente_id === clienteId).slice(-3);
      return l.length ? { estado: 'ok', facturas: l } : { estado: 'sin_resultados' };
    },
    async pagos(tenant, clienteId) {
      if (!clienteId) return { estado: 'sin_vinculo', motivo: 'sin cliente vinculado no se puede verificar un pago' };
      const r = de('recibos', tenant).filter((x) => x.cliente_id === clienteId && !x.anulado).slice(-3);
      return r.length ? { estado: 'ok', verificado: true, recibos: r } : { estado: 'sin_resultados', verificado: false };
    },
    async cotizaciones(tenant, clienteId) {
      if (!clienteId) return { estado: 'sin_vinculo' };
      const l = de('cotizaciones', tenant).filter((x) => x.cliente_id === clienteId).slice(-3);
      return l.length ? { estado: 'ok', cotizaciones: l } : { estado: 'sin_resultados' };
    },
    // Despacho y reserva: solo existen si el escenario de prueba los trae (integración FUTURA).
    async despacho(tenant, clienteId) {
      if (!datos.despachos) return NO_DISPONIBLE('despachos ni guías de transporte');
      if (!clienteId) return { estado: 'sin_vinculo' };
      const d = de('despachos', tenant).filter((x) => x.cliente_id === clienteId).at(-1);
      return d ? { estado: 'ok', despacho: d, simulado: true } : { estado: 'sin_resultados' };
    },
    async reservas(tenant, clienteId) {
      if (!datos.reservas) return NO_DISPONIBLE('reservas de mercancía');
      const r = de('reservas', tenant).filter((x) => x.cliente_id === clienteId);
      return r.length ? { estado: 'ok', reservas: r, simulado: true } : { estado: 'sin_resultados' };
    },
  };
}

/** Lectura real con el cliente de Supabase del usuario (RLS de su empresa). Sin escrituras. */
export function sistemaSupabase(db) {
  const lista = async (tabla, campos, tenant, clienteId, extra = (q) => q) => {
    if (!clienteId) return { estado: 'sin_vinculo', motivo: 'la conversación no está vinculada a un cliente del sistema' };
    const { data, error } = await extra(db.from(tabla).select(campos).eq('tenant_id', tenant).eq('cliente_id', clienteId)).order('created_at', { ascending: false }).limit(3);
    if (error) throw new Error(error.message);
    return data?.length ? { estado: 'ok', filas: data } : { estado: 'sin_resultados' };
  };
  const porRef = async (tabla, campos, tenant, clienteId, ref) => {
    const n = Number(String(ref).replace(/\D+/g, ''));
    if (!Number.isFinite(n) || !n) return { estado: 'no_encontrado' };
    const { data, error } = await db.from(tabla).select(campos + ', cliente_id').eq('tenant_id', tenant).eq('numero', n).order('created_at', { ascending: false }).limit(1);
    if (error) throw new Error(error.message);
    const f = data?.[0];
    if (!f) return { estado: 'no_encontrado' };
    if (!clienteId) return { estado: 'sin_vinculo' };
    if (f.cliente_id !== clienteId) return { estado: 'no_autorizado', motivo: 'la referencia no pertenece al cliente de esta conversación' };
    return { estado: 'ok', filas: [f] };
  };
  return {
    nombre: 'sistema_supabase_lectura',
    async tienda(tenant) { const { data } = await db.from('config_empresa').select('nombre, direccion1, direccion, crm_agente_info').eq('tenant_id', tenant).maybeSingle(); return data || null; },
    async pedidos(t, c, { referencia } = {}) { const r = referencia ? await porRef('pedidos', 'id, numero, fecha, estado, monto_total', t, c, referencia) : await lista('pedidos', 'id, numero, fecha, estado, monto_total', t, c); return { ...r, pedidos: r.filas }; },
    async facturas(t, c, { referencia } = {}) { const r = referencia ? await porRef('facturas', 'id, numero, fecha, estado, total, monto_pendiente', t, c, referencia) : await lista('facturas', 'id, numero, fecha, estado, total, monto_pendiente', t, c); return { ...r, facturas: r.filas }; },
    async pagos(t, c) { const r = await lista('recibos_ingreso', 'id, numero, fecha, monto_pagado', t, c, (q) => q.eq('anulado', false)); return { ...r, verificado: r.estado === 'ok', recibos: r.filas }; },
    async cotizaciones(t, c) { const r = await lista('cotizaciones', 'id, numero, fecha_cotizacion, estado, total_cotizacion', t, c); return { ...r, cotizaciones: r.filas }; },
    async despacho() { return NO_DISPONIBLE('despachos ni guías de transporte'); },
    async reservas() { return NO_DISPONIBLE('reservas de mercancía'); },
  };
}
