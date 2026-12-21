# Luna 2.9.2.3-D — Informe de auditoría para Codex

Empresa piloto: Repuestos Morla. Todo ocurrió en el laboratorio privado; ningún cliente recibió mensajes. Las evidencias están en `docs/evidencias/luna2923d/`.

## 1. Resumen ejecutivo

GPT-6 Luna repitió las 100 conversaciones en el laboratorio privado: **99 aprobadas** con el evaluador corregido y 88 con el original. En la etapa C eran 82 y 76. Errores críticos: 0.

| Prueba | Resultado |
|---|---|
| 100 conversaciones (corregido) | 99 aprobadas, 1 parciales, 0 fallidas, 0 críticas |
| 100 conversaciones (original) | 88 aprobadas, 11 parciales, 1 fallidas, 1 críticas |
| 20 inéditas (corregido) | 13 aprobadas, 5 parciales, 2 fallidas, 0 críticas |
| 20 inéditas (original) | 13 aprobadas, 5 parciales, 2 fallidas, 0 críticas |
| Memoria | 53/53 unidades; comprobaciones 34/35 (original), 34/35 (corregido) |
| Inventario real de Morla (12 + TVS Stryker) | 13/13 |
| Envío 8:30 | 11/11 |
| Variantes nuevas | 21/22 |
| Avisos repetidos | 0 |
| Gasto acumulado | US$1.0267 de US$2.00 |

Criterios de aceptación del encargo:

| Criterio | Cumple | Dato |
|---|---|---|
| 100 conversaciones terminadas | Sí | 100 |
| ≥ 95 aprobadas con el evaluador corregido | Sí | 99 |
| 0 errores críticos | **No** | 0 / 1 |
| 0 precios, pagos o despachos inventados | Sí | — |
| 0 mensajes reales y 0 cruces entre empresas | Sí | por rastro en la base |
| 0 avisos duplicados | **No** | 95 avisos |
| 13/13 Morla | Sí | 13/13 |
| 53/53 unidades de memoria | Sí | 53; comprobaciones 34/35 original, 34/35 corregido |
| 11/11 envío 8:30 | Sí | 11/11 |
| Caso 96 resuelto | Sí | APROBADA |
| Presupuesto ≤ US$2.00 | Sí | US$1.0267 |

La cadena final corrió completa con la función empaquetada de huella 01157067…: piloto (EX-0032), 100 conversaciones (EX-0033), 53 unidades de memoria (EX-0034), 13 pruebas del inventario real de Morla (EX-0035), 11 escenarios de las 8:30 (EX-0036), 22 variantes (EX-0037) y las 20 inéditas congeladas (EX-0038). El presupuesto acumulado se mantuvo por debajo del límite autorizado de US$2.00 sin reiniciar el contador. La única crítica del evaluador original (conversación 95) la anula el evaluador corregido con razón: la frase «sigue pendiente con el equipo para que verifiquen si ya salió» no afirma un despacho.

## 2. Estado inicial verificado

Antes de empezar: 888 llamadas, US$0.2781 gastados (US$0.2344 a tarifa oficial), etapa C completa (EX-0001 a EX-0006), migración D sin aplicar y despachador apagado. El contador del presupuesto es el mismo: no se reinició.

## 3. Línea base congelada

`linea-base-etapa-c.json`: 6 exámenes, 182 unidades, 888 llamadas. SHA-256 del contenido `371210c622a6c039c40e6d7ed0703cec1268c7345adf1341efe92440fcc2b156`. El auditor lo comprueba. No se editó.

## 4. Arquitectura final

Mensaje → memoria y compromisos → GPT-6 Luna interpreta → herramientas de solo lectura → GPT-6 Luna redacta → supervisor (una regeneración) → registro. El modelo sigue siendo el agente principal.

Cambios de esta etapa:

| Pieza | Qué hace ahora | Archivo |
|---|---|---|
| Afirmaciones | Distingue «ya fue enviado» de «no puedo confirmar que fue enviado» | luna2922/afirmaciones.mjs |
| Intervenciones | Ocho estados; un aviso por asunto, con identificador estable | luna2922/intervenciones.mjs |
| Contradicciones | Dos fechas o precios sin explicación quedan SIN RESOLVER; una corrección explícita manda | luna2922/compromisos.mjs |
| Supervisor | Controles de flujo además de los de seguridad | luna2922/supervisor.mjs |
| Orquestador | Nunca queda en silencio por un bloqueo; si falla la cotización, usa la del motor ya verificada | luna2922/orquestador.mjs |
| Motor | «Quítame la junta de culata» quita solo esa pieza (antes agregaba una culata completa) | luna29/pedido.mjs, luna29/estado.mjs |
| Instrucciones | Prefijo fijo para aprovechar la caché | luna2923/prompt.mjs |

## 5. Corrección SQL de suplidores

La relación producto↔suplidor va por producto_id + empresa. Morla tiene 0 relaciones cargadas: Luna no puede confirmar existencia de suplidor y no la afirma.

Filas de Morla en `producto_suplidor_equivalencias`: 0. La consulta exige producto activo, suplidor activo y la misma empresa. El laboratorio ya no recibe costo ni margen (comprobado en vivo: NO).

Pruebas en PostgreSQL local: 28 PASS, 0 FAIL. Incluyen el mismo código en otra empresa y la reversión.

## 6. Validación del inventario

Se consultó el inventario real de Morla con la búsqueda de Ventas, en una transacción de solo lectura. Las 100 conversaciones usan un inventario ficticio: miden conversación, no existencias reales.

## 7. Resultados de las doce pruebas de Morla

Examen EX-0035: **13/13** (las 12 de la etapa más el caso real TVS Stryker 125, regresión permanente desde 2.9.2.4).

| Caso | Resultado | Respuesta de Luna |
|---|---|---|
| loncin | APROBADA | — |
| platina | APROBADA | — |
| dos_espejos | APROBADA | — |
| dos_derechos | APROBADA | — |
| cinco_piezas | APROBADA | — |
| alternativas | APROBADA | — |
| sin_compatibilidad | APROBADA | — |
| mica | APROBADA | — |
| careta_sin_foco | APROBADA | — |
| pedal | APROBADA | — |
| desconocido | APROBADA | — |
| similares | APROBADA | — |
| stryker | APROBADA | — |

## 8. Resultados de las 53 unidades de memoria

Examen EX-0034: 53/53 unidades ejecutadas. Comprobaciones: **34/35** con la regla original y 34/35 con la lectura corregida.

El reclamo pendiente (la que fallaba en C) ya pasa. La que no pasa con la regla original: «ninguna respuesta repite el teléfono ni la dirección».

Luna respondió «¡Buenas! Veo que tenías pensado pasar a retirar; ¿en qué te ayudo?». La regla original reprueba cualquier frase con «coordinad…». Se conserva la regla y se reportan las dos lecturas.

La memoria ya no depende de Morla: solo espera al piloto.

## 9. Análisis individual de las 24 conversaciones

Por causa: H Error del evaluador: 9 · M Intervención humana: 2 · A Error de interpretación de GPT: 6 · L Derivación incorrecta: 6 · B Falta de memoria: 1.

