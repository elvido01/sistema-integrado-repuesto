// ============================================================
// Rangos e-NCF: leer lo que se escribe y validar el rango (31/10/2026)
// ------------------------------------------------------------
// Lo usa DgiiSecuenciasEcf.jsx. Cada autorización de la DGII trae SU
// vencimiento y cada tipo guarda un solo rango (con su fecha), así que un
// rango nuevo no se junta con el viejo: empieza después del último autorizado. La excepción
// es CORREGIR el rango cargado (mismo «Desde», otro «Hasta»), por si se
// tecleó mal. La base aplica la misma regla (sql/ecf_secuencia_sin_solape.sql).
// ============================================================

export const MAX_SECUENCIA = 9999999999;
export const TIPOS_ECF = ['31', '32', '33', '34', '41', '43', '44', '45', '46', '47'];

export const encf = (tipo, n) => `E${tipo}${String(n).padStart(10, '0')}`;

// El número pelado (600, "1,000") o el e-NCF completo (E320000000600).
// Devuelve { n, tipo } — tipo solo si vino el e-NCF — o { error }.
// Solo la coma vale como separador de miles (1,000). El punto no: en RD es
// decimal, y "600.500" podría ser 600 — no se adivina.
export function leerSecuencia(v) {
  const t = String(v || '').replace(/\s/g, '').toUpperCase();
  if (!t) return { error: 'vacio' };
  const m = t.match(/^E(\d{2})(\d{10})$/);
  if (m) return TIPOS_ECF.includes(m[1]) ? { n: Number(m[2]), tipo: m[1] } : { error: 'tipo' };
  if (/^\d{1,10}$/.test(t)) return { n: Number(t) };
  if (/^\d{1,3}(,\d{3})+$/.test(t)) {
    const n = Number(t.replace(/,/g, ''));
    if (n <= MAX_SECUENCIA) return { n };
  }
  return { error: 'formato' };
}

// actual = lo ya cargado de ese tipo ({ desde, hasta, ultimo, quedan }) o null.
// Devuelve { d, h, caso } con caso 'nuevo' | 'siguiente' | 'salto' | 'correccion',
// o { error }.
export function validarRango(tipo, desde, hasta, actual) {
  const d = leerSecuencia(desde), h = leerSecuencia(hasta);
  if (d.error === 'tipo' || h.error === 'tipo') return { error: 'Eso no es un e-NCF válido: revisa los dos números después de la E.' };
  if (d.error || h.error) {
    return { error: 'Escribe solo el número de secuencia (ej. 600) o el e-NCF completo (ej. E320000000600).' };
  }
  const otro = [d.tipo, h.tipo].find((t) => t && t !== tipo);
  if (otro) return { error: `Pegaste un e-NCF de E${otro}, pero arriba está elegido E${tipo}. Cambia el tipo.` };
  if (d.n < 1 || h.n < d.n) return { error: '«Desde» tiene que ser 1 o más y «Hasta» igual o mayor.' };
  if (!actual) return { d: d.n, h: h.n, caso: 'nuevo' };

  const aDesde = Number(actual.desde), aHasta = Number(actual.hasta), aUltimo = Number(actual.ultimo);
  if (d.n === aDesde) {
    if (h.n <= aUltimo) return { error: `Ya se usaron los e-NCF hasta ${encf(tipo, aUltimo)}: el «Hasta» corregido tiene que ser mayor.` };
    return { d: d.n, h: h.n, caso: 'correccion' };
  }
  if (d.n <= aHasta) {
    return { error: `E${tipo} ya tiene autorizado hasta ${encf(tipo, aHasta)}. El rango nuevo tiene que empezar después (normalmente en ${encf(tipo, aHasta + 1)}). Para corregir el rango cargado, deja «Desde» en ${encf(tipo, aDesde)}.` };
  }
  return { d: d.n, h: h.n, caso: d.n === aHasta + 1 ? 'siguiente' : 'salto' };
}

// (11/12/2026) La «Fecha Vencimiento» de la autorización va con cada rango y
// se pide al cargarlo. E32 y E34 no la llevan en el e-CF. La base aplica la
// misma regla (sql/ecf_secuencia_vencimiento_por_rango.sql).
export const TIPOS_SIN_VENCIMIENTO = ['32', '34'];
export const llevaVencimiento = (tipo) => !TIPOS_SIN_VENCIMIENTO.includes(String(tipo));

const hoyLocal = (hoy) => {
  const h = hoy || new Date();
  return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`;
};

// 'AAAA-MM-DD' (lo que da <input type="date"> y la base) → 'DD-MM-AAAA'.
export const fechaDgii = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

// null si la fecha sirve; si no, el motivo. iso = 'AAAA-MM-DD' o ''.
export function problemaFechaSecuencia(tipo, iso, hoy) {
  if (!llevaVencimiento(tipo)) return null;
  const t = String(iso || '').trim();
  if (!t) return `Falta la fecha de vencimiento de E${tipo}: es la «Fecha Vencimiento» de la autorización de la DGII.`;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!m) return 'La fecha de vencimiento no es válida.';
  const [, a, mm, d] = m.map(Number);
  const f = new Date(Date.UTC(a, mm - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== mm - 1 || f.getUTCDate() !== d) return 'La fecha de vencimiento no es válida.';
  const h = hoyLocal(hoy);
  if (t < h) return `Esa fecha (${fechaDgii(t)}) ya pasó. Revisa el año.`;
  // Igual que la base: hoy + 3 años, día por día.
  if (t > `${Number(h.slice(0, 4)) + 3}${h.slice(4)}`) return `Esa fecha (${fechaDgii(t)}) está muy lejos. Revisa el año.`;
  return null;
}

// Días que le quedan (negativo = vencida); null si no hay fecha.
export function diasParaVencerRango(iso, hoy) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return null;
  const [ha, hm, hd] = hoyLocal(hoy).split('-').map(Number);
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(ha, hm - 1, hd)) / 86400000);
}

// Lo normal: la DGII autoriza hasta el 31 de diciembre del año SIGUIENTE.
// El de este año solo es normal en enero (autorización de diciembre pasado
// cargada ahora); el resto del año es el error de Oscar Aristy (2026 por 2027).
// Otra fecha no se bloquea (la DGII podría dar otra): se pide confirmar.
export function fechaSecuenciaRara(iso, hoy) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return false;
  const h = hoyLocal(hoy);
  const anio = Number(h.slice(0, 4));
  const enEnero = h.slice(5, 7) === '01';
  return !(m[2] === '12' && m[3] === '31' && (Number(m[1]) === anio + 1 || (enEnero && Number(m[1]) === anio)));
}

export const sugerirDesde = (fila) => {
  if (!fila) return '1';
  return Number(fila.hasta) < MAX_SECUENCIA ? String(Number(fila.hasta) + 1) : '';
};
