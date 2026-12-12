import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { tieneModulo } from '@/lib/modulos';
import { Helmet } from 'react-helmet';
import { motion } from 'framer-motion';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Save, X, Loader2, Plus, Trash2, Bot, FileDown, Search, ArrowRightCircle, ShoppingCart, PackageX, Wallet, Brain, KeyRound, Lock, AlertTriangle, Settings as Cog, Shuffle, Send, Share2 } from 'lucide-react';
import { addDays } from 'date-fns';
import { formatInTimeZone, getCurrentDateInTimeZone, formatDateForSupabase } from '@/lib/dateUtils';
import { fmtMontoInput, parseMontoInput } from '@/lib/numberFormat';
import { normalizeTaxRate } from '@/lib/taxUtils';
import { pctDescuentoTexto } from '@/lib/compraLinea';
import { useNavigate } from 'react-router-dom';
import { usePanels } from '@/contexts/PanelContext';
import { useCompras } from '@/contexts/ComprasContext';
import ProductSearchModal from '@/components/ventas/ProductSearchModal';
import SuplidorSearchModal from '@/components/compras/SuplidorSearchModal';
// import AgenteCambioSuplidor from '@/components/compras/AgenteCambioSuplidor'; // desactivado temporalmente
import SuplidorVirtualMenu from '@/components/compras/SuplidorVirtualMenu';
import SugerenciasSuplidorVirtual from '@/components/compras/SugerenciasSuplidorVirtual';
import ProductFormModal from '@/components/products/ProductFormModal';
import { getPresupuestoCompras, analizarOrdenActual, asesorCompras } from '@/services/comprasInteligentesService';
import { generarImagenesPedido, compartirImagenes } from '@/lib/pedidoImagen';