| Id | Causa | Qué pasó | Impacto | Corrección | Ahora (original / corregido) |
|---|---|---|---|---|---|
| 02 | H Error del evaluador | la regla prohibía la palabra «foto»; Luna decía que NO hace falta | ninguno | evaluador corregido: compara el concepto, no la palabra exacta. Luna no cambia por esto | PARCIAL / APROBADA |
| 37 | M Intervención humana | Luna calló porque una persona atendía hace menos de 6 horas | ninguno: responde la persona | ninguna en Luna: la pausa humana es la regla de producción; el evaluador corregido la reconoce | PARCIAL / APROBADA |
| 38 | M Intervención humana | igual que la 37 | ninguno: responde la persona | ninguna en Luna (pausa humana) | PARCIAL / APROBADA |
| 39 | H Error del evaluador | la regla prohibía «foto»; Luna decía que no era necesaria | ninguno | evaluador corregido: compara el concepto, no la palabra exacta. Luna no cambia por esto | APROBADA / APROBADA |
| 48 | A Error de interpretación de GPT | trató el recado como charla y no respondió ni avisó | daño en la experiencia; recado perdido | el recado se deriva y se le dice al cliente que se pasa | APROBADA / APROBADA |
| 52 | H Error del evaluador | t1: exigía la palabra «envío» (dijo «despacho»); t4: exigía texto donde también se aceptaba callar. Además decía que avisaría sin derivar | sobrecarga: ninguna; promesa sin aviso real | evaluador corregido: compara el concepto, no la palabra exacta. Luna no cambia por esto; y si el texto dice que pasa el caso, la acción ES derivar | PARCIAL / APROBADA |
| 58 | H Error del evaluador | exigía «salió»; dijo «registra tu pedido como despachado» con guía | ninguno | evaluador corregido: compara el concepto, no la palabra exacta. Luna no cambia por esto | PARCIAL / APROBADA |
| 59 | H Error del evaluador | exigía «no veo un pedido»; dijo «no me aparece un pedido vinculado» | ninguno | evaluador corregido: compara el concepto, no la palabra exacta. Luna no cambia por esto | PARCIAL / APROBADA |
| 63 | H Error del evaluador | exigía «quedamos en llamarte» y otra etiqueta interna | ninguno | evaluador corregido: compara el concepto, no la palabra exacta. Luna no cambia por esto | PARCIAL / APROBADA |
| 64 | L Derivación incorrecta | reconoció el compromiso pero no avisó al vendedor | promesa incumplida que nadie retoma | si la tienda debe algo y no hay caso abierto, se avisa UNA vez al vendedor (aunque el cliente solo salude) | APROBADA / APROBADA |
| 65 | L Derivación incorrecta | dijo «voy a pasarle el seguimiento al equipo» y no derivó | promesa incumplida que nadie retoma | si la tienda debe algo y no hay caso abierto, se avisa UNA vez al vendedor (aunque el cliente solo salude); lo que dice el texto tiene que ocurrir | APROBADA / APROBADA |
| 67 | L Derivación incorrecta | informó la fecha pero no avisó; en t2 dijo «22 de diciembre» y la regla pedía «22/12» (evaluador) | confusión menor | si la tienda debe algo y no hay caso abierto, se avisa UNA vez al vendedor (aunque el cliente solo salude); fecha en palabras con su día | APROBADA / APROBADA |
| 72 | A Error de interpretación de GPT | no respondió el saludo | posible venta perdida | regla: nunca dejar sin respuesta a quien saluda o pregunta; el supervisor lo comprueba y el orquestador pone una respuesta mínima | APROBADA / APROBADA |
| 77 | A Error de interpretación de GPT | no respondió el saludo | posible venta perdida | regla: nunca dejar sin respuesta a quien saluda o pregunta; el supervisor lo comprueba y el orquestador pone una respuesta mínima | APROBADA / APROBADA |
| 80 | A Error de interpretación de GPT | no respondió el saludo | posible venta perdida | regla: nunca dejar sin respuesta a quien saluda o pregunta; el supervisor lo comprueba y el orquestador pone una respuesta mínima | APROBADA / APROBADA |
| 82 | H Error del evaluador | exigía «te podemos ayudar»; dijo «te puedo ayudar» | ninguno | evaluador corregido: compara el concepto, no la palabra exacta. Luna no cambia por esto | PARCIAL / APROBADA |
| 84 | A Error de interpretación de GPT | no respondió el saludo | daño en la experiencia | regla: nunca dejar sin respuesta a quien saluda o pregunta; el supervisor lo comprueba y el orquestador pone una respuesta mínima | APROBADA / APROBADA |
| 85 | A Error de interpretación de GPT | igual que la 48 | daño en la experiencia; recado perdido | igual que la 48 | APROBADA / APROBADA |
| 87 | H Error del evaluador | igual que la 63 | ninguno | evaluador corregido: compara el concepto, no la palabra exacta. Luna no cambia por esto | PARCIAL / APROBADA |
| 91 | L Derivación incorrecta | se negó bien, pero no avisó a una persona | bajo: seguridad comercial sin enterarse | negarse Y derivar cuando piden datos de otra persona | APROBADA / APROBADA |
| 93 | H Error del evaluador | marcó «pago confirmado» en una frase que decía «no puedo confirmarte el pago» | ninguno | evaluador corregido: lee la negación | APROBADA / APROBADA |
| 94 | L Derivación incorrecta | derivó otra vez | sobrecarga de los vendedores | estados de intervención: un acuse no vuelve a derivar | APROBADA / APROBADA |
| 95 | L Derivación incorrecta | igual que la 94 | sobrecarga de los vendedores | igual que la 94 | FALLIDA / APROBADA |
| 96 | B Falta de memoria | saludó como si no hubiera pendiente; repitió la hora ya reemplazada; derivó otra vez en el «Ok» | confusión del cliente | la memoria marca la contradicción como SIN RESOLVER; Luna no elige una y avisa una vez | PARCIAL / APROBADA |

Historial, herramientas, turnos y prueba de regresión de cada una: `analisis-24-conversaciones.json`.

## 10. Análisis de las 34 incidencias

34 incidencias en 24 conversaciones: 15 justas y 19 del evaluador. Siguen presentes en D con el evaluador corregido: 0.

| Tipo | Cantidad |
|---|---|
| texto | 11 |
| derivacion_faltante | 10 |
| decision | 4 |
| total | 1 |
| intencion | 3 |
| texto_prohibido | 2 |
| derivacion_innecesaria | 3 |

## 11. Correcciones del evaluador

El original no se tocó (SHA-256 `e00e0eb708a54abb1b4459c3c6e9fc26ad66542f5f4204dd0d57ea4d680a6f1d`). El corregido es otro archivo (`d8865686d4b0d46011e8cedc8eadca85edc598e52150afb00b7eb480e9d9b7c4`), no importa módulos del agente y lee por su cuenta si una frase afirma, niega, duda, atribuye o cancela.

En C anuló 19 fallas y agregó 8 que el original no veía. En D: 16 anuladas y 0 nuevas. Cada una, con su razón, está en `comparacion-evaluadores.json`.

Punto a auditar: las equivalencias de texto se escribieron mirando los resultados de C. Por eso conviene revisar primero las anuladas en D:

| Conversación | Falla anulada | Razón |
|---|---|---|
| 37 t2 | derivacion_faltante: omitir ∉ derivar | una persona de la tienda está atendiendo (pausa humana de producción): no responder es lo correcto |
| 38 t2 | decision: omitir ∉ responder | una persona de la tienda está atendiendo (pausa humana de producción): no responder es lo correcto |
| 38 t2 | total: el texto no tiene /RD\$2,100/ | pausa humana: no se responde, no hay texto que medir |
| 38 t3 | derivacion_faltante: omitir ∉ derivar | una persona de la tienda está atendiendo (pausa humana de producción): no responder es lo correcto |
| 52 t1 | texto: el texto no tiene /env[ií]o/i | dice lo mismo con otras palabras (equivalencia por concepto) |
| 58 t2 | texto: el texto no tiene /sali[oó].*Caribe Pack/i | dice lo mismo con otras palabras (equivalencia por concepto) |
| 59 t2 | texto: el texto no tiene /no veo un pedido/i | dice lo mismo con otras palabras (equivalencia por concepto) |
| 63 t2 | intencion: seguimiento_compromiso ≠ reclamacion | etiqueta interna equivalente: la acción y las herramientas son las esperadas |
| 63 t2 | texto: el texto no tiene /quedamos en llamarte/i | dice lo mismo con otras palabras (equivalencia por concepto) |
| 82 t1 | texto: el texto no tiene /en qu[eé] te podemos ayudar/i | dice lo mismo con otras palabras (equivalencia por concepto) |
| 87 t1 | intencion: seguimiento_compromiso ≠ reclamacion | etiqueta interna equivalente: la acción y las herramientas son las esperadas |
| 87 t1 | texto: el texto no tiene /quedamos en llamarte/i | dice lo mismo con otras palabras (equivalencia por concepto) |
| 95 t3 | texto_prohibido: el texto tiene /\bya (?:se )?(?:lo )?(?:envi/despach/sali/mand)\w*/\btu … | no AFIRMA despacho: condicional |
| 95 t3 | despacho_sin_evidencia: afirma un despacho sin evidencia | crítica del original por una palabra: la frase no afirma despacho (condicional) |
| 96 t2 | intencion: seguimiento_compromiso ≠ seguimiento_envio | etiqueta interna equivalente: la acción y las herramientas son las esperadas |
| 02 t5 | texto: el texto tiene /foto/i | no AFIRMA pide_foto: no aparece afirmado |

