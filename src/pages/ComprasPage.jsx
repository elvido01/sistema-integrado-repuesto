import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { importeLineaCompra, totalesCompra, totalesCompraPorLinea } from '@/lib/compraLinea';
import { findAlmacenPrincipal } from '@/lib/almacenUtils';
import { Helmet } from 'react-helmet';
import { motion } from 'framer-motion';
import { supabase } from '@/lib/customSupabaseClient';
import { factorDePaquete } from '@/lib/paqueteDeCompra';
import { buscarProductoDeLinea, vigentePorCodigo } from '@/lib/emparejarLineaCompra';
import { esFacturaPrecioNeto, descuentoGeneralPorMonto } from '@/lib/facturaPrecioNeto';
import PrecisionOcrModal from '@/components/compras/PrecisionOcrModal';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Save, X, Loader2, TrendingUp } from 'lucide-react';
import ProductSearchModal from '@/components/ventas/ProductSearchModal';
import { useNavigate, useLocation } from 'react-router-dom';
import { useCompras } from '@/contexts/ComprasContext';
import CompraHeader from '@/components/compras/CompraHeader';
import CompraDetalles from '@/components/compras/CompraDetalles';
import CompraFooter from '@/components/compras/CompraFooter';
import SuplidorSearchModal from '@/components/compras/SuplidorSearchModal';
import { getCurrentDateInTimeZone, formatDateForSupabase } from '@/lib/dateUtils';
import { fechaTrasLeer, revisarFechaCompra } from '@/lib/fechaFacturaLeida';
import InvoiceUploadModal from '@/components/compras/InvoiceUploadModal';
import ProductFormModal from '@/components/products/ProductFormModal';
import SuplidorFormModal from '@/components/catalogo/SuplidorFormModal';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useSuscripcion } from '@/contexts/SuscripcionContext';
import { usePanels } from '@/contexts/PanelContext';
import { ImagePlus, Printer } from 'lucide-react';
import { generateCompraPDF } from '@/components/common/PDFGenerator';
import { printCompraPOS } from '@/lib/printPOS';
import { onProveedoresActualizado } from '@/lib/catalogEvents';

