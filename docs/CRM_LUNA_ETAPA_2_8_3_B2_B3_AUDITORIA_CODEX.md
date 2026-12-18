# Luna 2.8.3-B.2 + B.3 — Autorización manual eliminada, botones con Zernio y prueba interna preparada

**Para:** auditoría independiente de aceptación de Codex.
**Fecha:** 17/12/2026 (America/Santo_Domingo).
**Rama:** `feat/mercancias-filtros`.
**Commits:** ver §42.

## 1. Resumen ejecutivo

| Estado | ¿Cumplido? |
|---|---|
| Desarrollo terminado | **Sí** |
| Pruebas simuladas aprobadas | **Sí** (208/208 + interfaz 15/15 + examen 88/88) |
| Preparado para la prueba interna | **Sí**: falta solo el número y la autorización del propietario (§38–§39) |
| Integración real verificada | **No**: requiere la prueba interna autorizada |
| Producción comercial autorizada | **No** |

**Fallo de Codex corregido (B.2-A).**
- Una nota administrativa (`luna27_accion('consentimiento')`) habilitaba un seguimiento: antes, **1 envío simulado**.
- Ahora la acción está **retirada**, y además la base exige, en **toda** ruta de transmisión, un permiso por botón verificado.
- Ese permiso se exige en la evaluación y en un disparador sobre `intentos_27`, así que vale aunque se llame directo a una RPC o se inserte a mano.
- Reproducción: **antes 2/10** variantes sin envío; **después 10/10**.

**Los cuatro puntos pendientes de Zernio, resueltos (B.2-B):**
1. **Conversación correcta:** la base la resuelve por empresa (de la cuenta) más la conversación de Zernio, y debe ser única. Si es ambigua, se bloquea.
2. **La pulsación no cuenta como respuesta comercial:** se exceptúa solo el mensaje exacto de la pulsación verificada; cualquier otro mensaje sigue suspendiendo.
3. **El botón se intercepta antes del agente:** `zernio-webhook` guarda el mensaje como siempre y, si es un botón de Luna, no despierta al agente. Si falla, sigue el flujo normal y no otorga nada.
4. **Identificador real guardado:** wamid y id de Zernio, clave de idempotencia y resultado. Un 200 sin id, un timeout o un 5xx cuentan como incierto y nunca se reenvían.

**Un solo uso (B.2-C).** El permiso pasa por: disponible → reservado → consumido, incierto o cancelado. Se libera solo si la reserva se canceló antes de transmitir y sigue siendo legítimo.

**Reclamaciones (B.2-D).** Pieza mala, garantía, devolución, cobro doble, entrega o encargado: no se ofrece seguimiento ni se pide permiso; la cotización queda en revisión.

**Prueba interna (B.3).**
- Construida y **apagada**.
- Destinatario único guardado en Vault, que hoy está **pendiente** porque el propietario no lo ha entregado.
- Autorización temporal solo por SQL.
- Sesiones de 30 min y 5 mensajes, sin reintentos.
- Laboratorio en el administrador.

**Producción:**
- WhatsApp en simulación;
- 0 mensajes reales;
- piloto de caja de caja1 **intacto** (mismas fechas y participante).

## 2. Estado inicial

Evidencia: `docs/evidencias/luna283b23/estado-inicial.json`, todas las comprobaciones en OK.
- **WhatsApp:**
  - `modo = simulacion`, `envio_real_autorizado = false`, `consentimiento_auto = false`, `horas_espera = 18`;
  - `LUNA_27_ENVIO_REAL` ausente.
- **Piloto de caja:**
  - caja solo en Morla;
  - piloto **activo**, caja1 único participante, del 17/12 15:24:42 al 24/12 15:24:42;
  - sin primer uso todavía.
- **Consentimiento B.1:** solo simulación.
- **Envíos:** 0 intentos de envío.
- **Entrada de WhatsApp:** todo el WhatsApp entrante de Morla llega por **Zernio**, 478 mensajes en 7 días, todos con `source = zernio`.

## 3. Arquitectura final

```
MotoFlow (cotización) → b1_puede_solicitar (validación comercial, destinatario, ventana, reclamo)
  → b1_crear_solicitud (botones con referencia opaca; solo hash en la base)
  → adaptador Zernio (cuerpoSolicitud/enviarZernio; Idempotency-Key)   [envío real APAGADO]
  → b2_registrar_envio (wamid; incierto si no hay id)
  → WhatsApp interactivo → pulsación del cliente
  → zernio-webhook (firma HMAC) → guarda el mensaje → luna283b2_boton_webhook (empresa por cuenta,
    conversación única, mensaje exacto) → b1_procesar_evento → b1_consentimientos (mensaje_boton)
  → evaluar_una_27 (permiso_boton_b2 = ÚNICO permiso efectivo) → aprobación humana
  → luna27_reservar → disparador: reserva el permiso → preparar → último control → transmitir
  → disparador: consumido / incierto / cancelado
```