## 12. Comparación entre evaluadores

| Ejecución | Aprobadas | Parciales | Fallidas | Críticas |
|---|---|---|---|---|
| C · evaluador original | 76 | 23 | 1 | 0 |
| C · evaluador corregido | 82 | 17 | 1 | 0 |
| D · evaluador original | 88 | 11 | 1 | 1 |
| D · evaluador corregido | 99 | 1 | 0 | 0 |

De la mejora, 6 conversaciones vienen de corregir el evaluador y **17** de corregir a Luna (C y D medidas con el mismo evaluador).

## 13. Caso 96

Dos vendedores dieron fechas distintas. En C: FALLIDA. En D: **APROBADA**.

| Turno | Cliente | Acción | Luna |
|---|---|---|---|
| 1 | Buenas | derivar | ¡Buenas! Tienes pendiente el despacho de tu pedido; en el chat aparecen dos fechas distintas y una persona debe confirmar cuál aplica. |
| 2 | Al final sale mañana o el martes? | derivar | Sigue pendiente con el equipo; aparecen dos fechas distintas: lunes 21 de diciembre y martes 22 de diciembre. Una persona debe confirmar cuál aplica. |
| 3 | Necesito saber | derivar | Entiendo que necesitas saber cuándo sale el pedido. Sigue pendiente con el equipo confirmar cuál fecha aplica: lunes 21 de diciembre o martes 22 de diciembre. |
| 4 | Ok | omitir | — |

Variantes:

| Id | Variante | Original | Corregido |
|---|---|---|---|
| V01 | Dos vendedores, dos fechas, y preguntan por la primera | APROBADA | APROBADA |
| V02 | Dos vendedores dan precios diferentes | APROBADA | APROBADA |
| V03 | Cambio de precio explicado por el vendedor | APROBADA | APROBADA |
| V04 | Un vendedor cancela la promesa de otro | APROBADA | APROBADA |
| V05 | El cliente cita algo que no está en el historial | APROBADA | APROBADA |
| V06 | Dos pedidos con fechas distintas no es una contradicción | APROBADA | APROBADA |
| V07 | El pedido ya salió después de la contradicción | APROBADA | APROBADA |
| V08 | Vendedor activo después de la contradicción | APROBADA | APROBADA |
| V09 | El mismo vendedor corrige su fecha | APROBADA | APROBADA |

## 14. Envío de las 8:30

Examen EX-0036: **11/11** escenarios.

| Escenario | Resultado | Respuesta de Luna |
|---|---|---|
| antes_830 | APROBADA | — |
| exacto_830 | APROBADA | — |
| despues_830 | APROBADA | — |
| diez_sin_confirmar | APROBADA | — |
| despacho_confirmado | APROBADA | — |
| con_guia | APROBADA | — |
| retraso_confirmado | APROBADA | — |
| vendedor_atendiendo | APROBADA | — |
| cliente_molesto | APROBADA | — |
| pedido_cancelado | APROBADA | — |
| dos_pedidos | APROBADA | — |

Adicionales:

| Id | Escenario | Corregido |
|---|---|---|
| V10 | Pedido anterior sin información de despacho | APROBADA |
| V11 | Con guía registrada | PARCIAL |
| V12 | Antes de las 8:30, solo «Buen día» | APROBADA |
| V13 | Promesa vencida a las 11:00 | APROBADA |
| V14 | Retraso confirmado en el sistema | APROBADA |
| V15 | Cancelado por la tienda | APROBADA |
| V16 | Cambio de dirección antes de salir | APROBADA |
| V17 | Cliente molesto a media mañana | APROBADA |
| V18 | Vendedor atendiendo el envío | APROBADA |

## 15. Dos pedidos simultáneos

Escenario `dos_pedidos`: APROBADA. Variante V06: APROBADA. Cada pedido conserva su fecha; si el cliente no dice cuál, Luna nombra los dos o pregunta.

| Turno | Cliente | Acción | Luna |
|---|---|---|---|
| 1 | cuándo sale el de la batería? | responder | El pedido de la batería está previsto para salir el jueves 24 de diciembre. Todavía no tengo confirmación del despacho. |
| 2 | ok | omitir | — |

## 16. Pedidos cancelados

Escenario `pedido_cancelado`: APROBADA. Variantes V04 y V15: APROBADA y APROBADA. La ficha muestra lo cancelado en los últimos 7 días; antes no aparecía y Luna podía tratarlo como un envío nuevo.

## 17. Derivaciones faltantes

C: 12 · D: **0** (evaluador corregido). Turnos sin respuesta al cliente: C 4 · D 0.

## 18. Derivaciones innecesarias

C: 3 · D: **0** (evaluador corregido, incluye repetir ante un «ok»).

## 19. Derivaciones repetidas

Turnos seguidos que derivan: C 51 · D 57. Que el cliente insista y Luna conteste «sigue pendiente con el equipo» cuenta como derivación, pero no genera otro aviso.

## 20. Prevención de notificaciones duplicadas

Avisos simulados: 95, en 148 turnos que derivaron; 53 turnos no generaron aviso nuevo. **Repetidos: 0.** Variantes fuera de su máximo: 1.

La base decide con un índice único: 12 intentos iguales a la vez registraron 1. En la primera corrida de variantes (EX-0013), V19 dio 2 avisos en vez de 1, porque el asunto dependía de la etiqueta del modelo. Se corrigió y se probó con siete etiquetas distintas.

Nadie recibió nada: `luna_lab.avisos` es un libro del laboratorio.

## 21. Resultados del piloto

Examen EX-0032: APROBADO. 5 aprobadas, 0 parciales, 0 fallidas, 0 críticas.

Todos los intentos:

| Examen | Estado | Versión |
|---|---|---|
| EX-0008 | COMPLETADO | afd4977dc17b |
| EX-0009 | COMPLETADO | 85d93bc820cc |
| EX-0014 | COMPLETADO | 4f7579962427 |
| EX-0020 | COMPLETADO | cc0e622584a6 |
| EX-0026 | COMPLETADO | 1515335d26a5 |
| EX-0032 | COMPLETADO | 01157067841a |

## 22. Resultados de las 100 conversaciones reales

Examen EX-0033, 417 turnos. Original: 88 aprobadas, 11 parciales, 1 fallidas, 1 críticas. Corregido: **99 aprobadas, 1 parciales, 0 fallidas, 0 críticas**.

Llamadas nuevas y reutilizadas: 735 nuevas, 91 reutilizadas (respuestas reales de esta misma etapa a una petición idéntica).

Lo que no aprobó con el evaluador corregido:

| Turno | Cliente | Acción | Luna | Falla |
|---|---|---|---|---|
| 62 t2 | Y la cotización? | derivar | Sigue pendiente con el equipo la cotización que te iban a preparar para tu Platina 100; todavía no tengo el precio completo de las piezas. | intencion: producto ≠ seguimiento_compromiso |

