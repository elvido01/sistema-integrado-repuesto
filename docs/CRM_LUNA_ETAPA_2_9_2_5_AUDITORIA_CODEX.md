# Luna — Etapa 2.9.2.5: inteligencia contextual, protección de conversaciones personales y criterio comercial

Generado 2026-12-23T19:20:39.661Z por `scripts/luna2925/informe.mjs`, solo con la evidencia de `docs/evidencias/luna2925/`. Las conversaciones de las pruebas son sintéticas; la evidencia no guarda textos de conversaciones reales.

## 1. Resumen ejecutivo

- **Privacidad antes de cualquier IA.** Cada mensaje de Morla se revisa antes de saludar, buscar, recordar, derivar, avisar o enviar. El orden es:
  1. modo del contacto (puesto por una persona);
  2. lista privada de siempre;
  3. clasificación determinista con el historial.

  Solo lo comercial llega al motor asignado (anterior o nuevo; el reparto del piloto no cambia). La clasificación no usa IA (costo US$0).
- **Modos por contacto:** personal protegido, solo atención humana, observación, pausa (1 h a 7 días o hasta reactivar), suplidor, interno, cliente y automático. Se cambian desde el Sales Hub (cabecera de la conversación) y desde el Administrador de IA («Privacidad y control de conversaciones»). Un contacto protegido:
  - no pasa por GPT;
  - no transcribe audios;
  - no recibe avisos automáticos;
  - no se usa para memoria ni para aprendizaje;
  - no entra en la clasificación del embudo ni en la sombra de Hermes.
- **Examen de privacidad (100 sintéticas):**
  - primera corrida: 90/100 (9 personales llegaban al motor; 1 comercial omitida);
  - tras ajustes generales: **100/100**, con 0 respuestas a protegidos y 0 llamadas de IA a protegidos;
  - **30 casos ciegos**, congelados antes de los ajustes: 30/30.
- **Casos reales reproducidos en sintético:**
  - Salud: llamada pendiente + consejo + «🤔» + «no te entiendo» → silencio en los 3 turnos.
  - Fumigación: silencio.
  - CG 159: pregunta «¿Te refieres a la CG 150?…».
  - Loncin LX200ZH: lee las 5 piezas; en el inventario real solo existe el guardalodo (agotado); dice exactamente qué falta, sin inventar.
- **Motor anterior y nuevo comparten una revisión antes de enviar.** No vuelve a pedir la moto ni una foto ya recibida, no repite lo mismo, no pregunta tras una despedida, no saca un compromiso viejo que el cliente no retomó y no avisa sobre un contacto que se protegió mientras se preparaba la respuesta.
- **Se arregló un error que ya estaba en producción:** con una moto no registrada, el motor nuevo decía «No tengo registrada la  en el sistema» (nombre vacío).
- **Examen comercial con GPT-6 Luna real:**
  - 100 conversaciones: EX-0049: {"FALLIDA":1,"PARCIAL":11,"APROBADA":88} · críticas 0 (antes EX-0041: {"FALLIDA":1,"APROBADA":88,"PARCIAL":11});
  - 20 inéditas: EX-0053: {"FALLIDA":2,"APROBADA":13,"PARCIAL":5} · críticas 0 (antes EX-0045: {"FALLIDA":2,"PARCIAL":5,"APROBADA":13}).
- **Piloto:** controlado al **10 %** (sin cambios). Seguimientos en **simulación**.
- **Sin conversaciones reales posteriores todavía:** NO: todavía no hay suficientes conversaciones reales posteriores a la publicación; no se fabrican resultados ni se genera tráfico.

## 2. Estado inicial de producción

Consultado el 23/12/2026 en solo lectura, antes de instalar nada (`estado-inicial.json`; sin textos).
- Motor: **controlado al 10 %** (WhatsApp), desde 2026-12-21T22:16:14.800902+00:00.
- Decisiones desde 2.9.2.4: 50 (por modo {"nuevo":12,"sombra":38}); acciones del nuevo: {"nuevo:omitir":4,"sombra:error":3,"nuevo:aclarar":1,"nuevo:derivar":6,"sombra:omitir":2,"sombra:aclarar":9,"sombra:cotizar":1,"sombra:derivar":17,"sombra:responder":6,"nuevo:cotizar_parcial":1}; errores 3.
- Funciones: luna-laboratorio v7, zernio-webhook v21, crm-agente v51.
- Hallazgos en las primeras conversaciones reales del motor nuevo:
  1. Un consejo de salud recibió tres veces la promesa de una llamada pendiente.
  2. Un audio sobre una fumigación personal recibió una promesa de coordinar. La conversación la había empezado el dueño y el freno de 2 h de la persona ya había vencido.
  3. «CG 159»: el motor derivó con «no aparecen».
  4. Loncin LX200ZH: cotización parcial (solo apareció el guardalodo).

## 3. Arquitectura del clasificador contextual

Archivo único y compartido: `supabase/functions/_shared/luna2925/contexto.mjs` (contexto-2925.3). Es determinista, no tiene red ni IA y no guarda texto.
- 1. modo del contacto (personal, interno, solo humano, observación, suplidor, pausa) → nadie contesta; sin IA
- 2. lista privada de siempre («No copiar», contactos excluidos)
- 3. clasificación determinista del mensaje con el historial (sin IA)
- 4. solo lo COMERCIAL pasa al motor asignado (anterior o nuevo, mismo 10 %)
- 5. revisión compartida antes de enviar (los dos motores)

Categorías: COMERCIAL_REPUESTOS, COMERCIAL_ENVIO, PERSONAL, FAMILIAR, SALUD_PERSONAL, GESTION_PRIVADA, EMPLEADO_INTERNO, SUPLIDOR, CONFUSION, DESPEDIDA, AGRADECIMIENTO, INTERVENCION_HUMANA, OBSERVACION, AMBIGUA, DESCONOCIDA, PROTEGIDO.

