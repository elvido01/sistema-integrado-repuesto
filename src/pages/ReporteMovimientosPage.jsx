import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import { motion } from 'framer-motion';
import { subDays, subYears, startOfYear } from 'date-fns';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Calendar as CalendarIcon,
  FileSearch,
  Loader2,
  PackageSearch,
  Printer,
  FileText,
  RefreshCw,
  Search,
  Truck,
} from 'lucide-react';

import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useLayout } from '@/contexts/LayoutContext';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { formatDateForSupabase, formatInTimeZone, getCurrentDateInTimeZone, rangoDeMovimientos, enPeriodo, diaDelMovimiento, formatFechaDMY } from '@/lib/dateUtils';

const fmtNumber = (value) => Number(value || 0).toLocaleString('es-DO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const fmtQty = (value) => Number(value || 0).toLocaleString('es-DO', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

// Quita el prefijo redundante de direccion (ej: "ENTRADA-EN-000002" -> "EN-000002").
const cleanDoc = (ref) => String(ref || '').replace(/^(ENTRADA|SALIDA)-/i, '').trim() || '-';

// Estilos compactos para una tabla mas armonica.
const TH = 'h-auto px-2 py-1.5 text-[11px] leading-tight';
const TD = 'px-2 py-1.5 text-[12px] leading-tight';

// Como el SiiF: por defecto se mira la historia completa de la mercancía
// (20 años). Con 30 días una moto vendida hace meses salía "sin movimientos".
const ANOS_PREDETERMINADOS = 20;
const periodoPredeterminado = () => ({
  from: subYears(getCurrentDateInTimeZone(), ANOS_PREDETERMINADOS),
  to: getCurrentDateInTimeZone(),
});
const ATAJOS_PERIODO = [
  { label: '30 días', rango: () => ({ from: subDays(getCurrentDateInTimeZone(), 30), to: getCurrentDateInTimeZone() }) },
  { label: 'Este año', rango: () => ({ from: startOfYear(getCurrentDateInTimeZone()), to: getCurrentDateInTimeZone() }) },
  { label: '20 años', rango: periodoPredeterminado },
];

const LIMITE_MOVIMIENTOS = 10000;
const CAMPOS_PRODUCTO = 'id, codigo, descripcion, suplidor_id, chasis, motor, referencia, activo';

// Para .or() de PostgREST: la coma y los paréntesis parten el filtro.
const limpiarTermino = (texto) => String(texto || '').replace(/[,()%*"\\]/g, ' ').trim();

// Una moto a veces tiene dos fichas: una con el chasis de código y otra con
// el número de motor (LC162FMJ...) de código y el chasis en "referencia".
// Los movimientos quedan en una sola; al elegir cualquiera se traen las dos.
// SOLO motos: en piezas "referencia" es un número OEM/equivalente que varias
// fichas comparten, y juntarlas mezclaría el kardex de piezas distintas.
const PAGINA = 1000; // tope de filas por respuesta de PostgREST en este proyecto
const SALDO_COMPARTIDO = 'SALDO INICIAL INVENTARIO COMPARTIDO';
const pareceChasis = (v) => /^[A-HJ-NPR-Z0-9]{17}$/.test(String(v || '').trim().toUpperCase());
const esMoto = (p) => Boolean(
  String(p?.chasis || '').trim() || String(p?.motor || '').trim()
  || pareceChasis(p?.codigo) || pareceChasis(p?.referencia)
  || /^MOTOCICLETA\b/i.test(String(p?.descripcion || '').trim())
);
// Solo chasis (17 caracteres VIN) y el número de motor: un código de modelo
// u OEM en referencia lo comparten muchas unidades y juntaría motos distintas.
const identificadores = (p) => {
  if (!esMoto(p)) return [];
  const vins = [p?.codigo, p?.chasis, p?.referencia].filter(pareceChasis);
  const motor = String(p?.motor || '').trim();
  return [...new Set([...vins, ...(motor.length >= 8 ? [motor] : [])]
    .map((v) => String(v).trim().toUpperCase()))];
};

const MovimientoMercanciasPage = () => {
  const { empresa } = useAuth();
  const { toast } = useToast();
  const { setSidebarOpen } = useLayout();

  const [loading, setLoading] = useState(false);
  const [loadingCatalogs, setLoadingCatalogs] = useState(false);
  const [movimientos, setMovimientos] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [productos, setProductos] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const [lastSync, setLastSync] = useState(null);
  const [filters, setFilters] = useState({
    productoId: '',
    suplidorId: 'all',
    direccion: 'all',
    referencia: '',
    dateRange: periodoPredeterminado(),
  });
  const [gemelos, setGemelos] = useState([]);
  const [recortado, setRecortado] = useState(false);
  const [menu, setMenu] = useState(null); // { x, y, mov } del clic derecho
  const [imprimiendo, setImprimiendo] = useState(false);

  useEffect(() => {
    if (!menu) return undefined;
    const cerrar = () => setMenu(null);
    document.addEventListener('mousedown', cerrar);
    window.addEventListener('scroll', cerrar, true);
    return () => {
      document.removeEventListener('mousedown', cerrar);
      window.removeEventListener('scroll', cerrar, true);
    };
  }, [menu]);

  // Como el SiiF: clic derecho → la transacción completa (todas sus líneas)
  // tal como entró al inventario. Los documentos del SiiF no se migraron
  // como facturas/compras; la hoja sale del kardex.
  const reimprimirMovimiento = useCallback(async (mov) => {
    setMenu(null);
    const ventana = window.open('', '_blank');
    if (!ventana) {
      toast({ variant: 'destructive', title: 'El navegador bloqueó la ventana', description: 'Permite ventanas emergentes para MotoFlow y vuelve a intentarlo.' });
      return;
    }
    ventana.document.write('<p style="font-family:sans-serif">Preparando el movimiento...</p>');
    setImprimiendo(true);
    try {
      const { data, error } = await supabase.rpc('movimiento_original', {
        p_referencia: mov.referencia_doc,
        p_hermana: Boolean(mov.deHermana),
      });
      if (error) throw error;
      if (!data?.length) throw new Error('No se encontraron las líneas de ese movimiento.');
      ventana.document.open();
      ventana.document.write(htmlMovimiento(data, empresa));
      ventana.document.close();
      ventana.focus();
      setTimeout(() => ventana.print(), 300);
    } catch (error) {
      ventana.close();
      toast({ variant: 'destructive', title: 'No se pudo reimprimir', description: error.message });
    } finally {
      setImprimiendo(false);
    }
  }, [empresa, toast]);

  // La factura/compra tal como salió del SiiF (cliente, NCF, precios),
  // cargada en siif_documentos desde el respaldo del sistema anterior.
  const reimprimirDocumentoSiif = useCallback(async (mov) => {
    setMenu(null);
    const ventana = window.open('', '_blank');
    if (!ventana) {
      toast({ variant: 'destructive', title: 'El navegador bloqueó la ventana', description: 'Permite ventanas emergentes para MotoFlow y vuelve a intentarlo.' });
      return;
    }
    ventana.document.write('<p style="font-family:sans-serif">Buscando el documento del SiiF...</p>');
    setImprimiendo(true);
    try {
      const { data, error } = await supabase.rpc('documento_siif', {
        p_referencia: mov.referencia_doc,
        p_hermana: Boolean(mov.deHermana),
      });
      if (error) throw error;
      const doc = Array.isArray(data) ? data[0] : data;
      if (!doc) throw new Error(`${cleanDoc(mov.referencia_doc)} no es un documento del SiiF (o no se migró). Use "Reimprimir movimiento original".`);
      ventana.document.open();
      ventana.document.write(htmlDocumentoSiif(doc, mov.empresaOrigen || empresa?.nombre || ''));
      ventana.document.close();
      ventana.focus();
      setTimeout(() => ventana.print(), 300);
    } catch (error) {
      ventana.close();
      toast({ variant: 'destructive', title: 'No se pudo reimprimir', description: error.message });
    } finally {
      setImprimiendo(false);
    }
  }, [empresa, toast]);

  const cargarCatalogos = useCallback(async () => {
    setLoadingCatalogs(true);
    try {
      const [productosRes, proveedoresRes] = await Promise.all([
        supabase
          .from('productos')
          .select(CAMPOS_PRODUCTO)
          .eq('activo', true)
          .order('codigo', { ascending: true })
          .limit(5000),
        supabase
          .from('proveedores')
          .select('id, nombre')
          .eq('activo', true)
          .order('nombre', { ascending: true }),
      ]);

      if (productosRes.error) throw productosRes.error;
      if (proveedoresRes.error) throw proveedoresRes.error;

      setProductos(productosRes.data || []);
      setProveedores(proveedoresRes.data || []);
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: `No se pudieron cargar los catalogos: ${error.message}`,
      });
    } finally {
      setLoadingCatalogs(false);
    }
  }, [toast]);

  const cargarMovimientos = useCallback(async () => {
    setLoading(true);
    try {
      const nuevaConsulta = () => supabase
        .from('inventario_movimientos')
        .select(`
          id,
          producto_id,
          tipo,
          cantidad,
          costo_unitario,
          referencia_doc,
          fecha,
          productos!inner (
            id,
            codigo,
            descripcion,
            suplidor_id,
            suplidor:proveedores (
              id,
              nombre
            )
          )
        `)
        // Lo más reciente primero para que, si pasa del límite, se corte lo
        // viejo y no lo de ahora; se muestra de antiguo a reciente abajo.
        .order('fecha', { ascending: false })
        .order('id', { ascending: false });

      // inventario_movimientos.fecha lleva hora: los extremos van en
      // instantes de aquí, no en texto sin zona. Ver rangoDeFechas().
      const desde = filters.dateRange?.from ? formatDateForSupabase(filters.dateRange.from) : null;
      const hasta = filters.dateRange?.to ? formatDateForSupabase(filters.dateRange.to) : null;
      const rango = rangoDeMovimientos(desde, hasta);
      const conSuplidor = filters.suplidorId && filters.suplidorId !== 'all';
      const textoDoc = filters.referencia.trim();

      let otros = [];
      let idsElegidos = [];
      if (filters.productoId) {
        const elegido = productos.find((p) => String(p.id) === String(filters.productoId));
        const ids = identificadores(elegido);
        if (ids.length) {
          const lista = ids.map((v) => `"${v}"`).join(',');
          const { data: gem, error: gemError } = await supabase
            .from('productos')
            .select(CAMPOS_PRODUCTO)
            .or(`codigo.in.(${lista}),chasis.in.(${lista}),motor.in.(${lista}),referencia.in.(${lista})`)
            .neq('id', filters.productoId)
            .order('codigo', { ascending: true })
            .limit(10);
          if (gemError) throw gemError;
          otros = (gem || []).filter(esMoto)
            // Con suplidor elegido, la gemela de otro suplidor no se cuenta.
            .filter((p) => !conSuplidor || String(p.suplidor_id) === String(filters.suplidorId));
        }
        idsElegidos = [filters.productoId, ...otros.map((p) => p.id)];
      }

      const filtrar = (q) => {
        let query = q;
        if (rango.desde) query = query.gte('fecha', rango.desde);
        if (rango.hasta) query = query.lte('fecha', rango.hasta);
        if (idsElegidos.length) query = query.in('producto_id', idsElegidos);
        if (conSuplidor) query = query.eq('productos.suplidor_id', filters.suplidorId);
        if (filters.direccion === 'entrada') query = query.gt('cantidad', 0);
        if (filters.direccion === 'salida') query = query.lt('cantidad', 0);
        if (textoDoc) query = query.ilike('referencia_doc', `%${textoDoc}%`);
        return query;
      };

      // PostgREST devuelve hasta 1,000 filas por vez: se pide por páginas
      // hasta el límite, para que los totales no salgan de una parte.
      const data = [];
      for (let desdeFila = 0; desdeFila < LIMITE_MOVIMIENTOS; desdeFila += PAGINA) {
        const { data: pagina, error } = await filtrar(nuevaConsulta()).range(desdeFila, desdeFila + PAGINA - 1);
        if (error) throw error;
        data.push(...(pagina || []));
        if (!pagina || pagina.length < PAGINA) break;
      }

      // Empresas con inventario compartido: la historia de antes de compartir
      // (compras y ventas del SiiF) vive en la ficha gemela de la empresa
      // hermana. Se muestra aquí, solo lectura, y en su lugar se quita el
      // "saldo inicial compartido", que resumía esa misma historia.
      let historia = [];
      if (idsElegidos.length) {
        const { data: hist, error: histError } = await supabase
          .rpc('historial_inventario_compartido', { p_producto_ids: idsElegidos });
        if (histError) {
          // La función puede no existir aún: el reporte sigue con lo propio.
          console.warn('[TransaccionesInventario] historial compartido:', histError.message);
        } else {
          const porId = new Map([...productos, ...otros].map((p) => [String(p.id), p]));
          historia = (hist || [])
            .filter((h) => !conSuplidor
              || String(porId.get(String(h.producto_local))?.suplidor_id) === String(filters.suplidorId))
            .filter((h) => filters.direccion !== 'entrada' || Number(h.cantidad) > 0)
            .filter((h) => filters.direccion !== 'salida' || Number(h.cantidad) < 0)
            .filter((h) => !textoDoc || String(h.referencia_doc || '').toUpperCase().includes(textoDoc.toUpperCase()))
            .map((h) => ({
              id: `hist-${h.id}`,
              producto_id: h.producto_local,
              tipo: h.tipo,
              cantidad: h.cantidad,
              costo_unitario: h.costo_unitario,
              referencia_doc: h.referencia_doc,
              fecha: h.fecha,
              empresaOrigen: h.empresa,
              deHermana: true,
              productos: porId.get(String(h.producto_local)) || {},
            }));
        }
      }
      const conHistoria = new Set(historia.map((h) => String(h.producto_id)));
      const propios = data.filter((m) => !(conHistoria.has(String(m.producto_id)) && m.referencia_doc === SALDO_COMPARTIDO));
      const todos = [...propios.reverse(), ...historia]
        .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

      // Las que guardan solo el día caen en SU día (ver diaDelMovimiento).
      setMovimientos(enPeriodo(todos, desde, hasta));
      setGemelos(otros);
      setRecortado(data.length >= LIMITE_MOVIMIENTOS);
      setHasSearched(true);
      setLastSync(new Date());
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Error al cargar movimientos',
        description: error.message,
      });
    } finally {
      setLoading(false);
    }
  }, [filters, productos, toast]);

  // Colapsa el menu lateral al entrar para dar mas ancho al reporte.
  useEffect(() => { setSidebarOpen(false); }, [setSidebarOpen]);

  useEffect(() => {
    cargarCatalogos();
  }, [cargarCatalogos]);

  // No se consulta la base hasta que el usuario presione "Filtrar".

  const resumen = useMemo(() => {
    return movimientos.reduce((acc, mov) => {
      const cantidad = Number(mov.cantidad || 0);
      const costo = Number(mov.costo_unitario || 0);
      const importe = Math.abs(cantidad) * costo;

      if (cantidad > 0) {
        acc.entradas += cantidad;
        acc.valorEntradas += importe;
      } else if (cantidad < 0) {
        acc.salidas += Math.abs(cantidad);
        acc.valorSalidas += importe;
      }

      acc.neto += cantidad;
      return acc;
    }, {
      entradas: 0,
      salidas: 0,
      neto: 0,
      valorEntradas: 0,
      valorSalidas: 0,
    });
  }, [movimientos]);

  const selectedProducto = useMemo(() => (
    productos.find((producto) => String(producto.id) === String(filters.productoId))
  ), [filters.productoId, productos]);

  const selectedSuplidor = useMemo(() => (
    proveedores.find((proveedor) => String(proveedor.id) === String(filters.suplidorId))
  ), [filters.suplidorId, proveedores]);

  const setFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const limpiarFiltros = () => {
    setFilters({
      productoId: '',
      suplidorId: 'all',
      direccion: 'all',
      referencia: '',
      dateRange: periodoPredeterminado(),
    });
    setGemelos([]);
    setRecortado(false);
  };

  return (
    <>
      <Helmet>
        <title>Transacciones de Inventario - MotoFlow</title>
      </Helmet>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="h-full overflow-y-auto bg-slate-100 p-4"
      >
        <div className="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden">
          <div className="bg-morla-blue text-white px-4 py-3">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
              <div>
                <h1 className="text-white font-black uppercase tracking-[0.18em] text-lg">
                  Transacciones de Inventario
                </h1>
                <p className="text-blue-100 text-xs mt-1">
                  Entradas y salidas por mercancia, periodo y suplidor (de fecha antigua a reciente).
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-blue-100">
                {lastSync && <span>Actualizado {lastSync.toLocaleTimeString('es-DO')}</span>}
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8 bg-white/95 text-morla-blue hover:bg-white"
                  onClick={cargarMovimientos}
                  disabled={loading}
                >
                  {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                  Actualizar
                </Button>
              </div>
            </div>
          </div>

          <div className="p-4 border-b border-slate-200 bg-white">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3 items-end">
              <div className="space-y-1 xl:col-span-2">
                <Label>Mercancia</Label>
                <ProductSearchSelect
                  placeholder={loadingCatalogs ? 'Cargando mercancias...' : 'Todas las mercancias'}
                  value={filters.productoId}
                  selectedProducto={selectedProducto}
                  suplidorId={filters.suplidorId}
                  onChange={(value, producto) => {
                    setFilter('productoId', value);
                    setGemelos([]);
                    if (producto) {
                      setProductos((prev) => (
                        prev.some((item) => String(item.id) === String(producto.id))
                          ? prev
                          : [producto, ...prev]
                      ));
                    }
                  }}
                  disabled={loadingCatalogs}
                />
              </div>

              <div className="space-y-1">
                <Label>Suplidor</Label>
                <Select value={filters.suplidorId} onValueChange={(value) => setFilter('suplidorId', value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos los suplidores</SelectItem>
                    {proveedores.map((proveedor) => (
                      <SelectItem key={proveedor.id} value={proveedor.id}>
                        {proveedor.nombre}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label>Periodo</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn('w-full justify-start text-left font-normal', !filters.dateRange && 'text-muted-foreground')}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      <span className="truncate">
                        {filters.dateRange?.from ? (
                          filters.dateRange.to ? (
                            `${formatInTimeZone(filters.dateRange.from, 'dd/MM/y')} - ${formatInTimeZone(filters.dateRange.to, 'dd/MM/y')}`
                          ) : (
                            formatInTimeZone(filters.dateRange.from, 'dd/MM/y')
                          )
                        ) : (
                          'Seleccione rango'
                        )}
                      </span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <div className="flex gap-1 border-b p-2">
                      {ATAJOS_PERIODO.map((a) => (
                        <Button key={a.label} type="button" variant="outline" size="sm" className="h-7 text-xs"
                          onClick={() => setFilter('dateRange', a.rango())}>
                          {a.label}
                        </Button>
                      ))}
                    </div>
                    <Calendar
                      initialFocus
                      mode="range"
                      defaultMonth={filters.dateRange?.from}
                      selected={filters.dateRange}
                      onSelect={(range) => setFilter('dateRange', range)}
                      numberOfMonths={2}
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-1">
                <Label>Movimiento</Label>
                <Select value={filters.direccion} onValueChange={(value) => setFilter('direccion', value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="entrada">Entradas</SelectItem>
                    <SelectItem value="salida">Salidas</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label>Documento</Label>
                <Input
                  value={filters.referencia}
                  onChange={(event) => setFilter('referencia', event.target.value)}
                  placeholder="Factura, compra..."
                />
              </div>
            </div>

            <div className="mt-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {selectedProducto && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 border border-blue-100">
                    <PackageSearch className="h-3.5 w-3.5" />
                    {selectedProducto.codigo}
                  </span>
                )}
                {selectedSuplidor && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 border border-emerald-100">
                    <Truck className="h-3.5 w-3.5" />
                    {selectedSuplidor.nombre}
                  </span>
                )}
                {gemelos.map((g) => (
                  <span key={g.id} title="Otra ficha de la misma moto (chasis o motor): sus movimientos se incluyen"
                    className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 border border-amber-200">
                    <PackageSearch className="h-3.5 w-3.5" />
                    + {g.codigo}
                  </span>
                ))}
                {recortado && (
                  <span className="rounded-full bg-red-50 px-2.5 py-1 font-semibold text-red-700 border border-red-200">
                    Se muestran los {LIMITE_MOVIMIENTOS.toLocaleString('es-DO')} movimientos más recientes: elija una mercancía o acorte el periodo.
                  </span>
                )}
                {!selectedProducto && !selectedSuplidor && <span>Use mercancia o suplidor para enfocar el reporte.</span>}
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button variant="outline" onClick={limpiarFiltros} disabled={loading}>
                  Limpiar
                </Button>
                <Button onClick={cargarMovimientos} disabled={loading}>
                  {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
                  Filtrar
                </Button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 bg-slate-50 border-b border-slate-200">
            <Metric title="Entradas" value={fmtQty(resumen.entradas)} detail={`RD$ ${fmtNumber(resumen.valorEntradas)}`} tone="emerald" icon={ArrowDownCircle} />
            <Metric title="Salidas" value={fmtQty(resumen.salidas)} detail={`RD$ ${fmtNumber(resumen.valorSalidas)}`} tone="red" icon={ArrowUpCircle} />
            <Metric title="Neto unidades" value={fmtQty(resumen.neto)} detail="Entradas menos salidas" tone="blue" icon={RefreshCw} />
            <Metric title="Movimientos" value={movimientos.length} detail="Lineas encontradas" tone="slate" icon={FileSearch} />
          </div>

          <div className="max-h-[58vh] overflow-auto px-4 pb-4">
            <Table className="text-xs">
              <TableHeader className="sticky top-0 z-10 bg-slate-200">
                <TableRow>
                  <TableHead rowSpan={2} className={cn(TH, 'align-bottom')}>Fecha</TableHead>
                  <TableHead rowSpan={2} className={cn(TH, 'align-bottom')}>Transacción</TableHead>
                  <TableHead rowSpan={2} className={cn(TH, 'align-bottom')}>Código</TableHead>
                  <TableHead rowSpan={2} className={cn(TH, 'align-bottom')}>Descripción</TableHead>
                  <TableHead colSpan={3} className={cn(TH, 'text-center border-l border-slate-300 bg-emerald-100 text-emerald-800 font-black uppercase')}>
                    Entradas
                  </TableHead>
                  <TableHead colSpan={3} className={cn(TH, 'text-center border-l border-slate-300 bg-red-100 text-red-800 font-black uppercase')}>
                    Salidas
                  </TableHead>
                </TableRow>
                <TableRow>
                  <TableHead className={cn(TH, 'text-right border-l border-slate-300 bg-emerald-50')}>Cant.</TableHead>
                  <TableHead className={cn(TH, 'text-right bg-emerald-50')}>Costo c/u</TableHead>
                  <TableHead className={cn(TH, 'text-right bg-emerald-50')}>Costo Total</TableHead>
                  <TableHead className={cn(TH, 'text-right border-l border-slate-300 bg-red-50')}>Cant.</TableHead>
                  <TableHead className={cn(TH, 'text-right bg-red-50')}>Costo c/u</TableHead>
                  <TableHead className={cn(TH, 'text-right bg-red-50')}>Costo Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={10} className="py-10 text-center text-slate-500">
                      <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
                      Cargando movimientos...
                    </TableCell>
                  </TableRow>
                ) : !hasSearched ? (
                  <TableRow>
                    <TableCell colSpan={10} className="py-10 text-center text-slate-500">
                      Configure los filtros y presione <span className="font-semibold">Filtrar</span> para ver las transacciones.
                    </TableCell>
                  </TableRow>
                ) : movimientos.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="py-10 text-center text-slate-500">
                      No se encontraron movimientos con los filtros seleccionados.
                    </TableCell>
                  </TableRow>
                ) : (
                  movimientos.map((mov) => {
                    const cantidad = Number(mov.cantidad || 0);
                    const entrada = cantidad > 0 ? cantidad : 0;
                    const salida = cantidad < 0 ? Math.abs(cantidad) : 0;
                    const costoCU = Number(mov.costo_unitario || 0);
                    const costoTotal = Math.abs(cantidad) * costoCU;
                    const producto = mov.productos || {};
                    const esEntrada = cantidad > 0;

                    return (
                      <TableRow
                        key={mov.id}
                        className="hover:bg-slate-50 cursor-context-menu"
                        title="Clic derecho: reimprimir el movimiento original"
                        onContextMenu={(event) => {
                          if (!mov.referencia_doc) return;
                          event.preventDefault();
                          setMenu({ x: event.clientX, y: event.clientY, mov });
                        }}
                      >
                        <TableCell className={cn(TD, 'whitespace-nowrap')}>
                          {mov.fecha ? formatFechaDMY(diaDelMovimiento(mov.fecha)) : 'N/A'}
                        </TableCell>
                        <TableCell className={cn(TD, 'font-mono whitespace-nowrap')}>
                          <div className="font-bold text-slate-700">{cleanDoc(mov.referencia_doc)}</div>
                          {mov.tipo && (
                            <div className="text-[10px] uppercase text-slate-400">{mov.tipo}</div>
                          )}
                          {mov.empresaOrigen && (
                            <div className="text-[10px] font-sans font-semibold text-amber-700" title="Historia de antes de compartir el inventario: la ficha gemela de la otra empresa">
                              {mov.empresaOrigen}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className={cn(TD, 'font-bold text-slate-800 whitespace-nowrap')}>
                          {producto.codigo || 'S/C'}
                        </TableCell>
                        <TableCell className={cn(TD, 'max-w-[280px] truncate text-slate-600')} title={producto.descripcion}>
                          {producto.descripcion || 'Sin descripcion'}
                        </TableCell>
                        <TableCell className={cn(TD, 'text-right tabular-nums border-l border-slate-200 text-emerald-700 font-semibold')}>
                          {esEntrada ? fmtQty(entrada) : '-'}
                        </TableCell>
                        <TableCell className={cn(TD, 'text-right tabular-nums text-slate-600 whitespace-nowrap')}>
                          {esEntrada ? `RD$ ${fmtNumber(costoCU)}` : '-'}
                        </TableCell>
                        <TableCell className={cn(TD, 'text-right tabular-nums font-bold text-emerald-700 whitespace-nowrap')}>
                          {esEntrada ? `RD$ ${fmtNumber(costoTotal)}` : '-'}
                        </TableCell>
                        <TableCell className={cn(TD, 'text-right tabular-nums border-l border-slate-200 text-red-700 font-semibold')}>
                          {!esEntrada && salida ? fmtQty(salida) : '-'}
                        </TableCell>
                        <TableCell className={cn(TD, 'text-right tabular-nums text-slate-600 whitespace-nowrap')}>
                          {!esEntrada && salida ? `RD$ ${fmtNumber(costoCU)}` : '-'}
                        </TableCell>
                        <TableCell className={cn(TD, 'text-right tabular-nums font-bold text-red-700 whitespace-nowrap')}>
                          {!esEntrada && salida ? `RD$ ${fmtNumber(costoTotal)}` : '-'}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
              {!loading && movimientos.length > 0 && (
                <TableFooter className="sticky bottom-0 bg-slate-800">
                  <TableRow className="hover:bg-slate-800">
                    <TableCell colSpan={4} className={cn(TD, 'text-right font-black uppercase tracking-wide text-white')}>
                      Total General
                    </TableCell>
                    <TableCell className={cn(TD, 'text-right tabular-nums border-l border-slate-600 font-black text-emerald-300')}>
                      {fmtQty(resumen.entradas)}
                    </TableCell>
                    <TableCell />
                    <TableCell className={cn(TD, 'text-right tabular-nums font-black text-emerald-300 whitespace-nowrap')}>
                      RD$ {fmtNumber(resumen.valorEntradas)}
                    </TableCell>
                    <TableCell className={cn(TD, 'text-right tabular-nums border-l border-slate-600 font-black text-red-300')}>
                      {fmtQty(resumen.salidas)}
                    </TableCell>
                    <TableCell />
                    <TableCell className={cn(TD, 'text-right tabular-nums font-black text-red-300 whitespace-nowrap')}>
                      RD$ {fmtNumber(resumen.valorSalidas)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          </div>
        </div>
      </motion.div>

      {menu && (
        <div
          className="fixed z-[100] min-w-[240px] rounded-md border border-slate-200 bg-white py-1 text-sm shadow-xl"
          style={{ left: Math.min(menu.x, window.innerWidth - 260), top: Math.min(menu.y, window.innerHeight - 130) }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="px-3 py-1 text-[11px] font-semibold uppercase text-slate-400">
            {cleanDoc(menu.mov.referencia_doc)}{menu.mov.empresaOrigen ? ` · ${menu.mov.empresaOrigen}` : ''}
          </div>
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-100 disabled:opacity-50"
            disabled={imprimiendo}
            onClick={() => reimprimirMovimiento(menu.mov)}
          >
            <Printer className="h-4 w-4" />
            Reimprimir movimiento original
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-100 disabled:opacity-50"
            disabled={imprimiendo}
            onClick={() => reimprimirDocumentoSiif(menu.mov)}
          >
            <FileText className="h-4 w-4" />
            Reimprimir documento del SiiF
          </button>
        </div>
      )}
    </>
  );
};

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const tituloMovimiento = (ref) => {
  const r = String(ref || '').toUpperCase().replace(/^.*·\s*/, '');
  if (/^(CM-|COMPRA-)/.test(r)) return 'COMPRA DE MERCANCÍAS';
  if (/^FT-/.test(r)) return 'FACTURA · SALIDA DE INVENTARIO';
  if (/^(EN-|ENTRADA-)/.test(r)) return 'ENTRADA DE MERCANCÍAS';
  if (/^(SA-|SALIDA-)/.test(r)) return 'SALIDA DE MERCANCÍAS';
  if (/^(DV|DEV)/.test(r)) return 'DEVOLUCIÓN';
  return 'TRANSACCIÓN DE INVENTARIO';
};

// Hoja imprimible del movimiento (una ventana nueva + imprimir del navegador).
const htmlMovimiento = (lineas, empresaActual) => {
  const l0 = lineas[0];
  const empresaNombre = l0.empresa || empresaActual?.nombre || '';
  const suplidores = [...new Set(lineas.map((l) => l.suplidor).filter(Boolean))];
  const total = lineas.reduce((s, l) => s + Math.abs(Number(l.cantidad || 0)) * Number(l.costo_unitario || 0), 0);
  const filas = lineas.map((l) => {
    const cant = Math.abs(Number(l.cantidad || 0));
    const costo = Number(l.costo_unitario || 0);
    const datosMoto = [
      l.chasis && `Chasis <b>${esc(l.chasis)}</b>`,
      l.motor && `Motor ${esc(l.motor)}`,
      l.color && `Color ${esc(l.color)}`,
      l.anio && `Año ${esc(l.anio)}`,
    ].filter(Boolean).join(' · ');
    return `<tr>
      <td>${esc(l.codigo)}</td>
      <td>${esc(l.descripcion)}${datosMoto ? `<div class="moto">${datosMoto}</div>` : ''}</td>
      <td class="n">${fmtQty(cant)}</td>
      <td class="n">${fmtNumber(costo)}</td>
      <td class="n">${fmtNumber(cant * costo)}</td>
    </tr>`;
  }).join('');
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<title>${esc(cleanDoc(l0.referencia_doc))}</title>
<style>
  body { font-family: Arial, sans-serif; font-size: 12px; color: #111; margin: 24px; }
  .cab { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 8px; }
  h1 { font-size: 18px; margin: 0; } h2 { font-size: 13px; margin: 4px 0 0; font-weight: normal; }
  .meta { text-align: right; line-height: 1.5; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th { text-align: left; border-bottom: 1px solid #111; padding: 4px; font-size: 11px; }
  td { border-bottom: 1px solid #ddd; padding: 5px 4px; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; }
  .moto { color: #444; font-size: 11px; margin-top: 2px; }
  tfoot td { border-top: 2px solid #111; border-bottom: none; font-weight: bold; }
  .nota { margin-top: 18px; color: #666; font-size: 10px; }
</style></head><body>
<div class="cab">
  <div><h1>${esc(empresaNombre)}</h1><h2>${esc(tituloMovimiento(l0.referencia_doc))}</h2>
    ${suplidores.length ? `<div style="margin-top:6px">Suplidor: <b>${esc(suplidores.join(', '))}</b></div>` : ''}</div>
  <div class="meta">Número: <b>${esc(cleanDoc(l0.referencia_doc))}</b><br>Fecha: ${esc(formatFechaDMY(diaDelMovimiento(l0.fecha)))}<br>Tipo: ${esc(l0.tipo)}</div>
</div>
<table>
  <thead><tr><th>Código</th><th>Descripción</th><th class="n">Cant.</th><th class="n">Costo c/u</th><th class="n">Total</th></tr></thead>
  <tbody>${filas}</tbody>
  <tfoot><tr><td colspan="4" class="n">TOTAL (${lineas.length} línea${lineas.length === 1 ? '' : 's'})</td><td class="n">RD$ ${fmtNumber(total)}</td></tr></tfoot>
</table>
<div class="nota">Reimpresión del movimiento de inventario (a costo). Generado por MotoFlow el ${esc(new Date().toLocaleString('es-DO'))}.</div>
</body></html>`;
};

const TITULO_SIIF = {
  FT: 'FACTURA', CM: 'COMPRA DE MERCANCÍAS', EN: 'ENTRADA DE MERCANCÍAS',
  SA: 'SALIDA DE MERCANCÍAS', DV: 'DEVOLUCIÓN DE CLIENTE', DM: 'DEVOLUCIÓN A SUPLIDOR',
};

const htmlDocumentoSiif = (doc, empresaNombre) => {
  const esVenta = ['FT', 'DV'].includes(doc.tipo);
  const lineas = Array.isArray(doc.lineas) ? doc.lineas : [];
  let sumaLineas = 0;
  const filas = lineas.map((l) => {
    const cant = Number(l.cantidad || 0);
    const pu = esVenta ? Number(l.precio || 0) : Number(l.costo || l.precio || 0);
    const desc = Number(l.pdescuento || 0);
    const importe = cant * pu * (1 - desc / 100);
    sumaLineas += importe;
    return `<tr>
      <td>${esc(l.codigo)}</td>
      <td>${esc(l.descripcion)}${pareceChasis(l.codigo) ? `<div class="moto">Chasis <b>${esc(l.codigo)}</b></div>` : ''}${l.seriales ? `<div class="moto">${esc(l.seriales)}</div>` : ''}</td>
      <td class="n">${fmtQty(cant)}</td>
      <td class="n">${fmtNumber(pu)}</td>
      <td class="n">${desc ? `${fmtQty(desc)}%` : '0.00'}</td>
      <td class="n">${fmtQty(Number(l.pitbis || 0))}%</td>
      <td class="n">${fmtNumber(importe)}</td>
    </tr>`;
  }).join('');
  const total = doc.total != null ? Number(doc.total) : sumaLineas;
  const tercero = esVenta
    ? `<div>Cliente: <b>${esc(doc.cliente_codigo || '')}</b> ${esc(doc.cliente_nombre || '')}</div>${doc.cliente_rnc ? `<div>RNC/Cédula: ${esc(doc.cliente_rnc)}</div>` : ''}`
    : doc.suplidor_nombre || doc.suplidor_codigo
      ? `<div>Suplidor: <b>${esc(doc.suplidor_codigo || '')}</b> ${esc(doc.suplidor_nombre || '')}</div>${doc.suplidor_rnc ? `<div>RNC: ${esc(doc.suplidor_rnc)}</div>` : ''}`
      : '';
  const fila = (k, v) => (v == null ? '' : `<tr><td>${k}</td><td class="n">${fmtNumber(v)}</td></tr>`);
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<title>${esc(doc.referencia_doc)}</title>
<style>
  body { font-family: Arial, sans-serif; font-size: 12px; color: #111; margin: 24px; }
  .cab { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 8px; }
  h1 { font-size: 18px; margin: 0; } h2 { font-size: 13px; margin: 4px 0 0; }
  .meta { text-align: right; line-height: 1.5; }
  .terc { margin-top: 10px; line-height: 1.5; }
  table.l { width: 100%; border-collapse: collapse; margin-top: 12px; }
  table.l th { text-align: left; border-bottom: 1px solid #111; padding: 4px; font-size: 11px; }
  table.l td { border-bottom: 1px solid #ddd; padding: 5px 4px; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; }
  .moto { color: #444; font-size: 11px; margin-top: 2px; }
  table.t { margin: 12px 0 0 auto; border-collapse: collapse; min-width: 260px; }
  table.t td { padding: 3px 4px; } table.t tr:last-child td { border-top: 2px solid #111; font-weight: bold; font-size: 14px; }
  .nota { margin-top: 18px; color: #666; font-size: 10px; }
</style></head><body>
<div class="cab">
  <div><h1>${esc(empresaNombre)}</h1><h2>${esc(TITULO_SIIF[doc.tipo] || 'DOCUMENTO')}${doc.condicion ? ` · ${esc(doc.condicion)}` : ''}</h2></div>
  <div class="meta">
    Número: <b>${esc(doc.referencia_doc)}</b><br>
    Fecha: ${esc(formatFechaDMY(doc.fecha))}${doc.hora ? ` ${esc(doc.hora)}` : ''}<br>
    ${doc.ncf ? `NCF: <b>${esc(doc.ncf)}</b><br>` : ''}
    ${doc.factura_suplidor ? `Referencia: ${esc(doc.factura_suplidor)}<br>` : ''}
  </div>
</div>
<div class="terc">${tercero}${doc.descripcion ? `<div>${esc(doc.descripcion)}</div>` : ''}</div>
<table class="l">
  <thead><tr><th>Código</th><th>Descripción</th><th class="n">Cant.</th><th class="n">${esVenta ? 'Precio' : 'Costo'}</th><th class="n">Desc.</th><th class="n">ITBIS</th><th class="n">Total</th></tr></thead>
  <tbody>${filas}</tbody>
</table>
<table class="t">
  ${fila('Exento', doc.exento)}${fila('Gravado', doc.gravado)}${Number(doc.descuento) ? fila('Descuento', doc.descuento) : ''}${fila('ITBIS', doc.itbis)}
  <tr><td>TOTAL</td><td class="n">RD$ ${fmtNumber(total)}</td></tr>
</table>
<div class="nota">Reimpresión de un documento del SiiF (sistema anterior)${doc.usuario ? ` · usuario ${esc(doc.usuario)}` : ''}${doc.caja ? ` · caja ${esc(doc.caja)}` : ''}. Generado por MotoFlow el ${esc(new Date().toLocaleString('es-DO'))}.</div>
</body></html>`;
};

const metricTones = {
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  slate: 'bg-white text-slate-700 border-slate-200',
};

const ProductSearchSelect = ({
  value,
  selectedProducto,
  suplidorId,
  onChange,
  placeholder,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState([]);
  const rootRef = useRef(null);
  const inputRef = useRef(null);

  const selectedLabel = selectedProducto
    ? `${selectedProducto.codigo || 'S/C'} - ${selectedProducto.descripcion || 'Sin descripcion'}`
    : placeholder;

  const searchProducts = useCallback(async (term) => {
    setLoading(true);
    try {
      const text = limpiarTermino(term);
      const limit = text ? 30 : 20;

      // Sin texto solo activas; buscando, también las inactivas: una moto
      // vendida hace años se consulta por su chasis igual que en el SiiF.
      const applyBaseFilters = (queryBuilder) => {
        let q = text ? queryBuilder : queryBuilder.eq('activo', true);
        if (suplidorId && suplidorId !== 'all') q = q.eq('suplidor_id', suplidorId);
        return q;
      };

      let byCode = applyBaseFilters(
        supabase
          .from('productos')
          .select(CAMPOS_PRODUCTO)
          .order('activo', { ascending: false })
          .order('codigo', { ascending: true })
          .limit(limit)
      );

      byCode = text
        ? byCode.or(['codigo', 'chasis', 'motor', 'referencia'].map((c) => `${c}.ilike.%${text}%`).join(','))
        : byCode;
      const { data: codeData, error: codeError } = await byCode;
      if (codeError) throw codeError;

      let merged = codeData || [];
      if (text && merged.length < limit) {
        const remaining = limit - merged.length;
        const { data: descData, error: descError } = await applyBaseFilters(
          supabase
            .from('productos')
            .select(CAMPOS_PRODUCTO)
            .ilike('descripcion', `%${text}%`)
            .order('activo', { ascending: false })
            .order('codigo', { ascending: true })
            .limit(remaining)
        );
        if (descError) throw descError;

        const seen = new Set(merged.map((item) => String(item.id)));
        merged = [
          ...merged,
          ...(descData || []).filter((item) => !seen.has(String(item.id))),
        ];
      }

      setOptions(merged);
    } catch (error) {
      console.error('[MovimientoMercancias] producto search:', error);
      setOptions([]);
    } finally {
      setLoading(false);
    }
  }, [suplidorId]);

  const openMenu = () => {
    if (disabled) return;
    setOpen(true);
    setQuery('');
    searchProducts('');
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const closeMenu = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const timeout = setTimeout(() => searchProducts(query), 250);
    return () => clearTimeout(timeout);
  }, [open, query, searchProducts]);

  useEffect(() => {
    if (!open) return undefined;
    const handleClick = (event) => {
      if (!rootRef.current?.contains(event.target)) closeMenu();
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [closeMenu, open]);

  const handleSelect = (producto) => {
    onChange(producto.id, producto);
    closeMenu();
  };

  const clearValue = (event) => {
    event.stopPropagation();
    onChange('', null);
    setOptions([]);
    setQuery('');
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className={cn(
          'w-full inline-flex items-center justify-between h-11 rounded-md border px-3 text-left bg-white',
          disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:bg-slate-50',
        )}
        onClick={() => (open ? closeMenu() : openMenu())}
        disabled={disabled}
      >
        <span className={cn('truncate', !value && 'text-slate-400')}>{selectedLabel}</span>
        <span className="ml-2 flex items-center gap-2 text-slate-400">
          {value ? (
            <span role="button" tabIndex={0} title="Limpiar mercancía" onClick={clearValue}>
              x
            </span>
          ) : null}
          <span className={cn('transition-transform', open && 'rotate-180')}>⌃</span>
        </span>
      </button>

      {open && (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-white shadow-lg">
          <div className="p-2 border-b">
            <Input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Código, chasis, motor o descripción..."
              className="h-9"
            />
          </div>

          <div className="max-h-64 overflow-auto py-1">
            {loading ? (
              <div className="px-3 py-3 text-sm text-slate-500 flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Buscando mercancías...
              </div>
            ) : options.length === 0 ? (
              <div className="px-3 py-3 text-sm text-slate-500">Sin resultados</div>
            ) : (
              options.map((producto) => (
                <button
                  key={producto.id}
                  type="button"
                  className="w-full px-3 py-2 text-left hover:bg-slate-50"
                  onClick={() => handleSelect(producto)}
                >
                  <div className="font-bold text-sm text-slate-800">{producto.codigo || 'S/C'}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {producto.descripcion || 'Sin descripcion'}
                    {producto.activo === false && <span className="ml-1 font-semibold text-slate-400">(inactiva)</span>}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const Metric = ({ title, value, detail, tone, icon: Icon }) => (
  <div className={cn('rounded-lg border p-3', metricTones[tone] || metricTones.slate)}>
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-black uppercase tracking-wide">{title}</span>
      <Icon className="h-4 w-4 shrink-0" />
    </div>
    <div className="mt-1 text-2xl font-black tabular-nums">{value}</div>
    <div className="mt-0.5 text-[11px] opacity-80 truncate">{detail}</div>
  </div>
);

export default MovimientoMercanciasPage;
