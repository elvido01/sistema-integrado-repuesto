// Luna 2.9.2.3-C — LABORATORIO PRIVADO (simulación, sin contacto con clientes).
// La lógica está en fuente/laboratorio.mjs; lo que se despliega es paquete.mjs, generado por
// scripts/luna2923c/empaquetar.mjs (incluye motor, casos y evaluador congelados, con su huella).
// Se despliega con --no-verify-jwt: la base la llama con un boleto de un solo uso y el administrador
// con su sesión; ambos se validan adentro. Cualquier otra llamada recibe 401.
// Secretos que lee: OPENAI_API_KEY (para llamar al modelo) y los que Supabase pone solos. No imprime ninguno.
// @ts-nocheck
import { crearLaboratorio, HUELLA } from './paquete.mjs';

Deno.serve(crearLaboratorio({
  urlBase: Deno.env.get('SUPABASE_URL'), llaveServicio: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), llaveAnon: Deno.env.get('SUPABASE_ANON_KEY'),
  leerClave: () => Deno.env.get('OPENAI_API_KEY') || '', huella: HUELLA,
  enSegundoPlano: (p: Promise<unknown>) => EdgeRuntime.waitUntil(p),
}));