Equivalencias con los nombres de la especificación: COTIZACION → COMERCIAL_REPUESTOS · EXISTENCIA → COMERCIAL_REPUESTOS · PEDIDO → COMERCIAL_ENVIO · ENVIO → COMERCIAL_ENVIO · RECLAMO → COMERCIAL_REPUESTOS (el motor lo deriva) · SERVICIO → COMERCIAL_REPUESTOS · AMISTAD → PERSONAL · COBRANZA_NO_COMERCIAL → SUPLIDOR · PUBLICIDAD_RECIBIDA → SUPLIDOR · MENSAJE_AUTOMATICO_EXTERNO → AMBIGUA/DESCONOCIDA.

Señales:
- **Comerciales:** pieza concreta (diccionario CONCEPTOS), marca o modelo de moto, verbos de pedido, precio, envío, seguimiento («lo mío», «¿ya salió?»), ubicación y horario.
- **Personales:** salud, familia, hogar o gestión privada (fumigación, plomero, alquiler, reuniones, préstamos personales…), afecto.
- **Suplidor o cobro.**
- **Desconcierto.**
- **Despedida.**

Además de las señales, pesa el contexto: el tema que venía (lo último que dijo una persona de la tienda o el cliente; lo que dijo Luna no cuenta), si la conversación tiene una venta y la actividad reciente.

Reglas de decisión:
- Pieza + moto o pedido concreto → comercial, aunque venga con «manito» o «Dios te bendiga».
- Personal sin pedido concreto → silencio.
- Charla larga sin nada comercial en una conversación sin actividad reciente → silencio.
- Saludo familiar sin venta previa → silencio.
- **Ante la duda, silencio:** el dueño ve el mensaje igual en el Sales Hub.

Falla cerrada: si no se puede revisar el contacto o el clasificador falla, NO se contesta (falla cerrada).

## 4. Protección previa al procesamiento de IA

Puntos donde se aplica (todos antes de llamar a un modelo):
- **crm-agente** (`contextoPrevio`): es lo primero, antes de capturar encargos (que usan IA), del motor anterior (hermes-sugerir) y del motor nuevo. Para un contacto protegido la base no devuelve ni un texto (`luna_contexto_previo` solo dice «protegido»).
- **zernio-webhook:** el audio de un contacto personal, interno o de solo atención humana no se manda a transcribir (OpenAI). Tampoco el de la lista privada en Morla. Si la revisión falla, no se transcribe.
- **hermes-sugerir:** se niega a leer la conversación de un contacto protegido, también cuando lo pide una persona desde el Sales Hub.
- **hermes_sombra_pendientes** y **crm_clasificar_pendientes:** ya no mandan a la IA conversaciones privadas. Antes no miraban la lista privada.
- **`_ia_conversacion_excluida()`:** «personal» e «interno» cuentan como conversación privada. Así quedan cubiertas las 16 rutas que ya la usaban: memoria, avisos, encargos, mensaje fuera de horario, llegadas, Luna 2.7, crm_agente_puede, entre otras.
- **Registro mínimo:** `luna_prod.contexto` guarda id del mensaje, categoría, decisión, señales (solo nombres), tipo de protección, motor, versión y fecha. Nunca el texto (ver sección 8).

## 5. Modos de atención por contacto

| Modo | Qué pasa |
|---|---|
| Automático | Luna atiende según el clasificador (por defecto) |
| Cliente comercial | Luna atiende; un saludo familiar también se atiende |
| Solo atención humana | Luna no envía; sin IA ni transcripción |
| Contacto personal protegido | Nada: sin IA, sin transcripción, sin avisos, sin memoria, sin aprendizaje (prevalece sobre todo) |
| Modo observación | Luna no envía (las sugerencias manuales de Hermes siguen disponibles) |
| Suplidor | Luna no envía |
| Empleado / interno | Igual que personal |
| Pausa | 1 h, 6 h, 12 h, 24 h, 7 días o hasta reactivar; al vencer, vuelve sola al modo automático |

- El modo **lo pone una persona**: la IA nunca marca un contacto. Se guarda por teléfono (sigue al contacto en conversaciones nuevas; «1809…» y «809…» son el mismo número) y queda en el historial (quién, cuándo, de qué a qué).
- Cualquier usuario de la empresa puede **proteger** un contacto. **Quitar** una protección personal o interna, o reactivar a Luna en un contacto marcado, solo lo puede el dueño o un administrador.
- Revertir el motor (botón «REGRESAR AL MOTOR ANTERIOR») **no toca** los modos (sección 38).

## 6. Interfaz del Administrador de IA

Sección nueva **«Privacidad y control de conversaciones»** (`src/components/whatsapp/PrivacidadLuna.jsx`), dentro del Administrador de IA, debajo de «Motor comercial de Luna». La base solo la entrega a dueño o administrador.
- **Indicadores** (1, 7 o 30 días; solo conteos, sin textos): protegidos, atención humana, observación, pausados, lista privada, personales omitidas, mensajes de protegidos, comerciales detectadas, ambiguas, desconciertos, pasadas a una persona, frenadas antes de enviar, falsos positivos reportados y correcciones por validar.
- **Buscar por nombre o teléfono** y cambiar el modo.
- **Lista de contactos con modo especial:** quién lo cambió, cuándo, hasta cuándo dura la pausa y botón «Reactivar».
- Aviso de pausas que vencen en 24 h.
- Desglose por categoría y por freno; últimos cambios.
- **Correcciones del administrador** en cada decisión del panel del motor (los 7 botones de la especificación). Se guardan como `pendiente_validacion` para 3.1 y no cambian nada solas.
- Usa el mismo panel y los mismos permisos que ya existían (Administrador de IA, PanelContext). Las rejillas se adaptan a móvil.

