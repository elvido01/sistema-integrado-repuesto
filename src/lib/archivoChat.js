// Audios, fotos y archivos del chat (30/12/2026). Los de WhatsApp por Zernio
// piden llave: se bajan por la función crm-archivo con la sesión del usuario.
// Los demás (copia propia, TikTok, WhatsApp viejo) ya abren con su dirección.
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { archivoDeZernio } from '../../supabase/functions/_shared/archivoChat.mjs';

const MOTIVOS = {
  vencido: 'WhatsApp ya no guarda este archivo',
  no_existe: 'No se encontró el archivo',
  sin_sesion: 'Tu sesión se venció: vuelve a entrar',
  muy_grande: 'El archivo es muy grande para verlo aquí',
};

// Lo bajado se conserva mientras se usa el chat; al pasar del tope se suelta lo más viejo.
const TOPE = 120;
const bajados = new Map();
// De tres en tres: un chat con muchas fotos no debe agotar el cupo de Zernio,
// que es el mismo con el que salen los mensajes.
let enCurso = 0;
const cola = [];
const turno = () => new Promise((listo) => {
  if (enCurso < 3) { enCurso += 1; listo(); } else cola.push(listo);
});
const soltar = () => { const otro = cola.shift(); if (otro) otro(); else enCurso -= 1; };

async function bajar(id) {
  await turno();
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error(MOTIVOS.sin_sesion);
    const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL?.trim()}/functions/v1/crm-archivo?id=${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() },
    });
    if (!r.ok) {
      const j = await r.json().catch(() => null);
      throw new Error(MOTIVOS[j?.motivo] || 'No se pudo cargar');
    }
    return URL.createObjectURL(await r.blob());
  } finally {
    soltar();
  }
}

export function abrirArchivo(id, url) {
  if (!archivoDeZernio(url)) return Promise.resolve(url);
  const clave = `${id}`;
  const previo = bajados.get(clave);
  if (previo) { bajados.delete(clave); bajados.set(clave, previo); return previo; }
  const promesa = bajar(id);
  bajados.set(clave, promesa);
  promesa.catch(() => bajados.delete(clave)); // que "reintentar" vuelva a pedirlo
  if (bajados.size > TOPE) {
    const [vieja, p] = bajados.entries().next().value;
    bajados.delete(vieja);
    p.then((u) => URL.revokeObjectURL(u)).catch(() => {});
  }
  return promesa;
}

// Baja el archivo cuando el mensaje entra en pantalla, no todo el chat de golpe.
export function useArchivoChat(id, url, { alVerse = true } = {}) {
  const ref = useRef(null);
  const vivo = useRef(true);
  const [estado, setEstado] = useState({ src: null, error: null, cargando: false });

  const cargar = useCallback(async () => {
    setEstado((e) => ({ ...e, error: null, cargando: true }));
    try {
      const src = await abrirArchivo(id, url);
      if (vivo.current) setEstado({ src, error: null, cargando: false });
      return src;
    } catch (e) {
      if (vivo.current) setEstado({ src: null, error: e.message || 'No se pudo cargar', cargando: false });
      return null;
    }
  }, [id, url]);

  useEffect(() => {
    vivo.current = true;
    const nodo = ref.current;
    if (!alVerse || !nodo) return () => { vivo.current = false; };
    if (typeof IntersectionObserver === 'undefined') { cargar(); return () => { vivo.current = false; }; }
    const ojo = new IntersectionObserver((filas) => {
      if (filas.some((f) => f.isIntersecting)) { ojo.disconnect(); cargar(); }
    }, { rootMargin: '200px' });
    ojo.observe(nodo);
    return () => { vivo.current = false; ojo.disconnect(); };
  }, [alVerse, cargar]);

  return { ref, ...estado, cargar };
}
