# Luna 2.8.3-C — Consentimiento comercial real por botones de WhatsApp + seguimientos automáticos

Informe para la auditoría independiente de Codex. Fecha: 27/12/2026. Rama `feat/mercancias-filtros`.
**Nada de esta etapa está aplicado ni publicado en producción.**

> **Actualización 28/12/2026:** la migración y la activación se corrigieron en la 2.8.3-C.1. Donde difieran (§13, §18, §19, §21), vale `docs/CRM_LUNA_ETAPA_2_8_3_C1_AUDITORIA_CODEX.md`.

## 1. Resumen ejecutivo

- Queda lista la infraestructura completa para que Luna:
  - pida permiso de seguimiento con botones reales («Sí, escríbeme» / «No, gracias»);
  - registre la pulsación verificada;
  - use ese permiso para un único seguimiento automático.
- Todo nace **apagado**. Hay controles independientes por empresa y, por CHECK, solo Morla puede encenderlos.
- Se probó con un banco PostgreSQL aislado y un Zernio **falso** con el contrato oficial:
  - suite nueva: **39/39** pruebas;
  - **0** llamadas de red reales, **0** llamadas a GPT, **US$0**.
- Producción no cambió:
  - Luna 3.2.3-A (`crm-agente` v62), piloto al 50 %;
  - solicitudes y captura reales apagadas;
  - **0 permisos reales**, **0 mensajes reales** de esta etapa.
- **La integración real con Zernio NO está validada.** Solo se usó el proveedor simulado. Antes del piloto hace falta la prueba privada (§21).

## 2. Arquitectura

```
Cotización de Luna (motor nuevo, piloto)  ──►  2.7.7 detecta y evalúa (oportunidades_27)
          │
          ▼  cron luna-283c-solicitar (cada 3 min, NO aplicado)
luna-seguimiento {accion:"consentimiento"} ─ consentimientoReal.mjs
  candidatas → reservar → control (re-verifica TODO, crea botones) → Zernio 1 vez → registrar
          │
          ▼  el cliente pulsa
zernio-webhook ─ datosBotonWebhook → luna283b2_boton_webhook → b1_procesar_evento   (sin GPT)
zernio-webhook ─ texto libre → luna283c_texto_webhook → b1_aplicar_texto             (revoca, nunca otorga)
          │
          ▼  18 h + horario + ventana
evaluar_una_27 → permiso_boton_b2 → permiso_boton_estado_b2 (+ compuerta C) → luna-27-enviar (sin cambios)
```

Se reutiliza sin cambios todo lo que ya funciona:
- en B.2: botones opacos con hash, `b1_procesar_evento` e idempotencia por id de evento;
- el seguimiento 2.7 a 2.8.3-B.3.1: reservas, control final, conciliación sin reenvío y límites.

## 3. Cambios

| Archivo | Qué |
|---|---|
| `sql/luna_seguimiento_283c.sql` | Controles `consentimiento_c`, lista de prueba, historial, reemplazo del CHECK, elegibilidad, servicio `luna283c_servicio`, `luna283c_texto_webhook`, `luna283c_admin`, compuerta C en `permiso_boton_estado_b2`, candado en `permiso_reservar_b2`, índices anti-duplicado |
| `sql/luna_seguimiento_283c_revertir.sql` | Reversión idempotente (probada) |
| `sql/luna_seguimiento_283c_cron.sql` | Programador (no aplicado) |
| `sql/luna_seguimiento_283c_activar.sql` | Procedimiento de activación: prueba privada / piloto / apagado |
| `supabase/functions/_shared/consentimientoReal.mjs` | Protocolo de envío de la solicitud y del texto libre (mismo código en banco y Edge) |
| `supabase/functions/luna-seguimiento/index.ts` | Acción `consentimiento`. Exige el secreto `LUNA_283C_SOLICITUD_REAL='si'` |
| `supabase/functions/zernio-webhook/index.ts` | Texto libre en una conversación con solicitud C. **No frena al agente** |
| `src/components/whatsapp/LunaConsentimientoC.jsx` | Tarjeta dentro de la bandeja de seguimiento: ver, evidencia, revocar, pausar |
| `src/components/whatsapp/LunaSeguimiento.jsx` | Monta la tarjeta (2 líneas) |
| `scripts/luna27/banco.mjs` | Instala la 283c después de la B.3.1, con una forma mínima de `luna_prod` |
| `scripts/probar-luna283c.mjs` | Suite A/B/C/D/X/R |
| `scripts/probar-luna283b1.mjs`, `scripts/probar-luna283b23.mjs` | Corren sin la 283c (prueban su etapa tal como se publicó; ver §14) |
| `scripts/luna283c/*` | Auditor, estado de producción y lectura del inventario (solo lectura) |

