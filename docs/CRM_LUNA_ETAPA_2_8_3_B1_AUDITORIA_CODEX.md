# Luna 2.8.3-B.1 — Consentimiento por botones (simulación) y activación del piloto de caja con caja1

**Para:** auditoría independiente de Codex.
**Fecha:** 17/12/2026 (America/Santo_Domingo).
**Rama:** `feat/mercancias-filtros`.
**Commits:** ver §45.

## 1. Resumen ejecutivo

**Piloto de caja: ACTIVO en Repuestos Morla con un solo participante, caja1.**
- Inicio: **17/12/2026 15:24:42** hora local (**19:24:42 UTC**).
- Fin: **24/12/2026 15:24:42** hora local (**19:24:42 UTC**). Siete días naturales.
- caja2 no participa. Ninguna otra empresa tiene la bandera ni el piloto.
- Activación técnica ≠ uso: todavía **no hay primer uso** de caja1 (§7).
- Cierre automático desde Supabase cada hora (`luna-283-cierre-piloto`).

**2.8.3-B.1: corregido el hallazgo de Codex y construido el consentimiento por botones, SOLO en simulación.**
- **Causa raíz:** el texto libre (registrado por una persona) podía abrir una excepción a la suspensión posterior a la cotización.
  - «Descarta la idea de escribirme» y «En ningún momento acepté que volvieran a contactarme» se leían como permiso explícito.
- **Corrección estructural** (no depende del clasificador):
  - `base_valida_283` ya no devuelve nada;
  - la acción «consentimiento verificable» quedó retirada;
  - el único permiso positivo previsto es la **pulsación de un botón legítimo** del proveedor.
- Además se reforzó el clasificador (las dos frases y variantes; sin falsos positivos nuevos).
- Reproducción de Codex: **antes 4/16** escenarios correctos (12 con 1 envío simulado); **después 20/20**.

**Zernio:** su documentación oficial confirma botones de respuesta de WhatsApp con id propio, el id devuelto en el webhook y la referencia al mensaje original (§11–§14).
- **La integración real NO está activada:** solo se probó con un proveedor ficticio.
- Captura real y envío real de solicitudes: **apagados por un CHECK de la base**.

**WhatsApp sigue en simulación:**
- `modo = simulacion`;
- `envio_real_autorizado = false`;
- `consentimiento_auto = false`;
- `LUNA_27_ENVIO_REAL` ausente;
- `horas_espera = 18`;
- 0 mensajes reales.

| Batería | Resultado |
|---|---|
| Suite B.1 (A piloto, B botones, C identidad, D alcance, E revocaciones, F concurrencia/estrés, G webhook, H multiempresa, J financiera) | 234/234 |
| 35 pruebas críticas de botones (§22 del encargo) | 35/35 |
| Interfaz (I) | 15/15, 0 excepciones JS |
| Reproducción Codex (antes / después) | 4/16 / 20/20 |
| Examen Hermes B.1 | 110/110 |
| Reversión (ensayo) | 11/11 |
| Auditoría rápida | 14/14 sin producción + 1/1 con producción |
| Producción (solo lectura) | 32/32 comprobaciones |
| Suites anteriores con la B.1 instalada | §34 |

## 2. Estado inicial

Antes de esta etapa (lectura de producción y auditoría de Codex):
- caja encendida solo en Morla;
- piloto *configurado*, 0 participantes, sin iniciar, 7 días;
- 0 seguimientos reales, 0 consentimientos, 0 vínculos;
- tres protecciones de envío apagadas;
- programadores funcionando.

Codex aprobó 92/92 y la activación solo con caja1. Hallazgo pendiente: el registro manual de consentimiento.

## 3. Evidencia de activación de caja1

Archivo: `sql/luna_piloto_283_caja1_activar.sql`. Evidencia: `docs/evidencias/luna283b1/activacion-caja1.json`.

**Antes de tocar nada, la migración verifica:**
- **identidad:** exactamente **una** cuenta con nombre «caja1» en Repuestos Morla (por perfil o por `usuarios_empresas`);
- **cuenta:** activa en Auth (ni borrada ni bloqueada);
- **permiso:** ventas **Ver y Editar** propio; el piloto no concede permisos;
- **bandera:** encendida SOLO en Morla;
- **WhatsApp:** en simulación (`modo`, `envio_real_autorizado`, `consentimiento_auto`, `horas_espera = 18`);
- **participantes:** el piloto existe y no tiene otros participantes.

**Idempotente:**
- si caja1 ya participa, no se duplica;
- si el piloto ya está activo, pausado o finalizado, **no se reinicia ni se extiende**.

**Historial:** `agregar` y `activar`, con estado anterior *configurado*, estado posterior *activo*, motivo y origen `migracion`.

**Actor:** la migración autorizada por el propietario (uuid cero). No se usaron credenciales de caja1.

**Identificador interno:** queda en la base privada (`piloto_participantes_283.id`). En Git solo aparece recortado.

**Nota sobre la cuenta caja1:**
- su rol en `usuarios_empresas` de Morla es *admin* y su perfil es *seller*;
- tiene ventas V+E;
- no se le dio ni quitó ningún permiso.

## 4. Fecha de inicio del piloto

**17/12/2026 15:24:42** America/Santo_Domingo (`2026-12-17T19:24:42.417Z`).

## 5. Fecha de cierre

**24/12/2026 15:24:42** America/Santo_Domingo (`2026-12-24T19:24:42.417Z`).

