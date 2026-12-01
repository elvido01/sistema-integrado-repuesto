// Gestión de Cobro en la app (01/12/2026). Mismas reglas, pestañas y mensajes
// que la web (src/pages/GestionCobroPage.jsx): si cambian allá, cambian aquí.
// Los casos los calcula la base (sql/gestion_cobro_movil.sql).

export type GestionCobro = {
  id: string; tipo: string; estado: string; nota: string | null;
  fecha_promesa: string | null; monto_promesa: number | null; fecha: string;
};

export type CasoCobro = {
  prestamo_id: string; cliente_id: string; numero: string; tipo: string | null; garantia: string | null;
  recordatorio: boolean; cuota_id: string | null; cuota_vence: string | null;
  cuotas: number; pagos_vencidos: number; monto: number; dias: number;
  nombre: string | null; telefono: string | null; cedula: string | null; codigo: string | null; direccion: string | null;
  ultimo_pago: { fecha: string; monto: number } | null; pagos15: number;
  promesa: { fecha: string | null; monto: number | null; nota: string | null } | null;
  fisica: string | null;
  respuesta: { estado: string | null; nota: string | null; fecha: string } | null;
  robado: boolean; ultimo_mensaje: string | null; gestiones: GestionCobro[];
};

// Cada cuánto vuelve un cliente a "Por escribir" después de escribirle.
export const DIAS_ENTRE_MENSAJES = 7;

const FIRMA_AUTOMATICA = '\n\nEste mensaje fue generado automaticamente por el sistema.';

const miles = (n: number) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const dinero = (v: unknown) => {
  const n = Number(v) || 0;
  return `RD$ ${Math.round(n) < 0 ? '-' : ''}${miles(n)}`;
};

export const fechaDMY = (d?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '-';
};

/** El día (RD) de un instante guardado con hora. RD no cambia de hora: UTC-4. */
export const diaRD = (iso?: string | null): string => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? '' : new Date(t - 4 * 3600000).toISOString().slice(0, 10);
};

export const diasEntre = (desde: string, hasta: string) =>
  Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86400000);

/** Número para wa.me, o null si no sirve (sin teléfono, incompleto). */
export const telefonoWhatsApp = (tel?: string | null): string | null => {
  let d = String(tel || '').replace(/\D/g, '');
  if (d.length === 10) d = `1${d}`;
  return /^1(809|829|849)\d{7}$/.test(d) || (d.length >= 11 && d.length <= 15 && !/^0/.test(d)) ? d : null;
};

export const mensajeDeCobro = (c: CasoCobro): string => {
  const cuerpo = c.recordatorio
    ? `Hola ${c.nombre || ''}, le recordamos que su cuota del prestamo ${c.numero} tiene 3 dias vencida por ${dinero(c.monto)}. Por favor indiquenos cuando realizara el pago.`
    : `Hola ${c.nombre || ''}, le recordamos que tiene un atraso de ${dinero(c.monto)} en el prestamo ${c.numero}. Por favor indiquenos la fecha en que realizara el pago.`;
  return cuerpo + FIRMA_AUTOMATICA;
};

export const prioridad = (c: CasoCobro): 'Alta' | 'Media' | 'Baja' => {
  if (c.recordatorio) return 'Baja';
  if (c.dias >= 31 || c.monto >= 15000) return 'Alta';
  if (c.dias >= 16 || c.monto >= 6000) return 'Media';
  return 'Baja';
};

export const estadoCobro = (c: CasoCobro, hoy: string): string => {
  if (c.robado) return 'Robado';
  if (c.recordatorio) return 'Recordatorio 3 dias';
  if (c.fisica === 'mandado_buscar') return 'Mandado a buscar';
  const p = c.promesa?.fecha;
  if (p) return p < hoy ? 'Promesa vencida' : p === hoy ? 'Promesa para hoy' : 'Promesa futura';
  if (c.respuesta) return 'Respondio';
  return c.pagos_vencidos >= 2 ? 'Moroso' : 'Seguimiento';
};

/**
 * Toca escribirle: 3 días o más de atraso, sin mensaje en los últimos 7 días,
 * y sin una promesa de hoy o futura (prometió: se espera ese día).
 */
