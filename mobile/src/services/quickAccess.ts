import AsyncStorage from '@react-native-async-storage/async-storage';

export type QuickAccessOption = {
  name: string;
  label: string;
  moduleKey?: string;
};

// >>> POR QUÉ ESTA LISTA IMPORTA MÁS DE LO QUE PARECE <<<
// `normalizeQuickAccess` descarta en silencio todo lo que no esté aquí.
// Hermes salía en el menú con su botón "Fijar abajo", se guardaba... y se
// perdía al normalizar, porque nunca se agregó a esta lista. El botón no
// daba error: simplemente no pasaba nada, que es la peor forma de fallar.
export const QUICK_ACCESS_OPTIONS: QuickAccessOption[] = [
  { name: 'index', label: 'Inicio' },
  { name: 'proyectos', label: 'Proyectos', moduleKey: 'vent-proyectos' },
  { name: 'hermes', label: 'Hermes', moduleKey: 'hermes-chat' },
  { name: 'scanner', label: 'Scanner', moduleKey: 'scanner' },
  { name: 'catalogo', label: 'Catalogo', moduleKey: 'catalogo' },
  { name: 'pos', label: 'Venta', moduleKey: 'ventas' },
  { name: 'cotizaciones', label: 'Cotizaciones', moduleKey: 'cotizaciones' },
  { name: 'pedidos', label: 'Pedidos', moduleKey: 'pedidos' },
  { name: 'recibo-ingreso', label: 'Recibo de Ingreso', moduleKey: 'recibo-ingreso' },
  { name: 'recibo-pago-financiera', label: 'Recibo de Pago', moduleKey: 'recibo-ingreso' },
  { name: 'solicitudes', label: 'Solicitudes', moduleKey: 'solicitudes-compras' },
  { name: 'orden-compra', label: 'Orden de Compra', moduleKey: 'orden-compra' },
  { name: 'ubicacion', label: 'Ubicacion', moduleKey: 'actualizar-ubicacion' },
  { name: 'existencia', label: 'Existencia', moduleKey: 'actualizar-existencia' },
  { name: 'impresora', label: 'Impresora', moduleKey: 'impresora-bluetooth' },
  { name: 'configuracion', label: 'Configuracion', moduleKey: 'configuracion' },
];

export const DEFAULT_QUICK_ACCESS = ['index', 'catalogo', 'pos', 'cotizaciones', 'pedidos'];

const STORAGE_PREFIX = 'motoflow.mobile.quickAccess';
const listeners = new Set<(tabs: string[]) => void>();

const getStorageKey = (userId?: string | null) => `${STORAGE_PREFIX}:${userId || 'default'}`;

export const normalizeQuickAccess = (tabs?: string[] | null) => {
  const allowed = new Set(QUICK_ACCESS_OPTIONS.map((option) => option.name));
  const normalized = (tabs || []).filter((tab, index, arr) => allowed.has(tab) && arr.indexOf(tab) === index);
  return normalized;
};

export async function getQuickAccessTabs(userId?: string | null) {
  try {
    const raw = await AsyncStorage.getItem(getStorageKey(userId));
    if (!raw) return DEFAULT_QUICK_ACCESS;
    return normalizeQuickAccess(JSON.parse(raw));
  } catch {
    return DEFAULT_QUICK_ACCESS;
  }
}

export async function saveQuickAccessTabs(tabs: string[], userId?: string | null) {
  const normalized = normalizeQuickAccess(tabs);
  await AsyncStorage.setItem(getStorageKey(userId), JSON.stringify(normalized));
  listeners.forEach((listener) => listener(normalized));
  return normalized;
}

export function subscribeQuickAccess(listener: (tabs: string[]) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// (09/11/2026) Qué accesos aplican a ESTA empresa. Una sola regla para la
// barra de abajo, el menú Más y Configuración: antes Configuración ofrecía
// Hermes o Proyectos en cualquier empresa y al encenderlos no pasaba nada.
export const MORLA_TENANT = '00000000-0000-0000-0000-000000000001';
export const CAMINERO_MOTORS_TENANT = 'b39506c3-27dc-467d-830b-096731b83113';
// Más de 5 + "Mas" no caben: los nombres salen cortados ("Cotizaci…").
export const MAX_QUICK_ACCESS = 5;

// (02/12/2026) El dueño: "la app debe tener los módulos de acuerdo a la
// configuración de la compañía a la que pertenece el usuario". Antes
// Solicitudes de Compra y el Recibo de Pago iban amarrados al uuid de Caminero
// Motors, y MotoPréstamos Caminero Morla (que tiene el módulo) no lo veía.
// Ahora, igual que el menú de la web (Sidebar.jsx): config_empresa.modulos,
// modulos_deshabilitados y la financiera vinculada.
export type EmpresaModulos = {
  modulos?: string[] | null;
  modulos_deshabilitados?: string[] | null;
  financiera_tenant_id?: string | null;
} | null | undefined;

export const tieneModulo = (empresa: EmpresaModulos, modulo: string) =>
  Array.isArray(empresa?.modulos) && empresa!.modulos!.includes(modulo);

/** Apagado para toda la empresa (config_empresa.modulos_deshabilitados). */
export const moduloApagado = (empresa: EmpresaModulos, moduleKey?: string | null) =>
  !!moduleKey && Array.isArray(empresa?.modulos_deshabilitados) && empresa!.modulos_deshabilitados!.includes(moduleKey);

/** Cobra préstamos de OTRA empresa (Caminero → MotoPréstamos): Recibo de Pago. */
export const cobraFinancieraVinculada = (empresa: EmpresaModulos, tenantId?: string | null) =>
  !!empresa?.financiera_tenant_id && empresa.financiera_tenant_id !== tenantId;

export function accesoAplica(name: string, ctx: { tenantId?: string | null; tipoNegocio?: string | null; empresa?: EmpresaModulos }) {
  const opcion = QUICK_ACCESS_OPTIONS.find((o) => o.name === name);
  if (moduloApagado(ctx.empresa, opcion?.moduleKey)) return false;
  // Sin la configuración cargada no se adivina: un recibo equivocado cobra en la caja equivocada.
  if (!ctx.empresa && ['solicitudes', 'recibo-pago-financiera', 'recibo-ingreso'].includes(name)) return false;
  if (name === 'proyectos') return ctx.tipoNegocio === 'aluminio';
  if (name === 'hermes') return ctx.tenantId === MORLA_TENANT;   // prueba solo en Repuestos Morla
  if (name === 'solicitudes') return tieneModulo(ctx.empresa, 'solicitudes_compras');
  if (name === 'recibo-pago-financiera') return cobraFinancieraVinculada(ctx.empresa, ctx.tenantId);
  if (name === 'recibo-ingreso') return !cobraFinancieraVinculada(ctx.empresa, ctx.tenantId);
  return true;
}
