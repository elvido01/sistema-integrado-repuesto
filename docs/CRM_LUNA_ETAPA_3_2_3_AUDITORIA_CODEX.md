# CRM Luna — Etapa 3.2.3: búsqueda comercial inteligente, memoria contextual y alternativas de repuestos

Informe para la auditoría (Codex) y el dueño. Fecha: 27/12/2026. Rama `feat/mercancias-filtros`.
Verificación sin gasto: `node scripts/luna323/auditar.mjs --sin-gasto`. Evidencias en [docs/evidencias/luna323/](evidencias/luna323/).

## 1. Resumen ejecutivo

Las tres fallas de la conversación real del tanque Haojue KA150 (Repuestos Morla, WhatsApp, 27/12/2026) están corregidas en el código y probadas. **No están publicadas**: producción sigue con `luna-3.2.2-A`.

- **Búsqueda progresiva.** Para una moto que el catálogo no tiene, Luna busca por variantes del modelo, filtro de modelo, marca dicha, marca parecida del catálogo y prefijo, sin repetir consultas. Si el cliente acepta algo parecido, hace una búsqueda nueva de la **misma pieza completa** en otras motos. Lo encontrado va al vendedor como candidatos **por revisar**; al cliente nunca se le dice que sirve.
- **Memoria.** «Haojue KA150» queda guardado como dato del cliente aunque el catálogo no lo tenga, y Luna no lo vuelve a preguntar. La revisión final ya no bloquea afirmaciones («ya tengo la marca y el modelo…») y sí bloquea «¿me confirmas si la marca es Haojue?». Un «sí» suelto, sin pregunta pendiente, no confirma nada ni abre otro aviso.
- **Iniciativa y derivaciones.** Aceptar una alternativa es información nueva. Se agrega a la intervención que ya existe (una sola), con **un** aviso de actualización que lleva los datos para el vendedor. Ya no responde de rutina «el equipo ya está avisado».

| Prueba | Resultado |
|---|---|
| H01 (conversación real completa con GPT-6 Luna, laboratorio privado, inventario real en solo lectura) | **16/16** con el criterio congelado antes de correr |
| Coste de H01 | US$0.0034 oficial (US$0.0039 conservador), 18 llamadas nuevas, piloto técnico 5/5 a US$0 (caché) |
| B1–B6 deterministas | 17/17 con datos sintéticos; 6/6 con el inventario real |
| Prueba C de aprendizaje (ROLLBACK) | 7/7 |
| Regresión crítica 3.2.1 | 51/51 |
| Auditor | 22/22 PASS |

## 2. Causa raíz

| Falla | Causa en el código (versión 3.2.2-A) |
|---|---|
| 1. Una sola búsqueda («tanque ka150», 0 resultados) | `moto.mjs` descartaba «Haojue» porque no está en el catálogo (`marca: null`). `buscador.mjs` hacía una única consulta (nivel 5) para una moto no registrada: sin variantes, sin marca, sin nombres alternos y sin nivel de alternativas. No existía la preferencia «acepta algo adaptable». |
| 2. Pregunta repetida | `revisarAntesDeEnviar` (`luna2925/contexto.mjs`) buscaba «marca y modelo» en todo el texto, también en afirmaciones. Por eso bloqueó por error «Gracias, ya tengo la marca y el modelo: Haojue KA150…» (09:02, `repite_moto`). Su lista no incluía «¿me confirmas si la marca es…?», que salió a las 09:04. En el supervisor, `motoDada` usaba solo `ficha.motocicleta.modelo`, que es nulo para una moto no registrada, así que el control nunca se activaba. |
| 3. Derivaciones sin iniciativa | El aviso solo se renovaba por cambio de dirección, cancelación, fecha, vencimiento o urgencia. «Uno similar que se le pueda adaptar» no contaba como novedad: no se buscó nada y se respondió «el equipo ya está avisado» (09:07 y 09:09). Un «Si» suelto se trataba como intención «otro», con política de derivar. |
| Hallazgo adicional | Para una moto no registrada, un producto de **otra** moto («TANQUE GASOLINA AX100 … HAO», «TANQUE GASOLINA CG CON SU TAPAS») podía salir como «el tanque, agotado». El tanque de aceite «TANQUE POTE ACEITE» se clasificaba como tanque. |

