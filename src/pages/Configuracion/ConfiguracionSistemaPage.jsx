import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { limpiarFirmaPNG } from '@/lib/firmaUtils';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Save, Upload, Trash2, Building2, Globe, Phone, Mail, FileText, Coins, Percent, Calendar as CalendarIcon, Image as ImageIcon, Target, Printer, Zap, Download, MessageCircle, Banknote } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import PrinterSettings from '@/components/configuracion/PrinterSettings';
import IntegracionFiscalSettings from '@/components/configuracion/IntegracionFiscalSettings';
import { fmtMontoInput, parseMontoInput } from '@/lib/numberFormat';

// La versión de la extensión sale del manifest, que es lo que de verdad se
// instala en Chrome.
//
// >>> POR QUE NO UNA CONSTANTE A MANO <<<
// (2026-08-19) Aquí había un `'2026-07-08-1'` escrito a mano que servía de
// rompe-caché. Llevaba seis semanas sin tocarse: se reemplazaba el ZIP en el
// servidor y el navegador seguía entregando el de julio, porque la URL no
// había cambiado. Quien "actualizaba" se bajaba lo mismo de siempre y no
// tenía forma de notarlo — la pantalla tampoco enseñaba ninguna versión.
//
// Leyéndola del manifest, la URL cambia sola en cuanto sube la versión.
import extensionManifest from '../../../whatsapp-quote-extension/public/manifest.json';
import omniBetaManifest from '../../../whatsapp-quote-extension/public/manifest.beta.json';
import AdministrarCajas from '@/components/caja/AdministrarCajas';
import { problemaRnc } from '@/lib/rncProblema';

const versionDe = (m) => m?.version_name || m?.version || '?';

// Hoy en hora de Republica Dominicana. Con toISOString() serian las 8 de la
// noche de aqui y ya el dia siguiente alla — el campo aceptaria exactamente
// la fecha futura que deja el Dashboard en blanco.
const hoyISO = new Date().toLocaleDateString('en-CA');
const EXTENSION_VERSION = versionDe(extensionManifest);
const OMNI_BETA_VERSION = versionDe(omniBetaManifest);
const WHATSAPP_EXTENSION_DOWNLOAD_URL = `/downloads/motoflow-whatsapp-extension.zip?v=${EXTENSION_VERSION}`;
const OMNI_BETA_EXTENSION_DOWNLOAD_URL = `/downloads/motoflow-omni-beta-extension.zip?v=${OMNI_BETA_VERSION}`;