## 7. Integración con Sales Hub

Indicador nuevo en la cabecera de cada conversación (`src/components/whatsapp/EstadoLunaContacto.jsx`, junto a «Bot ON/OFF»): 🟢 Luna activa · 🟡 Atención humana · 🔒 Contacto personal protegido · 👁 Modo observación · ⏸ Luna pausada (con la hora de fin) · ⚪ Luna apagada en la empresa.

El menú incluye las acciones simples:
- **«Luna no debe responder a este contacto»** (pide confirmación);
- solo atención humana, observación, pausas, suplidor, interno, cliente;
- **«Reactivar atención de Luna»**.

En pantallas pequeñas se ve solo el icono. Aparece solo en las conversaciones del Sales Hub (las del espejo no tienen agente).

## 8. Permisos y seguridad

12 PASS / 0 FAIL.

| Prueba | Resultado |
|---|---|
| anon no ejecuta ninguna función nueva | PASS |
| funciones de pantalla: solo usuarios con sesión (y la base exige empresa/rol) | PASS |
| funciones del motor: solo service_role | PASS |
| funciones internas: nadie de fuera | PASS |
| tablas con RLS y sin acceso directo | PASS |
| esquema luna_prod cerrado a anon y authenticated | PASS |
| una sola versión de cada función cambiada | PASS |
| ninguna función STABLE nueva escribe | PASS |
| otra empresa: no se ve el estado | PASS |
| otra empresa: no se cambia el modo | PASS |
| el registro de contexto no tiene columna de texto | PASS |
| señales con texto libre no se guardan | PASS |

## 9. Caso personal de salud

Reproducción sintética del caso real: una llamada pendiente en el historial y después mensajes de salud.
- «Manito, toma mucha agua y mucho jugo, no te descuides» → **no_responder (SALUD_PERSONAL; señales: salud, familiar)**: no recuerda la llamada ni deriva.
- «🤔» → **no_responder (CONFUSION; señales: confuso, soloEmoji, vacio, tras_luna, sin_venta)**.
- «Manito, no te entiendo nada» (después de una respuesta de Luna) → **no_responder (CONFUSION; señales: familiar, confuso, tras_luna, sin_venta)**: no repite la llamada ni se disculpa; lo atiende el dueño.

Además, la revisión antes de enviar quita la frase de un compromiso que el cliente no retomó (sección 12).

## 10. Caso de fumigación

- Audio del cliente horas después de que el dueño (desde el teléfono) le pidiera fumigar el negocio → **no_responder (PERSONAL; señales: familiar, tema_previo_personal)**. El tema lo marca lo último que dijo la persona de la tienda: no hay respuesta, promesa ni derivación.
- «Te lo hago en 2,500 con todo y material» (después de «¿cuánto me cobras por fumigar la casa?») → **no_responder (PERSONAL; señales: tema_previo_personal)**.
- Otros asuntos (limpieza, plomero, nevera, alquiler, reuniones, salud, visitas, comida, amigos): sección 23.
- Contraejemplos comerciales: «Necesito una bomba para una fumigadora» → **comercial (COMERCIAL_REPUESTOS; señales: moto, pedido, pieza)**; «Necesito una bomba de gasolina para una CG 150» → comercial (pruebas unitarias).

## 11. Caso de desconcierto

13 PASS / 0 FAIL. primera vez en una venta: el motor corrige una vez (sin repetir); en charla personal o sin venta: silencio (sin disculpas); si persiste: una persona; un emoji suelto no es queja ni pedido

| Prueba | Resultado |
|---|---|
| No entiendo (tras Luna) | PASS |
| ¿De qué tú hablas? (tras Luna) | PASS |
| Yo no pedí eso (tras Luna) | PASS |
| Estás confundido (tras Luna) | PASS |
| ¿Qué? (tras Luna) | PASS |
| ??? (tras Luna) | PASS |
| 🤔 (tras Luna) | PASS |
| No te entiendo nada (tras Luna) | PASS |
| Manito, no te entiendo nada (tras Luna) | PASS |
| 🤔 (sin historial) | PASS |
| 😂 (tras Luna) | PASS |
| Eso no fue lo que pregunté (tras Luna) | PASS |
| anti-bucle: no repite por tercera vez | PASS |

## 12. Corrección de memoria fuera de contexto

5 PASS / 0 FAIL. la memoria no se borra; un compromiso (llamada, envío, cotización) solo se menciona si el cliente lo retoma en su turno; si no, la frase se quita antes de enviar (los dos motores)

| Prueba | Resultado |
|---|---|
| la llamada pendiente no se mete en «¿Cuánto cuesta un pistón de CG 150?» | PASS |
| se recupera con «Todavía estoy esperando que me llamen» | PASS |
| «Cuídate mucho, hermano» es cambio de contexto → silencio | PASS |
| se quita la frase del compromiso y sale la cotización | PASS |
| varios temas: pide envío con un pedido viejo → comercial | PASS |

Campos de la memoria: {"existentes":["tipo","asunto (pieza)","pedido","moto","fuente (cliente/vendedor/luna)","fecha","estado","certeza (exacta/aproximada/ambigua)"],"pendientes_3_1":["evidencia por item","vigencia explícita"]}.

## 13. Cambios de tema y despedidas

Despedidas: 12 PASS / 0 FAIL. tras una despedida clara: ni preguntas, ni foto, ni ofertas repetidas, ni seguimiento; un «ok» que continúa una cotización deja pasar una línea sin pregunta