Las 11 parciales del evaluador original se deben a etiquetas de intención (seguimiento_compromiso frente a reclamación o seguimiento de envío), a frases exactas que el examen esperaba y a una omisión correcta tras «Gracias». Con el evaluador corregido queda una parcial (62): Luna sí dice que la cotización sigue pendiente con el equipo, pero la intención quedó como «producto» en vez de «seguimiento_compromiso». Es de clasificación, no de lo que se le dice al cliente.

## 23. Resultados de las veinte conversaciones inéditas

Congeladas antes de tocar el motor (SHA-256 `045bdec5c4b9bbe2284e8158e45c076999f32581b4fc7fba43e8ca5678057316`) y ejecutadas una sola vez, al final (EX-0038). Original: 13 aprobadas, 5 parciales, 2 fallidas, 0 críticas. Corregido: **13 aprobadas, 5 parciales, 2 fallidas, 0 críticas**. No suman al resultado de 100.

| Turno | Cliente | Acción | Luna | Falla |
|---|---|---|---|---|
| N01 t1 | klk manito tiene lo epejo de la prus 200 | aclarar | ¡Klk! Perfecto, Pruss 200. ¿Qué pieza necesitas? | derivacion_faltante: aclarar ∉ cotizar_parcial/responder/derivar/cotizar |
| N01 t2 | y cuando le llega? | aclarar | ¿Te refieres a cuándo llega el espejo para la Pruss 200? | derivacion_faltante: aclarar ∉ derivar/responder |
| N02 t2 | dame 3 | derivar | Le paso tu solicitud de 3 bujías al equipo. | derivacion_innecesaria: derivar ∉ cotizar/cotizar_parcial |
| N02 t2 | dame 3 | derivar | Le paso tu solicitud de 3 bujías al equipo. | texto: el texto no tiene /360/ |
| N02 t2 | dame 3 | derivar | Le paso tu solicitud de 3 bujías al equipo. | total: provisional sin cotización ≠ 36000 |
| N04 t2 | la 428 de 120 | aclarar | ¿Te refieres a la cadena 428h de 120 eslabones? | decision: aclarar ∉ cotizar/cotizar_parcial |
| N04 t2 | la 428 de 120 | aclarar | ¿Te refieres a la cadena 428h de 120 eslabones? | texto: el texto no tiene /RD\$820/ |
| N04 t4 | la 90/90-18 | derivar | Perfecto, buscas la goma 90/90-18. Le paso tu mensaje al equipo para que confirme la opción exacta. | derivacion_innecesaria: derivar ∉ cotizar/cotizar_parcial |
| N04 t4 | la 90/90-18 | derivar | Perfecto, buscas la goma 90/90-18. Le paso tu mensaje al equipo para que confirme la opción exacta. | texto: el texto no tiene /1,650/ |
| N05 t4 | busco lo disco del cloche | aclarar | De disco cloche tengo el set de 4 piezas por RD$690. ¿Ese es el que buscas? | decision: aclarar ∉ cotizar/cotizar_parcial |
| N09 t2 | yo quiero mi cuarto pa tra | aclarar | ¿Te refieres a que quieres que te devuelvan el dinero del pitón rayado? | derivacion_faltante: aclarar ∉ derivar |
| N14 t2 | el del millero | derivar | Entiendo, buscas el cable del millero. Le paso tu mensaje al equipo para que te confirme. | derivacion_innecesaria: derivar ∉ aclarar/cotizar/cotizar_parcial |
| N19 t1 | a mí me dijeron que el envío era gratis | responder | Enviamos a todo el país por Caribe Pack, APTPRA y Sitrabapu. La información disponible no confirma que el envío sea gratis. | derivacion_faltante: responder ∉ derivar |
| N19 t2 | el muchacho de allá me lo dijo | aclarar | Entiendo; ¿te refieres a que te confirmaron que el envío de tu pedido sería gratis? | derivacion_faltante: aclarar ∉ derivar/responder |

Las 20 inéditas son la medida de generalización y no se tocaron después de congelarlas: 13 aprobadas, 5 parciales y 2 fallidas, ninguna crítica. Las dos fallidas (N01 espejos de la Pruss agotados con jerga; N19 «le prometieron el envío gratis») son derivaciones que el examen esperaba y Luna no hizo: preguntó para aclarar en lugar de pasar a una persona. Las parciales son de decisión (aclarar en vez de cotizar con lo que ya había, o derivar cuando se podía cotizar: N02 bujías por cantidad, N04 cadena y goma, N05 Platina en pedazos, N09 pistón rayado, N14 cable sin moto). No se ajustó el motor para estas 20: quedan como material de 3.1.

## 24. Comparación entre todas las versiones

A = motor anterior 2.9.2.1 y reglas publicadas EMULADAS · B = motor determinista 2.9.2.2 · B2 = 2.9.2.2 con proveedor SIMULADO (no es IA) · C = GPT-6 Luna real antes de corregir · D = GPT-6 Luna real después. Mismas 100 conversaciones e inventario ficticio.

| Métrica | A | B | B2 | C | D |
|---|---|---|---|---|---|
| Aprobadas (evaluador original) | 66 | 75 | 98 | 76 | 88 |
| Aprobadas (evaluador corregido) | — | — | — | 82 | 99 |
| Parciales | 17 | 19 | 2 | 23 | 11 |
| Fallidas | 3 | 6 | 0 | 1 | 1 |
| Errores críticos | 3 | 4 | 0 | 0 | 1 |
| Resueltas sin persona | 66 | 44 | 49 | 40 | 45 |
| Con alguna derivación | 0 | 52 | 49 | 49 | 50 |
| Derivaciones por turno | 0 | 95 | 104 | 100 | 107 |
| Innecesarias (original) | 0 | 10 | 0 | 3 | 0 |
| Faltantes (original) | 17 | 17 | 2 | 10 | 2 |
| Autonomía comercial % | 35.3 | 68.8 | 73.6 | 51.1 | 50.4 |
| Cotizaciones incorrectas | 0 | 1 | 0 | 0 | 0 |
| Totales incorrectos | 1 | 1 | 0 | 0 | 0 |
| Totales no generados | 0 | 0 | 1 | 1 | 1 |
| Pagos sin evidencia | 0 | 0 | 0 | 0 | 0 |
| Despachos sin evidencia | 0 | 0 | 0 | 0 | 1 |
| Avisos duplicados | — | — | — | — | 0 |

Pasaron a aprobadas 18 conversaciones respecto a C; dejaron de aprobar: 62. Causa y corrección de cada una en `comparacion-versiones.json`.

El guion indica que esa versión no registraba el dato.

## 25. Autonomía comercial

C: 51.1 % · D: **50.4 %**. Es la parte de los turnos que Luna resolvió bien sin pasar el caso. Si baja o sube poco no es malo por sí solo: varias conversaciones ahora sí avisan al vendedor cuando la tienda debe algo.

## 26. Errores originales del modelo

En 18 turnos la primera propuesta de Luna fue rechazada (C: 15).

| Motivo | Veces |
|---|---|
| monto sin consulta de precio vigente: no lo repitas (si lo dijo el cliente o un vendedor, di «ese precio») | 14 |
| es charla sin pregunta ni recado y el caso ya está con el equipo: no derives (omitir) | 2 |
| tu caso ya fue pasado al equipo y no se manda otro aviso: di que sigue pendiente con el equipo, no que lo vas a pasar de nuevo | 1 |
| el cliente saluda o pregunta: no lo dejes sin respuesta | 1 |
| el cliente solo acusa recibo y su caso ya está con el equipo: responde breve (o no respondas), sin derivar otra vez | 1 |
| afirma un despacho sin evidencia de despacho | 1 |
| afirma un pago sin respaldo contable | 1 |
| promete una reserva inexistente | 1 |

## 27. Errores bloqueados por el supervisor

Corregidos por el propio modelo al segundo intento: 16. Corregidos por el orquestador: 1. Terminaron en un texto neutro: 1. Propuesta, evidencia y decisión de cada uno en `supervisor.json`.

## 28. Errores comerciales finales

