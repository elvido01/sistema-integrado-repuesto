# Luna 2.8.3-B.3.1: control final con identidad de la operación (informe para Codex)

**Proyecto:** MotoFlow, Repuestos Morla · **Rama:** `feat/mercancias-filtros` · **Fecha:** 17/12/2026
**Base:** 2.8.3-B.2/B.3 (`98535fd4e`, informe `0c64ab06d`) · **Estado:** preparada para auditoría; **NO publicada en producción**

---

## 1. Resumen ejecutivo

Codex encontró dos fallos en el control final del laboratorio privado de WhatsApp (B.3). Ambos están reproducidos sobre la B.3 y corregidos en la B.3.1:

1. **Cambio de conversación remota.** El control comparaba el chat local y la cuenta, pero no el id remoto de Zernio. Por eso, «zc-d → zc-nueva» seguía devolviendo `{ok:true}`.
2. **Reserva de una sesión anterior.** El control era genérico: preguntaba «¿hay una sesión abierta?». Una reserva de la sesión A cerrada quedaba autorizada al abrir la sesión B.

**La corrección:**

- El control final ya no es genérico. **Reclama una operación identificada** (mensaje + sesión + clave + usuario) una sola vez, con una transición `reservado → transmitiendo`.
- Antes de reclamar, compara toda la identidad del destinatario de tres formas:
  - la identidad actual frente a la registrada en la sesión;
  - la registrada en la sesión frente a la registrada en la reserva;
  - en los seguimientos, también el permiso por botón.
- Devuelve los **datos canónicos** (conversación, cuenta, texto y botones) y la Edge Function transmite solo con esos datos.
- Cualquier diferencia invalida la reserva para siempre. Si cambió el destinatario, el chat, la conversación remota o la cuenta, además **apaga el laboratorio** y hace falta una nueva autorización del propietario.

**Resultados:**

| Ejecución | Resultado |
|---|---|
| Suite B.3.1 | 90/90 |
| Reproducción antes | 2/2 vulnerables |
| Reproducción después | 2/2 bloqueados |
| Migración y reversión | 12/12 |
| Auditoría rápida (banco) | 15/15 |
| Auditoría rápida (producción, solo lectura) | 1/1, con 23 comprobaciones dentro |
| Regresión B.2/B.3 | 208/208 + 21/21 + 88/88 + 15/15 |
| Mensajes reales | **0** |
| Llamadas HTTP reales | **0** |

## 2. Estado previo

- B.2/B.3 publicada en producción el 18/12 a las 00:16–00:20 UTC.
- Laboratorio **apagado**, sin número del propietario y sin sesiones ni mensajes internos.
- Seguimiento comercial en simulación (`config_27.modo = simulacion`, `envio_real_autorizado = false`, `consentimiento_auto = false`, `horas_espera = 18`).
- Piloto de caja1 activo del 17/12 15:24:42 al 24/12 15:24:42 (hora local).
- Edge Functions: `luna-prueba-interna` v1 y `zernio-webhook` v21.
- Auditoría de Codex sobre la B.3: 21/21 comprobaciones rápidas aprobadas, más dos fallos encontrados con pruebas propias (este documento).

## 3. Reproducción del fallo de conversación

- **Script:** `node scripts/luna283b31/reproducir-codex.mjs antes`. Usa un banco con la B.2/B.3 **sin** la B.3.1.
- **Evidencia:** [reproduccion-antes.json](evidencias/luna283b31/reproduccion-antes.json).

Pasos (datos ficticios):

1. Destinatario ficticio registrado y autorizado.
2. Sesión iniciada.
3. Reserva hecha para `zc-d`.
4. `sales_conversations.metadata.zernio_conversation_id` cambiado a `zc-nueva`, con el mismo chat local, teléfono y cuenta.
5. `luna283b3_servicio('control')`.

**Resultado antes:** `{"ok": true}`. La reserva seguía en `reservado` y se habría transmitido.

## 4. Reproducción del fallo de sesión anterior

Mismo script y misma evidencia. Pasos:

1. Sesión A.
2. Reserva en A.
3. Cierre de A.
4. Control: `{"ok": false, "motivo": "sin_sesion"}` (correcto).
5. Sesión B abierta.
6. Control otra vez.

**Resultado antes:** `{"ok": true}`. La reserva de A estaba en `incierto` (`sesion_cerrada_durante_el_envio`) y la función `registrar` de la B.3 la aceptaba. La Edge Function de la B.3 habría transmitido los datos de A.

## 5. Causa raíz de cada fallo

**Fallo 1.** El control comparaba la conversación actual con la sesión solo por el chat local y la cuenta:

