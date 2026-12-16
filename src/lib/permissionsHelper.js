/**
 * Helper para verificar permisos de acceso a módulos.
 * @param {Object} profile - Objeto de perfil del usuario (contiene role)
 * @param {Array} permissions - Lista de permisos del usuario (user_module_permissions)
 * @param {string} moduleKey - Identificador del módulo (ej: 'ventas', 'inventario')
 * @returns {boolean} - true si tiene acceso
 */
export const canAccess = (profile, permissions, moduleKey) => {
    if (!profile) return false;

    // Admin y Owner tienen acceso total
    if (profile.role === 'admin' || profile.role === 'owner') return true;

    // Si no hay permisos definidos y es vendedor, por defecto denegar (o permitir según política)
    if (!permissions || !Array.isArray(permissions)) return false;

    // Buscar permiso por moduleKey
    const perm = permissions.find(p => p.module_key === moduleKey);

    // El permiso debe existir y tener can_view = true
    return perm ? !!perm.can_view : false;
};

/**
 * Helper para verificar permiso de edición.
 */
export const canEdit = (profile, permissions, moduleKey) => {
    if (!profile) return false;
    if (profile.role === 'admin' || profile.role === 'owner') return true;
    if (!permissions) return false;

    const perm = permissions.find(p => p.module_key === moduleKey);
    return perm ? !!perm.can_edit : false;
};

// ── Tarjetas del Dashboard (08/11/2026) ─────────────────────────────────
// Cada empresa decide qué tarjetas ve cada usuario (Usuarios y Permisos →
// "Dashboard - …"). Ver = la tarjeta; Editar = sus botones (Nuevo, Pagar,
// Editar).
//   · admin / owner: todas, siempre.
//   · manager / gerente: todas MIENTRAS no tenga ninguna casilla de Dashboard
//     guardada (era lo que veían antes); en cuanto se le marca alguna, solo
//     lo marcado.
//   · los demás (cajera, secretaria, vendedor…): solo lo marcado.
export const TARJETAS_DASHBOARD = ['dash-plan', 'dash-compromisos', 'dash-gastos', 'dash-suplidores', 'dash-flujo', 'dash-resumen'];

export function permisosDashboard(profile, permissions) {
    const rol = profile?.role;
    const todo = rol === 'admin' || rol === 'owner'
        || ((rol === 'manager' || rol === 'gerente')
            && !(permissions || []).some((p) => TARJETAS_DASHBOARD.includes(p.module_key)));
    return {
        verTarjeta: (k) => todo || canAccess(profile, permissions, k),
        editarTarjeta: (k) => todo || (canAccess(profile, permissions, k) && canEdit(profile, permissions, k)),
    };
}