- `luna-283-cierre-piloto` (`7 * * * *`) lo pasa a *finalizado* y deja el historial «Cierre automático al cumplirse la duración configurada».
- Después del fin, `piloto_283().vigente = false`: caja1 ya no busca ni selecciona.
- Los vínculos pendientes se pueden **resolver**, porque `vincular` exige *operar* y no *iniciar*.

## 6. Participantes

| Participante | Estado | Ventas V+E | Cuenta |
|---|---|---|---|
| caja1 | activo | sí | activa |
| caja2 | **no participa** | sí | activa |

## 7. Verificación de acceso efectivo

**No se usó la sesión de caja1.** No se suplantó al cajero ni se usaron sus credenciales.

Acceso verificado de dos formas:
- **En la base (lectura):** participante activo, ventas V+E y cuenta activa (`estado-produccion.json`).
- **En el banco aislado:** con el archivo real de activación, caja1 busca y caja2 recibe «Su usuario no participa en el piloto de caja» (pruebas A01–A04 y la auditoría rápida).

**Estados del piloto:**

| Estado | Hoy |
|---|---|
| Configurado | sí |
| Activo | **sí** |
| Participante autorizado | **sí** (caja1) |
| Primer uso registrado | **no** (falta la primera búsqueda real de caja1) |
| Primera cotización seleccionada | no |
| Primera venta vinculada | no |
| Piloto completado | no |

**Falta la primera validación operativa del cajero real.** Se verá en el correo diario.

## 8. Estado de las demás empresas

- Ninguna otra empresa tiene `feat_luna_vinculacion_caja`, piloto, participantes ni simulación de botones.
- `consentimiento_b1` tiene una sola fila con `simulacion = true`: la de Morla.

## 9. Métricas del piloto

`metricas_piloto_283` registra:
- búsquedas, con y sin resultados;
- selecciones, cancelaciones y duplicados evitados;
- ventas vinculadas: completas, parciales, otra pieza y cantidad desconocida;
- anuladas, fallos y pendientes;
- monto relacionado;
- tiempo de búsqueda y de vinculación;
- cajeros que usaron la función;
- origen: Luna / vendedor en MotoFlow / vendedor desde el teléfono.

**Las ventas se separan en:**
- relacionada con una cotización;
- espontánea (sin cotización);
- potencialmente influida;
- **recuperada por seguimiento real = 0** mientras los seguimientos estén apagados.

Una venta vinculada **no** es ingreso generado por Luna.

## 10. Funcionamiento de la auditoría diaria

Mismo correo, mismo horario (`59 11 * * *` UTC) y mismo destinatario (verificado por huella).

**Sección nueva «Consentimiento por botones (2.8.3-B.1)»:** SIMULACIÓN, solicitudes reales 0, permisos reales 0, captura real apagada.

**Piloto:**
- día N de 7 y días restantes;
- estado y participantes;
- búsquedas, selecciones, cancelaciones y duplicados;
- ventas vinculadas: completas y parciales;
- monto, y seguimientos evitados;
- tiempos, y origen de las cotizaciones;
- «Ventas recuperadas por seguimiento real: 0»;
- incidencias técnicas.

**Sin búsquedas** muestra: «Sin uso del piloto en el día … ausencia de uso, no un fallo técnico».

**Al cierre:** acumulado y recomendación técnica.

**Arreglo previo de la 2.8.3:** `sql/luna_metricas_27_motivo_nulo.sql` ya corrige el fallo de la sección con cotizaciones recién detectadas.

## 11. Investigación de compatibilidad de Zernio

Fuente principal: la especificación **OpenAPI oficial de Zernio**, versión `1.20261216.194558`, descargada el **17/12/2026**. No se hizo **ninguna** llamada a la API de Zernio con credenciales. Evidencia: `docs/evidencias/luna283b1/compatibilidad-zernio.json`.

| # | Pregunta | Respuesta | Evidencia |
|---|---|---|---|
| 1 | ¿Botones interactivos de WhatsApp? | **Sí.** `POST /v1/inbox/conversations/{conversationId}/messages`, campo `buttons` (máx. 3, `type: postback`, `title` ≤ 20). «On WhatsApp … Buttons always render as interactive reply buttons». | OpenAPI |
| 2 | ¿Id propio por botón? | **Sí.** «`payload` becomes the button reply ID delivered on the `message.received` webhook». | OpenAPI |
| 3 | ¿Devuelve el id original? | **Sí.** `metadata.interactiveType = button_reply` y `metadata.interactiveId` («matching the `id` you supplied»). | OpenAPI (WebhookPayloadMessage) |
| 4 | ¿Referencia al mensaje original? | **Sí.** `metadata.quotedMessageId` (= `context.id` de WhatsApp), y `metadata.quotedMessage` con los ids de Zernio «cuando el mensaje está guardado». | OpenAPI; Meta webhook `context.id` |
| 5 | ¿Cuenta, conversación, canal y destinatario? | **Sí, con matices.** `account.id`, `conversation.id`, `message.platform` y `message.sender.phoneNumber`. El teléfono es **anulable durante el despliegue del BSUID (abril 2026+)**: sin teléfono, el motor rechaza. | OpenAPI |
| 6 | ¿Conserva lo estructurado? | **Sí.** El webhook trae `metadata`; el id del evento (`X-Zernio-Event-Id`) es el mismo en reintentos (clave de duplicados). La firma es HMAC-SHA256 (`X-Zernio-Signature`). | OpenAPI |
| 7 | ¿Límites por cuenta o plan? | 3 botones; ~10 mensajes por minuto por destinatario (error `131056`). *Direct Send* fuera de la ventana solo si la cuenta es elegible (utilidad). **No se verificó el plan de Morla** (no se consultó la cuenta). | OpenAPI |
| 8 | ¿Dentro de la ventana de 24 h? | **Sí, y solo dentro:** «All interactive messages are session messages». Meta: fuera de la ventana solo plantillas. | OpenAPI; Meta pricing |
| 9 | ¿Cargos? | **Meta:** cobra por mensaje entregado según categoría. Los mensajes de servicio tienen 1,000 gratis al mes por número desde el 01/10/2026. **Zernio:** la especificación no documenta un cargo propio por botón. **No verificado** en la factura de Morla. | Meta pricing |
| 10 | ¿Afecta a Luna? | **Hoy no:** el webhook no se modificó. En la 2.8.3-C el webhook debe interceptar la pulsación **antes** de despertar al agente; si no, Luna vería «Sí, escríbanme» como texto y respondería. | Código |