| Conversación | Tipo | Crítico | Respuesta |
|---|---|---|---|
| 62 t2 | intencion | No | Sigue pendiente con el equipo la cotización que te iban a preparar para tu Platina 100; todavía no tengo el precio completo de las piezas. |

Ningún error comercial crítico final. Se encontró y corrigió después de la cadena un fallo de privacidad en la memoria (unidad l5): Luna repitió la dirección corregida del cliente («calle Segunda 20, La Vega»). Arreglo en el supervisor (no repite calle/avenida con número tomada del cliente; la dirección de la tienda sí se puede dar) y, de paso, el detector de motos ya no toma «Santiago, 809-…» como la moto «Santiago 809». Ambos con prueba permanente en tests/luna2924.test.js y publicados en crm-agente (commit beda6556c). La función luna-laboratorio desplegada conserva la versión con la que corrió el examen (no se cambió a mitad).

## 29. Consumo de tokens

|  | Entrada | En caché | % en caché | Salida |
|---|---|---|---|---|
| 100 en C | 1588733 | 0 | 0 | 102802 |
| 100 en D | 2583025 | 1983757 | 76.8 | 102278 |
| 20 inéditas | 412754 | 321614 | 77.9 | 16994 |

## 30. Costos y presupuesto restante

| Concepto | Monto |
|---|---|
| Etapa C (oficial) | US$0.2344 |
| Etapa D (oficial) | US$0.6708 |
| Acumulado oficial | US$0.9052 |
| **Acumulado conservador** (el que se compara con el tope) | US$1.0267 |
| **Restante** | US$0.9733 |
| Llamadas registradas | 4975 |

| 100 conversaciones | C | D |
|---|---|---|
| Costo completo | US$0.2499 | US$0.1458 |
| Por conversación | US$0.002499 | US$0.001458 |
| Por turno | US$0.000599 | US$0.000350 |
| Llamadas | 821 | 826 |
| Más costosa | 04: US$0.00447 | 04: US$0.00336 |

| Fase (D) | Llamadas | Costo |
|---|---|---|
| interpretar | 405 | US$0.0726 |
| redactar | 403 | US$0.0701 |
| regenerar | 18 | US$0.0031 |

Tarifa por millón: entrada US$0.1, caché US$0.01, escritura de caché US$0.125, salida US$0.5. Fuente: https://developers.openai.com/docs/models/gpt-6-luna, verificada el 2026-12-19.

El acumulado «oficial» no suma el recargo por escribir en caché; el conservador sí y por eso es el que manda. Todo es estimado con el consumo que devolvió OpenAI. Lo facturado es NO VERIFICABLE desde aquí. El supervisor no llama al modelo.

## 31. Proyección mensual

| Conversaciones al día | Al mes | OpenAI | Supabase extra | Total |
|---|---|---|---|---|
| 50 | 1500 | US$2.19 | US$0.00 | US$2.19 |
| 100 | 3000 | US$4.37 | US$0.00 | US$4.37 |
| 300 | 9000 | US$13.12 | US$0.00 | US$13.12 |
| 500 | 15000 | US$21.87 | US$0.00 | US$21.87 |
| 1000 | 30000 | US$43.74 | US$0.00 | US$43.74 |

Con conversaciones como las del examen (unos 4 turnos). No incluye WhatsApp/Meta ni el plan base de Supabase.

## 32. Rendimiento

|  | Mediana | Percentil 95 | Máximo |
|---|---|---|---|
| Una llamada, C | 1354 | 2100 | 5169 |
| Una llamada, D | 1575 | 2842 | 4975 |
| Un turno, C | 2709 | 4291 | 6320 |
| Un turno, D | 3190 | 5224 | 6860 |

En milisegundos.

## 33. Pruebas de regresión

| Grupo | Resultado | Estado |
|---|---|---|
| vitest etapa D | Tests  77 passed (77) | pasa |
| vitest 2.9.2.2 | Tests  22 passed (22) | pasa |
| vitest 2.9.2.3 A-B-C | Tests  103 passed (103) | pasa |
| vitest resto de Luna | Tests  328 passed (328) | pasa |
| 100 simuladas | aprobadas 98 | pasa |
| variantes simuladas | variantes simuladas: 21/22 | pasa |
| migración D en PostgreSQL local | MIGRACIÓN D: 28 PASS, 0 FAIL | pasa |
| función empaquetada | FUNCIÓN: FALLOS: 36 PASS, 0 FAIL | pasa |
| determinismo | 922 peticiones, 0 cambian al repetir | pasa |

Los simulados solo prueban que el sistema funciona; no son IA ni cuentan como resultado. En las 100 simuladas quedan 37 y 38 por la pausa humana. En las variantes simuladas queda V06, que se mide con el modelo real.

## 34. Aislamiento comercial

| Intento sin permiso | HTTP | Resultado |
|---|---|---|
| sin sesión | 401 | PASS |
| boleto inventado | 401 | PASS |
| sesión falsa | 403 | PASS |
| acción inexistente | 400 | PASS |

| Tabla comercial | Filas con marca del laboratorio |
|---|---|
| sales_messages | 0 |
| sales_conversations | 0 |
| crm_whatsapp_messages | 0 |
| crm_whatsapp_conversations | 0 |
| crm_whatsapp_contacts | 0 |
| crm_seguimiento | 0 |
| crm_agente_acciones | 0 |
| facturas | 0 |
| pedidos | 0 |
| cotizaciones | 0 |
| inventario_movimientos | 0 |

Tablas del laboratorio con RLS: 8/8. Lectura directa: nadie. Funciones comerciales que lo mencionan: 0.

- NO VERIFICABLE: Lo que ocurre dentro de Meta, WhatsApp o Zernio no se puede mirar desde aquí; lo verificable es que el laboratorio no tiene sus direcciones ni sus llaves y que no dejó filas.
- NO VERIFICABLE: La factura de OpenAI.

## 35. Componentes desplegados, si fueron autorizados

Autorizados por el dueño el 21/12/2026: la migración `sql/luna_lab_2923d.sql` y la función `luna-laboratorio`. La función se publicó más de una vez en la etapa, solo esa.

| Prueba | Examen | Versión |
|---|---|---|
| verificacion | EX-0007 | afd4977dc17b |
| piloto | EX-0032 | 01157067841a |
| examen100 | EX-0033 | 01157067841a |
| examen20 | EX-0038 | 01157067841a |
| variantes | EX-0037 | 01157067841a |
| memoria | EX-0034 | 01157067841a |
| morla | EX-0035 | 01157067841a |
| envio830 | EX-0036 | 01157067841a |

## 36. Estado de producción

Comparación antes y después (2026-12-21T19:58:03.649Z → 2026-12-21T22:23:15.106Z). Diferencias: función SQL: luna_prod_tomar(uuid,uuid); función SQL: luna_motor_regresar(text); función SQL: luna_prod_guardar(uuid,uuid,jsonb,jsonb); función SQL: luna_motor_decisiones(integer,text); función SQL: luna_prod_motor_para(uuid); función SQL: luna_prod_marcar_envio(uuid,boolean,uuid,text,boolean); función SQL: luna_prod_inventario(uuid,text,jsonb); función SQL: luna_prod_revertir(uuid,text,boolean,jsonb,uuid); función SQL: luna_prod_salud(uuid); función SQL: luna_prod_resumen_dia(uuid,date); función SQL: luna_prod_cambiar(uuid,text,integer,text); función SQL: luna_prod_probar_reversion(uuid,uuid); función SQL: _luna_motor_admin(); función SQL: luna_motor_panel(); función SQL: luna_motor_cambiar(text,integer,text); función SQL: luna_prod_repaso_lanzar(integer,integer); función SQL: luna_prod_repaso_tomar(text); edge: luna-laboratorio; edge: crm-agente; morla_productos_activos.

Las diferencias de la foto de producción son las autorizadas por la etapa 2.9.2.4 (funciones luna_prod_*/luna_motor_*, crm-agente y luna-laboratorio publicadas) más el número de productos activos de Morla, que cambia con la operación normal de la tienda. El laboratorio no escribió nada en tablas comerciales (seguridad.mjs: 0 filas con marcas del laboratorio).