export const MODULES = [
    { key: 'dash-plan', label: 'Dashboard - Plan y suscripción' },
    { key: 'dash-compromisos', label: 'Dashboard - Compromisos a pagar (Editar: crear y pagar)' },
    { key: 'dash-gastos', label: 'Dashboard - Gastos diarios (Editar: registrar y corregir gastos)' },
    { key: 'dash-suplidores', label: 'Dashboard - Compromisos suplidores (Editar: pagar)' },
    { key: 'dash-flujo', label: 'Dashboard - Flujo neto del mes, metas y proyección' },
    { key: 'dash-resumen', label: 'Dashboard - Resumen (ventas del día, inventario crítico, clientes, catálogo)' },
    { key: 'vent-proyectos', label: 'Ventanas - Proyectos, medidas, desglose y materiales' },
    { key: 'vent-precios', label: 'Ventanas - Precios (por pie² o unidad, producto que se factura)' },
    { key: 'vent-desglose', label: 'Ventanas - Configuración del desglose (piezas, descuentos, barras)' },
    { key: 'colegio-caja', label: 'Colegio - Caja (cobrar mensualidades y conceptos; anular solo la dirección)' },
    { key: 'colegio-estudiantes', label: 'Colegio - Estudiantes y familias (inscribir, editar, retirar)' },
    { key: 'colegio-reportes', label: 'Colegio - Reportes (deudores, cobros, arqueo, reservas)' },
    { key: 'colegio-notas', label: 'Colegio - Notas y boletines (maestros; plan Educa Total)' },
    { key: 'colegio-tareas', label: 'Colegio - Tareas para la página web (maestros; plan Educa Total)' },
    { key: 'colegio-sitio', label: 'Colegio - Página web: textos, requisitos, portada (dirección; plan Educa Total)' },
    { key: 'colegio-config', label: 'Colegio - Configuración (años, cursos, tarifas, conceptos)' },
    { key: 'ventas', label: 'Ventas' },
    { key: 'luna-vinculos', label: 'Luna: anular o corregir vínculos de caja (supervisor, con Editar)' },
    { key: 'recibo-ingreso', label: 'Recibo de Ingreso' },
    { key: 'compras', label: 'Compras' },
    { key: 'pedidos', label: 'Pedidos' },
    { key: 'solicitudes-compras', label: 'Solicitudes de Compras' },
    { key: 'carta-ruta', label: 'Carta de Ruta' },
    { key: 'documentacion-cliente', label: 'Documentos - Documentación Cliente' },
    { key: 'notas-comentarios', label: 'Documentos - Notas y Comentarios' },
    { key: 'cotizaciones', label: 'Cotizaciones' },
    { key: 'cotizaciones-magna', label: 'Cot. Facturas Magna' },
    { key: 'orden-compra', label: 'Orden de Compra' },
    { key: 'ai-ceo', label: 'MOTOFLOW IA CEO' },
    { key: 'gestion-empresarial', label: 'Gestión Empresarial IA' },
    { key: 'whatsapp-crm', label: 'Sales Hub' },
    { key: 'gps-dashboard', label: 'GPS - Dashboard' },
    { key: 'gps-dispositivos', label: 'GPS - Dispositivos' },
    { key: 'gps-mapa', label: 'GPS - Mapa' },
    { key: 'gps-alertas', label: 'GPS - Alertas' },
    { key: 'gps-financiamiento', label: 'GPS - Financiamiento' },
    { key: 'devoluciones', label: 'Devoluciones' },
    { key: 'pago-suplidores', label: 'Pago a Suplidores' },
    { key: 'cuentas-bancarias', label: 'Cuentas Bancarias' },
    { key: 'pago-comisiones-vendedor', label: 'Pago Comisiones' },
    { key: 'nomina', label: 'Nómina' },
    { key: 'san', label: 'SAN Ahorro Programado' },
    { key: 'mercancias', label: 'Inventario - Mercancías' },
    { key: 'entrada-mercancia', label: 'Entrada Mercancía' },
    { key: 'salida-mercancia', label: 'Salida Mercancía' },
    { key: 'actualizar-ubicacion', label: 'Actualizar Ubicación' },
    { key: 'etiquetas-masivas', label: 'Impresión Etiquetas' },
    { key: 'solicitudes', label: 'Inventario - Solicitudes Agotados' },
    { key: 'reporte-compras', label: 'Reporte de Compras' },
    { key: 'reporte-movimientos', label: 'Reporte - Transacciones de Inventario' },
    { key: 'reporte-transacciones-diarias', label: 'Transacciones Diarias' },
    { key: 'inventario-fisico', label: 'Reporte - Inventario Físico' },
    { key: 'reportes-dgii', label: 'Reportes DGII (606/607/608)' },
    { key: 'libros-contables', label: 'Libros Contables Auxiliares' },
    { key: 'estado-resultados', label: 'Estado de Resultado' },
    { key: 'alertas-gerenciales', label: 'Alertas Gerenciales' },
    { key: 'rentabilidad-diaria', label: 'Rentabilidad Diaria' },
    { key: 'inventario-inteligente', label: 'Inventario Inteligente' },
    { key: 'flujo-caja', label: 'Flujo de Caja' },
    { key: 'cartera-clientes', label: 'Cartera de Clientes' },
    { key: 'recomendador-precios', label: 'Recomendador de Precios' },
    { key: 'clientes', label: 'Catálogo - Clientes' },
    { key: 'suplidores', label: 'Catálogo - Suplidores' },
    { key: 'tipos-producto', label: 'Catálogo - Tipos de Producto' },
    { key: 'marcas', label: 'Catálogo - Marcas' },
    { key: 'modelos', label: 'Catálogo - Modelos' },
    { key: 'ubicaciones', label: 'Catálogo - Ubicaciones' },
    { key: 'usuarios', label: 'Configuración - Usuarios' },
    { key: 'cierre-caja', label: 'Configuración - Cierre de Caja' },
    { key: 'config_sistema', label: 'Configuración - Sistema' },
    { key: 'perfil-empresa', label: 'Configuración - Perfil Empresa' },
    { key: 'comprobantes-fiscales', label: 'Configuración - Comprobantes Fiscales' },
    { key: 'presupuesto-inteligente', label: 'Configuración - Presupuesto Inteligente' },
    { key: 'aprobaciones-compras', label: 'Compras - Aprobaciones (supervisor)' },
    { key: 'grupos-equivalentes', label: 'Catálogo - Productos Equivalentes' },
    { key: 'vendedores', label: 'Catálogo - Vendedores' },
    { key: 'cambio-codigo', label: 'Inventario - Cambio de Código' },
    { key: 'prestamos', label: 'Financiera - Préstamos' },
    { key: 'resumen-cartera', label: 'Financiera - Resumen de Cartera' },
    { key: 'nota-credito', label: 'Financiera - Nota de Crédito (solo gerentes)' },
    { key: 'gestion-cobro', label: 'Financiera - Gestión de Cobro' },
    { key: 'cuentas-incobrables', label: 'Financiera - Cuentas Incobrables' },
    { key: 'otras-transacciones', label: 'Financiera - Otras Transacciones' },
    { key: 'historico-cliente', label: 'Financiera - Histórico de Cliente' },
    { key: 'lista-chasis-prestamos', label: 'Financiera - Lista de Chasis en Préstamos' },
    { key: 'intereses-cobrados', label: 'Financiera - Interés Cobrado o Acreditado' },
];
