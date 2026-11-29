// ============================================================
// Avisos — lo que llegó a la campanita, también en el teléfono (28/11/2026)
// ------------------------------------------------------------
// El dueño: "llega la notificación al móvil, abro la app y no la veo en
// ningún lado (la queja del cliente, que atienda por WhatsApp)". Aquí se ven
// todos los avisos de la persona en la empresa activa; los del agente del CRM
// ("🤖 Contesta tú") traen el botón para abrir el chat del cliente.
// Al tocar la notificación del teléfono se abre esta pantalla.
// ============================================================
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import Feather from '@expo/vector-icons/Feather';
import { Aviso, NOMBRE_RED, cargarAvisos, cuando, marcarVistos, numeroWhatsApp } from '@/src/lib/avisos';

// Meta Business Suite: ahí se contestan Instagram y Messenger de la tienda.
const BANDEJA_META = 'https://business.facebook.com/latest/inbox/all';

function sugerenciaDe(mensaje: string | null): string {
  const m = /«([^»]+)»/.exec(String(mensaje || ''));
  return m ? m[1].trim() : '';
}
function textoLimpio(mensaje: string | null): string {
  return String(mensaje || '').replace(/\s*Ábrelo en el Sales Hub\.?\s*$/i, '').trim();
}

export default function AvisosScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [loading, setLoading] = useState(true);
  const [refrescando, setRefrescando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setAvisos(await cargarAvisos(80));
    } catch (e: any) {
      Alert.alert('No se pudieron cargar los avisos', e?.message || 'Intenta de nuevo.');
    } finally {
      setLoading(false);
      setRefrescando(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { cargar(); }, [cargar]));

  const visto = async (ids: string[]) => {
    const quedan = ids.filter((id) => avisos.find((a) => a.id === id && !a.visto_at));
    if (!quedan.length) return;
    // Se pinta al momento; si el servidor falla, se recarga como estaba.
    const ahora = new Date().toISOString();
    setAvisos((xs) => xs.map((a) => (quedan.includes(a.id) ? { ...a, visto_at: ahora } : a)));
    try { await marcarVistos(quedan); } catch { cargar(); }
  };

  const responder = async (a: Aviso) => {
    visto([a.id]);
    const nombre = a.customer_name || 'el cliente';
    try {
      if (a.platform === 'whatsapp') {
        const num = numeroWhatsApp(a);
        if (num) { await Linking.openURL(`https://wa.me/${num}`); return; }
        // Sin número (WhatsApp solo dio un id interno): se busca el chat por el nombre.
        await Clipboard.setStringAsync(nombre);
        Alert.alert('Búscalo por el nombre', `WhatsApp no dio el número de ${nombre}. Copié el nombre: búscalo en los chats.`, [
          { text: 'Abrir WhatsApp', onPress: () => Linking.openURL('whatsapp://send').catch(() => {}) },
          { text: 'Cerrar', style: 'cancel' },
        ]);
        return;
      }
      // (29/11/2026) TikTok: la bandeja de mensajes (abre la app si está instalada).
      await Linking.openURL(a.platform === 'tiktok' ? 'https://www.tiktok.com/messages' : BANDEJA_META);
    } catch {
      Alert.alert('No se pudo abrir', `Abre ${NOMBRE_RED[a.platform || ''] || 'la app'} y busca a ${nombre}.`);
    }
  };

  const copiarSugerencia = async (texto: string) => {
    await Clipboard.setStringAsync(texto);
    Alert.alert('Copiada', 'Revísala antes de mandarla: el agente no la envió por algo.');
  };

  const sinVer = avisos.filter((a) => !a.visto_at);

  const tarjeta = (a: Aviso) => {
    const esAgente = a.tipo === 'crm_agente' && !!a.conversation_id;
    const red = NOMBRE_RED[a.platform || ''] || '';
    const sugerencia = esAgente ? sugerenciaDe(a.mensaje) : '';
    const nuevo = !a.visto_at;
    return (
      <View key={a.id} className={`rounded-xl p-3 mb-3 border ${nuevo ? 'bg-white border-amber-300' : 'bg-gray-50 border-gray-200'}`}>
        <TouchableOpacity activeOpacity={0.7} onPress={() => visto([a.id])}>
          <View className="flex-row items-start">
            {nuevo && <View className="w-2 h-2 rounded-full bg-amber-500 mt-2 mr-2" />}
            <View className="flex-1 min-w-0">
              <Text className={`text-base ${nuevo ? 'font-black text-gray-950' : 'font-bold text-gray-700'}`}>{a.titulo || 'Aviso'}</Text>
              <Text className="text-xs text-gray-500 mb-1">
                {cuando(a.created_at)}{esAgente && red ? ` · ${red}` : ''}{esAgente && a.customer_name ? ` · ${a.customer_name}` : ''}
              </Text>
              {!!a.mensaje && <Text className="text-sm text-gray-800">{textoLimpio(a.mensaje)}</Text>}
            </View>
          </View>
        </TouchableOpacity>
        {esAgente && (
          <View className="flex-row mt-3">
            <TouchableOpacity onPress={() => responder(a)} activeOpacity={0.8}
              className={`flex-1 flex-row items-center justify-center rounded-lg py-3 ${a.platform === 'whatsapp' ? 'bg-green-600' : 'bg-blue-600'}`}>
              <Feather name="message-circle" size={18} color="#fff" />
              <Text className="text-white font-black ml-2">Responder{red ? ` por ${red}` : ''}</Text>
            </TouchableOpacity>
            {!!sugerencia && (
              <TouchableOpacity onPress={() => copiarSugerencia(sugerencia)} activeOpacity={0.8}
                className="ml-2 flex-row items-center justify-center rounded-lg py-3 px-3 bg-gray-200">
                <Feather name="copy" size={16} color="#111827" />
                <Text className="text-gray-900 font-bold ml-1">Sugerencia</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <View className="flex-1 bg-gray-50" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center px-4 py-3 bg-white border-b border-gray-200">
        <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} className="pr-3 py-1">
          <Feather name="arrow-left" size={22} color="#111827" />
        </TouchableOpacity>
        <View className="flex-1">
          <Text className="text-lg font-black text-gray-950">Avisos</Text>
          <Text className="text-xs text-gray-500">{sinVer.length ? `${sinVer.length} sin ver` : 'Todo visto'}</Text>
        </View>
        {sinVer.length > 0 && (
          <TouchableOpacity onPress={() => visto(sinVer.map((a) => a.id))} className="px-3 py-2 rounded-lg bg-gray-100">
            <Text className="text-xs font-bold text-gray-800">Marcar vistos</Text>
          </TouchableOpacity>
        )}
      </View>
      {loading ? (
        <View className="flex-1 items-center justify-center"><ActivityIndicator size="large" color="#1d4ed8" /></View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 30 + insets.bottom }}
          refreshControl={<RefreshControl refreshing={refrescando} onRefresh={() => { setRefrescando(true); cargar(); }} />}
        >
          {avisos.length === 0
            ? <Text className="text-center text-gray-500 mt-10">No tienes avisos.</Text>
            : avisos.map(tarjeta)}
        </ScrollView>
      )}
    </View>
  );
}