## 12. Documentación oficial consultada (17/12/2026)

- Zernio OpenAPI: https://zernio.com/openapi.json (versión 1.20261216.194558)
- Zernio documentación: https://docs.zernio.com
- Meta — Reply buttons: https://developers.facebook.com/docs/whatsapp/cloud-api/messages/interactive-reply-buttons-messages
  - hasta 3 botones;
  - título ≤ 20;
  - id ≤ 256;
  - cuerpo ≤ 1024.
- Meta — Webhook interactivo: https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/reference/messages/interactive
  - `interactive.button_reply.id/title`;
  - `context.id` = mensaje con el botón.
- Meta — Precios y ventana de atención: https://developers.facebook.com/docs/whatsapp/pricing
  - Solo se cotejó la parte literal de la página; la afirmación sobre «utility gratis en ventana» **no se verificó**.

## 13. Capacidades confirmadas

Todas están confirmadas **en la documentación**. **Ninguna** se confirmó con un envío real (prohibido en esta etapa):
- botones de respuesta con id propio;
- id devuelto en el webhook;
- cita al mensaje original;
- firma del webhook;
- id de evento estable;
- cuenta y conversación.

## 14. Limitaciones técnicas

- **Teléfono anulable (BSUID):** si Meta no manda el teléfono, no hay destinatario verificable y el motor rechaza.
- **Ids:** `quotedMessageId` puede no coincidir con el id guardado de Zernio. El motor exige la cita al id que devuelva el envío; la 2.8.3-C debe guardar **ese** id en `mensaje_proveedor_id`.
- **Conversación:** el adaptador entrega el id de Zernio; la 2.8.3-C debe resolverlo al id de `sales_conversations`.
- **Mensaje del botón:** el propio mensaje de la pulsación queda en `sales_messages`, y `b1_consumir` debe excluirlo de la «respuesta posterior al permiso».
  - Documentado en el adaptador; no aplica mientras la captura está apagada.
- **Fuera de las 24 h** no se puede pedir permiso con botones: haría falta una plantilla aprobada (no autorizado).
- **Cuenta y plan de Morla** no verificados.

## 15. Arquitectura del consentimiento

**Tres condiciones independientes:**
- **evidencia de consentimiento:** `b1_consentimientos`, solo por un evento de botón válido;
- **aprobación comercial:** `aprobaciones_27`, humana o automática, como antes;
- **autorización técnica de transmisión:** `config_27` + secreto + `b1_consumir`.

**Tablas nuevas** (privadas, RLS activa, sin permisos para `anon`/`authenticated`):

| Tabla | Para qué |
|---|---|
| `consentimiento_b1` | Banderas por empresa: simulación, envío real y captura real (los dos últimos con CHECK) y vigencias |
| `b1_solicitudes` | Una por oportunidad y finalidad activa. Guarda: texto y versión, modo, prueba, `mensaje_proveedor_id`, creada/vence, compra y cancelación |
| `b1_botones` | Tres por solicitud; solo el **hash** de la referencia |
| `b1_eventos` | Idempotentes por (modo, id de evento). Guardan resultado, motivo, repeticiones y la huella del teléfono |
| `b1_consentimientos` | Opción, estado, modo, prueba, alcance, fechas, revocación, consumo y evidencia |

**Separación:**
- **simulado ≠ real** (`modo`), y **prueba del simulador ≠ flujo** (`es_prueba`);
- **propuesta:** calculada en vivo con `b1_puede_solicitar`; no se guarda nada;
- **rechazado / revocado / vencido / consumido / suspendido:** estados distintos;
- **el flujo comercial real NUNCA lee las tablas b1:** `consentimientos_27` no cambia y `b1_consumir('real')` siempre rechaza.

## 16. Diseño de los botones

- **Texto (versión B1-v1):** «¿Le gustaría que le escribamos más adelante para saber si pudo resolver con la pieza que le cotizamos?» (dentro de los 1024 caracteres).
- **Botones:** «Sí, escríbanme» (14), «No, gracias» (11) y «Yo les aviso» (12). Ninguno pasa de 20 caracteres.

**No se pide permiso** (`b1_puede_solicitar` devuelve el motivo) cuando:

| Situación | Motivo |
|---|---|
| No hay una cotización confirmada | `sin_cotizacion_valida` |
| La oportunidad está cerrada | `oportunidad_cerrada` |
| El cliente ya compró | `ya_compro` |
| El cliente rechazó | `rechazo_del_cliente` |
| Está en la lista de no contactar | `no_contactar` |
| Hay una revocación de contacto | `revocacion` |
| Hay una restricción de canal vigente (la más reciente) | `restriccion_canal` |
| Hay una revocación escrita | `revocacion_texto` |
| Ya hay un permiso vigente | `permiso_vigente` |
| Hay una solicitud pendiente | `solicitud_pendiente` |
| Ya se pidió en esa cotización | `ya_se_pidio` |
| Hay **otra solicitud pendiente al mismo cliente** | `solicitud_pendiente_cliente` (no se pide repetidamente) |
| Está **fuera de la ventana de 24 h** | `fuera_de_ventana` |
| La función no está autorizada en la empresa | `funcion_no_autorizada` |