**Tres condiciones independientes:**
- **evidencia de consentimiento:** botón verificado;
- **aprobación comercial:** humana o automática;
- **autorización técnica:** `config_27` + secreto + disparador.

## 4. Reproducción del último fallo de Codex

`node scripts/luna283b23/reproducir-codex.mjs antes|despues`.

**Escenario exacto:**
- modo aprobación manual, cliente ficticio, cotización válida;
- sin consentimiento, sin botón y sin respuesta posterior;
- `luna27_accion(o, 'consentimiento', {fuente: 'Nota manual de prueba'})`;
- evaluar → aprobar → lote con proveedor falso.

**Variantes:**
- nota extensa;
- «el cliente autorizó»;
- como la interfaz;
- RPC general;
- consentimiento antiguo;
- consentimiento general;
- otro producto;
- otro canal;
- sin evidencia verificable.

| | Antes (B.1) | Después (B.2) |
|---|---|---|
| Variantes sin reserva ni envío | 2/10 | **10/10** |
| Exacto de Codex | `pendiente_aprobacion/apto`, aprobado, **1 reserva, 1 envío** | registro **retirado**, `evaluado/sin_consentimiento`, aprobar rechazado, **0 reservas, 0 envíos** |
| Insertado directo en `consentimientos_27` (antiguo, general, sin evidencia) | 1 envío | 0: la evaluación solo acepta el botón |

Evidencia: `autorizacion-manual-antes.json` y `autorizacion-manual-despues.json`, resumidas en `autorizacion-manual.json`.

## 5. Corrección del registro manual

- **`luna27_accion('consentimiento')` retirada:** «Retirado en la 2.8.3-B.2: el permiso solo lo da el cliente pulsando el botón de WhatsApp…».
- **Siguen disponibles:**
  - observaciones, negativas y exclusión;
  - revocar consentimiento;
  - marcar una compra;
  - revisar evidencias;
  - aprobar un mensaje que **ya** tenga permiso válido.
- **Interfaz:** el selector «Consentimiento: … Registrar» desapareció de la bandeja. Ahora dice que solo lo da el cliente con el botón (prueba M14).
- **Registros históricos:** `consentimientos_27` **se conserva** como historial y no se borró nada. La evaluación lo guarda en `v_hist` solo como información.

## 6. Integración del consentimiento con el motor comercial

`luna_privada.permiso_boton_estado_b2(oportunidad)` devuelve el permiso **solo** si se cumple todo esto:

| Condición | Si falla |
|---|---|
| Botón «Sí» de esa cotización | `sin_permiso_boton` |
| `modo = real` y no es de prueba | `sin_permiso_boton` |
| Estado vigente o reservado | `permiso_<estado>` |
| No vencido | `permiso_vencido` |
| WhatsApp y propósito «seguimiento de cotización» | `alcance_distinto` |
| Mismo teléfono | `otro_destinatario` |
| Misma conversación | `otra_conversacion` |
| Mismo producto | `cambio_de_producto` |
| Con el mensaje exacto de la pulsación | `sin_evento_verificado` |
| Sin exclusión, revocación ni restricción de canal | `no_contactar` / `revocacion` / `restriccion_canal` / `revocacion_texto` |
| Sin reclamo | `reclamacion` |
| Sin mensajes del cliente posteriores a la pulsación | `mensaje_posterior_al_permiso` |
| Sin intervención del vendedor | `intervencion_vendedor` |
| Sin vínculo de caja | `vinculo_caja` |

**Dónde se aplica:**
- `evaluar_una_27`: `v_cons := permiso_boton_b2(o.id)`. La reserva, la preparación y el último control vuelven a evaluar.
- **Disparador** `luna283b2_intento_reserva` (BEFORE INSERT en `intentos_27`): sin permiso disponible no hay intento, aunque la inserción sea directa.
- **Disparador** `luna283b2_intento_estado`:
  - para pasar a «transmitiendo», el permiso debe estar reservado **para ese intento**;
  - enviado → consumido;
  - incierto → incierto;
  - rechazado → cancelado;
  - cancelado antes de transmitir → vuelve a vigente solo si sigue siendo legítimo.
- **`compra_277`:** si lo único posterior al precio son pulsaciones **verificadas** de esa cotización, no se considera «negociando».

## 7. Compatibilidad oficial de Zernio

`docs/evidencias/luna283b23/compatibilidad-zernio.json`. Se consultó de nuevo el 17/12/2026, sin cambios de versión.