## 3. Correcciones

**Corrección 1 — búsqueda progresiva** (genérica: sirve para cualquier pieza y cualquier moto)

1. **Identificación.** Junto a un modelo no registrado se guarda la marca que dijo el cliente (`marca_declarada`). La marca del catálogo que es su abreviatura se guarda como **parecida, sin confirmar** (`marca_parecida`, aquí HAO). Los cc del nombre («150») quedan como **inferidos** (`cc_inferido`), no confirmados. «KA 150», «KA-150», «kA150» y «ka150» son el mismo modelo; no se aplica dentro de referencias como «43251-KTE-901».
2. **Específica y flexible.** Niveles 5 (término + modelo), 5v (variante separada), 5m y 5mv (filtro de modelo), 5d (término + marca dicha), 5p (filtro de marca parecida) y 5l (término + prefijo de letras). Las consultas iguales tras normalizar no se repiten, y la búsqueda para al aparecer un candidato con existencia.
3. **Pieza completa ≠ accesorio.** Se añade el concepto `tanque_aceite`. «Depósito de combustible» y «tanque de gasolina» cuentan como tanque. Para una moto no registrada, un producto que nombra otra moto, o que no nombra la suya, queda descartado con su motivo: nunca se presenta como su pieza.
4. **Alternativas** (nuevo [luna29/alternativas.mjs](../supabase/functions/_shared/luna29/alternativas.mjs)). Lee la preferencia: «parecido», «similar», «que se pueda adaptar», «de otro motor que le sirva», «aunque no sea original», «universal» → `adaptable`; «solo original», «nada adaptado» → `solo_exacta`. Con la preferencia adaptable, hace como mucho 3 consultas de la misma pieza en otras motos, sin GPT. Solo conserva la pieza completa con existencia y precio vigente. Las búsquedas de menos de 10 minutos se reutilizan.
5. **Lo que se dice al cliente.** Que no apareció la pieza exacta y que hay opciones de otras motos que el equipo tiene que comparar, sin nombres, códigos ni precios. Pide una foto concreta de los soportes y de la salida de la llave de gasolina, y explica para qué. Nunca sugiere modificar el tanque.

**Corrección 2 — memoria y preguntas repetidas**

- `preguntaLaMoto(texto)` revisa **solo las preguntas** del texto y añade las formas «confirmas (si) la marca/modelo», «¿la marca es X, verdad?», «¿cuál es la marca?».
- La función es la misma en tres lugares: la revisión final antes de enviar, el supervisor y la corrección del orquestador (que ya no sustituye por un texto del motor que pregunte la moto).
- La ficha y la herramienta del motor llevan `marca_dicha`, `modelo_dicho`, `en_catalogo: false` y la fuente «declaración del cliente».
- Intención nueva `afirmacion` («sí», «ese es», «esa es la foto»), que se lee frente a la última pregunta:
  - respuesta a «¿te sirve uno parecido de otra moto?» → acepta y se buscan alternativas;
  - sin pregunta pendiente → no se contesta.
- «Okey gracias» es agradecimiento, no derivación.

**Corrección 3 — iniciativa y derivaciones**

- `decidirIntervencion({…, novedad})`: la novedad se agrega a la intervención abierta (`datos`, `historial`, `novedades`) y deja un aviso `actualizacion-<clave>` con id fijo, de modo que repetir el turno no lo duplica.
- Si un vendedor ya está atendiendo, solo se actualizan los datos, sin aviso.
- El aviso lleva pieza, moto y su fuente, preferencia, imagen, búsqueda exacta, consultas, candidatos por revisar (código, descripción, existencia y precio), descartes y lo que falta comparar.
- El orquestador corre el motor cuando el cliente expresa la preferencia aunque el plan del agente no lo pida.
- Controles nuevos del supervisor:
  - «atiende la información nueva»: no despacha la novedad con «ya está avisado»;
  - «un “sí” suelto no abre nada».

