import React, { useCallback, useEffect, useState } from 'react';
import { Alert, View, Text, TouchableOpacity, ScrollView } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useAuthStore } from '@/src/store/useAuthStore';
import { Bot, LogOut, Settings, PackageOpen, MapPin, Barcode, FileText, Boxes, Printer, Receipt, ClipboardList, Pin, PinOff, Users, Repeat, Calculator, GraduationCap, Bell, HandCoins } from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { canAccessModule } from '@/src/services/permissions';
import { supabase } from '@/src/supabase/client';
import { hoyRD } from '@/src/lib/seguimientos';
import { MAX_QUICK_ACCESS, accesoAplica, cobraFinancieraVinculada, moduloApagado, tieneModulo, getQuickAccessTabs, saveQuickAccessTabs, subscribeQuickAccess } from '@/src/services/quickAccess';

// De dónde salió el JavaScript que se está ejecutando. En desarrollo
// expo-updates está apagado y no hay nada que decir; en una app instalada
// distingue el código que vino en el APK del que se bajó después, que es
// justo lo que hay que saber para responder "¿ya tiene el arreglo?".
const describirJs = () => {
  if (!Updates.isEnabled) return 'JavaScript en desarrollo';
  if (Updates.isEmbeddedLaunch) return `Sin actualizar · runtime ${Updates.runtimeVersion || '—'}`;
  const id = Updates.updateId ? Updates.updateId.slice(0, 8) : '—';
  return `Actualizado · ${id} · runtime ${Updates.runtimeVersion || '—'}`;
};