export const tocaEscribir = (c: CasoCobro, hoy: string): boolean => {
  if (c.robado) return false;
  if (c.promesa?.fecha && c.promesa.fecha >= hoy) return false;
  const ult = diaRD(c.ultimo_mensaje);
  return !ult || diasEntre(ult, hoy) >= DIAS_ENTRE_MENSAJES;
};

export const PESTANAS = [
  { key: 'por_escribir', label: 'Por escribir' },
  { key: 'todos', label: 'Todos los atrasados' },
  { key: 'recordatorio_pago', label: 'Recordatorio 3 dias' },
  { key: 'promesas_hoy', label: 'Promesas para hoy' },
  { key: 'promesas_vencidas', label: 'Promesas vencidas' },
  { key: 'pagaron_siguen', label: 'Pagaron y siguen atrasados' },
  { key: 'mandados_buscar', label: 'Mandados a buscar' },
  { key: 'robados', label: 'Robados' },
  { key: 'sin_respuesta', label: 'Sin respuesta' },
  { key: 'criticos', label: 'Casos criticos' },
] as const;
export type Pestana = (typeof PESTANAS)[number]['key'];

export const enPestana = (c: CasoCobro, p: Pestana, hoy: string): boolean => {
  if (p === 'por_escribir') return tocaEscribir(c, hoy);
  if (p === 'recordatorio_pago') return c.recordatorio;
  // Igual que la web: el robado vive SOLO en su pestaña.
  if (p === 'robados') return c.robado && !c.recordatorio;
  if (c.recordatorio || c.robado) return false;
  if (p === 'promesas_hoy') return c.promesa?.fecha === hoy;
  if (p === 'promesas_vencidas') return !!c.promesa?.fecha && c.promesa.fecha < hoy;
  if (p === 'pagaron_siguen') return c.pagos15 > 0;
  if (p === 'mandados_buscar') return !!c.fisica;
  if (p === 'sin_respuesta') return !c.promesa && !c.respuesta;
  if (p === 'criticos') return prioridad(c) === 'Alta' && (c.dias >= 31 || !c.promesa);
  return true;
};

const plano = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const coincide = (c: CasoCobro, texto: string): boolean => {
  const q = plano(texto).trim();
  if (!q) return true;
  if (plano([c.nombre, c.telefono, c.cedula, c.codigo, c.numero, c.garantia].filter(Boolean).join(' ')).includes(q)) return true;
  // Teléfono o cédula escritos sin guiones (o con ellos).
  const d = q.replace(/\D/g, '');
  return d.length >= 4 && d.length === q.replace(/[\s()+\-.]/g, '').length
    && [c.telefono, c.cedula].some((x) => String(x || '').replace(/\D/g, '').includes(d));
};

/** Los números de arriba (clientes atrasados y monto, como la web). */
export const resumen = (casos: CasoCobro[]) => {
  const a = casos.filter((c) => !c.recordatorio);
  return {
    clientes: new Set(a.map((c) => c.cliente_id)).size,
    monto: a.reduce((s, c) => s + (Number(c.monto) || 0), 0),
  };
};

/** Próximos días para escoger la fecha de una promesa (sin domingos: no abren). */
export const proximosDias = (hoy: string, cuantos = 21): { fecha: string; texto: string }[] => {
  const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const out: { fecha: string; texto: string }[] = [];
  for (let i = 0; out.length < cuantos; i++) {
    const d = new Date(`${hoy}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    if (d.getUTCDay() === 0 && i > 0) continue;
    const f = d.toISOString().slice(0, 10);
    out.push({ fecha: f, texto: i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : `${DIA[d.getUTCDay()]} ${f.slice(8)}/${f.slice(5, 7)}` });
  }
  return out;
};

export const TIPO_GESTION: Record<string, string> = {
  mensaje_enviado: 'Mensaje enviado', promesa_pago: 'Promesa de pago', llamada: 'Llamada', nota: 'Nota',
  mandado_buscar: 'Mandado a buscar', visita: 'Visita', respuesta_cliente: 'Respondió', robado: 'Robado',
};
