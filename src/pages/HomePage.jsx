import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { Helmet } from 'react-helmet';
import { AlertTriangle, TrendingUp, Users, Package, Loader2 } from 'lucide-react';
import Logo from '@/components/common/Logo';
import SummaryCard from '@/components/common/SummaryCard';

// Componentes SaaS
import FlujoNetoCard from '@/components/dashboard/FlujoNetoCard';
import CommitmentsCard from '@/components/dashboard/CommitmentsCard';
import SupplierCommitmentsCard from '@/components/dashboard/SupplierCommitmentsCard';
import CommitmentFormModal from '@/components/dashboard/CommitmentFormModal';
import DailyExpensesCard from '@/components/dashboard/DailyExpensesCard';
import DailyExpenseModal from '@/components/dashboard/DailyExpenseModal';
import PayCommitmentModal from '@/components/dashboard/PayCommitmentModal';
import PaySupplierCommitmentModal from '@/components/dashboard/PaySupplierCommitmentModal';
import SuscripcionStatusCard from '@/components/dashboard/SuscripcionStatusCard';
import AprobacionesPendientesAlert from '@/components/dashboard/AprobacionesPendientesAlert';
import InsightsBanner from '@/components/dashboard/InsightsBanner';

import { generatePagoCompromisoPDF } from '@/components/common/pdf/pagoCompromisoPDF';
import { generatePagoSuplidorPDF } from '@/components/common/pdf/pagoSuplidorPDF';
import { printPagoCompromisoPOS, printPagoSuplidorPOS } from '@/lib/printPOS';
import { abonoDeFactura } from '@/lib/saleDeLaCuenta';
import { formatDateForSupabase } from '@/lib/dateUtils';

import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { usePanels } from '@/contexts/PanelContext';
import InstalarAndroid from '@/components/common/InstalarAndroid';
import PrimerosPasos from '@/components/dashboard/PrimerosPasos';
import { TARJETAS_DASHBOARD, permisosDashboard } from '@/lib/permissionsHelper';
import { isSameWeek, addDays, isBefore, startOfToday, differenceInMonths, differenceInYears, addWeeks, addMonths, addYears } from 'date-fns';

const parseLocalDate = (value) => {
  if (!value) return null;
  const dateStr = String(value).split('T')[0];
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day, 12, 0, 0);
};

const isDueThisWeekOrOverdue = (date, today = new Date()) => {
  if (!date) return false;
  return isBefore(date, startOfToday()) || isSameWeek(date, today, { weekStartsOn: 1 });
};

const getStartOfTodayISO = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today.toISOString();
};

