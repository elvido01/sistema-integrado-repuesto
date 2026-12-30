// =====================================================================
// AGENTE IA DEL CRM (28/11/2026)
// =====================================================================
// Cómo trabaja el agente de esta empresa (apagado / sugerir / automático
// limitado / automático), lo que hizo hoy, un SIMULADOR para probarlo sin
// conectar redes (demos de venta y pruebas antes de soltarlo) y la bitácora
// de lo que contestó o pasó a una persona. El agente vive en la función
// crm-agente; aquí solo se configura y se mira.
// =====================================================================
import React, { useCallback, useEffect, useState } from 'react';
import { Helmet } from 'react-helmet';
import { supabase } from '@/lib/customSupabaseClient';
import { invocarConSesion } from '@/lib/edgeInvoke';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Bot, Loader2, RefreshCw, RotateCcw, Save, Send, ShieldCheck, UserRound, AlertTriangle, Link2, Smartphone, ClipboardCheck, CheckCircle2, XCircle } from 'lucide-react';
import { CASOS_EXAMEN, correrExamen } from '@/lib/agenteExamen';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { AdministradorIA } from '@/components/whatsapp/AdministradorIA';
import LunaPrivada from '@/components/whatsapp/LunaPrivada';
import LunaDecisiones from '@/components/whatsapp/LunaDecisiones';
// (19/12/2026) Laboratorio 2.9.2.3-C: solo existe con «vite --mode laboratorio»; en la web normal no se genera.
const LaboratorioLuna = import.meta.env.MODE === 'laboratorio' ? React.lazy(() => import('@/components/whatsapp/LaboratorioLuna')) : null;
// (30/12/2026) Luna 3.2.6: aparte para no cargar el motor con la pantalla.
const OportunidadesLuna = React.lazy(() => import('@/components/whatsapp/OportunidadesLuna'));
import { ExistenciasSuplidor } from '@/components/whatsapp/ExistenciasSuplidor';
import { LunaSeguimiento } from '@/components/whatsapp/LunaSeguimiento';

