// (30/11/2026) Llenar la ficha del cliente con lo que ya se escribió en la
// solicitud de compra y en la carta de ruta, financiamiento incluido.
import { esClienteGenerico } from '@/lib/clienteGenerico';
import { sumarMesesISO } from '@/lib/dateUtils';

// Días que dura cada cuota según la frecuencia. Es lo que convierte "número
// de cuotas" en "meses de plazo": 365 cuotas diarias son 12 meses, no 365.
export const DIAS_POR_PERIODO = { diario: 1, semanal: 7, quincenal: 15, mensual: 30 };

// >>> "tiempo_meses" NO SON MESES: SON CUOTAS <<<
// La columna se llamó así cuando todo era mensual y daba igual. Con cuotas
// diarias deja de dar igual: una solicitud de 365 cuotas de RD$300 se
// enseñaba —y se IMPRIMÍA, en el papel que firma el cliente— como
// "Tiempo: 365 meses" y "Cuota Mensual: RD$300". Ni el plazo ni la cuota
// eran ciertos. El nombre de la columna no se toca (la usan la aprobación,
// el pedido y los pagarés); lo que se arregla es lo que se lee.
export const FRECUENCIA_TXT = {
  diario:    { cuota: 'Diaria',    plural: 'cuotas diarias',     pagares: 'DIARIOS',      interes: 'Diario' },
  semanal:   { cuota: 'Semanal',   plural: 'cuotas semanales',   pagares: 'SEMANALES',    interes: 'Semanal' },
  quincenal: { cuota: 'Quincenal', plural: 'cuotas quincenales', pagares: 'QUINCENALES',  interes: 'Quincenal' },
  mensual:   { cuota: 'Mensual',   plural: 'cuotas mensuales',   pagares: 'MENSUALES',    interes: 'Mensual' },
};

export const frecTxt = (sol) => FRECUENCIA_TXT[sol?.frecuencia] || FRECUENCIA_TXT.mensual;

// (03/12/2026) A VENCIMIENTO (solo financieras): el cliente paga el INTERÉS de cada
// período y el capital entero al final. cuota_mensual guarda el interés del período.
export const esAVencimiento = (sol) => sol?.tipo_financiamiento === 'vencimiento';

// Cuándo vence el capital: 1er pago + plazo períodos (igual que calc_amortizacion
// y Nuevo Préstamo). Mensual sin desbordar (31/01 + 1 mes = 28/02).
export function fechaCapitalVencimiento(sol) {
  const f = String(sol?.fecha_vencimiento || '').slice(0, 10);
  const n = parseInt(sol?.tiempo_meses, 10) || 0;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || n <= 0) return '';
  const frec = sol?.frecuencia || 'mensual';
  if (frec === 'mensual') return sumarMesesISO(f, n);
  const d = new Date(`${f}T00:00:00`);
  d.setDate(d.getDate() + n * (DIAS_POR_PERIODO[frec] || 30));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Ficha completa (Trabajo y Referencias): los dealer y TODA financiera. */
export const usaFichaCompleta = (empresa) => !!empresa?.feat_cliente_dealer || empresa?.tipo_negocio === 'financiera';

const num = (v) => parseFloat(v) || 0;
const txt = (v) => String(v ?? '').trim();
const limpio = (v) => txt(v).replace(/[^a-z0-9]/gi, '').toUpperCase();
const rd = (v) => `RD$ ${num(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Fecha "pura" AAAA-MM-DD: sin new Date(), que la correría un día.
const dmy = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(txt(v));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

/** ¿Es el mismo documento, con o sin guiones? */
export const mismoDocumento = (a, b) => !!limpio(a) && limpio(a) === limpio(b);

/** Un documento que identifica a alguien: ni "1" ni "000-0000000-0". Si no, ''. */
export const documentoUtil = (doc) => {
  const c = limpio(doc);
  return c.length >= 5 && !/^0+$/.test(c) ? txt(doc) : '';
};

/** La cédula como pudo quedar guardada: tal cual, sin guiones y con guiones. */
export function variantesDocumento(doc) {
  if (!documentoUtil(doc)) return [];
  const c = limpio(doc);
  const v = new Set([txt(doc), c]);
  if (/^\d{11}$/.test(c)) v.add(`${c.slice(0, 3)}-${c.slice(3, 10)}-${c.slice(10)}`);
  return [...v].filter((x) => /^[a-z0-9-]+$/i.test(x));
}

/** De dónde sale el financiamiento. También es la llave para no repetirlo en Observaciones. */
export function origenFinanciamiento({ solicitud, carta } = {}) {
  if (solicitud) return `Solicitud #${solicitud.numero ?? ''}`;
  if (txt(carta?.venta_numero)) return `Factura #${txt(carta.venta_numero)}`;
  return `Carta de ruta ${txt(carta?.numero) || txt(carta?.chasis)}`.trim();
}