## 4. Estado inicial y final de producción

Leído en solo lectura el 27/12/2026: `docs/evidencias/luna283c/estado-produccion.json`. **Es igual al inicio y al final** (no se aplicó nada).

- **Luna:** `crm-agente` v62 (3.2.3-A). Todavía no hay decisiones posteriores a la v62 en `luna_prod.decisiones`. El piloto está al 50 % y solo en WhatsApp.
- **`config_27` de Morla** (lo habilitó Codex):

  | Parámetro | Valor |
  |---|---|
  | `modo` | `automatico` |
  | `envio_real_autorizado` | `true` |
  | Espera | 18 h |
  | Límite diario | 20 |
  | Días entre seguimientos al mismo cliente | 7 |
  | Horario | 9–18 |
  | `consentimiento_auto` | `false` |
  | Solo plantillas del sistema | sí |

- **`consentimiento_b1`:** `simulacion=true`, `envio_real_solicitudes=false`, `captura_real=false`. El CHECK `consentimiento_b1_sin_real` sigue intacto.
- **Contadores:**
  - 0 solicitudes y 0 permisos en modo real;
  - 0 consentimientos escritos;
  - 0 intentos y 0 seguimientos enviados.
- **Programador:** no hay cron de la 283c.
- **Laboratorio B.3:** apagado.
- **Edge Functions:**

  | Función | Versión |
  |---|---|
  | `luna-seguimiento` | v5 |
  | `zernio-webhook` | v24 |
  | `luna-prueba-interna` | v3 |

## 5. Compatibilidad verificada con Zernio

| Necesidad | Documentación oficial | Uso aquí |
|---|---|---|
| Enviar botones | `POST /v1/inbox/conversations/{id}/messages` con `accountId`, `message` y `buttons` (máx. 3; se usan `title` y `payload`) | Dos botones: `payload` = referencia opaca `lc1.<244 bits>` |
| Id del mensaje enviado | 200 → `data.messageId` (en WhatsApp es el wamid crudo) y `data.conversationId` | Sin `messageId` → **incierto**. Si `conversationId` es distinto al esperado → incierto |
| Pulsación | `message.received` con `metadata.interactiveType='button_reply'` e `interactiveId` = el id enviado | La referencia se busca por su hash |
| Mensaje original | `metadata.quotedMessageId` = `context.id` crudo, que **puede diferir** del id guardado; `metadata.quotedMessage.platformMessageId` = el id guardado (solo WhatsApp y solo si está guardado) | Se aceptan los dos (prueba B05) |
| Deduplicación | El `id` del evento es estable en reintentos y reentregas (hasta 7 reintentos en unas 51 h) | `b1_eventos` (modo, evento_id) es único |
| Autenticidad | HMAC-SHA256 opcional en `X-Zernio-Signature` (v1, sin marca de tiempo) | `zernio-webhook` ya exige `ZERNIO_WEBHOOK_SECRET` (401 sin firma válida) |
| Idempotencia | `Idempotency-Key` guardada 24 h. Si coincide reproduce solo el 2xx; 409 = en curso; 422 = cuerpo distinto; un 5xx de Meta se guarda y responde 502 | Clave = id de la reserva. **Nunca hay reintento automático** |