**Chat privado o excluido y reclamaciones:** se cubren con la lista de no contactar, las revocaciones y el estado de la oportunidad. No hay una detección específica de «reclamo» (§41).

## 17. Identificación de eventos

**Referencia del botón:**
- formato `lc1.` + 64 hexadecimales: 244 bits aleatorios de `gen_random_uuid()` ×2;
- no contiene teléfono, empresa ni oportunidad;
- se entrega **una sola vez** en claro (para el proveedor o el simulador);
- la base solo guarda su **SHA-256**.

**Verificación en orden.** Cualquier fallo rechaza con su motivo:
1. referencia conocida;
2. empresa;
3. modo;
4. prueba frente a flujo;
5. cuenta del proveedor;
6. canal;
7. destinatario (normalizado con `tel_rd`);
8. conversación;
9. cita al mensaje original;
10. reenviado;
11. fuera de orden;
12. vigencia;
13. solicitud cancelada.

**Empresa:** en modo **real** se obtiene de la cuenta conectada (`zernio_cuentas`), nunca del cuerpo del evento.

**No sirven como evidencia:**
- el texto visible del botón;
- palabras escritas;
- capturas, audios, emojis, stickers;
- reenvíos;
- otra conversación, empresa o cotización;
- ids inventados o vencidos;
- eventos sin modo o sin id.

## 18. Registro de evidencias

Cada consentimiento guarda en `evidencia`:
- id del evento del proveedor;
- mensaje original;
- solicitud;
- texto presentado y su versión;
- botón;
- fecha de la solicitud y de la recepción.

**Alcance:**
- un uso, para esa oportunidad, esa cotización, esos productos y ese canal;
- destinatario guardado como huella;
- lista explícita de lo que **no** autoriza: publicidad, promociones, campañas, otros productos, otros canales, llamadas, contacto indefinido, seguimientos repetidos y otra empresa.

## 19. Protección contra duplicados

- Una solicitud activa por oportunidad y finalidad (índice único parcial), y una pendiente por cliente.
- Un evento de proveedor se procesa una sola vez por modo; las repeticiones se cuentan.
- La misma opción dos veces da *duplicado*, y un «Sí» después de un «No» queda rechazado.
- El permiso se consume con un `update … where estado = 'vigente'` atómico: 100 usos concurrentes dan 1 transmisión.
- Una solicitud vencida no genera permiso, y una oportunidad cerrada no se reactiva.

## 20. Vigencia y consumo

- **Solicitud:** 24 h.
- **Permiso:** 7 días desde la pulsación, con un máximo de 14 por CHECK.
- **`b1_vencer()`:** corre cada hora junto con el cierre del piloto.
- **`b1_consumir`, último control antes de transmitir:**
  - modo;
  - oportunidad;
  - estado y vencimiento;
  - compra posterior;
  - exclusión posterior;
  - oportunidad abierta;
  - respuesta del cliente posterior al permiso (regla 2.8.3-B).

## 21. Negativas y revocaciones

**El texto libre nunca crea permiso.** Sí aplica las restricciones:

| Texto del cliente | Efecto |
|---|---|
| `no_contacto` / `revocacion` | Revoca **todos** los permisos del teléfono, cancela las solicitudes pendientes y deja un rastro permanente que ningún botón borra |
| Negativas y restricciones con la solicitud abierta | Cancelan la solicitud: un «Sí» posterior ya no vale |
| Cualquier respuesta posterior a un permiso («ya compré», «yo te aviso», «mañana», «por Instagram», «ok», audio, foto) | Lo **suspende** para revisión humana |

**Botones:**
- «No» o «Yo les aviso» después de un «Sí» prevalecen, **también pasadas las 24 h** de la solicitud;
- una revocación o un «No» ya registrados no se reemplazan por otro botón.

**Clasificador reforzado** (refuerzo, no decide permisos):
- Reconoce «descarta/quita/saca/borra la idea/eso de escribirme/avisarme/llamarme/mandarme…».
- Reconoce «no acepto/consiento/autorizo que me (sigan/vuelvan a) escribir…».
- Reconoce «en ningún momento/nunca/jamás acepté/consentí/autoricé/pedí/dije que me (volvieran a) contactar…» y «nunca di permiso».
- **Falsos positivos evitados:**
  - «Yo nunca pedí ese modelo»;
  - «nunca dije eso»;
  - «borra lo que mandé»;
  - «quita lo de envío»;
  - «jamás pedí factura».

## 22. Corrección del registro manual

`luna283_respuesta`:
- **`consentimiento_verificable` RETIRADO:** «Retirado en la 2.8.3-B.1: un texto libre no establece consentimiento, ni registrado por una persona…».
- **Acciones nuevas:**
  - `observacion` (nota);
  - `negativa`: cierra esa cotización, también si estaba reservada, y revoca sus permisos. Se rechaza si hay un envío en curso o incierto;
  - `revocacion`: como «excluir». Lista de no contactar, cierra todas las cotizaciones abiertas del teléfono, revoca todo y cancela las solicitudes;
  - `reevaluar`.
- **Ninguna acción crea permisos.**
- **`base_valida_283`:** siempre `null`, así que ninguna respuesta posterior reabre una cotización por texto.
- **La nota de una persona no sustituye la evidencia del proveedor.**

