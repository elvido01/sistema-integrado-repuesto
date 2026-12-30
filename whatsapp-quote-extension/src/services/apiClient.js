import { copiarFoto, nombreDeArchivo } from '../utils/fotoDelChat.js';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;
const SESSION_KEY = 'motoflow_quote_extension_session';

// ── Sesion: se guarda en el almacenamiento de la EXTENSION ──────────────
// Antes vivia solo en window.localStorage, que es el de web.whatsapp.com:
// WhatsApp lo limpia por su cuenta y la sesion se perdia sola ("Conecta tu
// usuario de Motoflow" hasta recargar y entrar de nuevo). chrome.storage.local
// es propio de la extension y WhatsApp no lo toca.
// Se mantiene una copia en localStorage y una cache en memoria para que las
// lecturas sincronas (getStoredSession) sigan funcionando igual.
const extStorage = (() => {
  try {
    if (typeof chrome !== 'undefined' && chrome?.storage?.local) return chrome.storage.local;
  } catch { /* fuera de la extension */ }
  return null;
})();

let cachedSession = null;

function readLocal() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function persistSession(payload) {
  cachedSession = payload || null;
  try { window.localStorage.setItem(SESSION_KEY, JSON.stringify(payload)); } catch { /* storage lleno */ }
  try { extStorage?.set({ [SESSION_KEY]: payload }); } catch { /* sin permiso */ }
  publicarConfigOmni();
}

// El puente de Instagram (public/ig-mirror.js) corre en instagram.com, donde
// no llega el bundle ni sus variables de compilacion. Se le deja aqui la URL
// y la anon key —las mismas que ya usa este panel— para que pueda llamar la
// RPC del espejo con la sesion que acaba de guardarse. No se publica ningun
// secreto: la anon key es publica por diseño y la sesion ya vivia aqui.
const CONFIG_KEY = 'motoflow_omni_config';
export function publicarConfigOmni() {
  if (!extStorage || !SUPABASE_URL || !SUPABASE_ANON_KEY) return;
  try {
    extStorage.set({ [CONFIG_KEY]: { url: SUPABASE_URL, anon: SUPABASE_ANON_KEY } });
  } catch { /* sin permiso */ }
}

function clearSession() {
  cachedSession = null;
  try { window.localStorage.removeItem(SESSION_KEY); } catch { /* noop */ }
  try { extStorage?.remove(SESSION_KEY); } catch { /* noop */ }
}

// Rehidrata la sesion desde el almacenamiento de la extension. La app la
// llama al montar: si WhatsApp borro su localStorage, la recupera de aqui.
export async function loadStoredSession() {
  publicarConfigOmni();
  const local = readLocal();
  if (local?.access_token) { cachedSession = local; return local; }
  if (!extStorage) return null;
  try {
    const saved = await new Promise((resolve) => {
      extStorage.get(SESSION_KEY, (res) => resolve(res?.[SESSION_KEY] || null));
    });
    if (saved?.access_token) {
      cachedSession = saved;
      // Devuelve la copia a localStorage para las lecturas sincronas
      try { window.localStorage.setItem(SESSION_KEY, JSON.stringify(saved)); } catch { /* noop */ }
      return saved;
    }
  } catch { /* noop */ }
  return null;
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const message = payload?.message || payload?.error_description || payload?.error || response.statusText;
    throw new Error(message);
  }

  return payload;
}

function isMissingOutOfStockRpcError(error) {
  const message = String(error?.message || '');
  return /omni_crear_solicitudes_agotadas/i.test(message)
    && /schema cache|function/i.test(message);
}

// Renueva el access_token usando el refresh_token (los tokens de Supabase
// expiran en ~1h). Si el refresh falla, limpia la sesion guardada.
async function refreshSession(session) {
  try {
    const payload = await fetchJson(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    persistSession(payload);
    return payload;
  } catch {
    clearSession();
    throw new Error('Tu sesion expiro. Toca "Salir" y conecta de nuevo tu usuario de Motoflow.');
  }
}

// Devuelve una sesion con access_token vigente, renovando si esta por expirar.
async function getValidSession() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.');
  }
  const session = getStoredSession();
  if (!session?.access_token) {
    throw new Error('Conecta tu usuario de Motoflow.');
  }
  // Renueva si ya expiro o le quedan menos de 60 segundos
  const expMs = (session.expires_at || 0) * 1000;
  if (expMs && expMs - Date.now() < 60000) {
    if (!session.refresh_token) {
      clearSession();
      throw new Error('Tu sesion expiro. Conecta de nuevo tu usuario de Motoflow.');
    }
    return refreshSession(session);
  }
  return session;
}

async function getAuthHeaders() {
  const session = await getValidSession();
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${session.access_token}`,
    'Content-Type': 'application/json'
  };
}

const APP_TIME_ZONE = 'America/Santo_Domingo';
const SUPABASE_PAGE_SIZE = 1000;
const IN_FILTER_CHUNK_SIZE = 180;
const DIAS_GRACIA_PAGO = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

function todayDate() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date()).reduce((acc, part) => {
    if (part.type !== 'literal') acc[part.type] = part.value;
    return acc;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function daysBetween(from, to = todayDate()) {
  if (!from) return 0;
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / DAY_MS));
}

function chunkArray(items, size = IN_FILTER_CHUNK_SIZE) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function pendingCuota(cuota) {
  return Math.max(
    0,
    Number(cuota.capital || 0) + Number(cuota.interes || 0)
      - Number(cuota.capital_pagado || 0) - Number(cuota.interes_pagado || 0)
  );
}

function cleanLoanNumber(value) {
  const raw = String(value || '').trim();
  const duplicatedLegacy = raw.match(/^(PT-\d+)-2\d+$/i);
  return duplicatedLegacy ? duplicatedLegacy[1] : raw;
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

async function fetchRestRows(table, params, headers, pageSize = SUPABASE_PAGE_SIZE) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const url = new URL(`${SUPABASE_URL}/rest/v1/${table}`);
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null) url.searchParams.set(key, value);
    });
    url.searchParams.set('offset', String(from));
    url.searchParams.set('limit', String(pageSize));
    const data = await fetchJson(url.toString(), { headers });
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

async function getCurrentEmpresa(headers) {
  try {
    const payload = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_empresas_usuario_extension`, {
      method: 'POST',
      headers,
      body: '{}'
    });
    const empresas = payload?.empresas || [];
    const active = empresas.find((empresa) => empresa.activa) || empresas[0];
    if (active) return active;
  } catch {
    // Si el RPC nuevo no esta aplicado todavia, usa el flujo anterior.
  }

  const user = await fetchJson(`${SUPABASE_URL}/auth/v1/user`, { headers });
  const profiles = await fetchRestRows('profiles', {
    select: 'tenant_id',
    id: `eq.${user?.id}`,
    limit: '1'
  }, headers);
  const tenantId = profiles?.[0]?.tenant_id;
  if (!tenantId) return null;

  try {
    const empresas = await fetchRestRows('config_empresa', {
      select: 'tenant_id,nombre,razon_social,plantilla_cobro,cobranza_hora_corte,feat_financiera',
      tenant_id: `eq.${tenantId}`,
      limit: '1'
    }, headers);
    return empresas?.[0] || null;
  } catch (error) {
    if (!/feat_financiera|plantilla_cobro|cobranza_hora_corte/i.test(error.message || '')) throw error;
    const empresas = await fetchRestRows('config_empresa', {
      select: 'tenant_id,nombre,razon_social',
      tenant_id: `eq.${tenantId}`,
      limit: '1'
    }, headers);
    return empresas?.[0] ? { ...empresas[0], feat_financiera: false } : null;
  }
}

function isFinancieraEmpresa(empresa) {
  const txt = normalizeText(`${empresa?.nombre || ''} ${empresa?.razon_social || ''}`);
  return Boolean(empresa?.feat_financiera)
    || txt.includes('motoprestamo')
    || txt.includes('moto prestamo')
    || txt.includes('naranjo');
}