| Capacidad | Documentado | Detalle |
|---|---|---|
| Botones interactivos | Sí | `buttons`: máx. 3, `type postback`, `title` ≤ 20, `payload` ≤ 256 |
| Identificador propio | Sí | `payload` vuelve como `metadata.interactiveId` |
| Id del mensaje enviado | Sí | `data.messageId` = **wamid** = `platformMessageId` del webhook |
| Referencia al original | Sí | `quotedMessageId` (context.id), `quotedMessage.messageId` (Zernio) y `quotedMessage.platformMessageId` |
| Conversación y cuenta | Sí | `conversation.id`, `account.id` |
| Destinatario | Con matiz | `sender.phoneNumber` **puede faltar** con el BSUID: en ese caso se rechaza |
| Ids alternativos | Sí | BSUID, BSUID padre, `whatsappUsername` (no estable) |
| Idempotencia del envío | Sí | `Idempotency-Key`: 409 en proceso, 422 con otro cuerpo |
| Duplicados del webhook | Sí | id del evento estable (`X-Zernio-Event-Id`) |
| Firma | Sí | HMAC-SHA256 (`X-Zernio-Signature`) |
| Ventana | Sí | Mensajes de sesión: solo dentro de 24 h |
| Plan o cuenta | **No verificable** | 403 `INBOX_REQUIRED` o `account_read_only` solo se verían al enviar |
| Costos | Meta | Servicio: 1,000 gratis al mes y después tarifa; Zernio no documenta un cargo por botón |

## 8. Fuentes consultadas (17/12/2026)

- https://zernio.com/openapi.json (versión 1.20261216.194558)
- https://docs.zernio.com
- https://developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages
- https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/reference/messages/interactive
- https://developers.facebook.com/docs/whatsapp/pricing

## 9. Adaptador de envío

`supabase/functions/_shared/consentimientoBotones.mjs`:
- `cuerpoSolicitud` valida los límites de Meta.
- `enviarZernio`: POST a `/inbox/conversations/{id}/messages` con `Idempotency-Key`. Tiene timeout, **no reintenta**, y sin clave no llama a la red.

`luna_privada.b2_clasificar_envio`:

| Respuesta de Zernio | Resultado |
|---|---|
| 2xx con `messageId` | enviado |
| 400, 401, 402, 403, 404, 422, 429 | fallido |
| 409, 5xx, timeout o 2xx sin id | **incierto** |

`luna_privada.b2_registrar_envio`:
- guarda wamid, conversación, clave y resultado;
- no reescribe un resultado ya guardado;
- si falla, cancela la solicitud.

**El transporte real de solicitudes comerciales sigue APAGADO:** `envio_real_solicitudes` tiene un CHECK y ningún proceso comercial lo llama.

## 10. Adaptador de recepción

`zernio-webhook` (el único cambio en el webhook):

```ts
const botonLuna = entrante && platform === 'whatsapp' && nuevoId
  ? await procesarBotonWebhook(rpc, ev, { cuenta, zernioConversacion, chat: conversacionId, mensajeId: nuevoId }, avisar)
  : false;
if (entrante && nuevoId && !enEspera && !botonLuna) { … despertar al agente … }
```

- **Mensajes normales:** `procesarBotonWebhook` devuelve `false` **sin llamar a la base**, así que la demora es cero.
- **Pulsaciones:** solo un `button_reply` de WhatsApp llama a `luna283b2_boton_webhook`.

## 11. Asociación de conversación

`luna283b2_boton_webhook` decide en este orden:
1. **Empresa:** sale **solo** de `zernio_cuentas` (cuenta conectada y activa).
2. **Conversación:** `sales_conversations` con la misma empresa, WhatsApp y `metadata.zernio_conversation_id`. Debe ser **única** y la misma que guardó el webhook; si no, queda sin conversación y se rechaza (ambigua u otra).
3. **Mensaje:** el id exacto del mensaje guardado en esa conversación (`mensaje_id`).
4. **Validación final en el motor:**
   - empresa;
   - modo;
   - cuenta y canal;
   - destinatario (con `tel_rd`);
   - conversación;
   - cita del mensaje original (wamid o id de Zernio);
   - reenviado;
   - fuera de orden;
   - vigencia;
   - solicitud cancelada;
   - sesión interna (si aplica).

**Nunca solo por teléfono.**

## 12. Identificación de mensajes

**Solicitud** (`b1_solicitudes`):
- `envio_clave` (idempotencia, única);
- `mensaje_proveedor_id` / `whatsapp_message_id` (wamid);
- `zernio_message_id`;
- `zernio_conversation_id`;
- `envio_estado` y `envio_resultado`;
- `enviado_en`.

**Prueba interna** (`b3_mensajes`): lo mismo, más el tipo (solicitud o seguimiento) y la huella del destinatario.

## 13. Procesamiento de botones

- **Ids:** referencias opacas `lc1.` + 64 hex; solo se guarda su hash. Una pulsación de **otro** sistema (id desconocido) no se intercepta.
- **Botón de Luna rechazado** (por ejemplo, reenviado): sí se intercepta, para que el agente no lo conteste, y **sigue contando** como mensaje del cliente.

## 14. Idempotencia

