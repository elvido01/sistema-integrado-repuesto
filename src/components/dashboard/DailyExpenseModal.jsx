import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, HandCoins, ReceiptText, Check, Camera, X } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import MontoInput from '@/components/ui/MontoInput';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { generateGastoDiarioPDF } from '@/components/common/pdf/gastoDiarioPDF';
import { printGastoDiarioPOS } from '@/lib/printPOS';
import CuentaBancariaSelect from '@/components/bancos/CuentaBancariaSelect';
import { formatFechaDMY, formatDateForSupabase, rangoDelDia } from '@/lib/dateUtils';
import { subirComprobante } from '@/lib/subirComprobante';

// Hoy en Santo Domingo. toISOString() da la fecha UTC: después de las 8 pm
// el gasto salía con la fecha de mañana.
const todayISO = () => formatDateForSupabase(new Date());

const TIPOS_GASTO = [
  'Operativo',
  'Combustible',
  'Comida y dieta',
  'Casa',
  'Transporte',
  'Servicios',
  'Mantenimiento',
  'Nomina',
  'Administrativo',
  // Lo que se cobró al cliente y se le entrega a un tercero (GPS, seguro...).
  // Lo pone el modo "Pago a terceros"; aquí está para que al editar una de
  // esas filas el selector muestre su valor y no quede en blanco.
  'Terceros',
  'Otro',
];

const money = (v) => Number(v || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// "MotoPréstamos Los Naranjos" -> MPN · "CAMINERO MOTORS" -> CM
// El nombre completo de la empresa no cabe al lado de cada cliente. Se saca
// la inicial de cada palabra con peso, partiendo también las palabras
// pegadas (MotoPréstamos = Moto + Préstamos) para no perder la P.
const SIN_PESO = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'srl', 'sa', 'eirl']);
const siglas = (nombre) => {
  const s = String(nombre || '')
    .replace(/([a-záéíóúñ])([A-ZÁÉÍÓÚÑ])/g, '$1 $2')
    .replace(/[.,&()]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !SIN_PESO.has(w.toLowerCase()))
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return s.slice(0, 4);
};

// Fila enmarcada: rótulo a la izquierda, control a la derecha. Es la forma
// que ya tenía "Total a entregar" y la que se aplica a todo el formulario de
// terceros, para que cada dato ocupe una línea y no dos.
const FilaCampo = ({ label, children }) => (
  <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-1.5">
    <span className="text-xs font-semibold text-slate-600 shrink-0">{label}</span>
    <div className="min-w-0 flex justify-end">{children}</div>
  </div>
);