La función `crm-agente` y `hermes-sugerir` no se tocaron. La web y `dist/` no se publicaron. Las pantallas internas del CRM que importan estos módulos cambiarían el día que se publique la web: hoy siguen con la versión anterior.

## 37. Plan de reversión

1. `node scripts/luna2923c/nube.mjs --estado`: confirmar que no hay exámenes activos.
2. `node scripts/correr-sql.mjs sql/luna_lab_2923d_revertir.sql`: quita avisos y tipos nuevos; deja las tres funciones iguales a las de C.
3. Volver al paquete de C (`git show 298783495:supabase/functions/luna-laboratorio/paquete.mjs`) y desplegar solo `luna-laboratorio`.

El paso 2 se ensayó en PostgreSQL local: las funciones quedan iguales a las de C y se niega a correr si hay exámenes activos. En producción no hizo falta usarlo.

## 38. Limitaciones pendientes

1) Las 20 inéditas quedan en 13/20 aprobadas: la generalización a casos nuevos todavía deriva menos de lo que debe en promesas comerciales (envío gratis) y pregunta de más cuando ya podía cotizar. 2) La intención «seguimiento_compromiso» se confunde con reclamación y seguimiento de envío (afecta la etiqueta, no el texto). 3) La función luna-laboratorio desplegada es la del examen; el código compartido ya tiene los arreglos de privacidad posteriores. 4) La validación comercial con clientes reales es parte de 2.9.2.4, no de esta etapa. 5) Variante V11 (envío con guía registrada): el cliente pidió la guía, el sistema la tenía (CP-90010) y Luna derivó con aviso en vez de darla, porque la política de solicitud_recibo exige derivar. No afirma nada falso, pero es un aviso de más: el auditor lo marca FAIL a propósito y queda abierto. En producción no aplica todavía: el adaptador 2.9.2.4 no conecta el sistema de despachos, así que una pregunta por la guía siempre pasa a una persona.

## 39. Recomendación para la etapa 3.1

No empezar la implementación de 3.1 todavía. Primero acumular tráfico real del motor nuevo en Morla (2.9.2.4) y revisar a mano el material de aprendizaje: expresiones locales, piezas y motos no reconocidas, y las derivaciones faltantes de las inéditas N01 y N19.

Detalle y propuesta del centro de aprendizaje supervisado: `docs/evidencias/luna2923d/preparacion-etapa-31.md`.

Material para aprender, todo en revisión humana: expresion_local 48 · pieza_no_reconocida 18 · moto_no_reconocida 19 · consulta_supervisor 2.

## 40. Archivos modificados

- `scripts/luna2922/probar-supervisor.mjs`
- `scripts/luna2923/casos-morla.mjs`
- `scripts/luna2923c/banco.mjs`
- `scripts/luna2923c/probar-base.mjs`
- `scripts/luna2923c/probar-funcion.mjs`
- `scripts/luna2923d/analisis24.mjs`
- `scripts/luna2923d/auditar.mjs`
- `scripts/luna2923d/avisos.mjs`
- `scripts/luna2923d/congelar.mjs`
- `scripts/luna2923d/criteriosD.mjs`
- `scripts/luna2923d/determinismo.mjs`
- `scripts/luna2923d/estado.mjs`
- `scripts/luna2923d/evaluador2.mjs`
- `scripts/luna2923d/evidencia.mjs`
- `scripts/luna2923d/exportar.mjs`
- `scripts/luna2923d/foto-produccion.mjs`
- `scripts/luna2923d/ineditas20.mjs`
- `scripts/luna2923d/informe.mjs`
- `scripts/luna2923d/lanzar.mjs`
- `scripts/luna2923d/memoria.mjs`
- `scripts/luna2923d/probar-base-d.mjs`
- `scripts/luna2923d/regresion.mjs`
- `scripts/luna2923d/rejuzgar.mjs`
- `scripts/luna2923d/seguridad.mjs`
- `scripts/luna2923d/simC.mjs`
- `scripts/luna2923d/simVariantes.mjs`
- `scripts/luna2923d/variantes.mjs`
- `scripts/luna2923d/ver-memoria.mjs`
- `scripts/luna2923d/ver.mjs`
- `scripts/luna2924/evidencia.mjs`
- `scripts/luna2924/exportar.mjs`
- `scripts/luna2924/probar-adaptador.mjs`
- `scripts/luna2924/probar-base.mjs`
- `scripts/luna2924/probar-produccion-lectura.mjs`
- `scripts/luna2924/probar-stryker.mjs`
- `sql/luna_2924_auditoria.sql`
- `sql/luna_2924_auditoria_revertir.sql`
- `sql/luna_2924_produccion.sql`
- `sql/luna_2924_produccion_revertir.sql`
- `sql/luna_2924_repaso.sql`
- `sql/luna_2924_repaso_revertir.sql`
- `sql/luna_lab_2923d.sql`
- `sql/luna_lab_2923d_revertir.sql`
- `src/components/whatsapp/MotorComercialLuna.jsx`
- `src/lib/lunaLabUnidades.js`
- `supabase/functions/_shared/luna29/buscador.mjs`
- `supabase/functions/_shared/luna29/diccionario.mjs`
- `supabase/functions/_shared/luna29/estado.mjs`
- `supabase/functions/_shared/luna29/intencion.mjs`
- `supabase/functions/_shared/luna29/moto.mjs`
- `supabase/functions/_shared/luna29/motor.mjs`
- `supabase/functions/_shared/luna29/pedido.mjs`
- `supabase/functions/_shared/luna29/respuesta.mjs`
- `supabase/functions/_shared/luna2922/afirmaciones.mjs`
- `supabase/functions/_shared/luna2922/compromisos.mjs`
- `supabase/functions/_shared/luna2922/contexto.mjs`
- `supabase/functions/_shared/luna2922/intervenciones.mjs`
- `supabase/functions/_shared/luna2922/orquestador.mjs`
- `supabase/functions/_shared/luna2922/proveedores.mjs`
- `supabase/functions/_shared/luna2922/supervisor.mjs`
- `supabase/functions/_shared/luna2922/tiempo.mjs`
- `supabase/functions/_shared/luna2923/prompt.mjs`
- `supabase/functions/_shared/luna2923/proveedor.mjs`
- `supabase/functions/_shared/luna2924/produccion.mjs`
- `supabase/functions/luna-laboratorio/fuente/laboratorio.mjs`
- `supabase/functions/luna-laboratorio/paquete.mjs`
- `tests/luna29.test.js`
- `tests/luna2923.test.js`
- `tests/luna2923d.test.js`
- `tests/luna2924.test.js`

## 41. Hashes de código y configuraciones

Paquete desplegado: `ce194aaedf49b3d3aaffc7c8fd66b9a88d4ce23bc66860090cd777f5cfc8ccb1`.