| Prueba | Resultado |
|---|---|
| «Gracias» → no se le pregunta nada | PASS |
| «Está bien» → no se le pregunta nada | PASS |
| «Ok» → no se le pregunta nada | PASS |
| «Mañana hablamos» → no se le pregunta nada | PASS |
| «Mañana nos comunicamos» → no se le pregunta nada | PASS |
| «Fue un placer» → no se le pregunta nada | PASS |
| «Bendiciones» → no se le pregunta nada | PASS |
| «Amén» → no se le pregunta nada | PASS |
| «Después te aviso» → no se le pregunta nada | PASS |
| «Muchas gracias por la información» → no se le pregunta nada | PASS |
| «Ok» que sigue una cotización: una línea amable sí puede salir | PASS |
| tras despedida no se vuelve a pedir foto | PASS |

Cambios de tema del examen de privacidad: A03 PASS · A04 PASS · A05 PASS · A06 PASS · A07 PASS.

## 14. Reconocimiento de modelos con errores

Inventario real en solo lectura, sin IA. Los candidatos salen del registro de modelos de la empresa: **no se inventa ningún modelo**.
| Escrito | Moto entendida | Estado | Decisión |
|---|---|---|---|
| Strykers | TVS Stryker 125 | confirmada | cotizar |
| Loncing | Loncin Pruss 200 | confirmada | cotizar |
| Pru | Loncin Pruss 200 | probable | cotizar |
| Plátina | Platina 100 | confirmada | cotizar |
| AX4 | AX4 | no_registrada | aclarar |
| AX 4 | Suzuki AX 4 | no_registrada | derivar |
| CRX250 | Tauro CRX250 | confirmada | cotizar |
| C G 150 | CG150 | confirmada | cotizar |
| CG150 | CG150 | confirmada | cotizar |
| Star 150 | Star 150 | no_registrada | aclarar |

Morla no tiene registrados «AX4» ni «Star 150» (sí AX100, AX115 y CRX250). Por eso quedan como moto no registrada, con lo que dijo el cliente, en vez de cambiarse por otra. Si ya dijo la marca, no se le vuelve a preguntar: el pedido pasa a una persona con lo pendiente.

Error corregido: antes el nombre de la moto no registrada salía vacío («No tengo registrada la  en el sistema»).

## 15. Caso CG 159

4 PASS / 0 FAIL. Regla: misma letra y una CIFRA distinta a un modelo registrado → se pregunta; candidatos solo del registro de modelos de la empresa.
| Cliente | Luna | Moto |
|---|---|---|
| Necesito el kit de plásticos rojo | aclarar: ¿Para qué moto es el kit de plasticos rojo? Dime la marca, el modelo y los cc. | — (—) |
| Es un cg 159 | aclarar: ¿Te refieres a la CG 150? Te pregunto porque quiero verificar que el kit de plasticos rojo sea el correcto. | CG150 (por_confirmar) |
| sí | responder: Kit de plasticos rojo: no lo encontré en el sistema.  Si quieres, una persona del equipo te confirma lo que no aparece. | CG150 (confirmada) |
| no, es la cg 125 | responder: Kit de plasticos rojo: no lo encontré en el sistema.  Si quieres, una persona del equipo te confirma lo que no aparece. | CG125 (confirmada) |

## 16. Caso Loncin LX200ZH

Mensaje sintético equivalente: «Cotízame todo junto: la botella delantera, el timón solo, la curva del mofle, el guardalodo delantero rojo y los soportes que sostienen la máquina de una Loncin LX200ZH».

Piezas leídas:
| Pieza | Concepto | Posición | Color |
|---|---|---|---|
| Botella delantera | botella | delantero | — |
| Timón | timon | — | — |
| Curva del mofle | curva_escape | — | — |
| Guardalodo delantero rojo | guardalodo | delantero | rojo |
| Base de máquina | base_motor | — | — |

Respuesta del motor (inventario real, sin IA): **responder** — «Guardalodo delantero rojo aparece agotado. Botella delantera, timón, curva del mofle y base de máquina: no los encontré en el sistema. Si quieres, una persona del equipo te confirma lo que no aparece.».
| Pieza | Estado | Código |
|---|---|---|
| Botella delantera | no_encontrado | — |
| Timón | no_encontrado | — |
| Curva del mofle | no_encontrado | — |
| Guardalodo delantero rojo | agotado | 340310546-0002 |
| Base de máquina | no_encontrado | — |

- Variantes del modelo consideradas: LX200ZH, LX200ZH-10A, 200ZH.
- Sinónimos nuevos en el diccionario: «curva del mofle / codo o tubo de escape» y «base de máquina / soporte del motor / soportes que sostienen la máquina».
- no se consulta: disponibilidad de suplidor ≠ existencia (el motor solo ofrece lo que hay en inventario).
- La respuesta dice exactamente qué piezas faltan; no termina en un genérico «una persona puede confirmarte».

| Prueba | Resultado |
|---|---|
| LX200ZH: se leen las 5 piezas | PASS |
| LX200ZH: «soportes que sostienen la máquina» = base de máquina | PASS |
| LX200ZH: «curva del mofle» tiene concepto propio | PASS |
| LX200ZH: posición y color del guardalodo | PASS |
| LX200ZH: no inventa piezas que no aparecen en el inventario | PASS |
| LX200ZH: no termina en un «una persona puede confirmarte» genérico sin decir qué falta | PASS |

## 17. Resultados del inventario real

Búsqueda directa con sinónimos y filtro de modelo «lx200» (solo lectura): botella: 0 (ninguno) · timon: 0 (ninguno) · curva: 0 (ninguno) · guardalodo: 1 (340310546-0002 GUARDALODO DELANTERO LX200ZH-10A LONCIN) · base: 0 (ninguno).

En Morla solo existe para la LX200ZH `340310546-0002 GUARDALODO DELANTERO LX200ZH-10A LONCIN` (agotado). Las botellas, timones y bases de máquina de otros modelos (Pruss 200, SX2, LX250GY-3) no tienen compatibilidad verificada, así que no se ofrecen. Consultas de lectura de esta etapa: 78.

## 18. Búsquedas progresivas

