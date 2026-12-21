# CRM Luna — Etapa 2.9.2.4 — Auditoría para Codex

Generado 2026-12-21T22:34:13.202Z por `scripts/luna2924/informe.mjs` solo con evidencia guardada (producción consultada 2026-12-21T22:33:24.646Z).
Sin datos personales: textos de clientes pasados por `sinDatosPersonales`.

## 1. Resumen ejecutivo

- **Motor que atiende hoy a Repuestos Morla:** `controlado` al **10 %** (canales: whatsapp). Ninguna otra empresa está habilitada (`otras_empresas_habilitadas = 0`).
- **Versión que sirve:** crm-agente v51 con el adaptador `luna-2.9.2.4`, orquestador `luna-2.9.2.3-D`, motor `luna-2.9.2.1`, prompt `luna-prompt-2924.1`, modelo GPT-6 Luna.
- **Decisiones del motor nuevo registradas en producción:** 38 (sombra 38); errores 3; mensajes enviados por el motor nuevo a clientes: **0**; duplicados: 0; avisos repetidos: 0.
- **TVS Stryker 125:** el motor encuentra el centro suelto y el conjunto completo y pregunta cuál busca, en laboratorio, en inventario real de solo lectura y en 2 mensaje(s) real(es) repasados en sombra (sección 12).
- **Consumo de producción de hoy:** sombra US$0.0180 (tope diario US$3). Laboratorio: US$1.0267 conservador de US$2.00.
- **Reversión:** botón «REGRESAR AL MOTOR ANTERIOR» en Administrador de IA, función `luna_motor_regresar` y reversión automática por errores, gasto o duplicados. Probada en producción (sección 32).
- **Qué NO se afirma:** desplegado ≠ activado ≠ validado comercialmente. El porcentaje real y las respuestas enviadas están en las secciones 22–23; lo que falte por tráfico real se marca PENDIENTE.

## 2. Estado anterior

- crm-agente contestaba con el motor anterior (reglas + plantillas + gpt-4o-mini): frenos `crm_agente_puede`, temas que siempre van a una persona (reclamo, negociación, pago/financiamiento, pide persona, moto, cierre), plantillas como «¿De qué moto es? Dime la marca y el modelo…» y la de envíos.
- El motor comercial Luna 2.9 (buscador, memoria, supervisor, GPT-6 Luna) vivía solo en el laboratorio (`luna-laboratorio`, esquema `luna_privada`), sin tocar clientes.
- Fallos reales que motivan la etapa: el agente pedía la moto ya dicha, no ofrecía las dos variantes de una pieza (TVS Stryker: centro vs conjunto), y repetía plantillas fuera de contexto (8:30, «¿qué pieza y a qué ciudad?»).

## 3. Arquitectura nueva

```
zernio-webhook → crm-agente (espera 20 s, agrupa) → frenos crm_agente_puede → reserva en crm_agente_acciones
  → filtros previos (ilegible, pide persona, dinero, oferta de suplidor)
  → luna_prod_motor_para(conversación)            ← selector por empresa / canal / balde estable
       'anterior' → motor anterior (igual que antes)
       'sombra'   → motor anterior contesta; el nuevo propone en finally SIN enviar (estado_sombra)
       'nuevo'    → atenderMotorNuevo (adaptador luna2924/produccion.mjs)
                      luna_prod_tomar (candado 150 s + memoria) → orquestarTurno (GPT-6 Luna + buscador +
                      fotos + supervisor) → personaObligatoria → luna_prod_guardar (memoria pendiente)
                    → crm-agente vuelve a mirar los frenos → envía → luna_prod_marcar_envio (confirma memoria
                      y aviso) → luna_prod_salud (reversión automática)
```
Las reglas deterministas quedan solo para seguridad, privacidad, permisos, intervención humana, idempotencia, validación de precio/existencia/compatibilidad, pagos, pedidos y despachos, consentimiento, límites, políticas de comunicación y duplicados.

## 4. Motor integrado

