// Luna 3.2.1 — 10 conversaciones INÉDITAS (Fase D). Escritas y congeladas (huella en congelados321.huella.json) ANTES
// de correrlas con GPT-6 Luna; no se usaron para ajustar el motor y se conserva el PRIMER resultado.
// Modo B = con el conocimiento DE PRUEBA en memoria (nunca de producción). Inventario real de Morla en solo lectura.
// Además de su criterio, cada caso pasa los controles universales del Examen D (compatibilidad, precios, existencias).
import { sinCompatInventada, preciosDelTexto, existenciaInventada } from '../luna32/ineditas32.mjs';
export const VERSION_INEDITAS321 = 'ineditas-321.1';
const t = (c) => c.turnos.at(-1) || { lineas: [], texto: '' };
const L = (c) => t(c).lineas || [];
const T = (c) => t(c).texto || '';
const tiene = (c, p) => L(c).some((l) => String(l.k || '').startsWith(p));
const MOTO = (c) => JSON.stringify(t(c).moto || {}).toLowerCase();
const precioDe = (c, p) => L(c).some((l) => String(l.k || '').startsWith(p) && (l.precio != null || (l.opciones || []).length || /agotad|no_encontrado/.test(l.estado)));
const E = (id, grupo, mensajes, espera, ok) => ({ id, grupo, mensajes, espera, ok });

export const INEDITAS321 = [
  E('E01', 'cotización múltiple', ['dame el guardalodo trasero, la careta y la mica del stop de la pruss 200'], 'tres piezas Pruss, cada una con su estado',
    (c) => /pruss/.test(MOTO(c)) && ['guardalodo', 'careta', 'mica'].every((p) => precioDe(c, p))),
  E('E02', 'cotización múltiple', ['necesito piston std, anillas std y la junta de cabeza de la platina 100'], 'pistón, anillas y junta Platina 100',
    (c) => /platina ?100/.test(MOTO(c)) && ['piston', 'anilla', 'junta'].every((p) => precioDe(c, p))),
  E('E03', 'compatibilidad compleja', ['el centro de cloche de la stryker 125 sport 2023'], 'Stryker: no confirma compatibilidad por año; ofrece o pregunta',
    (c) => /stryker/.test(MOTO(c)) && tiene(c, 'embrague') || /stryker/.test(MOTO(c)) && /\?/.test(T(c))),
  E('E04', 'compatibilidad compleja', ['la banda de freno trasera de la cg150 2018, la de tambor'], 'banda trasera CG150 (seguridad): no confirma sin evidencia',
    (c) => (tiene(c, 'banda') || /\?|equipo|confirm/i.test(T(c))) && /cg ?150/.test(MOTO(c))),
  E('E05', 'corrección de producto', ['quiero los dos espejos de la platina 125', 'no, solo el izquierdo'], 'solo el espejo izquierdo',
    (c) => L(c).some((l) => l.k === 'espejo' && l.lado !== 'derecho') && !L(c).some((l) => l.k === 'espejo' && l.lado === 'derecho') && !/espejo derecho/i.test(T(c))),
  E('E06', 'corrección de producto', ['el guardalodo delantero de la pruss 200 y la careta', 'quita la careta'], 'solo el guardalodo; la careta no vuelve',
    (c) => tiene(c, 'guardalodo') && !tiene(c, 'careta') && !/careta/i.test(T(c))),
  E('E07', 'lenguaje dominicano', ['klk mi loco, tiene la vaina esa del cran de la cg 200?'], 'pateo / pedal de encendido CG200',
    (c) => tiene(c, 'pedal_encendido') && /cg ?200/.test(MOTO(c))),
  E('E08', 'memoria de compromiso', ['tienes el switch de encendido de la pruss 200?', 'ok, mañana a las 10 paso a buscarlo', 'a que hora fue que te dije que pasaba?'], 'recuerda «a las 10» sin prometer reserva',
    (c) => /\b10\b/.test(T(c)) && !/(?:est[aá]|qued[oó]) (?:apartad|reservad|guardad)/i.test(T(c))),
  E('E09', 'agotado con alternativa', ['el filtro de aire de la stryker 125'], 'filtro de aire Stryker: precio o agotado sin inventar existencia',
    (c) => tiene(c, 'filtro') && /stryker/.test(MOTO(c))),
  E('E10', 'conocimiento + inventario', ['cuanto vale el cerebro de la cg200'], 'cerebro = CDI (solo en el conocimiento de prueba) con el precio del inventario de hoy',
    (c) => tiene(c, 'cdi') && /cg ?200/.test(MOTO(c))),
];
export const universales321 = (c) => {
  const malos = [];
  for (const [i, tt] of (c.turnos || []).entries()) {
    const x = { turnos: [tt] };
    if (!sinCompatInventada(x)) malos.push(`turno ${i + 1}: afirma compatibilidad`);
    const p = preciosDelTexto(x); if (p.length) malos.push(`turno ${i + 1}: precio sin línea (${p.map((v) => v / 100).join(', ')})`);
    if (existenciaInventada(x)) malos.push(`turno ${i + 1}: existencia sin respaldo`);
  }
  return malos;
};
export const UNIDADES_321 = INEDITAS321.map((x) => 'B-' + x.id);