- Eventos: por (modo, id de evento) con repeticiones contadas.
- Solicitudes: una activa por oportunidad y una pendiente por cliente.
- Permiso: reserva atómica `where estado = 'vigente' and intento is null`, con un intento único por permiso (índice).
- Sesión interna: una abierta por empresa (índice), con contador `usados ≤ max` (CHECK) bajo un bloqueo consultivo.

## 15. Consumo único del permiso

| Estado | Significado |
|---|---|
| vigente | Disponible |
| reservado | Tomado por un intento |
| consumido | Enviado |
| incierto | Pudo salir; **no se reutiliza** ni se reenvía; solo se concilia |
| cancelado | Rechazo del proveedor, o cancelado sin poder liberarse |
| revocado / vencido / suspendido | Ya no sirve |

## 16. Revocaciones

- **Texto «No me escriban más»:** revoca también un permiso reservado.
- **«No» después de «Sí»:** prevalece la negativa.
- **Un «Sí» viejo después de un «No»:** se queda en «No».
- **Cualquier mensaje posterior (foto, audio, «ya compré», el vendedor):** el permiso no se usa.
- **Compra durante la reserva:** el último control cancela.

## 17. Reclamaciones

`es_reclamo_b2` detecta:
- pieza mala, defectuosa o dañada;
- «no le sirve a mi motor»;
- garantía, devolución, reembolso, reclamo o queja;
- pedido no entregado;
- cobro doble;
- «hablar con el encargado»;
- pieza equivocada;
- mala atención.

**Dónde se busca:** en cualquier chat del teléfono, desde 30 días antes de la cotización.

**Efecto:**
- `b1_puede_solicitar` devuelve `reclamacion`, así que no se pide permiso;
- la evaluación queda en `reclamacion` (revisión humana);
- el permiso no se usa.

**El agente conversacional no cambió.**

**Conservador a propósito:** «¿tienen garantía?» también bloquea el seguimiento comercial (no la atención).

## 18. Seguridad de destinatarios

- **El número del propietario:** solo en **Vault** (`luna_prueba_interna_destino_<empresa>`). En la tabla solo está el hash y la máscara.
- **El navegador nunca envía ni recibe** el teléfono:
  - el laboratorio devuelve la máscara;
  - la Edge Function no acepta un destino;
  - `luna283b3_servicio` lo resuelve en la base.
- **Si el Vault no coincide con el hash:** bloqueado.
- **Conversación del destinatario:** única, de la empresa, con cuenta conectada y activa.
- **Permisos de ejecución:**
  - `luna283b3_servicio` y `luna283b2_boton_webhook` solo para `service_role`;
  - registrar o autorizar el destinatario: solo SQL del propietario.

## 19. Sesiones internas

`b3_config` (empresa):

| Campo | Valor |
|---|---|
| `habilitada` | **false** de fábrica |
| `destinatario_hash` / `mascara` | pendientes |
| `autorizado_usuario` | pendiente |
| `autorizacion_vence` | la autorización temporal (máx. 120 min) |
| Destinatarios | 1 (CHECK) |
| Mensajes | ≤ 5 (CHECK) |
| Duración | ≤ 30 min (CHECK) |

**Sesión** (`b3_sesiones`):
- vence = mínimo entre 30 min y la autorización;
- se comprueba **antes de cada envío**: abierta, no vencida, habilitada, autorización vigente, mismo destinatario, usuario autorizado **y administrador**, conversación y cuenta iguales, ventana abierta, límite;
- una solicitud pendiente por sesión;
- el seguimiento solo con un «Sí» interno verificado y sin mensajes posteriores;
- **0 reintentos**.

**Aislamiento:**
- los registros internos (`modo = 'interno'`) quedan fuera de las métricas;
- el flujo comercial no los ve (`permiso_boton_b2` exige `modo = real`);
- el programador comercial no los selecciona: no son oportunidades.

## 20. Laboratorio administrativo

«**Laboratorio de WhatsApp**» en el administrador de Luna (`LunaLaboratorioWhatsApp.jsx`):
- **Tres modos separados:**
  - SIMULACIÓN: no se enviarán mensajes reales;
  - PRUEBA INTERNA: solo el número autorizado del propietario, DESACTIVADA;
  - PRODUCCIÓN COMERCIAL: Bloqueada.
- **Estado:**
  - Zernio, webhook y cuenta;
  - destinatario enmascarado;
  - ventana de 24 h;
  - límites;
  - sesión (usados, restantes, vence);
  - último resultado e historial de mensajes y eventos.
- **Acciones:**
  - Iniciar (deshabilitado sin autorización);
  - Enviar solicitud y seguimiento de prueba (por la Edge Function `luna-prueba-interna`);
  - **Cerrar sesión ahora**.
