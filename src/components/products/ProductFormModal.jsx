import React, { useState, useEffect, useCallback, useRef } from 'react';
import { tieneModulo } from '@/lib/modulos';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ColoresProducto from '@/components/products/ColoresProducto';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useCatalogData } from '@/hooks/useSupabase';
import { useAuth } from '@/contexts/SupabaseAuthContext';

import ProductBasicInfo from './form/ProductBasicInfo';
import ProductPlaceholderTab from './form/ProductPlaceholderTab';
import ProductEcommerceTab from './form/ProductEcommerceTab';
import PresentationsTab from './PresentationsTab';

const initialFormData = {
  id: null,
  codigo: '',
  referencia: '',
  descripcion: '',
  precio: 0,
  costo: 0,
  ubicacion: '',
  tipo_id: null,
  marca_id: null,
  modelos_ids: [],
  medida: '',
  suplidor_id: null,
  garantia_meses: 0,
  itbis_pct: 0.18,
  min_stock: 0,
  max_stock: 0,
  imagen_url: '',
  activo: true,
  existencia: 0,
  stock_mode: 'auto',
  chasis: '',
  motor: '',
  color: '',
  anio: '',
  condicion: 'NUEVA',
  placa: '',
  matricula: false,
  // Ecommerce fields
  ecommerce_visible: false,
  ecommerce_slug: '',
  ecommerce_descripcion: '',
  ecommerce_orden: 0,
  // (27/10/2026) Bien / servicio / inmueble. Ver NaturalezaProducto.jsx
  naturaleza: 'bien',
  servicio_tipo: null,
  datos_inmueble: null,
};

import NaturalezaProducto from '@/components/products/form/NaturalezaProducto';

// Fichas abiertas, la última es la de arriba (una ficha puede abrir un
// buscador y desde ahí otra ficha): solo la de arriba atiende F10/Esc.
const PILA_FICHAS = [];