La OpenAPI v1 deja de tener soporte el **7/03/2027**. Eso queda anotado como riesgo en §22.

## 6. Documentación oficial utilizada (consultada el 27/12/2026)

- Zernio:
  - https://zernio.com/openapi.json (versión `1.20261227.113337`)
  - https://docs.zernio.com/messages/send-inbox-message
  - https://docs.zernio.com/webhooks
  - https://docs.zernio.com/webhooks/inbox/message-received
  - https://docs.zernio.com/guides/idempotency
- Meta:
  - https://developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages (máx. 3 botones; título ≤ 20; id ≤ 256; cuerpo ≤ 1024)
  - https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/components (`interactive.button_reply`, `context.id`)
  - https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages (ventana de atención de 24 h)
  - https://developers.facebook.com/docs/whatsapp/overview/getting-opt-in (el permiso debe nombrar a la empresa y lo que se recibirá)
  - https://developers.facebook.com/docs/whatsapp/updates-to-pricing/new-template-guidelines (utilidad frente a marketing)

## 7. Flujo de consentimiento

1. **Quién recibe la solicitud.** Solo cotizaciones *confirmadas* que Luna (motor nuevo) envió de verdad en esa conversación, es decir, con una fila en `luna_prod.decisiones` con `modo='nuevo'` y el mismo id de mensaje. Las del vendedor y las del otro 50 % no.
2. **`c_motivo_solicitud` exige todo esto:**
   - empresa y canal: empresa habilitada, WhatsApp por Zernio, cuenta activa de la empresa, destinatario verificado y que no sea un grupo;
   - contacto: no es personal, suplidor, interno, solo humano, en observación ni en pausa; no está excluido, no tiene el agente pausado, no tiene vendedor asignado y no es la conversación del laboratorio;
   - la cotización: pieza identificada, oportunidad abierta, sin compra, sin vínculo de caja y sin rechazo;
   - la conversación: sin reclamo ni tema sensible (pagos, comprobantes, devoluciones, garantías, pedidos, quejas, envíos con problema, «no me escriban»); sin respuesta del cliente ni actividad de un vendedor después de la cotización; sin despedida;
   - permisos previos: sin `crm_no_seguir` ni revocación, sin permiso vigente, sin solicitud previa para esa cotización (nunca se repite), sin solicitud pendiente para ese cliente y sin un «No» anterior;
   - tiempo: ventana de 24 h abierta, cotización de menos de 90 min, posterior al corte de históricas y a la fecha de inicio.
3. **El seguimiento debe caber en la ventana.** Con 18 h de espera y horario 9–18, solo se pide permiso si el seguimiento cae antes de que cierre la ventana: `programado ≤ ahora + 24 h − margen − 30 min`.
   - Ejemplo: una cotización de las 08:30 daría el seguimiento a las 09:00 del día siguiente, ya fuera de la ventana, así que **no se pide** (prueba A10).
   - En la práctica: cotizaciones de lunes a viernes (y domingo) entre las 10:30 y las 19:45, aproximadamente. La evaluación de la 2.7 corre de 08:00 a 19:59 y la solicitud debe salir dentro de los 90 min siguientes a la cotización.
4. **Texto (C1-v1), en tuteo:**

   > ¿Te parece bien que te escribamos **mañana** por aquí, desde Repuestos Morla, para darle seguimiento a esta cotización de *pieza*? Es solo sobre esta cotización; si prefieres que no, te seguimos atendiendo igual.

   - Dice «mañana» solo si el seguimiento cae mañana.
   - No lleva precio ni existencia.
   - Lo reconoce `es_solicitud_consentimiento_277`, así que no cuenta como «actividad posterior».
