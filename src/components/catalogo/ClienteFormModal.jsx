import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader2, Printer } from 'lucide-react';
import { imprimirDatosCliente } from '@/lib/printDatosCliente';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from '@/components/ui/textarea';
import { problemaDocFiscal } from '@/lib/docFiscal';
import { esDelDocumento, mezclarCliente, usaFichaCompleta } from '@/lib/clienteDesdeSolicitud';

// Ficha extendida (formulario fisico "DATOS DE CLIENTE") — empresas dealer y financieras.
const emptyFicha = () => ({
  apodo: '',
  // Direccion desglosada
  numero: '',
  barrio: '',
  ciudad: '',
  casa_propia: false,
  color_casa: '',
  apartamento: '',
  cerca_de: '',
  telefono_casa: '',
  // Trabajo
  cargo: '',
  lugar_trabajo: '',
  lugar_trabajo_tel: '',
  nombre_jefe: '',
  direccion_trabajo: '',
  telefono_trabajo: '',
  // Conyuge / familia
  conyuge_nombre: '',
  conyuge_tel: '',
  papa_nombre: '',
  papa_tel: '',
  papa_direccion: '',
  mama_nombre: '',
  mama_tel: '',
  mama_direccion: '',
  // Referencias
  ref1_nombre: '',
  ref1_tel: '',
  ref1_direccion: '',
  ref2_nombre: '',
  ref2_tel: '',
  ref2_direccion: '',
  // Otros
  observaciones: '',
});