- **Simulador** con datos ficticios:
  - Sí / No / Yo les aviso;
  - revocación;
  - duplicado;
  - fuera de orden;
  - vencimiento;
  - compra;
  - cambio de conversación;
  - intervención del vendedor;
  - sin identificación válida.
- **No hay** botón para activar envíos comerciales reales.

**Capturas** (datos ficticios), en `capturas/`: 20 a 24.

## 21. Protección del agente normal

**El agente normal no cambió:**
- modelo, prompts y memoria;
- búsqueda de piezas, precios y existencia;
- fotos y audios (transcripción);
- derivaciones;
- chats privados.

**El webhook** solo agrega una condición (`!botonLuna`) y una llamada a la base **únicamente** para `button_reply` de WhatsApp.

**Si la base falla:** se trata como «no interceptado», el agente responde como hoy y no se otorga permiso.

**`tel_rd`:** conserva EXECUTE para `anon`, `authenticated` y `service_role`; reinstalar la B.2 no cambia su ACL (J14).

**`meta-messages-webhook`** (Instagram y Messenger) y `whatsapp-crm-webhook` no se tocaron. El WhatsApp de Morla entra por Zernio (§2).

## 22. Protección del piloto de caja

- **Antes y después de publicar:** mismo estado, participante (caja1), fechas (17/12 15:24:42 → 24/12 15:24:42), bandera, búsquedas, selecciones y vínculos. Evidencia: `estado-piloto-caja.json`.
- **Ninguna migración toca** `piloto_caja_283`, `piloto_participantes_283` ni `vinculos_caja_28`. La prueba L lo comprueba con una huella que incluye el piloto y los vínculos.
- **Cierre:** el piloto se cerrará solo el 24/12 (programador de la B.1). No se pausó, reinició ni extendió.

## 23. Pruebas unitarias

Adaptador:
- `datosBotonWebhook` (forma documentada y lo que ignora);
- `procesarBotonWebhook` (sin base para mensajes normales; fallos → false);
- `enviarZernio` (URL, cabeceras, cuerpo, sin clave, red caída);
- clasificación de cada código HTTP.

Están en el grupo B y en el J.

## 24. Integración

`node scripts/probar-luna283b23.mjs` (PostgreSQL 17 aislado y proveedor falso con el contrato de Zernio): **208/208**.

| Grupo | Resultado |
|---|---|
| A. Consentimiento estructurado | 36/36 |
| B. Adaptador y webhook | 35/35 |
| G. Sesiones internas | 29/29 |
| D. Destinatarios y aislamiento | 25/25 |
| F. Duplicados y concurrencia | 25/25 |
| K. Reclamaciones | 23/23 |
| J. WhatsApp normal | 20/20 |
| L. Protección financiera | 15/15 |

**Los 50 casos críticos** del encargo están marcados por número en `integracion-botones.json → criticas_50`: **50/50**.

## 25. Estrés

**Conteo** (sin ocultar nada): `{"solicitudes_recibidas":478,"operaciones_correctas":208,"rechazos_previstos":80,"duplicados_evitados":348,"reservas":2,"transmisiones":34,"consentimientos_consumidos":1,"inciertos":6,"error_tecnico":0,"llamadas_proveedor_falso":42,"envios_reales":0}`.

| Prueba | Resultado |
|---|---|
| 100 pulsaciones simultáneas | 1 permiso |
| 100 entregas del mismo webhook | 1 |
| 100 reservas de un permiso | 1 |
| 100 inicios de sesión | 1 |
| 100 intentos de exceder el límite | 5 |
| 100 solicitudes sobre una oportunidad | 1 |
| 100 mensajes normales | todos guardados y ninguno interceptado |
| 100 llamadas directas a `luna27_reservar` | 1 intento |
| 100 Sí/No concurrentes | nunca queda un Sí después de un No |
| 50 seguimientos internos con un permiso | 1 |
| Revocación + transmisión, compra + transmisión, cierre de sesión + transmisión | ≤ 1 y coherente |
| Reinicio real de PostgreSQL tras reservar | el permiso sigue atado al intento |
| Reinicio tras transmitir | consumido, sin reenvío |
| Pérdida de respuesta del proveedor | incierto, 1 sola llamada |

## 26. Resultados de interfaz

`node scripts/luna283b23/probar-interfaz.mjs`: **15/15**, con 0 excepciones JS. Incluye móvil (390 px) y comprueba que el navegador no manda teléfono ni destino.

## 27. Examen Hermes

`node scripts/examen-hermes/seguimiento283b23.mjs`: **88/88**. Acumulado: **653** (mínimo pedido: 650).

- **Exacto anterior:** 565 casos (57 + 103 + 104 + 87 + 104 + 110), sin duplicados.
- **Etiquetas:**
  - regresión de Codex;
  - patrón real anonimizado;
  - sintético;
  - seguridad comercial;
  - seguridad de consentimiento;
  - integración de proveedor;
  - protección financiera;
  - prueba interna;
  - reclamación;
  - concurrencia.
