// Aviso en el Inicio de la app: avisos de la campanita sin ver (28/11/2026).
// Los del agente del CRM ("🤖 Contesta tú": un cliente esperando) salen en
// rojo. Solo aparece si hay alguno sin ver; se vuelve a mirar al regresar a
// la app y cada minuto con el Inicio a la vista (igual que PorConfirmarInicio).
import React, { useCallback, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, AppState } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import Feather from '@expo/vector-icons/Feather';
import { useAuthStore } from '@/src/store/useAuthStore';
import { cargarAvisos } from '@/src/lib/avisos';

export default function AvisosInicio() {
  const router = useRouter();
  const { user, tenantId } = useAuthStore();
  const [cuenta, setCuenta] = useState({ total: 0, clientes: 0, ultimo: '' });
  const turno = useRef(0);

  useFocusEffect(useCallback(() => {
    let vivo = true;
    const mirar = () => {
      if (!user?.id || !tenantId) { setCuenta({ total: 0, clientes: 0, ultimo: '' }); return; }
      if (AppState.currentState !== 'active') return;
      const yo = ++turno.current;
      cargarAvisos(60).then((xs) => {
        if (!vivo || yo !== turno.current) return;
        const sinVer = xs.filter((a) => !a.visto_at);
        const clientes = sinVer.filter((a) => a.tipo === 'crm_agente');
        setCuenta({
          total: sinVer.length,
          clientes: clientes.length,
          ultimo: (clientes[0]?.customer_name || clientes[0]?.titulo || sinVer[0]?.titulo || '').slice(0, 60),
        });
      }).catch(() => { /* red despertando: se queda lo que había */ });
    };
    mirar();
    const cada = setInterval(mirar, 60000);
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') mirar(); });
    return () => { vivo = false; clearInterval(cada); app.remove(); };
  }, [user?.id, tenantId]));

  if (!cuenta.total) return null;
  const urgente = cuenta.clientes > 0;
  return (
    <TouchableOpacity onPress={() => router.push('/avisos' as any)} activeOpacity={0.8}
      className={`${urgente ? 'bg-red-600' : 'bg-amber-500'} rounded-xl p-4 mb-4 flex-row items-center`}>
      <Feather name={urgente ? 'message-circle' : 'bell'} size={22} color="#fff" />
      <View className="flex-1 ml-3">
        <Text className="text-white font-black text-base">
          {urgente
            ? `${cuenta.clientes} cliente${cuenta.clientes === 1 ? '' : 's'} esperando respuesta`
            : `${cuenta.total} aviso${cuenta.total === 1 ? '' : 's'} sin ver`}
        </Text>
        <Text className="text-white/90 text-xs" numberOfLines={1}>
          {urgente ? `${cuenta.ultimo ? `${cuenta.ultimo} · ` : ''}Toca para contestarle` : cuenta.ultimo || 'Toca para verlos'}
        </Text>
      </View>
      <Feather name="chevron-right" size={22} color="#fff" />
    </TouchableOpacity>
  );
}
