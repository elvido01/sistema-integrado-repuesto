# Luna 2.9.1 + 2.9.2 — Comprensión comercial y buscador universal de repuestos

Informe de aceptación para la auditoría independiente de Codex.
Empresa piloto: Repuestos Morla · Rama: `feat/mercancias-filtros` · Fecha: 18/12/2026.

> **Nada de esta etapa está publicado.** No se desplegó la web ni ninguna Edge Function, no se aplicó SQL en producción, no se envió ningún mensaje y no se escribió nada en producción. Las lecturas del inventario real se hicieron en transacciones `READ ONLY`.

---

## 1. Resumen ejecutivo

Luna tenía dos problemas de fondo:

- **Preguntaba la moto sin necesidad.** «¿De qué moto es? Dime la marca y el modelo (por ejemplo, Platina 125)…» salió 22 veces en Morla en 90 días. En 17 de ellas sobraba: el cliente ya había dicho la moto, pedía una llamada, avisaba que pasaba a retirar, era un asunto personal, etc.
- **No encontraba lo que Ventas sí encuentra.** El agente busca con `mcp_buscar_piezas` una sola frase con todas las palabras y recibe 8 resultados. Con un pedido de seis piezas, esos 8 lugares se llenan de guardalodos y caretas, y los espejos, la mica y el pedal nunca aparecen.

Se construyó un **motor comercial compartido** en [supabase/functions/_shared/luna29/](../supabase/functions/_shared/luna29/). Hace lo siguiente:

- Entiende la intención (32 intenciones, cada una con su política).
- Guarda un estado comercial por conversación: moto actual y anteriores, lista de piezas, precios informados y compromisos.
- Normaliza el lenguaje dominicano con un diccionario configurable por empresa.
- Descompone pedidos de varias piezas.
- Busca **cada pieza por separado** con la misma función que Ventas (`get_productos_paginados`), en 9 niveles progresivos.
- Arma cotizaciones parciales en centavos, con un supervisor que exige evidencia por producto.

El motor es determinista: **0 llamadas de IA y costo US$0 por turno**.

El laboratorio privado ahora usa **el mismo motor** que usará el agente; solo cambia la fuente de datos. Tiene tres modalidades: inventario ficticio, inventario real en solo lectura y atención real, esta última **desactivada**.

Resultados verificables:

| | Resultado |
|---|---|
| Caso Loncin Pruss 200 con el inventario **real** (solo lectura) | 6 artículos bien separados. Guardalodo RD$1,485 + careta RD$658.49 = **subtotal provisional RD$2,143.49**. Espejos y mica agotados; pedal **no encontrado**. **0 diferencias** con la referencia de Codex |
| 22 preguntas rígidas reales (anonimizadas) | Innecesarias **17 → 1**. Las 5 necesarias se siguen haciendo, ahora con una pregunta específica |
| 20 casos comerciales obligatorios (inventario ficticio) | **20/20** |
| Suite del motor (vitest, red bloqueada) | **132/132** (130 nuevas + las 2 del laboratorio de Codex) |
| Paridad del inventario ficticio con la función real de Ventas (PostgreSQL aislado) | **79/79** |
| Migración SQL en banco aislado | **25/25** |
| Auditoría rápida `--sin-produccion` | **25 PASS · 0 FAIL · 1 NO VERIFICABLE** |
| Auditoría rápida `--solo-lectura` (inventario real de Morla, READ ONLY) | **31 PASS · 0 FAIL**: escritura rechazada, Loncin sin diferencias, 20 casos con invariantes comerciales, 22 preguntas rígidas y estado de producción intacto |
| Examen de 200 (A = lote guardado de GPT-6 Luna, B = motor sin IA) | Con respuesta 124 → 169 · derivadas 76 → 31 · preguntas de moto 61 → 33 · llamadas de IA 632 → 0. **La corrección necesita revisión humana** (§16) |
| Errores comerciales en las pruebas | 0 (precios inventados, existencias falsas, totales con agotados, fuga entre empresas) |
| Mensajes reales enviados / escrituras en producción | **0 / 0** |

---

## 2. Diagnóstico del buscador anterior