const DailyExpenseModal = ({ isOpen, onClose, gasto = null }) => {
  const { toast } = useToast();
  const { user, tenantId, empresa } = useAuth();
  const montoInputRef = useRef(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Foto del comprobante fiscal (opcional). Se sube DESPUÉS de guardar el gasto
  // y queda unida a él (gastos_comprobantes.gasto_id) "por revisar": así el
  // gasto puede entrar al 606. No cambia la caja ni el monto del gasto.
  const [comprobante, setComprobante] = useState(null);
  const comprobanteRef = useRef(null);
  const quitarComprobante = () => {
    setComprobante(null);
    if (comprobanteRef.current) comprobanteRef.current.value = '';
  };
  // Se lanza SIN esperar (subir + leer tarda varios segundos): el gasto ya
  // quedó guardado, el comprobante del gasto se imprime y la ventana se
  // cierra. Si falla, solo se avisa. Un gasto tiene UN comprobante.
  const adjuntarComprobante = (gastoId, fecha, monto, formaPago) => {
    const archivo = comprobante;
    quitarComprobante();
    if (!archivo || !gastoId) return;
    (async () => {
      const { data: ya } = await supabase.from('gastos_comprobantes').select('id')
        .eq('gasto_id', gastoId).neq('estado', 'descartado').limit(1); // revisado: solo importa si existe alguno, no cuál
      if (ya?.length) {
        toast({ variant: 'destructive', title: 'Ese gasto ya tiene su comprobante', description: 'No se subió otro. Revíselo o descártelo en Contabilidad → Comprobantes de gastos.', duration: 9000 });
        return;
      }
      const r = await subirComprobante(archivo, { tenantId, origen: 'web', gastoId, fecha, monto, formaPago });
      avisarComprobante(r);
    })().catch((e) => avisarComprobante({ ok: false, error: e?.message }));
  };
  const avisarComprobante = (r) => {
    if (r.ok) {
      toast({
        title: 'Comprobante guardado',
        description: `${r.sinLeer ? 'No se pudo leer solo: complete los datos. ' : ''}Revíselo en Contabilidad → Comprobantes de gastos y apruébelo para que entre al 606.`,
        duration: 8000,
      });
    } else {
      toast({
        variant: 'destructive',
        title: 'El gasto se guardó, pero el comprobante no',
        description: r.ilegible ? 'No se pudo abrir la foto (¿formato HEIC del iPhone?). Súbala como JPG en Comprobantes de gastos.'
          : r.repetido ? 'Ese comprobante (mismo RNC y NCF) ya estaba registrado.'
          : `${r.error || 'Error desconocido'}. Súbalo en Comprobantes de gastos.`,
        duration: 9000,
      });
    }
  };
  const [formData, setFormData] = useState({
    fecha: todayISO(),
    tipo_gasto: 'Operativo',
    monto: '',
    descripcion: '',
  });
  // De dónde sale el gasto:
  //   'efectivo' → la gaveta (resta de la caja, como siempre)
  //   'banco'    → una cuenta bancaria de la empresa (no resta de la caja)
  //   'externo'  → un tercero u otra cuenta (ej. lo pagó Odalys): SÍ es gasto
  //                de la empresa pero NO resta de la caja.
  const [pagaCon, setPagaCon] = useState('efectivo'); // 'efectivo' | 'banco' | 'externo'
  const [cuentaId, setCuentaId] = useState('');
  // Al editar un gasto que salió del banco no se cambia el origen aquí (habría
  // que revertir el movimiento bancario): se bloquea el selector.
  const [bancoLock, setBancoLock] = useState(false);
  // Gastos ya registrados hoy: clic para EDITAR (ej. el mandado costó menos)
  const [gastosHoy, setGastosHoy] = useState([]);
  const [editandoId, setEditandoId] = useState(null);
  const [huboCambios, setHuboCambios] = useState(false);

  // ---- FECHA ANTERIOR → CLAVE DE ADMINISTRADOR ------------------------
  // Guardar un gasto en un día que ya pasó (o sacarlo de un día pasado) lo
  // autoriza un administrador con su clave. La regla vive en el servidor
  // (sql/gasto_fecha_anterior_con_clave.sql). Aquí se adelanta la pregunta,
  // y si el servidor la exige igual (error P0G01) se abre el mismo cuadro.
  const [sinClaveFecha, setSinClaveFecha] = useState(true);
  const [fechaOriginal, setFechaOriginal] = useState(null); // al editar
  const [claveOpen, setClaveOpen] = useState(false);
  const [clave, setClave] = useState('');
  const [autorizando, setAutorizando] = useState(false);
  // { id, fecha, hasta } — una autorización = un guardado (máx. 10 min).
  const autFechaRef = useRef(null);
  const formRef = useRef(null);

  // El día pasado que toca este guardado: el de destino, o el de origen si
  // se está sacando un gasto de un día pasado. null = no toca días pasados.
  const diaPasadoTocado = () => {
    const hoy = todayISO();
    const f = formData.fecha;
    if (editandoId && f === fechaOriginal) return null;
    if (f && f < hoy) return f;
    if (editandoId && fechaOriginal && fechaOriginal < hoy) return fechaOriginal;
    return null;
  };
  const autorizacionVigente = (dia) => {
    const a = autFechaRef.current;
    return a && dia && a.fecha === dia && Date.now() < a.hasta ? a.id : null;
  };
  const necesitaClave = () => {
    const dia = diaPasadoTocado();
    return !sinClaveFecha && !!dia && !autorizacionVigente(dia);
  };
  // Lo que va en la fila. Al editar con cambio de fecha se manda siempre
  // (null si no hay) para no dejar una autorización de otra fecha.
  const campoAutorizacion = () => {
    const id = autorizacionVigente(diaPasadoTocado());
    if (editandoId) return formData.fecha !== fechaOriginal ? { autorizacion_fecha_id: id || null } : {};
    return id ? { autorizacion_fecha_id: id } : {};
  };
  const pedirClave = () => { setClave(''); setClaveOpen(true); };
  const esFaltaClave = (error) => error?.code === 'P0G01';

  const confirmarClave = async () => {
    const dia = diaPasadoTocado();
    if (!dia) { setClaveOpen(false); return; }
    setAutorizando(true);
    try {
      const { data, error } = await supabase.rpc('autorizar_gasto_fecha_anterior', {
        p_fecha: dia, p_password: clave,
      });
      if (error) throw error;
      if (!data?.ok) {
        toast({ variant: 'destructive', title: 'No autorizado', description: data?.error || 'Clave incorrecta.' });
        return;
      }
      autFechaRef.current = { id: data.id, fecha: dia, hasta: Date.now() + 9 * 60 * 1000 };
      setClaveOpen(false);
      setClave('');
      // Seguir con el guardado que se detuvo para pedir la clave.
      setTimeout(() => formRef.current?.requestSubmit(), 0);
    } catch (e) {
      toast({ variant: 'destructive', title: 'No se pudo autorizar', description: e.message });
    } finally {
      setAutorizando(false);
    }
  };

  // ---- PAGO A TERCEROS ------------------------------------------------
  // El GPS, el seguro, el casco, la placa y la matrícula NO son gastos de la
  // empresa: se le cobran al cliente dentro del precio de la moto y hay que
  // entregárselos a quien presta el servicio. El dinero SÍ sale de la caja,
  // pero no debe engordar el reporte de gastos. Ver sql/pagos_a_terceros.sql
  const [modo, setModo] = useState('gasto');        // 'gasto' | 'terceros'
  const [hayTerceros, setHayTerceros] = useState(false); // el catálogo existe
  const [conceptos, setConceptos] = useState([]);
  const [marcados, setMarcados] = useState({});     // { conceptoId: montoTexto }
  // El comprador financiado vive en la financiera del grupo (MotoPréstamos),
  // no en las 18 fichas de paso del dealer. Son 9,234: la búsqueda va al
  // servidor. Ver sql/clientes_terceros_financiera.sql
  const [busquedaCli, setBusquedaCli] = useState('');
  const [clientes, setClientes] = useState([]);
  const [buscandoCli, setBuscandoCli] = useState(false);
  const [cliente, setCliente] = useState(null); // { id, nombre, tenant_id, origen }

  // Lo que se le cobró al cliente y todavía no se le ha entregado a quien
  // presta el servicio. Sale de la solicitud de compra, que ya trae marcado
  // qué extras lleva la venta. Ver sql/terceros_pendientes_de_solicitud.sql
  const [pendientes, setPendientes] = useState([]);
  const [pendSel, setPendSel] = useState({});   // { "solicitudId|CONCEPTO": true }
  const [filtroPend, setFiltroPend] = useState('');
  const [modoManual, setModoManual] = useState(false); // pago sin solicitud

  const clavePend = (p) => `${p.solicitud_id}|${p.concepto}`;

  const pendFiltrados = useMemo(() => {
    const q = filtroPend.trim().toLowerCase();
    if (!q) return pendientes;
    return pendientes.filter(
      (p) => (p.cliente_nombre || '').toLowerCase().includes(q)
          || (p.concepto || '').toLowerCase().includes(q)
          || String(p.numero || '').includes(q)
    );
  }, [pendientes, filtroPend]);

  const totalPendientes = useMemo(
    () => pendientes.reduce((s, p) => s + (Number(p.monto) || 0), 0),
    [pendientes]
  );

  const totalTerceros = useMemo(() => {
    const manual = modoManual
      ? Object.values(marcados).reduce((s, v) => s + (Number(v) || 0), 0)
      : 0;
    const desdePend = pendientes
      .filter((p) => pendSel[clavePend(p)])
      .reduce((s, p) => s + (Number(p.monto) || 0), 0);
    return manual + desdePend;
  }, [marcados, pendientes, pendSel, modoManual]);

  // Catálogo de conceptos con su monto fijo. Si la tabla todavía no existe
  // (SQL sin correr), el modo simplemente no aparece y el modal sigue igual.
  const cargarConceptos = async () => {
    if (!tenantId) return;
    const { data, error } = await supabase
      .from('conceptos_terceros')
      .select('id, nombre, monto')
      .eq('tenant_id', tenantId)
      .eq('activo', true)
      .order('orden', { ascending: true });
    if (error) { setHayTerceros(false); return; }
    setConceptos(data || []);
    setHayTerceros((data || []).length > 0);
  };

  const cargarPendientes = async () => {
    const { data, error } = await supabase.rpc('get_terceros_pendientes');
    // Si el RPC no existe todavía, el modo manual sigue funcionando solo.
    if (error) { setPendientes([]); setModoManual(true); return; }
    setPendientes(data || []);
    setModoManual((data || []).length === 0);
  };

  // Busca en el catálogo propio Y en el de la financiera del grupo. Si el RPC
  // no existe todavía (SQL sin correr), cae al catálogo propio: el buscador
  // sigue sirviendo, solo que sin los clientes de la financiera.
  const buscarClientes = async (texto) => {
    if (!tenantId) return;
    setBuscandoCli(true);
    try {
      const { data, error } = await supabase.rpc('buscar_clientes_con_financiera', {
        p_busqueda: texto || '',
        p_limite: 40,
      });
      if (error) throw error;
      setClientes(data || []);
    } catch {
      const q = (texto || '').trim();
      let sel = supabase.from('clientes').select('id, nombre, tenant_id').eq('tenant_id', tenantId).eq('activo', true);
      if (q) sel = sel.ilike('nombre', `%${q}%`);
      const { data } = await sel.order('nombre', { ascending: true }).limit(40);
      setClientes((data || []).map((c) => ({ ...c, origen: '', es_financiera: false })));
    } finally {
      setBuscandoCli(false);
    }
  };

  const toggleConcepto = (c) => {
    setMarcados((prev) => {
      const next = { ...prev };
      if (next[c.id] !== undefined) delete next[c.id];
      else next[c.id] = String(Number(c.monto) || '');
      return next;
    });
  };

  const cargarGastosHoy = async () => {
    if (!tenantId) return;
    const { data } = await supabase
      .from('gastos_diarios')
      .select('id, fecha, tipo_gasto, monto, descripcion, afecta_caja, cuenta_bancaria_id, es_tercero, concepto_tercero')
      .eq('tenant_id', tenantId)
      .eq('fecha', todayISO())
      .eq('anulado', false)
      .order('created_at', { ascending: false });
    setGastosHoy(data || []);
  };

  const resetForm = () => {
    setEditandoId(null);
    setFechaOriginal(null);
    setFormData({ fecha: todayISO(), tipo_gasto: 'Operativo', monto: '', descripcion: '' });
    setPagaCon('efectivo');
    setCuentaId('');
    setBancoLock(false);
    setMarcados({});
    setCliente(null);
    setBusquedaCli('');
    setPendSel({});
    setFiltroPend('');
    quitarComprobante();
  };

  // Buscar mientras se escribe, sin disparar una consulta por tecla.
  useEffect(() => {
    if (!isOpen || modo !== 'terceros') return;
    // Sin texto no hay lista que llenar: no se consulta.
    if (!busquedaCli.trim()) { setClientes([]); return; }
    const t = setTimeout(() => buscarClientes(busquedaCli), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, modo, busquedaCli, tenantId]);

  const editarGasto = (g) => {
    setEditandoId(g.id);
    setFechaOriginal(g.fecha);
    // Corregir un pago a terceros se hace con el formulario normal: solo
    // cambian monto/descripción. La marca de tercero no se toca (el update
    // no la incluye), así que la fila sigue fuera del reporte de gastos.
    setModo('gasto');
    setFormData({ fecha: g.fecha, tipo_gasto: g.tipo_gasto || 'Operativo', monto: String(g.monto), descripcion: g.descripcion || '' });
    // Origen actual: banco (bloqueado), externo (no afecta caja) o efectivo.
    if (g.cuenta_bancaria_id) {
      setPagaCon('banco'); setCuentaId(g.cuenta_bancaria_id); setBancoLock(true);
    } else {
      setPagaCon(g.afecta_caja === false ? 'externo' : 'efectivo'); setCuentaId(''); setBancoLock(false);
    }
    setTimeout(() => { montoInputRef.current?.focus(); montoInputRef.current?.select(); }, 80);
  };

  // Eliminar (anular): p. ej. se mandó a comprar algo y no se compró
  const eliminarGasto = async () => {
    if (!editandoId) return;
    if (!window.confirm(`¿Eliminar este gasto de RD$${formData.monto}? El dinero vuelve a la caja.`)) return;
    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('gastos_diarios').update({ anulado: true }).eq('id', editandoId);
      if (error) throw error;
      toast({ title: 'Gasto eliminado', description: 'El monto regresó a la caja del día.' });
      setHuboCambios(true);
      resetForm();
      await cargarGastosHoy();
    } catch (error) {
      toast({ variant: 'destructive', title: 'No se pudo eliminar', description: error.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      // Doble clic en la tarjeta del dashboard: abre directo en edición
      if (gasto?.id) editarGasto(gasto);
      else { setModo('gasto'); resetForm(); }
      quitarComprobante();
      setHuboCambios(false);
      setClaveOpen(false);
      setClave('');
      autFechaRef.current = null; // nunca la de otra empresa u otro usuario
      // Si la función aún no existe (SQL sin correr), se deja como antes.
      supabase.rpc('gasto_fecha_anterior_sin_clave')
        .then(({ data, error }) => setSinClaveFecha(error ? true : !!data));
      cargarGastosHoy();
      cargarConceptos();
      cargarPendientes();
      setTimeout(() => {
        montoInputRef.current?.focus();
        montoInputRef.current?.select();
      }, 80);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, gasto]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleTipoChange = (value) => {
    setFormData(prev => ({ ...prev, tipo_gasto: value }));
  };

  // Guarda uno o varios pagos a terceros de un solo golpe (GPS + seguro es lo
  // normal). Cada concepto queda en su propia fila: así se sabe qué se pagó,
  // no solo cuánto salió.
  const guardarTerceros = async () => {
    // Dos orígenes: lo que estaba pendiente de una venta (lo normal) y un
    // pago suelto sin solicitud. Se pueden guardar juntos.
    const desdePend = pendientes.filter((p) => pendSel[clavePend(p)]);
    const filas = modoManual
      ? conceptos
          .filter((c) => marcados[c.id] !== undefined)
          .map((c) => ({ concepto: c, monto: Number(marcados[c.id]) }))
      : [];

    if (filas.length === 0 && desdePend.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Nada marcado',
        description: 'Marca lo que se está entregando, de la lista de pendientes o del pago suelto.',
      });
      return;
    }
    const sinMonto = filas.find((f) => !Number.isFinite(f.monto) || f.monto <= 0);
    if (sinMonto) {
      toast({
        variant: 'destructive',
        title: `Falta el monto de ${sinMonto.concepto.nombre}`,
        description: 'Escribe cuánto se paga. Queda guardado como el valor fijo para la próxima vez.',
      });
      return;
    }
    if (pagaCon === 'banco' && !cuentaId) {
      toast({ variant: 'destructive', title: 'Falta la cuenta', description: 'Elige de qué cuenta bancaria sale el pago.' });
      return;
    }
    if (necesitaClave()) { pedirClave(); return; }

    setIsSubmitting(true);
    try {
      const desdeBanco = pagaCon === 'banco' && cuentaId;
      const esExterno = pagaCon === 'externo';

      const comun = {
        tenant_id: tenantId,
        fecha: formData.fecha,
        tipo_gasto: 'Terceros',
        usuario_id: user?.id || null,
        cuenta_bancaria_id: desdeBanco ? cuentaId : null,
        afecta_caja: !(desdeBanco || esExterno),
        es_tercero: true,
        ...campoAutorizacion(),
      };

      const { data: creados, error } = await supabase.from('gastos_diarios').insert([
        // Lo que venía pendiente de una venta: queda amarrado a su solicitud,
        // que es lo que lo saca de la lista de pendientes.
        ...desdePend.map((p) => ({
          ...comun,
          monto: Number(p.monto),
          descripcion: `${p.concepto} — ${p.cliente_nombre} (Sol. ${p.numero})`,
          concepto_tercero: p.concepto,
          solicitud_id: p.solicitud_id,
          cliente_id: p.cliente_id || null,
          cliente_tenant_id: p.cliente_id ? tenantId : null,
        })),
        // Pago suelto, sin solicitud detrás.
        ...filas.map((f) => ({
          ...comun,
          monto: f.monto,
          descripcion: cliente ? `${f.concepto.nombre} — ${cliente.nombre}` : f.concepto.nombre,
          concepto_tercero: f.concepto.nombre,
          // El id puede ser de la financiera del grupo: sin saber de qué
          // empresa es, un cruce filtrado por tenant perdería la fila.
          cliente_id: cliente?.id || null,
          cliente_tenant_id: cliente?.tenant_id || null,
        })),
      ]).select('id, monto, concepto_tercero, descripcion');

      if (error) throw error;
      autFechaRef.current = null; // una autorización = un guardado

      // Si se corrigió un monto, ese pasa a ser el valor fijo del concepto.
      // Así casco/placa/matrícula se configuran solas la primera vez que se
      // pagan, sin mandar a nadie a una pantalla de configuración.
      const cambiados = filas.filter((f) => Number(f.concepto.monto) !== f.monto);
      // (03/12/2026) Con .select() y revisado: un update sin filas devuelve 204 sin
      // error y el monto nuevo no quedaba, sin que nadie se enterara. El pago ya está
      // guardado: nada de aquí puede cortar el resto (banco, aviso final). El fallo va
      // DENTRO del aviso final (solo cabe un toast: uno aparte lo tapaba el verde).
      let sinMontoNuevo = [];
      if (cambiados.length > 0) {
        try {
          const res = await Promise.all(cambiados.map((f) =>
            supabase.from('conceptos_terceros')
              .update({ monto: f.monto, updated_at: new Date().toISOString() })
              .eq('id', f.concepto.id)
              .select('id')
          ));
          sinMontoNuevo = cambiados.filter((_, i) => res[i].error || !res[i].data?.length).map((f) => f.concepto.nombre);
        } catch {
          sinMontoNuevo = cambiados.map((f) => f.concepto.nombre);
        }
        try { await cargarConceptos(); } catch { /* la lista se recarga al volver a abrir */ }
      }

      // Pagado por banco: sale de la cuenta y no de la gaveta. Un movimiento
      // por concepto, para que el estado de cuenta diga qué fue cada salida.
      if (desdeBanco) {
        for (const row of creados || []) {
          const { error: movErr } = await supabase.rpc('registrar_movimiento_bancario_compartido', {
            p_cuenta_id: cuentaId,
            p_tipo: 'SALIDA',
            p_monto: Number(row.monto),
            p_concepto: `Pago a terceros: ${row.descripcion || row.concepto_tercero}`,
            p_referencia: null,
            p_origen_tipo: 'gasto',
            p_origen_id: row.id,
            p_fecha: formData.fecha || null,
          });
          if (movErr) {
            toast({
              variant: 'destructive',
              title: 'Pago registrado, pero el banco no cuadró',
              description: `No se descontó de la cuenta (${movErr.message}). Regístralo a mano en Cuentas Bancarias.`,
            });
            break;
          }
        }
      }

      const nombres = [...desdePend.map((p) => p.concepto), ...filas.map((f) => f.concepto.nombre)];
      toast({
        ...(sinMontoNuevo.length ? { variant: 'destructive', duration: 12000 } : {}),
        title: sinMontoNuevo.length ? 'Entregado a terceros, pero sin el monto nuevo' : 'Entregado a terceros',
        description: `${nombres.join(' + ')} · RD$${money(totalTerceros)}. ${
          desdeBanco ? 'Salió de la cuenta bancaria.' : esExterno ? 'No afecta la caja.' : 'Salió de la caja.'
        } No cuenta como gasto de la empresa.${
          sinMontoNuevo.length ? ` OJO: no se guardó el monto nuevo de ${sinMontoNuevo.join(' y ')}; la próxima vez saldrá el anterior.` : ''
        }`,
      });

      setHuboCambios(true);
      setMarcados({});
      setCliente(null);
      setBusquedaCli('');
      setPendSel({});
      await Promise.all([cargarGastosHoy(), cargarPendientes()]);
    } catch (error) {
      if (esFaltaClave(error)) { autFechaRef.current = null; setSinClaveFecha(false); pedirClave(); return; }
      toast({
        variant: 'destructive',
        title: 'Error al guardar',
        description: error.message || 'No se pudo registrar el pago a terceros.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (modo === 'terceros') { await guardarTerceros(); return; }

    const monto = Number(formData.monto);

    if (!tenantId) {
      toast({ variant: 'destructive', title: 'Error', description: 'No se encontro el tenant de la empresa.' });
      return;
    }

    if (!Number.isFinite(monto) || monto <= 0) {
      toast({ variant: 'destructive', title: 'Monto invalido', description: 'Digite un monto mayor que cero.' });
      return;
    }

    if (pagaCon === 'banco' && !cuentaId) {
      toast({ variant: 'destructive', title: 'Falta la cuenta', description: 'Elige de qué cuenta bancaria sale el gasto.' });
      return;
    }
    if (necesitaClave()) { pedirClave(); return; }

    // (30/11/2026) La nómina del módulo Nómina ya sale de la caja sola: teclearla
    // otra vez como gasto la resta dos veces (MotoPréstamos, 65,000).
    if (!editandoId && pagaCon !== 'banco' && pagaCon !== 'externo'
      && /n[oó]mina/i.test(`${formData.tipo_gasto || ''} ${formData.descripcion || ''}`)) {
      setIsSubmitting(true); // antes de esperar: un doble clic lo guardaba dos veces
      // Ese día y los dos de antes: la pagan de noche y la teclean al otro día.
      const { desde, hasta } = rangoDelDia(formData.fecha);
      const desde2 = new Date(new Date(desde).getTime() - 2 * 86400000).toISOString();
      let ya = null;
      let errNom = null;
      try {
        ({ data: ya, error: errNom } = await supabase.rpc('cierre_compromisos_ocultos', { p_tenant: tenantId, p_desde: desde2, p_hasta: hasta }));
      } catch (err) { errNom = err; }
      setIsSubmitting(false);
      if (errNom && !window.confirm('No se pudo revisar si esa nómina ya se pagó en el módulo Nómina. Si ya se pagó ahí, se restaría dos veces.\n\n¿Registrar el gasto de todos modos?')) return;
      const total = (Array.isArray(ya) ? ya : [])
        .filter((c) => String(c.tipo || '').toLowerCase() === 'nomina')
        .reduce((s, c) => s + (Number(c.monto_efectivo) || 0), 0);
      if (total > 0 && !window.confirm(
        `Ya salió de la caja una nómina pagada en el módulo Nómina (ese día o los dos anteriores): RD$ ${total.toLocaleString('en-US', { minimumFractionDigits: 2 })}.\n\n`
        + 'Si es la misma, NO la registres: se restaría dos veces.\n\n'
        + 'Cancelar = no registrarla.\nAceptar = es otro pago de nómina distinto.')) return;
    }

    setIsSubmitting(true);
    try {
      if (editandoId) {
        // Corrección de un gasto ya registrado (ej. costó menos de lo anotado).
        // Si el gasto no salió del banco, se puede cambiar entre efectivo y
        // externo (afecta o no la caja). Los de banco no se tocan aquí.
        const upd = {
          fecha: formData.fecha,
          tipo_gasto: formData.tipo_gasto,
          monto,
          descripcion: formData.descripcion.trim(),
          ...campoAutorizacion(),
        };
        if (!bancoLock) upd.afecta_caja = pagaCon !== 'externo';
        // (03/12/2026) La marca de tercero sigue al tipo: Gestión Empresarial y el
        // Ayudante contable excluyen por ella. Un GPS corregido a "Operativo" vuelve a
        // ser gasto; un gasto pasado a "Terceros" deja de serlo.
        upd.es_tercero = formData.tipo_gasto === 'Terceros';
        const { data: actualizados, error } = await supabase
          .from('gastos_diarios').update(upd).eq('id', editandoId).select('id');
        if (error) throw error;
        // 204 sin error puede ser cero filas (otra empresa activa, RLS).
        if (!actualizados?.length) throw new Error('No se actualizó el gasto. Recarga la lista y vuelve a intentarlo.');
        autFechaRef.current = null;
        toast({ title: 'Gasto actualizado', description: 'La caja se recalcula con el nuevo monto.' });
        adjuntarComprobante(editandoId, formData.fecha, monto, bancoLock ? '02' : null);
        setHuboCambios(true);
        setIsSubmitting(false);
        // Si viniste con doble clic sobre un gasto, ya terminaste: cerrar.
        // Si abriste en "Nuevo", el modal queda abierto para seguir revisando.
        if (gasto?.id) { onClose(true); return; }
        resetForm();
        await cargarGastosHoy();
        return;
      }

      const desdeBanco = pagaCon === 'banco' && cuentaId;
      const esExterno = pagaCon === 'externo';
      const { data: gastoCreado, error } = await supabase.from('gastos_diarios').insert({
        tenant_id: tenantId,
        fecha: formData.fecha,
        tipo_gasto: formData.tipo_gasto,
        monto,
        descripcion: formData.descripcion.trim(),
        usuario_id: user?.id || null,
        cuenta_bancaria_id: desdeBanco ? cuentaId : null,
        // Banco de la empresa o tercero (Odalys): NO resta de la gaveta.
        afecta_caja: !(desdeBanco || esExterno),
        ...campoAutorizacion(),
      }).select('id').single();

      if (error) throw error;
      autFechaRef.current = null;

      // Pagado por banco: sale de la cuenta (y NO de la gaveta). Idempotente
      // por el id del gasto; si falla, el gasto igual quedó registrado.
      if (desdeBanco) {
        const { error: movErr } = await supabase.rpc('registrar_movimiento_bancario_compartido', {
          p_cuenta_id: cuentaId,
          p_tipo: 'SALIDA',
          p_monto: monto,
          p_concepto: `Gasto ${formData.tipo_gasto}: ${formData.descripcion.trim()}`.trim(),
          p_referencia: null,
          p_origen_tipo: 'gasto',
          p_origen_id: gastoCreado?.id || null,
          p_fecha: formData.fecha || null,
        });
        if (movErr) {
          toast({
            variant: 'destructive',
            title: 'Gasto registrado, pero el banco no cuadró',
            description: `No se descontó de la cuenta (${movErr.message}). Regístralo a mano en Cuentas Bancarias.`,
          });
        }
      }

      // Banco = cheque/transferencia (02) en el 606; efectivo o externo, lo que lea la foto.
      adjuntarComprobante(gastoCreado?.id, formData.fecha, monto, desdeBanco ? '02' : null);

      toast({
        title: 'Gasto diario registrado',
        description: desdeBanco
          ? 'El gasto salió de la cuenta bancaria.'
          : esExterno
            ? 'Registrado como gasto de la empresa (no afecta la caja).'
            : 'El gasto fue descontado de caja.',
      });

      // Comprobante de gasto segun el formato configurado (Config. del Sistema)
      try {
        const gastoComprobante = {
          fecha: formData.fecha,
          tipo_gasto: formData.tipo_gasto,
          monto,
          descripcion: formData.descripcion.trim(),
        };
        const formato = empresa?.formato_comprobante_pago || 'pdf';
        if (formato === 'pos_80mm') {
          printGastoDiarioPOS(gastoComprobante, '80mm');
        } else if (formato === 'pos_4inch') {
          printGastoDiarioPOS(gastoComprobante, '4inch');
        } else {
          generateGastoDiarioPDF(gastoComprobante, empresa || {});
        }
      } catch (pdfErr) {
        console.warn('No se pudo generar el comprobante de gasto:', pdfErr);
      }

      onClose(true);
    } catch (error) {
      if (esFaltaClave(error)) { autFechaRef.current = null; setSinClaveFecha(false); pedirClave(); return; }
      toast({
        variant: 'destructive',
        title: 'Error al guardar',
        description: error.message || 'No se pudo registrar el gasto diario.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(huboCambios); }}>
      {/* DialogContent es un GRID: sus hijos nacen con min-width:auto y no
          encogen por debajo de su contenido, así que se salen del cuadro en
          vez de ajustarse. Por eso el switch y el formulario llevan min-w-0.
          Nada de overflow-x oculto: si algo no cabe hay que arreglarlo, no
          taparlo. */}
      <DialogContent className="max-w-md sm:max-w-md max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editandoId ? 'Editar Gasto' : modo === 'terceros' ? 'Pago a terceros' : 'Gastos Diarios'}
          </DialogTitle>
          <DialogDescription>
            {editandoId
              ? 'Corrige el monto o la descripción del gasto seleccionado.'
              : modo === 'terceros'
                ? 'Se cobró al cliente y se le entrega a quien presta el servicio. Sale de la caja, pero no es gasto.'
                : 'Registra una salida de efectivo para rebajarla de caja.'}
          </DialogDescription>
        </DialogHeader>

        {/* Los dos tipos de salida son cosas distintas y por eso el formulario
            cambia entero: un gasto es plata de la empresa, un pago a terceros
            es plata del cliente que va de paso. */}
        {!editandoId && hayTerceros && (
          <div className="min-w-0 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setModo('gasto')}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold uppercase transition-colors ${
                modo === 'gasto'
                  ? 'bg-rose-50 border-rose-300 text-rose-700'
                  : 'bg-white border-slate-200 text-slate-400 hover:bg-slate-50'
              }`}
            >
              <ReceiptText className="w-4 h-4 shrink-0" /> Gasto
            </button>
            <button
              type="button"
              onClick={() => setModo('terceros')}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold uppercase transition-colors ${
                modo === 'terceros'
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                  : 'bg-white border-slate-200 text-slate-400 hover:bg-slate-50'
              }`}
            >
              <HandCoins className="w-4 h-4 shrink-0" /> Terceros
            </button>
          </div>
        )}

        <form ref={formRef} onSubmit={handleSubmit} className={`min-w-0 py-3 ${modo === 'terceros' ? 'space-y-2.5' : 'space-y-4'}`}>
          {/* En terceros, cada dato es una fila enmarcada: rótulo a la
              izquierda, valor a la derecha. Rótulo encima del campo gastaba el
              doble de alto y dejaba media línea vacía al lado de cada uno. */}
          {modo === 'terceros' && (
            <FilaCampo label="Fecha">
              <Input
                id="fecha-gasto"
                name="fecha"
                type="date"
                value={formData.fecha}
                onChange={handleChange}
                required
                className="h-7 w-[150px] px-2 text-xs border-slate-200"
              />
            </FilaCampo>
          )}

          {modo === 'gasto' && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="fecha-gasto-simple">Fecha</Label>
                <Input
                  id="fecha-gasto-simple"
                  name="fecha"
                  type="date"
                  value={formData.fecha}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tipo-gasto">Tipo de gasto</Label>
                <Select value={formData.tipo_gasto} onValueChange={handleTipoChange}>
                  <SelectTrigger id="tipo-gasto">
                    <SelectValue placeholder="Seleccione" />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS_GASTO.map(tipo => (
                      <SelectItem key={tipo} value={tipo}>{tipo}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {modo === 'gasto' ? (
            <div className="space-y-2">
              <Label htmlFor="monto-gasto">Monto (DOP)</Label>
              <MontoInput
                as={Input}
                ref={montoInputRef}
                id="monto-gasto"
                name="monto"
                value={formData.monto}
                onChange={(v) => setFormData((prev) => ({ ...prev, monto: v }))}
                placeholder="0.00"
                required
              />
            </div>
          ) : (
            <>
              {/* Un clic por servicio. El monto viene fijo y se puede corregir:
                  si se corrige, ese pasa a ser el valor de ahí en adelante. */}
              {/* LO QUE FALTA ENTREGAR. Sale de la solicitud de compra, que
                  ya trae marcado qué extras lleva la venta. No hay que
                  acordarse de nada: se marca lo que se está entregando. */}
              {pendientes.length > 0 && (
                <div className="rounded-lg border border-amber-200 overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-3 py-1 bg-amber-50">
                    <span className="text-xs font-semibold text-amber-800">Falta por entregar</span>
                    <span className="text-xs font-black text-amber-800">RD${money(totalPendientes)}</span>
                  </div>
                  {pendientes.length > 6 && (
                    <div className="px-2 py-1 border-t border-amber-100">
                      <Input
                        value={filtroPend}
                        onChange={(ev) => setFiltroPend(ev.target.value)}
                        placeholder="Filtrar por cliente…"
                        className="h-7 px-2 text-xs border-slate-200"
                      />
                    </div>
                  )}
                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border-t border-amber-100">
                    {pendFiltrados.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-slate-400 italic">Nada con ese nombre.</p>
                    ) : pendFiltrados.map((p) => {
                      const k = clavePend(p);
                      const on = !!pendSel[k];
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setPendSel((prev) => {
                            const next = { ...prev };
                            if (next[k]) delete next[k]; else next[k] = true;
                            return next;
                          })}
                          className={`w-full flex items-center gap-2 px-2 py-1 text-left transition-colors ${on ? 'bg-indigo-50' : 'bg-white hover:bg-slate-50'}`}
                        >
                          <span
                            className={`w-4 h-4 rounded border shrink-0 flex items-center justify-center ${
                              on ? 'bg-indigo-600 border-indigo-600' : 'bg-white border-slate-300'
                            }`}
                          >
                            {on && <Check className="w-3 h-3 text-white" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={`block text-xs font-bold uppercase truncate ${on ? 'text-indigo-800' : 'text-slate-700'}`}>
                              {p.concepto}
                            </span>
                            <span className="block text-[10px] text-slate-400 truncate leading-tight">
                              {p.cliente_nombre} · {formatFechaDMY(p.fecha)}
                            </span>
                          </span>
                          <span className="w-20 shrink-0 text-xs text-right font-bold text-slate-600">
                            {money(p.monto)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Pago suelto: lo que no viene de una solicitud. Va escondido
                  para no alargar la pantalla del caso normal. */}
              {!modoManual && (
                <button
                  type="button"
                  onClick={() => setModoManual(true)}
                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  + Pagar algo que no viene de una solicitud
                </button>
              )}

              <div className={modoManual ? '' : 'hidden'}>
                {/* Una fila por servicio, no cuadros en rejilla: en rejilla el
                    nombre y el monto compiten por un tercio del ancho y
                    cualquiera de los dos se corta. En fila, el monto tiene su
                    espacio fijo y el nombre se lee entero. */}
                <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                  <div className="px-3 py-1 bg-slate-50 text-xs font-semibold text-slate-600">¿Qué se paga?</div>
                  {conceptos.map((c) => {
                    const on = marcados[c.id] !== undefined;
                    return (
                      <div
                        key={c.id}
                        className={`flex items-center gap-2 px-2 py-1 transition-colors ${on ? 'bg-indigo-50' : 'bg-white'}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleConcepto(c)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left"
                        >
                          <span
                            className={`w-4 h-4 rounded border shrink-0 flex items-center justify-center ${
                              on ? 'bg-indigo-600 border-indigo-600' : 'bg-white border-slate-300'
                            }`}
                          >
                            {on && <Check className="w-3 h-3 text-white" />}
                          </span>
                          <span className={`text-xs font-bold uppercase truncate ${on ? 'text-indigo-800' : 'text-slate-600'}`}>
                            {c.nombre}
                          </span>
                        </button>
                        {on ? (
                          <MontoInput
                            as={Input}
                            value={marcados[c.id]}
                            onChange={(v) => setMarcados((p) => ({ ...p, [c.id]: v }))}
                            placeholder="0.00"
                            className="w-24 shrink-0 h-7 px-2 text-xs text-right font-bold"
                          />
                        ) : (
                          <span className="w-24 shrink-0 h-7 flex items-center justify-end pr-2 text-xs font-bold text-slate-400">
                            {Number(c.monto) > 0 ? money(c.monto) : '—'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
                {conceptos.some((c) => !Number(c.monto)) && (
                  <p className="text-[10px] text-gray-500 italic leading-snug">
                    El “—” es que aún no tiene monto: al marcarlo, escríbelo y queda fijo.
                  </p>
                )}
              </div>

              {/* El comprador financiado está en la financiera del grupo, no
                  en las fichas de paso del dealer: el buscador ve las dos y
                  dice de cuál es cada quien. Solo hace falta en el pago
                  suelto: si viene de una solicitud, el cliente ya se sabe. */}
              <div className={`space-y-1.5 ${modoManual ? '' : 'hidden'}`}>
                {cliente ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-indigo-900 truncate">{cliente.nombre}</p>
                      {cliente.origen && (
                        <p className="text-[10px] text-indigo-600 truncate leading-tight">
                          {cliente.origen}{cliente.documento ? ` · ${cliente.documento}` : ''}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => { setCliente(null); setBusquedaCli(''); }}
                      className="text-[10px] font-bold uppercase text-indigo-600 hover:text-indigo-800 shrink-0"
                    >
                      Cambiar
                    </button>
                  </div>
                ) : (
                  <>
                    <FilaCampo label="¿De quién es?">
                      <Input
                        value={busquedaCli}
                        onChange={(ev) => setBusquedaCli(ev.target.value)}
                        placeholder="Buscar cliente…"
                        className="h-7 w-[190px] px-2 text-xs border-slate-200"
                      />
                    </FilaCampo>
                    {/* La lista solo aparece cuando hay algo escrito: en
                        blanco ocupaba media pantalla sin decir nada útil. */}
                    <div className={`min-w-0 max-h-32 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 ${busquedaCli.trim() ? '' : 'hidden'}`}>
                      {buscandoCli && clientes.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-slate-400 italic">Buscando…</p>
                      ) : clientes.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-slate-400 italic">Sin resultados.</p>
                      ) : (
                        clientes.map((c) => (
                          <button
                            key={`${c.tenant_id}-${c.id}`}
                            type="button"
                            onClick={() => setCliente(c)}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left hover:bg-indigo-50 transition-colors"
                          >
                            <span className="text-xs text-slate-700 truncate">{c.nombre}</span>
                            {/* Solo las siglas: el nombre completo de la
                                empresa no deja ver el del cliente. Va en el
                                tooltip y en la ficha de abajo al elegirlo. */}
                            {c.origen && (
                              <span
                                title={c.origen}
                                className={`text-[9px] px-1 py-0.5 rounded font-bold shrink-0 ${
                                  c.es_financiera ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {siglas(c.origen)}
                              </span>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  </>
                )}
                {/* Una sola línea de ayuda: con resultados a la vista, qué
                    quiere decir cada sigla (si no, "MPN" no dice nada);
                    sin buscar todavía, dónde busca y cuál elegir. */}
                {!cliente && (
                  <p className="text-[10px] text-gray-500 leading-snug">
                    {busquedaCli.trim() && clientes.length > 0
                      ? [...new Map(clientes.filter((c) => c.origen).map((c) => [c.origen, c])).values()]
                          .map((c) => `${siglas(c.origen)} = ${c.origen}`)
                          .join(' · ')
                      : 'Busca aquí y en la financiera del grupo. Si sale en las dos, elige el de la financiera.'}
                  </p>
                )}
              </div>
            </>
          )}

          {/* De dónde sale: la gaveta, una cuenta bancaria de la empresa, o un
              tercero/otra cuenta (no afecta la caja, ej. lo pagó Odalys). */}
          {bancoLock ? (
            <div className="rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
              Este gasto se pagó desde una <b>cuenta bancaria</b>: no resta de la caja. El origen no se edita aquí.
            </div>
          ) : (
            <div className={modo === 'terceros' ? 'space-y-1.5' : 'space-y-2'}>
              {modo === 'terceros' ? (
                <FilaCampo label="¿De dónde sale?">
                  <Select value={pagaCon} onValueChange={(v) => { setPagaCon(v); if (v !== 'banco') setCuentaId(''); }}>
                    <SelectTrigger className="h-7 w-[190px] px-2 text-xs border-slate-200"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="efectivo">Efectivo (caja del día)</SelectItem>
                      {!editandoId && <SelectItem value="banco">Cuenta bancaria de la empresa</SelectItem>}
                      <SelectItem value="externo">Otra cuenta / tercero (no afecta caja)</SelectItem>
                    </SelectContent>
                  </Select>
                </FilaCampo>
              ) : (
                <>
                  <Label>¿De dónde sale?</Label>
                  <Select value={pagaCon} onValueChange={(v) => { setPagaCon(v); if (v !== 'banco') setCuentaId(''); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="efectivo">Efectivo (caja del día)</SelectItem>
                      {!editandoId && <SelectItem value="banco">Cuenta bancaria de la empresa</SelectItem>}
                      <SelectItem value="externo">Otra cuenta / tercero (no afecta caja)</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              )}
              {pagaCon === 'banco' && (
                <div className="pt-1">
                  <CuentaBancariaSelect
                    value={cuentaId} onChange={setCuentaId}
                    moneda="DOP" contexto="compromiso" label="Sale de la cuenta"
                  />
                  <p className="text-[10px] text-gray-500 italic mt-1">
                    No resta del efectivo en caja: sale del saldo de esa cuenta.
                  </p>
                </div>
              )}
              {pagaCon === 'externo' && (
                <p className="text-[10px] text-gray-500 italic">
                  Se registra como gasto de la empresa pero <b>no resta de la Caja</b> (lo pagó un tercero u otra cuenta, ej. Odalys). Anota en la descripción quién lo pagó.
                </p>
              )}
            </div>
          )}

          {modo === 'gasto' ? (
            <div className="space-y-2">
              <Label htmlFor="descripcion-gasto">Descripcion</Label>
              <Textarea
                id="descripcion-gasto"
                name="descripcion"
                value={formData.descripcion}
                onChange={handleChange}
                placeholder="Ej: Combustible, merienda, envio..."
                required
              />
              <input
                ref={comprobanteRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => setComprobante(e.target.files?.[0] || null)}
              />
              {comprobante ? (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
                  <Camera className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">Comprobante: {comprobante.name}</span>
                  <button type="button" onClick={quitarComprobante} title="Quitar la foto" className="rounded p-0.5 hover:bg-emerald-100">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => comprobanteRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50"
                  title="Foto de la factura con NCF: se lee sola y, al aprobarla, el gasto entra al 606"
                >
                  <Camera className="h-4 w-4" /> Comprobante fiscal (opcional)
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-1.5">
              <span className="text-xs font-bold uppercase text-indigo-700 shrink-0">Total a entregar</span>
              <span className="text-base font-black text-indigo-700">RD${money(totalTerceros)}</span>
            </div>
          )}

          <DialogFooter className="pt-4 mt-4 border-t">
            {editandoId && (
              <>
                <Button type="button" variant="destructive" onClick={eliminarGasto} disabled={isSubmitting}>
                  Eliminar
                </Button>
                <Button type="button" variant="outline" onClick={resetForm}>
                  Cancelar edición
                </Button>
              </>
            )}
            <Button type="button" variant="secondary" onClick={() => onClose(huboCambios)}>
              Cerrar
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {editandoId ? 'Actualizar' : 'Guardar'}
            </Button>
          </DialogFooter>
        </form>

        {/* Gastos ya registrados HOY — clic para corregir. Solo cuando el
            modal se abrió en "Nuevo": si entraste con doble clic sobre un
            gasto, ya elegiste cuál editar y la lista sobra. */}
        {!gasto?.id && gastosHoy.length > 0 && (
          <div className="border-t pt-3">
            <p className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">Gastos de hoy (clic para editar)</p>
            <div className="max-h-40 overflow-y-auto space-y-1">
              {gastosHoy.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => editarGasto(g)}
                  className={`w-full flex items-start justify-between gap-2 text-left text-sm px-2 py-1 rounded border transition-colors ${editandoId === g.id ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200 hover:bg-slate-100'}`}
                >
                  {/* La descripcion se lee COMPLETA: baja de linea, no se corta */}
                  <span className="min-w-0 flex-1 break-words">
                    {g.tipo_gasto} — {g.descripcion}
                    {g.es_tercero && (
                      <span
                        className="ml-1 inline-block text-[9px] bg-indigo-100 text-indigo-700 px-1 py-0.5 rounded font-bold uppercase align-middle"
                        title="Pago a terceros: salió de la caja pero no cuenta como gasto de la empresa"
                      >
                        Terceros
                      </span>
                    )}
                    {(g.cuenta_bancaria_id || g.afecta_caja === false) && (
                      <span className="ml-1 inline-block text-[9px] bg-amber-100 text-amber-700 px-1 py-0.5 rounded font-bold uppercase align-middle">
                        {g.cuenta_bancaria_id ? 'Banco' : 'No afecta caja'}
                      </span>
                    )}
                  </span>
                  <span className="font-mono font-bold shrink-0">{Number(g.monto).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</span>
                </button>
              ))}
            </div>
          </div>
        )}

      {/* Clave de administrador para un gasto con fecha anterior. Va DENTRO
          del DialogContent: fuera, un clic en él cerraba el modal de gastos. */}
      <Dialog open={claveOpen} onOpenChange={(open) => { if (!open) { setClaveOpen(false); setClave(''); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Gasto con fecha anterior</DialogTitle>
            <DialogDescription>
              La fecha {formatFechaDMY(formData.fecha)} ya pasó. Para guardarlo hace falta la clave de un administrador.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!autorizando) confirmarClave(); }}
            className="space-y-3"
          >
            <Input
              type="password"
              autoFocus
              autoComplete="off"
              placeholder="Clave del administrador"
              value={clave}
              onChange={(e) => setClave(e.target.value)}
            />
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => { setClaveOpen(false); setClave(''); }}>
                Cancelar
              </Button>
              <Button type="submit" disabled={autorizando || !clave.trim()}>
                {autorizando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Autorizar y guardar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      </DialogContent>
    </Dialog>
  );
};

export default DailyExpenseModal;
