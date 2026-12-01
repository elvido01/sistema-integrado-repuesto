// ============================================================
// Gestión de Cobro en el teléfono (01/12/2026)
// ------------------------------------------------------------
// El dueño: "una versión del módulo Gestión de Cobro, para darle seguimiento
// a los clientes que tienen que pagar y enviarles los mensajes después de los
// primeros 3 días de atraso". Mismos casos, montos y pestañas que la web.
// La financiera se escoge AQUÍ y no mueve la empresa activa (que movería
// también la web). Todo pasa por sql/gestion_cobro_movil.sql.
// ============================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, FlatList, KeyboardAvoidingView, Linking, Modal, Platform, RefreshControl, ScrollView,
  Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Feather from '@expo/vector-icons/Feather';
import { supabase } from '@/src/supabase/client';
import {
  CasoCobro, PESTANAS, Pestana, TIPO_GESTION, coincide, diaRD, dinero, enPestana, estadoCobro, fechaDMY,
  mensajeDeCobro, prioridad, proximosDias, resumen, telefonoWhatsApp,
} from '@/src/lib/cobro';

type Empresa = { tenant_id: string; nombre: string; activa: boolean };
type Accion = 'promesa_pago' | 'llamada' | 'nota' | 'mandado_buscar';

const CLAVE_EMPRESA = 'motoflow.cobro.empresa';
const COLOR_ESTADO: Record<string, string> = {
  'Promesa para hoy': 'bg-amber-100 text-amber-800', 'Promesa futura': 'bg-blue-100 text-blue-800',
  'Promesa vencida': 'bg-red-100 text-red-800', 'Mandado a buscar': 'bg-violet-100 text-violet-800',
  Robado: 'bg-slate-800 text-white', Moroso: 'bg-orange-100 text-orange-800',
  Respondio: 'bg-emerald-100 text-emerald-800', 'Recordatorio 3 dias': 'bg-cyan-100 text-cyan-800',
};
const COLOR_PRIORIDAD: Record<string, string> = { Alta: 'text-red-600', Media: 'text-amber-600', Baja: 'text-emerald-600' };
const TITULO_ACCION: Record<Accion, string> = {
  promesa_pago: 'Promesa de pago', llamada: 'Llamada: ¿qué dijo?', nota: 'Nota', mandado_buscar: 'Mandar a buscar',
};