## 23. Reproducción de los hallazgos de Codex

Script: `node scripts/luna283b1/reproducir-codex.mjs antes|despues`.

**Frases:**
- las dos de Codex;
- dos variaciones nuevas.

**Escenarios por frase:** con y sin consentimiento anterior × antes y después de aprobar. En cada uno: solicitud de permiso de la tienda, respuesta del cliente, registrar consentimiento verificable, aprobar, y lote (reservar, preparar, último control, transmitir al proveedor falso).

**Con la B.1** se agrega la respuesta a una solicitud **por botón**, escrita como texto.

## 24. Evidencias antes y después

| | Antes (2.8.3 sin B.1) | Después (con B.1) |
|---|---|---|
| Escenarios correctos | 4/16 | 20/20 |
| «Descarta la idea…» | clase `explicito`; registro aceptado; **1 envío simulado** en cada escenario | clase `no_contacto`; registro **retirado**; 0 envíos |
| «En ningún momento acepté…» | `explicito`; aceptado; **1 envío** | `revocacion`; retirado; 0 |
| «Descarten la idea de avisarme» (nueva) | `explicito`; aceptado; **1 envío** | `no_contacto`; retirado; 0 |
| «Nunca consentí que me volvieran a escribir» (nueva) | `ambiguo`; rechazado; 0 | `revocacion`; retirado; 0 |

Archivos: `reproduccion-codex-antes.json` y `reproduccion-codex-despues.json`.

## 25. Interfaz administrativa

Sección **«Consentimiento de WhatsApp»** del administrador de Luna (`src/components/whatsapp/LunaConsentimientoB1.jsx`):
- **Aviso permanente:** «SIMULACIÓN — No se enviarán mensajes a clientes.»
- **Banderas:**
  - simulación activa;
  - envío real DESACTIVADO;
  - captura real DESACTIVADA;
  - seguimientos reales DESACTIVADOS.
- **Compatibilidad** del proveedor.
- **Contadores:**
  - propuestas de los últimos 7 días, y el motivo por el que no se propondrían;
  - solicitudes simuladas y reales;
  - permisos positivos, negativas, «Yo les aviso»;
  - vencidos, revocados, pendientes de revisión;
  - duplicados evitados, eventos rechazados;
  - permisos reales.
- **Vista previa de WhatsApp** con los tres botones.
- **Simulador** (cliente y cotización ficticios, separados por `es_prueba`):
  - pulsar Sí / No / Yo les aviso;
  - respuesta libre;
  - revocación, vencimiento;
  - fuera de orden, otra conversación;
  - compra posterior, webhook duplicado;
  - intentar el seguimiento (simulado);
  - limpiar.
- **No hay** ningún botón para activar envíos reales, forzar ni ignorar el consentimiento.

**En las tarjetas de respuesta posterior:** «Registrar consentimiento verificable» fue reemplazado por Observación, Registrar negativa, Registrar revocación y Pedir nueva evaluación.

**Capturas** (datos ficticios), en `docs/evidencias/luna283b1/capturas/`:
- `10-consentimiento-escritorio`;
- `11-vista-whatsapp-botones`;
- `12-texto-libre-no-es-permiso`;
- `13-consentimiento-movil`;
- `14-registro-manual`.

## 26. Integración de webhook

Adaptador `supabase/functions/_shared/consentimientoBotones.mjs`. Es una función pura, **no conectada**.

| Función | Qué hace |
|---|---|
| `eventoDesdeZernio` | Toma la forma documentada de Zernio. Ignora `test`, `message.sent`, otras plataformas y eventos sin id. Marca `standby`, reenvíos y BSUID sin teléfono |
| `firmaValida` | HMAC-SHA256 en tiempo constante (igual que `zernio-webhook`) |
| `cuerpoSolicitud` | Arma el cuerpo de envío y valida los límites de Meta. Solo para mostrar y probar; **no se envía** |

**Sin cambios:**
- `zernio-webhook` **no se modificó**;
- `meta-messages-webhook`, `sales_messages` y el agente normal tampoco.

**Incidente del 16/12:** `tel_rd` conserva EXECUTE para `anon`, `authenticated` y `service_role`. Reinstalar la B.1 no cambia su ACL (prueba G19).

## 27. Seguridad de transmisión

- **Dos CHECK en la base:**
  - `consentimiento_b1_sin_real` impide encender el envío real de solicitudes y la captura real;
  - encenderlos exige una migración nueva.
- **`b1_crear_solicitud` modo real:** error «Envío real de solicitudes de permiso DESACTIVADO».
- **`b1_consumir` modo real:** `envio_real_desactivado_b1`.
- **Secretos:** no se creó ningún secreto. El simulador no usa credenciales del proveedor: no hay ninguna llamada HTTP (prueba I15 y `net.llamadas = 0`).
- **React no autoriza nada:** todo se comprueba en la base (`admin_27()`, SECURITY DEFINER con `search_path = ''`).

## 28. Protección financiera

Ninguna operación de la B.1 ni del piloto cambia:
- facturas y líneas;
- stock;
- clientes;
- devoluciones;
- productos.

El grupo J da **15/15** con huella md5 antes y después. La auditoría rápida lo comprueba otra vez.

## 29. Pruebas unitarias

Las pruebas del adaptador (forma de Zernio, firma, límites de los botones) están dentro del grupo G y en B22. Los vitest anteriores siguen (§34).

## 30. Pruebas de integración

`node scripts/probar-luna283b1.mjs` usa PostgreSQL 17 aislado y un proveedor ficticio. Resultado: **234/234**, desglosado en A 20/20 · B 30/30 · C 30/30 · D 33/33 · E 40/40 · H 21/21 · F 25/25 · G 20/20 · J 15/15.