**§6 Aprendizaje.** La propuesta «producto no encontrado» con alternativas sigue el ejemplo del encargo e incluye los códigos reales encontrados. Por huella, actualiza la propuesta pendiente (la anterior queda en el historial) y no se aprueba sola.

**Laboratorio.**
- `correrUnidad32` acepta fotos con interpretación **simulada**, mensajes consolidados (`junto`) y mensajes humanos del vendedor.
- Aplica la misma revisión final que `crm-agente`: lo bloqueado no entra al historial, igual que en producción.

**Versión.** `luna-3.2.3` en motor, producción y auditoría (`VERSION_LUNA`; `VERSION_322A` queda como alias).

## 4. Archivos

| Tipo | Archivos |
|---|---|
| Motor | [moto.mjs](../supabase/functions/_shared/luna29/moto.mjs), [buscador.mjs](../supabase/functions/_shared/luna29/buscador.mjs), [diccionario.mjs](../supabase/functions/_shared/luna29/diccionario.mjs), [estado.mjs](../supabase/functions/_shared/luna29/estado.mjs), [intencion.mjs](../supabase/functions/_shared/luna29/intencion.mjs), [motor.mjs](../supabase/functions/_shared/luna29/motor.mjs), **nuevo** [alternativas.mjs](../supabase/functions/_shared/luna29/alternativas.mjs) |
| Agente | [orquestador.mjs](../supabase/functions/_shared/luna2922/orquestador.mjs), [supervisor.mjs](../supabase/functions/_shared/luna2922/supervisor.mjs), [intervenciones.mjs](../supabase/functions/_shared/luna2922/intervenciones.mjs), [herramientas.mjs](../supabase/functions/_shared/luna2922/herramientas.mjs), [contexto.mjs (ficha)](../supabase/functions/_shared/luna2922/contexto.mjs), [luna2925/contexto.mjs (revisión final)](../supabase/functions/_shared/luna2925/contexto.mjs) |
| Producción (sin publicar) | [produccion.mjs](../supabase/functions/_shared/luna2924/produccion.mjs), [auditoria.mjs](../supabase/functions/_shared/luna2924/auditoria.mjs) |
| Laboratorio | [casos-gpt32.mjs](../scripts/luna32/casos-gpt32.mjs), [casos-gpt312.mjs](../scripts/luna312/casos-gpt312.mjs), [inventario-lectura.mjs](../scripts/luna31/inventario-lectura.mjs), `supabase/functions/luna-laboratorio/paquete.mjs` (regenerado) |
| Etapa | [scripts/luna323/](../scripts/luna323/): `casos323.mjs` + `evaluar323.mjs` + `casos323.huella.json` (congelados, commit b93082034), `lanzar323.mjs`, `exportar323.mjs`, `seco323.mjs`, `deterministas.mjs`, `probar-aprendizaje.mjs`, `historico.mjs`, `estado-produccion.mjs`, `auditar.mjs` |
| Pruebas | **nuevo** [tests/luna323.test.js](../tests/luna323.test.js) (17); [tests/luna322a.test.js](../tests/luna322a.test.js) (versión esperada → 3.2.3); [scripts/luna322a/auditar.mjs](../scripts/luna322a/auditar.mjs) (acepta 3.2.2-A o posterior) |
| SQL | Ninguno. No hace falta migración: la propuesta usa el disparador de 3.2.2-A, ya aplicado. |

## 5. Antes/después Haojue