// (28/11/2026) Solo superadmin: las redes conectadas por Zernio (función
// zernio-admin, que usa la llave guardada en Supabase). Aquí se conecta el
// WhatsApp de la tienda (coexistencia) y se liga cada cuenta a su empresa.
const RED_NOMBRE = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Messenger', tiktok: 'TikTok', youtube: 'YouTube' };
function RedesZernio({ tenantId }) {
  const { toast } = useToast();
  const [st, setSt] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [trabajando, setTrabajando] = useState('');
  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await invocarConSesion('zernio-admin', { accion: 'estado' });
      if (!r?.ok) throw new Error(r?.error || 'Sin respuesta');
      setSt(r);
    } catch (e) { toast({ variant: 'destructive', title: 'No se pudo leer Zernio', description: e.message }); }
    setCargando(false);
  }, [toast]);
  useEffect(() => { cargar(); }, [cargar]);
  const conectar = async (red = 'whatsapp') => {
    setTrabajando(`conectar_${red}`);
    try {
      const r = await invocarConSesion('zernio-admin', { accion: `conectar_${red}` });
      if (!r?.ok) throw new Error(r?.error || 'Sin enlace');
      window.open(r.authUrl, '_blank', 'noopener');
      toast(red === 'youtube'
        ? { title: 'Se abrió Google', description: 'Entra con la cuenta de Google dueña del canal de YouTube (si es cuenta de marca, escoge la de marca). Al terminar vuelve aquí, pulsa Actualizar y liga la cuenta: desde ahí los Shorts salen públicos.', duration: 12000 }
        : red === 'tiktok'
        ? { title: 'Se abrió TikTok', description: 'Entra con la cuenta del negocio (tiene que ser cuenta de empresa/Business) y acepta TODOS los permisos, también los de mensajes. Al terminar vuelve aquí, pulsa Actualizar y liga la cuenta.', duration: 12000 }
        : { title: 'Se abrió Meta', description: 'Entra con la cuenta de Facebook del negocio, escoge el número y escanea el QR con WhatsApp Business. Al terminar vuelve aquí y pulsa Actualizar.', duration: 12000 });
    } catch (e) { toast({ variant: 'destructive', title: 'No se pudo abrir la conexión', description: e.message, duration: 10000 }); }
    setTrabajando('');
  };
  const vincular = async (c) => {
    setTrabajando(c.id);
    try {
      const r = await invocarConSesion('zernio-admin', { accion: 'vincular', zernio_account_id: c.id, tenant_id: tenantId });
      if (!r?.ok) throw new Error(r?.error || 'No se ligó');
      toast({ title: 'Cuenta ligada a esta empresa', description: r.aviso || 'Desde ahora sus mensajes entran al Sales Hub.' });
      cargar();
    } catch (e) { toast({ variant: 'destructive', title: 'No se pudo ligar', description: e.message, duration: 10000 }); }
    setTrabajando('');
  };
  const quitar = async (c) => {
    if (!window.confirm(`¿Quitar de Zernio la cuenta ${RED_NOMBRE[c.platform] || c.platform} «${c.nombre || c.id}»? Deja de estar conectada.`)) return;
    setTrabajando(`quitar_${c.id}`);
    try {
      const r = await invocarConSesion('zernio-admin', { accion: 'quitar', zernio_account_id: c.id });
      if (!r?.ok) throw new Error(r?.error || 'No se quitó');
      toast({ title: 'Cuenta quitada de Zernio' });
      cargar();
    } catch (e) { toast({ variant: 'destructive', title: 'No se pudo quitar', description: e.message, duration: 10000 }); }
    setTrabajando('');
  };
  const sincronizar = async () => {
    setTrabajando('sync');
    try {
      const r = await invocarConSesion('zernio-admin', { accion: 'sincronizar_webhook' });
      if (!r?.ok) throw new Error(r?.error || 'No se sincronizó');
      toast({ title: 'Webhook al día', description: `Escucha ${r.webhook_cuentas} cuenta(s).` });
      cargar();
    } catch (e) { toast({ variant: 'destructive', title: 'No se pudo sincronizar', description: e.message, duration: 10000 }); }
    setTrabajando('');
  };
  const enWebhook = new Set(st?.webhook?.cuentas || []);
  const faltan = st?.faltan_en_webhook || [];
  return (
    <div className="border rounded-lg bg-white p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-800 flex items-center gap-2"><Link2 className="w-4 h-4" />Redes conectadas por Zernio <span className="text-[10px] font-normal text-slate-400">(solo superadmin)</span></h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={cargar} disabled={cargando}><RefreshCw className={`w-4 h-4 mr-1 ${cargando ? 'animate-spin' : ''}`} />Actualizar</Button>
          <Button size="sm" onClick={() => conectar('whatsapp')} disabled={!!trabajando}>{trabajando === 'conectar_whatsapp' ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Smartphone className="w-4 h-4 mr-1" />}Conectar WhatsApp</Button>
          <Button size="sm" variant="outline" onClick={() => conectar('tiktok')} disabled={!!trabajando}>{trabajando === 'conectar_tiktok' ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Link2 className="w-4 h-4 mr-1" />}Conectar TikTok</Button>
          <Button size="sm" variant="outline" onClick={() => conectar('youtube')} disabled={!!trabajando}>{trabajando === 'conectar_youtube' ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Link2 className="w-4 h-4 mr-1" />}Conectar YouTube</Button>
        </div>
      </div>
      <p className="text-[11px] text-slate-500">El número sigue funcionando en la app WhatsApp Business del teléfono (coexistencia). TikTok: cuenta de empresa; solo se contesta a quien escribe primero, hasta 10 mensajes en 48 h. Al conectar una cuenta, lígala a la empresa en esta lista para que sus mensajes entren.</p>
      {faltan.length > 0 && (
        <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded p-2 flex items-center justify-between gap-2">
          <span>{faltan.length} cuenta(s) ligada(s) que el webhook no está escuchando: sus mensajes no entran.</span>
          <Button size="sm" variant="outline" className="h-7" disabled={!!trabajando} onClick={sincronizar}>{trabajando === 'sync' ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Sincronizar webhook'}</Button>
        </div>
      )}
      <table className="w-full text-xs">
        <thead className="text-slate-500"><tr><th className="text-left py-1">Red</th><th className="text-left">Cuenta</th><th className="text-left">Empresa</th><th className="text-left">Webhook</th><th /></tr></thead>
        <tbody>
          {(st?.cuentas || []).map((c) => (
            <tr key={c.id} className="border-t">
              <td className="py-1.5">{RED_NOMBRE[c.platform] || c.platform}</td>
              <td>{c.nombre || '—'}{c.telefono ? <span className="text-slate-500"> · {c.telefono}</span> : null}{!c.activo ? <span className="text-red-600"> · desconectada</span> : null}</td>
              <td>{c.ligada ? c.ligada.empresa : <span className="text-amber-700">sin ligar</span>}</td>
              <td>{c.platform === 'youtube' ? <span className="text-slate-400" title="YouTube no tiene mensajes: por Zernio solo se publica">no aplica (solo publica)</span> : enWebhook.has(c.id) ? <span className="text-green-700">escucha</span> : <span className="text-slate-400">no</span>}</td>
              <td className="text-right">{!c.ligada && ['whatsapp', 'instagram', 'facebook', 'tiktok', 'youtube'].includes(c.platform) && (
                <Button size="sm" variant="outline" className="h-7" disabled={!!trabajando} onClick={() => vincular(c)}>{trabajando === c.id ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Ligar a esta empresa'}</Button>
              )}
              {!c.ligada && (
                <Button size="sm" variant="ghost" className="h-7 ml-1 text-red-600 hover:text-red-700" disabled={!!trabajando} onClick={() => quitar(c)}>{trabajando === `quitar_${c.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Quitar'}</Button>
              )}</td>
            </tr>
          ))}
          {!cargando && !(st?.cuentas || []).length && <tr><td colSpan={5} className="py-3 text-center text-slate-400">Sin cuentas en Zernio</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const MODOS = [
  { id: 'apagado', titulo: 'Apagado', texto: 'El agente no hace nada.' },
  { id: 'sugerir', titulo: 'Solo sugerir', texto: 'Redacta la respuesta y una persona la manda. Nada sale solo.' },
  { id: 'auto_limitado', titulo: 'Automático limitado', texto: 'Contesta solo precio, existencia, horario, ubicación, envío y saludos. Lo demás lo pasa a una persona.' },
  { id: 'auto', titulo: 'Automático', texto: 'Contesta todo lo que sea seguro. Reclamos, rebajas, pagos y lo que no sabe los pasa a una persona.' },
];
const CANALES = [{ id: 'whatsapp', nombre: 'WhatsApp' }, { id: 'instagram', nombre: 'Instagram' }, { id: 'facebook', nombre: 'Messenger' }, { id: 'tiktok', nombre: 'TikTok' }];

// (28/11/2026) Conversaciones PRIVADAS: el agente no las toca y por WhatsApp
// ni siquiera entran a MotoFlow (familia, proveedores, amigos). Es la misma
// lista "No copiar" que usaba el espejo (omni_chats_excluidos).
function ChatsPrivados() {
  const { toast } = useToast();
  const [lista, setLista] = useState([]);
  const [nombre, setNombre] = useState('');
  const [tel, setTel] = useState('');
  const [guardando, setGuardando] = useState(false);
  const cargar = useCallback(async () => {
    const { data, error } = await supabase.from('omni_chats_excluidos').select('id, clave, nombre, created_at')
      .like('clave', 'whatsapp:%').order('nombre', { ascending: true });
    if (error) { toast({ variant: 'destructive', title: 'No se pudo leer la lista', description: error.message }); return; }
    // Por número y también las que el espejo guardó POR NOMBRE (whatsapp:name:…).
    setLista(data || []);
  }, [toast]);
  useEffect(() => { cargar(); }, [cargar]);
  const agregar = async () => {
    if (!tel.trim()) return;
    setGuardando(true);
    const { data, error } = await supabase.rpc('crm_chat_privado_agregar', { p_nombre: nombre, p_telefono: tel });
    setGuardando(false);
    if (error) { toast({ variant: 'destructive', title: 'No se agregó', description: error.message }); return; }
    setNombre(''); setTel('');
    const b = Number(data?.conversaciones_borradas || 0);
    toast({ title: 'Chat privado agregado', description: `El agente no lo toca y sus WhatsApp ya no entran a MotoFlow.${b ? ` Se quitó del Sales Hub la conversación que ya había (${b}).` : ''}` });
    cargar();
  };
  const quitar = async (r) => {
    if (!window.confirm(`¿Quitar a ${r.nombre || r.clave} de los privados? Sus mensajes volverán a entrar al Sales Hub.`)) return;
    const { error } = await supabase.rpc('crm_chat_privado_quitar', { p_id: r.id });
    if (error) { toast({ variant: 'destructive', title: 'No se quitó', description: error.message }); return; }
    cargar();
  };
  const fmt = (c) => {
    if (c.startsWith('whatsapp:name:')) return 'por nombre';
    const d = c.replace('whatsapp:', '');
    return d.length === 11 && d.startsWith('1') ? `${d.slice(1, 4)}-${d.slice(4, 7)}-${d.slice(7)}` : `+${d}`;
  };
  return (
    <div className="border rounded-lg bg-white p-4 space-y-2">
      <h2 className="font-semibold text-slate-800">Conversaciones privadas</h2>
      <p className="text-[11px] text-slate-500">Familia, proveedores, amigos: el agente nunca les contesta, Hermes no aprende de esos chats y sus WhatsApp (por Zernio) no entran al Sales Hub. Al agregar uno se quita la conversación que ya hubiera entrado.</p>
      <div className="flex flex-wrap gap-2 items-end">
        <div className="flex-1 min-w-[160px]"><Label className="text-xs">Nombre</Label><Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Mami" /></div>
        <div className="w-44"><Label className="text-xs">Teléfono</Label><Input value={tel} onChange={(e) => setTel(e.target.value)} placeholder="8095551234" inputMode="tel" /></div>
        <Button onClick={agregar} disabled={guardando || !tel.trim()}>{guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Agregar'}</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {lista.map((r) => (
          <span key={r.id} className="inline-flex items-center gap-1 text-xs border rounded-full px-2 py-1 bg-slate-50">
            <b>{r.nombre || 'Sin nombre'}</b><span className="text-slate-500">{fmt(r.clave)}</span>
            <button type="button" className="ml-1 text-red-600 hover:underline" onClick={() => quitar(r)} title="Quitar de privados">×</button>
          </span>
        ))}
        {!lista.length && <span className="text-xs text-slate-400">Ninguna todavía.</span>}
      </div>
    </div>
  );
}
const DECISION = {
  respondio: { txt: 'Contestó solo', cls: 'bg-green-50 text-green-700 border-green-200' },
  escalo: { txt: 'Pasó a una persona', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  no_responder: { txt: 'No era cliente', cls: 'bg-slate-50 text-slate-500 border-slate-200' },
  omitido: { txt: 'No actuó', cls: 'bg-slate-50 text-slate-500 border-slate-200' },
  error: { txt: 'Error', cls: 'bg-red-50 text-red-700 border-red-200' },
};
const hora = (t) => (t ? new Date(t).toLocaleString('es-DO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

export default function CrmAgentePage() {
  const { toast } = useToast();
  const { isSuperAdmin, tenantId, profile } = useAuth();
  const [estado, setEstado] = useState(null);
  const [form, setForm] = useState({ modo: 'apagado', canales: ['instagram', 'facebook'], tope: 60, info: '' });
  const [guardando, setGuardando] = useState(false);
  const [acciones, setAcciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  // Simulador
  const [chat, setChat] = useState([]);
  const [texto, setTexto] = useState('');
  const [modoSim, setModoSim] = useState('');
  const [probando, setProbando] = useState(false);
  // Examen del agente (src/lib/agenteExamen.js)
  const [examen, setExamen] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    const [{ data: e, error: ee }, { data: a }] = await Promise.all([
      supabase.rpc('crm_agente_estado'),
      supabase.from('crm_agente_acciones')
        .select('id, created_at, decision, intencion, motivo, pregunta, respuesta, conversation:conversation_id (customer_name, platform)')
        .neq('decision', 'simulacion')
        .order('created_at', { ascending: false }).limit(50),
    ]);
    if (ee) toast({ variant: 'destructive', title: 'No se pudo leer el agente', description: ee.message });
    if (e) {
      setEstado(e);
      setForm({ modo: e.modo || 'apagado', canales: e.canales || [], tope: e.tope_dia ?? 60, info: e.info || '' });
    }
    setAcciones(a || []);
    setCargando(false);
  }, [toast]);
  useEffect(() => { cargar(); }, [cargar]);

  const guardar = async () => {
    const tope = Number(form.tope);
    if (String(form.tope).trim() === '' || !Number.isInteger(tope) || tope < 0 || tope > 1000) {
      toast({ variant: 'destructive', title: 'Máximo al día', description: 'Pon un número de 0 a 1000. Con 0 el agente no contesta nada solo.' });
      return;
    }
    setGuardando(true);
    const { error } = await supabase.rpc('crm_agente_config_guardar', {
      p_modo: form.modo, p_canales: form.canales, p_tope: tope, p_info: form.info,
    });
    setGuardando(false);
    if (error) { toast({ variant: 'destructive', title: 'No se guardó', description: error.message }); return; }
    toast({ title: 'Agente guardado', description: MODOS.find((m) => m.id === form.modo)?.titulo });
    cargar();
  };

  const probar = async () => {
    const pregunta = texto.trim();
    if (!pregunta || probando) return;
    const historial = chat.flatMap((c) => [{ quien: 'cliente', texto: c.pregunta }, ...(c.respuesta ? [{ quien: 'nosotros', texto: c.respuesta }] : [])]);
    setProbando(true);
    setTexto('');
    try {
      const r = await invocarConSesion('crm-agente', { simular: { historial, pregunta, canal: 'Instagram', modo: modoSim || undefined } });
      if (!r?.ok) throw new Error(r?.error || 'Sin respuesta');
      setChat((c) => [...c, { pregunta, ...r }]);
    } catch (e) {
      setChat((c) => [...c, { pregunta, error: e.message }]);
    } finally {
      setProbando(false);
    }
  };

  // Corre los casos fijos con el simulador: no envía ni guarda nada.
  const correrElExamen = async () => {
    if (examen?.corriendo) return;
    setExamen({ corriendo: true, hechos: 0, total: CASOS_EXAMEN.length });
    const modo = modoSim || (['auto_limitado', 'auto'].includes(form.modo) ? form.modo : 'auto_limitado');
    const res = await correrExamen(
      // (12/12/2026) Los casos de promoción traen promociones y búsqueda inventadas (solo simulación).
      (caso) => invocarConSesion('crm-agente', { simular: { historial: caso.historial || [], pregunta: caso.pregunta, canal: 'WhatsApp', modo,
        ...(caso.promociones ? { promociones: caso.promociones } : {}), ...(caso.busqueda ? { busqueda: caso.busqueda } : {}) } }),
      { alAvanzar: (hechos, total) => setExamen((e) => ({ ...e, hechos, total })) },
    );
    setExamen({ corriendo: false, modo, ...res });
  };

  const hoy = estado?.hoy || {};
  const autom = ['auto_limitado', 'auto'].includes(form.modo);
  const sinCanal = autom && !(estado?.canales_conectados || []).some((c) => form.canales.includes(c));

  return (
    <div className="p-3 md:p-4 space-y-4 max-w-6xl">
      <Helmet><title>Agente IA</title></Helmet>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bot className="w-6 h-6 text-blue-600" />
          <div>
            <h1 className="text-lg font-bold text-slate-800">Agente IA del CRM</h1>
            <p className="text-xs text-slate-500">Contesta a los clientes con el inventario y los precios reales. Tú decides hasta dónde llega solo.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={cargar} disabled={cargando}><RefreshCw className={`w-4 h-4 mr-1 ${cargando ? 'animate-spin' : ''}`} />Actualizar</Button>
      </div>

      {tenantId && <AdministradorIA key={tenantId} tenantId={tenantId} />}
      {tenantId && profile?.id && ['owner','admin'].includes(profile.role) &&
        <LunaPrivada key={tenantId + profile.id} tenantId={tenantId} />}
      {tenantId && profile?.id && <React.Suspense fallback={null}><OportunidadesLuna key={'luna326-' + tenantId} tenantId={tenantId} esAdmin={['owner','admin'].includes(profile.role)} /></React.Suspense>}
      {/* (19/12/2026) Luna 2.9.2.2: decisiones, comparador y compromisos — SOLO simulación (datos ficticios, sin red). */}
      {tenantId && profile?.id && ['owner','admin'].includes(profile.role) && <LunaDecisiones key={'luna2922-' + tenantId} />}
      {LaboratorioLuna && tenantId && ['owner','admin'].includes(profile?.role) && <React.Suspense fallback={null}><LaboratorioLuna key={'luna-lab-' + tenantId} /></React.Suspense>}
      {tenantId && ['owner','admin'].includes(profile?.role) && <ExistenciasSuplidor key={'suplidor-'+tenantId} tenantId={tenantId} />}
      {tenantId && ['owner','admin'].includes(profile?.role) && <LunaSeguimiento key={'luna27-'+tenantId} />}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {[['Contestó solo hoy', hoy.respondio, 'text-green-700'], ['Pasó a una persona', hoy.escalo, 'text-amber-700'], ['No actuó', hoy.omitido, 'text-slate-600'], ['Errores', hoy.error, 'text-red-700']].map(([t, n, c]) => (
          <div key={t} className="border rounded-lg bg-white p-3">
            <div className="text-[11px] text-slate-500">{t}</div>
            <div className={`text-2xl font-bold ${c}`}>{n ?? 0}</div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Configuración */}
        <div className="border rounded-lg bg-white p-4 space-y-3">
          <h2 className="font-semibold text-slate-800">Cómo trabaja</h2>
          <div className="space-y-2">
            {MODOS.map((m) => (
              <label key={m.id} className={`flex gap-2 items-start border rounded-md p-2 cursor-pointer ${form.modo === m.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200'}`}>
                <input type="radio" name="modo" className="mt-1" checked={form.modo === m.id} onChange={() => setForm((f) => ({ ...f, modo: m.id }))} />
                <span><b className="text-sm">{m.titulo}</b><span className="block text-xs text-slate-600">{m.texto}</span></span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-4 items-end">
            <div>
              <Label className="text-xs">Contesta en</Label>
              <div className="flex gap-3 mt-1">
                {CANALES.map((c) => (
                  <label key={c.id} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={form.canales.includes(c.id)}
                      onChange={(e) => setForm((f) => ({ ...f, canales: e.target.checked ? [...f.canales, c.id] : f.canales.filter((x) => x !== c.id) }))} />
                    {c.nombre}
                  </label>
                ))}
              </div>
            </div>
            <div className="w-36">
              <Label className="text-xs">Máximo al día</Label>
              <Input type="number" min={0} max={1000} value={form.tope} onChange={(e) => setForm((f) => ({ ...f, tope: e.target.value }))} />
            </div>
          </div>
          <p className="text-[11px] text-slate-500">WhatsApp: solo en el número conectado por Zernio. Los chats copiados por el espejo de la extensión no se pueden contestar desde aquí.</p>
          <div>
            <Label className="text-xs">Información de la tienda (horario, envíos, formas de pago)</Label>
            <Textarea rows={4} value={form.info} onChange={(e) => setForm((f) => ({ ...f, info: e.target.value }))}
              placeholder={'Ej.: Abrimos de lunes a sábado de 8:00 a 6:00. Domingo cerrado.\nEnviamos a todo el país por Caribe Tours.\nAceptamos efectivo, tarjeta y transferencia.'} />
            <p className="text-[11px] text-slate-500 mt-1">Horario y envíos: el agente los contesta solo si están escritos aquí. Precios, existencias y dirección los saca del sistema. Pagos, cuotas y rebajas siempre los pasa a una persona.</p>
          </div>
          {estado && !estado.tiene_hermes && autom && (
            <div className="text-xs bg-red-50 border border-red-200 text-red-800 rounded p-2 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />Esta empresa no tiene usuario Hermes: el agente no puede consultar el inventario. Hay que crearlo antes de encenderlo.</div>
          )}
          {sinCanal && (
            <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded p-2 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />Ninguna de esas redes está conectada por Zernio en esta empresa: no le va a llegar ningún mensaje.</div>
          )}
          <div className="flex justify-end">
            <Button onClick={guardar} disabled={guardando}>{guardando ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />}Guardar</Button>
          </div>
        </div>

        {/* Simulador */}
        <div className="border rounded-lg bg-white p-4 flex flex-col min-h-[420px]">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="font-semibold text-slate-800">Simulador</h2>
            <div className="flex items-center gap-2">
              <select className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs" value={modoSim} onChange={(e) => setModoSim(e.target.value)}>
                <option value="">Probar con: el modo guardado</option>
                <option value="auto_limitado">Probar con: automático limitado</option>
                <option value="auto">Probar con: automático</option>
              </select>
              <Button variant="outline" size="sm" title={`Prueba al agente con ${CASOS_EXAMEN.length} chats reales y dice cuántos hace bien. Córrelo antes de publicar un cambio del agente.`}
                onClick={correrElExamen} disabled={examen?.corriendo}>
                {examen?.corriendo ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <ClipboardCheck className="w-4 h-4 mr-1" />}
                {examen?.corriendo ? `${examen.hechos}/${examen.total}` : 'Examen'}
              </Button>
              <Button variant="ghost" size="sm" title="Empezar de nuevo" onClick={() => setChat([])}><RotateCcw className="w-4 h-4" /></Button>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 mb-2">Escribe como si fueras un cliente. Usa el inventario y los precios reales, pero no envía nada ni guarda nada.</p>
          <div className="flex-1 overflow-auto space-y-3 border rounded-md bg-slate-50 p-2">
            {chat.length === 0 && <div className="text-xs text-slate-400 text-center py-10">Prueba: «tienen banda de freno para CG150?» o «a qué hora abren?»</div>}
            {chat.map((c, i) => (
              <div key={i} className="space-y-1">
                <div className="flex justify-start"><div className="max-w-[85%] bg-white border rounded-lg px-3 py-1.5 text-sm"><UserRound className="w-3 h-3 inline mr-1 text-slate-400" />{c.pregunta}</div></div>
                {c.error ? (
                  <div className="text-xs text-red-700">No se pudo probar: {c.error}</div>
                ) : c.no_responder ? (
                  <div className="text-xs text-slate-500">{c.motivo}</div>
                ) : (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] space-y-1">
                      <div className="bg-blue-600 text-white rounded-lg px-3 py-1.5 text-sm whitespace-pre-wrap">{c.respuesta}</div>
                      <div className={`text-[11px] border rounded px-2 py-1 ${c.decision === 'respondio' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                        {c.decision === 'respondio' ? <><ShieldCheck className="w-3 h-3 inline mr-1" />La mandaría sola</> : <><UserRound className="w-3 h-3 inline mr-1" />Se la pasaría a una persona</>}
                        {' · '}{c.motivo}
                        {c.modelo && <div>Redacción · {c.modelo === 'codigo' ? 'Regla fija' : c.modelo}</div>}
                        {c.productos?.length ? <div className="text-slate-600 mt-0.5">Consultó: {c.productos.slice(0, 3).map((p) => p.descripcion || p.codigo).filter(Boolean).join(' · ')}</div> : null}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {probando && <div className="text-xs text-slate-500 flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />El agente está consultando el sistema…</div>}
          </div>
          <div className="flex gap-2 mt-2">
            <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Lo que escribe el cliente…"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); probar(); } }} disabled={probando} />
            <Button onClick={probar} disabled={probando || !texto.trim()}><Send className="w-4 h-4" /></Button>
          </div>
        </div>
      </div>

      {/* Resultado del examen */}
      {examen && !examen.corriendo && examen.resultados && (
        <div className="border rounded-lg bg-white">
          <div className="px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-slate-800">
              Examen del agente: <span className={examen.bien === examen.total ? 'text-green-700' : examen.bien >= examen.total * 0.85 ? 'text-amber-700' : 'text-red-700'}>{examen.bien} de {examen.total} bien</span>
              <span className="ml-2 text-xs font-normal text-slate-500">modo {examen.modo === 'auto' ? 'automático' : 'automático limitado'} · chats reales de la semana del 27/11</span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setExamen(null)}>Cerrar</Button>
          </div>
          <div className="divide-y text-xs">
            {[...examen.resultados].sort((a, b) => Number(a.ok) - Number(b.ok)).map(({ caso, r, ok, fallas }) => (
              <div key={caso.id} className="px-4 py-2 flex gap-2">
                {ok ? <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" /> : <XCircle className="w-4 h-4 text-red-600 shrink-0" />}
                <div className="min-w-0 flex-1">
                  <div><span className="text-slate-400">{caso.tema} · </span><b>«{caso.pregunta}»</b></div>
                  {!ok && <div className="text-red-700">{fallas.join(' · ')}</div>}
                  {!ok && (r?.respuesta || r?.motivo) && <div className="text-slate-500 whitespace-pre-wrap line-clamp-3">{r.respuesta || r.motivo}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Nombres y teléfonos de la familia: solo dueño, administrador o superadmin. */}
      {(isSuperAdmin || ['owner', 'admin'].includes(profile?.role)) && <ChatsPrivados />}

      {isSuperAdmin && <RedesZernio tenantId={tenantId} />}

      {/* Bitácora */}
      <div className="border rounded-lg bg-white">
        <div className="px-4 py-2 border-b font-semibold text-slate-800">Lo que hizo el agente</div>
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600">
              <tr><th className="text-left px-3 py-2">Cuándo</th><th className="text-left px-3 py-2">Cliente</th><th className="text-left px-3 py-2">Preguntó</th><th className="text-left px-3 py-2">Qué hizo</th><th className="text-left px-3 py-2">Respuesta / motivo</th></tr>
            </thead>
            <tbody>
              {acciones.length === 0 ? (
                <tr><td colSpan={5} className="text-center text-slate-400 py-6 text-xs">{cargando ? 'Cargando…' : 'Todavía no ha atendido a nadie.'}</td></tr>
              ) : acciones.map((a) => {
                const d = DECISION[a.decision] || DECISION.omitido;
                return (
                  <tr key={a.id} className="border-t align-top">
                    <td className="px-3 py-2 text-xs whitespace-nowrap">{hora(a.created_at)}</td>
                    <td className="px-3 py-2 text-xs">{a.conversation?.customer_name || '—'}<div className="text-slate-400">{a.conversation?.platform === 'facebook' ? 'Messenger' : a.conversation?.platform}</div></td>
                    <td className="px-3 py-2 text-xs max-w-[220px]">{a.pregunta}</td>
                    <td className="px-3 py-2"><span className={`text-[11px] border rounded px-1.5 py-0.5 whitespace-nowrap ${d.cls}`}>{d.txt}</span></td>
                    <td className="px-3 py-2 text-xs max-w-[380px]">
                      {a.respuesta && <div className="whitespace-pre-wrap">{a.respuesta}</div>}
                      {a.motivo && <div className="text-slate-500 mt-0.5">{a.motivo}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