5. **Envío** (reservar → control → transmitir → registrar):
   - `reservar` tiene candado por empresa, límite de 5 al día e índice único por cotización.
   - `control` vuelve a verificar todo y reclama la reserva **una sola vez**. Ahí nacen los botones; la base guarda solo su hash.
   - Se hace **una** transmisión, con la clave de idempotencia.
   - `registrar` exige el `messageId` y la misma conversación.
6. **Pulsación «Sí».** Pasa por el camino B.2 sin cambios (cuenta → empresa, conversación única, mensaje del cliente guardado, referencia opaca, destinatario, cuenta, canal, cita del mensaje original, vigencia, orden). Crea **un** permiso con evidencia mínima:
   - evento del proveedor, mensaje original, solicitud, texto y versión presentados, botón, fechas;
   - alcance: 1 uso, ≤ 14 días, solo seguimiento de esa cotización.

   No se manda «gracias» y no se llama a GPT.
7. **Seguimiento.** El de la 2.7, sin cambios: biblioteca cerrada de plantillas y 20 al día. La compuerta C añade:
   - solicitud C realmente enviada y evento verificado;
   - piloto encendido y sin pausa;
   - ningún mensaje del cliente desde la solicitud;
   - máximo 3 al día del piloto.

## 8. Flujo de revocación

- **Botón «No, gracias»:** rechazo registrado. No hay seguimiento y nunca se vuelve a pedir (`rechazo_previo`). Un «Sí» viejo posterior no lo cambia: prevalece la negativa.
- **Texto libre** (zernio-webhook → `luna283c_texto_webhook` → `b1_aplicar_texto`):
  - «No me escriban» y similares: revocación general, con rastro permanente (`b1_exclusion`).
  - «Ya lo compré», «No necesito la pieza», «Cancelar», «No gracias»: negativa o suspensión.
  - Cualquier otro texto suspende el permiso.
  - «Sí», «Ok», «Dale», «Perfecto», «Claro», «Está bien» escritos **nunca** otorgan permiso.
- **Doble defensa:** aunque el texto no llegara por el webhook, la compuerta C bloquea cuando hay un mensaje del cliente posterior a la solicitud. Además, `evaluar_una_27` sigue detectando el «no contacto».
- **Administrador:** puede revocar o suspender. Un toque viejo nunca reactiva nada (B07).

## 9. Protección de contactos privados

- Nunca se pide permiso a:
  - contactos con modo personal, suplidor, interno, solo humano, observación o pausa (`luna_prod.contacto_modo`, por teléfono o por conversación);
  - la lista privada (`_ia_conversacion_excluida`), un agente pausado, un vendedor asignado o un grupo;
  - la conversación del laboratorio B.3;
  - el **número del propietario y remitente**, que es el WhatsApp de Morla.
- Modo laboratorio: solo los números de la lista de prueba. Esa lista se llena desde el Vault con el procedimiento SQL; **la app no acepta teléfonos**. Ningún cliente real entra en la prueba privada (X02, X05).

## 10. Prevención de duplicados

| Riesgo | Control | Prueba |
|---|---|---|
| 10 webhooks idénticos | Índice único (modo, evento_id) | C01: 1 aceptado y 9 duplicados |
| 10 pulsaciones simultáneas | `for update` de la solicitud + permiso único por solicitud | C02: 1 permiso |
| 10 procesos de solicitud | Candado por empresa + índice único por cotización + clave única | C03: 1 transmisión |
| 10 lotes de seguimiento | Reserva del permiso y del intento (2.7/B.2) + candado del límite del piloto | C03: 1 envío; límites 5 y 3 respetados |
| Red caída tras aceptar | Incierto, sin reenvío; conciliación que solo lee el historial | C04 |
| Tiempo agotado o resultado tardío | Incierto definitivo; un registro tardío se rechaza | C05 |
| Reinicio a mitad de la transmisión | El barrido la pasa a incierta (retenida) | C05 |
| Pausa con trabajo en cola | `control` y el control final la respetan | C06 |
| «Sí» y luego «No» / «No» y luego un «Sí» viejo | Prevalece la negativa | B07 |

