// Supabase FALSO para el banco de interfaz: nada sale del navegador.
// Cada RPC queda anotada en window.__llamadas; las respuestas las define el escenario.
export const supabase = {
  rpc: async (nombre, args) => {
    window.__llamadas = window.__llamadas || [];
    window.__llamadas.push({ nombre, args });
    const r = window.__respuestas ? await window.__respuestas(nombre, args) : null;
    return r ?? { data: null, error: null };
  },
};