const ProductFormModal = ({ isOpen, onClose, onSave, product }) => {
  const { toast } = useToast();
  const { tenantId, empresa } = useAuth();
  const hasVehicleFields = tieneModulo(empresa, 'vehiculos');

  // (23/10/2026) La MEDIDA (aro, cadena, batería, caja de bola…) va en su
  // propio campo (sql/productos_medida.sql). Hasta que esa columna exista,
  // ni se enseña ni se manda: guardar un campo que la base no tiene haría
  // fallar el guardado de cualquier producto.
  const [medidaLista, setMedidaLista] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    supabase.from('productos').select('medida').limit(1)
      .then(({ error }) => setMedidaLista(!error), () => setMedidaLista(false));
  }, [isOpen]);

  // (27/10/2026) Bien / servicio / inmueble: igual que la medida, solo si la
  // columna ya existe (sql/tipos_empresa_servicios_inmobiliaria.sql).
  const [naturalezaLista, setNaturalezaLista] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    supabase.from('productos').select('naturaleza').limit(1)
      .then(({ error }) => setNaturalezaLista(!error), () => setNaturalezaLista(false));
  }, [isOpen]);
  const tipoEmpresa = empresa?.tipo_negocio;
  // Lo que se propone al crear: una empresa de servicios vende servicios; una
  // inmobiliaria, inmuebles.
  const naturalezaPorDefecto = tipoEmpresa === 'servicios' ? 'servicio' : tipoEmpresa === 'inmobiliaria' ? 'inmueble' : 'bien';

  // Check if tenant has tienda feature enabled
  const [hasTienda, setHasTienda] = useState(false);
  const [tenantDominio, setTenantDominio] = useState('');
  useEffect(() => {
    if (!tenantId) return;
    supabase
      .from('tenants')
      .select('feat_tienda, dominio')
      .eq('id', tenantId)
      .maybeSingle()
      .then(({ data }) => {
        setHasTienda(!!data?.feat_tienda);
        setTenantDominio(data?.dominio || '');
      });
  }, [tenantId]);
  const { tiposPresentacion, tipos, marcas, modelos, proveedores, ubicaciones, fetchCatalogs } = useCatalogData();

  const createNewPresentation = useCallback(() => ({
    id: `new-${Date.now()}`,
    tipo: 'UND - Unidad',
    cantidad: '1',
    costo: '0.00',
    margen_pct: '0',
    precio1: '0.00',
    precio2: '0.00',
    precio3: '0.00',
    auto_precio2: true,
    auto_precio3: true,
    descuento_pct: '0',
    precio_final: '0.00',
    afecta_ft: true,
    afecta_inv: true
  }), []);

  const [formData, setFormData] = useState(initialFormData);
  const [presentations, setPresentations] = useState(() => [createNewPresentation()]);
  const [isEditing, setIsEditing] = useState(false);
  // Se incrementa cada vez que populateForm reescribe el formData. Sirve
  // para que ProductBasicInfo dispare el auto-cálculo de Mín/Máx incluso
  // cuando el padre re-fetchea el producto y nos sobrescribe los valores.
  const [loadVersion, setLoadVersion] = useState(0);
  // Ya se avisó de que este producto va sin suplidor. Se guarda en una
  // referencia y no en estado porque cambiarlo no tiene que repintar nada, y
  // F10 llama al submit desde un closure viejo que no vería el estado.
  const avisoSinSuplidorRef = useRef(false);

  const populateForm = useCallback(async (p) => {
    console.log("populateForm received object (p):", p);
    setLoadVersion(v => v + 1);
    setFormData({
      id: p.id || null,
      codigo: p.codigo || '',
      referencia: p.referencia || '',
      descripcion: p.descripcion || '',
      precio: p.precio || 0,
      costo: p.costo || 0,
      ubicacion: p.ubicacion ? String(p.ubicacion) : '',
      tipo_id: p.tipo_id?.toString() || (p.tipo?.id ? String(p.tipo.id) : null),
      marca_id: p.marca_id?.toString() || (p.marca?.id ? String(p.marca.id) : null),
      modelos_ids: p.modelos_ids || (p.modelo_id ? [p.modelo_id] : []),
      medida: p.medida || '',
      // Si quien abre la ficha ya trajo la columna se usa; si no, la lee ProductBasicInfo.
      ...(typeof p.solo_por_encargo === 'boolean' && { solo_por_encargo: p.solo_por_encargo }),
      naturaleza: p.naturaleza || 'bien',
      servicio_tipo: p.servicio_tipo || null,
      datos_inmueble: p.datos_inmueble || null,
      suplidor_id: p.suplidor_id?.toString() || (p.suplidor?.id ? String(p.suplidor.id) : null),
      garantia_meses: p.garantia_meses || 0,
      itbis_pct: (p.itbis_pct !== undefined && p.itbis_pct !== null) ? parseFloat(p.itbis_pct) : 0.18,
      min_stock: p.min_stock || 0,
      max_stock: p.max_stock || 0,
      imagen_url: p.imagen_url || '',
      activo: p.activo !== false,
      existencia: p.existencia || 0,
      stock_mode: p.stock_mode || 'auto',
      chasis: p.chasis || '',
      motor: p.motor || '',
      color: p.color || '',
      anio: p.anio || '',
      condicion: p.condicion || 'NUEVA',
      placa: p.placa || '',
      matricula: !!p.matricula,
      // Ecommerce fields
      ecommerce_visible: !!p.ecommerce_visible,
      ecommerce_slug: p.ecommerce_slug || '',
      ecommerce_descripcion: p.ecommerce_descripcion || '',
      ecommerce_orden: p.ecommerce_orden || 0,
    });

    if (p.presentaciones && p.presentaciones.length > 0) {
      setPresentations(p.presentaciones);
    } else if (p.id) {
      const { data: presData, error } = await supabase
        .from('presentaciones')
        .select('*')
        .eq('producto_id', p.id);

      if (error) {
        toast({ variant: 'destructive', title: 'Error', description: 'No se pudieron cargar las presentaciones.' });
        setPresentations([createNewPresentation()]);
      } else if (presData.length > 0) {
        setPresentations(presData);
      } else {
        // Pre-llenar con datos del producto para no mostrar 0.00
        const fallbackPres = createNewPresentation();
        fallbackPres.costo = String(p.costo || 0);
        fallbackPres.precio1 = String(p.precio || 0);
        fallbackPres.precio_final = String(p.precio || 0);
        setPresentations([fallbackPres]);
      }
    } else {
      // Para productos nuevos pre-llenados (ej. desde OCR)
      const initialPres = createNewPresentation();
      if (p.costo) {
        initialPres.costo = String(p.costo);
        initialPres.precio_final = String(p.precio || 0); // Opcional
      }
      setPresentations([initialPres]);
    }
  }, [toast, createNewPresentation]);

  const resetForm = useCallback(() => {
    // Moto nueva: 18%, que es lo que siempre se guardó (antes la pantalla
    // decía 0% pero el guardado lo convertía en 18%). El inmueble va en 0%.
    setFormData({
      ...initialFormData,
      itbis_pct: naturalezaPorDefecto === 'inmueble' ? 0 : 0.18,
      naturaleza: naturalezaPorDefecto,
      servicio_tipo: naturalezaPorDefecto === 'servicio' ? 'profesional' : null,
    });
    setPresentations([createNewPresentation()]);
    setIsEditing(false);
  }, [createNewPresentation, hasVehicleFields, naturalezaPorDefecto]);

  const handleClose = useCallback(() => {
    onClose();
    setTimeout(() => {
      resetForm();
    }, 300);
  }, [onClose, resetForm]);

  useEffect(() => {
    if (isOpen) {
      // Cada producto es una decisión nueva: haber aceptado dejar el
      // anterior sin suplidor no vale para el siguiente.
      avisoSinSuplidorRef.current = false;
      if (product) {
        setIsEditing(!!product.id);
        populateForm(product);
      } else {
        resetForm();
      }
    }
  }, [isOpen, product, populateForm, resetForm]);

  // Si acaba de elegir suplidor, el aviso queda saldado: que no se lo coma
  // un "ya te lo dije" de antes de rellenarlo.
  useEffect(() => {
    if (formData.suplidor_id) avisoSinSuplidorRef.current = false;
  }, [formData.suplidor_id]);


  const handleFetchProductByCode = useCallback(async (codigo) => {
    if (!codigo?.trim()) return;

    try {
      const { data, error } = await supabase
        .from('productos')
        .select(`
          *,
          presentaciones(*)
        `)
        .ilike('codigo', codigo)
        .maybeSingle();

      if (error) {
        throw error;
      }

      if (data) {
        // Fetch current stock
        const { data: stockData } = await supabase.rpc('get_stock_actual', { producto_uuid: data.id });
        const productWithStock = { ...data, existencia: stockData || 0 };

        setIsEditing(true);
        await populateForm(productWithStock);
        toast({
          title: "Producto encontrado",
          description: `Se han cargado los datos del producto ${data.codigo}.`,
        });
      }
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Error de búsqueda',
        description: `No se pudo buscar el producto. ${error.message}`
      });
    }
  }, [toast, populateForm]);

  const handleProductSelect = useCallback(async (selectedProduct) => {
    if (selectedProduct?.id) {
      setIsEditing(true);

      const { data, error } = await supabase
        .from('productos')
        .select('*, presentaciones(*)')
        .eq('id', selectedProduct.id)
        .single();

      if (error) {
        toast({
          variant: 'destructive',
          title: 'Error al cargar detalles',
          description: 'No se pudieron cargar los detalles completos del producto.',
        });
        await populateForm(selectedProduct);
      } else {
        // Fetch current stock
        const { data: stockData } = await supabase.rpc('get_stock_actual', { producto_uuid: data.id });
        const productWithStock = { ...data, existencia: stockData || 0 };

        await populateForm(productWithStock);
        toast({
          title: "Producto cargado",
          description: `Se han cargado los datos del producto ${data.codigo}.`,
        });
      }
    }
  }, [populateForm, toast]);


  const handleSubmit = useCallback((e) => {
    e.preventDefault();

    if (!formData.codigo.trim()) {
      toast({ variant: "destructive", title: "Error de validación", description: "El código es requerido" });
      return;
    }

    if (!formData.descripcion.trim()) {
      toast({ variant: "destructive", title: "Error de validación", description: "La descripción es requerida" });
      return;
    }

    // Sin suplidor, el producto queda invisible para siempre: el cálculo de
    // reposición trabaja POR SUPLIDOR, así que uno sin dueño no se le ocurre
    // a nadie hasta que un cliente lo pide y no hay. Hoy hay 55 así y 23 ya
    // están agotados — y crecían dos por día.
    //
    // NO se bloquea. Estar creando una pieza con el cliente delante y que el
    // sistema te pare a rellenar un campo sería peor que el problema. Se
    // avisa una vez, con la consecuencia dicha, y el segundo guardado pasa
    // igual. Además la mayoría se arregla sola: al digitar la compra, el
    // producto aprende su suplidor (trigger trg_adoptar_suplidor_compra).
    if (!formData.suplidor_id && !avisoSinSuplidorRef.current) {
      avisoSinSuplidorRef.current = true;
      toast({
        variant: 'destructive',
        title: 'Este producto no se va a reponer solo',
        description: 'Sin suplidor no entra en ninguna orden de compra automática. Elige uno — o guarda otra vez para dejarlo así.',
      });
      return;
    }

    const mainPresentation = presentations.find(p => p.afecta_ft) || presentations[0];
    const mainPrice = mainPresentation ? parseFloat(mainPresentation.precio1) : 0;
    const mainCost = mainPresentation ? parseFloat(mainPresentation.costo) : 0;

    const { chasis, motor, color, anio, condicion, placa, matricula, kilometraje,
            ecommerce_visible, ecommerce_slug, ecommerce_descripcion, ecommerce_orden,
            medida, naturaleza, servicio_tipo, datos_inmueble, solo_por_encargo, ...restFormData } = formData;
    const esInmueble = naturaleza === 'inmueble';
    const cleanedData = {
      ...restFormData,
      ...(medidaLista ? { medida: String(medida || '').trim().toUpperCase() || null } : {}),
      ...(naturalezaLista ? {
        naturaleza: naturaleza || 'bien',
        servicio_tipo: naturaleza === 'servicio' ? (servicio_tipo || 'profesional') : null,
        datos_inmueble: esInmueble ? (datos_inmueble || {}) : null,
      } : {}),
      tipo_id: formData.tipo_id || null,
      marca_id: formData.marca_id || null,
      modelos_ids: formData.modelos_ids || [],
      suplidor_id: formData.suplidor_id || null,
      referencia: formData.referencia || null,
      ubicacion: formData.ubicacion || null,
      imagen_url: formData.imagen_url || null,
      precio: mainPrice,
      costo: mainCost,
      garantia_meses: parseInt(formData.garantia_meses) || 0,
      min_stock: parseFloat(formData.min_stock) || 0,
      max_stock: parseFloat(formData.max_stock) || 0,
      // Se guarda lo elegido (0% exento incluido). Solo un valor vacío cae en 18%.
      // El inmueble no lleva ITBIS.
      itbis_pct: esInmueble ? 0
        : (Number.isFinite(parseFloat(formData.itbis_pct)) ? parseFloat(formData.itbis_pct) : 0.18),
      stock_mode: formData.stock_mode || 'auto',
      // Solo si se llegó a leer: si no, se quedaría en false una marca puesta.
      ...(typeof solo_por_encargo === 'boolean' && { solo_por_encargo }),
      ...(hasVehicleFields && {
        chasis: chasis || null,
        motor: motor || null,
        color: color || null,
        anio: anio ? parseInt(anio) : null,
        condicion: condicion || null,
        placa: condicion === 'USADA' ? (placa || null) : null,
        matricula: condicion === 'USADA' ? !!matricula : false,
        kilometraje: kilometraje ? parseInt(kilometraje) : null,
      }),
      // Ecommerce fields — always included, safe defaults
      ecommerce_visible: !!ecommerce_visible,
      ecommerce_slug: ecommerce_visible ? (ecommerce_slug || null) : null,
      ecommerce_descripcion: ecommerce_descripcion || null,
      ecommerce_orden: parseInt(ecommerce_orden) || 0,
    };

    // Clean presentations to ensure numeric values and include new pricing fields
    const cleanedPresentations = presentations.map(p => ({
      ...p,
      cantidad: parseFloat(p.cantidad) || 0,
      costo: parseFloat(p.costo) || 0,
      margen_pct: parseFloat(p.margen_pct) || 0,
      precio1: parseFloat(p.precio1) || 0,
      precio2: parseFloat(p.precio2) || 0,
      precio3: parseFloat(p.precio3) || 0,
      auto_precio2: !!p.auto_precio2,
      auto_precio3: !!p.auto_precio3,
      descuento_pct: parseFloat(p.descuento_pct) || 0,
      precio_final: parseFloat(p.precio_final) || 0,
    }));

    onSave(cleanedData, cleanedPresentations, isEditing);

    // Emitir evento para sincronizar el costo en una compra abierta en pantalla
    // (Caminero Motors: compran en USD, registran el costo manualmente al crear
    // la mercancía, y ese costo debe reflejarse en la compra que tienen abierta).
    if (isEditing && product?.id) {
      window.dispatchEvent(new CustomEvent('producto:costo-actualizado', {
        detail: { producto_id: product.id, costo: mainCost }
      }));
    }
  }, [formData, presentations, hasVehicleFields, isEditing, onSave, toast, product?.id]);

  // Ref para que el listener de teclado no se re-registre en cada keystroke
  const handleSubmitRef = useRef(handleSubmit);
  const handleCloseRef = useRef(handleClose);
  useEffect(() => { handleSubmitRef.current = handleSubmit; }, [handleSubmit]);
  useEffect(() => { handleCloseRef.current = handleClose; }, [handleClose]);

  // (14/12/2026) F10/Ctrl+S/Esc se atienden en CAPTURA y no siguen: la ficha
  // se abre encima de Ventas, Compras, Entradas... que también graban con F10
  // escuchando en window; antes el F10 de la ficha grababa además la factura
  // de abajo. Solo actúa la ficha de ARRIBA (pila) y solo si la tecla viene de
  // ella (o del body): si encima hay otra ventana (un buscador), es de esa.
  const panelRef = useRef(null);
  const idFichaRef = useRef(Symbol('ficha'));
  const handleKeyDown = useCallback((e) => {
    if (PILA_FICHAS[PILA_FICHAS.length - 1] !== idFichaRef.current) return;
    const t = e.target;
    const deLaFicha = panelRef.current?.contains(t) || t === document.body || t === document.documentElement;
    if (!deLaFicha) return;
    if (e.key === 'F10' || (e.ctrlKey && e.key === 's')) {
      e.preventDefault();
      e.stopPropagation();
      handleSubmitRef.current(e);
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      handleCloseRef.current();
    }
  }, []);

  const handleNotImplemented = (feature) => {
    toast({
      title: `🚧 ${feature} no implementado`,
      description: "Esta función aún no está disponible. ¡Puedes solicitarla en tu próximo prompt! 🚀",
    });
  };

  useEffect(() => {
    if (isOpen) {
      const id = idFichaRef.current;
      PILA_FICHAS.push(id);
      window.addEventListener('keydown', handleKeyDown, true);
      // Si el foco quedó afuera (en el menú o el buscador que la abrió), se
      // trae a la ficha: el teclado es de la ventana que se ve arriba.
      const t = setTimeout(() => {
        if (panelRef.current && !panelRef.current.contains(document.activeElement)) panelRef.current.focus();
      }, 50);
      return () => {
        clearTimeout(t);
        window.removeEventListener('keydown', handleKeyDown, true);
        const i = PILA_FICHAS.lastIndexOf(id);
        if (i >= 0) PILA_FICHAS.splice(i, 1);
      };
    }
  }, [isOpen, handleKeyDown]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClose();
          }}
        >
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            key="modal-panel"
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ duration: 0.2, ease: "easeInOut" }}
            className="relative bg-white rounded-lg border-2 border-morla-gold shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-blue-300 border-b border-blue-400 px-4 py-2 flex items-center justify-between flex-shrink-0">
              <h2 className="text-md font-bold text-blue-900 uppercase tracking-wider">Información de la Mercancía</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClose}
                className="text-blue-900 hover:bg-white/20 h-7 w-7 p-0"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="overflow-y-auto flex-grow bg-gray-50/30">
              <form onSubmit={handleSubmit} className="p-2">
                <div className="bg-white border rounded-md shadow-sm p-3 mb-2">
                  {naturalezaLista && (['servicios', 'inmobiliaria'].includes(tipoEmpresa) || (formData.naturaleza && formData.naturaleza !== 'bien')) && (
                    <NaturalezaProducto formData={formData} setFormData={setFormData} />
                  )}
                  <ProductBasicInfo
                    formData={formData}
                    setFormData={setFormData}
                    handleNotImplemented={handleNotImplemented}
                    onCodigoBlur={handleFetchProductByCode}
                    onProductSelect={handleProductSelect}
                    medidaLista={medidaLista}
                    isEditing={isEditing}
                    tipos={tipos}
                    marcas={marcas}
                    modelos={modelos}
                    proveedores={proveedores}
                    ubicaciones={ubicaciones}
                    fetchCatalogs={fetchCatalogs}
                    loadVersion={loadVersion}
                  />
                </div>

                {/* (09/11/2026) Ventanas y aluminio: colores del producto y venta por pies. Solo tipo 'aluminio'. */}
                {tipoEmpresa === 'aluminio' && isEditing && formData.id && (
                  <div className="mb-2"><ColoresProducto productoId={formData.id} /></div>
                )}

                <Tabs defaultValue="presentaciones" className="w-full">
                  <TabsList className={`grid ${hasTienda ? 'grid-cols-4' : 'grid-cols-3'} w-full ${hasTienda ? 'max-w-lg' : 'max-w-md'} h-9`}>
                    <TabsTrigger value="presentaciones" className="text-xs">1. Presentación</TabsTrigger>
                    <TabsTrigger value="componentes" className="text-xs">2. Componentes/Produccion</TabsTrigger>
                    <TabsTrigger value="contabilidad" className="text-xs">3. Contabilidad</TabsTrigger>
                    {hasTienda && (
                      <TabsTrigger value="tienda" className="text-xs">4. Tienda 🛒</TabsTrigger>
                    )}
                  </TabsList>

                  <div className="mt-2 bg-white border rounded-md shadow-sm p-3 min-h-[140px]">
                    <TabsContent value="presentaciones" className="m-0 border-0 p-0 shadow-none">
                      <PresentationsTab
                        presentations={presentations}
                        setPresentations={setPresentations}
                        tiposPresentacion={tiposPresentacion}
                        onNotImplemented={handleNotImplemented}
                        itbisPct={formData.itbis_pct}
                        precio2DescuentoPct={empresa?.precio2_descuento_pct ?? 10}
                        precio3DescuentoPct={empresa?.precio3_descuento_pct ?? 15}
                      />
                    </TabsContent>

                    <TabsContent value="componentes" className="m-0 border-0 p-0 shadow-none">
                      <ProductPlaceholderTab
                        title="🚧 Tabla de componentes no implementada"
                        message="¡Puedes solicitarla en tu próximo prompt! 🚀"
                      />
                    </TabsContent>

                    <TabsContent value="contabilidad" className="m-0 border-0 p-0 shadow-none">
                      <ProductPlaceholderTab
                        title="🚧 Cuentas contables no implementadas"
                        message="¡Puedes solicitarlas en tu próximo prompt! 🚀"
                      />
                    </TabsContent>

                    {hasTienda && (
                      <TabsContent value="tienda" className="m-0 border-0 p-0 shadow-none">
                        <ProductEcommerceTab
                          formData={formData}
                          setFormData={setFormData}
                          tenantDominio={tenantDominio}
                        />
                      </TabsContent>
                    )}
                  </div>
                </Tabs>
              </form>
            </div>

            <div className="border-t bg-gray-100 px-4 py-2 flex justify-end gap-3 flex-shrink-0">
              <Button
                id="btn-grabar-producto"
                onClick={handleSubmit}
                className="bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 shadow-sm px-8"
              >
                F10 - Grabar
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleClose}
                className="bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 shadow-sm px-8"
              >
                ESC - Salir
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default ProductFormModal;
