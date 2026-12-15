// ============================================================
// useVerProducto — "Ver producto" desde un clic derecho
// ============================================================
// Abre la ficha de la mercancía (ProductFormModal) y guarda los cambios.
// Salió de OrdenCompraPage (14/12/2026) para usarse también en Buscar
// producto; la lógica es la misma:
//   - presentaciones: mismo patrón keep/delete que ProductsPage;
//   - si cambian la existencia, NO se escribe el número: se genera una
//     Entrada/Salida de ajuste real (trazable en el kardex).
//
//   const ver = useVerProducto({ origen: 'Orden de Compra', onSaved });
//   ver.abrir({ producto_id, codigo })
//   {ver.modal}
// ============================================================

import React, { useCallback, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import ProductFormModal from '@/components/products/ProductFormModal';
import { formatDateForSupabase, getCurrentDateInTimeZone } from '@/lib/dateUtils';

export default function useVerProducto({ origen = 'Orden de Compra', onSaved } = {}) {
  const { toast } = useToast();
  const [abierto, setAbierto] = useState(false);
  const [producto, setProducto] = useState(null);
  const [cargando, setCargando] = useState(false);

  const cerrar = useCallback(() => { setAbierto(false); setProducto(null); }, []);

  const abrir = useCallback(async (item) => {
    setCargando(true);
    try {
      // Solo producto_id: en Orden de Compra item.id es el id de la LÍNEA,
      // no del producto; sin producto_id se busca por código.
      let productId = item?.producto_id;
      if (!productId && item?.codigo) {
        const { data: byCode } = await supabase
          .from('productos').select('id').eq('codigo', item.codigo).limit(1).maybeSingle(); // revisado: el código es único por empresa (RLS)
        productId = byCode?.id;
      }
      if (!productId) {
        toast({ variant: 'destructive', title: 'Producto no encontrado', description: `No existe una mercancía con el código ${item?.codigo || ''}.` });
        return;
      }
      const { data, error } = await supabase
        .from('productos')
        .select('*, presentaciones(*), tipo:tipos_producto(id, nombre), marca:marcas(id, nombre), modelo:modelos(id, nombre), suplidor:proveedores(id, nombre)')
        .eq('id', productId)
        .single();
      if (error) throw error;
      const { data: stockData } = await supabase.rpc('get_stock_actual', { producto_uuid: productId });
      setProducto({
        ...data,
        tipo_id: data.tipo?.id?.toString() || data.tipo_id?.toString() || '',
        marca_id: data.marca?.id?.toString() || data.marca_id?.toString() || '',
        modelos_ids: data.modelos_ids || (data.modelo_id ? [data.modelo_id] : []),
        suplidor_id: data.suplidor?.id?.toString() || data.suplidor_id?.toString() || '',
        existencia: stockData || 0,
      });
      setAbierto(true);
    } catch (err) {
      toast({ variant: 'destructive', title: 'No se pudo abrir la mercancía', description: err.message });
    } finally {
      setCargando(false);
    }
  }, [toast]);

  const guardar = useCallback(async (productData, presentations) => {
    // Igual que en Mercancías (caso I-7191): cambiar la existencia aquí crea
    // una entrada/salida de ajuste; si además se corrige la compra o la venta,
    // las mismas unidades se cuentan dos veces. Se pregunta ANTES de grabar
    // nada; si dice que no, la ficha sigue abierta como estaba.
    const antes = parseFloat(producto?.existencia || 0) || 0;
    const despues = parseFloat(productData?.existencia || 0) || 0;
    const dif = despues - antes;
    if (Math.abs(dif) > 0.001) {
      const ok = window.confirm(
        `¿Cambiar la existencia de ${productData?.codigo || 'este producto'} de ${antes} a ${despues}?\n\n` +
        `Se creará una ${dif < 0 ? 'SALIDA' : 'ENTRADA'} de ajuste por ${Math.abs(dif)} unidad(es).\n\n` +
        `Si la diferencia viene de una compra o venta mal registrada, corrige ESE documento y no la existencia: ` +
        `si haces las dos cosas, se descuenta dos veces.`
      );
      if (!ok) return;
    }
    try {
      const parseNumeric = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
      const { existencia, ...productDataWithoutStock } = productData;
      const productPayload = {
        ...productDataWithoutStock,
        costo: parseNumeric(productData.costo),
        precio: parseNumeric(productData.precio),
        itbis_pct: parseNumeric(productData.itbis_pct),
        min_stock: parseNumeric(productData.min_stock),
        max_stock: parseNumeric(productData.max_stock),
        garantia_meses: parseInt(productData.garantia_meses, 10) || 0,
      };
      const { id, ...updateData } = productPayload;
      const { data: savedProduct, error } = await supabase
        .from('productos').update(updateData).eq('id', id).select().single();
      if (error) throw error;

      // Presentaciones: mismo patrón keep/delete que ProductsPage
      const keepIds = (presentations || [])
        .map(p => p.id)
        .filter(pid => pid && !pid.toString().startsWith('new-'));
      let deleteQuery = supabase.from('presentaciones').delete().eq('producto_id', savedProduct.id); // revisado: borrar 0 filas es válido (no había presentaciones quitadas); el .select() va abajo
      if (keepIds.length > 0) deleteQuery = deleteQuery.not('id', 'in', `(${keepIds.join(',')})`);
      const { error: delErr } = await deleteQuery.select('id');
      if (delErr) throw delErr;
      if (presentations && presentations.length > 0) {
        const presentationsToUpsert = presentations.map((p) => {
          const { id: pid, ...rest } = p;
          const payload = {
            ...rest,
            producto_id: savedProduct.id,
            cantidad: parseNumeric(p.cantidad),
            costo: parseNumeric(p.costo),
            margen_pct: parseNumeric(p.margen_pct),
            precio1: parseNumeric(p.precio1),
            descuento_pct: parseNumeric(p.descuento_pct),
            precio_final: parseNumeric(p.precio_final),
          };
          if (pid && !pid.toString().startsWith('new-')) payload.id = pid;
          return payload;
        });
        const { error: presError } = await supabase.from('presentaciones').upsert(presentationsToUpsert);
        if (presError) throw presError;
      }

      // Ajuste de existencia: Entrada/Salida real (trazable)
      const currentExistencia = producto?.existencia || 0;
      const diff = parseFloat(existencia || 0) - parseFloat(currentExistencia);
      if (Math.abs(diff) > 0.001) {
        const { data: alms } = await supabase.from('almacenes').select('id').eq('activo', true).order('nombre').limit(1); // revisado: misma regla que Mercancías (primer almacén activo por nombre); hoy cada empresa tiene uno solo
        const almacenId = alms?.[0]?.id;
        if (!almacenId) {
          toast({ variant: 'destructive', title: 'Falta el Almacén Principal', description: 'Se guardó la mercancía, pero el ajuste de existencia no se generó (no hay almacén).' });
        } else {
          const mainPresentation = (presentations || []).find(p => p.afecta_ft) || (presentations || [])[0];
          const unitToUse = mainPresentation ? mainPresentation.tipo : 'UND - Unidad';
          const rpcName = diff > 0 ? 'crear_entrada_inventario' : 'crear_salida_inventario';
          const numRpc = diff > 0 ? 'get_next_entrada_numero' : 'get_next_salida_numero';
          const absDiff = Math.abs(diff);
          const { data: numData } = await supabase.rpc(numRpc);
          const { error: ajusteError } = await supabase.rpc(rpcName, {
            [diff > 0 ? 'p_entrada_data' : 'p_salida_data']: {
              numero: numData,
              fecha: formatDateForSupabase(getCurrentDateInTimeZone()),
              referencia: `AJUSTE DESDE ${origen.toUpperCase()}`,
              concepto: diff > 0 ? 'AJUSTE DE INVENTARIO' : 'AJUSTE DE SALIDA',
              almacen_id: almacenId,
              notas: `Ajuste desde ${origen}, producto ${savedProduct.codigo}`,
              total_costo: (absDiff * savedProduct.costo) || 0,
            },
            p_detalles_data: [{
              producto_id: savedProduct.id,
              codigo: savedProduct.codigo,
              descripcion: savedProduct.descripcion,
              cantidad: absDiff,
              unidad: unitToUse,
              costo_unitario: savedProduct.costo || 0,
              importe: (absDiff * savedProduct.costo) || 0,
            }],
            p_tipo_movimiento: 'AJUSTE',
          });
          if (ajusteError) toast({ variant: 'destructive', title: 'Advertencia', description: 'Se guardó la mercancía pero falló el ajuste de existencia.' });
          else toast({ title: 'Ajuste automático', description: `${diff > 0 ? 'Entrada' : 'Salida'} ${numData} por ${diff > 0 ? '+' : '-'}${absDiff} uds.` });
        }
      } else {
        toast({ title: 'Producto actualizado', description: 'Los cambios se guardaron correctamente.' });
      }

      const { data: stockNuevo } = await supabase.rpc('get_stock_actual', { producto_uuid: savedProduct.id });
      onSaved?.(savedProduct, stockNuevo);
      cerrar();
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error al guardar', description: err.message });
    }
  }, [producto, origen, onSaved, cerrar, toast]);

  const modal = <ProductFormModal isOpen={abierto} onClose={cerrar} onSave={guardar} product={producto} />;

  // ocupado: también mientras carga, para que quien la abrió no reaccione
  // al teclado en ese medio segundo.
  return { abrir, cerrar, abierto, ocupado: abierto || cargando, modal };
}