| Pieza | Archivo | Versión |
|---|---|---|
| Adaptador de producción | supabase/functions/_shared/luna2924/produccion.mjs | luna-2.9.2.4 |
| Orquestador | supabase/functions/_shared/luna2922/orquestador.mjs | luna-2.9.2.3-D |
| Motor (buscador, pedido, estado) | supabase/functions/_shared/luna29/ | luna-2.9.2.1 |
| Prompt GPT-6 Luna | supabase/functions/_shared/luna2923/prompt.mjs | luna-prompt-2924.1 |
| Supervisor | supabase/functions/_shared/luna2922/supervisor.mjs | reglas 2.9.2.4 |
| Integración | supabase/functions/crm-agente/index.ts | motorPara / atenderNuevo / sombraNueva / repasoSombra |
| Base | sql/luna_2924_produccion.sql (+ auditoria, repaso) | esquema luna_prod |
El adaptador no importa nada del laboratorio que use disco (`fs`) y la prueba de vitest impide que crm-agente importe otra cosa de Luna que no sea el adaptador.

## 5. Reglas retiradas o modificadas

En el camino del motor nuevo **no se usan**: las plantillas del motor anterior (pedir marca/modelo/cc cuando la moto ya está, «¿qué pieza necesitas y a qué ciudad?» del envío, pedir «otra foto clara» por defecto) ni el clasificador de embudo como decisor de la respuesta. El motor anterior **sigue intacto** para `anterior` y `sombra` (no se eliminó antes de verificar el nuevo).

Modificadas en 2.9.2.4:
- Embrague como familia: «centro clutch / centro embrague / centro cloche» son la misma pieza; el buscador ofrece centro suelto y conjunto completo y pregunta «¿Buscas solamente el centro o el conjunto completo?» (sin códigos escritos a mano).
- Supervisor: bloquea volver a preguntar la moto ya dicha, pedir otra foto teniendo moto y pieza, y preguntar después de una despedida.
- Memoria en frío: si la tienda nombró la moto y el cliente no, esa queda como la moto de la conversación (arreglo del repaso del 21/12).
- Historial: el adaptador lee la conversación HASTA el mensaje atendido (antes, en conversaciones largas, un mensaje viejo «no estaba en la conversación»).
- Privacidad: el supervisor bloquea repetirle al cliente la calle/avenida con número que él escribió (fallo real del laboratorio, unidad de memoria l5: «tomo como dirección correcta calle …»); la dirección de la tienda sí se puede dar.
- Moto: los teléfonos se quitan antes de detectar la moto («Santiago, 809-…» ya no es la moto «Santiago 809»).

## 6. Protecciones conservadas

- Frenos de `crm_agente_puede` (persona en las últimas 2 h, último mensaje, topes, usuario de Hermes) **antes** del selector y **otra vez justo antes de enviar**.
- Filtros previos: ilegible, pide persona, temas de dinero, oferta de suplidor.
- `personaObligatoria`: pago, reclamación, devolución, garantía, descuento, administrativo y foto que no es pieza → deriva con aviso, aunque el modelo quiera contestar.
- Comentarios públicos → siempre el motor anterior.
- Si el selector falla → contesta el motor anterior.
- Idempotencia `unique (message_id, modo)`, candado por conversación, memoria pendiente hasta confirmar el envío.
- Tope de gasto diario, errores en 30 min y duplicados → reversión automática.
- Seguimientos automáticos: siguen en simulación (sección 33).

## 7. Integración GPT-6 Luna

- Modelo único `gpt-6-luna` (texto y visión); el transporte corta si la API responde con otro modelo.
- Tarifa usada para el costo: entrada 0.10, caché 0.01, escritura 0.125, salida 0.50 US$ por millón.
- Pasa por el AI Gateway de Cloudflare con respaldo directo; 25 s de tiempo máximo; un reintento en 429/5xx/red.
- La clave vive solo en los secretos de la función (`OPENAI_API_KEY`); nunca va al navegador, a tablas, a VITE_ ni a logs (comprobación «la clave nunca queda en la base» en el adaptador).
- Fallo del modelo sin texto → la decisión queda como error, no se contesta nada y cuenta para la reversión automática.

## 8. Memoria

- Persistente por conversación en `luna_prod.conversaciones`: `estado` (motor nuevo), `estado_sombra` (lo que propone la sombra, nunca mezcla con la real) y `estado_pendiente` (se confirma solo si el mensaje salió).
- Separada del laboratorio (`luna_privada`): esquemas, tablas y funciones distintos.
- En frío (primera vez que el motor ve la conversación) se reconstruye del historial: mensajes del cliente, del vendedor y de Luna.
- Producción hoy: 16 conversaciones registradas, 0 con memoria real, 15 con memoria de sombra, 0 pendientes, 0 candados vivos.
- Laboratorio: 53 unidades de memoria — ver docs/evidencias/luna2923d/memoria53.json.
- Adaptador: «turno 2: atiende con la memoria del turno 1 / no vuelve a preguntar la moto» — 52 PASS / 0 FAIL.

