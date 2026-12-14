import { expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { consultasCatalogo } from '../src/services/catalogoConsultas';
import { sugerirProductos, extraerCodigos } from '../src/lib/catalogoCoincidencias';

function simular(empresa, fallo = false) {
  const solicitudes = [];
  const db = createClient('https://demo.invalid', 'demo', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, opciones) => {
      const { pathname, searchParams: q } = new URL(url);
      const tabla = pathname.split('/').pop();
      solicitudes.push({ tabla, q, metodo: opciones.method });
      const tenant = q.get('tenant_id') || q.get('compras.tenant_id');
      const datos = {
        proveedores: [{ id: 7, nombre: tenant }],
        productos: [{ id: 1, codigo: '002683' }, { id: 2, codigo: '002683TVS' }],
        compras_detalle: [{ producto_id: tenant === 'eq.A' ? 2 : 1 }],
      };
      if (fallo && tabla === 'compras_detalle') return new Response('{}', { status: 403 });
      return new Response(JSON.stringify(datos[tabla]));
    } },
  });
  return { api: consultasCatalogo(db, empresa), solicitudes };
}

it.each([['A', 2], ['B', 1]])('consulta solo la empresa %s y prioriza sus compras', async (empresa, primero) => {
  const { api, solicitudes } = simular(empresa);
  const [suplidor] = await api.suplidores();
  expect(suplidor.nombre).toBe('eq.' + empresa);
  const r = await sugerirProductos(extraerCodigos('COD: 002683'), suplidor.id, api.buscar);
  expect(r.estado).toBe('Revisar');
  expect(r.productos[0].id).toBe(primero);
  expect(solicitudes.map(s => s.metodo)).toEqual(['GET', 'GET', 'GET']);
  const [, productos, compras] = solicitudes;
  expect(productos.q.get('tenant_id')).toBe('eq.' + empresa);
  expect(productos.q.get('or')).toContain('codigo.ilike.002683TVS');
  expect(compras.q.get('compras.tenant_id')).toBe('eq.' + empresa);
  expect(compras.q.get('compras.suplidor_id')).toBe('eq.7');
  expect(compras.q.get('compras.estado')).toBe('neq.ANULADA');
  expect(compras.q.get('producto_id')).toBe('in.(1,2)');
});

it('no confirma compras si falla la consulta', async () => {
  const { api } = simular('A', true);
  const filas = await api.buscar(['002683'], 7);
  expect(filas[0].compradoAlSuplidor).toBeNull();
});

it('rechaza filtros abiertos y consultas sin empresa', async () => {
  expect(() => simular(null)).toThrow();
  const { api, solicitudes } = simular('A');
  await expect(api.buscar(['123%'], 7)).rejects.toThrow();
  expect(solicitudes).toHaveLength(0);
});
