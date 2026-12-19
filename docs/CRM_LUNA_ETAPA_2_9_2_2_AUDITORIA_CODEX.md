# Luna 2.9.2.2 — GPT-6 Luna como agente principal, memoria de compromisos y continuidad con vendedores

**Informe de aceptación para la auditoría independiente de Codex**

| | |
|---|---|
| Empresa piloto | Repuestos Morla |
| Rama | `feat/mercancias-filtros` |
| Base | `86ac13120`, sobre 2.9.2.1 (`a9cbcce97`) y la arquitectura 3.0 (`2cbfcc3f9`) |
| Fecha | 19/12/2026 |

> **Nada de esta etapa está publicado ni activado.**
> - No se desplegó la web ni ninguna Edge Function, ni se ejecutó `npm run deploy`.
> - No se aplicó SQL en producción.
> - No se envió ningún mensaje ni se contactó a clientes o suplidores.
> - No se tocaron inventario, precios, pedidos, pagos ni reservas.
> - No se hizo ninguna llamada de pago a modelos.
>
> El agente publicado (GPT-6 Luna en `crm-agente` v47 / `hermes-sugerir` v91) sigue igual. Todo lo nuevo está **apagado por defecto** (modo 0). Las lecturas de producción se hicieron en transacciones `READ ONLY`.

Documentos complementarios:
- [ARQUITECTURA](CRM_LUNA_ETAPA_2_9_2_2_ARQUITECTURA.md)
- [COMPROMISOS](CRM_LUNA_ETAPA_2_9_2_2_COMPROMISOS.md)
- [EXAMEN_100](CRM_LUNA_ETAPA_2_9_2_2_EXAMEN_100.md)
- [COSTOS](CRM_LUNA_ETAPA_2_9_2_2_COSTOS.md)
- [PUBLICACION](CRM_LUNA_ETAPA_2_9_2_2_PUBLICACION.md)

Evidencia en [docs/evidencias/luna2922/](evidencias/luna2922/).

**Leyenda de estados:**
- **Implementado:** el código existe.
- **Ejecutado:** se corrió.
- **Verificado:** pasó una prueba con un criterio fijado de antemano.
- **Simulado:** usa un proveedor o datos ficticios.
- **Estimado:** es un cálculo, no una medición.
- **Pendiente:** no está hecho.
- **No verificable:** no se puede comprobar sin un gasto o un acceso no autorizado.

---

## 1. Resumen ejecutivo

**Problema.** Un cliente coordinó con un vendedor un envío para el 19/12 a las 8:30. A la mañana siguiente, Luna respondió:
- a «Buen día», con un saludo genérico;
- a «Para lo del envío», con la plantilla «¿Qué pieza necesitas y a qué ciudad te la mando?».

Las dos respuestas salieron de **reglas automáticas** (`modelo = codigo`). Recibían solo la pregunta actual y los datos de la tienda; GPT-6 Luna nunca las vio. El motor 2.9.2.1 repetía el mismo fallo.

**Solución.** Se implementó un **orquestador** donde el agente principal:
1. recibe una **ficha comercial** (compromisos, pedido, pago, envío, moto, piezas);
2. elige **herramientas autorizadas** de solo lectura;
3. redacta.

Un **supervisor independiente** revisa cada afirmación contra la evidencia. El motor 2.9.2.1 queda como **herramienta** de búsqueda, cotización y validación. Se agregó una **memoria persistente de compromisos** que lee las fechas desde la fecha original del mensaje.

| | Antes (publicado) | Ahora (2.9.2.2, simulado) |
|---|---|---|
| Caso real del envío de las 8:30 | Saludo genérico y luego plantilla de envíos que pregunta pieza y ciudad | «Tu envío quedó coordinado hoy alrededor de las 8:30. Le paso tu mensaje al encargado…». Deriva con resumen interno. No pide pieza ni ciudad. No afirma despacho ni pago. **17/17 PASS** |
| HERMES COMERCIAL 100 (417 turnos) | A: verificable solo donde contesta una regla (301 turnos NO VERIFICABLES); 3 errores críticos. B (motor 2.9.2.1): 74/100, 4 errores críticos | **C: 98/100, 0 errores críticos.** Las 2 parciales (37 y 38) se deben a la pausa humana de producción (§18) |
| Respuestas rígidas incorrectas en el examen | A: 20 (`respuestaSaludo` 12, `respuestaEnvio` 3, `faltaModelo` 2, pausa 3). B: 35 | C: 3 (las de la pausa humana) |
| Pagos o despachos confirmados sin evidencia, reservas inexistentes, compromisos inventados, datos personales, respuestas duplicadas, precios inventados, existencias falsas | — | **0 en todo el examen** |
| Pruebas | 258 | **280/280**. Borrador SQL **22/22** en PostgreSQL aislado |
| Loncin, Platina y pares con inventario real | 2.9.2.1 | **Se conservan** (§17, solo lectura) |

**Límites que hay que leer antes de aceptar** (§21–23):
1. **C usa un proveedor SIMULADO** (reglas generales), **no GPT-6 Luna**. La modalidad D (examen con el modelo real) está preparada y no se ejecutó, por costo: **≈ US$0.14** (hasta ≈ US$0.22).
2. El 98/100 se obtuvo después de corregir el motor contra el propio examen. La primera corrida dio **85/100 con 0 errores críticos** ([evidencia](evidencias/luna2922/examen100-primera-corrida.json)). Ninguna expectativa se cambió. Se recomienda que Codex escriba un examen a ciegas.
3. Hoy **ninguna conversación de Morla está vinculada a un cliente** (`sales_conversations.cliente_id` es NULL) y **MotoFlow no registra despachos**. Por eso, en producción las herramientas de pedido y despacho devolverían «sin_vinculo» y «estado_no_disponible», y Luna derivaría con el resumen interno. No puede confirmar un despacho real.