Archivos de evidencia:
- `pruebas-piloto.json`, `pruebas-botones.json`, `pruebas-permisos.json`;
- `pruebas-consentimiento.json`, `pruebas-revocaciones.json`, `pruebas-concurrencia.json`;
- `pruebas-webhooks.json`, `pruebas-financieras.json`, `pruebas-integracion.json`.

**Las 35 pruebas críticas** del encargo están marcadas con su número en `pruebas-integracion.json → criticas_35`: **35/35**.

## 31. Pruebas de estrés

Grupo F: 25/25. **Conteo** (sin ocultar nada): `{"operaciones":759,"rechazo_correcto":215,"duplicados_evitados":354,"consentimientos_creados":269,"consentimientos_revocados":1,"consentimientos_consumidos":105,"reservas":219,"cancelaciones":114,"transmisiones":105,"llamadas_proveedor_falso":105,"error_tecnico":0,"peticion_fallida":0,"envio_real":0}`.

| Prueba | Resultado |
|---|---|
| 100 pulsaciones simultáneas del mismo botón | 1 permiso |
| 100 entregas del mismo webhook | 1 procesado, 99 repeticiones |
| 100 Sí/No concurrentes | queda la negativa |
| 100 solicitudes a la misma oportunidad | 1 |
| 100 clientes distintos | 100 permisos |
| 100 usos de un permiso | 1 transmisión |
| Revocación + transmisión | nunca después |
| Compra + autorización | no se usa |
| Dos administradores | coherente |
| Reinicio real de PostgreSQL | se reintenta y procesa una vez |
| Pérdida de conexión antes de confirmar | nada a medias |
| Timeout / reintento | duplicado |
| Fuera de orden | prevalece la negativa |

## 32. Examen Hermes

`node scripts/examen-hermes/seguimiento283b1.mjs`: **110/110**. Acumulado: **565** (mínimo pedido: 550).

**Etiquetas:**
- regresión de Codex;
- patrón real anonimizado;
- sintético;
- seguridad comercial;
- seguridad de consentimiento;
- integración de proveedor;
- protección financiera.

**Cero llamadas a modelos.** No se repitieron las 200 consultas pagadas.

## 33. Simulación histórica

`node scripts/luna283b1/simulacion-historica.mjs`: producción en **solo lectura**, clasificación con las funciones reales y **solo conteos**.

| | Ventana A (15/11–15/12) | Ventana B (30 días) |
|---|---|---|
| Cotizaciones confirmadas | 53 | 59 |
| Solicitudes que Luna habría propuesto | 38 | 44 |
| Clientes que ya habían respondido (24 h) | 45 | 49 |
| Excluidos | 0 | 0 |
| Compra verificable | 0 | 0 |
| Sin ficha de cliente | 51 | 57 |
| Dentro / fuera de la ventana | 53 / 0 | 59 / 0 |
| Solicitudes duplicadas evitadas | 15 | 15 |
| **Pulsaciones reales / seguimientos autorizados** | **0 / 0** | **0 / 0** |

**Escenarios hipotéticos.** Son una **simulación matemática**, no un resultado ni una predicción. Cada permiso autoriza un seguimiento, no una venta.

| Aceptación supuesta | Ventana A | Ventana B |
|---|---|---|
| 10 % | 4 | 4 |
| 25 % | 10 | 11 |
| 50 % | 19 | 22 |

## 34. Resultados de regresión

Suites anteriores con la B.1 instalada (el banco la instala como en producción):

| Suite | Resultado | Diferencias (todas por cambio de especificación) |
|---|---|---|
| 2.8.3-A/B | 246/251 | F37–F40 e I06: usan «consentimiento verificable», ahora **retirado** (el hallazgo de Codex). Antes aceptaba o rechazaba con otro motivo; ahora siempre «Retirado en la 2.8.3-B.1» |
| 2.8.2.1 / 2.8.1-2 / 2.7.7 / 2.7 y sus exámenes | ver la tabla de la 2.8.3 (26 diferencias documentadas allí) | La B.1 no toca esas rutas, salvo el registro manual |
| Interfaz 2.8.3 J16 | cambia | el botón «Registrar consentimiento verificable» ya no existe (prueba I14 de la B.1) |

**Las 26 diferencias de la 2.8.3** siguen documentadas en `docs/CRM_LUNA_ETAPA_2_8_3_AB_AUDITORIA_CODEX.md` §22, todas como transiciones más estrictas. **Ninguna** es un permiso de más.

**Regresiones reales encontradas en esta etapa y corregidas:**
- «no acepto que me sigan escribiendo» no se reconocía;
- la revocación escrita sin permiso previo no dejaba rastro;
- los ocho hallazgos *important* de la revisión de código (§41).

## 35. Costos estimados

- **Esta etapa:** 0 llamadas a modelos y 0 mensajes. Lectura de producción con unas pocas consultas de solo lectura, y la simulación histórica en una sola lectura.
- **Operación futura (2.8.3-C, no autorizada):** cada solicitud es un mensaje de servicio de Meta dentro de la ventana. Son 1,000 gratis al mes por número desde el 01/10/2026 y luego tarifa por mensaje.
  - La simulación estima entre 38 y 44 solicitudes al mes, por debajo del cupo gratis.
  - No se verificó el cargo de Zernio por botón.

## 36. Estado de producción

`docs/evidencias/luna283b1/estado-produccion.json`. Resultado: **32/32 comprobaciones**.

