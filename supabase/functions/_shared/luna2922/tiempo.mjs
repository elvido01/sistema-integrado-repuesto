// Luna 2.9.2.2 — fechas y horas de los compromisos.
//
// Reglas:
//  - Lo relativo («mañana», «el lunes», «ahorita») se resuelve contra la fecha ORIGINAL
//    del mensaje, en la zona horaria de la empresa (Morla: America/Santo_Domingo). Se
//    resuelve UNA vez, al detectar el compromiso; nunca otra vez al leer la memoria.
//  - Lo ambiguo se queda ambiguo: «ahorita», «más tarde», «cuando llegue» no tienen hora.
//  - Una hora sin a. m. / p. m. se infiere (8:30 → mañana; 3 → tarde) y queda marcada
//    como inferida.

export const ZONA_MORLA = 'America/Santo_Domingo';
const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const plano = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Partes de la fecha local en la zona: { y, m, d, hh, mm, dow }. */
export function partesLocales(ms, zona = ZONA_MORLA) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const dows = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute, dow: dows[p.weekday] };
}
const dos = (n) => String(n).padStart(2, '0');
export const fechaLocal = (ms, zona = ZONA_MORLA) => { const p = partesLocales(ms, zona); return `${p.y}-${dos(p.m)}-${dos(p.d)}`; };
/** Suma días a una fecha YYYY-MM-DD (calendario puro, sin zona). */
export function sumarDias(fecha, n) {
  const [y, m, d] = fecha.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${dos(t.getUTCMonth() + 1)}-${dos(t.getUTCDate())}`;
}
export const diaSemana = (fecha) => { const [y, m, d] = fecha.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

/** Instante (ms) de una fecha y hora locales de la zona. */
export function instanteLocal(fecha, hora = '23:59', zona = ZONA_MORLA) {
  const [y, m, d] = fecha.split('-').map(Number);
  const [hh, mm] = hora.split(':').map(Number);
  let t = Date.UTC(y, m - 1, d, hh, mm);
  // Corrige por el desfase de la zona (dos pasadas: cubre cambios de horario).
  for (let i = 0; i < 2; i++) {
    const p = partesLocales(t, zona);
    const visto = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
    t += Date.UTC(y, m - 1, d, hh, mm) - visto;
  }
  return t;
}

/**
 * Lee la expresión de tiempo de un texto, relativa a refMs (fecha ORIGINAL del mensaje).
 * Devuelve { fecha_prevista, hora_prevista, aproximada, hora_inferida, franja, certeza, expresion, condicion }.
 * certeza: 'exacta' | 'aproximada' | 'ambigua' | 'sin_fecha'.
 */
export function interpretarTiempo(texto, refMs, zona = ZONA_MORLA) {
  const t = ' ' + plano(texto).replace(/[^a-z0-9:/ ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const hoy = fechaLocal(refMs, zona);
  const out = { fecha_prevista: null, hora_prevista: null, aproximada: false, hora_inferida: false, franja: null, certeza: 'sin_fecha', expresion: [], condicion: null, zona };
  const marca = (e) => out.expresion.push(e.trim());

  // Condición sin fecha: «cuando llegue», «cuando pase el vendedor», «en lo que…».
  const cond = t.match(/\b(cuando (?:llegue|lleguen|pase|venga|me llegue|entre|este)(?: (?!te |le |lo |la |se |me |les )[a-z]+){0,3}|en lo que [a-z]+(?: (?!te |le |lo |la |se )[a-z]+){0,2})\b/);
  if (cond) { out.condicion = cond[1]; marca(cond[1]); }

  // Fecha.
  let m;
  if ((m = t.match(/\bpasado manana\b/))) { out.fecha_prevista = sumarDias(hoy, 2); marca(m[0]); }
  else if ((m = t.match(/\bmanana\b(?! (?:temprano|en la|por la|de la))|\bmanana(?= (?:temprano|en la|por la|de la))/))) {
    // «mañana» como día (no «de la mañana», que es la franja).
    const antes = t.slice(0, m.index);
    if (!/\b(?:de|por|en) la $/.test(antes)) { out.fecha_prevista = sumarDias(hoy, 1); marca('manana'); }
  }
  if (!out.fecha_prevista && (m = t.match(/\b(hoy|ahorita|ahora mismo|en un ratico|en un rato|en un momento|mas tarde|ahora|luego)\b/))) {
    out.fecha_prevista = hoy; marca(m[1]);
    if (/ahorita|ratico|rato|momento|mas tarde|luego|ahora/.test(m[1])) { out.franja = 'pronto'; }
  }
  if (!out.fecha_prevista && (m = t.match(/\b(?:el |este |el proximo |proximo |para el )?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/))) {
    const objetivo = DIAS.indexOf(m[1]);
    const dow = diaSemana(hoy);
    let delta = (objetivo - dow + 7) % 7;
    if (delta === 0) delta = /proximo/.test(m[0]) ? 7 : 7; // el mismo día de la semana: la semana que viene
    out.fecha_prevista = sumarDias(hoy, delta); marca(m[0]);
  }
  if (!out.fecha_prevista && (m = t.match(/\b(?:el )?(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/))) {
    const mes = MESES.indexOf(m[2]) + 1;
    const [y] = hoy.split('-').map(Number);
    let f = `${y}-${dos(mes)}-${dos(+m[1])}`;
    if (f < hoy) f = `${y + 1}-${dos(mes)}-${dos(+m[1])}`;
    out.fecha_prevista = f; marca(m[0]);
  } else if (!out.fecha_prevista && (m = t.match(/\b(?:en|para|a principios de|a finales de|a mediados de) (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/))) {
    const mes = MESES.indexOf(m[1]) + 1;
    const [y, mh] = hoy.split('-').map(Number);
    const anio = mes < mh ? y + 1 : y;
    out.fecha_prevista = `${anio}-${dos(mes)}-01`; out.aproximada = true; out.franja = 'mes'; marca(m[0]);
  } else if (!out.fecha_prevista && (m = t.match(/\b(?:la )?(proxima semana|semana que viene)\b/))) {
    out.fecha_prevista = sumarDias(hoy, 7 - diaSemana(hoy) + 1); out.aproximada = true; out.franja = 'semana'; marca(m[0]);
  }

  // Franja del día.
  if (/\btemprano\b|\ba primera hora\b/.test(t)) { out.franja = 'manana_temprano'; marca('temprano'); }
  else if (/\bdespues del mediodia\b|\bdespues de las 12\b/.test(t)) { out.franja = 'despues_mediodia'; marca('despues del mediodia'); }
  else if (/\b(?:en|por|de) la tarde\b/.test(t)) { out.franja = 'tarde'; marca('en la tarde'); }
  else if (/\b(?:en|por|de) la noche\b/.test(t)) { out.franja = 'noche'; marca('en la noche'); }
  else if (/\b(?:de|por|en) la manana\b/.test(t)) { out.franja = 'manana'; }

  // Hora.
  const h = t.match(/\b(?:(alrededor de|como a|a eso de|tipo|cerca de|mas o menos a) )?(?:las |a las |la )?(\d{1,2})(?::(\d{2})| y media| y cuarto)?\s*(am|a m|pm|p m|de la manana|de la tarde|de la noche)?\b/);
  const pareceHora = h && (h[3] || / y media| y cuarto/.test(h[0]) || h[4] || /\b(?:las|a las)\s+\d/.test(h[0]));
  if (pareceHora && +h[2] <= 23) {
    let hh = +h[2];
    const mm = h[3] ? +h[3] : / y media/.test(h[0]) ? 30 : / y cuarto/.test(h[0]) ? 15 : 0;
    const suf = h[4] || '';
    if (/pm|p m|tarde|noche/.test(suf) && hh < 12) hh += 12;
    else if (/am|a m|manana/.test(suf) && hh === 12) hh = 0;
    else if (!suf) {
      out.hora_inferida = true;
      if (hh >= 1 && hh <= 6) hh += 12; // «a las 3» en una tienda es de la tarde
      if (out.franja === 'tarde' && hh < 12) hh += 12;
    }
    out.hora_prevista = `${dos(hh)}:${dos(mm)}`;
    if (h[1]) out.aproximada = true;
    marca(h[0]);
    if (!out.fecha_prevista) {
      // Hora sin día que ya pasó hoy («a las 8:30 sale», dicho a las 5:38 p. m.): es la de mañana.
      const ahoraLocal = partesLocales(refMs, zona);
      const pasada = hh * 60 + mm < ahoraLocal.hh * 60 + ahoraLocal.mm - 30;
      out.fecha_prevista = pasada ? sumarDias(hoy, 1) : hoy;
      if (pasada) out.aproximada = true;
    }
  }
  if (out.franja === 'despues_mediodia' && !out.hora_prevista) out.aproximada = true;
  // Una franja sin día («después del mediodía», «en la tarde») es de hoy, aproximada.
  if (!out.fecha_prevista && ['despues_mediodia', 'tarde', 'noche', 'manana_temprano'].includes(out.franja)) { out.fecha_prevista = hoy; out.aproximada = true; }

  out.certeza = out.condicion && !out.fecha_prevista ? 'sin_fecha'
    : !out.fecha_prevista ? 'sin_fecha'
    : out.franja === 'pronto' || out.franja === 'mes' || out.franja === 'semana' ? 'ambigua'
    : out.hora_prevista && !out.aproximada && !out.hora_inferida ? 'exacta' : 'aproximada';
  out.expresion = [...new Set(out.expresion)].join(' · ') || null;
  return out;
}

/** Fin del plazo de un compromiso (ms), con margen. Sin fecha: null. */
export function vencimiento(c, zona = ZONA_MORLA) {
  if (!c?.fecha_prevista) return null;
  if (c.hora_prevista) return instanteLocal(c.fecha_prevista, c.hora_prevista, zona) + (c.aproximada || c.hora_inferida ? 90 : 30) * 60000;
  const fin = c.franja === 'manana_temprano' || c.franja === 'manana' ? '12:00' : c.franja === 'mes' ? null : '23:59';
  if (c.franja === 'mes') { const [y, m] = c.fecha_prevista.split('-').map(Number); return instanteLocal(m === 12 ? `${y + 1}-01-01` : `${y}-${dos(m + 1)}-01`, '00:00', zona); }
  return instanteLocal(c.fecha_prevista, fin, zona);
}

/** «ayer», «hoy», «hace 3 días»… desde la fecha local de hoy. */
export function relativo(ms, ahora, zona = ZONA_MORLA) {
  const dias = Math.round((Date.parse(fechaLocal(ahora, zona)) - Date.parse(fechaLocal(ms, zona))) / 86400000);
  return dias <= 0 ? 'hoy' : dias === 1 ? 'ayer' : `hace ${dias} días`;
}

const DIAS_TILDE = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** «hoy, lunes 21 de diciembre» · «mañana, martes 22 de diciembre» · «el martes 22 de diciembre» (para que el agente lo copie tal cual). */
export function fechaTexto(fecha, ahora, zona = ZONA_MORLA) {
  if (!fecha) return null;
  const [, m, d] = fecha.split('-').map(Number);
  const base = `${DIAS_TILDE[diaSemana(fecha)]} ${d} de ${MESES[m - 1]}`;
  if (ahora == null) return base;
  const hoy = fechaLocal(ahora, zona);
  return fecha === hoy ? 'hoy, ' + base : fecha === sumarDias(hoy, 1) ? 'mañana, ' + base : fecha === sumarDias(hoy, -1) ? 'ayer, ' + base : 'el ' + base;
}