/** El financiamiento en una frase (va a Observaciones y se enseña en Crédito). */
export function resumenFinanciamiento({ solicitud, carta } = {}) {
  const s = solicitud || {};
  const c = carta || {};
  const fin = solicitud || c;
  const cuotas = parseInt(fin.tiempo_meses, 10) || 0;
  const cuota = num(fin.cuota_mensual);
  const valor = num(fin.valor_contado);
  const inicial = num(fin.inicial);
  const financiado = cuotas > 0 && cuota > 0;
  const de = (k) => txt(c[k]) || txt(s[k]);

  const fechaSol = dmy(s.fecha) ? ` del ${dmy(s.fecha)}` : '';
  const origen = `${origenFinanciamiento({ solicitud, carta })}${fechaSol}`;
  const moto = [
    de('marca'), de('modelo'), de('color'), de('anio'),
    de('chasis') && `chasis ${de('chasis')}`,
    de('motor') && `motor ${de('motor')}`,
  ].filter(Boolean).join(' ');
  const incluye = [['placa', 'placa'], ['gps', 'GPS'], ['casco', 'casco'], ['seguro', 'seguro']]
    .filter(([k]) => s[`incluye_${k}`])
    .map(([k, n]) => (num(s[`monto_${k}`]) > 0 ? `${n} ${rd(s[`monto_${k}`])}` : n));

  const partes = [moto];
  if (valor > 0) partes.push(`valor ${rd(valor)}${solicitud && !financiado ? ' de contado' : ''}`);
  if (incluye.length) partes.push(`incluye ${incluye.join(', ')}`);
  if (financiado) {
    if (inicial > 0) partes.push(`inicial ${rd(inicial)}`);
    if (num(s.adicional) > 0) partes.push(`adicional ${rd(s.adicional)}${dmy(s.adicional_fecha) ? ` para el ${dmy(s.adicional_fecha)}` : ''}`);
    if (num(s.financiamiento) > 0) partes.push(`financiado ${rd(s.financiamiento)}`);
    if (esAVencimiento(s)) {
      // A vencimiento: interés por período + el capital entero al final.
      partes.push(`a vencimiento: interés ${frecTxt(fin).interes.toLowerCase()} de ${rd(cuota)}`);
      if (num(s.tasa_interes) > 0) partes.push(`interés ${num(s.tasa_interes)}% mensual`);
      if (dmy(s.fecha_vencimiento)) partes.push(`primer pago ${dmy(s.fecha_vencimiento)}`);
      const fc = dmy(fechaCapitalVencimiento(s));
      partes.push(`capital ${rd(s.financiamiento)} al final${fc ? ` (${fc})` : ''}`);
    } else {
      partes.push(`${cuotas} ${frecTxt(fin).plural} de ${rd(cuota)}`);
      if (num(s.tasa_interes) > 0) partes.push(`interés ${num(s.tasa_interes)}% mensual`);
      partes.push(`total ${rd(num(s.total_pagares) || cuota * cuotas)}`);
      if (dmy(s.fecha_vencimiento)) partes.push(`primera cuota ${dmy(s.fecha_vencimiento)}`);
    }
  }
  // Carta hecha desde una factura: no trae cuotas. Vale lo que dice la carta
  // ("VENTA A CRÉDITO POR..."), nunca suponer que fue de contado.
  if (!solicitud && !financiado && txt(c.descripcion_factura)) partes.push(txt(c.descripcion_factura).replace(/\.+$/, ''));
  const lista = partes.filter(Boolean).map((p) => p.replace(/\s+/g, ' '));
  return lista.length ? `${origen}: ${lista.join('; ')}.` : '';
}

/**
 * Lo que se precarga en la ficha. La carta manda en nombre, cédula y moto (es lo
 * último que se revisó); la solicitud manda en el financiamiento.
 */
export function prefillCliente({ solicitud, carta } = {}) {
  const s = solicitud || {};
  const c = carta || {};
  const doc = txt(c.cliente_cedula) || txt(s.cliente_rnc);
  const fin = solicitud || c;
  const cuotas = parseInt(fin.tiempo_meses, 10) || 0;
  const cuota = num(fin.cuota_mensual);
  const financiado = cuotas > 0 && cuota > 0;
  const resumen = resumenFinanciamiento({ solicitud, carta });
  return {
    codigo: doc,
    rnc: doc,
    nombre: txt(c.cliente_nombre) || txt(s.cliente_nombre),
    autorizar_credito: financiado,
    limite_credito: financiado ? (num(s.total_pagares) || Math.round(cuota * cuotas * 100) / 100) : 0,
    dias_credito: financiado ? (cuotas + (esAVencimiento(s) ? 1 : 0)) * (DIAS_POR_PERIODO[fin.frecuencia] || 30) : 0, // a vencimiento: el capital vence un período después de la última
    // La mora NO se precarga: en 0 el sistema usa la de la empresa.
    resumen,
    origen: origenFinanciamiento({ solicitud, carta }),
  };
}

/**
 * Une el cliente guardado con lo precargado: lo del cliente manda y lo
 * precargado SOLO llena lo vacío; el financiamiento se agrega a las
 * observaciones: un renglón por solicitud/factura, que se REEMPLAZA si cambió.
 * El crédito de un cliente que ya existe no se enciende solo: pudo apagarse a
 * propósito. El límite queda listo por si la persona marca la casilla.
 */