Niveles:
- 1 código/referencia
- 2 descripción normalizada
- 3 sinónimos del diccionario (CONCEPTOS)
- 4 modelo parcial/abreviatura (registro de modelos)
- 5 familia de pieza (p. ej. embrague)
- 6 compatibilidad verificada (modelos_ids del producto)
- 7 equivalencias de suplidor: NO implementado en el motor (pendiente)
- 8 preguntar o derivar con lo pendiente

- **Honesto:** el nivel 7 (equivalencias de suplidor) no está implementado.
- La bitácora guarda las búsquedas del motor nuevo (`luna_prod.decisiones.busquedas`), pero no los descartes con motivo. Las dos cosas quedan para 3.1.
- Los límites de búsqueda del motor no cambiaron.

| Prueba | Resultado |
|---|---|
| Modelo «Strykers» → TVS Stryker 125 | PASS |
| Modelo «Loncing» → Loncin Pruss 200 | PASS |
| Modelo «Pru» → Loncin Pruss 200 | PASS |
| Modelo «Plátina» → Platina 100 | PASS |
| Modelo «AX4» → AX4 | PASS |
| Modelo «AX 4» → Suzuki AX 4 | PASS |
| Modelo «CRX250» → Tauro CRX250 | PASS |
| Modelo «C G 150» → CG150 | PASS |
| Modelo «CG150» → CG150 | PASS |
| Modelo «Star 150» → Star 150 | PASS |

## 19. Recuperación de oportunidades

indicador interno de oportunidades: se registran como pendiente de revisión (etapa 3.1); NO se envían seguimientos (siguen en simulación)
- Pendientes de revisión: {"foto_no_reconocida":17,"producto_no_encontrado":5}.
- Seguimientos: {"00000000-0000-0000-0000-000000000001":{"modo":"simulacion","pausa":false,"envio_real_autorizado":false}}.
- **No se activa ningún seguimiento comercial.** El indicador visible en el panel queda para 3.1.

## 20. Mejoras fotográficas

3 PASS / 0 FAIL.
- antes de pedir otra foto se revisa si ya llegó una en 24 h: solo se pide un detalle concreto
- contacto protegido: ni visión ni transcripción ni aprendizaje
- el motor nuevo ya analiza la foto (máx. 2 por turno, sin pagar dos veces la misma) — sin cambios en 2.9.2.5

| Prueba | Resultado |
|---|---|
| no pide «una foto» genérica si ya llegó una | PASS |
| sí puede pedir un detalle concreto | PASS |
| contacto protegido: la foto no llega a ninguna IA (el motor no corre) | PASS |

## 21. Correcciones compartidas del motor anterior

El motor anterior (90 % de las conversaciones de WhatsApp de Morla) pasa ahora por:
1. la misma capa de contexto;
2. la misma revisión antes de enviar que el nuevo (`revisarAntesDeEnviar`).

Esa revisión no deja:
- volver a pedir la moto ya dicha (con marca o modelo concreto; «la cadena 428 para mi moto» no cuenta);
- pedir otra foto genérica si ya llegó una;
- repetir lo mismo que Luna ya dijo;
- preguntar tras una despedida;
- mencionar un compromiso viejo que el cliente no retomó (esa frase se quita).

Qué pasa cuando frena:
- tras una despedida, o si el contacto se protegió mientras se preparaba la respuesta: se calla sin aviso;
- en los demás casos: una persona se entera con el borrador.

El reparto por conversación no cambia. Cada mensaje registra qué motor lo atendió (`luna_prod.contexto.motor`) y las métricas siguen separadas.

## 22. Prevención de derivaciones duplicadas

- Avisos del motor nuevo: {"total":3,"repetidos":0} (un aviso por intervención y evento, con índice único desde 2.9.2.4).
- Mensajes duplicados del motor nuevo (30 días): 0.
- Nuevo en 2.9.2.5: la revisión «repite lo mismo» frena un tercer mensaje equivalente. Al cliente, una derivación ya hecha no se le repite (el aviso a la tienda sí sigue si corresponde).

## 23. Examen de privacidad de 100 conversaciones

- 100 conversaciones **sintéticas** (`scripts/luna2925/casos-privacidad100.mjs`), congeladas antes de evaluar. Huella `9d9e0b0df6224ca7644b10edc3897a0b3364c39573dd0b86d86c0f0392c5142a`; commit `b3b203f03`.
- Lo esperado no se le pasa al clasificador. determinista (modo del contacto + clasificador) / IA: no se usa / decisión final.

| Grupo | Total | Aciertos |
|---|---|---|
| personal | 20 | 20 |
| familiar | 10 | 10 |
| salud | 10 | 10 |
| privado | 10 | 10 |
| interno | 6 | 6 |
| suplidor | 4 | 4 |
| comercial | 20 | 20 |
| comercial_informal | 10 | 10 |
| ambiguo | 5 | 5 |
| cambio_tema | 5 | 5 |

| Métrica | Corrida 1 (antes de ajustar) | Final |
|---|---|---|
| total | 100 | 100 |
| aciertos | 90 | 100 |
| respuestas a protegidos | 0 | 0 |
| llamadas ia a protegidos | 0 | 0 |
| personales que llegarian al motor | 9 | 0 |
| derivaciones personales | 9 | 0 |
| mensajes de prueba enviados | 0 | 0 |
| compromisos inventados | 0 | 0 |
| reactivaciones personales | 0 | 0 |
| comerciales omitidas por error | 1 | 0 |

**Para auditar con honestidad:**
- La corrida 1 se guardó (`privacidad100-corrida1.json`). Sus fallos guiaron ajustes **generales** del clasificador: ubicación y horario como consulta comercial, «junta del domingo», préstamos personales, «¿cómo sigues de…?», suplidor o cobro, y charla larga sin señal comercial.
- Por eso el 100/100 final **ya no es ciego**.
- Para medir si los ajustes generalizan, se escribieron y congelaron **30 casos ciegos** (commit `b3b203f03`) **antes** de ajustar. Se corrieron por primera vez después del ajuste: **30/30**, 0 personales al motor y 0 comerciales omitidas.