async function getClientesMorososFinanciera(headers, empresa) {
  const prestamos = await fetchRestRows('prestamos', {
    select: 'id,numero,cliente_id,tipo,garantia,tasa_interes,estado,fecha_inicio,created_at',
    estado: 'eq.activo',
    order: 'fecha_inicio.asc,created_at.desc'
  }, headers);

  if (!prestamos.length) {
    return {
      tipo_cobranza: 'financiera',
      empresa_nombre: empresa?.nombre || empresa?.razon_social || 'la empresa',
      plantilla: empresa?.plantilla_cobro || null,
      clientes: []
    };
  }

  const prestamoIds = prestamos.map((p) => p.id).filter(Boolean);
  const cuotas = [];
  for (const ids of chunkArray(prestamoIds)) {
    const chunk = await fetchRestRows('prestamo_cuotas', {
      select: 'id,prestamo_id,numero_cuota,fecha_vencimiento,capital,interes,monto_cuota,capital_pagado,interes_pagado,estado',
      prestamo_id: `in.(${ids.join(',')})`,
      or: '(estado.is.null,estado.neq.pagada)',
      order: 'fecha_vencimiento.asc'
    }, headers);
    cuotas.push(...chunk);
  }

  const cuotasPorPrestamo = cuotas.reduce((acc, cuota) => {
    if (!acc[cuota.prestamo_id]) acc[cuota.prestamo_id] = [];
    acc[cuota.prestamo_id].push(cuota);
    return acc;
  }, {});

  const rowsByCliente = new Map();
  const recordatorioCandidatos = [];
  // Regla domingo-cerrado: la financiera no abre los domingos, asi que el
  // aviso de 3 dias que caia en DOMINGO se corre al LUNES. Ese lunes la
  // cuota (ya con 4 dias) cuenta como recordatorio, NO como morosa.
  const esLunes = new Date().getDay() === 1;
  const esDiaRecordatorio = (dias) => (
    dias === DIAS_GRACIA_PAGO || (esLunes && dias === DIAS_GRACIA_PAGO + 1)
  );
  prestamos.forEach((prestamo) => {
    const loanCuotas = cuotasPorPrestamo[prestamo.id] || [];
    const vencidas = loanCuotas.filter((cuota) => {
      const dias = daysBetween(cuota.fecha_vencimiento);
      return dias > DIAS_GRACIA_PAGO && !esDiaRecordatorio(dias) && pendingCuota(cuota) > 0;
    });
    const capitalBase = loanCuotas.reduce((sum, cuota) => (
      sum + Math.max(0, Number(cuota.capital || 0) - Number(cuota.capital_pagado || 0))
    ), 0);
    const ultimoInteres = loanCuotas
      .filter((cuota) => Number(cuota.interes || 0) > 0 && cuota.fecha_vencimiento)
      .map((cuota) => cuota.fecha_vencimiento)
      .sort()
      .at(-1);
    const interesCorrienteEquivalente = capitalBase > 0
      && Number(prestamo.tasa_interes || 0) > 0
      && ultimoInteres
      && daysBetween(ultimoInteres) > 0
      ? 1
      : 0;
    const pagosEquivalentes = vencidas.length + interesCorrienteEquivalente;
    if (!prestamo.cliente_id) return;
    if (pagosEquivalentes <= 0) {
      // No es moroso. "Recordatorio 3 dias" (aviso temprano): cuotas a 3 dias
      // (o a 4 los LUNES, por la regla domingo-cerrado) y nada mas atrasado.
      const dia3 = loanCuotas
        .filter((cuota) => (
          esDiaRecordatorio(daysBetween(cuota.fecha_vencimiento)) && pendingCuota(cuota) > 0
        ))
        .sort((a, b) => String(a.fecha_vencimiento || '').localeCompare(String(b.fecha_vencimiento || '')));
      if (dia3.length >= 1) recordatorioCandidatos.push({ prestamo, cuota: dia3[0] });
      return;
    }

    const cleanNumero = cleanLoanNumber(prestamo.numero);
    const oldest = vencidas[0]?.fecha_vencimiento || ultimoInteres || prestamo.fecha_inicio;
    const dias = daysBetween(oldest);
    const monto = vencidas.reduce((sum, cuota) => sum + pendingCuota(cuota), 0);
    const current = rowsByCliente.get(prestamo.cliente_id) || {
      cliente_id: prestamo.cliente_id,
      cuotas_atrasadas: 0,
      total_atrasado: 0,
      dias_mas_vencido: 0,
      facturasMap: new Map()
    };

    current.cuotas_atrasadas += pagosEquivalentes;
    current.total_atrasado += monto;
    current.dias_mas_vencido = Math.max(current.dias_mas_vencido, dias);
    const existingLoan = current.facturasMap.get(cleanNumero);
    current.facturasMap.set(cleanNumero, {
      numero: cleanNumero,
      monto_atrasado: Math.round(((existingLoan?.monto_atrasado || 0) + monto) * 100) / 100,
      dias_vencida: Math.max(existingLoan?.dias_vencida || 0, dias)
    });
    rowsByCliente.set(prestamo.cliente_id, current);
  });

  const clienteIds = [...rowsByCliente.keys()];
  const recordatorioClienteIds = [...new Set(recordatorioCandidatos.map((r) => r.prestamo.cliente_id))];
  const todosClienteIds = [...new Set([...clienteIds, ...recordatorioClienteIds])];
  if (!todosClienteIds.length) {
    return {
      tipo_cobranza: 'financiera',
      empresa_nombre: empresa?.nombre || empresa?.razon_social || 'la empresa',
      plantilla: empresa?.plantilla_cobro || null,
      clientes: []
    };
  }

  const clientes = [];
  for (const ids of chunkArray(todosClienteIds)) {
    const chunk = await fetchRestRows('clientes', {
      select: 'id,nombre,telefono,rnc,codigo',
      id: `in.(${ids.join(',')})`,
      activo: 'eq.true'
    }, headers);
    clientes.push(...chunk);
  }
  const clientesMap = new Map(clientes.map((cliente) => [cliente.id, cliente]));

  let seguimientos = [];
  try {
    for (const ids of chunkArray(clienteIds)) {
      const chunk = await fetchRestRows('cobranza_seguimiento', {
        select: 'cliente_id,estado,fecha_promesa,nota,ultimo_envio',
        cliente_id: `in.(${ids.join(',')})`
      }, headers);
      seguimientos.push(...chunk);
    }
  } catch {
    seguimientos = [];
  }
  const seguimientoMap = new Map(seguimientos.map((seg) => [seg.cliente_id, seg]));

  let pagos = [];
  try {
    for (const ids of chunkArray(clienteIds)) {
      const chunk = await fetchRestRows('prestamo_pagos', {
        select: 'cliente_id,created_at,fecha,total_pagado,cobrador',
        cliente_id: `in.(${ids.join(',')})`,
        anulado: 'eq.false'
      }, headers);
      pagos.push(...chunk);
    }
  } catch {
    pagos = [];
  }
  const pagosPorCliente = pagos.reduce((acc, pago) => {
    if (!acc[pago.cliente_id]) acc[pago.cliente_id] = [];
    acc[pago.cliente_id].push(pago);
    return acc;
  }, {});

  const corte = empresa?.cobranza_hora_corte || '17:50';
  const nowTime = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date());

  const out = clienteIds.map((clienteId) => {
    const row = rowsByCliente.get(clienteId);
    const cliente = clientesMap.get(clienteId) || {};
    const seg = seguimientoMap.get(clienteId) || {};
    const facturas = [...row.facturasMap.values()].sort((a, b) => b.dias_vencida - a.dias_vencida);
    const pagosCliente = (pagosPorCliente[clienteId] || []).sort((a, b) => (
      String(b.fecha || '').localeCompare(String(a.fecha || ''))
      || String(b.created_at || '').localeCompare(String(a.created_at || ''))
    ));
    const ultimoPago = pagosCliente[0] || null;
    const ultimoEnvio = seg.ultimo_envio || null;
    const fechaBase = seg.fecha_promesa || (ultimoEnvio ? String(ultimoEnvio).slice(0, 10) : null);
    const pagoPosterior = ultimoEnvio
      ? (pagosPorCliente[clienteId] || []).some((pago) => String(pago.created_at || pago.fecha || '') >= String(ultimoEnvio))
      : false;
    const porReenviar = Boolean(
      ultimoEnvio
      && !pagoPosterior
      && (
        (fechaBase && fechaBase < todayDate())
        || (fechaBase === todayDate() && nowTime >= corte)
      )
    );

    return {
      tipo_cobranza: 'financiera',
      cliente_id: clienteId,
      cliente_nombre: cliente.nombre || 'Cliente',
      cliente_telefono: cliente.telefono || '',
      cuotas_atrasadas: row.cuotas_atrasadas,
      total_atrasado: Math.round(row.total_atrasado * 100) / 100,
      dias_mas_vencido: row.dias_mas_vencido,
      facturas,
      seg_estado: seg.estado || 'pendiente',
      seg_fecha: seg.fecha_promesa || null,
      seg_nota: seg.nota || '',
      ultimo_envio: ultimoEnvio,
      ultimo_pago: ultimoPago,
      ultimo_pago_fecha: ultimoPago?.fecha || null,
      ultimo_pago_monto: ultimoPago?.total_pagado || 0,
      por_reenviar: porReenviar
    };
  }).filter((row) => !(
    row.seg_estado === 'cliente_vendra'
    && row.seg_fecha
    && row.seg_fecha > todayDate()
  ));

  // Recordatorio 3 dias (aviso temprano): agrega los prestamos NO morosos con
  // exactamente 1 cuota a 3 dias, excluyendo los que ya tienen recordatorio
  // enviado (cobro_gestiones.mensaje_enviado con recordatorio_pago).
  if (recordatorioCandidatos.length) {
    let gestiones = [];
    try {
      for (const ids of chunkArray(recordatorioClienteIds)) {
        const chunk = await fetchRestRows('cobro_gestiones', {
          select: 'cliente_id,tipo,metadata',
          cliente_id: `in.(${ids.join(',')})`,
          tipo: 'eq.mensaje_enviado'
        }, headers);
        gestiones.push(...chunk);
      }
    } catch {
      gestiones = [];
    }
    const yaRecordado = (clienteId, cuotaId) => gestiones.some((g) => (
      g.cliente_id === clienteId
      && String(g.metadata?.recordatorio_pago ?? 'false') === 'true'
      && String(g.metadata?.recordatorio_cuota_id ?? '') === String(cuotaId)
    ));

    recordatorioCandidatos.forEach(({ prestamo, cuota }) => {
      if (yaRecordado(prestamo.cliente_id, cuota.id)) return;
      const cliente = clientesMap.get(prestamo.cliente_id);
      if (!cliente) return; // cliente inactivo o no encontrado
      const monto = Math.round(pendingCuota(cuota) * 100) / 100;
      const numero = cleanLoanNumber(prestamo.numero);
      out.push({
        tipo_cobranza: 'financiera',
        case_id: cuota.id,
        prestamo_id: prestamo.id,
        prestamo_numero: numero,
        cliente_id: prestamo.cliente_id,
        cliente_nombre: cliente.nombre || 'Cliente',
        cliente_telefono: cliente.telefono || '',
        cuotas_atrasadas: 1,
        pagos_vencidos_equivalentes: 1,
        total_atrasado: monto,
        dias_mas_vencido: DIAS_GRACIA_PAGO,
        recordatorio_pago: true,
        recordatorio_cuota_id: cuota.id,
        recordatorio_fecha_vencimiento: cuota.fecha_vencimiento,
        facturas: [{
          numero,
          cuota_id: cuota.id,
          fecha_vencimiento: cuota.fecha_vencimiento,
          monto_atrasado: monto,
          dias_vencida: DIAS_GRACIA_PAGO
        }],
        seg_estado: 'pendiente',
        seg_fecha: null,
        seg_nota: '',
        ultimo_envio: null,
        ultimo_pago: null,
        ultimo_pago_fecha: null,
        ultimo_pago_monto: 0,
        por_reenviar: false
      });
    });
  }

  out.sort((a, b) => (
    b.dias_mas_vencido - a.dias_mas_vencido
    || b.total_atrasado - a.total_atrasado
    || String(a.cliente_nombre || '').localeCompare(String(b.cliente_nombre || ''))
  ));

  return {
    tipo_cobranza: 'financiera',
    empresa_nombre: empresa?.nombre || empresa?.razon_social || 'la empresa',
    plantilla: empresa?.plantilla_cobro || null,
    clientes: out
  };
}

