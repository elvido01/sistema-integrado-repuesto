// Luna 2.9.2.3-B — pasarela privada y temporal del laboratorio (ver pasarela.mjs).
// Se despliega CON verificación de JWT. No la llama ninguna pantalla, webhook ni cron de MotoFlow.
// @ts-nocheck
import { crearPasarela } from './pasarela.mjs';
import { PERMISO } from './permiso.mjs';

Deno.serve(crearPasarela({ permiso: PERMISO, leerClave: () => Deno.env.get('OPENAI_API_KEY') }));