export default function CobroScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [empresas, setEmpresas] = useState<Empresa[] | null>(null);
  const [empresa, setEmpresa] = useState<string | null>(null);
  const [casos, setCasos] = useState<CasoCobro[]>([]);
  const [hoy, setHoy] = useState('');
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [error, setError] = useState('');
  const [pestana, setPestana] = useState<Pestana>('todos');
  const [busca, setBusca] = useState('');
  const [abierto, setAbierto] = useState<string | null>(null);
  const [accion, setAccion] = useState<{ caso: CasoCobro; tipo: Accion; tenant: string } | null>(null);
  const [nota, setNota] = useState('');
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState('');
  const [guardando, setGuardando] = useState(false);
  // Si cambian de financiera mientras carga la anterior, la respuesta vieja se descarta.
  const pedido = useRef(0);
  const ocupado = useRef(false);

  const cargarEmpresas = useCallback(async () => {
    setError('');
    const { data, error: e } = await supabase.rpc('cobro_movil_empresas');
    if (e) { setError(e.message); setCargando(false); setRefrescando(false); return; }
    const lista = (data || []) as Empresa[];
    setEmpresas(lista);
    if (!lista.length) { setCargando(false); setRefrescando(false); return; }
    let guardada: string | null = null;
    try { guardada = await AsyncStorage.getItem(CLAVE_EMPRESA); } catch { /* se usa la primera */ }
    setEmpresa((actual) => {
      const quiere = actual || (lista.find((x) => x.activa)?.tenant_id) || guardada;
      return lista.some((x) => x.tenant_id === quiere) ? (quiere as string) : lista[0].tenant_id;
    });
  }, []);

  const cargar = useCallback(async (t: string) => {
    const n = ++pedido.current;
    const { data, error: e } = await supabase.rpc('cobro_movil_lista', { p_tenant: t });
    if (n !== pedido.current) return;
    if (e) setError(e.message);
    else {
      setError('');
      setHoy((data as any)?.hoy || '');
      setCasos(((data as any)?.casos || []) as CasoCobro[]);
    }
    setCargando(false);
    setRefrescando(false);
  }, []);

  useEffect(() => { cargarEmpresas(); }, [cargarEmpresas]);
  useEffect(() => { if (empresa) cargar(empresa); }, [empresa, cargar]);

  const escogerEmpresa = (t: string) => {
    if (t === empresa) return;
    setCasos([]); setAbierto(null); setCargando(true); setEmpresa(t);
    AsyncStorage.setItem(CLAVE_EMPRESA, t).catch(() => {});
  };

  const refrescar = () => {
    setRefrescando(true);
    if (empresa) cargar(empresa); else cargarEmpresas();
  };

  const cuenta = useMemo(() => Object.fromEntries(
    PESTANAS.map((p) => [p.key, casos.filter((c) => enPestana(c, p.key, hoy)).length]),
  ) as Record<Pestana, number>, [casos, hoy]);
  const tot = useMemo(() => resumen(casos), [casos]);
  const visibles = useMemo(
    () => casos.filter((c) => enPestana(c, pestana, hoy) && coincide(c, busca)),
    [casos, pestana, busca, hoy],
  );

  const registrar = async (t: string, c: CasoCobro, tipo: string, extra: { nota?: string; fecha?: string; monto?: number | null; cuota?: string | null }) => {
    const { error: e } = await supabase.rpc('cobro_movil_registrar', {
      p_tenant: t, p_prestamo_id: c.prestamo_id, p_tipo: tipo,
      p_nota: extra.nota || null, p_fecha: extra.fecha || null, p_monto: extra.monto ?? null, p_cuota_id: extra.cuota || null,
    });
    if (e) { Alert.alert('No se pudo guardar', e.message); return false; }
    // Si ya se cambió de financiera, no se recarga la que no se está viendo.
    if (t === empresaRef.current) cargar(t);
    return true;
  };
  const empresaRef = useRef<string | null>(null);
  useEffect(() => { empresaRef.current = empresa; }, [empresa]);

  // Al volver a la app se recarga: montos y fechas de ayer no sirven hoy.
  const ultimaCarga = useRef(0);
  useEffect(() => { ultimaCarga.current = Date.now(); }, [casos]);
  useEffect(() => {
    const s = AppState.addEventListener('change', (e) => {
      if (e === 'active' && empresaRef.current && Date.now() - ultimaCarga.current > 5 * 60000) cargar(empresaRef.current);
    });
    return () => s.remove();
  }, [cargar]);

  // El mensaje se abre escrito en WhatsApp; se anota solo si dice que lo envió.
  const escribir = async (c: CasoCobro) => {
    const tel = telefonoWhatsApp(c.telefono);
    if (!tel || !empresa) { Alert.alert('Sin teléfono', 'Este cliente no tiene un número válido. Corrígelo en Clientes.'); return; }
    const t = empresa;
    const texto = mensajeDeCobro(c);
    try { await Linking.openURL(`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`); }
    catch { Alert.alert('No se pudo abrir WhatsApp', 'Revisa que esté instalado en este teléfono.'); return; }
    Alert.alert('¿Le enviaste el mensaje?', `${c.nombre || 'Cliente'} · ${dinero(c.monto)}`, [
      { text: 'No', style: 'cancel' },
      {
        text: 'Sí, enviado',
        // Sin candado: el aviso se toca una sola vez, y no se puede perder un
        // mensaje que la persona dice que envió porque otro se esté guardando.
        onPress: () => { registrar(t, c, 'mensaje_enviado', { nota: texto, cuota: c.recordatorio ? c.cuota_id : null }); },
      },
    ], { cancelable: false });
  };

  const llamar = async (c: CasoCobro) => {
    const tel = telefonoWhatsApp(c.telefono);
    const crudo = String(c.telefono || '').replace(/[^\d+]/g, '');
    if (!tel && crudo.length < 7) { Alert.alert('Sin teléfono', 'Este cliente no tiene un número válido.'); return; }
    try { await Linking.openURL(`tel:${tel ? `+${tel}` : crudo}`); } catch { Alert.alert('No se pudo llamar', `Marca: ${c.telefono}`); }
  };

  const abrirAccion = (caso: CasoCobro, tipo: Accion) => {
    if (!empresa) return;
    setNota(''); setMonto(''); setFecha('');
    setAccion({ caso, tipo, tenant: empresa });
  };

  const guardarAccion = async () => {
    if (!accion || ocupado.current) return;
    const { caso, tipo, tenant } = accion;
    const conFecha = tipo === 'promesa_pago' || tipo === 'mandado_buscar';
    if (conFecha && !fecha) { Alert.alert('Escoge la fecha', 'Toca el día.'); return; }
    if (!conFecha && !nota.trim()) { Alert.alert('Escribe la nota'); return; }
    const m = tipo === 'promesa_pago' && monto.trim() ? Number(monto.replace(/,/g, '')) : null;
    if (m !== null && !(m > 0)) { Alert.alert('Monto inválido', 'Escribe solo números, o déjalo vacío.'); return; }
    ocupado.current = true;
    setGuardando(true);
    try { if (await registrar(tenant, caso, tipo, { nota: nota.trim(), fecha, monto: m })) setAccion(null); }
    finally { ocupado.current = false; setGuardando(false); }
  };

  const tarjeta = ({ item: c }: { item: CasoCobro }) => {
    const estado = estadoCobro(c, hoy);
    const color = COLOR_ESTADO[estado] || 'bg-amber-100 text-amber-800';
    const clave = `${c.prestamo_id}-${c.cuota_id || ''}`;
    const ver = abierto === clave;
    const ult = diaRD(c.ultimo_mensaje);
    const boton = (icono: any, texto: string, onPress: () => void) => (
      <TouchableOpacity onPress={onPress} className="flex-row items-center bg-gray-100 rounded-lg px-3 py-2 mr-2 mb-2">
        <Feather name={icono} size={15} color="#374151" />
        <Text className="text-gray-700 font-semibold text-[13px] ml-1.5">{texto}</Text>
      </TouchableOpacity>
    );
    return (
      <View className="bg-white border border-gray-200 rounded-xl p-3 mb-3">
        <TouchableOpacity activeOpacity={0.7} onPress={() => setAbierto(ver ? null : clave)}>
          <View className="flex-row items-start">
            <View className="flex-1 mr-2">
              <Text className="text-base font-bold text-gray-900" numberOfLines={2}>{c.nombre || 'Cliente'}</Text>
              <Text className="text-xs text-gray-500">{c.numero}{c.garantia ? ` · ${c.garantia}` : ''}</Text>
            </View>
            <View className="items-end">
              <Text className="text-base font-black text-red-600">{dinero(c.monto)}</Text>
              <Text className={`text-xs font-bold ${COLOR_PRIORIDAD[prioridad(c)]}`}>{c.dias} días</Text>
            </View>
          </View>
          <View className="flex-row flex-wrap items-center mt-1.5">
            <Text className={`text-[11px] font-bold rounded-full px-2 py-0.5 mr-2 overflow-hidden ${color}`}>{estado}</Text>
            {c.promesa?.fecha ? <Text className="text-[11px] text-gray-600 mr-2">Promesa {fechaDMY(c.promesa.fecha)}</Text> : null}
            <Text className="text-[11px] text-gray-500">
              {ult ? `Último mensaje ${fechaDMY(ult)}` : 'Sin mensajes'}
              {c.ultimo_pago ? ` · Pagó ${dinero(c.ultimo_pago.monto)} el ${fechaDMY(c.ultimo_pago.fecha)}` : ''}
            </Text>
          </View>
        </TouchableOpacity>

        <View className="flex-row mt-2.5">
          <TouchableOpacity onPress={() => escribir(c)} disabled={!telefonoWhatsApp(c.telefono)}
            className={`flex-1 flex-row items-center justify-center rounded-lg py-2.5 mr-2 ${telefonoWhatsApp(c.telefono) ? 'bg-emerald-600' : 'bg-gray-300'}`}>
            <Feather name="message-circle" size={17} color="#fff" />
            <Text className="text-white font-bold ml-2">{telefonoWhatsApp(c.telefono) ? 'Escribirle' : 'Sin teléfono'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => abrirAccion(c, 'promesa_pago')} className="flex-row items-center bg-blue-50 border border-blue-200 rounded-lg px-3 mr-2">
            <Feather name="calendar" size={16} color="#1d4ed8" />
            <Text className="text-blue-700 font-bold ml-1.5">Promesa</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setAbierto(ver ? null : clave)} className="items-center justify-center bg-gray-100 rounded-lg px-3">
            <Feather name={ver ? 'chevron-up' : 'chevron-down'} size={18} color="#374151" />
          </TouchableOpacity>
        </View>

        {ver && (
          <View className="mt-3 pt-3 border-t border-gray-100">
            <View className="flex-row flex-wrap">
              {boton('phone', 'Llamar', () => llamar(c))}
              {boton('phone-call', 'Anotar llamada', () => abrirAccion(c, 'llamada'))}
              {boton('edit-3', 'Nota', () => abrirAccion(c, 'nota'))}
              {boton('map-pin', 'Mandar a buscar', () => abrirAccion(c, 'mandado_buscar'))}
            </View>
            <Text className="text-xs text-gray-600">Tel: {c.telefono || '-'}{c.cedula ? ` · Céd: ${c.cedula}` : ''}</Text>
            {c.direccion ? <Text className="text-xs text-gray-600">{c.direccion}</Text> : null}
            <Text className="text-[11px] font-black text-gray-500 uppercase mt-2 mb-1">Historial</Text>
            {c.gestiones.length === 0 ? <Text className="text-xs text-gray-400">Todavía no hay gestiones.</Text> : c.gestiones.map((g) => (
              <View key={g.id} className="mb-1.5">
                <Text className="text-xs text-gray-800">
                  <Text className="font-bold">{fechaDMY(diaRD(g.fecha))} · {TIPO_GESTION[g.tipo] || g.tipo}</Text>
                  {g.fecha_promesa ? ` para el ${fechaDMY(g.fecha_promesa)}` : ''}
                  {g.monto_promesa ? ` · ${dinero(g.monto_promesa)}` : ''}
                  {g.tipo === 'promesa_pago' && g.estado !== 'pendiente' ? ` · ${g.estado}` : ''}
                </Text>
                {g.nota && g.tipo !== 'mensaje_enviado' ? <Text className="text-xs text-gray-600">{g.nota}</Text> : null}
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  const conFecha = accion?.tipo === 'promesa_pago' || accion?.tipo === 'mandado_buscar';

  return (
    <View className="flex-1 bg-gray-50" style={{ paddingTop: insets.top }}>
      <View className="bg-white px-4 py-3 flex-row items-center border-b border-gray-200">
        <TouchableOpacity onPress={() => router.back()} className="p-1 mr-2">
          <Feather name="arrow-left" color="#111827" size={24} />
        </TouchableOpacity>
        <Text className="text-lg font-bold text-gray-900 flex-1">Gestión de Cobro</Text>
        <TouchableOpacity onPress={refrescar} className="p-1"><Feather name="refresh-cw" color="#1d4ed8" size={20} /></TouchableOpacity>
      </View>

      {empresas && empresas.length > 1 && (
        <View className="bg-white border-b border-gray-200">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 8 }}>
            {empresas.map((e) => (
              <TouchableOpacity key={e.tenant_id} onPress={() => escogerEmpresa(e.tenant_id)}
                className={`rounded-full px-3 py-1.5 mr-2 ${e.tenant_id === empresa ? 'bg-blue-700' : 'bg-gray-100'}`}>
                <Text numberOfLines={1} style={{ maxWidth: 210 }}
                  className={`text-xs font-bold ${e.tenant_id === empresa ? 'text-white' : 'text-gray-700'}`}>{e.nombre}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {cargando ? (
        <View className="flex-1 items-center justify-center"><ActivityIndicator size="large" color="#1d4ed8" /></View>
      ) : empresas && empresas.length === 0 ? (
        <View className="flex-1 items-center justify-center p-8">
          <Text className="text-gray-600 text-center">No tienes ninguna financiera con Gestión de Cobro. El permiso se da en Usuarios y Permisos.</Text>
        </View>
      ) : (
        <FlatList
          data={visibles}
          keyExtractor={(c) => `${c.prestamo_id}-${c.cuota_id || ''}`}
          renderItem={tarjeta}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 12, paddingBottom: insets.bottom + 24 }}
          refreshControl={<RefreshControl refreshing={refrescando} onRefresh={refrescar} />}
          ListHeaderComponent={(
            <View>
              {error ? (
                <TouchableOpacity onPress={refrescar} className="bg-red-50 border border-red-200 rounded-xl p-3 mb-3">
                  <Text className="text-red-700 text-sm">No se pudo cargar: {error}. Toca para intentar otra vez.</Text>
                </TouchableOpacity>
              ) : null}
              <View className="flex-row mb-3">
                <View className="flex-1 bg-white border border-gray-200 rounded-xl p-3 mr-2">
                  <Text className="text-[11px] text-gray-500 font-semibold">Clientes atrasados</Text>
                  <Text className="text-lg font-black text-gray-900">{tot.clientes}</Text>
                </View>
                <View className="flex-1 bg-white border border-gray-200 rounded-xl p-3">
                  <Text className="text-[11px] text-gray-500 font-semibold">Monto vencido</Text>
                  <Text className="text-lg font-black text-red-600" numberOfLines={1} adjustsFontSizeToFit>{dinero(tot.monto)}</Text>
                </View>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-3">
                {PESTANAS.map((p) => (
                  <TouchableOpacity key={p.key} onPress={() => { setPestana(p.key); setAbierto(null); }}
                    className={`rounded-full px-3 py-2 mr-2 border ${pestana === p.key ? 'bg-emerald-600 border-emerald-600' : 'bg-white border-gray-200'}`}>
                    <Text className={`text-xs font-bold ${pestana === p.key ? 'text-white' : 'text-gray-700'}`}>{p.label} ({cuenta[p.key]})</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <View className="flex-row items-center bg-white border border-gray-200 rounded-xl px-3 mb-3">
                <Feather name="search" size={16} color="#9ca3af" />
                <TextInput value={busca} onChangeText={setBusca} placeholder="Cliente, teléfono, cédula o préstamo"
                  placeholderTextColor="#9ca3af" className="flex-1 py-2.5 ml-2 text-gray-900" />
                {busca ? <TouchableOpacity onPress={() => setBusca('')}><Feather name="x" size={18} color="#6b7280" /></TouchableOpacity> : null}
              </View>
            </View>
          )}
          ListEmptyComponent={error ? null : (
            <View className="bg-white border border-gray-200 rounded-xl p-6 items-center">
              <Text className="text-gray-500 text-center">{busca ? 'Ningún caso coincide con la búsqueda.' : 'No hay casos aquí.'}</Text>
            </View>
          )}
        />
      )}

      <Modal visible={!!accion} transparent animationType="slide" onRequestClose={() => { if (!guardando) setAccion(null); }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1 justify-end bg-black/40">
          <View className="bg-white rounded-t-2xl p-4" style={{ paddingBottom: insets.bottom + 16 }}>
            <Text className="text-lg font-bold text-gray-900">{accion ? TITULO_ACCION[accion.tipo] : ''}</Text>
            <Text className="text-sm text-gray-600 mb-3" numberOfLines={1}>{accion?.caso.nombre} · {accion ? dinero(accion.caso.monto) : ''}</Text>
            {conFecha && hoy ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" className="mb-3">
                {proximosDias(hoy).map((d) => (
                  <TouchableOpacity key={d.fecha} onPress={() => setFecha(d.fecha)}
                    className={`rounded-lg px-3 py-2.5 mr-2 border ${fecha === d.fecha ? 'bg-blue-700 border-blue-700' : 'bg-white border-gray-300'}`}>
                    <Text className={`font-bold ${fecha === d.fecha ? 'text-white' : 'text-gray-800'}`}>{d.texto}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            ) : null}
            {accion?.tipo === 'promesa_pago' ? (
              <TextInput value={monto} onChangeText={setMonto} keyboardType="numeric" placeholder="Monto prometido (opcional)"
                placeholderTextColor="#9ca3af" className="border border-gray-300 rounded-lg px-3 py-2.5 mb-3 text-gray-900" />
            ) : null}
            <TextInput value={nota} onChangeText={setNota} multiline maxLength={1000}
              placeholder={conFecha ? 'Nota (opcional)' : 'Escribe aquí'} placeholderTextColor="#9ca3af"
              className="border border-gray-300 rounded-lg px-3 py-2.5 mb-3 text-gray-900" style={{ minHeight: 70, textAlignVertical: 'top' }} />
            <View className="flex-row">
              <TouchableOpacity disabled={guardando} onPress={() => setAccion(null)} className="flex-1 bg-gray-100 rounded-lg py-3 mr-2 items-center">
                <Text className="font-bold text-gray-700">Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={guardando} onPress={guardarAccion} className="flex-1 bg-blue-700 rounded-lg py-3 items-center">
                {guardando ? <ActivityIndicator color="#fff" /> : <Text className="font-bold text-white">Guardar</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
