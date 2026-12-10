import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Wifi, WifiOff, Eye, EyeOff, Shield, Trash2, Save, Zap } from 'lucide-react';
import DgiiCertificadoUploader from './DgiiCertificadoUploader';
import DgiiSecuenciasEcf from './DgiiSecuenciasEcf';
import { problemaRnc } from '@/lib/rncProblema';

const PROVEEDORES = [
  {
    id: 'alegra',
    nombre: 'Alegra',
    descripcion: 'Facturación electrónica para RD (e-CF)',
    campos: [
      { key: 'user', label: 'Usuario / Email', type: 'text', placeholder: 'tu@email.com' },
      { key: 'token', label: 'Token API', type: 'password', placeholder: 'Token de integración manual' },
    ],
    apiBase: 'https://api.alegra.com/api/v1',
    testEndpoint: '/companies',
  },
  {
    id: 'factura_digital',
    nombre: 'FacturaDigital',
    descripcion: 'Proveedor alternativo de facturación electrónica RD',
    campos: [
      { key: 'api_key', label: 'API Key', type: 'password', placeholder: 'Tu API Key' },
      { key: 'secret', label: 'Secret Key', type: 'password', placeholder: 'Tu Secret Key' },
    ],
    apiBase: '',
    testEndpoint: '',
  },
  {
    id: 'dgii_directo',
    nombre: 'DGII Directo',
    descripcion: 'Conexión nativa a DGII sin intermediario. Requiere certificado digital .p12 emitido por una CA autorizada y usa CerteCF para el set oficial de certificación.',
    proximamente: false,
    campos: [
      { key: 'rnc_emisor', label: 'RNC del emisor', type: 'text', placeholder: '1-30-12345-6' },
      { key: 'nombre_emisor', label: 'Razón social', type: 'text', placeholder: 'NOMBRE COMERCIAL SRL' },
      { key: 'ambiente', label: 'Ambiente', type: 'text', placeholder: 'TesteCF / CerteCF / Producción' },
      { key: 'certificado_password', label: 'Contraseña del certificado .p12', type: 'password', placeholder: '••••••••' },
    ],
    apiBase: '',
    testEndpoint: '',
  },
];