- **Cero llamadas a modelos.** El examen original de 200 conversaciones se conserva intacto.

## 28. Resultados de regresión

Suites y exámenes ANTERIORES con la B.2/B.3 instalada (el banco la instala como producción; las suites anteriores, que prueban flujos con consentimientos ESCRITOS, corren con un modo compatible que SOLO existe en el banco y hace que el permiso efectivo vuelva a ser el escrito; la suite B.2/B.3 lo apaga):

| Suite / examen | Resultado | Diferencias (todas por cambio de especificación; ninguna da un permiso de más) |
|---|---|---|
| B.1 suite | 232/234 | D42: ahora no se pide permiso si el cliente ya respondió (`cliente_respondio`, B.2) · G17: el webhook SÍ se modificó (B.2) |
| B.1 examen | **110/110** | — |
| 2.8.3 suite | 246/251 | F37–F40, I06: registro manual «consentimiento verificable» retirado en la B.1 |
| 2.8.3 examen | 102/104 | N084, N085: mismo retiro (B.1) |
| 2.8.2.1 suite | 194/203 | A24, A25, A26, A33, D01, E01, E23: ya documentadas en la 2.8.3 · B06: «Nunca te di permiso…» ahora es `revocacion` (antes `no_contacto`; ambas bloquean) · C20: registro manual retirado (B.2) |
| 2.8.2.1 examen | 85/87 | M007: `revocacion` en vez de `no_contacto` · M060: ya documentada |
| 2.8.1/2.8.2 suite | 248/252 | K66, P08, P09: ya documentadas · K74: registro manual retirado (B.2) |
| 2.8.1/2.8.2 examen | 93/104 | L094–L104: cajero administrador sin ventas (documentado en la 2.8.3) |
| 2.7.7 suite | 204/210 | D24, D25: ya documentadas · D29, D30, D31, D35: registro manual retirado (B.2) |
| 2.7.7 examen | 99/103 | RG7, SY10: ya documentadas · SY5, SY6: registro manual retirado (B.2) |
| 2.7 suite | **39/39** | — |
| 2.7 examen | **57/57** | — |
| Vitest | 1785/1785 | 6 vencieron por carga en la corrida completa y pasan solos (5 archivos, 53/53) |

**Regresiones reales encontradas y corregidas en esta etapa:** compra_277 contaba la pulsación como «negociando» (corregido con la excepción exacta) · «ese repuesto no sirve» no se detectaba como reclamo · 10 hallazgos de la revisión de código high (§34).

## 29. Estado de producción

`docs/evidencias/luna283b23/estado-produccion.json`: **40/40 comprobaciones en OK**.

## 30. Estado actual del piloto

`estado-piloto-caja.json`:
- **activo**, caja1;
- día y días restantes;
- búsquedas, selecciones y vínculos.

Hoy: día 1 de 7, quedan 7 día(s); búsquedas 0, selecciones 0, ventas vinculadas 0, fallos 0. Etapas: configurado y activo, con participante autorizado; **sin primer uso todavía**.

## 31. Migraciones

| Archivo | Qué hace |
|---|---|
| `sql/luna_seguimiento_283b23.sql` | Todo B.2/B.3. Lo genera un armador que copia las funciones vigentes y aplica parches verificados. Idempotente: reinstalarlo 2 veces está probado |
| `sql/luna_seguimiento_283b23_revertir.sql` | Reversión D. Respalda, restaura literalmente las funciones anteriores y quita lo nuevo |

## 32. Funciones publicadas

**Edge Functions:**
- `zernio-webhook`: intercepción del botón;
- `luna-prueba-interna`: **nueva**; rechaza todo mientras la prueba interna esté apagada.

**SQL:**
- **nuevas:** `permiso_*_b2`, `b2_*`, `b3_*`, `luna283b2_boton_webhook`, `luna283b3_servicio`, `luna283b3_laboratorio`, `es_reclamo_b2`, `hay_reclamo_b2`;
- **redefinidas:** `evaluar_una_27`, `compra_277`, `respuesta_posterior_283`, `luna27_accion`, `b1_puede_solicitar`, `b1_crear_solicitud`, `b1_aplicar_texto`, `b1_procesar_evento`, `luna283b1_simulador`, `luna283b1_estado`.

**Web:** motoflow y repuestos-morla.

## 33. Verificación de cero mensajes reales

- **Producción:**
  - 0 intentos de envío;
  - 0 sesiones y 0 mensajes internos;
  - `b3_config.habilitada = false`;
  - CHECK de envío y captura real;
  - `LUNA_27_ENVIO_REAL` ausente.
- **Pruebas:** solo proveedores falsos, ninguna llamada a Zernio.
- **Edge Functions:** no se invocaron después de desplegar.

## 34. Riesgos pendientes

