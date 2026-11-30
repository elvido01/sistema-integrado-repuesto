// ¿Cuánto de este pago sale de una cuenta, y en qué moneda?
//
// (2026-08-28) PS-000020: se le pagaron US$4,650.66 a TERUEL en EFECTIVO,
// con los dólares de la CAJA CHICA — Dólares. La caja siguió marcando
// US$4,651.00. El dinero salió y el saldo no se movió.
//
// >>> LA REGLA, Y POR QUE NO ES "EFECTIVO NO TOCA CUENTAS" <<<
// El efectivo en PESOS lo controla el cierre de caja: la caja del día ya le
// resta los pagos a suplidor en efectivo (sql/fix_caja_dia_pagos_efectivo).
// Restarlo además de una cuenta lo contaría dos veces.
//
// Los DÓLARES no están en ningún cierre —el cierre es en pesos—. La caja en
// dólares es el único sitio donde viven, así que sacar dólares de ella SÍ es
// una salida de cuenta aunque la forma de pago diga "Efectivo".
//
// Esta misma regla está escrita en corregir_forma_pago_suplidor(). Si se
// cambia aquí hay que cambiarla allá: si las dos no dicen lo mismo, crear un
// pago y corregirlo dejan saldos distintos.

const POR_BANCO = (forma) => forma === 'Transferencia' || forma === 'Cheque';

// (30/11/2026) Cómo se GUARDA el efectivo que salió de la caja en dólares. Con
// la forma "Efectivo" el cierre (que es en pesos) y la caja del día lo restaban
// además de la caja en dólares: se contaba dos veces (PS-000026 y PS-000032 de
// Caminero). Los pagos viejos no se tocan. No lleva la palabra "efectivo" a
// propósito: es lo que buscan el cierre y la caja de hoy del panel (el EXCEDENTE
// no: ese resta todos los pagos sin mirar la forma).
export const DOLARES_EN_MANO = 'Dólares en mano';
const enMano = (forma) => forma === 'Efectivo' || forma === DOLARES_EN_MANO;

// En un pago MIXTO (efectivo + transferencia…) hay una sola cuenta, la del banco:
// el efectivo es de la gaveta en pesos. Dólares en mano + banco = dos pagos.
const soloEnMano = (formas) => (formas || []).length > 0 && formas.every((f) => enMano(f?.forma));

/** Las formas como van a la base, sabiendo de qué cuenta salieron. */
export function formasParaGuardar(formas, cuenta) {
  const enDivisa = !!cuenta?.moneda && cuenta.moneda !== 'DOP' && soloEnMano(formas);
  return (formas || []).map((f) => (enMano(f?.forma)
    ? { ...f, forma: enDivisa ? DOLARES_EN_MANO : 'Efectivo' } : f));
}

/** Al revés: en pantalla siempre se ve "Efectivo" y la cuenta dice de dónde. */
export const formaEnPantalla = (forma) => (forma === DOLARES_EN_MANO ? 'Efectivo' : forma);

/**
 * Cuánto de las formas de pago sale de la cuenta elegida, en RD$.
 *
 * @param {Array}  formas  [{forma, monto}]
 * @param {object} cuenta  la cuenta elegida (hace falta su `moneda`)
 * @returns {number} monto en PESOS (las formas siempre se digitan en RD$)
 */
export function montoQueSaleDeLaCuenta(formas, cuenta) {
  if (!cuenta) return 0;
  const enDivisa = cuenta.moneda && cuenta.moneda !== 'DOP' && soloEnMano(formas);
  return (formas || []).reduce((s, f) => {
    const sale = POR_BANCO(f?.forma) || (enDivisa && enMano(f?.forma));
    return sale ? s + (Number(f?.monto) || 0) : s;
  }, 0);
}

/**
 * Lo que hay que restarle a la cuenta, ya en SU moneda.
 * A una caja en dólares no se le pueden restar pesos: le dejaría el saldo
 * inventado, que es peor que no moverla.
 *
 * @returns {{monto: number, faltaTasa: boolean}}
 */
export function salidaParaLaCuenta(formas, cuenta, tasa) {
  const pesos = montoQueSaleDeLaCuenta(formas, cuenta);
  if (pesos <= 0) return { monto: 0, faltaTasa: false };
  if (!cuenta?.moneda || cuenta.moneda === 'DOP') return { monto: pesos, faltaTasa: false };
  if (!(Number(tasa) > 0)) return { monto: 0, faltaTasa: true };
  return { monto: Math.round((pesos / Number(tasa)) * 100) / 100, faltaTasa: false };
}

/**
 * Abono a UNA factura, dicho en pesos (panel principal). Si la deuda está en
 * dólares hay que rebajar DÓLARES: sin abonado_usd la base solo bajaba los
 * pesos y la factura seguía debiendo lo mismo en US$.
 * @returns {{monto:number, usd:number|null, tasa:number|null, faltaTasa:boolean}}
 */
export function abonoDeFactura(factura, monto, tasa) {
  const m2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const pend = Number(factura?.pendiente_usd);
  if (factura?.moneda !== 'USD' || !(pend > 0)) return { monto: m2(monto), usd: null, tasa: null, faltaTasa: false };
  const t = Number(tasa);
  if (!(t > 0)) return { monto: 0, usd: null, tasa: null, faltaTasa: true };
  // Pagó todo (salvo el redondeo): se cierra exacta, sin centavos colgando.
  const usd = Number(monto) >= m2(pend * t) - 0.02 ? m2(pend) : Math.min(m2(Number(monto) / t), m2(pend));
  return { monto: m2(usd * t), usd, tasa: t, faltaTasa: false };
}

/**
 * ¿Hay que preguntar de qué cuenta salió?
 * Con una forma que va por banco, siempre. Con efectivo, solo cuando hay
 * dólares de por medio: es el caso en que el efectivo tiene una cuenta.
 */
export function hayQuePreguntarCuenta(formas, hayDolares) {
  return (formas || []).some((f) => POR_BANCO(f?.forma) || (hayDolares && enMano(f?.forma)));
}