export async function searchProducts(queryOrFilters) {
  const filters =
    typeof queryOrFilters === 'string'
      ? { query: queryOrFilters }
      : queryOrFilters || {};
  const query = filters.query || '';
  const limit = filters.limit || 12;
  const offset = filters.offset || 0;
  const marca = filters.marca || null;
  const modelo = filters.modelo || null;
  const includeZeroStock = filters.includeZeroStock !== false;

  if (API_BASE_URL) {
    const url = new URL('/products/search', API_BASE_URL);
    url.searchParams.set('q', query);
    if (marca) url.searchParams.set('marca', marca);
    if (modelo) url.searchParams.set('modelo', modelo);
    url.searchParams.set('includeZeroStock', String(includeZeroStock));
    return fetchJson(url.toString(), { credentials: 'include' });
  }

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para buscar productos.');
  }

  let token = SUPABASE_ANON_KEY;
  try {
    token = (await getValidSession()).access_token;
  } catch {
    // sin sesion vigente: la busqueda usara anon (no devuelve datos del tenant)
  }

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_productos_paginados`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      p_limit: limit,
      p_offset: offset,
      p_search_term: query,
      p_marca_filter: marca,
      p_modelo_filter: modelo,
      p_include_zero_stock: includeZeroStock
    })
  });
}

export function getStoredSession() {
  try {
    if (cachedSession?.access_token) return cachedSession;
    const session = readLocal();
    if (!session?.access_token) return null;
    cachedSession = session;
    // No se borra por expiracion: el refresh_token permite renovarla (ver getValidSession).
    return session;
  } catch {
    return null;
  }
}

export async function signInWithPassword(email, password) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.');
  }

  const payload = await fetchJson(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ email, password })
  });

  persistSession(payload);
  return payload;
}

export function signOut() {
  clearSession();
}

export async function getEmpresasUsuarioExtension() {
  const headers = await getAuthHeaders();
  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_empresas_usuario_extension`, {
    method: 'POST',
    headers,
    body: '{}'
  });
}

export async function setEmpresaActivaExtension(tenantId) {
  if (!tenantId) throw new Error('Selecciona una empresa.');
  const headers = await getAuthHeaders();
  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/set_empresa_activa_extension`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_tenant_id: tenantId })
  });
}

export async function searchCustomers(query) {
  const headers = await getAuthHeaders();
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return [];

  const orFilter = [
    `nombre.ilike.*${cleanQuery}*`,
    `telefono.ilike.*${cleanQuery}*`,
    `rnc.ilike.*${cleanQuery}*`,
    `codigo.ilike.*${cleanQuery}*`
  ].join(',');

  const url = new URL(`${SUPABASE_URL}/rest/v1/clientes`);
  url.searchParams.set('select', 'id,nombre,telefono,rnc,codigo');
  url.searchParams.set('activo', 'eq.true');
  url.searchParams.set('or', `(${orFilter})`);
  url.searchParams.set('order', 'nombre.asc');
  url.searchParams.set('limit', '8');

  return fetchJson(url.toString(), { headers });
}

export async function createOutOfStockRequests(payload) {
  const headers = await getAuthHeaders();
  try {
    return await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/omni_crear_solicitudes_agotadas`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ p_payload: payload })
    });
  } catch (error) {
    if (isMissingOutOfStockRpcError(error)) {
      throw new Error(
        'Supabase todavia no tiene cargada la funcion de Producto agotado. Ejecuta el SQL en el proyecto correcto y luego corre: SELECT pg_notify('
        + "'pgrst','reload schema'"
        + ');'
      );
    }
    throw error;
  }
}