export default function MasScreen() {
  const { signOut, user, tenantId, profile, permissions, empresa } = useAuthStore();
  const router = useRouter();
  // Recibo de Pago = cobra los préstamos de la financiera vinculada (Caminero).
  const isCamineroMotors = cobraFinancieraVinculada(empresa, tenantId);
  const [quickTabs, setQuickTabs] = useState<string[]>([]);
  const descripcionJs = describirJs();
  // (12/11/2026) Seguimientos del CRM: clientes a los que se les dio precio y
  // no volvieron a escribir. Solo tiendas (repuestos / dealer). El número de
  // los que tocan hoy sale al lado del nombre.
  const tipo = empresa?.tipo_negocio || 'repuestos';
  const conSeguimientos = tipo === 'repuestos' || tipo === 'dealer';
  const [segPendientes, setSegPendientes] = useState(0);
  useEffect(() => {
    if (!conSeguimientos || !tenantId) return;
    let vivo = true;
    supabase.from('crm_seguimiento').select('id', { count: 'exact', head: true })
      .eq('estado', 'precio_enviado').lte('fecha_seguimiento', hoyRD())
      .then(({ count }) => { if (vivo) setSegPendientes(count || 0); });
    return () => { vivo = false; };
  }, [conSeguimientos, tenantId]);

  // (01/12/2026) Gestión de Cobro: sale si el usuario tiene alguna financiera
  // (aunque ahora esté en el dealer; la pantalla trae su propio selector).
  const puedeCobro = canAccessModule(profile, permissions, 'gestion-cobro');
  const [conCobro, setConCobro] = useState(false);
  const [enfoque, setEnfoque] = useState(0);
  useFocusEffect(useCallback(() => { setEnfoque((n) => n + 1); }, []));
  useEffect(() => {
    if (!puedeCobro || !user?.id) { setConCobro(false); return; }
    let vivo = true;
    // Si falla (sin señal) se deja como estaba; se vuelve a mirar al entrar a Más.
    supabase.rpc('cobro_movil_empresas').then(({ data, error }) => { if (vivo && !error) setConCobro((data || []).length > 0); });
    return () => { vivo = false; };
  }, [puedeCobro, user?.id, tenantId, enfoque]);

  useEffect(() => {
    let mounted = true;
    getQuickAccessTabs(user?.id).then((tabs) => {
      if (mounted) setQuickTabs(tabs);
    });
    const unsubscribe = subscribeQuickAccess((tabs) => setQuickTabs(tabs));
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [user?.id]);

  const menuItems = [
    // (09/11/2026) Ventanas y aluminio: proyectos y medidas en la obra.
    ...(empresa?.tipo_negocio === 'aluminio'
      ? [{ title: 'Proyectos', icon: ClipboardList, route: '/(tabs)/proyectos', color: '#1d4ed8', moduleKey: 'vent-proyectos', quickName: 'proyectos' }]
      : []),
    // Hermes primero: es lo que se abre a diario. moduleKey propio para
    // que se pueda quitar por permisos como cualquier otro modulo.
    // (28/11/2026) Avisos de la campanita: para todos (cada quien ve los suyos).
    { title: 'Avisos', icon: Bell, route: '/avisos', color: '#dc2626', moduleKey: '', clave: 'avisos' },
    { title: 'Hermes', icon: Bot, route: '/hermes', color: '#059669', moduleKey: 'hermes-chat', quickName: 'hermes' },
    ...(conSeguimientos
      ? [{ title: segPendientes > 0 ? `Seguimientos (${segPendientes})` : 'Seguimientos', icon: Repeat, route: '/seguimientos', color: '#059669', moduleKey: 'clientes' }]
      : []),
    // (12/11/2026) Ayudante contable: ITBIS estimado y compromisos con la DGII.
    // Mismo permiso que Reportes DGII en la web.
    { title: 'Mi Contabilidad', icon: Calculator, route: '/contabilidad', color: '#1d4ed8', moduleKey: 'reportes-dgii' },
    { title: 'Comprobantes de gastos', icon: Receipt, route: '/comprobantes', color: '#0f766e', moduleKey: 'reportes-dgii', clave: 'comprobantes-gastos' },
    ...(conCobro
      ? [{ title: 'Gestión de Cobro', icon: HandCoins, route: '/cobro', color: '#b91c1c', moduleKey: 'gestion-cobro' }]
      : []),
    { title: 'Scanner', icon: Barcode, route: '/(tabs)/scanner', color: '#8b5cf6', moduleKey: 'scanner', quickName: 'scanner' },
    {
      title: isCamineroMotors ? 'Recibo de Pago' : 'Recibo de Ingreso',
      icon: Receipt,
      route: isCamineroMotors ? '/(tabs)/recibo-pago-financiera' : '/(tabs)/recibo-ingreso',
      color: '#1d4ed8',
      moduleKey: 'recibo-ingreso',
      quickName: isCamineroMotors ? 'recibo-pago-financiera' : 'recibo-ingreso',
    },
    ...(tieneModulo(empresa, 'solicitudes_compras')
      ? [{ title: 'Solicitudes de Compra', icon: ClipboardList, route: '/(tabs)/solicitudes', color: '#1d4ed8', moduleKey: 'solicitudes-compras', quickName: 'solicitudes' }]
      : []),
    { title: 'Orden de Compra', icon: FileText, route: '/(tabs)/orden-compra', color: '#1f2937', moduleKey: 'orden-compra', quickName: 'orden-compra' },
    { title: 'Ubicacion de Productos', icon: MapPin, route: '/(tabs)/ubicacion', color: '#10b981', moduleKey: 'actualizar-ubicacion', quickName: 'ubicacion' },
    { title: 'Actualizar Existencia', icon: Boxes, route: '/(tabs)/existencia', color: '#b45309', moduleKey: 'actualizar-existencia', quickName: 'existencia' },
    { title: 'Recepcion de Mercancia', icon: PackageOpen, route: '/recepcion', color: '#f59e0b', moduleKey: 'recepcion-mercancia' },
    { title: 'Impresora Bluetooth', icon: Printer, route: '/(tabs)/impresora', color: '#0ea5e9', moduleKey: 'impresora-bluetooth', quickName: 'impresora' },
    { title: 'Configuracion', icon: Settings, route: '/(tabs)/configuracion', color: '#6b7280', moduleKey: 'configuracion', quickName: 'configuracion' },
    // Solo admin/owner: no existe permiso 'usuarios' para vendedores, así
    // que canAccessModule lo deja pasar únicamente a full-access roles.
    { title: 'Usuarios', icon: Users, route: '/usuarios', color: '#7c3aed', moduleKey: 'usuarios' },
    // (20/11/2026) Guías paso a paso de la app: para todos.
    { title: 'Guías de la app', icon: GraduationCap, route: '/guias', color: '#1d4ed8', moduleKey: '', clave: 'guias' },
  ].filter((item) => !moduloApagado(empresa, item.moduleKey)
    && (!item.moduleKey || canAccessModule(profile, permissions, item.moduleKey))
    && (!item.quickName || accesoAplica(item.quickName, { tenantId, tipoNegocio: empresa?.tipo_negocio, empresa })));

  const roleLabel = profile?.role === 'admin'
    ? 'Administrador'
    : profile?.role === 'owner'
      ? 'Propietario'
      : profile?.role || 'Empleado';

  const toggleQuickAccess = async (name: string) => {
    const exists = quickTabs.includes(name);
    const fijos = quickTabs.filter((t) => accesoAplica(t, { tenantId, tipoNegocio: empresa?.tipo_negocio, empresa }));
    if (!exists && fijos.length >= MAX_QUICK_ACCESS) {
      Alert.alert('Barra llena', `Abajo caben ${MAX_QUICK_ACCESS} accesos. Quita uno para fijar este.`);
      return;
    }
    const next = exists ? quickTabs.filter((tab) => tab !== name) : [...quickTabs, name];
    const saved = await saveQuickAccessTabs(next, user?.id);
    setQuickTabs(saved);
  };

  return (
    <ScrollView className="flex-1 bg-gray-50">
      <View className="bg-white p-6 border-b border-gray-200 mb-4 items-center">
        <View className="bg-brand w-20 h-20 rounded-full items-center justify-center mb-3">
          <Text className="text-white text-2xl font-bold">{user?.email?.charAt(0).toUpperCase() || 'U'}</Text>
        </View>
        <Text className="text-xl font-bold text-gray-900">{profile?.nombre_completo || profile?.full_name || user?.email}</Text>
        <Text className="text-gray-500 mt-1">{roleLabel}</Text>
      </View>

      <View className="bg-white border-y border-gray-200">
        {menuItems.map((item, index) => {
          const Icon = item.icon;
          const isPinned = item.quickName ? quickTabs.includes(item.quickName) : false;
          return (
            <View
              key={(item as any).clave || item.moduleKey}
              className={`flex-row items-center p-4 ${index !== menuItems.length - 1 ? 'border-b border-gray-100' : ''}`}
            >
              <TouchableOpacity
                className="flex-row items-center flex-1"
                onPress={() => item.route && router.push(item.route as any)}
              >
                <View className="p-2 rounded-lg mr-3" style={{ backgroundColor: `${item.color}20` }}>
                  <Icon color={item.color} size={24} />
                </View>
                <Text className="flex-1 text-base text-gray-800 font-medium">{item.title}</Text>
              </TouchableOpacity>
              {item.quickName ? (
                <TouchableOpacity
                  className={`ml-3 flex-row items-center rounded-full px-3 py-2 ${isPinned ? 'bg-blue-50' : 'bg-slate-100'}`}
                  onPress={() => toggleQuickAccess(item.quickName)}
                >
                  {isPinned ? <PinOff color="#1d4ed8" size={15} /> : <Pin color="#475569" size={15} />}
                  <Text className={`text-xs font-black ml-1 ${isPinned ? 'text-blue-700' : 'text-slate-600'}`}>
                    {isPinned ? 'Quitar' : 'Fijar abajo'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })}
      </View>

      <TouchableOpacity
        className="mt-6 bg-white border-y border-gray-200 p-4 flex-row items-center justify-center"
        onPress={signOut}
      >
        <LogOut color="#ef4444" size={20} className="mr-2" />
        <Text className="text-accent-red text-lg font-bold">Cerrar Sesion</Text>
      </TouchableOpacity>

      {/* (20/11/2026) Google Play: quien puede crear cuenta en la app tiene que
          poder borrarla desde la app. Para todos los usuarios. */}
      <TouchableOpacity className="mt-4 items-center py-2" onPress={() => router.push('/eliminar-cuenta' as never)}>
        <Text className="text-gray-500 text-sm underline">Eliminar mi cuenta</Text>
      </TouchableOpacity>

      {/* ── QUÉ VERSIÓN ESTÁ CORRIENDO DE VERDAD ──────────────────────
          Antes aquí decía "v1.0.0" escrito a mano, así que decía lo mismo
          en todas las versiones. Cuando hubo que averiguar si el teléfono
          tenía o no un arreglo, esta línea no sirvió de nada y hubo que
          deducirlo cruzando builds con commits.
          Ahora sale de la propia app: la versión, y si el JavaScript es el
          que vino en la instalación o una actualización bajada después. */}
      <Text className="text-center text-gray-400 mt-8 mb-1">
        Motoflow Mobile v{Constants.expoConfig?.version || '—'}
      </Text>
      <Text className="text-center text-gray-300 text-[11px] mb-4">{descripcionJs}</Text>
    </ScrollView>
  );
}
