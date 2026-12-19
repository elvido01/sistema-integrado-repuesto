# Luna 2.9.2.2 — Publicación futura, activación gradual y reversión

> **Nada está publicado, aplicado ni activado.** Cada paso requiere la autorización expresa del propietario y la auditoría de Codex.

## 1. Estado actual (19/12/2026)

| Pieza | Estado |
|---|---|
| Arquitectura 2.9.2.2 ([_shared/luna2922/](../supabase/functions/_shared/luna2922/)) | En GitHub. **Ninguna Edge Function la importa** (prueba incluida) |
| Laboratorio «Ver decisiones de Luna» y panel de compromisos | En GitHub, **sin publicar** la web. Solo simulación |
| `sql/luna_2922_compromisos_borrador.sql` | **Borrador, no aplicado** (22/22 en banco aislado). Requiere `sql/luna_291_292.sql`, que tampoco está aplicado |
| Agente publicado (crm-agente v47 · hermes-sugerir v91) | **Sin cambios**: GPT-6 Luna con las reglas actuales (`crm_ia_config.modo = 'luna'`) |
| Candado sensible de 2.9.2.1 | Sigue pendiente de la revisión de Codex |

## 2. Modos ([modos.mjs](../supabase/functions/_shared/luna2922/modos.mjs))

| Modo | Qué hace | Requisito |
|---|---|---|
| 0 Desactivado | Comportamiento actual sin cambios | Por defecto. También si falta la configuración o es inválida |
| 1 Laboratorio | Solo «Ver decisiones de Luna» (administrador) | — |
| 2 Sombra | El orquestador corre en paralelo y se registra en `luna_decisiones`. No envía ni cambia decisiones | `LUNA_2922_MODO_MAX ≥ 2` y la empresa en 2 |
| 3 Asistencia al vendedor | La sugerencia aparece al vendedor, que la aprueba | `LUNA_2922_MODO_MAX ≥ 3` |
| 4 Automático controlado | Solo las intenciones de `intenciones_auto`, los canales habilitados, con el supervisor autorizado y por el control final de transmisión existente | `LUNA_2922_MODO_MAX = 4`, `automatico_autorizado_por` registrado (CHECK) y autorización escrita |

**Siempre activos:**
- interruptor de emergencia `LUNA_2922_APAGADO=si`;
- `luna2922_pausar(true)` por empresa;
- presupuesto diario;
- antiduplicados (`luna29_marcar_procesado` o la idempotencia de `luna_decisiones`);
- verificación de empresa (sesión cruzada);
- pausa humana de 6 h;
- mensaje nuevo antes de autorizar.

## 3. Punto de conexión en el agente (NO aplicado)

En `hermes-sugerir`, **antes** de las reglas `escogio / preguntaFoto / pideDato / fija`:

```ts
// NO APLICADO — esquema del parche
import { procesarMensaje2922 } from '../_shared/luna2922/modos.mjs';
import { sistemaSupabase } from '../_shared/luna2922/sistemaComercial.mjs';
import { proveedorGPT6Luna } from '../_shared/luna2922/proveedores.mjs';
const config = (await db.from('luna2922_config').select('*').eq('tenant_id', tenant).maybeSingle()).data;
const r = await procesarMensaje2922({ env: Deno.env.toObject(), config, tenant, conversacion: { id, tenant_id: tenant, cliente_id, canal },
  mensaje: { id: messageId, texto, cuando, tipo }, historial, estado, fuentes: { inventario: fuenteSupabase(dbUsuario), metadatos, sistema: sistemaSupabase(dbUsuario), tienda },
  proveedor: proveedorGPT6Luna({ autorizacion: true, apiKey, fetchOpenAI }), usoDiaUsd, marcarProcesado });
// 'ninguna' → camino publicado tal cual · 'registrar' → guardar r.resultado · 'sugerir' → al vendedor · 'enviar_controlado' → control final
```

**Requisitos:**
1. Aplicar `luna_291_292.sql` y después `luna_2922_compromisos_borrador.sql`.
2. Guardar el estado por conversación (`luna29_guardar_estado`) y los compromisos (`luna2922_registrar_compromiso`) desde el servidor.
3. Programar `luna2922_vencer` cada 15 minutos y `luna2922_purgar(180)` diario. **No se programó.**
4. Reemplazar la prueba «el agente no importa luna29/luna2922» por una que exija pasar por `procesarMensaje2922`.
5. Desplegar con `scripts/desplegar-funcion.mjs` (candado y revisor).

## 4. Orden recomendado

1. Codex audita y escribe un examen a ciegas.
2. El propietario autoriza (o no) la modalidad D (≈US$0.14). Se ejecuta sin transporte y se compara con C.
3. Se aprueba el candado de 2.9.2.1 después de la revisión de Codex.
4. Se aplica `luna_291_292.sql` y luego `luna_2922_compromisos_borrador.sql`. Se verifica con `node scripts/luna2922/auditoria-rapida.mjs --solo-lectura`.
5. Se publica la web (laboratorio y panel, solo simulación).
6. Se despliega el agente con el parche y `LUNA_2922_MODO_MAX=2`; Morla pasa a **sombra** una semana. Se compara `luna_decisiones` con lo que hizo el agente vigente.
7. `LUNA_2922_MODO_MAX=3`: **asistencia al vendedor**.
8. Modo 4 solo con autorización escrita, por intención (por ejemplo, `saludo`, `horario`, `ubicacion`, `seguimiento_envio` con derivación).

## 5. Reversión

| Qué | Cómo | Efecto |
|---|---|---|
| Apagar todo al instante | `LUNA_2922_APAGADO=si` | Modo 0: el agente vigente sigue igual |
| Pausar una empresa | `select public.luna2922_pausar(true)` | Esa empresa en 0 |
| Quitar la base | `sql/luna_2922_compromisos_borrador_revertir.sql` | Borra las funciones; las tablas con filas quedan sin acceso (no se pierde lo confirmado por personas) |
| Volver el prompt | Versión anterior de `prompt.mjs` | La versión de cada decisión queda en `luna_decisiones.version_prompt` |
| Volver el agente | Desplegar la versión anterior de `hermes-sugerir` / `crm-agente` | Sin el parche |
| Volver la web | `git revert` de los commits y `npm run deploy` | Sin laboratorio 2.9.2.2 |