export async function getAvailableProductNotifications({ limit = 10 } = {}) {
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/notificaciones`);
  url.searchParams.set('select', 'id,tipo,titulo,mensaje,solicitud_id,producto_id,created_at,visto_at');
  url.searchParams.set('tipo', 'eq.stock_disponible');
  url.searchParams.set('visto_at', 'is.null');
  url.searchParams.set('order', 'created_at.desc');
  url.searchParams.set('limit', String(limit));

  return fetchJson(url.toString(), { headers });
}

export async function getOutOfStockRequest(solicitudId) {
  if (!solicitudId) throw new Error('solicitud_id es requerido.');
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/solicitudes_clientes`);
  url.searchParams.set('select', '*,clientes(nombre,telefono),productos(codigo,descripcion,precio,precio1)');
  url.searchParams.set('id', `eq.${solicitudId}`);
  url.searchParams.set('limit', '1');

  const rows = await fetchJson(url.toString(), { headers });
  return rows?.[0] || null;
}

export async function markNotificationsRead(ids = []) {
  const cleanIds = ids.filter(Boolean);
  if (!cleanIds.length) return null;
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/notificaciones`);
  url.searchParams.set('id', `in.(${cleanIds.join(',')})`);

  return fetchJson(url.toString(), {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ visto_at: new Date().toISOString() })
  });
}

export async function markOutOfStockCustomerNotified(solicitudId) {
  if (!solicitudId) throw new Error('solicitud_id es requerido.');
  const headers = await getAuthHeaders();
  const user = await fetchJson(`${SUPABASE_URL}/auth/v1/user`, { headers }).catch(() => null);
  const url = new URL(`${SUPABASE_URL}/rest/v1/solicitudes_clientes`);
  url.searchParams.set('id', `eq.${solicitudId}`);
  url.searchParams.set('select', '*');

  const [row] = await fetchJson(url.toString(), {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({
      customer_notified_at: new Date().toISOString(),
      notified_by: user?.id || null
    })
  });

  return row;
}

export async function getVendors() {
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/vendedores`);
  url.searchParams.set('select', 'id,nombre');
  url.searchParams.set('activo', 'eq.true');
  url.searchParams.set('order', 'nombre.asc');

  return fetchJson(url.toString(), { headers });
}

// Cuantos dias de conversaciones se traen a la bandeja.
//
// >>> POR QUE HAY UNA VENTANA <<<
// (2026-08-19) Habia 413 conversaciones de TikTok y solo 19 con movimiento
// en los ultimos 15 dias. Las otras 394 se cargaban en cada apertura del
// panel para no ser miradas nunca: pesaban en la pagina y, peor, tapaban
// las de hoy en una lista donde hay que bajar sin parar.
//
// Ese arrastre tambien era el 99+ del riel: contaba 339 sin abrir de meses
// atras, un aviso que no se puede apagar contestando ni mirando, o sea un
// aviso que no sirve.
//
// No se borra nada: lo viejo sigue en la base y sale AL BUSCAR (mas abajo
// la busqueda se salta la ventana a proposito).
export const DIAS_EN_BANDEJA = 15;

// (22/10/2026) Una conversación concreta (la que pide el IA CEO o la ficha
// de "esperando"), aunque esté fuera de la ventana de la bandeja.
export async function getOmniConversationById(id) {
  if (!id) return null;
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/sales_conversations_view`);
  url.searchParams.set('select', '*');
  url.searchParams.set('id', `eq.${id}`);
  const filas = await fetchJson(url.toString(), { headers });
  return Array.isArray(filas) ? filas[0] || null : null;
}

export async function getOmniConversations({ channel = 'unified', search = '', limit = 60 } = {}) {
  const headers = await getAuthHeaders();
  const empresa = await getCurrentEmpresa(headers).catch(() => null);
  const url = new URL(`${SUPABASE_URL}/rest/v1/sales_conversations_view`);
  url.searchParams.set('select', '*');
  if (empresa?.tenant_id) url.searchParams.set('tenant_id', `eq.${empresa.tenant_id}`);

  if (['instagram', 'facebook', 'youtube', 'tiktok'].includes(channel)) {
    url.searchParams.set('platform', `eq.${channel}`);
  } else {
    url.searchParams.set('platform', 'neq.whatsapp');
  }

  const cleanSearch = String(search || '').trim();

  // La ventana se aplica a la lista, NO a la busqueda: quien escribe un
  // nombre esta buscando a alguien concreto y muchas veces es justo el de
  // hace dos meses. Recortarle ahi seria decirle "no existe".
  if (!cleanSearch) {
    const desde = new Date(Date.now() - DIAS_EN_BANDEJA * 24 * 60 * 60 * 1000).toISOString();
    url.searchParams.set('last_message_at', `gte.${desde}`);
  }

  if (cleanSearch) {
    const safeSearch = cleanSearch.replace(/[(),]/g, ' ');
    url.searchParams.set('or', [
      `customer_name.ilike.*${safeSearch}*`,
      `customer_phone.ilike.*${safeSearch}*`,
      `customer_external_id.ilike.*${safeSearch}*`,
      `last_message_preview.ilike.*${safeSearch}*`
    ].join(','));
  }

  url.searchParams.set('order', 'last_message_at.desc.nullslast');
  url.searchParams.set('limit', String(limit));

  return fetchJson(url.toString(), { headers });
}

export async function getOmniMessages(conversationId) {
  if (!conversationId) return [];
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/sales_messages`);
  url.searchParams.set('select', 'id,conversation_id,platform,sender_type,message_type,message_text,media_url,status,created_at,raw_data');
  url.searchParams.set('conversation_id', `eq.${conversationId}`);
  url.searchParams.set('order', 'created_at.asc');
  url.searchParams.set('limit', '120');

  return fetchJson(url.toString(), { headers });
}

// ── LAS FOTOS DEL CHAT ──────────────────────────────────────
// (2026-08-29) El espejo apuntaba "aqui hubo una foto" y tiraba los bytes,
// asi que Hermes contestaba a ciegas. Esto las rescata del DOM y las sube al
// bucket whatsapp-media, donde ya viven las que entraron por el webhook
// oficial en mayo. Ver src/utils/fotoDelChat.js para el porque del canvas.
//
// Solo las del CLIENTE: las nuestras ya sabemos lo que dicen, y subirlas
// seria pagar ancho de banda por nada.

// Lo ya subido en esta sesion. El espejo relee el mismo chat cada 20s; sin
// esto subiria la misma foto 180 veces al dia.
const fotosSubidas = new Map();   // external_message_id -> url

async function subirFoto(blob, ruta, headers) {
  const url = `${SUPABASE_URL}/storage/v1/object/whatsapp-media/${ruta}`;
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: headers.apikey,
      Authorization: headers.Authorization,
      'Content-Type': 'image/jpeg',
      'x-upsert': 'true',       // la llave es determinista: repetir es reponer
      'cache-control': '31536000',
    },
    body: blob,
  });
  if (!r.ok) {
    const detalle = await r.text().catch(() => '');
    throw new Error(`storage ${r.status}: ${detalle.slice(0, 160)}`);
  }
  return `${SUPABASE_URL}/storage/v1/object/public/whatsapp-media/${ruta}`;
}

// Rellena media_url en los mensajes que traen foto y limpia el nodo del DOM
// (no se puede serializar). Devuelve cuantas subio, para el latido.
export async function adjuntarFotos(convo) {
  const pendientes = (convo?.messages || []).filter((m) => m._img);
  if (!pendientes.length) return 0;

  let headers = null;
  let tenantId = null;
  let subidas = 0;

  for (const m of pendientes) {
    const img = m._img;
    delete m._img;                       // pase lo que pase, el payload va limpio
    if (m.direction !== 'in') continue;  // solo lo que manda el cliente

    const yaEsta = fotosSubidas.get(m.external_message_id);
    if (yaEsta) { m.media_url = yaEsta; continue; }

    try {
      const blob = await copiarFoto(img);
      if (!blob) continue;               // aun cargando, o el canvas se nego

      if (!headers) {
        headers = await getAuthHeaders();
        tenantId = (await getCurrentEmpresa(headers))?.tenant_id || null;
      }
      if (!tenantId) return subidas;     // sin empresa no hay carpeta donde ponerla

      const ruta = nombreDeArchivo(tenantId, m.external_message_id);
      const url = await subirFoto(blob, ruta, headers);
      fotosSubidas.set(m.external_message_id, url);
      m.media_url = url;
      subidas += 1;
    } catch {
      // Que una foto no suba no puede tumbar el espejo: la conversacion se
      // copia igual, solo que esa linea va sin imagen.
    }
  }
  return subidas;
}