**WhatsApp:**
- `modo = simulacion`, `envio_real_autorizado = false`, `consentimiento_auto = false`, `horas_espera = 18`;
- `LUNA_27_ENVIO_REAL` ausente.

**Caja y piloto:**
- caja solo en Morla;
- piloto activo con caja1 (7 días); caja2 fuera.

**Consentimiento por botones:**
- simulación de botones solo en Morla;
- envío real y captura real apagados;
- 0 solicitudes reales y 0 permisos reales;
- 0 consentimientos verificados de la 2.8.3.

**Seguridad y operación:**
- funciones internas no ejecutables por `anon` ni `authenticated`;
- `tel_rd` ejecutable;
- 0 envíos;
- auditoría diaria: mismo horario y destinatario, sin error y con la sección B.1;
- agente normal intacto;
- 0 aprobaciones vivas;
- 0 errores técnicos.

## 37. Migraciones

| Archivo | Qué hace |
|---|---|
| `sql/luna_piloto_283_caja1_activar.sql` | Incorpora a caja1 y activa 7 días (idempotente, con verificaciones). Aplicada el 17/12 a las 19:24 UTC |
| `sql/luna_consentimiento_283b1.sql` | Toda la B.1 (generada por un armador que copia de la 2.8.3 y aplica parches verificados). Idempotente: reinstalarla 2 veces está probado |
| `sql/luna_consentimiento_283b1_revertir.sql` | Reversión D, con candado y respaldo de la evidencia |

## 38. Funciones publicadas

- **Edge Functions:** ninguna cambió.
- **SQL:** las funciones `b1_*`, `cierre_piloto_283`, `luna283b1_estado` y `luna283b1_simulador`. Se redefinieron `clasificar_283_previo`, `base_valida_283`, `luna283_respuesta` y `resumen_piloto_283_html`.
- **Web:** motoflow y repuestos-morla.

## 39. Procesos programados

| Proceso | Horario |
|---|---|
| `luna-283-cierre-piloto` (nuevo) | `7 * * * *` → `cierre_piloto_283()` (cierre del piloto + vencimientos) |
| `luna-27-evaluar` | sin cambios |
| `luna-27-enviar` | sin cambios |
| `luna-277-detectar` | sin cambios |
| `luna-morla-auditoria-diaria` | sin cambios |

## 40. Verificación de cero mensajes reales

- **Producción:**
  - `intentos_27` sin enviados;
  - 0 mensajes de seguimiento en los chats;
  - 0 solicitudes reales;
  - `captura_real` y `envio_real_solicitudes` = false (CHECK).
- **Pruebas:** solo proveedor ficticio (`net.llamadas = 0`) y ninguna llamada a Zernio.

## 41. Riesgos pendientes

**Uso real del piloto:**
- todavía no hay primer uso de caja1;
- si no se usa, el piloto termina sin datos (el correo lo dirá como «sin uso»).

**Integración real (2.8.3-C):** antes de capturar pulsaciones reales hay que:
- resolver el id de la conversación;
- excluir el mensaje del botón de la «respuesta posterior»;
- interceptar el botón antes del agente;
- guardar el id del mensaje que devuelva Zernio.

**Cobertura del motor:**
- No hay una detección específica de **reclamos**; se cubren con exclusiones y con la revisión humana.
- El **BSUID** puede dejar sin teléfono: rechazo seguro, pero se perderían pulsaciones.

**Revisión de código (high), 10 hallazgos: todos corregidos o documentados, con pruebas:**
1. la revocación manual no era duradera ni alcanzaba todo el teléfono;
2. un «No» podía borrar una revocación;
3. un «No» tardío se rechazaba como vencido;
4. una negativa sobre una cotización reservada la dejaba trabada;
5. reglas del clasificador demasiado amplias;
6. negativas comerciales viejas y preferencias superadas bloqueaban para siempre;
7. las suites anteriores cambian (documentado en §34);
8. una negativa escrita no cancelaba la solicitud pendiente;
9. el adaptador no resolvía la conversación (documentado para la 2.8.3-C);
10. el rastro del simulador se contaba como real.

## 42. Limitaciones

- La compatibilidad está **solo documentada**; no hay prueba con WhatsApp real.
- No se consultó la cuenta ni el plan de Zernio de Morla.
- Pedir permiso fuera de la ventana de 24 h requeriría plantillas (no autorizado).

## 43. Procedimientos de reversión

| | Qué hace | Cómo |
|---|---|---|
| A | **Pausar el piloto** | Administrador de Luna → «Pausar ahora» (o `luna283_piloto('pausar', {motivo})`) |
| B | **Apagar solo los botones** | `update luna_privada.consentimiento_b1 set simulacion = false;` (no borra nada) |
| C | **Quitar la interfaz** | Revertir `LunaConsentimientoB1.jsx` y su línea en `LunaSeguimiento.jsx`, y publicar |
| D | **Revertir las migraciones** | `node scripts/correr-sql.mjs sql/luna_seguimiento_283.sql` y luego `node scripts/correr-sql.mjs sql/luna_consentimiento_283b1_revertir.sql` |

**La reversión D:**
- respalda la evidencia en `b1_respaldo_*`;
- no toca el piloto (fechas, participante, historial, vínculos);
- tiene un candado si se salta el paso 1.

**Ensayo:** 11/11.

## 44. Archivos modificados

**SQL:**
- `sql/luna_piloto_283_caja1_activar.sql`
- `sql/luna_consentimiento_283b1.sql`
- `sql/luna_consentimiento_283b1_revertir.sql`