| Pregunta | Respuesta con evidencia |
|---|---|
| 1. ¿Qué buscador usa Ventas? | `public.get_productos_paginados(p_limit, p_offset, p_search_term, p_marca_filter, p_modelo_filter, p_include_zero_stock, p_tipo_filter)`, llamado desde [ProductSearchModal.jsx:228](../src/components/ventas/ProductSearchModal.jsx#L228). Copia leída de producción: [scripts/luna2912/sql/buscador_ventas_produccion.sql](../scripts/luna2912/sql/buscador_ventas_produccion.sql) |
| 2. ¿Qué buscador usa Luna? | La herramienta `buscar_piezas` → `public.mcp_buscar_piezas(p_texto, p_limite)` ([motoflow-mcp/tools.ts:17](../supabase/functions/motoflow-mcp/tools.ts#L17)), además de `piezas_por_moto`, `ver_pieza`, `motos_disponibles` y `enlace_tienda` ([agenteRespuesta.mjs:12](../supabase/functions/_shared/agenteRespuesta.mjs#L12)) |
| 3. Diferencias | Ventas exige **todas** las palabras y filtra marca y modelo por separado. Luna acepta **cualquier** palabra, ordena por rareza (tf-idf) y devuelve **8** (máximo 25). Ver §3 |
| 4. Filtro de marca | `ma.nombre ILIKE '%'||p_marca_filter||'%'`. **Es la marca del REPUESTO, no la de la moto.** Con «marca: loncin» se pierden repuestos de otra marca que sí son de la Pruss: el MILLERO LX200-GY3 PRUSS es marca RHYNO |
| 5. Filtro de modelo | `EXISTS (unnest(p.modelos_ids) → modelos.nombre ILIKE '%x%') OR medida ILIKE '%x%'`. No mira `modelo_id` ni la descripción |
| 6. Modelos de un producto | `modelos_ids uuid[]` → `get_nombres_modelos()` (nombres separados por coma, en orden). La tabla `modelos` de Morla (227 filas) incluye nombres que no son motos: CARETA, PUÑO, UNIVERSAL, LONCIN, RACING… |
| 7. Existencia | `SUM(inventario_movimientos.cantidad)` por producto. En Morla hay **188 productos con existencia negativa** (lectura del 18/12) |
| 8. Precio final | Ventas usa la presentación con `afecta_ft`, si no la primera, y si no hay ninguna `productos.precio` ([VentasPage.jsx:1063](../src/pages/VentasPage.jsx#L1063)). El precio ya trae el ITBIS incluido: la base se calcula con `/ (1 + itbis)` ([useVentas.js:185](../src/hooks/useVentas.js#L185)). Luna usa `productos.precio`. **Hoy coinciden en los 5,789 productos activos de Morla (0 diferencias)**, pero nada lo garantiza |
| 9. Presentaciones | 29 productos tienen varias y 1,785 no tienen ninguna. `get_productos_paginados` devuelve las presentaciones **sin** `afecta_ft`: para escoger la correcta hay que leer la tabla |
| 10. Productos agotados | Ventas los muestra con `p_include_zero_stock = true`. Luna oculta la cantidad al modelo ([agenteRespuesta.mjs:15](../supabase/functions/_shared/agenteRespuesta.mjs#L15)) y deja al modelo decidir si dice «agotado» |
| 11. Equivalentes | Ventas: `sugerir_equivalentes_disponibles(p_producto_id)` cuando la existencia es 0 ([VentasPage.jsx:323](../src/pages/VentasPage.jsx#L323)). Luna no los consulta |
| 12. Límites | Ventas: páginas de `PAGE_LIMIT`. Luna: 8 por defecto, 25 como máximo, más 4 del almacén viejo |
| 13. Términos descartados | `_buscador_palabras` (Ventas) y `_hermes_palabras` (Luna) quitan muletillas y saludos («de, la, el, hola, precio, cuánto, tiene…»). Luna además exige palabras de 3 letras o más, y **recorta las de 5 o más que terminan en «s»**: «atrás» → «atra» |
| 14. Luna obtiene 0 cuando Ventas encuentra | Ver §4 |
| 15. Reglas que interrumpen la búsqueda | En [hermes-sugerir/index.ts:206-234](../supabase/functions/hermes-sugerir/index.ts#L206-L234), antes de que el modelo busque: `modeloPendiente`, `preguntaFoto`/`pedirOtraFoto`, `faltaModelo`, `faltaPieza`, `piezaGenerica`, `promo_previa.falta === 'modelo'` → `PREGUNTA_MOTO`, y `respuestaFija` (saludos, horario, envío, ubicación) |
| 16. Lo que pierde entre mensajes | No hay estado estructurado. Cada turno vuelve a derivar todo de los últimos 8 mensajes más la memoria. `faltaModelo` busca la moto con una lista fija de expresiones regulares ([agenteRespuesta.mjs:464](../supabase/functions/_shared/agenteRespuesta.mjs#L464)) sobre ese texto. `mirarFoto` usa los 2 últimos mensajes del cliente recortados a 400 caracteres. No guarda la lista de piezas ni los precios que dio una persona |
| 17. Herramientas que usa GPT-6 Luna | Las 5 de `HERRAMIENTAS_CLIENTE`. En el lote 2.6.3 del examen hizo **632 llamadas al modelo en 200 casos** (3.2 por caso) |

## 3. Diferencias entre Ventas y Luna

| | Ventas (`get_productos_paginados`) | Luna (`mcp_buscar_piezas`) | Motor 2.9 |
|---|---|---|---|
| Palabras | TODAS deben aparecer | Basta UNA (tf-idf) | Una búsqueda por pieza, con el buscador de Ventas |
| Marca / modelo | Filtros aparte | Mezclados en el texto | Aparte; la marca de la moto es preferencia, no candado |
| Límite | Paginado | 8 (máx. 25) | 50 por consulta, por pieza |
| Precio | Presentación `afecta_ft` | `productos.precio` | Igual que Ventas |
| Existencia | Suma de movimientos | `get_stock_actual` | Suma de movimientos; negativo = 0 |
| Sinónimos y ortografía | No | Sí (`busqueda_sinonimos`, similitud) | Diccionario por empresa más niveles 3 y 4 |
| Escrituras | Ninguna (STABLE) | `registrar_busqueda` (escribe) | Ninguna |

## 4. Causas de las búsquedas sin resultados

Experimento en solo lectura (18/12) con las palabras que ve Luna para el caso Loncin (`_hermes_palabras`):

- `loncing`, `pru`, `guarda`, `lodo`, `atra`, `mica`, `foco`, `alante`, `derecha`, `blanco`, `cotizar`, `gustaria`, `pieza`…
- Los 8 primeros resultados de `_hermes_buscar_en` fueron: 2 caretas, 5 guardalodos y una «CARETA DELANTERA BAJA CON FOCO LED GTS».
- Entre los guardalodos salieron un «GUARDALODO DEL. AZUL C-50» y un «GUARDALODO TRASERO COLA».
- **Ni los espejos, ni la mica ni el pedal entran en los 8.** El modelo concluye «no hay».

Causas:

1. Todas las piezas van en una sola consulta con 8 lugares.
2. Las palabras de relleno del pedido («cotizar», «gustaria», «parte») cuentan para la búsqueda.
3. «guarda lodo» se separa en dos palabras.
4. La marca y el modelo de la moto compiten como palabras sueltas.
5. El catálogo no dice «mica» para el direccional trasero: lo llama «FAROL DIRECCIONAL TRASERO DERECHO».

## 5. Causas de las respuestas rígidas

La frase sale del código, antes de que el modelo lea nada:

- `faltaModelo` en [agenteRespuesta.mjs:494-503](../supabase/functions/_shared/agenteRespuesta.mjs#L494-L503).
- `PREGUNTA_MOTO` en [hermes-sugerir/index.ts:893](../supabase/functions/hermes-sugerir/index.ts#L893), cuando `promo_previa.falta === 'modelo'`.

Por qué fallaba:

- Reconoce la moto con una **lista fija** de expresiones regulares. «loncing 200 pru», «ronco 200 xtremo», «super gato 200», «x1000» y «r6 250» no están en la lista.
- No mira la intención: «Llámame», «Mañana paso a buscar eso» o «Quiero pintar la máquina» no son pedidos de pieza.
- Una moto dicha en el mensaje siguiente («De gato 300») no cuenta.

Además, el filtro determinista solo reproduce 3 de las 22 preguntas rígidas. Las demás salieron de otras rutas: promoción, modelo pendiente y el propio GPT-6 Luna, que la repitió 61 veces en el lote de 200 del examen.

## 6. Arquitectura implementada

```
mensaje ─► texto.mjs / diccionario.mjs (normalizar)
        ─► moto.mjs (marcas y modelos de la empresa)  ─► intencion.mjs (32 intenciones + política)
        ─► pedido.mjs (piezas y dimensiones)           ─► estado.mjs (memoria comercial)
        ─► buscador.mjs (por pieza, 9 niveles, fuente inyectada) ─► cotizacion.mjs (centavos, estados)
        ─► respuesta.mjs (texto) ─► supervisor.mjs (evidencia por línea) ─► decisión + texto + traza
```

- Punto de entrada: `atenderTurno()` en [motor.mjs:80](../supabase/functions/_shared/luna29/motor.mjs#L80). No envía mensajes, no escribe y no llama a la IA. Devuelve la decisión, el texto propuesto, la evidencia, la traza y el estado nuevo.
- **Fuente** inyectada, con la misma interfaz en las tres modalidades: `buscar`, `presentaciones`, `equivalentes` y `suplidor`.
  - Ficticia: [inventarioFicticio.mjs](../supabase/functions/_shared/luna29/inventarioFicticio.mjs).
  - Real del laboratorio: [src/lib/lunaFuenteVentas.js](../src/lib/lunaFuenteVentas.js).
  - Real de los scripts: [scripts/luna2912/lecturaMorla.mjs](../scripts/luna2912/lecturaMorla.mjs).
  - Del agente futuro: [agente.mjs](../supabase/functions/_shared/luna29/agente.mjs).
- Las reglas de seguridad comercial están separadas de las conversacionales:
  - Conversación: `intencion.mjs` y `motor.mjs`.
  - Seguridad: `buscador.mjs` (`evaluarCandidato`), `cotizacion.mjs` y `supervisor.mjs`.

## 7. Memoria contextual

[estado.mjs](../supabase/functions/_shared/luna29/estado.mjs) guarda:

- Moto actual: marca, modelo, cc, año, estado (`confirmada`, `probable`, `solo_marca`, `no_registrada` o `ambigua`) y evidencias.
- Motos anteriores.
- Piezas, con cantidad, color, lado, posición, medida, versión, complemento y «sin»/«con».
- Resultado consultado, con su hora; descartados; cotizaciones; precios informados por una persona.
- Compromisos, última intervención humana, fotos, intención, cierre, pendientes y cambios.

Reglas:

- **Cada pieza queda atada a su moto** (`moto_id`). En «Ahora para una CG 200 necesito la cadena», la cadena va a la CG200; el pistón y las juntas siguen con la Platina 100 y no se cotizan con la CG.
- Lo pedido antes de decir la moto se asigna a la primera moto que se nombra.
- Una contradicción (color, lado) se resuelve con el último mensaje y queda registrada en `cambios`.
- Un precio o una existencia guardados **vencen a los 10 minutos** (`VIGENCIA_MS`). Toda cotización vuelve a consultar.
- Antes de responder, se relee cada precio que va en el texto, sin caché ([motor.mjs `verificarFinal`](../supabase/functions/_shared/luna29/motor.mjs)).
- Si el estado se reconstruye desde el historial, no se hacen consultas.
- Persistencia futura: `luna_estado_comercial` con compare-and-set de la versión (§19).

## 8. Diccionario dominicano

[diccionario.mjs:23](../supabase/functions/_shared/luna29/diccionario.mjs#L23) trae **42 entradas base**. Cada una tiene expresión, interpretación, ámbito, tipo, confianza, «ambiguo», fuente y estado. También hay **60 conceptos de pieza**, con los términos que usa el catálogo real; los conteos de palabras en Morla están en §14.

- **Se aplican solas** (confianza ≥ 0.85 y no ambiguas): loncing → loncin, prus → pruss, guarda lodo/barro → guardalodo, swiche/suiche → switch, cabezal → culata, cien → 100…
- **Solo se anotan como «posible»** y no se reemplazan: pitón → pistón, calibre → caliper, seyo → sello, anilla, millero, mica, foco, careta, palanca de freno.
- **«resbalón»** tiene confianza baja: se aclara **antes** de dar precios.
- **La empresa agrega, corrige o desactiva** entradas (`luna_diccionario`). Solo cuentan las aprobadas, y las suyas mandan sobre las de la base (`unirDiccionario`).
- Las motos **no** salen de una lista fija: salen de las 129 marcas y 227 modelos de la empresa.
  - Se descartan los nombres que son piezas o palabras genéricas.
  - Las palabras de la calle que también son modelos («me **dio**», «la **star**») solo cuentan con «la/una/mi/de…» delante.
  - Una moto nombrada pero no registrada («x1000 250», «ronco 200») se usa para buscar por descripción y no se le vuelve a preguntar al cliente.

## 9. Interpretación de pedidos múltiples

[pedido.mjs:66](../supabase/functions/_shared/luna29/pedido.mjs#L66) `descomponerPedido`. Es determinista: **0 llamadas de IA por pieza**.

- Con el texto real del caso Loncin produce: **Guardalodo delantero blanco · Careta sin foco · Mica trasera derecha · Espejo derecho · Espejo izquierdo · Pedal de freno trasero**.
- «la parte de atrás» funciona como encabezado: solo da posición a las piezas que la llevan, nunca a la careta anterior ni a los espejos.
- «los dos espejos» y «ambas aletas» se convierten en derecho + izquierdo. «las dos válvulas» o «2 pistones» se convierten en cantidad 2.
- «sin el foco» y «con todo y base» son modificadores, no piezas.
- Complementos: «junta **de culata**», «tensor **de cadenita**», «sello válvula», «aleta tanque», «switch **de luz**».
- Las comas separan piezas.
- «las piezas del cloche» es un pedido vago: se pregunta cuáles.
- Operaciones sobre la lista anterior: «quítame las franjas», «la derecha solamente», «la quiero negra», «déjame solo las otras», «agrégame…», «dame el precio de todo junto».

## 10. Cotizaciones parciales

[cotizacion.mjs](../supabase/functions/_shared/luna29/cotizacion.mjs) maneja **11 estados**: disponible, pendiente de variante, agotado, existencia insuficiente, otra ubicación, suplidor confirmado, posible alternativa, sin precio válido, no encontrado, requiere aclaración y requiere revisión.

- Todo el dinero va en **centavos enteros**: 148500 + 65849 = 214349.
- El **subtotal confirmado** solo incluye lo disponible. El **provisional** suma además lo pendiente de variante y la parte disponible de lo insuficiente.
- No se suma el ITBIS dos veces (ya va incluido), no se usa el costo, y la existencia negativa cuenta como 0.
- Las cantidades de existencia **no se dicen** (regla del dueño). Si falta, se dice «no tengo las 2 que pides; puedo confirmarte 1».
- **Precios sin centavos (regla 16):** el agente publicado redondea los precios del mensaje desde el 28/11. El motor respeta esa regla por defecto (`sinCentavos: true`; el laboratorio la tiene como casilla). El ejemplo del encargo usa centavos (RD$658.49). Las cifras exactas siempre quedan en la evidencia, y el supervisor acepta las dos formas. **El dueño decide cuál queda.**

## 11. Controles comerciales

**`evaluarCandidato`** ([buscador.mjs:60](../supabase/functions/_shared/luna29/buscador.mjs#L60)) rechaza la pieza si:

- Es otra pieza. Se lee por el núcleo más largo de la descripción: «FAROL DIRECCIONAL» no es «FAROL», «CABLE MILLERO» no es el millero, y «GOMITA PEDAL FRENO» o «PEDAL ENCENDIDO» no son el pedal de freno.
- Lleva otro complemento.
- Tiene posición, lado, color, medida o cilindraje distintos, incluso abreviados («PLATINA 125», «PLAT 125»).
- Trae lo que el cliente pidió «sin».

Si la moto no está verificada, la pieza queda como **posible alternativa** y no se cotiza.

**El supervisor** ([supervisor.mjs:37](../supabase/functions/_shared/luna29/supervisor.mjs#L37)) revisa el **texto final**. Cada monto debe salir de una línea con evidencia: misma empresa, consulta de hace menos de 10 minutos, existencia > 0, compatibilidad verificada e importe correcto. También acepta el subtotal, que recalcula él mismo.

- Si una línea falla y se puede separar, **retira solo esa línea** y vuelve a redactar (cotización parcial).
- Bloquea el mensaje si encuentra un descuento, una reserva, una fecha de entrega, una cantidad en existencia, un suplidor sin respaldo o una gestión no registrada.

**Reglas por intención:**

- La política de cada intención decide si se busca y si se puede preguntar la moto.
- Lo económico y las quejas van primero; una mezcla de venta y reclamo se pasa a una persona sin cotizar.
- Un compromiso previo de un vendedor no se contradice.
- Sin moto, no se cotiza una pieza que depende de ella.

## 12. Integración con el laboratorio privado

[src/components/whatsapp/LunaPrivada.jsx](../src/components/whatsapp/LunaPrivada.jsx) (ya montado por Codex en [CrmAgentePage.jsx](../src/pages/CrmAgentePage.jsx), solo para owner/admin):

- **Modalidad 1:** inventario ficticio en memoria, sin red.
- **Modalidad 2:** inventario real en solo lectura, con las funciones de Ventas y la sesión del administrador. Comprueba la empresa activa antes de cada turno.
- **Modalidad 3:** atención real. **Botón desactivado.**
- **«Ver cómo buscó Luna»** muestra:
  - A. Mensaje original.
  - B. Interpretación.
  - C. Normalización.
  - D. Filtros por nivel.
  - E. Resultados, con los descartes y su motivo.
  - F. Decisión.
  - G. Supervisor.
  - H. Rendimiento por fase.
  - No se pide ni se guarda razonamiento interno del modelo: el motor no usa uno.
- **9 botones de corrección** que llaman a `luna29_proponer`. **Ninguna corrección se aplica sin aprobación.** Sin la migración, la propuesta queda en la sesión y se avisa.
- Se conserva lo de Codex: fotos locales por hash, «Cargar pedido Loncin» y «Borrar sesión». `pedidoLuna.mjs` y sus 2 pruebas siguen intactos.
- El simulador anterior (GPT-6 Luna, con costo) **solo se llama si el administrador lo pide** («Comparar con el simulador anterior»).
- Compilación verificada en una carpeta temporal. `dist/` no se tocó.

## 13. Comparación de resultados (A = publicado, B = motor 2.9)

**22 preguntas rígidas reales**, anonimizadas en [preguntasRigidas.mjs](../scripts/luna2912/preguntasRigidas.mjs). Las etiquetas de cuándo la pregunta era necesaria las puse yo en esta etapa.

| | A | B (ficticio) | B (inventario real) |
|---|---|---|---|
| Preguntó la moto | 22 | 6 | 6 |
| Pregunta innecesaria | **17** | **1** | **1** |
| Necesarias cubiertas | 5/5 | 5/5 | 5/5 |

La que sigue en B es R02: un artículo de promoción. Sin el contexto de la promoción (que el anonimizado no conserva), «¿para qué moto es el cover?» es razonable.

**20 casos obligatorios.** A resuelve por código 3 de los casos, los 3 con la pregunta rígida, y deja **17 a GPT-6 Luna**. Esos 17 se marcan **NO VERIFICABLE**: no se ejecutaron llamadas de pago y no se presenta una simulación como si fuera GPT-6 Luna.

B (ficticio) da 20/20, igual que B con el inventario **real** (20/20 con las invariantes comerciales; los códigos del catálogo ficticio no aplican: NO VERIFICABLE, 26 productos recuperados y 0 errores):
- 5 cotizaciones completas, 6 parciales, 2 aclaraciones, 4 derivaciones y 3 respuestas.
- 33 productos recuperados, 0 preguntas de moto, 0 errores comerciales.

Detalle en [docs/evidencias/luna2912/comparacion-ficticio.json](evidencias/luna2912/comparacion-ficticio.json) y [comparacion-real.json](evidencias/luna2912/comparacion-real.json).

## 14. Caso Loncin Pruss 200 completo

Comando: `node scripts/luna2912/probar-loncin.mjs` (inventario real en solo lectura; `--ficticio` para correrlo sin red).

| Pieza pedida | Estado | Código | Descripción en Morla | Precio | Exist. |
|---|---|---|---|---|---|
| Guardalodo delantero blanco | Disponible | 340310548-0081 | GUARDALODO DELANTERO BLANCO 2018-LX200GY-3 | RD$1,485.00 | 1 |
| Careta sin foco | Disponible, confirmar variante «sin foco» | 341430596-0041 | CARETA PORTA FAROL PRUSS 200 LONCIN | RD$658.49 | 1 |
| Mica trasera derecha | Agotado (solo está el direccional completo) | 280790311-0001 | FAROL DIRECCIONAL TRASERO DERECHO-LX200GY-3 | RD$410.00 | 0 |
| Espejo derecho | Agotado | 360530272-0001 | ESPEJO DERECHO-LX200GY-3 PRUSS 200 | RD$393.18 | 0 |
| Espejo izquierdo | Agotado | 360500269-0001 | ESPEJO IZQUIERDO-LX200GY-3 PRUSS 200 | RD$393.18 | 0 |
| Pedal de freno trasero | **No encontrado** (no «agotado») | — | — | — | — |

- Subtotal confirmado: RD$1,485.00. **Subtotal provisional: RD$2,143.49.**
- **Diferencias con la referencia de Codex del 18/12: ninguna.**
- Moto: Loncin Pruss 200, **probable** («pru» es una abreviatura).
- Consultas: 25. IA: 0.

Lo que se descartó y por qué queda en [loncin-real.json](evidencias/luna2912/loncin-real.json). Por ejemplo, la manesilla de freno delantero no es el pedal, el direccional **delantero** tiene la posición distinta, y el guardalodo negro tiene el color distinto.

Respuesta generada, con la regla 16 apagada:

> Para tu Loncin Pruss 200 encontré:
> • Guardalodo delantero blanco: RD$1,485
> • Careta porta farol: RD$658.49 — déjame confirmar que sea la versión sin foco
>
> Subtotal provisional: RD$2,143.49.
>
> Los dos espejos aparecen agotados.
>
> De la mica trasera derecha solo está registrado el direccional completo, y aparece agotado.
>
> Pedal de freno trasero: no lo encontré en el sistema.
>
> Si quieres, una persona del equipo te confirma lo que no aparece.
>
> ¿Te interesa?

«déjame confirmar» corresponde a un pendiente que el motor sí registra (`estado.pendientes`, tipo `pendiente_variante`). No promete una gestión que no exista.

El código no tiene ninguna excepción para la Pruss: los mismos casos pasan con Platina, CG, Gato, GTS, Tauro, y con una marca y un modelo inventados en la prueba (ZONGSHEN ZS150).

## 15. Resultados de las pruebas

| Suite | Resultado | Evidencia |
|---|---|---|
| `tests/luna29.test.js` + `tests/lunaPrivada.test.js` (vitest, `fetch` bloqueado) | **132/132** | grupos A–H: diccionario (11), intenciones (34), pedidos (11), memoria (10), 20 casos, inventario y fallas (29), supervisor (15), aislamiento (7) |
| Paridad JS ↔ `get_productos_paginados` real | **79/79** | [paridad-sql.json](evidencias/luna2912/paridad-sql.json) |
| Migración en PostgreSQL 17 aislado | **25/25** | [pruebas-sql.json](evidencias/luna2912/pruebas-sql.json) |
| Auditoría `--sin-produccion` | **25 PASS · 0 FAIL · 1 NO VERIFICABLE** | [auditoria-rapida-sin-produccion.json](evidencias/luna2912/auditoria-rapida-sin-produccion.json) |
| Suite completa del proyecto (146 archivos) | 1,920 de 1,926 en una corrida con carga; las 6 restantes **pasan solas** (clienteGenerico 8/8, ecfTicketQr 10/10, pdfGeneradores 20/20, repositories 10/10, sinSecretos 5/5). Son tiempos de espera bajo carga que ya se veían antes de esta etapa | — |

Cubren, además de los 20 casos:

- Agotados, existencia negativa, precio nulo y precio cero.
- Varias presentaciones (usa la que afecta la factura), equivalentes del grupo, productos de otra empresa (más baratos y con existencia: nunca salen) y productos inactivos.
- Códigos de suplidor y referencias OEM, búsquedas ambiguas.
- Error de conexión, tiempo de espera y respuesta incompleta.
- Cambio de precio y de inventario antes de responder.
- Mensajes duplicados, peticiones simultáneas, piezas quitadas, y venta más reclamo en el mismo mensaje.

**Regresiones encontradas con el inventario real y corregidas en esta etapa** (ahora son pruebas fijas):

- «GOMITA PEDAL FRENO» y «PEDAL ENCENDIDO» se tomaban por el pedal de freno.
- «resbalón» con Tauro 200 mostraba deslizadores de motores de 110 cc.
- «PLAT 125» no se leía como cilindraje 125.

## 16. Resultados del examen disponible

Los 200 casos privados del examen (`node_modules/bench/casos.json`, no versionado) se pasaron por B sin IA, con el inventario real en solo lectura (`node scripts/luna2912/examen200.mjs`). A es el **lote guardado** de GPT-6 Luna de la etapa 2.6.3; no se volvió a ejecutar.

Resultado completo en [examen-200.json](evidencias/luna2912/examen-200.json):

- «Con respuesta» **no** significa «correcta». Saber si cada respuesta es correcta requiere una revisión humana (NO VERIFICABLE aquí). El detalle por caso, con los textos de los clientes, queda en `node_modules/bench/luna29-examen-200.json` (privado).
- **Para volver a ejecutar A** (GPT-6 Luna) con el mismo lote hacen falta unas **632 llamadas**: ≈1.51 M de tokens de entrada (1.44 M en caché) y ≈19 mil de salida, según el lote guardado. El repositorio no tiene la tarifa de `gpt-6-luna`, así que el costo se calcula con la fórmula de `examen-200.json`. **No se ejecutó: requiere autorización.**

| Métrica (200 casos) | A · GPT-6 Luna (lote 3de9c5663d7bce95.jsonl) | B · motor 2.9 (inventario real, solo lectura) |
|---|---|---|
| Con respuesta (enviada / responder + cotizar + aclarar) | 124 | **169** (responder 35 · aclarar 125 · cotizar 8 · parcial 1) |
| Derivadas a una persona | 76 | **31** |
| Preguntas «¿de qué moto?» | 61 | **33** |
| Productos recuperados en la respuesta | — | 19 |
| Bloqueos del supervisor | — | 0 |
| Llamadas de IA / tokens | 632 / 1,514,437 entrada (1,443,310 en caché) + 19,160 salida | **0 / 0** |
| Mediana por caso | 3705 ms | 8 ms (sin contar la latencia de la API de administración) |

Lectura honesta:
- Los 200 casos son **fragmentos cortos** del primer mensaje de cada cliente («cuál es el precio», «en cuanto me sale», «y hacen envíos para los»). B responde más porque, en vez de pasarlos a una persona, pide la pieza o la moto. Las cotizaciones con precio son pocas (9), porque casi ningún fragmento nombra pieza y moto a la vez.
- En la primera corrida, B derivaba 97. Las causas eran dos: le faltaba la información escrita de la empresa (horario, envíos y dirección, que A sí tenía) y derivaba los mensajes comerciales vagos. Se corrigió reutilizando las respuestas publicadas (`respuestaHorario`, `respuestaEnvio`, `respuestaUbicacion`) y aclarando lo vago. La primera corrida queda reportada aquí; no se oculta.
- **No se afirma que B sea más correcto** en estos 200: falta la revisión humana caso por caso.

## 17. Costos y rendimiento

| Fase | Motor 2.9 (medido) | Implementación anterior |
|---|---|---|
| Interpretación + normalización | ~1–20 ms (sin IA) | Dentro de la llamada al modelo |
| Búsqueda | 1 consulta por nivel y pieza (caché por turno, 3 en paralelo, presupuesto de 7 por pieza y 40 por turno). Loncin: 25 consultas | Las decide el modelo (632 llamadas de IA en 200 casos) |
| Validación + verificación final | Relee cada precio del texto (1 consulta por línea) | `validarComercio` sobre el borrador |
| Respuesta | Plantilla determinista (<5 ms) | Redacción del modelo |
| Supervisión | <5 ms | Sí |
| **Llamadas de IA / costo** | **0 / US$0** | ≈3.2 llamadas por caso; mediana de 3.7 s por respuesta (lote 2.6.3) |
| Tiempo total (inventario ficticio, 20 casos) | ≈7–13 ms por caso | — |
| Tiempo total (inventario real por la API de administración, en serie) | 0.5–4 s por caso: es la latencia de la API de administración, no la de la base | — |

- No se envía el catálogo al modelo, no hay una llamada por pieza y las fotos no se reprocesan.
- La caché nunca reutiliza un precio para cotizar: solo evita repetir la misma consulta dentro del turno, y la verificación final la evita a propósito.

## 18. Cambios realizados

| Archivo | Qué |
|---|---|
| `supabase/functions/_shared/luna29/*.mjs` (14 archivos) | Motor nuevo (§6). No lo importa ninguna función publicada |
| `src/components/whatsapp/LunaPrivada.jsx` | Laboratorio sobre el motor (§12) |
| `src/lib/lunaFuenteVentas.js` | Fuente de solo lectura del laboratorio |
| `sql/luna_291_292.sql`, `sql/luna_291_292_revertir.sql` | Migración **preparada, no aplicada** (§19) |
| `scripts/luna2912/*` | Casos, auditoría, Loncin, comparación, paridad, SQL, examen y lectura |
| `tests/luna29.test.js` | Suite del motor |
| `docs/evidencias/luna2912/*.json` | Evidencias, sin datos personales |

Sin cambios: `hermes-sugerir`, `crm-agente`, `agenteRespuesta.mjs`, `pedidoLuna.mjs`, las protecciones de la B.3.1, inventario, precios, facturas y conversaciones.

## 19. Migraciones preparadas

[sql/luna_291_292.sql](../sql/luna_291_292.sql). **No se aplicó en producción**: lo verifica la auditoría `--solo-lectura`, que encuentra 0 funciones y 0 tablas.

- **`luna_diccionario`** (por empresa; nunca global) más **`luna_diccionario_historial`** (alta, cambio y baja con el antes y el después).
- **`luna_aprendizaje`**: propuestas con tipo de corrección, expresión, interpretación, producto (validado contra la empresa), sesión, evidencia, autor y fecha.
  - El estado empieza en `pendiente`. Solo `luna29_revisar` (owner/admin) la aprueba, y solo para su empresa.
  - `canal = 'foto'` queda reservado para la etapa 3.0.
- **`luna_estado_comercial`**: `luna29_guardar_estado` con compare-and-set de la versión, solo para `service_role`.
- **`luna29_config`**: el `CHECK` solo admite `apagado` o `simulacion`. **La modalidad real no existe** sin otra migración.
- RLS por la empresa activa (`get_user_tenant()`). No hay escritura directa: solo funciones `SECURITY DEFINER` con comprobación de owner/admin.
- Probado en banco: 25/25. Incluye RLS entre empresas, vendedor sin acceso a propuestas, dos guardados simultáneos (uno gana y el otro recibe `version_en_conflicto`), CHECK del modo real, historial, y reversión con y sin datos.

## 20. Riesgos pendientes

1. **Los textos son de plantilla.** Son correctos y verificables, pero menos naturales que los de un modelo. Si se quiere usar GPT-6 Luna para redactar sobre la cotización ya verificada, el supervisor sigue revisando el texto final. Requiere autorización y medir el costo.
2. **El diccionario y los conceptos cubren las piezas más pedidas** (60 conceptos). Una pieza sin concepto no se reconoce: el motor pregunta o pasa a una persona, no inventa. Se amplía con las correcciones del laboratorio una vez aplicada la migración.
3. **Catálogo:** 188 existencias negativas y 1,785 productos sin presentación. El motor los trata con prudencia, pero conviene limpiarlos.
4. **El orden de los resultados** puede diferir del de producción en empates: el banco usa locale C. No afecta la selección, que no depende del orden.
5. **Regla 16 (centavos):** decisión pendiente del dueño (§10).
6. **La etiqueta «necesaria» de las 22 preguntas es humana** (de esta etapa). Codex puede revisarla en `preguntasRigidas.mjs`.
7. **El candado de publicación** exige `/code-review high` sobre `lunaFuenteVentas.js` e `inventarioFicticio.mjs` antes de cualquier publicación. No se aprobó, porque no se publica.
8. **Observado en producción (solo lectura):** la B.3.1 **ya está publicada**. Su migración está aplicada y `luna-prueba-interna` va por la v2 desde el 18/12 a las 14:12 UTC. Esto pasó **antes** de esta etapa y no lo hice yo. La auditoría comprueba que ninguna función cambió después del inicio de esta etapa.
9. **Etapa 3.0 (memoria visual):** no hay rama, archivo ni commit de esa etapa en el repositorio. Los cuatro hallazgos de Codex sobre fotos (`mirarFoto` con 2 mensajes y 400 caracteres, máximo 2 fotos, marca y modelo solo si están escritos, preguntas que repiten lo ya dicho) siguen abiertos. Esta etapa no toca `fotoHermes.mjs` y deja preparado `luna_aprendizaje.canal = 'foto'` para no tener dos sistemas de aprendizaje.

## 21. Evidencia de ausencia de envíos reales

- El motor no tiene ninguna función de envío. Su fuente solo tiene métodos de lectura (prueba H1).
- En las pruebas, `fetch` está bloqueado y contado: **0**.
- La auditoría `--sin-produccion` contó **0** llamadas externas.
- En `--solo-lectura` solo se hacen consultas `BEGIN; SET TRANSACTION READ ONLY` y GET a `/functions` y `/secrets` (solo nombres). La prueba R0 demuestra que la transacción **rechaza** una escritura.
- `hermes-sugerir` y `crm-agente` no importan `luna29` (prueba H). El agente publicado sigue igual.
- La modalidad 3 está apagada en cuatro capas: el botón del laboratorio, la variable `LUNA_29_REAL`, la migración sin aplicar y el CHECK de `luna29_config`.
- Nota de transparencia: algunas consultas de diagnóstico de esta etapa se corrieron con `scripts/correr-sql.mjs`, que envuelve todo en `BEGIN … COMMIT`. Ahí un `begin transaction read only` interno se ignora. Eran solo `SELECT` y no escribieron nada, pero no estaban blindadas. Las fuentes nuevas sí usan `SET TRANSACTION READ ONLY`.

## 22. Procedimiento de publicación futura

Requiere la autorización de Codex y del dueño.

1. `/code-review high` sobre `src/lib/lunaFuenteVentas.js` y `supabase/functions/_shared/luna29/inventarioFicticio.mjs`, que el candado exige. Corregir lo que salga. `node scripts/candado-sensible.mjs --aprobar "code-review high: <resultado>"`.
2. `node scripts/correr-sql.mjs sql/luna_291_292.sql`. Al final se ejecuta `registrar_migracion`.
3. `npm run deploy`, solo la web: el laboratorio con las modalidades 1 y 2.
4. Probar en el laboratorio, en la modalidad 2, el caso Loncin y los casos de §13.
5. **La atención real (modalidad 3) NO se enciende con estos pasos.** Requiere:
   - Una migración que permita `modo = 'real'` por empresa.
   - La variable `LUNA_29_REAL = 'si'`.
   - Conectar `turnoAgente()` en `hermes-sugerir` antes de `pideDato`, pasando su texto por el control final de transmisión existente.
   - Una nueva auditoría.

## 23. Procedimiento de reversión

- **Web:** volver a publicar el commit anterior del laboratorio (`368524102`).
- **SQL:** `node scripts/correr-sql.mjs sql/luna_291_292_revertir.sql`.
  - Quita las funciones.
  - Borra las tablas vacías y conserva **sin acceso** las que tengan datos.
  - Probado en el banco (S23–S25).
- **Motor:** el agente publicado no lo usa, así que no hay nada que revertir en las Edge Functions.

## 24. Comandos de auditoría rápida

```bash
node scripts/luna2912/auditoria-rapida.mjs --sin-produccion   # por defecto: vitest + paridad + SQL + 20 casos + Loncin + comparación
node scripts/luna2912/auditoria-rapida.mjs --solo-lectura     # inventario real READ ONLY + estado de producción
node scripts/luna2912/probar-loncin.mjs                       # caso Loncin real (solo lectura); --ficticio sin red
node scripts/luna2912/comparar.mjs [--solo-lectura]           # A vs B: 22 preguntas rígidas + 20 casos
node scripts/luna2912/paridad-sql.mjs                         # inventario ficticio ↔ función real de Ventas
node scripts/luna2912/probar-sql.mjs                          # migración en PostgreSQL aislado
node scripts/luna2912/examen200.mjs                           # 200 casos privados con el motor (requiere node_modules/bench)
npx vitest run tests/luna29.test.js tests/lunaPrivada.test.js
```

Salida: PASS / FAIL / OMITIDO / NO VERIFICABLE, tiempo, cantidad de pruebas, productos recuperados, errores comerciales, llamadas externas y mensajes reales (0). Resumen JSON en `docs/evidencias/luna2912/`. Requisito para la paridad y el SQL: el PostgreSQL embebido del banco de la 2.7 (ver el encabezado de `scripts/luna27/banco.mjs`).

**Última corrida `--solo-lectura`** (2026-12-18T17:08:13.808Z): **31 PASS · 0 FAIL · 0 OMITIDO**, 188.9 s, 422 lecturas (READ ONLY y GET), mensajes reales 0 y escrituras 0. Estado de producción comprobado:

| Comprobación | Resultado |
|---|---|
| migracion 29 no aplicada | ✓ |
| laboratorio apagado | ✓ |
| seguimiento en simulacion | ✓ |
| piloto caja1 sin cambios | ✓ |
| auditoria diaria sin cambios | ✓ |
| secreto envio real ausente | ✓ |
| luna activa en morla | ✓ |
| edge functions sin despliegues en esta etapa | ✓ |

Versiones de las funciones (ninguna desplegada en esta etapa): zernio-webhook v21 (2026-12-18T00:16Z) · crm-agente v47 (2026-12-16T13:13Z) · luna-prueba-interna v2 (2026-12-18T14:12Z) · hermes-sugerir v91 (2026-12-15T18:11Z). Modo del agente en Morla: `luna`.

## 25. Checklist para Codex

- [ ] `auditoria-rapida.mjs --sin-produccion` → 0 FAIL.
- [ ] `auditoria-rapida.mjs --solo-lectura` → la R0 rechaza la escritura; Loncin sin diferencias; migración 2.9 no aplicada; simulación, laboratorio apagado, caja1 y auditoría diaria sin cambios; ninguna función desplegada después del inicio de la etapa.
- [ ] El motor no tiene ninguna excepción para la Loncin Pruss. Buscar `pruss` en `supabase/functions/_shared/luna29/`: solo aparece en el catálogo ficticio y en comentarios.
- [ ] `evaluarCandidato`: ampliar la búsqueda nunca vuelve compatible una pieza; `no_verificada` no entra al total.
- [ ] Supervisor: los precios inventados, los totales con agotados, los precios de otra empresa y los vencidos se bloquean (grupo G).
- [ ] Paridad 79/79: las pruebas ficticias buscan igual que Ventas.
- [ ] Migración: nada se aprueba solo, todo es por empresa, y el modo real no existe.
- [ ] El laboratorio no envía nada y la modalidad 3 está desactivada.
- [ ] Revisar las etiquetas `necesaria` de [preguntasRigidas.mjs](../scripts/luna2912/preguntasRigidas.mjs).
- [ ] Decidir la regla 16 (centavos) con el dueño.

## 26. Commits realizados

Base: `768955a28` (último commit antes de esta etapa). Commits de Codex de referencia: `308e42485` y `368524102`.

| Commit | Descripción |
|---|---|
| `ad1872782e1a5cc4f6a4a25430cf10265891c617` | Luna 2.9.1/2.9.2: motor comercial compartido (comprensión, memoria, diccionario dominicano, buscador universal por pieza y cotización parcial con supervisor) |
| `3903abc59ce746551512c259bfea4a05a5914363` | Luna 2.9: migración preparada (NO aplicada) de diccionario por empresa, aprendizaje con aprobación humana y estado comercial con versión |
| `4b2c2b02264d9057354fa94edb39fa2a924ccff2` | Luna 2.9: laboratorio privado con el mismo motor (3 modalidades, «Ver cómo buscó Luna», correcciones que solo proponen) + correcciones halladas con el inventario real |
| `48405e1815d1844089416214f4c7800d3499116f` | Luna 2.9: horario/envío/ubicación con las respuestas publicadas y la información de la empresa; lo comercial vago pide la pieza en vez de derivar |
| `d70cbd544a351dc37be8390d98624c8a3c60700f` | Luna 2.9: auditoría rápida para Codex, caso Loncin reproducible, comparación A/B, examen de 200 y fuente de solo lectura (con evidencias) |
| `47e9f67021901810322da876d69db8d6087407aa` | Luna 2.9.1/2.9.2: informe de aceptación para la auditoría de Codex |
| (siguiente) | Este cuadro de commits en el informe |

Ninguno despliega nada: no tocan `dist/` ni Edge Functions y no aplican SQL.

## 27. Recomendación final

**Aprobar la publicación de las modalidades 1 y 2 del laboratorio** (pasos 1–4 de §22), después de la revisión de Codex. **Mantener la modalidad 3 apagada** hasta:

- Revisar a mano una muestra del examen de 200 casos con el motor.
- Decidir la regla 16.
- Usar el laboratorio en la modalidad 2 durante unos días con correcciones reales, para crecer el diccionario de Morla con aprobación humana.

La mejora es medible y no reduce controles:
- Las preguntas innecesarias sobre la moto bajan de 17 a 1 en los casos reales.
- La cotización de varias piezas coincide exactamente con Ventas.
- Agotado y no encontrado quedan separados.
- Cero precios inventados.
- Costo de IA de cero.