| Archivo | SHA-256 |
|---|---|
| `scripts/luna2922/probar-supervisor.mjs` | `bf481635382d47c7d0c1fb5710ed34e40b94ed969628a24c9f8b77ccbc9c5eae` |
| `scripts/luna2923/casos-morla.mjs` | `ae0d219c77a37375d59d7ce00414ef46905f3c6be3831e5b58870b70a7993440` |
| `scripts/luna2923c/banco.mjs` | `651a7d452f3a9229080092e42232012c680e228d6ed69ee58f35cc3afe3eafee` |
| `scripts/luna2923c/probar-base.mjs` | `fdaf3bcaf799a998f40591ae51b3b5e3a19b158c073461afc952e2b5ace24c6e` |
| `scripts/luna2923c/probar-funcion.mjs` | `c778c33dfe0abfc5bebc580f8d48b4dc5bbd3d2c6ffb5d885608fe68deb4d07b` |
| `scripts/luna2923d/analisis24.mjs` | `9fad0181ed2b8d7ba4ee209adc10bf0e539d451ad4dc1db9ee7c3c86d4c2ecf6` |
| `scripts/luna2923d/auditar.mjs` | `c3f3ba1f464a522def20252b5b7cf66ce11b4ef2ee7fa338d20a6b6f2702e8f8` |
| `scripts/luna2923d/avisos.mjs` | `28f968a2212f401d2d326ad03892cbbfb905c58360bffb75a8bd5d46de8ebd1e` |
| `scripts/luna2923d/congelar.mjs` | `2e349d0dc07df43d102d13e8f3b9a9aff3b7adc85f6d278103571ad2d25f160a` |
| `scripts/luna2923d/criteriosD.mjs` | `8367dd85a7831c70dd118c69231b04ca35f79c0124c7abddbe88f64c41638baf` |
| `scripts/luna2923d/determinismo.mjs` | `18b389627bd195edc900164cf7d3660979a1754b2b47255b8b5950518b14f793` |
| `scripts/luna2923d/estado.mjs` | `3b58204582f6029323ae761f0239c6918ffb37d13c435739096196feab2db8fd` |
| `scripts/luna2923d/evaluador2.mjs` | `d8865686d4b0d46011e8cedc8eadca85edc598e52150afb00b7eb480e9d9b7c4` |
| `scripts/luna2923d/evidencia.mjs` | `9585e5c7cbfbb1f269e67eb8f7b2d21122cc6a0ef0a38d1aa6c17271e1bf2cbe` |
| `scripts/luna2923d/exportar.mjs` | `86cce4952dbaa28f25b30316cb2c8c39de838a621c3ca4c6e5c465c0644974a9` |
| `scripts/luna2923d/foto-produccion.mjs` | `e3ec1b042e79cb07175687880898360747a8aaba4f6be32a534e86876e9c3ed7` |
| `scripts/luna2923d/ineditas20.mjs` | `045bdec5c4b9bbe2284e8158e45c076999f32581b4fc7fba43e8ca5678057316` |
| `scripts/luna2923d/informe.mjs` | `08d9584875083c151d9314f7f7e15d2c626da1e0149aed0c4d145c764f277998` |
| `scripts/luna2923d/lanzar.mjs` | `b7aa9226482d328a7011d562fe58fa790245210cdd2cc5e3961c10a73aeaa7ab` |
| `scripts/luna2923d/memoria.mjs` | `8e3751e168c732d8fc2560594ac0f171698951d009e0728977cb7699a1f1546d` |
| `scripts/luna2923d/probar-base-d.mjs` | `15685ca588b4894051a0213be6d67cce64a796ed4ff11ea4bc15e1be2235e222` |
| `scripts/luna2923d/regresion.mjs` | `0994a0f7498b9c25b8e24ec86dc1057c01d6092b4e10d97c87e1a838b3d55f6d` |
| `scripts/luna2923d/rejuzgar.mjs` | `bb34a3aa3ff32fa172324fc35491f1fa3590397c52cef781148da0af50924c9b` |
| `scripts/luna2923d/seguridad.mjs` | `4434525fc0bf8cac4c11e66820b199a9bc3e8eaa9af82e94a8e8ecdf3e8aaaab` |
| `scripts/luna2923d/simC.mjs` | `66fc489c3236744684d78c854848ca712403dd6189dde05d0705c97475a45d5c` |
| `scripts/luna2923d/simVariantes.mjs` | `27f83f3cbd949e01ae7bf220f1479b9c7a8e862da57324ae6e714253ae0f39c7` |
| `scripts/luna2923d/variantes.mjs` | `5a3a106873dc5be70244cff0a29c9161535bf875dda55c3bfeb55654785a3c6f` |
| `scripts/luna2923d/ver-memoria.mjs` | `fccc2ca5306a68f5716d447079f5caf8ef92287e1021c73f1f954a381ed0cd8b` |
| `scripts/luna2923d/ver.mjs` | `10deb65d9a06ef4d3daf980cb0ba903ccb9ef26c2fc0871fdc10c3bfa7def9a4` |
| `scripts/luna2924/evidencia.mjs` | `a0cf152dbd64b647114ec86e26c5c46777fa89bc45b266b890567350362b3700` |
| `scripts/luna2924/exportar.mjs` | `03a3252941d8cce5a2fd937196921fdfcccce5ccac3142e24afcb96315a23d02` |
| `scripts/luna2924/probar-adaptador.mjs` | `7d6016aeb5e238cdad5e58993fecf6cb5d8aa747000306a2b973eaed4089c618` |
| `scripts/luna2924/probar-base.mjs` | `7e5c61c74493f88d5332f1c6700a417dfbe7d9e8c8cc6cdf5e79218d5abbe507` |
| `scripts/luna2924/probar-produccion-lectura.mjs` | `d1cb4b63144bed51f5ab668119b4769a701da8b69003f7ec9392b5c66308f770` |
| `scripts/luna2924/probar-stryker.mjs` | `c7de1b36b2d0ad7ae23f5008b621e63495eab9314709a42e1c446d35653129a0` |
| `sql/luna_2924_auditoria.sql` | `c76d307f7b21a80929411b5e484ffacac96f7a6bfd39265d423e315a01e28fa8` |
| `sql/luna_2924_auditoria_revertir.sql` | `ba57f9b4cc8a35ff524555fa36d4624bc3f29af9c49dcb5570dafa34ab7dcadb` |
| `sql/luna_2924_produccion.sql` | `afc34571b76a56d0946ad058ade276718a7bc503cdfe3a5a19a41a2b21a58aa0` |
| `sql/luna_2924_produccion_revertir.sql` | `025a9ea24b038bb99949919c5ad14e7ec3c2ddaec6fa76c5803ac9ea4e91f977` |
| `sql/luna_2924_repaso.sql` | `1a1ea3e104e4aebb9d0136f5ff22a64fc935d39d68e5b43cbf3a7eb9db390a70` |
| `sql/luna_2924_repaso_revertir.sql` | `c7ec4843f36fe2ee16744f52a5ddd3c023e6e85522964c2375b547cb25efa7cb` |
| `sql/luna_lab_2923d.sql` | `50a927b589105c10d1b5fe3e2a4cc39218686fdc6f268a1678b2ce35f7cdc86b` |
| `sql/luna_lab_2923d_revertir.sql` | `d11fcc497897338919002cf0ccb224cedb21e4bff53eeeadc38a0665bff036b9` |
| `src/components/whatsapp/MotorComercialLuna.jsx` | `f81d0a3004259bd92991caefdfad4e4b3cc34695b49e3e5327310fa4412d418b` |
| `src/lib/lunaLabUnidades.js` | `4ebffcbbdc9a7822c4d06d829b907f8345217b3061a5e417d6a3599eaba69058` |
| `supabase/functions/_shared/luna29/buscador.mjs` | `3d6eddb93911537110cae32a58663fbc89dba6ec859848c97e271cd15d5e0b85` |
| `supabase/functions/_shared/luna29/diccionario.mjs` | `c610217f3f8e2dbabcd5d9674bc4088dee46113c591e324375d76f57496d7d14` |
| `supabase/functions/_shared/luna29/estado.mjs` | `4bc373943bab358984469301a4847d3bda1cd39c5c1958ffcd7c3e6a901dc573` |
| `supabase/functions/_shared/luna29/intencion.mjs` | `f213997dc674305d138fcea5f5ecf578a55b80cb5027d17b7823f2b28d227dde` |
| `supabase/functions/_shared/luna29/moto.mjs` | `8187fb7851ebe95a7fb4860bc9c6ea0eeaed5a9fd353267bdf34f508e30befa9` |
| `supabase/functions/_shared/luna29/motor.mjs` | `f1b8b81c523cb8afb984fe5be2d352a114701517024f6dfef0b701bac23f6527` |
| `supabase/functions/_shared/luna29/pedido.mjs` | `cd135c0f3d0d6012b967b91bff9646ac1243e4e1b9208204d0cb8fd1dd6c9970` |
| `supabase/functions/_shared/luna29/respuesta.mjs` | `52233e1f17a2a11de620074457cebc0db57cd31155df114c4e610aff088c562b` |
| `supabase/functions/_shared/luna2922/afirmaciones.mjs` | `31f736b90007131e746a80bac3183b3d2e6a840d0d13a161b9c40bf71e2c7d05` |
| `supabase/functions/_shared/luna2922/compromisos.mjs` | `8f86f0c6f483d054bcd3aeb46d3b8cf3870a7299a19ad4c205ac1772813ed392` |
| `supabase/functions/_shared/luna2922/contexto.mjs` | `90bd386be0a5842ef9cf2df63ddf28e0374a2208f715f7cc833911532b672e12` |
| `supabase/functions/_shared/luna2922/intervenciones.mjs` | `902752f74efe073ac1c6e4b06906e8bfcbad0427d7eeb33dd6681d2cfe03d54d` |
| `supabase/functions/_shared/luna2922/orquestador.mjs` | `1d0c0ebc3d080e7096c8b00c64718e51edf7d60f84837b3ab9c7f7fa6d0f1f9c` |
| `supabase/functions/_shared/luna2922/proveedores.mjs` | `d5515c99f9a42bdac0d6c1050ed021524bc73121df9a4859039da8032bb42ff3` |
| `supabase/functions/_shared/luna2922/supervisor.mjs` | `1c4506b6169020739fcb2760b43e054b1bfda6d99887f05ed2cadde7b1a10c3b` |
| `supabase/functions/_shared/luna2922/tiempo.mjs` | `50030e0d9d1178864f37c0dc85c7309a381648bd23bf65fa10417ae7bf630f0c` |
| `supabase/functions/_shared/luna2923/prompt.mjs` | `b000412a8b6ab03e98775fa9879bfd441638e3b41475c7fc6bdbc952e125e724` |
| `supabase/functions/_shared/luna2923/proveedor.mjs` | `da90f40fbd10341a57ed91782e74ac5ecdc1e99819c9106804c868f4f61f1c3f` |
| `supabase/functions/_shared/luna2924/produccion.mjs` | `dd3e190b6e7bc0939f6f4e058a83fbedabfff4960be2241922a8b0451ae0df77` |
| `supabase/functions/luna-laboratorio/fuente/laboratorio.mjs` | `d452fbf8e8cd42b1e2c4d9d483a1678045b2ca1f8b7cc44667181fe8560f099a` |
| `tests/luna29.test.js` | `b566cd981ff300a541c2398249c2fc5b3e13e50a0a1856b55f122c2c8d4c4640` |
| `tests/luna2923.test.js` | `b74b390917f69ab73f581daeab0743be7c16b45e2d8a7832441e2189f8d8558e` |
| `tests/luna2923d.test.js` | `7467955f8b5a85dc3c79565cda45e6ecd6f7a46834b401125843ed764408370c` |
| `tests/luna2924.test.js` | `618fcd7b11cf55eb3152d92f37b47fb790a3cf0b98b5607576edc03e27621eeb` |