## 11. Integración con ventas y compras

- Un vínculo de caja (seleccionado, vinculado o en fallo) bloquea la solicitud y el seguimiento.
- Una factura al mismo cliente después de la cotización deja la oportunidad como **comprada** y no se escribe (A07, D03).
- **Riesgo:** una venta de contado sin cliente identificable no se puede vincular. Por eso el permiso dura un solo uso y un mensaje posterior del cliente lo anula.
- Si la pieza se agota antes del seguimiento, no se escribe (D06).

## 12. Integración con la memoria de Luna

- La pulsación la procesa la base **antes** que el agente. `procesarBotonWebhook` devuelve `true` y zernio-webhook no despierta al agente: **0 tokens**.
- La pulsación no cambia nada de lo que Luna recuerda (D01):
  - moto, pieza, cotización, cliente, precio ni producto;
  - tampoco crea decisiones de Luna ni mensajes del agente.
- No cuenta como respuesta comercial que cancele su propio seguimiento. La pulsación verificada se excluye de `respuesta_posterior_283`.

## 13. Límites y pausa de emergencia

- **Controles independientes** en `consentimiento_c`:

  | Control | Valor inicial / regla |
  |---|---|
  | `solicitud_real`, `captura_real`, `seguimiento_piloto` | apagados |
  | `pausa` | apagada |
  | `modo` | `laboratorio` / `piloto` |
  | Canal | solo `whatsapp` |
  | Solicitudes por día | ≤ 5 |
  | Seguimientos por día | ≤ 3, **además** de los 20 generales |
  | Minutos tras la cotización | ≤ 90 |
  | `inicio`, `excluir_antes_de` | sin fecha |
  | `activado_por`, `activado_en` | vacíos |

- **CHECK:**
  - nada se enciende sin inicio, corte de históricas y responsable;
  - no se puede pedir sin capturar;
  - solo Morla.
- **Disparador:** el responsable debe ser administrador de la empresa.
- **Banderas de `consentimiento_b1`:**
  - son un reflejo de `consentimiento_c`;
  - encenderlas a mano falla;
  - el CHECK nuevo `consentimiento_b1_real_solo_morla` reemplaza al viejo.
- **Pausa:**
  - la de `consentimiento_c` o la general de `config_27` detiene solicitudes y seguimientos, también los que ya están en cola;
  - desde la app se puede **pausar**;
  - **reanudar o activar** solo se hace con el procedimiento SQL.

## 14. Resultados A/B/C/D

`docs/evidencias/luna283c/pruebas-283c.json`: **39/39**.

| Grupo | Resultado | Qué prueba |
|---|---|---|
| A | 10/10 | Flujo completo, rechazo, silencio, texto libre, 8 frases de revocación, compra, el cliente vuelve a escribir, vendedor, ventana |
| B | 10/10 | Otra conversación, otra empresa, otro destinatario, otra cuenta, botón manipulado o vencido o sin cita, contactos excluidos, toque viejo, sin id del mensaje original, permiso escrito a mano, empresa no habilitada |
| C | 6/6 | Duplicados y concurrencia (§10) |
| D | 7/7 | TVS Stryker 125 (ver abajo) |
| X | 5/5 | Administración aislada por empresa, laboratorio, sin secreto, lote completo, procedimiento de activación y cron apagado |
| R | 1/1 | Reversión e reinstalación |

