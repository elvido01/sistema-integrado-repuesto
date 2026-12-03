import { format as formatFns, utcToZonedTime, toDate } from 'date-fns-tz';
import { es } from 'date-fns/locale';

const TIME_ZONE = 'America/Santo_Domingo';

export const getCurrentDateInTimeZone = () => {
  return utcToZonedTime(new Date(), TIME_ZONE);
};

export const parseISOString = (isoString) => {
  if (!isoString) return new Date();
  return toDate(isoString, { timeZone: TIME_ZONE });
};

export const formatInTimeZone = (date, formatStr, options = {}) => {
  if (!date) return '';
  const zonedDate = toDate(date, { timeZone: TIME_ZONE });
  return formatFns(zonedDate, formatStr, {
    ...options,
    locale: es,
    timeZone: TIME_ZONE,
  });
};

export const formatDateForSupabase = (date) => {
  if (!date) return null;
  return formatInTimeZone(date, "yyyy-MM-dd");
};

// Los dos extremos de un día LOCAL, como instantes.
//
// Para filtrar una columna `timestamptz` por "el día de hoy" no sirve
// mandar '2026-08-20T00:00:00' pelado: la base está en UTC y lo lee como
// las 00:00 UTC, que aquí son las 8:00 PM de AYER. La ventana quedaba
// corrida cuatro horas — todo lo facturado o pagado después de las 8 PM
// caía fuera del cierre del día, y lo de ayer de 8 a 12 caía dentro.
//
// toDate() con la zona resuelve el desfase real (y seguiría bien si algún
// día el país volviera a mover la hora), en vez de pegarle un -04:00 a
// mano.
export const rangoDelDia = (fechaStr) => ({
  desde: toDate(`${fechaStr}T00:00:00`,     { timeZone: TIME_ZONE }).toISOString(),
  hasta: toDate(`${fechaStr}T23:59:59.999`, { timeZone: TIME_ZONE }).toISOString(),
});

// Un periodo de varios días, de la medianoche del primero a la medianoche
// del último — los dos en hora de aquí. Es lo que hay que usar para filtrar
// columnas con hora (`facturas.fecha`, `inventario_movimientos.fecha`) en
// cualquier reporte por rango: el 607 de un mes se armaba dejando fuera las
// ventas del último día después de las 8 PM.
export const rangoDeFechas = (desdeStr, hastaStr) => ({
  desde: rangoDelDia(desdeStr).desde,
  hasta: rangoDelDia(hastaStr).hasta,
});

// ── Movimientos de inventario ──
// (01/12/2026) inventario_movimientos.fecha es timestamptz, pero compras, entradas,
// salidas y devoluciones guardan SOLO el día, que queda a las 00:00 UTC = 8:00 PM del día
// ANTERIOR aquí. Las ventas sí llevan su hora. Por eso una compra del 27 salía el 26 (y la
// del día 1, en el mes pasado). Se corrige al LEER, que vale también para lo viejo.
const SOLO_DIA = /^(\d{4}-\d{2}-\d{2})(?:[T ]00:00(?::00(?:\.0+)?)?(?:Z|\+00(?::?00)?))?$/;

/** El día (yyyy-MM-dd) al que pertenece un movimiento. */
export const diaDelMovimiento = (fecha) => {
  if (!fecha) return '';
  const m = String(fecha).match(SOLO_DIA);
  return m ? m[1] : formatInTimeZone(new Date(fecha), 'yyyy-MM-dd');
};

/** Extremos para pedirlos: más anchos por debajo; después se filtra con enPeriodo. */
export const rangoDeMovimientos = (desdeStr, hastaStr) => ({
  desde: desdeStr ? `${desdeStr}T00:00:00.000Z` : null,
  hasta: hastaStr ? rangoDelDia(hastaStr).hasta : null,
});

export const enPeriodo = (lista, desdeStr, hastaStr) => (Array.isArray(lista) ? lista : []).filter((x) => {
  const d = diaDelMovimiento(x?.fecha);
  return (!desdeStr || d >= desdeStr) && (!hastaStr || d <= hastaStr);
});

// Formatea una fecha SOLO para mostrar, en dd/MM/yyyy. No usar para guardar.
// Acepta Date o string ISO ('2026-06-30' o con hora). Devuelve '' si viene vacía.
export const formatFechaDMY = (value) => {
  if (!value) return '';
  if (typeof value === 'string') {
    // 'YYYY-MM-DD...' se formatea por texto para evitar desfase de zona horaria.
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  }
  try {
    return formatInTimeZone(value, 'dd/MM/yyyy');
  } catch {
    return String(value);
  }
};
// (03/12/2026) Suma N meses a 'YYYY-MM-DD' SIN desbordar: si el día no existe en
// el mes de destino, el último día de ese mes (31/01 + 1 → 28/02), igual que
// Postgres con + interval 'N months'. Date.setMonth pasaba 31/01 a 03/03 y
// 29/10 + 4 a 01/03 (pagaré de Motores del Sur cayó en marzo). Siempre desde la
// fecha ORIGINAL + N, nunca encadenado, para no arrastrar el día recortado.
// Fecha vacía o mal escrita → ''.
export const sumarMesesISO = (iso, n) => {
  const [a, mes, dia] = String(iso || '').slice(0, 10).split('-').map(Number);
  if (![a, mes, dia].every(Number.isFinite) || !a || !mes || !dia) return '';
  const k = Number(n || 0);
  if (!Number.isFinite(k)) return '';
  // setFullYear: new Date(a, ...) toma 0020 como 1920 (pasa mientras se teclea el año).
  const d = new Date(2000, 0, 1);
  d.setFullYear(a, mes - 1 + Math.trunc(k), 1);
  const fin = new Date(2000, 0, 1);
  fin.setFullYear(d.getFullYear(), d.getMonth() + 1, 0);
  d.setDate(Math.min(dia, fin.getDate()));
  return `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