```sql
when (cv->>'chat')::uuid is distinct from s.chat or cv->>'cuenta' is distinct from s.cuenta then 'conversacion_o_cuenta_cambio'
```

Ver [sql/luna_seguimiento_283b23.sql:1608](../sql/luna_seguimiento_283b23.sql#L1608). El id remoto de Zernio (`zernio_conversacion`) no se comparaba en ningún paso. Tampoco se verificaba que el id remoto fuera único ni que la cuenta perteneciera solo a la empresa.

**Fallo 2.** Tres causas que se combinaban:

1. **Control genérico.** Ver [sql/luna_seguimiento_283b23.sql:1617](../sql/luna_seguimiento_283b23.sql#L1617): `if p_accion = 'control' then return jsonb_build_object('ok', true)`. Validaba «la sesión abierta de la empresa», no la operación reservada. La Edge Function lo llamaba sin identificadores (`servicio('control')`).
2. **Ningún vínculo entre control, transmisión y reserva.** La Edge Function usaba los datos devueltos al **reservar**, que podían ser de otra sesión.
3. **`registrar` aceptaba `incierto` de un cierre** aunque la operación nunca hubiera empezado a transmitirse. Así, una reserva que nunca salió parecía «en vuelo».

## 6. Correcciones implementadas

| # | Corrección | Dónde |
|---|---|---|
| 1 | Contrato nuevo: `reservar {tipo}` → `control {mensaje, sesion, clave}` → `registrar {mensaje, sesion, clave, respuesta}`. Los nombres viejos `solicitud`/`seguimiento` devuelven `contrato_obsoleto`. | `public.luna283b3_servicio`, [sql/luna_seguimiento_283b31.sql:230](../sql/luna_seguimiento_283b31.sql#L230) |
| 2 | El control falla sin los tres identificadores (`faltan_identificadores`). Si mensaje, sesión, clave o usuario no coinciden, la reserva se invalida y la sesión se cierra. | líneas 267–278 |
| 3 | La reclamación es única: `update … set estado = 'transmitiendo' where id = … and estado = 'reservado'`, con conteo de filas igual a 1. | línea 368 |
| 4 | Identidad completa contra la sesión: empresa, usuario autorizado, sesión abierta y vigente, autorización vigente, hash del destinatario, chat local, **id remoto**, cuenta, plataforma, cuenta activa de la empresa (y de ninguna otra) y ventana de 24 h. | `b3_conversacion` (84), `b3_identidad_motivo` (123), servicio 314–366 |
| 5 | Reserva frente a sesión (chat, id remoto, cuenta y hash). En solicitudes, además la `b1_solicitudes` (sesión, estado, clave, chat, id remoto, cuenta y teléfono). En seguimientos, además el permiso (vinculado a ESA operación y ESA sesión, vigente, sin compra, exclusión, reclamación ni mensaje posterior). | servicio 340–364 |
| 6 | Datos canónicos: el control devuelve conversación, cuenta, texto y botones. Los botones se crean **al reclamar**: una reserva que nunca salió no tiene botón válido. | servicio 369–383 |
| 7 | Invalidación permanente: `b3_invalidar_reserva`. Escalado: `b3_escalar` apaga el laboratorio si cambia la identidad y cierra la sesión si vence o se revoca. | 140, 163 |
| 8 | Máquina de estados en la tabla: el disparador `b3_mensajes_transicion` impide reactivar y hace la identidad inmutable. | 47–71 |
| 9 | Cierre de sesión: lo no reclamado pasa a `invalidado` y lo que se estaba transmitiendo pasa a `incierto`, retenido y nunca reenviado. | `b3_cerrar` (184) |
| 10 | Barrido en cada llamada: reservas vencidas (2 min) → `invalidado`; reclamadas sin resultado por más de 2 min (Edge Function caída) → `incierto`; sesión vencida → cerrada. | `b3_barrer` (210) |
| 11 | `registrar` solo acepta operaciones **reclamadas**, y una sola vez. Un incierto retenido puede recibir su resultado real tardío sin reactivar nada. Si Zernio responde con otra `conversationId`, queda `incierto`. | servicio 280–312 |
| 12 | Webhook de botones: en la prueba interna, el chat debe conservar el mismo id remoto con el que salió la solicitud. | `b1_procesar_evento`, línea 586 |
| 13 | Funciones del propietario (`b3_registrar_destinatario`, `b3_autorizar`, `b3_desactivar`) con el mismo candado que el servicio: un apagado no se cuela en medio de un control. | 672, 691, 702 |
| 14 | Protocolo de la Edge Function en un **módulo compartido**: producción y pruebas ejecutan el mismo código. | [supabase/functions/_shared/pruebaInterna.mjs](../supabase/functions/_shared/pruebaInterna.mjs), [luna-prueba-interna/index.ts:54](../supabase/functions/luna-prueba-interna/index.ts#L54) |

## 7. Archivos modificados

**Nuevos:**

- [sql/luna_seguimiento_283b31.sql](../sql/luna_seguimiento_283b31.sql)
- [sql/luna_seguimiento_283b31_revertir.sql](../sql/luna_seguimiento_283b31_revertir.sql)
- [supabase/functions/_shared/pruebaInterna.mjs](../supabase/functions/_shared/pruebaInterna.mjs)
- [scripts/probar-luna283b31.mjs](../scripts/probar-luna283b31.mjs)
- `scripts/luna283b31/`:
  - `plantilla.sql` y `armar-sql.mjs` (generador de la migración y la reversión);
  - `reproducir-codex.mjs`;
  - `validar-reversion.mjs`;
  - `auditoria-rapida.mjs`;
  - `estado-produccion.mjs`.
- `docs/evidencias/luna283b31/*`
- este informe.

**Modificados:**

- [supabase/functions/luna-prueba-interna/index.ts](../supabase/functions/luna-prueba-interna/index.ts): usa el módulo compartido (no desplegada).
- [scripts/luna27/banco.mjs](../scripts/luna27/banco.mjs): instala la B.3.1 después de la B.2/B.3; opción `sin283b31`.
- Pruebas de la B.2/B.3, adaptadas al contrato nuevo:
  - `scripts/probar-luna283b23.mjs`;
  - `scripts/luna283b23/auditoria-rapida.mjs`;
  - `scripts/examen-hermes/seguimiento283b23.mjs`;
  - `scripts/luna283b23/validar-reversion.mjs`.

  Los ajustes están en la sección 18.

**Sin cambios:**

- La interfaz (`LunaLaboratorioWhatsApp.jsx` sigue enviando solo `{accion}`; los estados nuevos se muestran como texto).
- `zernio-webhook` y `consentimientoBotones.mjs`.
- Facturas, inventario, caja, piloto y auditoría diaria.

## 8. Migraciones preparadas

[sql/luna_seguimiento_283b31.sql](../sql/luna_seguimiento_283b31.sql) (742 líneas, incremental sobre la B.2/B.3):

- **No se edita a mano.** La genera `node scripts/luna283b31/armar-sql.mjs` a partir de `plantilla.sql` y de las funciones **literales** de `luna_seguimiento_283b23.sql`, con parches mínimos y anclas únicas.
- **Es idempotente** (aplicada dos veces en el banco).
- Corre en una sola transacción (`begin … commit`) y termina con `registrar_migracion`.
- Las reservas anteriores que estuvieran en `reservado` pasan a `invalidado` (`migracion_b31_reserva_anterior`). En producción hay 0.
- La verificación final aborta si el laboratorio quedó habilitado, si algo real está encendido, si el seguimiento no está en simulación, si quedó una reserva utilizable o si el servicio quedó ejecutable por `anon` o `authenticated`.
- Todas las funciones son `SECURITY DEFINER` con `set search_path = ''`, excepto el disparador y las utilidades puras.
- Ninguna función interna es ejecutable por `anon` ni `authenticated`. El servicio solo lo ejecuta `service_role`; el laboratorio, `authenticated` (verifica administrador y usuario autorizado por dentro).

## 9. Nuevo contrato del control final

| Acción (service_role, `p_usuario` = usuario del JWT) | Entrada | Salida |
|---|---|---|
| `reservar` | `{tipo: 'solicitud' \| 'seguimiento'}` | `{ok, mensaje, sesion, clave, tipo, vence, restantes}`. **Sin** conversación, cuenta, texto ni botones. |
| `control` | `{mensaje, sesion, clave}` (los tres obligatorios) | `{ok:true, mensaje, sesion, clave, tipo, conversacion, cuenta, texto, botones}` (datos canónicos), o `{ok:false, motivo, efecto}` |
| `registrar` | `{mensaje, sesion, clave, respuesta}` | clasificación (`enviado` / `incierto` / `fallido`), o `{repetido:true}` |
| `solicitud`, `seguimiento` (contrato B.3) | cualquiera | `{ok:false, motivo:'contrato_obsoleto'}` |

**Compatibilidad entre versiones** (probada en X81 y en la validación de la reversión):

- **Edge Function vieja + SQL nueva:** `solicitud` devuelve `contrato_obsoleto` y no reserva nada; `control` sin identificadores devuelve `faltan_identificadores`.
- **Edge Function nueva + SQL vieja:** `reservar` lanza «Acción desconocida» y la función devuelve error 500. Nada se transmite.

## 10. Diagrama del flujo de autorización

```
Navegador ──{accion}──▶ luna-prueba-interna (JWT verificado; sin ZERNIO_API_KEY → sin_clave_zernio)
   │
   ├─1─ servicio('reservar',{tipo})  ── candado de empresa ── barrido
   │      sesión abierta del usuario + b3_sesion_motivo + identidad actual vs sesión
   │      límite 5 · una operación en curso por sesión
   │      → b3_mensajes(reservado, vence ≤ 2 min, chat/conv/cuenta/hash/usuario/texto)
   │
   ├─2─ servicio('control',{mensaje,sesion,clave})  ── candado ── barrido
   │      identidad de la operación (mensaje/sesión/clave/usuario/empresa)
   │      sesión abierta y vigente · reserva vigente · autorización · admin
   │      identidad ACTUAL vs SESIÓN vs RESERVA (hash, chat, conv. remota, cuenta, plataforma, ventana)
   │      solicitud: b1_solicitudes coherente · seguimiento: permiso por botón de ESTA operación
   │      ✘ → invalidada para siempre (+ cierre o apagado)       ✔ → transmitiendo + botones + datos canónicos
   │
   ├─3─ enviarZernio(UNA vez, datos canónicos, Idempotency-Key = clave)   (excepción ⇒ incierto)
   │
   └─4─ servicio('registrar',{mensaje,sesion,clave,respuesta})
          enviado → permiso consumido · incierto → retenido · fallido → cancelado (sin reintento)
```

## 11. Estados posibles de una reserva (`luna_privada.b3_mensajes.estado`)

| Estado | Significado | Puede pasar a |
|---|---|---|
| `reservado` | creada; nada salió | `transmitiendo` (control OK) · `invalidado` (control falla, cierre, vencimiento de 2 min) · `cancelado` |
| `transmitiendo` | reclamada UNA vez; la Edge Function puede estar enviando | `enviado` · `fallido` · `incierto` (cierre, barrido o resultado ambiguo) |
| `incierto` | pudo haber salido; retenida para conciliación | `enviado` / `fallido`, solo con su resultado real tardío y una vez |
| `enviado` · `fallido` · `cancelado` · `invalidado` | terminales | nada (el disparador lo impide) |

## 12. Manejo de concurrencia

- **Candado de empresa** `pg_advisory_xact_lock(hashtextextended(empresa, 2833))`. Lo toman el servicio, el laboratorio y, desde la B.3.1, las funciones del propietario. Así se serializan reservas, controles, cierres, apagados y cambios de destinatario.
- **Actualizaciones condicionales:** `where estado = 'reservado'` con conteo de filas igual a 1. Además, `for update` sobre la operación, la sesión, la solicitud y el permiso (el webhook bloquea la misma fila del permiso).
- **Restricciones:**
  - índice único de sesión abierta;
  - `clave` única;
  - límite de 5 en un `CHECK`;
  - disparador de transiciones e identidad inmutable;
  - una sola operación `reservado`/`transmitiendo` por sesión (`operacion_en_curso`).

## 13. Manejo de resultados inciertos

**Documentación oficial de Zernio** (consultada el 17/12/2026 en `docs.zernio.com/messages/send-inbox-message` y `docs.zernio.com/guides/idempotency`):

- El envío acepta `Idempotency-Key`. Las claves se retienen 24 h.
- La misma clave con el mismo cuerpo repite la respuesta original **solo si fue 2xx**.
- 409 significa que la clave sigue en curso.
- Un fallo libera la clave.
- Un 5xx o un timeout «pueden haber llegado», y la documentación pide conciliar antes de reintentar.
- No hay garantía de entrega exactamente una vez.
- No se pudo leer el documento OpenAPI (el proxy lo rechazó y `docs.zernio.com/openapi.json` dio 404), así que la versión no está confirmada.

**Estrategia conservadora:**

- Una sola llamada por operación. **Cero reintentos**, ni con la misma clave ni con otra.
- Timeout, excepción del transporte, 409, 5xx, 200 sin `messageId` o 200 con otra `conversationId` → `incierto`, retenido.
- 400, 401, 402, 403, 404, 422 y 429 → `fallido` (la documentación afirma «no se envió» de forma explícita solo para 422 y 429). En todos los casos el permiso queda **cancelado**, no vuelve a quedar disponible.
- Una operación incierta nunca vuelve a `reservado` ni a `transmitiendo` y su permiso queda `incierto`. Si llega el resultado real, se registra una vez y no reactiva la sesión.

**Límite reconocido:** entre la transacción que reclama (control) y la petición HTTP externa no existe atomicidad. Si la Edge Function cae después de reclamar, la operación queda `transmitiendo` y el barrido la pasa a `incierto` a los 2 minutos, porque **pudo haber salido**. Nunca se reenvía.

## 14. Protección del consentimiento

Solo un botón «Sí» auténtico crea permiso. El webhook verifica:

- referencia con hash;
- cuenta y empresa;
- chat único resuelto por el id remoto;
- en la B.3.1, que ese chat conserve el id remoto de la solicitud;
- teléfono;
- mensaje citado (wamid);
- sesión abierta;
- orden y vigencia.

En el control del seguimiento, el permiso debe cumplir todo esto:

- estar en `reservado` y vinculado a esta operación;
- ser `si`, `interno` y de esta sesión;
- estar vigente;
- tener el evento verificado;
- no tener compra (`compra_posterior`), exclusión ni reclamación;
- no tener mensajes posteriores del destinatario.

**Lo que nunca crea permiso:**

- El texto libre «Sí», «Claro», «De acuerdo» o «Sí, avísame» (C35).
- Un «No» posterior: prevalece (D54).
- Las pulsaciones de prueba interna: no cuentan como comerciales (E76).

**Comportamiento conservador heredado de la B.2:** una segunda pulsación del mismo «Sí» es un mensaje posterior del destinatario y suspende el permiso (C36).

## 15. Protección del destinatario

- El destinatario se resuelve **solo en el servidor**: Vault → `tel_rd` → hash comparado con `b3_config`.
- El navegador solo envía `{accion}`. Un teléfono, una conversación o una cuenta en el cuerpo se ignoran (X88).
- La conversación debe ser única en la empresa y en WhatsApp. Su id remoto debe ser único en toda la base y la cuenta debe estar activa, ser de WhatsApp y pertenecer a esta empresa y a ninguna otra.
- No hay conversación alternativa ni sustitución automática: ante cualquier diferencia se bloquea, y si cambió la identidad se apaga el laboratorio.

## 16. Protección multiempresa

- El servicio opera solo sobre Morla (constante). Una operación de otra empresa devuelve `reserva_inexistente` y no se toca (B25).
- Un administrador de otra empresa no inicia sesión, no ve la sesión de Morla y no controla sus operaciones (A12, E73).
- La cuenta de Zernio no puede pertenecer a otra empresa (`cuenta_de_otra_empresa`).

## 17. Matriz completa de pruebas

Fuente: [scripts/probar-luna283b31.mjs](../scripts/probar-luna283b31.mjs). Evidencia: [pruebas-b31.json](evidencias/luna283b31/pruebas-b31.json).

- **Banco:** PostgreSQL 17 aislado.
- **Proveedor:** Zernio falso con el contrato oficial.
- **Protocolo:** el mismo módulo que la Edge Function.
- **Red real:** bloqueada en el proceso.

Los casos 1–80 son los del encargo y X81–X90 son adicionales.

| Grupo | Casos | Resultado |
|---|---|---|
| A. Identidad del destinatario | 1–16 | 16/16 |
| B. Ciclo de vida de sesiones | 17–32 | 16/16 |
| C. Consentimiento | 33–47 | 15/15 |
| D. Concurrencia e idempotencia | 48–64 | 17/17 |
| E. Protecciones generales | 65–80 | 16/16 |
| X. Adicionales | 81–90 | 10/10 |
| **Total** | **90** | **90/90** |

Casos adicionales:

- X81: Edge Function vieja.
- X82: control incoherente.
- X83: excepción del transporte.
- X84: otra `conversationId`.
- X85: disparador.
- X86: los botones nacen al reclamar.
- X87: vencimiento de la reserva.
- X88: el navegador no elige destino.
- X89: carrera entre control y apagado.
- X90: candado del propietario.

Cada nombre de caso en la evidencia coincide con el del encargo. Los casos de bloqueo exigen tres cosas a la vez: `ok:false`, **0 llamadas al proveedor** y **ninguna operación utilizable** (`reservado` o `transmitiendo`).

## 18. Resultados anteriores y posteriores

**Reproducción:** [reproduccion-antes.json](evidencias/luna283b31/reproduccion-antes.json) frente a [reproduccion-despues.json](evidencias/luna283b31/reproduccion-despues.json).

| Fallo | Antes (B.3) | Después (B.3.1) |
|---|---|---|
| Conversación remota cambiada | control `{ok:true}`, reserva utilizable | control genérico `faltan_identificadores`; con identidad: `conversacion_remota_cambio`; reserva `invalidado`; laboratorio apagado |
| Reserva de la sesión A en la sesión B | `{ok:true}` | genérico `faltan_identificadores`; con la identidad de A: `reserva_no_disponible` (invalidada al cerrar A) |

**Pruebas de la B.2/B.3 con la B.3.1 instalada:**

| Suite | Informado (B.2/B.3) | Real ahora |
|---|---|---|
| `probar-luna283b23.mjs` | 208 | **208/208**, críticas 50/50 |
| Interfaz | 15 | **15/15** |
| Examen Hermes B.2/B.3 | 88 | **88/88** (acumulado 653) |
| Auditoría rápida B.2/B.3 | 21 | **21/21** |
| Reversión B.2/B.3 | 10 | **10/10** (sobre la B.2/B.3 sola) |

Los números coinciden. Evidencia: [regresion-b23.json](evidencias/luna283b31/regresion-b23.json).

**Ajustes legítimos por el cambio de contrato** (ninguna expectativa de seguridad se debilitó):

- Las llamadas `solicitud` y `control` usan `reservar` y `control {mensaje, sesion, clave}`. El ayudante del examen traduce el nombre viejo; si no lo hiciera, un caso «no envió» pasaría solo por `contrato_obsoleto`.
- **«Sesión vencida»:** el barrido cierra la sesión antes de reservar, así que el motivo es `sin_sesion` (antes `sesion_vencida`). Se sigue exigiendo `ok:false`, 0 llamadas y la sesión en `vencida`.
- **«100 intentos de exceder el límite»:** desde la B.3.1 hay una operación en curso a la vez, así que ahora son 5 olas de 20 intentos simultáneos con el ciclo completo más 20 extra. Siguen siendo exactamente 5.
- **«Cierre con un envío en curso»:** primero se reclama la operación y después se cierra la sesión. Un `reservado` sin reclamar ahora se **invalida**, no queda incierto.
- **«Reinstalar la B.2/B.3»:** se reaplica la B.3.1 después, que es el orden obligatorio.
- **La reversión de la B.2/B.3** se valida sin la B.3.1 (la reversión de la B.3.1 va antes).

## 19. Resultados de las pruebas de estrés

| Prueba | Resultado |
|---|---|
| 100 controles concurrentes sobre una reserva (D64) | 1 reclama, 99 `reserva_no_disponible` |
| 100 registros concurrentes | 1 aplicado |
| 100 flujos completos de la Edge Function (D64) | **1** llamada al proveedor, 1 transmisión |
| Doble clic (D48) | 1 transmisión |
| Dos reservas o dos controles simultáneos (D49, D50) | 1 |
| 20 rondas de control y apagado simultáneos (X89) | se cumple el invariante: nunca queda una operación autorizada después del apagado |
| Suite B.2/B.3, grupo F (concurrencia) | 25/25, incluidas 100 reservas simultáneas (resultado 1) y 50 seguimientos con un «Sí» (resultado 1) |
| Auditoría rápida | 50 controles → 1; 50 flujos → 1 llamada |

En X89, las 20 rondas las ganó el control. La rama contraria (apagado primero) la cubre B20.

## 20. Evidencia de cero mensajes reales

- Ninguna prueba usa credenciales de Zernio. El proveedor es falso.
- `globalThis.fetch` queda **bloqueado** en la suite y en la auditoría rápida, y cualquier intento se cuenta. Resultado: `llamadas_http_reales: 0` en [pruebas-b31.json](evidencias/luna283b31/pruebas-b31.json) y [auditoria-rapida-banco.json](evidencias/luna283b31/auditoria-rapida-banco.json).
- E80 verifica que el transporte real (`enviarZernio` con el `fetch` global) no llega a la red, y que `net.llamadas` (pg_net del banco) está en 0.
- En producción no se ejecutó ninguna escritura ni ningún despliegue. Siguen `luna-prueba-interna` v1 y `zernio-webhook` v21, y hay 0 mensajes de seguimiento en los chats.

## 21. Estado de producción consultado en solo lectura

Evidencia: [estado-produccion.json](evidencias/luna283b31/estado-produccion.json). Se obtuvo con `BEGIN READ ONLY … ROLLBACK` por la API de administración; de los secretos solo se leen nombres. **23/23 OK:**

- Laboratorio desactivado.
- Número del propietario **no registrado** (0 secretos `luna_prueba_interna%`).
- 0 sesiones y 0 mensajes internos.
- **B.3.1 no publicada** (sin migración y sin funciones nuevas).
- Servicio privado.
- Edge Functions sin cambios.
- Simulación y `LUNA_27_ENVIO_REAL` ausente.
- Botones reales apagados.
- 0 solicitudes o permisos reales o internos, y 0 envíos.
- Auditoría diaria con el mismo horario, comando y destinatario.
- Agente normal intacto.
- WhatsApp recibiendo mensajes (últimas 24 h).

## 22. Estado del piloto caja1

Sin cambios:

- Activo, 7 días.
- Inicio 17/12/2026 15:24:42 y fin 24/12/2026 15:24:42 (hora local), las mismas fechas.
- Un solo participante: caja1. caja2 no participa.
- Ningún piloto en otras empresas.

La B.3.1 no toca tablas ni funciones del piloto (huella comprobada en E77, E78 y en la validación de la reversión).

## 23. Riesgos pendientes

1. **Sin atomicidad entre la base y el HTTP** (sección 13). Mitigado con reclamación única, cero reintentos e incierto retenido. **No se afirma entrega exactamente una vez.**
2. **Clasificación de 400–404:** Zernio no documenta de forma explícita «nada salió» para esos códigos. Se tratan como `fallido`, pero el permiso **no** se reutiliza. El único efecto sería un mensaje no confirmado al número del propietario.
3. **Cambios de metadatos después de reclamar:** una vez reclamada, la transmisión usa los datos canónicos capturados en ese instante. Un cambio posterior ya no la detiene (la ventana es de milisegundos y queda registrada).
4. **Doble pulsación del «Sí»** suspende el permiso (conservador, heredado de la B.2).
5. **Pendiente de prueba real:**
   - que el plan de Zernio de Morla acepte botones interactivos;
   - el formato real del `conversationId` que responde Zernio;
   - el evento `button_reply` real.
6. **Pendiente de despliegue:** la SQL de la B.3.1 y la Edge Function `luna-prueba-interna`. Producción sigue con la B.3, que es vulnerable a los dos fallos, pero con el **laboratorio apagado y sin número**, así que hoy no se puede explotar.

## 24. Procedimiento de despliegue

Requiere autorización del propietario.

1. Comprobación previa (solo lectura): `node scripts/luna283b31/auditoria-rapida.mjs --solo-produccion`. Debe salir 1/1 PASS con el laboratorio apagado.
2. **SQL primero:** `node scripts/correr-sql.mjs sql/luna_seguimiento_283b31.sql`. Con la Edge Function vieja todavía activa, nada se puede reservar (`contrato_obsoleto`).
3. **Edge Function después:** `node scripts/desplegar-funcion.mjs luna-prueba-interna`, con JWT activo.
4. Verificación: `node scripts/luna283b31/estado-produccion.mjs`. Hay que ajustar dos comprobaciones esperadas: `b31_no_publicada` pasa a ser publicada y `luna-prueba-interna` pasa a v2.
5. El laboratorio sigue **apagado**. Encenderlo es un paso aparte del propietario (`b3_registrar_destinatario` y luego `b3_autorizar`).

En cualquier orden y en cualquier punto intermedio, nada se transmite (sección 9).

## 25. Procedimiento de reversión

1. `node scripts/correr-sql.mjs sql/luna_seguimiento_283b31_revertir.sql`. Hace lo siguiente:
   - apaga el laboratorio y **pone el candado** `b3_config_bloqueo_b31_revertido` (`CHECK (not habilitada)`);
   - cierra las sesiones;
   - convierte los estados nuevos: `reservado` → `cancelado`, `transmitiendo` → `incierto`, `invalidado` → `cancelado`;
   - cancela los permisos internos vigentes;
   - restaura las funciones **literales** de la B.3;
   - elimina las 6 funciones nuevas y el disparador.
2. Volver a desplegar la Edge Function anterior (`git show 0c64ab06d:supabase/functions/luna-prueba-interna/index.ts`).

La B.3 sola es vulnerable: con el candado, `b3_autorizar` falla. Solo el propietario puede quitarlo, y solo después de volver a aplicar la B.3.1 (`alter table luna_privada.b3_config drop constraint b3_config_bloqueo_b31_revertido`). Volver a aplicar la B.3.1 no lo quita por sí sola (validado).

Validación: [validacion-reversion.json](evidencias/luna283b31/validacion-reversion.json), 12/12. Incluye:

- migración con una reserva vieja que queda invalidada por el relleno;
- idempotencia;
- reversión y candado;
- historial conservado;
- piloto, facturas y cron intactos;
- nueva aplicación de la B.3.1.

## 26. Comandos exactos para la auditoría de Codex

```bash
git checkout feat/mercancias-filtros && git pull
# Rápido (≈1 min, banco aislado + producción en solo lectura; no envía nada):
node scripts/luna283b31/auditoria-rapida.mjs
node scripts/luna283b31/auditoria-rapida.mjs --sin-produccion
node scripts/luna283b31/auditoria-rapida.mjs --solo-produccion
# Los dos fallos, antes y después:
node scripts/luna283b31/reproducir-codex.mjs antes
node scripts/luna283b31/reproducir-codex.mjs despues
# Suite completa B.3.1 (≈2 min) y migración/reversión:
node scripts/probar-luna283b31.mjs
node scripts/luna283b31/validar-reversion.mjs
# La migración es reproducible desde la plantilla (no debe haber diferencias):
node scripts/luna283b31/armar-sql.mjs && git diff --stat sql/
# Regresión B.2/B.3 (opcional, ≈8 min):
node scripts/probar-luna283b23.mjs
```

## 27. Checklist de aceptación independiente

| Criterio | Estado | Cómo |
|---|---|---|
| Ambos fallos reproducidos | ✅ | ejecución (`reproduccion-antes.json`) |
| Ambos fallos corregidos | ✅ | ejecución (`reproduccion-despues.json`, A4, B21) |
| Un cambio de conversación bloquea la transmisión | ✅ | ejecución (A4, A5, A15, C39) |
| Una sesión nueva no autoriza reservas antiguas | ✅ | ejecución (B21, B22, D63) |
| El control genérico sin identidad falla | ✅ | ejecución (B27, B28, X81) |
| Cada reserva se reclama una sola vez | ✅ | ejecución (D50, D64) y disparador (X85) |
| La concurrencia no duplica transmisiones | ✅ | ejecución (D48, D64, X89) |
| La revocación bloquea nuevas transmisiones | ✅ | ejecución (C42, D54, B20) |
| Los inciertos no generan reenvíos | ✅ | ejecución (D55, D59, D60, D62, X83) |
| El consentimiento positivo sigue funcionando | ✅ | ejecución (C33) |
| El rechazo sigue funcionando | ✅ | ejecución (C34, D54) |
| Las regresiones relevantes pasan | ✅ | ejecución (208, 21, 88, 15 y 10) |
| Sin fallos de seguridad críticos pendientes | ✅ | revisión (sección 23: riesgos no críticos y documentados) |
| Migraciones probadas localmente | ✅ | ejecución (PostgreSQL 17 aislado) |
| Reversión comprobada | ✅ | ejecución (12/12) |
| Laboratorio apagado en producción | ✅ | lectura de producción |
| Seguimientos en simulación | ✅ | lectura de producción |
| Piloto caja1 intacto | ✅ | lectura de producción |
| Cero transmisiones reales | ✅ | ejecución (red bloqueada) y producción |
| Informe completo | ✅ | este documento |
| Auditoría rápida funciona | ✅ | ejecución (15/15 banco, 1/1 producción) |

Cómo se verificó cada punto:

- **Verificado mediante ejecución:** todo lo marcado «ejecución».
- **Verificado mediante revisión de código:**
  - la Edge Function `index.ts` (Deno no se ejecuta en el banco; su protocolo es el módulo compartido, que sí se ejecuta);
  - los permisos de Supabase en producción (se ejecutan en el banco con roles equivalentes).
- **Simulado:** Zernio (contrato oficial), webhook y Vault.
- **Pendiente de prueba real:** la sección 23, punto 5.
- **Pendiente de despliegue:** la SQL de la B.3.1 y `luna-prueba-interna` v2.

## 28. Commits realizados

- `<hash B.3.1>`: Luna 2.8.3-B.3.1, control final con identidad de la operación (SQL, reversión, módulo compartido, Edge Function sin desplegar, pruebas, auditoría rápida y evidencias).

## 29. Recomendación sobre la futura prueba personal

1. Que Codex audite la B.3.1 (sección 26).
2. Con la autorización del propietario, publicar la B.3.1 (sección 24, SQL y luego Edge Function) y verificar en solo lectura.
3. Solo después: el propietario registra su número por SQL (`b3_registrar_destinatario`), escribe primero desde ese WhatsApp (ventana de 24 h) y autoriza una ventana corta (`b3_autorizar`, por ejemplo 30 min).
4. Una sesión: 1 solicitud, la pulsación del «Sí» y 1 seguimiento. Después, cierre y `b3_desactivar`.
5. Revisar en el laboratorio los estados `enviado` con id confirmado, y en la base que no quede nada en `reservado`, `transmitiendo` ni `incierto`.

## 30. Acciones que requieren autorización del propietario

- Publicar la B.3.1 en producción (SQL y Edge Function).
- Registrar su número personal en Vault (`b3_registrar_destinatario`).
- Autorizar temporalmente el laboratorio (`b3_autorizar`).
- Realizar la primera prueba real con su WhatsApp.
- Quitar el candado de reversión, si alguna vez se revierte.
- Cualquier activación comercial (etapa 2.8.3-C), que **no** está iniciada.