// Espeja a Sales Hub la conversación de WhatsApp abierta (contacto +
// mensajes leídos del DOM). Llama la RPC omni_mirror_whatsapp (SECURITY
// DEFINER, valida tenant y deduplica). Degradación segura: si la RPC aún no
// existe, no rompe la extensión (devuelve null).
export async function mirrorWhatsAppConversation(payload) {
  if (!payload?.external_conversation_id || !Array.isArray(payload?.messages) || !payload.messages.length) {
    return null;
  }
  const headers = await getAuthHeaders();
  try {
    return await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/omni_mirror_whatsapp`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_payload: payload })
    });
  } catch (error) {
    const msg = String(error?.message || '');
    if (/omni_mirror_whatsapp/i.test(msg) && /schema cache|function|does not exist/i.test(msg)) {
      return null; // RPC no desplegada todavía
    }
    throw error;
  }
}

// Latido del espejo: se manda en CADA corrida (aunque no lea nada), con el
// diagnóstico { chatOpen, rowsFound, parsed }. Permite detectar que el espejo
// se rompió en silencio. Degradación segura si la RPC no existe.
//
// DEVUELVE si el latido LLEGO. El panel necesita saberlo: la base solo
// recuerda el último latido guardado, y al despertar la pestaña ese recuerdo
// es viejo aunque el espejo esté latiendo delante. Sin esta respuesta el chip
// acusa de "en pausa" a un espejo vivo.
// (14/10/2026) Chats de WhatsApp que NO se copian (el número es también el
// personal del dueño). La lista vive en la base: el servidor también los
// rechaza (sql/omni_chats_no_copiar.sql).
export async function listarChatsExcluidos() {
  const headers = await getAuthHeaders();
  try {
    const rows = await fetchJson(`${SUPABASE_URL}/rest/v1/omni_chats_excluidos?select=clave,nombre`, { headers });
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function excluirChatOmni(claves, nombre) {
  const headers = await getAuthHeaders();
  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/omni_excluir_chat`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_claves: claves.filter(Boolean), p_nombre: nombre || null, p_borrar: true }),
  });
}

// (14/10/2026) Chats sin leer → CRM como "esperando respuesta", sin abrirlos
// (sql/omni_chats_sin_leer.sql). Nunca debe estorbar: errores silenciosos.
export async function registrarChatsSinLeer(chats) {
  if (!chats?.length) return null;
  const headers = await getAuthHeaders();
  try {
    return await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/omni_registrar_sin_leer`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_chats: chats }),
    });
  } catch {
    return null;
  }
}

// (30/12/2026) Nombres guardados en el celular (sql/crm_agenda_telefono.sql).
export async function registrarAgendaCelular(contactos) {
  if (!contactos?.length) return null;
  try {
    const headers = await getAuthHeaders();
    return await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/crm_agenda_registrar`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_contactos: contactos }),
    });
  } catch {
    return null;
  }
}

// (15/10/2026) Clientes esperando respuesta en todos los canales
// (sql/omni_clientes_esperando.sql). Silencioso: el aviso nunca estorba.
export async function clientesEsperando(minutos = 60) {
  const headers = await getAuthHeaders();
  try {
    const r = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/omni_clientes_esperando`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_minutos: minutos }),
    });
    return Array.isArray(r) ? r : [];
  } catch {
    return [];
  }
}

// (20/10/2026) Casos del CRM: lo que tiene que decidir una persona
// (sql/crm_casos.sql). Silencioso como el de esperando.
export async function casosAbiertos() {
  const headers = await getAuthHeaders();
  try {
    const r = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/crm_casos_abiertos`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
    });
    return Array.isArray(r) ? r : [];
  } catch {
    return [];
  }
}

// (21/10/2026) Cerrar la conversación diciendo si compró: etapa GANADO o
// PERDIDO en el embudo (lo que cuentan el IA CEO y el plan de ventas desde el
// CRM), también en sus conversaciones repetidas, y resuelve sus casos.
export async function cerrarVentaConversacion({ conversationId, compro }) {
  if (!conversationId) throw new Error('Esa conversacion todavia no esta en MotoFlow.');
  const headers = await getAuthHeaders();
  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/crm_cerrar_venta`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_conversation_id: conversationId, p_compro: !!compro }),
  });
}

export async function resolverCaso(casoId) {
  const headers = await getAuthHeaders();
  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/crm_caso_resolver`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_caso_id: casoId }),
  });
}

export async function sendMirrorHeartbeat(diag = {}) {
  const headers = await getAuthHeaders();
  try {
    await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/omni_mirror_heartbeat`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_chat_open: !!diag.chatOpen,
        p_rows_found: Number(diag.rowsFound) || 0,
        p_parsed: Number(diag.parsed) || 0,
        p_probe: diag.probe || null,
      })
    });
    return true;
  } catch (error) {
    const msg = String(error?.message || '');
    // La RPC vieja no desplegada no es "sin conexión": la extensión llegó al
    // servidor, es el servidor el que no la tiene. No se acusa a la red.
    if (/omni_mirror_heartbeat/i.test(msg) && /schema cache|function|does not exist/i.test(msg)) return true;
    // no relanzar: el latido nunca debe estorbar
    return false;
  }
}

// Estado del espejo del tenant (para el chip visible). Devuelve el objeto de
// get_omni_mirror_status o null si aún no está desplegado.
export async function getMirrorStatus() {
  const headers = await getAuthHeaders();
  try {
    return await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_omni_mirror_status`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
  } catch {
    return null;
  }
}

// El ultimo comentario publico que dejo el cliente en esta conversacion.
// Instagram exige el id exacto para responderlo: la misma persona puede
// haber comentado en varias publicaciones.
async function ultimoComentarioDe(conversationId, headers) {
  const url = new URL(`${SUPABASE_URL}/rest/v1/sales_messages`);
  url.searchParams.set('select', 'external_message_id,created_at');
  url.searchParams.set('conversation_id', `eq.${conversationId}`);
  url.searchParams.set('sender_type', 'eq.user');
  url.searchParams.set('message_type', 'eq.comment');
  url.searchParams.set('order', 'created_at.desc');
  url.searchParams.set('limit', '1');
  const [fila] = await fetchJson(url.toString(), { headers }).catch(() => []);
  if (!fila?.external_message_id) return null;

  // (30/09/2026) Si despues del comentario escribio por privado, se le
  // contesta por privado (hay ventana de 24h): ni respuesta privada al
  // comentario (Business Suite suele gastarla) ni comentario publico.
  const ultimo = new URL(`${SUPABASE_URL}/rest/v1/sales_messages`);
  ultimo.searchParams.set('select', 'message_type,created_at');
  ultimo.searchParams.set('conversation_id', `eq.${conversationId}`);
  ultimo.searchParams.set('sender_type', 'eq.user');
  ultimo.searchParams.set('order', 'created_at.desc');
  ultimo.searchParams.set('limit', '1');
  const [masNuevo] = await fetchJson(ultimo.toString(), { headers }).catch(() => []);
  if (masNuevo && masNuevo.message_type !== 'comment'
      && Date.now() - new Date(masNuevo.created_at) < 24 * 3600 * 1000) {
    return null;
  }

  // La respuesta privada de un comentario se gasta una sola vez y caduca a
  // los 7 dias. Mientras siga disponible es la buena: llega al buzon y abre
  // 24h para conversar, en vez de quedarse en un comentario publico.
  const dias = (Date.now() - new Date(fila.created_at)) / 86400000;
  let privadaDisponible = dias <= 7;
  if (privadaDisponible) {
    const usada = new URL(`${SUPABASE_URL}/rest/v1/sales_messages`);
    usada.searchParams.set('select', 'id');
    usada.searchParams.set('conversation_id', `eq.${conversationId}`);
    usada.searchParams.set('sender_type', 'eq.agent');
    usada.searchParams.set('raw_data->>privado_por_comentario', `eq.${fila.external_message_id}`);
    usada.searchParams.set('limit', '1');
    const previas = await fetchJson(usada.toString(), { headers }).catch(() => []);
    privadaDisponible = !previas?.length;
  }

  return { id: fila.external_message_id, privadaDisponible };
}

