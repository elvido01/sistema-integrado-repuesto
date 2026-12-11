// =====================================================================
// Helpers puros de la tarjeta "Flujo neto acumulado del mes".
// Sin dependencias de React ni de Supabase -> 100% testeables con vitest.
// La logica financiera pesada vive en el RPC get_flujo_neto_dashboard;
// aqui solo se derivan etiquetas/colores/estados a partir de numeros.
// =====================================================================

/**
 * Formato monetario central en pesos dominicanos.
 * Mantiene el mismo locale/moneda que el resto del sistema
 * (Intl 'es-DO' / 'DOP'), con opcion de ocultar decimales.
 *
 * formatCurrencyDOP(85000)            -> "RD$85,000.00"
 * formatCurrencyDOP(85000, { decimals: 0 }) -> "RD$85,000"
 * formatCurrencyDOP(-55000, { decimals: 0 }) -> "-RD$55,000"
 */
export const formatCurrencyDOP = (value, { decimals = 2 } = {}) => {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  return new Intl.NumberFormat('es-DO', {
    style: 'currency',
    currency: 'DOP',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
};

/**
 * Compara el flujo del periodo actual contra el mismo periodo del mes
 * anterior y devuelve un objeto listo para pintar.
 *
 * Reglas (segun especificacion):
 *  - Sin datos previos o mes anterior en cero -> "Sin base comparable".
 *  - Anterior negativo y actual >= 0 -> recuperacion (monto, sin % enganoso).
 *  - Anterior positivo y actual < 0 -> el flujo paso de positivo a negativo.
 *  - Resto (mismo signo) -> mejora/deterioro con % relativo a |anterior|.
 *    (Incluye el caso "ambos negativos": si el deficit se achica, es mejora.)
 *
 * @returns {{
 *   tipo: 'sin_base'|'recuperacion'|'caida'|'mejora'|'deterioro',
 *   diferencia: number,
 *   variacionPorcentual: number|null,
 *   direccion: 'up'|'down'|'flat',
 *   tono: 'positivo'|'negativo'|'neutral',
 *   mensaje: string
 * }}
 */
export const computeComparacion = (flujoActual, flujoAnterior, tieneDatos = true) => {
  const actual = Number(flujoActual) || 0;
  const anterior = Number(flujoAnterior) || 0;
  const diferencia = actual - anterior;

  // Sin base comparable (mes anterior sin movimientos o exactamente en cero).
  if (!tieneDatos || anterior === 0) {
    return {
      tipo: 'sin_base',
      diferencia,
      variacionPorcentual: null,
      direccion: 'flat',
      tono: 'neutral',
      mensaje: 'Sin base comparable',
    };
  }

  // Recuperacion: venia negativo y ahora es cero o positivo.
  if (anterior < 0 && actual >= 0) {
    return {
      tipo: 'recuperacion',
      diferencia,
      variacionPorcentual: null,
      direccion: 'up',
      tono: 'positivo',
      mensaje: `Recuperación de ${formatCurrencyDOP(Math.abs(diferencia), { decimals: 0 })} frente al período anterior`,
    };
  }

  // Caida: venia positivo y ahora es negativo.
  if (anterior > 0 && actual < 0) {
    return {
      tipo: 'caida',
      diferencia,
      variacionPorcentual: null,
      direccion: 'down',
      tono: 'negativo',
      mensaje: 'El flujo pasó de positivo a negativo',
    };
  }

  // Mismo signo: mejora si la diferencia sube, deterioro si baja.
  const variacionPorcentual = (diferencia / Math.abs(anterior)) * 100;
  const mejora = diferencia >= 0;
  return {
    tipo: mejora ? 'mejora' : 'deterioro',
    diferencia,
    variacionPorcentual,
    direccion: mejora ? 'up' : 'down',
    tono: mejora ? 'positivo' : 'negativo',
    mensaje: `${mejora ? '+' : ''}${variacionPorcentual.toFixed(2)}% vs mismo período del mes anterior`,
  };
};

/**
 * Estado de cumplimiento de la meta a partir de la proyeccion al cierre.
 *  verde   -> proyeccion >= meta
 *  amarillo-> proyeccion entre 80% y 99% de la meta
 *  rojo    -> proyeccion < 80% de la meta
 *  gris    -> informacion insuficiente (sin meta configurada)
 */
export const computeMetaEstado = (proyeccion, meta) => {
  const m = Number(meta) || 0;
  const p = Number(proyeccion) || 0;
  if (m <= 0) return { estado: 'gris', porcentaje: null };

  const porcentaje = (p / m) * 100;
  if (porcentaje >= 100) return { estado: 'verde', porcentaje };
  if (porcentaje >= 80) return { estado: 'amarillo', porcentaje };
  return { estado: 'rojo', porcentaje };
};

// Clases Tailwind por tono de comparacion (texto principal + badge).
export const tonoClasses = {
  positivo: { text: 'text-emerald-600', badge: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  negativo: { text: 'text-rose-600', badge: 'text-rose-700 bg-rose-50 border-rose-200' },
  neutral: { text: 'text-slate-600', badge: 'text-slate-600 bg-slate-50 border-slate-200' },
};

// Clases Tailwind por estado de meta.
export const metaEstadoClasses = {
  verde: 'text-emerald-600 bg-emerald-50 border-emerald-200',
  amarillo: 'text-amber-600 bg-amber-50 border-amber-200',
  rojo: 'text-rose-600 bg-rose-50 border-rose-200',
  gris: 'text-slate-500 bg-slate-50 border-slate-200',
};

// (11/12/2026) Pedido del dueño: REPUESTOS MORLA compra y paga a los
// suplidores por las dos, así que su flujo del mes suma las ventas de contado
// de REPUESTOS MORLA #1 (get_ventas_de_la_hermana.contado_dias, día RD, misma
// regla que ingreso_venta_contado). Devuelve una copia del flujo con esas
// ventas sumadas a: flujo, ingresos, hoy, promedio, mes anterior (mismo
// tramo), proyección y las dos gráficas. Sus gastos y cobros no entran.
// Si el período no coincide o falta el dato, devuelve el flujo tal cual.
export const sumarHermanaAlFlujo = (data, hermana, { grupo = false } = {}) => {
  const pa = data?.periodo_actual;
  if (grupo || !pa?.fecha_inicio || !pa?.fecha_fin || !hermana || !Array.isArray(hermana.contado_dias)
    || hermana.desde !== pa.fecha_inicio) return data;

  const dias = hermana.contado_dias
    .map((x) => ({ fecha: String(x?.fecha || '').slice(0, 10), monto: Number(x?.monto) || 0 }))
    .filter((x) => x.fecha);
  const suma = (desde, hasta) => dias.reduce((s, x) => (x.fecha >= desde && x.fecha <= hasta ? s + x.monto : s), 0);
  const fechaDia = (ym, dia) => `${ym}-${String(dia).padStart(2, '0')}`;
  const r2 = (v) => Math.round(v * 100) / 100;

  const actual = suma(pa.fecha_inicio, pa.fecha_fin);
  const hoy = suma(pa.fecha_fin, pa.fecha_fin);
  const flujo = (Number(pa.flujo_neto) || 0) + actual;
  const diasTr = Number(pa.dias_transcurridos) || 0;
  const diasMes = Number(pa.dias_en_mes) || 0;

  const ant = data.periodo_anterior;
  const antSuma = ant?.fecha_inicio && ant?.fecha_fin ? suma(ant.fecha_inicio, ant.fecha_fin) : 0;

  const ymAct = pa.fecha_fin.slice(0, 7);
  const ymAnt = ant?.fecha_inicio ? String(ant.fecha_inicio).slice(0, 7) : null;
  const serieAct = (data.series?.mes_actual || []).map((pt) => ({
    ...pt, valor: r2((Number(pt.valor) || 0) + suma(pa.fecha_inicio, fechaDia(ymAct, pt.dia))),
  }));
  const serieAnt = ymAnt
    ? (data.series?.mes_anterior || []).map((pt) => ({
      ...pt, valor: r2((Number(pt.valor) || 0) + suma(`${ymAnt}-01`, fechaDia(ymAnt, pt.dia))),
    }))
    : (data.series?.mes_anterior || []);

  return {
    ...data,
    periodo_actual: {
      ...pa,
      ingresos_cobrados: r2((Number(pa.ingresos_cobrados) || 0) + actual),
      flujo_neto: r2(flujo),
      flujo_hoy: r2((Number(pa.flujo_hoy) || 0) + hoy),
      promedio_diario: diasTr > 0 ? r2(flujo / diasTr) : pa.promedio_diario,
    },
    periodo_anterior: ant ? {
      ...ant,
      flujo_neto: r2((Number(ant.flujo_neto) || 0) + antSuma),
      tiene_datos: !!ant.tiene_datos || antSuma > 0,
    } : ant,
    metas: data.metas ? {
      ...data.metas,
      proyeccion: diasTr > 0 && diasMes > 0 ? r2((flujo / diasTr) * diasMes) : data.metas.proyeccion,
    } : data.metas,
    comparacion: (() => {
      const antFlujo = (Number(ant?.flujo_neto) || 0) + antSuma;
      return {
        ...(data.comparacion || {}),
        diferencia: r2(flujo - antFlujo),
        variacion_porcentual: antFlujo !== 0 ? r2(((flujo - antFlujo) / Math.abs(antFlujo)) * 100) : null,
      };
    })(),
    series: { ...(data.series || {}), mes_actual: serieAct, mes_anterior: serieAnt },
    hermana_sumada: { empresa: hermana.empresa, actual: r2(actual) },
  };
};
