async function paginas(consulta) {
  const filas = [];
  for (let desde = 0; ; desde += 200) {
    const { data, error } = await consulta().range(desde, desde + 199);
    if (error) throw error;
    filas.push(...data);
    if (data.length < 200) return filas;
  }
}

export function consultasCatalogo(db, tenantId) {
  if (!tenantId) throw new Error('Selecciona una empresa');
  return {
    async producto(id) {
      const { data, error } = await db.from('productos').select('id,codigo,descripcion,imagen_url')
        .eq('tenant_id', tenantId).eq('id', id).single();
      if (error || !data) throw new Error('No se pudo verificar el artículo en esta empresa.');
      return data;
    },
    suplidores: () => paginas(() => db.from('proveedores').select('id,nombre')
      .eq('tenant_id', tenantId).order('nombre').order('id')),

    async perfil(suplidorId) {
      if (!suplidorId) throw new Error('Selecciona un suplidor');
      const [catalogo, compras] = await Promise.all([
        paginas(() => db.from('productos').select('id,codigo,descripcion')
          .eq('tenant_id', tenantId).eq('suplidor_id', suplidorId).order('id')),
        paginas(() => db.from('compras_detalle').select('producto_id,codigo,descripcion,compras!inner(id)')
          .eq('compras.tenant_id', tenantId).eq('compras.suplidor_id', suplidorId)
          .neq('compras.estado', 'ANULADA').order('compra_id').order('producto_id')),
      ]);
      return { catalogo, compras };
    },
    async buscar(codigos, suplidorId) {
      // Solo caracteres literales seguros para la sintaxis OR de PostgREST.
      const claves = [...new Set(codigos.map(c => c.trim().toUpperCase()))];
      if (!suplidorId || !claves.length || claves.some(c => !/^[A-Z0-9./-]{1,60}$/.test(c))) {
        throw new Error('Código o suplidor inválido');
      }
      const productos = new Map();
      for (let i = 0; i < claves.length; i += 18) {
        const filtro = claves.slice(i, i + 18).map(c => 'codigo.ilike.' + c).join(',');
        const filas = await paginas(() => db.from('productos').select('id,codigo,descripcion,suplidor_id')
          .eq('tenant_id', tenantId).or(filtro).order('id'));
        for (const p of filas) productos.set(p.id, p);
      }
      const ids = [...productos.keys()];
      const comprados = new Set();
      try {
        for (let i = 0; i < ids.length; i += 25) {
          const filas = await paginas(() => db.from('compras_detalle')
            .select('producto_id,compras!inner(id)')
            .in('producto_id', ids.slice(i, i + 25))
            .eq('compras.tenant_id', tenantId).eq('compras.suplidor_id', suplidorId)
            .neq('compras.estado', 'ANULADA').order('compra_id').order('producto_id'));
          for (const fila of filas) comprados.add(fila.producto_id);
        }
      } catch {
        return [...productos.values()].map(p => ({ ...p, compradoAlSuplidor: null }));
      }
      return [...productos.values()].map(p => ({ ...p, compradoAlSuplidor: comprados.has(p.id) }));
    },
  };
}