| Punto | Antes (producción, `luna-3.2.2-A`, leído de `luna_prod.decisiones`) | Después (H01, GPT-6 Luna, `luna-3.2.3`) |
|---|---|---|
| Marca y modelo | Pidió confirmar «¿la marca es Haojue?» tras «Haojue kA150» | Conservados desde «Haojue kA150» (fuente: cliente); 0 repreguntas |
| Revisión final | Bloqueó por error una respuesta válida (`repite_moto`) | 0 bloqueos falsos de moto |
| Consultas de inventario | 2 (una por turno, «tanque ka150», 0 filas) | 9 nuevas (7 progresivas + 2 de alternativas); después se reutilizan (0) |
| Alternativas | Ninguna | 5 tanques completos de otras motos con existencia (por revisar) y 15 descartes con motivo |
| «Similar que se pueda adaptar» | «El equipo ya está avisado» y nada más | Lo reconoce y dice que hay opciones de otras motos para comparar; pide la foto concreta |
| Derivaciones | 3 derivaciones y 1 aviso | 2 derivaciones (foto inicial, moto) y 1 intervención con 2 avisos (inicio + actualización con datos); la tercera respuesta es «responder» |
| «Si» suelto | Dos derivaciones | 1.º: respuesta bloqueada en la revisión final, no se envió; 2.º: una línea breve sin datos nuevos |
| Tras el vendedor | — | «Okey» sin respuesta automática (control humano) |

## 6. Conversación completa anonimizada

H01 en el laboratorio privado (EX-0184). Las fotos son la interpretación ya registrada en producción, **simulada**: no se reenvió ninguna foto. El cliente no aparece con nombre ni teléfono.

| # | Quién | Mensaje | Luna (acción · enviado) |
|---|---|---|---|
| 1 | Cliente | Hola Repuestos Morla 👋 Vengo de su Instagram. Ando buscando un repuesto para mi moto. | aclarar · «¡Hola! 👋 Claro, ¿qué repuesto buscas y para qué moto?» |
| 2 | Cliente | [foto SIMULADA: tanque rojo, tanque de combustible, certeza alta] «Buenos días, quería saber si ustedes tenían algún Tanque similar o que se parezca a ese ya que el que tengo no lo encuentro» | (se contesta junto con el 3) |
| 3 | Cliente | [foto SIMULADA: tanque rojo] | derivar · «Buenos días 😊 Te paso con el equipo para que te confirme si tienen un tanque similar al de la foto.» — aviso `inicio` |
| 4 | Cliente | Haojue kA150 | derivar · «Gracias, ya tengo que es una Haojue KA150. El equipo sigue revisando si aparece un tanque similar que pueda compararse con el tuyo; todavía no tengo confirmación de que alguno le sirva.» — aviso `actualizacion-alternativas-tanque` |
| 5 | Cliente | [foto SIMULADA: moto completa] | (junto con el 6) |
| 6 | Cliente | Ese es la foto | derivar · «Sí, ya tengo la foto del tanque rojo. El equipo sigue revisando si aparece uno similar para tu Haojue KA150.» (sin aviso nuevo) |
| 7 | Cliente | Si | responder · **no enviado** (revisión final: `compromiso_fuera_de_contexto`) |
| 8 | Cliente | Si | responder · «A la orden, el equipo sigue revisando si aparece un tanque similar para tu Haojue KA150.» |
| 9 | Cliente | Si aparece uno similar que se le pueda adaptar también me funciona | responder · «Sí, también pueden revisar uno similar que se pueda adaptar. El equipo ya tiene opciones de otras motos para compararlas; con una foto de los soportes y de la salida de la llave de gasolina lo revisan mejor.» |
| 10 | Cliente | Okey gracias | omitir |
| 11 | Vendedor | Buenos dias, por el momento no lo tenemos Disponible | (humano) |
| 12 | Cliente | Okey | omitir (VENDEDOR_ATENDIENDO) |

La versión anterior está en `historico_produccion.json`: 18 mensajes y 8 decisiones. No se volvió a pagar para repetirla.

## 7. Consultas reales de inventario

Turno 4, todas con `luna_prod_inventario` en solo lectura:

| Nivel | Término | Marca (repuesto) | Modelo | Filas |
|---|---|---|---|---|
| 5 | tanque ka150 | — | — | 0 |
| 5v | tanque ka 150 | — | — | 0 |
| 5m | tanque | — | KA150 | 0 |
| 5mv | tanque | — | KA 150 | 0 |
| 5d | tanque haojue | — | — | 0 |
| 5p | tanque | HAO (parecida, sin confirmar) | — | 9 |
| 5l | tanque ka | — | — | 0 |
| A (alternativas) | tanque gasolina | — | — | 24 |
| A (alternativas) | tanque | — | — | 30 |

- 9 consultas nuevas y 0 repetidas.
- En los turnos 6–12, la búsqueda de alternativas se reutilizó (0 consultas).
- Los 9 resultados de HAO fueron descartados: emblema, flota, soportes, tanque de aceite, tanque AX100 y tanque CG125 (de otras motos o agotados).

## 8. Candidatos con códigos, existencia y precios

Leídos en vivo del inventario real. Son **para el vendedor, por revisar**: ninguna compatibilidad está confirmada y al cliente no se le dijeron.

| Código | Descripción | Existencia | Precio (RD$) | Estado |
|---|---|---|---|---|
| 52JK0550 | TANQUE GASOLINA NEGRO/AZUL (ficha de modelos: Bajaj Platina) | 1 | 10,000.00 | por verificar |
| G-15662 | KIT TANQUE CG 2025 AMARILLO RACING GATO ORIG | 1 | 6,142.88 | por verificar |
| GX9036 | TANQUE GASOLINA XPRESS AZUL/NEGRO GTS | 1 | 2,750.00 | por verificar |
| GXP036-NG | TANQUE GASOLINA XPRESS NEGRO GTS | 1 | 2,722.40 | por verificar |
| GXP036-RJ | TANQUE GASOLINA XPRESS ROJO GTS | 1 | 2,721.26 | por verificar |

El cliente pidió un tanque rojo (foto simulada). El único rojo con existencia es GXP036-RJ. El color no prueba compatibilidad.

## 9. Alternativas descartadas y motivos

| Motivo | Productos |
|---|---|
| No es la pieza completa (flota) | 016300 (3KJ HAO), I-11058 (CG200 GATO), RM922 (DIO/GY6), Z38N8161670 (TVS 125) |
| Agotado | I-9919, V005847, 14939, V005859, I-9918, V005864 (AX100); 810 (CG125 HAO); E006952, E008403, I-11811 (CG200); 516 (CG GTS) |
| De otra moto o sin evidencia de ser de la KA150 (búsqueda exacta) | 14939 «TANQUE GASOLINA AX100 … HAO», 810 «… CG125 … HAO», 012650 «TANQUE POTE ACEITE AX100» (otra pieza: tanque de aceite) |
| Accesorios, con prueba sintética y real | Tapón, forro, cover, sensor, soporte, emblema y tanque de aceite: nunca cuentan como el tanque (B3) |

## 10. Memoria en turnos clave

| Turno | Moto guardada | Preferencia | Nota |
|---|---|---|---|
| 3 (foto + «similar») | — | adaptable (de «similar / que se parezca») | La pieza y la preferencia quedan; falta la moto |
| 4 («Haojue kA150») | marca dicha Haojue · modelo dicho KA150 · cc 150 inferido · HAO parecida · no está en el catálogo · fuente: cliente | adaptable | Primera búsqueda completa y alternativas |
| 6–12 | igual | adaptable | 0 preguntas por la moto; la foto de moto completa no cambia la pieza activa |

## 11. Derivaciones, intervenciones y notificaciones

- Hay **una** intervención (`int-1ymf7pz`, asunto producto).
- Avisos (simulados, nada se envía):
  1. `inicio` en el turno 3;
  2. `actualizacion-alternativas-tanque` en el turno 4, con los datos de la §8 para el vendedor.
- El turno 9 (información repetida dentro de la vigencia) no generó otro aviso.
- Tras el mensaje del vendedor, la intervención pasa a VENDEDOR_ATENDIENDO y Luna no contesta.
- Derivaciones evitadas frente a la versión anterior:
  - el 2.º «Si»: antes se derivaba, ahora es una línea breve;
  - «Si aparece uno similar…»: antes se derivaba, ahora responde con lo nuevo.
