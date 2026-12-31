// ════════════════════════════════════════════════════════════════════════
//  Reimprimir un recibo IGUAL que el original (31/12/2026)
// ════════════════════════════════════════════════════════════════════════
//  La lista de transacciones reimprimía todo con el recibo de abono a
//  facturas, y con los balances de HOY. Aquí se arman los datos como estaban
//  el día del cobro:
//   · cobro de financiamiento → el ticket RECIBO DE PAGO (el pago guarda sus
//     balances; lo pendiente de cada cuota se saca devolviendo lo que se
//     abonó DESPUÉS);
//   · abono a facturas → el RECIBO DE INGRESO, con el balance de ese momento.
//
//  Regla: lo que no se guardó y no se puede deducir con certeza (el total de
//  una mora a medias, qué cargo se cobró) NO se imprime. Un recibo que diga
//  "Pendiente 0.00" cuando se debe es peor que una línea menos.
import { supabase } from '@/lib/customSupabaseClient';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const TOPE = 1000; // filas por página de PostgREST

// Una fecha sin hora ('2026-12-31') se lee como medianoche UTC y en Santo
// Domingo sale el día ANTERIOR: se manda al mediodía de aquí.
export const fechaDeRecibo = (fecha) => (/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))
  ? new Date(`${fecha}T12:00:00-04:00`) : new Date(fecha || Date.now()));

const numeroDePrestamo = (valor) => {
  const raw = String(valor || '').trim();
  const viejo = raw.match(/^(PT-\d+)-2\d+$/i);
  return viejo ? viejo[1] : raw;
};

/** Lee TODAS las páginas de una consulta (PostgREST corta en 1000 filas). */
const leerTodo = async (consulta) => {
  const filas = [];
  for (let desde = 0; ; desde += TOPE) {
    const { data, error } = await consulta().order('id', { ascending: true }).range(desde, desde + TOPE - 1);
    if (error) throw error;
    filas.push(...(data || []));
    if ((data || []).length < TOPE) return filas;
  }
};

const MESES_NO = ['diario', 'semanal', 'quincenal'];
const diaRD = (cuando) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santo_Domingo' }).format(new Date(cuando));
const mesAntes = (dia) => {
  const [a, m, d] = String(dia).split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 2, Math.min(d, ultimo))).toISOString().slice(0, 10);
};
// Lo abonado de verdad: al corregir el monto de un recibo se actualizan las
// partes, pero abono_total se queda con el número viejo.
const partes = (d) => round2(Number(d.abono_capital || 0) + Number(d.abono_interes || 0));

/**
 * Las líneas del recibo de financiamiento, como en el original: primero los
 * cargos, luego cada cuota por vencimiento con su mora en línea aparte.
 *  detalle     prestamo_pago_detalle con su cuota y préstamo
 *  despues     { cuota_id: capital + interés abonado después de este pago }
 *  conAnterior Set de cuotas que ya tenían abonos antes de este pago
 *  cargos      cargos del cliente (Otras Transacciones)
 */