const PRIO_BADGE = {
  urgente: { txt: 'URGENTE', cls: 'bg-red-100 text-red-700' },
  proxima: { txt: 'PRÓXIMA', cls: 'bg-amber-100 text-amber-700' },
  puede_esperar: { txt: 'ESPERAR', cls: 'bg-slate-200 text-slate-600' },
};
const DECISION_DEFAULT = 'pedir_hoy';
const DECISION_OPTIONS = {
  pedir_hoy: { label: 'Pedir hoy (sin confirmar)', short: 'Pedir', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  pedido: { label: 'Pedido ✓ (confirmado con suplidor)', short: 'Pedido ✓', cls: 'bg-emerald-600 text-white border-emerald-700' },
  // Entra solo: es lo que el suplidor quedó debiendo de la compra anterior.
  // Se distingue del resto porque no lo pidió el cálculo, lo debe él.
  pendiente_ult_compra: { label: 'Pendiente de la última compra (no lo trajo)', short: 'Pend. últ. compra', cls: 'bg-rose-50 text-rose-700 border-rose-300' },
  // También entra solo, pero por el otro extremo del circulo: se acabó
  // vendiéndolo. No lo pidió el cálculo de reposición — lo pidió el
  // mostrador, en el momento en que salió la última unidad.
  agotado_en_venta: { label: 'Se acabó vendiéndolo', short: 'Se acabó', cls: 'bg-orange-50 text-orange-700 border-orange-300' },
  no_disponible: { label: 'No lo tiene suplidor', short: 'No disponible', cls: 'bg-red-50 text-red-700 border-red-200' },
  pospuesto_presupuesto: { label: 'Pospuesto por presupuesto', short: 'Presupuesto', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  poca_rotacion: { label: 'Poca rotacion', short: 'Poca rotacion', cls: 'bg-slate-50 text-slate-600 border-slate-200' },
  // Además de sacar la línea, la base marca la pieza (productos.solo_por_encargo)
  // y deja de entrar sola en las órdenes. La marca se quita en la ficha.
  por_encargo: { label: 'Solo por encargo (no volver a sugerir)', short: 'Por encargo', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  sustituido: { label: 'Sustituido', short: 'Sustituido', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
};

// Va en la orden: tanto lo pendiente de confirmar como lo ya confirmado
const isDetallePedidoHoy = (detalle) => ['pedir_hoy', 'pedido', 'pendiente_ult_compra', 'agotado_en_venta'].includes(detalle?.decision_estado || DECISION_DEFAULT);

import SuplidorVirtualPage from '@/pages/SuplidorVirtualPage';
import AciertoComprasPage from '@/pages/AciertoComprasPage';
import AprobacionesComprasPage from '@/pages/AprobacionesComprasPage';
import { generateOrderPDF } from '@/components/common/PDFGenerator';
import { printOrdenCompraPOS } from '@/lib/printPOS';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useSuscripcion } from '@/contexts/SuscripcionContext';
import { loadDraft, useAutoDraft, clearDraft } from '@/lib/drafts';
import { esOtroProducto, esLaMismaPieza, devolverEdicion, bloqueoEdicion, conCodigoTecleado } from '@/lib/ordenCompraEdicion';
import { useCatalogData } from '@/hooks/useSupabase';
import { onProveedoresActualizado, onInventarioActualizado } from '@/lib/catalogEvents';


const getDetalleBase = (detalle) => {
  const cantidad = parseFloat(detalle.cantidad) || 0;
  const precio = parseFloat(detalle.precio) || 0;
  const descuento = parseFloat(detalle.descuento_pct) || 0;
  const subtotal = cantidad * precio;
  return subtotal - (subtotal * (descuento / 100));
};

// Como se reparte una linea entre base e ITBIS.
//
// (2026-08-23) `productos.costo` se guarda CON ITBIS — lo escribe
// ComprasPage al recibir la mercancia ("costo real con descuento e ITBIS").
// La orden llena el precio desde ahi y le sumaba 18% encima: cada orden
// salia inflada un 18%. En una sola orden de MAGNA eran RD$3,188.19 de mas,
// en el papel que se le entrega al suplidor y en el presupuesto de caja.
//
//   incluido = true   el precio YA trae el ITBIS: se extrae, no se suma.
//   incluido = false  el precio es neto: se le agrega encima.
//   aplicar  = false  no hay ITBIS: todo exento.
export const desgloseLinea = (detalle, aplicarItbis, itbisIncluido) => {
  const bruto = getDetalleBase(detalle);
  const pct = normalizeTaxRate(detalle.itbis_pct);
  if (!aplicarItbis || pct <= 0) return { base: bruto, itbis: 0, importe: bruto };
  if (itbisIncluido) {
    const base = bruto / (1 + pct);
    return { base, itbis: bruto - base, importe: bruto };
  }
  return { base: bruto, itbis: bruto * pct, importe: bruto * (1 + pct) };
};

const stripReceptionFields = (detalle) => {
  const {
    cantidad_pedida,
    cantidad_recibida,
    cantidad_pendiente,
    estado_linea,
    decision_estado,
    decision_motivo,
    ...legacyDetalle
  } = detalle;
  return legacyDetalle;
};

const stripDecisionFields = (detalle) => {
  const {
    decision_estado,
    decision_motivo,
    ...legacyDetalle
  } = detalle;
  return legacyDetalle;
};

const formatDateForTable = (dateStr) => {
  if (!dateStr) return '---';
  try {
    return formatInTimeZone(dateStr, 'dd/MM/yyyy');
  } catch (e) {
    return dateStr;
  }
};

const OrdenCompraPage = () => {
  const { toast } = useToast();
  const { empresa, tenantId, isSuperAdmin } = useAuth();
  const { planActual } = useSuscripcion();
  // Compra Inteligente = función Plus: solo planes PRO y ENTERPRISE (y super admin).
  const puedeCompraInteligente = isSuperAdmin || ['PRO', 'ENTERPRISE'].includes((planActual || '').toUpperCase());
  const navigate = useNavigate();
  const { openPanel, activePanel } = usePanels();
  const { setOrdenParaFacturar } = useCompras();
  const isVehicleDealer = tieneModulo(empresa, 'vehiculos');
  const { marcas: catalogMarcas = [], modelos: catalogModelos = [] } = useCatalogData() ?? {};

  // --- VIEW STATE ---
  const [view, setView] = useState('list'); // 'list' | 'form' | 'suplidor-virtual'
  const [supVirtPendingCount, setSupVirtPendingCount] = useState(0);
  const [aprobacionesPendCount, setAprobacionesPendCount] = useState(0);
  const [orders, setOrders] = useState([]);
  const [selectedOrderID, setSelectedOrderID] = useState(null);
  const [isLoadingList, setIsLoadingList] = useState(false);

  // --- MODAL STATES ---
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [isSuplidorModalOpen, setIsSuplidorModalOpen] = useState(false);

  // --- FILTERS STATE ---
  const [filters, setFilters] = useState({
    suplidorId: '',
    fechaDesde: formatDateForSupabase(addDays(new Date(), -30)),
    fechaHasta: formatDateForSupabase(new Date()),
    estado: 'Pendiente'
  });

  // --- FORM STATES (Existing) ---
  const [proveedores, setProveedores] = useState([]);
  const [selectedProveedor, setSelectedProveedor] = useState(null);
  // Menú contextual "Suplidor Virtual" (clic derecho en línea de detalle)
  const [supVirtMenu, setSupVirtMenu] = useState(null);
  // "Ver producto" (clic derecho): abre Información de la Mercancía
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [prodEditando, setProdEditando] = useState(null);
  // Calibración de lead time del suplidor (entrega/ciclo reales del historial)
  const [leadInfo, setLeadInfo] = useState(null);
  useEffect(() => {
    let cancel = false;
    setLeadInfo(null);
    if (!selectedProveedor?.id) return;
    (async () => {
      // Silencioso si el RPC aún no existe en esta base
      const { data, error } = await supabase.rpc('get_suplidor_lead_time', { p_suplidor_id: selectedProveedor.id });
      if (!cancel && !error && data) setLeadInfo(data);
    })();
    return () => { cancel = true; };
  }, [selectedProveedor?.id]);

  const [orden, setOrden] = useState({
    numero: '',
    fecha_orden: getCurrentDateInTimeZone(),
    fecha_vencimiento: addDays(getCurrentDateInTimeZone(), 30),
    notas: '',
    aplicar_itbis: true,
    itbis_incluido: true,
    direccion_entrega: '',
  });
  const [detalles, setDetalles] = useState([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [mostrarInteligente, setMostrarInteligente] = useState(false);
  const [sugerenciaCompra, setSugerenciaCompra] = useState(null);
  // Sube de número cuando hay que volver a preguntar por los pendientes.
  const [svRecargar, setSvRecargar] = useState(0);
  // Notas del Suplidor Virtual que se parecen a una línea recién grabada:
  // { ordenId, numero, items: [{ id, descripcion, linea, marcar }] }
  const [svParecidas, setSvParecidas] = useState(null);
  const [svParecidasGuardando, setSvParecidasGuardando] = useState(false);
  const [prioridadMap, setPrioridadMap] = useState({});
  const [analisisItems, setAnalisisItems] = useState([]);
  const [presData, setPresData] = useState(null);
  const [asesor, setAsesor] = useState(null);
  const [asesorLoading, setAsesorLoading] = useState(false);

  // Fase A v2: bloqueo F10 + PIN supervisor
  const [presupuestoV2, setPresupuestoV2] = useState(null);   // { control_estricto, disponible, limite_aprobacion, ... }
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinReason, setPinReason] = useState('');
  const [pinVerifying, setPinVerifying] = useState(false);
  const [pinGateInfo, setPinGateInfo] = useState(null);        // { motivo, exceso, monto_orden, disponible, limite }

  // Fase B v2: Optimizar Compra
  const [optimizando, setOptimizando] = useState(false);
  const [previewOptim, setPreviewOptim] = useState(null);      // { items: [{ producto_id, accion, cantidad_nueva, ... }], total_antes, total_despues, ahorro }
  const [optimModalOpen, setOptimModalOpen] = useState(false);

  // Fase B v2: Info por suplidor (cuando distribuir_por = 'suplidor' o 'mixto')
  const [infoSuplidor, setInfoSuplidor] = useState(null);     // { tiene_asignacion, asignado, comprado, disponible, color }

  // Fase C v2: Workflow modal (envia a cola en vez de PIN)
  const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
  const [enviandoCola, setEnviandoCola] = useState(false);

  // Equivalentes por producto (mostrados debajo de cada linea)
  const [equivalentesMap, setEquivalentesMap] = useState({});  // { producto_id: [{...}, ...] }
  const [eqRefresh, setEqRefresh] = useState(0); // fuerza recarga tras relacionar
  // Fase 4: "Relacionar equivalentes" desde el clic derecho
  const [eqLink, setEqLink] = useState(null);        // { detalle, otro, preferido: 'A'|'B' }
  const [eqSearchOpen, setEqSearchOpen] = useState(false);
  const [eqSaving, setEqSaving] = useState(false);

  // Detectar pares de productos equivalentes EN LA MISMA ORDEN
  // (potencial duplicacion de stock)
  const equivalentesDuplicados = useMemo(() => {
    if (!detalles?.length || !equivalentesMap) return [];
    const ids = new Set(detalles.filter(d => d.producto_id).map(d => d.producto_id));
    const pares = [];
    detalles.forEach(d => {
      if (!d.producto_id || !equivalentesMap[d.producto_id]) return;
      equivalentesMap[d.producto_id].forEach(eq => {
        if (ids.has(eq.producto_id) && eq.producto_id !== d.producto_id) {
          const a = d.producto_id < eq.producto_id ? d.producto_id : eq.producto_id;
          const b = d.producto_id < eq.producto_id ? eq.producto_id : d.producto_id;
          if (!pares.some(p => p.a === a && p.b === b)) {
            pares.push({ a, b, grupo_nombre: eq.grupo_nombre });
          }
        }
      });
    });
    return pares;
  }, [detalles, equivalentesMap]);

  // Frente al suplidor: lo que se descarta (no lo tiene, presupuesto, poca
  // rotación...) sale de la lista para que el pedido se vaya achicando. NO se
  // borra: se graba con su decisión y después sigue el proceso de siempre
  // (vuelve en la próxima orden o cuando el sistema lo decida).
  const [verDescartadas, setVerDescartadas] = useState(false);
  // Cada orden empieza con las descartadas escondidas.
  useEffect(() => { setVerDescartadas(false); }, [orden?.id, orden?.numero]);
  const descartadasCount = useMemo(
    () => detalles.filter((d) => !isDetallePedidoHoy(d)).length,
    [detalles]
  );
  const detallesVisibles = useMemo(
    () => (verDescartadas ? detalles : detalles.filter(isDetallePedidoHoy)),
    [detalles, verDescartadas]
  );

  // Cargar equivalentes de los productos en la orden
  useEffect(() => {
    let cancel = false;
    const cargarEquiv = async () => {
      const ids = Array.from(new Set(detalles.map(d => d.producto_id).filter(Boolean)));
      if (ids.length === 0) { setEquivalentesMap({}); return; }
      try {
        const results = await Promise.all(ids.map(id =>
          supabase.rpc('get_equivalentes_producto', { p_producto_id: id }).then(r => ({ id, data: r.data || [] }))
        ));
        if (cancel) return;
        const map = {};
        for (const r of results) {
          if (r.data && r.data.length > 0) map[r.id] = r.data;
        }
        setEquivalentesMap(map);
      } catch (_) {
        if (!cancel) setEquivalentesMap({});
      }
    };
    cargarEquiv();
    return () => { cancel = true; };
  }, [detalles.map(d => d.producto_id).filter(Boolean).sort().join(','), eqRefresh]);

  // Fase 4: vincular el producto de la línea (A) con otro producto (B) como
  // equivalentes. Reglas: si uno ya tiene grupo, el otro entra de sustituto;
  // si ninguno tiene, se crea el grupo con el preferido elegido.
  const guardarRelacionEq = async () => {
    const A = eqLink?.detalle; const B = eqLink?.otro;
    if (!A?.producto_id || !B?.id) return;
    if (A.producto_id === B.id) {
      toast({ variant: 'destructive', title: 'Es el mismo producto' });
      return;
    }
    setEqSaving(true);
    try {
      const { data: mA } = await supabase.from('producto_grupo_miembros').select('grupo_id').eq('producto_id', A.producto_id).maybeSingle();
      const { data: mB } = await supabase.from('producto_grupo_miembros').select('grupo_id').eq('producto_id', B.id).maybeSingle();

      if (mA?.grupo_id && mB?.grupo_id) {
        if (mA.grupo_id === mB.grupo_id) {
          toast({ title: 'Ya están relacionados', description: 'Ambos productos pertenecen al mismo grupo.' });
        } else {
          toast({ variant: 'destructive', title: 'Grupos distintos', description: 'Cada producto ya está en un grupo diferente. Fusiónalos desde el módulo de grupos de equivalentes.' });
        }
        return;
      }

      if (mA?.grupo_id || mB?.grupo_id) {
        // Uno ya tiene grupo: el otro entra como sustituto (se respeta el preferido existente)
        const grupoId = mA?.grupo_id || mB.grupo_id;
        const nuevoId = mA?.grupo_id ? B.id : A.producto_id;
        const { error } = await supabase.from('producto_grupo_miembros').insert({ producto_id: nuevoId, grupo_id: grupoId, prioridad: 2 });
        if (error) throw error;
        toast({ title: '🔗 Relacionados', description: 'Se agregó al grupo existente como sustituto (el preferido actual se mantiene).' });
      } else {
        // Ninguno tiene grupo: crear uno nuevo con el preferido elegido
        const nombre = `EQ ${A.codigo || ''} + ${B.codigo || ''}`.trim().slice(0, 60);
        const { data: grupo, error: gErr } = await supabase
          .from('producto_grupos')
          .insert({ tenant_id: tenantId, nombre, descripcion: `Creado desde Orden de Compra (${A.descripcion || ''})`.slice(0, 200) })
          .select('id')
          .single();
        if (gErr) throw gErr;
        const pref = eqLink.preferido || 'A';
        const { error: mErr } = await supabase.from('producto_grupo_miembros').insert([
          { producto_id: A.producto_id, grupo_id: grupo.id, prioridad: pref === 'A' ? 1 : 2 },
          { producto_id: B.id, grupo_id: grupo.id, prioridad: pref === 'B' ? 1 : 2 },
        ]);
        if (mErr) throw mErr;
        toast({ title: '🔗 Grupo de equivalentes creado', description: `${A.codigo} y ${B.codigo} ahora cuentan como el mismo stock en la Orden Automática.` });
      }
      setEqLink(null);
      setEqRefresh(v => v + 1);
    } catch (err) {
      toast({ variant: 'destructive', title: 'No se pudo relacionar', description: err.message });
    } finally {
      setEqSaving(false);
    }
  };

  // Nuevo Producto Rapido (sin salir de la OC)
  const [quickProdModalOpen, setQuickProdModalOpen] = useState(false);
  const [quickProd, setQuickProd] = useState({
    codigo: '',
    descripcion: '',
    costo: 0,
    itbis_pct: 0.18,
    unidad: 'UND',
    cantidad: 1,
  });
  const [creandoProducto, setCreandoProducto] = useState(false);

  // Cuando se le esta poniendo el codigo a una linea que YA esta en la orden
  // (las del Suplidor Virtual entran sin producto_id), aqui va su id. En null
  // el modal agrega una linea nueva, como siempre.
  const [quickProdLinea, setQuickProdLinea] = useState(null);

  const abrirNuevoProducto = () => {
    setQuickProd({
      codigo: stagingItem.codigo || '',
      descripcion: '',
      costo: 0,
      // (05/10/2026) 18% de entrada: es lo que paga casi toda pieza.
      itbis_pct: 0.18,
      unidad: 'UND',
      cantidad: 1,
    });
    setQuickProdLinea(null);
    setQuickProdModalOpen(true);
  };

  // >>> PONERLE EL CODIGO A UNA LINEA SIN PRODUCTO <<<
  // Los pendientes del Suplidor Virtual entran a proposito sin producto_id:
  // son piezas anotadas a mano que no estan en el catalogo. Hasta ahora no
  // habia forma de darles de alta desde aqui — el modal abria en blanco y
  // creaba OTRA linea, dejando la de arriba huerfana. Ahora completa la suya.
  const abrirCodigoParaLinea = (d) => {
    // Si ESA misma línea está cargada en la fila amarilla, se suelta primero:
    // al dar Ok, la fila amarilla reescribe la línea entera con lo que tiene
    // dentro (producto_id null, código vacío) y borraría el código recién
    // puesto sin decir nada.
    if (editingDetalleId === d.id) resetStaging();
    setQuickProd({
      codigo: d.codigo || '',
      descripcion: d.descripcion || '',
      costo: Number(d.precio) || 0,
      // La línea del Suplidor Virtual nace sin ITBIS: 18% de entrada.
      itbis_pct: Number(d.itbis_pct) > 0 ? normalizeTaxRate(d.itbis_pct) : 0.18,
      unidad: d.unidad || 'UND',
      cantidad: Number(d.cantidad) || 1,
    });
    setQuickProdLinea(d.id);
    setQuickProdModalOpen(true);
  };

  const crearProductoYAgregar = async () => {
    if (!quickProd.codigo?.trim() || !quickProd.descripcion?.trim()) {
      toast({ variant: 'destructive', title: 'Datos incompletos', description: 'Código y descripción son obligatorios.' });
      return;
    }
    setCreandoProducto(true);
    try {
      const codigoLimpio = quickProd.codigo.trim().toUpperCase();

      // 1. ¿Ese código ya existe? Se engancha el que hay en vez de reventar
      //    con "duplicate key productos_codigo_tenant_unique" y dejar al
      //    usuario sin salida. Pasa seguido: la pieza se anotó a mano en el
      //    Suplidor Virtual sin saber que ya estaba en el catálogo.
      //    Casa exacto primero y, si no, sin importar mayúsculas: el catálogo
      //    tiene códigos en minúscula (m764, i-2616) y aquí se teclea en
      //    mayúscula, así que buscar exacto crearía un gemelo de cada uno.
      let { data: yaExiste } = await supabase
        .from('productos')
        .select('id, codigo, descripcion, costo, precio, itbis_pct, activo')
        .eq('tenant_id', tenantId)
        .eq('codigo', codigoLimpio)
        .maybeSingle();
      if (!yaExiste) {
        const { data: otroCaso } = await supabase
          .from('productos')
          .select('id, codigo, descripcion, costo, precio, itbis_pct, activo')
          .eq('tenant_id', tenantId)
          .ilike('codigo', codigoLimpio)
          .limit(5);
        // ilike trata _ y % como comodines: se comprueba que el código sea el
        // mismo de verdad, y no uno que casó por comodín.
        yaExiste = (otroCaso || []).find(p => String(p.codigo || '').toUpperCase() === codigoLimpio) || null;
      }

      // >>> UN PRODUCTO DESACTIVADO NO SE ENGANCHA <<<
      // Hay 1,754 apagados en el catálogo y TODOS conservan su código: son
      // justo los códigos viejos que apagó fusionar_productos al pasar a los
      // del suplidor. Engancharlos se ve bien hoy y mañana la línea desaparece
      // sola, porque al reabrir la orden se filtran las líneas de productos
      // inactivos (filter(d => d._activo) más abajo).
      if (yaExiste && yaExiste.activo === false) {
        toast({
          variant: 'destructive',
          duration: 10000,
          title: 'Ese código es de un producto desactivado',
          description: `${yaExiste.codigo} — ${yaExiste.descripcion}. Se descontinuó o se fusionó con otro. Reactívalo desde Mercancías, o usa el código nuevo.`,
        });
        return;
      }

      // >>> Y TAMPOCO DOS VECES EN LA MISMA ORDEN <<<
      // Las otras dos vías de agregar ya chequean duplicados; ésta no lo hacía
      // porque antes SIEMPRE creaba un producto nuevo. Desde que engancha el
      // que ya existe sí puede pasar, y la orden le pediría el doble al
      // suplidor. Solo cabe si el producto ya existía: uno recién creado no
      // puede estar en la orden.
      if (yaExiste) {
        const yaEnOrden = (detallesRef.current || detalles).find(
          x => x.producto_id === yaExiste.id && x.id !== quickProdLinea
        );
        if (yaEnOrden) {
          toast({
            variant: 'destructive',
            duration: 10000,
            title: 'Esa pieza ya está en la orden',
            description: `${yaExiste.codigo} — ${yaExiste.descripcion} ya ocupa una línea. Súmale la cantidad ahí${quickProdLinea ? ' y borra esta línea' : ''}.`,
          });
          return;
        }
      }

      let nuevo = yaExiste;
      if (!nuevo) {
        // 1b. Crear el producto
        const { data: creado, error: prodErr } = await supabase
          .from('productos')
          .insert({
            tenant_id: tenantId,
            codigo: codigoLimpio,
            descripcion: quickProd.descripcion.trim().toUpperCase(),
            costo: Number(quickProd.costo) || 0,
            precio: Number(quickProd.costo) || 0,  // precio default = costo (se ajusta despues)
            // (05/10/2026) Se guardaba el 18 tal cual y el producto salía con
            // 1800% en Compras (TAZA XPRESS 011124). Va en decimal: 0.18.
            itbis_pct: normalizeTaxRate(quickProd.itbis_pct),
            // NI `unidad` NI `existencia`: la tabla productos no tiene esas
            // columnas. La unidad vive en la linea de la orden, y la existencia
            // es la suma del kardex (get_stock_actual), no un campo del producto.
            // Mandarlas daba "Could not find the 'existencia' column of
            // 'productos' in the schema cache" y el alta rapida no creaba nada.
            activo: true,
            suplidor_id: selectedProveedor?.id || null,
          })
          .select()
          .single();
        if (prodErr) throw prodErr;
        nuevo = creado;
      }

      // 2. A la orden: completando SU línea si se vino de una, o agregando una
      //    nueva si se abrió desde la fila amarilla.
      const cant = Number(quickProd.cantidad) || 1;
      // Enganchando un producto que YA existe manda la ficha cuando el
      // formulario viene en cero: las líneas del Suplidor Virtual nacen con
      // precio 0 a propósito, y la orden salía pidiéndole al suplidor la pieza
      // a costo 0 y sin ITBIS aunque el catálogo los tuviera.
      const itbisPct = Number(quickProd.itbis_pct) > 0
        ? normalizeTaxRate(quickProd.itbis_pct)
        : normalizeTaxRate(yaExiste?.itbis_pct);
      const precio = Number(quickProd.costo) > 0
        ? Number(quickProd.costo)
        : (Number(yaExiste?.costo) || 0);
      // Y la existencia es la del kardex, no 0: si no, la columna dice que no
      // hay ninguna de una pieza que sí está en almacén.
      let existenciaLinea = 0;
      if (yaExiste) {
        const { data: stockVal } = await supabase.rpc('get_stock_actual', { producto_uuid: yaExiste.id });
        existenciaLinea = Number(stockVal) || 0;
      }
      // La unidad sale del formulario, no del producto: es de la LINEA de la
      // orden y el producto que vuelve de la base no la trae.
      const unidadLinea = quickProd.unidad || 'UND';

      if (quickProdLinea) {
        setDetalles(prev => calculateAllImportes(prev.map(x => (
          x.id === quickProdLinea
            ? {
                ...x,                      // conserva _sv_item_id y la decisión
                producto_id: nuevo.id,
                codigo: nuevo.codigo,
                descripcion: nuevo.descripcion || x.descripcion,
                cantidad: cant,
                unidad: unidadLinea,
                precio,
                itbis_pct: itbisPct,
                existencia: existenciaLinea,
                _is_new_product: !yaExiste,
              }
            : x
        ))));
      } else {
        setDetalles(prev => calculateAllImportes([...prev, {
          id: `new-${Date.now()}`,
          producto_id: nuevo.id,
          codigo: nuevo.codigo,
          descripcion: nuevo.descripcion,
          cantidad: cant,
          unidad: unidadLinea,
          precio,
          descuento_pct: 0,
          itbis_pct: itbisPct,
          importe: cant * precio,
          existencia: existenciaLinea,
          decision_estado: DECISION_DEFAULT,
          decision_motivo: null,
          _is_new_product: !yaExiste,
        }]));
      }

      toast({
        title: yaExiste
          ? (quickProdLinea ? '🔗 Se le puso un código que ya existía' : '🔗 Ese código ya existía: se enganchó')
          : (quickProdLinea ? '✅ Producto creado y código puesto' : '✅ Producto creado y agregado'),
        description: `${nuevo.codigo} — ${nuevo.descripcion}`,
      });
      setQuickProdModalOpen(false);
      // Radix no dispara onOpenChange cuando se cierra por código, así que
      // esto hay que soltarlo a mano o la próxima apertura hereda la línea.
      setQuickProdLinea(null);
      // Focus de vuelta al codigo input para seguir dictando
      setTimeout(() => document.getElementById('staging-codigo-input')?.focus(), 100);
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally {
      setCreandoProducto(false);
    }
  };

  // Fase A v2: modal inline de configuracion del presupuesto
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [configForm, setConfigForm] = useState({
    modelo_presupuesto: 'recuperacion',
    monto_base_mensual: '',
    incremento_mensual_pct: 0,
    caja_minima: 0,
    control_estricto: false,
    workflow_aprobacion: false,
    factor_recuperacion: 0.85,
  });
  const [configPinNuevo, setConfigPinNuevo] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  // Cuando se abre el modal, precargamos el config actual
  const abrirConfigModal = async () => {
    setConfigModalOpen(true);
    try {
      const { data } = await supabase
        .from('presupuesto_config')
        .select('*')
        .eq('tenant_id', tenantId)
        .maybeSingle();
      if (data) {
        setConfigForm({
          modelo_presupuesto: data.modelo_presupuesto || 'recuperacion',
          monto_base_mensual: data.monto_base_mensual ?? '',
          incremento_mensual_pct: data.incremento_mensual_pct ?? 0,
          caja_minima: data.caja_minima ?? 0,
          control_estricto: !!data.control_estricto,
          workflow_aprobacion: !!data.workflow_aprobacion,
          factor_recuperacion: data.factor_recuperacion ?? 0.85,
        });
      }
    } catch (_) { /* tabla puede no existir si SQL no corrido */ }
  };

  const guardarConfig = async () => {
    if (!tenantId) return;
    setSavingConfig(true);
    try {
      const payload = {
        tenant_id: tenantId,
        modelo_presupuesto: configForm.modelo_presupuesto || 'recuperacion',
        monto_base_mensual: configForm.monto_base_mensual === '' ? null : Number(configForm.monto_base_mensual),
        incremento_mensual_pct: Number(configForm.incremento_mensual_pct) || 0,
        caja_minima: Number(configForm.caja_minima) || 0,
        control_estricto: !!configForm.control_estricto,
        workflow_aprobacion: !!configForm.workflow_aprobacion,
        factor_recuperacion: Number(configForm.factor_recuperacion) || 0.85,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase.from('presupuesto_config').upsert(payload, { onConflict: 'tenant_id' });
      if (error) throw error;
      // Setear PIN si lo ingreso
      if (configPinNuevo && configPinNuevo.length >= 4) {
        await supabase.rpc('set_pin_supervisor', { p_pin: configPinNuevo });
        setConfigPinNuevo('');
      }
      toast({ title: '✅ Presupuesto configurado', description: 'Se aplicará a las próximas órdenes.' });
      setConfigModalOpen(false);
      refreshPresupuestoV2();
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally {
      setSavingConfig(false);
    }
  };
  const [isEditMode, setIsEditMode] = useState(false); // Flag to skip draft clobbering
  const [printMethod, setPrintMethod] = useState('pos');
  const [paperSize, setPaperSize] = useState('4inch');

  // --- STAGING ITEM STATE (New for Form) ---
  const [stagingItem, setStagingItem] = useState({
    producto_id: '', codigo: '', descripcion: '', cantidad: 0, unidad: 'UND', precio: 0, descuento_pct: 0, itbis_pct: 0, importe: 0, existencia: 0,
    // Vehicle dealer fields
    marca_nombre: '', modelo_nombre: '', anio: new Date().getFullYear(), color: ''
  });
  const [editingDetalleId, setEditingDetalleId] = useState(null);
  // (08/12/2026) El código con que se cargó la pieza de la fila amarilla (buscada
  // o traída de una línea). Si se teclea otro encima, la fila suelta esa pieza
  // (ficha, descripción, costo) hasta buscar el nuevo con Enter: antes entraba
  // una línea con el código nuevo y la ficha de la pieza vieja.
  const [codigoCargado, setCodigoCargado] = useState('');


  const DRAFT_KEY = 'orden-compra';

  // --- DATA FETCHING (List) ---
  const fetchOrders = useCallback(async () => {
    setIsLoadingList(true);
    let query = supabase
      .from('ordenes_compra')
      .select(`
        *,
        proveedores(nombre, rnc)
      `)
      .gte('fecha_orden', filters.fechaDesde)
      .lte('fecha_orden', filters.fechaHasta)
      .order('fecha_orden', { ascending: false });

    if (filters.suplidorId) {
      query = query.eq('suplidor_id', filters.suplidorId);
    }
    if (filters.estado && filters.estado !== 'Todos') {
      query = query.eq('estado', filters.estado);
    } else {
      // Por defecto no mostrar las recibidas/anuladas
      query = query.neq('estado', 'Recibida');
      query = query.neq('estado', 'Anulada');
    }

    // Mostrar solo las últimas 6 órdenes guardadas (las más recientes).
    query = query.limit(6);

    const { data, error } = await query;
    setIsLoadingList(false);

    if (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudieron cargar las órdenes.' });
    } else {
      setOrders(data || []);
      if (data && data.length > 0 && !selectedOrderID) {
        setSelectedOrderID(data[0].id);
      }
    }
  }, [filters, toast, selectedOrderID]);

  useEffect(() => {
    if (view === 'list') {
      fetchOrders();
    }
  }, [view, fetchOrders]);

  // Contador de items pendientes en Suplidor Virtual (badge en toolbar)
  useEffect(() => {
    if (!tenantId || view !== 'list') return;
    let cancelled = false;
    (async () => {
      const { count } = await supabase
        .from('suplidor_virtual_items')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('estado', 'pendiente')
        .gt('expira_at', new Date().toISOString());
      if (!cancelled) setSupVirtPendingCount(count || 0);
    })();
    return () => { cancelled = true; };
  }, [tenantId, view]);

  // --- PREVIEW DETAILS (List) ---
  const [previewDetails, setPreviewDetails] = useState([]);
  useEffect(() => {
    const fetchPreview = async () => {
      if (!selectedOrderID) {
        setPreviewDetails([]);
        return;
      }
      const { data, error } = await supabase
        .from('ordenes_compra_detalle')
        .select('*')
        .eq('orden_compra_id', selectedOrderID);

      if (!error) setPreviewDetails(data || []);
    };
    fetchPreview();
  }, [selectedOrderID]);

  // --- FORM LOGIC (Existing) ---
  const fetchProveedores = useCallback(async () => {
    const { data, error } = await supabase
      .from('proveedores')
      .select('*')
      .eq('activo', true);
    if (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudieron cargar los proveedores.' });
    } else {
      setProveedores(data);
    }
  }, [toast]);

  useEffect(() => {
    fetchProveedores();
  }, [fetchProveedores]);

  // Refrescar cuando otro módulo crea/edita/elimina un suplidor, sin remontar el panel.
  useEffect(() => onProveedoresActualizado(fetchProveedores), [fetchProveedores]);

  // Mantener una referencia a los detalles actuales para el listener de inventario,
  // que se registra una sola vez y no debe quedar atado a un closure viejo.
  const detallesRef = useRef(detalles);
  useEffect(() => { detallesRef.current = detalles; }, [detalles]);

  // Cuando se registra una venta en otro panel (baja el stock), re-consultar la
  // existencia real de los productos ya cargados en la orden para que la columna
  // "Existencia" no quede desactualizada.
  useEffect(() => onInventarioActualizado(async () => {
    const current = detallesRef.current;
    if (!current || current.length === 0) return;
    const refreshed = await Promise.all(current.map(async (d) => {
      if (!d.producto_id) return d;
      const { data: stockVal } = await supabase.rpc('get_stock_actual', { producto_uuid: d.producto_id });
      return { ...d, existencia: stockVal ?? 0 };
    }));
    setDetalles(refreshed);
  }), []);

  const fetchNextNumber = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_next_orden_compra_numero');
    if (error) {
      console.error('Error fetching next order number:', error);
    } else {
      setOrden(prev => ({ ...prev, numero: data }));
    }
  }, []);


  useEffect(() => {
    if (isEditMode || view !== 'form') return;

    const draft = loadDraft(DRAFT_KEY);
    if (draft) {
      if (draft.selectedProveedor) setSelectedProveedor(draft.selectedProveedor);
      if (draft.orden) {
        setOrden(prev => ({
          ...prev,
          ...draft.orden,
          fecha_orden: draft.orden.fecha_orden ? new Date(draft.orden.fecha_orden) : prev.fecha_orden,
          fecha_vencimiento: draft.orden.fecha_vencimiento ? new Date(draft.orden.fecha_vencimiento) : prev.fecha_vencimiento,
        }));
      }
      if (Array.isArray(draft.detalles)) setDetalles(draft.detalles);
    }
  }, [view, isEditMode]);

  // Separate effect for numbering to ensure it's called if needed
  useEffect(() => {
    if (view === 'form' && !isEditMode && !orden.numero) {
      fetchNextNumber();
    }
  }, [view, isEditMode, orden.numero, fetchNextNumber]);

  const handleProveedorChange = (id) => {
    const prov = proveedores.find((p) => p.id === id);
    setSelectedProveedor(prov || null);
  };

  // --- STAGING ROW HANDLERS (New) ---
  const resetStaging = () => {
    // En dealer se CONSERVAN marca y año: normalmente se piden varias líneas
    // de la misma marca al mismo suplidor, y volver a elegirla cada vez estorba.
    setStagingItem(prev => ({
      producto_id: '', codigo: '', descripcion: '', cantidad: 1, unidad: 'UND', precio: 0, descuento_pct: 0, itbis_pct: 0, importe: 0, existencia: 0,
      marca_nombre: isVehicleDealer ? (prev?.marca_nombre || '') : '',
      modelo_nombre: '',
      anio: isVehicleDealer ? (prev?.anio || new Date().getFullYear()) : new Date().getFullYear(),
      color: ''
    }));
    setEditingDetalleId(null);
    setCodigoCargado('');
    // Devolver el foco al campo de código para seguir capturando productos.
    setTimeout(() => {
      document.getElementById('staging-codigo-input')?.focus();
    }, 50);
  };

  const addStagingToDetails = () => {
    if (isVehicleDealer) {
      // Para dealers de vehículos: validar marca y modelo
      if (!stagingItem.marca_nombre || !stagingItem.modelo_nombre) {
        toast({ variant: 'destructive', title: 'Error', description: 'Seleccione marca y modelo.' });
        return;
      }
      // Auto-generar descripcion y codigo basados en marca/modelo/color/año
      const desc = `${stagingItem.marca_nombre} ${stagingItem.modelo_nombre} ${stagingItem.anio || ''} ${stagingItem.color || ''}`.trim().toUpperCase();
      const autoCode = `${stagingItem.marca_nombre}-${stagingItem.modelo_nombre}`.toUpperCase().replace(/\s+/g, '');
      stagingItem.descripcion = desc;
      stagingItem.codigo = autoCode;
      // Sin cantidad la línea entraba con importe 0 (importe = cantidad x precio).
      // Si no se escribió, se pide 1 unidad (queda editable en la tabla).
      if (!(parseFloat(stagingItem.cantidad) > 0)) stagingItem.cantidad = 1;
      if (!(parseFloat(stagingItem.precio) > 0) && Number(infoModelo?.ultimo_costo) > 0) {
        stagingItem.precio = Number(infoModelo.ultimo_costo);
      }
    } else {
      if (!stagingItem.producto_id && !stagingItem.codigo) {
        toast({ variant: 'destructive', title: 'Error', description: 'Seleccione un producto.' });
        return;
      }
    }

    // (08/12/2026) Editando una línea pero con OTRA pieza en la fila amarilla: la
    // línea editada se queda como estaba y la pieza nueva entra aparte, por la
    // regla de repetidos. (Antes la pisaba: así se llenó la ORD-0141 de faroles.)
    const lineaEditada = editingDetalleId ? detalles.find(d => d.id === editingDetalleId) : null;
    // Fuera de edición: se buscó una pieza y luego se tecleó otro código sin
    // Enter (la fila soltó la ficha). Así entraría una línea sin pieza, sin
    // descripción y a costo 0.
    if (!lineaEditada && !isVehicleDealer && codigoCargado && !stagingItem.producto_id
        && String(stagingItem.codigo ?? '').trim()) {
      toast({ variant: 'destructive', title: 'Busca la pieza primero',
        description: `Presiona Enter en el código ${String(stagingItem.codigo).trim()} para cargarla, o la X para soltarla.` });
      return;
    }
    if (editingDetalleId && !lineaEditada) {
      // La línea que estaba en la fila amarilla ya no está (se guardó o se abrió
      // otra orden): lo de la fila entra como línea nueva, no se bota.
      setEditingDetalleId(null);
    } else if (editingDetalleId && !isVehicleDealer && esOtroProducto(lineaEditada, stagingItem)) {
      setEditingDetalleId(null);
      toast({ title: 'Se agrega aparte', description: `La línea ${lineaEditada.codigo} quedó igual. Si querías cambiarla, bórrala con su botón de borrar.` });
    } else if (editingDetalleId) {
      const bloqueo = !isVehicleDealer && bloqueoEdicion(lineaEditada, stagingItem, detalles);
      if (bloqueo) {
        toast({ variant: 'destructive', title: bloqueo.titulo, description: bloqueo.texto });
        return;
      }
      // Mode: editing an existing item in-place
      setDetalles(prev => {
        const updated = prev.map(d => d.id === editingDetalleId ? devolverEdicion(d, stagingItem) : d);
        return calculateAllImportes(updated);
      });
      resetStaging();
      return;
    }

    // Mode: adding new — check duplicates
    if (!isVehicleDealer) {
      const existingIndex = detalles.findIndex(d => esLaMismaPieza(d, stagingItem));
      if (existingIndex >= 0) {
        // Si estaba descartada (fuera de la lista), vuelve a la orden con la
        // cantidad tecleada: el suplidor dijo que sí la tiene.
        const revive = !isDetallePedidoHoy(detalles[existingIndex]);
        setDetalles(prev => {
          const updated = [...prev];
          const linea = updated[existingIndex];
          updated[existingIndex] = revive
            ? { ...linea, cantidad: parseFloat(stagingItem.cantidad) || 1, decision_estado: DECISION_DEFAULT, decision_motivo: null }
            : { ...linea, cantidad: (parseFloat(linea.cantidad) || 0) + (parseFloat(stagingItem.cantidad) || 1) };
          return calculateAllImportes(updated);
        });
        toast(revive
          ? { title: 'Vuelve a la orden', description: `${stagingItem.codigo} estaba descartada; ahora va en el pedido.` }
          : { title: 'Cantidad actualizada', description: `Se sumó la cantidad al producto ${stagingItem.codigo} existente.` });
        resetStaging();
        return;
      }
    }
    setDetalles(prev => calculateAllImportes([...prev, { ...stagingItem, id: Date.now() + Math.random(), decision_estado: DECISION_DEFAULT, decision_motivo: null }]));
    resetStaging();
  };

  // Dealer de vehículos (código único por chasis): al elegir marca+modelo se
  // consulta el stock REAL (unidades sin vender), el último costo pagado y la
  // rotación de 90 días. Antes se contaban las filas de productos que
  // coincidieran por texto — incluidas las YA VENDIDAS — y ni siquiera se
  // llamaba, por eso "Existencia" y "Precio" salían en 0.
  const fetchVehicleStock = useCallback(async (marca, modelo, anio, color) => {
    if (!marca || !modelo) return null;
    try {
      const { data, error } = await supabase.rpc('get_stock_modelo_dealer', {
        p_marca: marca, p_modelo: modelo,
        p_anio: anio ? String(anio) : null, p_color: color || null,
      });
      if (error) return null;
      return data || null;
    } catch { return null; }
  }, []);

  // Consulta el stock del modelo elegido y lo refleja en la fila amarilla.
  const [infoModelo, setInfoModelo] = useState(null); // { unidades, ultimo_costo, vendidas_90d }
  useEffect(() => {
    if (!isVehicleDealer) return;
    const { marca_nombre: ma, modelo_nombre: mo, anio, color } = stagingItem;
    if (!ma || !mo) { setInfoModelo(null); return; }
    let vivo = true;
    const t = setTimeout(async () => {
      const info = await fetchVehicleStock(ma, mo, anio, color);
      if (!vivo) return;
      setInfoModelo(info);
      if (info) {
        setStagingItem(prev => (
          (prev.marca_nombre === ma && prev.modelo_nombre === mo)
            ? {
                ...prev,
                existencia: Number(info.unidades) || 0,
                // Solo sugiere el costo si el usuario no escribió uno.
                precio: Number(prev.precio) > 0 ? prev.precio : (Number(info.ultimo_costo) || 0),
              }
            : prev
        ));
      }
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVehicleDealer, stagingItem.marca_nombre, stagingItem.modelo_nombre, stagingItem.anio, stagingItem.color, fetchVehicleStock]);

  // Compromisos de pago por mes (CxP pendientes): para ver el flujo antes de
  // comprometer una compra nueva a pagarés.
  // Se filtra por el suplidor elegido: si no, se mezclan los saldos iniciales
  // de otros suplidores y aparece como "vencido" deuda que no es de este.
  const [compromisosMes, setCompromisosMes] = useState(null);
  useEffect(() => {
    let vivo = true;
    supabase.rpc('get_compromisos_cxp_mensual', {
      p_meses: 8,
      p_suplidor_id: selectedProveedor?.id || null,
    }).then(({ data, error }) => {
      if (vivo && !error) setCompromisosMes(data || null);
    });
    return () => { vivo = false; };
  }, [selectedProveedor?.id]);

  // Tasa del día: la orden se digita en RD$, pero los compromisos de un
  // suplidor que factura en US$ se muestran en dólares. Sirve para sumar el
  // pagaré proyectado de esta orden a los meses que ya están comprometidos.
  const [tasaDiaOC, setTasaDiaOC] = useState(0);
  useEffect(() => {
    let vivo = true;
    supabase.rpc('get_tasa_dia').then(({ data }) => {
      if (vivo && Number(data) > 0) setTasaDiaOC(Number(data));
    });
    return () => { vivo = false; };
  }, []);

  // Marcas y modelos que vende el suplidor elegido (dealer de vehículos).
  const [catalogoSuplidor, setCatalogoSuplidor] = useState(null); // { marcas:[], modelos:[] }
  useEffect(() => {
    if (!isVehicleDealer || !selectedProveedor?.id) { setCatalogoSuplidor(null); return; }
    let vivo = true;
    supabase.rpc('get_marcas_modelos_suplidor', { p_suplidor_id: selectedProveedor.id })
      .then(({ data, error }) => {
        if (!vivo || error) return;
        const marcas = data?.marcas || [];
        const modelos = data?.modelos || [];
        // Solo se filtra si el suplidor tiene historial; si no, se deja el
        // catálogo completo para no dejar al usuario sin opciones.
        setCatalogoSuplidor((marcas.length || modelos.length) ? { marcas, modelos } : null);
        // Deja lista la marca del suplidor (la única, o la primera) para no
        // tener que elegirla en cada línea.
        if (marcas.length) {
          setStagingItem(prev => (prev.marca_nombre ? prev : { ...prev, marca_nombre: [...marcas].sort()[0] }));
        }
      });
    return () => { vivo = false; };
  }, [isVehicleDealer, selectedProveedor?.id]);

  const handleSelectProduct = (product) => {
    // (08/12/2026) Editando una línea y eligiendo OTRA pieza: sin el descuento ni
    // la unidad de ESA línea (se agrega aparte). Fuera de edición se respeta lo
    // que se haya escrito en la fila amarilla.
    const editada = editingDetalleId ? detalles.find(d => d.id === editingDetalleId) : null;
    const otraPieza = !!editada && esOtroProducto(editada, { producto_id: product.id });
    // Y si se volvió a buscar la MISMA pieza de la línea editada, vuelven los
    // valores de LA LÍNEA (cantidad, precio, descuento, unidad), no 1 y el costo
    // del catálogo. Una línea sin ficha (Suplidor Virtual) completada con su pieza
    // conserva la cantidad que pedía.
    const laMismaDeLaLinea = !!editada?.producto_id && String(editada.producto_id) === String(product.id);
    const lineaSinFicha = !!editada && !editada.producto_id;
    setCodigoCargado(product.codigo || '');
    setStagingItem({
      ...stagingItem,
      ...(otraPieza ? { descuento_pct: 0, unidad: 'UND' } : {}),
      ...(laMismaDeLaLinea ? { descuento_pct: editada.descuento_pct, unidad: editada.unidad } : {}),
      producto_id: product.id,
      codigo: product.codigo,
      descripcion: product.descripcion,
      precio: laMismaDeLaLinea ? editada.precio : (product.costo || product.precio || 0),
      itbis_pct: product.itbis_pct || 0,
      cantidad: laMismaDeLaLinea ? (editada.cantidad || 1)
        : (lineaSinFicha ? (Number(editada.cantidad) || 1) : 1),
      existencia: product.existencia ?? 0
    });
    setIsSearchModalOpen(false);
  };

  // Busca un producto por código exacto y lo carga al staging.
  // Si no encuentra coincidencia exacta, abre el modal de búsqueda.
  const lookupProductByCode = async (codigo) => {
    const code = (codigo || '').trim();
    if (!code) return;
    try {
      const { data, error } = await supabase
        .from('productos')
        .select('id, codigo, descripcion, costo, precio, itbis_pct')
        // (08/12/2026) _ y % son comodines en ilike: «AB_1» traía cualquier
        // «ABX1». Se escapan, y con orden fijo para que no salga uno al azar.
        .ilike('codigo', code.replace(/[\\%_]/g, (c) => `\\${c}`))
        // Las inactivas (fusionadas) conservan su código viejo: no se piden. Y solo
        // las de ESTA empresa (la hermana puede verse y tener el mismo código).
        .eq('activo', true)
        .eq('tenant_id', tenantId)
        .order('codigo')
        .order('id')
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        // Obtener existencia real desde la RPC (productos no almacena existencia).
        const { data: stockVal } = await supabase.rpc('get_stock_actual', { producto_uuid: data.id });
        handleSelectProduct({ ...data, existencia: stockVal || 0 });
        // Mover foco al campo de cantidad después de cargar
        setTimeout(() => {
          document.getElementById('staging-cantidad-input')?.focus();
        }, 50);
      } else {
        toast({ variant: 'destructive', title: 'Producto no encontrado', description: `No hay un producto activo con código "${code}" en esta empresa.` });
      }
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error', description: err.message || 'No se pudo buscar el producto.' });
    }
  };

  // --- ACTIONS ---
  const handleNew = () => {
    clearDraft(DRAFT_KEY);
    setSelectedProveedor(null);
    setOrden({
      numero: '',
      fecha_orden: getCurrentDateInTimeZone(),
      fecha_vencimiento: addDays(getCurrentDateInTimeZone(), 30),
      notas: '',
      aplicar_itbis: true,
      itbis_incluido: true,
      direccion_entrega: '',
    });
    setDetalles([]);
    resetStaging();
    setIsEditMode(false);
    setView('form');
  };

  const addProductToOrder = (product) => {
    // Verificar duplicados por producto_id O por código
    if (detalles.find((d) => esLaMismaPieza(d, { producto_id: product.id, codigo: product.codigo }))) {
      toast({ title: 'Producto ya agregado', description: 'Este producto ya se encuentra en la orden.' });
      return;
    }
    const itbisPct = product.itbis_pct || 0;
    const precio = product.costo || product.precio || 0;

    const newDetalle = {
      id: Date.now(),
      producto_id: product.id,
      codigo: product.codigo,
      descripcion: product.descripcion,
      cantidad: 1,
      sugerida: 1,
      unidad: 'UND',
      precio,
      descuento_pct: 0,
      itbis_pct: itbisPct,
      importe: 0,
      existencia: product.existencia ?? 0,
      decision_estado: DECISION_DEFAULT,
      decision_motivo: null,
    };

    setDetalles((prev) => calculateAllImportes([...prev, newDetalle]));
  };

  const calculateImporte = (detalle) =>
    desgloseLinea(detalle, orden.aplicar_itbis, orden.itbis_incluido).importe;

  const calculateAllImportes = (list) => list.map((d) => ({ ...d, importe: calculateImporte(d) }));

  // Si se edita cantidad, sincronizo sugerida (manejamos un solo nÃºmero visible)
  const handleUpdateDetalle = (id, field, value) => {
    setDetalles((prev) => {
      const updated = prev.map((d) => {
        if (d.id !== id) return d;
        const patch = { ...d, [field]: value };
        if (field === 'cantidad') patch.sugerida = value;
        return patch;
      });
      return calculateAllImportes(updated);
    });
  };

  const handleDecisionDetalle = (id, decision) => {
    const option = DECISION_OPTIONS[decision] ? decision : DECISION_DEFAULT;
    setDetalles((prev) => calculateAllImportes(prev.map((d) => (
      d.id === id
        ? {
            ...d,
            decision_estado: option,
            decision_motivo: (option === DECISION_DEFAULT || option === 'pedido') ? null : DECISION_OPTIONS[option].label,
          }
        : d
    ))));
    if (!isDetallePedidoHoy({ decision_estado: option }) && !verDescartadas) {
      toast({
        title: 'Sale de la lista',
        description: `Queda grabada como "${DECISION_OPTIONS[option].short}". Abajo puedes verla si te equivocaste.`,
        duration: 2500,
      });
    }
  };

  const removeDetalle = (id) => {
    setDetalles((prev) => prev.filter((d) => d.id !== id));
    soltarEdicionDe(id);
  };

  // (08/12/2026) La línea que estaba en la fila amarilla se borró: se suelta. Si no,
  // el siguiente Ok "editaba" una línea que ya no existe y botaba lo cargado. Si en
  // la fila ya había OTRA pieza (sin Ok todavía), se queda ahí para agregarla.
  const soltarEdicionDe = (id) => {
    if (id !== editingDetalleId) return;
    if (esOtroProducto(detalles.find(d => d.id === id), stagingItem)) setEditingDetalleId(null);
    else resetStaging();
  };

  const handleNoSuplidoDetalle = async (detalle) => {
    if (!detalle?.id) return;
    if (!confirm(`Marcar ${detalle.codigo || ''} como no suplido?\n\nDejara de contar como mercancia en camino y podra recomendarse nuevamente.`)) return;

    try {
      const { error } = await supabase.rpc('cancelar_linea_orden_compra_no_suplida', {
        p_detalle_id: detalle.id,
      });

      if (error) throw error;

      setDetalles((prev) => prev.filter((d) => d.id !== detalle.id));
      soltarEdicionDe(detalle.id);
      toast({
        title: 'Linea marcada como no suplida',
        description: 'Ya no cuenta como mercancia en camino y podra volver a recomendarse.',
      });
      fetchOrders();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'No se pudo cancelar la linea',
        description: error.message || 'Verifica que la migracion SQL este aplicada.',
      });
    }
  };

  const handleEditDetalle = (detalle) => {
    // If there's already an item being edited, commit it back first
    // >>> TAMBIEN LAS QUE NO TIENEN PRODUCTO <<<
    // Pedia producto_id para devolver el cambio, y hay dos clases de linea que
    // no lo tienen: las del Suplidor Virtual (piezas anotadas a mano, sin
    // catalogar) y las del dealer de vehiculos antes de grabar (el producto
    // por chasis se crea al guardar la orden). En esas, editar y pasar a otra
    // linea sin dar Ok tiraba el cambio sin decir nada. Lo que hace falta no
    // es el producto, es que la fila amarilla traiga algo que devolver: si
    // esta vacia no se pisa nada.
    const hayQueDevolver = !!(stagingItem.producto_id || stagingItem.codigo || stagingItem.descripcion);
    // (08/12/2026) Si en la fila amarilla se escribió OTRO producto, no se devuelve:
    // pisaría la línea editada con esa pieza (así se llenó la ORD-0141 de faroles).
    // Tampoco se cambia de línea: se perdería sin aviso lo que se cargó. Primero Ok
    // (entra aparte) o la X (se descarta).
    const otroProducto = !isVehicleDealer
      && esOtroProducto(detalles.find(d => d.id === editingDetalleId), stagingItem);
    // Sin editar nada, pero con una pieza buscada y sin Ok: tampoco se pierde.
    const piezaSinAgregar = !editingDetalleId && !isVehicleDealer && !!stagingItem.producto_id;
    if ((editingDetalleId && otroProducto) || piezaSinAgregar) {
      toast({ variant: 'destructive', title: 'Tienes otra pieza en la fila amarilla',
        description: `${String(stagingItem.codigo || '').trim()}: dale Ok para agregarla, o la X para descartarla, antes de editar una línea.` });
      return;
    }
    const bloqueo = editingDetalleId && hayQueDevolver && !isVehicleDealer
      && bloqueoEdicion(detalles.find(d => d.id === editingDetalleId), stagingItem, detalles);
    if (bloqueo) {
      toast({ variant: 'destructive', title: bloqueo.titulo, description: bloqueo.texto });
      return;
    }
    if (editingDetalleId && hayQueDevolver && !otroProducto) {
      setDetalles(prev => {
        const updated = prev.map(d => d.id === editingDetalleId ? devolverEdicion(d, stagingItem) : d);
        return calculateAllImportes(updated);
      });
    }

    // Copy to staging for editing — item stays in the list
    setEditingDetalleId(detalle.id);
    setCodigoCargado(detalle.codigo || '');
    setStagingItem({
      producto_id: detalle.producto_id,
      codigo: detalle.codigo,
      descripcion: detalle.descripcion,
      cantidad: detalle.cantidad,
      unidad: detalle.unidad,
      precio: detalle.precio,
      descuento_pct: detalle.descuento_pct,
      itbis_pct: detalle.itbis_pct,
      importe: detalle.importe,
      existencia: detalle.existencia ?? 0,
      // Datos del vehículo: sin esto, al editar una línea del dealer subían
      // vacíos marca/modelo/año/color y se perdían al volver a dar Ok.
      marca_nombre: detalle.marca_nombre || '',
      modelo_nombre: detalle.modelo_nombre || '',
      anio: detalle.anio || new Date().getFullYear(),
      color: detalle.color || ''
    });
  };

  const handleEditOrder = async (orderId) => {
    setIsLoadingList(true);
    try {
      // 1. Fetch complete order
      const { data: orderData, error: orderError } = await supabase
        .from('ordenes_compra')
        .select('*, proveedores(*)')
        .eq('id', orderId)
        .single();

      if (orderError) throw orderError;

      // 2. Fetch details
      const { data: detailsData, error: detailsError } = await supabase
        .from('ordenes_compra_detalle')
        .select('*')
        .eq('orden_compra_id', orderId);

      // 3. Enrich details with current product stock (existencia)
      let enhancedDetails = detailsData;
      let desactivadosOmitidos = 0;
      let repuestosOmitidos = 0;
      if (detailsData.length > 0) {
        // Traer estado activo + minimo de los productos (una sola consulta)
        const prodIds = [...new Set(detailsData.map(d => d.producto_id).filter(Boolean))];
        const prodMap = {};
        if (prodIds.length > 0) {
          const { data: prodRows } = await supabase
            .from('productos')
            .select('id, activo, min_stock')
            .in('id', prodIds);
          (prodRows || []).forEach(p => { prodMap[p.id] = p; });
        }
        enhancedDetails = await Promise.all(detailsData.map(async (detail) => {
          // Call the same function the product search modal uses internally
          const { data: stockVal } = await supabase.rpc('get_stock_actual', { producto_uuid: detail.producto_id });
          return {
            ...detail,
            decision_estado: detail.decision_estado || DECISION_DEFAULT,
            decision_motivo: detail.decision_motivo || null,
            existencia: stockVal || 0,
            _activo: detail.producto_id ? (prodMap[detail.producto_id]?.activo !== false) : true,
            _min_stock: detail.producto_id ? Number(prodMap[detail.producto_id]?.min_stock || 0) : 0,
          };
        }));
        // Omitir productos desactivados (descontinuados / con código nuevo): no
        // deben quedar en el borrador aunque una carga vieja los haya metido.
        const antes = enhancedDetails.length;
        enhancedDetails = enhancedDetails.filter(d => d._activo);
        desactivadosOmitidos = antes - enhancedDetails.length;
        // En TODO borrador Pendiente, quitar tambien las lineas YA REPUESTAS:
        // los borradores acumulan lineas historicas y si el producto llego por
        // otra compra queda pidiendo de mas (misma regla inversa del auto-envio
        // de ventas: se necesita si existencia <= minimo, o <= 0 sin minimo).
        // Ordenes ya Enviadas/Recibidas no se tocan.
        const esBorradorPendiente = (orderData.estado || 'Pendiente') === 'Pendiente';
        if (esBorradorPendiente) {
          const antes2 = enhancedDetails.length;
          enhancedDetails = enhancedDetails.filter(d => {
            if (!d.producto_id) return true;
            const min = d._min_stock;
            const exist = Number(d.existencia) || 0;
            const necesita = min > 0 ? exist <= min : exist <= 0;
            return necesita;
          });
          repuestosOmitidos = antes2 - enhancedDetails.length;
        }
      }

      // 4. Set states
      setSelectedProveedor(orderData.proveedores);
      setOrden({
        ...orderData,
        numero: orderData.numero || '',
        notas: orderData.notas || '',
        direccion_entrega: orderData.direccion_entrega || '',
        fecha_orden: orderData.fecha_orden ? new Date(orderData.fecha_orden + 'T00:00:00') : new Date(),
        fecha_vencimiento: orderData.fecha_vencimiento ? new Date(orderData.fecha_vencimiento + 'T00:00:00') : new Date()
      });
      setDetalles(enhancedDetails.map(d => ({
        ...d,
        id: d.id || Date.now() + Math.random(),
        decision_estado: d.decision_estado || DECISION_DEFAULT,
        decision_motivo: d.decision_motivo || null,
      })));

      setIsEditMode(true);
      setView('form');
      if (desactivadosOmitidos > 0 || repuestosOmitidos > 0) {
        const partes = [];
        if (desactivadosOmitidos > 0) partes.push(`${desactivadosOmitidos} desactivado(s)`);
        if (repuestosOmitidos > 0) partes.push(`${repuestosOmitidos} ya repuesto(s) (tienen stock suficiente)`);
        toast({
          title: 'Orden depurada al cargar',
          description: `Se quitaron: ${partes.join(' y ')}. Grábela para guardar la orden limpia.`,
        });
      }
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo cargar la orden para editar.' });
    } finally {
      setIsLoadingList(false);
    }
  };

  const handleDeleteOrder = async (orderId) => {
    if (!confirm('¿Está seguro de que desea eliminar esta orden de compra?')) return;

    setIsLoadingList(true);
    try {
      // Deleting details first due to FK
      await supabase.from('ordenes_compra_detalle').delete().eq('orden_compra_id', orderId);
      const { error } = await supabase.from('ordenes_compra').delete().eq('id', orderId);

      if (error) throw error;

      toast({ title: 'Éxito', description: 'Orden eliminada correctamente.' });
      setOrders(prev => prev.filter(o => o.id !== orderId));
      if (selectedOrderID === orderId) setSelectedOrderID(null);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo eliminar la orden.' });
    } finally {
      setIsLoadingList(false);
    }
  };

  const handleProcessToCompra = async () => {
    const selected = orders.find(o => o.id === selectedOrderID);
    if (!selected) return;

    try {
      setIsLoadingList(true);
      // Fetch fresh details for the transfer
      let { data: detailsData, error: detailsError } = await supabase
        .from('ordenes_compra_detalle')
        .select('*')
        .eq('orden_compra_id', selectedOrderID)
        .neq('estado_linea', 'recibida');

      if (
        detailsError
        && (detailsError.message?.includes('estado_linea') || detailsError.code === 'PGRST204')
      ) {
        const legacyResult = await supabase
          .from('ordenes_compra_detalle')
          .select('*')
          .eq('orden_compra_id', selectedOrderID);
        detailsData = legacyResult.data;
        detailsError = legacyResult.error;
      }

      if (detailsError) throw detailsError;

      const detallesPendientes = (detailsData || [])
        .map((detail) => ({
          ...detail,
          cantidad: Number(detail.cantidad_pendiente ?? detail.cantidad ?? 0),
        }))
        .filter((detail) => Number(detail.cantidad || 0) > 0);

      if (detallesPendientes.length === 0) {
        toast({ title: 'Orden completa', description: 'Esta orden no tiene articulos pendientes de recibir.' });
        return;
      }

      // We pass the data through context and open panel
      setOrdenParaFacturar({
        orderData: selected,
        details: detallesPendientes
      });

      openPanel('compras');
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo procesar la orden para facturar.' });
    } finally {
      setIsLoadingList(false);
    }
  };

  const handleConfirmarEnviada = async () => {
    const selected = orders.find(o => o.id === selectedOrderID);
    if (!selected) return;
    if (!confirm(`Confirmar que la orden ${selected.numero || ''} fue enviada al suplidor?\n\nDesde este momento contara como mercancia en camino.`)) return;

    setIsLoadingList(true);
    try {
      const { error } = await supabase.rpc('confirmar_orden_compra_enviada', {
        p_orden_id: selectedOrderID,
      });
      if (error) throw error;

      toast({
        title: 'Pedido enviado al suplidor',
        description: 'La orden ahora cuenta como mercancia solicitada pendiente de recibir.',
      });
      await fetchOrders();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'No se pudo confirmar',
        description: error.message || 'Verifica que la migracion de estados este aplicada.',
      });
    } finally {
      setIsLoadingList(false);
    }
  };

  const handleReorganizarPorSuplidor = async () => {
    if (!confirm(
      'Esto va a revisar TODAS las ordenes Pendiente y mover cada producto a la orden de su suplidor correcto.\n\n' +
      'Si el suplidor correcto no tiene orden Pendiente, se creara una nueva.\n\n' +
      '¿Continuar?'
    )) return;

    setIsLoadingList(true);
    try {
      const { data, error } = await supabase.rpc('reorganizar_ordenes_pendientes_por_suplidor');
      if (error) throw error;

      const movidas = data?.lineas_movidas || 0;
      if (movidas === 0) {
        toast({
          title: '✓ Todo en orden',
          description: 'No se encontraron lineas mal asignadas.',
        });
      } else {
        toast({
          title: '🔀 Reorganizacion completa',
          description: `${movidas} linea(s) movida(s) a sus suplidores correctos.`,
          duration: 6000,
        });
        await fetchOrders();
      }
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo reorganizar las ordenes.',
      });
    } finally {
      setIsLoadingList(false);
    }
  };

  useEffect(() => {
    setDetalles((prev) => calculateAllImportes(prev));
  }, [orden.aplicar_itbis, orden.itbis_incluido]);

  const draftData = useMemo(() => ({
    selectedProveedor,
    orden: {
      ...orden,
      fecha_orden: orden.fecha_orden instanceof Date ? orden.fecha_orden.toISOString() : orden.fecha_orden,
      fecha_vencimiento: orden.fecha_vencimiento instanceof Date ? orden.fecha_vencimiento.toISOString() : orden.fecha_vencimiento,
    },
    detalles,
  }), [selectedProveedor, orden, detalles]);

  useAutoDraft(DRAFT_KEY, draftData, 400);
  const totals = useMemo(() => {
    let total_exento = 0;
    let total_gravado = 0;
    let descuento_total = 0;
    let itbis_total = 0;

    detalles.forEach((d) => {
      if (!isDetallePedidoHoy(d)) return;
      const cantidad = parseFloat(d.cantidad) || 0;
      const precio = parseFloat(d.precio) || 0;
      const descPct = (parseFloat(d.descuento_pct) || 0) / 100;
      const itbisPct = normalizeTaxRate(d.itbis_pct);

      const subtotal = cantidad * precio;
      const descMonto = subtotal * descPct;
      const base = subtotal - descMonto;

      descuento_total += descMonto;

      const g = desgloseLinea(d, orden.aplicar_itbis, orden.itbis_incluido);
      if (itbisPct > 0 && orden.aplicar_itbis) {
        total_gravado += g.base;
        itbis_total += g.itbis;
      } else {
        total_exento += g.base;
      }
    });

    const total_orden = total_gravado + total_exento + itbis_total;
    return { total_exento, total_gravado, descuento_total, itbis_total, total_orden };
  }, [detalles, orden.aplicar_itbis, orden.itbis_incluido]);

  const decisionTotals = useMemo(() => {
    return detalles.reduce((acc, d) => {
      const decision = d.decision_estado || DECISION_DEFAULT;
      const amount = Number(d.importe || calculateImporte(d) || 0);
      acc.total_sugerido += amount;
      if (decision === DECISION_DEFAULT) {
        acc.pedir_hoy += amount;
        acc.count_pedir += 1;
      } else {
        acc.excluido += amount;
        acc.count_excluido += 1;
        acc.byDecision[decision] = (acc.byDecision[decision] || 0) + amount;
      }
      return acc;
    }, {
      total_sugerido: 0,
      pedir_hoy: 0,
      excluido: 0,
      count_pedir: 0,
      count_excluido: 0,
      byDecision: {},
    });
  }, [detalles, orden.aplicar_itbis]);

  // ── "Ver producto" desde el clic derecho: Información de la Mercancía ──
  // Mismo patrón probado de EtiquetasMasivasPage (carga completa + guardado
  // con presentaciones + ajuste real de existencia Entrada/Salida).
  const abrirProductoDesdeOrden = async (detalle) => {
    try {
      let productId = detalle.producto_id;
      if (!productId && detalle.codigo) {
        const { data: byCode } = await supabase
          .from('productos').select('id').eq('codigo', detalle.codigo).limit(1).maybeSingle();
        productId = byCode?.id;
      }
      if (!productId) {
        toast({ variant: 'destructive', title: 'Producto no encontrado', description: `No existe una mercancía con el código ${detalle.codigo}.` });
        return;
      }
      const { data, error } = await supabase
        .from('productos')
        .select('*, presentaciones(*), tipo:tipos_producto(id, nombre), marca:marcas(id, nombre), modelo:modelos(id, nombre), suplidor:proveedores(id, nombre)')
        .eq('id', productId)
        .single();
      if (error) throw error;
      const { data: stockData } = await supabase.rpc('get_stock_actual', { producto_uuid: productId });
      setProdEditando({
        ...data,
        tipo_id: data.tipo?.id?.toString() || data.tipo_id?.toString() || '',
        marca_id: data.marca?.id?.toString() || data.marca_id?.toString() || '',
        modelos_ids: data.modelos_ids || (data.modelo_id ? [data.modelo_id] : []),
        suplidor_id: data.suplidor?.id?.toString() || data.suplidor_id?.toString() || '',
        existencia: stockData || 0,
      });
      setProdModalOpen(true);
    } catch (err) {
      toast({ variant: 'destructive', title: 'No se pudo abrir la mercancía', description: err.message });
    }
  };

  const handleSaveProductoOrden = async (productData, presentations) => {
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
      let deleteQuery = supabase.from('presentaciones').delete().eq('producto_id', savedProduct.id);
      if (keepIds.length > 0) deleteQuery = deleteQuery.not('id', 'in', `(${keepIds.join(',')})`);
      await deleteQuery;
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
      const currentExistencia = prodEditando?.existencia || 0;
      const diff = parseFloat(existencia || 0) - parseFloat(currentExistencia);
      if (Math.abs(diff) > 0.001) {
        const { data: alms } = await supabase.from('almacenes').select('id').limit(1);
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
              referencia: 'AJUSTE DESDE ORDEN DE COMPRA',
              concepto: diff > 0 ? 'AJUSTE DE INVENTARIO' : 'AJUSTE DE SALIDA',
              almacen_id: almacenId,
              notas: `Ajuste desde Orden de Compra, producto ${savedProduct.codigo}`,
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

      // Refrescar la línea de la orden con existencia/descripcion nuevas
      const { data: stockNuevo } = await supabase.rpc('get_stock_actual', { producto_uuid: savedProduct.id });
      setDetalles(prev => prev.map(d => (
        d.producto_id === savedProduct.id
          ? { ...d, descripcion: savedProduct.descripcion, existencia: stockNuevo ?? d.existencia }
          : d
      )));

      setProdModalOpen(false);
      setProdEditando(null);
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error al guardar', description: err.message });
    }
  };

  // Los pendientes del Suplidor Virtual entran como líneas normales de la orden.
  // Van sin producto_id a propósito: son piezas que ni siquiera existen en el
  // catálogo (por eso se anotaron a mano). El precio queda en 0 para que se
  // escriba el que dé el suplidor.
  // `confirmado`: el suplidor dijo que lo tiene → entra como Pedido ✓.
  const agregarPendientesVirtuales = (lista, { confirmado = false } = {}) => {
    const nuevos = (lista || []).map((it) => ({
      id: Date.now() + Math.random(),
      producto_id: it.producto_id || null,
      codigo: it.codigo || '',
      descripcion: String(it.descripcion || '').toUpperCase(),
      cantidad: Number(it.cantidad_sugerida) > 0 ? Number(it.cantidad_sugerida) : 1,
      unidad: 'UND',
      precio: Number(it.precio_referencia) || 0,
      descuento_pct: 0,
      itbis_pct: 0,
      importe: 0,
      existencia: 0,
      decision_estado: confirmado ? 'pedido' : DECISION_DEFAULT,
      decision_motivo: null,
      _sv_item_id: it.id,        // para amarrarlo al grabar
    }));
    if (!nuevos.length) return;
    setDetalles(prev => calculateAllImportes([...prev, ...nuevos]));
  };

  const handleOrdenAutomatica = async () => {
    if (!selectedProveedor) {
      toast({
        variant: 'destructive',
        title: 'Seleccione un suplidor',
        description: 'Debe seleccionar un suplidor para generar una orden automática.',
      });
      return;
    }
    setIsGenerating(true);

    // DEALER DE VEHÍCULOS: la orden automática normal (productos bajo el stock
    // mínimo del suplidor) no aplica — cada moto es un producto ÚNICO por
    // chasis, se vende una vez y nunca se repone, así que no tiene "mínimo".
    // Aquí se sugiere por MODELO según la rotación real de los últimos 90 días.
    if (isVehicleDealer) {
      const { data: sug, error: sugErr } = await supabase.rpc('get_orden_automatica_dealer', {
        p_suplidor_id: selectedProveedor.id,
        p_dias: 30,
      });
      setIsGenerating(false);
      if (sugErr) {
        toast({ variant: 'destructive', title: 'Error', description: `No se pudo calcular la sugerencia. ${sugErr.message || ''}` });
        return;
      }
      const filas = (sug || []).filter(r => Number(r.sugerido) > 0);
      if (filas.length === 0) {
        const top = (sug || []).slice(0, 3)
          .map(r => `${r.modelo}: ${Number(r.stock)} en stock, ${Number(r.vendidas_90d)} vendidas 90d`)
          .join(' · ');
        toast({
          title: 'No hay que pedir por ahora',
          description: top ? `El inventario cubre la rotación. ${top}` : 'El inventario cubre la rotación de este suplidor.',
        });
        return;
      }
      const anio = new Date().getFullYear();
      setDetalles(prev => calculateAllImportes([
        ...prev,
        ...filas.map(r => ({
          id: Date.now() + Math.random(),
          producto_id: '', codigo: `${r.marca}-${r.modelo}`.toUpperCase().replace(/\s+/g, ''),
          descripcion: `${r.marca} ${r.modelo} ${anio}`.toUpperCase(),
          marca_nombre: r.marca, modelo_nombre: r.modelo, anio, color: '',
          cantidad: Number(r.sugerido), unidad: 'UND',
          precio: Number(r.costo) || 0, descuento_pct: 0, itbis_pct: 0, importe: 0,
          existencia: Number(r.stock) || 0,
          decision_estado: DECISION_DEFAULT, decision_motivo: null,
        })),
      ]));
      toast({
        title: `${filas.length} modelo${filas.length !== 1 ? 's' : ''} sugerido${filas.length !== 1 ? 's' : ''}`,
        description: `Según la rotación de 90 días, para cubrir 30 días de venta.`,
      });
      return;
    }

    // Intentar v2 primero (con conciencia de grupos), fallback al v1 si no existe
    let data, error;
    let usedV2 = false;
    try {
      const v2Res = await supabase.rpc('get_productos_para_orden_automatica_v2', {
        p_suplidor_id: selectedProveedor.id,
      });
      if (!v2Res.error) {
        data = v2Res.data;
        usedV2 = true;
      } else {
        throw v2Res.error;
      }
    } catch (_) {
      const v1Res = await supabase.rpc('get_productos_para_orden_automatica', {
        p_suplidor_id: selectedProveedor.id,
      });
      data = v1Res.data;
      error = v1Res.error;
    }
    setIsGenerating(false);

    if (error) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: `No se pudieron obtener los productos bajo stock. ${error.code === '57014' ? 'El cálculo tardó demasiado (timeout) — reintenta.' : (error.message || '')}`,
      });
      return;
    }
    if (!data || data.length === 0) {
      toast({ title: 'Sin productos', description: 'No hay productos bajo el stock mínimo para este suplidor.' });
      return;
    }

    // Deduplicar resultados de la RPC (puede devolver el mismo producto más de una vez)
    const uniqueData = data.filter((p, index, self) =>
      index === self.findIndex(x => x.id === p.id)
    );

    // Contadores de ajustes por grupos
    let ajustesAumentados = 0;
    let ajustesReducidos = 0;
    let ajustesEliminados = 0;

    const newDetalles = uniqueData
      .filter(p => !detalles.find(d => d.producto_id === p.id || d.codigo === p.codigo))
      .map((p) => {
        const sugeridaOriginal = p.cantidad_sugerida || Math.max(1, Math.ceil((p.max_stock || p.min_stock || 0) - (p.existencia || 0)));
        // En v2: usar cantidad_ajustada si vino, sino la sugerida normal
        const cantidadFinal = (usedV2 && p.cantidad_ajustada !== null && p.cantidad_ajustada !== undefined)
          ? p.cantidad_ajustada
          : sugeridaOriginal;
        // Contar ajustes
        if (usedV2 && p.razon_ajuste) {
          if (cantidadFinal === 0) ajustesEliminados++;
          else if (cantidadFinal > sugeridaOriginal) ajustesAumentados++;
          else if (cantidadFinal < sugeridaOriginal) ajustesReducidos++;
        }
        return {
          id: Date.now() + Math.random(),
          producto_id: p.id,
          codigo: p.codigo,
          descripcion: p.descripcion,
          cantidad: cantidadFinal,
          sugerida: sugeridaOriginal,
          unidad: 'UND',
          precio: p.costo || p.precio || 0,
          descuento_pct: 0,
          itbis_pct: p.itbis_pct || 0,
          importe: 0,
          existencia: p.existencia ?? 0,
          decision_estado: DECISION_DEFAULT,
          decision_motivo: null,
          // Metadata de grupo (si v2)
          _grupo_id: p.grupo_id || null,
          _grupo_nombre: p.grupo_nombre || null,
          _es_preferido: p.es_preferido,
          _razon_ajuste: p.razon_ajuste || null,
          _cantidad_original: sugeridaOriginal,
        };
      })
      .filter(d => d.cantidad > 0);  // No mostrar las que el sistema decidio NO comprar

    setDetalles(prev => calculateAllImportes([...prev, ...newDetalles]));

    const totalVentas90d = uniqueData.reduce((sum, p) => sum + (p.ventas_90d || 0), 0);

    // Toast con resumen de ajustes
    let desc = `${newDetalles.length} productos agregados. Ventas 90d: ${totalVentas90d} und.`;
    if (usedV2 && (ajustesAumentados + ajustesReducidos + ajustesEliminados) > 0) {
      desc += `\n🔗 Ajustes por grupos: ${ajustesAumentados} aumentados, ${ajustesReducidos} reducidos, ${ajustesEliminados} eliminados (preferido cubre).`;
    }
    toast({ title: 'Orden Automática Generada', description: desc, duration: 7000 });
  };

  // Calcula el monto de compra sugerido (lo urgente) para el aviso junto a los botones.
  useEffect(() => {
    let cancel = false;
    const calc = async () => {
      const conProd = (detalles || []).filter(d => d.producto_id && isDetallePedidoHoy(d));
      if (!mostrarInteligente || !selectedProveedor?.id || !tenantId || conProd.length === 0) {
        setSugerenciaCompra(null);
        setPrioridadMap({});
        setAnalisisItems([]);
        setPresData(null);
        setAsesor(null);
        return;
      }
      try {
        // FUENTE UNICA: si hay suplidor seleccionado, usamos el RPC
        // por-suplidor (con share automatico segun movimiento 90d).
        // Si no, usamos el total del tenant.
        const presPromise = selectedProveedor?.id
          ? supabase.rpc('get_presupuesto_suplidor_auto', { p_suplidor_id: selectedProveedor.id })
          : supabase.rpc('get_presupuesto_compras_v2');

        const [presRes, analisis] = await Promise.all([
          presPromise,
          analizarOrdenActual(conProd),
        ]);
        const presRaw = presRes.data || {};
        // Normalizamos para que las cards y el gate usen el mismo shape:
        const esPorSuplidor = !!presRaw.suplidor_id;
        const presV2 = esPorSuplidor
          ? {
              modo:                    presRaw.modo_distribucion,   // 'manual' | 'auto_movimiento' | 'auto_minimo'
              monto_base_mensual:      presRaw.presupuesto_suplidor,
              comprado_mes:            presRaw.comprado_suplidor,
              disponible:              presRaw.disponible_suplidor,
              color:                   presRaw.color,
              salud:                   presRaw.color === 'rojo' ? 'agotado' : presRaw.color === 'amarillo' ? 'limite_cerca' : 'sano',
              factor_salud:            presRaw.presupuesto_total_json?.factor_salud,
              ratio_cxp_ventas:        presRaw.presupuesto_total_json?.ratio_cxp_ventas,
              legacy_calculo:          presRaw.presupuesto_total_json?.legacy_calculo,
              // datos extra del suplidor:
              share_pct:               presRaw.share_pct,
              presupuesto_total:       presRaw.presupuesto_total,
              modo_distribucion:       presRaw.modo_distribucion,
              // payment-driven (v3):
              deuda_suplidor:          presRaw.deuda_suplidor,
              pagos_suplidor_30d:      presRaw.pagos_suplidor_30d,
              fondo_liberado:          presRaw.fondo_liberado,
              factor_recuperacion:     presRaw.factor_recuperacion,
            }
          : presRaw;
        const map = {};
        for (const it of analisis.items || []) map[it.producto_id] = it.urgencia;
        // Mantenemos presData para el asesor IA (necesita formato v1)
        const presParaAsesor = {
          presupuesto_sugerido: Number(presV2.monto_base_mensual || 0),
          ventas_recientes: Number(presV2.legacy_calculo?.ventas_recientes || 0),
          cxp_pendiente: Number(presV2.legacy_calculo?.cxp_pendiente || 0),
          cxc_pendiente: Number(presV2.legacy_calculo?.cxc_pendiente || 0),
          salud_caja: presV2.legacy_calculo?.salud_caja || presV2.salud,
          factor_reinversion: Number(presV2.legacy_calculo?.factor_reinversion || 0),
          dias: 30,
        };
        if (!cancel) {
          setPrioridadMap(map);
          setAnalisisItems(analisis.items || []);
          setPresData(presParaAsesor);
          setAsesor(null);
        }
        if (!cancel) setSugerenciaCompra({
          totalOrden: analisis.totalOrden,
          totalUrgente: analisis.totalUrgente,
          totalProxima: analisis.totalProxima,
          totalEsperar: analisis.totalEsperar,
          countUrgente: analisis.countUrgente,
          countProxima: analisis.countProxima,
          countEsperar: analisis.countEsperar,
          // Datos UNIFICADOS del v2:
          presupuesto:  Number(presV2.monto_base_mensual || 0),  // tope mensual
          comprado:     Number(presV2.comprado_mes || 0),
          disponible:   Number(presV2.disponible || 0),
          modo:         presV2.modo || 'auto',
          modo_distribucion: presV2.modo_distribucion,
          color:        presV2.color,
          salud:        presV2.salud,
          share_pct:    presV2.share_pct,
          presupuesto_total: presV2.presupuesto_total,
          // payment-driven (v3): para el desglido en el panel
          deuda_suplidor:      Number(presV2.deuda_suplidor || 0),
          pagos_suplidor_30d:  Number(presV2.pagos_suplidor_30d || 0),
          fondo_liberado:      Number(presV2.fondo_liberado || 0),
          factor_recuperacion: Number(presV2.factor_recuperacion || 0.85),
          // El "salud_caja" estilo v1 (sana/ajustada/tension) sale del factor_salud:
          salud_caja: (presV2.factor_salud === undefined)
            ? presV2.legacy_calculo?.salud_caja
            : presV2.factor_salud >= 1.0 ? 'sana'
            : presV2.factor_salud >= 0.7 ? 'ajustada'
            : 'tension',
        });
      } catch {
        if (!cancel) setSugerenciaCompra(null);
      }
    };
    calc();
    return () => { cancel = true; };
  }, [mostrarInteligente, selectedProveedor?.id, detalles, tenantId]);

  // Fase A v2: cargar presupuesto_compras_v2 (control estricto, disponible, limite)
  // Se carga al montar y cuando cambia tenant. Se refresca tras guardar una orden.
  const refreshPresupuestoV2 = useCallback(async () => {
    if (!tenantId) return;
    try {
      const { data, error } = await supabase.rpc('get_presupuesto_compras_v2');
      if (error) {
        // Si el SQL Fase A no esta corrido todavia, el gate queda inactivo (no rompemos nada).
        console.warn('[OrdenCompra] presupuesto_v2 no disponible:', error.message);
        setPresupuestoV2(null);
        return;
      }
      setPresupuestoV2(data || null);
    } catch (err) {
      console.warn('[OrdenCompra] presupuesto_v2 error:', err.message);
      setPresupuestoV2(null);
    }
  }, [tenantId]);

  useEffect(() => { refreshPresupuestoV2(); }, [refreshPresupuestoV2]);

  // Contador de aprobaciones pendientes (para el badge del boton APROBACIONES)
  useEffect(() => {
    if (!tenantId) return;
    let cancel = false;
    const fetch = async () => {
      try {
        const { count } = await supabase
          .from('compras_aprobaciones')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .eq('estado', 'pendiente');
        if (!cancel) setAprobacionesPendCount(count || 0);
      } catch (_) {
        if (!cancel) setAprobacionesPendCount(0);
      }
    };
    fetch();
    return () => { cancel = true; };
  }, [tenantId, view]);

  // Fase B v2: cargar info presupuesto del suplidor al cambiar seleccion.
  // Solo si la config distribuir_por incluye 'suplidor'.
  useEffect(() => {
    let cancel = false;
    const fetch = async () => {
      const distrib = presupuestoV2?.distribuir_por;
      if (!selectedProveedor?.id || !tenantId || !distrib || (distrib !== 'suplidor' && distrib !== 'mixto')) {
        setInfoSuplidor(null);
        return;
      }
      try {
        const { data, error } = await supabase.rpc('get_presupuesto_por_suplidor', {
          p_tenant_id: tenantId,
          p_suplidor_id: selectedProveedor.id,
        });
        if (error) {
          console.warn('[OrdenCompra] info suplidor:', error.message);
          if (!cancel) setInfoSuplidor(null);
          return;
        }
        if (!cancel) setInfoSuplidor(data || null);
      } catch (e) {
        if (!cancel) setInfoSuplidor(null);
      }
    };
    fetch();
    return () => { cancel = true; };
  }, [selectedProveedor?.id, tenantId, presupuestoV2?.distribuir_por]);

  // Fase B v2: pedir sugerencia de optimizacion. Llama el RPC que
  // decide que recortar (sin tocar urgentes) para entrar en el
  // presupuesto disponible. Abre modal de preview antes de aplicar.
  const handleOptimizarOrden = async () => {
    if (!presupuestoV2 || !detalles?.length) return;
    const objetivo = Number(presupuestoV2.disponible) || 0;
    if (objetivo <= 0) {
      toast({ variant: 'destructive', title: 'Sin presupuesto', description: 'No queda disponible este mes para optimizar.' });
      return;
    }
    setOptimizando(true);
    try {
      const items = detalles
        .filter(d => d.producto_id && isDetallePedidoHoy(d) && Number(d.cantidad) > 0)
        .map(d => {
          const cant = Number(d.cantidad) || 0;
          const precio = Number(d.precio) || 0;
          const descPct = (Number(d.descuento_pct) || 0) / 100;
          const subtotal = cant * precio * (1 - descPct);
          return {
            producto_id: d.producto_id,
            cantidad: cant,
            subtotal: Number(subtotal.toFixed(2)),
          };
        });
      const { data, error } = await supabase.rpc('optimizar_orden_compra', {
        p_tenant_id: tenantId,
        p_items: items,
        p_presupuesto: objetivo,
      });
      if (error) throw error;
      if (!data?.optimizada) {
        toast({ title: 'Sin recortes', description: 'La orden ya entra en el presupuesto disponible.' });
        return;
      }
      setPreviewOptim(data);
      setOptimModalOpen(true);
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error optimizando', description: err.message });
    } finally {
      setOptimizando(false);
    }
  };

  // Aplica el preview de optimizacion a los detalles de la orden.
  const aplicarOptimizacion = () => {
    if (!previewOptim?.items) return;
    const mapAcciones = new Map();
    for (const it of previewOptim.items) {
      mapAcciones.set(it.producto_id, it);
    }
    setDetalles(prev => prev.flatMap(d => {
      const acc = mapAcciones.get(d.producto_id);
      if (!acc) return [d]; // no estaba en el analisis -> lo dejamos
      if (acc.accion === 'quitar') {
        return [{
          ...d,
          decision_estado: 'pospuesto_presupuesto',
          decision_motivo: 'Recorte sugerido por optimizacion de presupuesto',
        }];
      }
      if (acc.accion === 'reducir' || acc.accion === 'mantener') {
        const cantidadNueva = Number(acc.cantidad_nueva) || 0;
        if (cantidadNueva <= 0) {
          return [{
            ...d,
            decision_estado: 'pospuesto_presupuesto',
            decision_motivo: 'Recorte sugerido por optimizacion de presupuesto',
          }];
        }
        return [{ ...d, cantidad: cantidadNueva }];
      }
      return [d];
    }));
    setOptimModalOpen(false);
    setPreviewOptim(null);
    toast({
      title: '✨ Orden optimizada',
      description: `Ahorro estimado: RD$ ${Number(previewOptim.ahorro).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    });
  };

  // Solicita aprobacion MANUAL (sin que el gate haya disparado). Util para
  // ordenes que aunque no excedan presupuesto el operador quiere revisar
  // con un supervisor antes de grabarse en firme.
  const solicitarAprobacionManual = () => {
    if (!selectedProveedor || detalles.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description: 'Debe seleccionar un suplidor y añadir al menos un producto.',
      });
      return;
    }
    setPinGateInfo({
      motivo: 'SOLICITADO_POR_OPERADOR',
      monto_orden: Number(totals.total_orden) || 0,
      disponible: Number(presupuestoV2?.disponible) || 0,
      limite: Number(presupuestoV2?.limite_aprobacion) || 0,
      exceso: 0,
    });
    setPinReason('');
    setWorkflowModalOpen(true);
  };

  // Fase C v2: enviar orden a cola de aprobaciones en vez de grabar directo.
  // Setea flag via_workflow en pinGateInfo y llama handleSave(true).
  // El handler detecta el flag y, en vez de loguear excepcion, llama el RPC
  // solicitar_aprobacion_orden que marca la orden pendiente.
  const enviarACola = async () => {
    if (!pinGateInfo) return;
    setEnviandoCola(true);
    try {
      setPinGateInfo({ ...pinGateInfo, via_workflow: true });
      setWorkflowModalOpen(false);
      await handleSave(true);
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally {
      setEnviandoCola(false);
    }
  };

  // Verifica el PIN del supervisor y dispara el guardado de la orden
  // bypaseando el gate. Si el PIN es incorrecto, queda el modal abierto
  // y el usuario puede reintentar o cancelar.
  const onPinConfirm = async () => {
    if (!pinInput) return;
    setPinVerifying(true);
    try {
      const { data, error } = await supabase.rpc('verificar_pin_supervisor', { p_pin: pinInput });
      if (error) throw error;
      if (data !== true) {
        toast({
          variant: 'destructive',
          title: 'PIN incorrecto',
          description: 'Verificá el PIN con el supervisor e intentá de nuevo.',
        });
        setPinInput('');
        return;
      }
      // PIN OK — cerramos el modal y disparamos el guardado bypaseando el gate.
      setPinModalOpen(false);
      setPinInput('');
      // pinGateInfo y pinReason se mantienen hasta despues del save para
      // que el handler los persista en presupuesto_excepciones.
      await handleSave(true);
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error verificando PIN', description: err.message });
    } finally {
      setPinVerifying(false);
    }
  };

  // Asesor IA de caja: analiza la orden actual y devuelve recomendaciones.
  const pedirAsesorCaja = async () => {
    if (analisisItems.length === 0) {
      toast({ title: 'Sin productos', description: 'La orden no tiene productos para analizar.' });
      return;
    }
    setAsesorLoading(true);
    try {
      const itemsParaIA = analisisItems.map((it) => ({
        codigo: it.codigo, descripcion: it.descripcion,
        cantidad_ideal: it.cantidad,
        cantidad_recomendada: it.urgencia === 'urgente' ? it.cantidad : 0,
        costo: it.costo, margen_pct: it.margen_pct, ventas_90d: it.ventas_90d,
        existencia: it.existencia, costo_ideal: it.subtotal,
        costo_recomendado: it.urgencia === 'urgente' ? it.subtotal : 0,
      }));
      const res = await asesorCompras(Number(presData?.presupuesto_sugerido || 0), presData, itemsParaIA);
      setAsesor(res.analisis);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Error', description: e.message });
    } finally {
      setAsesorLoading(false);
    }
  };

  const handleSave = async (bypassGate = false) => {
    if (isSaving) return;
    if (!selectedProveedor || detalles.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description: 'Debe seleccionar un suplidor y añadir al menos un producto.',
      });
      return;
    }

    // ── Gate Fase A v2: control estricto + PIN supervisor o workflow ──
    if (!detalles.some(isDetallePedidoHoy)) {
      toast({
        variant: 'destructive',
        title: 'Sin productos para pedir',
        description: 'Marca al menos una linea como "Pedir hoy" antes de guardar la orden.',
      });
      return;
    }

    if (!bypassGate && presupuestoV2?.control_estricto) {
      const total = Number(totals.total_orden) || 0;
      const dispo = Number(presupuestoV2.disponible) || 0;
      const limite = Number(presupuestoV2.limite_aprobacion) || 0;
      let motivo = null;
      if (total > dispo) motivo = 'EXCEDE_PRESUPUESTO_DISPONIBLE';
      else if (limite > 0 && total > limite) motivo = 'EXCEDE_LIMITE_APROBACION';
      if (motivo) {
        // Fase C: si workflow_aprobacion=true, abre modal de razon + envia a cola.
        if (presupuestoV2.workflow_aprobacion) {
          setPinGateInfo({
            motivo,
            monto_orden: total,
            disponible: dispo,
            limite,
            exceso: Math.max(0, total - dispo),
          });
          setPinReason('');
          setWorkflowModalOpen(true);
          return;
        }
        // Fase A: PIN supervisor sincronico
        setPinGateInfo({
          motivo,
          monto_orden: total,
          disponible: dispo,
          limite,
          exceso: Math.max(0, total - dispo),
        });
        setPinInput('');
        setPinReason('');
        setPinModalOpen(true);
        return; // espera al PIN
      }
    }

    setIsSaving(true);

    const ordenData = {
      numero: orden.numero,
      fecha_orden: formatDateForSupabase(orden.fecha_orden),
      fecha_vencimiento: formatDateForSupabase(orden.fecha_vencimiento),
      notas: orden.notas,
      aplicar_itbis: orden.aplicar_itbis,
      itbis_incluido: orden.itbis_incluido,
      suplidor_id: selectedProveedor.id,
      ...totals,
      // direccion_entrega: orden.direccion_entrega, // descomentar si existe en DB
    };

    let savedOrden;
    let ordenError;
    let previousDetailIds = [];

    if (isEditMode && orden.id) {
      const { data: previousDetails } = await supabase
        .from('ordenes_compra_detalle')
        .select('id')
        .eq('orden_compra_id', orden.id);
      previousDetailIds = (previousDetails || []).map((d) => d.id).filter(Boolean);

      const { data: updated, error: updateErr } = await supabase
        .from('ordenes_compra')
        .update(ordenData)
        .eq('id', orden.id)
        .select()
        .single();
      savedOrden = updated;
      ordenError = updateErr;
    } else {
      let finalData = { ...ordenData };
      if (!finalData.numero) {
        const { data: nextNum } = await supabase.rpc('get_next_orden_compra_numero');
        finalData.numero = nextNum;
      }
      const { data: inserted, error: insertErr } = await supabase
        .from('ordenes_compra')
        .insert(finalData)
        .select()
        .single();
      savedOrden = inserted;
      ordenError = insertErr;
    }

    if (ordenError) {
      toast({ variant: 'destructive', title: 'Error al guardar la orden', description: ordenError.message });
      setIsSaving(false);
      return;
    }

    const detallesData = detalles.map((d) => {
      const pedirHoy = isDetallePedidoHoy(d);
      const cantidadPedida = pedirHoy ? Number(d.cantidad_pedida ?? d.cantidad ?? 0) : 0;
      const cantidadRecibida = Number(d.cantidad_recibida ?? 0);
      return {
        orden_compra_id: savedOrden.id,
        producto_id: d.producto_id,
        codigo: d.codigo,
        descripcion: d.descripcion,
        cantidad: d.cantidad,
        cantidad_pedida: cantidadPedida,
        cantidad_recibida: cantidadRecibida,
        cantidad_pendiente: pedirHoy ? Math.max(0, cantidadPedida - cantidadRecibida) : 0,
        estado_linea: pedirHoy ? (d.estado_linea || 'pendiente') : 'cancelada',
        decision_estado: d.decision_estado || DECISION_DEFAULT,
        decision_motivo: d.decision_motivo || null,
        unidad: d.unidad,
        precio: d.precio,
        descuento_pct: d.descuento_pct,
        itbis_pct: d.itbis_pct,
        importe: d.importe,
      };
    });

    let { error: detallesError } = await supabase.from('ordenes_compra_detalle').insert(detallesData);

    if (
      detallesError
      // Un CHECK que rechaza la decisión no es 'columna que falta': reintentar
      // sin decisiones las borraría todas sin avisar.
      && detallesError.code !== '23514'
      && (
        detallesError.message?.includes('decision_estado')
        || detallesError.message?.includes('decision_motivo')
        || detallesError.code === 'PGRST204'
      )
    ) {
      const retryResult = await supabase
        .from('ordenes_compra_detalle')
        .insert(detallesData.map(stripDecisionFields));
      detallesError = retryResult.error;
    }

    if (
      detallesError
      && (
        detallesError.message?.includes('cantidad_pedida')
        || detallesError.message?.includes('cantidad_recibida')
        || detallesError.message?.includes('cantidad_pendiente')
        || detallesError.message?.includes('estado_linea')
        || detallesError.code === 'PGRST204'
      )
    ) {
      const legacyResult = await supabase
        .from('ordenes_compra_detalle')
        .insert(detallesData.map(stripReceptionFields));
      detallesError = legacyResult.error;
    }

    if (detallesError) {
      toast({ variant: 'destructive', title: 'Error al guardar detalles', description: detallesError.message });
    } else {
      if (previousDetailIds.length > 0) {
        const { error: deleteOldDetailsError } = await supabase
          .from('ordenes_compra_detalle')
          .delete()
          .in('id', previousDetailIds);

        if (deleteOldDetailsError) {
          toast({
            variant: 'destructive',
            title: 'Advertencia',
            description: 'La orden se guardo, pero no se pudieron limpiar los detalles anteriores. Revise si hay lineas duplicadas.',
          });
        }
      }

      // Los pendientes del Suplidor Virtual que entraron aquí quedan amarrados a
      // la orden: cuando la mercancía se reciba, se marcan comprados solos.
      // Solo lo que va en la orden: un pendiente que entró y luego se
      // descartó ("no lo tiene") sigue pendiente en el Suplidor Virtual.
      const pendientesMetidos = detalles.filter(d => d._sv_item_id && isDetallePedidoHoy(d));
      if (pendientesMetidos.length > 0) {
        const idsPend = [...new Set(pendientesMetidos.map(d => d._sv_item_id))];
        const ahora = new Date().toISOString();
        const { data: amarrados, error: svErr } = await supabase
          .from('suplidor_virtual_items')
          .update({ orden_compra_pedida_id: savedOrden.id, pedida_at: ahora, updated_at: ahora })
          .in('id', idsPend)
          .select('id');

        if (svErr || !amarrados || amarrados.length === 0) {
          toast({
            variant: 'destructive',
            title: 'Ojo con el Suplidor Virtual',
            description: svErr?.message || 'La orden se grabó, pero los pendientes siguen figurando como no pedidos.',
          });
        } else if (selectedProveedor?.id) {
          // Que los haya metido en la orden de este suplidor es la mejor
          // enseñanza que hay: pesa más que la estadística la próxima vez.
          await Promise.all(idsPend.map(id => supabase.rpc('aprender_suplidor_virtual', {
            p_item_id: id,
            p_suplidor_id: selectedProveedor.id,
            p_acierto: true,
          })));
        }
        setSvRecargar(v => v + 1);
      }

      // La misma pieza anotada otra vez en el Suplidor Virtual (o la pieza
      // buscada en la mercancía que ya estaba anotada): que no se le pida a
      // otro suplidor al mismo tiempo. Las iguales se amarran solas a esta
      // orden; las parecidas se preguntan ("SPRING EJE CAMBIO PLATINA" no es
      // el eje). Ver sql/suplidor_virtual_notas_repetidas.sql.
      const { data: repetidas, error: repErr } = await supabase
        .rpc('sv_notas_de_la_orden', { p_orden_id: savedOrden.id });
      if (!repErr && repetidas?.length) {
        const iguales = repetidas.filter(r => r.igual).map(r => r.id);
        if (iguales.length) {
          const ahora = new Date().toISOString();
          const { data: cerradas } = await supabase
            .from('suplidor_virtual_items')
            .update({ orden_compra_pedida_id: savedOrden.id, pedida_at: ahora, updated_at: ahora })
            .in('id', iguales)
            .is('orden_compra_pedida_id', null)
            .select('id');
          if (cerradas?.length) {
            toast({
              title: 'Suplidor Virtual al día',
              description: `${cerradas.length} nota${cerradas.length !== 1 ? 's' : ''} de la misma pieza salió de la lista: ya está en ${savedOrden.numero}.`,
            });
          }
          setSvRecargar(v => v + 1);
        }
        const parecidas = repetidas.filter(r => !r.igual);
        if (parecidas.length) {
          setSvParecidas({
            ordenId: savedOrden.id,
            numero: savedOrden.numero,
            items: parecidas.map(r => ({ ...r, marcar: false })),
          });
        }
      }

      // Manejo post-save segun como se llego aqui
      if (pinGateInfo?.via_workflow) {
        // Fase C: enviar a cola de aprobaciones (no grabar directo)
        try {
          const { error: solErr } = await supabase.rpc('solicitar_aprobacion_orden', {
            p_orden_id: savedOrden.id,
            p_motivo_gate: pinGateInfo.motivo,
            p_monto: pinGateInfo.monto_orden,
            p_presupuesto_dispo: pinGateInfo.disponible,
            p_razon: pinReason || null,
          });
          if (solErr) throw solErr;
          toast({
            title: '📋 Enviada a Cola de Aprobaciones',
            description: `Orden ${savedOrden.numero} quedó pendiente. Un supervisor recibirá la solicitud.`,
          });
        } catch (solErr) {
          toast({ variant: 'destructive', title: 'Error enviando a cola', description: solErr.message });
        }
        setPinGateInfo(null);
        setPinReason('');
      } else if (pinGateInfo) {
        // Fase A: PIN supervisor — loguear excepcion para auditoria
        try {
          const { data: userRes } = await supabase.auth.getUser();
          await supabase.from('presupuesto_excepciones').insert({
            tenant_id: tenantId,
            orden_compra_id: savedOrden.id,
            usuario_id: userRes?.user?.id || null,
            monto_orden: pinGateInfo.monto_orden,
            presupuesto_dispo: pinGateInfo.disponible,
            razon: pinReason || `Override (${pinGateInfo.motivo})`,
          });
        } catch (excErr) {
          console.warn('[OrdenCompra] no se pudo loguear excepcion:', excErr.message);
        }
        setPinGateInfo(null);
        setPinReason('');
        toast({ title: 'Éxito', description: 'Orden de compra guardada correctamente.' });
      } else {
        toast({ title: 'Éxito', description: 'Orden de compra guardada correctamente.' });
      }

      const detallesImpresion = detallesData.filter(isDetallePedidoHoy);
      if (printMethod === 'pos') {
        printOrdenCompraPOS(savedOrden, selectedProveedor, detallesImpresion, paperSize);
      } else {
        generateOrderPDF(savedOrden, selectedProveedor, detallesImpresion, empresa);
      }

      // Fase 1 (cierre del ciclo): imprimir ES el acto de pedir. Ofrecer
      // marcarla ENVIADA aquí mismo para que no dependa del botón aparte
      // (que se olvidaba y dejaba borradores fantasma para siempre).
      if ((savedOrden.estado || 'Pendiente') === 'Pendiente'
          && confirm('¿Ya le pediste esta orden al suplidor?\n\nSe marcará como ENVIADA y contará como mercancía en camino (al recibir la compra se rebaja sola).')) {
        const { error: envErr } = await supabase.rpc('confirmar_orden_compra_enviada', { p_orden_id: savedOrden.id });
        if (envErr) {
          toast({ variant: 'destructive', title: 'No se pudo marcar como enviada', description: envErr.message });
        } else {
          toast({ title: '📦 Orden ENVIADA al suplidor', description: 'Cuenta como mercancía en camino.' });
        }
      }

      // Refrescar presupuesto v2 para reflejar comprado_mes actualizado
      refreshPresupuestoV2();
      clearDraft(DRAFT_KEY);
      // Reset
      setSelectedProveedor(null);
      setIsEditMode(false);
      setOrden({
        numero: '',
        fecha_orden: getCurrentDateInTimeZone(),
        fecha_vencimiento: addDays(getCurrentDateInTimeZone(), 30),
        notas: '',
        aplicar_itbis: true,
        itbis_incluido: true,
        direccion_entrega: '',
      });
      setDetalles([]);
      setSelectedOrderID(savedOrden.id);
      setView('list');
    }

    setIsSaving(false);
  };

  // ---------------------------------------------------------------
  // MANDARLE EL PEDIDO AL SUPLIDOR POR WHATSAPP
  // ---------------------------------------------------------------
  // Antes: abrir el PDF, capturar la pantalla, y si el pedido era largo,
  // tres o cuatro capturas que el suplidor tenía que ir cosiendo. Ahora
  // sale una sola imagen (o varias numeradas, si no cabe) con lo único
  // que él necesita: código, descripción y cantidad. Los precios se
  // quedan en casa.
  const [compartiendo, setCompartiendo] = useState(false);

  const compartirPedidoWhatsApp = async (ordenRef, suplidorRef, lineas) => {
    const filas = (lineas || []).filter(isDetallePedidoHoy);
    if (filas.length === 0) {
      toast({
        variant: 'destructive',
        title: 'No hay nada que mandar',
        description: 'Esta orden no tiene ninguna línea marcada para pedir.',
      });
      return;
    }

    setCompartiendo(true);
    try {
      const imagenes = await generarImagenesPedido({
        orden: ordenRef,
        suplidor: suplidorRef,
        empresa,
        detalles: filas,
      });

      const nombre = ['Pedido', ordenRef?.numero ? `ORD-${String(ordenRef.numero).padStart(4, '0')}` : null,
        suplidorRef?.nombre]
        .filter(Boolean).join('-').replace(/[^w.-]+/g, '_');

      const r = await compartirImagenes(imagenes, nombre);
      const sobran = r.cantidad > 1 ? ` Son ${r.cantidad} imágenes: las demás se descargaron.` : '';

      if (r.via === 'portapapeles') {
        toast({
          title: '📋 Pedido copiado como imagen',
          description: `Pégalo en el chat de WhatsApp con Ctrl+V.${sobran}`,
          duration: 7000,
        });
      } else if (r.via === 'descarga') {
        toast({
          title: '⬇️ Pedido descargado como imagen',
          description: 'Arrástralo al chat de WhatsApp. (El navegador no dejó copiarlo solo.)',
          duration: 7000,
        });
      } else if (r.via === 'share') {
        toast({ title: '✅ Pedido compartido', description: `${r.cantidad} imagen(es) enviadas.` });
      }
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo armar la imagen', description: e.message });
    } finally {
      setCompartiendo(false);
    }
  };

  const handleKeyDown = useCallback(
    (e) => {
      // Escondida, esta pestaña oía las teclas de las demás: un F10 apretado
      // en Ventas o en Pedidos grababa TAMBIÉN la orden de compra.
      if (activePanel !== 'orden-compra') return;
      if (e.key === 'Escape' && e.defaultPrevented) return; // era de un diálogo
      if (e.key === 'F10') { e.preventDefault(); handleSave(); }
      if (e.key === 'Escape') { e.preventDefault(); navigate(-1); }
    },
    // handleSave va en la lista: sin él, F10 llamaba a la versión del PRIMER
    // render, que ve el formulario como estaba al abrir la pantalla.
    [navigate, activePanel, handleSave]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  const renderListView = () => (
    <div className="flex flex-col h-full space-y-3">
      {/* Toolbar */}
      <div className="flex items-center justify-between p-2 bg-slate-200 border border-slate-300 rounded-sm">
        <div className="flex space-x-2">
          <Button variant="ghost" className="h-10 flex flex-col items-center px-2 py-1 text-[10px]" onClick={handleNew}>
            <Plus className="h-5 w-5 mb-0.5 text-green-600" />
            NUEVO
          </Button>
          <Button variant="ghost" className="h-10 flex flex-col items-center px-2 py-1 text-[10px]" onClick={fetchOrders}>
            <Loader2 className={`h-5 w-5 mb-0.5 text-blue-600 ${isLoadingList ? 'animate-spin' : ''}`} />
            CONSULTAR
          </Button>
          <Button variant="ghost" className="h-10 flex flex-col items-center px-2 py-1 text-[10px]" disabled={!selectedOrderID} onClick={async () => {
            const current = orders.find(o => o.id === selectedOrderID);
            if (current) {
              if (printMethod === 'pos') {
                 printOrdenCompraPOS(current, current.proveedores, previewDetails, paperSize);
              } else {
                 generateOrderPDF(current, current.proveedores, previewDetails, empresa);
              }
              // Fase 1: imprimir un borrador = entregarlo al suplidor.
              // Ofrecer marcarla ENVIADA de una vez (sin depender del boton aparte).
              if ((current.estado || 'Pendiente') === 'Pendiente'
                  && confirm(`¿Ya le pediste la orden ${current.numero || ''} al suplidor?\n\nSe marcará como ENVIADA y contará como mercancía en camino.`)) {
                const { error: envErr } = await supabase.rpc('confirmar_orden_compra_enviada', { p_orden_id: current.id });
                if (envErr) {
                  toast({ variant: 'destructive', title: 'No se pudo marcar como enviada', description: envErr.message });
                } else {
                  toast({ title: '📦 Orden ENVIADA al suplidor', description: 'Cuenta como mercancía en camino.' });
                  fetchOrders();
                }
              }
            }
          }}>
            <FileDown className="h-5 w-5 mb-0.5 text-red-600" />
            IMPRIMIR
          </Button>
          <Button
            variant="ghost"
            className="h-10 flex flex-col items-center px-2 py-1 text-[10px]"
            disabled={!selectedOrderID || compartiendo}
            title="Manda el pedido por WhatsApp como imagen: código, descripción y cantidad. Sin precios."
            onClick={() => {
              const current = orders.find(o => o.id === selectedOrderID);
              if (current) compartirPedidoWhatsApp(current, current.proveedores, previewDetails);
            }}
          >
            {compartiendo
              ? <Loader2 className="h-5 w-5 mb-0.5 text-emerald-600 animate-spin" />
              : <Share2 className="h-5 w-5 mb-0.5 text-emerald-600" />}
            WHATSAPP
          </Button>
          <Button variant="ghost" className="h-10 flex flex-col items-center px-2 py-1 text-[10px]" disabled={!selectedOrderID} onClick={handleProcessToCompra}>
            <ShoppingCart className="h-5 w-5 mb-0.5 text-orange-600" />
            FACTURAR
          </Button>
          <Button
            variant="ghost"
            className="h-10 flex flex-col items-center px-2 py-1 text-[10px]"
            disabled={!selectedOrderID}
            onClick={handleConfirmarEnviada}
            title="Marca la orden como pedida al suplidor. Cuenta como mercancia en camino."
          >
            <Send className="h-5 w-5 mb-0.5 text-emerald-600" />
            ENVIAR
          </Button>
          <Button
            variant="ghost"
            className="h-10 flex flex-col items-center px-2 py-1 text-[10px] relative"
            onClick={() => setView('suplidor-virtual')}
            title="Productos enviados al Suplidor Virtual (agotados al suplidor original)"
          >
            <PackageX className="h-5 w-5 mb-0.5 text-amber-600" />
            SUPLIDOR VIRTUAL
            {supVirtPendingCount > 0 && (
              <span className="absolute top-0 right-1 bg-amber-500 text-white text-[9px] font-bold rounded-full h-4 min-w-[16px] px-1 flex items-center justify-center">
                {supVirtPendingCount > 99 ? '99+' : supVirtPendingCount}
              </span>
            )}
          </Button>
          <Button
            variant="ghost"
            className="h-10 flex flex-col items-center px-2 py-1 text-[10px]"
            onClick={() => setView('acierto')}
            title="Mide qué % del dinero de cada compra ya se vendió (30/60/90 días) y cuánto quedó muerto"
          >
            <Brain className="h-5 w-5 mb-0.5 text-emerald-600" />
            ACIERTO
          </Button>
          <Button
            variant="ghost"
            className="h-10 flex flex-col items-center px-2 py-1 text-[10px] relative"
            onClick={() => setView('aprobaciones')}
            title="Cola de Aprobaciones de Compras (Control Inteligente)"
          >
            <Cog className="h-5 w-5 mb-0.5 text-violet-600" />
            APROBACIONES
            {aprobacionesPendCount > 0 && (
              <span className="absolute top-0 right-1 bg-red-500 text-white text-[9px] font-bold rounded-full h-4 min-w-[16px] px-1 flex items-center justify-center animate-pulse">
                {aprobacionesPendCount > 99 ? '99+' : aprobacionesPendCount}
              </span>
            )}
          </Button>
          <Button
            variant="ghost"
            className="h-10 flex flex-col items-center px-2 py-1 text-[10px]"
            onClick={handleReorganizarPorSuplidor}
            disabled={isLoadingList}
            title="Mueve cada producto a la orden Pendiente de su suplidor correcto"
          >
            <Shuffle className="h-5 w-5 mb-0.5 text-cyan-600" />
            REORGANIZAR
          </Button>
        </div>
        <div className="text-morla-blue font-bold text-lg mr-4">Lista de Ordenes Realizadas</div>
      </div>

      {/* Filters Area */}
      <div className="flex flex-wrap items-end gap-3 p-3 bg-white border border-slate-300 rounded-sm shadow-sm">
        <div className="flex flex-col space-y-1">
          <Label className="text-[11px] text-slate-500 font-semibold uppercase">Codigo de Suplidor</Label>
          <div className="flex items-center space-x-1">
            <Input
              className="h-7 w-32 text-xs border-slate-400"
              value={filters.suplidorId}
              onChange={(e) => setFilters({ ...filters, suplidorId: e.target.value })}
            />
            <Button variant="secondary" className="h-7 w-8 px-0" onClick={() => setIsSuplidorModalOpen(true)}>F3</Button>
          </div>
        </div>

        <div className="flex flex-col space-y-1">
          <Label className="text-[11px] text-slate-500 font-semibold uppercase">Fecha Desde</Label>
          <Input
            type="date"
            className="h-7 text-xs border-slate-400"
            value={filters.fechaDesde}
            onChange={(e) => setFilters({ ...filters, fechaDesde: e.target.value })}
          />
        </div>

        <div className="flex flex-col space-y-1">
          <Label className="text-[11px] text-slate-500 font-semibold uppercase">Fecha Hasta</Label>
          <Input
            type="date"
            className="h-7 text-xs border-slate-400"
            value={filters.fechaHasta}
            onChange={(e) => setFilters({ ...filters, fechaHasta: e.target.value })}
          />
        </div>

        <div className="flex flex-col space-y-1">
          <Label className="text-[11px] text-slate-500 font-semibold uppercase">Estatus</Label>
          <Select value={filters.estado} onValueChange={(v) => setFilters({ ...filters, estado: v })}>
            <SelectTrigger className="h-7 w-32 text-xs border-slate-400">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Pendiente">Pendiente</SelectItem>
              <SelectItem value="Enviada">Enviada</SelectItem>
              <SelectItem value="Parcial">Parcial</SelectItem>
              <SelectItem value="Recibida">Recibida</SelectItem>
              <SelectItem value="Anulada">Anulada</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Button className="h-8 bg-morla-blue hover:bg-morla-blue/90 text-xs px-4 ml-auto" onClick={fetchOrders}>F10 - Consultar</Button>
      </div>

      {/* Main Table Area */}
      <div className="flex-1 bg-green-50/30 border border-slate-300 rounded-sm overflow-hidden flex flex-col min-h-[300px]">
        <Table className="text-[12px] border-collapse">
          <TableHeader className="bg-slate-50 sticky top-0 z-10">
            <TableRow className="h-7 hover:bg-transparent [&_th]:border-r [&_th]:border-slate-300 [&_th]:last:border-0 [&_th]:py-0 [&_th]:text-slate-700">
              <TableHead className="w-24">Fecha</TableHead>
              <TableHead className="w-24">Numero</TableHead>
              <TableHead className="w-32">Cliente</TableHead>
              <TableHead className="w-64">Nombre</TableHead>
              <TableHead>Descripcion</TableHead>
              <TableHead className="w-28 text-right">Monto</TableHead>
              <TableHead className="w-28 text-center">Estatus</TableHead>
              <TableHead className="w-10"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.length === 0 ? (
              Array.from({ length: 10 }).map((_, i) => (
                <TableRow key={i} className="h-7 border-b border-slate-200">
                  {Array.from({ length: 8 }).map((_, j) => (
                    <TableCell key={j} className="p-0 border-r border-slate-100 last:border-r-0 h-7" />
                  ))}
                </TableRow>
              ))
            ) : (
              orders.map((o) => (
                <TableRow
                  key={o.id}
                  className={`h-7 cursor-pointer border-b border-slate-200 transition-colors group ${selectedOrderID === o.id ? 'bg-blue-100 border-blue-400 font-bold' : 'hover:bg-slate-50'}`}
                  onClick={() => setSelectedOrderID(o.id)}
                  onDoubleClick={() => handleEditOrder(o.id)}
                >
                  <TableCell className="py-0 px-2 h-7 font-mono">{formatDateForTable(o.fecha_orden)}</TableCell>
                  <TableCell className="py-0 px-2 h-7 font-bold text-blue-800">{o.numero || '---'}</TableCell>
                  <TableCell className="py-0 px-2 h-7 font-mono text-slate-600">{o.proveedores?.rnc || ''}</TableCell>
                  <TableCell className="py-0 px-2 h-7 font-semibold truncate">{o.proveedores?.nombre || ''}</TableCell>
                  <TableCell className="py-0 px-2 h-7 italic text-slate-500 truncate">{o.notas}</TableCell>
                  <TableCell className="py-0 px-2 h-7 text-right font-bold">{Number(o.total_orden || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                  <TableCell className="py-0 px-2 h-7 text-center text-[10px] font-bold">
                    <div className="flex flex-col items-center gap-0.5">
                      <span className={`px-2 py-0.5 rounded-full ${
                        o.estado === 'Recibida' ? 'bg-green-100 text-green-700'
                          : o.estado === 'Anulada' ? 'bg-red-100 text-red-700'
                          : o.estado === 'Enviada' ? 'bg-emerald-100 text-emerald-700'
                          : o.estado === 'Parcial' ? 'bg-amber-100 text-amber-700'
                          : 'bg-blue-100 text-blue-700'
                      }`}>
                        {o.estado?.toUpperCase() || 'PENDIENTE'}
                      </span>
                      {o.estado_aprobacion && o.estado_aprobacion !== 'no_requerida' && (
                        <span className={`px-1.5 py-0 rounded-full text-[9px] ${
                          o.estado_aprobacion === 'pendiente' ? 'bg-amber-100 text-amber-800 animate-pulse' :
                          o.estado_aprobacion === 'aprobada' ? 'bg-emerald-100 text-emerald-800' :
                          o.estado_aprobacion === 'rechazada' ? 'bg-red-200 text-red-900' :
                          'bg-slate-100 text-slate-600'
                        }`}>
                          {o.estado_aprobacion === 'pendiente' ? '⏳ ESPERA SUP.' :
                           o.estado_aprobacion === 'aprobada' ? '✅ APROBADA' :
                           o.estado_aprobacion === 'rechazada' ? '🚫 RECHAZADA' :
                           o.estado_aprobacion.toUpperCase()}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="py-0 px-2 h-7 text-center w-10">
                    <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 group-hover:opacity-100" onClick={(e) => { e.stopPropagation(); handleDeleteOrder(o.id); }}>
                      <Trash2 className="h-3 w-3 text-red-500" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Details Preview Table (Sub-table) */}
      <div className="h-64 border border-slate-300 rounded-sm overflow-auto shadow-inner bg-white">
        <Table className="text-[11px] border-collapse">
          <TableHeader className="bg-slate-100 sticky top-0 z-10">
            <TableRow className="h-6 hover:bg-transparent [&_th]:border-r [&_th]:border-slate-200 [&_th]:last:border-0 [&_th]:py-0 [&_th]:text-slate-600">
              <TableHead className="w-32">CODIGO</TableHead>
              <TableHead>DESCRIPCION</TableHead>
              <TableHead className="w-20 text-center">CANT.</TableHead>
              <TableHead className="w-20 text-center">UND</TableHead>
              <TableHead className="w-28 text-right">PRECIO</TableHead>
              <TableHead className="w-20 text-right">%Desc.</TableHead>
              <TableHead className="w-28 text-right border-r-0">IMPORTE</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {previewDetails.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i} className="h-6 border-b border-slate-100">
                  {Array.from({ length: 7 }).map((_, j) => (
                    <TableCell key={j} className="p-0 border-r border-slate-50 last:border-r-0 h-6" />
                  ))}
                </TableRow>
              ))
            ) : (
              previewDetails.map((pd) => (
                <TableRow key={pd.id} className="h-6 border-b border-slate-100 hover:bg-slate-50">
                  <TableCell className="py-0 px-2 h-6">{pd.codigo}</TableCell>
                  <TableCell className="py-0 px-2 h-6">{pd.descripcion}</TableCell>
                  <TableCell className="py-0 px-2 h-6 text-center">{pd.cantidad}</TableCell>
                  <TableCell className="py-0 px-2 h-6 text-center">{pd.unidad}</TableCell>
                  <TableCell className="py-0 px-2 h-6 text-right">{pd.precio?.toFixed(2)}</TableCell>
                  <TableCell className="py-0 px-2 h-6 text-right">{pctDescuentoTexto(pd.descuento_pct)}</TableCell>
                  <TableCell className="py-0 px-2 h-6 text-right border-r-0">{pd.importe?.toFixed(2)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );

  const renderFormView = () => (
    <div className="bg-white p-4 rounded-sm shadow-sm border border-gray-200">
      {/* TÃ­tulo Blue Bar */}
      <div className="bg-morla-blue text-white py-1 px-4 mb-3 rounded-t-sm flex justify-between items-center shadow-md">
        <h1 className="text-sm font-bold tracking-widest uppercase text-white">Orden de Compra</h1>
        <div className="text-[10px] font-medium opacity-80 italic text-white">MotoFlow</div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[28%_42%_30%] items-stretch gap-3 mb-3">
        {/* Datos de Suplidor */}
        <div className="h-full flex flex-col p-3 border border-gray-300 rounded-sm bg-white space-y-1 relative [&_label]:text-[11px] [&_input]:h-7 [&_input]:text-[12px]">
          <Label className="absolute -top-2 left-3 bg-white px-1 text-slate-500 font-bold text-[10px] uppercase">Datos de Suplidor</Label>

          <div className="flex items-center gap-2">
            <Label className="text-gray-500 w-16 text-right">Suplidor</Label>
            <div className="flex-1 flex gap-1">
              <Input value={selectedProveedor?.id || ''} className="bg-slate-50 h-7 text-center font-bold flex-1" readOnly />
              <Button variant="secondary" className="h-7 w-8 px-0" onClick={() => setIsSuplidorModalOpen(true)}>F3</Button>
            </div>
            <Label className="text-gray-500 w-10 text-right">RNC</Label>
            <Input value={selectedProveedor?.rnc || ''} className="bg-slate-50 h-7 w-32 text-center" readOnly />
          </div>

          <div className="flex items-center gap-2">
            <Label className="text-gray-500 w-16 text-right">Nombre</Label>
            <Input value={(selectedProveedor?.nombre || '').toUpperCase()} readOnly className="bg-slate-50 font-bold flex-1" />
          </div>

          <div className="flex items-center gap-2">
            <Label className="text-gray-500 w-16 text-right">Dirección</Label>
            <Input value={(selectedProveedor?.direccion || '').toUpperCase()} readOnly className="bg-slate-50 flex-1" />
          </div>

          <div className="flex items-center gap-2">
            <Label className="text-gray-500 w-16 text-right">Teléfono</Label>
            <Input value={selectedProveedor?.telefono || ''} readOnly className="bg-slate-50 flex-1" />
          </div>

          {/* Card Info Suplidor (Fase B v2) — solo si hay distribución por suplidor */}
          {selectedProveedor && infoSuplidor && infoSuplidor.tiene_asignacion && (
            <div className={`mt-2 rounded-md border-2 p-2 ${
              infoSuplidor.color === 'verde' ? 'border-emerald-300 bg-emerald-50' :
              infoSuplidor.color === 'amarillo' ? 'border-amber-300 bg-amber-50' :
              infoSuplidor.color === 'rojo' ? 'border-red-300 bg-red-50' :
              'border-slate-300 bg-slate-50'
            }`}>
              <div className="flex items-center justify-between mb-1">
                <p className="text-[10px] uppercase font-bold text-slate-600">Presupuesto este mes para este suplidor</p>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-[9px] uppercase text-slate-500">Asignado</p>
                  <p className="text-xs font-mono font-black text-slate-800">
                    RD$ {Number(infoSuplidor.asignado).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div>
                  <p className="text-[9px] uppercase text-slate-500">Comprado</p>
                  <p className="text-xs font-mono font-black text-blue-700">
                    RD$ {Number(infoSuplidor.comprado).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div>
                  <p className="text-[9px] uppercase text-slate-500">Disponible</p>
                  <p className={`text-xs font-mono font-black ${
                    infoSuplidor.color === 'verde' ? 'text-emerald-700' :
                    infoSuplidor.color === 'amarillo' ? 'text-amber-700' :
                    'text-red-700'
                  }`}>
                    RD$ {Number(infoSuplidor.disponible).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
              </div>
            </div>
          )}
          {selectedProveedor && infoSuplidor && !infoSuplidor.tiene_asignacion && (presupuestoV2?.distribuir_por === 'suplidor' || presupuestoV2?.distribuir_por === 'mixto') && (
            <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2">
              <p className="text-[10px] text-slate-500 italic">
                Este suplidor no tiene asignación. Sin límite por proveedor — solo aplica el presupuesto total.
              </p>
            </div>
          )}
        </div>

        {/* Asesor IA de caja (reemplaza Dirección de Entrega, sin uso) */}
        <div className="h-full flex flex-col p-3 border border-gray-300 rounded-sm bg-white space-y-2 relative [&_label]:text-[11px] min-h-[140px]">
          <Label className="absolute -top-2 left-3 bg-white px-1 text-violet-600 font-bold text-[10px] uppercase">Asesor IA de caja</Label>
          {!mostrarInteligente ? (
            <div className="flex-1 flex items-center justify-center text-center text-slate-400 text-[12px] px-2">
              {puedeCompraInteligente
                ? <span>Activa <b className="mx-1 text-violet-600">Compra Inteligente</b> (botón abajo) para ver el análisis de caja.</span>
                : <span>🔒 <b className="mx-1 text-violet-600">Asesor IA de caja</b> — disponible en los planes <b>PRO</b> y <b>Enterprise</b>.</span>}
            </div>
          ) : (
          <>
          <Button
            size="sm"
            onClick={pedirAsesorCaja}
            disabled={asesorLoading || analisisItems.length === 0}
            className="bg-violet-600 hover:bg-violet-700 text-white self-start"
          >
            {asesorLoading ? <><Loader2 className="h-4 w-4 mr-1 animate-spin" /> Analizando...</> : <><Brain className="h-4 w-4 mr-1" /> Pedir análisis</>}
          </Button>
          <div className="flex-1 overflow-y-auto text-[12px] pr-1">
            {asesor ? (
              <div className="space-y-1.5">
                <p className="text-slate-700">{asesor.resumen}</p>
                {asesor.riesgos?.length > 0 && (
                  <div>
                    <p className="font-bold text-red-600 text-[11px]">Riesgos</p>
                    <ul className="list-disc ml-4 text-slate-600">{asesor.riesgos.map((r, i) => <li key={i}>{r}</li>)}</ul>
                  </div>
                )}
                {asesor.recomendaciones?.length > 0 && (
                  <div>
                    <p className="font-bold text-emerald-700 text-[11px]">Recomendaciones</p>
                    <ul className="list-disc ml-4 text-slate-600">{asesor.recomendaciones.map((r, i) => <li key={i}>{r}</li>)}</ul>
                  </div>
                )}
                {asesor.prioridad_pago && <p className="text-slate-500 italic">💸 {asesor.prioridad_pago}</p>}
              </div>
            ) : (
              <p className="text-slate-400">Presiona "Pedir análisis" para que la IA evalúe tu orden y la caja (riesgos, qué priorizar y pagos).</p>
            )}
          </div>
          </>
          )}
        </div>

        {/* Detalles de la Orden */}
        <div className="h-full flex flex-col p-3 border border-gray-300 rounded-sm bg-white space-y-2 relative [&_label]:text-[11px] [&_input]:h-7 [&_input]:text-[12px]">
          <Label className="absolute -top-2 left-3 bg-white px-1 text-slate-500 font-bold text-[10px] uppercase">Detalles de la Orden</Label>
          <div className="flex justify-between items-center px-1">
            <Label className="text-gray-500">NUMERO</Label>
            <Input className="w-24 text-center border-slate-400 font-bold" value={orden.numero} onChange={(e) => setOrden({ ...orden, numero: e.target.value })} />
          </div>
          <div className="flex justify-between items-center px-1">
            <Label className="text-gray-500 uppercase">Fecha</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="w-32 justify-end font-normal h-7 text-[12px] px-2">
                  {formatInTimeZone(orden.fecha_orden, 'dd/MM/yyyy')}
                  <Plus className="ml-2 h-3 w-3 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0"><Calendar mode="single" selected={orden.fecha_orden} onSelect={(d) => setOrden({ ...orden, fecha_orden: d })} /></PopoverContent>
            </Popover>
          </div>
          <div className="flex justify-between items-center px-1">
            <Label className="text-gray-500 uppercase">Vence</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="w-32 justify-end font-normal h-7 text-[12px] px-2">
                  {formatInTimeZone(orden.fecha_vencimiento, 'dd/MM/yyyy')}
                  <Plus className="ml-2 h-3 w-3 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0"><Calendar mode="single" selected={orden.fecha_vencimiento} onSelect={(d) => setOrden({ ...orden, fecha_vencimiento: d })} /></PopoverContent>
            </Popover>
          </div>
        </div>
      </div>

      {/* YELLOW STAGING ROW + TABLE */}
      <div className="border border-slate-300 rounded-sm overflow-hidden mb-3 shadow-sm">
        {/* Staging Row - Condicional por tipo de tenant */}
        {isVehicleDealer ? (
          /* ── STAGING ROW PARA DEALER DE VEHÍCULOS ── */
          <div className="bg-yellow-100/80 p-1 flex items-center gap-1 border-b border-slate-200 shadow-sm flex-wrap">
            <Select value={stagingItem.marca_nombre} onValueChange={(v) => setStagingItem({ ...stagingItem, marca_nombre: v, modelo_nombre: '' })}>
              <SelectTrigger className="w-36 h-7 text-xs border-slate-400 bg-white"><SelectValue placeholder="Marca" /></SelectTrigger>
              <SelectContent>
                {catalogMarcas
                  .filter(m => m.activo && (!catalogoSuplidor || catalogoSuplidor.marcas.includes(m.nombre)))
                  .sort((a,b) => a.nombre.localeCompare(b.nombre)).map(m => (
                  <SelectItem key={m.id} value={m.nombre}>{m.nombre}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={stagingItem.modelo_nombre} onValueChange={(v) => setStagingItem({ ...stagingItem, modelo_nombre: v })}>
              <SelectTrigger className="w-36 h-7 text-xs border-slate-400 bg-white"><SelectValue placeholder="Modelo" /></SelectTrigger>
              <SelectContent>
                {(() => {
                  const visibles = catalogModelos.filter(m => m.activo
                    && (!stagingItem.marca_nombre || catalogMarcas.find(ma => ma.nombre === stagingItem.marca_nombre && ma.id === m.marca_id))
                    && (!catalogoSuplidor || catalogoSuplidor.modelos.includes(m.nombre)));
                  // El MISMO motor está escrito de varias formas ("SX2",
                  // "SX2-250CC", "SX2(250CC)"): se muestra una sola vez (se deja
                  // el nombre más corto) para no pedirlo tres veces por error.
                  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/([0-9])CC/g, '$1');
                  const unicos = new Map();
                  for (const m of visibles) {
                    const k = norm(m.nombre);
                    const prev = unicos.get(k);
                    if (!prev || m.nombre.length < prev.nombre.length) unicos.set(k, m);
                  }
                  return [...unicos.values()]
                    .sort((a, b) => a.nombre.localeCompare(b.nombre))
                    .map(m => (
                      <SelectItem key={m.id} value={m.nombre}>{m.nombre}</SelectItem>
                    ));
                })()}
              </SelectContent>
            </Select>
            <Input
              type="number"
              className="w-20 h-7 text-xs border-slate-400 bg-white text-center"
              placeholder="Año"
              value={stagingItem.anio || ''}
              onChange={(e) => setStagingItem({ ...stagingItem, anio: parseInt(e.target.value) || '' })}
            />
            {/* Color: lista con los colores ya registrados de ese modelo.
                Si el modelo aún no tiene colores, queda como texto libre. */}
            {infoModelo?.colores?.length > 0 ? (
              <Select
                value={stagingItem.color || '__todos__'}
                onValueChange={(v) => setStagingItem({ ...stagingItem, color: v === '__todos__' ? '' : v })}
              >
                <SelectTrigger className="w-32 h-7 text-xs border-slate-400 bg-white"><SelectValue placeholder="Color" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__todos__">Todos los colores</SelectItem>
                  {infoModelo.colores.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                className="w-28 h-7 text-xs border-slate-400 bg-white"
                placeholder="Color"
                value={stagingItem.color || ''}
                onChange={(e) => setStagingItem({ ...stagingItem, color: e.target.value.toUpperCase() })}
              />
            )}
            <Input
              type="number"
              className="w-16 h-7 text-xs border-slate-400 bg-white text-center"
              placeholder="Cant."
              value={stagingItem.cantidad || ''}
              onChange={(e) => setStagingItem({ ...stagingItem, cantidad: parseFloat(e.target.value) || 0 })}
            />
            <Input
              type="text" inputMode="decimal"
              className="w-24 h-7 text-xs border-slate-400 bg-white text-right"
              placeholder="Precio"
              value={fmtMontoInput(stagingItem.precio || '')}
              onChange={(e) => setStagingItem({ ...stagingItem, precio: parseFloat(parseMontoInput(e.target.value)) || 0 })}
            />
            <Button className="h-7 px-3 bg-morla-blue text-white" onClick={addStagingToDetails}>Ok</Button>
            {/* Stock real del modelo elegido (unidades sin vender), último
                costo pagado y rotación: para decidir cuánto pedir. */}
            {infoModelo && (
              <div className="flex items-center gap-2 ml-1 text-[11px]">
                <span className={`px-1.5 py-0.5 rounded font-bold border ${
                  Number(infoModelo.unidades) > 0
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`} title="Unidades de este modelo en inventario (sin vender)">
                  En stock: {Number(infoModelo.unidades) || 0}
                </span>
                <span className="px-1.5 py-0.5 rounded font-bold bg-slate-100 text-slate-600 border border-slate-200"
                      title="Unidades despachadas en los últimos 90 días">
                  Vendidas 90d: {Number(infoModelo.vendidas_90d) || 0}
                </span>
                {Number(infoModelo.ultimo_costo) > 0 && (
                  <span className="px-1.5 py-0.5 rounded font-bold bg-blue-50 text-blue-700 border border-blue-200"
                        title="Costo de la última compra de este modelo">
                    Últ. costo: {Number(infoModelo.ultimo_costo).toLocaleString('es-DO', { maximumFractionDigits: 2 })}
                  </span>
                )}
              </div>
            )}
            <Button variant="outline" className="h-7 w-7 p-0 text-red-600" onClick={resetStaging}><X className="h-4 w-4" /></Button>
          </div>
        ) : (
          /* ── STAGING ROW ORIGINAL (REPUESTOS) ── */
          <div className="bg-yellow-100/80 p-1 flex items-center gap-1 border-b border-slate-200 shadow-sm">
            <Button
              variant="outline"
              className="h-7 w-7 p-0 border-emerald-500 text-emerald-700 hover:bg-emerald-50"
              onClick={abrirNuevoProducto}
              title="Crear producto nuevo y agregarlo a esta orden"
            >
              <Plus className="h-4 w-4" />
            </Button>
            <div className="relative">
              <Input
                id="staging-codigo-input"
                className="w-32 h-7 text-xs border-slate-400 bg-white pr-7"
                placeholder="Codigo"
                value={stagingItem.codigo}
                onChange={(e) => setStagingItem(conCodigoTecleado(stagingItem, e.target.value, codigoCargado))}
                onKeyDown={(e) => {
                  if (e.key === 'F3') {
                    setIsSearchModalOpen(true);
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    lookupProductByCode(stagingItem.codigo);
                  }
                }}
              />
              <Button
                variant="ghost"
                className="absolute right-0 top-0 h-7 w-7 p-0 hover:bg-transparent"
                onClick={() => setIsSearchModalOpen(true)}
              >
                <Search className="h-3 w-3 text-slate-500" />
              </Button>
            </div>
            <Input
              className="flex-1 h-7 text-xs border-slate-400 bg-slate-50 font-medium truncate"
              placeholder="Descripcion del Producto"
              value={stagingItem.descripcion}
              readOnly
            />
            <Input
              id="staging-cantidad-input"
              type="number"
              className="w-16 h-7 text-xs border-slate-400 bg-white text-center"
              value={stagingItem.cantidad || ''}
              onChange={(e) => setStagingItem({ ...stagingItem, cantidad: parseFloat(e.target.value) || 0 })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  document.getElementById('staging-ok-button')?.focus();
                }
              }}
            />
            <Select value={stagingItem.unidad} onValueChange={(v) => setStagingItem({ ...stagingItem, unidad: v })}>
              <SelectTrigger className="w-20 h-7 text-xs border-slate-400 bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="UND">UND</SelectItem>
                <SelectItem value="CAJA">CAJA</SelectItem>
              </SelectContent>
            </Select>
            <Input
              type="text" inputMode="decimal"
              className="w-24 h-7 text-xs border-slate-400 bg-white text-right"
              value={fmtMontoInput(stagingItem.precio || '')}
              onChange={(e) => setStagingItem({ ...stagingItem, precio: parseFloat(parseMontoInput(e.target.value)) || 0 })}
            />
            <Input
              type="number"
              className="w-16 h-7 text-xs border-slate-400 bg-white text-right"
              placeholder="%Desc"
              value={stagingItem.descuento_pct || ''}
              onChange={(e) => setStagingItem({ ...stagingItem, descuento_pct: parseFloat(e.target.value) || 0 })}
            />
            <Button id="staging-ok-button" className="h-7 px-3 bg-morla-blue text-white" onClick={addStagingToDetails}>Ok</Button>
            <Button variant="ghost" className="h-7 w-7 p-0" onClick={() => setIsSearchModalOpen(true)}><Bot className="h-4 w-4" /></Button>
            <Button variant="outline" className="h-7 w-7 p-0 text-red-600" onClick={resetStaging}><X className="h-4 w-4" /></Button>
          </div>
        )}

        <div className="max-h-[350px] overflow-y-auto">
          <Table className="text-[12px]">
            <TableHeader className="bg-slate-50 sticky top-0 z-10 shadow-sm">
              {isVehicleDealer ? (
                /* ── ENCABEZADOS DEALER VEHÍCULOS ── */
                <TableRow className="[&_th]:py-1.5 [&_th]:text-slate-600 uppercase text-[11px]">
                  <TableHead className="w-28">Marca</TableHead>
                  <TableHead className="w-32">Modelo</TableHead>
                  <TableHead className="w-16 text-center">Año</TableHead>
                  <TableHead className="w-28">Color</TableHead>
                  <TableHead className="w-20 text-center">Cant.</TableHead>
                  <TableHead className="w-20 text-center">EXIST.</TableHead>
                  <TableHead className="w-28 text-right">Precio</TableHead>
                  <TableHead className="w-24 text-right">ITBIS</TableHead>
                  <TableHead className="w-32 text-right">Importe</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              ) : (
                /* ── ENCABEZADOS ORIGINALES ── */
                <TableRow className="[&_th]:py-1.5 [&_th]:text-slate-600 uppercase text-[11px]">
                  <TableHead className="w-32">Codigo</TableHead>
                  <TableHead>Descripcion</TableHead>
                  <TableHead className="w-24 text-center">Cant.</TableHead>
                  <TableHead className="w-20 text-center">EXIST.</TableHead>
                  <TableHead className="w-28 text-right">Precio</TableHead>
                  <TableHead className="w-20 text-right">Desc.</TableHead>
                  <TableHead className="w-24 text-right">ITBIS</TableHead>
                  <TableHead className="w-32 text-right">Importe</TableHead>
                  <TableHead className="w-36 text-center">Decision</TableHead>
                  {mostrarInteligente && <TableHead className="w-24 text-center">Prioridad</TableHead>}
                  <TableHead className="w-10" />
                </TableRow>
              )}
            </TableHeader>
            <TableBody>
              {detallesVisibles.length === 0 ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={i} className="h-7 border-b border-slate-100">
                    {Array.from({ length: isVehicleDealer ? 10 : (mostrarInteligente ? 11 : 10) }).map((_, j) => (
                      <TableCell key={j} className="p-0 border-r border-slate-50 last:border-r-0 h-7" />
                    ))}
                  </TableRow>
                ))
              ) : (
                detallesVisibles.map((d) => {
                  const puedeMarcarNoSuplido = ['Enviada', 'Parcial'].includes(orden.estado)
                    && !['recibida', 'cancelada'].includes(d.estado_linea || '');
                  const decision = d.decision_estado || DECISION_DEFAULT;
                  const decisionMeta = DECISION_OPTIONS[decision] || DECISION_OPTIONS[DECISION_DEFAULT];
                  const pedidoHoy = isDetallePedidoHoy(d);
                  return (
                  <TableRow
                    key={d.id}
                    className={`h-7 border-b border-slate-100 hover:bg-blue-50 cursor-pointer transition-colors group ${pedidoHoy ? '' : 'bg-slate-50/70 opacity-75'}`}
                    onDoubleClick={() => handleEditDetalle(d)}
                    onContextMenu={(e) => {
                      // Clic derecho → menú "Enviar a Suplidor Virtual"
                      if (!d.producto_id) return;
                      e.preventDefault();
                      setSupVirtMenu({ detalle: d, x: e.clientX, y: e.clientY });
                    }}
                  >
                    {isVehicleDealer ? (
                      /* ── FILA DEALER VEHÍCULOS ── */
                      <>
                        <TableCell className="py-0 px-2 font-bold text-slate-700">{d.marca_nombre || '—'}</TableCell>
                        <TableCell className="py-0 px-2 font-medium">{d.modelo_nombre || '—'}</TableCell>
                        <TableCell className="py-0 px-2 text-center">{d.anio || '—'}</TableCell>
                        <TableCell className="py-0 px-2 uppercase">{d.color || '—'}</TableCell>
                        <TableCell className="py-0 px-2 text-center text-blue-700 font-bold">{d.cantidad}</TableCell>
                        <TableCell className="py-0 px-2 text-center font-bold" style={{ color: (d.existencia ?? 0) <= 0 ? '#dc2626' : '#059669' }}>{d.existencia ?? 0}</TableCell>
                        <TableCell className="py-0 px-2 text-right font-mono">{Number(d.precio || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                        <TableCell className="py-0 px-2 text-right text-slate-500 text-[10px]">{desgloseLinea(d, orden.aplicar_itbis, orden.itbis_incluido).itbis.toFixed(2)}</TableCell>
                        <TableCell className="py-0 px-2 text-right font-bold text-slate-800">{Number(d.importe || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                      </>
                    ) : (
                      /* ── FILA ORIGINAL ── */
                      <>
                        <TableCell className="py-0 px-2 text-slate-700 font-medium">
                          <div className="flex items-center gap-1">
                            {/* Sin producto: viene del Suplidor Virtual, anotada a
                                mano y sin catalogar. Aquí se le pone el código. */}
                            {!d.producto_id ? (
                              <>
                              <button
                                onClick={(e) => { e.stopPropagation(); abrirCodigoParaLinea(d); }}
                                className="px-1.5 py-0 rounded text-[10px] font-bold bg-amber-100 text-amber-800 hover:bg-amber-200 border border-amber-300 flex items-center gap-0.5"
                                title="Esta pieza no tiene código. Clic para crearla y ponerle el suyo."
                              >
                                <Plus className="w-3 h-3" /> código
                              </button>
                              {/* El código que trajo del suplidor se sigue
                                  viendo: es el que hay que reutilizar. */}
                              {d.codigo && (
                                <span className="text-slate-400 text-[10px] font-mono">{d.codigo}</span>
                              )}
                              </>
                            ) : d.codigo}
                            {equivalentesMap[d.producto_id] && (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <button
                                    onClick={(e) => e.stopPropagation()}
                                    className="px-1 py-0 rounded text-[9px] font-bold bg-purple-100 text-purple-700 hover:bg-purple-200 flex items-center gap-0.5"
                                    title="Productos equivalentes disponibles"
                                  >
                                    🔗 {equivalentesMap[d.producto_id].length}
                                  </button>
                                </PopoverTrigger>
                                <PopoverContent className="w-80 p-2" align="start" onClick={(e) => e.stopPropagation()}>
                                  <p className="text-[11px] font-bold text-purple-700 mb-1 pb-1 border-b border-purple-100">
                                    🔗 Equivalentes del mismo grupo
                                  </p>
                                  <div className="space-y-1">
                                    {equivalentesMap[d.producto_id].map(eq => (
                                      <div key={eq.producto_id} className="text-[10px] bg-slate-50 rounded p-1.5">
                                        <div className="flex items-center gap-1">
                                          <span className="font-mono font-bold text-slate-700">{eq.codigo}</span>
                                          {eq.prioridad === 1 && <span className="text-amber-500" title="Preferido">⭐</span>}
                                          <span className="ml-auto font-mono text-[9px] text-slate-500">RD$ {Number(eq.precio).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                        </div>
                                        <p className="text-slate-600 truncate">{eq.descripcion}</p>
                                        <div className="flex items-center gap-3 mt-0.5 text-[9px]">
                                          <span className={eq.existencia > 0 ? 'text-emerald-700 font-bold' : 'text-red-600'}>
                                            Stock: {eq.existencia}
                                          </span>
                                          <span className="text-slate-500">Vendió 30d: <b>{eq.ventas_30d}</b></span>
                                          {eq.margen_pct > 0 && <span className="text-slate-500">Mg: {eq.margen_pct}%</span>}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                  <p className="text-[9px] text-slate-400 italic mt-2">
                                    💡 Considerá la rotación combinada al definir cantidad
                                  </p>
                                </PopoverContent>
                              </Popover>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="py-0 px-2 uppercase truncate max-w-[300px]">{d.descripcion}</TableCell>
                        <TableCell className="py-0 px-2 text-center text-blue-700 font-bold select-none">
                          <div className="flex items-center justify-center gap-1">
                            <span>{d.cantidad} {d.unidad}</span>
                            {d._razon_ajuste && (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <button
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-[9px] px-1 py-0 rounded-full bg-amber-100 text-amber-700 font-bold hover:bg-amber-200"
                                    title={d._razon_ajuste}
                                  >
                                    🔗
                                  </button>
                                </PopoverTrigger>
                                <PopoverContent className="w-72 p-2" align="center" onClick={(e) => e.stopPropagation()}>
                                  <p className="text-[11px] font-bold text-amber-800 mb-1">⚙️ Ajustado por grupo</p>
                                  <p className="text-[10px] text-slate-600 mb-1">
                                    Grupo: <b>{d._grupo_nombre}</b>
                                    {d._es_preferido && <span className="ml-1 text-amber-600">⭐ Preferido</span>}
                                  </p>
                                  <p className="text-[10px] text-slate-500 mb-1">
                                    Original sugerido: <s>{d._cantidad_original}</s> · Ajustado: <b className="text-blue-700">{d.cantidad}</b>
                                  </p>
                                  <p className="text-[10px] text-slate-700 italic">{d._razon_ajuste}</p>
                                </PopoverContent>
                              </Popover>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="py-0 px-2 text-center font-bold" style={{ color: (d.existencia ?? 0) <= 0 ? '#dc2626' : '#059669' }}>{d.existencia ?? 0}</TableCell>
                        <TableCell className="py-0 px-2 text-right font-mono">{Number(d.precio || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                        <TableCell className="py-0 px-2 text-right text-slate-500">{pctDescuentoTexto(d.descuento_pct)}</TableCell>
                        <TableCell className="py-0 px-2 text-right text-slate-500 text-[10px]">{desgloseLinea(d, orden.aplicar_itbis, orden.itbis_incluido).itbis.toFixed(2)}</TableCell>
                        <TableCell className={`py-0 px-2 text-right font-bold ${pedidoHoy ? 'text-slate-800' : 'text-slate-400 line-through'}`}>{Number(d.importe || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                        <TableCell className="py-0 px-1 text-center" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                          <Select value={decision} onValueChange={(value) => handleDecisionDetalle(d.id, value)}>
                            <SelectTrigger className={`h-6 w-32 px-2 text-[10px] font-bold border ${decisionMeta.cls}`}>
                              <span className="truncate">{decisionMeta.short}</span>
                            </SelectTrigger>
                            <SelectContent>
                              {Object.entries(DECISION_OPTIONS).map(([key, opt]) => (
                                <SelectItem key={key} value={key}>{opt.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        {mostrarInteligente && (
                          <TableCell className="py-0 px-2 text-center">
                            {d.producto_id && prioridadMap[d.producto_id] ? (
                              <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${PRIO_BADGE[prioridadMap[d.producto_id]].cls}`}>{PRIO_BADGE[prioridadMap[d.producto_id]].txt}</span>
                            ) : null}
                          </TableCell>
                        )}
                      </>
                    )}
                    <TableCell className="py-0 px-1 text-center">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 opacity-0 group-hover:opacity-100 transition-opacity"
                        title={puedeMarcarNoSuplido ? 'No suplido: cancela el pendiente para recomendarlo nuevamente' : 'Eliminar linea'}
                        onClick={() => (puedeMarcarNoSuplido ? handleNoSuplidoDetalle(d) : removeDetalle(d.id))}
                      >
                        {puedeMarcarNoSuplido ? (
                          <PackageX className="h-3 w-3 text-amber-600" />
                        ) : (
                          <Trash2 className="h-3 w-3 text-red-500" />
                        )}
                      </Button>
                    </TableCell>
                  </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Lo descartado no se pierde: se graba con su decisión. Aquí se ve. */}
      {descartadasCount > 0 && (
        <div className="-mt-2 mb-3 flex items-center gap-2 px-2 text-[11px] text-slate-500">
          <span>
            {descartadasCount} descartada{descartadasCount !== 1 ? 's' : ''} fuera de la lista
            {' '}(se graban con su decisión)
          </span>
          <button
            type="button"
            className="text-blue-600 hover:underline font-semibold"
            onClick={() => setVerDescartadas((v) => !v)}
          >
            {verDescartadas ? 'Ocultarlas' : 'Verlas'}
          </button>
        </div>
      )}

      {/* LO QUE ESTÁ ANOTADO EN EL SUPLIDOR VIRTUAL Y PARECE DE ESTE SUPLIDOR.
          Va al final de la lista: según se descarta lo que el suplidor no
          tiene, aquí aparece lo siguiente que preguntarle. */}
      <SugerenciasSuplidorVirtual
        suplidorId={selectedProveedor?.id || null}
        suplidorNombre={selectedProveedor?.nombre || ''}
        descripcionesEnOrden={detalles.map(d => d.descripcion)}
        onAgregar={agregarPendientesVirtuales}
        recargar={svRecargar}
      />

      {/* Footer Area */}
      <div className="grid grid-cols-1 md:grid-cols-[70%_30%] gap-4 mt-2">
        <div className="space-y-3">
          <div className="relative">
            <Label className="absolute -top-2 left-3 bg-white px-1 text-slate-500 font-bold text-[10px] uppercase">Notas / Comentario</Label>
            <Textarea value={orden.notas} onChange={(e) => setOrden({ ...orden, notas: e.target.value })} rows={4} className="border-slate-300 shadow-inner" />
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button className="bg-slate-800 text-white hover:bg-slate-700" onClick={handleOrdenAutomatica} disabled={!selectedProveedor || isGenerating}>
              {isGenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Bot className="mr-2 h-4 w-4 text-green-400" />}
              ORDEN AUTOMATICA
            </Button>
            {puedeCompraInteligente && (
              <Button
                className={`text-white ${mostrarInteligente ? 'bg-violet-800 hover:bg-violet-900' : 'bg-violet-600 hover:bg-violet-700'}`}
                onClick={() => setMostrarInteligente(v => !v)}
                disabled={!selectedProveedor}
              >
                <Wallet className="mr-2 h-4 w-4" />
                COMPRA INTELIGENTE {mostrarInteligente ? '✓' : ''}
              </Button>
            )}
            {puedeCompraInteligente && (
              <Button
                variant="outline"
                className="border-violet-300 text-violet-700 hover:bg-violet-50"
                onClick={abrirConfigModal}
                title="Configurar presupuesto mensual, incremento automático y control estricto"
              >
                <Cog className="h-4 w-4" />
              </Button>
            )}
            {/* Pago comprometido por mes (CxP pendientes): lo que YA hay que
                pagar cada mes, para no comprometer de más en esta orden. */}
            {compromisosMes?.meses?.length > 0 && (
              <div className="px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50/60">
                <div className="flex items-center gap-2 mb-1">
                  <Wallet className="h-3.5 w-3.5 text-indigo-700" />
                  <span className="text-[11px] font-bold uppercase tracking-wide text-indigo-900">
                    Pago comprometido por mes
                    {selectedProveedor?.nombre ? ` · ${selectedProveedor.nombre}` : ' · todos los suplidores'}
                  </span>
                  {Number(compromisosMes.vencido) > 0 && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
                      Vencido: RD$ {Number(compromisosMes.vencido).toLocaleString('es-DO', { maximumFractionDigits: 0 })}
                    </span>
                  )}
                </div>
                {/* Suplidor que factura en US$: se muestra en su moneda (el
                    equivalente en RD$ cambia con la tasa). */}
                {(() => {
                  const enUSD = String(selectedProveedor?.moneda || '').toUpperCase() === 'USD'
                    && compromisosMes.meses.some(m => Number(m.monto_usd) > 0);
                  const sim = enUSD ? 'US$' : 'RD$';
                  const val = (m) => Number(enUSD ? m.monto_usd : m.monto) || 0;
                  const totalUSD = compromisosMes.meses.reduce((s, m) => s + (Number(m.monto_usd) || 0), 0);

                  // Pagaré proyectado de ESTA orden: el total se reparte en las
                  // cuotas típicas del suplidor y se suma a los próximos meses,
                  // para ver cómo quedaría el pago de cada mes si se compra.
                  const nCuotas = Number(compromisosMes.cuotas_tipicas) || 0;
                  const totalOrdenRD = Number(totals.total_orden) || 0;
                  const cuotaRD = nCuotas > 1 ? totalOrdenRD / nCuotas : 0;
                  const cuota = enUSD ? (tasaDiaOC > 0 ? cuotaRD / tasaDiaOC : 0) : cuotaRD;
                  // Se suma a partir del mes que viene, tantos meses como cuotas.
                  const hoy = new Date();
                  const desde = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1);
                  const mesesOrden = new Set();
                  for (let i = 0; i < nCuotas; i++) {
                    const d = new Date(desde.getFullYear(), desde.getMonth() + i, 1);
                    mesesOrden.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
                  }
                  const proyecta = cuota > 0;

                  return (
                    <>
                      <div className="flex gap-3 flex-wrap">
                        {compromisosMes.meses.map((m) => {
                          const suma = proyecta && mesesOrden.has(m.mes) ? cuota : 0;
                          return (
                            <div key={m.mes} className="text-[11px] leading-tight">
                              <div className="font-bold text-slate-500 uppercase">{m.mes}</div>
                              <div className={`font-black ${Number(m.vencido) > 0 ? 'text-rose-600' : 'text-indigo-800'}`}>
                                {sim} {val(m).toLocaleString('es-DO', { maximumFractionDigits: 0 })}
                              </div>
                              {suma > 0 ? (
                                <>
                                  <div className="text-emerald-700 font-bold">
                                    + {suma.toLocaleString('es-DO', { maximumFractionDigits: 0 })}
                                  </div>
                                  <div className="font-black text-slate-900 border-t border-indigo-200 mt-0.5 pt-0.5">
                                    {(val(m) + suma).toLocaleString('es-DO', { maximumFractionDigits: 0 })}
                                  </div>
                                </>
                              ) : (
                                <div className="text-slate-400">{m.cuotas} cuota{Number(m.cuotas) !== 1 ? 's' : ''}</div>
                              )}
                            </div>
                          );
                        })}
                        <div className="text-[11px] leading-tight border-l pl-3 border-indigo-200">
                          <div className="font-bold text-slate-500 uppercase">Total</div>
                          <div className="font-black text-indigo-900">
                            {sim} {(enUSD ? totalUSD : Number(compromisosMes.total_pendiente)).toLocaleString('es-DO', { maximumFractionDigits: 0 })}
                          </div>
                          {proyecta ? (
                            <>
                              <div className="text-emerald-700 font-bold">
                                + {(cuota * nCuotas).toLocaleString('es-DO', { maximumFractionDigits: 0 })}
                              </div>
                              <div className="font-black text-slate-900 border-t border-indigo-200 mt-0.5 pt-0.5">
                                {((enUSD ? totalUSD : Number(compromisosMes.total_pendiente)) + cuota * nCuotas)
                                  .toLocaleString('es-DO', { maximumFractionDigits: 0 })}
                              </div>
                            </>
                          ) : (
                            <div className="text-slate-400">pendiente</div>
                          )}
                        </div>
                      </div>
                      {proyecta && (
                        <p className="text-[10px] text-emerald-700 mt-1">
                          En verde: esta orden repartida en {nCuotas} pagarés de {sim} {cuota.toLocaleString('es-DO', { maximumFractionDigits: 2 })}
                          {enUSD && tasaDiaOC > 0 ? ` (tasa ${tasaDiaOC})` : ''} · abajo el total que pagarías ese mes.
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* Alerta de equivalentes en la misma orden (potencial duplicacion) */}
            {equivalentesDuplicados.length > 0 && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg border-2 border-amber-300 bg-amber-50 animate-pulse">
                <AlertTriangle className="h-4 w-4 text-amber-700 flex-shrink-0" />
                <div className="text-[11px] leading-tight">
                  <p className="font-bold text-amber-900">
                    ⚠️ {equivalentesDuplicados.length} par{equivalentesDuplicados.length !== 1 ? 'es' : ''} equivalente{equivalentesDuplicados.length !== 1 ? 's' : ''} en esta orden
                  </p>
                  <p className="text-amber-700 text-[10px]">
                    Posible duplicación de stock. Revisá los códigos con 🔗 violeta.
                  </p>
                </div>
              </div>
            )}
            {mostrarInteligente && sugerenciaCompra && (
              <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${sugerenciaCompra.totalUrgente > 0 ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
                {sugerenciaCompra.totalUrgente > 0 ? (
                  <>
                    <span className="text-xs text-slate-500">💡 Compra urgente sugerida:</span>
                    <span className="font-bold text-red-600">RD$ {sugerenciaCompra.totalUrgente.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </>
                ) : (
                  <span className="text-xs text-slate-500">💡 Sin compras urgentes por ahora</span>
                )}
              </div>
            )}
            {/* Contador del ritual con el suplidor: confirmadas vs por confirmar */}
            {(() => {
              const conProd = detalles.filter(d => d.producto_id || d.codigo);
              const confirmadas = conProd.filter(d => d.decision_estado === 'pedido').length;
              const sinConfirmar = conProd.filter(d => (d.decision_estado || DECISION_DEFAULT) === DECISION_DEFAULT).length;
              if (confirmadas + sinConfirmar === 0) return null;
              return sinConfirmar === 0 ? (
                <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50 text-[11px] font-bold text-emerald-700">
                  ✔ Todas confirmadas con el suplidor ({confirmadas})
                </div>
              ) : (
                <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-[11px] text-amber-800"
                  title="Marca cada línea como 'Pedido ✓' en la columna Decisión conforme el suplidor te la confirma">
                  ✔ <b>{confirmadas}</b> confirmadas · faltan <b>{sinConfirmar}</b> por confirmar
                </div>
              );
            })()}
            {/* Calibración de lead time del suplidor (auto, con su historial) */}
            {leadInfo && (
              <div
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-200 bg-sky-50 text-[11px] text-sky-800"
                title={leadInfo.calibrado
                  ? `Calculado del historial: entrega en ~${leadInfo.lead_dias} día(s), le compras cada ~${leadInfo.ciclo_dias} día(s). La Orden Automática pide para cubrir ${leadInfo.cobertura_objetivo} días y reordena al quedar ${leadInfo.cobertura_reorden} días de stock.`
                  : 'Aún sin historial suficiente: usando valores estándar (entrega 7d, ciclo 7d). Se calibra solo con cada compra.'}
              >
                <span>📦</span>
                <span>
                  Entrega ~<b>{leadInfo.lead_dias}d</b> · compras cada ~<b>{leadInfo.ciclo_dias}d</b> → pide para <b>{leadInfo.cobertura_objetivo}d</b>
                  {!leadInfo.calibrado && <span className="text-sky-500"> (estándar)</span>}
                </span>
              </div>
            )}

            {/* Boton Optimizar Compra (Fase B v2) — aparece cuando la orden excede el presupuesto disponible */}
            {presupuestoV2 && Number(totals.total_orden) > Number(presupuestoV2.disponible || 0) && Number(presupuestoV2.disponible || 0) > 0 && (
              <Button
                onClick={handleOptimizarOrden}
                disabled={optimizando || !detalles?.length}
                className="bg-amber-500 hover:bg-amber-600 text-white font-bold"
                title={`Tu orden de RD$ ${Number(totals.total_orden).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} excede el presupuesto disponible de RD$ ${Number(presupuestoV2.disponible).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Hacé click para recortar items sin rotación.`}
              >
                {optimizando
                  ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Optimizando...</>
                  : <>✨ Optimizar Compra</>}
              </Button>
            )}
          </div>

          {/* Franja de análisis de caja (inline, sin ventana aparte).
              items-start: cada tarjeta con su altura natural — sin el hueco
              vacío que dejaba estirarlas a la altura de la de Recuperación. */}
          {mostrarInteligente && sugerenciaCompra && (
            <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 items-start">
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <p className="text-[10px] uppercase text-slate-400 font-bold">Sugerido inicial</p>
                <p className="font-bold text-slate-800 text-sm">RD$ {decisionTotals.total_sugerido.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                {decisionTotals.count_excluido > 0 && (
                  <p className="text-[9px] text-slate-400 mt-0.5">{decisionTotals.count_excluido} linea(s) fuera</p>
                )}
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                <p className="text-[10px] uppercase text-emerald-600 font-bold">A pedir hoy</p>
                <p className="font-bold text-emerald-700 text-sm">RD$ {decisionTotals.pedir_hoy.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                {decisionTotals.excluido > 0 && (
                  <p className="text-[9px] text-emerald-700 mt-0.5">Bajo RD$ {decisionTotals.excluido.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                )}
              </div>
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2">
                <p className="text-[10px] uppercase text-red-500 font-bold">🔴 Urgente {sugerenciaCompra.countUrgente ? `(${sugerenciaCompra.countUrgente})` : ''}</p>
                <p className="font-bold text-red-700 text-sm">RD$ {sugerenciaCompra.totalUrgente.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                <p className="text-[10px] uppercase text-amber-600 font-bold">🟡 Próxima {sugerenciaCompra.countProxima ? `(${sugerenciaCompra.countProxima})` : ''}</p>
                <p className="font-bold text-amber-700 text-sm">RD$ {sugerenciaCompra.totalProxima.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[10px] uppercase text-slate-400 font-bold">⚪ Puede esperar {sugerenciaCompra.countEsperar ? `(${sugerenciaCompra.countEsperar})` : ''}</p>
                <p className="font-bold text-slate-600 text-sm">RD$ {sugerenciaCompra.totalEsperar.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
              </div>
              {/* Salud de caja en la fila, al lado de "Puede esperar" */}
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <p className="text-[10px] uppercase text-slate-400 font-bold">Salud de caja</p>
                <p className={`font-bold text-sm ${sugerenciaCompra.salud_caja === 'tension' ? 'text-red-600' : sugerenciaCompra.salud_caja === 'ajustada' ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {sugerenciaCompra.salud_caja === 'tension' ? 'En tensión' : sugerenciaCompra.salud_caja === 'ajustada' ? 'Ajustada' : 'Sana'}
                </p>
              </div>
              {/* Presupuesto/Recuperación: franja HORIZONTAL a lo ancho (ocupa menos alto) */}
              {(() => {
                const presup = Number(sugerenciaCompra.presupuesto) || 0;
                const dispOriginal = Number(sugerenciaCompra.disponible) || 0;
                const ordenActual = Number(totals.total_orden) || 0;
                const dispDespues = dispOriginal - ordenActual;
                const ratioDisp = presup > 0 ? Math.max(0, dispDespues) / presup : 0;
                const colorDispDespues = dispDespues < 0 ? 'text-red-600' : dispDespues / Math.max(1, presup) < 0.10 ? 'text-amber-600' : 'text-emerald-600';
                const fmtRD = (n) => Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                return (
                  <div className={`col-span-full rounded-lg border-2 px-3 py-1.5 ${dispDespues < 0 ? 'border-red-400 bg-red-50 animate-pulse' : dispDespues / Math.max(1, presup) < 0.10 ? 'border-amber-300 bg-amber-50' : 'border-violet-200 bg-violet-50'}`}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <div className="shrink-0">
                        <p className="text-[10px] uppercase text-violet-500 font-bold leading-tight">
                          {sugerenciaCompra.modo_distribucion === 'recuperacion'
                            ? `Recuperacion ${selectedProveedor?.nombre?.slice(0, 12) || 'suplidor'}`
                            : sugerenciaCompra.modo_distribucion === 'presupuesto_fijo'
                            ? 'Presupuesto fijo mensual'
                            : sugerenciaCompra.modo_distribucion === 'sin_deuda'
                            ? `${selectedProveedor?.nombre?.slice(0, 14) || 'suplidor'} (al dia)`
                            : sugerenciaCompra.modo_distribucion
                            ? `Presup. ${selectedProveedor?.nombre?.slice(0, 12) || 'suplidor'}`
                            : `Presupuesto mes ${sugerenciaCompra.modo === 'manual' ? '(manual)' : '(auto)'}`}
                        </p>
                        <p className="font-bold text-violet-700 text-sm leading-tight">RD$ {fmtRD(presup)}</p>
                      </div>
                      {sugerenciaCompra.modo_distribucion === 'recuperacion' ? (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-slate-500 leading-tight">
                          <span>Le pagaste (30d): <b className="text-emerald-700">RD$ {fmtRD(sugerenciaCompra.pagos_suplidor_30d)}</b></span>
                          <span>× {Number(sugerenciaCompra.factor_recuperacion || 0.85).toFixed(2)} = libera <b className="text-violet-700">RD$ {fmtRD(sugerenciaCompra.fondo_liberado)}</b></span>
                          <span>− compraste (30d): RD$ {fmtRD(sugerenciaCompra.comprado)}</span>
                          <span className="font-bold text-violet-700">= Disp: RD$ {fmtRD(dispOriginal)}</span>
                          {ordenActual > 0 && (
                            <>
                              <span>− esta orden: RD$ {fmtRD(ordenActual)}</span>
                              <span className={`font-bold ${colorDispDespues}`}>= Quedaría: RD$ {fmtRD(dispDespues)}{dispDespues < 0 && ' ⚠️'}</span>
                            </>
                          )}
                          <span className="text-amber-700">· Aun le debes: RD$ {fmtRD(sugerenciaCompra.deuda_suplidor)}</span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-slate-500 leading-tight">
                          <span className="text-violet-600">Disp ahora: <b>RD$ {fmtRD(dispOriginal)}</b></span>
                          {ordenActual > 0 && (
                            <>
                              <span>− esta orden: RD$ {fmtRD(ordenActual)}</span>
                              <span className={`font-bold ${colorDispDespues}`}>= Quedaría: RD$ {fmtRD(dispDespues)}{dispDespues < 0 && ' ⚠️'}</span>
                            </>
                          )}
                          {sugerenciaCompra.modo_distribucion === 'sin_deuda' && (
                            <span className="text-emerald-600 italic">Al día con este suplidor · límite = caja global</span>
                          )}
                        </div>
                      )}
                    </div>
                    {/* Barra visual del progreso disponible */}
                    <div className="h-1.5 w-full bg-slate-200 rounded-full mt-1 overflow-hidden">
                      <div
                        className={`h-full transition-all ${dispDespues < 0 ? 'bg-red-500' : dispDespues / Math.max(1, presup) < 0.10 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${Math.min(100, Math.max(0, ratioDisp * 100))}%` }}
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        <div className="p-3 border border-slate-300 rounded-sm bg-slate-50/50 space-y-2 relative shadow-md">
          {/* Antes eran dos casillas, "Aplicar ITBIS" e "ITBIS incluido?", que
              se leian como lo mismo. Son tres situaciones distintas y ahora se
              eligen de una: el precio ya trae ITBIS, no lo trae, o no hay. */}
          <div className="flex flex-col space-y-1 mb-2 border-b border-slate-200 pb-2">
            <Label className="text-[10px] font-bold text-slate-500 uppercase">Precios del suplidor</Label>
            <Select
              value={!orden.aplicar_itbis ? 'exento' : (orden.itbis_incluido ? 'incluido' : 'mas_itbis')}
              onValueChange={(v) => setOrden({
                ...orden,
                aplicar_itbis: v !== 'exento',
                itbis_incluido: v === 'incluido',
              })}
            >
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="incluido">Ya incluyen ITBIS</SelectItem>
                <SelectItem value="mas_itbis">Sin ITBIS (se le suma)</SelectItem>
                <SelectItem value="exento">Exento (sin ITBIS)</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[10px] text-slate-500 leading-tight">
              {!orden.aplicar_itbis
                ? 'No se cobra ITBIS en esta orden.'
                : orden.itbis_incluido
                  ? 'El costo que ves viene de la última factura, con su ITBIS dentro. Se desglosa, no se suma.'
                  : 'Al costo que ves se le agrega el ITBIS encima.'}
            </p>
          </div>

          <div className="flex flex-col space-y-0.5 text-[12px]">
            <div className="flex justify-between text-slate-600"><span>Total Exento</span><span className="font-bold">{Number(totals.total_exento || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
            <div className="flex justify-between text-slate-600"><span>Total Gravado</span><span className="font-bold">{Number(totals.total_gravado || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
            <div className="flex justify-between text-slate-600"><span>Descuento</span><span className="font-bold text-red-600">{Number(totals.descuento_total || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
            <div className="flex justify-between text-slate-600 border-b border-slate-200 pb-1.5"><span>ITBIS</span><span className="font-bold">{Number(totals.itbis_total || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
            {decisionTotals.excluido > 0 && (
              <div className="flex justify-between text-amber-700 bg-amber-50 px-2 py-1 rounded border border-amber-100">
                <span>Fuera de pedido</span>
                <span className="font-bold">{Number(decisionTotals.excluido || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            )}
            <div className="flex justify-between items-center bg-yellow-50 p-2 mt-1 border border-yellow-200 rounded-sm">
              <span className="text-morla-blue font-bold text-lg">A PEDIR</span>
              <span className="text-red-700 font-bold text-2xl tracking-tighter">{Number(totals.total_orden || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
            {/* Estimado del pago MENSUAL si esta orden se financia como suele
                hacerlo el suplidor (Motores del Sur: 6 pagarés). Sirve para
                saber cuánto se le sumaría al compromiso de cada mes. */}
            {Number(totals.total_orden) > 0 && Number(compromisosMes?.cuotas_tipicas) > 1 && (
              <div className="flex justify-between items-center bg-indigo-50 p-2 mt-1 border border-indigo-200 rounded-sm">
                <span className="text-indigo-900 font-bold text-[11px] uppercase leading-tight">
                  En {compromisosMes.cuotas_tipicas} pagarés<br />
                  <span className="font-normal text-indigo-700 normal-case">pago mensual estimado</span>
                </span>
                <span className="text-indigo-800 font-black text-lg tracking-tight">
                  {(Number(totals.total_orden) / Number(compromisosMes.cuotas_tipicas))
                    .toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            )}
          </div>

        </div>
      </div>

      {/* Buttons */}
      <div className="mt-4 flex items-end justify-between gap-3 border-t border-slate-200 pt-3 flex-wrap">
        <div className="flex items-end gap-3">
          <div>
            <Label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Método Impresión</Label>
            <Select value={printMethod} onValueChange={setPrintMethod}>
              <SelectTrigger className="h-9 w-44 text-xs font-bold bg-white border-slate-400">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pdf">📄 PDF (ESTÁNDAR)</SelectItem>
                <SelectItem value="pos">📑 POS (TÉRMICO)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {printMethod === 'pos' && (
            <div>
              <Label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Tamaño Papel</Label>
              <Select value={paperSize} onValueChange={setPaperSize}>
                <SelectTrigger className="h-9 w-44 text-xs font-bold bg-white italic border-slate-400">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="80mm">80mm (3 pulgadas)</SelectItem>
                  <SelectItem value="4inch">101.6mm (4 pulgadas)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <div className="flex items-end gap-3">
          <Button variant="outline" className="h-9 px-6 text-xs uppercase font-bold border-slate-400 hover:bg-slate-50" onClick={() => clearDraft(DRAFT_KEY)}>F12 - Limpiar</Button>
          <Button variant="outline" className="h-9 px-6 text-xs uppercase font-bold border-slate-400 hover:bg-slate-50" onClick={() => setView('list')} disabled={isSaving}>ESC - Retornar</Button>
          <Button
            variant="outline"
            className="h-9 px-5 text-xs uppercase font-bold border-blue-400 text-blue-700 hover:bg-blue-50"
            onClick={solicitarAprobacionManual}
            disabled={isSaving || !selectedProveedor || detalles.length === 0}
            title="Mandar la orden a Cola de Aprobaciones sin importar si excede o no el presupuesto"
          >
            📋 Pedir Aprobación
          </Button>
          <Button
            variant="outline"
            className="h-9 px-5 text-xs uppercase font-bold border-emerald-500 text-emerald-700 hover:bg-emerald-50"
            onClick={() => compartirPedidoWhatsApp(orden, selectedProveedor, detalles)}
            disabled={compartiendo || detalles.length === 0}
            title="Manda el pedido por WhatsApp como imagen: código, descripción y cantidad. Sin precios."
          >
            {compartiendo
              ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              : <Share2 className="mr-2 h-4 w-4" />} WhatsApp
          </Button>
          <Button className="h-9 px-8 bg-morla-blue hover:bg-morla-blue/90 text-white text-xs uppercase font-bold shadow-lg" onClick={handleSave} disabled={isSaving}>
            {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} F10 - Continuar
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <Helmet><title>Orden de Compra — MotoFlow</title></Helmet>

      <ProductSearchModal
        isOpen={isSearchModalOpen}
        onClose={() => setIsSearchModalOpen(false)}
        onSelectProduct={handleSelectProduct}
      />

      <SuplidorSearchModal
        isOpen={isSuplidorModalOpen}
        onClose={() => setIsSuplidorModalOpen(false)}
        onSelectSuplidor={(s) => {
          if (view === 'list') {
            setFilters({ ...filters, suplidorId: s.id });
          } else {
            handleProveedorChange(s.id);
          }
          setIsSuplidorModalOpen(false);
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="p-3 bg-slate-100 min-h-screen font-sans selection:bg-blue-100"
      >
        {view === 'list' && renderListView()}
        {view === 'form' && renderFormView()}
        {view === 'suplidor-virtual' && (
          <SuplidorVirtualPage onBack={() => setView('list')} />
        )}
        {view === 'acierto' && (
          <AciertoComprasPage onBack={() => setView('list')} />
        )}
        {view === 'aprobaciones' && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 px-1 mt-2">
              <Button variant="outline" size="sm" onClick={() => setView('list')}>
                ← Volver a Órdenes
              </Button>
            </div>
            <AprobacionesComprasPage />
          </div>
        )}
      </motion.div>

      {/* Suplidor Virtual: clic derecho en una línea del detalle */}
      <SuplidorVirtualMenu
        contextMenu={supVirtMenu}
        suplidor_actual_id={selectedProveedor?.id || null}
        orden_compra_id={selectedOrderID || null}
        onClose={() => setSupVirtMenu(null)}
        onSent={(detalleOriginal) => {
          // Saca la línea de la OC en curso
          removeDetalle(detalleOriginal.id);
          setSupVirtMenu(null);
        }}
        onViewProduct={abrirProductoDesdeOrden}
        onLinkEquivalent={(detalle) => {
          if (!detalle?.producto_id) {
            toast({ variant: 'destructive', title: 'Producto sin ID', description: 'Guarda el producto en mercancías primero.' });
            return;
          }
          setEqLink({ detalle, otro: null, preferido: 'A' });
        }}
      />

      {/* Ver/editar la mercancía de una línea (Información de la Mercancía) */}
      <ProductFormModal
        isOpen={prodModalOpen}
        onClose={() => { setProdModalOpen(false); setProdEditando(null); }}
        onSave={handleSaveProductoOrden}
        product={prodEditando}
      />

      {/* Suplidor Virtual: notas parecidas a una línea recién grabada */}
      <Dialog open={!!svParecidas} onOpenChange={(open) => { if (!open && !svParecidasGuardando) setSvParecidas(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-700">
              <PackageX className="w-5 h-5" /> ¿Es la misma pieza?
            </DialogTitle>
            <DialogDescription className="text-slate-600 text-xs">
              Estas notas del Suplidor Virtual se parecen a algo que ya pediste en {svParecidas?.numero}.
              Marca las que sean la misma pieza y salen de la lista, para no pedirla a otro suplidor a la vez.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-[50vh] overflow-y-auto">
            {(svParecidas?.items || []).map((it) => (
              <label key={it.id} className="flex items-start gap-3 rounded border border-slate-200 p-2 cursor-pointer hover:bg-amber-50">
                <Checkbox
                  className="mt-0.5"
                  checked={it.marcar}
                  onCheckedChange={(v) => setSvParecidas(prev => ({
                    ...prev,
                    items: prev.items.map(x => (x.id === it.id ? { ...x, marcar: !!v } : x)),
                  }))}
                />
                <div className="text-sm min-w-0">
                  <p className="font-semibold text-slate-800 uppercase">{it.descripcion}</p>
                  <p className="text-xs text-slate-500">
                    En la orden: <span className="font-medium text-slate-700">{it.linea}</span>
                  </p>
                </div>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSvParecidas(null)} disabled={svParecidasGuardando}>
              No, son otras piezas
            </Button>
            <Button
              className="bg-amber-600 hover:bg-amber-700 text-white"
              disabled={svParecidasGuardando || !svParecidas?.items.some(x => x.marcar)}
              onClick={async () => {
                const ids = svParecidas.items.filter(x => x.marcar).map(x => x.id);
                setSvParecidasGuardando(true);
                const ahora = new Date().toISOString();
                const { data, error } = await supabase
                  .from('suplidor_virtual_items')
                  .update({ orden_compra_pedida_id: svParecidas.ordenId, pedida_at: ahora, updated_at: ahora })
                  .in('id', ids)
                  .is('orden_compra_pedida_id', null)
                  .select('id');
                setSvParecidasGuardando(false);
                if (error || !data?.length) {
                  toast({ variant: 'destructive', title: 'No se quitaron', description: error?.message || 'Las notas siguen en el Suplidor Virtual.' });
                  return;
                }
                toast({ title: 'Suplidor Virtual al día', description: `${data.length} nota${data.length !== 1 ? 's' : ''} salió de la lista: ya está en ${svParecidas.numero}.` });
                setSvParecidas(null);
                setSvRecargar(v => v + 1);
              }}
            >
              {svParecidasGuardando ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
              Sí, quitar las marcadas
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Fase 4: Relacionar equivalentes desde la orden */}
      <Dialog open={!!eqLink} onOpenChange={(open) => { if (!open) setEqLink(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-purple-700">🔗 Relacionar equivalentes</DialogTitle>
            <DialogDescription className="text-slate-600 text-xs">
              Los productos relacionados cuentan como el MISMO stock en la Orden Automática: si uno tiene existencia, no te sugiere comprar el otro.
            </DialogDescription>
          </DialogHeader>
          {eqLink && (
            <div className="space-y-3 text-sm">
              <div className="bg-slate-50 border rounded p-2">
                <p className="text-[10px] uppercase font-bold text-slate-400">Producto A (de la orden)</p>
                <p className="font-bold text-slate-800">{eqLink.detalle.codigo} — {eqLink.detalle.descripcion}</p>
              </div>
              <div className="bg-purple-50 border border-purple-200 rounded p-2">
                <p className="text-[10px] uppercase font-bold text-purple-500">Producto B (equivalente)</p>
                {eqLink.otro ? (
                  <p className="font-bold text-slate-800">{eqLink.otro.codigo} — {eqLink.otro.descripcion}</p>
                ) : (
                  <p className="text-slate-400 italic">Sin seleccionar…</p>
                )}
                <Button type="button" variant="outline" size="sm" className="mt-1.5" onClick={() => setEqSearchOpen(true)}>
                  <Search className="w-3.5 h-3.5 mr-1" /> {eqLink.otro ? 'Cambiar producto' : 'Buscar producto (F3)'}
                </Button>
              </div>
              {eqLink.otro && (
                <div className="space-y-1">
                  <Label className="text-[11px] uppercase font-bold text-slate-600">¿Cuál es el PREFERIDO del grupo?</Label>
                  <Select value={eqLink.preferido} onValueChange={(v) => setEqLink(prev => ({ ...prev, preferido: v }))}>
                    <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="A">⭐ {eqLink.detalle.codigo} (el de la orden)</SelectItem>
                      <SelectItem value="B">⭐ {eqLink.otro.codigo}</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[10px] text-slate-500">El preferido es el que la Orden Automática pide primero; el otro queda de sustituto. Si uno de los dos ya tiene grupo, el nuevo entra como sustituto y el preferido actual se respeta. Cada noche el sistema deja de preferido al que más vende (salvo que lo fijes a mano en Equivalentes).</p>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEqLink(null)} disabled={eqSaving}>Cancelar</Button>
            <Button onClick={guardarRelacionEq} disabled={eqSaving || !eqLink?.otro} className="bg-purple-600 hover:bg-purple-700 text-white">
              {eqSaving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : '🔗'} Relacionar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Buscador para elegir el producto equivalente */}
      <ProductSearchModal
        isOpen={eqSearchOpen}
        onClose={() => setEqSearchOpen(false)}
        onSelectProduct={(p) => {
          setEqLink(prev => (prev ? { ...prev, otro: p } : prev));
          setEqSearchOpen(false);
        }}
      />

      {/* ════════════════════════════════════════════════════ */}
      {/* Modal PIN supervisor — Compra Inteligente v2 Fase A  */}
      {/* ════════════════════════════════════════════════════ */}
      <Dialog open={pinModalOpen} onOpenChange={(open) => { if (!open) { setPinModalOpen(false); setPinInput(''); setPinReason(''); setPinGateInfo(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700">
              <Lock className="w-5 h-5" />
              Autorización requerida
            </DialogTitle>
            <DialogDescription className="text-slate-600">
              Esta orden requiere el PIN del supervisor para grabarse.
            </DialogDescription>
          </DialogHeader>

          {pinGateInfo && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-xs space-y-1">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="font-bold text-amber-900">
                    {pinGateInfo.motivo === 'EXCEDE_PRESUPUESTO_DISPONIBLE'
                      ? 'La orden excede el presupuesto disponible del mes.'
                      : 'La orden supera el límite de aprobación manual.'}
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-1 text-[11px] text-amber-800">
                    <span>Total de la orden:</span>
                    <span className="text-right font-mono font-bold">
                      RD$ {Number(pinGateInfo.monto_orden).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    {pinGateInfo.motivo === 'EXCEDE_PRESUPUESTO_DISPONIBLE' ? (
                      <>
                        <span>Disponible este mes:</span>
                        <span className="text-right font-mono">
                          RD$ {Number(pinGateInfo.disponible).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                        <span className="text-red-700 font-bold">Exceso:</span>
                        <span className="text-right font-mono text-red-700 font-bold">
                          RD$ {Number(pinGateInfo.exceso).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </>
                    ) : (
                      <>
                        <span>Límite aprobación:</span>
                        <span className="text-right font-mono">
                          RD$ {Number(pinGateInfo.limite).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-3 pt-2">
            <div className="space-y-1">
              <Label className="text-[11px] font-bold uppercase text-slate-700 flex items-center gap-1">
                <KeyRound className="w-3 h-3" /> PIN del supervisor
              </Label>
              <Input
                type="password"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="• • • •"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && pinInput && !pinVerifying) {
                    onPinConfirm();
                  }
                }}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold uppercase text-slate-700">Razón (opcional)</Label>
              <Textarea
                rows={2}
                value={pinReason}
                onChange={(e) => setPinReason(e.target.value)}
                placeholder="Ej: Stock crítico, suplidor exclusivo, oferta limitada..."
              />
              <p className="text-[10px] text-slate-500 italic">Queda guardada en el log de excepciones.</p>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => { setPinModalOpen(false); setPinInput(''); setPinReason(''); setPinGateInfo(null); }}
              disabled={pinVerifying}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={onPinConfirm}
              disabled={pinVerifying || !pinInput}
              className="bg-red-600 hover:bg-red-700 text-white font-bold"
            >
              {pinVerifying
                ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Verificando...</>
                : <><Lock className="w-4 h-4 mr-2" /> Autorizar y grabar</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ════════════════════════════════════════════════════ */}
      {/* Modal Quick Product: crear producto sin salir de la OC */}
      {/* ════════════════════════════════════════════════════ */}
      <Dialog open={quickProdModalOpen} onOpenChange={(open) => { if (!open) { setQuickProdModalOpen(false); setQuickProdLinea(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-700">
              <Plus className="w-5 h-5" />
              {quickProdLinea ? 'Ponerle código a esta línea' : 'Producto Nuevo Rápido'}
            </DialogTitle>
            <DialogDescription className="text-slate-600 text-xs">
              {quickProdLinea
                ? 'Esta pieza entró sin código (viene del Suplidor Virtual). Escribile el código y queda creada y amarrada a esta misma línea. Si el código ya existe, se engancha ese producto.'
                : 'Creá el producto y agregalo a esta orden en un solo paso. Después podés afinar precio/categoría desde Mercancías.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-1 space-y-1">
                <Label className="text-[11px] uppercase font-bold text-slate-700">Código *</Label>
                <Input
                  value={quickProd.codigo}
                  onChange={(e) => setQuickProd(p => ({ ...p, codigo: e.target.value.toUpperCase() }))}
                  placeholder="Ej: GAX-099"
                  autoFocus
                />
              </div>
              <div className="col-span-2 space-y-1">
                <Label className="text-[11px] uppercase font-bold text-slate-700">Descripción *</Label>
                <Input
                  value={quickProd.descripcion}
                  onChange={(e) => setQuickProd(p => ({ ...p, descripcion: e.target.value }))}
                  placeholder="Ej: FILTRO ACEITE GTS"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-bold text-slate-700">Costo (RD$)</Label>
                <Input
                  type="text" inputMode="decimal" className="text-right"
                  value={fmtMontoInput(quickProd.costo || '')}
                  onChange={(e) => setQuickProd(p => ({ ...p, costo: parseMontoInput(e.target.value) }))}
                  placeholder="0.00"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-bold text-slate-700">ITBIS %</Label>
                {/* Lista, no número libre: con número se escribía 18 y se guardaba 1800%. */}
                <select
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={String(normalizeTaxRate(quickProd.itbis_pct))}
                  onChange={(e) => setQuickProd(p => ({ ...p, itbis_pct: Number(e.target.value) }))}
                >
                  <option value="0.18">18% GENERAL</option>
                  <option value="0.16">16% REDUCIDO</option>
                  <option value="0">0% EXENTO</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-bold text-slate-700">Cantidad</Label>
                <Input
                  type="number" min={1}
                  value={quickProd.cantidad || ''}
                  onChange={(e) => setQuickProd(p => ({ ...p, cantidad: e.target.value }))}
                  placeholder="1"
                />
              </div>
            </div>

            <p className="text-[10px] text-slate-500 italic">
              💡 El producto se crea con costo = precio (igual). Cuando llegue la compra, el OCR puede ajustar el costo real y vos podés definir el precio de venta en el módulo Mercancías.
            </p>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setQuickProdModalOpen(false); setQuickProdLinea(null); }} disabled={creandoProducto}>
              Cancelar (ESC)
            </Button>
            <Button
              onClick={crearProductoYAgregar}
              disabled={creandoProducto || !quickProd.codigo?.trim() || !quickProd.descripcion?.trim()}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {creandoProducto ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Plus className="w-4 h-4 mr-2" />}
              {quickProdLinea ? 'Guardar el código' : 'Crear y agregar a la orden'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ════════════════════════════════════════════════════ */}
      {/* Modal Config Presupuesto (inline, sin modulo aparte) */}
      {/* ════════════════════════════════════════════════════ */}
      <Dialog open={configModalOpen} onOpenChange={(open) => { if (!open) setConfigModalOpen(false); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-violet-700">
              <Cog className="w-5 h-5" /> Configurar Presupuesto Inteligente
            </DialogTitle>
            <DialogDescription className="text-slate-600 text-xs">
              Definí cuánto podés gastar en compras al mes. Si lo dejás vacío, el sistema lo calcula automático según tus ventas.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {/* INTERRUPTOR de modelo: solo uno gobierna */}
            <div className="space-y-1 border rounded-md p-2 bg-violet-50/40 border-violet-200">
              <Label className="text-[11px] uppercase font-bold text-violet-700">Modelo de presupuesto</Label>
              <Select
                value={configForm.modelo_presupuesto || 'recuperacion'}
                onValueChange={(v) => setConfigForm(p => ({ ...p, modelo_presupuesto: v }))}
              >
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="recuperacion">Recuperación por pagos (por suplidor)</SelectItem>
                  <SelectItem value="fijo">Presupuesto fijo mensual (monto base)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[10px] text-slate-500 leading-tight">
                {configForm.modelo_presupuesto === 'fijo'
                  ? 'El límite es tu monto base mensual compartido entre todos los suplidores, tengan deuda o no.'
                  : 'El límite por suplidor sale de lo que le pagas: pagos de 30 días × factor. Un suplidor sin deuda usa la caja global.'}
              </p>
            </div>

            {configForm.modelo_presupuesto === 'fijo' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-[11px] uppercase font-bold text-slate-700">Monto base mensual (RD$)</Label>
                    <Input
                      type="text" inputMode="decimal" className="text-right"
                      value={fmtMontoInput(configForm.monto_base_mensual)}
                      onChange={(e) => setConfigForm(p => ({ ...p, monto_base_mensual: parseMontoInput(e.target.value) }))}
                      placeholder="Ej: 300000"
                    />
                    <p className="text-[10px] text-slate-500">Vacío = automático según ventas.</p>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] uppercase font-bold text-slate-700">Incremento MÁXIMO mensual (%)</Label>
                    <Input
                      type="number" min={0} max={100} step="0.5"
                      value={configForm.incremento_mensual_pct}
                      onChange={(e) => setConfigForm(p => ({ ...p, incremento_mensual_pct: e.target.value }))}
                      placeholder="Ej: 5"
                    />
                    <p className="text-[10px] text-slate-500">
                      Tope. El sistema aplica menos si la deuda es alta. Solo se setea 1 vez.
                    </p>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] uppercase font-bold text-slate-700">Caja mínima de seguridad (RD$)</Label>
                  <Input
                    type="text" inputMode="decimal" className="text-right"
                    value={fmtMontoInput(configForm.caja_minima)}
                    onChange={(e) => setConfigForm(p => ({ ...p, caja_minima: parseMontoInput(e.target.value) }))}
                    placeholder="Ej: 50000"
                  />
                  <p className="text-[10px] text-slate-500">Monto que SIEMPRE debe quedar en caja, no se compromete.</p>
                </div>
              </>
            )}

            {configForm.modelo_presupuesto !== 'fijo' && (
            <div className="space-y-1">
              <Label className="text-[11px] uppercase font-bold text-slate-700">Velocidad de recuperación por suplidor</Label>
              {/* OJO: los values deben ser String(Number(x)) — "0.9", no "0.90" —
                  o el trigger no muestra la opción elegida (0.9 !== "0.90"). */}
              <Select
                value={String(Number(configForm.factor_recuperacion ?? 0.85))}
                onValueChange={(v) => setConfigForm(p => ({ ...p, factor_recuperacion: Number(v) }))}
              >
                <SelectTrigger className="h-9"><SelectValue placeholder="Elige la velocidad" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="0.95">95% — Muy lento (deuda baja 5%)</SelectItem>
                  <SelectItem value="0.9">90% — Lento (deuda baja 10%)</SelectItem>
                  <SelectItem value="0.85">85% — Moderado ⭐ Recomendado (deuda baja 15%)</SelectItem>
                  <SelectItem value="0.8">80% — Moderado-fuerte (deuda baja 20%)</SelectItem>
                  <SelectItem value="0.75">75% — Agresivo (deuda baja 25%)</SelectItem>
                  <SelectItem value="0.7">70% — Muy agresivo (deuda baja 30%)</SelectItem>
                </SelectContent>
              </Select>
              {(() => {
                const f = Number(configForm.factor_recuperacion ?? 0.85);
                const reduce = Math.round((1 - f) * 100);
                const nivel = f >= 0.90 ? { txt: 'LENTO', cls: 'text-blue-600' }
                            : f >= 0.85 ? { txt: 'MODERADO', cls: 'text-emerald-600' }
                            : f >= 0.80 ? { txt: 'MODERADO-FUERTE', cls: 'text-amber-600' }
                            : { txt: 'AGRESIVO', cls: 'text-red-600' };
                return (
                  <p className="text-[10px] text-slate-500 leading-tight">
                    <span className={`font-bold ${nivel.cls}`}>{nivel.txt}</span> — si le pagas RD$100 a un suplidor,
                    puedes comprarle RD$ {Math.round(f * 100)} y tu deuda con él baja {reduce}% por ciclo.
                  </p>
                );
              })()}
            </div>
            )}

            <div className="border-t pt-3 space-y-2">
              <div className="flex items-center gap-2 p-2 rounded-md border border-amber-200 bg-amber-50">
                <Checkbox
                  id="cfg-estricto"
                  checked={configForm.control_estricto}
                  onCheckedChange={(v) => setConfigForm(p => ({ ...p, control_estricto: !!v }))}
                />
                <Label htmlFor="cfg-estricto" className="text-xs font-bold text-amber-900 cursor-pointer flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Control estricto (bloquea F10 si excede presupuesto)
                </Label>
              </div>

              <div className={`flex items-center gap-2 p-2 rounded-md border ${configForm.control_estricto ? 'border-blue-200 bg-blue-50' : 'border-slate-200 bg-slate-50 opacity-50'}`}>
                <Checkbox
                  id="cfg-workflow"
                  checked={configForm.workflow_aprobacion}
                  onCheckedChange={(v) => setConfigForm(p => ({ ...p, workflow_aprobacion: !!v }))}
                  disabled={!configForm.control_estricto}
                />
                <Label htmlFor="cfg-workflow" className="text-xs font-bold text-blue-900 cursor-pointer">
                  Usar Cola de Aprobaciones en lugar de PIN supervisor
                </Label>
              </div>
            </div>

            {configForm.control_estricto && (
              <div className="border-t pt-3 space-y-1">
                <Label className="text-[11px] uppercase font-bold text-slate-700 flex items-center gap-1">
                  <KeyRound className="w-3 h-3" /> PIN supervisor (opcional)
                </Label>
                <Input
                  type="password"
                  value={configPinNuevo}
                  onChange={(e) => setConfigPinNuevo(e.target.value)}
                  placeholder="Ingresá un nuevo PIN para cambiarlo (vacío = mantener actual)"
                />
                <p className="text-[10px] text-slate-500">Mínimo 4 caracteres. Solo se actualiza si ingresás uno nuevo.</p>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfigModalOpen(false)} disabled={savingConfig}>
              Cancelar
            </Button>
            <Button onClick={guardarConfig} disabled={savingConfig} className="bg-violet-600 hover:bg-violet-700 text-white">
              {savingConfig ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
              Guardar configuración
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ════════════════════════════════════════════════════ */}
      {/* Modal Workflow (envia a Cola de Aprobaciones) — Fase C */}
      {/* ════════════════════════════════════════════════════ */}
      <Dialog open={workflowModalOpen} onOpenChange={(open) => { if (!open) { setWorkflowModalOpen(false); setPinReason(''); setPinGateInfo(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-blue-700">
              📋 Enviar a Cola de Aprobaciones
            </DialogTitle>
            <DialogDescription className="text-slate-600">
              Esta orden excede el presupuesto. Como el modo workflow está activo, no se graba inmediatamente — entra a la cola y un supervisor la aprueba o rechaza.
            </DialogDescription>
          </DialogHeader>

          {pinGateInfo && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-xs space-y-1">
              <div className="grid grid-cols-2 gap-1 text-[11px] text-amber-800">
                <span>Total orden:</span>
                <span className="text-right font-mono font-bold">
                  RD$ {Number(pinGateInfo.monto_orden).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span>Disponible:</span>
                <span className="text-right font-mono">
                  RD$ {Number(pinGateInfo.disponible).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-red-700 font-bold">Exceso:</span>
                <span className="text-right font-mono text-red-700 font-bold">
                  RD$ {Number(pinGateInfo.exceso).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-[11px] font-bold uppercase text-slate-700">Razón para el supervisor</Label>
            <Textarea
              rows={3}
              value={pinReason}
              onChange={(e) => setPinReason(e.target.value)}
              placeholder="Ej: Stock crítico de filtros, cierre de mes apretado, oferta exclusiva..."
            />
            <p className="text-[10px] text-slate-500 italic">El supervisor verá esto al revisar.</p>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => { setWorkflowModalOpen(false); setPinReason(''); setPinGateInfo(null); }}
              disabled={enviandoCola}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={enviarACola}
              disabled={enviandoCola}
              className="bg-blue-600 hover:bg-blue-700 text-white font-bold"
            >
              {enviandoCola
                ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Enviando...</>
                : <>📋 Enviar a aprobación</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ════════════════════════════════════════════════════ */}
      {/* Modal Optimizar Compra — Fase B v2                   */}
      {/* ════════════════════════════════════════════════════ */}
      <Dialog open={optimModalOpen} onOpenChange={(open) => { if (!open) { setOptimModalOpen(false); setPreviewOptim(null); } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-700">
              ✨ Vista previa de optimización
            </DialogTitle>
            <DialogDescription className="text-slate-600">
              El sistema redujo o quitó items sin rotación para entrar en el presupuesto disponible. Los items URGENTES se mantienen aunque excedan.
            </DialogDescription>
          </DialogHeader>

          {previewOptim && (
            <>
              <div className="grid grid-cols-3 gap-2 my-2">
                <div className="bg-slate-50 border border-slate-200 rounded-md p-2 text-center">
                  <p className="text-[10px] uppercase font-bold text-slate-500">Antes</p>
                  <p className="text-sm font-mono font-black text-slate-700">RD$ {Number(previewOptim.total_antes).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-md p-2 text-center">
                  <p className="text-[10px] uppercase font-bold text-emerald-600">Después</p>
                  <p className="text-sm font-mono font-black text-emerald-700">RD$ {Number(previewOptim.total_despues).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-md p-2 text-center">
                  <p className="text-[10px] uppercase font-bold text-amber-600">Ahorro</p>
                  <p className="text-sm font-mono font-black text-amber-700">RD$ {Number(previewOptim.ahorro).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                </div>
              </div>

              <div className="max-h-[40vh] overflow-y-auto border border-slate-200 rounded-md">
                <Table>
                  <TableHeader className="bg-slate-100 sticky top-0">
                    <TableRow>
                      <TableHead className="text-[10px] uppercase">Producto</TableHead>
                      <TableHead className="text-[10px] uppercase">Urgencia</TableHead>
                      <TableHead className="text-[10px] uppercase">Acción</TableHead>
                      <TableHead className="text-right text-[10px] uppercase">Cant.</TableHead>
                      <TableHead className="text-right text-[10px] uppercase">Subtotal</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewOptim.items.map((it, idx) => {
                      const orig = detalles.find(d => d.producto_id === it.producto_id);
                      const accClr = it.accion === 'mantener' ? 'text-emerald-700 bg-emerald-50'
                                     : it.accion === 'reducir' ? 'text-amber-700 bg-amber-50'
                                     : 'text-red-700 bg-red-50';
                      const urgClr = it.urgencia === 'urgente' ? 'text-red-700'
                                     : it.urgencia === 'proxima' ? 'text-amber-700'
                                     : 'text-slate-500';
                      return (
                        <TableRow key={`${it.producto_id}-${idx}`}>
                          <TableCell className="text-xs">
                            <p className="font-bold">{orig?.codigo || '—'}</p>
                            <p className="text-[10px] text-slate-500 truncate max-w-[200px]">{orig?.descripcion}</p>
                          </TableCell>
                          <TableCell className={`text-[10px] uppercase font-bold ${urgClr}`}>
                            {it.urgencia}
                          </TableCell>
                          <TableCell>
                            <span className={`text-[10px] uppercase font-black px-2 py-0.5 rounded ${accClr}`}>
                              {it.accion}
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs">
                            {orig?.cantidad || 0} → <b>{Number(it.cantidad_nueva).toLocaleString('es-DO')}</b>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs">
                            RD$ {Number(it.subtotal_nuevo).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <p className="text-[10px] text-slate-500 italic">
                💡 Los items URGENTE (sin stock + ventas recientes) se mantienen aunque hagan exceder el presupuesto.
              </p>
            </>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => { setOptimModalOpen(false); setPreviewOptim(null); }}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={aplicarOptimizacion}
              className="bg-amber-500 hover:bg-amber-600 text-white font-bold"
            >
              Aplicar a la orden
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default OrdenCompraPage;

