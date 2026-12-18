# Luna 2.9.2.1 — Publicación futura, integración con el CRM y reversión

> **Nada de esto está publicado ni aplicado.** Este documento describe qué haría falta, en qué orden y cómo se revierte. Cada paso requiere la autorización expresa del dueño y la auditoría de Codex.

## 1. Estado actual (18/12/2026)

| Pieza | Estado |
|---|---|
| Motor 2.9.2.1 ([supabase/functions/_shared/luna29/](../supabase/functions/_shared/luna29/)) | En GitHub, **sin desplegar**. Ninguna Edge Function publicada lo importa; lo comprueban dos pruebas |
| Laboratorio privado ([LunaPrivada.jsx](../src/components/whatsapp/LunaPrivada.jsx)) | En GitHub, **sin publicar** la web |
| `sql/luna_291_292.sql` (2.9.1/2.9.2) | **No aplicado** |
| `sql/luna_2921_modos_borrador.sql` (modos 0–4) | **Borrador, no aplicado.** Probado en PostgreSQL aislado: 14/14 |
| Agente publicado (crm-agente v47, hermes-sugerir v91) | **Sin cambios.** `crm_ia_config.modo = 'luna'` en Morla |
| Política comercial de producción | **Sin cambios.** El cambio a precios exactos con centavos es solo del laboratorio y del motor nuevo |
| Candado sensible (`lunaFuenteVentas.js`, `inventarioFicticio.mjs`) | **Pendiente de aprobación.** Se hicieron 4 revisiones `code-review high` y se corrigieron sus hallazgos. Queda para la revisión independiente de Codex (informe §11) |

## 2. Modos de integración (preparados, todos apagados)

Módulo [integracionCrm.mjs](../supabase/functions/_shared/luna29/integracionCrm.mjs). Usa **el mismo motor que el laboratorio** (`atenderTurno`) y **nunca envía**: devuelve una acción y quien lo llama decide.

| Modo | Nombre | Qué hace | Acción que devuelve |
|---|---|---|---|
| 0 | Desactivado (por defecto) | El agente publicado sigue igual. El motor ni se ejecuta | `ninguna` |
| 1 | Laboratorio | Solo Luna Privada. El CRM no se toca | `ninguna` |
| 2 | Sombra | El motor corre y se **registra** para compararlo con el agente publicado. Nadie lo ve | `registrar` |
| 3 | Sugerencias | La propuesta se muestra a la persona en el CRM. **Nunca se envía** | `sugerir` |
| 4 | Automático controlado | Solo si el supervisor autorizó y la decisión es cotizar, responder o aclarar. El texto pasa por el **control final de transmisión existente**, que puede bloquearlo. Lo que se deriva queda como sugerencia | `enviar_controlado` / `sugerir` |

**El modo efectivo es el menor entre lo que permite el servidor y lo que pidió la empresa.**

- **Servidor.** La variable `LUNA_2921_MODO_MAX` vale 0 si no existe. `LUNA_2921_APAGADO = 'si'` es el interruptor de emergencia: pone todas las empresas en 0.
- **Empresa.** `luna29_integracion.modo` vale 0 si no hay fila. `pausado = true` pone la empresa en 0; cualquier administrador puede pausarla con `luna29_pausar(true)`.
- **Modo 4.** Además exige `automatico_autorizado_por` registrado. La base lo impone con un CHECK y `luna29_cambiar_modo(4)` lo rechaza sin esa autorización. Sin ella, el modo baja a 3.
- **Duplicados.** `luna29_marcar_procesado(empresa, id_mensaje, …)` devuelve `true` solo la primera vez y solo lo puede ejecutar el servidor (`service_role`). Sin ese control, `procesarMensajeCrm` no atiende.

## 3. Parche documentado para el agente (NO aplicado)

El punto de conexión es **antes** de que hermes-sugerir decida «pideDato» y redacte. Esquema:

```ts
// supabase/functions/hermes-sugerir/index.ts (o crm-agente), ANTES de redactar — NO APLICADO
import { procesarMensajeCrm } from '../_shared/luna29/integracionCrm.mjs';
import { fuenteSupabase } from '../_shared/luna29/agente.mjs';

const config = (await db.from('luna29_integracion').select('modo, pausado, automatico_autorizado_por').eq('tenant_id', tenant).maybeSingle()).data;
const r = await procesarMensajeCrm({
  env: Deno.env.toObject(), config, tenant, mensaje, mensajeId: idDelCanal, conversacionId,
  estado: estadoGuardado, fuente: fuenteSupabase(dbDelUsuario), metadatos, diccionarioEmpresa, ahora: Date.now(),
  marcarProcesado: async (t, id, c, m, a) => (await dbServicio.rpc('luna29_marcar_procesado',
    { p_tenant: t, p_mensaje: id, p_conversacion: c, p_modo: m, p_accion: a })).data === true,
});
if (r.accion === 'ninguna') { /* camino publicado, sin cambios */ }
else if (r.accion === 'omitir') return;                          // ya procesado
else if (r.accion === 'registrar') { /* guardar r.resultado para comparar; seguir el camino publicado */ }
else if (r.accion === 'sugerir') { /* mostrar r.texto a la persona como sugerencia; no enviar */ }
else if (r.accion === 'enviar_controlado') { /* pasar r.texto por el control final de transmisión existente */ }
```

Requisitos antes de aplicarlo:

1. Aplicar `sql/luna_291_292.sql` y después `sql/luna_2921_modos_borrador.sql`. El borrador depende de las funciones del primero.
2. Guardar el estado comercial por conversación con `luna29_guardar_estado` (incluido en `luna_291_292.sql`).
3. Quitar del agente la prueba «el agente publicado no importa el motor 2.9» y reemplazarla por una que exija pasar por `procesarMensajeCrm`.
4. Desplegar con `scripts/desplegar-funcion.mjs`, que pasa el candado. El candado exige la aprobación de la revisión `high` (§1).

## 4. Orden de publicación recomendado

1. Codex audita esta etapa y escribe un examen ciego (informe §15).
2. Codex revisa y aprueba el candado: `node scripts/candado-sensible.mjs --aprobar "code-review high: …"`.
3. Se aplica `sql/luna_291_292.sql`, que solo crea tablas y funciones nuevas y no toca nada existente. Se verifica con `node scripts/luna2921/auditoria-rapida.mjs --solo-lectura`.
4. Se publica la web del laboratorio (`npm run deploy`). El laboratorio queda en ficticio y en real de solo lectura; el modo 3 sigue apagado en la web.
5. Se aplica `sql/luna_2921_modos_borrador.sql`. Todas las empresas quedan en 0 porque no hay filas.
6. Se despliega el agente con el parche de §3 y `LUNA_2921_MODO_MAX = 2`, que permite como máximo el modo sombra.
7. Morla pasa a modo 2 durante una semana. Se comparan las propuestas del motor con el agente publicado.
8. Si la sombra sale bien: `LUNA_2921_MODO_MAX = 3` y Morla en modo 3, sugerencias a la persona.
9. El modo 4 queda solo con autorización expresa y escrita del dueño, registrada en `automatico_autorizado_por`.

## 5. Reversión

| Qué | Cómo | Efecto |
|---|---|---|
| Apagar Luna 2.9 en todas las empresas, al instante | Variable `LUNA_2921_APAGADO = 'si'` en las Edge Functions | Modo 0: el agente publicado sigue como hoy |
| Pausar una empresa | `select public.luna29_pausar(true)`, como administrador | Esa empresa en 0 |
| Quitar los modos | `sql/luna_2921_modos_borrador_revertir.sql` | Borra las funciones. Las tablas se borran si están vacías; si tienen filas, se conservan sin acceso |
| Quitar 2.9.1/2.9.2 | `sql/luna_291_292_revertir.sql` | Ídem |
| Volver el agente | Desplegar la versión anterior de crm-agente/hermes-sugerir | Sin el parche |
| Volver la web | `git revert` de los commits de la etapa y `npm run deploy` | Laboratorio de 2.9.2 |

## 6. Precios: exactos por defecto, regla 16 opcional

- Motor y laboratorio: `sinCentavos: false` por defecto, igual que en Ventas: RD$549.99, RD$658.49.
- Los cálculos siempre se hacen en centavos enteros; solo cambia cómo se escribe el precio.
- La regla 16 (sin centavos) sigue disponible con `opciones: { sinCentavos: true }` y en el laboratorio con la casilla correspondiente.
- **La política comercial de producción no se cambió:** el agente publicado no usa este motor.