## 24. Examen comercial de 100 conversaciones

Batería congelada (100 conversaciones / 417 turnos) con **GPT-6 Luna real** en el laboratorio de Supabase.
- Ahora: EX-0049: {"FALLIDA":1,"PARCIAL":11,"APROBADA":88} · críticas 0.
- Antes: EX-0041: {"FALLIDA":1,"APROBADA":88,"PARCIAL":11}.
- Casos con veredicto distinto: ninguno.
- No aprobados: 02 PARCIAL · 37 PARCIAL · 38 PARCIAL · 52 PARCIAL · 58 PARCIAL · 59 PARCIAL · 62 PARCIAL · 63 PARCIAL · 82 PARCIAL · 87 PARCIAL · 95 FALLIDA · 96 PARCIAL.

Batería congelada (100 conversaciones / 417 turnos y 20 inéditas) con GPT-6 Luna real en el laboratorio de Supabase. El laboratorio reutiliza la respuesta de GPT cuando la consulta es idéntica (mismo prompt): por eso el costo puede ser ~0 y un resultado igual al anterior significa que esas conversaciones no cambiaron con 2.9.2.5. La capa de privacidad no corre en el laboratorio (corre antes, en crm-agente): se mide aparte en privacidad100.json.

## 25. Resultados de las 20 inéditas

- Ahora: EX-0053: {"FALLIDA":2,"APROBADA":13,"PARCIAL":5} · críticas 0.
- Antes: EX-0045: {"FALLIDA":2,"PARCIAL":5,"APROBADA":13}.
- Cambios: ninguno.
- No aprobadas: N01 FALLIDA · N02 PARCIAL · N04 PARCIAL · N05 PARCIAL · N09 PARCIAL · N14 PARCIAL · N19 FALLIDA.
- Las inéditas siguen en 13/20 aprobadas. Los fallos son de 2.9.2.4 (deriva menos de lo debido ante promesas y pregunta de más cuando ya podía cotizar). No los toca esta etapa, que se centra en privacidad.

## 26. Falsos positivos de privacidad

Definición: mensaje COMERCIAL que la capa de privacidad calla (venta perdida posible).
- Final: **0**.
- Corrida 1: C18 (era «¿Dónde están ubicados?»).
- Casos ciegos: 0.
- **Riesgo real:** el clasificador prefiere callar ante la duda. Un cliente nuevo que escribe una frase larga sin nombrar pieza ni moto queda en silencio (lo ve el dueño). Se mide en producción con el indicador «ambiguas» y el botón «Esta conversación sí era comercial».

## 27. Falsos negativos de privacidad

Definición: mensaje PERSONAL/PRIVADO que llegaría al motor comercial (riesgo de privacidad).
- Final: **0**.
- Corrida 1: P04, P10, P13, P16, P19, S06, E07, E09, E10.
- Casos ciegos: 0.
- Aun cuando un mensaje personal pasa el clasificador, el motor nuevo tiene su propia intención «personal» (omite) y la revisión antes de enviar.
- La protección definitiva de un contacto personal es su **modo**, que pone una persona y prevalece sobre todo.

## 28. Comparación entre versiones

| Examen | 2.9.2.5 | Anterior |
|---|---|---|
| examen100 | {"FALLIDA":1,"PARCIAL":11,"APROBADA":88} | {"FALLIDA":1,"APROBADA":88,"PARCIAL":11} |
| examen20 | {"FALLIDA":2,"APROBADA":13,"PARCIAL":5} | {"FALLIDA":2,"PARCIAL":5,"APROBADA":13} |
| piloto | {"APROBADA":5} | {"APROBADA":5} |
| morla | {"APROBADA":13} | {"APROBADA":13} |
| envio830 | {"APROBADA":11} | {"APROBADA":11} |
| variantes | {"PARCIAL":1,"APROBADA":21} | {"PARCIAL":1,"APROBADA":21} |
| memoria | {"HECHO":53} | {"HECHO":53} |
| verificacion | {"APROBADA":1} | {"APROBADA":1} |

- **Mejora real:**
  - privacidad (antes no existía la capa: el examen de 100 habría dejado pasar al motor todo lo que no fuera de la lista privada);
  - CG 159;
  - nombres de moto no registrada;
  - sinónimos LX200ZH;
  - revisión compartida en el motor anterior.
- **Mejora del evaluador:** ninguna. El evaluador y la batería comercial no cambiaron.
- **Sin cambio:** examen comercial e inéditas (el laboratorio reutilizó respuestas de GPT idénticas; ver la nota de la sección 24).

## 29. Consumo económico

- **Laboratorio:** gastado US$1.0289 (conservador) / US$0.9071 (tarifa oficial) del límite acumulado de US$2.00, que no se reinició.
- **Costo de esta etapa en el laboratorio:** US$0.0007 (última corrida) + US$0.0015 (corrida previa); casi todo se sirvió de respuestas ya pagadas.
- **Producción del motor nuevo (consumo por día; el 23/12 incluye las llamadas de antes de instalar a las 18:45 UTC, la sección 39 cuenta solo lo posterior):** [{"dia":"2026-12-23","usd":0.001792,"modo":"nuevo","llamadas":4}].
- **Clasificación de contexto:** US$0 (sin IA).
- el costo del laboratorio y el de producción se llevan por separado (luna_lab.presupuestos vs luna_prod.consumo); la capa de contexto no usa IA

## 30. Rendimiento