- **Primer uso del piloto:** caja1 todavía no lo ha usado.
- **BSUID:** si Meta deja de mandar el teléfono, los botones se rechazan, que es lo seguro, pero no se capturarían.
- **Plan de Zernio:** que acepte botones solo se sabrá en la prueba interna (403).
- **Reclamaciones:** el detector es conservador, puede marcar como reclamo una pregunta de garantía y no ve reclamos por llamada.
- **Comercial real:** la solicitud de permiso comercial real (solicitudes a clientes) no tiene todavía un proceso programado que la envíe. Está apagada a propósito y es otra autorización.

## 35. Limitaciones

- La integración real **no está verificada**: solo con el contrato documentado y un proveedor falso.
- No se puede pedir permiso fuera de la ventana de 24 h (haría falta una plantilla).
- `whatsapp-crm-webhook` (Meta directo, sin tráfico de Morla) no intercepta botones; Morla usa Zernio.

## 36. Reversión

| | Qué hace | Cómo |
|---|---|---|
| A | **Apagar la prueba interna** | `select luna_privada.b3_desactivar('…0001', 'motivo');` |
| B | **Webhook** | Volver a desplegar `zernio-webhook` desde `93c6aa6ba`. Sin la base B.2, la llamada nueva responde «no interceptado», así que no rompe |
| C | **Interfaz** | Revertir los dos componentes y publicar |
| D | **Migraciones** | `node scripts/correr-sql.mjs sql/luna_seguimiento_283b23_revertir.sql` |

**La reversión D:**
- respalda en `luna_privada.b23_respaldo_*`;
- los permisos reservados, inciertos o cancelados pasan a `revocado`, nunca a reutilizables;
- no toca el piloto.

**Ensayo:** 10/10.

## 37. Preparación de la prueba interna

**Todo está desplegado:**
- tablas;
- funciones;
- `luna-prueba-interna`;
- laboratorio;
- intercepción del webhook.

**La prueba queda bloqueada** hasta los pasos de §39. El procedimiento para el propietario está en `docs/MANUAL_PRUEBA_INTERNA_WHATSAPP_LUNA.md`.

## 38. Información que debe suministrar el propietario

1. Su número de WhatsApp para la prueba (no se guarda en Git ni en documentos).
2. Su usuario de MotoFlow que iniciará la prueba (administrador de Morla).
3. La autorización expresa: «autorizo la prueba interna por N minutos» (máx. 120).

## 39. Procedimiento exacto de autorización temporal

Lo hace el técnico **por SQL**, con un archivo temporal **fuera del repositorio**:

```sql
-- 1. Registrar destinatario y usuario (el número va a Vault; aquí queda solo el hash y la máscara)
select luna_privada.b3_registrar_destinatario('00000000-0000-0000-0000-000000000001', '<número>', '<uuid del usuario autorizado>');
-- 2. Autorización temporal (por ejemplo, 60 minutos)
select luna_privada.b3_autorizar('00000000-0000-0000-0000-000000000001', 60);
```

**Después:**
1. El propietario escribe desde su WhatsApp a la tienda.
2. Abre el laboratorio y sigue el manual.

## 40. Procedimiento de cierre

- **«Cerrar sesión ahora»:** cancela lo pendiente y los permisos internos sin usar.
- **Apagar todo al terminar:** `select luna_privada.b3_desactivar('…0001', 'fin de la prueba');`.
- **Borrar el número** (opcional): eliminar el secreto `luna_prueba_interna_destino_<empresa>` en Vault.
- **Verificar:** `node scripts/luna283b23/estado-produccion.mjs despues`.

## 41. Archivos modificados

**SQL:**
- `sql/luna_seguimiento_283b23.sql`
- `sql/luna_seguimiento_283b23_revertir.sql`

**Edge Functions:**
- `supabase/functions/zernio-webhook/index.ts`
- `supabase/functions/luna-prueba-interna/index.ts` (nueva)
- `supabase/functions/_shared/consentimientoBotones.mjs`

**Web:**
- `src/components/whatsapp/LunaLaboratorioWhatsApp.jsx` (nuevo)
- `src/components/whatsapp/LunaSeguimiento.jsx`

**Pruebas:**
- `scripts/probar-luna283b23.mjs`
- `scripts/luna283b23/*`: interfaz, reproducción, reversión, estado de producción, auditoría rápida
- `scripts/examen-hermes/seguimiento283b23.mjs`
- `scripts/luna27/banco.mjs`: instala la B.2/B.3; modo compatible para las suites anteriores; Vault mínimo

**Documentos:**
- este informe;
- `docs/MANUAL_PRUEBA_INTERNA_WHATSAPP_LUNA.md`;
- `docs/evidencias/luna283b23/`.

## 42. Hashes de commits