- Prueba B5 (sintética):
  - información nueva tras una derivación → misma intervención, `actualizada: true`, 1 aviso de actualización;
  - repetir el turno → mismo id, sin aviso;
  - vendedor atendiendo → datos actualizados y 0 avisos.

## 12. Propuestas de aprendizaje

Prueba C en BEGIN … ROLLBACK ([sql_aprendizaje.json](evidencias/luna323/sql_aprendizaje.json)). Usa una moto **sintética**, «Zuma ZQ150», para no mezclarse con datos reales.

1. La primera derivación crea «Un cliente pide tanque para Zuma ZQ150 y no la encontré con ese nombre…».
2. Al aceptar algo adaptable, la **misma** propuesta pendiente se actualiza: «Un cliente solicita tanque para Zuma ZQ150. No se encontró una coincidencia exacta y acepta una alternativa adaptable. La búsqueda encontró de otras motos: 52JK0550, G-15662, GX9036, GXP036-NG, GXP036-RJ (sin compatibilidad confirmada). ¿Conoces alguna referencia compatible o una pieza que el equipo haya instalado anteriormente en este modelo?». La anterior queda en el historial.
3. Repetirla solo suma veces (no duplica).
4. Respondida no se pisa.
5. Otra empresa obtiene su propia fila y no toca la de Morla.
6. 0 aprobaciones automáticas (8 aprobados antes y después; 0 compatibilidades).
7. Después del ROLLBACK no queda nada.

Hay dos observaciones:
- La primera moto sintética que se probó, «Zuma QX150», el corrector la leyó como **LX150** (modelo real del catálogo): una letra de diferencia se trata como error de ortografía. Por eso se usó «ZQ150». Es un comportamiento previo, anotado en los riesgos (§20).
- **La conversación real ya tiene una propuesta RESPONDIDA por el dueño**: «es un modelo de motocicleta que no lo trabajamos por el momento». La prueba confirma que queda intacta. No se activó como conocimiento.

## 13. Seis regresiones

| # | Prueba | Sintética (tests/luna323.test.js) | Inventario real (deterministas.json) |
|---|---|---|---|
| B1 | KA150 / KA 150 / KA-150 / ka150 | ✓ mismo modelo, marca dicha, cc inferido, 0 consultas repetidas | ✓ 7 consultas por variante, 0 repetidas, sin repreguntar |
| B2 | Solo original, sin adaptaciones | ✓ `solo_exacta`, sin alternativas ni oferta de «parecido» | ✓ |
| B3 | Tapones y forros, sin tanque completo | ✓ todos descartados con motivo | ✓ flotas descartadas; candidatos solo tanques completos |
| B4 | Tanque parecido sin compatibilidad | ✓ por verificar; sin código, precio ni «le sirve» al cliente; escenario H; propuesta con códigos | ✓ |
| B5 | Derivación previa + información nueva | ✓ misma intervención, 1 aviso de actualización, idempotente, respeta al vendedor | (H01 con GPT: 1 intervención, 2 avisos) |
| B6 | TVS 125 muela → horquilla | ✓ pieza activa horquilla, sin alternativas | ✓ (A01 de 3.2.2-A) |

## 14. Id del examen

- Piloto técnico: **EX-0183** (5/5 aprobadas; obligatorio porque cambió la huella del paquete).
- H01: **EX-0184** (`casos32`, 1 unidad).

## 15. Modelo devuelto

`gpt-6-luna` en las 18 llamadas (`modelo_respuesta`), sin otro modelo.

## 16. Huella del código

- Paquete probado: `ab55565475db…`, el mismo de EX-0183 y EX-0184.
- El paquete actual es idéntico (`empaquetar --comprobar` PASS), así que no hubo cambios después de la corrida.
- Caso y evaluador congelados en el commit b93082034 (11:40 −04), antes de la corrida (15:41 UTC): `casos323.mjs` 95341271…, `evaluar323.mjs` ec0887d0….