const ClienteFormModal = ({ cliente, isOpen, onClose, prefill }) => {
  const { toast } = useToast();
  const { empresa } = useAuth();
  // (30/11/2026) Toda empresa financiera usa la ficha completa, no solo las dealer.
  const isDealer = usaFichaCompleta(empresa);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Cliente existente detectado al teclear el código (para cargar sus datos y
  // actualizarlo en vez de crear un duplicado).
  const [matchedId, setMatchedId] = useState(null);
  const [formData, setFormData] = useState({
    // Personal Info
    codigo: '',
    nombre: '',
    rnc: '',
    telefono: '',
    email: '',
    logo_url: '',
    direccion: '',
    activo: true,
    // Credit Info
    autorizar_credito: false,
    limite_credito: 0,
    dias_credito: 0,
    mora_pct: 0,
    generar_mora: true, // cotejo "Generar Cargos por Atrasos (MORA)?"
    agente_retencion: false,
    tipo_ncf: '02', // Consumidor Final
    precio_nivel: 1,
  });
  const showMora = isDealer || !!empresa?.feat_financiera;
  // (27/10/2026) Empresas de servicios e inmobiliarias: el cliente empresa
  // que retiene ITBIS/ISR al pagar. Ver sql/tipos_empresa_servicios_inmobiliaria.sql
  const showRetencion = ['servicios', 'inmobiliaria'].includes(empresa?.tipo_negocio);
  const [ficha, setFicha] = useState(emptyFicha());
  const [activeTab, setActiveTab] = useState('personal');

  // Orden de las pestañas (el flujo "Siguiente" las recorre en este orden)
  const tabOrder = isDealer ? ['personal', 'dealer', 'credito'] : ['personal', 'credito'];
  const currentTabIndex = tabOrder.indexOf(activeTab);
  const isLastTab = currentTabIndex >= tabOrder.length - 1;

  useEffect(() => {
    if (isOpen) {
      setActiveTab('personal');
      setMatchedId(null);
      // Editar (cliente), o crear con lo que venga de la Solicitud / Carta de
      // Ruta (prefill). Con los dos: lo guardado manda y el prefill llena lo vacío.
      const { datos, ficha: f } = mezclarCliente(cliente, prefill);
      setFormData(datos);
      // Mezcla con la ficha vacia para garantizar todas las llaves
      setFicha({ ...emptyFicha(), ...f });
    }
  }, [cliente, isOpen, prefill]);

  // Al CREAR: si el código tecleado coincide EXACTO con un cliente existente
  // (de esta empresa, vía RLS), carga sus datos para no llenar el formulario en
  // balde; al guardar se actualiza ese cliente en vez de crear un duplicado.
  useEffect(() => {
    if (!isOpen || cliente) return; // solo en modo crear
    const codigo = String(formData.codigo || '').trim();
    if (!codigo) { setMatchedId(null); return; }
    let cancel = false;
    const timer = setTimeout(async () => {
      const { data, error } = await supabase
        .from('clientes')
        .select('*')
        .eq('codigo', codigo)
        .limit(1);
      if (cancel) return;
      const row = data && data[0];
      if (error || !row) { setMatchedId(null); return; }
      setMatchedId(row.id);
      // El prefill solo si es de ESTA persona (no si se tecleó el código de otra).
      const suyo = esDelDocumento(row, prefill?.rnc);
      const { datos, ficha: f } = mezclarCliente(row, suyo ? prefill : null);
      setFormData(datos);
      setFicha({ ...emptyFicha(), ...f });
      toast({
        title: 'Cliente existente',
        description: `Se cargaron los datos de "${row.nombre}". Al guardar se actualizarán.`,
      });
    }, 450);
    return () => { cancel = true; clearTimeout(timer); };
  }, [formData.codigo, isOpen, cliente, prefill]);

  const handleChange = (e) => {
    const { name, value, type } = e.target;
    const parsedValue = type === 'number' ? parseFloat(value) || 0 : value;
    setFormData((prev) => ({ ...prev, [name]: parsedValue }));
  };

  const handleCheckedChange = (name, checked) => {
    setFormData((prev) => ({ ...prev, [name]: checked }));
  };

  const handleSelectChange = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleFicha = (e) => {
    const { name, value } = e.target;
    setFicha((prev) => ({ ...prev, [name]: value }));
  };

  const handleFichaChecked = (name, checked) => {
    setFicha((prev) => ({ ...prev, [name]: checked }));
  };

  // (02/12/2026) Ficha con el aspecto de la hoja de papel «DATOS DE CLIENTE»:
  // mismo orden, mismas etiquetas, renglones con raya. Funciones (no
  // componentes) para que el input no se remonte y pierda el foco.
  const RAYA = 'h-8 w-full min-w-[3rem] flex-1 border-0 border-b border-slate-400 bg-transparent px-1 text-sm text-slate-900 outline-none focus:border-b-2 focus:border-blue-600';
  const hCampo = (etiqueta, name, { de = 'ficha', grow = 1, ...props } = {}) => {
    const datos = de === 'ficha' ? ficha : formData;
    return (
      <label key={name} className="flex min-w-0 items-end gap-2" style={{ flex: `${grow} 1 0%` }}>
        <span className="whitespace-nowrap pb-1 text-[11px] font-bold uppercase tracking-wide text-slate-700">{etiqueta}</span>
        <input name={name} value={datos[name] ?? ''} onChange={de === 'ficha' ? handleFicha : handleChange} className={RAYA} {...props} />
      </label>
    );
  };
  const hFila = (...celdas) => <div className="flex flex-wrap items-end gap-x-5 gap-y-3">{celdas}</div>;
  const hHoja = (children, titulo = 'DATOS DE CLIENTE') => (
    <div className="space-y-4 rounded-md border border-slate-300 bg-white px-5 py-4 shadow-sm">
      <div className="text-center text-sm font-bold tracking-wide text-slate-800 underline underline-offset-4">{titulo}</div>
      {children}
    </div>
  );

  // Campos obligatorios (todos en la pestaña "Información Personal")
  const validatePersonal = () => {
    const missing = [];
    if (!String(formData.codigo || '').trim()) missing.push('Código');
    if (!String(formData.nombre || '').trim()) missing.push('Nombre/Razón Social');
    if (!String(formData.rnc || '').trim()) missing.push('RNC/Cédula');
    if (!String(formData.telefono || '').trim()) missing.push('Teléfono / Celular');
    if (missing.length) {
      setActiveTab('personal');
      toast({
        title: 'Faltan datos obligatorios',
        description: `Completa: ${missing.join(', ')}.`,
        variant: 'destructive',
      });
      return false;
    }
    return true;
  };

  // Crédito fiscal (y especial/gubernamental) exige un RNC de 9 dígitos o una
  // cédula de 11; si no, la factura electrónica sale como consumo. Se avisa al
  // guardar (no bloquea: un cliente viejo con el dato malo se puede seguir
  // editando, por ejemplo el teléfono).
  const confirmarDocFiscal = () => {
    const problema = problemaDocFiscal(formData.rnc, formData.tipo_ncf);
    if (!problema) return true;
    return window.confirm(`${problema}\n\nCon el tipo de comprobante "Crédito Fiscal" (o especial/gubernamental) hace falta un RNC o cédula válido; si no, la factura electrónica sale como consumo.\n\nCancelar = corregir el RNC (pestaña Información Personal) o cambiar el Tipo NCF a 02 - Consumo.\nAceptar = guardar así.`);
  };

  // Evita que Enter cierre/envíe el formulario desde un input
  // (en textarea Enter sigue funcionando para saltar de línea).
  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
      e.preventDefault();
    }
  };

  const handleNext = () => {
    if (activeTab === 'personal' && !validatePersonal()) return;
    setActiveTab(tabOrder[currentTabIndex + 1]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Blindaje: si el submit se dispara SIN estar en la última pestaña
    // (p.ej. el botón "Siguiente" que React convierte a type=submit al pasar a
    // la última pestaña, o un Enter), avanzamos en vez de guardar/cerrar.
    // Solo se guarda cuando el usuario está en la última pestaña.
    if (!isLastTab) { handleNext(); return; }
    if (!validatePersonal()) return;
    if (!confirmarDocFiscal()) return;
    setIsSubmitting(true);

    const dataToSubmit = {
      ...formData,
      limite_credito: formData.autorizar_credito ? formData.limite_credito : 0,
      dias_credito: formData.autorizar_credito ? formData.dias_credito : 0,
    };
    // mora_pct / generar_mora solo para empresas dealer/financiera (evita romper donde no existe la columna)
    if (!showMora) {
      delete dataToSubmit.mora_pct;
      delete dataToSubmit.generar_mora;
    } else {
      dataToSubmit.mora_pct = parseFloat(formData.mora_pct) || 0;
      dataToSubmit.generar_mora = !!formData.generar_mora;
    }
    if (isDealer) {
      dataToSubmit.ficha_dealer = ficha;
    }
    // Solo donde aplica: en las demás empresas no se manda (no cambia nada).
    if (showRetencion) dataToSubmit.agente_retencion = !!formData.agente_retencion;
    else delete dataToSubmit.agente_retencion;

    // Actualiza si es edición (prop cliente) o si el código coincidió con un
    // cliente existente al teclearlo (matchedId). Si no, inserta uno nuevo.
    const targetId = cliente?.id || matchedId;
    let result;
    if (targetId) {
      result = await supabase.from('clientes').update(dataToSubmit).eq('id', targetId).select();
    } else {
      result = await supabase.from('clientes').insert(dataToSubmit).select();
    }

    // Sin error y sin filas = no se guardó nada (lo borraron o cambió la empresa).
    const error = result.error
      || (result.data?.length ? null : { message: 'No se guardó: el cliente ya no está en esta empresa. Recarga e intenta de nuevo.' });

    if (error) {
      let msg = error.message;
      if (msg.includes('clientes_rnc_key') || msg.includes('clientes_rnc_unique')) {
        msg = 'Ya existe un cliente con ese RNC/Cédula.';
      } else if (msg.includes('clientes_codigo_key') || msg.includes('unique') && msg.includes('codigo')) {
        msg = 'Ya existe un cliente con ese código.';
      } else if (msg.includes('duplicate key')) {
        msg = 'Ya existe un registro con esos datos. Verifique el código o RNC.';
      }
      toast({
        title: 'Error al guardar cliente',
        description: msg,
        variant: 'destructive',
      });
    } else {
      toast({
        title: 'Éxito',
        description: `Cliente ${targetId ? 'actualizado' : 'creado'} correctamente.`,
      });
      // true = guardado (refrescar); el segundo es el cliente como quedó.
      onClose(true, result.data?.[0] || null);
    }
    setIsSubmitting(false);
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className={`${isDealer ? 'max-w-3xl' : 'max-w-2xl'} max-h-[90vh] overflow-y-auto`}>
        <DialogHeader>
          <DialogTitle>{(cliente || matchedId) ? 'Editar Cliente' : 'Crear Cliente'}</DialogTitle>
          <DialogDescription>
            {(cliente || matchedId) ? 'Actualiza la información de este cliente.' : 'Crea un nuevo cliente en el sistema.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} onKeyDown={handleKeyDown}>
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className={`grid w-full ${isDealer ? 'grid-cols-3' : 'grid-cols-2'}`}>
              <TabsTrigger value="personal">Información Personal</TabsTrigger>
              {isDealer && <TabsTrigger value="dealer">Trabajo y Referencias</TabsTrigger>}
              <TabsTrigger value="credito">Crédito y Facturación</TabsTrigger>
            </TabsList>
            <TabsContent value="personal" className="py-4 space-y-4">
              {matchedId && !cliente && (
                <div className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
                  Ya existe un cliente con ese código: se cargaron sus datos. Al guardar se <b>actualizará</b> (no se crea duplicado).
                </div>
              )}
              {isDealer ? (
                <>
                  {hHoja(<>
                    {hFila(
                      hCampo('Código', 'codigo', { de: 'datos', grow: 0.6, maxLength: 14, placeholder: 'Ej: C001' }),
                      hCampo('Nombre y apellidos', 'nombre', { de: 'datos', grow: 2.2, required: true }),
                    )}
                    {hFila(
                      hCampo('Apodo', 'apodo', { grow: 1 }),
                      hCampo('Cédula de identidad', 'rnc', { de: 'datos', grow: 1.3, maxLength: 14 }),
                    )}
                    {hFila(hCampo('Calle', 'direccion', { de: 'datos' }))}
                    {hFila(
                      hCampo('Número', 'numero', { grow: 0.5 }),
                      hCampo('Barrio y sector', 'barrio', { grow: 1.4 }),
                    )}
                    {hFila(
                      hCampo('Ciudad', 'ciudad', { grow: 1.4 }),
                      <label key="casa_propia" className="flex shrink-0 items-end gap-2 pb-1 pr-1">
                        <span className="whitespace-nowrap text-[11px] font-bold uppercase tracking-wide text-slate-700">Casa propia</span>
                        <Checkbox checked={!!ficha.casa_propia} onCheckedChange={(checked) => handleFichaChecked('casa_propia', checked)} />
                        <span className="text-xs text-slate-500">{ficha.casa_propia ? 'Sí' : 'No'}</span>
                      </label>,
                    )}
                    {hFila(
                      hCampo('Color casa:', 'color_casa', { grow: 1 }),
                      hCampo('Nombre y color apart.', 'apartamento', { grow: 1.3 }),
                    )}
                    {hFila(hCampo('Cerca de', 'cerca_de'))}
                    {hFila(
                      hCampo('Celular', 'telefono', { de: 'datos', grow: 1 }),
                      hCampo('Teléfono casa', 'telefono_casa', { grow: 1 }),
                    )}
                  </>)}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="email">Email</Label>
                      <Input id="email" name="email" type="email" value={formData.email} onChange={handleChange} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="logo_url">Logo / foto URL</Label>
                      <Input id="logo_url" name="logo_url" value={formData.logo_url} onChange={handleChange} placeholder="https://..." />
                    </div>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="codigo">Código</Label>
                    <Input id="codigo" name="codigo" value={formData.codigo} onChange={handleChange} placeholder="Ej: C001" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="nombre">Nombre/Razón Social</Label>
                    <Input id="nombre" name="nombre" value={formData.nombre} onChange={handleChange} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="rnc">RNC/Cédula</Label>
                    <Input id="rnc" name="rnc" value={formData.rnc} onChange={handleChange} />
                  </div>
                </div>
              )}
              {!isDealer && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="direccion">Dirección (calle)</Label>
                    <Textarea id="direccion" name="direccion" value={formData.direccion} onChange={handleChange} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="telefono">Teléfono / Celular</Label>
                      <Input id="telefono" name="telefono" value={formData.telefono} onChange={handleChange} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="email">Email</Label>
                      <Input id="email" name="email" type="email" value={formData.email} onChange={handleChange} />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="logo_url">Logo / foto URL</Label>
                    <Input id="logo_url" name="logo_url" value={formData.logo_url} onChange={handleChange} placeholder="https://..." />
                  </div>
                </>
              )}
              <div className="flex items-center space-x-2 pt-2">
                <Checkbox id="activo" checked={formData.activo} onCheckedChange={(checked) => handleCheckedChange('activo', checked)} />
                <Label htmlFor="activo">Cliente Activo</Label>
              </div>
            </TabsContent>
            {isDealer && (
              <TabsContent value="dealer" className="py-4 space-y-4">
                {hHoja(<>
                  {hFila(
                    hCampo('Lugar de trabajo', 'lugar_trabajo', { grow: 1.6 }),
                    hCampo('Cargo', 'cargo', { grow: 1 }),
                  )}
                  {hFila(
                    hCampo('Nombre del jefe', 'nombre_jefe', { grow: 1.6 }),
                    hCampo('Tel:', 'lugar_trabajo_tel', { grow: 1 }),
                  )}
                  {hFila(hCampo('Dirección del trabajo', 'direccion_trabajo'))}
                  {hFila(hCampo('Teléfono del trabajo', 'telefono_trabajo'))}
                  {hFila(
                    hCampo('Nombre y tel. de su esposo(a)', 'conyuge_nombre', { grow: 2 }),
                    hCampo('Tel', 'conyuge_tel', { grow: 1 }),
                  )}
                  {hFila(
                    hCampo('Nombre de su papá', 'papa_nombre', { grow: 1.6 }),
                    hCampo('Tel', 'papa_tel', { grow: 1 }),
                  )}
                  {hFila(hCampo('Dirección del papá:', 'papa_direccion'))}
                  {hFila(
                    hCampo('Nombre de mamá:', 'mama_nombre', { grow: 1.6 }),
                    hCampo('Tel', 'mama_tel', { grow: 1 }),
                  )}
                  {hFila(hCampo('Dirección de la mamá:', 'mama_direccion'))}
                  {hFila(
                    hCampo('Nombre de referente', 'ref1_nombre', { grow: 1.6 }),
                    hCampo('Tel', 'ref1_tel', { grow: 1 }),
                  )}
                  {hFila(hCampo('Dirección del referente', 'ref1_direccion'))}
                  {hFila(
                    hCampo('Nombre de referente', 'ref2_nombre', { grow: 1.6 }),
                    hCampo('Tel', 'ref2_tel', { grow: 1 }),
                  )}
                  {hFila(hCampo('Dirección del referente', 'ref2_direccion'))}
                  <label className="block">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">Observaciones</span>
                    <textarea name="observaciones" rows={2} value={ficha.observaciones || ''} onChange={handleFicha}
                      className="mt-1 w-full resize-y border-0 border-b border-slate-400 bg-[repeating-linear-gradient(transparent,transparent_27px,#cbd5e1_28px)] px-1 text-sm leading-7 outline-none focus:border-blue-600" />
                  </label>
                </>, 'DATOS DE CLIENTE (continuación)')}
              </TabsContent>
            )}
            <TabsContent value="credito" className="py-4 space-y-4">
              {prefill?.resumen && (
                <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">
                  <b>Financiamiento:</b> {prefill.resumen}
                  {prefill.autorizar_credito && !formData.autorizar_credito && (
                    <div className="mt-1 font-semibold text-amber-800">Este cliente tiene el crédito apagado: márcalo aquí abajo si procede.</div>
                  )}
                </div>
              )}
              {showRetencion && (
                <div className="flex items-start space-x-2 rounded-md border border-amber-200 bg-amber-50 p-3">
                  <Checkbox id="agente_retencion" checked={!!formData.agente_retencion} onCheckedChange={(checked) => handleCheckedChange('agente_retencion', checked)} />
                  <Label htmlFor="agente_retencion" className="leading-snug">
                    <b>Agente de retención</b> — es una empresa que al pagarnos servicios retiene ITBIS/ISR.
                    Sus facturas de servicios muestran la retención y se cobra el <b>neto</b>.
                  </Label>
                </div>
              )}
              <div className="flex items-center space-x-2">
                <Checkbox id="autorizar_credito" checked={formData.autorizar_credito} onCheckedChange={(checked) => handleCheckedChange('autorizar_credito', checked)} />
                <Label htmlFor="autorizar_credito">Autorizar Crédito</Label>
              </div>
              {formData.autorizar_credito && (
                <div className={`grid ${showMora ? 'grid-cols-3' : 'grid-cols-2'} gap-4 p-4 border rounded-md bg-gray-50`}>
                  <div className="space-y-2">
                    <Label htmlFor="dias_credito">Días de Crédito</Label>
                    <Input id="dias_credito" name="dias_credito" type="number" value={formData.dias_credito} onChange={handleChange} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="limite_credito">Límite de Crédito</Label>
                    <Input id="limite_credito" name="limite_credito" type="number" value={formData.limite_credito} onChange={handleChange} />
                  </div>
                  {showMora && (
                    <div className="space-y-2">
                      <Label htmlFor="mora_pct">Mora % (por mes atraso)</Label>
                      <Input id="mora_pct" name="mora_pct" type="number" step="0.01" placeholder="Ej: 5" value={formData.mora_pct} onChange={handleChange} />
                    </div>
                  )}
                </div>
              )}
              {showMora && (
                <div className="flex items-center space-x-2 px-1">
                  <Checkbox id="generar_mora" checked={formData.generar_mora} onCheckedChange={(checked) => handleCheckedChange('generar_mora', checked)} />
                  <Label htmlFor="generar_mora" className="cursor-pointer">Generar Cargos por Atrasos (MORA)</Label>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="tipo_ncf">Tipo NCF (Comprobante Fiscal)</Label>
                <Select name="tipo_ncf" value={formData.tipo_ncf} onValueChange={(value) => handleSelectChange('tipo_ncf', value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccione un tipo de NCF" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="01">01 - Crédito Fiscal</SelectItem>
                    <SelectItem value="02">02 - Factura de Consumo</SelectItem>
                    <SelectItem value="14">14 - Régimen Especial</SelectItem>
                    <SelectItem value="15">15 - Gubernamental</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="precio_nivel">Nivel de Precio</Label>
                <Select name="precio_nivel" value={String(formData.precio_nivel)} onValueChange={(value) => handleSelectChange('precio_nivel', parseInt(value))}>
                  <SelectTrigger id="precio_nivel">
                    <SelectValue placeholder="Seleccione un nivel" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">Nivel 1 (General)</SelectItem>
                    <SelectItem value="2">Nivel 2 (Precio 2)</SelectItem>
                    <SelectItem value="3">Nivel 3 (Precio 3)</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-gray-500 italic">Determina qué columna de precio se asigna automáticamente al facturar.</p>
              </div>
            </TabsContent>
          </Tabs>
          <DialogFooter className="pt-4">
            {/* (02/12/2026) La hoja de papel «DATOS DE CLIENTE», con lo que hay en pantalla. */}
            {isDealer && (
              <Button type="button" variant="outline" className="sm:mr-auto"
                onClick={() => imprimirDatosCliente({ ...formData, id: cliente?.id || matchedId }, ficha, empresa)}>
                <Printer className="mr-2 h-4 w-4" /> Imprimir datos del cliente
              </Button>
            )}
            <DialogClose asChild>
              <Button type="button" variant="secondary">Cancelar</Button>
            </DialogClose>
            {isLastTab ? (
              // type="button" + onClick (NO type="submit"): así ningún botón del
              // form es submit y el cambio Siguiente->Guardar durante el mismo
              // click no puede disparar un envío accidental que cerraba el modal.
              <Button type="button" onClick={handleSubmit} disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {(cliente || matchedId) ? 'Guardar Cambios' : 'Crear Cliente'}
              </Button>
            ) : (
              <Button type="button" onClick={handleNext}>
                Siguiente
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ClienteFormModal;