**Caso D, TVS Stryker 125.**
- Pieza: «CENTRO CLUTCH TVS 100/125 COMPLETO», código 004022.
- Inventario actual de Morla, leído en solo lectura: RD$2,430.85, existencia 1. No se asumió ningún valor anterior.
- Flujo comprobado: cotización → solicitud → «Sí» → memoria intacta → reloj adelantado → **un** seguimiento al proveedor simulado, sin precio ni existencia → **sin segundo envío**.
- Variantes: rechazo, compra, revocación, ventana vencida y pieza agotada → 0 envíos.
- Hallazgo: un mensaje que menciona el código interno no es cotización para el clasificador de producción, así que no se pide permiso (D07).

**Regresión** (`docs/evidencias/luna283c/regresion.json`):

| Suite | Resultado | Nota |
|---|---|---|
| B.3.1 | 90/90 | Con la 283c instalada |
| B.2/B.3 | 208/208 | Sin la 283c: fuerza a mano la captura real, que la 283c prohíbe a propósito |
| B.1 | 232/234 | Los 2 fallos son anteriores a esta etapa (el import de la B.2 y la regla `respuesta_posterior_283`); corrida sin la 283c |

## 15. Evidencia de cero mensajes reales

- La suite bloquea `fetch`: **0** llamadas reales. El proveedor es un Zernio falso que se llamó 48 veces.
- No se publicó ninguna Edge Function (`luna-seguimiento` sigue en v5 y `zernio-webhook` en v24) y no se aplicó ninguna migración ni cron.
- En producción hay 0 intentos de seguimiento y 0 seguimientos enviados.

## 16. Evidencia de cero permisos creados

- En producción hay **0** solicitudes y **0** permisos en modo real, y 0 consentimientos escritos.
- La tabla `consentimiento_c` no existe en producción.
- El auditor lo vuelve a comprobar en cada corrida.

## 17. Aislamiento por empresa

- **Empresa del evento:** sale solo de la cuenta de Zernio (`zernio_cuentas`, cuya clave primaria es el id de la cuenta).
- **Conversación:** debe ser única y pertenecer a esa empresa; los cruces se rechazan (B02, B04).
- **`luna283c_admin`:** usa `admin_27()`, que exige administrador de la empresa activa. La otra empresa no ve nada de Morla y un vendedor no tiene acceso (X01).
- **Activación:** solo Morla, por CHECK (B10).

## 18. Migraciones pendientes (NO aplicadas)

1. `sql/luna_seguimiento_283c.sql` (va después de la B.3.1).
2. Publicar `luna-seguimiento` y `zernio-webhook` con esta etapa.
3. `sql/luna_seguimiento_283c_cron.sql`.
4. Secreto `LUNA_283C_SOLICITUD_REAL` (solo al transmitir).

## 19. Activación

`sql/luna_seguimiento_283c_activar.sql`. Se corre a mano, un paso a la vez, editando el responsable.

- **Paso 1 — prueba privada.**
  - Modo laboratorio.
  - Número de prueba desde el Vault (`luna_283c_prueba_destino`): distinto al del propietario y remitente, y la lista vence en ≤ 2 días.
  - Límites: 1 solicitud y 1 seguimiento al día.
- **Paso 2 — piloto.**
  - Lista de prueba desactivada.
  - Límites: 5 solicitudes y 3 seguimientos al día.
  - Inicio y corte de históricas = ahora.
- **Paso 3 — apagar sin revertir.** Deja de pedir y sigue registrando los «No» que lleguen.
- **Pausa inmediata:** el botón de la app, o `update … set pausa = true`.

## 20. Reversión

`sql/luna_seguimiento_283c_revertir.sql` (probada en R01):
- apaga todo y cancela las solicitudes y los permisos C;
- restaura el CHECK `consentimiento_b1_sin_real`;
- restaura `permiso_boton_estado_b2` y `permiso_reservar_b2` con copias literales de producción del 27/12;
- retira las funciones nuevas;
- guarda las tablas nuevas como `c_respaldo_*`.

Reinstalar después es idempotente y vuelve apagado.

## 21. Prueba privada (procedimiento, NO ejecutado)