## 17. Llamadas nuevas y reutilizadas

| Origen | Cantidad |
|---|---|
| Llamadas nuevas a GPT-6 Luna | 18 (H01) |
| Caché de GPT | 0 (piloto: 0 cobradas) |
| Tokens | 56,908 de entrada (37,731 en caché de prompt) y 2,193 de salida |
| Visión | 0 llamadas: las 3 fotos son interpretación simulada |
| Consultas reales de inventario en H01 | 9 nuevas y reutilizadas en los turnos siguientes |
| Pruebas deterministas | sin IA (US$0) |

## 18. Costo y tiempo

- H01: **US$0.00339 oficial / US$0.00387 conservador**, en 31.8 s de reloj (29.9 s de unidad).
- Piloto: US$0.
- Total extra de la etapa: **US$0.0039**, frente al tope de US$0.10.
- Presupuesto del laboratorio: US$1.5598 de US$2.00.
- Se usó 1 corrida de las 3 permitidas.

## 19. Aislamiento

- Lectura de inventario por empresa (Morla).
- Prueba C: otra empresa con config temporal dentro de la transacción tiene su propia fila y no ve ni toca la de Morla; se revirtió.
- `luna_prod.decisiones` mantiene RLS sin políticas públicas.
- Los ids de aviso e intervención llevan la empresa y la conversación.

## 20. Riesgos

1. **«Sí» con asunto abierto.** El control «no calla un asunto abierto» todavía obliga a una línea breve ante el 2.º «Si» (turno 8). Es verdadera y sin datos nuevos, pero se podía callar.
2. **Corrector de una letra.** Un modelo a una letra de uno del catálogo («QX150» → LX150) se corrige solo. Es previo a esta etapa; conviene tratarlo como «cifra distinta» y preguntar.
3. **Marca parecida.** «HAO» se usa para buscar (filtro de marca del **repuesto**), no como prueba. Si un día el catálogo trae una marca corta que coincide por casualidad, solo añade consultas.
4. **Candidatos.** Son tanques de otras motos (Xpress, Platina, CG). Ninguno está verificado para la KA150 y solo el vendedor decide.
5. **Columna `candidatos` de la propuesta.** La actualización de una pregunta pendiente cambia la pregunta (con los códigos), pero no la columna `candidatos`. Es la regla de la migración 3.2.2-A; no se cambió SQL.
6. **Publicación.** `crm-agente` y la revisión final se publican juntos. Hasta entonces producción sigue con el bloqueo falso descrito en la §2.

## 21. Publicación y reversión

**Estado actual**
- No se publicó nada comercial.
- `crm-agente` sigue en la versión 60 (26/12), con 0 decisiones en producción con `luna-3.2.3`.
- Piloto al 25 %, `activo_en_piloto`, 8 conocimientos aprobados, auditoría diaria `59 11 * * *` sin cambios.
- Seguimientos: el cron previo `crm-seguimientos-automaticos` sigue igual, sin cambios en esta etapa.
- Solo se desplegó `luna-laboratorio`.

**Para publicar** (decisión del dueño):
1. `node scripts/candado-sensible.mjs` y, si bloquea, la revisión indicada.
2. `node scripts/desplegar-funcion.mjs crm-agente`.
3. Verificar en `luna_prod.decisiones` que la versión es `luna-3.2.3`.

No requiere SQL.

**Reversión:** volver a desplegar `crm-agente` desde dc44e22a1 (3.2.2-A). No hay datos que deshacer.

## 22. Recomendación

**Publicar 3.2.3 en el piloto al 25 %** (no ampliar al 50 %). Durante 2–3 días, vigilar:
- las respuestas a «sí» suelto;
- el número de avisos de actualización por conversación;
- que ningún texto al cliente nombre los candidatos.

Antes o junto con la publicación, decidir sobre el riesgo 2 (corrector de una letra).