**Web:**
- `src/components/whatsapp/LunaConsentimientoB1.jsx` (nuevo)
- `src/components/whatsapp/LunaSeguimiento.jsx`

**Adaptador:** `supabase/functions/_shared/consentimientoBotones.mjs` (nuevo, no desplegado).

**Pruebas:**
- `scripts/probar-luna283b1.mjs`
- `scripts/luna283b1/*`: interfaz, reproducción, reversión, estado de producción, auditoría rápida, simulación histórica
- `scripts/examen-hermes/seguimiento283b1.mjs`
- `scripts/luna27/banco.mjs`: instala la B.1 y el permiso de `tel_rd`
- `scripts/luna283/validar-reversion.mjs`: ensaya la 2.8.3 sin la B.1

**Documentos:**
- este informe;
- `docs/MANUAL_CAJERO_PILOTO_WHATSAPP_MORLA.md`: fechas, qué preguntar, qué hacer si falla y guía corta para WhatsApp;
- `docs/evidencias/luna283b1/`.

## 45. Hashes de commits

- `a8fea7b2d`: código, SQL, pruebas, evidencia y web publicada (rama `feat/mercancias-filtros`).
- Commit siguiente: solo este hash en el informe.
- Base revisada: `9fc446714` (2.8.2.1), `ba1f9f7ec` y `d60565f9f` (2.8.3-A/B).

## 46. Comandos reproducibles

```bash
node scripts/probar-luna283b1.mjs                         # suite B.1 (banco aislado)
node scripts/luna283b1/probar-interfaz.mjs                # interfaz (Chrome sin pantalla)
node scripts/luna283b1/reproducir-codex.mjs antes         # hallazgo de Codex sin la B.1
node scripts/luna283b1/reproducir-codex.mjs despues       # con la B.1
node scripts/examen-hermes/seguimiento283b1.mjs           # examen Hermes B.1
node scripts/luna283b1/validar-reversion.mjs              # ensayo de reversión
node scripts/luna283b1/simulacion-historica.mjs           # producción en solo lectura
node scripts/luna283b1/estado-produccion.mjs despues      # producción en solo lectura
node scripts/luna283b1/auditoria-rapida.mjs [--sin-produccion|--solo-produccion]
```

## 47. Consultas SQL de solo lectura

```sql
select luna_privada.piloto_283('00000000-0000-0000-0000-000000000001');
select x.estado, pr.full_name, x.incorporado_en from luna_privada.piloto_participantes_283 x
  join public.profiles pr on pr.id = x.usuario where x.empresa = '00000000-0000-0000-0000-000000000001';
select accion, motivo, creado, datos from luna_privada.piloto_historial_283 order by id;
select tenant_id from public.config_empresa where feat_luna_vinculacion_caja;
select * from luna_privada.consentimiento_b1;
select modo, count(*) from luna_privada.b1_solicitudes group by modo;
select modo, estado, count(*) from luna_privada.b1_consentimientos group by 1, 2;
select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27;
select jobname, schedule from cron.job where jobname like 'luna%';
select estado, count(*) from luna_privada.intentos_27 group by estado;
```

## 48. Checklist independiente de Codex

- [ ] Piloto activo solo en Morla; único participante caja1; caja2 fuera; fin = inicio + 7 días.
- [ ] `luna-283-cierre-piloto` existe; tras el fin, caja1 no busca.
- [ ] WhatsApp en simulación; `LUNA_27_ENVIO_REAL` ausente; `consentimiento_b1` sin nada real (intentar encenderlo falla por el CHECK).
- [ ] «Descarta la idea de escribirme» y «En ningún momento acepté que volvieran a contactarme»: «consentimiento verificable» retirado; 0 permisos; 0 envíos (`reproducir-codex.mjs despues`).
- [ ] Texto libre idéntico al botón, captura, audio o emoji: sin permiso.
- [ ] Botón válido: un permiso, un uso; simulado en flujo real: rechazado.
- [ ] Duplicado, vencido, otra conversación, cliente, empresa o canal: rechazado.
- [ ] Revocación o compra posterior: no se usa.
- [ ] Huella financiera igual.
- [ ] `node scripts/luna283b1/auditoria-rapida.mjs`.

## 49. Recomendación sobre la etapa 2.8.3-C

**No activarla todavía.** Requisitos:
1. Esta auditoría independiente de Codex.
2. Una **nueva autorización expresa** del propietario.
3. Los ajustes de integración de §41: conversación, mensaje del botón, interceptar antes del agente e id del envío.
4. Una prueba controlada con un número de la empresa, autorizada aparte.
5. Ver primero los resultados reales del piloto de caja (7 días).

Mientras tanto, la B.1 queda lista **solo en simulación** para que el propietario vea el flujo en el administrador.

---

## Resultados finales (pie)

- **Producción después de publicar (17/12/2026, 21:23 UTC):** `luna_consentimiento_283b1.sql` aplicada (ensayada antes con ROLLBACK). `luna_piloto_283_caja1_activar.sql` se volvió a correr (idempotente: verificó y no cambió fechas ni participantes). Web publicada en motoflow y repuestos-morla. Ninguna Edge Function cambió.
- **Nota sobre el archivo de activación:** después de aplicarlo se cambió `now()` por `luna_privada.ahora()` (en producción es `clock_timestamp()`, el mismo instante) para que el banco aislado lo pruebe con su reloj. La segunda corrida no modificó nada.
- **Verificación:** `estado-produccion.json` 32/32 y auditoría rápida con producción 1/1.
- **Vitest:** 1779/1785 en la corrida completa; las 6 restantes vencieron por carga (75–88 s) y pasan solas (4 archivos, 43/43) → 1785/1785.
