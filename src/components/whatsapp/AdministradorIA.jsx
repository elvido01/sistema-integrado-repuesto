import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { invocarConSesion } from '@/lib/edgeInvoke';
import { Button } from '@/components/ui/button';
import { MotorComercialLuna } from '@/components/whatsapp/MotorComercialLuna';
import { PrivacidadLuna } from '@/components/whatsapp/PrivacidadLuna';
import { CentroAprendizajeLuna } from '@/components/whatsapp/CentroAprendizajeLuna';
import { ConocimientoComercialLuna } from '@/components/whatsapp/ConocimientoComercialLuna';

const nombres = { anterior: 'Configuración anterior', prueba: 'Luna solo en el simulador', luna: 'Luna en atención real' };

export function AdministradorIA({ tenantId }) {
  const [cfg, setCfg] = useState();
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [acepto, setAcepto] = useState(false);

  async function ejecutar(accion) {
    setOcupado(true);
    setAcepto(false);
    setMensaje('');
    try {
      const prueba = accion === 'verificar';
      const resultado = prueba ? await invocarConSesion('crm-agente', { verificar_modelo: tenantId }) : null;
      const { data, error } = await supabase.rpc('crm_ia_modelos',
        accion && !prueba ? { p_modo: accion, p_empresa: tenantId } : {});
      if (error || data?.empresa !== tenantId) throw new Error(error?.message || 'Revisa la empresa activa.');
      setCfg(data);
      if (prueba) setMensaje(resultado?.ok
        ? 'Herramientas, visión y JSON verificados en ' + (resultado.ms / 1000).toFixed(1) + ' s. Revisa el examen antes de activar.'
        : resultado?.error || 'No se confirmó la prueba.');
      else if (accion) setMensaje('Configuración guardada para esta empresa.');
    } catch (e) {
      setCfg(null);
      setMensaje(e.message || 'No se pudo consultar el administrador.');
    } finally { setOcupado(false); }
  }
  useEffect(() => { if (tenantId) ejecutar(); }, [tenantId]);
  if (cfg && !cfg.puede) return null;
  const activo = cfg?.modo === 'luna';
  const verificado = cfg?.verificado_en && Date.now() - Date.parse(cfg.verificado_en) < 86400000;
  return <section className="space-y-3 rounded-lg border bg-white p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Administrador de IA</h2>
      <span className="rounded bg-slate-100 px-2 py-1">{cfg ? nombres[cfg.modo] : 'Configuración pendiente'}</span>
    </div>
    {cfg && <>
      <div className="grid gap-2 sm:grid-cols-3">
        <p>Atención y clasificación<br /><b>{activo ? 'GPT-6 Luna' : 'GPT-4o mini'}</b></p>
        <p>Fotografías de clientes<br /><b>{activo ? 'GPT-6 Luna' : 'GPT-4o'}</b></p>
        <p>Simulador<br /><b>{cfg.modo === 'anterior' ? 'GPT-4o mini' : 'GPT-6 Luna'}</b></p>
      </div>
      <p className="text-xs text-slate-600">La prueba no envía mensajes. La activación cambia también el supervisor y el juez de sombra. El respaldo de redacción y evaluación con Luna es Gemini 3.5 Flash-Lite si está configurado. El audio conserva su configuración.</p>
      {cfg.modo === 'prueba' && <p>Verificar usa dos consultas de pago con datos ficticios. Después, usa «Examen» en el simulador.</p>}
      {cfg.modo === 'prueba' && verificado && <label className="flex items-center gap-2">
        <input type="checkbox" disabled={ocupado} checked={acepto} onChange={e => setAcepto(e.target.checked)} />
        Revisé el examen y quiero usar Luna con clientes de esta empresa.
      </label>}
    </>}
    <div className="flex flex-wrap gap-2">
      {!cfg && <Button disabled={ocupado} onClick={() => ejecutar()}>Actualizar</Button>}
      {cfg?.modo === 'anterior' && <Button disabled={ocupado} onClick={() => ejecutar('prueba')}>Probar Luna en simulador</Button>}
      {cfg?.modo === 'prueba' && <>
        <Button variant="outline" disabled={ocupado} onClick={() => ejecutar('verificar')}>Verificar Luna</Button>
        <Button disabled={ocupado || !verificado || !acepto} onClick={() => ejecutar('luna')}>Activar para clientes</Button>
      </>}
      {cfg && cfg.modo !== 'anterior' && <Button variant="outline" disabled={ocupado} onClick={() => ejecutar('anterior')}>Volver a la configuración anterior</Button>}
    </div>
    <p role="status">{ocupado ? 'Procesando…' : mensaje}</p>
    <MotorComercialLuna />
    <PrivacidadLuna />
    <ConocimientoComercialLuna />
    <CentroAprendizajeLuna />
  </section>;
}
