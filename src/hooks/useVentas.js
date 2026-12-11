import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { generateFacturaPDF } from '@/components/common/PDFGenerator';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { sendProductToOrdenCompra } from '@/services/sendToOrdenCompra';
import { emitInventarioActualizado } from '@/lib/catalogEvents';
import { IDS_GENERICOS, ID_GENERICO_BASE } from '@/lib/clienteGenerico';
import { CANAL_POR_DEFECTO, nombreCanal } from '@/lib/canalesOrigen';
import { conChasis } from '@/lib/chasisFactura';
import { esLineaFraccion } from '@/lib/ventanas';
import { docFiscalValido, tipoExigeRnc } from '@/lib/docFiscal';
import { propinaLegal } from '@/lib/propinaLegal';
import { useSuscripcion } from '@/contexts/SuscripcionContext';

const CLIENTE_GENERICO = {
  id: ID_GENERICO_BASE,
  nombre: 'CLIENTE GENERICO',
  rnc: '000000000',
  direccion: 'N/A',
  telefono: 'N/A',
  autorizar_credito: false,
  dias_credito: 0,
  tipo_ncf: '02',
};

const DEFAULT_ITBIS_PCT = 0.18;

// (26/11/2026) EMPRESA SIN NCF DE PAPEL: no se pregunta en cada venta.
// La cafetería del colegio no tiene secuencias: cada venta iba a get_next_ncf
// (~0.6 s antes del papel) y sacaba el aviso rojo "Sin NCF disponible" UNA
// VEZ POR VENTA. Se recuerda 10 min por empresa y tipo: el aviso sale una
// vez y la venta no espera. Si la vista previa encuentra secuencia (la
// cargaron), se olvida en el acto y la próxima venta la usa.
// SOLO si la empresa NUNCA tuvo secuencia de ese tipo y el tipo no pide RNC:
// una secuencia agotada o vencida (o un B01) sigue avisando en cada venta,
// porque ahí sí hay que hacer algo.
const SIN_NCF_MS = 10 * 60 * 1000;
const sinNcfHasta = new Map(); // `${tenant}:${tipo}` → ms
const sinNcfReciente = (tenant, tipo) => (sinNcfHasta.get(`${tenant}:${tipo}`) || 0) > Date.now();
const marcarSinNcf = (tenant, tipo) => sinNcfHasta.set(`${tenant}:${tipo}`, Date.now() + SIN_NCF_MS);
const olvidarSinNcf = (tenant, tipo) => sinNcfHasta.delete(`${tenant}:${tipo}`);

const normalizeItbisPct = (value) => {
  if (value === null || value === undefined || value === '') return DEFAULT_ITBIS_PCT;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : DEFAULT_ITBIS_PCT;
};

// (09/11/2026) id de cada línea al cargar una factura, cotización o pedido.
// Normalmente el del producto; pero si el producto se repite, o la línea es
// de ventanas vendida por pies ("… (5 PIES)"), lleva un id propio para no
// sumarse ni borrarse junto con otra del mismo producto.
const idsDeLinea = (detalles) => {
  const usados = new Set();
  return (detalles || []).map((d, idx) => {
    const aparte = usados.has(d.producto_id) || esLineaFraccion(d);
    usados.add(d.producto_id);
    return aparte ? `${d.producto_id}-L${idx}` : d.producto_id;
  });
};