const HomePage = () => {
  const { toast } = useToast();
  const { profile, empresa, tenantId, permissions } = useAuth();
  const { openPanel } = usePanels();
  const isAdmin = ['admin', 'owner', 'manager', 'gerente'].includes(profile?.role);
  // (08/11/2026) Cada tarjeta se da por usuario en Usuarios y Permisos
  // (sección Dashboard). Dueño/admin: todas. Gerente/manager: todas hasta que
  // se le marque alguna (así nadie pierde nada al publicar). Los demás: solo
  // lo marcado. Editar = los botones Nuevo / Pagar / Editar de esa tarjeta.
  const { verTarjeta, editarTarjeta } = permisosDashboard(profile, permissions);
  const verDashboard = TARJETAS_DASHBOARD.some(verTarjeta);

  // UI Stats (Originales)
  const [stats, setStats] = useState({
    stockBajo: 0,
    ventasHoy: 0,
    clientesActivos: 0,
    productosTotal: 0
  });

  // Financial Stats
  const [finanzas, setFinanzas] = useState({
    meta: 150000, 
    ventasSemana: 0,
    ventasContado: 0,
    ventasCredito: 0,
    diasTranscurridos: Math.max(new Date().getDay(), 1), 
    diasRestantes: 7 - (new Date().getDay()),     
    caja: 0,
    cajaActualContadoHoy: 0,
    gastosDiariosHoy: [],
    compromisos: [],
    suplidorCompromisos: [],
    flujoNeto: null
  });

  // Solo empresas con financiamiento de TERCEROS (ej. Caminero): la métrica de
  // ventas es el TOTAL vendido del mes (no las de contado, que son casi nulas)
  // y en 2da línea lo realmente cobrado = iniciales de ventas + recibos.
  const esVentasTerceros = empresa?.financiamiento_tipo === 'terceros';
  const [ventasTerceros, setVentasTerceros] = useState({ mesTotal: 0, cobradoMes: 0 });
  // Lo que cobró el dealer del grupo, visto desde la financiera. null = esta
  // empresa no es financiera de nadie y la fila no se muestra.
  const [ingresosDealer, setIngresosDealer] = useState(null);
  // Ventas de la hermana por la que esta empresa compra (Morla ← Morla #1). null = no aplica.
  const [ventasHermanaRaw, setVentasHermana] = useState(null);
  // Solo vale para la empresa que la pidió: tras cambiar de empresa, la de
  // antes no se suma ni un instante (el flujo nuevo llega antes que esta).
  const ventasHermana = ventasHermanaRaw && ventasHermanaRaw._tenant === tenantId ? ventasHermanaRaw : null;
  // (09/12/2026) Dealer / financiera: iniciales de ventas financiadas, para
  // verlas aparte de las cuotas en el desglose del flujo. null = no aplica.
  const esDealerOFinanciera = ['dealer', 'financiera'].includes(empresa?.tipo_negocio);
  const [inicialesMes, setInicialesMes] = useState(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [nombreEmpresa, setNombreEmpresa] = useState('');
  const realtimeRefreshRef = useRef(null);

  const [isCommitmentModalOpen, setIsCommitmentModalOpen] = useState(false);
  const [isDailyExpenseModalOpen, setIsDailyExpenseModalOpen] = useState(false);
  const [gastoParaEditar, setGastoParaEditar] = useState(null); // doble clic en un gasto de la tarjeta
  const [selectedCommitment, setSelectedCommitment] = useState(null);
  const [payCommitmentTarget, setPayCommitmentTarget] = useState(null);
  const [paySupplierTarget, setPaySupplierTarget] = useState(null);
  // Formato del comprobante de pago (config_empresa.formato_comprobante_pago).
  const [formatoComprobante, setFormatoComprobante] = useState('pdf');

  const fetchDashboardData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      // 0. Configuración de la Empresa (para meta dinámica + nombre)
      // select('*') para tolerar que formato_comprobante_pago aún no exista en la BD
      // (si no se ha corrido la migración SQL, simplemente cae al default 'pdf').
      const { data: configEmpresa } = await supabase
        .from('config_empresa')
        .select('*')
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (configEmpresa?.nombre) setNombreEmpresa(configEmpresa.nombre);
      if (configEmpresa?.formato_comprobante_pago) setFormatoComprobante(configEmpresa.formato_comprobante_pago);

      const calculateCurrentMeta = (config) => {
        if (!config || !config.meta_ventas) return 150000;
        if (config.intervalo_meta === 'Ninguno' || !config.incremento_meta_pct) return config.meta_ventas;

        const hoy = new Date();
        const fechaInicio = config.fecha_inicio_meta ? new Date(config.fecha_inicio_meta) : hoy;
        
        if (isBefore(hoy, fechaInicio)) return config.meta_ventas;

        let periodos = 0;
        switch (config.intervalo_meta) {
          case 'Mensual':
            periodos = Math.floor(differenceInMonths(hoy, fechaInicio));
            break;
          case 'Trimestral':
            periodos = Math.floor(differenceInMonths(hoy, fechaInicio) / 3);
            break;
          case 'Semestral':
            periodos = Math.floor(differenceInMonths(hoy, fechaInicio) / 6);
            break;
          case 'Anual':
            periodos = Math.floor(differenceInYears(hoy, fechaInicio));
            break;
          default:
            periodos = 0;
        }

        if (periodos <= 0) return config.meta_ventas;
        return config.meta_ventas * Math.pow(1 + (config.incremento_meta_pct / 100), periodos);
      };

      const currentMeta = calculateCurrentMeta(configEmpresa);

      // Fecha de hoy (local) para la lista de gastos del día.
      const todayDate = getStartOfTodayISO().split('T')[0];

      // ------------------------------------------------------------------
      // UNA sola tanda paralela y tolerante a fallos (allSettled).
      //  - Rápido: el excedente de caja se calcula en un RPC (la BD suma el
      //    historial de una vez), en vez de traer miles de filas al navegador.
      //  - Robusto: si una consulta falla o va lenta, NO tumba el resto ni
      //    muestra la alerta roja; conservamos los datos previos (merge).
      // ------------------------------------------------------------------
      const results = await Promise.allSettled([
        supabase.rpc('get_stats_dashboard'),          // 0
        supabase.rpc('get_sales_quality'),            // 1
        supabase.rpc('get_commitments_week'),         // 2
        supabase.rpc('get_flujo_neto_dashboard'),     // 3
        supabase.rpc('get_caja_excedente_dashboard'), // 4  (excedente + caja de hoy)
        supabase.from('compras').select('id, numero, referencia, fecha, dias_credito, monto_pendiente, total_compra, monto_pagado, suplidor_id, moneda, pendiente_usd, proveedores(nombre)').eq('tenant_id', tenantId).ilike('forma_pago', 'CREDITO').eq('estado', 'PENDIENTE').order('fecha', { ascending: true }),  // 5  (CxP suplidores)
        supabase.from('gastos_diarios').select('id, fecha, tipo_gasto, monto, descripcion, afecta_caja, cuenta_bancaria_id, es_tercero, concepto_tercero').eq('tenant_id', tenantId).eq('fecha', todayDate).eq('anulado', false).order('created_at', { ascending: false }),  // 6  (lista de gastos de hoy)
        supabase.rpc('get_tasa_dia')                  // 7  (RD$ por US$ de hoy, para la CxP en dólares)
      ]);

      // Lectura segura de cada resultado (fallback si esa consulta falló).
      const val = (i, fb = { data: null }) => (results[i].status === 'fulfilled' ? results[i].value : fb);
      const statsRes = val(0);
      const salesRes = val(1);
      const comRes = val(2);
      const flujoRes = val(3);
      const cajaRes = val(4);
      const suplRes = val(5, { data: [] });
      const gDiariosHoy = val(6, { data: [] });
      // Tasa de HOY. Si no hay, las filas en US$ caen a su monto en RD$ guardado.
      const tasaHoy = Number(val(7).data) || 0;

      if (!statsRes.error && statsRes.data) setStats(statsRes.data);

      // Compromisos de suplidores (Cuentas por Pagar) que vencen esta semana o ya vencieron.
      const suplidorErr = suplRes.error;
      const suplidorRawData = suplRes.data;
      let suplidorData = [];
      if (!suplidorErr && suplidorRawData) {
        const hoy = new Date();
        const hoyStart = startOfToday();
        suplidorData = suplidorRawData.map(c => {
          // Una factura en US$ se paga comprando dólares a la tasa de HOY, no a la
          // del día en que se facturó. `monto_pendiente` guarda el valor histórico
          // (cada suplidor entró con su propia tasa: 58.7, 60, 61.25, 62...), así
          // que usarlo aquí pedía caja de más. Se convierte desde los dólares, que
          // es lo que de verdad se debe, igual que hace Pago a Suplidores.
          const enUSD = c.moneda === 'USD' && c.pendiente_usd != null && tasaHoy > 0;
          const pendiente = enUSD
            ? Number(c.pendiente_usd) * tasaHoy
            : (c.monto_pendiente !== null ? c.monto_pendiente : ((c.total_compra || 0) - (c.monto_pagado || 0)));
          // Calcular fecha de vencimiento ajustando si es necesario a UTC para problemas de timezone,
          // pero como new Date() mapea la fecha local, addDays funciona bien.
          const fechaVencimiento = c.fecha ? addDays(new Date(c.fecha + 'T00:00:00'), c.dias_credito || 0) : new Date();
          const isOverdue = isBefore(fechaVencimiento, hoyStart);
          return {
            ...c,
            monto_pendiente: pendiente,
            // La tasa con la que se enseñó: con esa misma se paga.
            tasa_hoy: enUSD ? tasaHoy : null,
            fecha_vencimiento: fechaVencimiento.toISOString(),
            isOverdue
          };
        }).filter(c => {
          if (c.monto_pendiente <= 0) return false;
          // Mostrar si vence esta semana o es una cuenta pendiente vencida (rojo)
          const isThisWeek = isSameWeek(new Date(c.fecha_vencimiento), hoy, { weekStartsOn: 1 });
          return isThisWeek || c.isOverdue;
        });
      }

      // Excedente de caja (efectivo acumulado) y caja de hoy vienen del RPC.
      // Solo confiamos en ellos si el RPC llegó bien; si no, conservamos lo previo.
      const cajaOk = results[4].status === 'fulfilled' && !cajaRes.error && !!cajaRes.data;
      const excedenteCaja = Number(cajaRes.data?.excedente) || 0;
      const cajaActualContadoHoy = Number(cajaRes.data?.caja_hoy) || 0;

      // Merge resiliente: cada campo usa su dato nuevo o conserva el anterior.
      setFinanzas(prev => ({
        ...prev,
        ventasContado: salesRes.data?.ventasContado ?? prev.ventasContado,
        ventasCredito: salesRes.data?.ventasCredito ?? prev.ventasCredito,
        ventasSemana: salesRes.data?.ventasSemana ?? prev.ventasSemana,
        meta: currentMeta || prev.meta,
        compromisos: comRes.error ? prev.compromisos : (comRes.data || []),
        suplidorCompromisos: suplidorErr
          ? prev.suplidorCompromisos
          : (suplidorData || []).map(s => ({ ...s, suplidor_nombre: s.proveedores?.nombre })),
        caja: cajaOk ? excedenteCaja : prev.caja,
        cajaActualContadoHoy: cajaOk ? cajaActualContadoHoy : prev.cajaActualContadoHoy,
        gastosDiariosHoy: (gDiariosHoy.data ?? prev.gastosDiariosHoy) || [],
        flujoNeto: flujoRes?.data || prev.flujoNeto || null
      }));

      // Ancla rodante: si el corte quedó en un mes anterior, congelamos lo
      // acumulado hasta el 1ro de este mes (fire-and-forget). No cambia el
      // excedente; solo hace que la próxima carga sume únicamente el mes en
      // curso. Se auto-desactiva en cuanto queda rodada (debe_rodar = false).
      if (cajaRes.data?.debe_rodar) {
        // Nota: el builder de supabase.rpc() es thenable pero NO expone .catch
        // directo; hay que encadenar .catch DESPUES de .then (si no, lanza
        // "TypeError: .catch is not a function" y disparaba la alerta roja).
        supabase.rpc('rodar_ancla_caja').then(() => {}).catch(() => {});
      }

      // Caminero (financiamiento terceros): ventas TOTALES del mes + cobrado
      // (inicial + recibos). Solo se consulta para esas empresas.
      if (empresa?.financiamiento_tipo === 'terceros') {
        const now = new Date();
        const mesIni = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
        const [factMes, recMes] = await Promise.all([
          supabase.from('facturas').select('total').eq('tenant_id', tenantId)
            .gte('fecha', mesIni).neq('estado', 'ANULADA'),
          supabase.from('recibos_ingreso').select('monto_pagado').eq('tenant_id', tenantId)
            .gte('fecha', mesIni).eq('anulado', false),
        ]);
        setVentasTerceros({
          mesTotal: (factMes.data || []).reduce((s, f) => s + (Number(f.total) || 0), 0),
          cobradoMes: (recMes.data || []).reduce((s, r) => s + (Number(r.monto_pagado) || 0), 0),
        });
      }

      // El espejo: desde la FINANCIERA, lo que cobró su dealer. MotoPréstamos
      // no vende, así que su "Ventas de contado" siempre decía RD$0 mientras
      // Caminero cobraba de verdad — y son la misma empresa. Devuelve null
      // cuando la empresa activa no es financiera de nadie.
      const { data: dealerIng } = await supabase.rpc('get_ingresos_dealer_mes');
      setIngresosDealer(dealerIng || null);

      // Iniciales del mismo período que "Cobros a clientes" del flujo (mismos
      // filtros de fecha y anulado que get_flujo_neto_dashboard). El recibo de
      // la inicial lo crea la venta financiada con ese concepto (useVentas).
      const perAct = flujoRes?.data?.periodo_actual;
      if (esDealerOFinanciera && perAct?.fecha_inicio && perAct?.fecha_fin) {
        const { data: recIni, error: errIni } = await supabase.from('recibos_ingreso')
          .select('monto_pagado').eq('tenant_id', tenantId)
          .gte('fecha', perAct.fecha_inicio).lte('fecha', perAct.fecha_fin)
          .eq('anulado', false).ilike('concepto', '%momento de la venta%');
        setInicialesMes(errIni ? null : (recIni || []).reduce((s, r) => s + (Number(r.monto_pagado) || 0), 0));
      } else {
        setInicialesMes(null);
      }

      // (08/12/2026) Morla compra por las dos: las ventas de REPUESTOS MORLA #1
      // se suman a Ventas del Día y a la meta. Mismo inicio que la meta del flujo.
      const { data: hermana, error: errHermana } = await supabase.rpc('get_ventas_de_la_hermana', {
        p_desde: flujoRes?.data?.periodo_actual?.fecha_inicio || null,
      });
      // Si falla, se limpia: el desglose del flujo suma 'contado' y no puede
      // quedarse con el de otra empresa tras un cambio de empresa.
      setVentasHermana(errHermana || !hermana ? null : { ...hermana, _tenant: tenantId });
    } catch (error) {
      console.error('Error fetching dashboard stats:', error);
      if (!isRefresh) {
          toast({
            variant: "destructive",
            title: "Alerta de Datos",
            description: "No se pudieron sincronizar todas las métricas financieras."
          });
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast, tenantId, empresa?.financiamiento_tipo, esDealerOFinanciera]);

  // Initial load
  useEffect(() => {
    if (!verDashboard || !tenantId) {
      setLoading(false);
      return;
    }
    fetchDashboardData();
  }, [verDashboard, tenantId, fetchDashboardData]);

  // Auto-refresh logic (5 minutes)
  useEffect(() => {
    if (!verDashboard) return;
    const interval = setInterval(() => {
      fetchDashboardData(true);
    }, 5 * 60 * 1000); 
    return () => clearInterval(interval);
  }, [verDashboard, fetchDashboardData]);

  // Refresco inmediato de caja/dashboard cuando cambian movimientos financieros.
  useEffect(() => {
    if (!verDashboard || !tenantId) return;

    const scheduleRefresh = () => {
      if (realtimeRefreshRef.current) clearTimeout(realtimeRefreshRef.current);
      realtimeRefreshRef.current = setTimeout(() => {
        fetchDashboardData(true);
      }, 500);
    };

    const tenantFilter = `tenant_id=eq.${tenantId}`;
    const channel = supabase
      .channel(`dashboard-finanzas-${tenantId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'facturas', filter: tenantFilter }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recibos_ingreso', filter: tenantFilter }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'devoluciones', filter: tenantFilter }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'compromisos', filter: tenantFilter }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gastos_diarios', filter: tenantFilter }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pagos_suplidores', filter: tenantFilter }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'compras', filter: tenantFilter }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cierres_caja', filter: tenantFilter }, scheduleRefresh)
      .subscribe();

    const onFocus = () => fetchDashboardData(true);
    window.addEventListener('focus', onFocus);

    return () => {
      if (realtimeRefreshRef.current) {
        clearTimeout(realtimeRefreshRef.current);
        realtimeRefreshRef.current = null;
      }
      window.removeEventListener('focus', onFocus);
      supabase.removeChannel(channel);
    };
  }, [verDashboard, tenantId, fetchDashboardData]);

  const handleAddCommitment = () => {
    setSelectedCommitment(null);
    setIsCommitmentModalOpen(true);
  };

  const handleAddDailyExpense = () => {
    setGastoParaEditar(null);
    setIsDailyExpenseModalOpen(true);
  };

  const handleEditDailyExpense = (g) => {
    setGastoParaEditar(g);
    setIsDailyExpenseModalOpen(true);
  };

  const handleEditCommitment = (c) => {
    setSelectedCommitment(c);
    setIsCommitmentModalOpen(true);
  };

  // Click en "Pagar" -> abrir modal con forma de pago
  const handlePayCommitment = (c) => {
    setPayCommitmentTarget(c);
  };

  // Confirmacion desde el modal: aplica el pago con la forma seleccionada
  const handleConfirmPayCommitment = async ({ forma_pago, referencia_pago, cuenta_bancaria_id }) => {
    const c = payCommitmentTarget;
    if (!c) return;

    try {
      const { error } = await supabase
        .from('compromisos')
        .update({
          activo: false,
          fecha_pago: new Date().toISOString(),
          forma_pago,
          referencia_pago,
        })
        .eq('id', c.id);

      if (error) throw error;

      // Si se pagó por transferencia/cheque, restar de la cuenta bancaria.
      if (cuenta_bancaria_id) {
        supabase.rpc('registrar_movimiento_bancario', {
          p_cuenta_id: cuenta_bancaria_id, p_tipo: 'SALIDA', p_monto: c.monto,
          p_concepto: `Compromiso: ${c.nombre}`, p_referencia: referencia_pago,
          p_origen_tipo: 'compromiso', p_origen_id: c.id, p_fecha: null,
        }).then(() => {}, () => {});
      }

      // Auto-renovación: crear el siguiente compromiso si es recurrente
      if (c.recurrente) {
        const baseDate = c.fecha ? new Date(c.fecha + 'T12:00:00') : new Date();
        let nextDate;
        switch (c.frecuencia) {
          case 'semanal':   nextDate = addWeeks(baseDate, 1); break;
          case 'quincenal': nextDate = addDays(baseDate, 15); break;
          case 'anual':     nextDate = addYears(baseDate, 1); break;
          case 'mensual':
          default:          nextDate = addMonths(baseDate, 1); break;
        }

        const { error: insErr } = await supabase.from('compromisos').insert({
          tenant_id: tenantId,
          nombre: c.nombre,
          monto: c.monto,
          fecha: nextDate.toISOString().split('T')[0],
          tipo: c.tipo,
          activo: true,
          recurrente: true,
          frecuencia: c.frecuencia || 'mensual',
          solo_admin: c.solo_admin ?? false,
        });

        if (insErr) {
          toast({
            title: "Pago registrado, falló renovación",
            description: `El pago se aplicó, pero no se pudo crear el siguiente compromiso: ${insErr.message}`,
            variant: "destructive",
          });
          fetchDashboardData(true);
          return;
        }
      }

      toast({
        title: c.recurrente ? "Pago y renovación exitosos" : "Pago Exitoso",
        description: c.recurrente
          ? `Compromiso pagado (${forma_pago}) y siguiente período creado.`
          : `Compromiso pagado (${forma_pago}).`,
      });

      // Comprobante de pago (PDF o ticket POS según configuración del sistema).
      try {
        const pago = {
          nombre: c.nombre,
          monto: c.monto,
          fecha_pago: new Date().toISOString(),
          forma_pago,
          referencia_pago,
          tipo: c.tipo,
          recurrente: c.recurrente,
          frecuencia: c.frecuencia,
        };
        if (formatoComprobante === 'pdf') {
          generatePagoCompromisoPDF(pago, empresa || {});
        } else {
          printPagoCompromisoPOS(pago, formatoComprobante === 'pos_80mm' ? '80mm' : '4inch');
        }
      } catch (pdfErr) {
        console.warn('No se pudo generar el comprobante de pago:', pdfErr);
      }

      setPayCommitmentTarget(null);
      fetchDashboardData(true);
    } catch (error) {
      toast({
        title: "Error de Pago",
        description: "Hubo un error al intentar descontar de caja.",
        variant: "destructive",
      });
    }
  };

  // Click en "Pagar" sobre una factura de suplidor pendiente
  const handlePaySupplierCommitment = (c) => {
    setPaySupplierTarget(c);
  };

  // Confirmacion del modal: registra el pago a suplidor con la forma elegida.
  // Usa la misma RPC que el panel de Pago a Suplidores (procesar_pago_suplidor)
  // pero con un solo abono = monto pendiente.
  const handleConfirmPaySupplier = async ({ forma_pago, referencia_pago, monto_abonado: montoTecleado, cuenta_bancaria_id, monto_cuenta, tasa }) => {
    const c = paySupplierTarget;
    if (!c) return;
    const abono = abonoDeFactura(c, montoTecleado, tasa);
    if (abono.faltaTasa) {
      toast({ variant: 'destructive', title: 'Falta la tasa del día', description: 'Esta factura es en dólares. Págala desde Pago a Suplidores indicando la tasa de hoy.' });
      return;
    }
    const monto_abonado = abono.monto;
    if (!(monto_abonado > 0)) {
      toast({ variant: 'destructive', title: 'Monto muy pequeño', description: 'Ese monto no llega a un centavo de dólar.' });
      return;
    }

    try {
      const pagoData = {
        // Hora local: en UTC, un pago después de las 8 pm caía en la caja de mañana.
        fecha: formatDateForSupabase(new Date()),
        suplidor_id: c.suplidor_id,
        total_pagado: monto_abonado,
        concepto: `Pago factura ${c.numero || c.referencia || ''}`.trim(),
        formas_pago: [{
          id: 1,
          forma: forma_pago,
          monto: monto_abonado,
          referencia: referencia_pago || '',
        }],
        tasa_cambio: abono.tasa,
        total_usd: abono.usd,
      };
      const detallesData = [{
        compra_id: c.id,
        monto_abonado: monto_abonado,
        ...(abono.usd ? { abonado_usd: abono.usd } : {}),
      }];

      const { data, error } = await supabase.rpc('procesar_pago_suplidor', {
        p_pago_data: pagoData,
        p_detalles_data: detallesData,
      });
      if (error) throw error;

      // >>> EL ID DEL PAGO, ANTES DE NADA <<<
      // El numero no identifica un pago: cada empresa numera desde 1. Hace
      // falta el id para dos cosas que antes no se hacian aqui: atar el
      // movimiento bancario y avisarle al dealer.
      const { data: pagoRow } = await supabase
        .from('pagos_suplidores')
        .select('id')
        .eq('numero', data)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      // Si fue transferencia/cheque, restar de la cuenta bancaria.
      let movFallo = null;
      if (cuenta_bancaria_id) {
        const { error: eMov } = await supabase.rpc('registrar_movimiento_bancario', {
          p_cuenta_id: cuenta_bancaria_id, p_tipo: 'SALIDA', p_monto: monto_cuenta,
          p_concepto: `Pago suplidor ${c.suplidor_nombre || c.proveedores?.nombre || ''} — ${c.numero || c.referencia || ''}`.trim(),
          p_referencia: referencia_pago || String(data || ''),
          // Con origen_id el movimiento queda atado al pago, y el indice unico
          // (tenant, origen_tipo, origen_id) hace idempotente el guardado: un
          // doble clic ya no saca el dinero del banco dos veces. Iba en null.
          p_origen_tipo: 'pago_suplidor', p_origen_id: pagoRow?.id ?? null, p_fecha: null,
        });
        if (eMov) movFallo = eMov.message;
      }

      // La tasa usada queda como la del día (igual que Pago a Suplidores).
      if (abono.tasa) supabase.rpc('set_tasa_dia', { p_tasa: abono.tasa }).then(() => {}, () => {});

      // >>> QUE EL DINERO LLEGUE A LA OTRA EMPRESA <<<
      // Esta pantalla registraba el pago y ahi terminaba. Por eso PS-000004
      // (RD$35,000 a Caminero Motors, 09/09/2026) nunca le entro al dealer:
      // su CxP tenia la factura bien enganchada, pero nadie mando el aviso.
      // Dos minutos despues el mismo usuario pago desde Pago a Suplidores y
      // ese si cruzo. Ahora las dos pantallas hacen lo mismo.
      let dealer = null;
      try {
        if (pagoRow?.id) {
          const { data: sinc } = await supabase.rpc('sincronizar_pago_a_dealer', {
            p_pago_id: pagoRow.id,
            p_forma: 'Efectivo',
          });
          dealer = sinc || null;
        } else {
          // Sin el id no se pudo ni atar el movimiento del banco ni preguntar
          // si había que avisarle al dealer. Callarse aquí es exactamente como
          // empezó todo esto: el pago se graba, el aviso no sale, y el hueco
          // entre los dos libros se abre en silencio.
          dealer = { codigo: 'sin_pago_id' };
        }
      } catch (e) {
        dealer = { codigo: 'excepcion', motivo: e.message };
      }

      const rd = (n) => `RD$ ${Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const fueraDealer = Number(dealer?.fuera || 0);
      const dealerMal = !!dealer && (
        dealer.codigo === 'financiamiento_sin_enganche' ||
        dealer.codigo === 'clientes_distintos' ||
        dealer.codigo === 'no_es_de_esta_empresa' ||
        dealer.codigo === 'excepcion' ||
        dealer.codigo === 'sin_pago_id' ||   // ni se pudo preguntar
        (dealer.ok && fueraDealer > 0.01)
      );
      if (dealerMal) {
        const sinId = dealer.codigo === 'sin_pago_id';
        toast({
          variant: 'destructive',
          duration: 12000,
          title: sinId
            ? 'El pago se grabó, pero no se pudo comprobar el aviso al dealer'
            : dealer.ok
              ? 'El pago se grabó, pero al dealer no le llegó todo'
              : 'El pago se grabó, pero no llegó al dealer',
          description: sinId
            ? `Pago ${data}: no apareció en la base al releerlo, así que no se le preguntó si había que avisarle a la otra empresa. Compruébalo antes de cerrar el día.`
            : dealer.ok
              ? `Pago ${data}: se pagaron ${rd(dealer.pagado)} y a la otra empresa le entraron ${rd(dealer.total)}. Quedaron fuera ${rd(fueraDealer)}.`
              : `Pago ${data}: ${dealer.motivo || 'no se pudo registrar el ingreso en la otra empresa'}.`,
        });
      } else if (dealer?.ok && dealer.codigo === 'ok') {
        toast({
          title: 'Pago registrado y avisado al dealer',
          description: `Pago ${data} por ${rd(dealer.pagado)}. Recibo ${dealer.recibo} abonado en la otra empresa.`,
        });
      } else {
        toast({
          title: "Pago a suplidor registrado",
          description: `Pago ${data} aplicado a factura ${c.numero || c.referencia} (${forma_pago}).`,
        });
      }

      if (movFallo) {
        toast({ variant: 'destructive', duration: 15000, title: 'El pago se grabó, pero la cuenta NO bajó', description: `Pago ${data}: arréglalo en Pago a Suplidores → Corregir forma de pago. (${movFallo})` });
      }

      // Comprobante de pago a suplidor (PDF o ticket POS según configuración).
      try {
        const nombreSuplidor = c.suplidor_nombre || c.proveedores?.nombre;
        const pagoComprobante = { numero: data, fecha: pagoData.fecha, total_pagado: monto_abonado, tasa_cambio: abono.tasa, total_usd: abono.usd };
        const detallesComprobante = [{
          fecha_emision: c.fecha,
          referencia: c.numero || c.referencia,
          monto_pendiente: c.monto_pendiente,
          monto_abonado: monto_abonado,
          moneda: c.moneda,
          pendiente_usd: c.pendiente_usd,
          ...(abono.usd ? { abonado_usd: abono.usd } : {}),
        }];
        const formasComprobante = [{ forma: forma_pago, referencia: referencia_pago, monto: monto_abonado }];

        if (formatoComprobante === 'pdf') {
          generatePagoSuplidorPDF(pagoComprobante, nombreSuplidor, detallesComprobante, formasComprobante, empresa || {});
        } else {
          printPagoSuplidorPOS(pagoComprobante, nombreSuplidor, detallesComprobante, formasComprobante, formatoComprobante === 'pos_80mm' ? '80mm' : '4inch');
        }
      } catch (pdfErr) {
        console.warn('No se pudo generar el comprobante de pago a suplidor:', pdfErr);
      }

      setPaySupplierTarget(null);
      fetchDashboardData(true);
    } catch (error) {
      toast({
        title: "Error de Pago",
        description: error.message || "No se pudo registrar el pago al suplidor.",
        variant: "destructive",
      });
    }
  };

  // ----------------------------------------------------
  // TOTAL FALTANTE Y CÁLCULOS (Usando solo datos de la semana)
  // ----------------------------------------------------
  const totalCompromisosPagarSemana = finanzas.compromisos.reduce((sum, c) => {
    const fecha = parseLocalDate(c.fecha);
    return isDueThisWeekOrOverdue(fecha) ? sum + (Number(c.monto) || 0) : sum;
  }, 0);
  const totalPagosSuplidoresSemana = finanzas.suplidorCompromisos.reduce((sum, c) => {
    const fecha = parseLocalDate(c.fecha_vencimiento);
    return isDueThisWeekOrOverdue(fecha) ? sum + (Number(c.monto_pendiente) || 0) : sum;
  }, 0);
  const totalDeudaSemanal = totalCompromisosPagarSemana + totalPagosSuplidoresSemana;
  const faltanteAcumulado = Math.max(totalDeudaSemanal - finanzas.caja, 0);

  const promedioDiario = finanzas.diasTranscurridos > 0 ? finanzas.ventasSemana / finanzas.diasTranscurridos : 0;
  const proyeccionTotal = finanzas.ventasSemana + (promedioDiario * finanzas.diasRestantes);

  return (
    <>
      <Helmet>
        <title>Inicio — MotoFlow</title>
        <meta name="description" content="Dashboard principal financiero inteligente." />
      </Helmet>
      
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="space-y-6 lg:space-y-8 pb-10"
      >
        <div className="flex flex-col items-center justify-center pt-8 pb-4 lg:pt-10 lg:pb-6 relative">
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.2, duration: 0.5 }}
            className="mb-4"
          >
            <Logo size="lg" />
          </motion.div>
          
          {nombreEmpresa && (
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.3 }}
              className="text-lg font-semibold text-gray-600 dark:text-gray-300 mb-1"
            >
              Hola, {nombreEmpresa} 👋
            </motion.p>
          )}

          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.4, duration: 0.5 }}
            className="text-center"
          >
            <h2 className="text-sm font-bold text-slate-500 tracking-[0.2em] uppercase flex items-center gap-2">
              Asistente Financiero Inteligente
              {refreshing && <Loader2 className="w-3 h-3 animate-spin text-blue-500" />}
            </h2>
            <InstalarAndroid origen="inicio" className="mt-3" />
          </motion.div>
        </div>

        {/* Banner insights diarios (agente IA) */}
        {isAdmin && <InsightsBanner />}

        {/* (19/11/2026) Primeros pasos: solo empresas nuevas / FREE / en prueba; se esconde sola al completar. */}
        {isAdmin && (
          <div className="max-w-3xl mx-auto px-4">
            <PrimerosPasos className="mb-2" />
          </div>
        )}

        {/* Panel Administrativo Financiero */}
        {verDashboard && (
          <>
            {loading ? (
              <div className="flex justify-center items-center py-10 h-[60vh]">
                <div className="flex flex-col items-center gap-4">
                    <Loader2 className="w-12 h-12 animate-spin text-morla-blue" />
                    <span className="text-slate-500 font-bold uppercase tracking-widest text-xs animate-pulse">Sincronizando Inteligencia Financiera...</span>
                </div>
              </div>
            ) : (
              <div className="max-w-7xl mx-auto space-y-6 px-4">
                
                {/* 0. ESTADO DE SUSCRIPCIÓN */}
                {verTarjeta('dash-plan') && <motion.div
                  initial={{ y: 10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.2, duration: 0.3 }}
                >
                  <SuscripcionStatusCard
                    onRenovar={() => openPanel('planes')}
                  />
                </motion.div>}

                {/* 1. ANÁLISIS PROFUNDO Y ESTRATÉGICO (Grid Principal de 3) */}
                {/* 23/11/2026: las 4 tarjetas en una fila, compactas (mín. 230 px cada una); si no caben, bajan solas. */}
                <motion.div 
                  initial={{ y: 20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.3, duration: 0.4 }}
                  className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,230px),1fr))] gap-3"
                >
                  {verTarjeta('dash-compromisos') && <CommitmentsCard
                    compromisos={finanzas.compromisos}
                    caja={finanzas.cajaActualContadoHoy}
                    excedente={finanzas.caja}
                    onAdd={editarTarjeta('dash-compromisos') ? handleAddCommitment : undefined}
                    onEdit={editarTarjeta('dash-compromisos') ? handleEditCommitment : undefined}
                    onPay={editarTarjeta('dash-compromisos') ? handlePayCommitment : undefined}
                    customTotal={totalCompromisosPagarSemana}
                  />}

                  {verTarjeta('dash-gastos') && <DailyExpensesCard
                    gastos={finanzas.gastosDiariosHoy}
                    caja={finanzas.cajaActualContadoHoy}
                    onAdd={editarTarjeta('dash-gastos') ? handleAddDailyExpense : undefined}
                    onEdit={editarTarjeta('dash-gastos') ? handleEditDailyExpense : undefined}
                  />}
                  
                  {/* Compromisos Suplidores (Nuevo) */}
                  {verTarjeta('dash-suplidores') && <SupplierCommitmentsCard
                    commitments={finanzas.suplidorCompromisos}
                    caja={finanzas.caja}
                    customTotal={totalPagosSuplidoresSemana}
                    onPay={editarTarjeta('dash-suplidores') ? handlePaySupplierCommitment : undefined}
                  />}

                  {/* Flujo neto acumulado del mes (+ Metas y proyecciones) */}
                  {verTarjeta('dash-flujo') && <FlujoNetoCard
                    data={finanzas.flujoNeto}
                    loading={loading}
                    onRetry={() => fetchDashboardData(true)}
                    ventasMesTotal={esVentasTerceros ? ventasTerceros.mesTotal : null}
                    cobradoMes={esVentasTerceros ? ventasTerceros.cobradoMes : null}
                    ingresosDealer={ingresosDealer}
                    ventasHermana={ventasHermana}
                    inicialesMes={inicialesMes}
                  />}
                </motion.div>

                {/* 3. SECCIÓN TÁCTICA (Summary Cards) */}
                {verTarjeta('dash-resumen') && <motion.div
                  initial={{ y: 30, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.6, duration: 0.4 }}
                  className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-4 lg:gap-6 pt-6 border-t border-gray-200"
                >
                  <SummaryCard
                    title="Ventas del Día"
                    value={`${(Number(stats.ventasHoy || 0) + Number(ventasHermana?.hoy || 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`}
                    icon={TrendingUp}
                    color="accent"
                    description={ventasHermana
                      ? `aquí ${Number(stats.ventasHoy || 0).toLocaleString('es-DO', { maximumFractionDigits: 0 })} + ${ventasHermana.empresa} ${Number(ventasHermana.hoy || 0).toLocaleString('es-DO', { maximumFractionDigits: 0 })}`
                      : 'ingresos de hoy'}
                  />
                  <SummaryCard
                    title="Inventario Crítico"
                    value={stats.stockBajo}
                    icon={AlertTriangle}
                    color="destructive"
                    description="productos por agotar"
                  />
                  <SummaryCard
                    title="Clientes Activos"
                    value={stats.clientesActivos}
                    icon={Users}
                    color="primary"
                    description="en cartera de crédito"
                  />
                  <SummaryCard
                    title="Catálogo Total"
                    value={stats.productosTotal}
                    icon={Package}
                    color="purple"
                    description="referencias únicas"
                  />
                </motion.div>}

              </div>
            )}
          </>
        )}
      </motion.div>

      {editarTarjeta('dash-compromisos') && (
        <CommitmentFormModal
          isOpen={isCommitmentModalOpen}
          onClose={(success) => {
            setIsCommitmentModalOpen(false);
            if (success) fetchDashboardData();
          }}
          compromiso={selectedCommitment}
          tenantId={tenantId}
        />
      )}

      {editarTarjeta('dash-gastos') && (
        <DailyExpenseModal
          isOpen={isDailyExpenseModalOpen}
          gasto={gastoParaEditar}
          onClose={(success) => {
            setIsDailyExpenseModalOpen(false);
            setGastoParaEditar(null);
            if (success) fetchDashboardData(true);
          }}
        />
      )}

      <PayCommitmentModal
        isOpen={!!payCommitmentTarget}
        onClose={() => setPayCommitmentTarget(null)}
        compromiso={payCommitmentTarget}
        onConfirm={handleConfirmPayCommitment}
      />

      <PaySupplierCommitmentModal
        isOpen={!!paySupplierTarget}
        onClose={() => setPaySupplierTarget(null)}
        commitment={paySupplierTarget}
        onConfirm={handleConfirmPaySupplier}
      />
    </>
  );
};

export default HomePage;