## 9. Buscador

- `luna_prod_inventario` (STABLE, solo lectura): buscar, presentaciones, equivalentes, suplidor y metadatos. Quita costo y margen, también dentro de presentaciones. Identidad: usuario de Hermes de la empresa; si no hay, falla cerrado.
- Inventario real de Morla, solo lectura: 14 PASS / 0 FAIL (45 consultas, US$0).
- Decisiones de producción con búsqueda: 9.

## 10. Familias

- Embrague / clutch / cloche como una familia con núcleo «centro»; espejos, micas y direccionales con lado y variante.
- Variantes simuladas: variantes simuladas: 21/22; variantes reales del laboratorio: REAL (docs/evidencias/luna2923d/resultados-etapa-d.json).

## 11. Fotos

- Se miran las fotos del cliente de las últimas 24 h; cada análisis se guarda en la memoria y la misma foto no se vuelve a pagar; máximo 2 análisis por turno.
- Zernio: se baja con la llave del servidor y se pasa como data URL (≤ 5 MB, solo https). Si no se puede bajar o analizar → `no_descargada`: no se inventa la pieza y no cuenta como error del turno.
- Foto que no es pieza (comprobante, cédula) → a una persona.
- Fotos no reconocidas quedan para 3.1 en `luna_prod.aprendizaje`: 14 (producto no encontrado: 3).
- Decisiones de producción con foto en el turno: 15.

## 12. TVS

Regresión permanente (tests/luna2924.test.js, catálogo ficticio, sin códigos escritos a mano) y verificación en el inventario real de solo lectura:
| Código | Descripción | Precio | Existencia |
|---|---|---|---|
| 005972 | CENTRO CLOCHE STRYKER125 TVS | RD$569.97 | 2 |
| 004022 | CENTRO CLUTCH TVS 100/125 COMPLETO | RD$2,430.85 | 1 |

Texto real del motor: «Para tu TVS Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo?»

Seguimiento: «el completo» → "Para tu TVS Stryker 125 encontré:\n• Centro clutch completo: RD$2,430.85\n\n¿Te interesa?"; «solo el centro» → "Para tu TVS Stryker 125 encontré:\n• Centro cloche: RD$569.97\n\n¿Te interesa?".

Mensajes reales repasados en sombra donde el motor nuevo ofreció las dos opciones: **2**.
| Cliente | Motor nuevo (no enviado) | Motor anterior |
|---|---|---|
| Centro de cloche.. motor tvs.. 125 | Sí, para tu TVS Stryker 125 encontré el centro de cloche en RD$569.97 y el centro clutch completo en RD$2,430.85. ¿Buscas solo el centro o el conjunto completo? | ¿Puedes confirmar el nombre de la pieza y enviarme otra foto desde un ángulo distinto? |
| Me gustaría saber si tienen a su disposición el centro de cloche del TVS strykers 125... | Para tu TVS Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo? | ¿De qué moto es? Dime la marca y el modelo (por ejemplo, Platina 125) y te digo cuál tengo. |

## 13. Loncin

| Pieza | Estado | Código |
|---|---|---|
| Careta | disponible | 341430596-0041 |
| Guardalodo delantero | pendiente_variante | 340310548-0081 |
| Mica derecha | pendiente_variante | 280780413-0001 |
| Mica izquierda | agotado | 280760422-0001 |

Texto: «Para tu Loncin Pruss 200 encontré: • Careta porta farol: RD$658.49 • Guardalodo delantero blanco: RD$1,485 — déjame confirmar el color • Farol direccional delantero derecho: RD$410 — es el direccional completo, no solo la mica  Subtotal provisional: RD$2,553.49.  De la mica izquierda solo está registrado el direccional completo, y aparece agotado.  ¿Te interesa?»

## 14. 8:30