export const useVentas = () => {
  const { toast } = useToast();
  const { user, empresa, tenantId, fiscalActivo, fiscalModo } = useAuth();
  // (19/11/2026) Plan FREE: solo contado y sin comprobantes fiscales (ni NCF
  // ni e-CF). El servidor frena NCF y crédito (sql/plan_free.sql) y
  // emitir-fiscal no emite para FREE; aquí se evita quemar un número de NCF
  // y que la venta falle al grabar.
  const { esFree } = useSuscripcion();
  // El perfil del cajero no cambia mientras dure la sesión: se pregunta una
  // vez y se guarda aquí. Antes se consultaba en cada factura.
  const perfilRef = useRef(null);
  const hasSuplidoresLocales = !!empresa?.feat_suplidores_locales;
  // Piloto "de donde vino la venta". Apagado, esta pantalla no cambia en nada.
  const pideCanalOrigen = !!empresa?.feat_origen_venta;

  // Si el financiamiento (propio/terceros) falla al facturar, dejar constancia
  // PERSISTENTE en la campana: el toast se esfuma y la venta queda sin préstamo
  // sin que nadie se entere (pasó con FT-12 de Caminero el 16/07/2026).
  const notificarFinanciamientoFallido = async (factura, motivo) => {
    try {
      const { data: { user: u } } = await supabase.auth.getUser();
      if (!u) return;
      await supabase.from('notificaciones').insert({
        user_id: u.id,
        tipo: 'financiamiento_fallido',
        titulo: '🏦 Financiamiento NO registrado',
        mensaje: `La factura #${factura?.numero ?? ''} se grabó, pero el préstamo NO se creó en la financiera: ${motivo}. Reprocésalo o avisa a soporte.`,
        tenant_id: tenantId || null,
      });
    } catch (e) {
      console.error('No se pudo registrar la notificación de financiamiento fallido:', e?.message);
    }
  };
  const [date, setDate] = useState(new Date());
  const [paymentType, setPaymentType] = useState('contado');
  const [diasCredito, setDiasCredito] = useState(0);
  const [items, setItems] = useState([]);
  const [itemCode, setItemCode] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [montoRecibido, setMontoRecibido] = useState('');
  const [cliente, setCliente] = useState(CLIENTE_GENERICO);
  const [manualClienteNombre, setManualClienteNombre] = useState('');
  const [vendedor, setVendedor] = useState(null);
  // `totals` y `cambio` NO se guardan aquí: se derivan de los items más abajo.
  // El porqué está explicado donde se calculan.
  const [cotizacionId, setCotizacionId] = useState(null);
  // Las Magna viven en otra tabla (cotizaciones_magna), asi que llevan su
  // propio marcador: con el id normal se intentaria cerrar una cotizacion
  // que no existe en 'cotizaciones'.
  const [cotizacionMagnaId, setCotizacionMagnaId] = useState(null);
  const [solicitudCompraId, setSolicitudCompraId] = useState(null); // origen financiado (terceros)
  const [confirmarContado, setConfirmarContado] = useState(false);  // aviso al salirse del crédito
  // (27/10/2026) Manda el formato de la EMPRESA (Configuración → Formato de
  // factura). Antes mandaba lo último que se eligió en ESA computadora, para
  // siempre: en Caminero alguien eligió media página una vez y las facturas
  // siguieron saliendo en 8.5x5.5 con el QR pasado a otra hoja. El selector de
  // abajo cambia solo la venta en curso.
  const [printFormat, setPrintFormat] = useState(() => empresa?.formato_factura || 'pos_4inch'); // pos_4inch, half_page, full_page
  const [printMethod, setPrintMethod] = useState(() => localStorage.getItem('ventas_printMethod') || 'browser');
  const [recargo, setRecargo] = useState(0);
  // (13/11/2026) Propina (legal 10 % o voluntaria): no lleva ITBIS ni retención,
  // suma al total y va aparte en el 607 (sql/retencion_tecnicos_y_propina.sql).
  const [propina, setPropina] = useState(0);
  // Retención que el cliente empresa le hará a esta venta (la estima
  // LineasServicios con la misma regla que la base; la definitiva la pone
  // recalcular_retenciones_factura al grabar las líneas).
  const [retencionEstimada, setRetencionEstimada] = useState(0);
  // Propina con que se abrió la factura (no se cambia en un e-CF ya enviado).
  const propinaOriginalRef = useRef(0);
  // (28/10/2026) Factura en US$: la base sigue en pesos (montos de siempre);
  // la moneda y la tasa se guardan para imprimir y para el e-CF (OtraMoneda).
  const [moneda, setMoneda] = useState('DOP');
  const [tasaCambio, setTasaCambio] = useState('');
  const [tipoPago, setTipoPago] = useState('EFECTIVO'); // EFECTIVO, TRANSFERENCIA, TARJETA, CHEQUE
  const [cuentaBancoId, setCuentaBancoId] = useState(null); // cuenta destino si el contado no es efectivo
  const [pagos, setPagos] = useState([]); // [{ tipo, ref, monto }]
  const [notas, setNotas] = useState('');
  // De donde vino esta venta. NO se pregunta: quien no llega por una
  // cotizacion del Sales Hub es de la tienda, que es lo que pasa casi
  // siempre. Lo pone `handleSelectCotizacion` cuando la cotizacion viene de
  // una conversacion de WhatsApp, Instagram, Facebook o TikTok.
  const [canalOrigen, setCanalOrigen] = useState(CANAL_POR_DEFECTO);
  // Codigo de descuento de una promocion (T101, I101...): da 5% en la pieza
  // promocionada y dice de que red vino la venta. Ver
  // sql/codigo_de_descuento_por_promocion.sql. El ref es para que
  // addProductToInvoice lo vea sin rehacerse.
  const [promoAplicada, setPromoAplicada] = useState(null);
  const promoRef = useRef(null);
  useEffect(() => { promoRef.current = promoAplicada; }, [promoAplicada]);
  const [ncfPreview, setNcfPreview] = useState(null); // { ncf: 'B0100000334', tipo_ncf: '01' }
  // (11/11/2026) El comprobante de la factura que se está editando: decide si
  // lleva retención (B01 sí, e-CF de persona jurídica no), como en la base.
  const [editingFacturaNcf, setEditingFacturaNcf] = useState(null);

  /* Edit Mode State */
  const [editingFacturaId, setEditingFacturaId] = useState(null);
  const [editingFacturaNumero, setEditingFacturaNumero] = useState(null);
  const [pedidoId, setPedidoId] = useState(null);
  const [currentItem, setCurrentItem] = useState(null);
  const [editingItemIndex, setEditingItemIndex] = useState(null); // index of item being edited in-place

  // Cuando carga la configuración de la empresa, su formato manda.
  useEffect(() => {
    if (empresa?.formato_factura) setPrintFormat(empresa.formato_factura);
    try { localStorage.removeItem('ventas_printFormat'); } catch { /* sin storage */ }
  }, [empresa?.formato_factura]);

  /* Ref to access latest items in async callbacks */
  const itemsRef = useRef(items);
  useEffect(() => { itemsRef.current = items; }, [items]);

  /* Helper to calculate item derived values */
  const calculateItemValues = (item) => {
    const cantidad = item.cantidad || 0;
    const precioConItbis = item.precio || 0;
    const descuentoPct = item.descuento || 0;
    const itbis_pct = normalizeItbisPct(item.itbis_pct);

    const importeBruto = cantidad * precioConItbis;
    const descuentoMonto = importeBruto * (descuentoPct / 100);
    const importeNeto = importeBruto - descuentoMonto;

    const baseImponible = importeNeto / (1 + itbis_pct);
    const montoItbis = importeNeto - baseImponible;

    return {
      itbis: montoItbis,
      importe: importeNeto
    };
  };

  /* ---- Control de venta bajo costo ----
   * Margen minimo (% sobre costo) configurable en config_empresa.margen_minimo_pct.
   * 0 (o no configurado) = solo se prohibe vender por debajo del costo. */
  const margenMinPct = Number(empresa?.margen_minimo_pct || 0) / 100;
  // Las funciones de la promocion viven dentro de useCallback viejos: leen el
  // margen por ref para no quedarse con el de antes de cargar la empresa.
  const margenMinRef = useRef(margenMinPct);
  margenMinRef.current = margenMinPct;

  // Precio de venta unitario (tal cual se cobra, ya con el descuento de la linea
  // aplicado). Se compara directamente contra el costo, igual que la "Ganancia
  // Real" de la ficha del producto: NO se le quita el ITBIS.
  const getPrecioVentaUnit = (item) => {
    const precio = Number(item.precio || 0);
    const descuentoPct = Number(item.descuento || 0);
    return precio * (1 - descuentoPct / 100);
  };

  // Devuelve { costo, piso, precioVenta } si la linea queda bajo el costo minimo, o null.
  const checkBajoCosto = (item) => {
    const costo = Number(item?.costo_unitario || 0);
    if (costo <= 0) return null; // sin costo registrado no se puede validar
    const piso = costo * (1 + margenMinPct);
    const precioVenta = getPrecioVentaUnit(item);
    // Tolerancia de medio centavo para evitar falsos positivos por redondeo.
    if (precioVenta < piso - 0.005) return { costo, piso, precioVenta };
    return null;
  };

  // El % de la promocion que cabe sin bajar del costo (con el margen minimo
  // de la empresa). Nunca negativo; con dos decimales hacia abajo.
  const pctPromoPermitido = (item, pct) => {
    const costo = Number(item?.costo_unitario || 0);
    const precio = Number(item?.precio || 0);
    if (costo <= 0 || precio <= 0) return pct;
    const piso = costo * (1 + margenMinRef.current);
    const tope = Math.floor((1 - piso / precio) * 10000) / 100;
    return Math.max(0, Math.min(pct, tope));
  };

  // Pone el descuento de la promocion en una linea de la pieza promocionada.
  // max_descuento sube con el: si no, editar la linea lo recortaria.
  const conPromo = (item, promo) => {
    if (!promo || !item || item.producto_id !== promo.producto_id) return item;
    const pct = pctPromoPermitido(item, Number(promo.pct) || 0);
    if (Number(item.descuento || 0) >= pct) return item;
    const conDesc = { ...item, descuento: pct, max_descuento: Math.max(Number(item.max_descuento || 0), pct) };
    return { ...conDesc, ...calculateItemValues(conDesc) };
  };

  const describeBajoCosto = (item, bc) => {
    const nombre = item.descripcion || item.codigo || 'Artículo';
    const extra = margenMinPct > 0
      ? ` Mínimo permitido RD$ ${bc.piso.toFixed(2)} (margen ${empresa?.margen_minimo_pct}% sobre costo RD$ ${bc.costo.toFixed(2)}).`
      : ` Costo RD$ ${bc.costo.toFixed(2)}.`;
    return `${nombre}: precio RD$ ${bc.precioVenta.toFixed(2)} está por debajo del mínimo.${extra}`;
  };

  const updateCurrentItem = useCallback((field, value) => {
    setCurrentItem(prev => {
      if (!prev) return null;
      const updated = { ...prev, [field]: parseFloat(value) || 0 };

      if (field === 'descuento') {
        const maxDiscount = prev.max_descuento || 0;
        if (updated.descuento > maxDiscount) {
          toast({ title: "Descuento Excedido", description: `El descuento máximo permitido es ${maxDiscount}%`, variant: "destructive" });
          updated.descuento = maxDiscount;
        }
      }

      const calcs = calculateItemValues(updated);
      return { ...updated, ...calcs };
    });
  }, [toast]);

  const commitCurrentItem = useCallback(() => {
    if (!currentItem) return;
    if (!currentItem.cantidad || currentItem.cantidad <= 0) {
      toast({ title: 'Error', description: 'La cantidad debe ser mayor a 0', variant: 'destructive' });
      return;
    }
    if (currentItem.naturaleza === 'servicio' && !(Number(currentItem.precio) > 0)) {
      toast({ title: 'Falta el precio', description: 'Escribe el precio de este trabajo (mayor que 0).', variant: 'destructive' });
      return;
    }

    const bajoCosto = checkBajoCosto(currentItem);
    if (bajoCosto) {
      toast({
        title: 'Precio por debajo del costo',
        description: `${describeBajoCosto(currentItem, bajoCosto)} Suba el precio para continuar.`,
        variant: 'destructive',
        duration: 7000,
      });
      return;
    }

    setItems(prev => {
      // Mode: editing an existing item in-place
      if (editingItemIndex !== null && editingItemIndex >= 0 && editingItemIndex < prev.length) {
        const updatedItems = [...prev];
        const calcs = calculateItemValues(currentItem);
        updatedItems[editingItemIndex] = { ...currentItem, ...calcs };
        return updatedItems;
      }

      // Mode: adding new item — check if product already exists
      // (21/11/2026) Dos manos de obra a precios distintos: cada una en su
      // línea (sumarlas dejaba el primer precio y cobraba de menos). Al mismo
      // precio, se suma a la línea de ese precio.
      const centavos = (v) => Math.round(Number(v) * 100);
      const existingIndex = currentItem.naturaleza === 'servicio'
        ? prev.findIndex(i => i.producto_id === currentItem.producto_id && centavos(i.precio) === centavos(currentItem.precio))
        : prev.findIndex(i => i.id === currentItem.id);
      if (existingIndex < 0 && currentItem.naturaleza === 'servicio' && prev.some(i => i.id === currentItem.id)) {
        return [...prev, { ...currentItem, id: `${currentItem.id}-${Date.now()}` }];
      }
      if (existingIndex >= 0) {
        toast({ title: 'Producto ya existe', description: 'El producto ya está en la lista. Se sumará la cantidad.', variant: 'default' });
        const updatedItems = [...prev];
        const existing = updatedItems[existingIndex];
        const updatedExisting = { ...existing, cantidad: (existing.cantidad || 0) + (currentItem.cantidad || 0) };
        const calcs = calculateItemValues(updatedExisting);
        updatedItems[existingIndex] = { ...updatedExisting, ...calcs };
        return updatedItems;
      }
      return [...prev, currentItem];
    });

    setCurrentItem(null);
    setEditingItemIndex(null);
    setItemCode('');
  }, [currentItem, editingItemIndex, toast]);

  const clearCurrentItem = useCallback(() => {
    setCurrentItem(null);
    setEditingItemIndex(null);
    setItemCode('');
  }, []);

  const refreshLocalSupplierSuggestion = useCallback(async (item) => {
    if (!hasSuplidoresLocales || !item?.producto_id) return;

    try {
      const requestedCantidad = Number(item.cantidad || 1);
      const requestedPrecio = Number(item.precio || 0);
      const { data, error } = await supabase.rpc('get_mejor_suplidor_local', {
        p_producto_id: item.producto_id,
        p_cantidad: requestedCantidad,
        p_precio_venta: requestedPrecio,
      });

      if (error) throw error;

      setCurrentItem(prev => {
        if (!prev || prev.producto_id !== item.producto_id) return prev;
        if (Number(prev.cantidad || 1) !== requestedCantidad || Number(prev.precio || 0) !== requestedPrecio) return prev;

        return {
          ...prev,
          existencia_morla: Number(data?.existencia_morla ?? prev.existencia_morla ?? 0),
          local_suplidor_sugerido: data?.hay_opcion ? data : null,
        };
      });
    } catch (error) {
      console.warn('[Ventas] No se pudo consultar suplidor local:', error.message);
    }
  }, [hasSuplidoresLocales]);

  useEffect(() => {
    if (!currentItem || !hasSuplidoresLocales) return;
    refreshLocalSupplierSuggestion(currentItem);
  }, [
    currentItem?.producto_id,
    currentItem?.cantidad,
    currentItem?.precio,
    hasSuplidoresLocales,
    refreshLocalSupplierSuggestion,
  ]);

  /* Double-click: copy item to staging row for in-place editing (item stays in list) */
  const editItem = useCallback((item) => {
    // Find the index of this item in the list
    const idx = items.findIndex(i => i.id === item.id);
    if (idx < 0) return;

    // If there's already an item being edited, commit it back first
    if (currentItem && editingItemIndex !== null && editingItemIndex >= 0) {
      setItems(prev => {
        const updatedItems = [...prev];
        if (editingItemIndex < updatedItems.length) {
          const calcs = calculateItemValues(currentItem);
          updatedItems[editingItemIndex] = { ...currentItem, ...calcs };
        }
        return updatedItems;
      });
    }

    // Copy to staging for editing; item stays in the list
    setEditingItemIndex(idx);
    setCurrentItem({ ...item });
    setItemCode(item.codigo);
    setTimeout(() => {
      document.getElementById('input-cantidad')?.focus();
      document.getElementById('input-cantidad')?.select();
    }, 100);
  }, [items, currentItem, editingItemIndex]);

  // Cliente actual, para recalcular el comprobante cuando cambia el modo fiscal.
  const clienteRef = useRef(cliente);
  useEffect(() => { clienteRef.current = cliente; }, [cliente]);
  const pedidoPreviewRef = useRef(0);

  const loadNcfPreview = useCallback(async (tipoNcf = '02', clienteVenta = null) => {
    const pedido = ++pedidoPreviewRef.current;
    const poner = (v) => { if (pedido === pedidoPreviewRef.current) setNcfPreview(v); };
    if (esFree) { poner(null); return; }
    // Facturación electrónica en producción: el comprobante es el e-NCF que
    // pondrá emitir-fiscal. Mismo criterio que tipoEcfDeCliente del builder:
    // E31 si tiene RNC/cédula válido y no está marcado consumo; si no, E32.
    if (fiscalActivo && fiscalModo === 'produccion') {
      try {
        const rncValido = docFiscalValido(clienteVenta?.rnc);
        // El tipo_ncf del cliente tal cual: vacío con RNC válido es E31 en el builder.
        const tipoCli = String((clienteVenta ? clienteVenta.tipo_ncf : tipoNcf) || '').toUpperCase().replace(/^[BE]/, '');
        const tipoEcf = !rncValido || tipoCli === '02' || tipoCli === '32' ? '32' : '31';
        // Marcado crédito fiscal pero con RNC/cédula inválido: se dice por qué sale consumo.
        const motivo = !rncValido && tipoExigeRnc(tipoCli) ? 'RNC INVÁLIDO' : null;
        const ponerConMotivo = (v) => poner(motivo ? { ...v, motivo } : v);
        const { data: seq, error } = await supabase
          .from('ecf_secuencias')
          .select('serie, tipo_ecf, desde, hasta, ultimo')
          .eq('tipo_ecf', tipoEcf)
          .eq('ambiente', 'Produccion')
          .eq('activo', true)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        const nombre = tipoEcf === '31' ? 'E31 - CRÉDITO FISCAL' : 'E32 - CONSUMO';
        if (!seq) { ponerConMotivo({ ncf: null, tipo_ncf: tipoEcf, electronico: true, nombre, aviso: `Sin secuencia E${tipoEcf}` }); return; }
        // get_next_encf_empresa da siempre ultimo+1.
        const siguiente = Number(seq.ultimo || 0) + 1;
        if (siguiente < Number(seq.desde || 1)) { ponerConMotivo({ ncf: null, tipo_ncf: tipoEcf, electronico: true, nombre, aviso: `E${tipoEcf} mal cargada (revisar secuencia)` }); return; }
        if (siguiente > Number(seq.hasta)) { ponerConMotivo({ ncf: null, tipo_ncf: tipoEcf, electronico: true, nombre, aviso: `E${tipoEcf} agotada` }); return; }
        const quedan = Number(seq.hasta) - siguiente + 1;
        ponerConMotivo({ ncf: `${seq.serie || 'E'}${tipoEcf}${String(siguiente).padStart(10, '0')}`, tipo_ncf: tipoEcf, electronico: true, nombre, quedan });
      } catch (err) {
        console.warn('No se pudo obtener preview e-NCF:', err.message);
        poner({ ncf: null, electronico: true, nombre: 'e-CF', aviso: 'No se pudo leer la secuencia' });
      }
      return;
    }
    if (!tipoNcf || tipoNcf === '00') {
      poner(null);
      return;
    }
    try {
      const { data: seq } = await supabase
        .from('secuencias_ncf')
        .select('serie, tipo_ncf, secuencia_desde, ultimo_emitido')
        .eq('tipo_ncf', tipoNcf)
        .eq('activo', true)
        .gte('fecha_vencimiento', new Date().toISOString().split('T')[0])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (seq) {
        olvidarSinNcf(tenantId, tipoNcf);
        const siguiente = (!seq.ultimo_emitido || seq.ultimo_emitido < seq.secuencia_desde)
          ? seq.secuencia_desde
          : seq.ultimo_emitido + 1;
        const ncfCompleto = `${seq.serie}${seq.tipo_ncf}${String(siguiente).padStart(8, '0')}`;
        poner({ ncf: ncfCompleto, tipo_ncf: tipoNcf });
      } else {
        poner(null);
      }
    } catch (err) {
      console.warn('No se pudo obtener preview NCF:', err.message);
      poner(null);
    }
  }, [fiscalActivo, fiscalModo, tenantId, esFree]);

  // Al abrir, al cambiar de empresa o de modo fiscal, con el cliente que esté
  // puesto. Editando una factura no: esa ya tiene (o no) su comprobante.
  const editandoRef = useRef(false);
  useEffect(() => { editandoRef.current = !!editingFacturaId; }, [editingFacturaId]);
  useEffect(() => {
    if (editandoRef.current) return;
    const c = clienteRef.current || CLIENTE_GENERICO;
    loadNcfPreview(c.tipo_ncf || '02', c);
  }, [loadNcfPreview]);

  const resetVenta = useCallback(() => {
    setDate(new Date());
    setPaymentType('contado');
    setDiasCredito(0);
    setItems([]);
    setItemCode('');
    setIsSaving(false);
    setMontoRecibido('');
    setCliente(CLIENTE_GENERICO);
    setVendedor(null);
    setCotizacionId(null);
    setCotizacionMagnaId(null); // (01/12/2026) se quedaba: la venta siguiente marcaba Facturada esa cotización
    setSolicitudCompraId(null);
    setCurrentItem(null);
    setEditingItemIndex(null);
    setRecargo(0);
    setPropina(0);
    setRetencionEstimada(0);
    setMoneda('DOP');
    setTasaCambio('');
    setTipoPago('EFECTIVO');
    setCuentaBancoId(null);
    setPagos([]);
    // Terminada la venta, se vuelve al formato de la empresa (antes se iba a
    // 4 pulgadas, por eso "a veces" salía en otro formato).
    setPrintFormat(empresa?.formato_factura || 'pos_4inch');
    setEditingFacturaId(null);
    setEditingFacturaNumero(null);
    setEditingFacturaNcf(null);
    setPedidoId(null);
    setManualClienteNombre('');
    setNotas('');
    setCanalOrigen(CANAL_POR_DEFECTO);
    setPromoAplicada(null);
    loadNcfPreview(CLIENTE_GENERICO.tipo_ncf, CLIENTE_GENERICO);
  }, [loadNcfPreview]);

  // (15/10/2026) { repreciar: false } al cargar un pedido o una cotización:
  // sus precios ya están acordados. Antes, aplicar el cliente terminaba
  // DESPUÉS de cargar las líneas y les ponía el precio de catálogo (Mano de
  // obra 700 → 150 en el pedido de NAVI VERMO) y les borraba el descuento.
  const handleSelectCliente = useCallback(async (selected, opciones) => {
    const repreciar = opciones?.repreciar !== false;
    const finalCliente = selected || CLIENTE_GENERICO;
    setCliente(finalCliente);

    // Automation: If client has credit authorized, default to 'CREDITO'
    if (finalCliente.autorizar_credito && !esFree) {
      setPaymentType('credito');
      setDiasCredito(finalCliente.dias_credito || 0);
    } else {
      setPaymentType('contado');
      setDiasCredito(0);
    }

    // === Preview NCF: mostrar el próximo NCF sin consumirlo ===
    const tipoNcf = finalCliente.tipo_ncf || '02';
    await loadNcfPreview(tipoNcf, finalCliente);

    // Re-apply price level to existing items when client changes
    if (!repreciar) return;
    const currentItems = itemsRef.current;
    if (currentItems.length === 0) return;

    const nivel = finalCliente?.precio_nivel || 1;
    const productIds = currentItems.map(i => i.producto_id).filter(Boolean);

    const { data: products } = await supabase
      .from('productos')
      .select('id, itbis_pct, presentaciones(*)')
      .in('id', productIds);

    if (!products) return;

    setItems(prev => prev.map(item => {
      // (21/11/2026) El precio de un servicio lo escribió el cajero para ESTE
      // trabajo: el nivel de precio del cliente no lo toca.
      if (item.naturaleza === 'servicio') return item;
      const product = products.find(p => p.id === item.producto_id);
      if (!product?.presentaciones?.length) return item;

      const mainPres = product.presentaciones.find(p => p.afecta_ft) || product.presentaciones[0];
      if (!mainPres) return item;

      const p1 = parseFloat(mainPres.precio1 || 0);
      const p2 = parseFloat(mainPres.precio2 || 0);
      const p3 = parseFloat(mainPres.precio3 || 0);
      const auto2 = !!mainPres.auto_precio2;
      const auto3 = !!mainPres.auto_precio3;

      let priceToUse = p1;
      if (nivel === 3) {
        if (auto3 && p3 > 0) priceToUse = p3;
        else if (auto2 && p2 > 0) priceToUse = p2;
      } else if (nivel === 2) {
        if (auto2 && p2 > 0) priceToUse = p2;
      }

      const maxDesc = (nivel === 2 || nivel === 3) ? 0 : parseFloat(mainPres.descuento_pct || 0);
      const itbis_pct = normalizeItbisPct(product.itbis_pct);
      const importeNeto = item.cantidad * priceToUse;
      const baseImponible = importeNeto / (1 + itbis_pct);
      const montoItbis = importeNeto - baseImponible;

      return {
        ...item,
        precio: priceToUse,
        precio_lista: priceToUse, // también lo puso el sistema (nivel del cliente)
        descuento: 0,
        itbis_pct,
        itbis: montoItbis,
        importe: importeNeto,
        costo_unitario: Number(product.costo || item.costo_unitario || 0),
        max_descuento: maxDesc,
      };
    }));
  }, [loadNcfPreview, pideCanalOrigen]);

  // =====================================================================
  // LOS TOTALES SE DERIVAN, NO SE GUARDAN
  // ---------------------------------------------------------------------
  // (2026-08-16) Esto era un useState rellenado por un efecto, y `cambio`
  // otro efecto que dependía de él. La cadena tenía DOS renders de retraso:
  //
  //     items  ──render──▶  totals  ──render──▶  cambio
  //
  // Con una persona tecleando no se nota: entre poner las líneas y pulsar
  // F10 pasan segundos. Un agente lo hace en milisegundos, y ahí el retraso
  // se ve. FT-3504 se grabó con la línea correcta (importe 20.00) y la
  // cabecera EN CERO —sub 0, ITBIS 0, TOTAL 0—, se imprimió así y así entró
  // en la lista de transacciones: el detalle lo armó `items`, que ya estaba,
  // y la cabecera `totals`, que todavía valía cero.
  //
  // Y las dos defensas de handleSave lo dejaron pasar por el mismo motivo:
  // "factura vacía" mira items —que estaba lleno— y "monto insuficiente"
  // compara contra un total de cero, que cualquier pago supera.
  //
  // >>> POR QUÉ useMemo Y NO OTRO PARCHE <<<
  // Derivado, `totals` es correcto en el MISMO render en que cambian los
  // items. No hay ventana en la que estén en desacuerdo, así que no hay nada
  // que esperar ni contra qué protegerse. Se cierra la clase entera de fallo,
  // no el caso de hoy.
  //
  // El sistema hoy lo usan personas, pero va a usarlo un agente como si fuera
  // una: cualquier cosa que dependa del ritmo humano es una bomba de tiempo.
  // =====================================================================
  const totals = useMemo(() => {
    // Calcular totales desde precio + cantidad + descuento de cada item
    // (no depender del campo importe cacheado, que en algunas rutas — cambio
    // de cliente, carga de pedido — quedaba como bruto sin descuento aplicado).
    // Convencion: precio incluye ITBIS. Sub-Total = base pre-tax pre-descuento;
    // Descuento = SIN ITBIS; ITBIS = sobre lo cobrado (despues del descuento);
    // TOTAL = SubTotal - Descuento + ITBIS.
    //
    // (16/10/2026) Antes el ITBIS se sacaba del precio ANTES del descuento y
    // el descuento se restaba con su ITBIS adentro: el total cuadraba, pero la
    // cabecera declaraba ITBIS de mas (FT-4463: 326.44 en vez de 316.65; unos
    // RD$500 al mes en Morla, y el 607 lo toma de aqui). La ley (art. 339)
    // pone la base "menos las bonificaciones y descuentos". Ahora la cabecera
    // da lo mismo que la suma de las lineas, que ya lo hacian bien.
    const calculated = items.reduce((acc, item) => {
      const itbis_pct = normalizeItbisPct(item.itbis_pct);
      const precio = Number(item.precio || 0);
      const cantidad = Number(item.cantidad || 0);
      const descuentoPct = Number(item.descuento || 0);

      const lineGross = cantidad * precio;
      const lineDescuento = lineGross * (descuentoPct / 100);
      const lineNet = lineGross - lineDescuento;

      const itemSubTotal = lineGross / (1 + itbis_pct);
      const itemDescuento = lineDescuento / (1 + itbis_pct);
      const itemItbis = lineNet - lineNet / (1 + itbis_pct);

      return {
        subTotal: acc.subTotal + itemSubTotal,
        totalDescuento: acc.totalDescuento + itemDescuento,
        totalItbis: acc.totalItbis + itemItbis,
        totalFactura: acc.totalFactura + lineNet
      };
    }, { subTotal: 0, totalDescuento: 0, totalItbis: 0, totalFactura: 0 });

    const propinaN = Math.max(0, Math.round(Number(propina || 0) * 100) / 100);
    const finalTotal = (calculated.totalFactura || 0) + Number(recargo || 0) + propinaN;

    return {
      subTotal: calculated.subTotal || 0,
      totalDescuento: calculated.totalDescuento || 0,
      totalItbis: calculated.totalItbis || 0,
      propina: propinaN,
      totalFactura: finalTotal
    };
  }, [items, recargo, propina]);

  // Igual que arriba: derivado, no guardado. Era un efecto que corría un
  // render DESPUÉS de que totals cambiara, así que al grabar en el acto el
  // cambio salía calculado contra el total anterior. En FT-3504 se imprimió
  // "CAMBIO: 0.00" habiendo pagado 50 por una factura de 20.
  // (20/11/2026) De contado a un cliente que retiene (agente de retención,
  // ej. AMSTAR a Oscar): el cliente paga el NETO; lo retenido lo paga él a
  // la DGII. Lo que se cobra y el cambio van contra el neto. La factura
  // sigue siendo de contado; el servidor anota lo que no se cobró en
  // facturas.retenido_no_cobrado (sql/contado_con_retencion.sql) y la caja,
  // el Inicio y los flujos lo restan.
  const aCobrar = useMemo(() => (
    paymentType === 'contado'
      ? Math.max(0, Math.round((totals.totalFactura - (Number(retencionEstimada) || 0)) * 100) / 100)
      : totals.totalFactura
  ), [paymentType, totals.totalFactura, retencionEstimada]);

  const cambio = useMemo(() => {
    const totalPagos = pagos.reduce((sum, p) => sum + Number(p.monto), 0);
    const recibido = totalPagos + (parseFloat(montoRecibido) || 0);
    // Permitir negativos para mostrar "faltante" como cambio negativo.
    // Redondeado al centavo (y sin "-0.00"): ver la validación al grabar.
    return Math.round((recibido - aCobrar) * 100) / 100 || 0;
  }, [montoRecibido, pagos, aCobrar]);

  // (09/11/2026) Ventanas y aluminio: la página puede quedarse con el producto
  // escogido para preguntar el color y si va por unidad o por pies
  // (VentasPage → VarianteVentaModal). Devuelve true si lo tomó. Fuera de las
  // empresas de aluminio la página no pone nada y todo sigue igual.
  const interceptorProductoRef = useRef(null);
  const setInterceptorProducto = useCallback((fn) => { interceptorProductoRef.current = fn; }, []);

  // opciones (solo las usa el modal de color/pies): directo = no volver a
  // interceptar; cantidad = fracción de barra (5 pies de 20 = 0.25);
  // nota = "5 PIES" (va en la descripción y la línea queda aparte).
  // La línea de un producto con el precio de la factura (presentación que
  // factura y nivel de precio del cliente). La usan la fila amarilla
  // (addProductToInvoice) y la pantalla táctil (agregarLineaDirecta).
  // (21/11/2026) ¿Bien o servicio? La búsqueda no lo trae. Los servicios de
  // la empresa (mano de obra…) se cargan una vez: así la línea lo sabe al
  // instante y en los SERVICIOS cualquier cajero escribe el precio.
  const serviciosRef = useRef(new Set());
  useEffect(() => {
    if (!tenantId) return undefined;
    let vivo = true;
    supabase.from('productos').select('id').eq('naturaleza', 'servicio').limit(2000)
      .order('id')
      .then(({ data, error }) => {
        if (error) { console.warn('[ventas] no se pudo leer la lista de servicios:', error.message); return; }
        if (vivo && data) serviciosRef.current = new Set(data.map((p) => p.id));
      });
    return () => { vivo = false; };
  }, [tenantId]);
  const naturalezaDe = (id, dada) => dada || (serviciosRef.current.has(id) ? 'servicio' : 'bien');

  const armarLinea = (product, opciones = {}) => {
    let priceToUse = product.precio || 0;
    let maxDesc = product.max_descuento || 0;
    const itbis_pct = normalizeItbisPct(product.itbis_pct);

    if (product.presentaciones && product.presentaciones.length > 0) {
      const mainPres = product.presentaciones.find(p => p.afecta_ft) || product.presentaciones[0];
      if (mainPres) {
        const nivel = cliente?.precio_nivel || 1;
        const p1 = parseFloat(mainPres.precio1 || 0);
        const p2 = parseFloat(mainPres.precio2 || 0);
        const p3 = parseFloat(mainPres.precio3 || 0);
        const auto2 = !!mainPres.auto_precio2;
        const auto3 = !!mainPres.auto_precio3;

        priceToUse = p1;

        if (nivel === 3) {
          if (auto3 && p3 > 0) {
            priceToUse = p3;
          } else if (auto2 && p2 > 0) {
            priceToUse = p2;
          } else {
            priceToUse = p1;
          }
        } else if (nivel === 2) {
          if (auto2 && p2 > 0) {
            priceToUse = p2;
          } else {
            priceToUse = p1;
          }
        }

        // Level 2 and 3 do NOT get discounts
        if (nivel === 2 || nivel === 3) {
          maxDesc = 0;
        } else {
          maxDesc = parseFloat(mainPres.descuento_pct || 0);
        }
      }
    }

    const baseImponible = priceToUse / (1 + itbis_pct);
    const itbis = priceToUse - baseImponible;

    const newItem = {
      id: product.id,
      producto_id: product.id,
      codigo: product.codigo,
      descripcion: product.descripcion,
      ubicacion: product.ubicacion,
      cantidad: 1,
      unidad: 'UND',
      precio: priceToUse,
      descuento: 0,
      itbis_pct: itbis_pct,
      itbis: itbis,
      importe: priceToUse,
      costo_unitario: Number(product.costo || 0),
      max_descuento: maxDesc,
      existencia_morla: product.existencia ?? product.existencia_morla ?? null,
      local_suplidor_sugerido: product.local_suplidor_sugerido || null,
      naturaleza: naturalezaDe(product.id, product.naturaleza),
      // El precio que puso el sistema: si el cajero cobra un servicio a otro
      // precio, la factura guarda este como precio de catálogo.
      precio_lista: priceToUse,
    };

    if (opciones.cantidad > 0) {
      newItem.cantidad = opciones.cantidad;
      if (opciones.nota) {
        newItem.id = `${product.id}-${opciones.nota}-${Date.now()}`;   // no se suma con otra línea del mismo producto
        newItem.descripcion = `${product.descripcion} (${opciones.nota})`;
        newItem.unidad = /PLANCHA/.test(opciones.nota) ? 'PLANCHA' : 'BARRA';
      }
      Object.assign(newItem, calculateItemValues(newItem));
    }

    return newItem;
  };

  const addProductToInvoice = useCallback((product, opciones = {}) => {
    if (!opciones.directo && interceptorProductoRef.current && interceptorProductoRef.current(product)) return;
    const newItem = armarLinea(product, opciones);
    setCurrentItem(conPromo(newItem, promoRef.current));
    setItemCode(product.codigo);
  }, [cliente]); // eslint-disable-line react-hooks/exhaustive-deps

  // (11/11/2026) Cafetería, pantalla táctil: un toque agrega la línea directo
  // a la factura (sin pasar por la fila amarilla). Si ya está, suma 1. Mismo
  // precio que la factura normal (armarLinea) y el mismo bloqueo bajo costo.
  const agregarLineaDirecta = useCallback((product) => {
    const nueva = conPromo(armarLinea(product), promoRef.current);
    const bc = checkBajoCosto(nueva);
    if (bc) {
      toast({ title: 'Precio por debajo del costo', description: `${describeBajoCosto(nueva, bc)} Corrige el precio en el producto.`, variant: 'destructive', duration: 7000 });
      return false;
    }
    setItems((prev) => {
      const i = prev.findIndex((x) => x.id === product.id);
      if (i >= 0) {
        const u = [...prev];
        const e = { ...u[i], cantidad: Number(u[i].cantidad || 0) + 1 };
        u[i] = { ...e, ...calculateItemValues(e) };
        return u;
      }
      return [...prev, nueva];
    });
    return true;
  }, [toast, empresa, cliente]); // eslint-disable-line react-hooks/exhaustive-deps

  const agregarPiezaPorCodigo = useCallback(async (code) => {
    if (!code.trim()) return;
    try {
      const { data, error } = await supabase
        .from('productos')
        .select('*, presentaciones(*)')
        .ilike('codigo', code.trim())
        .maybeSingle();

      if (error) {
        toast({ title: 'Error', description: 'No se pudo buscar el producto.', variant: 'destructive' });
        return;
      }

      if (data) {
        let processedData = { ...data };
        if (data.presentaciones && data.presentaciones.length > 0) {
          const mainPres = data.presentaciones.find(p => p.afecta_ft) || data.presentaciones[0];
          if (mainPres) {
            // Apply price level logic
            const nivel = cliente?.precio_nivel || 1;
            const p1 = parseFloat(mainPres.precio1 || 0);
            const p2 = parseFloat(mainPres.precio2 || 0);
            const p3 = parseFloat(mainPres.precio3 || 0);
            const auto2 = !!mainPres.auto_precio2;
            const auto3 = !!mainPres.auto_precio3;

            let finalPrice = p1;

            if (nivel === 3) {
              if (auto3 && p3 > 0) {
                finalPrice = p3;
              } else if (auto2 && p2 > 0) {
                finalPrice = p2;
              } else {
                finalPrice = p1;
              }
            } else if (nivel === 2) {
              if (auto2 && p2 > 0) {
                finalPrice = p2;
              } else {
                finalPrice = p1;
              }
            }

            processedData.precio = finalPrice;
            // Level 2 and 3 do NOT get discounts
            if (nivel === 2 || nivel === 3) {
              processedData.max_descuento = 0;
            } else {
              processedData.max_descuento = parseFloat(mainPres.descuento_pct || 0);
            }
          }
        }
        addProductToInvoice(processedData);
        setItemCode('');
      } else {
        toast({ title: 'No encontrado', description: `No se encontró un producto con el código ${code}.`, variant: 'destructive' });
      }
    } catch (error) {
      toast({ title: 'Error Inesperado', description: 'Ocurrió un error al buscar el producto.', variant: 'destructive' });
    }
  }, [addProductToInvoice, toast]);

  // (09/11/2026) Ventanas y aluminio: agrega el color escogido (otro producto)
  // con su presentación, como si se hubiera buscado (addProductToInvoice
  // aplica el precio del nivel del cliente). Sin volver a interceptar.
  const agregarProductoPorId = useCallback(async (productoId, opciones = {}) => {
    const { data, error } = await supabase.from('productos').select('*, presentaciones(*)').eq('id', productoId).maybeSingle();
    if (error || !data) {
      toast({ title: 'No se pudo agregar', description: error?.message || 'Producto no encontrado.', variant: 'destructive' });
      return;
    }
    const pres = data.presentaciones || [];
    const mainPres = pres.find((x) => x.afecta_ft) || pres[0];
    const { data: existencia } = await supabase.rpc('get_stock_actual', { producto_uuid: productoId });
    const prod = { ...data, presentaciones: pres, existencia: Number(existencia) || 0 };
    if (mainPres) prod.precio = parseFloat(mainPres.precio1 || 0);
    addProductToInvoice(prod, { ...opciones, directo: true });
  }, [addProductToInvoice, toast]);

  // >>> EL CODIGO DE PROMOCION SE TECLEA DONDE LOS CODIGOS DE PIEZA <<<
  // (04/10/2026) Sin boton nuevo: en agosto ocho botones de "¿de donde
  // vino?" duraron un dia, porque en el mostrador cada clic estorba. Si lo
  // tecleado tiene forma de codigo (letra + numero sin cero delante) se
  // pregunta primero si es una promocion; si no lo es, se busca como pieza.
  const aplicarCodigoPromo = useCallback(async (promo) => {
    setItemCode('');
    if (promo.vencido) {
      const d = new Date(promo.vence_at);
      toast({
        title: `El código ${promo.codigo} ya venció`,
        description: `Valía hasta el ${d.toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit' })}. No se aplicó descuento.`,
        variant: 'destructive',
      });
      return;
    }
    setPromoAplicada(promo);
    promoRef.current = promo;
    setCanalOrigen(promo.canal);

    const enFactura = (itemsRef.current || []).find((i) => i.producto_id === promo.producto_id);
    if (enFactura) {
      setItems((prev) => prev.map((i) => conPromo(i, promo)));
      setCurrentItem((c) => (c ? conPromo(c, promo) : c));
    } else {
      // La pieza no estaba: se pone en la fila amarilla con el descuento.
      await agregarPiezaPorCodigo(promo.producto_codigo);
    }
    const pct = pctPromoPermitido(enFactura || { precio: 0 }, Number(promo.pct) || 0);
    toast({
      title: `Código ${promo.codigo} · ${nombreCanal(promo.canal)}`,
      description: pct < Number(promo.pct)
        ? `${promo.descripcion}: solo ${pct}% para no vender bajo el costo.`
        : `${Number(promo.pct)}% de descuento en ${promo.descripcion}.`,
    });
  }, [agregarPiezaPorCodigo, toast]);

  const quitarCodigoPromo = useCallback(() => {
    const promo = promoRef.current;
    setPromoAplicada(null);
    promoRef.current = null;
    setCanalOrigen(CANAL_POR_DEFECTO);
    if (!promo) return;
    const sinPromo = (i) => {
      if (i.producto_id !== promo.producto_id) return i;
      const limpio = { ...i, descuento: 0 };
      return { ...limpio, ...calculateItemValues(limpio) };
    };
    setItems((prev) => prev.map(sinPromo));
    setCurrentItem((c) => (c ? sinPromo(c) : c));
  }, []);

  const handleAddProductByCode = useCallback(async (code) => {
    const txt = String(code || '').trim();
    if (!txt) return;
    if (/^[TIFYW][1-9]\d{2,4}$/i.test(txt)) {
      const { data: promo, error } = await supabase.rpc('promo_codigo_buscar', { p_codigo: txt });
      if (!error && promo) {
        await aplicarCodigoPromo(promo);
        return;
      }
    }
    await agregarPiezaPorCodigo(txt);
  }, [aplicarCodigoPromo, agregarPiezaPorCodigo]);

  const handleUpdateItem = useCallback((id, field, value) => {
    setItems(prevItems =>
      prevItems.map(item => {
        if (item.id === id) {
          const updatedItem = { ...item, [field]: parseFloat(value) || 0 };
          if (field === 'descuento') {
            const maxDiscount = item.max_descuento || 0;
            if (updatedItem.descuento > maxDiscount) {
              toast({ title: "Descuento Excedido", description: `El descuento máximo permitido es ${maxDiscount}%`, variant: "destructive" });
              updatedItem.descuento = maxDiscount;
            }
          }
          const calcs = calculateItemValues(updatedItem);
          return { ...updatedItem, ...calcs };
        }
        return item;
      })
    );
  }, [toast]);

  const handleDeleteItem = useCallback((id) => {
    setItems(prevItems => prevItems.filter(item => item.id !== id));
  }, []);

  const enviarReposicionAutomatica = useCallback(async (facturaItems) => {
    const vendidosPorProducto = facturaItems.reduce((acc, item) => {
      if (!item.producto_id) return acc;
      acc[item.producto_id] = (acc[item.producto_id] || 0) + Number(item.cantidad || 0);
      return acc;
    }, {});

    const productIds = Object.keys(vendidosPorProducto);
    if (productIds.length === 0) return;

    // (08/12/2026) REPUESTOS MORLA #1 no compra: lo agotado lo pone en la orden de
    // Morla el lado de Morla (sql/pedidos_de_la_hermana.sql). Antes salía el aviso
    // rojo "sin suplidor" en cada venta que agotaba una pieza.
    const { data: compraLaHermana } = await supabase.rpc('compra_la_hermana');
    if (compraLaHermana === true) return;

    const { data: productos, error } = await supabase
      .from('productos')
      .select('id, codigo, descripcion, min_stock, max_stock, suplidor_id, activo, traido_de, naturaleza, solo_por_encargo')
      .in('id', productIds);

    if (error || !productos?.length) {
      console.warn('[Ventas] No se pudo verificar reposicion automatica:', error?.message);
      return;
    }

    const enviados = [];
    const sinSuplidor = [];

    // Las existencias, TODAS A LA VEZ. Esto preguntaba una por una, en fila:
    // una venta de ocho renglones eran ocho viajes al servidor esperándose
    // unos a otros. Ahora salen juntos y se espera una sola vez.
    // Pieza traída del catálogo de otra empresa del grupo: la repone esa
    // empresa, no esta (sql/vender_catalogo_hermano.sql).
    // (13/11/2026) Un servicio o un inmueble no tiene existencia que reponer:
    // antes salia el aviso rojo 'Reposicion pendiente ... SERV-GENERAL' en cada venta.
    // (01/12/2026) "Solo por encargo" (No pedir más): vender la última no la vuelve a pedir.
    const activos = productos.filter((p) => p.activo && !p.traido_de && !p.solo_por_encargo && (p.naturaleza || 'bien') === 'bien');
    const existencias = await Promise.all(activos.map(async (p) => {
      const { data, error } = await supabase.rpc('get_stock_actual', { producto_uuid: p.id });
      return { id: p.id, existencia: Number(data || 0), error };
    }));
    const existenciaPorId = new Map(existencias.map((e) => [e.id, e]));

    for (const producto of activos) {
      const minStock = Number(producto.min_stock || 0);
      const medida = existenciaPorId.get(producto.id);

      if (medida?.error) {
        console.warn('[Ventas] No se pudo calcular existencia para reposicion:', producto.codigo, medida.error.message);
        continue;
      }

      const existenciaFinal = medida?.existencia ?? 0;
      // Saltar si el producto aun tiene stock suficiente:
      //  - Con min_stock configurado: skip si existencia > min_stock.
      //  - Sin min_stock: solo repone cuando llega a 0 o negativo (el producto
      //    se acaba de vender, asi que sabemos que tiene rotacion real).
      if (minStock > 0) {
        if (existenciaFinal > minStock) continue;
      } else {
        if (existenciaFinal > 0) continue;
      }

      if (!producto.suplidor_id) {
        sinSuplidor.push(producto.codigo);
        continue;
      }

      // Objetivo: max_stock, min_stock, o al menos 1 (si nada esta configurado).
      const objetivoBase = Math.max(minStock, 1);
      const objetivo = Math.max(Number(producto.max_stock || 0), objetivoBase);
      const cantidadSugerida = Math.max(1, Math.ceil(objetivo - existenciaFinal));
      const result = await sendProductToOrdenCompra(producto, { quantity: cantidadSugerida });

      if (result.success) {
        enviados.push(producto.codigo);
      } else {
        console.warn('[Ventas] Reposicion automatica no enviada:', producto.codigo, result.message);
      }
    }

    if (enviados.length > 0) {
      toast({
        title: 'Reposicion automatica',
        description: `${enviados.length} producto(s) enviados a Orden de Compra: ${enviados.slice(0, 5).join(', ')}${enviados.length > 5 ? '...' : ''}`,
        duration: 5000,
      });
    }

    if (sinSuplidor.length > 0) {
      toast({
        variant: 'destructive',
        title: 'Reposicion pendiente',
        description: `${sinSuplidor.length} producto(s) llegaron al minimo pero no tienen suplidor asignado: ${sinSuplidor.slice(0, 5).join(', ')}${sinSuplidor.length > 5 ? '...' : ''}`,
        duration: 7000,
      });
    }
  }, [toast]);

  const handleSave = async (onSuccess, selectedVendedorName = null, selectedVendedorId = null, metodoImpresion = null) => {
    if (items.length === 0) {
      toast({ title: 'Factura vacía', description: 'No se puede guardar una factura sin artículos.', variant: 'destructive' });
      return;
    }
    if (moneda === 'USD' && !(Number(tasaCambio) > 0)) {
      toast({ title: 'Falta la tasa', description: 'La factura es en US$: escribe la tasa del día (RD$ por cada US$).', variant: 'destructive' });
      return;
    }
    if (paymentType === 'credito' && !cliente.autorizar_credito) {
      toast({ title: 'Error de crédito', description: 'Este cliente no tiene crédito autorizado.', variant: 'destructive' });
      return;
    }
    // Bloqueo total: ninguna linea puede facturarse por debajo del costo minimo.
    for (const it of items) {
      const bc = checkBajoCosto(it);
      if (bc) {
        toast({
          title: 'Venta bloqueada: precio bajo costo',
          description: `${describeBajoCosto(it, bc)} Ajuste el precio para poder facturar.`,
          variant: 'destructive',
          duration: 8000,
        });
        return;
      }
    }
    // (20/11/2026) Con retención ya se puede de CONTADO (antes obligaba a
    // crédito, regla 13/11): el cliente paga el neto. Validar que lo recibido
    // no sea menor a lo que se cobra (el total, o el neto si retiene).
    if (paymentType === 'contado') {
      const totalPagos = pagos.reduce((sum, p) => sum + Number(p.monto), 0);
      const recibido = totalPagos + (parseFloat(montoRecibido) || 0);
      // (15/10/2026) En centavos: 17118.26 recibido contra un total de 17118.2600000001
      // (decimales de la computadora) daba "cambio -0.00" y no dejaba grabar.
      if (Math.round(recibido * 100) < Math.round(aCobrar * 100)) {
        const conRet = Math.round(aCobrar * 100) < Math.round(totals.totalFactura * 100);
        toast({ title: 'Monto insuficiente', description: `El monto recibido (RD$ ${recibido.toFixed(2)}) no puede ser menor a ${conRet ? `lo que paga el cliente (RD$ ${aCobrar.toFixed(2)}, el neto: él retiene el resto)` : `el total de la factura (RD$ ${totals.totalFactura.toFixed(2)})`}.`, variant: 'destructive' });
        return;
      }
    }

    // (13/11/2026) En el e-CF la propina va como impuesto adicional código 001
    // (propina legal, 10 %): solo crédito fiscal (E31), en pesos y exactamente
    // el 10 %. Misma regla que facturaToEcfInput (emitir-fiscal): si no se
    // cumple, aquí se avisa en vez de grabar una factura que no se puede emitir.
    const ncfEditado = String(editingFacturaNcf || '').trim();
    const ecfYaEmitido = !!editingFacturaId && /^E\d{12}$/.test(ncfEditado);
    // Ya en la DGII: su XML no cambia, así que la propina tampoco.
    if (ecfYaEmitido && Math.round(totals.propina * 100) !== Math.round(propinaOriginalRef.current * 100)) {
      toast({ variant: 'destructive', title: 'Factura electrónica ya enviada', description: 'La propina de un e-CF ya emitido no se puede cambiar. Para corregirla, anule o emita una nota.' });
      return;
    }
    // Sin e-NCF todavía (pendiente de la DGII) pero en producción: también es e-CF.
    const esEcf = ecfYaEmitido || (fiscalActivo && fiscalModo === 'produccion' && !esFree);
    if (totals.propina > 0 && esEcf) {
      // E31 = el comprobante que se ve en pantalla (el número manda si ya lo tiene).
      const tipoEcf = ecfYaEmitido ? ncfEditado.slice(1, 3) : String(ncfPreview?.tipo_ncf || '');
      const esE31 = tipoEcf === '31' || (!tipoEcf && docFiscalValido(cliente?.rnc));
      const legal = propinaLegal(items);
      if (!esE31 || moneda === 'USD') {
        toast({ variant: 'destructive', title: 'Propina en factura electrónica', description: 'Solo va en factura de crédito fiscal (cliente con RNC) y en pesos. Quítela o cóbrela aparte.' });
        return;
      }
      if (Math.abs(legal - totals.propina) > 0.01) {
        toast({ variant: 'destructive', title: 'Propina en factura electrónica', description: `En el e-CF la propina es la legal: 10% = RD$ ${legal.toFixed(2)}. Toque el botón 10% o quítela.` });
        return;
      }
    }

    setIsSaving(true);
    // >>> EL CRONOMETRO <<<
    // "Sigue tardando mucho" no se arregla adivinando: del lado del servidor
    // ya está medido y no es él. Cada venta anota sola cuánto tardó cada
    // tramo y se guarda en venta_tiempos DESPUES de que salió el papel —
    // medir no puede costarle tiempo a lo que se mide.
    const reloj = { inicio: performance.now(), ultimo: performance.now(), etapas: {} };
    const marca = (etapa) => {
      const ahora = performance.now();
      reloj.etapas[etapa] = Math.round(ahora - reloj.ultimo);
      reloj.ultimo = ahora;
    };
    try {
      // >>> DOS VIAJES AL SERVIDOR QUE NO HACIAN FALTA <<<
      // Esto llamaba a auth.getUser() y consultaba `perfiles` EN CADA VENTA.
      // El usuario ya lo tiene el contexto —es el mismo objeto, vivo— y el
      // perfil no cambia mientras dure la sesión: se pregunta una vez y se
      // guarda. En el mostrador, cada viaje de ida y vuelta es un cliente
      // esperando de pie.
      let authUser = user;
      if (!authUser) {
        const { data: { user: recargado } } = await supabase.auth.getUser();
        authUser = recargado;
      }
      if (!authUser) throw new Error('Sesión expirada. Por favor, inicie sesión nuevamente.');
      let finalVendedorName = selectedVendedorName || 'N/A';

      // Verificar si el perfil existe para el FK de facturas.usuario_id
      if (!perfilRef.current || perfilRef.current.id !== authUser.id) {
        const { data: perfilBuscado } = await supabase
          .from('perfiles').select('id, nombre_completo').eq('id', authUser.id).maybeSingle();
        perfilRef.current = perfilBuscado || { id: authUser.id, nombre_completo: null, _noExiste: true };
      }
      const profile = perfilRef.current?._noExiste ? null : perfilRef.current;
      const safeUsuarioId = profile ? authUser.id : null;
      if (!selectedVendedorName && profile) {
        finalVendedorName = profile.nombre_completo;
      }

      const safeCliente = cliente || CLIENTE_GENERICO;
      const genericIds = IDS_GENERICOS;
      const isGeneric = !safeCliente.id || genericIds.includes(safeCliente.id) || (safeCliente.nombre?.toUpperCase().includes('GENERICO'));

      // Construir la fecha con la hora actual local (America/Santo_Domingo = UTC-4)
      const now = new Date();
      const selectedDate = new Date(date);
      selectedDate.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
      // Formatear con offset de zona horaria local para evitar conversión UTC
      const pad = (n, len = 2) => String(n).padStart(len, '0');
      const tzOffset = -selectedDate.getTimezoneOffset();
      const sign = tzOffset >= 0 ? '+' : '-';
      const absOffset = Math.abs(tzOffset);
      const tzHours = pad(Math.floor(absOffset / 60));
      const tzMinutes = pad(absOffset % 60);
      const localISO = `${selectedDate.getFullYear()}-${pad(selectedDate.getMonth() + 1)}-${pad(selectedDate.getDate())}T${pad(selectedDate.getHours())}:${pad(selectedDate.getMinutes())}:${pad(selectedDate.getSeconds())}.${pad(selectedDate.getMilliseconds(), 3)}${sign}${tzHours}:${tzMinutes}`;

      const totalPagosRegistrados = pagos.reduce((sum, p) => sum + Number(p.monto), 0) + (parseFloat(montoRecibido) || 0);

      // REGLA: si el "inicial" cubre el total, no es credito — es CONTADO.
      // Se guardaba como CREDITO/ABONO con pendiente 0, asi que el cobro
      // salia como recibo y la venta no aparecia en ninguna linea de contado.
      // Paso con FT-20: la moto se pago completa (85,000) y quedo clasificada
      // como inicial de una venta financiada. El margen de RD$1 absorbe los
      // redondeos; una diferencia mayor SI es un credito y se respeta.
      const cubreElTotal = paymentType === 'credito'
        && totalPagosRegistrados > 0
        && (Number(totals.totalFactura) - totalPagosRegistrados) <= 1;
      const formaEfectiva = cubreElTotal ? 'contado' : paymentType;
      if (cubreElTotal) {
        toast({
          title: 'Se registró como CONTADO',
          description: `El inicial cubre el total (${totalPagosRegistrados.toLocaleString('es-DO', { minimumFractionDigits: 2 })}), así que no queda nada a crédito.`,
        });
      }

      const abonoCredito = formaEfectiva === 'credito' ? totalPagosRegistrados : 0;

      const facturaData = {
        tenant_id: tenantId,
        fecha: localISO,
        // Solo se manda si es en dólares: en pesos queda el DOP por defecto.
        ...(moneda === 'USD' ? { moneda: 'USD', tasa_cambio: Number(tasaCambio) } : {}),
        cliente_id: safeCliente.id,
        manual_cliente_nombre: isGeneric ? manualClienteNombre : null,
        vendedor: finalVendedorName,
        vendedor_id: selectedVendedorId, // NEW FIELD
        almacen: 'A01',
        subtotal: totals.subTotal,
        descuento: totals.totalDescuento,
        itbis: totals.totalItbis,
        total: totals.totalFactura,
        forma_pago: formaEfectiva.toUpperCase(),
        tipo_pago: formaEfectiva === 'contado'
          ? (pagos.length > 0 ? pagos.map(p => p.tipo).join('/') : tipoPago)
          : (abonoCredito > 0 ? 'CREDITO/ABONO' : 'CREDITO'),
        dias_credito: formaEfectiva === 'credito' ? diasCredito : 0,
        monto_recibido: formaEfectiva === 'credito'
          ? abonoCredito
          : (pagos.length > 0 ? totalPagosRegistrados : (parseFloat(montoRecibido) || 0)),
        cambio: formaEfectiva === 'credito'
          ? 0
          : Math.max(0, cambio),
        // NOTE: Do NOT subtract abonoCredito here — the RPC
        // crear_recibo_ingreso_y_actualizar_facturas will handle the
        // deduction. Subtracting here AND in the RPC caused the
        // double-deduction bug (negative monto_pendiente).
        monto_pendiente: formaEfectiva === 'credito'
          ? totals.totalFactura
          : 0,
        estado: formaEfectiva === 'credito' ? 'PENDIENTE' : 'PAGADA',
        usuario_id: safeUsuarioId,
        notas: notas.trim() || null,
        // Solo las empresas del piloto mandan la columna. Para el resto el
        // payload sigue siendo exactamente el de antes.
        ...(pideCanalOrigen ? { canal_origen: canalOrigen || null } : {}),
        // Con codigo de promocion el canal va siempre, piloto o no: es la
        // razon de ser del codigo.
        ...(promoAplicada ? { promo_codigo_id: promoAplicada.id, canal_origen: promoAplicada.canal } : {}),
        // Solo cuando hay propina (o se está editando una que la tenía): el
        // payload de las demás ventas no cambia.
        ...(totals.propina > 0 || editingFacturaId ? { propina: totals.propina } : {}),
      };

      // === Asignar NCF automático según tipo_ncf del cliente (01, 02, 31, 32...) ===
      // Si no hay secuencia activa para ese tipo, se permite emitir la factura
      // sin NCF + warning (útil para tenants nuevos sin autorización DGII aún).
      let ncfData = null;
      const tipoNcfCliente = safeCliente.tipo_ncf || '02';
      // (10/10/2026) Con facturación electrónica en producción el comprobante
      // es el e-NCF que pone emitir-fiscal al guardar: no se busca NCF de
      // papel (D Mario no tiene, y salía el aviso rojo "Sin NCF disponible").
      const conEcfEnProduccion = fiscalActivo && fiscalModo === 'produccion';
      if (!editingFacturaId && tipoNcfCliente && !conEcfEnProduccion && !esFree && !sinNcfReciente(tenantId, tipoNcfCliente)) {
        const { data: ncfResult, error: ncfError } = await supabase.rpc('get_next_ncf', { p_tipo_ncf: tipoNcfCliente });
        marca('ncf');
        if (ncfError) throw ncfError;
        if (ncfResult && ncfResult.success) {
          facturaData.ncf = ncfResult.ncf;
          // Persistir el nombre del emisor en la factura para que la reimpresion lo muestre.
          facturaData.nombre_emisor_ncf = ncfResult.nombre_emisor || null;
          ncfData = ncfResult;
        } else if (ncfResult && !ncfResult.success) {
          if (!tipoExigeRnc(tipoNcfCliente)) {
            // ¿Nunca tuvo secuencia de este tipo? Una sola consulta, y solo
            // cuando falló: el camino normal no paga nada.
            try {
              const { count, error: cErr } = await supabase.from('secuencias_ncf')
                .select('id', { count: 'exact', head: true }).eq('tipo_ncf', tipoNcfCliente);
              if (!cErr && count === 0) marcarSinNcf(tenantId, tipoNcfCliente);
            } catch (_) { /* sin marca: se pregunta de nuevo la próxima vez */ }
          }
          toast({
            title: 'Sin NCF disponible',
            description: `${ncfResult.error}. La factura se emite sin NCF.`,
            variant: 'destructive',
          });
        }
      }

      let activeFactura;

      if (editingFacturaId && facturaData.forma_pago === 'CREDITO') {
        const { data: ret } = await supabase.from('facturas').select('itbis_retenido, isr_retenido').eq('id', editingFacturaId).maybeSingle();
        const yaRetenido = (Number(ret?.itbis_retenido) || 0) + (Number(ret?.isr_retenido) || 0);
        if (yaRetenido > 0) facturaData.monto_pendiente = Math.max(0, facturaData.monto_pendiente - yaRetenido);
      }
      if (editingFacturaId) {
        // Mode Update
        const { data, error: updateError } = await supabase
          .from('facturas')
          .update(facturaData)
          .eq('id', editingFacturaId)
          .select()
          .single();
        if (updateError) throw updateError;
        activeFactura = data;

        // Revert Stock
        const { data: oldDetails } = await supabase.from('facturas_detalle').select('*').eq('factura_id', editingFacturaId);
        if (oldDetails) {
          const revertMovs = oldDetails.map(d => ({
            producto_id: d.producto_id,
            tipo: 'ENTRADA',
            cantidad: d.cantidad,
            referencia_doc: `FT-EDIT-REV-${activeFactura.numero}`,
            usuario_id: authUser.id,
            fecha: new Date(),
          }));
          await supabase.from('inventario_movimientos').insert(revertMovs);
        }
        // Cleanup old details
        await supabase.from('facturas_detalle').delete().eq('factura_id', editingFacturaId);
      } else {
        // Mode Insert
        const { data, error: insertError } = await supabase
          .from('facturas')
          .insert(facturaData)
          .select()
          .single();
        if (insertError) throw insertError;
        activeFactura = data;
        marca('factura');
      }

      const detallesData = items.map(item => {
        const cantidad = item.cantidad || 0;
        const precioConItbis = item.precio || 0;
        const itbisPct = normalizeItbisPct(item.itbis_pct);
        const importeBruto = cantidad * precioConItbis;
        const montoDescuento = importeBruto * ((item.descuento || 0) / 100);
        const importeNeto = importeBruto - montoDescuento;
        const baseImponible = importeNeto / (1 + itbisPct);
        const montoItbis = importeNeto - baseImponible;

        return {
          tenant_id: tenantId,
          factura_id: activeFactura.id,
          producto_id: item.producto_id,
          codigo: item.codigo,
          descripcion: conChasis(item.codigo, item.descripcion),
          cantidad: cantidad,
          precio: baseImponible / cantidad,
          descuento: montoDescuento,
          itbis: montoItbis,
          importe: importeNeto,
          costo_unitario: Number(item.costo_unitario || 0),
          // (21/11/2026) Servicio a precio distinto del de catálogo: queda
          // registrado (la base pone quién, si no viene de antes).
          ...(() => {
            const lista = item.precio_lista;
            if (item.naturaleza !== 'servicio' || lista == null
                || Math.round(Number(lista) * 100) === Math.round(precioConItbis * 100)) return {};
            const mismoPrecio = item.precio_cargado != null
              && Math.round(Number(item.precio_cargado) * 100) === Math.round(precioConItbis * 100);
            return {
              precio_catalogo: Number(lista),
              ...(mismoPrecio && item.precio_puesto_por ? { precio_puesto_por: item.precio_puesto_por } : {}),
            };
          })(),
        };
      });


      const inventarioMovimientos = items.map(item => ({
        tenant_id: tenantId,
        producto_id: item.producto_id,
        tipo: 'SALIDA',
        cantidad: -item.cantidad,
        costo_unitario: Number(item.costo_unitario || 0),
        referencia_doc: `FT-${activeFactura.numero}`,
        usuario_id: authUser.id,
        fecha: new Date(),
      }));
      // Los dos a la vez: ninguno depende del otro, los dos solo necesitan el
      // id de la factura. Eran dos viajes al servidor en fila; ahora es uno.
      const [{ error: detallesError }, { error: movimientosError }] = await Promise.all([
        supabase.from('facturas_detalle').insert(detallesData),
        supabase.from('inventario_movimientos').insert(inventarioMovimientos),
      ]);
      marca('lineas');
      if (detallesError) throw detallesError;
      if (movimientosError) {
        // La factura ya existe: no se tumba la venta, pero esto NO se calla.
        // Una salida de inventario que no se escribe deja la existencia
        // inflada y nadie se entera hasta el conteo físico.
        console.error('[Ventas] inventario sin descontar:', movimientosError.message);
        toast({
          variant: 'destructive',
          duration: 15000,
          title: 'Factura grabada, inventario SIN descontar',
          description: `FT-${activeFactura.numero}: ${movimientosError.message}. Avise para corregir la existencia.`,
        });
      }

      // ═══════════════════════════════════════════════════════════════════
      //  EL PAPEL, YA
      // ═══════════════════════════════════════════════════════════════════
      //  Hasta aquí la factura YA EXISTE, con sus líneas y su salida de
      //  inventario. Todo lo que venía después —reposición automática,
      //  pedidos, cotizaciones, CRM, recibos, financiamiento, notificaciones—
      //  no cambia ni una letra de lo que se imprime, y sin embargo el cliente
      //  del mostrador esperaba de pie a que terminara: eran entre 12 y 20
      //  viajes al servidor EN FILA antes de que saliera el papel, y la
      //  reposición automática sola hace una consulta POR CADA PRODUCTO
      //  vendido.
      //
      //  Así que se imprime aquí, y lo demás sigue corriendo detrás.
      //
      //  Y se imprime con lo que YA SE TIENE en memoria, sin volver a pedir la
      //  factura a la base con sus cuatro tablas pegadas: los datos que salen
      //  en el ticket son exactamente los que se acaban de grabar.
      const pendienteImpreso = abonoCredito > 0
        ? Math.max(0, totals.totalFactura - abonoCredito)
        : activeFactura.monto_pendiente;

      const facturaParaImprimir = {
        ...activeFactura,
        monto_pendiente: pendienteImpreso,
        // El ticket lee el itbis de cada línea en `productos.itbis_pct`, que es
        // como venía del join. Se arma igual desde lo que hay en el carrito.
        facturas_detalle: detallesData.map((d, i) => ({
          ...d,
          productos: { itbis_pct: normalizeItbisPct(items[i]?.itbis_pct) },
        })),
        clientes: safeCliente,
        perfiles: { nombre_completo: finalVendedorName, email: authUser.email || null },
        ...(ncfData?.nombre_emisor ? { nombre_emisor_ncf: ncfData.nombre_emisor } : {}),
      };

      // (20/11/2026) La retención la calcula el servidor al grabar las líneas
      // (recalcular_retenciones_factura): la fila del insert la trae en 0. Solo
      // si el cliente retiene, se lee antes de imprimir para que el ticket
      // diga "ITBIS/ISR retenido" y "Total a pagar". Si falla, sale sin ese bloque.
      if (Number(retencionEstimada) > 0 && activeFactura?.id) {
        try {
          const { data: ret, error: retErr } = await supabase.from('facturas')
            .select('itbis_retenido, isr_retenido').eq('id', activeFactura.id).maybeSingle();
          if (!retErr && ret) {
            facturaParaImprimir.itbis_retenido = ret.itbis_retenido;
            facturaParaImprimir.isr_retenido = ret.isr_retenido;
            // De contado se cobró contra la ESTIMACIÓN. Si la retención real
            // es menor, el cliente pagó de menos: la caja lo pedirá completo.
            const real = (Number(ret.itbis_retenido) || 0) + (Number(ret.isr_retenido) || 0);
            const falta = Math.round((Number(retencionEstimada) - real) * 100) / 100;
            if (paymentType === 'contado' && falta > 0.009) {
              toast({ variant: 'destructive', duration: 15000, title: 'El cliente debe pagar más',
                description: `La retención real es RD$ ${real.toFixed(2)} (se estimó RD$ ${Number(retencionEstimada).toFixed(2)}). Cóbrele RD$ ${falta.toFixed(2)} más: la caja lo cuenta.` });
            }
          }
        } catch { /* se imprime sin el bloque de retención */ }
      }

      // La única cosa que sí hay que esperar antes de imprimir: la factura de
      // dealer lleva impresos el vehículo y sus pagarés, y eso vive en la
      // solicitud. Es la venta de un motor, no la del mostrador.
      if (solicitudCompraId) {
        try {
          const { data: solData } = await supabase
            .from('solicitudes_compras').select('*').eq('id', solicitudCompraId).maybeSingle();
          if (solData) {
            let _placa = 'TRÁMITE', _matricula = 'TRÁMITE';
            if (solData.producto_id) {
              const { data: prod } = await supabase
                .from('productos').select('placa, matricula').eq('id', solData.producto_id).maybeSingle();
              if (prod?.placa) _placa = prod.placa;
              if (prod?.matricula) _matricula = prod.matricula;
            }
            facturaParaImprimir.solicitud = { ...solData, _placa, _matricula };
          }
        } catch (e) {
          console.warn('[Ventas] no se pudo adjuntar la solicitud al ticket:', e.message);
        }
      }

      // Si la impresora falla, la venta NO se deshace ni se queda a medias: la
      // factura ya está grabada y lo de abajo tiene que correr igual. Antes un
      // error aquí se tragaba todo lo que venía después.
      if (onSuccess) {
        try {
          await onSuccess(facturaParaImprimir, marca);
        } catch (errImpresion) {
          console.error('[Ventas] no se pudo imprimir:', errImpresion);
          toast({
            variant: 'destructive',
            duration: 12000,
            title: 'La factura se grabó, pero no se imprimió',
            description: `FT-${activeFactura.numero}: ${errImpresion?.message || errImpresion}. Se puede reimprimir desde la lista de facturas.`,
          });
        }
      }

      marca('impresion');
      const totalMs = Math.round(performance.now() - reloj.inicio);

      // El mostrador queda libre: el cajero ya puede empezar la próxima venta
      // mientras lo de abajo termina solo.
      emitInventarioActualizado(items.map(i => i.producto_id).filter(Boolean));
      resetVenta();
      setIsSaving(false);

      // ═══════════════════════════════════════════════════════════════════
      //  LO QUE NO SALE EN EL PAPEL, DETRÁS
      // ═══════════════════════════════════════════════════════════════════
      //  Ojo: esto NO es "menos importante". El financiamiento, el recibo del
      //  abono y la reposición tienen que pasar igual, y si algo falla se
      //  avisa igual — por eso los toast y la notificación persistente siguen
      //  donde estaban. Lo único que cambia es que el cliente ya se fue con su
      //  factura en la mano.
      const enSegundoPlano = async () => {
        // La medición primero, que es un insert suelto y no depende de nada.
        supabase.from('venta_tiempos').insert({
          tenant_id: tenantId,
          factura_numero: activeFactura?.numero ? String(activeFactura.numero) : null,
          lineas: items.length,
          total_ms: totalMs,
          etapas: reloj.etapas,
          metodo_impresion: metodoImpresion || null,
          usuario_id: authUser.id,
        }).then(() => {}, () => {});

      // Venta de CONTADO cobrada por método NO efectivo (transferencia/tarjeta/
      // cheque): el dinero entra a una cuenta bancaria, no a la gaveta.
      // Se usa el RPC COMPARTIDO para que la cuenta pueda ser la de la
      // financiera vinculada (ej. Caminero cobra a la 004 de MotoPréstamos).
      if (paymentType === 'contado' && tipoPago && tipoPago !== 'EFECTIVO' && cuentaBancoId && activeFactura?.id) {
        supabase.rpc('registrar_movimiento_bancario_compartido', {
          // Lo que de verdad entró: con retención, el neto (20/11/2026).
          p_cuenta_id: cuentaBancoId, p_tipo: 'ENTRADA', p_monto: aCobrar,
          p_concepto: `Venta ${activeFactura.numero || ''} (${tipoPago})`.trim(),
          p_referencia: activeFactura.numero ? String(activeFactura.numero) : null,
          p_origen_tipo: 'venta', p_origen_id: activeFactura.id, p_fecha: null,
        }).then(() => {}, () => {});
      }

      if (!editingFacturaId) {
        try {
          await enviarReposicionAutomatica(items);
        } catch (repoError) {
          console.warn('[Ventas] Error en reposicion automatica:', repoError.message);
        }
      }

      // (01/12/2026) La venta YA está grabada: si el documento no se pudo marcar (error o
      // cero filas), se avisa para que no se facture dos veces. Nunca tumba la venta.
      const avisarSinMarcar = (que, err) => {
        console.warn('[Ventas] No se pudo marcar', que, err?.message || 'cero filas');
        toast({
          variant: 'destructive',
          title: 'La venta se grabó, pero falta marcar el documento',
          description: `No se pudo marcar ${que} como facturado. No lo factures otra vez.`,
          duration: 12000,
        });
        // Y a la campanita: otro aviso de esta misma venta puede tapar el de pantalla.
        (async () => {
          const { data: { user: u } } = await supabase.auth.getUser();
          if (!u) return;
          const { error: errAviso } = await supabase.from('notificaciones').insert({
            user_id: u.id, tipo: 'documento_sin_marcar', tenant_id: tenantId || null,
            titulo: `⚠️ Factura #${activeFactura?.numero ?? ''}: falta marcar ${que}`,
            mensaje: `La venta se grabó, pero no se pudo marcar ${que} como facturado. No lo factures otra vez.`,
          });
          if (errAviso) console.warn('[Ventas] aviso sin marcar', errAviso.message);
        })().catch(() => {});
      };

      // Marcar pedido como Facturado si la venta vino de un pedido
      // (independiente de si quien factura es el mismo vendedor que lo creo).
      if (pedidoId && !editingFacturaId) {
        try {
          const { data: pedidoMarcado, error: pedidoUpdErr } = await supabase
            .from('pedidos')
            .update({ estado: 'Facturado' })
            .eq('id', pedidoId)
            .select('id');
          if (pedidoUpdErr || !pedidoMarcado?.length) avisarSinMarcar('el pedido', pedidoUpdErr);
        } catch (e) {
          avisarSinMarcar('el pedido', e);
        }
      }

      if (cotizacionMagnaId && !editingFacturaId) {
        try {
          const { data: magnaMarcada, error: magnaErr } = await supabase
            .from('cotizaciones_magna')
            .update({ estado: 'Facturada', updated_at: new Date().toISOString() })
            .eq('id', cotizacionMagnaId)
            .select('id');
          if (magnaErr || !magnaMarcada?.length) avisarSinMarcar('la cotización Magna', magnaErr);
        } catch (e) {
          avisarSinMarcar('la cotización Magna', e);
        }
      }

      if (cotizacionId && !editingFacturaId) {
        try {
          const { data: cotMarcada, error: cotErr } = await supabase
            .from('cotizaciones')
            .update({ estado: 'Facturada' })
            .eq('id', cotizacionId)
            .select('id');
          if (cotErr || !cotMarcada?.length) avisarSinMarcar('la cotización', cotErr);
        } catch (e) {
          avisarSinMarcar('la cotización', e);
        }

        try {
          const { error: cotizacionComercialError } = await supabase
            .from('cotizaciones')
            .update({ estado_comercial: 'convertida' })
            .eq('id', cotizacionId);
          if (cotizacionComercialError) throw cotizacionComercialError;

          const { error: crmConversationError } = await supabase
            .from('crm_whatsapp_conversations')
            .update({ status: 'venta_cerrada' })
            .eq('cotizacion_id', cotizacionId);
          if (crmConversationError) throw crmConversationError;
        } catch (crmUpdateError) {
          console.warn('[Ventas] No se pudo sincronizar estado comercial CRM:', crmUpdateError.message);
        }
      }

      // AUTO-CREATE Recibo de Ingreso for partial credit payment (abono)
      // Uses the same RPC as the Recibo de Ingreso module to keep data consistent
      if (formaEfectiva === 'credito' && abonoCredito > 0 && !editingFacturaId) {
        try {
          // IMPORTANTE: pasar arrays/objetos DIRECTOS (no JSON.stringify). El RPC
          // recibe jsonb y hace jsonb_array_elements(p_abonos_data). Si se envia
          // como texto, el RPC falla y la factura queda con el pendiente sin
          // reducir y SIN recibo de ingreso (bug historico FT-1691/1723/1850).
          const reciboRpcData = {
            tenant_id: tenantId,
            cliente_id: safeCliente.id,
            fecha: localISO.split('T')[0],
            monto_pagado: abonoCredito,
            concepto: `Abono parcial al momento de la venta - FT-${activeFactura.numero}`,
            formas_pago: pagos.length > 0
              ? pagos.map(p => ({ forma: p.tipo, monto: p.monto, referencia: p.ref || '' }))
              : [{ forma: tipoPago, monto: abonoCredito, referencia: '' }],
          };

          const abonosRpcData = [{
            factura_id: activeFactura.id,
            monto_abono: abonoCredito,
          }];

          const { data: reciboNumero, error: reciboError } = await supabase.rpc(
            'crear_recibo_ingreso_y_actualizar_facturas',
            {
              p_recibo_data: reciboRpcData,
              p_abonos_data: abonosRpcData,
            }
          );

          if (reciboError) {
            // Fallback: aunque falle el recibo, dejar el pendiente consistente y avisar.
            console.error('Error al crear recibo de ingreso del abono:', reciboError.message);
            await supabase.from('facturas')
              .update({ monto_pendiente: Math.max(0, totals.totalFactura - abonoCredito) })
              .eq('id', activeFactura.id);
            toast({
              variant: 'destructive',
              title: 'Abono aplicado, recibo no generado',
              description: `Se descont\u00f3 el abono del pendiente, pero no se cre\u00f3 el recibo de ingreso (${reciboError.message}). Reg\u00edstrelo manualmente en Recibos de Ingreso.`,
            });
          } else {
            toast({ title: '\ud83d\udcc4 Recibo Generado', description: `Recibo de Ingreso ${reciboNumero} creado autom\u00e1ticamente por el abono de RD$ ${abonoCredito.toFixed(2)}` });
          }
        } catch (reciboErr) {
          console.error('Error en creacion de recibo:', reciboErr.message);
          await supabase.from('facturas')
            .update({ monto_pendiente: Math.max(0, totals.totalFactura - abonoCredito) })
            .eq('id', activeFactura.id);
          toast({ variant: 'destructive', title: 'Abono aplicado, recibo no generado', description: 'Se descont\u00f3 el abono del pendiente, pero no se cre\u00f3 el recibo. Reg\u00edstrelo manualmente.' });
        }

        // El INICIAL cobrado por transferencia/cheque/tarjeta entra a la
        // cuenta elegida (puede ser la 004 compartida de la financiera), no a
        // la gaveta. Antes el inicial de cr\u00e9dito siempre contaba como efectivo.
        if (tipoPago && tipoPago !== 'EFECTIVO' && cuentaBancoId && abonoCredito > 0) {
          supabase.rpc('registrar_movimiento_bancario_compartido', {
            p_cuenta_id: cuentaBancoId, p_tipo: 'ENTRADA', p_monto: abonoCredito,
            p_concepto: `Inicial venta ${activeFactura.numero || ''} (${tipoPago})`.trim(),
            p_referencia: activeFactura.numero ? String(activeFactura.numero) : null,
            p_origen_tipo: 'venta', p_origen_id: activeFactura.id, p_fecha: null,
          }).then(() => {}, () => {});
        }
      }

      // FINANCIAMIENTO TERCEROS: si la empresa financia con terceros y esta
      // venta vino de una solicitud financiada, crear el prestamo + cuentas en
      // la financiera y reasignar la CxC. Se hace al grabar (una sola vez).
      // Se llama SIEMPRE (nueva o editada). Antes estaba detras de
      // !editingFacturaId y por eso editar no creaba, ni corregia, ni
      // cancelaba el prestamo: la factura y la financiera se separaban.
      if (
        solicitudCompraId &&
        empresa?.financiamiento_tipo === 'terceros' &&
        empresa?.financiera_tenant_id
      ) {
        try {
          const { data: ftRes, error: ftErr } = await supabase.rpc('sincronizar_financiamiento_terceros', {
            p_factura_id: activeFactura.id,
            p_solicitud_id: solicitudCompraId,
            p_financiera_tenant_id: empresa.financiera_tenant_id,
            p_es_credito: formaEfectiva === 'credito',
          });
          if (ftErr) {
            toast({ variant: 'destructive', title: 'Financiamiento no registrado', description: `La factura se grabó, pero no se pudo sincronizar el préstamo: ${ftErr.message}` });
            await notificarFinanciamientoFallido(activeFactura, ftErr.message);
          } else if (ftRes && ftRes.ok === false) {
            // El prestamo ya tiene pagos: no se toca solo, hay que avisar.
            toast({ variant: 'destructive', duration: 15000, title: '⚠ El préstamo NO se modificó', description: ftRes.motivo });
            await notificarFinanciamientoFallido(activeFactura, ftRes.motivo);
          } else if (ftRes?.accion === 'creado') {
            toast({ title: '🏦 Financiamiento creado', description: `Préstamo ${ftRes.detalle?.prestamo_numero || ''} en la financiera y cuentas registradas.` });
          } else if (ftRes?.accion === 'actualizado') {
            toast({ duration: 12000, title: '🔄 Préstamo actualizado', description: `Se rehizo con los datos nuevos: ${ftRes.detalle?.prestamo_numero || ''} — capital RD$${Number(ftRes.detalle?.capital || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}. El anterior (${ftRes.prestamo_anterior}) y sus ${ftRes.cxp_borradas} cuentas por pagar se eliminaron.` });
          } else if (ftRes?.accion === 'cancelado') {
            toast({ duration: 12000, title: '🚫 Préstamo cancelado', description: `La factura pasó a CONTADO: se eliminó el préstamo ${ftRes.prestamo_numero} y sus ${ftRes.cxp_borradas} cuentas por pagar en la financiera.` });
          }
        } catch (ftCatch) {
          console.error('Error en financiamiento terceros:', ftCatch.message);
          toast({ variant: 'destructive', title: 'Financiamiento no registrado', description: ftCatch.message });
          await notificarFinanciamientoFallido(activeFactura, ftCatch.message);
        }
      }

      // FINANCIAMIENTO PROPIO: la empresa vende Y financia (ej. Moto Prestamos
      // Odalys / Inversiones Los Naranjos). Al facturar la solicitud financiada
      // se crea el prestamo + cuotas en LA MISMA empresa y la factura queda
      // saldada (la deuda vive en el prestamo, no en la CxC).
      if (
        !editingFacturaId &&
        formaEfectiva === 'credito' &&
        solicitudCompraId &&
        (empresa?.financiamiento_tipo || 'propio') === 'propio' &&
        empresa?.feat_financiera
      ) {
        try {
          const { data: fpRes, error: fpErr } = await supabase.rpc('procesar_financiamiento_propio', {
            p_factura_id: activeFactura.id,
            p_solicitud_id: solicitudCompraId,
          });
          if (fpErr) {
            toast({ variant: 'destructive', title: 'Financiamiento no registrado', description: `La factura se grabó, pero no se creó el préstamo: ${fpErr.message}` });
            await notificarFinanciamientoFallido(activeFactura, fpErr.message);
          } else if (fpRes?.ok) {
            toast({ title: '🏦 Financiamiento creado', description: `Préstamo ${fpRes.prestamo_numero} creado en esta empresa por RD$ ${Number(fpRes.capital || 0).toFixed(2)}.` });
          }
        } catch (fpCatch) {
          console.error('Error en financiamiento propio:', fpCatch.message);
          toast({ variant: 'destructive', title: 'Financiamiento no registrado', description: fpCatch.message });
          await notificarFinanciamientoFallido(activeFactura, fpCatch.message);
        }
      }

      // Alerta NCF: notificar si quedan pocos comprobantes
      if (ncfData && ncfData.restantes <= ncfData.alerta_cuando_queden) {
        try {
          await supabase.from('notificaciones').insert({
            user_id: authUser.id,
            titulo: 'Comprobantes Fiscales por agotarse',
            mensaje: `Solo quedan ${ncfData.restantes} comprobantes NCF tipo 01 (Crédito Fiscal). Solicite una nueva secuencia a la DGII.`,
            tipo: 'alerta_ncf',
          });
        } catch (e) {
          console.warn('No se pudo crear notificación NCF:', e.message);
        }
      }

      };

      // Si algo de esto revienta, la venta ya está hecha y el papel ya salió:
      // se anota y se sigue. Lo que importa de verdad ya avisó por su cuenta.
      enSegundoPlano().catch((e) => console.warn('[Ventas] tarea de fondo:', e?.message || e));
    } catch (error) {
      console.error('Error saving invoice:', error);
      toast({ title: 'Error al guardar', description: error.message, variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  const loadInvoiceByNumero = useCallback(async (numero) => {
    if (!numero) return;
    try {
      const { data: factura, error: fError } = await supabase
        .from('facturas')
        .select('*, clientes(*)')
        .eq('numero', numero)
        .maybeSingle();

      if (fError) throw fError;
      if (!factura) {
        toast({ title: 'No encontrada', description: `La factura #${numero} no existe.`, variant: 'destructive' });
        return;
      }

      const { data: detalles, error: dError } = await supabase
        .from('facturas_detalle')
        .select('*, productos(*)')
        .eq('factura_id', factura.id);

      if (dError) throw dError;

      // Load data into state
      setEditingFacturaId(factura.id);
      setEditingFacturaNumero(factura.numero);
      setEditingFacturaNcf(factura.ncf || null);
      setCliente(factura.clientes || CLIENTE_GENERICO);
      setMoneda(factura.moneda === 'USD' ? 'USD' : 'DOP');
      setTasaCambio(factura.tasa_cambio ? String(factura.tasa_cambio) : '');
      setDate(new Date(factura.fecha));
      setPaymentType(factura.forma_pago.toLowerCase());
      setDiasCredito(factura.dias_credito || 0);
      setMontoRecibido(factura.monto_recibido?.toString() || '');
      setRecargo(factura.recargo || 0);
      setPropina(Number(factura.propina) || 0);
      propinaOriginalRef.current = Number(factura.propina) || 0;
      setManualClienteNombre(factura.manual_cliente_nombre || '');
      setNotas(factura.notas || '');

      const idsLinea = idsDeLinea(detalles);
      const mappedItems = detalles.map((d, idx) => {
        // (11/12/2026) Línea grabada con ITBIS 0 (exenta a mano en la factura de
        // servicios, o producto que era exento): vuelve exenta, no con la tasa
        // de hoy del producto.
        const itbis_pct = (d.itbis !== null && d.itbis !== undefined && d.itbis !== '' && Number(d.itbis) === 0 && Number(d.importe) > 0)
          ? 0 : normalizeItbisPct(d.productos?.itbis_pct);
        const idLinea = idsLinea[idx];
        const totalLine = d.importe || 0;
        const baseLine = totalLine / (1 + itbis_pct);
        const itbisLine = totalLine - baseLine;

        // (11/12/2026) Al grabar, d.precio es la base YA REBAJADA (importe neto
        // / (1+itbis) / cantidad) y d.descuento el monto rebajado con ITBIS
        // (las 1,233 líneas con descuento de la base son así). Antes se tomaba
        // d.precio como precio lleno y se volvía a aplicar el descuento:
        // 1,000 al 10% (importe 900) se cargaba 900 al 11.1% y al grabar
        // quedaba en 800. El precio lleno con ITBIS = (importe + descuento) / cantidad.
        const cant = Number(d.cantidad) || 0;
        const descMonto = Number(d.descuento) || 0;
        const brutoTotal = Number(totalLine) + descMonto;
        const unitPriceWithItbis = cant !== 0 ? brutoTotal / cant : (Number(d.precio) || 0) * (1 + itbis_pct);
        const descPct = brutoTotal !== 0 ? (descMonto / brutoTotal) * 100 : 0;

        return {
          id: idLinea, // id del producto (o de línea si el producto se repite)
          producto_id: d.producto_id,
          codigo: d.codigo,
          descripcion: d.descripcion,
          cantidad: d.cantidad,
          precio: unitPriceWithItbis,
          descuento: descPct,
          itbis_pct: itbis_pct,
          itbis: itbisLine,
          importe: totalLine,
          costo_unitario: Number(d.costo_unitario || d.productos?.costo || 0),
          // Un descuento de promoción sube el tope al venderse y no se guarda:
          // al editar, el tope no puede quedar por debajo del que ya tiene.
          max_descuento: Math.max(Number(d.productos?.max_descuento) || 0, descPct),
          naturaleza: d.naturaleza || d.productos?.naturaleza || 'bien',
          servicio_tipo: d.servicio_tipo || d.productos?.servicio_tipo || null,
          precio_lista: d.precio_catalogo != null ? Number(d.precio_catalogo) : unitPriceWithItbis,
          precio_cargado: unitPriceWithItbis,
          precio_puesto_por: d.precio_puesto_por || null,
        };
      });

      setItems(mappedItems);
      toast({ title: 'Factura cargada', description: `Listo para editar factura #${numero}.` });
    } catch (error) {
      console.error('Error loading invoice:', error);
      toast({ title: 'Error', description: 'No se pudo cargar la factura.', variant: 'destructive' });
    }
  }, [toast]);

  const handleSelectCotizacion = useCallback(async (cotizacion) => {
    try {
      resetVenta(); // Clear screen first as requested

      const genericIds = IDS_GENERICOS;
      if (!cotizacion.cliente_id || genericIds.includes(cotizacion.cliente_id)) {
        handleSelectCliente(CLIENTE_GENERICO, { repreciar: false });
      } else {
        const { data: clienteData, error: clienteError } = await supabase.from('clientes').select('*').eq('id', cotizacion.cliente_id).single();
        if (clienteError) throw clienteError;
        handleSelectCliente(clienteData, { repreciar: false });
      }

      setManualClienteNombre(cotizacion.manual_cliente_nombre || '');

      // >>> DE DONDE VINO ESTA VENTA <<<
      // Si la cotizacion nacio de una conversacion del Sales Hub, el canal ya
      // esta contestado y no hay que preguntarle nada a nadie. Si no, se
      // queda en tienda.
      //
      // Que falle no puede frenar el cargue de una cotizacion: se pierde la
      // atribucion de esa venta, no la venta.
      if (pideCanalOrigen && cotizacion?.id) {
        try {
          const { data: canal } = await supabase.rpc('canal_origen_de_cotizacion', {
            p_cotizacion_id: cotizacion.id,
          });
          if (canal) setCanalOrigen(canal);
        } catch (e) {
          console.warn('No se pudo saber de que canal vino la cotizacion:', e?.message);
        }
      }

      const { data: detallesData, error: detallesError } = await supabase.from('cotizaciones_detalle').select(`*, productos(*)`).eq('cotizacion_id', cotizacion.id);
      if (detallesError) throw detallesError;

      const idsLinea = idsDeLinea(detallesData);
      const newItems = detallesData.map((d, idx) => {
        const idLinea = idsLinea[idx];
        const itbis_pct = normalizeItbisPct(d.productos?.itbis_pct);
        const precioConItbis = parseFloat(d.precio_unitario || 0);

        const importeBruto = d.cantidad * precioConItbis;
        const descuentoMonto = importeBruto * ((d.descuento_pct || 0) / 100);
        const importeNeto = importeBruto - descuentoMonto;

        const baseImponible = importeNeto / (1 + itbis_pct);
        const itbisMonto = importeNeto - baseImponible;

        return {
          id: idLinea,
          producto_id: d.producto_id,
          codigo: d.codigo,
          descripcion: d.descripcion,
          cantidad: d.cantidad,
          precio: precioConItbis,
          descuento: d.descuento_pct || 0,
          unidad: d.unidad,
          itbis_pct: itbis_pct,
          itbis: itbisMonto,
          importe: importeNeto,
          costo_unitario: Number(d.productos?.costo || 0),
          max_descuento: d.productos?.max_descuento || d.descuento_pct || 0,
          naturaleza: naturalezaDe(d.producto_id, d.productos?.naturaleza),
          servicio_tipo: d.productos?.servicio_tipo || null,
          precio_lista: precioConItbis,
        };
      });

      setItems(newItems);
      setCotizacionId(cotizacion.id);
      toast({ title: 'Cotización cargada', description: `Se cargaron los datos de la cotización ${cotizacion.numero}.` });
    } catch (error) {
      toast({ title: 'Error', description: 'No se pudo cargar la cotización.', variant: 'destructive' });
    }
  }, [handleSelectCliente, resetVenta, toast]);

  // COTIZACION MAGNA -> FACTURA
  // Magna cotiza por ORDEN DE TRABAJO: cada linea trae numero de orden,
  // chasis, valor de repuestos y valor de mano de obra. No hay productos de
  // inventario detras, asi que las lineas se apoyan en un producto de
  // servicio (SERV-MAGNA) y la descripcion lleva la orden y el chasis, que
  // es como Magna concilia.
  const handleSelectCotizacionMagna = useCallback(async (cotizacion) => {
    try {
      resetVenta();

      const { data: servicio, error: servError } = await supabase
        .from('productos')
        .select('*')
        .eq('codigo', 'SERV-MAGNA')
        .maybeSingle();
      if (servError) throw servError;
      if (!servicio) {
        toast({
          variant: 'destructive',
          title: 'Falta el producto de servicio',
          description: 'Corre sql/cotizaciones_magna_a_facturacion.sql: crea SERV-MAGNA, que es el que sostiene las líneas.',
        });
        return;
      }

      const { data: lineas, error: detError } = await supabase
        .from('cotizaciones_magna_detalle')
        .select('*')
        .eq('cotizacion_id', cotizacion.id)
        .order('created_at', { ascending: true });
      if (detError) throw detError;
      if (!lineas || lineas.length === 0) {
        toast({ variant: 'destructive', title: 'Cotización vacía', description: 'Esa cotización no tiene órdenes.' });
        return;
      }

      const itbis_pct = normalizeItbisPct(servicio.itbis_pct);

      const newItems = lineas.map((l, idx) => {
        // En la cotizacion los valores van SIN ITBIS (subtotal + itbis =
        // total). La factura trabaja con precios CON ITBIS incluido, asi que
        // se convierte aqui: si no, el ITBIS saldria descontado del monto
        // acordado y la factura cobraria de menos.
        const sinItbis = (Number(l.valor_repuestos) || 0) + (Number(l.valor_mano_obra) || 0);
        const precioConItbis = sinItbis * (1 + itbis_pct);
        const baseImponible = precioConItbis / (1 + itbis_pct);

        const partes = [];
        if (l.numero_orden) partes.push(`Orden ${l.numero_orden}`);
        if (l.chasis) partes.push(l.chasis);

        return {
          // Cada orden con su id: con el mismo, borrar una las borraba todas.
          id: idx === 0 ? servicio.id : `${servicio.id}-L${idx}`,
          producto_id: servicio.id,
          codigo: servicio.codigo,
          descripcion: partes.length ? partes.join(' · ') : 'Servicio de taller',
          cantidad: 1,
          precio: precioConItbis,
          descuento: 0,
          unidad: servicio.unidad || 'UND',
          itbis_pct,
          itbis: precioConItbis - baseImponible,
          importe: precioConItbis,
          costo_unitario: 0,
          max_descuento: 0,
          naturaleza: naturalezaDe(servicio.id, servicio.naturaleza),
          servicio_tipo: servicio.servicio_tipo || null,
          precio_lista: precioConItbis,
        };
      });

      setItems(newItems);
      setCotizacionMagnaId(cotizacion.id);

      // La REFERENCIA de Magna viaja en las notas de la factura. Magna paga
      // contra su propia orden de compra: sin ese numero en la factura, la
      // conciliacion se hace a mano del lado de ellos y el pago se atrasa.
      const ref = [`Cotización Magna #${cotizacion.numero}`];
      if (cotizacion.numero_orden) ref.push(`Orden ${cotizacion.numero_orden}`);
      if (cotizacion.chasis) ref.push(cotizacion.chasis);
      setNotas(ref.join(' · '));

      // Magna no se guarda en la cotizacion (la tabla no tiene cliente), asi
      // que el cliente se elige en la factura. Si ya existe uno que se llame
      // Magna se preselecciona para ahorrar el paso.
      const { data: cli } = await supabase
        .from('clientes')
        .select('*')
        .ilike('nombre', '%magna%')
        .limit(1)
        .maybeSingle();
      if (cli) handleSelectCliente(cli, { repreciar: false });

      toast({
        title: `Cotización Magna #${cotizacion.numero} cargada`,
        description: cli
          ? `${newItems.length} ${newItems.length === 1 ? 'orden' : 'órdenes'}.`
          : `${newItems.length} ${newItems.length === 1 ? 'orden' : 'órdenes'}. Falta elegir el cliente.`,
      });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo cargar la cotización Magna.' });
    }
  }, [handleSelectCliente, resetVenta, toast]);

  const handleSelectPedido = useCallback(async (pedido) => {
    try {
      resetVenta(); // Clear screen first as requested

      const genericIds = IDS_GENERICOS;
      if (!pedido.cliente_id || genericIds.includes(pedido.cliente_id)) {
        handleSelectCliente(CLIENTE_GENERICO, { repreciar: false });
      } else {
        const { data: clienteData, error: clienteError } = await supabase.from('clientes').select('*').eq('id', pedido.cliente_id).single();
        if (clienteError) throw clienteError;
        handleSelectCliente(clienteData, { repreciar: false });
      }

      setManualClienteNombre(pedido.manual_cliente_nombre || '');
      setNotas(pedido.notas || '');

      const { data: detallesData, error: detallesError } = await supabase.from('pedidos_detalle').select(`*, productos(*)`).eq('pedido_id', pedido.id);
      if (detallesError) throw detallesError;

      const idsLinea = idsDeLinea(detallesData);
      const newItems = detallesData.map((d, idx) => {
        const itbis_pct = normalizeItbisPct(d.productos?.itbis_pct);
        return {
          id: idsLinea[idx],
          producto_id: d.producto_id,
          codigo: d.codigo,
          descripcion: d.descripcion,
          cantidad: d.cantidad,
          precio: d.precio, // Assuming price includes ITBIS in orders too
          descuento: d.descuento,
          unidad: d.unidad,
          itbis_pct: itbis_pct,
          itbis: d.itbis,
          importe: d.importe,
          costo_unitario: Number(d.productos?.costo || 0),
          naturaleza: naturalezaDe(d.producto_id, d.productos?.naturaleza),
          servicio_tipo: d.productos?.servicio_tipo || null,
          precio_lista: Number(d.precio || 0),
        };
      });

      setItems(newItems);
      setPedidoId(pedido.id);

      // Si el pedido proviene de una solicitud de compra financiada, precargar
      // crédito + días (según frecuencia/nº de cuotas) + ABONO = inicial.
      const { data: pedRow } = await supabase
        .from('pedidos')
        .select('solicitud_compra_id')
        .eq('id', pedido.id)
        .maybeSingle();
      if (pedRow?.solicitud_compra_id) {
        setSolicitudCompraId(pedRow.solicitud_compra_id);
        const { data: sol } = await supabase
          .from('solicitudes_compras')
          .select('inicial, frecuencia, tiempo_meses')
          .eq('id', pedRow.solicitud_compra_id)
          .maybeSingle();
        if (sol) {
          const inicial = parseFloat(sol.inicial) || 0;
          const nCuotas = parseInt(sol.tiempo_meses) || 0;
          const diasPorPeriodo = { diario: 1, semanal: 7, quincenal: 15, mensual: 30 }[sol.frecuencia] || 30;
          if (nCuotas > 0) {
            setPaymentType('credito');
            setDiasCredito(nCuotas * diasPorPeriodo);
            if (inicial > 0) setMontoRecibido(String(inicial));
          }
        }
      }

      toast({ title: 'Pedido cargado', description: `Se cargaron los datos del pedido ${pedido.numero}.` });
    } catch (error) {
      console.error(error);
      toast({ title: 'Error', description: 'No se pudo cargar el pedido.', variant: 'destructive' });
    }
  }, [handleSelectCliente, resetVenta, toast]);

  // Cambiar la forma de pago pasa por aquí. Si la venta vino de una solicitud
  // financiada, salirse del crédito CANCELA el préstamo en la financiera: el
  // RPC procesar_financiamiento_terceros solo corre al grabar en crédito, y si
  // luego se edita la factura ya no se ejecuta (por el guard !editingFacturaId).
  // Así se perdieron FT-12 y FT-17, que hubo que reparar a mano por SQL.
  const cambiarFormaPago = useCallback((v) => {
    if (v === 'contado' && paymentType === 'credito' && solicitudCompraId) {
      setConfirmarContado(true);   // no se cambia hasta que confirme
      return;
    }
    setPaymentType(v);
  }, [paymentType, solicitudCompraId]);

  const confirmarPasarAContado = useCallback(() => {
    setPaymentType('contado');
    setConfirmarContado(false);
  }, []);

  return {
    date, setDate,
    paymentType, setPaymentType: cambiarFormaPago,
    confirmarContado, setConfirmarContado, confirmarPasarAContado,
    diasCredito, setDiasCredito,
    items, setItems,
    moneda, setMoneda, tasaCambio, setTasaCambio,
    itemCode, setItemCode,
    isSaving,
    montoRecibido, setMontoRecibido,
    cliente, setCliente,
    vendedor, setVendedor,
    totals,
    cambio,
    aCobrar,
    resetVenta,
    handleSelectCliente,
    handleSave,
    addProductToInvoice,
    agregarProductoPorId,
    agregarLineaDirecta,
    // Cotización, pedido, orden de taller o solicitud financiada: sus precios ya se acordaron.
    vieneDeDocumento: !!(cotizacionId || cotizacionMagnaId || pedidoId || solicitudCompraId),
    setInterceptorProducto,
    handleUpdateItem,
    handleDeleteItem,
    handleAddProductByCode,
    promoAplicada,
    quitarCodigoPromo,
    setCotizacionId,
    handleSelectCotizacion,
    handleSelectCotizacionMagna,
    recargo, setRecargo,
    propina, setPropina,
    setRetencionEstimada,
    tipoPago, setTipoPago,
    cuentaBancoId, setCuentaBancoId,
    notas, setNotas,
    pedidoId, setPedidoId,
    handleSelectPedido,
    printFormat, setPrintFormat,
    printMethod, setPrintMethod,
    pagos, setPagos,
    currentItem,
    updateCurrentItem,
    commitCurrentItem,
    clearCurrentItem,
    editItem,
    // (11/11/2026) Vista de teléfono: saber si la tarjeta amarilla es una
    // línea ya agregada (corregir/eliminar) o una pieza nueva.
    editingItemIndex,
    /* Edit Mode Exports */
    editingFacturaId,
    editingFacturaNumero,
    editingFacturaNcf,
    loadInvoiceByNumero,
    manualClienteNombre,
    setManualClienteNombre,
    ncfPreview,
    loadNcfPreview,
    pideCanalOrigen,
    canalOrigen,
  };
};