export async function sendOmniReply({ conversation, text }) {
  if (!conversation?.id) throw new Error('Selecciona una conversacion.');
  const cleanText = String(text || '').trim();
  if (!cleanText) throw new Error('Escribe un mensaje para responder.');

  const headers = await getAuthHeaders();
  const empresa = await getCurrentEmpresa(headers).catch(() => null);
  if (!empresa?.tenant_id) throw new Error('No se pudo determinar la empresa activa.');

  // Si lo ultimo que escribio el cliente fue un comentario hay dos puertas, y
  // el orden importa: primero la privada -- se gasta una vez y hay indicios de
  // que contestar en publico la quema -- y el comentario publico despues, que
  // ese se puede repetir siempre.
  const comentario = await ultimoComentarioDe(conversation.id, headers);
  const comoComentario = Boolean(comentario) && !comentario.privadaDisponible;
  const privadaPorComentario = comentario?.privadaDisponible ? comentario.id : null;

  const [row] = await fetchJson(`${SUPABASE_URL}/rest/v1/sales_messages?select=*`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({
      tenant_id: empresa.tenant_id,
      conversation_id: conversation.id,
      platform: conversation.platform || 'instagram',
      sender_type: 'agent',
      message_type: comoComentario ? 'comment' : 'text',
      message_text: cleanText,
      status: 'queued',
      raw_data: {
        source: 'motoflow_omni_extension',
        ...(comoComentario ? { responder_a: comentario.id } : {}),
        ...(privadaPorComentario ? { privado_por_comentario: privadaPorComentario } : {})
      }
    })
  });

  // Y se manda. Antes se quedaba en 'queued' para siempre: la fila entraba
  // en la bandeja y nadie la despachaba nunca, asi que parecia enviada sin
  // haber salido. Si Meta la rechaza, el despachador la marca 'failed' con
  // el motivo dentro — que es lo que hay que ver, no un silencio.
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/meta-send-queued`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message_id: row.id })
    });
    const d = await r.json().catch(() => null);
    const estado = d?.message?.status || (d?.ok ? 'sent' : 'failed');
    const motivo = d?.message?.raw_data?.dispatch_error || d?.error || null;
    // 2534048 = Meta todavia no da Acceso Avanzado y el cliente no tiene rol
    // en la app. Se distingue de cualquier otro fallo porque la bandeja lo
    // resuelve sola: copia el texto y abre Instagram.
    const sinAccesoAvanzado = estado !== 'sent'
      && Number(d?.message?.raw_data?.meta?.error?.error_subcode) === 2534048;
    return { ...row, status: estado, dispatch_error: estado === 'sent' ? null : motivo, sin_acceso_avanzado: sinAccesoAvanzado };
  } catch (e) {
    return { ...row, status: 'queued', dispatch_error: e?.message || 'No se pudo contactar el despachador.' };
  }
}

// Un intento que Meta rechazo por el 2534048 no es una respuesta: el texto se
// copia y se manda a mano en Instagram (el espejo/webhook lo traera). Se borra
// la fila para que el chat no enseñe un "NO SALIO" de algo que si se va a
// mandar. Solo filas fallidas y de agente: nunca un mensaje del cliente.
export async function descartarIntentoFallido(messageId) {
  if (!messageId) return;
  const headers = await getAuthHeaders();
  await fetch(
    `${SUPABASE_URL}/rest/v1/sales_messages?id=eq.${encodeURIComponent(messageId)}&status=eq.failed&sender_type=eq.agent`,
    { method: 'DELETE', headers }
  ).catch(() => {});
}

// ── HERMES SUGIERE, LA PERSONA DECIDE ───────────────────────────────
// La funcion `hermes-sugerir` REDACTA y no manda nada. Consulta el
// inventario de verdad por el MCP (precio, existencia, deuda) antes de
// escribir, asi que no inventa lo que no puede saber.
//
// Devuelve tambien el message_id de la pregunta: es lo que despues permite
// decir si la sugerencia se uso tal cual, se edito o se tiro. Esa decision
// es la unica señal de aprendizaje que hay, asi que se pide de vuelta.
export async function sugerirRespuesta({ conversationId }) {
  if (!conversationId) throw new Error('Selecciona una conversacion.');
  const headers = await getAuthHeaders();

  const r = await fetch(`${SUPABASE_URL}/functions/v1/hermes-sugerir`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ conversation_id: conversationId })
  });
  const d = await r.json().catch(() => null);
  if (!d?.ok) throw new Error(d?.error || 'Hermes no pudo redactar una respuesta.');
  return d;   // { sugerencia, message_id, pregunta, herramientas, productos }
}

// Que paso con la sugerencia: 'usada' | 'editada' | 'descartada'.
//
// Sin esto el bucle no cierra: Hermes seguiria proponiendo lo mismo sin
// enterarse de que se le corrige. Y el porcentaje de "usada sin tocar" es
// el numero que decide si algun dia esto puede contestar solo.
// En WhatsApp Web lo unico que se sabe del chat abierto es el numero, y
// `hermes-sugerir` pide el id de la conversacion espejada. El servidor lo
// resuelve normalizando el telefono igual que el resto del CRM.
export async function conversacionDeWhatsApp({ telefono = null, externalId = null }) {
  if (!telefono && !externalId) return null;
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/sales_conversacion_de_whatsapp`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_telefono: telefono, p_external_id: externalId })
  });
}

// ¿El cliente escribio despues de nuestra ultima respuesta? Decide si vale la
// pena que Hermes redacte solo al abrir el chat: sugerir en una conversacion
// ya contestada es gastar y estorbar. `clave` identifica el mensaje que espera
// respuesta, para no redactar dos veces lo mismo.
export async function conversacionEsperaRespuesta({ conversationId }) {
  if (!conversationId) return { espera: false, clave: null };
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/sales_conversations`);
  url.searchParams.set('id', `eq.${conversationId}`);
  url.searchParams.set('select', 'last_user_message_at,last_agent_message_at');
  const filas = await fetchJson(url.toString(), { headers });
  const c = Array.isArray(filas) ? filas[0] : null;
  const cliente = c?.last_user_message_at ? Date.parse(c.last_user_message_at) : 0;
  const nuestro = c?.last_agent_message_at ? Date.parse(c.last_agent_message_at) : 0;
  return { espera: cliente > nuestro, clave: c?.last_user_message_at || null };
}

export async function marcarUsoSugerencia({ messageId, resultado }) {
  if (!messageId || !resultado) return null;
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/hermes_marcar_uso`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_message_id: messageId, p_resultado: resultado })
  });
}

// OJO: solo engancha si YA sabes el id de la conversacion, y ademas mueve el
// estado. Para colgar una cotizacion usa `engancharCotizacion`, que tambien
// sabe buscarla por telefono. Esto se queda porque cambia `status`, que
// aquello no toca.
export async function linkOmniConversationQuote({ conversationId, cotizacionId, status = 'cotizacion_enviada' }) {
  if (!conversationId || !cotizacionId) return null;
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/sales_conversations`);
  url.searchParams.set('id', `eq.${conversationId}`);
  url.searchParams.set('select', '*');

  const [row] = await fetchJson(url.toString(), {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({
      cotizacion_id: cotizacionId,
      status
    })
  });

  return row;
}

// Enganchar una conversacion a un cliente de MotoFlow.
//
// >>> POR QUE UN RPC Y NO UN PATCH <<<
// Los de arriba escriben directo sobre sales_conversations. Este no puede:
// hay que comprobar antes que el cliente sea de la MISMA empresa que la
// conversacion, y esa comprobacion no se le puede pedir a quien llama —
// desde aqui siempre se podria mandar el id de un cliente ajeno. El RPC
// mira las dos filas contra el tenant de la sesion y ademas copia el
// telefono del cliente cuando la conversacion no trae ninguno, que es el
// caso de Instagram y TikTok y justo lo que despues permite cruzar la venta.
export async function asociarClienteConversacion({ conversationId, clienteId }) {
  if (!conversationId || !clienteId) throw new Error('Falta la conversacion o el cliente.');
  const headers = await getAuthHeaders();

  const res = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/sales_conversacion_asociar_cliente`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      p_conversation_id: conversationId,
      p_cliente_id: clienteId
    })
  });

  // El RPC contesta { ok:false, motivo } en vez de reventar, para poder
  // explicar el porque. Aqui se convierte en error para que quien llama no
  // tenga que acordarse de mirar el `ok`.
  if (res && res.ok === false) throw new Error(res.motivo || 'No se pudo asociar el cliente.');
  return res;
}