const ConfiguracionSistemaPage = () => {
    const { toast } = useToast();
    const { tenantId, refreshPermissions } = useAuth();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [subiendoFirma, setSubiendoFirma] = useState(false);
    const firmaInputRef = useRef(null);
    const [subiendoSello, setSubiendoSello] = useState(false);
    const selloInputRef = useRef(null);
    const fileInputRef = useRef(null);
    const rncCargadoRef = useRef('');   // el RNC como se cargó (solo se revisa si cambia)

    const [formData, setFormData] = useState({
        codigo: '03',
        rnc: '',
        nombre: '',
        direccion1: '',
        direccion2: '',
        email: '',
        telefono: '',
        fax: '',
        slogan: '',
        nota_factura: '',
        moneda_principal: 'DOP - PESOS',
        itbis_pct: 18,
        moneda_precios: 'DOP - PESOS',
        modo_fecha: 1,
        logo_url: '',
        firma_url: '',
        sello_url: '',
        meta_ventas: 150000,
        meta_flujo_neto_mensual: 0,
        incremento_meta_pct: 0,
        intervalo_meta: 'Ninguno',
        fecha_inicio_meta: null,
        tenant_id: null,
        limpiar_ordenes_compra_auto: false,
        modo_limpieza_orden: 'restar',
        formato_factura: 'pos_4inch',
        formato_precio_etiqueta: 'alpha',
        formato_comprobante_pago: 'pdf',
        formato_cierre_caja: 'pos_80mm',
        turnos_caja_dia: 1,
        modo_caja: 'simple',
        formato_compra: 'pos_4inch',
        saldo_inicial_caja: 0,
        caja_historial_desde: '1970-01-01',
        precio2_descuento_pct: 10,
        precio3_descuento_pct: 15,
        margen_minimo_pct: 0,
        tipo_negocio: 'repuestos',
        emisor_persona_fisica: false,
        retencion_itbis_aplica: true,
        isr_retencion_pct: 15,
        isr_retencion_tecnico_pct: 3,
        usa_propina: false,
        itbis_servicios_modo: 'general',
        incluir_existencias_cero_default: true,
        cobranza_hora_corte: '17:50',
        cobranza_buscador_telefono: '',
        financiamiento_tipo: 'propio',
        financiera_tenant_id: null,
        mora_pct_default: 0
    });

    const [financieras, setFinancieras] = useState([]);

    const [originalGoalData, setOriginalGoalData] = useState({
        meta_ventas: 150000,
        incremento_meta_pct: 0,
        intervalo_meta: 'Ninguno'
    });

    const fetchData = useCallback(async () => {
        setLoading(true);
        try {
            const { data, error } = await supabase
                .from('config_empresa')
                .select('*')
                .eq('tenant_id', tenantId)
                .maybeSingle();

            if (error && error.code !== 'PGRST116') throw error;
            if (data) {
                rncCargadoRef.current = data.rnc || '';
                setFormData({
                    codigo: data.codigo || '03',
                    rnc: data.rnc || '',
                    nombre: data.nombre || '',
                    direccion1: data.direccion1 || '',
                    direccion2: data.direccion2 || '',
                    email: data.email || '',
                    telefono: data.telefono || '',
                    fax: data.fax || '',
                    slogan: data.slogan || '',
                    nota_factura: data.nota_factura || '',
                    moneda_principal: data.moneda_principal || 'DOP - PESOS',
                    itbis_pct: data.itbis_pct || 0,
                    moneda_precios: data.moneda_precios || 'DOP - PESOS',
                    modo_fecha: data.modo_fecha || 1,
                    logo_url: data.logo_url || '',
                    firma_url: data.firma_url || '',
                    sello_url: data.sello_url || '',
                    meta_ventas: data.meta_ventas || 150000,
                    meta_flujo_neto_mensual: data.meta_flujo_neto_mensual ?? 0,
                    incremento_meta_pct: data.incremento_meta_pct || 0,
                    intervalo_meta: data.intervalo_meta || 'Ninguno',
                    fecha_inicio_meta: data.fecha_inicio_meta || null,
                    tenant_id: data.tenant_id || tenantId,
                    limpiar_ordenes_compra_auto: false,
                    modo_limpieza_orden: 'restar',
                    formato_factura: data.formato_factura || 'pos_4inch',
                    formato_precio_etiqueta: data.formato_precio_etiqueta || 'alpha',
                    formato_comprobante_pago: data.formato_comprobante_pago || 'pdf',
                    formato_cierre_caja: data.formato_cierre_caja || 'pos_80mm',
                    turnos_caja_dia: data.turnos_caja_dia ?? 1,
                    modo_caja: ['simple', 'apertura', 'varias'].includes(data.modo_caja) ? data.modo_caja : 'simple',
                    formato_compra: data.formato_compra || 'pos_4inch',
                    saldo_inicial_caja: data.saldo_inicial_caja ?? 0,
                    caja_historial_desde: data.caja_historial_desde || '1970-01-01',
                    precio2_descuento_pct: data.precio2_descuento_pct ?? 10,
                    precio3_descuento_pct: data.precio3_descuento_pct ?? 15,
                    margen_minimo_pct: data.margen_minimo_pct ?? 0,
                    tipo_negocio: data.tipo_negocio || 'repuestos',
                    emisor_persona_fisica: !!data.emisor_persona_fisica,
                    retencion_itbis_aplica: data.retencion_itbis_aplica !== false,
                    isr_retencion_pct: data.isr_retencion_pct ?? 15,
                    isr_retencion_tecnico_pct: data.isr_retencion_tecnico_pct ?? 3,
                    usa_propina: !!data.usa_propina,
                    itbis_servicios_modo: data.itbis_servicios_modo === 'por_linea' ? 'por_linea' : 'general',
                    incluir_existencias_cero_default: data.incluir_existencias_cero_default ?? true,
                    cobranza_hora_corte: (data.cobranza_hora_corte || '17:50').slice(0, 5),
                    cobranza_buscador_telefono: data.cobranza_buscador_telefono || '',
                    financiamiento_tipo: data.financiamiento_tipo || 'propio',
                    financiera_tenant_id: data.financiera_tenant_id || null,
                    mora_pct_default: data.mora_pct_default ?? 0
                });
                
                setOriginalGoalData({
                    meta_ventas: data.meta_ventas || 150000,
                    incremento_meta_pct: data.incremento_meta_pct || 0,
                    intervalo_meta: data.intervalo_meta || 'Ninguno'
                });
            }
        } catch (error) {
            console.error('Error fetching config:', error);
            toast({ variant: 'destructive', title: 'Error', description: 'No se pudieron cargar los datos de la empresa.' });
        } finally {
            setLoading(false);
        }
    }, [toast]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    // Lista de empresas financieras (para seleccionar como "tercero")
    useEffect(() => {
        (async () => {
            const { data, error } = await supabase.rpc('get_financiera_tenants');
            if (!error && Array.isArray(data)) setFinancieras(data);
        })();
    }, []);

    const handleInputChange = (e) => {
        const { id, value } = e.target;
        setFormData(prev => ({ ...prev, [id]: value }));
    };

    const handleNumberChange = (e) => {
        const { id, value } = e.target;
        setFormData(prev => ({ ...prev, [id]: parseFloat(value) || 0 }));
    };

    // Campos de DINERO: se muestran con separador de miles (1,234,567) pero en
    // el estado siguen siendo número, que es lo que compara y guarda la página.
    const handleMoneyChange = (e) => {
        const { id, value } = e.target;
        setFormData(prev => ({ ...prev, [id]: parseFloat(parseMontoInput(value)) || 0 }));
    };

    const handleSelectChange = (id, value) => {
        setFormData(prev => ({ ...prev, [id]: value }));
    };

    const handleIntSelectChange = (id, value) => {
        setFormData(prev => ({ ...prev, [id]: parseInt(value, 10) }));
    };

    const handleSave = async () => {
        setSaving(true);
        const problema = await problemaRnc(supabase, formData.rnc, rncCargadoRef.current);
        if (problema) {
            toast({ variant: 'destructive', title: 'RNC mal escrito', description: problema, duration: 12000 });
            setSaving(false);
            return;
        }
        try {
            let dataToSave = {
                ...formData,
                limpiar_ordenes_compra_auto: false,
                modo_limpieza_orden: 'restar',
                // El menú de préstamos cuelga de feat_financiera: va siempre
                // junto con el tipo (antes cambiar a Financiera aquí no lo
                // activaba). Ver sql/registro_empresa_con_tipo_de_negocio.sql.
                // La inmobiliaria vende solares a plazos con el motor de préstamos.
                feat_financiera: ['financiera', 'inmobiliaria'].includes(formData.tipo_negocio),
                isr_retencion_pct: Number.isFinite(parseFloat(formData.isr_retencion_pct)) ? parseFloat(formData.isr_retencion_pct) : 15,
                isr_retencion_tecnico_pct: Number.isFinite(parseFloat(formData.isr_retencion_tecnico_pct)) ? parseFloat(formData.isr_retencion_tecnico_pct) : 3,
                usa_propina: !!formData.usa_propina,
                itbis_servicios_modo: formData.itbis_servicios_modo === 'por_linea' ? 'por_linea' : 'general',
                updated_at: new Date().toISOString()
            };
            
            // Si cambian los parámetros de la meta, reiniciar la fecha base de cálculo del interés compuesto
            if (
                formData.meta_ventas !== originalGoalData.meta_ventas ||
                formData.incremento_meta_pct !== originalGoalData.incremento_meta_pct ||
                formData.intervalo_meta !== originalGoalData.intervalo_meta
            ) {
                dataToSave.fecha_inicio_meta = new Date().toISOString();
                setOriginalGoalData({
                    meta_ventas: formData.meta_ventas,
                    incremento_meta_pct: formData.incremento_meta_pct,
                    intervalo_meta: formData.intervalo_meta
                });
            }

            // Payload de guardado. Algunas columnas (features nuevas) pueden no
            // existir aún en la BD de una empresa si falta correr su migración;
            // si el upsert falla por una columna inexistente, la quitamos y
            // reintentamos para no bloquear el resto de la configuración.
            let payload = {
                ...dataToSave,
                tenant_id: tenantId,
                fecha_inicio_meta: dataToSave.fecha_inicio_meta || null,
                caja_historial_desde: dataToSave.caja_historial_desde || '1970-01-01',
                // El input entrega texto y la columna es entera; en blanco o en
                // 0 dejaría el cierre sin turno válido.
                turnos_caja_dia: Math.min(12, Math.max(1, parseInt(dataToSave.turnos_caja_dia, 10) || 1)),
            };

            let saveError = null;
            const omitidas = [];
            for (let intento = 0; intento < 8; intento++) {
                const res = await supabase
                    .from('config_empresa')
                    .upsert(payload, { onConflict: 'tenant_id' });
                saveError = res.error;
                if (!saveError) break;
                const m = String(saveError.message || '').match(/Could not find the '([^']+)' column/i);
                if (m && m[1] && Object.prototype.hasOwnProperty.call(payload, m[1])) {
                    omitidas.push(m[1]);
                    const { [m[1]]: _omit, ...rest } = payload;
                    payload = rest;
                    continue;
                }
                break;
            }

            if (saveError) throw saveError;
            if (omitidas.length) {
                console.warn('Columnas omitidas al guardar config (faltan migraciones):', omitidas);
            }
            toast({ title: 'Éxito', description: 'Configuración actualizada correctamente.' });
            // (12/11/2026) Que las facturas tomen ya el logo/firma/sello/nota
            // nuevos, sin tener que salir y volver a entrar.
            try { refreshPermissions?.(); } catch { /* se toma al volver a entrar */ }
            // (11/12/2026) Ventas abierto relee la config (ITBIS de servicios por línea).
            window.dispatchEvent(new CustomEvent('config-empresa:actualizada'));
        } catch (error) {
            console.error('CRITICAL Error saving config:', error);
            toast({ variant: 'destructive', title: 'Error', description: `No se pudo guardar la configuración: ${error.message || 'Error desconocido'}` });
        } finally {
            setSaving(false);
        }
    };

    const handleLogoUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
        if (!validTypes.includes(file.type)) {
            toast({ variant: 'destructive', title: 'Formato no válido', description: 'Solo se permiten imágenes JPG, PNG o WebP.' });
            return;
        }

        setUploading(true);
        try {
            const ext = file.name.split('.').pop();
            const fileName = `logo_empresa_${Date.now()}.${ext}`;

            // Remove old logo if exists
            if (formData.logo_url) {
                const oldPath = formData.logo_url.split('/product-images/')[1]; // Reusing the same bucket for simplicity or use a new one
                if (oldPath) await supabase.storage.from('product-images').remove([oldPath]);
            }

            const { data, error } = await supabase.storage
                .from('product-images')
                .upload(`company/${fileName}`, file);

            if (error) throw error;

            const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(data.path);
            setFormData(prev => ({ ...prev, logo_url: urlData.publicUrl }));
            toast({ title: 'Logo actualizado', description: 'El logo de la empresa ha sido cargado.' });
        } catch (error) {
            console.error('Error uploading logo:', error);
            toast({ variant: 'destructive', title: 'Error', description: 'No se pudo subir el logo.' });
        } finally {
            setUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    // FIRMA: va sobre la linea "Entregado por" de la factura. Es un campo
    // aparte del logo a proposito — el logo es de la empresa y va arriba, la
    // firma es de quien entrega y va al pie; en un mismo campo habria que
    // elegir una.
    const handleFirmaUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const validTypes = ['image/png', 'image/jpeg', 'image/webp'];
        if (!validTypes.includes(file.type)) {
            toast({ variant: 'destructive', title: 'Formato no válido', description: 'Solo se permiten imágenes PNG, JPG o WebP.' });
            return;
        }
        setSubiendoFirma(true);
        try {
            // Se le quita el fondo ANTES de subirla. Nadie tiene la firma en
            // PNG transparente: lo que hay es una foto del papel, y pegada tal
            // cual deja un recuadro gris encima de la línea "Entregado por".
            // Si ya venía limpia, limpiarFirmaPNG devuelve null y se sube tal
            // como está.
            const limpia = await limpiarFirmaPNG(file);
            const archivo = limpia || file;
            const ext = limpia ? 'png' : (file.name.split('.').pop() || 'png');
            const fileName = `firma_empresa_${Date.now()}.${ext}`;
            if (formData.firma_url) {
                const oldPath = formData.firma_url.split('/product-images/')[1];
                if (oldPath) await supabase.storage.from('product-images').remove([oldPath]);
            }
            const { data, error } = await supabase.storage
                .from('product-images')
                .upload(`company/${fileName}`, archivo, { contentType: limpia ? 'image/png' : file.type });
            if (error) throw error;
            const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(data.path);
            setFormData(prev => ({ ...prev, firma_url: urlData.publicUrl }));
            toast({
                title: 'Firma cargada',
                description: limpia
                    ? 'Se le quitó el fondo y se recortó. Va sobre la línea "Entregado por" — recuerda Guardar.'
                    : 'Va a salir sobre la línea "Entregado por". Recuerda Guardar.',
            });
        } catch (error) {
            console.error('Error subiendo la firma:', error);
            toast({ variant: 'destructive', title: 'Error', description: 'No se pudo subir la firma.' });
        } finally {
            setSubiendoFirma(false);
            if (firmaInputRef.current) firmaInputRef.current.value = '';
        }
    };

    // Achica una imagen (Blob/File) a `max` px del lado mayor y la deja en PNG
    // (conserva la transparencia del sello limpio).
    const achicarImagen = (blob, max) => new Promise((resolve) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            try {
                const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
                const c = document.createElement('canvas');
                c.width = Math.max(1, Math.round(img.naturalWidth * k));
                c.height = Math.max(1, Math.round(img.naturalHeight * k));
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                c.toBlob((b) => resolve(b || blob), 'image/png');
            } catch { resolve(blob); } finally { URL.revokeObjectURL(url); }
        };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(blob); };
        img.src = url;
    });

    // (12/11/2026) SELLO de la empresa: hay empresas que firman y sellan sus
    // facturas. Sale junto a la firma, sobre "Entregado por". Mismo limpiado de
    // fondo que la firma (la foto del sello en papel queda transparente).
    const handleSelloUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
            toast({ variant: 'destructive', title: 'Formato no válido', description: 'Solo se permiten imágenes PNG, JPG o WebP.' });
            return;
        }
        setSubiendoSello(true);
        try {
            const limpia = await limpiarFirmaPNG(file);
            // Se achica a 600 px como máximo: una foto de 12 MP haría cada PDF pesadísimo.
            const archivo = await achicarImagen(limpia || file, 600);
            const fileName = `sello_empresa_${tenantId}_${Date.now()}.png`;
            // El sello anterior NO se borra aquí: la factura lo sigue usando hasta
            // que se pulse Guardar (si se sale sin guardar, no queda roto).
            const { data, error } = await supabase.storage
                .from('product-images')
                .upload(`company/${fileName}`, archivo, { contentType: 'image/png' });
            if (error) throw error;
            const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(data.path);
            setFormData(prev => ({ ...prev, sello_url: urlData.publicUrl }));
            toast({ title: 'Sello cargado', description: 'Sale junto a la firma en la factura de hoja grande. Recuerda Guardar.' });
        } catch (error) {
            console.error('Error subiendo el sello:', error);
            toast({ variant: 'destructive', title: 'Error', description: 'No se pudo subir el sello.' });
        } finally {
            setSubiendoSello(false);
            if (selloInputRef.current) selloInputRef.current.value = '';
        }
    };

    const handleRemoveSello = async () => {
        if (!formData.sello_url) return;
        setSubiendoSello(true);
        try {
            // Solo se quita del formulario; el archivo queda hasta guardar.
            setFormData(prev => ({ ...prev, sello_url: '' }));
            toast({ title: 'Sello eliminado', description: 'Las facturas salen sin sello. Recuerda Guardar.' });
        } catch (error) {
            console.error('Error eliminando el sello:', error);
        } finally {
            setSubiendoSello(false);
        }
    };

    const handleRemoveFirma = async () => {
        if (!formData.firma_url) return;
        setSubiendoFirma(true);
        try {
            const oldPath = formData.firma_url.split('/product-images/')[1];
            if (oldPath) await supabase.storage.from('product-images').remove([oldPath]);
            setFormData(prev => ({ ...prev, firma_url: '' }));
            toast({ title: 'Firma eliminada', description: 'Las facturas vuelven a salir con la línea en blanco.' });
        } catch (error) {
            console.error('Error eliminando la firma:', error);
        } finally {
            setSubiendoFirma(false);
        }
    };

    const handleRemoveLogo = async () => {
        if (!formData.logo_url) return;
        setUploading(true);
        try {
            const oldPath = formData.logo_url.split('/product-images/')[1];
            if (oldPath) await supabase.storage.from('product-images').remove([oldPath]);
            setFormData(prev => ({ ...prev, logo_url: '' }));
            toast({ title: 'Logo eliminado', description: 'El logo ha sido removido.' });
        } catch (error) {
            console.error('Error removing logo:', error);
        } finally {
            setUploading(false);
        }
    };

    if (loading) {
        return <div className="h-full flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-morla-blue" /></div>;
    }

    // (29/10/2026) Empresas sin inventario: no ven compras, búsqueda de
    // productos ni precios 2/3. Servicios tampoco financia.
    const esServicios = formData.tipo_negocio === 'servicios';
    const sinInventario = esServicios || formData.tipo_negocio === 'inmobiliaria';

    return (
        <div className="p-6 bg-gray-50 h-full overflow-y-auto">
            <Card className="max-w-6xl mx-auto shadow-xl border-t-4 border-morla-blue">
                <CardHeader className="bg-white border-b">
                    <CardTitle className="flex items-center gap-2 text-morla-blue uppercase tracking-wider">
                        <Building2 className="w-5 h-5" />
                        Datos de la Empresa / Configuración del Sistema
                    </CardTitle>
                </CardHeader>
                <CardContent className="p-8 space-y-6">
                    {/* Visual Windows-like Container */}
                    <div className="border rounded-md p-6 bg-[#f0f0f0] shadow-inner space-y-6">
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                            
                            {/* Logo Section */}
                            <div className="md:col-span-3 space-y-3">
                                <Label className="text-[11px] font-bold text-gray-600 uppercase block text-center">Logo de la Empresa</Label>
                                <div className="w-full aspect-square bg-white border-2 border-dashed border-gray-300 rounded-lg flex flex-col items-center justify-center relative overflow-hidden group">
                                    {uploading ? (
                                        <Loader2 className="h-8 w-8 animate-spin text-morla-blue" />
                                    ) : formData.logo_url ? (
                                        <>
                                            <img src={formData.logo_url} alt="Logo" className="max-w-full max-h-full object-contain" />
                                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                                <Button size="icon" variant="destructive" className="h-8 w-8" onClick={handleRemoveLogo}><Trash2 className="w-4 h-4" /></Button>
                                                <Button size="icon" variant="secondary" className="h-8 w-8" onClick={() => fileInputRef.current?.click()}><Upload className="w-4 h-4" /></Button>
                                            </div>
                                        </>
                                    ) : (
                                        <div className="flex flex-col items-center text-center p-4 cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                                            <ImageIcon className="w-10 h-10 text-gray-300 mb-2" />
                                            <span className="text-[10px] text-gray-400 font-bold uppercase">Click para subir logo</span>
                                        </div>
                                    )}
	                                    <input ref={fileInputRef} type="file" className="hidden" accept="image/*" onChange={handleLogoUpload} />
	                                </div>

                                {/* FIRMA — se estampa sobre "Entregado por" en la
                                    factura, para no tener que imprimir, firmar
                                    a mano y escanear antes de enviarla. */}
                                <Label className="text-[11px] font-bold text-gray-600 uppercase block text-center pt-2">Firma para Facturas</Label>
                                <div className="w-full h-20 bg-white border-2 border-dashed border-gray-300 rounded-lg flex flex-col items-center justify-center relative overflow-hidden group">
                                    {subiendoFirma ? (
                                        <Loader2 className="h-6 w-6 animate-spin text-morla-blue" />
                                    ) : formData.firma_url ? (
                                        <>
                                            <img src={formData.firma_url} alt="Firma" className="max-w-full max-h-full object-contain p-1" />
                                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                                <Button size="icon" variant="destructive" className="h-7 w-7" onClick={handleRemoveFirma}><Trash2 className="w-3.5 h-3.5" /></Button>
                                                <Button size="icon" variant="secondary" className="h-7 w-7" onClick={() => firmaInputRef.current?.click()}><Upload className="w-3.5 h-3.5" /></Button>
                                            </div>
                                        </>
                                    ) : (
                                        <div className="flex flex-col items-center text-center p-2 cursor-pointer" onClick={() => firmaInputRef.current?.click()}>
                                            <Upload className="w-6 h-6 text-gray-300 mb-1" />
                                            <span className="text-[10px] text-gray-400 font-bold uppercase">Subir firma</span>
                                        </div>
                                    )}
                                    <input ref={firmaInputRef} type="file" className="hidden" accept="image/*" onChange={handleFirmaUpload} />
                                </div>
                                <p className="text-[9px] text-gray-500 text-center leading-tight">
                                    Sale sobre la línea <b>Entregado por</b>. Sube la <b>foto de la firma en
                                    papel</b>: el sistema le quita el fondo y la recorta sola.
                                </p>

                                {/* SELLO — algunas empresas firman y sellan la factura. */}
                                <Label className="text-[11px] font-bold text-gray-600 uppercase block text-center pt-2">Sello de la Empresa</Label>
                                <div className="w-full h-28 bg-white border-2 border-dashed border-gray-300 rounded-lg flex flex-col items-center justify-center relative overflow-hidden group">
                                    {subiendoSello ? (
                                        <Loader2 className="h-6 w-6 animate-spin text-morla-blue" />
                                    ) : formData.sello_url ? (
                                        <>
                                            <img src={formData.sello_url} alt="Sello" className="max-w-full max-h-full object-contain p-1" />
                                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                                <Button size="icon" variant="destructive" className="h-7 w-7" onClick={handleRemoveSello}><Trash2 className="w-3.5 h-3.5" /></Button>
                                                <Button size="icon" variant="secondary" className="h-7 w-7" onClick={() => selloInputRef.current?.click()}><Upload className="w-3.5 h-3.5" /></Button>
                                            </div>
                                        </>
                                    ) : (
                                        <div className="flex flex-col items-center text-center p-2 cursor-pointer" onClick={() => selloInputRef.current?.click()}>
                                            <Upload className="w-6 h-6 text-gray-300 mb-1" />
                                            <span className="text-[10px] text-gray-400 font-bold uppercase">Subir sello</span>
                                        </div>
                                    )}
                                    <input ref={selloInputRef} type="file" className="hidden" accept="image/*" onChange={handleSelloUpload} />
                                </div>
                                <p className="text-[9px] text-gray-500 text-center leading-tight">
                                    Sale junto a la firma en la factura de <b>hoja grande</b>. Sube una <b>foto del
                                    sello en papel blanco</b>: se le quita el fondo solo.
                                </p>
	                            </div>

                            {/* Main Info Section */}
                            <div className="md:col-span-9 space-y-4">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="space-y-1.5">
                                        <Label htmlFor="codigo" className="text-[11px] font-bold text-gray-700 uppercase">Código</Label>
                                        <Input id="codigo" value={formData.codigo} disabled className="h-9 bg-gray-100 font-mono" />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label htmlFor="rnc" className="text-[11px] font-bold text-gray-700 uppercase">RNC</Label>
                                        <Input id="rnc" value={formData.rnc} onChange={handleInputChange} className="h-9" placeholder="000-00000-0" />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <Label htmlFor="nombre" className="text-[11px] font-bold text-gray-700 uppercase">Nombre de la Empresa</Label>
                                    <Input id="nombre" value={formData.nombre} onChange={handleInputChange} className="h-9 font-bold text-morla-blue uppercase" />
                                </div>

                                <div className="space-y-2">
                                    <Label className="text-[11px] font-bold text-gray-700 uppercase">Dirección</Label>
                                    <Input id="direccion1" value={formData.direccion1} onChange={handleInputChange} className="h-9 text-xs mb-1" placeholder="Línea 1" />
                                    <Input id="direccion2" value={formData.direccion2} onChange={handleInputChange} className="h-9 text-xs" placeholder="Línea 2" />
                                </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                 <div className="space-y-1.5">
                                    <Label htmlFor="email" className="text-[11px] font-bold text-gray-700 uppercase">Email</Label>
                                    <div className="flex items-center">
                                        <div className="bg-gray-200 border border-r-0 h-9 w-9 flex items-center justify-center rounded-l-md"><Mail className="w-4 h-4 text-gray-500" /></div>
                                        <Input id="email" type="email" value={formData.email} onChange={handleInputChange} className="h-9 rounded-l-none" />
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="space-y-1.5">
                                        <Label htmlFor="telefono" className="text-[11px] font-bold text-gray-700 uppercase">Teléfono</Label>
                                        <Input id="telefono" value={formData.telefono} onChange={handleInputChange} className="h-9" />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label htmlFor="fax" className="text-[11px] font-bold text-gray-700 uppercase">Fax</Label>
                                        <Input id="fax" value={formData.fax} onChange={handleInputChange} className="h-9" />
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="slogan" className="text-[11px] font-bold text-gray-700 uppercase">Slogan / Frase</Label>
                                <Input id="slogan" value={formData.slogan} onChange={handleInputChange} className="h-9 italic text-gray-600" />
                            </div>

                            {/* (11/11/2026) Antes la hoja carta traía una nota fija de tienda
                                ("Los precios incluyen instalación y transporte...") en TODAS
                                las empresas. Ahora cada una escribe la suya; vacía = no sale. */}
                            <div className="space-y-1.5">
                                <Label htmlFor="nota_factura" className="text-[11px] font-bold text-gray-700 uppercase">Nota al pie de la factura (hoja carta)</Label>
                                <textarea id="nota_factura" rows={2} maxLength={400} value={formData.nota_factura || ''} onChange={handleInputChange}
                                    placeholder="Ej.: Garantía de 6 meses. No se aceptan devoluciones después de 48 horas. (Si lo dejas vacío, no sale nada.)"
                                    className="w-full rounded-md border border-input bg-white px-3 py-2 text-sm" />
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="space-y-1.5">
                                    <Label className="text-[11px] font-bold text-gray-700 uppercase">Moneda Principal</Label>
                                    <Select value={formData.moneda_principal} onValueChange={(v) => handleSelectChange('moneda_principal', v)}>
                                        <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="DOP - PESOS">DOP - PESOS</SelectItem>
                                            <SelectItem value="USD - DOLARES">USD - DOLARES</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-[11px] font-bold text-gray-700 uppercase">% del ITBIS</Label>
                                    <div className="flex items-center">
                                        <Input id="itbis_pct" type="number" value={formData.itbis_pct} onChange={handleNumberChange} className="h-9 rounded-r-none text-right font-bold" />
                                        <div className="bg-gray-200 border border-l-0 h-9 px-3 flex items-center justify-center rounded-r-md text-xs font-bold">%</div>
                                    </div>
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-[11px] font-bold text-gray-700 uppercase">Moneda para Precios</Label>
                                    <Select value={formData.moneda_precios} onValueChange={(v) => handleSelectChange('moneda_precios', v)}>
                                        <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="DOP - PESOS">DOP - PESOS</SelectItem>
                                            <SelectItem value="USD - DOLARES">USD - DOLARES</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                            </div>
                        </div>

                        <div className="pt-2">
                             <Label className="text-[11px] font-bold text-gray-700 uppercase mb-1 block">Utilizar Fecha</Label>
                             <Select value={String(formData.modo_fecha)} onValueChange={(v) => handleIntSelectChange('modo_fecha', v)}>
                                <SelectTrigger className="h-10 bg-white"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="1">1 = Controlada por el sistema</SelectItem>
                                    <SelectItem value="2">2 = Usar la fecha del servidor</SelectItem>
                                    <SelectItem value="3">3 = Usar la fecha de la computadora</SelectItem>
                                </SelectContent>
                             </Select>
                        </div>
                    </div>

                    {/* Configuración de precios automáticos */}
                    {!sinInventario && (
                    <div className="border rounded-md p-6 bg-white shadow-inner space-y-6">
                        <h3 className="text-sm font-bold text-morla-blue uppercase border-b pb-2 mb-4 flex items-center gap-2">
                           <Percent className="w-4 h-4" /> Configuración de Precios 2 y 3
                        </h3>
	                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Descuento Automático P2</Label>
                                <div className="flex items-center">
                                    <Input id="precio2_descuento_pct" type="number" min="0" max="100" step="0.01" value={formData.precio2_descuento_pct} onChange={handleNumberChange} className="h-10 rounded-r-none font-bold text-right" />
                                    <div className="bg-blue-50 border border-l-0 border-blue-200 h-10 px-3 flex items-center justify-center rounded-r-md text-xs font-bold text-blue-700">%</div>
                                </div>
                                <p className="text-[10px] text-gray-500 italic">
                                    P2 se calcula restando este porcentaje a P1. Si queda con pérdida real, el cotejo se desactiva.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Descuento Automático P3</Label>
                                <div className="flex items-center">
                                    <Input id="precio3_descuento_pct" type="number" min="0" max="100" step="0.01" value={formData.precio3_descuento_pct} onChange={handleNumberChange} className="h-10 rounded-r-none font-bold text-right" />
                                    <div className="bg-blue-50 border border-l-0 border-blue-200 h-10 px-3 flex items-center justify-center rounded-r-md text-xs font-bold text-blue-700">%</div>
                                </div>
                                <p className="text-[10px] text-gray-500 italic">
                                    Útil para mayoristas: una empresa puede usar P2 -5% y P3 -8%, otra P2 -10% y P3 -15%.
                                </p>
                            </div>
                        </div>
                    </div>
                    )}

                    {/* Tipo de empresa y control de venta bajo costo */}
                    <div className="border rounded-md p-6 bg-white shadow-inner space-y-6">
                        <h3 className="text-sm font-bold text-morla-blue uppercase border-b pb-2 mb-4 flex items-center gap-2">
                           <Percent className="w-4 h-4" /> Empresa y Control de Venta
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Tipo de Empresa</Label>
                                <Select value={formData.tipo_negocio} onValueChange={(value) => setFormData(prev => ({
                                    ...prev,
                                    tipo_negocio: value,
                                    // Una financiera nueva arranca con la mora del grupo (4%);
                                    // si ya tenía una puesta, se respeta.
                                    mora_pct_default: value === 'financiera' && !Number(prev.mora_pct_default) ? 4 : prev.mora_pct_default,
                                }))}>
                                    <SelectTrigger className="h-10 bg-white"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="repuestos">Repuestos / Piezas (código corto)</SelectItem>
                                        <SelectItem value="dealer">Dealer / Vehículos (chasis largo)</SelectItem>
                                        <SelectItem value="financiera">Financiera / Motopréstamos</SelectItem>
                                        <SelectItem value="servicios">Servicios (sin inventario)</SelectItem>
                                        <SelectItem value="inmobiliaria">Inmobiliaria (solares, alquileres)</SelectItem>
                                        <SelectItem value="educativo">Centro educativo (colegios)</SelectItem>
                                        <SelectItem value="aluminio">Ventanas y aluminio</SelectItem>
                                        <SelectItem value="cafeteria">Cafetería (pantalla táctil)</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className="text-[10px] text-gray-500 italic">
                                    En <strong>Dealer</strong> y <strong>Financiera</strong> el código (chasis/VIN) se muestra completo en el buscador. En <strong>Repuestos</strong> el código va en columna angosta. <strong>Financiera</strong> además activa el menú de préstamos (al guardar y volver a entrar). <strong>Servicios</strong> esconde el inventario; <strong>Inmobiliaria</strong> vende solares (de contado o a plazos) y lleva los traspasos.
                                </p>
                            </div>

                            {/* (27/10/2026) Retenciones: cuando un cliente marcado como
                                "agente de retención" (una empresa) paga servicios. */}
                            <div className="space-y-2 md:col-span-2 rounded-md border border-amber-200 bg-amber-50/50 p-3">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Retenciones en ventas de servicios</Label>
                                <label className="flex items-start gap-2 text-sm">
                                    <input type="checkbox" className="mt-1" checked={!!formData.emisor_persona_fisica}
                                        onChange={(e) => setFormData(prev => ({ ...prev, emisor_persona_fisica: e.target.checked }))} />
                                    <span>La empresa factura como <strong>persona física</strong> (profesional independiente). Le retienen el <strong>100% del ITBIS</strong> y el ISR de abajo. Si el RNC es una cédula (11 dígitos) se toma como persona física aunque no esté marcado.</span>
                                </label>
                                <label className="flex items-start gap-2 text-sm">
                                    <input type="checkbox" className="mt-1" checked={formData.retencion_itbis_aplica !== false}
                                        onChange={(e) => setFormData(prev => ({ ...prev, retencion_itbis_aplica: e.target.checked }))} />
                                    <span>En facturas de <strong>papel</strong> (B01/B02) los clientes empresa retienen el <strong>30% del ITBIS</strong> (Norma 02-05). Con <strong>e-CF</strong> no se retiene: la Norma 02-2026 lo eliminó para personas jurídicas emisoras electrónicas (se aplica solo).</span>
                                </label>
                                <label className="flex items-center gap-2 text-sm">
                                    <span>Retención de ISR a persona física (honorarios y alquileres):</span>
                                    <input type="number" min="0" max="100" step="0.5" className="h-8 w-20 rounded border px-2 text-right font-bold"
                                        value={formData.isr_retencion_pct}
                                        onChange={(e) => setFormData(prev => ({ ...prev, isr_retencion_pct: e.target.value }))} />
                                    <span>% <span className="text-[10px] text-gray-500">(15% desde el 01/07/2026, Ley 30-26)</span></span>
                                </label>
                                <label className="flex items-center gap-2 text-sm">
                                    <span>Retención de ISR a servicios <strong>técnicos</strong> (lavado, limpieza, mecánica, albañilería):</span>
                                    <input type="number" min="0" max="100" step="0.5" className="h-8 w-20 rounded border px-2 text-right font-bold"
                                        value={formData.isr_retencion_tecnico_pct}
                                        onChange={(e) => setFormData(prev => ({ ...prev, isr_retencion_tecnico_pct: e.target.value }))} />
                                    <span>% <span className="text-[10px] text-gray-500">(era 2%; 3% con la Ley 30-26)</span></span>
                                </label>
                                <label className="flex items-start gap-2 text-sm">
                                    <input type="checkbox" className="mt-1" checked={!!formData.usa_propina}
                                        onChange={(e) => setFormData(prev => ({ ...prev, usa_propina: e.target.checked }))} />
                                    <span>Mostrar el campo <strong>Propina</strong> al facturar servicios (legal 10% o el monto que deje el cliente). No lleva ITBIS ni retención y va aparte en el 607.</span>
                                </label>
                                {/* (11/12/2026) ITBIS de las facturas de servicios: casilla general o por línea. */}
                                <div className="space-y-1 rounded border border-slate-200 bg-white p-2 text-sm">
                                    <span className="font-semibold">ITBIS al facturar servicios:</span>
                                    <label className="flex items-start gap-2">
                                        <input type="radio" name="itbis_servicios_modo" className="mt-1" checked={formData.itbis_servicios_modo !== 'por_linea'}
                                            onChange={() => setFormData(prev => ({ ...prev, itbis_servicios_modo: 'general' }))} />
                                        <span><strong>Casilla general arriba</strong>: «Los montos que escribo incluyen ITBIS». Todas las líneas llevan la tasa de su servicio.</span>
                                    </label>
                                    <label className="flex items-start gap-2">
                                        <input type="radio" name="itbis_servicios_modo" className="mt-1" checked={formData.itbis_servicios_modo === 'por_linea'}
                                            onChange={() => setFormData(prev => ({ ...prev, itbis_servicios_modo: 'por_linea' }))} />
                                        <span><strong>Por línea</strong>: el monto se escribe sin ITBIS y en cada línea se elige <strong>18%</strong> o <strong>Exento</strong> (una factura con líneas gravadas y exentas).</span>
                                    </label>
                                </div>
                                <p className="text-[10px] text-gray-500 italic">Solo aplica a líneas de SERVICIO y a clientes marcados como "Agente de retención". La factura vale su total; lo que se cobra es el neto. Confirma las tasas con tu contador.</p>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Margen Mínimo Exigido</Label>
                                <div className="flex items-center">
                                    <Input id="margen_minimo_pct" type="number" min="0" max="100" step="0.01" value={formData.margen_minimo_pct} onChange={handleNumberChange} className="h-10 rounded-r-none font-bold text-right" />
                                    <div className="bg-blue-50 border border-l-0 border-blue-200 h-10 px-3 flex items-center justify-center rounded-r-md text-xs font-bold text-blue-700">%</div>
                                </div>
                                <p className="text-[10px] text-gray-500 italic">
                                    El sistema bloquea facturar cualquier línea cuyo precio (ya con su descuento) sea menor a <strong>Costo + este margen</strong>. Con <strong>0%</strong> basta con vender por encima del costo (aunque sea un peso).
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Dynamic Goals Settings Section */}
                    <div className="border rounded-md p-6 bg-white shadow-inner space-y-6">
                        <h3 className="text-sm font-bold text-morla-blue uppercase border-b pb-2 mb-4 flex items-center gap-2">
                           <Target className="w-4 h-4" /> Configuración de Objetivos de Ventas (Auto-Escalable)
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Meta Original Mensual</Label>
                                <div className="flex items-center">
                                    <div className="bg-gray-200 border border-r-0 h-10 px-3 flex items-center justify-center rounded-l-md text-xs font-bold text-gray-500">RD$</div>
                                    <Input id="meta_ventas" type="text" inputMode="decimal" value={fmtMontoInput(formData.meta_ventas)} onChange={handleMoneyChange} className="h-10 rounded-l-none font-bold text-indigo-700 text-lg text-right" />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Meta Flujo Neto Mensual (Dashboard)</Label>
                                <div className="flex items-center">
                                    <div className="bg-gray-200 border border-r-0 h-10 px-3 flex items-center justify-center rounded-l-md text-xs font-bold text-gray-500">RD$</div>
                                    <Input id="meta_flujo_neto_mensual" type="text" inputMode="decimal" value={fmtMontoInput(formData.meta_flujo_neto_mensual)} onChange={handleMoneyChange} className="h-10 rounded-l-none font-bold text-emerald-700 text-lg text-right" />
                                </div>
                                <p className="text-[10px] text-gray-500 italic">
                                    Meta de dinero neto (cobros − pagos) para la tarjeta "Flujo neto acumulado" en Inicio.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Saldo Inicial Caja (Dashboard)</Label>
                                <div className="flex items-center">
                                    <div className="bg-gray-200 border border-r-0 h-10 px-3 flex items-center justify-center rounded-l-md text-xs font-bold text-gray-500">RD$</div>
                                    <Input id="saldo_inicial_caja" type="number" step="0.001" value={formData.saldo_inicial_caja} onChange={handleNumberChange} className="h-10 rounded-l-none font-bold text-emerald-700" />
                                </div>
                                <p className="text-[10px] text-gray-500 italic">
                                    Base usada para el campo Excedente en Inicio; luego se ajusta con entradas y salidas reales.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Historial Caja Desde</Label>
                                {/* `max` en hoy: el 19/08/2026 esta fecha quedo en "mañana" por un
                                    error de tecleo y el Dashboard entero se fue a cero — el periodo
                                    pasaba a ser "20/08 → 19/08", un rango al reves. Peor aun, lo
                                    contaba como "Sin movimientos registrados", que es lo mismo que
                                    diria si el negocio no hubiera vendido nada. Una fecha que no ha
                                    llegado no puede ser el punto de partida de nada. */}
                                <Input
                                    id="caja_historial_desde"
                                    type="date"
                                    max={hoyISO}
                                    value={formData.caja_historial_desde || '1970-01-01'}
                                    onChange={handleInputChange}
                                    className="h-10 font-bold text-emerald-700"
                                />
                                <p className="text-[10px] text-gray-500 italic">
                                    El Dashboard ignora movimientos anteriores a esta fecha para reconstruir la caja.
                                </p>
                                {formData.caja_historial_desde > hoyISO && (
                                    <p className="text-[10px] font-bold text-red-600">
                                        Esa fecha no ha llegado. Mientras siga así el Dashboard no puede
                                        contar nada: ponla en hoy o antes.
                                    </p>
                                )}
                            </div>
                            
                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Incremento Automático(%)</Label>
                                <div className="flex items-center">
                                    <Input id="incremento_meta_pct" type="number" value={formData.incremento_meta_pct} onChange={handleNumberChange} className="h-10 rounded-r-none font-bold" />
                                    <div className="bg-emerald-50 border border-l-0 border-emerald-200 h-10 px-3 flex items-center justify-center rounded-r-md text-xs font-bold text-emerald-600">%</div>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">¿Cada cuánto tiempo?</Label>
                                <Select value={formData.intervalo_meta} onValueChange={(v) => handleSelectChange('intervalo_meta', v)}>
                                    <SelectTrigger className="h-10 border-indigo-200 bg-indigo-50/30 text-indigo-700 font-bold"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="Ninguno">Ninguno Fijo (No subir)</SelectItem>
                                        <SelectItem value="Mensual">Mensual (Cada 30 d)</SelectItem>
                                        <SelectItem value="Trimestral">Trimestral (Cada 90 d)</SelectItem>
                                        <SelectItem value="Semestral">Semestral (Cada 180 d)</SelectItem>
                                        <SelectItem value="Anual">Anual (Cada 365 d)</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            
                            {formData.fecha_inicio_meta && formData.intervalo_meta !== 'Ninguno' && formData.incremento_meta_pct > 0 && (
                            <div className="md:col-span-3 bg-blue-50/50 p-3 rounded-md border border-blue-100/50 flex flex-col items-center justify-center">
                                <p className="text-xs text-blue-600 text-center font-medium">
                                   * La meta empezó a calcularse el <b>{new Date(formData.fecha_inicio_meta).toLocaleDateString('es-DO')}</b>.  El Dashboard aplicará interés compuesto del +{formData.incremento_meta_pct}% de forma {formData.intervalo_meta.toLowerCase()} automáticamente para desafiar a tu negocio.
                                </p>
                            </div>
                            )}
                        </div>
                    </div>

                    {/* Compras y Órdenes Section */}
                    {!sinInventario && (
                    <div className="border rounded-md p-6 bg-white shadow-inner space-y-6">
                        <h3 className="text-sm font-bold text-morla-blue uppercase border-b pb-2 mb-4 flex items-center gap-2">
                           <FileText className="w-4 h-4" /> Configuración de Órdenes de Compra
                        </h3>
                        <div className="hidden">
                            <div className="space-y-4">
                                <div className="flex items-center space-x-2">
                                    <input 
                                        type="checkbox" 
                                        id="limpiar_ordenes_compra_auto" 
                                        checked={formData.limpiar_ordenes_compra_auto}
                                        onChange={(e) => setFormData(prev => ({ ...prev, limpiar_ordenes_compra_auto: e.target.checked }))}
                                        className="h-4 w-4 rounded border-gray-300 text-morla-blue focus:ring-morla-blue"
                                    />
                                    <Label htmlFor="limpiar_ordenes_compra_auto" className="text-[11px] font-bold text-gray-700 uppercase">
                                        Limpiar órdenes pendientes automáticamente al comprar
                                    </Label>
                                </div>
                                <p className="text-[10px] text-gray-500 italic pl-6">
                                    Si está activo, al registrar una compra, el sistema buscará órdenes pendientes del mismo suplidor y descontará los artículos recibidos.
                                </p>
                            </div>

                            <div className="space-y-1.5 pt-1">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Modo de Limpieza</Label>
                                <Select
                                    value={formData.modo_limpieza_orden}
                                    onValueChange={(v) => handleSelectChange('modo_limpieza_orden', v)}
                                    disabled={!formData.limpiar_ordenes_compra_auto}
                                >
                                    <SelectTrigger className="h-10 border-indigo-200 bg-indigo-50/30 text-indigo-700 font-bold"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="agresivo">Agresivo (Borrar aunque llegue parcial)</SelectItem>
                                        <SelectItem value="restar">Proporcional (Solo restar cantidad)</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className="text-[10px] text-gray-500 italic">
                                    <b>Agresivo:</b> Borra el artículo de la orden al primer ingreso. <br/>
                                    <b>Proporcional:</b> Solo borra si la cantidad comprada es igual o mayor a la pedida.
                                </p>
                            </div>
                        </div>
	                        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3">
	                            <p className="text-xs font-semibold text-emerald-800">
	                                La recepcion de compras descuenta cantidades contra ordenes enviadas y mantiene pendiente lo que no llego.
	                            </p>
	                            <p className="mt-1 text-[11px] text-emerald-700">
	                                El modo anterior de cerrar o limpiar ordenes automaticamente queda desactivado para proteger la rotacion y evitar perder visibilidad de mercancia solicitada.
	                            </p>
	                        </div>
                    </div>
                    )}

                    {/* Búsqueda de Productos */}
                    {!sinInventario && (
                    <div className="border rounded-md p-6 bg-white shadow-inner space-y-6">
                        <h3 className="text-sm font-bold text-morla-blue uppercase border-b pb-2 mb-4 flex items-center gap-2">
                            <FileText className="w-4 h-4" /> Búsqueda de Productos
                        </h3>
                        <div className="space-y-3">
                            <div className="flex items-center space-x-2">
                                <input
                                    type="checkbox"
                                    id="incluir_existencias_cero_default"
                                    checked={formData.incluir_existencias_cero_default}
                                    onChange={(e) => setFormData(prev => ({ ...prev, incluir_existencias_cero_default: e.target.checked }))}
                                    className="h-4 w-4 rounded border-gray-300 text-morla-blue focus:ring-morla-blue"
                                />
                                <Label htmlFor="incluir_existencias_cero_default" className="text-[11px] font-bold text-gray-700 uppercase">
                                    Incluir productos sin existencia por defecto al buscar
                                </Label>
                            </div>
                            <p className="text-[10px] text-gray-500 italic pl-6">
                                Cuando el cajero abre el modal de búsqueda de productos (F2), el checkbox "Incluir Existencias en cero"
                                aparece <b>marcado</b> si esta opción está activa. Si está desactivada, el modal abre mostrando solo productos
                                con stock disponible (el cajero puede activar el checkbox manualmente si necesita ver todos).
                            </p>
                        </div>
                    </div>
                    )}

                    {/* Sección de Impresión: Formato Factura y Etiquetas */}
                    <div className="border rounded-md p-6 bg-white shadow-inner space-y-6">
                        <h3 className="text-sm font-bold text-morla-blue uppercase border-b pb-2 mb-4 flex items-center gap-2">
                           <Printer className="w-4 h-4" /> Configuración de Impresión
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Formato de Factura (Hoja)</Label>
                                <Select value={formData.formato_factura} onValueChange={(v) => handleSelectChange('formato_factura', v)}>
                                    <SelectTrigger className="h-10 border-indigo-200 bg-indigo-50/30 text-indigo-700 font-bold"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="pos_4inch">4 Pulgadas (Punto de Ventas)</SelectItem>
                                        <SelectItem value="half_page">8.5 x 5.5 (Media Página)</SelectItem>
                                        <SelectItem value="full_page">8.5 x 11 (Página Completa)</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className="text-[10px] text-gray-500 italic">
                                    Formato por defecto al imprimir facturas en el módulo de Ventas.
                                </p>
                            </div>

                            <div className="space-y-2">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Formato de Precio en Etiquetas</Label>
                                <Select value={formData.formato_precio_etiqueta} onValueChange={(v) => handleSelectChange('formato_precio_etiqueta', v)}>
                                    <SelectTrigger className="h-10 border-indigo-200 bg-indigo-50/30 text-indigo-700 font-bold"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="numeric">Numérico ($1,250.00)</SelectItem>
                                        <SelectItem value="alpha">Alfabético (Enc.)</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className="text-[10px] text-gray-500 italic">
                                    Formato por defecto del precio en Impresión de Etiquetas Masivas. El usuario puede cambiarlo temporalmente desde el módulo.
                                </p>
                            </div>

                            <div className="space-y-2">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Formato de Comprobante de Pago</Label>
                                <Select value={formData.formato_comprobante_pago} onValueChange={(v) => handleSelectChange('formato_comprobante_pago', v)}>
                                    <SelectTrigger className="h-10 border-indigo-200 bg-indigo-50/30 text-indigo-700 font-bold"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="pdf">PDF (Carta 8.5 x 11)</SelectItem>
                                        <SelectItem value="pos_4inch">Ticket 4 Pulgadas (POS)</SelectItem>
                                        <SelectItem value="pos_80mm">Ticket 80mm (POS)</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className="text-[10px] text-gray-500 italic">
                                    Formato del comprobante que se imprime al pagar compromisos, suplidores y gastos diarios desde el Inicio.
                                </p>
                            </div>

                            <div className="space-y-2">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Formato de Compras</Label>
                                <Select value={formData.formato_compra} onValueChange={(v) => handleSelectChange('formato_compra', v)}>
                                    <SelectTrigger className="h-10 border-indigo-200 bg-indigo-50/30 text-indigo-700 font-bold"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="pdf">Hoja Carta (8.5 x 11)</SelectItem>
                                        <SelectItem value="pos_4inch">Ticket 101.6mm (4 pulgadas)</SelectItem>
                                        <SelectItem value="pos_80mm">Ticket 80mm (3 pulgadas)</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className="text-[10px] text-gray-500 italic">
                                    Formato por defecto al grabar una compra. Cada PC puede cambiarlo desde el módulo y se le recuerda.
                                </p>
                            </div>

                            <div className="space-y-2">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Formato de Cierre de Caja</Label>
                                <Select value={formData.formato_cierre_caja} onValueChange={(v) => handleSelectChange('formato_cierre_caja', v)}>
                                    <SelectTrigger className="h-10 border-indigo-200 bg-indigo-50/30 text-indigo-700 font-bold"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="pos_80mm">Ticket 80mm (POS)</SelectItem>
                                        <SelectItem value="carta">Carta (Hoja 8.5 x 11)</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className="text-[10px] text-gray-500 italic">
                                    Formato del impreso al cerrar el turno en Cierre de Caja.
                                </p>
                            </div>

                            <div className="space-y-2">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Turnos de Caja por Día</Label>
                                {/* Los handlers de esta página leen e.target.id
                                    (no name): sin el id, el campo no guarda. */}
                                <Input
                                    type="number" min="1" max="12"
                                    id="turnos_caja_dia"
                                    value={formData.turnos_caja_dia}
                                    onChange={handleNumberChange}
                                    onFocus={(e) => e.target.select()}
                                    className="h-10 border-indigo-200 bg-indigo-50/30 text-indigo-700 font-bold"
                                />
                                <p className="text-[10px] text-gray-500 italic">
                                    Cuántas veces al día se cierra la caja. Con <b>1</b> no se pregunta el turno al cerrar.
                                </p>
                            </div>

                            {/* (19/11/2026) Modo de caja. Por defecto, como siempre: una sola caja sin apertura. */}
                            <div className="space-y-2">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Modo de Caja</Label>
                                <Select value={formData.modo_caja} onValueChange={(v) => handleSelectChange('modo_caja', v)}>
                                    <SelectTrigger className="h-10 border-indigo-200 bg-indigo-50/30 text-indigo-700 font-bold"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="simple">Una sola caja, sin apertura</SelectItem>
                                        <SelectItem value="apertura">Una caja con apertura y cierre</SelectItem>
                                        <SelectItem value="varias">Varias cajas (cada una con su cajero y su cierre)</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className="text-[10px] text-gray-500 italic">
                                    {formData.modo_caja === 'apertura'
                                        ? 'La caja amanece abierta. Después de cada cierre, el siguiente cajero la abre con su fondo inicial; su cierre cuenta desde esa apertura.'
                                        : formData.modo_caja === 'varias'
                                            ? 'Cada cajero abre una de las cajas con su fondo y la cierra al final (o la cierra un administrador). Sin caja abierta no se puede vender, cobrar ni pagar en efectivo. El cierre de cada caja cuenta lo que hizo su cajero desde que la abrió.'
                                            : 'Como siempre: se vende sin abrir caja y se cierra al final.'}
                                </p>
                                {/* (20/11/2026) Las cajas se crean aquí; el modo se guarda con el botón de siempre. */}
                                {formData.modo_caja === 'varias' && <AdministrarCajas />}
                            </div>
                        </div>
                    </div>

                    {/* Sección de Financiamiento (Propio / Terceros) */}
                    {!esServicios && formData.tipo_negocio !== 'educativo' && (
                    <div className="border rounded-md p-6 bg-white shadow-inner space-y-4">
                        <h3 className="text-sm font-bold text-emerald-700 uppercase border-b pb-2 mb-4 flex items-center gap-2">
                            <Banknote className="w-4 h-4" /> Financiamiento
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <Label className="text-[11px] font-bold text-gray-700 uppercase">Tipo de Financiamiento</Label>
                                <Select value={formData.financiamiento_tipo} onValueChange={(v) => handleSelectChange('financiamiento_tipo', v)}>
                                    <SelectTrigger className="h-10 border-emerald-200 bg-emerald-50/30 text-emerald-700 font-bold"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="propio">Propio (la empresa financia y cobra)</SelectItem>
                                        <SelectItem value="terceros">Terceros (financiera externa)</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className="text-[10px] text-gray-500 italic">
                                    En <b>Propio</b> las cuentas por cobrar quedan en esta empresa. En <b>Terceros</b>, al facturar una solicitud financiada se crean automáticamente el préstamo y las cuentas en la empresa financiera seleccionada.
                                </p>
                            </div>

                            {formData.financiamiento_tipo === 'terceros' && (
                                <div className="space-y-2">
                                    <Label className="text-[11px] font-bold text-gray-700 uppercase">Empresa Financiera</Label>
                                    <Select value={formData.financiera_tenant_id || ''} onValueChange={(v) => handleSelectChange('financiera_tenant_id', v || null)}>
                                        <SelectTrigger className="h-10 border-emerald-200 bg-emerald-50/30 text-emerald-700 font-bold"><SelectValue placeholder="Seleccione la financiera..." /></SelectTrigger>
                                        <SelectContent>
                                            {financieras.length === 0 && <SelectItem value="__none__" disabled>No hay empresas financieras</SelectItem>}
                                            {financieras.map(f => (
                                                <SelectItem key={f.tenant_id} value={f.tenant_id}>{f.nombre}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <p className="text-[10px] text-gray-500 italic">
                                        La financiera que asumirá las cuentas por cobrar del cliente (ej. MotoPréstamos Los Naranjos).
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>
                    )}

                    {/* Sección de Impresoras WebUSB */}
                    <div className="border rounded-md p-6 bg-[#f0f0f0] shadow-inner">
                        <PrinterSettings />
                    </div>

                    {/* Sección de Integración Fiscal (e-CF) */}
                    <div className="border rounded-md p-6 bg-white shadow-inner space-y-4">
                        <h3 className="text-sm font-bold text-morla-blue uppercase border-b pb-2 mb-4 flex items-center gap-2">
                           <Zap className="w-4 h-4" /> Integración Fiscal / Facturación Electrónica (e-CF)
                        </h3>
                        <p className="text-[10px] text-gray-500 italic -mt-2 mb-3">
                            Conecta tu cuenta de facturación electrónica para emitir comprobantes fiscales electrónicos (e-CF) directamente desde el sistema.
                            Cada empresa configura su propio proveedor de forma independiente.
                        </p>
                        <IntegracionFiscalSettings />
                    </div>

                    {/* Sección de Extensión de WhatsApp (Cotización + Cobranza) */}
                    <div className="border rounded-md p-6 bg-white shadow-inner space-y-3">
                        <h3 className="text-sm font-bold text-emerald-700 uppercase border-b pb-2 mb-2 flex items-center gap-2">
                           <MessageCircle className="w-4 h-4" /> Extensión de WhatsApp (Cotización y Cobranza)
                        </h3>
                        <p className="text-xs text-slate-700">
                            Panel dentro de <b>WhatsApp Web</b> para cotizar y enviar recordatorios de cobro a clientes con facturas vencidas.
                            Cada usuario entra con su correo y clave de MotoFlow y ve solo los datos de su empresa.
                        </p>
                        <div className="flex items-center gap-2 flex-wrap">
                            <a
                                href={WHATSAPP_EXTENSION_DOWNLOAD_URL}
                                download
                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold"
                            >
                                <Download className="w-3 h-3" /> Descargar extension actual (ZIP)
                                <span className="font-mono font-normal opacity-80">v{EXTENSION_VERSION}</span>
                            </a>
                            <a
                                href={OMNI_BETA_EXTENSION_DOWNLOAD_URL}
                                download
                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded text-[11px] font-bold"
                            >
                                <Download className="w-3 h-3" /> Descargar Omni Beta (ZIP)
                                <span className="font-mono font-normal opacity-80">v{OMNI_BETA_VERSION}</span>
                            </a>
                        </div>
                        {/* La misma versión se lee dentro del panel de WhatsApp Web. Es la
                            única forma de saber si la recarga de Chrome entró de verdad. */}
                        <p className="text-[11px] text-slate-500">
                            El panel dentro de WhatsApp Web enseña su versión arriba a la izquierda.
                            Si después de instalar no dice <b className="font-mono">{EXTENSION_VERSION}</b>,
                            la recarga no entró: ve a <span className="font-mono">chrome://extensions</span>,
                            quita la anterior y vuelve a cargar la carpeta del ZIP.
                        </p>

                        <div className="flex items-center gap-3 flex-wrap pt-2 border-t mt-1">
                            <Label htmlFor="cobranza_hora_corte" className="text-xs font-bold text-slate-700">
                                Hora de corte para "Para reenviar"
                            </Label>
                            <Input
                                id="cobranza_hora_corte"
                                type="time"
                                value={formData.cobranza_hora_corte}
                                onChange={handleInputChange}
                                className="w-32 h-8 text-sm"
                            />
                        </div>
                        <p className="text-[10px] text-gray-500 italic">
                            Un cliente que prometió venir hoy aparece en la lista "Para reenviar" solo después de esta hora
                            (ej. 10 min antes del cierre). Así le das chance de llegar antes de volver a contactarlo.
                        </p>

                        <div className="flex items-center gap-3 flex-wrap pt-2 border-t mt-1">
                            <Label htmlFor="mora_pct_default" className="text-xs font-bold text-slate-700">
                                Mora % mensual (financiera)
                            </Label>
                            <Input
                                id="mora_pct_default"
                                type="number"
                                step="0.01"
                                value={formData.mora_pct_default}
                                onChange={handleInputChange}
                                className="w-24 h-8 text-sm text-right"
                            />
                        </div>
                        <p className="text-[10px] text-gray-500 italic">
                            Tasa de mora mensual usada cuando el cliente y el préstamo no tienen tasa propia (0).
                            Se prorratea por día de atraso, igual que el sistema viejo. Ej: 4 = 4% mensual.
                        </p>

                        <div className="flex items-center gap-3 flex-wrap pt-2 border-t mt-1">
                            <Label htmlFor="cobranza_buscador_telefono" className="text-xs font-bold text-slate-700">
                                Teléfono del buscador (cobranza)
                            </Label>
                            <Input
                                id="cobranza_buscador_telefono"
                                type="tel"
                                value={formData.cobranza_buscador_telefono}
                                onChange={handleInputChange}
                                placeholder="Ej: 8095551234"
                                className="w-44 h-8 text-sm"
                            />
                        </div>
                        <p className="text-[10px] text-gray-500 italic">
                            Cuando marcas "Ir a buscar" en la lista de cobranza, la extensión manda al WhatsApp de este número
                            un PDF con los datos del cliente (dirección, referencias, teléfonos) para ir a localizarlo.
                        </p>
                        <details className="text-[11px] text-slate-600">
                            <summary className="cursor-pointer hover:text-emerald-700 font-bold">Instrucciones de instalación</summary>
                            <ol className="list-decimal ml-5 mt-2 space-y-1">
                                <li>Descarga el ZIP y descomprímelo en una carpeta fija (que no se borre), ej. <code className="bg-gray-100 px-1 rounded">Documentos\MotoFlow</code></li>
                                <li>Abre Google Chrome y entra a <code className="bg-gray-100 px-1 rounded">chrome://extensions</code></li>
                                <li>Activa arriba a la derecha el <b>Modo de desarrollador</b></li>
                                <li>Clic en <b>Cargar descomprimida</b> y selecciona la carpeta descomprimida</li>
                                <li>Abre <code className="bg-gray-100 px-1 rounded">web.whatsapp.com</code> con el teléfono de la empresa</li>
                                <li>En el panel MotoFlow toca <b>Conectar</b> e inicia sesión con tu correo y clave de MotoFlow</li>
                            </ol>
                            <p className="mt-2 italic">⚠️ No borres ni muevas la carpeta de la extensión. Para actualizar: descarga el ZIP nuevo, reemplaza la carpeta y toca ↻ en chrome://extensions.</p>
                        </details>
                    </div>

                </CardContent>
                <CardFooter className="bg-gray-50 border-t p-6 flex justify-end gap-3">
                    <Button variant="outline" onClick={fetchData} disabled={saving}>Revertir Cambios</Button>
                    <Button onClick={handleSave} disabled={saving} className="bg-morla-blue hover:bg-morla-blue/90 px-10">
                        {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                        Actualizar
                    </Button>
                </CardFooter>
            </Card>
        </div>
    );
};

export default ConfiguracionSistemaPage;