export const lineasDelPago = ({ pago, detalle = [], despues = {}, conAnterior = new Set(), cargos = [] }) => {
  const lineas = [];
  // El pago no guarda qué cargo cobró, solo falta el monto. Se nombra el cargo
  // si no hay duda (uno solo, por ese monto y saldado); si no, sale el monto.
  // (Los migrados del SiiF no traen detalle; en una recuperación de incobrable
  // —balance anterior 0— la diferencia es sobrante, no un cargo.)
  const resto = sinAplicar(pago, detalle);
  if (resto > 0 && pago.siif_interes == null && Number(pago.balance_anterior) > 0) {
    const iguales = cargos.filter((c) => !c.anulado && Math.abs(Number(c.monto) - resto) < 0.01
      && Math.abs(Number(c.monto_pagado) - resto) < 0.01
      && new Date(c.created_at) <= new Date(pago.created_at));
    if (iguales.length === 1) {
      const c = iguales[0];
      lineas.push({
        documento: c.numero, descripcion: null, referencia: c.concepto || '', fecha: c.fecha,
        monto: c.monto, abono: resto, pendiente: 0,
      });
    } else if (detalle.length) {
      lineas.push({
        documento: 'OTRAS TRANSACCIONES', descripcion: null, referencia: '', fecha: pago.fecha,
        monto: null, abono: resto, pendiente: null,
      });
    }
  }
  const orden = (d) => `${d.cuota?.fecha_vencimiento || ''}|${String(d.cuota?.numero_cuota ?? '').padStart(6, '0')}`;
  [...detalle].sort((a, b) => orden(a).localeCompare(orden(b))).forEach((d) => {
    const q = d.cuota;
    const prestamo = q?.prestamos;
    const plazo = Number(prestamo?.plazo_cuotas || 0);
    const vence = q?.fecha_vencimiento || pago.fecha;
    let referencia = q ? `${String(q.numero_cuota).padStart(3, '0')}/${String(plazo).padStart(3, '0')}` : '';
    let fecha = vence;
    // El interés corriente se guardó como cuota al cobrarlo: en el original
    // decía su mes (con la fecha desde donde corre), no un número de cuota.
    if (q && Number(q.capital) === 0 && Number(q.numero_cuota) > plazo && !conAnterior.has(d.cuota_id)) {
      if (!prestamo?.es_solo_interes || MESES_NO.includes(prestamo.frecuencia)) referencia = '>>INTERES<<';
      else if (String(vence) < diaRD(pago.created_at)) {
        referencia = `Interés ${String(vence).slice(5, 7)}/${String(vence).slice(0, 4)}`;
        fecha = mesAntes(vence);
      } else referencia = 'Interés'; // días corridos o un mes a medias: no se guardó cuál
    }
    const mora = round2(d.abono_mora);
    if (mora > 0) {
      // Para abonar a capital hay que cubrir la mora: ahí se sabe que quedó en 0.
      const completa = Number(d.abono_capital) > 0;
      lineas.push({
        documento: '>>MORA<<', descripcion: null, referencia, fecha: vence,
        monto: completa ? mora : null, abono: mora, pendiente: completa ? 0 : null,
      });
    }
    const abono = partes(d);
    if (abono > 0) {
      const hoy = q ? (Number(q.capital) - Number(q.capital_pagado)) + (Number(q.interes) - Number(q.interes_pagado)) : 0;
      lineas.push({
        documento: numeroDePrestamo(prestamo?.numero),
        descripcion: String(prestamo?.descripcion || '').trim() || null,
        referencia, fecha, monto: q?.monto_cuota || abono, abono,
        pendiente: Math.max(round2(hoy + Number(despues[d.cuota_id] || 0)), 0),
      });
    }
  });
  return lineas;
};

/** Lo cobrado que no fue a cuotas (cargos o sobrante). */
export const sinAplicar = (pago, detalle = []) => Math.max(0, round2(Number(pago.total_pagado)
  - detalle.reduce((s, d) => s + partes(d) + Number(d.abono_mora || 0), 0)));

/** Datos para printReciboPagoFinancieraPOS a partir del pago guardado. */
export const datosReciboPago = async (pagoId, tenantId, usuarioRespaldo = '') => {
  const { data: pago, error } = await supabase.from('prestamo_pagos').select('*')
    .eq('tenant_id', tenantId).eq('id', pagoId).maybeSingle();
  if (error) throw error;
  if (!pago) throw new Error('No se encontró el pago de este recibo.');
  if (pago.anulado) throw new Error(`El recibo ${pago.numero} está ANULADO: no se reimprime.`);

  const { data: detalle, error: eDet } = await supabase.from('prestamo_pago_detalle')
    .select('cuota_id, abono_capital, abono_interes, abono_mora, cuota:cuota_id (numero_cuota, fecha_vencimiento, monto_cuota, capital, interes, capital_pagado, interes_pagado, prestamos(numero, plazo_cuotas, descripcion, es_solo_interes, frecuencia))')
    .eq('tenant_id', tenantId).eq('pago_id', pago.id);
  if (eDet) throw eDet;

  const cuotas = [...new Set((detalle || []).map((d) => d.cuota_id).filter(Boolean))];
  const despues = {};
  const conAnterior = new Set();
  if (cuotas.length) {
    const [pagos, notas] = await Promise.all([
      leerTodo(() => supabase.from('prestamo_pago_detalle')
        .select('id, cuota_id, abono_capital, abono_interes, pago:pago_id (id, created_at, anulado)')
        .eq('tenant_id', tenantId).in('cuota_id', cuotas)),
      leerTodo(() => supabase.from('prestamo_nota_credito_detalle')
        .select('id, cuota_id, abono_capital, abono_interes, nota:nota_id (created_at, anulada)')
        .eq('tenant_id', tenantId).in('cuota_id', cuotas)),
    ]);
    const sumar = (d, cuando) => {
      if (new Date(cuando) > new Date(pago.created_at)) {
        despues[d.cuota_id] = round2((despues[d.cuota_id] || 0) + Number(d.abono_capital || 0) + Number(d.abono_interes || 0));
      } else conAnterior.add(d.cuota_id);
    };
    pagos.forEach((d) => { if (d.pago && !d.pago.anulado && d.pago.id !== pago.id) sumar(d, d.pago.created_at); });
    notas.forEach((d) => { if (d.nota && !d.nota.anulada) sumar(d, d.nota.created_at); });
  }

  const [{ data: cliente, error: eCli }, cargos, perfil] = await Promise.all([
    supabase.from('clientes').select('nombre, codigo, rnc').eq('id', pago.cliente_id).maybeSingle(),
    leerTodo(() => supabase.from('prestamo_cargos')
      .select('id, numero, concepto, fecha, monto, monto_pagado, anulado, created_at')
      .eq('tenant_id', tenantId).eq('cliente_id', pago.cliente_id)),
    pago.created_by
      ? supabase.from('profiles').select('full_name, email').eq('id', pago.created_by).maybeSingle()
      : { data: null },
  ]);

  if (eCli) throw eCli;

  return {
    numero: pago.numero,
    fecha: fechaDeRecibo(pago.fecha),
    hora: pago.created_at || null,
    usuario: perfil.data?.full_name || perfil.data?.email || usuarioRespaldo,
    clienteNombre: cliente?.nombre,
    clienteCodigo: cliente?.codigo || cliente?.rnc || null,
    totalPagado: pago.total_pagado,
    sobrante: pago.siif_interes == null && Number(pago.balance_anterior) === 0 ? sinAplicar(pago, detalle || []) : 0,
    balanceAnterior: pago.balance_anterior,
    balanceActual: pago.balance_actual,
    formaPago: pago.forma_pago,
    cuenta: pago.cuenta_numero || null,
    banco: pago.banco || null,
    comentarios: pago.comentarios || null,
    cobrador: pago.cobrador || null,
    detalles: lineasDelPago({ pago, detalle: detalle || [], despues, conAnterior, cargos }),
  };
};

