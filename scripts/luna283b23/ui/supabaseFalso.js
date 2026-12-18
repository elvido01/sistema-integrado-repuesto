// Supabase FALSO del banco de interfaz 2.8.3-B.2/B.3: nada sale del navegador.
// Cada RPC y cada llamada a una Edge Function quedan anotadas.
export const supabase = {
  rpc: async (nombre, args) => {
    window.__llamadas = window.__llamadas || [];
    window.__llamadas.push({ nombre, args });
    const r = window.__respuestas ? await window.__respuestas(nombre, args) : null;
    return r ?? { data: null, error: null };
  },
  functions: {
    invoke: async (nombre, opciones) => {
      window.__funcionesLlamadas = window.__funcionesLlamadas || [];
      window.__funcionesLlamadas.push({ nombre, body: opciones?.body });
      return window.__funciones ? window.__funciones(nombre, opciones) : { data: null, error: null };
    },
  },
};