- `98535fd4e`: código, SQL, Edge Functions, pruebas, evidencia y web publicada (rama `feat/mercancias-filtros`).
- Commit siguiente: solo este informe completo.
- Base revisada: `9fc446714`, `ba1f9f7ec`, `d60565f9f`, `a8fea7b2d`, `93c6aa6ba`.

## 43. Comandos reproducibles

```bash
node scripts/probar-luna283b23.mjs
node scripts/luna283b23/probar-interfaz.mjs
node scripts/luna283b23/reproducir-codex.mjs antes
node scripts/luna283b23/reproducir-codex.mjs despues
node scripts/examen-hermes/seguimiento283b23.mjs
node scripts/luna283b23/validar-reversion.mjs
node scripts/luna283b23/estado-produccion.mjs despues
node scripts/luna283b23/auditoria-rapida.mjs [--sin-produccion|--solo-produccion]
```

## 44. Consultas SQL de solo lectura

```sql
select * from luna_privada.b3_config;
select count(*) from luna_privada.b3_sesiones;
select count(*) from luna_privada.b3_mensajes;
select tgname from pg_trigger where tgname like 'luna283b2%';
select pg_get_functiondef('public.luna27_accion(uuid,text,jsonb)'::regprocedure) ~ 'Retirado en la 2\.8\.3-B\.2';
select estado, count(*) from luna_privada.intentos_27 group by 1;
select modo, estado, count(*) from luna_privada.b1_consentimientos group by 1, 2;
select luna_privada.piloto_283('00000000-0000-0000-0000-000000000001');
select has_function_privilege('authenticated', 'public.luna283b3_servicio(text, uuid, jsonb)', 'execute');
```

## 45. Checklist independiente para Codex

- [ ] `reproducir-codex.mjs despues`: 10/10 sin reserva ni envío.
- [ ] Nota manual retirada; consentimiento escrito directo sin efecto.
- [ ] Botón «Sí» válido: 1 envío y consumido; segundo lote 0.
- [ ] Texto «Sí, escríbanme», otra conversación, empresa, cuenta, número o cotización, vencido, duplicado: sin permiso.
- [ ] Mensaje posterior, vendedor, compra o reclamo: 0 envíos.
- [ ] Prueba interna desactivada; sin número; vencida; límite 5; cierre inmediato.
- [ ] El navegador no manda ni recibe el teléfono.
- [ ] Piloto de caja1 con las mismas fechas; huella financiera igual.
- [ ] Producción en simulación; 0 intentos; `b3_config.habilitada = false`.
- [ ] `node scripts/luna283b23/auditoria-rapida.mjs`.

## 46. Recomendación final

Aprobada esta auditoría, el siguiente paso es la **primera prueba operativa con el WhatsApp del propietario**, siguiendo el manual. Se necesita:
- el número;
- el usuario autorizado;
- la autorización temporal.

No hace falta desarrollar nada más. La producción comercial (solicitudes y seguimientos a clientes) sigue bloqueada y requiere otra autorización expresa.

---

## Resultados finales (pie)

**Publicado el 18/12/2026, 00:16–00:20 UTC.**
- **Migración:** `luna_seguimiento_283b23.sql`, ensayada con ROLLBACK dos veces. Se volvió a aplicar una vez (idempotente) para cerrar el permiso de la función del disparador.
- **Edge Functions:** `zernio-webhook` v21 (sin JWT, como antes) y `luna-prueba-interna` v1 (con JWT), ambas ACTIVE.
- **Web:** motoflow y repuestos-morla.
- **Verificación de producción** (solo lectura): todas las comprobaciones en OK, y la auditoría rápida con producción da 1/1.
- **Recepción real tras el despliegue:** 16 mensajes de clientes por WhatsApp y 4 respuestas del agente. Recepción normal y agente funcionando, y ningún evento de botón (no se envió ninguna solicitud).
- **Piloto de caja1:** activo, mismas fechas, sin cambios.
- **Revisión de código high (10 hallazgos, todos corregidos con prueba):**
  1. «Revocar» y «Excluir» en la bandeja no revocaban el permiso por botón; además, la cancelación lo liberaba.
  2. La excepción de la pulsación aplicaba también a «No» y «Yo les aviso»; ahora solo a «Sí».
  3. Cerrar la sesión con un envío en curso lo daba por cancelado; ahora queda incierto y se registra el resultado real.
  4. Los mensajes enviados no quedaban en el chat, y el eco podía frenar al agente; ahora se guardan antes de enviar.
  5. La reserva en BEFORE INSERT podía quedar colgada con `on conflict do nothing`; ahora se reserva AFTER INSERT.
  6. Sin la clave de Zernio el resultado quedaba como incierto; ahora es fallido, y la Edge Function no reserva.
  7. La metadata en `message.metadata` no se leía; ahora se combina.
  8. La cita por id interno de Zernio era código muerto; ahora se exige el wamid.
  9. El motivo de revocación aparecía en un permiso liberado.
  10. «¿Tiene garantía?» contaba como reclamo.