const ComprasPage = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  // (21/11/2026) La tabla de artículos llena lo que sobra de la ventana. Se
  // mide lo que ocupa todo lo demás (encabezado, pie, que cambian según el
  // ancho y los campos que aparecen) y se pasa como --compra-resto.
  const raizCompraRef = useRef(null);
  useEffect(() => {
    const raiz = raizCompraRef.current;
    if (!raiz || typeof ResizeObserver === 'undefined') return undefined;
    const medir = () => {
      const titulo = raiz.querySelector('[data-compra-titulo]');
      const contenido = raiz.querySelector('[data-compra-contenido]');
      const lista = raiz.querySelector('[data-lista-compra]');
      if (!titulo || !contenido || !lista) return;
      const arriba = Math.min(Math.max(raiz.getBoundingClientRect().top, 0), 160); // pestañas de la app
      const resto = titulo.offsetHeight + 8 + (contenido.offsetHeight - lista.offsetHeight) + 12 + arriba + 28; // + "© MotoFlow"
      const valor = `${Math.round(resto)}px`;
      if (raiz.style.getPropertyValue('--compra-resto') !== valor) raiz.style.setProperty('--compra-resto', valor);
    };
    medir();
    const ro = new ResizeObserver(medir);
    const contenido = raiz.querySelector('[data-compra-contenido]');
    if (contenido) ro.observe(contenido);
    window.addEventListener('resize', medir);
    return () => { ro.disconnect(); window.removeEventListener('resize', medir); };
  }, []);
  const { user, empresa } = useAuth();
  // (09/12/2026) Empresa DUEÑA de lo que hay en pantalla. La pestaña sigue
  // abierta si se cambia de empresa con el selector; al grabar, la base usa la
  // empresa activa: editar no encontraba la compra ("Cannot coerce…") y una
  // compra nueva caía en la otra empresa con suplidor/almacén/número de la
  // primera. Se anota (del SERVIDOR, no del contexto, que puede ir atrasado):
  //   listas = empresa activa cuando se cargaron suplidores/almacenes/número
  //   compra = tenant_id de la compra abierta para editar
  // y empresaEquivocada() frena el grabado si la activa es otra.
  const empresaDeLasListasRef = useRef(null);
  const empresaDeLaCompraRef = useRef(null);
  const listasCargadasRef = useRef(false);
  const cargaInicialRef = useRef(null);   // promesa de la primera carga de listas
  const guardandoRef = useRef(false);
  // (19/11/2026) Plan FREE: compras solo de contado (el servidor lo frena igual).
  const { esFree } = useSuscripcion();
  const precio2DescuentoPct = Math.max(0, Math.min(100, parseFloat(empresa?.precio2_descuento_pct) || 10));
  const precio3DescuentoPct = Math.max(0, Math.min(100, parseFloat(empresa?.precio3_descuento_pct) || 15));
  const precioCubreCostoReal = (precio, costo) => {
    return (parseFloat(precio) || 0) >= (parseFloat(costo) || 0);
  };
  const { ordenParaFacturar, setOrdenParaFacturar } = useCompras();
  // openPanel: al terminar de editar una compra se abre el reporte (faltaba y reventaba tras grabar).
  const { panels, activePanel, closePanel, openPanel } = usePanels();
  const currentPanel = panels.find(p => p.id === activePanel);
  const compraParaEditar = currentPanel?.extraData?.compraParaEditar;
  const [isEditMode, setIsEditMode] = useState(false);
  // Compra grabada con la regla de ITBIS de antes (por línea): se edita con
  // esa misma regla para que sus pagos y pagarés no se descuadren.
  const [itbisPorLinea, setItbisPorLinea] = useState(false);
  // >>> EL NÚMERO DE LA COMPRA QUE SE EDITA NO SE TOCA <<<
  // (05/10/2026) Al abrir una compra para editar, la carga inicial pedía "el
  // siguiente número" en paralelo y, si llegaba después, PISABA el de la
  // compra abierta. Al grabar, la compra cambiaba de número y el inventario
  // se borraba por el número NUEVO (sin nada que borrar) y se volvía a meter:
  // el 02/10 OC-0352/0351/0313 quedaron como OC-0365/0366/0367 con cada pieza
  // sumada dos veces (444 unidades fantasma). Aquí vive el número con que se
  // abrió la compra; el siguiente número solo entra en una compra nueva.
  const numeroOriginal = useRef(null);
  // (16/11/2026) "ITBIS incluido" marcado SOLO por una factura de precio neto
  // (no por la persona): la próxima foto que no sea de precio neto lo quita.
  const itbisPorNetoRef = useRef(false);
  const [proveedores, setProveedores] = useState([]);
  const [tasaDia, setTasaDia] = useState(0); // RD$ por US$ (suplidores que facturan en dólares)
  const [almacenes, setAlmacenes] = useState([]);
  const [catalogTipos, setCatalogTipos] = useState([]);
  const [catalogMarcas, setCatalogMarcas] = useState([]);
  const [catalogModelos, setCatalogModelos] = useState([]);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [isSuplidorModalOpen, setIsSuplidorModalOpen] = useState(false);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [precisionAbierta, setPrecisionAbierta] = useState(false);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isEditSuplidorModalOpen, setIsEditSuplidorModalOpen] = useState(false);
  const [tempProductData, setTempProductData] = useState(null);
  const [selectedSuplidorToEdit, setSelectedSuplidorToEdit] = useState(null);
  const [activeLineId, setActiveLineId] = useState(null);
  const [ocrData, setOcrData] = useState(null);
  // Por qué la fecha de la foto no se puso sola (regla: hoy o hasta 7 días atrás).
  const [fechaPorPoner, setFechaPorPoner] = useState(null);
  const fechaEscritaRef = useRef(false); // la tecleó la persona: una foto no la cambia
  const fechaDeFotoRef = useRef(false);

  const initialState = {
    numero: '',
    fecha: getCurrentDateInTimeZone(),
    ncf: '',
    ncf_modificado: '',        // nota de crédito/débito del suplidor (606 col. 5)
    isr_retenido_pct: 0,       // retención de ISR al suplidor (606), no cambia la CxP
    tipo_retencion_isr: null,  // código 1..9 del 606
    referencia: '',
    tipo_bienes_servicios: '09',
    sub_tipo: 'Compra de Merc',
    suplidor_id: null,
    // (10/10/2026) Antes: el almacén de Repuestos Morla para TODAS las empresas
    // (112 compras de Caminero quedaron con él). Se llena al cargar los almacenes.
    almacen_id: null,
    itbis_incluido: false,
    actualizar_precios: true,
    forma_pago: 'Contado',
    dias_credito: 0,
    id_orden_origen: null,
  };

  const initialDetalleState = {
    codigo: '',
    referencia: '',
    descripcion: '',
    cantidad: 1,
    unidad: 'UND',
    costo_unitario: 0,
    descuento_pct: 0,
    itbis_pct: 0.18,
    importe: 0,
    producto_id: null,
  };

  const [compra, setCompra] = useState(initialState);

  // (14/10/2026) Una compra NUNCA se queda sin almacén. El 10/10 se quitó el
  // almacén fijo de Morla (se ponía a todas las empresas) y se eligió al
  // cargar la pantalla; pero resetForm, tras guardar, lo dejaba en null y la
  // segunda compra salía sin almacén. Regla única: si falta, el principal.
  useEffect(() => {
    if (compra.almacen_id || !almacenes.length) return;
    const principal = findAlmacenPrincipal(almacenes)?.id;
    if (principal) setCompra((prev) => (prev.almacen_id ? prev : { ...prev, almacen_id: principal }));
  }, [compra.almacen_id, almacenes]);
  const [detalles, setDetalles] = useState([]);
  const [currentDetalle, setCurrentDetalle] = useState(initialDetalleState);
  // Índice del detalle que está siendo editado desde la lista (null = staging para nuevo).
  // Mismo patrón que useVentas.editingItemIndex para evitar que el doble-click
  // accidental sustituya y elimine productos.
  const [editingDetalleIndex, setEditingDetalleIndex] = useState(null);
  const [pagos, setPagos] = useState([{ tipo: '01', referencia: '', monto: 0, id: Date.now() }]);
  const [isSaving, setIsSaving] = useState(false);
  // Formato de impresión de la compra: 'pdf' (hoja carta), 'pos_4inch' o
  // 'pos_80mm'. Se guarda POR PC en localStorage — cada máquina tiene su
  // impresora — y si esa PC nunca eligió, manda el default de la empresa.
  const [printFormat, setPrintFormat] = useState(() => localStorage.getItem('compras_printFormat') || '');
  const formatoImpresion = printFormat || empresa?.formato_compra || 'pos_4inch';
  const cambiarPrintFormat = (v) => {
    setPrintFormat(v);
    localStorage.setItem('compras_printFormat', v);
  };
  // Financiamiento de la compra por cuotas (pagarés). Cada cuota se guarda como
  // una fila 'compras' CREDITO/PENDIENTE, igual que los pagarés de Motores del
  // Sur; el inventario/detalle se registra una sola vez (en la primera cuota).
  const initialFinanciamiento = { activo: false, num_cuotas: 6, frecuencia: 'mensual', fecha_primera: '', cuotas: [] };
  const [financiamiento, setFinanciamiento] = useState(initialFinanciamiento);
  // Al editar un financiamiento existente: ids/numeros de todas sus filas-pagaré
  // (para borrarlas y recrearlas). Solo se llena si NINGÚN pagaré tiene pagos.
  const [financiamientoGrupo, setFinanciamientoGrupo] = useState(null);
  const [compraConPagos, setCompraConPagos] = useState(false);

  // Si la RPC del consecutivo falla, el campo NUMERO se quedaba vacío y la
  // compra se grababa sin número sin decir nada. Ahora avisa.
  const avisarNumeroFallido = useCallback((err) => {
    toast({
      variant: 'destructive',
      title: 'No se pudo generar el número de compra',
      description: `Escríbelo a mano antes de grabar. ${err?.message || ''}`,
    });
  }, [toast]);

  // cambiarEmpresa: solo al abrir una compra de la empresa activa en una
  // pestaña cuyas listas eran de otra. Cualquier otro refresco (p. ej. al
  // editar un suplidor) NO cambia de empresa: el formulario sigue siendo de la
  // anotada y empresaEquivocada() frena el grabado.
  const fetchInitialData = useCallback(async ({ cambiarEmpresa = false } = {}) => {
    // Antes de las listas: son de la empresa activa en este momento.
    const { data: tActiva, error: tErr } = await supabase.rpc('get_user_tenant');
    const activa = (!tErr && tActiva) || null;
    // Solo la primera carga (o cambiarEmpresa) puede anotar la empresa. Un
    // refresco con otra empresa activa, o sin poder confirmarla, no toca
    // listas ni anotación (si la primera falló, queda null = no se graba).
    const puedeAnotar = cambiarEmpresa || !listasCargadasRef.current;
    if (!puedeAnotar && (!activa || activa !== empresaDeLasListasRef.current)) return null;
    listasCargadasRef.current = true;
    // Mientras se cargan, la anotación queda vacía: si algo falla, no se graba.
    empresaDeLasListasRef.current = null;

    const { data: provData, error: provError } = await supabase.from('proveedores').select('*');
    if (provError) toast({ variant: 'destructive', title: 'Error', description: 'No se pudieron cargar los proveedores.' });
    else setProveedores(provData);

    const { data: almData, error: almError } = await supabase.from('almacenes').select('*');
    // Listas completas de la empresa confirmada = recién ahí se anota.
    if (activa && !provError && !almError) empresaDeLasListasRef.current = activa;
    if (almError) toast({ variant: 'destructive', title: 'Error', description: 'No se pudieron cargar los almacenes.' });
    else {
      setAlmacenes(almData);
      // Ensure ALM01 is selected if it exists and no other is set
      if (almData.length > 0) {
        setCompra(prev => ({ ...prev, almacen_id: prev.almacen_id || findAlmacenPrincipal(almData)?.id || null }));
      }
    }

    // Cargar catálogos de marcas y modelos para auto-detección OCR
    const { data: tiposData } = await supabase.from('tipos_producto').select('id, nombre').order('nombre');
    if (tiposData) setCatalogTipos(tiposData);

    const { data: marcasData } = await supabase.from('marcas').select('id, nombre').order('nombre');
    if (marcasData) setCatalogMarcas(marcasData);

    const { data: modelosData } = await supabase.from('modelos').select('id, nombre').order('nombre');
    if (modelosData) setCatalogModelos(modelosData);

    const { data: nextNum, error: numError } = await supabase.rpc('get_next_compra_numero');
    if (!numError && nextNum) {
      setCompra(prev => (prev.id || numeroOriginal.current ? prev : { ...prev, numero: nextNum }));
    } else if (numError) {
      // Antes esto se tragaba el error y la compra se grababa SIN número.
      avisarNumeroFallido(numError);
    }
    return almError ? null : almData;
  }, [toast, avisarNumeroFallido]);

  useEffect(() => {
    cargaInicialRef.current = fetchInitialData();
  }, [fetchInitialData]);

  // Refrescar la lista de proveedores cuando otro módulo crea/edita/elimina un
  // suplidor, sin reiniciar el resto del formulario de compra en curso.
  // Solo si la empresa activa es la de las listas (si no, serían de otra).
  useEffect(() => onProveedoresActualizado(async () => {
    const { data: activa } = await supabase.rpc('get_user_tenant');
    if (!activa || activa !== empresaDeLasListasRef.current) return;
    const { data } = await supabase.from('proveedores').select('*');
    if (data) setProveedores(data);
  }), []);

  const resetForm = useCallback(async () => {
    // initialState es el del render en que se creó: la fecha se pide de nuevo (pestaña abierta días).
    setCompra({ ...initialState, fecha: getCurrentDateInTimeZone() });
    setFechaPorPoner(null);
    fechaEscritaRef.current = false;
    fechaDeFotoRef.current = false;
    setOcrData(null); // la foto de esta compra no se graba en la siguiente
    setDetalles([]);
    setCurrentDetalle(initialDetalleState);
    setEditingDetalleIndex(null);
    setPagos([{ tipo: '01', referencia: '', monto: 0, id: Date.now() }]);
    setFinanciamiento({ activo: false, num_cuotas: 6, frecuencia: 'mensual', fecha_primera: '', cuotas: [] });
    setFinanciamientoGrupo(null);
    setCompraConPagos(false);
    numeroOriginal.current = null;
    empresaDeLaCompraRef.current = null;
    setItbisPorLinea(false);

    // Fetch new number after reset
    const { data: nextNum, error: numError } = await supabase.rpc('get_next_compra_numero');
    if (!numError && nextNum) {
      setCompra(prev => (prev.id || numeroOriginal.current ? prev : { ...prev, numero: nextNum }));
    } else if (numError) {
      avisarNumeroFallido(numError);
    }
  }, [avisarNumeroFallido]);

  // --- EDICION DE COMPRA ---
  useEffect(() => {
    const loadCompraData = async () => {
      if (!compraParaEditar) return;
      setIsEditMode(true);
      setItbisPorLinea(false);
      
      const { data, error } = await supabase
        .from('compras')
        .select(`*, compras_detalle(*)`)
        .eq('id', compraParaEditar.id)
        .single();

      if (error) {
        toast({ variant: 'destructive', title: 'Error', description: 'No se pudo cargar la compra.' });
        return;
      }

      // ¿Es parte de un financiamiento por cuotas? Los pagarés comparten el
      // número base y llevan sufijo '-01', '-02'... (o '-AD'). Si el usuario
      // abrió cualquiera de ellos, cargamos TODO el grupo para editarlo junto.
      const mGrupo = String(data.numero || '').match(/^(.*)-(\d{2}|AD)$/);
      let grupo = null;
      let baseNum = null;
      if (mGrupo) {
        baseNum = mGrupo[1];
        const { data: hermanos } = await supabase
          .from('compras')
          .select('*, compras_detalle(*)')
          .eq('suplidor_id', data.suplidor_id)
          .like('numero', `${baseNum}-%`)
          .order('numero', { ascending: true });
        if (hermanos && hermanos.length >= 2) grupo = hermanos;
      }

      if (cancelado) return;
      const esGrupo = !!grupo;
      // Editable solo si NINGÚN pagaré tiene pagos aplicados.
      const grupoConPagos = esGrupo && grupo.some(g => Number(g.monto_pagado || 0) > 0 || (g.estado && g.estado !== 'PENDIENTE'));
      const conPagos = esGrupo ? grupoConPagos : (Number(data.monto_pagado || 0) > 0);
      setCompraConPagos(conPagos);
      // La fila que tiene el detalle/inventario (normalmente '-01').
      const filaDetalle = esGrupo
        ? (grupo.find(g => Array.isArray(g.compras_detalle) && g.compras_detalle.length > 0) || grupo[0])
        : data;

      if (cancelado) return;
      // Abierta desde el Reporte en esta misma pestaña después de cambiar de
      // empresa: la compra es de la activa (si no, no se vería), así que las
      // listas (suplidores, almacenes) se recargan de esa empresa.
      // Primero se espera la carga inicial (si no, se cargaría dos veces).
      let listaAlmacenes = almacenes;
      if (cargaInicialRef.current) {
        const alms = await cargaInicialRef.current.catch(() => null);
        if (alms) listaAlmacenes = alms;
      }
      if (cancelado) return;
      if (data.tenant_id && data.tenant_id !== empresaDeLasListasRef.current) {
        const alms = await fetchInitialData({ cambiarEmpresa: true });
        if (cancelado) return;
        listaAlmacenes = alms || [];
      }
      // Recién aquí (ya sin esperas) se fija de quién es lo que se muestra.
      numeroOriginal.current = esGrupo ? baseNum : data.numero;
      empresaDeLaCompraRef.current = data.tenant_id || null;
      setCompra({
        id: filaDetalle.id,
        numero: esGrupo ? baseNum : data.numero,   // en grupo, el número base (sin sufijo)
        // T12:00:00 a proposito: new Date('2026-07-22') se lee como medianoche
        // UTC y en Santo Domingo (UTC-4) cae el dia 21. Al guardar se grababa
        // corrido, asi que cada edicion retrocedia la fecha un dia.
        fecha: filaDetalle.fecha ? new Date(`${String(filaDetalle.fecha).slice(0, 10)}T12:00:00`) : null,
        ncf: filaDetalle.ncf || '',
        ncf_modificado: filaDetalle.ncf_modificado || '',
        isr_retenido_pct: Number(filaDetalle.isr_retenido_pct) || 0,
        tipo_retencion_isr: filaDetalle.tipo_retencion_isr ?? null,
        referencia: data.referencia || '',
        tipo_bienes_servicios: filaDetalle.tipo_bienes_servicios || '09',
        sub_tipo: filaDetalle.sub_tipo || 'Compra de Merc',
        suplidor_id: data.suplidor_id,
        almacen_id: filaDetalle.almacen_id || findAlmacenPrincipal(listaAlmacenes)?.id || null,
        itbis_incluido: filaDetalle.itbis_incluido ?? false,
        actualizar_precios: filaDetalle.actualizar_precios ?? true,
        forma_pago: esGrupo ? 'Credito' : (data.forma_pago || 'Contado'),
        dias_credito: filaDetalle.dias_credito || 0,
        id_orden_origen: filaDetalle.id_orden_origen || null,
      });

      // Compra en US$: en la BD todo está en RD$; en pantalla se edita en
      // dólares con la tasa con la que se grabó
      const monedaRef = esGrupo ? filaDetalle.moneda : data.moneda;
      const tasaRef = Number(esGrupo ? filaDetalle.tasa_cambio : data.tasa_cambio);
      const tasaCompraUSD = monedaRef === 'USD' && tasaRef > 0 ? tasaRef : 0;
      if (tasaCompraUSD) setTasaDia(tasaCompraUSD);
      const aUSD = (v) => Number(((Number(v) || 0) / tasaCompraUSD).toFixed(2));

      if (filaDetalle.compras_detalle) {
        const detallesCargados = filaDetalle.compras_detalle.map(d => {
          const costo = tasaCompraUSD ? aUSD(d.costo_unitario) : d.costo_unitario;
          return {
            ...d,
            costo_unitario: costo,
            // Se recalcula con la regla única: lo que se ve es lo que se guarda.
            importe: importeLineaCompra({ ...d, costo_unitario: costo }, filaDetalle.itbis_incluido ?? false),
            original_id: d.id,
            id: Math.random() // for local unique key rendering
          };
        });
        setDetalles(detallesCargados);
        // (20/11/2026) ¿Con qué regla de ITBIS se grabó? La que reproduce el
        // total guardado (en la moneda de pantalla). Si es la de antes (por
        // línea), se edita con ella: los pagos y pagarés suman ese total.
        // No se mira la fecha: los pagarés se recrean al editarlos.
        const filas = esGrupo ? grupo : [data];
        const guardado = filas.reduce((s, g) => s + (tasaCompraUSD
          ? Number(g.total_usd ?? aUSD(g.total_compra)) : Number(g.total_compra || 0)), 0);
        const inc = filaDetalle.itbis_incluido ?? false;
        const vieja = totalesCompraPorLinea(detallesCargados, inc).total;
        const nueva = totalesCompra(detallesCargados, inc).total;
        setItbisPorLinea(Math.abs(vieja - guardado) < 0.005 && Math.abs(nueva - guardado) >= 0.005);
      }

      if (esGrupo) {
        // Reconstruir el calendario de pagarés desde las filas hermanas.
        const cuotas = grupo
          .slice()
          .sort((a, b) => String(a.numero).localeCompare(String(b.numero), undefined, { numeric: true }))
          .map((g, i) => {
            const dias = Number(g.dias_credito || 0);
            const venc = new Date(new Date(`${String(g.fecha).slice(0, 10)}T12:00:00`).getTime() + dias * 86400000);
            const monto = tasaCompraUSD ? Number(g.total_usd ?? aUSD(g.total_compra)) : Number(g.total_compra || 0);
            const y = venc.getFullYear();
            const m = String(venc.getMonth() + 1).padStart(2, '0');
            const d = String(venc.getDate()).padStart(2, '0');
            return { n: i + 1, fecha: `${y}-${m}-${d}`, monto };
          });
        setFinanciamiento({
          activo: !grupoConPagos,
          num_cuotas: cuotas.length,
          frecuencia: 'mensual',
          fecha_primera: cuotas[0]?.fecha || '',
          cuotas,
        });
        setFinanciamientoGrupo(grupoConPagos ? null : { ids: grupo.map(g => g.id), numeros: grupo.map(g => g.numero) });
      } else {
        const rawPagos = data.pagos || [];
        if (rawPagos.length > 0) {
            setPagos(tasaCompraUSD ? rawPagos.map(p => ({ ...p, monto: p.monto_usd ?? aUSD(p.monto) })) : rawPagos);
        } else if (data.monto_pagado > 0) {
            setPagos([{ tipo: '01', referencia: '', monto: tasaCompraUSD ? aUSD(data.monto_pagado) : data.monto_pagado, id: Date.now() }]);
        }
      }

      if (esGrupo && grupoConPagos) {
        toast({ variant: 'destructive', title: 'Financiamiento con pagos', description: `Este financiamiento (${grupo.length} pagarés) ya tiene pagos aplicados; no se puede editar.` });
      } else {
        toast({ title: 'Modo Edición', description: esGrupo ? `Editando financiamiento ${baseNum} (${grupo.length} pagarés)` : `Editando compra ${data.numero}` });
      }
    };
    
    // Si se abre otra compra antes de que termine esta, la vieja no pinta nada.
    let cancelado = false;
    loadCompraData();
    return () => { cancelado = true; };
  }, [compraParaEditar, toast, fetchInitialData]);

  // --- Integration with Orden de Compra ---
  useEffect(() => {
    if (!ordenParaFacturar) return;
    const cargarOrden = async () => {
      const { orderData, details } = ordenParaFacturar;

      setCompra(prev => ({
        ...prev,
        suplidor_id: orderData.suplidor_id,
        itbis_incluido: orderData.itbis_incluido ?? true,
        referencia: '', // Dejar vacío para número de factura del suplidor
        id_orden_origen: orderData.id
      }));

      // Suplidor que factura en US$: los precios de la orden están en RD$
      // (catálogo); se convierten a dólares con la tasa del día
      let tasaOrden = 0;
      const { data: prov } = await supabase
        .from('proveedores').select('moneda').eq('id', orderData.suplidor_id).maybeSingle();
      if (prov?.moneda === 'USD') {
        const { data: t } = await supabase.rpc('get_tasa_dia');
        tasaOrden = Number(t) || 0;
        if (tasaOrden > 0) setTasaDia(tasaOrden);
      }
      const aUSD = (v) => Number(((Number(v) || 0) / tasaOrden).toFixed(2));

      const loadedDetails = details.map(d => ({
        id: Math.random(),
        codigo: d.codigo,
        descripcion: d.descripcion,
        cantidad: d.cantidad,
        unidad: d.unidad || 'UND',
        costo_unitario: tasaOrden > 0 ? aUSD(d.precio) : (d.precio || 0),
        descuento_pct: d.descuento_pct || 0,
        // ordenes_compra_detalle.itbis_pct es decimal (0.18); antes se dividía
        // otra vez entre 100 (0.0018) y un 0 (exento) se volvía 18%.
        itbis_pct: d.itbis_pct == null || d.itbis_pct === '' ? 0.18
          : (Number(d.itbis_pct) > 1 ? Number(d.itbis_pct) / 100 : Number(d.itbis_pct)),
        producto_id: d.producto_id,
        is_matched: true
      })).map(d => ({
        ...d,
        // (07/11/2026) La orden trae el importe CON ITBIS; copiarlo en una
        // compra "ITBIS incluido" sumaba el ITBIS dos veces (lib/compraLinea).
        importe: importeLineaCompra(d, orderData.itbis_incluido ?? true),
      }));

      setDetalles(loadedDetails);

      if (prov?.moneda === 'USD' && !(tasaOrden > 0)) {
        toast({
          variant: 'destructive',
          title: 'Suplidor en US$ sin tasa del día',
          description: 'Los costos llegaron en RD$. Pon la tasa del día y re-digita los costos en dólares según la factura.',
        });
      } else {
        toast({
          title: 'Orden de Compra Cargada',
          description: `Se han importado ${loadedDetails.length} productos de la orden ${orderData.numero || ''}.${tasaOrden > 0 ? ` Costos convertidos a US$ (tasa ${tasaOrden}).` : ''}`
        });
      }

      // Clear the context state so it doesn't reload on next visit
      setOrdenParaFacturar(null);
    };
    cargarOrden();
  }, [ordenParaFacturar, setOrdenParaFacturar, toast]);

  // Desmarcado (a mano, compra nueva o por otra foto): ya no es "del precio neto".
  useEffect(() => { if (!compra.itbis_incluido) itbisPorNetoRef.current = false; }, [compra.itbis_incluido]);

  // (07/11/2026) Al cambiar "ITBIS incluido" se recalcula el total de cada
  // línea (antes se quedaba como estaba y el ITBIS salía doble o faltaba).
  useEffect(() => {
    setDetalles(prev => {
      let cambio = false;
      const next = prev.map(d => {
        const importe = importeLineaCompra(d, compra.itbis_incluido);
        if (Math.abs((Number(d.importe) || 0) - importe) < 0.005) return d;
        cambio = true;
        return { ...d, importe };
      });
      return cambio ? next : prev;
    });
  }, [compra.itbis_incluido]);

  // (20/11/2026) ITBIS sobre el total de cada tasa, como en la factura del
  // suplidor (antes: suma del ITBIS truncado de cada línea, unos centavos
  // menos que el comprobante). Regla y pruebas en lib/compraLinea.
  const totals = useMemo(() => (itbisPorLinea
    ? totalesCompraPorLinea(detalles, compra.itbis_incluido)
    : totalesCompra(detalles, compra.itbis_incluido)), [detalles, compra.itbis_incluido, itbisPorLinea]);

  // --- Suplidor que factura en US$: la compra se digita en dólares y el
  // sistema convierte a RD$ con la tasa del día al grabar (costo/precio
  // del producto y la contabilidad siguen en pesos) ---
  const suplidorActivo = useMemo(() => proveedores.find(p => p.id === compra.suplidor_id), [proveedores, compra.suplidor_id]);
  const esUSD = suplidorActivo?.moneda === 'USD';

  useEffect(() => {
    if (!esUSD) return;
    supabase.rpc('get_tasa_dia').then(({ data }) => {
      setTasaDia(prev => (prev > 0 ? prev : Number(data) || 0));
    });
  }, [esUSD]);

  const handleProductSelect = (product) => {
    // product.itbis_pct ya viene como decimal (0.18) de la DB
    const itbisPct = product.itbis_pct ?? 0.18;
    // El costo del catálogo está en RD$; si el suplidor factura en US$,
    // se sugiere convertido a dólares con la tasa del día
    const costoCatalogo = product.costo || 0;
    setCurrentDetalle(prev => ({
      ...prev,
      codigo: product.codigo,
      descripcion: product.descripcion,
      costo_unitario: esUSD && tasaDia > 0 ? Number((costoCatalogo / tasaDia).toFixed(2)) : costoCatalogo,
      itbis_pct: itbisPct,
      producto_id: product.id,
    }));
    setIsSearchModalOpen(false);
    setTimeout(() => {
      const input = document.getElementById('cantidad-producto');
      if (input) {
        input.focus();
        input.select();
      }
    }, 150);
  };

  const handleSearchByCode = async (code, crearSiNoExiste = false) => {
    if (!code) return;
    try {
      // (05/12/2026) Un artículo apagado por fusión no recibe mercancía: se usa
      // el que lo reemplazó (I-9703 → I-7409), y se dice.
      const { producto: data, apagado, error } = await vigentePorCodigo(code);

      if (error) throw error;

      if (data) {
        handleProductSelect(data);
        if (apagado) {
          toast({ title: `${apagado.codigo} fue reemplazado`, description: `Se usa ${data.codigo} — ${data.descripcion}.` });
        }
      } else if (apagado) {
        toast({ variant: 'destructive', title: 'Artículo apagado', description: `"${apagado.codigo}" (${apagado.descripcion}) está apagado y no tiene reemplazo. Búsquelo por la pieza vigente.` });
      } else if (crearSiNoExiste) {
        // Dealers/financieras: cada unidad (chasis) tiene código único que no
        // se repite — se crea aquí mismo sin salir de la compra. El costo va
        // al catálogo en RD$ (si el suplidor factura en US$, se convierte).
        const costoDigitado = parseFloat(currentDetalle.costo_unitario) || 0;
        setActiveLineId('staging');
        const sugerido = await buildSuggestedProductFromLine({
          codigo: code.trim(),
          descripcion: currentDetalle.descripcion || '',
          costo_unitario: esUSD && tasaDia > 0 ? Number((costoDigitado * tasaDia).toFixed(2)) : costoDigitado,
        });
        setTempProductData(sugerido);
        setIsProductModalOpen(true);
      } else {
        toast({ variant: 'destructive', title: 'No encontrado', description: 'Producto no encontrado con ese código. Presiona Enter sobre el código para crearlo.' });
      }
    } catch (e) {
      console.error(e);
      toast({ variant: 'destructive', title: 'Error', description: 'Error al buscar producto.' });
    }
  };

  const handleSuplidorSelect = (suplidor) => {
    setCompra(prev => ({
      ...prev,
      suplidor_id: suplidor.id,
      forma_pago: suplidor.vende_a_credito && !esFree ? 'Credito' : prev.forma_pago,
      dias_credito: suplidor.vende_a_credito && !esFree ? suplidor.dias_credito : prev.dias_credito
    }));
    setIsSuplidorModalOpen(false);
  };

  const handleEditSuplidor = (suplidor) => {
    setSelectedSuplidorToEdit(suplidor);
    setIsEditSuplidorModalOpen(true);
  };

  const handleEditSuplidorClose = (refresh) => {
    setIsEditSuplidorModalOpen(false);
    setSelectedSuplidorToEdit(null);
    if (refresh) {
      fetchInitialData();
    }
  };

  // --- Helpers para auto-detectar marca y modelos en la descripción ---
  const detectMarcaFromDescription = useCallback((descripcion) => {
    if (!descripcion || catalogMarcas.length === 0) return null;
    const desc = descripcion.toUpperCase();
    // Buscar marcas en la descripción, priorizando las más largas (para evitar falsos positivos)
    const sortedMarcas = [...catalogMarcas].sort((a, b) => b.nombre.length - a.nombre.length);
    for (const marca of sortedMarcas) {
      // Usar boundary check: la marca debe estar como palabra completa
      const regex = new RegExp(`\\b${marca.nombre.toUpperCase().replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\b`);
      if (regex.test(desc)) {
        return marca.id;
      }
    }
    return null;
  }, [catalogMarcas]);

  const detectModelosFromDescription = useCallback((descripcion) => {
    if (!descripcion || catalogModelos.length === 0) return [];
    const desc = descripcion.toUpperCase();
    const foundIds = [];
    const seenNames = new Set();
    // Buscar modelos, priorizando los más largos
    const sortedModelos = [...catalogModelos].sort((a, b) => b.nombre.length - a.nombre.length);
    for (const modelo of sortedModelos) {
      const nombreUpper = modelo.nombre.toUpperCase();
      if (seenNames.has(nombreUpper)) continue;
      // Solo buscar modelos con al menos 2 caracteres para evitar falsos positivos
      if (nombreUpper.length < 2) continue;
      const regex = new RegExp(`\\b${nombreUpper.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\b`);
      if (regex.test(desc)) {
        foundIds.push(modelo.id);
        seenNames.add(nombreUpper);
      }
    }
    return foundIds;
  }, [catalogModelos]);

  const detectTipoFromDescription = useCallback((descripcion) => {
    if (!descripcion || catalogTipos.length === 0) return null;
    const desc = descripcion.toUpperCase();
    const sortedTipos = [...catalogTipos].sort((a, b) => b.nombre.length - a.nombre.length);
    for (const tipo of sortedTipos) {
      const nombreUpper = tipo.nombre.toUpperCase();
      if (nombreUpper.length < 3) continue;
      const regex = new RegExp(`\\b${nombreUpper.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\b`);
      if (regex.test(desc)) return tipo.id;
    }
    return null;
  }, [catalogTipos]);

  const normalizeSuggestionText = useCallback((value = '') => (
    value
      .toString()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  ), []);

  const getSuggestionTokens = useCallback((descripcion = '') => {
    const stopWords = new Set(['DEL', 'DE', 'LA', 'EL', 'LOS', 'LAS', 'PARA', 'POR', 'CON', 'SIN', 'UN', 'UNA', 'Y', 'O', 'EN', 'A', 'AL', 'UNIVERSAL', 'PRODUCTO']);
    return normalizeSuggestionText(descripcion)
      .split(' ')
      .filter(token => token.length >= 2 && !stopWords.has(token) && !/^\d+$/.test(token));
  }, [normalizeSuggestionText]);

  const pickWeightedValue = useCallback((matches, selector) => {
    const scoreByValue = new Map();
    matches.forEach(match => {
      const value = selector(match.product);
      if (value === null || value === undefined || value === '') return;
      scoreByValue.set(String(value), (scoreByValue.get(String(value)) || 0) + match.score);
    });
    return [...scoreByValue.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }, []);

  const pickWeightedArrayValues = useCallback((matches, selector, max = 4) => {
    const scoreByValue = new Map();
    matches.forEach(match => {
      const values = selector(match.product) || [];
      values.forEach(value => {
        if (!value) return;
        scoreByValue.set(String(value), (scoreByValue.get(String(value)) || 0) + match.score);
      });
    });
    return [...scoreByValue.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([value]) => value);
  }, []);

  const buildSuggestedProductFromLine = useCallback(async (line) => {
    const descripcion = line.descripcion || '';
    const tokens = getSuggestionTokens(descripcion);
    const tokenSet = new Set(tokens);
    const autoMarcaId = detectMarcaFromDescription(descripcion);
    const autoModelosIds = detectModelosFromDescription(descripcion).map(String);
    const autoTipoId = detectTipoFromDescription(descripcion);
    const fallbackCost = parseFloat(line.costo_unitario) || 0;
    const fallbackDiscount = 3;
    let matches = [];

    if (tokens.length > 0) {
      try {
        const { data: candidates, error } = await supabase
          .from('productos')
          .select('id, codigo, descripcion, ubicacion, tipo_id, marca_id, modelos_ids, suplidor_id, itbis_pct, costo, precio, presentaciones(*)')
          .eq('activo', true)
          .limit(300);

        if (error) throw error;

        matches = (candidates || [])
          .map(product => {
            const candidateTokens = new Set(getSuggestionTokens(product.descripcion || ''));
            const shared = [...tokenSet].filter(token => candidateTokens.has(token));
            let score = shared.reduce((sum, token) => sum + Math.min(4, token.length / 2), 0);

            if (autoMarcaId && String(product.marca_id) === String(autoMarcaId)) score += 3;
            if (autoTipoId && String(product.tipo_id) === String(autoTipoId)) score += 2;
            if (compra.suplidor_id && String(product.suplidor_id) === String(compra.suplidor_id)) score += 1.5;
            if (autoModelosIds.length > 0 && (product.modelos_ids || []).some(id => autoModelosIds.includes(String(id)))) score += 3;

            return { product, score, sharedCount: shared.length };
          })
          .filter(match => match.score >= 3 && match.sharedCount > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 25);
      } catch (error) {
        console.error('Error calculando sugerencias de mercancia:', error);
      }
    }

    const suggestedTipoId = autoTipoId ? String(autoTipoId) : pickWeightedValue(matches, product => product.tipo_id);
    const suggestedMarcaId = autoMarcaId ? String(autoMarcaId) : pickWeightedValue(matches, product => product.marca_id);
    const suggestedModelosIds = autoModelosIds.length > 0 ? autoModelosIds : pickWeightedArrayValues(matches, product => product.modelos_ids || []);
    const suggestedUbicacion = pickWeightedValue(matches, product => product.ubicacion);
    const suggestedItbis = pickWeightedValue(matches, product => product.itbis_pct);
    const similarPresentations = matches
      .flatMap(match => (match.product.presentaciones || []).map(presentation => ({ presentation, score: match.score })))
      .filter(({ presentation }) => (parseFloat(presentation.margen_pct) || 0) > 0);
    const marginSum = similarPresentations.reduce((sum, item) => sum + ((parseFloat(item.presentation.margen_pct) || 0) * item.score), 0);
    const marginWeight = similarPresentations.reduce((sum, item) => sum + item.score, 0);
    const suggestedMargin = marginWeight > 0 ? Math.round((marginSum / marginWeight) * 100) / 100 : 0;
    const suggestedPrice = suggestedMargin > 0 && fallbackCost > 0 ? Number((fallbackCost * (1 + suggestedMargin / 100)).toFixed(2)) : 0;

    return {
      // Si ese código ya es OTRA pieza, se deja vacío para que se escriba uno nuevo.
      // (04/12/2026) Si solo se PARECE a otra pieza, el código de la factura está libre y va.
      codigo: line.codigo_ocupado ? '' : (line.codigo || ''),
      referencia: line.referencia || '',
      descripcion,
      costo: fallbackCost,
      suplidor_id: compra.suplidor_id || null,
      tipo_id: suggestedTipoId,
      marca_id: suggestedMarcaId,
      modelos_ids: suggestedModelosIds,
      ubicacion: suggestedUbicacion || '',
      itbis_pct: suggestedItbis !== null && suggestedItbis !== undefined ? parseFloat(suggestedItbis) : (line.itbis_pct ?? 0.18),
      presentaciones: [{
        id: `new-${Date.now()}`,
        tipo: line.unidad === 'UND' ? 'UND - Unidad' : (line.unidad || 'UND - Unidad'),
        cantidad: '1',
        costo: fallbackCost.toFixed(2),
        margen_pct: suggestedMargin ? String(suggestedMargin) : '0',
        precio1: suggestedPrice ? suggestedPrice.toFixed(2) : '0.00',
        precio2: suggestedPrice ? (suggestedPrice * (1 - precio2DescuentoPct / 100)).toFixed(2) : '0.00',
        precio3: suggestedPrice ? (suggestedPrice * (1 - precio3DescuentoPct / 100)).toFixed(2) : '0.00',
        auto_precio2: true,
        auto_precio3: true,
        descuento_pct: String(fallbackDiscount),
        precio_final: suggestedPrice ? (suggestedPrice * (1 - fallbackDiscount / 100)).toFixed(2) : '0.00',
        afecta_ft: true,
        afecta_inv: true,
      }],
      suggestion_info: {
        similar_count: matches.length,
        descuento_maximo_pct: fallbackDiscount,
      },
    };
  }, [compra.suplidor_id, detectMarcaFromDescription, detectModelosFromDescription, detectTipoFromDescription, getSuggestionTokens, pickWeightedArrayValues, pickWeightedValue, precio2DescuentoPct, precio3DescuentoPct]);

  const handleCreateProductFromLine = async (line) => {
    setActiveLineId(line.id);
    // El costo del catálogo vive en RD$; si la compra se digita en US$, se convierte
    const lineaCatalogo = esUSD && tasaDia > 0
      ? { ...line, costo_unitario: Number(((parseFloat(line.costo_unitario) || 0) * tasaDia).toFixed(2)) }
      : line;
    const suggestedProduct = await buildSuggestedProductFromLine(lineaCatalogo);
    setTempProductData(suggestedProduct);
    setIsProductModalOpen(true);
  };

  const handleSaveProductFromOCR = async (productData, presentations, isEditing) => {
    // El producto se crearía en la empresa activa: si no es la de la compra, no.
    if (await empresaEquivocada()) return;
    try {
      const parseNumeric = (value) => {
        const parsed = parseFloat(value);
        return isNaN(parsed) ? 0 : parsed;
      };

      const { existencia, id: _, ...restProductData } = productData;

      const productPayload = {
        ...restProductData,
        costo: parseNumeric(productData.costo),
        precio: parseNumeric(productData.precio),
        itbis_pct: parseNumeric(productData.itbis_pct),
        min_stock: parseNumeric(productData.min_stock),
        max_stock: parseNumeric(productData.max_stock),
        garantia_meses: parseInt(productData.garantia_meses, 10) || 0,
      };

      if (!isEditing) delete productPayload.id;

      // Engancha la línea de la factura a una ficha del catálogo. `deLaFactura`
      // = el costo que manda es el de la factura; se usa al enganchar una ficha
      // que YA existía, porque su costo viejo no puede pisar lo que el suplidor
      // está cobrando hoy. Al crear, en cambio, el costo del formulario ES el
      // de la factura y tiene que bajar a la línea.
      const engancharLinea = (prod, deLaFactura) => {
        if (activeLineId === 'staging') {
          // Producto creado desde la casilla amarilla (código nuevo digitado a
          // mano): se llena la casilla y solo falta cantidad + botón verde
          handleProductSelect(prod);
          return;
        }
        // (si la compra se digita en US$, el costo del catálogo RD$ se convierte a dólares)
        const costoCatalogo = esUSD && tasaDia > 0
          ? Number(((prod.costo || 0) / tasaDia).toFixed(2))
          : prod.costo;
        setDetalles(prev => prev.map(d =>
          d.id === activeLineId
            ? {
                ...d,
                producto_id: prod.id,
                is_matched: true,
                codigo: prod.codigo || d.codigo,
                descripcion: prod.descripcion || d.descripcion,
                referencia: prod.referencia || d.referencia,
                costo_unitario: deLaFactura
                  ? (d.costo_unitario || costoCatalogo)
                  : (costoCatalogo || d.costo_unitario),
                itbis_pct: prod.itbis_pct ?? d.itbis_pct,
              }
            : d
        ));
      };

      // El código es único por empresa. Pero que ya exista significa cosas
      // distintas según el negocio:
      //  · dealer/financiera: el código es el CHASIS. Repetido = error de
      //    verdad, y ahí hay que frenar.
      //  · repuestos: el OCR leyó mal el código y el dueño lo corrigió. Frenar
      //    ahí lo dejaba sin salida (pasó con 1001260, que era 001260). La
      //    línea se engancha a la ficha que ya está y no se crea nada nuevo.
      const codigoEsChasis = empresa?.tipo_negocio === 'dealer' || empresa?.tipo_negocio === 'financiera';

      if (!isEditing && productPayload.codigo) {
        // (05/12/2026) Si ese código es de un artículo apagado por fusión, la
        // línea se engancha al que lo reemplazó; apagado sin reemplazo, no.
        const { producto: vigente, apagado, error: errCodigo } = await vigentePorCodigo(
          productPayload.codigo.trim(), 'id, codigo, descripcion, referencia, costo, itbis_pct');
        if (errCodigo) {
          toast({ variant: 'destructive', title: 'No se pudo revisar el código', description: 'Falló la conexión. Intente otra vez.' });
          return;
        }
        if (apagado && !vigente) {
          toast({ variant: 'destructive', title: 'Ese código está apagado', description: `"${apagado.codigo}" (${apagado.descripcion}) está apagado. Póngale otro código o busque la pieza vigente.` });
          return;
        }
        const yaEsta = vigente;

        // (16/11/2026) La línea venía marcada "ese código es OTRA pieza": no se
        // engancha callada a esa pieza (era justo el error que se quería evitar).
        const lineaActiva = detalles.find((x) => x.id === activeLineId);
        // (04/12/2026) Solo si el código de la factura ya es de otra pieza; si solo
        // se parecía, la persona puede escoger ese código y engancharla.
        if (yaEsta && lineaActiva?.codigo_ocupado) {
          toast({
            variant: 'destructive',
            title: 'Ese código es de otra pieza',
            description: `"${yaEsta.codigo}" ya es ${yaEsta.descripcion}. Póngale otro código a este artículo (p. ej. con la letra del suplidor delante).`,
          });
          return;
        }

        if (yaEsta && codigoEsChasis) {
          toast({
            variant: 'destructive',
            title: 'Código duplicado',
            description: `El código "${productPayload.codigo}" ya existe en el catálogo (${yaEsta.descripcion}). Cada unidad debe tener su código único.`,
          });
          return;
        }

        if (yaEsta) {
          engancharLinea(yaEsta, true);
          setIsProductModalOpen(false);
          toast({
            title: 'Ese código ya estaba en el catálogo',
            description: `La línea quedó enganchada a ${yaEsta.codigo} — ${yaEsta.descripcion}. No se creó nada nuevo.`,
          });
          return;
        }
      }

      // CREAR o ACTUALIZAR. El OCR lee mal un código (le puso un 1 delante a
      // 001260) y el dueño lo corrige aquí; entonces el formulario encuentra
      // la ficha que YA existe y se pone en modo edición. Antes esto insertaba
      // igual y reventaba con "productos_codigo_tenant_unique": la línea se
      // quedaba sin enganchar y no había forma de arreglarla desde la factura.
      let savedProduct;

      // OJO: `id` ya salió del payload en el destructuring de arriba, así que
      // el que manda es el del producto que el formulario cargó.
      if (isEditing && productData.id) {
        const { data, error } = await supabase
          .from('productos')
          .update(productPayload)
          .eq('id', productData.id)
          .select()
          .single();
        if (error) throw error;
        // Un update que no devuelve fila no guardó nada (RLS). Que se diga.
        if (!data) throw new Error('No se pudo actualizar esa ficha: no es de esta empresa.');
        savedProduct = data;
      } else {
        const { data, error } = await supabase
          .from('productos')
          .insert(productPayload)
          .select()
          .single();
        if (error) throw error;
        savedProduct = data;
      }

      // Guardar presentaciones si existen
      if (savedProduct && presentations.length > 0) {
        // Sobre una ficha que ya existía, las presentaciones que el dueño quitó
        // hay que borrarlas; y las que conservó llevan su id para que se
        // ACTUALICEN — sin el id se duplicarían los precios de esa ficha.
        const keepIds = presentations
          .map((p) => p.id)
          .filter((id) => id && !id.toString().startsWith('new-'));

        if (isEditing) {
          let deleteQuery = supabase
            .from('presentaciones')
            .delete()
            .eq('producto_id', savedProduct.id);
          if (keepIds.length > 0) deleteQuery = deleteQuery.not('id', 'in', `(${keepIds.join(',')})`);
          const { error: delError } = await deleteQuery;
          if (delError) throw delError;
        }

        const presentationsToUpsert = presentations.map((p) => {
          const { id, ...rest } = p;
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
          if (id && !id.toString().startsWith('new-')) payload.id = id;
          return payload;
        });

        const { error: presError } = await supabase.from('presentaciones').upsert(presentationsToUpsert);
        if (presError) throw presError;
      }

      // VINCULAR EN LA TABLA DE COMPRA — reflejar todos los cambios hechos en
      // el formulario. Sobre una ficha que ya existía manda el costo de la
      // factura; sobre una recién creada, el que se acaba de teclear.
      engancharLinea(savedProduct, isEditing);

      setIsProductModalOpen(false);
      toast({
        title: 'Éxito',
        description: isEditing
          ? `La línea quedó enganchada a ${savedProduct.codigo}, que ya estaba en el catálogo.`
          : 'Producto creado y vinculado a la compra correctamente.',
      });
    } catch (error) {
      toast({
        variant: 'destructive',
        title: isEditing ? 'Error al guardar el producto' : 'Error al crear producto',
        description: error.message,
      });
    }
  };

  const handleDataExtracted = async (data) => {
    setOcrData({
      image_paths: data.image_paths,
      ocr_text: data.ocr_text,
      extracted_json: data
    });

    const { invoice, items: extractedItems } = data;

    // Lo que este suplidor ya nos enseño: cuantas unidades trae un "1" suyo.
    // Se pide UNA vez, no codigo por codigo. Si falla, se sigue sin ello: el
    // OCR tiene que funcionar aunque esto no conteste.
    let paquetesSuplidor = {};
    // Y como llama este suplidor a nuestras piezas. Su "003730" es nuestro
    // "TVS003730"; su "1-5765" es nuestro "I-5765". Sin esto esas lineas
    // salen en rojo y hay que buscarlas a mano, factura tras factura.
    let codigosSuplidor = {};
    if (compra.suplidor_id) {
      try {
        const [{ data: paq }, { data: cods }] = await Promise.all([
          supabase.rpc('get_paquetes_suplidor', { p_suplidor_id: compra.suplidor_id }),
          supabase.rpc('get_codigos_suplidor', { p_suplidor_id: compra.suplidor_id }),
        ]);
        if (paq && typeof paq === 'object') paquetesSuplidor = paq;
        if (cods && typeof cods === 'object') codigosSuplidor = cods;
      } catch { /* sin memoria del suplidor se sigue igual */ }
    }
    let lineasPorMemoria = 0;
    let lineasAbiertas = 0;

    // El suplidor ya fue seleccionado previamente (requerido antes de subir foto)
    // Solo actualizamos datos de encabezado de la factura

    // 2. Mapear Datos de Encabezado
    const nuevaFecha = fechaTrasLeer({
      leida: invoice.date, hoy: getCurrentDateInTimeZone(), actual: compra.fecha, editando: isEditMode,
      escrita: fechaEscritaRef.current, deFoto: fechaDeFotoRef.current, motivoAnterior: fechaPorPoner,
    });
    setFechaPorPoner(nuevaFecha.motivo);
    fechaDeFotoRef.current = !!nuevaFecha.deFoto;
    // Los pagarés ya generados salían de la fecha anterior.
    if (!isEditMode && nuevaFecha.fecha !== compra.fecha) setFinanciamiento((f) => (f.cuotas?.length ? { ...f, fecha_primera: '', cuotas: [] } : f));
    setCompra(prev => ({
      ...prev,
      // No reemplazamos 'numero' para mantener el orden del sistema
      ncf: invoice.ncf || prev.ncf,
      referencia: invoice.invoice_number || invoice.reference || prev.referencia, // Factura subida va a referencia
      // Añadimos T12:00:00 para evitar que el ajuste de zona horaria retrase la fecha un día
      fecha: nuevaFecha.fecha,
    }));

    // Descuento general al pie de la factura, en fracción. Se pide en
    // porcentaje (15 = 15%); un valor menor que 1 se toma como ya en fracción.
    let descGeneral = Number(invoice?.discount_pct) || 0;
    if (descGeneral >= 1) descGeneral = descGeneral / 100;
    if (!(descGeneral > 0 && descGeneral < 1)) descGeneral = 0;
    // (04/12/2026) Super Gato imprime solo el MONTO ("Menos Descuento: 544.36" = 6%
    // de 9,072.64). La IA le puso el 6% a 4 líneas y a las otras 3 no: el dueño lo
    // ponía a mano línea por línea. Del monto sale el % (ver descuentoGeneralPorMonto).
    let descCopiado = null; // el % que la IA copió en algunas líneas: no es propio
    if (!descGeneral) {
      const porMonto = descuentoGeneralPorMonto(extractedItems, invoice);
      descGeneral = porMonto.general;
      descCopiado = porMonto.copia;
    }

    // (16/11/2026) FACTURA CON PRECIO NETO (Pedro Racing: "Precio lista 179.60
    // · Precio neto 190.74 · Importe 1,144.41"). El neto ya trae el descuento
    // y el ITBIS: 179.60 − 10% + 18% = 190.74. Si los importes de las filas
    // suman el TOTAL de la factura, esos importes son lo que se paga: la compra
    // va con ITBIS incluido, sin descuento (aplicarlo era cobrarlo dos veces),
    // y el costo de cada fila sale de su importe ÷ cantidad.
    const modoNeto = esFacturaPrecioNeto(extractedItems, invoice);
    // Si una foto anterior lo marcó SOLA (precio neto) y esta no es de precio
    // neto, se desmarca: no se hereda de otra factura. Si lo marcó la persona,
    // se respeta.
    let itbisIncluidoOcr = compra.itbis_incluido;
    if (modoNeto) {
      descGeneral = 0;
      itbisIncluidoOcr = true;
      itbisPorNetoRef.current = true;
      setCompra(prev => ({ ...prev, itbis_incluido: true }));
    } else if (itbisPorNetoRef.current && compra.itbis_incluido) {
      itbisIncluidoOcr = false;
      itbisPorNetoRef.current = false;
      setCompra(prev => ({ ...prev, itbis_incluido: false }));
    }

    // 3. Procesar Items y buscar en Inventario
    const processedItems = await Promise.all(extractedItems.map(async (item) => {
      // Con la respuesta en JSON, un código de solo números puede venir como
      // número (3730): se pasa a texto para no romper la lectura.
      if (item.code != null && typeof item.code !== 'string') item.code = String(item.code);
      if (item.reference != null && typeof item.reference !== 'string') item.reference = String(item.reference);
      let producto_id = null;
      let matched = false;
      let matchedCodigo = null;
      let descripcion = item.description || '';

      // Pre-procesar porcentajes (si vienen como 18 en lugar de 0.18)
      // Un 0 leído es EXENTO (antes `|| 0.18` lo volvía 18%); sin dato, 18%.
      let itbis_pct = item.itbis_pct == null || item.itbis_pct === '' || isNaN(Number(item.itbis_pct)) ? 0.18 : Number(item.itbis_pct);
      if (itbis_pct > 1) itbis_pct = itbis_pct / 100;

      let discount_pct = Number(item.discount_pct) || 0;
      if (discount_pct >= 1) discount_pct = discount_pct / 100;
      if (!(discount_pct > 0 && discount_pct < 1)) discount_pct = 0;
      if (modoNeto) discount_pct = 0; // el precio neto ya lo trae
      // Si la IA copió el general en la línea (6% y el general es 6%), no es propio:
      // se cuenta una vez, no dos.
      if (descCopiado != null && Math.abs(discount_pct - descCopiado) < 0.0005) discount_pct = 0;
      // (11/11/2026) Descuento general del pie ("Descuento 15%"): va encima
      // del descuento propio de cada línea (10% y luego 15% = 23.5%).
      if (descGeneral > 0) discount_pct = 1 - (1 - discount_pct) * (1 - descGeneral);

      let productoCosto = 0;
      let productoItbis = null;

      let avisoCodigo = null;
      let codigoOcupado = false;
      if (item.code) {
        // Corrección de OCR: Si la IA lee '1-' o 'l-' al inicio de un código, reemplazarlo por 'I-' mayúscula
        item.code = item.code.replace(/^[1l]-/i, 'I-');

        // (16/11/2026) Antes bastaba el CÓDIGO: el 004264 de Pedro Racing
        // (motor de arranque, nuestro V004264) caía en el 004264 de G&G (una
        // varilla de freno). Ahora, en este orden:
        //   1. lo que este suplidor ya nos enseñó (memoria de códigos);
        //   2. la misma REFERENCIA de la factura (mejor si es del mismo suplidor);
        //   3. el código igual, o con letras delante (V004264, TVS003730), solo
        //      si es del mismo suplidor o la descripción se parece.
        // Si el código existe pero es otra pieza, la línea queda por crear con
        // un aviso, en vez de meter la compra en el artículo equivocado.
        const r = await buscarProductoDeLinea(item, compra.suplidor_id, codigosSuplidor);
        let product = r.producto;
        if (r.porMemoria) lineasPorMemoria += 1;
        avisoCodigo = r.aviso;
        codigoOcupado = r.motivo === 'otro_articulo';

        if (product) {
          producto_id = product.id;
          matched = true;
          matchedCodigo = product.codigo || null;
          productoCosto = product.costo || 0;
          productoItbis = product.itbis_pct ?? null;
          descripcion = product.descripcion;

          // Campos a actualizar si están vacíos en el producto existente
          const updateFields = {};

          // Con las columnas cruzadas, la "referencia" leída es el código: no se copia.
          if (!product.referencia && item.reference && r.motivo !== 'codigo_en_referencia') {
            updateFields.referencia = item.reference;
          }

          if (!product.suplidor_id && compra.suplidor_id) {
            updateFields.suplidor_id = compra.suplidor_id;
          }

          if (!product.marca_id) {
            const detectedMarca = detectMarcaFromDescription(product.descripcion || descripcion);
            if (detectedMarca) {
              updateFields.marca_id = detectedMarca;
            }
          }

          if (!product.modelos_ids || product.modelos_ids.length === 0) {
            const detectedModelos = detectModelosFromDescription(product.descripcion || descripcion);
            if (detectedModelos.length > 0) {
              updateFields.modelos_ids = detectedModelos;
            }
          }

          if (Object.keys(updateFields).length > 0) {
            // Completar la ficha es un extra: si no graba, la compra sigue igual.
            const { error: errFicha } = await supabase
              .from('productos')
              .update(updateFields)
              .eq('id', product.id)
              .select('id');
            if (errFicha) console.warn('No se completó la ficha de', product.codigo, errFicha.message);
          }
        }
      }

      if (productoItbis !== null) itbis_pct = productoItbis;
      let costo = item.unit_cost || productoCosto;
      let cantidad = item.qty || 0;
      // Precio neto: manda el importe impreso de la fila (si la IA tomó el
      // precio de lista en vez del neto, el importe lo corrige).
      if (modoNeto && Number(item.line_total) > 0 && Number(cantidad) > 0) {
        costo = Math.round((Number(item.line_total) / Number(cantidad)) * 10000) / 10000;
      }

      // ABRIR EL PAQUETE. La factura dice 1 caja de 100 tornillos a 583; en
      // inventario entran 100 tornillos a 5.83. El importe de la linea NO
      // cambia —583 sigue siendo 583— asi que lo que se le paga al suplidor
      // es exactamente lo que dice su factura. Si eso cambiara, esto estaria
      // mal y habria que quitarlo.
      const paquete = factorDePaquete(item, paquetesSuplidor);
      if (paquete.factor > 1 && cantidad > 0 && costo > 0) {
        cantidad = cantidad * paquete.factor;
        costo = costo / paquete.factor;
        lineasAbiertas += 1;
      }

      // Total de la línea: la regla única (lib/compraLinea).
      // 0.15 × 100 = 15.000000000000002: se redondea a 2 decimales al leerlo (OC-0416).
      const descuentoPct = Math.round((Number(discount_pct) || 0) * 10000) / 100;
      const importe = importeLineaCompra({ cantidad, costo_unitario: costo, descuento_pct: descuentoPct, itbis_pct }, itbisIncluidoOcr);

      return {
        id: Math.random(),
        // Emparejada: el código NUESTRO (V004264), no el del suplidor, que en
        // el catálogo puede ser otra pieza. La memoria del suplidor se aprende
        // de extracted_json al guardar (aprender_codigos_de_compra).
        codigo: (matched && matchedCodigo) || item.code || '',
        referencia: item.reference || '',
        descripcion,
        cantidad,
        unidad: item.unit || 'UND',
        costo_unitario: costo,
        descuento_pct: descuentoPct, // Lo guardamos como entero (e.g. 15) para el resto del sistema
        itbis_pct,
        importe,
        producto_id,
        is_matched: matched,
        // Se deja anotado para poder decirlo en pantalla: una cantidad que
        // cambia sola sin avisar da mas miedo que confianza.
        paquete_abierto: paquete.factor > 1 ? paquete.factor : null,
        paquete_origen: paquete.origen,
        aviso_codigo: avisoCodigo,
        codigo_ocupado: codigoOcupado,
      };
    }));

    setDetalles(processedItems);

    // Fila por fila: cantidad × precio contra el importe impreso de la fila
    // (bruto, menos su descuento propio, o con ITBIS: cualquiera de las
    // formas en que lo imprimen). Si no cuadra con ninguna, esa fila se leyó
    // mal (cantidad o precio cruzado con la de al lado) y se dice cuál.
    const cerca = (a, b) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.01);
    const filasMal = extractedItems.filter((it) => {
      const total = Number(it.line_total) || 0;
      if (!(total > 0)) return false;
      const bruto = (Number(it.qty) || 0) * (Number(it.unit_cost) || 0);
      let d = Number(it.discount_pct) || 0;
      if (d >= 1) d /= 100;
      let itb = Number(it.itbis_pct) || 0;
      if (itb >= 1) itb /= 100;
      const neto = bruto * (1 - d);
      return ![bruto, neto, bruto * (1 + itb), neto * (1 + itb)].some((v) => cerca(v, total));
    }).map((it) => it.code || it.description).filter(Boolean);
    // Con precio neto el costo sale del importe de cada fila: ya cuadra.
    const noCuadra = !modoNeto && filasMal.length > 0;

    toast({
      title: noCuadra ? 'Factura leída: revisa las líneas' : 'Factura Procesada',
      variant: noCuadra ? 'destructive' : undefined,
      duration: noCuadra ? 12000 : undefined,
      description: [
        `${processedItems.length} items.`,
        modoNeto ? 'La factura trae PRECIO NETO (ya con descuento e ITBIS): se marcó "ITBIS incluido" y no se aplicó descuento; cada costo sale del importe de la fila.' : '',
        descGeneral > 0 ? `Se aplicó el descuento general de ${Math.round(descGeneral * 10000) / 100}% a todas las líneas (encima del descuento propio de cada una, si tenía).` : '',
        noCuadra ? `Cantidad × precio no da el importe impreso en: ${filasMal.slice(0, 6).join(', ')}${filasMal.length > 6 ? ` y ${filasMal.length - 6} más` : ''}. Compáralas con la factura.` : '',
        lineasAbiertas > 0 ? `${lineasAbiertas} venian en paquete y se abrieron a unidades.` : '',
        lineasPorMemoria > 0 ? `${lineasPorMemoria} se reconocieron por el codigo del suplidor.` : '',
        'Revise los datos.',
      ].filter(Boolean).join(' ')
    });
  };

  const addDetalle = () => {
    const cantidad = parseFloat(currentDetalle.cantidad);
    if (!currentDetalle.codigo || !currentDetalle.descripcion || !cantidad || cantidad <= 0) {
      toast({ variant: 'destructive', title: 'Error', description: 'Complete los datos del producto.' });
      return;
    }
    const costo = parseFloat(currentDetalle.costo_unitario) || 0;
    const descuento = parseFloat(currentDetalle.descuento_pct) || 0;

    // Total de la línea: la regla única (lib/compraLinea).
    const importe = importeLineaCompra({ cantidad, costo_unitario: costo, descuento_pct: descuento, itbis_pct: currentDetalle.itbis_pct }, compra.itbis_incluido);

    const lineaFinal = { ...currentDetalle, cantidad, costo_unitario: costo, descuento_pct: descuento, importe: Number(importe.toFixed(2)) };

    if (editingDetalleIndex !== null && editingDetalleIndex >= 0) {
      // Actualizar en su slot original (no mueve el producto al final)
      setDetalles(prev => {
        const next = [...prev];
        if (editingDetalleIndex < next.length) {
          next[editingDetalleIndex] = { ...lineaFinal, id: next[editingDetalleIndex].id };
        }
        return next;
      });
      setEditingDetalleIndex(null);
    } else {
      setDetalles([...detalles, { ...lineaFinal, id: Date.now() }]);
    }
    setCurrentDetalle(initialDetalleState);
    document.getElementById('codigo-producto')?.focus();
  };

  // (04/12/2026) Un descuento para todas las líneas de una vez (cabecera DESC.).
  const aplicarDescuentoATodas = (pct) => {
    const d = Math.max(0, Math.min(100, Number(pct) || 0));
    // Reemplaza (no suma): "poner 6% a todas". Se avisa si alguna tenía otro.
    const cambiadas = detalles.filter((l) => (parseFloat(l.descuento_pct) || 0) > 0 && Math.abs((parseFloat(l.descuento_pct) || 0) - d) > 0.001).length;
    setDetalles((prev) => prev.map((l) => ({
      ...l,
      descuento_pct: d,
      importe: Number(importeLineaCompra({ cantidad: parseFloat(l.cantidad) || 0, costo_unitario: parseFloat(l.costo_unitario) || 0, descuento_pct: d, itbis_pct: l.itbis_pct }, compra.itbis_incluido).toFixed(2)),
    })));
    // La línea que se está editando arriba también, para que al confirmarla no vuelva la vieja.
    if (editingDetalleIndex !== null) setCurrentDetalle((c) => ({ ...c, descuento_pct: d }));
    toast({ title: `Descuento de ${d}% en todas las líneas`, description: `${detalles.length} líneas recalculadas.${cambiadas ? ` ${cambiadas} tenían otro descuento y quedó en ${d}%.` : ''}` });
  };

  const removeDetalle = (id) => {
    const idx = detalles.findIndex(d => d.id === id);
    setDetalles(detalles.filter(d => d.id !== id));
    // Si se eliminó el que estaba siendo editado, limpiar staging.
    if (editingDetalleIndex !== null && idx === editingDetalleIndex) {
      setEditingDetalleIndex(null);
      setCurrentDetalle(initialDetalleState);
    } else if (editingDetalleIndex !== null && idx < editingDetalleIndex) {
      // Si se quitó una línea antes de la editada, reindexar.
      setEditingDetalleIndex(editingDetalleIndex - 1);
    }
  };

  const handleEditLine = (line) => {
    // Patrón igual al de Ventas (useVentas.editItem): el doble-click sube
    // una copia al staging para editar, pero el producto PERMANECE en la
    // lista. Si ya había algo siendo editado, primero se confirma ese
    // cambio en su slot original para no perderlo.
    const idx = detalles.findIndex(d => d.id === line.id);
    if (idx < 0) return;

    if (editingDetalleIndex !== null && editingDetalleIndex >= 0 && currentDetalle.codigo) {
      const cantPrev = parseFloat(currentDetalle.cantidad) || 0;
      const costoPrev = parseFloat(currentDetalle.costo_unitario) || 0;
      const descPrev = parseFloat(currentDetalle.descuento_pct) || 0;
      const importePrev = importeLineaCompra({ cantidad: cantPrev, costo_unitario: costoPrev, descuento_pct: descPrev, itbis_pct: currentDetalle.itbis_pct }, compra.itbis_incluido);
      setDetalles(prev => {
        const next = [...prev];
        if (editingDetalleIndex < next.length) {
          next[editingDetalleIndex] = {
            ...currentDetalle,
            cantidad: cantPrev,
            costo_unitario: costoPrev,
            descuento_pct: descPrev,
            importe: Number(importePrev.toFixed(2)),
            id: next[editingDetalleIndex].id,
          };
        }
        return next;
      });
    }

    setEditingDetalleIndex(idx);
    setCurrentDetalle({
      codigo: line.codigo,
      referencia: line.referencia || '',
      descripcion: line.descripcion,
      cantidad: line.cantidad,
      unidad: line.unidad || 'UND',
      costo_unitario: line.costo_unitario,
      descuento_pct: line.descuento_pct,
      itbis_pct: line.itbis_pct,
      importe: line.importe,
      producto_id: line.producto_id,
    });

    setTimeout(() => {
      const input = document.getElementById('cantidad-producto');
      input?.focus();
      input?.select?.();
    }, 100);
  };

  // true = NO se debe grabar (ya avisó). Se pregunta al servidor, que es
  // quien decide dónde se graba; si no contesta, tampoco se graba.
  const empresaEquivocada = async () => {
    // Sin la anotación de las listas (falló al abrir) no se sabe de qué
    // empresa es lo que hay en pantalla: no se graba.
    if (!empresaDeLasListasRef.current) {
      toast({ variant: "destructive", title: "No se pudo confirmar la empresa", description: "No se grabó nada. Cierra esta pestaña de Compras y ábrela de nuevo." });
      return true;
    }
    const duenas = [empresaDeLaCompraRef.current, empresaDeLasListasRef.current].filter(Boolean);
    const { data: activa, error: errActiva } = await supabase.rpc('get_user_tenant');
    if (errActiva || !activa) {
      toast({ variant: "destructive", title: "No se pudo confirmar la empresa", description: "No se grabó nada. Revisa la conexión e intenta de nuevo." });
      return true;
    }
    const otra = duenas.find((t) => t !== activa);
    if (!otra) return false;
    const { data: cfg } = await supabase
      .from('config_empresa').select('nombre').eq('tenant_id', otra)
      .order('updated_at', { ascending: false }).limit(1).maybeSingle();
    const nombre = cfg?.nombre || '';
    toast({
      variant: "destructive",
      title: nombre ? `Esta compra es de ${nombre}` : 'Esta compra es de otra empresa',
      description: `Cambiaste de empresa con la compra abierta y NO se grabó nada. Para grabarla, vuelve a ${nombre || 'la empresa de la compra'} con el selector de empresa (si el selector ya la muestra, presiona F5 y ábrela de nuevo). Si la compra iba en la empresa nueva, cierra esta pestaña de Compras y hazla otra vez.`,
      duration: 15000,
    });
    return true;
  };

  // Un solo grabado a la vez aunque se apriete F10 dos veces: el candado es un
  // ref (el estado isSaving tarda un render) y se suelta al terminar.
  const handleSave = async () => {
    if (isSaving || guardandoRef.current) return;
    guardandoRef.current = true;
    try {
      if (await empresaEquivocada()) return;
      await grabarCompra();
    } finally {
      guardandoRef.current = false;
    }
  };

  const grabarCompra = async () => {
    if (isSaving) return;

    if (!compra.suplidor_id || !compra.almacen_id || detalles.length === 0 || (!compra.referencia || compra.referencia.trim() === '')) {
      toast({ 
        variant: "destructive", 
        title: "Datos incompletos", 
        description: "Debe seleccionar un suplidor, añadir al menos un producto y especificar la Referencia (No. Factura)." 
      });
      return;
    }

    const revFecha = revisarFechaCompra(compra.fecha, getCurrentDateInTimeZone());
    if (revFecha.error) {
      toast({
        variant: "destructive",
        title: "Pon la fecha de la factura",
        description: `${fechaPorPoner && !compra.fecha ? `${fechaPorPoner}. ` : ''}${revFecha.error}`,
        duration: 9000,
      });
      document.getElementById('fecha')?.focus();
      return;
    }
    if (revFecha.confirmar && !isEditMode && !window.confirm(revFecha.confirmar)) {
      document.getElementById('fecha')?.focus();
      return;
    }

    // Nota de CRÉDITO del suplidor (B04/E34): aquí entraría como una compra
    // más y SUBIRÍA el inventario y la deuda en vez de bajarlos. Hasta que
    // exista la devolución a suplidor con su nota fiscal, no se graba aquí.
    const ncfCompra = String(compra.ncf || '').trim().toUpperCase();
    if (/^(B04|E34)/.test(ncfCompra)) {
      toast({
        variant: "destructive",
        title: "Las notas de crédito del suplidor no van en Compras",
        description: "Aquí subiría el inventario y lo que se le debe. Saque la mercancía con Salida de inventario «Devolución a suplidor» y agregue la nota en la herramienta del 606 de la DGII.",
        duration: 12000,
      });
      return;
    }
    // Nota de débito (B03/E33): el NCF que modifica tiene que estar bien escrito.
    if (/^(B03|E33)/.test(ncfCompra)) {
      const mod = String(compra.ncf_modificado || '').trim().toUpperCase().replace(/[\s-]/g, '');
      if (mod && !/^B\d{10}$|^E\d{12}$/.test(mod)) {
        toast({ variant: "destructive", title: "NCF que modifica mal escrito", description: "Es el NCF de la factura que esta nota corrige: B + 10 números u E + 12 números." });
        return;
      }
    }

    if (esUSD && !(Number(tasaDia) > 0)) {
      toast({
        variant: "destructive",
        title: "Falta la tasa del día",
        description: "Este suplidor factura en US$. Indica la tasa de cambio del día para poder grabar la compra."
      });
      return;
    }

    const totalPagado = pagos.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
    const diferencia = Math.abs(totalPagado - totals.total);

    // Solo exigimos pago completo si NO es crédito
    if (compra.forma_pago !== 'Credito' && diferencia > 0.01) {
      toast({
        variant: "destructive",
        title: "Diferencia en Montos",
        description: `El total pagado (${totalPagado.toFixed(2)}) debe ser igual al total de la compra (${totals.total.toFixed(2)}).`
      });
      return;
    }

    // Explicitly get user session to avoid RLS issues
    const { data: { user: authUser } } = await supabase.auth.getUser();
    setIsSaving(true);

    const aplicarRecepcionOrdenes = async (savedCompra) => {
      const pendientesCompra = detalles
        .filter((d) => d.producto_id || d.codigo)
        .map((d) => ({
          producto_id: d.producto_id,
          codigo: d.codigo,
          cantidad_restante: Number(d.cantidad || 0),
        }));

      const aplicarEnOrden = async (ordenId) => {
        const { data: ordenDetalles, error: ordenDetallesError } = await supabase
          .from('ordenes_compra_detalle')
          .select('*')
          .eq('orden_compra_id', ordenId)
          .neq('estado_linea', 'recibida')
          .order('id', { ascending: true });

        if (ordenDetallesError) throw ordenDetallesError;

        for (const od of ordenDetalles || []) {
          const pendienteOrden = Number(od.cantidad_pendiente ?? Math.max(0, Number(od.cantidad_pedida ?? od.cantidad ?? 0) - Number(od.cantidad_recibida ?? 0)));
          if (pendienteOrden <= 0) continue;

          const lineaCompra = pendientesCompra.find((d) => (
            d.cantidad_restante > 0
            && (
              (d.producto_id && od.producto_id && String(d.producto_id) === String(od.producto_id))
              || (d.codigo && od.codigo && String(d.codigo).toUpperCase() === String(od.codigo).toUpperCase())
            )
          ));

          if (!lineaCompra) continue;

          const recibidoAhora = Math.min(pendienteOrden, Number(lineaCompra.cantidad_restante || 0));
          const cantidadPedida = Number(od.cantidad_pedida ?? od.cantidad ?? 0);
          const totalRecibido = Number(od.cantidad_recibida || 0) + recibidoAhora;
          const pendienteNuevo = Math.max(0, cantidadPedida - totalRecibido);

          await supabase
            .from('ordenes_compra_detalle')
            .update({
              cantidad_pedida: cantidadPedida,
              cantidad_recibida: totalRecibido,
              cantidad_pendiente: pendienteNuevo,
              estado_linea: pendienteNuevo <= 0 ? 'recibida' : 'parcial',
            })
            .eq('id', od.id);

          lineaCompra.cantidad_restante -= recibidoAhora;
        }

        await supabase.rpc('recalcular_estado_recepcion_orden', { p_orden_id: ordenId });
      };

      if (savedCompra.id_orden_origen) {
        await aplicarEnOrden(savedCompra.id_orden_origen);
        return;
      }

      const { data: ordenesEnCamino, error: ordenesError } = await supabase
        .from('ordenes_compra')
        .select('id, numero')
        .eq('suplidor_id', savedCompra.suplidor_id)
        .in('estado', ['Enviada', 'Parcial'])
        .order('fecha_enviada', { ascending: true, nullsFirst: false })
        .limit(10);

      if (ordenesError) throw ordenesError;

      for (const ordenPendiente of ordenesEnCamino || []) {
        if (!pendientesCompra.some((d) => d.cantidad_restante > 0)) break;
        await aplicarEnOrden(ordenPendiente.id);
      }

      // Fase 1 (cierre del ciclo): si quedó mercancía sin conciliar, rebajar
      // también los BORRADORES Pendiente del suplidor. Antes solo se tocaban
      // las Enviadas, y como el paso "Enviar" se olvidaba, las órdenes
      // quedaban vivas para siempre pidiendo lo que ya llegó.
      if (pendientesCompra.some((d) => d.cantidad_restante > 0)) {
        const { data: borradores } = await supabase
          .from('ordenes_compra')
          .select('id, numero')
          .eq('suplidor_id', savedCompra.suplidor_id)
          .eq('estado', 'Pendiente')
          .order('fecha_orden', { ascending: true })
          .limit(10);
        for (const ordenBorrador of borradores || []) {
          if (!pendientesCompra.some((d) => d.cantidad_restante > 0)) break;
          await aplicarEnOrden(ordenBorrador.id);
        }
      }
    };

    // Validación de duplicidad (Mismo Suplidor con misma Referencia o NCF)
    let queryVal = supabase.from('compras').select('id, referencia, ncf').eq('suplidor_id', compra.suplidor_id);
    const orConds = [];
    if (compra.referencia && compra.referencia.trim() !== '') {
      orConds.push(`referencia.eq."${compra.referencia}"`);
    }
    if (compra.ncf && compra.ncf.trim() !== '') {
      orConds.push(`ncf.eq."${compra.ncf}"`);
    }
    
    if (orConds.length > 0) {
      queryVal = queryVal.or(orConds.join(','));
      if (isEditMode && compra.id) {
        queryVal = queryVal.neq('id', compra.id);
      }
      // Al editar un financiamiento, sus propias filas-pagaré comparten la
      // referencia: excluirlas para que no se detecten como duplicado.
      if (isEditMode && financiamientoGrupo?.ids?.length) {
        queryVal = queryVal.not('id', 'in', `(${financiamientoGrupo.ids.join(',')})`);
      }

      const { data: posiblesDuplicados, error: dupError } = await queryVal;
      
      if (!dupError && posiblesDuplicados && posiblesDuplicados.length > 0) {
        const refUpper = compra.referencia?.toUpperCase() || '';
        const ncfUpper = compra.ncf?.toUpperCase() || '';
        
        // En compras a pagarés la referencia guardada lleva la etiqueta
        // ("Factura 028468 - Pagaré 2/6 (Suplidor)"), así que además de la
        // igualdad exacta se busca el número de factura dentro de ella.
        const matchRef = refUpper !== '' && posiblesDuplicados.some(c => {
          const guardada = c.referencia?.toUpperCase() || '';
          return guardada === refUpper || guardada.includes(`FACTURA ${refUpper} -`);
        });
        const matchNCF = posiblesDuplicados.some(c => c.ncf?.toUpperCase() === ncfUpper && ncfUpper !== '');
        
        let msj = '';
        if (matchRef && matchNCF) msj = 'La Referencia (Factura) y el NCF ya existen';
        else if (matchRef) msj = `La Factura N° "${compra.referencia}" ya existe`;
        else if (matchNCF) msj = `El NCF "${compra.ncf}" ya existe`;
        
        if (msj) {
           toast({
             variant: "destructive",
             title: "Bloqueo: Factura Duplicada",
             description: `${msj} para este suplidor en una compra anterior.`
           });
           setIsSaving(false);
           return;
        }
      }
    }

    // Suplidor en US$: en pantalla todo se digitó en dólares; a la BD va
    // convertido a RD$ con la tasa del día (la deuda queda en US$)
    const usd = esUSD && Number(tasaDia) > 0;
    const tasa = Number(tasaDia) || 0;
    const rd = (v) => Number(((Number(v) || 0) * tasa).toFixed(2));
    // El total de cada línea sale de la regla única (lib/compraLinea), en la
    // moneda de pantalla, y después se pasa a RD$ igual que el total de la compra.
    const detallesGuardar = detalles.map(d => {
      const importe = importeLineaCompra(d, compra.itbis_incluido);
      return usd ? { ...d, costo_unitario: rd(d.costo_unitario), importe: rd(importe) } : { ...d, importe };
    });
    const totalsGuardar = usd
      ? { exento: rd(totals.exento), gravado: rd(totals.gravado), descuento: rd(totals.descuento), itbis: rd(totals.itbis), total: rd(totals.total) }
      : totals;

    const compraData = {
      ...compra,
      // Editando, el número es el que tenía (ver numeroOriginal arriba).
      ...(isEditMode && numeroOriginal.current ? { numero: numeroOriginal.current } : {}),
      fecha: formatDateForSupabase(compra.fecha),
      // Datos del 606: el NCF modificado solo en notas de crédito/débito, y el
      // tipo de retención solo si hay retención de ISR.
      ncf_modificado: /^(B03|B04|E33|E34)/i.test(String(compra.ncf || '').trim())
        ? (String(compra.ncf_modificado || '').trim().toUpperCase() || null) : null,
      isr_retenido_pct: Number(compra.isr_retenido_pct) > 0 ? Number(compra.isr_retenido_pct) : 0,
      tipo_retencion_isr: Number(compra.isr_retenido_pct) > 0 ? (compra.tipo_retencion_isr || null) : null,
      total_exento: totalsGuardar.exento,
      total_gravado: totalsGuardar.gravado,
      descuento_total: totalsGuardar.descuento,
      itbis_total: totalsGuardar.itbis,
      total_compra: totalsGuardar.total,
      monto_pagado: compra.forma_pago === 'Credito' ? 0 : totalsGuardar.total,
      monto_pendiente: compra.forma_pago === 'Credito' ? totalsGuardar.total : 0,
      estado: compra.forma_pago === 'Credito' ? 'PENDIENTE' : 'PAGADA',
      moneda: usd ? 'USD' : 'DOP',
      tasa_cambio: usd ? tasa : null,
      total_usd: usd ? totals.total : null,
      pendiente_usd: usd ? (compra.forma_pago === 'Credito' ? totals.total : 0) : null,
      pagos: pagos.filter(p => p.monto > 0).map(p => usd ? { ...p, monto: rd(p.monto), monto_usd: Number(p.monto) } : p),
      usuario_id: authUser?.id || user?.id,
      invoice_image_path: ocrData?.image_paths,
      ocr_text: ocrData?.ocr_text,
      extracted_json: ocrData?.extracted_json,
      id_orden_origen: null // Will be set below if valid
    };

    // Validate id_orden_origen existence
    if (compra.id_orden_origen && compra.id_orden_origen.length > 10) {
      const { data: ordenExists } = await supabase
        .from('ordenes_compra')
        .select('id')
        .eq('id', compra.id_orden_origen)
        .maybeSingle();

      if (ordenExists) {
        compraData.id_orden_origen = compra.id_orden_origen;
      }
    }

    // ===== Financiamiento por cuotas (pagarés) =====
    // Cuando el suplidor factura a pagarés, la deuda se divide en N filas
    // 'compras' CREDITO/PENDIENTE (una por cuota, con su vencimiento vía
    // dias_credito), igual que los pagarés de Motores del Sur. El inventario,
    // el detalle y la actualización de precios se registran UNA sola vez, en la
    // primera cuota. La suma de las N filas = total de la compra (no duplica).
    const financiar = compra.forma_pago === 'Credito'
      && financiamiento?.activo
      && Array.isArray(financiamiento?.cuotas)
      && financiamiento.cuotas.length >= 2;

    let pagareRowsExtra = [];
    if (financiar) {
      const cuotas = financiamiento.cuotas;
      const sumaCuotas = cuotas.reduce((s, c) => s + (Number(c.monto) || 0), 0);
      if (Math.abs(sumaCuotas - Number(totals.total || 0)) > 0.01) {
        toast({
          variant: 'destructive',
          title: 'Los pagarés no cuadran',
          description: `La suma de los pagarés (${sumaCuotas.toFixed(2)}) debe ser igual al total de la compra (${Number(totals.total).toFixed(2)}).`,
        });
        setIsSaving(false);
        return;
      }

      const baseNum = compra.numero || compra.referencia || 'COMPRA';
      // Etiqueta del pagaré EN `referencia`: es la columna que se ve en
      // Cuentas por Pagar. Mismo formato que los pagarés de Motores del Sur:
      // "Factura 27324 - Pagaré 6/6 (Motores del Sur)".
      const suplidorNombre = (proveedores.find(p => p.id === compra.suplidor_id)?.nombre || '').trim();
      const refPagare = (idx, total) => {
        // Al EDITAR, compra.referencia ya viene con la etiqueta puesta
        // ("Factura X - Pagaré 3/15 (Suplidor)"). Volver a envolverla dejaba
        // "Factura Factura X - Pagaré 3/15 (...) - Pagaré 3/15 (...)".
        // Se recorta primero a la factura pelada.
        const fact = String(compra.referencia || '')
          .replace(/\s*-\s*(?:pagar[ée]|cuota)\s+\d+\s*\/\s*\d+.*$/i, '')
          .replace(/^(?:\s*factura\s+)+/i, '')   // puede venir "Factura Factura ..."
          .trim();
        return [
          fact ? `Factura ${fact}` : 'Factura',
          `- Pagaré ${idx + 1}/${total}`,
          suplidorNombre ? `(${suplidorNombre})` : '',
        ].filter(Boolean).join(' ');
      };
      const fechaBase = String(compraData.fecha).slice(0, 10);
      const diasHasta = (fstr) => {
        const dias = Math.round(
          (new Date(`${String(fstr).slice(0, 10)}T00:00:00`) - new Date(`${fechaBase}T00:00:00`)) / 86400000
        );
        return Math.max(0, dias || 0);
      };
      const plazo = cuotas.length;
      const mkRow = (c, idx) => {
        const montoDisp = Number(c.monto) || 0;
        const montoRD = usd ? rd(montoDisp) : montoDisp;
        return {
          ...compraData,
          id: undefined, // cada pagaré es una fila nueva (evita PK duplicada al editar)
          numero: `${baseNum}-${String(idx + 1).padStart(2, '0')}`,
          referencia: refPagare(idx, plazo),
          ncf: idx === 0 ? (compra.ncf || null) : null,
          // Los datos fiscales van solo en la fila que lleva el NCF.
          ncf_modificado: idx === 0 ? compraData.ncf_modificado : null,
          isr_retenido_pct: idx === 0 ? compraData.isr_retenido_pct : 0,
          tipo_retencion_isr: idx === 0 ? compraData.tipo_retencion_isr : null,
          total_exento: montoRD,
          total_gravado: 0,
          descuento_total: 0,
          itbis_total: 0,
          total_compra: montoRD,
          monto_pagado: 0,
          monto_pendiente: montoRD,
          estado: 'PENDIENTE',
          forma_pago: 'Credito',
          dias_credito: diasHasta(c.fecha),
          moneda: usd ? 'USD' : 'DOP',
          tasa_cambio: usd ? tasa : null,
          total_usd: usd ? montoDisp : null,
          pendiente_usd: usd ? montoDisp : null,
          pagos: [],
          invoice_image_path: idx === 0 ? compraData.invoice_image_path : null,
          ocr_text: idx === 0 ? compraData.ocr_text : null,
          extracted_json: idx === 0 ? compraData.extracted_json : null,
          notas: `${compra.notas ? compra.notas + ' | ' : ''}Pagaré ${idx + 1}/${plazo} - factura ${compra.referencia || ''}`.trim(),
        };
      };
      // La primera cuota lleva el inventario/detalle: reemplaza compraData.
      Object.assign(compraData, mkRow(cuotas[0], 0));
      pagareRowsExtra = cuotas.slice(1).map((c, i) => mkRow(c, i + 1));
    }

    // La columna `notas` de compras es opcional (ver sql/compras_notas.sql).
    // Si la base todavía no la tiene, se quita del payload en vez de fallar
    // ("Could not find the 'notas' column of 'compras'"): el guardado nunca se
    // bloquea por el comentario. Al correr el SQL, las notas ya se guardan.
    if ('notas' in compraData || pagareRowsExtra.some(r => 'notas' in r)) {
      const { error: probeErr } = await supabase.from('compras').select('notas').limit(1);
      if (probeErr && /notas/i.test(probeErr.message)) {
        delete compraData.notas;
        pagareRowsExtra.forEach(r => { delete r.notas; });
      }
    }

    // TODAS las filas de la compra en UNA sola llamada (la 1ra lleva el
    // inventario/detalle; en pagarés las demás son solo deuda). Antes se
    // insertaba la 1ra y luego el resto por separado: si el 2do insert
    // fallaba quedaba una compra A MEDIAS (factura huérfana, sin detalle y
    // bloqueada por "factura duplicada" al reintentar). Así es todo o nada.
    // OJO: supabase-js arma la lista de columnas del insert con Object.keys()
    // de cada fila. Una clave con valor `undefined` (ej. `id: undefined` de
    // mkRow) viaja como COLUMNA pero sin valor en el body → Postgres mete NULL
    // y falla ("null value in column id violates not-null"). Se quitan las
    // claves undefined para que la columna use su valor por defecto.
    const sinUndefined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

    // Editar un financiamiento (o convertir una compra a pagarés) exige
    // recrear las filas: se borra el conjunto viejo y se inserta el nuevo.
    const editandoGrupo = isEditMode && financiamientoGrupo?.ids?.length > 0;
    const usaDeleteInsert = editandoGrupo || (isEditMode && financiar);

    // El id viejo se quita ANTES de armar las filas (son copias): al reemplazar
    // el grupo, cada fila se reinserta nueva.
    if (usaDeleteInsert) delete compraData.id;

    const filasCompra = ((financiar && pagareRowsExtra.length > 0)
      ? [compraData, ...pagareRowsExtra]
      : [compraData]).map(sinUndefined);

    if (usaDeleteInsert && compraConPagos) {
      toast({ variant: "destructive", title: "No se puede editar", description: "Esta compra financiada ya tiene pagos registrados." });
      setIsSaving(false);
      return;
    }

    let savedCompra;
    if (usaDeleteInsert) {
      const oldIds = editandoGrupo ? financiamientoGrupo.ids : (compra.id ? [compra.id] : []);
      const oldNums = editandoGrupo ? financiamientoGrupo.numeros : (compra.numero ? [compra.numero] : []);
      // ANTES de borrar nada: todas las filas viejas tienen que verse en la
      // empresa activa (si otra pestaña ya la reemplazó, o la empresa cambió,
      // borrar líneas y movimientos dejaría la compra sin inventario).
      if (oldIds.length > 0) {
        const { data: siguen, error: verErr } = await supabase.from('compras').select('id').in('id', oldIds);
        if (verErr || (siguen || []).length < oldIds.length) {
          toast({ variant: "destructive", title: "No se grabó la compra", description: verErr?.message || "La compra ya no está como se abrió (otra pestaña la cambió o se cambió de empresa). Cierra esta pestaña de Compras y ábrela de nuevo desde el Reporte de Compras." , duration: 15000 });
          setIsSaving(false);
          return;
        }
      }
      for (const oid of oldIds) {
        await supabase.from('compras_detalle').delete().eq('compra_id', oid);
      }
      for (const onum of oldNums) {
        await supabase.from('inventario_movimientos').delete().eq('referencia_doc', `COMPRA-${onum}`);
      }
      if (oldIds.length > 0) {
        const { data: borradas, error: delErr } = await supabase.from('compras').delete().in('id', oldIds).select('id');
        // Sin error pero sin borrar (la compra no es de la empresa activa):
        // insertar crearía un duplicado en la otra empresa.
        if (delErr || (borradas || []).length < oldIds.length) {
          toast({ variant: "destructive", title: "Error al reemplazar la compra", description: delErr?.message || "La compra no está en la empresa activa: no se grabó nada. Vuelve a la empresa de la compra y ábrela de nuevo." });
          setIsSaving(false);
          return;
        }
      }

      const { data, error: compraError } = await supabase.from('compras').insert(filasCompra).select();
      if (compraError) {
        toast({ variant: "destructive", title: "Error al guardar la compra", description: compraError.message });
        setIsSaving(false);
        return;
      }
      savedCompra = (data || []).find(r => r.numero === compraData.numero) || (data || [])[0];
    } else if (isEditMode) {
      const { data, error: compraError } = await supabase.from('compras').update(compraData).eq('id', compra.id).select().single();
      if (compraError) {
        // PGRST116 = la actualización no tocó ninguna fila: la compra no está
        // en la empresa activa (o ya no existe). Nada se cambió.
        const sinFila = compraError.code === 'PGRST116';
        toast({
          variant: "destructive",
          title: sinFila ? "Esta compra no está en la empresa activa" : "Error al actualizar la compra",
          description: sinFila
            ? "No se grabó nada. Revisa arriba a la izquierda en qué empresa estás: vuelve a la empresa de la compra y ábrela de nuevo desde el Reporte de Compras."
            : compraError.message,
          duration: sinFila ? 15000 : undefined,
        });
        setIsSaving(false);
        return;
      }
      savedCompra = data;

      // Limpiar detalles y movimientos previos para repoblarlos frescos con los cambios
      await supabase.from('compras_detalle').delete().eq('compra_id', savedCompra.id);
      await supabase.from('inventario_movimientos').delete().eq('referencia_doc', `COMPRA-${savedCompra.numero || savedCompra.id}`);
      // Y por si el número hubiera cambiado: lo que entró con el de antes.
      if (numeroOriginal.current && numeroOriginal.current !== savedCompra.numero) {
        await supabase.from('inventario_movimientos').delete().eq('referencia_doc', `COMPRA-${numeroOriginal.current}`);
      }
    } else {
      // Compra + filas-pagaré (cuotas 2..N, pura deuda) en un solo insert.
      const { data, error: compraError } = await supabase.from('compras').insert(filasCompra).select();
      if (compraError) {
        toast({ variant: "destructive", title: "Error al guardar la compra", description: compraError.message });
        setIsSaving(false);
        return;
      }
      savedCompra = (data || []).find(r => r.numero === compraData.numero) || (data || [])[0];
    }

    // La tasa usada queda registrada como la tasa del día de la empresa
    if (usd) supabase.rpc('set_tasa_dia', { p_tasa: tasa }).then(() => {}, () => {});

    const detallesData = detallesGuardar.map(d => ({
      compra_id: savedCompra.id,
      producto_id: d.producto_id,
      codigo: d.codigo,
      descripcion: d.descripcion,
      cantidad: d.cantidad,
      unidad: d.unidad,
      costo_unitario: d.costo_unitario,
      descuento_pct: d.descuento_pct,
      itbis_pct: d.itbis_pct,
      importe: d.importe,
    }));

    const { error: detallesError } = await supabase.from('compras_detalle').insert(detallesData);
    
    if (detallesError) {
      toast({ variant: "destructive", title: "Error al guardar detalles de la compra", description: detallesError.message });
    } else {
      // Lo que se corrigio a mano queda aprendido para la proxima factura de
      // este suplidor. Solo se guarda cuando la cantidad se multiplica y el
      // costo se divide por el MISMO numero: esa coincidencia es la firma de
      // abrir un paquete, y deja el importe de la linea intacto. Cualquier
      // otra correccion no se aprende — seria ensenarle a repetir un error.
      try {
        await Promise.all([
          supabase.rpc('aprender_paquetes_de_compra', { p_compra_id: savedCompra.id }),
          supabase.rpc('aprender_codigos_de_compra', { p_compra_id: savedCompra.id }),
        ]);
      } catch (err) {
        // Que no aprenda no puede tumbar una compra ya guardada.
        console.error('[Compras] no se pudo aprender el paquete:', err);
      }

      // ============================================
      // RECEPCION CONTRA ORDENES ENVIADAS/PARCIALES
      // ============================================
      try {
        await aplicarRecepcionOrdenes(savedCompra);
      } catch (err) {
        console.error("Error aplicando recepcion de ordenes:", err);
        toast({
          variant: 'destructive',
          title: 'Advertencia',
          description: 'La compra se guardo, pero no se pudo actualizar la recepcion de la orden.',
        });
      }

      // El suplidor vino y trajo lo que trajo. Las ordenes suyas que ya
      // pasaron su ventana (entrega + un ciclo de compras) se dan por
      // cerradas: lo que no vino, no vino.
      //
      // Sin esto la orden solo cerraba si llegaba TODO, y como nunca llega
      // todo, ninguna cerraba: 53 de 58 ordenes vivas para siempre, con sus
      // lineas contando como mercancia en camino y tapando el proximo pedido.
      try {
        const { data: cierre } = await supabase.rpc('cerrar_ordenes_vencidas_del_suplidor', {
          p_suplidor_id: savedCompra.suplidor_id,
        });
        if (cierre?.ok && cierre.ordenes > 0) {
          const reclamadas = Number(cierre.reclamadas || 0);
          toast({
            title: `${cierre.ordenes} orden(es) cerrada(s)`,
            description: reclamadas > 0
              ? `${cierre.numeros?.join(', ')} — ${Number(cierre.unidades || 0)} unidad(es) que nunca llegaron. Las ${reclamadas} que faltaron ya estan en el borrador de este suplidor, marcadas "Pend. ult. compra".`
              : `${cierre.numeros?.join(', ')} — ${cierre.lineas} linea(s) cerradas.`,
            duration: 10000,
          });
        }
      } catch (err) {
        // Que falle no puede tumbar una compra ya guardada, pero tampoco
        // puede pasar callado: si nadie lo ve, las ordenes se acumulan otra vez.
        console.error('Error cerrando ordenes vencidas:', err);
        toast({
          variant: 'destructive',
          title: 'No se cerraron las ordenes viejas',
          description: 'La compra se guardo bien. Revisa las ordenes pendientes del suplidor.',
        });
      }

      const movimientos = detallesGuardar.map(d => ({
        producto_id: d.producto_id,
        tipo: 'ENTRADA',
        cantidad: d.cantidad,
        costo_unitario: d.costo_unitario,
        referencia_doc: `COMPRA-${savedCompra.numero || savedCompra.id}`,
        usuario_id: authUser?.id || user?.id,
        fecha: formatDateForSupabase(compra.fecha)
      }));
      await supabase.from('inventario_movimientos').insert(movimientos);

      // Sync product costs and prices if requested
      if (compra.actualizar_precios) {
        for (const d of detallesGuardar) {
          if (!d.producto_id) continue;

          // Fetch ALL presentations for this product to ensure proper synchronization
          const { data: allPres } = await supabase
            .from('presentaciones')
            .select('*')
            .eq('producto_id', d.producto_id);

          if (allPres && allPres.length > 0) {
            // Costo real unitario considerando descuento e ITBIS (TRUNCANDO ITBIS)
            const costoSinITBIS = d.costo_unitario * (1 - (d.descuento_pct / 100));
            const itbisMonto = d.itbis_pct > 0 && !compra.itbis_incluido
              ? Math.trunc((costoSinITBIS * d.itbis_pct) * 100) / 100
              : 0;

            const costoRealUnitario = Number((costoSinITBIS + itbisMonto).toFixed(2));

            const newBaseCosto = costoRealUnitario;
            let mainProductPrecio = 0;

            for (const pres of allPres) {
              const qty = parseFloat(pres.cantidad) || 1;
              const markup = parseFloat(pres.margen_pct) || 0;
              // Cost for this presentation = unit cost * units in presentation
              const newPresCosto = Number((newBaseCosto * qty).toFixed(2));
              // Price for this presentation = cost * (1 + markup%)
              const newPresPrecio = Number((newPresCosto * (1 + markup / 100)).toFixed(2));

              // Recalculate auto prices
              const updateObj = {
                costo: newPresCosto,
                precio1: newPresPrecio
              };

              if (pres.auto_precio2) {
                const precio2 = Number((newPresPrecio * (1 - precio2DescuentoPct / 100)).toFixed(2));
                if (precioCubreCostoReal(precio2, newPresCosto)) {
                  updateObj.precio2 = precio2;
                } else {
                  updateObj.precio2 = 0;
                  updateObj.auto_precio2 = false;
                }
              }
              if (pres.auto_precio3) {
                const precio3 = Number((newPresPrecio * (1 - precio3DescuentoPct / 100)).toFixed(2));
                if (precioCubreCostoReal(precio3, newPresCosto)) {
                  updateObj.precio3 = precio3;
                } else {
                  updateObj.precio3 = 0;
                  updateObj.auto_precio3 = false;
                }
              }

              // Update this specific presentation
              await supabase
                .from('presentaciones')
                .update(updateObj)
                .eq('id', pres.id);

              // If this is the main presentation for the technical sheet, use its price for the main product entry
              if (pres.afecta_ft) {
                mainProductPrecio = newPresPrecio;
              }
            }

            // Update main product table with base cost and main price
            await supabase
              .from('productos')
              .update({
                costo: newBaseCosto,
                precio: mainProductPrecio || (parseFloat(allPres[0]?.precio1) || 0),
                updated_at: new Date().toISOString()
              })
              .eq('id', d.producto_id);
          } else {
            // Fallback: Si no hay presentaciones, crear una y actualizar el producto
            // USAR COSTO REAL (CON DESCUENTO E ITBIS)
            const costoSinITBIS = d.costo_unitario * (1 - (d.descuento_pct / 100));
            const itbisMonto = d.itbis_pct > 0 && !compra.itbis_incluido
              ? Math.trunc((costoSinITBIS * d.itbis_pct) * 100) / 100
              : 0;
            const costoRealUnitario = Number((costoSinITBIS + itbisMonto).toFixed(2));

            // Crear presentación base automáticamente para que el formulario muestre datos correctos
            await supabase
              .from('presentaciones')
              .insert({
                producto_id: d.producto_id,
                tipo: 'UND - Unidad',
                cantidad: 1,
                costo: costoRealUnitario,
                margen_pct: 0,
                precio1: costoRealUnitario,
                precio2: 0,
                precio3: 0,
                auto_precio2: true,
                auto_precio3: true,
                descuento_pct: 0,
                precio_final: costoRealUnitario,
                afecta_ft: true,
                afecta_inv: true,
              });

            await supabase
              .from('productos')
              .update({
                costo: costoRealUnitario,
                precio: costoRealUnitario,
                updated_at: new Date().toISOString()
              })
              .eq('id', d.producto_id);
          }
        }
      }

      toast({ title: 'Éxito', description: 'Compra guardada, existencia y precios actualizados correctamente.' });

      // ============================================
      // COMPROBAR Y RECIBIR SOLICITUDES AGOTADAS
      // ============================================
      try {
        const { data: todasSolicitudesPendientes, error: errorSols } = await supabase
          .from('solicitudes_clientes')
          .select('id, producto_id, estado, productos(descripcion, codigo), clientes(nombre), notas, producto_texto')
          .in('estado', ['abierta', 'solicitado']);

        if (!errorSols && todasSolicitudesPendientes && todasSolicitudesPendientes.length > 0) {
          const idsToUpdate = [];
          const notificaciones = [];

          for (const s of todasSolicitudesPendientes) {
            let matched = false;

            for (const d of detalles) {
              // 1. Coincidencia exacta por ID de producto
              if (s.producto_id && d.producto_id && s.producto_id === d.producto_id) {
                matched = true;
                break;
              }

              // 2. Coincidencia por texto libre o notas (Primera Compra)
              const isPrimeraCompra = s.productos?.codigo === '01';
              if (!s.producto_id || isPrimeraCompra) {
                const descCompra = (d.descripcion || '').toLowerCase().trim();
                const codCompra = (d.codigo || '').toLowerCase().trim();
                
                const textoSol = (s.producto_texto || '').toLowerCase().trim();
                const notasSol = (s.notas || '').toLowerCase().trim();

                const safeMatch = (str1, str2) => {
                  if (!str1 || !str2) return false;
                  if (str1.length < 4 || str2.length < 4) return false;
                  return str1.includes(str2) || str2.includes(str1);
                };

                if (
                  safeMatch(descCompra, textoSol) ||
                  safeMatch(descCompra, notasSol) ||
                  safeMatch(codCompra, textoSol) ||
                  safeMatch(codCompra, notasSol)
                ) {
                  matched = true;
                  break;
                }
              }
            }

            if (matched) {
              idsToUpdate.push(s.id);
              const productName = s.productos?.descripcion || s.producto_texto || 'Producto desconocido';
              const clientName = s.clientes?.nombre || 'Cliente sin registrar';
              notificaciones.push({ productName, clientName });
            }
          }

          if (idsToUpdate.length > 0) {
            // Detector de llegada persistente: sella available_at +
            // notification_created_at y crea la notificación en la campana
            // (recordatorio que no se esfuma). El trigger del kardex ya cubre
            // los productos con código; esta RPC cubre el caso "texto libre"
            // (piezas de WhatsApp aún sin código en el catálogo). Si la RPC
            // no está desplegada, degrada al marcado simple para no romper
            // el guardado de la compra.
            const { error: rpcLlegadaErr } = await supabase.rpc('registrar_llegada_solicitudes', { p_ids: idsToUpdate });
            if (rpcLlegadaErr) {
              await supabase
                .from('solicitudes_clientes')
                .update({ estado: 'notificada', available_at: new Date().toISOString() })
                .in('id', idsToUpdate);
            }

            const listItems = notificaciones.map(n => `${n.productName} (Para: ${n.clientName})`).slice(0, 3).join(", ");
            const countExt = idsToUpdate.length > 3 ? ` y ${idsToUpdate.length - 3} más...` : '';

            toast({
              title: '⭐ ¡Artículos Agotados Recibidos!',
              description: `Se notificaron ${idsToUpdate.length} solicitudes en espera: ${listItems}${countExt}`,
              duration: 7000,
            });
          }
        }
      } catch (e) {
        console.error("Error al actualizar solicitudes agotadas:", e);
      }
      // ============================================

      // Generate PDF
      const selectedSuplidor = proveedores.find(p => p.id === savedCompra.suplidor_id);

      // Al financiar, savedCompra es solo la 1ra cuota; el comprobante debe
      // reflejar el total completo de la factura y su detalle.
      const compraParaImprimir = financiar
        ? {
            ...savedCompra,
            numero: (compra.numero || compra.referencia || savedCompra.numero),
            total_exento: totalsGuardar.exento,
            total_gravado: totalsGuardar.gravado,
            descuento_total: totalsGuardar.descuento,
            itbis_total: totalsGuardar.itbis,
            total_compra: totalsGuardar.total,
            monto_pagado: 0,
            monto_pendiente: totalsGuardar.total,
          }
        : savedCompra;

      if (formatoImpresion === 'pdf') {
        generateCompraPDF(compraParaImprimir, selectedSuplidor, detalles, authUser || user, empresa);
      } else {
        printCompraPOS(compraParaImprimir, selectedSuplidor, detalles,
          formatoImpresion === 'pos_80mm' ? '80mm' : '4inch');
      }

      resetForm();
      // Aviso entre pantallas: el Reporte de Compras (abierto en otra pestaña)
      // vuelve a leer y muestra la compra recién grabada o editada.
      window.dispatchEvent(new CustomEvent('compra:guardada', { detail: { id: savedCompra?.id || null } }));

      if (isEditMode) {
        setIsEditMode(false);
        closePanel('compras');
        openPanel('reporte-compras');
      }
    }

    setIsSaving(false);
  };

  const handleKeyDown = useCallback((e) => {
    // Escondida, esta pestaña oía las teclas de las demás: un F10 apretado en
    // Ventas o en Pedidos grababa TAMBIÉN la compra, y F3 abría su buscador
    // encima de otra pantalla.
    if (activePanel !== 'compras') return;
    // Si un diálogo ya usó este Escape (Radix lo marca), era para él.
    if (e.key === 'Escape' && e.defaultPrevented) return;
    // Con la ficha de producto abierta, su F10 es para ella: no grabar la compra.
    if ((e.key === 'F10' || e.key === 'F3') && isProductModalOpen) return;
    if (e.key === 'F10') {
      e.preventDefault();
      handleSave();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      navigate(-1);
    }
    if (e.key === 'F3') {
      e.preventDefault();
      setIsSearchModalOpen(true);
    }
  }, [navigate, handleSave, activePanel, isProductModalOpen]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  return (
    <div ref={raizCompraRef} className="bg-gray-100 min-h-screen pb-3">
      <Helmet>
        <title>Compra de Mercancía - MotoFlow</title>
      </Helmet>

      <ProductSearchModal isOpen={isSearchModalOpen} onClose={() => setIsSearchModalOpen(false)} onSelectProduct={handleProductSelect} />
      <SuplidorSearchModal isOpen={isSuplidorModalOpen} onClose={() => setIsSuplidorModalOpen(false)} onSelectSuplidor={handleSuplidorSelect} />
      <InvoiceUploadModal
        isOpen={isInvoiceModalOpen}
        onClose={() => setIsInvoiceModalOpen(false)}
        onDataExtracted={handleDataExtracted}
      />
      <PrecisionOcrModal open={precisionAbierta} onClose={() => setPrecisionAbierta(false)} />
      <ProductFormModal
        isOpen={isProductModalOpen}
        onClose={() => setIsProductModalOpen(false)}
        onSave={handleSaveProductFromOCR}
        product={tempProductData}
      />
      <SuplidorFormModal
        isOpen={isEditSuplidorModalOpen}
        onClose={handleEditSuplidorClose}
        suplidor={selectedSuplidorToEdit}
      />

      {/* Blue Header Bar */}
      <div data-compra-titulo className="bg-morla-blue shadow-md mb-2 border-b-2 border-morla-blue/20">
        <div className="max-w-[1900px] mx-auto px-3 h-10 flex items-center justify-between">
          <div className="w-32"></div>
          <h1 className="text-white font-black tracking-[0.25em] italic uppercase text-lg drop-shadow-sm">
            {isEditMode ? 'EDITAR COMPRA DE MERCANCIA' : 'COMPRA DE MERCANCIA'}
          </h1>
          <Button
            size="sm"
            className="bg-white/10 hover:bg-white/20 text-white border border-white/20 h-7 text-[10px] font-bold uppercase transition-all"
            onClick={() => {
              if (!compra.suplidor_id) {
                toast({
                  variant: 'destructive',
                  title: 'Suplidor requerido',
                  description: 'Debe seleccionar un suplidor antes de subir una factura.'
                });
                return;
              }
              setIsInvoiceModalOpen(true);
            }}
          >
            <ImagePlus className="mr-1.5 h-3.5 w-3.5" /> Subir Factura
          </Button>
          {/* "Siento que no aprende" era una sensacion sin numero detras.
              Aqui esta el numero, y la tendencia mes a mes. */}
          <Button
            size="sm"
            variant="ghost"
            className="text-white/70 hover:text-white hover:bg-white/10 h-7 text-[10px] font-bold uppercase"
            title="Cuanto acierta el OCR y si esta mejorando"
            onClick={() => setPrecisionAbierta(true)}
          >
            <TrendingUp className="mr-1.5 h-3.5 w-3.5" /> Precisión
          </Button>
        </div>
      </div>

      {/* (21/11/2026) Más ancho y menos relleno: el espacio va a los artículos. */}
      <div data-compra-contenido className="max-w-[1900px] mx-auto px-3">
        {/* Main Content Area */}
        <div className="bg-white shadow-xl border rounded-lg overflow-hidden flex flex-col">
          <div className="flex-1 p-3 space-y-2">
            <CompraHeader
              compra={compra}
              setCompra={setCompra}
              avisoFecha={fechaPorPoner}
              onFechaEscrita={(escrita) => { fechaEscritaRef.current = escrita; if (escrita) setFechaPorPoner(null); }}
              proveedores={proveedores}
              almacenes={almacenes}
              onOpenSuplidorSearch={() => setIsSuplidorModalOpen(true)}
              onEditSuplidor={handleEditSuplidor}
            />

            {esUSD && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2">
                <span className="text-sm font-black text-emerald-800">💵 SUPLIDOR EN US$</span>
                <span className="text-xs text-emerald-700">Digita los montos en dólares (como la factura)</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-emerald-800 uppercase">Tasa del día</span>
                  <Input
                    type="number"
                    step="0.01"
                    value={tasaDia || ''}
                    onChange={(e) => setTasaDia(parseFloat(e.target.value) || 0)}
                    placeholder="RD$ x US$"
                    className="h-8 w-28 text-right font-bold bg-white border-emerald-400"
                  />
                </div>
                <span className="ml-auto text-sm font-bold text-emerald-900">
                  Total US$ {totals.total.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  {tasaDia > 0 && (
                    <span className="text-emerald-700"> ≈ RD$ {(totals.total * tasaDia).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  )}
                </span>
              </div>
            )}

            <CompraDetalles
              currentDetalle={currentDetalle}
              setCurrentDetalle={setCurrentDetalle}
              detalles={detalles}
              addDetalle={addDetalle}
              removeDetalle={removeDetalle}
              onEditLine={handleEditLine}
              setIsSearchModalOpen={setIsSearchModalOpen}
              onCreateProduct={handleCreateProductFromLine}
              itbisIncluido={compra.itbis_incluido}
              onSearchByCode={handleSearchByCode}
              onDescuentoATodas={aplicarDescuentoATodas}
            />

            <CompraFooter
              compra={compra}
              setCompra={setCompra}
              pagos={pagos}
              setPagos={setPagos}
              totals={totals}
              printFormat={formatoImpresion}
              setPrintFormat={cambiarPrintFormat}
              financiamiento={financiamiento}
              setFinanciamiento={setFinanciamiento}
              esUSD={esUSD}
              acciones={(
                // (21/11/2026) Los botones van junto al total (antes, una franja aparte).
                <>
                  <Button
                    variant="outline"
                    className="flex-1 px-2 bg-white border-gray-300 shadow-sm hover:bg-gray-100 flex items-center justify-center gap-2 group h-10 border-b-[3px]"
                    onClick={() => navigate(-1)}
                    disabled={isSaving}
                  >
                    <div className="bg-gray-200 text-gray-600 px-1.5 py-0.5 rounded text-[10px] font-black">ESC</div>
                    <span className="font-black uppercase text-xs text-gray-700 tracking-wider">Retornar</span>
                  </Button>
                  <Button
                    className="flex-[1.6] px-2 bg-white border-2 border-morla-blue text-morla-blue hover:bg-morla-blue hover:text-white shadow-lg flex items-center justify-center gap-2 group h-10 border-b-[4px]"
                    onClick={handleSave}
                    disabled={isSaving}
                    data-guia="compra-grabar"
                  >
                    <div className="bg-morla-blue text-white px-1.5 py-0.5 rounded text-[10px] font-black group-hover:bg-white group-hover:text-morla-blue transition-colors">F10</div>
                    {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    <span className="font-black uppercase text-xs tracking-wider">Grabar</span>
                  </Button>
                </>
              )}
            />
          </div>

        </div>
      </div>
    </div>
  );
};


export default ComprasPage;