export function mezclarCliente(row, prefill) {
  const r = row || {};
  const p = prefill || {};
  const lleno = (k) => (txt(r[k]) ? r[k] : (p[k] || ''));
  const vieja = txt(r.ficha_dealer?.observaciones);
  const nueva = txt(p.resumen);
  const llave = txt(p.origen);
  const renglones = vieja.split('\n').filter((l) => {
    const t = l.trim();
    return !(nueva && llave && (t.startsWith(`${llave}:`) || t.startsWith(`${llave} del `)));
  });
  return {
    datos: {
      codigo: lleno('codigo'),
      nombre: lleno('nombre'),
      rnc: lleno('rnc'),
      telefono: lleno('telefono'),
      email: r.email || '',
      logo_url: r.logo_url || '',
      direccion: lleno('direccion'),
      activo: r.activo ?? true,
      autorizar_credito: !!(r.id ? r.autorizar_credito : (r.autorizar_credito ?? p.autorizar_credito)),
      limite_credito: num(r.limite_credito) || num(p.limite_credito),
      dias_credito: num(r.dias_credito) || num(p.dias_credito),
      mora_pct: r.mora_pct || 0,
      generar_mora: r.generar_mora ?? true,
      agente_retencion: !!r.agente_retencion,
      tipo_ncf: r.tipo_ncf || '02',
      precio_nivel: r.precio_nivel || 1,
    },
    ficha: {
      ...(r.ficha_dealer || {}),
      observaciones: [...renglones, nueva].join('\n').trim(),
    },
  };
}

/** ¿Ese cliente es el dueño de este documento? (el código solo cuenta si no tiene RNC) */
export const esDelDocumento = (cliente, doc) =>
  mismoDocumento(cliente?.rnc, doc) || (!limpio(cliente?.rnc) && mismoDocumento(cliente?.codigo, doc));

/** Busca por cédula, con o sin guiones. Nunca devuelve el cliente genérico. */
export async function buscarClientePorDocumento(supabase, { tenantId, doc }) {
  const variantes = variantesDocumento(doc);
  if (!variantes.length) return null;
  const lista = variantes.map((v) => `"${v}"`).join(',');
  const { data, error } = await supabase.from('clientes').select('*').eq('tenant_id', tenantId)
    .or(`rnc.in.(${lista}),codigo.in.(${lista})`).order('created_at', { ascending: true }).limit(20);
  if (error) throw error;
  const suyos = (data || []).filter((c) => !esClienteGenerico(c) && esDelDocumento(c, doc));
  return suyos.find((c) => mismoDocumento(c.rnc, doc)) || suyos[0] || null;
}

/**
 * El cliente que ya exista. Si la solicitud/factura ya tiene uno, es ESE (es con
 * el que sale la venta); `otraCedula` avisa que su documento no es el escrito.
 */
export async function buscarClienteExistente(supabase, { tenantId, clienteId, doc }) {
  if (clienteId && !esClienteGenerico(clienteId)) {
    const { data, error } = await supabase.from('clientes').select('*')
      .eq('tenant_id', tenantId).eq('id', clienteId).maybeSingle();
    if (error) throw error;
    if (data) {
      const otraCedula = !!documentoUtil(doc) && !!limpio(data.rnc) && !mismoDocumento(data.rnc, doc);
      return { cliente: data, otraCedula };
    }
  }
  return { cliente: await buscarClientePorDocumento(supabase, { tenantId, doc }), otraCedula: false };
}

export const EVENTO_SOLICITUD_CLIENTE = 'solicitud-cliente-vinculado';

/**
 * Deja la solicitud a nombre del cliente recién guardado, para que al aprobarla
 * la venta salga con él. Solo si no tenía ninguno y es la misma persona.
 * Devuelve '' si quedó bien, o el porqué no.
 */
export async function vincularSolicitud(supabase, { tenantId, solicitud, cliente }) {
  if (!solicitud?.id || !cliente?.id) return '';
  if (solicitud.cliente_id && !esClienteGenerico(solicitud.cliente_id)) return '';
  const docSol = documentoUtil(solicitud.cliente_rnc);
  if (docSol && !esDelDocumento(cliente, docSol)) {
    return `La solicitud tiene la cédula ${docSol} y el cliente ${txt(cliente.rnc) || txt(cliente.codigo)}. Corrige la que esté mal.`;
  }
  const cambio = { cliente_id: cliente.id };
  if (!docSol && txt(cliente.rnc)) cambio.cliente_rnc = txt(cliente.rnc);
  // Solo si sigue como estaba: otro pudo ponerle cliente mientras tanto.
  const { data, error } = await supabase.from('solicitudes_compras').update(cambio)
    .eq('tenant_id', tenantId).eq('id', solicitud.id)
    .filter('cliente_id', solicitud.cliente_id ? 'eq' : 'is', solicitud.cliente_id || null)
    .select('id');
  if (error) return error.message;
  if (!data?.length) return 'La solicitud cambió mientras tanto; ábrela y revisa su cliente.';
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENTO_SOLICITUD_CLIENTE));
  return '';
}