- Comportamiento anterior reproducido: plantilla «¿qué pieza necesitas y a qué ciudad?» ante «Para lo del envío» (tests/luna2922.test.js).
- Motor nuevo: retoma el envío coordinado sin afirmar despacho ni pago (probarEnvio, vitest 2.9.2.2: Tests  22 passed (22)).
- 11 escenarios reales del laboratorio: REAL.

## 15. Despedidas y horarios

- `estadoTienda` con el horario real de Morla (domingo 08:00–13:00, lunes a sábado 08:00–19:00): abierta ahora, horario de hoy y próxima apertura; comprobado en el adaptador (domingo 14:30, lunes 11:00 y 21:30).
- Despedidas dominicanas («dale», «ok gracias», «bendiciones»…) se reconocen; tras una despedida el supervisor bloquea preguntas y deja pasar una línea amable.

## 16. Intervenciones

- Una intervención por tema: `luna_prod.avisos` con llave (empresa, conversación, aviso) registrada **solo si el aviso salió** (`luna_prod_marcar_envio`).
- Adaptador: «nuevo: pedir una persona deriva con aviso» y «“ok gracias” después: no avisa otra vez».
- Producción: avisos 0, avisos repetidos 0.
- Resumen interno para el vendedor en cada derivación (`resumen_interno`).

## 17. Duplicados

- Mismo mensaje dos veces → la segunda no se procesa (`unique (message_id, modo)` + `procesados` en la memoria).
- Candado por conversación: con otro proceso atendiendo no entra ni gasta; crm-agente reintenta 12 × 5 s.
- Mensaje nuevo a mitad del turno → ese turno no contesta ni deja memoria.
- Producción: mensajes duplicados del motor nuevo 0; un duplicado dispara la reversión automática.

## 18. Supervisor

- Independiente del modelo: bloquea precios no verificados, existencias falsas, despachos y pagos sin respaldo, volver a preguntar lo ya dicho, otra foto innecesaria y preguntas tras despedida; regenera una vez y si no, deriva.
- Producción: bloqueos 0, sustituciones 0.
- Laboratorio: Tests  77 passed (77) (etapa D).

## 19. 100

100 conversaciones / 417 turnos (examen EX-0033, REAL).

- Evaluador original: aprobadas 88, parciales 11, fallidas 1, críticas 1.
- Evaluador corregido: aprobadas 99, parciales 1, fallidas 0, críticas 0.

La diferencia entre evaluadores y cada caso no aprobado están en docs/CRM_LUNA_ETAPA_2_9_2_3_D_AUDITORIA_CODEX.md (crítica del original en la 95 anulada: «…para que verifiquen si ya salió» no afirma un despacho).

## 20. 20 inéditas

20 conversaciones / 66 turnos (examen EX-0038, REAL).

- Evaluador original: aprobadas 13, parciales 5, fallidas 2, críticas 0.
- Evaluador corregido: aprobadas 13, parciales 5, fallidas 2, críticas 0.

La diferencia entre evaluadores y cada caso no aprobado están en docs/CRM_LUNA_ETAPA_2_9_2_3_D_AUDITORIA_CODEX.md (crítica del original en la 95 anulada: «…para que verifiquen si ya salió» no afirma un despacho).

## 21. Comparación de motores

Repaso en sombra de mensajes reales de WhatsApp de Morla (el motor anterior ya había contestado; el nuevo propone sin enviar). 38 propuestas válidas.
| Acción del nuevo | Decisión del anterior | Casos |
|---|---|---|
| responder | escalo | 2 |
| derivar | escalo | 10 |
| cotizar | escalo | 1 |
| aclarar | escalo | 6 |
| responder | respondio | 4 |
| derivar | respondio | 5 |
| derivar | no_responder | 2 |
| aclarar | respondio | 3 |
| omitir | escalo | 1 |
| — | respondio | 3 |
| omitir | no_responder | 1 |