const IntegracionFiscalSettings = () => {
  const { toast } = useToast();
  const rncCargadoRef = useRef('');   // el RNC emisor como se cargó (solo se revisa si cambia)
  const { tenantId, refrescarFiscal } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showSecrets, setShowSecrets] = useState({});

  const [integracion, setIntegracion] = useState(null); // registro existente o null
  const [proveedor, setProveedor] = useState('alegra');
  const [config, setConfig] = useState({});
  const [activo, setActivo] = useState(false);
  const [modo, setModo] = useState('pruebas');
  const [ultimoTest, setUltimoTest] = useState(null);

  const proveedorInfo = PROVEEDORES.find(p => p.id === proveedor) || PROVEEDORES[0];

  // silencioso: refrescar sin la rueda (no desmonta el formulario DGII).
  const fetchIntegracion = useCallback(async (silencioso = false) => {
    if (!tenantId) return;
    if (silencioso !== true) setLoading(true);
    try {
      const { data, error } = await supabase
        .from('integraciones_fiscales')
        .select('*')
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (error && error.code !== 'PGRST116') throw error;

      if (data) {
        setIntegracion(data);
        setProveedor(data.proveedor || 'alegra');
        setConfig(data.config || {});
        rncCargadoRef.current = data.config?.rnc_emisor || '';
        setActivo(data.activo || false);
        setModo(data.modo || 'pruebas');
        setUltimoTest(data.ultimo_test);
      } else {
        setIntegracion(null);
        setProveedor('alegra');
        setConfig({});
        setActivo(false);
        setModo('pruebas');
        setUltimoTest(null);
      }
    } catch (err) {
      console.error('Error fetching integracion fiscal:', err);
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    fetchIntegracion();
  }, [fetchIntegracion]);

  const handleConfigChange = (key, value) => {
    setConfig(prev => ({ ...prev, [key]: value }));
  };

  const toggleSecret = (key) => {
    setShowSecrets(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async () => {
    // Validar que todos los campos requeridos están llenos
    const camposVacios = proveedorInfo.campos.filter(c => !config[c.key]?.trim());
    if (camposVacios.length > 0) {
      toast({
        variant: 'destructive',
        title: 'Campos requeridos',
        description: `Completa: ${camposVacios.map(c => c.label).join(', ')}`,
      });
      return;
    }

    setSaving(true);
    const problemaR = await problemaRnc(supabase, config.rnc_emisor, rncCargadoRef.current);
    if (problemaR) {
      toast({ variant: 'destructive', title: 'RNC del emisor mal escrito', description: problemaR, duration: 12000 });
      setSaving(false);
      return;
    }

    try {
      const payload = {
        tenant_id: tenantId,
        proveedor,
        config,
        activo,
        modo,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from('integraciones_fiscales')
        .upsert(payload, { onConflict: 'tenant_id' });

      if (error) throw error;

      refrescarFiscal?.({ avisar: true });
      toast({ title: 'Integración guardada', description: 'La configuración fiscal ha sido actualizada.' });
      await fetchIntegracion();
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!config.user && !config.api_key) {
      toast({ variant: 'destructive', title: 'Error', description: 'Ingresa las credenciales primero.' });
      return;
    }

    setTesting(true);
    try {
      // Llamar a Edge Function para probar conexión (no exponemos token en frontend)
      const { data: { session } } = await supabase.auth.getSession();

      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/emitir-fiscal`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          action: 'test_connection',
          proveedor,
          config,
        }),
      });

      const result = await resp.json();

      if (result.ok) {
        // Guardar último test exitoso
        await supabase
          .from('integraciones_fiscales')
          .update({ ultimo_test: new Date().toISOString() })
          .eq('tenant_id', tenantId);

        setUltimoTest(new Date().toISOString());
        toast({ title: 'Conexión exitosa', description: `Conectado a ${proveedorInfo.nombre} correctamente.` });
      } else {
        toast({ variant: 'destructive', title: 'Error de conexión', description: result.error || 'No se pudo conectar.' });
      }
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo probar la conexión: ' + err.message });
    } finally {
      setTesting(false);
    }
  };

  const handleDesactivar = async () => {
    if (!integracion) return;
    setSaving(true);
    try {
      const { data: apagadas, error } = await supabase
        .from('integraciones_fiscales')
        .update({ activo: false, updated_at: new Date().toISOString() })
        .eq('tenant_id', tenantId)
        .select('tenant_id');

      if (error) throw error;
      if (!apagadas?.length) throw new Error('No se desactivó (la empresa activa no coincide). Recarga la página e inténtalo otra vez.');
      setActivo(false);
      refrescarFiscal?.({ avisar: true });
      toast({ title: 'Integración desactivada', description: 'La facturación electrónica ha sido desactivada.' });
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally {
      setSaving(false);
    }
  };

  // DGII Directo: volver a encender tras «Desactivar» (las ventas hechas
  // mientras estuvo apagada no se emiten luego por la cola).
  const handleActivarDgii = async () => {
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke('emitir-fiscal', { body: { action: 'dgii_activar' } });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || 'No se pudo activar');
      await fetchIntegracion(true);
      refrescarFiscal?.({ avisar: true });
      toast({
        title: 'Facturación electrónica activada',
        description: data.modo === 'produccion' ? 'Desde la próxima venta se emiten e-CF reales.' : 'En pruebas: las ventas no gastan números reales.',
      });
    } catch (err) {
      toast({ variant: 'destructive', title: 'Error', description: err.message });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Estado actual */}
      <div className={`flex items-center justify-between p-3 rounded-lg border ${
        activo ? 'bg-emerald-50 border-emerald-200' : 'bg-gray-50 border-gray-200'
      }`}>
        <div className="flex items-center gap-2">
          {activo ? (
            <Wifi className="w-4 h-4 text-emerald-600" />
          ) : (
            <WifiOff className="w-4 h-4 text-gray-400" />
          )}
          <span className={`text-xs font-bold uppercase ${activo ? 'text-emerald-700' : 'text-gray-500'}`}>
            {activo ? `Conectado a ${proveedorInfo.nombre}` : 'Sin integración activa'}
          </span>
        </div>
        {ultimoTest && (
          <span className="text-[10px] text-gray-400">
            Última prueba: {new Date(ultimoTest).toLocaleDateString('es-DO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
      </div>

      {/* Selector de proveedor */}
      <div className="space-y-1.5">
        <Label className="text-[11px] font-bold text-gray-700 uppercase">Proveedor de Facturación Electrónica</Label>
        <Select value={proveedor} onValueChange={(v) => { setProveedor(v); setConfig({}); setShowSecrets({}); }}>
          <SelectTrigger className="h-10 font-bold">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PROVEEDORES.map(p => (
              <SelectItem key={p.id} value={p.id}>
                {p.nombre} — <span className="text-gray-400 text-xs">{p.descripcion}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Aviso si el proveedor seleccionado aun no esta implementado */}
      {proveedorInfo.proximamente && (
        <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-[12px] text-amber-800">
          <span className="font-bold">⚠ Emisión aún en desarrollo.</span> Puedes subir tu certificado .p12 y configurar los datos del emisor (Fase 2 ✅), pero la emisión real de e-CF empezará a funcionar cuando termine la Fase 3 del proyecto de integración nativa con DGII.
        </div>
      )}

      {/* Para DGII Directo: usar el uploader especializado de .p12 */}
      {proveedor === 'dgii_directo' && (
        <>
          <DgiiCertificadoUploader onGuardado={() => { fetchIntegracion(true); refrescarFiscal?.({ avisar: true }); }} />
          <DgiiSecuenciasEcf />
        </>
      )}

      {/* Campos dinámicos según proveedor (solo proveedores no-DGII directo) */}
      {proveedor !== 'dgii_directo' && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {proveedorInfo.campos.map(campo => (
          <div key={campo.key} className="space-y-1.5">
            <Label className="text-[11px] font-bold text-gray-700 uppercase">{campo.label}</Label>
            <div className="relative">
              <Input
                type={campo.type === 'password' && !showSecrets[campo.key] ? 'password' : 'text'}
                value={config[campo.key] || ''}
                onChange={(e) => handleConfigChange(campo.key, e.target.value)}
                // Claves de integración: que el navegador no meta la del login.
                name={`fiscal-${campo.key}`}
                autoComplete={campo.type === 'password' ? 'new-password' : 'off'}
                data-lpignore="true"
                data-1p-ignore="true"
                placeholder={campo.placeholder}
                className="h-10 pr-10"
              />
              {campo.type === 'password' && (
                <button
                  type="button"
                  onClick={() => toggleSecret(campo.key)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  tabIndex={-1}
                >
                  {showSecrets[campo.key] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      )}

      {/* Modo — en DGII Directo lo decide el Ambiente del bloque de arriba */}
      {proveedor !== 'dgii_directo' && (<>
      <div className="space-y-1.5">
        <Label className="text-[11px] font-bold text-gray-700 uppercase">Modo</Label>
        <Select value={modo} onValueChange={setModo}>
          <SelectTrigger className="h-10 w-56 font-bold">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="pruebas">Pruebas (sandbox)</SelectItem>
            <SelectItem value="produccion">Producción</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-[10px] text-gray-500 italic">
          En modo pruebas las facturas no se envían a la DGII.
        </p>
      </div>

      {/* Activar / Desactivar */}
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={activo}
            onChange={(e) => setActivo(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
          />
          <span className="text-xs font-bold text-gray-700 uppercase">Activar facturación electrónica</span>
        </label>
      </div>
      </>)}

      {/* Botones */}
      <div className="flex flex-wrap gap-2 pt-2">
        {proveedor !== 'dgii_directo' && (<>
        <Button
          onClick={handleTestConnection}
          disabled={testing || saving}
          variant="outline"
          className="gap-1.5 text-xs font-bold"
        >
          {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
          Probar Conexión
        </Button>

        <Button
          onClick={handleSave}
          disabled={saving || testing}
          className="gap-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-700"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Guardar Integración
        </Button>
        </>)}

        {integracion?.proveedor === 'dgii_directo' && !activo && proveedor === 'dgii_directo' && (
          <Button
            onClick={handleActivarDgii}
            disabled={saving}
            className="gap-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
            Activar
          </Button>
        )}

        {integracion && activo && (
          <Button
            onClick={handleDesactivar}
            disabled={saving}
            variant="outline"
            className="gap-1.5 text-xs font-bold text-red-600 border-red-200 hover:bg-red-50"
          >
            <WifiOff className="w-4 h-4" />
            Desactivar
          </Button>
        )}
      </div>
    </div>
  );
};

export default IntegracionFiscalSettings;