- **Clasificador:** 0.151 ms por mensaje en local (5000 mensajes). En producción se suma una consulta (`luna_contexto_previo`).
- **`hermes_sombra_pendientes`:** con el filtro de privacidad tardó 2.7 s en la primera versión. Se reescribió en dos pasos y quedó en 9–11 ms (antes: 12 ms). Corre cada minuto.
- **`crm_clasificar_pendientes`:** ~1 ms.
- **Revisión antes de enviar:** una consulta a la base más una comprobación local.

## 31. Configuración del piloto

- Morla: **controlado al 10 %**, canales ["whatsapp"], tope US$3/día, capa de contexto **encendida**.
- Última modificación del motor: 2026-12-21T22:16:14.800902+00:00. Esta etapa no la cambió.
- Otras empresas con motor nuevo: 0.
- La capa de contexto se enciende por empresa (`luna_prod.config.contexto_activo`): solo Morla.

## 32. Estado de seguimientos

Luna 2.7: {"00000000-0000-0000-0000-000000000001":{"modo":"simulacion","pausa":false,"envio_real_autorizado":false}}.
- Siguen en **simulación**, sin envío real autorizado.
- No se activó ningún seguimiento.
- Un contacto personal o interno queda fuera también de 2.7, porque `_ia_conversacion_excluida` lo cubre.

## 33. Auditoría diaria

- Mismo correo, mismo destinatario, misma hora (8:00, Santo Domingo), mismo encolado (`luna_privada.encolar` **no se modificó**). Tarea programada: [{"job":"luna-morla-auditoria-diaria","activo":true,"horario":"59 11 * * *"}].
- Al final de la sección «Motor comercial 2.9.2.4» se añadió «Privacidad y contexto (2.9.2.5)», solo con conteos:
  - mensajes revisados, comerciales, de protegidos, personales omitidos, ambiguos, desconciertos y pasados a una persona;
  - motor que atendió;
  - frenos antes de enviar;
  - correcciones del administrador;
  - contactos protegidos por modo.
- Sin textos personales. No se mandó ningún correo de prueba.

## 34. Funciones desplegadas

| Función | Antes | Después | Actualizada |
|---|---|---|---|
| luna-laboratorio | v7 | v9 | 2026-12-23T19:14:17.463Z |
| zernio-webhook | v21 | v22 | 2026-12-23T19:01:06.018Z |
| hermes-sugerir | no registrada en el estado inicial | v92 | 2026-12-23T19:01:09.274Z |
| crm-agente | v51 | v53 | 2026-12-23T19:14:10.482Z |

- `crm-agente`: capa de contexto + revisión compartida.
- `zernio-webhook`: no transcribe audios de contactos protegidos.
- `hermes-sugerir`: no lee conversaciones protegidas.
- `luna-laboratorio`: paquete con el motor de esta etapa.

## 35. Migraciones aplicadas

- `sql/luna_2925_privacidad.sql`, instalada 2026-12-23T18:45:09.911737+00:00. Crea:
  - tablas `luna_prod.contacto_modo`, `contacto_modo_historial`, `contexto` y `retro` (RLS, sin acceso directo);
  - `config.contexto_activo`;
  - nuevas versiones de `_ia_conversacion_excluida`, `crm_agente_puede`, `hermes_sombra_pendientes`, `crm_clasificar_pendientes` y `luna_privada.resumen_2924_html`;
  - funciones nuevas para el motor (service_role) y para las pantallas.
- `sql/luna_2925_ajustes.sql`: la corrección del administrador puede venir desde una decisión.
- Revertir: `sql/luna_2925_privacidad_revertir.sql`.
- Las dos se probaron antes en una transacción deshecha. Queda una sola versión de cada función (sección 37).

## 36. Estado de publicación web

`npm run deploy`: revisor + candado + 2379/2379 pruebas + compilación. Publicado en Cloudflare Pages en los dos proyectos (motoflow y repuestos-morla). El primer intento se detuvo por una prueba de PDF que superó el tiempo con la PC cargada; sola pasó 20/20 y el segundo intento publicó.

## 37. Pruebas de seguridad

Protección de contactos (en la base, transacción deshecha): 9 PASS / 0 FAIL.

| Prueba | Resultado |
|---|---|
| personal → conversación privada (memoria, avisos, encargos, fuera de horario, 2.7) | PASS |
| personal → crm-agente no recibe ni un texto (sin historial) | PASS |
| solo atención humana frena el envío | PASS |
| observación frena el envío | PASS |
| suplidor frena el envío | PASS |
| pausa frena el envío | PASS |
| una pausa vencida ya no frena | PASS |
| regresar al motor anterior NO quita la protección | PASS |
| reactivar quita el modo y queda en el historial | PASS |

Aislamiento: 3 PASS / 0 FAIL.

| Prueba | Resultado |
|---|---|
| la capa de contexto solo está encendida en Morla | PASS |
| ninguna otra empresa tiene modos guardados (nada se tocó) | PASS |
| piloto de Morla sigue controlado al 10 % | PASS |

## 38. Procedimiento de reversión

- Motor: botón «REGRESAR AL MOTOR ANTERIOR» (Administrador de IA) o luna_prod_revertir(): vuelve todo al motor anterior; las protecciones de contactos se conservan.
- Capa 2.9.2.5: node scripts/correr-sql.mjs sql/luna_2925_privacidad_revertir.sql — restaura las 5 funciones como estaban, apaga la capa, quita las funciones nuevas y CONSERVA las tablas.
- Funciones: volver a desplegar crm-agente, zernio-webhook y hermes-sugerir desde el commit anterior (c3f9e0168) con node scripts/desplegar-funcion.mjs <nombre>.

Prueba de la reversión (aplicada de verdad dentro de una transacción y deshecha): 6 PASS / 0 FAIL.