**Preparación**
1. El remitente de Morla es el WhatsApp personal del dueño. **No se asume que escribirse a sí mismo funcione**: se usa un segundo número que el dueño controla y autoriza por escrito, guardado en Vault (nunca en Git ni en el navegador).
2. Ese número debe caer en el 50 % del piloto de Luna; si no, la solicitud se bloquea con `fuera_del_piloto`. No se toca el porcentaje para forzarlo.

**Ejecución**
3. Aplicar §18 y el paso 1. Desde el número de prueba, pedir una pieza **un día de lunes a viernes, entre las 10:30 y las 19:00**. Luna cotiza; la solicitud sale en unos 20 min (detección cada 5 min, evaluación cada 15 y programador cada 3).

**Qué verificar con el proveedor real**
- **Solicitud:**
  - llegan los dos botones;
  - `data.messageId` queda guardado (`mensaje_proveedor_id`).
- **Pulsación:**
  - trae `interactiveType=button_reply` y el `interactiveId` exacto;
  - trae `quotedMessageId` o `quotedMessage.platformMessageId` igual al guardado; si no coincide ninguno, la captura falla (eso es lo seguro) y se documenta;
  - la firma es válida;
  - el id del evento se repite en los reintentos.
- **El mensaje que Zernio reenvía con `message.sent`:** que no duplique la fila guardada de forma que afecte el seguimiento.
- **Seguimiento:**
  - al día siguiente, entre 09:00 y la hora en que cierra la ventana, llega **uno**;
  - un segundo lote no repite.
- **Variantes:** «No, gracias» y «No me escriban» (cero seguimientos).

**Aprobación**
4. Si todo cuadra, Codex aprueba el paso 2. Ante cualquier duda: pausa y reversión.

## 22. Riesgos y limitaciones

- **Solo se validó con el proveedor simulado.** La correspondencia de la cita del mensaje original con el id guardado es la incógnita principal (Zernio advierte que `quotedMessageId` puede diferir). Si no coincide, **no se registra ningún permiso**: falla hacia lo seguro.
- **Ventana de 24 h sin plantilla aprobada.**
  - Solo se piden permisos para cotizaciones de entre las 10:30 y las 19:45, aproximadamente, de días cuyo siguiente sea hábil, es decir, ninguna del sábado.
  - Fuera de la ventana no hay modalidad válida, así que se bloquea con un motivo registrado.
  - Una plantilla de utilidad aprobada por Meta ampliaría esto. Queda fuera de esta etapa.
- **Una solicitud incierta** (sin `messageId`) nunca produce un permiso, aunque haya llegado. Se pierde ese permiso; no se reenvía.
- **Pulsaciones repetidas del cliente** (eventos distintos) cuentan como mensajes posteriores y anulan el permiso. Es una decisión conservadora (C02).
- **Ventas de contado sin cliente identificable:** no se vinculan (§11).
- **Tono:** la solicitud tutea, pero la plantilla P1 del seguimiento es de «usted» y está controlada por el sistema. No se tocó.
- **Latencia del webhook:** el texto libre añade una llamada a la base por cada mensaje entrante de WhatsApp. Responde enseguida si no hay solicitud C.
- **La tarjeta vieja «Consentimiento de WhatsApp» (B.1)** muestra «DESACTIVADO» fijo. La tarjeta nueva muestra el estado real.
- **Zernio v1** deja de tener soporte el 7/03/2027.

## 23. Recomendación final

1. Auditar el código y correr `node scripts/luna283c/auditar.mjs --sin-gasto`.
2. Si Codex aprueba, aplicar §18 y hacer **solo la prueba privada** (paso 1) con un número distinto al de Morla.
3. No pasar al piloto (paso 2) hasta confirmar con el proveedor real el `messageId`, la cita del mensaje original y el «Sí» y «No» de extremo a extremo.
4. Mantener el seguimiento general y el piloto al 50 % tal como están.