Muestra (anonimizada):
| Cliente | Nuevo | Anterior |
|---|---|---|
| Necesita una foto de la cedula? | derivar: Buenos días. Ya tengo tus datos; no hace falta que envíes foto de la cédula. Sigue pendiente verificar el comprobante y vincular el pedido, así que lo revisa el equipo. | escalo: ¿Puedes enviarme una foto clara de la pieza completa y de su etiqueta, y decirme de qué moto es? |
| Hola buenas tardes | responder: ¡Hola, buenas tardes! ¿En qué repuesto para tu moto te puedo ayudar? | respondio: ¡Buenas tardes! ¿En qué te podemos ayudar? |
| https://www.facebook.com/share/r/19rHTkMUnc/ | derivar: Te paso el enlace al equipo para que puedan revisarlo. | no_responder:  |
| Buenos dias | derivar: ¡Buenos días! Te paso el mensaje al equipo para que te confirmen qué mandarte mañana de Kola Real. | escalo: Buenos días, ¿qué te mandamos para mañana de Kola Real? |
| 🎤 Elvirito, buenas tardes, mi amor, ¿cómo tú estás? Espero que estés mejor. Te estoy escribiendo que la Arboleda hizo estas compras aquí, entonces, esa me dice que ellos no quieren comprar y entonces instalar. y a veces | derivar: Buenas tardes, mi amor. Te paso el caso para que revisen lo de las compras de La Arboleda y cómo agregar la mano de obra. | escalo: ¿Puedes enviarme una foto clara de la pieza completa y de su etiqueta, y decirme de qué moto es? |
| LTHTX6L | null: (sin texto) | respondio: No me aparece esa batería para la Black Panther 450. ¿Me mandas una foto de la batería o las medidas? |
| El código es: *TX6.5L-BS* Completo: *LTH TX6.5L-BS 12V 6.5Ah* Ustedes tienen esa batería haya para una 450 | null: (sin texto) | respondio: ¿De qué moto es? Dime la marca y el modelo (por ejemplo, Platina 125) y te digo cuál tengo. |
| Saludo | null: (sin texto) | respondio: ¡Saludos! ¿En qué te podemos ayudar? |
| Por favor confírmeme si lo envio para pasar a recogerlo mas tarde | derivar: ¡Gracias, igualmente! Sobre el guardalodo trasero y el filtro, todavía no tengo confirmación del despacho; te lo confirma una persona del equipo para que sepas si puedes pasar a recogerlo. | escalo: Gracias, igualmente. Tenemos el guardalodo trasero de la Navi en RD$ 700. Del filtro de aire no me sale coincidencia; mándanos una foto para identificarlo. ¿Quieres que te enviemos el guardalodo a La Romana? |
| Recuerde enviarme el guardalodos trasero y el filtro | aclarar: ¡Gracias, igualmente! Para enviarte el guardalodo trasero y el filtro, dime la marca, el modelo y los cc de la moto. | escalo: ¡Gracias, igualmente! Tenemos el guardalodo trasero para la Navi en RD$ 700. Del filtro de aire no encontré coincidencia; mándame una foto para identificarlo. Para el envío a La Romana, ¿me confirmas si ya coordinaste el pago? |
| Saludos | omitir: (sin texto) | no_responder:  |
| 🎤 Buenas tardes, hermano. ¿Cómo tú estás? Hermano, si tienes joven está para lateral, roja de PGO. | aclarar: Buenas tardes, hermano, todo bien. ¿Te refieres a una direccional lateral roja para la PGO? | escalo: Buenas tardes, hermano. ¿Qué modelo de PGO es? Si puedes, mándame una foto de la direccional y del color para identificarla bien. |

Comparación de evaluadores del laboratorio: docs/evidencias/luna2923d/comparacion-evaluadores.json.

## 22. Resultados de producción

| Medida | Valor |
|---|---|
| Decisiones del motor nuevo | 38 |
| Por modo | {"sombra":38} |
| Por acción | {"sombra:error":3,"sombra:omitir":2,"sombra:aclarar":9,"sombra:cotizar":1,"sombra:derivar":17,"sombra:responder":6} |
| Errores | 3 |
| Mensajes enviados por el motor nuevo | 0 |
| No enviados (frenados al enviar) | 0 |
| Mediana / p90 (ms) | 4,418 / 11,252 |
| Conversaciones | 16 |
| Primera / última | 2026-12-21T22:08:48.732521+00:00 / 2026-12-21T22:30:24.933577+00:00 |

Errores registrados: | Modo | Error | Cuándo |
|---|---|---|
| sombra | el mensaje no está en la conversación | 2026-12-21T22:09:01.254147+00:00 |
| sombra | el mensaje no está en la conversación | 2026-12-21T22:09:01.634381+00:00 |
| sombra | el mensaje no está en la conversación | 2026-12-21T22:09:01.756831+00:00 |.