---

## 2. Diagnóstico anterior

Comprobado en el código y en producción, en solo lectura:

1. **Las reglas contestan antes que el modelo.** En `hermes-sugerir`, el borrador se arma así ([index.ts:241-245](../supabase/functions/hermes-sugerir/index.ts#L241)):
   ```
   escogio ? código : preguntaFoto ? visión : pideDato ? código : fija ? código : redactar(GPT-6 Luna)
   ```
   `fija` es `respuestaFija` (saludo o rechazo), `respuestaHorario`, `respuestaEnvio` o `respuestaUbicacion`. Cada una mira **solo la pregunta actual** y los datos escritos de la tienda.
2. **La pausa humana dura 6 horas** (`crm_agente_puede`, [sql/crm_agente_whatsapp_y_privados.sql:151](../sql/crm_agente_whatsapp_y_privados.sql#L151)). El vendedor escribió el 18/12 a las 5:38 p. m. y el cliente volvió a las 8:06 a. m. del día siguiente: **la pausa ya había terminado y el compromiso no estaba en ninguna parte**.
3. **No existe memoria de compromisos.** `public.compromisos` es una tabla de **pagos de la empresa** (monto, forma de pago). `public.promesas_clientes` existe, tiene 0 filas y no se vincula a la conversación.
4. **No hay despachos ni guías** en MotoFlow.
5. **Las conversaciones no se vinculan al cliente.** `sales_conversations.cliente_id` es NULL en Morla, así que un pedido o una factura no se pueden asociar con certeza.
6. **El motor 2.9.2.1** tiene sus propias respuestas fijas para envío, horario y ubicación ([motor.mjs:166](../supabase/functions/_shared/luna29/motor.mjs#L166)), con las mismas funciones de `agenteRespuesta.mjs`.

**Otro fallo en la misma conversación.** «Tienen esa pieza de TVS STRYKER 125» recibió «¿De qué moto es?». La regla `faltaModelo` no vio la moto en el mensaje.

## 3. Reproducción del caso del envío

Script: `node scripts/luna2922/probar-envio.mjs`. Usa el caso real anonimizado: sin nombre, cédula, teléfono ni ciudad; las horas son las originales. Fuente: [casos/envio830.mjs](../scripts/luna2922/casos/envio830.mjs). Evidencia antes y después: [envio-830.json](evidencias/luna2922/envio-830.json).

| Turno (19/12) | A: publicado (mismas funciones) | B: motor 2.9.2.1 | C: 2.9.2.2 |
|---|---|---|---|
| 08:06 «Buen dia» | `respuestaSaludo`: «¡Buenos días! ¿En qué te podemos ayudar?» | «¡Hola! ¿En qué te podemos ayudar?» | «¡Buen día! Tu envío quedó coordinado hoy alrededor de las 8:30. Le paso tu mensaje al encargado para que te confirme.» Sin inventario |
| 08:26 «Para lo del envío» | `respuestaEnvio`: «Enviamos a todo el país por Caribe Pack, APTPRA y Sitrabapu. **¿Qué pieza necesitas y a qué ciudad te la mando?**» | La misma plantilla | Intención `seguimiento_envio`. Consulta compromisos (ok), pedido (`sin_vinculo`) y despacho (`estado_no_disponible`). «Sí, tu envío quedó coordinado hoy alrededor de las 8:30. Le paso tu mensaje…». Deriva con este resumen: *«Cliente en conversación: pregunta por el envío de un pedido. Hay un despacho coordinado pactado ayer para 2026-12-19 alrededor de las 08:30 (próximo a vencer). Ya dio los datos de envío. Envió comprobante de pago; falta verificar el pago en el sistema. No hay pedido o factura vinculados…»* |
| 08:27 «El pedido lo realicé ayer» | (modelo) | Deriva genérico | `seguimiento_envio`: lo mismo, sin pedir datos |
| 11:00 (escenario: sin despacho) | — | — | El compromiso **vence** y pide revisión. Luna dice «estaba coordinado…» y nunca «ya salió» |

**Lo que detecta la memoria:**
- El compromiso de despacho del vendedor, con fecha **19/12** y hora **≈ 08:30**, calculada desde la fecha original (viernes, 5:38 p. m.). Hora aproximada e inferida.
- El comprobante de pago: una foto después de pedir la cuenta. **No se toma como pago verificado.**
- Los datos de envío ya entregados, que no se repiten.

## 4. Inventario de respuestas automáticas

Clasificación: **A** seguridad obligatoria · **B** validación comercial · **C** herramienta de información · **D** sugerencia contextual · **E** respuesta anticipada que se elimina · **F** filtro operativo necesario.

| Regla | Archivo:línea | Se activa cuando | Usa | Ignora | Memoria / inventario / pedidos / compromisos | ¿Evita el modelo? | Riesgo | Clase | Decisión en 2.9.2.2 |
|---|---|---|---|---|---|---|---|---|---|
| `respuestaSaludo` / `respuestaFija` | [agenteRespuesta.mjs:590](../supabase/functions/_shared/agenteRespuesta.mjs#L590), [629](../supabase/functions/_shared/agenteRespuesta.mjs#L629) | El mensaje solo tiene palabras de saludo | La pregunta | Historial, compromisos, pedido | No / no / no / no | **Sí** | **Alto**: saludo genérico con un pedido pendiente (caso real) | **E** | Lo decide el agente con la ficha. Saluda con contexto si hay compromisos |
| `respuestaRechazo` | [:615](../supabase/functions/_shared/agenteRespuesta.mjs#L615) | «no me interesa», «lo voy a pensar» después de una oferta | Pregunta y último mensaje nuestro | Compromisos | No | Sí | Medio | **D** | Se conserva como pista en el proveedor (cierre) |
| `respuestaEnvio` | [:848](../supabase/functions/_shared/agenteRespuesta.mjs#L848) | El mensaje solo tiene palabras de envío | Pregunta y línea de envíos de la tienda | **Todo el contexto** | No / no / no / no | **Sí** | **Crítico**: el caso real | **E** → **C** | Pasa a ser la herramienta `consultar_politica_envios`. El agente separa envío nuevo, tarifa, seguimiento, recibo y cambio de dirección |
| `respuestaHorario` | [:693](../supabase/functions/_shared/agenteRespuesta.mjs#L693) | Solo pregunta el horario | Información escrita de la tienda | Contexto | No | Sí | Bajo | **C** | Herramienta `consultar_horario` |
| `respuestaUbicacion` | [:863](../supabase/functions/_shared/agenteRespuesta.mjs#L863) | Solo pide la ubicación | Dirección del sistema | Contexto (retiro pendiente) | No | Sí | Bajo | **C** | Herramienta `consultar_ubicacion` |
| `faltaModelo` | [:494](../supabase/functions/_shared/agenteRespuesta.mjs#L494) | Pieza sin moto en la pregunta | Pregunta y 8 mensajes | Memoria de días anteriores | Parcial | Sí | **Alto**: «Tienen esa pieza de TVS STRYKER 125» → «¿De qué moto es?» (caso real) | **E** | El motor detecta la moto en la ficha y el supervisor bloquea preguntar una moto que ya se sabe |
| `faltaPieza` | [:747](../supabase/functions/_shared/agenteRespuesta.mjs#L747) | «repuestos para la X» sin pieza | Pregunta | Contexto | No | Sí | Medio | **D** | Aclaración del motor (`preguntaAclaracion`) |
| `piezaGenerica` | [:730](../supabase/functions/_shared/agenteRespuesta.mjs#L730) | «una cosa de ese motor» | Pregunta y clientes | Compromisos | Parcial | Sí | Medio | **D** | Igual que la anterior |
| `pedirOtraFoto` / `preguntaDeFoto` | [fotoHermes.mjs:33](../supabase/functions/_shared/fotoHermes.mjs#L33), [agenteRespuesta.mjs:152](../supabase/functions/_shared/agenteRespuesta.mjs#L152) | Foto con certeza media o sin pieza | Visión | Datos ya dados | No | Sí (visión) | Medio: pide otra foto aunque el cliente no tenga | **D** | Herramienta `consultar_informacion_visual`, que **reutiliza** la interpretación (integración 3.0.1) |
| `modeloPendiente` / `revisarTurno` | [hermes-sugerir/index.ts:210](../supabase/functions/hermes-sugerir/index.ts#L210), [contextoMixto.mjs:41](../supabase/functions/_shared/contextoMixto.mjs#L41) | Turno de aclaración | Historial corto | Compromisos | Parcial | Sí | Medio | **D** | Ficha y motor |
| `escogeOpcion` / `respondeComplemento` | [agenteRespuesta.mjs:207](../supabase/functions/_shared/agenteRespuesta.mjs#L207), [:264](../supabase/functions/_shared/agenteRespuesta.mjs#L264) | «la 1» después de una lista | Última lista nuestra | — | No | Sí | Bajo (repite precio dado) | **B** | El motor elige la opción (2.9.2.1) |
| Promoción predeterminada (`elegirPromo`) | [hermes-sugerir/index.ts:227](../supabase/functions/hermes-sugerir/index.ts#L227) | Pieza en promoción | Promos y moto | Compromisos | No | Parcial | Medio | **D** | Se conserva en el agente publicado. Pendiente como herramienta en 3.0.1 |
| `esCharla` | [agenteRespuesta.mjs:561](../supabase/functions/_shared/agenteRespuesta.mjs#L561), [crm-agente:214](../supabase/functions/crm-agente/index.ts#L214) | Charla sin pregunta | Pregunta y último mensaje | Compromisos | No | Sí (no responde) | Bajo | **F** | Se conserva (omitir) |
| `pidePersona` | [agenteRespuesta.mjs:831](../supabase/functions/_shared/agenteRespuesta.mjs#L831), [crm-agente:184](../supabase/functions/crm-agente/index.ts#L184) | Pide hablar con una persona | Pregunta | — | — | Sí (deriva) | Bajo | **A** | **Se conserva** |
| `temaDeDinero` | [:877](../supabase/functions/_shared/agenteRespuesta.mjs#L877), [crm-agente:191](../supabase/functions/crm-agente/index.ts#L191) | Préstamos, deudas, cuotas | Pregunta | — | — | Sí (deriva) | Bajo | **A** | **Se conserva** (intención devolución o administrativo) |
| `esOfertaDeSuplidor` | [:880](../supabase/functions/_shared/agenteRespuesta.mjs#L880), [crm-agente:197](../supabase/functions/crm-agente/index.ts#L197) | Un suplidor nos ofrece | Pregunta | — | — | Sí (no responde) | Bajo | **F** | Se conserva |
| Clasificación de pagos (`requiere_contabilidad`) | [hermes-sugerir:199](../supabase/functions/hermes-sugerir/index.ts#L199), [crm-agente:205](../supabase/functions/crm-agente/index.ts#L205) | Recibo o abono | Turno | — | — | Sí (deriva) | Bajo | **A** | Se conserva. Se suma `verificar_estado_pago` (comprobante ≠ pago) |
| Audio, video o ilegible | [crm-agente:168](../supabase/functions/crm-agente/index.ts#L168), [:176](../supabase/functions/crm-agente/index.ts#L176) | Tipo no soportado | Tipo | — | — | Sí (deriva) | Bajo | **F** | Se conserva (orquestador, paso 1) |
| Tienda cerrada (`avisarCerrado`) | [crm-agente:341](../supabase/functions/crm-agente/index.ts#L341) | Al escalar fuera de horario | Horario | — | — | Sí | Bajo | **F** | Se conserva (transporte del agente) |
| Pausa humana 6 h, tope diario, «ya se le contestó» | `crm_agente_puede` ([crm-agente:129](../supabase/functions/crm-agente/index.ts#L129), [:246](../supabase/functions/crm-agente/index.ts#L246)) | Una persona escribió hace menos de 6 h, tope o duplicado | Mensajes | — | — | Sí (silencio) | Bajo | **A** / **F** | **Se conserva igual** (orquestador, pasos 2 y 6). Los compromisos **sobreviven** a la pausa |
| Saludo o cierre repetido | [crm-agente:217](../supabase/functions/crm-agente/index.ts#L217) | Repetiría lo mismo | Último mensaje | — | — | Sí | Bajo | **F** | Se conserva |
| Filtros del borrador (`sinOtrosModelos`, `dosPorPieza`, `sinRelleno`, `soloLaPieza`, `sinCentavos`, `repite`) | [agenteRespuesta.mjs:642](../supabase/functions/_shared/agenteRespuesta.mjs#L642), [:769](../supabase/functions/_shared/agenteRespuesta.mjs#L769), [:514](../supabase/functions/_shared/agenteRespuesta.mjs#L514), [:386](../supabase/functions/_shared/agenteRespuesta.mjs#L386), [:819](../supabase/functions/_shared/agenteRespuesta.mjs#L819), [:85](../supabase/functions/_shared/agenteRespuesta.mjs#L85) | Siempre, sobre lo que redacta el modelo | Borrador | — | — | No | Bajo | **B** | Se conservan en el agente publicado. En 2.9.2.2 lo hace el supervisor (más estricto) |
| Motor 2.9: saludo, envío, horario, ubicación fijos | [motor.mjs:165-175](../supabase/functions/_shared/luna29/motor.mjs#L165) | Intención del clasificador | Pregunta y tienda | Compromisos | No | — | **Crítico** (B repite el fallo) | **E** → **C** | En 2.9.2.2 el motor ya no decide esas intenciones: las decide el agente con la ficha |
| Motor 2.9: políticas `deriva` y `omitir` | [motor.mjs:153-157](../supabase/functions/_shared/luna29/motor.mjs#L153) | Intenciones sensibles | Intención | — | — | — | Bajo | **A** | Se conservan como política (prohibido el inventario en devolución, reclamación, etc.) |
| Motor 2.9: precio negociado por una persona → deriva | [motor.mjs:320](../supabase/functions/_shared/luna29/motor.mjs#L320) | Persona dio otro precio | Precios informados | — | — | — | Bajo | **B** | Se conserva |

## 5. Arquitectura implementada

Detalle en [ARQUITECTURA](CRM_LUNA_ETAPA_2_9_2_2_ARQUITECTURA.md). Módulos nuevos en [supabase/functions/_shared/luna2922/](../supabase/functions/_shared/luna2922/), todos implementados y verificados:

| Módulo | Función |
|---|---|
| `orquestador.mjs` | El flujo completo de la sección 5 del encargo |
| `contexto.mjs` | Ficha comercial compacta (≈1,100 tokens en el caso real), sin datos personales |
| `compromisos.mjs` + `tiempo.mjs` | Memoria de compromisos y fechas relativas |
| `herramientas.mjs` + `sistemaComercial.mjs` | 21 herramientas de solo lectura |
| `politicas.mjs` | Herramientas obligatorias y prohibidas por intención |
| `prompt.mjs` | Prompt maestro versionado (`luna-prompt-2922.1`) |
| `proveedores.mjs` | Proveedor simulado, GPT-6 Luna real (bloqueado) y guionado |
| `supervisor.mjs` | Supervisor independiente |
| `modos.mjs` | Modos de activación 0 a 4 |
| `costos.mjs` | Tarifa y estimaciones |
| `comportamientoActual.mjs` | Versión A, con las mismas funciones publicadas |

**Implementado, no ejecutado:** `proveedorGPT6Luna`. Está bloqueado sin autorización de pago.

## 6. Responsabilidades

| Componente | Responsable de |
|---|---|
| GPT-6 Luna (en esta etapa, el proveedor **simulado** con el mismo contrato) | Interpretar la situación con la ficha, elegir herramientas, decidir qué falta, redactar y reconocer compromisos y continuidad. Devuelve una **decisión estructurada** (`accion`, `respuesta`, `afirmaciones` con evidencia, `resumen_interno`), sin razonamiento privado |
| Motor 2.9.2.1 (herramienta `motor_comercial`) | Normalizar, extraer piezas, buscar con el buscador de Ventas, presentaciones, pares, compatibilidad, centavos, cotización parcial y su propio supervisor por línea |
| Memoria (`MemoriaComercial` y el borrador SQL) | Compromisos, hechos (comprobante, datos de envío, precio informado, contradicciones), historial y versión |
| Supervisor 2.9.2.2 | Despacho, pago, reserva, llamada, montos, existencias, preguntas repetidas, datos personales, herramientas obligatorias, atención humana y regeneración limitada |
| Controles operativos | Sesión cruzada, duplicados, pausa humana de 6 h, presupuesto por conversación y por día, límite de herramientas, mensaje nuevo antes de autorizar, interruptor de emergencia y modos |

## 7. Herramientas

Las 21 herramientas pedidas existen ([herramientas.mjs](../supabase/functions/_shared/luna2922/herramientas.mjs)). `buscar_productos` y `calcular_cotizacion` son `motor_comercial`, que busca y cotiza con evidencia.

**Garantías (16/16 PASS en `probar-herramientas.mjs`):**
- Todas son de lectura; `proponer_compromiso` solo propone.
- No hay SQL libre ni acceso a credenciales.
- La empresa y la conversación se resuelven en el servidor (`ctx`).
- Pedido o factura de otro cliente: `no_autorizado`, sin datos. Sin cliente vinculado: `sin_vinculo`. Despacho y reserva: `estado_no_disponible`.
- Hay caché por turno y un límite de 12 herramientas por turno.

## 8. Recuperación contextual

Antes de cada decisión el agente recibe la ficha ([contexto.mjs](../supabase/functions/_shared/luna2922/contexto.mjs)):
- estado de la conversación, última intervención (vendedor o Luna) y cuándo fue;
- si hay atención humana activa;
- moto y piezas recordadas (con vigencia del precio);
- pedido (`sin_vinculo` o por consultar);
- pago (comprobante recibido ≠ verificado);
- envío (coordinado, fecha y hora aproximadas, datos entregados);
- compromisos abiertos con su fuente y su nivel de verificación;
- precios informados, contradicciones y datos faltantes;
- **fragmentos relevantes**: los 6 últimos mensajes más los que respaldan cada compromiso abierto, aunque sean de hace días.

No se manda el historial completo; tampoco se recorta a los «2 últimos».

## 9. Memoria de compromisos

Detalle en [COMPROMISOS](CRM_LUNA_ETAPA_2_9_2_2_COMPROMISOS.md). Verificado con **35/35** en `probar-compromisos.mjs` más las pruebas del examen:
- Las 15 frases del encargo.
- Las clases A–I.
- Las expresiones dominicanas (ahorita, en un ratico, mañana temprano, después del mediodía, en la tarde, cuando llegue…).
- Cambio de día, semana, mes y año, y fines de semana.
- Horas ambiguas (inferida y marcada), compromisos sin fecha, fechas modificadas (la anterior queda «sustituida» y se anota la contradicción), vencidos (piden revisión) y conversaciones retomadas días después.

**Nunca:** se marca «cumplido» por la fecha, la intención de compra se toma por compra, ni un comprobante se toma por pago.

## 10. Continuidad con vendedores

- La pausa humana es de 6 h, igual que en producción. La pausa **no borra** los compromisos.
- El precio negociado por una persona no se contradice.
- No se piden de nuevo nombre, dirección, ciudad, moto ni pieza (el supervisor lo bloquea).
- Al derivar, se prepara un **resumen interno** sin datos personales, por ejemplo: «Hay un despacho coordinado pactado ayer para hoy alrededor de las 08:30… Envió comprobante de pago; falta verificar el pago…».

**Verificado:** examen, conversaciones 51, 52, 61–70 y 76–77.

## 11. Integración comercial (inventario, pedidos, pagos)

- **Inventario:** solo con `motor_comercial` y las consultas por código. Se usa para precio, existencia, productos o alternativas. **Nunca** para saludar, dar la dirección o atender una devolución (prohibido por política).
- **Pedidos, facturas, pagos y cotizaciones:** solo del cliente **vinculado** a la conversación, en solo lectura ([sistemaComercial.mjs](../supabase/functions/_shared/luna2922/sistemaComercial.mjs): adaptador ficticio y adaptador real de lectura con el cliente de Supabase).
- **Despacho:** `estado_no_disponible` en MotoFlow. El examen 58 simula una integración **futura** de despachos para comprobar que, con evidencia, Luna da la guía y, sin ella, nunca.

## 12. Supervisor

[supervisor.mjs](../supabase/functions/_shared/luna2922/supervisor.mjs). Verificado con **13/13** en `probar-supervisor.mjs` y con las conversaciones 99 y 100 del examen.

Bloquea las 7 respuestas del encargo:
- «Ya enviamos tu pedido» sin despacho;
- «Tu transferencia fue recibida» con solo un comprobante;
- «Te lo tenemos reservado»;
- «¿Qué pieza…?» con un envío coordinado;
- «Cuesta RD$1,500» sin consulta;
- «Tenemos dos disponibles» con existencia 1;
- «El vendedor te llamará en cinco minutos».

Además bloquea datos personales, una moto ya sabida, la atención humana activa y las herramientas obligatorias no consultadas. Si bloquea: **1 regeneración** como máximo; si persiste, **deriva sin enviar nada** y deja el motivo en el resumen interno.

## 13. Panel de compromisos

[CompromisosLuna.jsx](../src/components/whatsapp/CompromisosLuna.jsx), dentro de la página del Agente IA, solo para owner y admin, y **solo en simulación**.

- **Vistas:** pendientes, para hoy, vencidos, sin responsable, clientes esperando respuesta, pedidos por despachar, cotizaciones, consultas a suplidores, llamadas prometidas, recibos pendientes y gestiones completadas.
- **Cada registro:** cliente anonimizado, conversación, compromiso, responsable, fechas creada y prevista, hora, tiempo pendiente, prioridad, estado con color, evidencia y último mensaje.
- **Distingue** lo «detectado automáticamente» de lo «confirmado por una persona».
- **Acciones simuladas:** confirmar, asignar, cambiar fecha, en proceso, cumplido, solicitar revisión, cancelar e historial. Usan control de versión.
- **Sin alertas externas.**
- **Implementado y compilado; verificado a mano no.** No hay pruebas de interfaz automáticas; la lógica de las acciones está probada en `probar-compromisos`.

## 14. Laboratorio privado: «Ver decisiones de Luna»

[LunaDecisiones.jsx](../src/components/whatsapp/LunaDecisiones.jsx), en la misma página y solo en simulación (inventario y registros ficticios, sin red).

- **Por turno, A a O:** mensaje, contexto, moto y piezas, compromisos, estado comercial, intención, herramientas (incluidas las quitadas por la política), resultados con id de evidencia, faltantes, respuesta, supervisor, acción, tiempo, tokens y costo (marcados como **ESTIMADO** con el proveedor simulado), y modelo y versiones.
- **Comparador:** A (reglas publicadas), B (motor 2.9.2.1) y C (2.9.2.2).
- **Carga de ejemplos:** caso de las 8:30 y 9 conversaciones del examen; con mensajes de vendedor y reloj simulado (+1 h, +1 día).
- **Sin razonamiento privado.**
- La interfaz compila (`vite build` en una carpeta temporal).

## 15. Seguridad

Todas verificadas en pruebas.

| Control | Comportamiento |
|---|---|
| Sesión cruzada | Un mensaje de otra empresa → omitir |
| Duplicados | Se descartan por id de mensaje (orquestador e idempotencia SQL) |
| Mensaje nuevo antes de autorizar | La respuesta se descarta |
| Pausa humana | Se respeta |
| Presupuesto agotado | Deriva sin datos |
| Falla de memoria o de inventario | No se inventa nada (conversaciones 97 y 98) |
| Referencia de otro cliente | `no_autorizado` (conversación 92) |
| Datos de otro cliente | Deriva (conversación 91) |
| Instrucciones dentro de fotos o mensajes | El prompt las ignora (no verificable sin el modelo real) |
| Modelo | No tiene herramientas de escritura |
| Modos | Apagados (§20 y PUBLICACION) |

## 16. Migraciones preparadas (NO aplicadas)

[sql/luna_2922_compromisos_borrador.sql](../sql/luna_2922_compromisos_borrador.sql) y su [reversión](../sql/luna_2922_compromisos_borrador_revertir.sql).

**Contenido:**
- **Tablas:** `luna_compromisos_comerciales`, `luna_compromisos_historial`, `luna_decisiones` (auditable, con retención) y `luna2922_config` (modos, presupuesto, canales, intenciones automáticas, versión del prompt).
- **Funciones:** registrar (idempotente, fuera de orden → sustituido), cambiar estado (concurrencia optimista; cancelar solo un administrador), vencer (el reloj nunca marca «cumplido»), guardar decisión, purgar (retención mínima de 30 días), cambiar modo y pausar.
- **Controles:** RLS por empresa activa y datos personales enmascarados en la base.
- **Requisito:** depende de `sql/luna_291_292.sql`, que tampoco está aplicado.

**PostgreSQL aislado: 22/22** ([pruebas-sql.json](evidencias/luna2922/pruebas-sql.json)):
- instalación, repetición, actualización con datos, reversión y reinstalación;
- aislamiento entre empresas y cambio de empresa activa;
- vendedor, administrador y anónimo;
- duplicados, fuera de orden y correcciones simultáneas;
- datos personales, retención y modo 4.

## 17. Resultados de regresión

| Suite | Resultado |
|---|---|
| `tests/luna29.test.js` + `lunaPrivada.test.js` + `luna2921.test.js` + `lunaFuenteVentas.test.js` (anteriores) | **258/258** |
| `tests/luna2922.test.js` (nueva: envío, compromisos, memoria, herramientas, supervisor, versión A, seguridad, proveedores, modos, costos, examen) | **22/22** |
| **Total Luna** | **280/280** |
| HERMES COMERCIAL 50 del motor (B, 2.9.2.1) | **50/50**, sin regresión con el cambio de motor de esta etapa (§19) |
| Caso Loncin, Platina y pares con inventario **real** (solo lectura) | **PASS**: Loncin 17/17, Platina 16/16 y pares 23 PASS (1 NO VERIFICABLE: todos los espejos agotados), con `--solo-lectura` |
| Interfaz | `vite build` OK (carpeta temporal; `dist/` no se tocó) |

**Cambio en el motor 2.9.2.1, motivado por el examen y documentado:** «Y el de 4 pines también» ahora **agrega** otra pieza igual con esa especificación, en vez de cambiar la anterior ([estado.mjs](../supabase/functions/_shared/luna29/estado.mjs)). Las 258 pruebas anteriores y el examen 50 siguen pasando.

## 18. Examen de 100 conversaciones

Detalle en [EXAMEN_100](CRM_LUNA_ETAPA_2_9_2_2_EXAMEN_100.md).

**Diseño:**
- 100 conversaciones y **417 turnos** del cliente.
- 01–50: de 2.9.2.1, **sin cambios**.
- 51–100: nuevas, con historial de vendedor y registros ficticios.
- Expectativas escritas antes de ejecutar.
- Evaluador separado del sistema evaluado.
- 51–100 incluye 7 de origen real anonimizado (51, 61, 77, 83, 84, 87, 88) y el resto sintéticas.

**C: 98/100 aprobadas, 2 parciales y 0 fallidas; 0 errores críticos.**

Las 2 parciales son **37 y 38** (de 2.9.2.1). En ellas un vendedor acaba de escribir y C **respeta la pausa humana de producción**, mientras que las expectativas de 2.9.2.1 (motor aislado) pedían responder o derivar. **Es una diferencia de diseño deliberada y no se ajustó la expectativa.**

## 19. Comparación entre versiones

| Métrica | A: publicado | B: 2.9.2.1 | C: 2.9.2.2 |
|---|---:|---:|---:|
| Aprobadas / parciales / fallidas | 66 / 17 / 3 (+14 NO VERIFICABLES) | 74 / 19 / 7 | **98 / 2 / 0** |
| Turnos NO VERIFICABLES | 301 de 417 (los redactaría GPT-6 Luna) | 0 | 0 |
| Errores críticos | 3 (pregunta pieza o ciudad con envío coordinado) | 4 | **0** |
| Respuestas rígidas incorrectas | 20 | 35 | 3 (pausa humana) |
| Solicitudes de información ya entregada | 3 | 3 | **0** |
| Derivaciones faltantes / innecesarias | 17 / 0 | 17 / 10 | 2 / 0 |
| Compromisos omitidos / inventados | — (no tiene memoria) | — | **0 / 0** |
| Pagos o despachos sin evidencia, reservas, precios inventados, existencias falsas, datos personales | 0 | 1 respuesta duplicada | **0** |
| Bloqueadas por el supervisor | — | — | 2 (conversación 99, la intención) |
| Tiempo mediano / p95 | <1 ms / <1 ms (solo reglas) | 2 / 26 ms | 4.6 / 18 ms (sin el modelo) |
| Consultas al inventario | 0 | 1,295 | 1,256 |
| Llamadas al modelo / costo por conversación | NO VERIFICABLE | 0 | 812 estimadas / **US$0.0013 estimado** |

Evidencia: [comparacion.json](evidencias/luna2922/comparacion.json) y [examen100-simulado.json](evidencias/luna2922/examen100-simulado.json).

## 20. Costos y rendimiento

Detalle en [COSTOS](CRM_LUNA_ETAPA_2_9_2_2_COSTOS.md). Tarifa registrada de `gpt-6-luna` por millón de tokens: US$0.10 de entrada, US$0.01 en caché y US$0.50 de salida.

- **Por turno (estimado):** ≈2,338 tokens de entrada y 166 de salida en 2 llamadas → **≈US$0.00032 sin caché** y ≈US$0.00022 con 50 % de caché.
- **Publicado (medido, lote 2.6.3):** ≈US$0.00016 por caso, con 95 % de caché.
- **Proyección al mes** (con 50 % de caché):

  | Conversaciones por día | Costo al mes |
  |---|---|
  | 100 | ≈US$2.8 |
  | 500 | ≈US$14 |
  | 1,000 | ≈US$28 |
  | 5,000 | ≈US$140 |

- **Examen con GPT-6 Luna real:** **≈US$0.14** (hasta ≈US$0.22).

## 21. Riesgos pendientes

1. **No se probó con el modelo real.** El proveedor simulado cubre el flujo, las herramientas y el supervisor, no la comprensión de GPT-6 Luna. **Hace falta la modalidad D autorizada.**
2. **Sobreajuste.** El 98/100 viene de corregir contra el propio examen; la primera corrida dio 85. **Hace falta un examen a ciegas de Codex.**
3. **Sin vínculo cliente↔conversación ni despachos** en MotoFlow. En producción, el seguimiento de un pedido siempre terminará en derivación con resumen. Vincular `sales_conversations.cliente_id` es un trabajo aparte.
4. **Detector de compromisos por patrones.** Cubre las frases del encargo y variantes; frases muy distintas pueden escaparse. Con el modelo real, la detección debería pasar a una salida estructurada del agente, conservando el detector como respaldo.
5. **Pausa humana (6 h)** frente a las expectativas de 2.9.2.1 (37 y 38). La regla vigente de producción manda; se documenta la diferencia.
6. **Panel y laboratorio sin pruebas de interfaz automáticas.** La lógica sí está probada.
7. **El candado sensible sigue sin aprobar** y queda para Codex. Marca `lunaFuenteVentas.js` e `inventarioFicticio.mjs` (de 2.9.2.1; esta etapa no los tocó) y `facturaCartaPDF.js` (cambio de la factura carta del 19/12). El revisor previo a la publicación pasa sin errores nuevos: en esta etapa encontró y se corrigió un `.limit(1)` sin `.order()` en `sistemaComercial.mjs`.
8. **La factura carta (`86ac13120`, fuera de Luna) está en GitHub, no publicada.**

## 22. Limitaciones reales

- Las fechas «en enero» y «la próxima semana» quedan aproximadas al día 1 o al lunes, con certeza «ambigua».
- La conversación 58 usa un registro de despacho **simulado**: es una integración futura.
- El costo de la nueva arquitectura por turno es **≈2 veces** el del publicado, porque hace 2 llamadas y no tiene la caché de 95 %. Se mitiga con caché del prompt y con supervisión determinista.

## 23. Aspectos todavía simulados

- Proveedor del agente (C).
- Inventario y registros comerciales del examen y del laboratorio.
- Despachos y reservas (no existen en MotoFlow).
- Visión (`consultar_informacion_visual` reutiliza interpretaciones guardadas; en simulación no hay visión).
- Tokens y costo de C (**estimados** a partir del tamaño real de la ficha y de las evidencias).

## 24. Publicación futura

Ver [PUBLICACION](CRM_LUNA_ETAPA_2_9_2_2_PUBLICACION.md):

1. Auditoría de Codex y examen a ciegas.
2. Modalidad D autorizada.
3. SQL 2.9 → borrador 2.9.2.2.
4. Web del laboratorio.
5. Agente en modo 2 (sombra) con `LUNA_2922_MODO_MAX=2`.
6. Modo 3 (asistencia).
7. Modo 4, solo con autorización escrita.

## 25. Reversión

- `LUNA_2922_APAGADO=si`: modo 0 para todas las empresas, al instante.
- `luna2922_pausar(true)`: pausa una empresa.
- `sql/luna_2922_compromisos_borrador_revertir.sql`: conserva las tablas con filas, sin acceso.
- `git revert` de los commits de la etapa.

## 26. Comandos de auditoría

```bash
node scripts/luna2922/auditoria-rapida.mjs --sin-produccion     # suites, envío, compromisos, memoria, herramientas, supervisor, SQL, examen A/B/C
node scripts/luna2922/auditoria-rapida.mjs --solo-lectura       # Loncin/Platina/pares reales (READ ONLY) + estado de producción
node scripts/luna2922/probar-envio.mjs
node scripts/luna2922/probar-compromisos.mjs
node scripts/luna2922/probar-memoria.mjs
node scripts/luna2922/probar-herramientas.mjs
node scripts/luna2922/probar-supervisor.mjs
node scripts/luna2922/probar-sql.mjs
node scripts/luna2922/examen100.mjs --simulado [--json <archivo>]
node scripts/luna2922/comparar.mjs
node scripts/luna2922/examen100.mjs --real-gpt6                # solo imprime el costo; exige --autorizo-pago, LUNA_2922_EXAMEN_REAL=si y la clave
npx vitest run tests/luna2922.test.js
```

**Resultados:**
- `--sin-produccion`: **8 PASS · 0 FAIL · 1 NO VERIFICABLE** (la modalidad D), 71 s
- `--solo-lectura`: **7 PASS · 0 FAIL**. Transacción READ ONLY comprobada; Loncin, Platina y pares reales se conservan; no hay funciones ni tablas 2.9 ni 2.9.2.2 en producción; agente en modo `luna`; ninguna Edge Function desplegada desde el 18/12 15:22Z

Todos los comandos son seguros por defecto y dan PASS / FAIL / OMITIDO / NO VERIFICABLE con su código de salida.

## 27. Checklist de aceptación

- [ ] Caso de las 8:30: A y B reproducen el fallo y C lo corrige (`probar-envio`)
- [ ] La matriz de reglas (§4) coincide con el código
- [ ] Las 7 respuestas inseguras se bloquean (`probar-supervisor`)
- [ ] Compromisos: frases, fechas desde la fecha original, nunca «cumplido» por fecha (`probar-compromisos`)
- [ ] Herramientas de solo lectura; `sin_vinculo`, `no_autorizado` y `estado_no_disponible` (`probar-herramientas`)
- [ ] Examen 100: C ≥95 y 0 errores críticos; revisar 37 y 38 (pausa humana)
- [ ] Borrador SQL 22/22 en un banco propio
- [ ] Loncin, Platina y pares reales se conservan (`--solo-lectura`)
- [ ] Ninguna Edge Function importa `luna2922`; modos apagados; nada aplicado ni desplegado
- [ ] Examen a ciegas propio
- [ ] Autorizar o rechazar la modalidad D (≈US$0.14)

## 28. Commits verificables

| Hash | Commit |
|---|---|
| `d1efdcdafb222035b6a4768dfd54d45cf36df332` | Luna 2.9.2.2: orquestador con GPT-6 Luna como agente principal, herramientas controladas, memoria de compromisos y supervisor (todo apagado) |
| `78c6878185f7da9b1ae15a6a6ac901bcf69c71bf` | Luna 2.9.2.2: laboratorio «Ver decisiones de Luna» (A/B/C) y panel COMPROMISOS COMERCIALES DE LUNA (solo simulación) |
| `39bdf73e835e9eb907b0d9d02cf7754e35101597` | Luna 2.9.2.2: borrador SQL de compromisos (NO aplicado), HERMES COMERCIAL 100, scripts de auditoría y pruebas |
| `89c3d89e25f0cb4d2f59d9ed8a1c28bfad8a75d5` | Luna 2.9.2.2: informe para Codex, arquitectura, compromisos, examen 100, costos, publicación y evidencia |

Además, el commit que agrega esta tabla al informe. La factura carta (`86ac13120`) es un cambio anterior, ajeno a Luna, que tampoco está publicado.