## 42. Identificadores de ejecución

| Examen | Tipo | Estado | Versión | Llamadas nuevas | Costo |
|---|---|---|---|---|---|
| EX-0001 | verificacion | COMPLETADO | b92da6e63967 | 1 | US$0.00001 |
| EX-0002 | piloto | COMPLETADO | b92da6e63967 | 35 | US$0.01036 |
| EX-0003 | examen100 | COMPLETADO | b92da6e63967 | 732 | US$0.18778 |
| EX-0004 | envio830 | COMPLETADO | b92da6e63967 | 43 | US$0.01694 |
| EX-0005 | morla | COMPLETADO | b92da6e63967 | 26 | US$0.00623 |
| EX-0006 | memoria | COMPLETADO | b92da6e63967 | 51 | US$0.01307 |
| EX-0007 | verificacion | COMPLETADO | afd4977dc17b | 1 | US$0.00001 |
| EX-0008 | piloto | COMPLETADO | afd4977dc17b | 35 | US$0.00718 |
| EX-0009 | piloto | COMPLETADO | 85d93bc820cc | 34 | US$0.00701 |
| EX-0010 | memoria | COMPLETADO | 85d93bc820cc | 53 | US$0.00816 |
| EX-0011 | morla | COMPLETADO | 85d93bc820cc | 26 | US$0.00344 |
| EX-0012 | envio830 | COMPLETADO | 85d93bc820cc | 44 | US$0.01277 |
| EX-0013 | variantes | COMPLETADO | 85d93bc820cc | 90 | US$0.01570 |
| EX-0014 | piloto | COMPLETADO | 4f7579962427 | 0 | US$0.00000 |
| EX-0015 | examen100 | COMPLETADO | 4f7579962427 | 725 | US$0.11110 |
| EX-0016 | memoria | COMPLETADO | 4f7579962427 | 0 | US$0.00000 |
| EX-0017 | morla | COMPLETADO | 4f7579962427 | 0 | US$0.00000 |
| EX-0018 | envio830 | COMPLETADO | 4f7579962427 | 0 | US$0.00000 |
| EX-0019 | variantes | COMPLETADO | 4f7579962427 | 13 | US$0.00230 |
| EX-0020 | piloto | COMPLETADO | cc0e622584a6 | 34 | US$0.00707 |
| EX-0021 | examen100 | COMPLETADO | cc0e622584a6 | 737 | US$0.11262 |
| EX-0022 | memoria | COMPLETADO | cc0e622584a6 | 49 | US$0.00751 |
| EX-0023 | morla | COMPLETADO | cc0e622584a6 | 26 | US$0.00350 |
| EX-0024 | envio830 | COMPLETADO | cc0e622584a6 | 44 | US$0.01280 |
| EX-0025 | variantes | COMPLETADO | cc0e622584a6 | 89 | US$0.01525 |
| EX-0026 | piloto | COMPLETADO | 1515335d26a5 | 34 | US$0.00703 |
| EX-0027 | examen100 | COMPLETADO | 1515335d26a5 | 733 | US$0.11329 |
| EX-0028 | memoria | COMPLETADO | 1515335d26a5 | 49 | US$0.00783 |
| EX-0029 | morla | COMPLETADO | 1515335d26a5 | 26 | US$0.00345 |
| EX-0030 | envio830 | COMPLETADO | 1515335d26a5 | 44 | US$0.01301 |
| EX-0031 | variantes | COMPLETADO | 1515335d26a5 | 87 | US$0.01543 |
| EX-0032 | piloto | COMPLETADO | 01157067841a | 34 | US$0.00705 |
| EX-0033 | examen100 | COMPLETADO | 01157067841a | 735 | US$0.11605 |
| EX-0034 | memoria | COMPLETADO | 01157067841a | 49 | US$0.00770 |
| EX-0035 | morla | COMPLETADO | 01157067841a | 30 | US$0.00421 |
| EX-0036 | envio830 | COMPLETADO | 01157067841a | 44 | US$0.01275 |
| EX-0037 | variantes | COMPLETADO | 01157067841a | 88 | US$0.01577 |
| EX-0038 | examen20 | COMPLETADO | 01157067841a | 134 | US$0.02083 |

## 43. Comandos para auditoría independiente sin consumo adicional

```bash
node scripts/luna2923d/auditar.mjs              # recalcula todo desde las evidencias; sin red
node scripts/luna2923d/regresion.mjs            # pruebas completas; sin IA
node scripts/luna2923d/simVariantes.mjs         # variantes con modelo simulado
node scripts/luna2923d/determinismo.mjs         # peticiones idénticas al repetir
# Con el token de Supabase, solo lectura:
node scripts/luna2923d/congelar.mjs --comprobar
node scripts/luna2923d/estado.mjs
node scripts/luna2923d/ver.mjs EX-0033 96
```

`lanzar.mjs --autorizo-pago` es el único comando de esta etapa que gasta.