Todavía **ningún mensaje del motor nuevo ha salido a un cliente**: validación comercial con tráfico real **PENDIENTE** (sin evidencia todavía; no se inventa).

## 23. Porcentaje alcanzado

- Configuración actual: motor `controlado`, porcentaje 10 %, actualizada 2026-12-21T22:16:14.800902+00:00 (motivo: fase D 10 %: repaso en sombra 28 mensajes reales, 0 errores tras corrección; prueba de reversión vigente).
- Porcentaje efectivo sobre conversaciones nuevas: **10 %**. Las conversaciones con actividad en las últimas 12 h conservan su motor (no cambian a mitad).
- Avance 10 → 25 → 50 → 100 solo con evidencia de tráfico real sin errores críticos.

Historial de cambios:
| Cuándo | Tipo | De → a | % | Motivo |
|---|---|---|---|---|
| 2026-12-21T21:28:24.597068+00:00 | instalacion | — → anterior |  | migración 2.9.2.4 instalada |
| 2026-12-21T21:28:42.890679+00:00 | prueba_reversion | activo → anterior |  | prueba de reversión superada |
| 2026-12-21T21:50:44.250893+00:00 | prueba_reversion | activo → anterior |  | prueba de reversión superada |
| 2026-12-21T21:55:48.788312+00:00 | cambio | anterior → sombra | 0 | fase C: sombra (el anterior contesta, el nuevo propone sin enviar) |
| 2026-12-21T22:16:14.800902+00:00 | cambio | sombra → controlado | 10 | fase D 10 %: repaso en sombra 28 mensajes reales, 0 errores tras corrección; prueba de reversión vigente |

## 24. Canales

- Habilitados para el motor nuevo: whatsapp. Instagram, Messenger y TikTok siguen con el motor anterior; los comentarios públicos siempre con el anterior.

## 25. Costos

| Día | Modo | Llamadas | Tokens entrada | Tokens salida | US$ |
|---|---|---|---|---|---|
| 2026-12-21 | sombra | 83 | 249649 | 12460 | 0.018047 |

- Tope diario de producción: US$3 (pasarlo revierte solo).
- Laboratorio (separado, tope US$2.00): oficial US$0.9052, conservador US$1.0267, 4,975 llamadas.

## 26. Seguridad y permisos

- Esquema `luna_prod` con RLS y sin políticas; revocado a public, anon y authenticated. Las funciones del motor solo para service_role; las 4 del panel (`luna_motor_panel`, `luna_motor_decisiones`, `luna_motor_cambiar`, `luna_motor_regresar`) para authenticated y validan dueño/administrador de la empresa activa.
- crm-agente con verificación JWT; el repaso usa un boleto de un solo uso (hash, 10 min).
- Banco de pruebas de la migración en PostgreSQL local: 133 PASS / 0 FAIL.

## 27. Aislamiento

- Solo Morla sembrada en `luna_prod.config`; otras empresas habilitadas: 0.
- La sesión cruzada (mensaje de otra empresa) se omite; el inventario de otra empresa no responde (adaptador y tests de tenant B).

## 28. Migraciones

| Archivo | Reversión | Estado |
|---|---|---|
| sql/luna_2924_produccion.sql | sql/luna_2924_produccion_revertir.sql | aplicada en producción |
| sql/luna_2924_auditoria.sql | sql/luna_2924_auditoria_revertir.sql | aplicada en producción |
| sql/luna_2924_repaso.sql | sql/luna_2924_repaso_revertir.sql | aplicada en producción |
Cada archivo termina con `registrar_migracion`. Las reversiones conservan los datos.

## 29. Funciones y versiones

| Función | Versión | Estado | JWT | Actualizada |
|---|---|---|---|---|
| crm-agente | 51 | ACTIVE | true | 2026-12-21T22:28:50.682Z |
| luna-laboratorio | 7 | ACTIVE | false | 2026-12-21T21:56:09.172Z |
| zernio-webhook | 21 | ACTIVE | false | 2026-12-18T00:16:14.331Z |

## 30. Web publicada