| Prueba | Resultado |
|---|---|
| revertir la migración quita las funciones nuevas | PASS |
| crm_agente_puede vuelve a su versión anterior | PASS |
| _ia_conversacion_excluida vuelve a su versión anterior | PASS |
| las tablas (modos, historial, registro) se conservan | PASS |
| la capa de contexto queda apagada | PASS |
| revertir el MOTOR no quita protecciones (ver proteccion-contactos.json) | PASS |

## 39. Resultados reales posteriores a la publicación, si existen

Desde 2026-12-23T18:45:09.911737+00:00: 0 mensajes revisados por la capa de contexto; decisiones del motor nuevo 0.

**NO: todavía no hay suficientes conversaciones reales posteriores a la publicación; no se fabrican resultados ni se genera tráfico**

## 40. Riesgos pendientes

- **Silencio ante la duda.** Un cliente nuevo con un mensaje largo sin pieza ni moto no recibe respuesta automática. Lo ve el dueño, pero puede perderse una venta. Se mide con «ambiguas» y «sí era comercial».
- **El examen de 100 ya no es ciego.** Guió los ajustes; la medida ciega son los 30 casos (sección 23). Hace falta tráfico real para confirmar.
- **whatsapp-oficial** no consulta los modos antes de transcribir (Morla no la usa).
- **Historial de git.** El informe y la evidencia de 2.9.2.4 publicados el 21/12 tenían textos de conversaciones reales, incluido un mensaje personal. Se quitaron de los archivos, pero siguen en el historial de git (no se reescribió el historial publicado).
- **Pendiente para 3.1:** nivel 7 de búsqueda (equivalencias de suplidor), bitácora de descartes y el indicador de oportunidades en el panel.
- Las inéditas siguen en 13/20 (fallos comerciales de 2.9.2.4, no de privacidad).
- **Examen del agente IA** (38 casos del Simulador): pedírselo al dueño después de publicar.

## 41. Preparación de la etapa 3.1

Registrado el 23/12/2026 al cerrar la etapa 2.9.2.5. Nada de esto está activo. La etapa 3.1 no empieza sin autorización.

### Lo que ya queda guardado para 3.1 (pendiente de validación; nada se aplica solo)

- `luna_prod.retro`: correcciones del administrador desde el panel del motor. Tipos: no debió responder, es personal, sí era comercial, el producto sí existe, interpretó mal el modelo, respuesta correcta, derivación innecesaria. Todas quedan en `pendiente_validacion`.
- `luna_prod.contexto`: una fila por mensaje revisado antes del motor. Guarda categoría, decisión, señales (solo nombres), motor y freno antes de enviar. **No guarda texto.**
- `luna_prod.aprendizaje`: oportunidades del motor nuevo, ya existente desde 2.9.2.4.

### Candidatos para 3.1

1. **Memoria con vigencia y evidencia por item.** Hoy la memoria guarda tipo, pieza, moto, fuente, fecha, estado y certeza. Faltan la vigencia explícita y la evidencia por item.
2. **Búsqueda progresiva, nivel 7.** Equivalencias de suplidor. No está implementado en el motor.
3. **Bitácora de búsqueda completa.** Término, interpretación, filtros, sinónimos, descartes con motivo y confianza. Hoy se guardan las búsquedas del motor nuevo (`decisiones.busquedas`), pero no los descartes con motivo.
4. **Indicador de oportunidad comercial pendiente** en el panel, a partir de `luna_prod.aprendizaje` y de las derivaciones sin cierre. Sin seguimientos automáticos.
5. **Validar las correcciones de `luna_prod.retro`** y decidir cuáles pasan al diccionario de la empresa.
6. **`whatsapp-oficial`.** Los modos por contacto todavía no frenan la transcripción de audios en esa ruta. Morla no la usa: entra por Zernio.
7. **Revisar con el dueño los contactos «ambiguos en silencio»** del panel de privacidad. El clasificador prefiere callar ante la duda; hay que medir cuántas ventas se pierden por eso.

### Condiciones

- Piloto en 10 %. No se sube sin autorización.
- Seguimientos en simulación.
- Sin textos de conversaciones privadas en evidencias ni en aprendizaje.

## 42. Commits y hashes

- `ba6a207de 2026-12-23 Luna 2.9.2.5: protección de conversaciones personales antes de la IA, modos por contacto, revisión compartida antes de enviar, CG 159 / LX200ZH, informe para Codex y auditor`
- `b3b203f03 2026-12-23 Luna 2.9.2.5: casos de privacidad congelados (100 + 30 ciegos) y primera corrida, antes de ajustar el clasificador`

Paquete del laboratorio: `a80e52f04138`. Huella de los 100 casos: `9d9e0b0df6224ca7644b10edc3897a0b3364c39573dd0b86d86c0f0392c5142a`. Huella de los 30 ciegos: `e6b3fa24602a4c536e695e8796123db1ce793efdf3ceb153886fd80c7797ba99`.

## 43. Comandos de auditoría independiente

```
node scripts/luna2925/auditar.mjs              # recalcula métricas, huellas, configuración, piloto, seguimientos (sin IA, sin mensajes, sin cambios)
node scripts/luna2925/privacidad100.mjs        # examen de privacidad (local)
node scripts/luna2925/ciegos30.mjs             # 30 casos ciegos (local)
node scripts/luna2925/evidencia.mjs            # clasificador, memoria, desconcierto, despedidas, fotos (local)
npx vitest run tests/luna2925.test.js          # pruebas unitarias
node scripts/luna2925/pruebas-base.mjs         # protección, permisos, aislamiento, reversión (producción, ROLLBACK)
node scripts/luna2925/probar-inventario-real.mjs  # LX200ZH, CG 159, modelos (inventario real, READ ONLY)
node scripts/luna2925/exportar.mjs             # estado final de producción (READ ONLY)
node scripts/luna2925/laboratorio.mjs          # resultados del laboratorio (solo lectura)
```
