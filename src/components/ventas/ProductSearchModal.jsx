import React, { useState, useEffect, useCallback, useRef, useContext } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Loader2, Search, X, Package, PackageX, ArrowRightLeft, Eye, Link2 } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import useDebounce from '@/hooks/useDebounce';
import { orNull } from '@/lib/rpc-helpers';
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem } from '@/components/ui/context-menu';
import { sendProductToOrdenCompra } from '@/services/sendToOrdenCompra';
import { sendNotaToSuplidorVirtual } from '@/services/sendToSuplidorVirtual';
import { loadGruposMap } from '@/lib/equivalentesInfo';
import EquivalentesHoverCard from '@/components/products/EquivalentesHoverCard';
import RelacionarEquivalentesDialog from '@/components/products/RelacionarEquivalentesDialog';
import { PanelContext } from '@/contexts/panelCore';

const PAGE_LIMIT = 20;

// ✅ firma corregida (no ejecutar hooks en default params)
// useConfigDefault: si true, respeta empresa.incluir_existencias_cero_default
//   (configurable por tenant en Configuración del Sistema).
//   Solo Ventas lo activa — Compras/Mercancías/etc siempre arrancan en true.
const ProductSearchModal = ({
  isOpen,
  onClose,
  onSelectProduct = () => { },
  sessionKey = null,
  useConfigDefault = false,
  onlyWithStock = false, // si true: solo productos con existencia > 0 y oculta el checkbox
  permiteTraspaso = false, // solo Ventas: traer piezas de la otra empresa del grupo (mueve inventario)
  movil = false, // (11/11/2026) teléfono: pantalla completa y un toque escoge
  // (14/12/2026) clic derecho de administrador. conVerProducto solo lo pide
  // un buscador abierto DIRECTO por una página (Ventas): desde uno anidado
  // en otra ventana, ir a Mercancías dejaría esa ventana abierta encima.
  conVerProducto = false,
  // Solo las páginas que lo piden (Ventas, Orden de Compra). Dentro de otra
  // ventana (ficha, facturación) su Esc/F10 actuaría por debajo del diálogo.
  menuAdmin = false,
}) => {
  const { toast } = useToast();
  const { tenantId, user, empresa, profile, isSuperAdmin } = useAuth();
  // "Ver producto" y "Relacionar equivalentes" en el clic derecho (los mismos
  // de Orden de Compra), aquí SOLO para administradores: el vendedor no edita
  // fichas ni grupos desde la venta.
  const esAdmin = menuAdmin && (isSuperAdmin || ['admin', 'owner'].includes(profile?.role));
  const [eqProducto, setEqProducto] = useState(null);
  // Dealers y financieras manejan códigos largos (chasis/VIN) que deben verse
  // completos; repuestos usa códigos cortos en columna angosta.
  const codigosLargos = empresa?.tipo_negocio === 'dealer' || empresa?.tipo_negocio === 'financiera';
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [currentPage, setCurrentPage] = useState(0);

  const [searchTerm, setSearchTerm] = useState('');
  const [marcaFilter, setMarcaFilter] = useState('');
  const [modeloFilter, setModeloFilter] = useState('');
  // Si el caller habilita useConfigDefault, leemos el flag del tenant.
  // Cuando NO lo habilita (la mayoría: Compras, Mercancías, Cotizaciones,
  // Solicitudes, etc.) siempre arranca en true.
  const includeZeroStockDefault = onlyWithStock
    ? false
    : useConfigDefault
      ? (empresa?.incluir_existencias_cero_default ?? true)
      : true;
  const [includeZeroStock, setIncludeZeroStock] = useState(includeZeroStockDefault);
  const [sendingToOrder, setSendingToOrder] = useState(null); // product id being sent
  const [moviendo, setMoviendo] = useState(null);
  // Genérico (config-driven, ya no atado a Morla):
  //  · esVieja    = esta empresa es de SOLO CONSULTA (Morla Vieja, Caminero Viejo…)
  //  · tieneVieja = esta empresa tiene una empresa vieja asociada → puede "traer de ella"
  const esVieja = !!empresa?.solo_consulta;
  // "Ver producto" abre la ficha en la pestaña Mercancías (no encima de la
  // venta: la ficha graba con F10, y Ventas también). Sin paneles (móvil) no
  // se ofrece.
  const paneles = useContext(PanelContext);
  // Con "relacionar" abierto encima, este buscador NO escucha el teclado: un
  // Enter ahí escogería (y metería en la venta) la fila marcada.
  const ventanaEncima = !!eqProducto;
  // Y con "relacionar" abierto, F10/F3 no llegan a la página de abajo (F10
  // en Ventas grabaría la factura). Se atrapan antes que nadie (captura).
  useEffect(() => {
    if (!eqProducto) return undefined;
    const atrapar = (e) => {
      if (e.key === 'F10' || e.key === 'F3') { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    window.addEventListener('keydown', atrapar, true); // revisado: solo vive mientras el diálogo de relacionar está abierto delante
    return () => window.removeEventListener('keydown', atrapar, true);
  }, [eqProducto]);
  const tieneVieja = !!empresa?.empresa_vieja_tenant_id;
  const [buscarEnVieja, setBuscarEnVieja] = useState(false);
  // (10/11/2026) Vender del catálogo de otra empresa del grupo (Caminero
  // Motors ← Repuestos Caminero): se traspasa SOLO la cantidad a vender y se
  // factura aquí, con el comprobante de esta empresa. sql/vender_catalogo_hermano.sql
  const tieneHermana = permiteTraspaso && !!empresa?.vende_catalogo_de;
  const [buscarEnHermana, setBuscarEnHermana] = useState(false);
  const [nombreHermana, setNombreHermana] = useState('');
  const [trayendo, setTrayendo] = useState(null); // product id en traslado

  const handleMoverAMorlaNuevo = async (product) => {
    if (moviendo) return;
    setMoviendo(product.id);
    try {
      const { data, error } = await supabase.rpc('mover_producto_de_vieja', { p_producto_id: product.id });
      if (error) throw error;
      toast({
        title: '✅ Movido al sistema nuevo',
        description: `${data?.renombrado ? `Guardado como "${data.codigo}" (la "m" indica que viene de la vieja).` : `Producto ${data?.codigo} agregado al sistema nuevo.`} Existencia trasladada: ${Number(data?.existencia || 0).toFixed(2)}. Eliminado de la vieja.`,
        duration: 5000,
      });
      setProducts((prev) => prev.filter((x) => x.id !== product.id));
    } catch (err) {
      toast({ variant: 'destructive', title: 'No se pudo mover', description: err.message, duration: 6000 });
    } finally {
      setMoviendo(null);
    }
  };
  const [sendingNote, setSendingNote] = useState(false);
  const [quickNote, setQuickNote] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(-1);

  // Clic en un equivalente de la tarjeta 🔗: se usa ESE producto. Se trae la
  // fila completa por el mismo RPC del buscador para que tenga la misma forma
  // que cualquier selección normal (itbis, referencia, presentaciones, etc.).
  const handleUsarEquivalente = async (eq) => {
    try {
      const { data, error } = await supabase.rpc('get_productos_paginados', {
        p_limit: 10,
        p_offset: 0,
        p_search_term: eq.codigo,
        p_marca_filter: null,
        p_modelo_filter: null,
        p_include_zero_stock: true,
      });
      if (error) throw error;
      const full = (data || []).find((r) => r.id === eq.producto_id);
      if (!full) throw new Error(`No se encontró la ficha completa de ${eq.codigo}`);
      onSelectProduct(full);
      onClose();
    } catch (err) {
      toast({ variant: 'destructive', title: 'No se pudo usar el equivalente', description: err.message });
    }
  };

  // Equivalentes: mapa { producto_id -> { grupo_nombre, total_miembros, prioridad } }
  // para pintar el badge 🔗 en cada fila (detalle al hover).
  const [gruposMap, setGruposMap] = useState({});
  const gruposConsultadosRef = useRef(new Set());
  // Rescate de agotados: si una búsqueda sin "existencias en cero" no
  // encuentra NADA, se reintenta incluyendo agotados (una vez por búsqueda)
  // para que el vendedor vea el producto y sus equivalentes.
  const [autoCeros, setAutoCeros] = useState(false);
  const autoCerosSigRef = useRef(null);

  const debouncedSearchTerm = useDebounce(searchTerm, 300);
  const debouncedMarcaFilter = useDebounce(marcaFilter, 300);
  const debouncedModeloFilter = useDebounce(modeloFilter, 300);

  /* Ref for auto-focus */
  const searchInputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      // Small timeout to allow modal animation/render
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  // Contador de petición: evita que una respuesta VIEJA (p.ej. el fetch inicial
  // con búsqueda vacía, que es más lento) sobrescriba el resultado de una
  // búsqueda más nueva. Sin esto, "gana" la última que resuelve, no la última
  // que se pidió, y el filtro se revertía a la lista completa.
  const requestIdRef = useRef(0);

  const fetchProducts = useCallback(
    async (page, isNewSearch = false) => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      try {
        const offset = page * PAGE_LIMIT;

        // Modo "Buscar en <empresa del grupo>": solo piezas con existencia allá.
        if (buscarEnHermana && tieneHermana) {
          const { data: dataH, error: errH } = await supabase.rpc('buscar_catalogo_hermano', {
            p_limit: PAGE_LIMIT,
            p_offset: offset,
            p_search: orNull(debouncedSearchTerm),
            p_marca: orNull(debouncedMarcaFilter),
            p_modelo: orNull(debouncedModeloFilter),
          });
          if (reqId !== requestIdRef.current) return;
          if (errH) throw errH;
          const filas = (dataH || []).map((r) => ({ ...r, _vieja: true, _hermana: true }));
          if (filas[0]?.origen_nombre) setNombreHermana(filas[0].origen_nombre);
          setProducts((prev) => (isNewSearch ? filas : [...prev, ...filas]));
          if (isNewSearch) setSelectedIndex(-1);
          setHasMore(filas.length === PAGE_LIMIT);
          setCurrentPage(page);
          return;
        }

        // Modo "Traer de Morla Vieja": busca el catálogo viejo desde la nueva
        if (buscarEnVieja && tieneVieja) {
          const { data: dataVieja, error: errVieja } = await supabase.rpc('buscar_productos_vieja', {
            p_limit: PAGE_LIMIT,
            p_offset: offset,
            p_search: orNull(debouncedSearchTerm),
            p_marca: orNull(debouncedMarcaFilter),
            p_modelo: orNull(debouncedModeloFilter),
          });
          if (reqId !== requestIdRef.current) return;
          if (errVieja) throw errVieja;
          const filas = (dataVieja || []).map((r) => ({ ...r, _vieja: true }));
          setProducts((prev) => (isNewSearch ? filas : [...prev, ...filas]));
          if (isNewSearch) setSelectedIndex(-1);
          setHasMore(filas.length === PAGE_LIMIT);
          setCurrentPage(page);
          return;
        }

        const { data, error } = await supabase.rpc('get_productos_paginados', {
          p_limit: PAGE_LIMIT,
          p_offset: offset,
          p_search_term: orNull(debouncedSearchTerm),
          p_marca_filter: orNull(debouncedMarcaFilter),   // TEXT (nombre)
          p_modelo_filter: orNull(debouncedModeloFilter), // TEXT (nombre)
          p_include_zero_stock: !!includeZeroStock,
        });

        // Respuesta obsoleta: ya se disparó una búsqueda más reciente -> ignorar.
        if (reqId !== requestIdRef.current) return;
        if (error) throw error;

        const newProducts = data || [];

        // Rescate de agotados: la búsqueda con "solo con stock" no encontró
        // nada, pero el producto puede existir agotado (y tener equivalentes).
        // Se enciende el checkbox una sola vez por combinación de filtros para
        // que el vendedor pueda apagarlo sin que se re-encienda.
        const buscoAlgo = !!(debouncedSearchTerm || debouncedMarcaFilter || debouncedModeloFilter);
        if (isNewSearch && newProducts.length === 0 && !includeZeroStock && !onlyWithStock && buscoAlgo) {
          const sig = `${debouncedSearchTerm}|${debouncedMarcaFilter}|${debouncedModeloFilter}`;
          if (autoCerosSigRef.current !== sig) {
            autoCerosSigRef.current = sig;
            setAutoCeros(true);
            setIncludeZeroStock(true); // re-dispara la búsqueda incluyendo agotados
            return;
          }
        }

        // ── LO QUE SE BUSCA Y NO APARECE ────────────────────────────
        // Se anota DESPUÉS del rescate de agotados para que quede el
        // resultado definitivo y no el intermedio.
        //
        // Es un disparo al aire, sin await y con el error tragado: el
        // mostrador no se puede parar porque falle una anotación. Y por
        // eso mismo no va dentro del buscador de la base, que es el
        // camino más caliente del sistema.
        if (isNewSearch && debouncedSearchTerm) {
          const total = Number(newProducts[0]?.total_count ?? newProducts.length);
          supabase.rpc('registrar_busqueda', {
            p_origen: 'vendedor',
            p_texto: debouncedSearchTerm,
            p_resultados: Number.isFinite(total) ? total : newProducts.length,
          }).then(() => {}, () => {});
        }

        setProducts((prev) => (isNewSearch ? newProducts : [...prev, ...newProducts]));
        if (isNewSearch) {
          setSelectedIndex(-1);
        }
        setHasMore(newProducts.length === PAGE_LIMIT);
        setCurrentPage(page);
      } catch (error) {
        if (reqId !== requestIdRef.current) return;
        console.error('Error fetching products in modal:', error);
        toast({
          variant: 'destructive',
          title: 'Error al buscar productos',
          description: error.message,
        });
      } finally {
        // Solo apaga el spinner si esta es la petición vigente.
        if (reqId === requestIdRef.current) setLoading(false);
      }
    },
    [toast, debouncedSearchTerm, debouncedMarcaFilter, debouncedModeloFilter, includeZeroStock, onlyWithStock, buscarEnVieja, tieneVieja, buscarEnHermana, tieneHermana]
  );

  // Doble clic (o Enter) sobre una pieza de la VIEJA: se mueve al sistema
  // nuevo (con su existencia, borrándose de la vieja) y cae a la factura.
  const handleTraerDeVieja = async (product) => {
    if (trayendo) return;
    if (product._hermana) { traerDeHermana(product); return; }
    setTrayendo(product.id);
    try {
      const { data, error } = await supabase.rpc('mover_producto_de_vieja', { p_producto_id: product.id });
      if (error) throw error;
      // Ficha completa del producto YA en la nueva (misma forma que el buscador)
      const { data: rows, error: e2 } = await supabase.rpc('get_productos_paginados', {
        p_limit: 10,
        p_offset: 0,
        p_search_term: data?.codigo || product.codigo,
        p_marca_filter: null,
        p_modelo_filter: null,
        p_include_zero_stock: true,
      });
      if (e2) throw e2;
      const full = (rows || []).find((r) => r.id === data?.id);
      if (!full) throw new Error(`Se movió como "${data?.codigo}" pero no se pudo cargar la ficha — búscalo normal.`);
      toast({
        title: '⇄ Traído de la empresa vieja',
        description: `${data?.renombrado ? `El código existía: quedó como "${data.codigo}".` : `Código ${data?.codigo}.`} Existencia trasladada: ${Number(data?.existencia || 0).toFixed(2)}. Eliminado de la vieja.`,
        duration: 5000,
      });
      onSelectProduct(full);
      onClose();
    } catch (err) {
      toast({ variant: 'destructive', title: 'No se pudo traer de la empresa vieja', description: err.message, duration: 6000 });
    } finally {
      setTrayendo(null);
    }
  };
  // Pieza de la otra empresa: se pregunta cuántas y la pieza queda lista en
  // esta empresa (con el costo y precio de hoy de la otra). El inventario NO
  // se mueve aquí: al GRABAR la factura la base pasa de la otra lo que falte
  // (trg_venta_trae_de_catalogo). Escogerla y no venderla no cambia nada.
  const traerDeHermana = async (product) => {
    const exist = Number(product.existencia) || 0;
    const origen = product.origen_nombre || "la otra empresa";
    const txt = window.prompt(`¿Cuántas ${product.codigo} vas a vender? En ${origen} hay ${exist}.

Al grabar la factura se pasan de ${origen} a esta empresa y salen con el comprobante fiscal de aquí.`, "1");
    if (txt == null) return;
    const cant = Number(String(txt).replace(",", ".").trim());
    if (!(cant > 0)) { toast({ variant: "destructive", title: "Cantidad no válida", description: "Escribe cuántas vas a vender." }); return; }
    setTrayendo(product.id);
    try {
      const { data, error } = await supabase.rpc("preparar_de_catalogo_hermano", { p_producto_id: product.id });
      if (error) throw error;
      const { data: prod, error: e2 } = await supabase.from("productos").select("*").eq("id", data?.id).maybeSingle();
      if (e2 || !prod) throw new Error(`La pieza quedó como "${data?.codigo}" pero no se pudo cargar: búscala normal.`);
      const aqui = Math.max(0, Number(data?.existencia_aqui || 0));
      const alla = Math.max(0, Number(data?.existencia_origen || 0));
      if (cant > aqui + alla) {
        toast({ variant: "destructive", title: "No alcanza", description: `Entre esta empresa (${aqui}) y ${origen} (${alla}) hay ${aqui + alla}.` });
        return;
      }
      const pasan = Math.max(0, cant - aqui);
      toast({
        title: `⇄ ${prod.codigo} de ${origen}`,
        description: `${data?.nuevo ? "Pieza nueva en esta empresa. " : ""}${pasan > 0 ? `Al grabar la factura se pasa${pasan === 1 ? "" : "n"} ${pasan} de ${origen}.` : "Ya hay suficientes aquí: no se pasa nada."}`,
        duration: 5000,
      });
      onSelectProduct({ ...prod, existencia: aqui + alla, _cantidadTraida: cant });
      onClose();
    } catch (err) {
      toast({ variant: "destructive", title: `No se pudo traer de ${origen}`, description: err.message, duration: 6000 });
    } finally {
      setTrayendo(null);
    }
  };
  const loaderRef = useRef(null);

  // Cargar membresías de grupos equivalentes para las filas visibles (batch,
  // solo ids no consultados antes). Pinta el badge 🔗 con detalle al hover.
  useEffect(() => {
    if (buscarEnVieja || buscarEnHermana) return undefined; // productos de otra empresa: sin grupos
    const ids = products.map((p) => p.id).filter((id) => !gruposConsultadosRef.current.has(id));
    if (ids.length === 0) return undefined;
    ids.forEach((id) => gruposConsultadosRef.current.add(id));
    let cancel = false;
    loadGruposMap(ids)
      .then((nuevo) => {
        if (cancel || Object.keys(nuevo).length === 0) return;
        setGruposMap((prev) => ({ ...prev, ...nuevo }));
      })
      .catch(() => { /* badge es informativo, silencioso */ });
    return () => { cancel = true; };
  }, [products]);

  // Reset search term on open, but keep marca/modelo filters.
  // Tambien resetea includeZeroStock al default configurado por el tenant.
  useEffect(() => {
    if (isOpen) {
      setSearchTerm('');
      setCurrentPage(0);
      setHasMore(true);
      setProducts([]);
      setSelectedIndex(-1);
      setIncludeZeroStock(includeZeroStockDefault);
      setGruposMap({});
      gruposConsultadosRef.current = new Set();
      setAutoCeros(false);
      autoCerosSigRef.current = null;
      setBuscarEnVieja(false);
      setBuscarEnHermana(false);
    }
  }, [isOpen, includeZeroStockDefault]);

  // Si el usuario cambia la búsqueda, el aviso de "solo agotados" deja de aplicar.
  useEffect(() => {
    const sig = `${debouncedSearchTerm}|${debouncedMarcaFilter}|${debouncedModeloFilter}`;
    if (autoCerosSigRef.current && autoCerosSigRef.current !== sig) setAutoCeros(false);
  }, [debouncedSearchTerm, debouncedMarcaFilter, debouncedModeloFilter]);

  // Reset ALL filters (including marca/modelo) when sessionKey changes (e.g. new invoice)
  const prevSessionKeyRef = useRef(sessionKey);
  useEffect(() => {
    if (sessionKey !== null && sessionKey !== prevSessionKeyRef.current) {
      prevSessionKeyRef.current = sessionKey;
      setSearchTerm('');
      setMarcaFilter('');
      setModeloFilter('');
      setIncludeZeroStock(includeZeroStockDefault);
    }
  }, [sessionKey, includeZeroStockDefault]);

  // Selected index reset on new search (handled in fetchProducts)

  // Keyboard navigation listener
  useEffect(() => {
    if (!isOpen || products.length === 0 || ventanaEncima) return;

    const handleGlobalKeyDown = (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => {
          const next = Math.min(prev + 1, products.length - 1);
          // Scroll into view logic
          const row = document.getElementById(`product-row-${next}`);
          row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => {
          const next = Math.max(prev - 1, 0);
          // Scroll into view logic
          const row = document.getElementById(`product-row-${next}`);
          row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          return next;
        });
      } else if (e.key === 'Enter') {
        if (selectedIndex >= 0 && selectedIndex < products.length) {
          e.preventDefault();
          const prod = products[selectedIndex];
          if (prod._vieja) {
            handleTraerDeVieja(prod);
          } else {
            onSelectProduct(prod);
            onClose();
          }
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isOpen, products, selectedIndex, onSelectProduct, onClose, ventanaEncima]);

  // Initial fetch on open
  useEffect(() => {
    if (isOpen) {
      fetchProducts(0, true);
    }
  }, [isOpen, fetchProducts]);

  const handleLoadMore = useCallback(() => {
    if (hasMore && !loading) {
      fetchProducts(currentPage + 1, false);
    }
  }, [currentPage, hasMore, loading, fetchProducts]);

  // Infinite scroll observer
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          handleLoadMore();
        }
      },
      { threshold: 1.0 }
    );

    const currentLoaderRef = loaderRef.current;
    if (currentLoaderRef) observer.observe(currentLoaderRef);
    return () => {
      if (currentLoaderRef) observer.unobserve(currentLoaderRef);
    };
  }, [handleLoadMore]);

  const formatPrice = (price) =>
    new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP', minimumFractionDigits: 2 }).format(price || 0);

  // Precio que REALMENTE cobrará la línea de facturación (misma regla que
  // useVentas.addProductToInvoice): presentación con afecta_ft (o la primera)
  // → precio1. Evita mostrar productos.precio desactualizado en el buscador
  // (ej. GOMA en Repuestos Caminero: buscador 2,809 vs línea 3,111.10).
  const precioVenta = (product) => {
    const pres = product?.presentaciones;
    if (Array.isArray(pres) && pres.length > 0) {
      const main = pres.find(pp => pp.afecta_ft) || pres[0];
      const p1 = parseFloat(main?.precio1 || 0);
      if (p1 > 0) return p1;
    }
    return product?.precio || 0;
  };

  const handleSendToOrden = async (product) => {
    if (sendingToOrder) return;
    setSendingToOrder(product.id);
    try {
      const result = await sendProductToOrdenCompra(product);
      if (result.success) {
        toast({
          title: result.isNew ? '📦 Orden de Compra Creada' : '📦 Agregado a Orden Existente',
          description: result.message,
          duration: 4000,
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: result.message,
          duration: 5000,
        });
      }
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Error inesperado',
        description: err.message,
      });
    } finally {
      setSendingToOrder(null);
    }
  };

  const handleSendNotaToSuplidorVirtual = async () => {
    setSendingNote(true);
    try {
      const result = await sendNotaToSuplidorVirtual({
        nota: quickNote,
        tenantId,
        userId: user?.id,
      });
      toast({
        variant: result.success ? 'default' : 'destructive',
        title: result.success ? 'Enviado a Suplidor Virtual' : 'Error',
        description: result.message,
      });
      if (result.success) setQuickNote('');
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error inesperado', description: err.message });
    } finally {
      setSendingNote(false);
    }
  };


  return (
    <>
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className={`${movil ? 'max-w-none w-screen h-[100dvh] rounded-none border-0' : 'max-w-6xl h-[90vh] border-2'} flex flex-col p-0 gap-0 overflow-hidden bg-gray-50/30 border-morla-gold shadow-2xl [&>button[class*='absolute']]:hidden`}>
        {/* Custom Header matching "información de la mercancía" */}
        <div className="bg-blue-300 border-b border-blue-400 px-4 py-2 flex items-center justify-between flex-shrink-0">
          <h2 className="text-md font-bold text-blue-900 uppercase tracking-wider">Buscar Producto</h2>
          <Button
            variant="ghost"
            size="sm"
            tabIndex={-1}
            onClick={onClose}
            className="text-blue-900 hover:bg-white/20 h-7 w-7 p-0"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        <div className="flex-grow flex flex-col overflow-hidden">
          {/* Filter Area in a White Card */}
          <div className={`${movil ? 'p-2' : 'p-4'} flex-shrink-0`}>
            <div className={`bg-white border rounded-md shadow-sm ${movil ? 'p-2 space-y-2' : 'p-4 space-y-4'}`}>
              <div className="flex flex-col md:flex-row gap-4">
                <div className="relative flex-grow">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                  <Input
                    ref={searchInputRef}
                    placeholder="Buscar por código, ref, descripción…"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-10 bg-[#ffffd9] border-gray-300 focus:ring-blue-500"
                  />
                </div>
                <div className="relative md:w-48">
                  <Input
                    placeholder="Modelo"
                    value={modeloFilter}
                    onChange={(e) => setModeloFilter(e.target.value)}
                    className="border-gray-300 pr-7"
                  />
                  {modeloFilter && (
                    <button type="button" tabIndex={-1} onClick={() => setModeloFilter('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="relative md:w-48">
                  <Input
                    placeholder="Marca"
                    value={marcaFilter}
                    onChange={(e) => setMarcaFilter(e.target.value)}
                    className="border-gray-300 pr-7"
                  />
                  {marcaFilter && (
                    <button type="button" tabIndex={-1} onClick={() => setMarcaFilter('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-4 flex-wrap">
                {!onlyWithStock && (
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="include-zero-stock"
                      checked={includeZeroStock}
                      onCheckedChange={(v) => { setAutoCeros(false); setIncludeZeroStock(v); }}
                    />
                    <Label htmlFor="include-zero-stock" className="text-sm font-medium text-gray-700">Incluir Existencias en cero</Label>
                  </div>
                )}
                {tieneVieja && (
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="buscar-en-vieja"
                      checked={buscarEnVieja}
                      onCheckedChange={(v) => { setBuscarEnVieja(!!v); if (v) setBuscarEnHermana(false); }}
                    />
                    <Label htmlFor="buscar-en-vieja" className="text-sm font-bold text-amber-700 flex items-center gap-1">
                      <ArrowRightLeft className="w-3.5 h-3.5" /> Buscar en la empresa vieja
                    </Label>
                  </div>
                )}
                {tieneHermana && (
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="buscar-en-hermana"
                      checked={buscarEnHermana}
                      onCheckedChange={(v) => { setBuscarEnHermana(!!v); if (v) setBuscarEnVieja(false); }}
                    />
                    <Label htmlFor="buscar-en-hermana" className="text-sm font-bold text-amber-700 flex items-center gap-1">
                      <ArrowRightLeft className="w-3.5 h-3.5" /> Buscar en {nombreHermana || 'la otra empresa'}
                    </Label>
                  </div>
                )}
              </div>
            </div>
            {buscarEnHermana && (
              <div className="mt-2 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2">
                <ArrowRightLeft className="h-4 w-4 text-amber-600 flex-shrink-0" />
                <p className="text-xs text-amber-800">
                  <b>Buscando en {nombreHermana || 'la otra empresa'}</b> (solo piezas con existencia). Doble clic (o Enter): dices cuántas,
                  queda en la factura y, <b>al grabarla</b>, esas se pasan a esta empresa y salen con el comprobante fiscal de aquí.
                </p>
              </div>
            )}
            {buscarEnVieja && (
              <div className="mt-2 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2">
                <ArrowRightLeft className="h-4 w-4 text-amber-600 flex-shrink-0" />
                <p className="text-xs text-amber-800">
                  <b>Buscando en la empresa vieja (solo consulta).</b> Doble clic (o Enter) sobre la pieza:
                  se <b>trae al sistema nuevo</b> con su existencia, se borra de la vieja y queda lista en la factura — sin cambiar de empresa.
                </p>
              </div>
            )}
            {autoCeros && !loading && products.length > 0 && (
              <div className="mt-2 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2">
                <PackageX className="h-4 w-4 text-amber-600 flex-shrink-0" />
                <p className="text-xs text-amber-800">
                  <b>No había resultados con stock</b> — se muestran los productos <b>agotados</b> que coinciden.
                  El distintivo <span className="inline-flex items-center px-1.5 rounded-full bg-purple-100 text-purple-700 text-[9px] font-bold">🔗</span> indica
                  que tienen <b>equivalentes</b>: pase el mouse para verlos y <b>haga clic en uno para usarlo</b>.
                </p>
              </div>
            )}
          </div>

          {/* Table Area also in a White Card wrapper */}
          <div className={`flex-grow overflow-hidden ${movil ? 'px-2 pb-2' : 'px-4 pb-4'}`}>
            <div className="h-full bg-white border rounded-md shadow-sm overflow-hidden flex flex-col">
              {/* Single Horizontal Scroll Container */}
              {/* scroll-pt-12: con los títulos fijos, la fila elegida con las flechas
                  no queda escondida debajo de ellos. */}
              <div className="flex-grow overflow-auto scroll-pt-12 scrollbar-thin scrollbar-thumb-slate-300">
                <div className={movil ? '' : 'min-w-[960px]'}>
                  {movil ? (
                    // (11/11/2026) Teléfono: un toque escoge (en la tabla es doble clic).
                    <div className="divide-y">
                      {products.map((product) => (
                        <button key={product.id} type="button" disabled={trayendo === product.id}
                          onClick={() => {
                            if (product._vieja) { handleTraerDeVieja(product); return; }
                            onSelectProduct(product);
                            onClose();
                          }}
                          className={`flex w-full items-start gap-2 px-3 py-2.5 text-left active:bg-blue-50 ${product._vieja ? 'bg-amber-50' : 'bg-white'}`}>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold leading-tight text-slate-800">{product.descripcion}</div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              <b className="text-blue-900">{product.codigo}</b>
                              {product.referencia ? ` · ${product.referencia}` : ''}
                              {product.ubicacion ? ` · ${product.ubicacion}` : ''}
                              {product._vieja && <span className="ml-1 rounded-full bg-amber-200 px-1.5 text-[9px] font-bold text-amber-900">{product._hermana ? 'OTRA EMPRESA' : 'VIEJA'}</span>}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="font-mono text-sm font-black text-blue-900">{formatPrice(precioVenta(product))}</div>
                            <div className={`text-xs font-bold ${Number(product.existencia) > 0 ? 'text-green-700' : 'text-red-600'}`}>
                              {trayendo === product.id ? <Loader2 className="inline h-3 w-3 animate-spin" /> : `Exist. ${Number(product.existencia ?? 0)}`}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                  <table className="w-full caption-bottom text-sm table-fixed border-separate border-spacing-0">
                    {/* (21/11/2026) <table> directo, no el <Table> de ui: ese lo mete en
                        un div con overflow-auto propio y el encabezado "sticky" quedaba
                        pegado a ese div, no a la lista que se desplaza: los títulos de
                        las columnas se iban al bajar. */}
                    <TableHeader className="sticky top-0 bg-gray-100 z-10 [&_th]:shadow-[inset_0_-1px_0_#cbd5e1]">
                      <TableRow className="hover:bg-transparent border-b">
                        <TableHead className={`font-bold text-gray-700 ${codigosLargos ? 'w-[220px]' : 'w-[150px]'}`}>Código</TableHead>
                        <TableHead className="font-bold text-gray-700 w-[110px]">Referencia</TableHead>
                        <TableHead className={`font-bold text-gray-700 ${codigosLargos ? 'w-[300px]' : 'w-[360px]'}`}>Descripción</TableHead>
                        <TableHead className="font-bold text-gray-700 w-[120px]">Ubicación</TableHead>
                        <TableHead className="text-right font-bold text-gray-700 w-[90px]">Existencia</TableHead>
                        <TableHead className="text-right font-bold text-gray-700 w-[140px]">Precio+Imp</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="[&_td]:border-b [&_td]:border-slate-100">
                      {products.map((product, idx) => product._vieja ? (
                        <TableRow
                          key={product.id}
                          id={`product-row-${idx}`}
                          onClick={() => setSelectedIndex(idx)}
                          onDoubleClick={() => handleTraerDeVieja(product)}
                          className={`cursor-pointer transition-colors border-b select-none text-xs relative ${
                            idx === selectedIndex
                              ? 'bg-emerald-600 text-white hover:bg-emerald-600'
                              : 'bg-amber-50 hover:bg-amber-100'
                          }`}
                        >
                          <TableCell className={`text-sm py-2 whitespace-nowrap font-bold ${idx === selectedIndex ? 'text-white' : 'text-amber-900'}`}>
                            <div className="flex items-center gap-1.5">
                              <span className={codigosLargos ? '' : 'overflow-hidden text-ellipsis'}>{product.codigo}</span>
                              <span className={`px-1.5 rounded-full text-[9px] font-bold flex-shrink-0 ${idx === selectedIndex ? 'bg-white/25 text-white' : 'bg-amber-200 text-amber-900'}`}>
                                {product._hermana ? 'OTRA EMPRESA' : 'VIEJA'}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className={`font-medium py-2 whitespace-nowrap overflow-hidden text-ellipsis ${idx === selectedIndex ? 'text-white' : 'text-slate-600'}`}>
                            {product.referencia || '-'}
                          </TableCell>
                          <TableCell className={`font-medium py-2 leading-tight ${idx === selectedIndex ? 'text-white' : 'text-slate-800'}`}>
                            {product.descripcion}
                            <span className={`ml-2 text-[10px] font-bold whitespace-nowrap ${idx === selectedIndex ? 'text-emerald-100' : 'text-emerald-700'}`}>
                              ⇄ doble clic = traer
                            </span>
                          </TableCell>
                          <TableCell className={`italic py-2 whitespace-nowrap overflow-hidden text-ellipsis ${idx === selectedIndex ? 'text-white' : 'text-slate-500'}`}>
                            {product.ubicacion || '-'}
                          </TableCell>
                          <TableCell className={`text-right font-bold py-2 ${idx === selectedIndex ? 'text-white' : Number(product.existencia) > 0 ? 'text-green-700' : 'text-red-600'}`}>
                            {Number(product.existencia ?? 0).toFixed(2)}
                          </TableCell>
                          <TableCell className={`text-right font-black py-2 whitespace-nowrap text-sm ${idx === selectedIndex ? 'text-white' : 'text-amber-900'}`}>
                            {formatPrice(precioVenta(product))}
                          </TableCell>
                          {trayendo === product.id && (
                            <div className="absolute inset-0 bg-white/60 flex items-center justify-center pointer-events-none">
                              <Loader2 className="w-5 h-5 animate-spin text-emerald-700" />
                            </div>
                          )}
                        </TableRow>
                      ) : (
                        <ContextMenu key={product.id}>
                          <ContextMenuTrigger asChild>
                            <TableRow
                              id={`product-row-${idx}`}
                              onClick={() => {
                                setSelectedIndex(idx);
                              }}
                              onDoubleClick={() => {
                                onSelectProduct(product);
                                onClose();
                              }}
                              className={`cursor-pointer transition-colors border-b select-none text-xs relative ${
                                idx === selectedIndex 
                                  ? 'bg-blue-500 text-white hover:bg-blue-500' 
                                  : idx % 2 === 0 
                                    ? 'bg-white hover:bg-white' 
                                    : 'bg-[#e0fadd] hover:bg-[#e0fadd]'
                              }`}
                            >
                                <TableCell title={product.codigo} className={`text-sm py-2 whitespace-nowrap font-bold ${idx === selectedIndex ? 'text-white' : 'text-blue-900'}`}>
                                  <div className="flex items-center gap-1.5">
                                    <span className={codigosLargos ? '' : 'overflow-hidden text-ellipsis'}>{product.codigo}</span>
                                    {gruposMap[product.id] && (
                                      <EquivalentesHoverCard
                                        productoId={product.id}
                                        info={gruposMap[product.id]}
                                        invert={idx === selectedIndex}
                                        onUseEquivalente={handleUsarEquivalente}
                                      />
                                    )}
                                  </div>
                                </TableCell>
                              <TableCell className={`font-medium py-2 whitespace-nowrap overflow-hidden text-ellipsis ${idx === selectedIndex ? 'text-white' : 'text-slate-600'}`}>
                                {product.referencia || '-'}
                              </TableCell>
                                <TableCell className={`font-medium py-2 leading-tight ${idx === selectedIndex ? 'text-white' : 'text-slate-800'}`}>
                                  {product.descripcion}
                                </TableCell>
                              <TableCell className={`italic py-2 whitespace-nowrap overflow-hidden text-ellipsis ${idx === selectedIndex ? 'text-white' : 'text-slate-500'}`}>
                                {product.ubicacion || '-'}
                              </TableCell>
                              <TableCell className={`text-right font-bold py-2 ${idx === selectedIndex ? 'text-white' : product.existencia > 0 ? 'text-green-700' : 'text-red-600'}`}>
                                {(product.existencia ?? 0).toFixed(2)}
                              </TableCell>
                                <TableCell className={`text-right font-black py-2 whitespace-nowrap text-sm ${idx === selectedIndex ? 'text-white bg-transparent' : 'text-blue-900 bg-blue-50/20'}`}>
                                  {formatPrice(precioVenta(product))}
                                </TableCell>
                              {sendingToOrder === product.id && (
                                <div className="absolute inset-0 bg-white/50 flex items-center justify-center pointer-events-none">
                                  <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                                </div>
                              )}
                            </TableRow>
                          </ContextMenuTrigger>
                          <ContextMenuContent className="w-64" style={{ zIndex: 10000 }}>
                            {esAdmin && !esVieja && !product._vieja && (
                              <>
                                {conVerProducto && paneles?.openPanel && (
                                  <ContextMenuItem
                                    className="font-semibold text-slate-800 cursor-pointer flex items-center gap-2 py-2"
                                    title="Abre la ficha en la pestaña Mercancías"
                                    onSelect={() => {
                                      // Después de que el menú se cierre: cerrar el diálogo desde
                                      // el onSelect de un menú Radix puede dejar el body sin clics.
                                      setTimeout(() => {
                                        onClose();
                                        paneles.openPanel('mercancias', { productCode: product.codigo, productId: product.id, openedAt: Date.now() });
                                      }, 0);
                                    }}
                                  >
                                    <Eye className="w-4 h-4 text-blue-600" />
                                    Ver producto
                                  </ContextMenuItem>
                                )}
                                <ContextMenuItem
                                  className="font-semibold text-slate-800 cursor-pointer flex items-center gap-2 py-2 border-b border-slate-100"
                                  title="Agrupa este producto con un equivalente de otra marca: la Orden Automática los tratará como el mismo stock"
                                  onSelect={() => setTimeout(() => setEqProducto(product), 0)}
                                >
                                  <Link2 className="w-4 h-4 text-purple-600" />
                                  Relacionar equivalentes
                                </ContextMenuItem>
                              </>
                            )}
                            {esVieja && (
                              <ContextMenuItem
                                className="font-bold text-emerald-700 cursor-pointer flex items-center gap-2 py-2"
                                onSelect={(e) => {
                                  e.preventDefault();
                                  handleMoverAMorlaNuevo(product);
                                }}
                                disabled={!!moviendo}
                              >
                                {moviendo === product.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRightLeft className="w-4 h-4" />}
                                Mover al sistema nuevo
                              </ContextMenuItem>
                            )}
                            <ContextMenuItem
                              className="font-bold text-blue-700 cursor-pointer flex items-center gap-2 py-2"
                              onSelect={(e) => {
                                e.preventDefault();
                                handleSendToOrden(product);
                              }}
                              disabled={!!sendingToOrder}
                            >
                              {sendingToOrder === product.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Package className="w-4 h-4" />}
                              Enviar a Orden de Compra
                            </ContextMenuItem>
                            <div
                              className="border-t border-slate-100 px-2 py-2 space-y-2"
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => e.stopPropagation()}
                            >
                              <Input
                                value={quickNote}
                                maxLength={50}
                                placeholder="Nota de producto faltante"
                                className="h-8 text-xs"
                                onChange={(e) => setQuickNote(e.target.value)}
                              />
                              <button
                                type="button"
                                disabled={sendingNote || !quickNote.trim()}
                                onClick={handleSendNotaToSuplidorVirtual}
                                className="w-full text-left px-2 py-1.5 rounded text-sm font-bold text-amber-700 hover:bg-amber-50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                              >
                                {sendingNote ? <Loader2 className="w-4 h-4 animate-spin" /> : <PackageX className="w-4 h-4" />}
                                Enviar nota a Suplidor Virtual
                              </button>
                            </div>
                          </ContextMenuContent>
                        </ContextMenu>
                      ))}
                    </TableBody>
                  </table>
                  )}
                  <div ref={loaderRef} className="h-12 flex justify-center items-center bg-white">
                    {loading && <Loader2 className="w-5 h-5 animate-spin text-blue-600" />}
                    {!loading && !hasMore && products.length > 0 && (
                      <p className="text-xs text-muted-foreground italic">No hay más resultados.</p>
                    )}
                    {!loading && products.length === 0 && (
                      <div className="py-8 px-4 flex flex-col items-center gap-2">
                        <p className="text-sm text-muted-foreground">No se encontraron productos.</p>
                        <div className="flex w-full max-w-md gap-2">
                          <Input
                            value={quickNote}
                            maxLength={50}
                            placeholder="Nota de producto faltante"
                            className="h-9 text-xs"
                            onChange={(e) => setQuickNote(e.target.value)}
                          />
                          <Button
                            size="sm"
                            disabled={sendingNote || !quickNote.trim()}
                            onClick={handleSendNotaToSuplidorVirtual}
                            className="h-9 bg-amber-600 hover:bg-amber-700 text-white"
                          >
                            {sendingNote ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <PackageX className="w-4 h-4 mr-1" />}
                            Enviar
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Consistent Footer */}
        <div className={`border-t bg-gray-100 px-6 py-3 justify-end gap-3 flex-shrink-0 ${movil ? 'hidden' : 'flex'}`}>
          <Button
            variant="outline"
            onClick={onClose}
            className="bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 shadow-sm px-8"
          >
            ESC - Cerrar
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    {eqProducto && (
      <RelacionarEquivalentesDialog
        productoA={{ producto_id: eqProducto.id, codigo: eqProducto.codigo, descripcion: eqProducto.descripcion }}
        etiquetaA="el de la búsqueda"
        origen="Buscar producto"
        onClose={() => setEqProducto(null)}
        onDone={() => {
          // Que el 🔗 de la fila se vea ya: se vuelven a consultar los grupos.
          gruposConsultadosRef.current = new Set();
          setGruposMap({});
          setProducts((prev) => [...prev]);
        }}
      />
    )}
    </>
  );
};

export default ProductSearchModal;