/**
 * Balance del cliente antes y después de un recibo de facturas.
 *  pendientes   facturas PENDIENTES del cliente hoy { monto_pendiente, created_at }
 *  abonos       abonos de este recibo y de los siguientes { recibo_id, monto_abonado, facturas }
 *  devueltas    devoluciones hechas DESPUÉS del recibo { facturas: { created_at } }
 *  anuladas     facturas a crédito anuladas { created_at, updated_at }
 * Con una devolución o anulación posterior el balance de aquel día ya no se
 * puede saber: devuelve {} y el recibo sale sin esas dos líneas.
 */
export const balancesDelRecibo = ({ recibo, pendientes = [], abonos = [], devueltas = [], anuladas = [] }) => {
  const momento = new Date(recibo.created_at);
  const existia = (f) => f && new Date(f.created_at) <= momento;
  if (devueltas.some((d) => existia(d.facturas))
    || anuladas.some((f) => existia(f) && new Date(f.updated_at || Date.now()) > momento)) return {};
  const suma = (xs, campo) => xs.reduce((s, x) => s + Number(x[campo] || 0), 0);
  const propios = abonos.filter((a) => a.recibo_id === recibo.id);
  const siguientes = abonos.filter((a) => a.recibo_id !== recibo.id && existia(a.facturas));
  const balanceActual = round2(suma(pendientes.filter(existia), 'monto_pendiente') + suma(siguientes, 'monto_abonado'));
  return { balanceActual, balanceAnterior: round2(balanceActual + suma(propios, 'monto_abonado')) };
};

/** Lee lo necesario y devuelve los balances de ese momento. */
export const balancesDeEntonces = async (recibo, tenantId) => {
  const [pendientes, abonos, devueltas, anuladas] = await Promise.all([
    leerTodo(() => supabase.from('facturas').select('id, monto_pendiente, created_at')
      .eq('tenant_id', tenantId).eq('cliente_id', recibo.cliente_id).eq('estado', 'PENDIENTE')),
    leerTodo(() => supabase.from('recibos_ingreso_detalle')
      .select('id, recibo_id, monto_abonado, facturas(created_at, estado), recibos_ingreso!inner(cliente_id, created_at, anulado)')
      .eq('tenant_id', tenantId).eq('recibos_ingreso.cliente_id', recibo.cliente_id)
      .eq('recibos_ingreso.anulado', false).gte('recibos_ingreso.created_at', recibo.created_at)),
    leerTodo(() => supabase.from('devoluciones').select('id, facturas!inner(created_at, cliente_id, forma_pago)')
      .eq('tenant_id', tenantId).eq('facturas.cliente_id', recibo.cliente_id).eq('facturas.forma_pago', 'CREDITO')
      .gt('created_at', recibo.created_at)),
    leerTodo(() => supabase.from('facturas').select('id, created_at, updated_at')
      .eq('tenant_id', tenantId).eq('cliente_id', recibo.cliente_id).eq('estado', 'ANULADA').eq('forma_pago', 'CREDITO')),
  ]);
  return balancesDelRecibo({ recibo, pendientes, abonos, devueltas, anuladas });
};