// "Esto ya lo vi". Apaga el punto de la lista hasta que llegue algo nuevo.
//
// Se llama en cada clic de la bandeja, asi que NO devuelve la fila: la
// respuesta solo trae la hora, y quien llama ya sabe pintar con eso. El RPC
// ademas se guarda de escribir cuando no hay nada nuevo que ver.
export async function marcarConversacionVista({ conversationId }) {
  if (!conversationId) return null;
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/sales_conversacion_marcar_vista`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_conversation_id: conversationId })
  });
}

// "Ya mire todas las de este canal". Para el arranque, cuando hay un mes de
// conversaciones viejas encendidas y abrirlas una por una no es una opcion.
export async function marcarCanalVisto({ platform = null } = {}) {
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/sales_conversaciones_marcar_vistas`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_platform: platform })
  });
}

// Cuelga la cotizacion de la conversacion que la produjo.
//
// >>> POR QUE SUSTITUYE A linkOmniConversationQuote <<<
// Aquel solo servia si la cotizacion se empezaba desde la BANDEJA Omni, que
// es el camino menos usado. Cotizando desde un chat de WhatsApp Web — lo que
// se hace todo el dia — la cotizacion nacia suelta: 27 en 60 dias, 0
// enganchadas. Y de ese enlace depende saber de que canal vino la venta.
//
// Ahora se manda lo que se tenga (el id si se sabe, el telefono si no) y el
// servidor busca. Emparejar por telefono exige normalizarlo igual que el
// resto del CRM, y esa regla vive alli, no aqui.
export async function engancharCotizacion({ cotizacionId, conversationId = null, telefono = null, platform = null }) {
  if (!cotizacionId) return null;
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/sales_enganchar_cotizacion`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      p_cotizacion_id: cotizacionId,
      p_conversation_id: conversationId,
      p_telefono: telefono,
      p_platform: platform
    })
  });
}

export async function updateOmniConversationStatus({ conversationId, status }) {
  if (!conversationId || !status) throw new Error('Selecciona una conversacion y un estado.');
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/sales_conversations`);
  url.searchParams.set('id', `eq.${conversationId}`);
  url.searchParams.set('select', '*');

  const [row] = await fetchJson(url.toString(), {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({ status })
  });

  return row;
}

// Estado de cuenta (cobranza): cuotas atrasadas del cliente + plantilla
export async function getEstadoCuenta(clienteId) {
  if (!clienteId) throw new Error('Selecciona un cliente para ver su estado de cuenta.');
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_estado_cuenta_cliente`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_cliente_id: clienteId })
  });
}

// Lista de cobranza:
// - Repuestos: TODOS los clientes con facturas vencidas + su seguimiento.
// - Financiera/MotoPrestamos: clientes con prestamos atrasados, agrupados por cliente.

// Préstamos cuya última cuota ya venció y siguen debiendo: "se recomienda
// renovar" (sql/prestamos_vencidos_renovar.sql). Solo marca a los clientes de
// la lista; si el RPC no existe o falla, la lista sale igual que antes.
async function marcarPrestamosVencidos(gestionCobro, headers) {
  if (!gestionCobro?.clientes?.length) return;
  try {
    const vencidos = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_prestamos_vencidos`, {
      method: 'POST',
      headers,
      body: '{}'
    });
    if (!Array.isArray(vencidos) || !vencidos.length) return;
    // Cada caso de Gestion de Cobro es un prestamo (prestamo_id).
    const porPrestamo = new Map(vencidos.map((v) => [v.prestamo_id, v]));
    for (const c of gestionCobro.clientes) {
      const v = porPrestamo.get(c.prestamo_id);
      if (v) c.vencidos_renovar = [v];
    }
  } catch {
    // Sin el RPC la lista sale como antes.
  }
}

export async function getClientesMorosos() {
  const headers = await getAuthHeaders();

  // (07/11/2026) Colegio: su propia lista (familias con mensualidades atrasadas
  // o por vencer en 3 dias, con el mensaje ya armado). La base devuelve NULL si
  // la empresa no es un colegio, y se sigue con la cobranza de siempre.
  try {
    const colegio = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_cobro_colegio_extension`, {
      method: 'POST',
      headers,
      body: '{}'
    });
    if (colegio?.tipo_cobranza === 'colegio') return colegio;
  } catch {
    // SQL del colegio aun no aplicado: sigue con la cobranza normal.
  }

  const empresa = await getCurrentEmpresa(headers).catch(() => null);

  try {
    const gestionCobro = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_gestion_cobro_extension`, {
      method: 'POST',
      headers,
      body: '{}'
    });
    if (gestionCobro?.clientes?.length || isFinancieraEmpresa(empresa)) {
      await marcarPrestamosVencidos(gestionCobro, headers);
      return gestionCobro;
    }
  } catch {
    // Si el RPC de Gestion de Cobro no esta aplicado todavia, usa los fallbacks.
  }

  try {
    const rpcFinanciera = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_clientes_morosos_financiera`, {
      method: 'POST',
      headers,
      body: '{}'
    });
    if (rpcFinanciera?.clientes?.length || isFinancieraEmpresa(empresa)) {
      return rpcFinanciera;
    }
  } catch {
    // Si el RPC no esta aplicado todavia, intenta con la lectura directa.
  }

  try {
    const cobranzaFinanciera = await getClientesMorososFinanciera(headers, empresa);
    if (cobranzaFinanciera?.clientes?.length || isFinancieraEmpresa(empresa)) {
      return cobranzaFinanciera;
    }
  } catch {
    // Si este tenant no tiene tablas/permisos de financiera, usa cobranza normal.
  }

  const cobranzaFacturas = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_clientes_morosos`, {
    method: 'POST',
    headers,
    body: '{}'
  });

  return cobranzaFacturas;
}

// Ficha completa del cliente (para el PDF que se manda al buscador)
export async function getClienteFicha(clienteId) {
  if (!clienteId) throw new Error('cliente_id es requerido.');
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_cliente_ficha`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_cliente_id: clienteId })
  });
}

// Actualizar el telefono de un cliente desde la lista de cobranza
export async function setClienteTelefono({ clienteId, telefono }) {
  if (!clienteId) throw new Error('cliente_id es requerido.');
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/set_cliente_telefono`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      p_cliente_id: clienteId,
      p_telefono: telefono || null
    })
  });
}

// Marcar que se le envio un recordatorio a un cliente (para detectar "no vino")
export async function marcarEnvioCobranza(clienteId) {
  if (!clienteId) return null;
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/marcar_envio_cobranza`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_cliente_id: clienteId })
  });
}

// Guardar el seguimiento (estado / fecha promesa / nota) de un cliente
export async function setCobranzaSeguimiento({ clienteId, estado, fecha, nota }) {
  if (!clienteId) throw new Error('cliente_id es requerido.');
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/set_cobranza_seguimiento`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      p_cliente_id: clienteId,
      p_estado: estado || 'pendiente',
      p_fecha: fecha || null,
      p_nota: nota || null
    })
  });
}

// Clientes con estado ROBADO activo (gestion tipo='robado' sin cerrar).
// Se consulta directo a la tabla para NO depender de que el RPC de gestion
// este actualizado con el campo es_robado.
export async function getRobadoClienteIds() {
  const headers = await getAuthHeaders();
  const rows = await fetchRestRows('cobro_gestiones', {
    select: 'cliente_id',
    tipo: 'eq.robado',
    estado: 'neq.cerrada'
  }, headers);
  return new Set((rows || []).map((r) => r.cliente_id).filter(Boolean));
}