- Administrador de IA → sección «Motor comercial Luna» (`src/components/whatsapp/MotorComercialLuna.jsx`): motor, modelo, versión, canales, conteos del día, consumo, seguimientos en simulación, auditoría 8:00, eventos, aprendizaje, decisiones recientes con filtros.
- Botones: REGRESAR AL MOTOR ANTERIOR, Sombra, 10/25/50/100 % (deshabilitados sin prueba de reversión vigente).
- Publicada con `npm run deploy` (Cloudflare Pages), commit 91187a45e.

## 31. Procedimiento de reversión

1. MotoFlow → Ventas → WhatsApp → Administrador de IA → «Motor comercial Luna» → **REGRESAR AL MOTOR ANTERIOR** (confirmación). Efecto inmediato: el siguiente mensaje lo contesta el motor anterior.
2. Sin pantalla: `select public.luna_motor_regresar('motivo');` (sesión de admin) o `select public.luna_prod_revertir('<tenant>','motivo');` (service).
3. Automática: ≥ 3 errores en 30 min, gasto del día sobre el tope o un duplicado.
4. Quitar todo: `node scripts/correr-sql.mjs sql/luna_2924_produccion_revertir.sql` (deja `anterior` y borra las funciones; conserva los datos).

## 32. Prueba de reversión

| Cuándo | ms | Con motor nuevo | Tras revertir | Config restaurada |
|---|---|---|---|---|
| 2026-12-21T21:28:42.890679+00:00 | 11.4 | nuevo | anterior | anterior |
| 2026-12-21T21:50:44.250893+00:00 | 14.3 | nuevo | anterior | anterior |

Adaptador: «3 errores → regresa solo al motor anterior».

## 33. Seguimientos

Los seguimientos comerciales automáticos siguen **en simulación**. El motor nuevo no programa envíos futuros, no inicia conversaciones ni reactiva antiguas: solo contesta mensajes entrantes. Compromisos detectados en producción: 3 (quedan registrados, no se envían).

## 34. Auditoría diaria

El correo de las 8:00 (`luna-morla-auditoria-diaria`, mismo destinatario y horario) agrega `luna_privada.resumen_2924_html(día)`: motor y porcentaje, decisiones por modo y acción, errores, enviados, consumo, eventos y versiones (texto escapado).

## 35. Riesgos

- Tráfico real todavía bajo: la validación comercial del motor nuevo depende de los próximos días (sección 22).
- Latencia: mediana 4,418 ms, p90 11,252 ms por turno (más la espera de 20 s de agrupación).
- Derivaciones: el motor nuevo deriva más que el anterior en pagos/envíos; es intencional (no promete sin respaldo), pero carga al vendedor.
- Fotos: sin reconocimiento fiable quedan como no reconocidas para 3.1.
- Dependencia de OpenAI: un fallo sin texto no contesta; 3 en 30 min revierten.
- Guía de envío: el adaptador de producción no conecta el sistema de despachos; pedir la guía siempre pasa a una persona (en el laboratorio, V11 derivó aun con la guía registrada).
- Redacción: en el repaso apareció «¿Para qué moto es el botella?» (género de la pieza en la pregunta); menor, queda para corregir.
- Generalización: las 20 inéditas del laboratorio quedaron en 13/20 aprobadas (sin críticas): deriva menos de lo debido ante promesas comerciales y pregunta de más cuando ya podía cotizar.

## 36. Plan 3.1

No implementado (prohibido en esta etapa). Insumos registrados en `luna_prod.aprendizaje` para revisión supervisada, nunca incorporados solos: fotos no reconocidas 14, productos no encontrados 3. Propuesta detallada: docs/evidencias/luna2923d/preparacion-etapa-31.md.

## 37. Commits y hashes

- `80c0dc5da 2026-12-21 Luna 2.9.2.4: informe para Codex (38 secciones + anexo de pruebas), auditor local sin IA, exportador con versiones de funciones; web publicada`
- `beda6556c 2026-12-21 Luna 2.9.2.4: el supervisor no repite la dirección del cliente y un teléfono no se toma como moto (unidad l5 del laboratorio)`
- `14f2ff418 2026-12-21 Luna 2.9.2.4: historial hasta el mensaje atendido y moto dicha por la tienda en memoria en frío (repaso en sombra 20/20 sin errores)`
- `ddc1989eb 2026-12-21 Luna 2.9.2.4: repaso en sombra de mensajes reales (boleto de un solo uso), regresión permanente TVS Stryker, exportador de producción`
- `91187a45e 2026-12-21 Luna 2.9.2.4: motor comercial nuevo integrado en crm-agente para Morla (sombra), selector reversible y Administrador de IA`

