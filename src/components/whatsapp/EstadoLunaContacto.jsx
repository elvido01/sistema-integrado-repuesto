import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

// (23/12/2026) Luna 2.9.2.5: cómo atiende Luna a ESTE contacto, en la cabecera de la conversación.
// La base decide quién puede qué: proteger lo puede cualquiera de la empresa; quitar una protección
// personal, solo el dueño o un administrador. Lo que se marca aquí sigue al teléfono (todas sus conversaciones).
export const MODOS_LUNA = {
  automatico: { icono: '🟢', texto: 'Luna activa' },
  cliente: { icono: '🟢', texto: 'Cliente comercial' },
  solo_humano: { icono: '🟡', texto: 'Atención humana' },
  personal: { icono: '🔒', texto: 'Contacto personal protegido' },
  interno: { icono: '🔒', texto: 'Empleado / interno' },
  observacion: { icono: '👁', texto: 'Modo observación' },
  pausa: { icono: '⏸', texto: 'Luna pausada' },
  suplidor: { icono: '🟡', texto: 'Suplidor' },
};
const PAUSAS = [[1, '1 hora'], [6, '6 horas'], [12, '12 horas'], [24, '24 horas'], [168, '7 días'], [null, 'hasta reactivar']];
const hora = (t) => (t ? new Date(t).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '');

export function etiquetaModo(estado) {
  if (!estado) return null;
  const m = MODOS_LUNA[estado.modo] || MODOS_LUNA.automatico;
  if (['automatico', 'cliente'].includes(estado.modo) && !estado.agente_encendido) return { icono: '⚪', texto: 'Luna apagada en la empresa' };
  if (estado.modo === 'pausa' && estado.pausa_hasta) return { icono: m.icono, texto: `${m.texto} hasta ${hora(estado.pausa_hasta)}` };
  if (estado.fuente === 'lista_privada') return { icono: '🔒', texto: 'Contacto privado (lista «No copiar»)' };
  if (estado.fuente === 'bot_off') return { icono: '⏸', texto: 'Luna pausada (Bot OFF)' };
  return m;
}

export default function EstadoLunaContacto({ conversationId }) {
  const { toast } = useToast();
  const [estado, setEstado] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    if (!conversationId) { setEstado(null); return; }
    const { data, error } = await supabase.rpc('luna_contacto_estado', { p_conversation_id: conversationId });
    setEstado(error ? null : data);
  }, [conversationId]);
  useEffect(() => { cargar(); }, [cargar]);

  const cambiar = async (modo, horas = null, confirmar = null) => {
    if (confirmar && !window.confirm(confirmar)) return;
    setOcupado(true);
    const { data, error } = await supabase.rpc('luna_contacto_cambiar', { p_conversation_id: conversationId, p_modo: modo, p_horas: horas, p_motivo: 'Sales Hub', p_por_telefono: true });
    setOcupado(false);
    if (error) { toast({ variant: 'destructive', title: 'No se cambió', description: error.message }); return; }
    setEstado(data);
    const e = etiquetaModo(data);
    toast({ title: `${e.icono} ${e.texto}`, description: data?.sigue_en_lista_privada ? 'Sigue en la lista privada («No copiar»): quítalo de ahí para que Luna lo atienda.' : undefined });
  };

  if (!estado) return null;
  const e = etiquetaModo(estado);
  // «Reactivar» quita lo que se marcó aquí. La lista privada y el «Bot OFF» se quitan donde se pusieron.
  const protegido = estado.fuente === 'contacto' && estado.modo !== 'cliente';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 px-2 2xl:h-10 2xl:px-3" disabled={ocupado} title={`Luna: ${e.texto}`}>
          <span aria-hidden className="2xl:mr-1">{e.icono}</span>
          <span className="hidden 2xl:inline max-w-[160px] truncate">{e.texto}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-xs font-normal text-slate-600">
          {e.icono} {e.texto}{estado.cambiado_por ? ` · ${estado.cambiado_por}` : ''}{estado.cambiado_en ? ` · ${hora(estado.cambiado_en)}` : ''}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => cambiar('personal', null, '¿Luna no debe responder a este contacto? No se leerá con IA, no se transcriben sus audios ni recibe avisos automáticos.')}>
          🔒 Luna no debe responder a este contacto
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => cambiar('solo_humano')}>🟡 Solo atención humana</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => cambiar('observacion')}>👁 Modo observación (Luna no envía)</DropdownMenuItem>
        <DropdownMenuSeparator />
        {PAUSAS.map(([h, t]) => <DropdownMenuItem key={t} onSelect={() => cambiar('pausa', h)}>⏸ Pausar Luna {t}</DropdownMenuItem>)}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => cambiar('suplidor')}>Suplidor</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => cambiar('interno')}>Empleado / interno</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => cambiar('cliente')}>Cliente comercial</DropdownMenuItem>
        {protegido && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => cambiar('automatico', null, '¿Reactivar la atención de Luna para este contacto?')} className="text-emerald-800 font-semibold">
            🟢 Reactivar atención de Luna
          </DropdownMenuItem>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