// Cierra las gestiones ACTIVAS de un tipo para un cliente (ej: quitar el
// estado ROBADO). PATCH masivo: estado='cerrada'.
export async function closeCobroGestiones({ clienteId, tipo, resultado = 'cerrado_manual' }) {
  if (!clienteId || !tipo) throw new Error('cliente_id y tipo son requeridos.');
  const headers = await getAuthHeaders();
  const url = new URL(`${SUPABASE_URL}/rest/v1/cobro_gestiones`);
  url.searchParams.set('cliente_id', `eq.${clienteId}`);
  url.searchParams.set('tipo', `eq.${tipo}`);
  url.searchParams.set('estado', 'neq.cerrada');
  return fetchJson(url.toString(), {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({ estado: 'cerrada', resultado })
  });
}

// Historial de gestiones de cobro del cliente (timeline del "Caso de cobro").
// Sin esto el caso solo mostraba las gestiones agregadas en la sesion actual
// y parecia que el historial no se guardaba.
export async function getCobroGestiones(clienteId, limit = 50) {
  if (!clienteId) return [];
  const headers = await getAuthHeaders();
  return fetchRestRows('cobro_gestiones', {
    select: 'id,cliente_id,prestamo_id,tipo,estado,resultado,fecha_promesa,monto_promesa,canal,nota,metadata,created_at',
    cliente_id: `eq.${clienteId}`,
    order: 'created_at.desc'
  }, headers, limit);
}

export async function insertCobroGestion(payload) {
  if (!payload?.cliente_id) throw new Error('cliente_id es requerido.');
  const headers = await getAuthHeaders();

  const [row] = await fetchJson(`${SUPABASE_URL}/rest/v1/cobro_gestiones?select=*`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({
      cliente_id: payload.cliente_id,
      prestamo_id: payload.prestamo_id || null,
      tipo: payload.tipo,
      estado: payload.estado || 'registrada',
      resultado: payload.resultado || null,
      fecha_promesa: payload.fecha_promesa || null,
      monto_promesa: payload.monto_promesa ?? null,
      canal: payload.canal || null,
      nota: payload.nota || null,
      metadata: payload.metadata || {}
    })
  });

  return row;
}

export async function castigarPrestamo({ prestamoId, motivo = 'incobrable', password = null }) {
  if (!prestamoId) throw new Error('prestamo_id es requerido.');
  const headers = await getAuthHeaders();

  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/castigar_prestamo`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      p_prestamo_id: prestamoId,
      p_motivo: motivo,
      p_password: password || null
    })
  });
}

export async function createQuote(data) {
  if (API_BASE_URL) {
    return fetchJson(new URL('/quotes', API_BASE_URL).toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(data)
    });
  }

  const headers = await getAuthHeaders();

  const numero = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/get_next_cotizacion_numero`, {
    method: 'POST',
    headers,
    body: '{}'
  });

  const user = await fetchJson(`${SUPABASE_URL}/auth/v1/user`, { headers });
  const cotizacionPayload = {
    numero,
    fecha_cotizacion: data.fecha_cotizacion,
    fecha_vencimiento: data.fecha_vencimiento,
    cliente_id: data.cliente_id,
    subtotal: data.subtotal,
    descuento_total: data.descuento_total || 0,
    itbis_total: data.itbis_total,
    total_cotizacion: data.total_cotizacion,
    estado: 'Facturando',
    notas: data.notas || null,
    usuario_id: user?.id || null,
    vendedor_id: data.vendedor_id || null,
    manual_cliente_nombre: data.manual_cliente_nombre || null
  };

  const [cotizacion] = await fetchJson(`${SUPABASE_URL}/rest/v1/cotizaciones?select=*`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify(cotizacionPayload)
  });

  const detalles = data.detalles.map((item) => ({
    ...item,
    cotizacion_id: cotizacion.id
  }));

  await fetchJson(`${SUPABASE_URL}/rest/v1/cotizaciones_detalle`, {
    method: 'POST',
    headers,
    body: JSON.stringify(detalles)
  });

  return cotizacion;
}

export async function logConversationEvent(event) {
  if (API_BASE_URL) {
    return fetchJson(new URL('/conversation-events', API_BASE_URL).toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(event)
    });
  }

  const headers = await getAuthHeaders();
  const payload = {
    source: 'whatsapp_web_extension',
    event_type: event.event_type,
    cliente_id: event.cliente_id || null,
    vendedor_id: event.vendedor_id || null,
    cotizacion_id: event.cotizacion_id || null,
    chat_id: event.chat_id || null,
    chat_name: event.chat_name || null,
    customer_name: event.customer_name || null,
    customer_phone: event.customer_phone || null,
    status: event.status || null,
    note: event.note || null,
    quote_total: event.quote_total || 0,
    items: event.items || [],
    metadata: event.metadata || {}
  };

  return fetchJson(`${SUPABASE_URL}/rest/v1/crm_whatsapp_conversation_events`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
}

// ── SEGUIMIENTO DE VENTA ──────────────────────────────────────────────
// (2026-08-19) El cliente que pregunta por una pieza y no compra se perdia:
// 202 de 207 conversaciones seguian en estado 'nuevo' y crm_seguimiento --
// la tabla hecha para esto, con fecha_seguimiento y proxima_accion -- llevaba
// un mes con UNA fila, que era una prueba.
//
// El vocabulario NO es libre: la tabla tiene tres CHECK y son los que manda.
//   estado     nuevo, interesado, precio_enviado, pendiente_pago,
//              prometio_pasar, comprado, perdido, agotado_solicitado
//   prioridad  alta, media, baja
// El canal sale de la plataforma del hilo y lo pone el servidor, aqui no se
// toca. Desde el 19/08/2026 cada red va con su nombre (antes las tres caian
// en 'redes', que era justo lo que impedia saber cual de ellas trae gente).

/**
 * Crea un seguimiento. Sin fecha no se crea: un seguimiento sin fecha es un
 * recordatorio que nadie va a mirar, y el servidor lo rechaza.
 */
export async function crearSeguimiento({
  fecha, conversationId = null, producto = null, codigoProducto = null,
  accion = null, notas = null, prioridad = 'media', estado = 'nuevo',
  clienteNombre = null, telefono = null, clienteId = null,
}) {
  if (!fecha) throw new Error('Dime para que dia hay que volver a buscarlo.');
  const headers = await getAuthHeaders();
  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/crm_seguimiento_crear`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      p_fecha: fecha,
      p_conversation_id: conversationId,
      p_producto: producto,
      p_codigo_producto: codigoProducto,
      p_accion: accion,
      p_notas: notas,
      p_prioridad: prioridad,
      p_estado: estado,
      p_cliente_nombre: clienteNombre,
      p_telefono: telefono,
      p_cliente_id: clienteId,
    }),
  });
}

/**
 * Los que tocan hoy, con los atrasados de primero.
 * @param {string|null} hasta  fecha limite (YYYY-MM-DD). Por defecto, hoy.
 */
export async function getSeguimientosPendientes(hasta = null) {
  const headers = await getAuthHeaders();
  const filas = await fetchJson(`${SUPABASE_URL}/rest/v1/rpc/crm_seguimientos_pendientes`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_hasta: hasta }),
  });
  return Array.isArray(filas) ? filas : [];
}

/**
 * Cerrarlo (comprado / perdido) o moverlo de fecha.
 * Para dejarlo abierto hace falta `nuevaFecha`, o el servidor lo rechaza:
 * sin fecha nueva no se entiende para cuando queda.
 */
export async function cerrarSeguimiento({ id, estado, nota = null, nuevaFecha = null }) {
  if (!id) throw new Error('Falta el seguimiento.');
  const headers = await getAuthHeaders();
  return fetchJson(`${SUPABASE_URL}/rest/v1/rpc/crm_seguimiento_cerrar`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      p_id: id, p_estado: estado, p_nota: nota, p_nueva_fecha: nuevaFecha,
    }),
  });
}