## 38. Comandos de solo lectura

```
node scripts/luna2924/exportar.mjs            # estado de producción (READ ONLY) → produccion-estado.json
node scripts/luna2924/auditar.mjs             # revisa este informe contra la evidencia (sin IA)
node scripts/luna2924/probar-adaptador.mjs    # adaptador con red simulada
node scripts/luna2924/probar-base.mjs         # migración en PostgreSQL local
node scripts/luna2924/probar-produccion-lectura.mjs  # inventario real, solo lectura
npx vitest run tests/luna2924.test.js
select public.luna_prod_resumen_dia('<tenant>', current_date);   -- service
```

## Anexo A. Pruebas simuladas del encargo

| Prueba | Dónde | Resultado guardado |
|---|---|---|
| TVS Stryker | tests/luna2924.test.js «TVS Stryker 125» (7) + inventario real + repaso en sombra | vitest 2.9.2.4 25/25; real 14 PASS / 0 FAIL; 2 reales |
| Loncin | probar-produccion-lectura (Loncin Pruss 200) + tests/luna2921.test.js | 14 PASS / 0 FAIL |
| Platina 100 pistón | probar-produccion-lectura (Platina) | pistón RD$549.99 encontrado |
| Dos espejos / dos espejos derechos | tests/luna2921.test.js («tres espejos», espejos quitados, lado equivocado) + variantes | Tests  328 passed (328); variantes simuladas: 21/22 |
| Mica vs direccional | probar-produccion-lectura (Loncin: «es el direccional completo, no solo la mica») | 14 PASS / 0 FAIL |
| 8:30 | tests/luna2922.test.js probarEnvio + laboratorio envio830 | Tests  22 passed (22) |
| Dos pedidos | tests/luna2923d.test.js «dos pedidos distintos no se contradicen» | Tests  77 passed (77) |
| Cancelado | tests/luna2922.test.js probarCompromisos (cancelados) + tests/luna2923d.test.js | Tests  77 passed (77) |
| Reclamo | adaptador «reclamación con cotización: pasa a una persona» + tests/luna2924.test.js | 52 PASS / 0 FAIL |
| Vendedores contradictorios | tests/luna2923d.test.js «dos fechas sin explicación», «la corrección manda», «detecta quién lo dijo» | Tests  77 passed (77) |
| Despedida | tests/luna2924.test.js (supervisor y despedidas dominicanas) | vitest 2.9.2.4 25/25 |
| Fuera de horario | adaptador horario (domingo 14:30, lunes 21:30) + tests/luna2924.test.js | 52 PASS / 0 FAIL |
| Fragmentado | crm-agente espera 20 s + adaptador «escribió otra vez a mitad del turno» | 52 PASS / 0 FAIL |
| Todo en una línea | probar-produccion-lectura (Loncin: 4 piezas en un mensaje) | 14 PASS / 0 FAIL |
| Foto | adaptador «foto pública: analizada con GPT-6 Luna», «la misma foto no se vuelve a pagar» | 52 PASS / 0 FAIL |
| Foto no descargada | adaptador «foto de Zernio que no se pudo bajar: no_descargada» | 52 PASS / 0 FAIL |
| Intervención humana | adaptador «pedir una persona deriva con aviso», frenos crm_agente_puede | 52 PASS / 0 FAIL |
| Duplicados | adaptador «mismo mensaje dos veces» + banco de la migración | 52 PASS / 0 FAIL; 133 PASS / 0 FAIL |
| Reinicio / reproceso | tests/luna2923d.test.js «sobrevive a un reinicio» + memoria pendiente del adaptador | Tests  77 passed (77) |
| Costo | adaptador «costo con la tarifa» + luna_prod.consumo | 52 PASS / 0 FAIL; producción US$0.0180 |
| Reversión | prueba en producción + adaptador «3 errores → regresa solo» | 2 prueba(s) en producción |
| Separación de empresas | adaptador «otra empresa: el inventario no responde» + tests de tenant B | 52 PASS / 0 FAIL |
| 100 + 20 | laboratorio luna-laboratorio (presupuesto US$2.00) | REAL / REAL |
