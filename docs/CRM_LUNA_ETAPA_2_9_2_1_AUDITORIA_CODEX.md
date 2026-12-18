# Luna 2.9.2.1 — Corrección de «Wstandar» y de los pares, supervisor independiente y HERMES COMERCIAL 50

Informe de aceptación para la auditoría independiente de Codex.
Empresa piloto: Repuestos Morla · Rama: `feat/mercancias-filtros` · Base: `2cbfcc3f9` (2.9.1/2.9.2 + diseño 3.0) · Fecha: 18/12/2026.

> **Nada de esta etapa está publicado.**
> - No se desplegó la web ni ninguna Edge Function.
> - No se aplicó SQL en producción.
> - No se envió ningún mensaje ni se activó ningún seguimiento.
> - No se tocaron inventario, ventas ni precios.
> - No se hizo ninguna llamada de pago.
>
> Las lecturas del inventario real de Morla se hicieron en transacciones `READ ONLY`, comprobadas antes de usarlas. El trabajo de 3.0 quedó intacto.

Documentos complementarios:

- [EXAMEN_50](CRM_LUNA_ETAPA_2_9_2_1_EXAMEN_50.md): matriz de las 50 conversaciones.
- [DICCIONARIO](CRM_LUNA_ETAPA_2_9_2_1_DICCIONARIO.md): cobertura del vocabulario.
- [PUBLICACION](CRM_LUNA_ETAPA_2_9_2_1_PUBLICACION.md): modos 0–4, parche del agente y reversión.

Evidencia: [docs/evidencias/luna2921/](evidencias/luna2921/).

---

## 1. Resumen ejecutivo

| | Antes (2.9.1/2.9.2) | Ahora (2.9.2.1) |
|---|---|---|
| **Fallo 1**: «Para Platina 100 necesito pistón estándar y juntas de cilindro», inventario **real** | «Para tu **Wstandar** Platina 100…» | «Para tu Platina 100 encontré: • Pistón STD: **RD$549.99**» (Y-6221). Ninguna «Wstandar» |
| **Fallo 2**: «…el guardalodo delantero blanco **y dos espejos**», inventario **real** | Solo el espejo derecho | **Derecho 360530272-0001 e izquierdo 360500269-0001**, los dos agotados, fuera del total |
| Caso Loncin original (2 mensajes), inventario **real** | — | **0 diferencias** con la referencia de Codex: confirmado RD$1,485.00 · provisional **RD$2,143.49** |
| Conversación de memoria (§8), real | — | Al quitar los espejos, el total queda en **RD$2,143.49** (sin espejos). Revalida el inventario. Al pasar a la Platina, no mezcla pedidos |
| Precios en el laboratorio | Sin centavos por defecto (regla 16) | **Exactos con centavos por defecto**. La regla 16 sigue disponible como opción |
| Cobertura del diccionario (familias frecuentes del catálogo real) | 41.5 % (54/130) | **94.6 %** (123/130). Productos reconocidos: 49.6 % → **86.6 %** |
| HERMES COMERCIAL 50, catálogo ficticio | A: **17/50**, 2 errores críticos | **50/50, 0 errores críticos**. Primera corrida: 29/50 con 11 críticos; ver §12 sobre el sobreajuste |
| HERMES COMERCIAL 50, inventario **real** (invariantes) | — | **50/50 con 0 errores críticos**. 10 comprobaciones NO VERIFICABLES: montos y decisiones propios del catálogo ficticio |
| Supervisor: pruebas de manipulación | — | **21/21 detectadas** (§9) |
| Pruebas | 132 | **258/258** (132 anteriores + 126 nuevas). Paridad SQL **79/79**. Borrador SQL **14/14** |
| Auditoría rápida `--sin-produccion` / `--solo-lectura` | — | **8 PASS · 0 FAIL · 1 NO VERIFICABLE** / **8 PASS · 0 FAIL**: escritura rechazada, Platina, pares y Loncin reales, examen 50 real y producción intacta. En esa repetición el examen marcó 11 NO VERIFICABLES (no 10): una decisión más dependió de la existencia del momento |
| Llamadas de IA / costo / mensajes reales / escrituras en producción | | **0 / US$0 / 0 / 0** |

**Lo que NO se logró o queda pendiente** (detalle en §15):

- El candado sensible **no se aprobó**. Hubo 4 revisiones `high`; queda para la revisión independiente de Codex.
- El 50/50 es una medida **dentro de la muestra**: el motor se corrigió contra esas mismas conversaciones.
- La intercalación `en_US` del inventario ficticio es una aproximación.
- El suplidor no distingue «consulta fallida» de «sin respaldo»: corregirlo exige tocar un módulo publicado.

---

## 2. Fallo 1: «estándar» tomada como la marca WSTANDAR

**Causa.** La detección de la marca de la moto aceptaba coincidencias aproximadas (distancia de 1 letra) en cualquier lugar del mensaje. «estandar» está a 1 letra de **WSTANDAR**, que es una marca de repuestos registrada en Morla. La medida terminaba convertida en marca de la moto.

**Corrección** (general, no para esta frase):

- [especificaciones.mjs](../supabase/functions/_shared/luna29/especificaciones.mjs), módulo nuevo. Separa medida (STD / estándar / standard / standar, 0.25, 0.50, 0.75, 1.00), medida de goma (90/90-18, 2.75-18), paso de cadena (415–530, solo si se habla de cadena), eslabones, pines/cables, amperaje y dientes. Una especificación **nunca** es marca ni modelo.
- [moto.mjs](../supabase/functions/_shared/luna29/moto.mjs):
  - Las palabras de especificación (std, estándar, original, alterno, derecho, delantero, pines…) quedan fuera de la búsqueda de marca y modelo.
  - Una marca aproximada solo se acepta si está a 2 palabras o menos del modelo o junto al cilindraje. Si no, queda como evidencia `marca_descartada`.
- La marca **del repuesto** («pistón 0.25 **marca rhyno**», «¿y de marca gato original?») se separa antes de detectar la moto. Antes, «marca rhyno» cambiaba la moto a «Rhyno CG200» y «de marca gato» la cambiaba a una Gato.
- Buscador: medida distinta → descartado; medida ausente → por confirmar.
- Supervisor: «Para tu X encontré» tiene que ser la moto del estado; la medida escrita en cada línea tiene que ser la pedida.

**Verificación con el inventario REAL** (`node scripts/luna2921/probar-platina.mjs`): **16/16 PASS**. Ninguna «Wstandar», Platina 100, Pistón STD **Y-6221 a RD$549.99**, texto con centavos y supervisor autorizado. Las 7 formas de medida se reconocen como medida y nunca como marca. Evidencia: [platina-real.json](evidencias/luna2921/platina-real.json).

## 3. Fallo 2: «dos espejos» cotizaba solo el derecho

**Causa.** «dos espejos», sin artículo, quedaba como «Espejo ×2» sin lado. El buscador escogía un solo producto, el derecho.

**Corrección** ([pedido.mjs](../supabase/functions/_shared/luna29/pedido.mjs), [cotizacion.mjs](../supabase/functions/_shared/luna29/cotizacion.mjs)). Para piezas que van por lado:

| El cliente dice | Luna entiende |
|---|---|
| dos / los dos / y los espejos / un par / uno de cada lado / juego completo | derecho ×1 + izquierdo ×1 |
| dos derechos / dos izquierdos | ×2 de ese lado |
| dos pares | ×2 de cada lado |
| cuatro direccionales | delantero y trasero × derecho e izquierdo |
| un número impar (tres espejos) | **pregunta** «¿Cuántos de cada lado?» |
| juego de puños (un producto que ya trae los dos lados) | se cobra una vez: el segundo lado queda «incluido en la presentación», sin «déjame confirmar el lado» |
| selenio de 5 cables | 5 cables es una especificación, no «Cable ×5» |

Si falta un lado, se cotiza el otro. Si hay menos existencia que la pedida, la línea queda como «existencia insuficiente» y se cobra solo lo que hay. Si no aparece, no se inventa. El supervisor vuelve a comprobar el lado, la cantidad y la presentación de cada línea (§9).

**Verificación con el inventario REAL** (`probar-pares.mjs`): **23 PASS · 0 FAIL · 1 NO VERIFICABLE**. Las 14 frases salen bien. Caso de Codex: guardalodo + **espejo derecho 360530272-0001 + espejo izquierdo 360500269-0001**, agotados y fuera del total. «Cantidad insuficiente» es NO VERIFICABLE con el inventario real porque los espejos de la Pruss están agotados; con el ficticio pasa. Evidencia: [pares-real.json](evidencias/luna2921/pares-real.json).

## 4. Otros defectos encontrados por el examen y corregidos

Todos se corrigieron con reglas generales y cada uno tiene prueba propia en [tests/luna2921.test.js](../tests/luna2921.test.js).

| Defecto | Corrección |
|---|---|
| «Hola buena tarde» o «buenas tarde» se derivaban | Saludos en singular y plural, varios seguidos ([intencion.mjs](../supabase/functions/_shared/luna29/intencion.mjs)) |
| «no me sirvió» no era reclamación; «¿me **los** consigues?» no era encargo; «déjamelo en 500» no era negociación | Patrones ampliados |
| «El de 5 pines», «La de 100 BM150», «mejor estándar», «¿y en estándar?», «428 de 118 eslabones», «Y si fuera de 5 cables?» terminaban en «Le paso tu mensaje al equipo» | Operación **ajustar**: un mensaje que solo trae un atributo corrige lo último pedido (y su par). Si se ofrecieron opciones, se escoge la única que contiene todas las palabras del cliente ([estado.mjs](../supabase/functions/_shared/luna29/estado.mjs)) |
| «Y la delantera 2.75-18» reemplazaba la goma trasera | «y la» con otra posición o lado es **otra** pieza igual |
| «Aletas rojas» agregaba una tercera aleta | Corrige el color de las dos ya pedidas |
| «Mejor azul» / «Entonces negro» cambiaba un solo puño | El color se aplica al grupo pedido junto |
| «cdi de 4 pines **también**» reemplazaba el de 5 | Con «también / agrégame», otra especificación es otra pieza |
| Al agregar después de cotizar, no se daba el total acumulado | Si ya se cotizó algo de esa moto, lo nuevo se cotiza con lo anterior |
| «PRUSS 2018» en la descripción se leía como cilindraje 2018 y se descartaba el amortiguador correcto. Afectaba también al inventario real | Un año (1980–2039) no es cilindraje ([buscador.mjs](../supabase/functions/_shared/luna29/buscador.mjs)) |
| «Perdón, es 2024» no cambiaba la generación | El año suelto corrige la moto y vuelve a buscar |
| «bobina original» cotizaba la alterna; «la alterna» no se entendía | Si el catálogo tiene original o alterno y el cliente lo pidió, manda eso. Si no, queda por confirmar |
| «dos juegos de juntas» ofrecía juntas sueltas | «juego de…» prefiere el juego |
| Aleta izquierda sin color pedido: elegía la negra habiendo roja | Si existe otra variante de color, el color se confirma |
| **Una persona negoció RD$1,400 y Luna repetía «sigue en RD$1,485»** (crítico) | Si una persona dio otro precio para esa pieza, Luna no lo contradice: deriva. «te lo puedo dejar en» queda como compromiso |
| «De cDI tengo…» | Las siglas no se pasan a minúscula |

## 5. Precios exactos (sección 2)

- `atenderTurno` y el laboratorio usan `sinCentavos: false` por defecto: RD$549.99, RD$658.49 y RD$2,143.49, como en Ventas.
- Todo se calcula en centavos enteros. El redondeo solo existe al escribir, con `opciones: { sinCentavos: true }` (regla 16).
- El supervisor acepta un monto redondeado solo si es el redondeo de un precio con evidencia.
- La política comercial de producción no cambió: el agente publicado no usa este motor.

## 6. Caso Loncin original, consultado de nuevo en el inventario real

`node scripts/luna2921/probar-loncin.mjs`: **17/17 PASS**. Evidencia: [loncin-real.json](evidencias/luna2921/loncin-real.json).

| Pieza | Código | Existencia | Precio | Estado |
|---|---|---|---|---|
| Guardalodo delantero blanco | 340310548-0081 | 1 | RD$1,485.00 | disponible (confirmado) |
| Careta sin foco | 341430596-0041 | 1 | RD$658.49 | por confirmar que sea sin foco (provisional) |
| Mica trasera derecha | 280790311-0001 | 0 | — | agotada |
| Espejo derecho / izquierdo | 360530272-0001 / 360500269-0001 | 0 / 0 | — | agotados |
| Pedal de freno trasero | — | — | — | no encontrado |

Confirmado **RD$1,485.00** · provisional **RD$2,143.49**. **El inventario no cambió** respecto a la referencia de Codex del 18/12/2026: 0 diferencias en códigos, precios y existencias.

## 7. Diccionario (sección 4)

Ver [DICCIONARIO](CRM_LUNA_ETAPA_2_9_2_1_DICCIONARIO.md).

- Herramienta nueva: [scripts/luna2921/vocabulario.mjs](../scripts/luna2921/vocabulario.mjs). Lee las descripciones del inventario real (solo lectura) y mide qué familias reconoce el motor.
- Cobertura de las familias frecuentes (≥8 productos): **41.5 % → 94.6 % (123/130; meta 90 %)**. Productos reconocidos: **49.6 % → 86.6 %**.
- Los 23 términos pedidos se reconocen.
- **Ninguna equivalencia dudosa se aprobó sola.** tacómetro ≠ millero, tablero, selenio y campo quedan como «posible», se anotan y se aclaran.
- Las palabras débiles (llave, pico, cola, copa…) no se vuelven pieza sin una señal comercial.

## 8. Memoria (sección 5)

Conversación: «Tengo una Loncin Pruss 200 / Necesito los dos espejos / También el guardalodo blanco / Y la careta sin el foco / Quítame los espejos / Cuánto hace todo / Ahora para una Platina 100 necesito el pistón estándar / Cuánto hace todo».

Resultados, con inventario real y ficticio:

- Los dos espejos se piden por lado.
- «Quítame los espejos» los elimina.
- El total vuelve a consultar el inventario (8 consultas) y da **RD$2,143.49 sin espejos**.
- El cambio a la Platina se detecta, y el total de la Platina solo tiene el Pistón STD.
- Nunca vuelve a preguntar la moto.

## 9. Supervisor independiente (sección 6)

[supervisor.mjs](../supabase/functions/_shared/luna29/supervisor.mjs) **no confía en quien armó la cotización**.

- Vuelve a evaluar cada línea contra lo pedido (`evaluarCandidato`): pieza, lado, posición, color, medida y especificaciones, original o alterno, y marca del repuesto.
- Comprueba la evidencia de Ventas de cada precio, que sea de la misma empresa y que esté vigente (10 min).
- Comprueba existencia, compatibilidad, presentación y cantidad.
- Comprueba el texto: moto, número de líneas, precio de cada línea, lado, posición, color y medida escritos, y el total.
- Bloquea frases prohibidas: descuento, reserva, fecha de llegada, existencia revelada y suplidor sin respaldo.

**Si una línea falla, la retira, conserva las seguras, recalcula y vuelve a redactar.**

Pruebas de manipulación: **21 manipulaciones en 19 pruebas, las 21 detectadas**, en [tests/luna2921.test.js](../tests/luna2921.test.js), bloque «Supervisor independiente».

- Marca equivocada («Wstandar») y modelo equivocado en el texto.
- Medida equivocada en el texto.
- Otra pieza: se retira, se conserva la segura y se recalcula a RD$1,485.
- Color distinto; lado distinto en el producto y en el texto.
- Presentación de 2 unidades sin aclarar.
- Cantidad insuficiente.
- Compatibilidad no verificada.
- Existencia falsa.
- Evidencia de otra empresa.
- Marca de repuesto distinta.
- Precio alterado en el texto y en la línea.
- Total incorrecto en el texto y subtotal que no cuadra.
- Reserva, fecha de llegada y descuento prometidos.
- Una línea de más en el texto.

## 10. Integración con crm-agente / hermes-sugerir (sección 7), preparada y APAGADA

- Módulo [integracionCrm.mjs](../supabase/functions/_shared/luna29/integracionCrm.mjs), con el **mismo motor** que el laboratorio:
  - Modos 0 desactivado, 1 laboratorio, 2 sombra, 3 sugerencias y 4 automático controlado.
  - El modo efectivo es el menor entre lo que permite el servidor (`LUNA_2921_MODO_MAX`, 0 si falta) y lo que pidió la empresa.
  - Interruptor de emergencia del servidor (`LUNA_2921_APAGADO`) y pausa por empresa.
  - El modo 4 exige autorización registrada.
  - Antiduplicados por id del mensaje. Sin control de duplicados, no atiende.
- Borrador SQL **no aplicado**: [sql/luna_2921_modos_borrador.sql](../sql/luna_2921_modos_borrador.sql) y su [reversión](../sql/luna_2921_modos_borrador_revertir.sql). **14/14** en PostgreSQL aislado ([pruebas-sql.json](evidencias/luna2921/pruebas-sql.json)).
- Pruebas JS: **12**. Entre ellas, que el modo 3 produce el mismo texto que el laboratorio y que **ninguna Edge Function publicada importa luna29**.
- Parche del agente documentado, no aplicado: [PUBLICACION §3](CRM_LUNA_ETAPA_2_9_2_1_PUBLICACION.md).

## 11. «Ver cómo buscó Luna» (sección 8) y correcciones para 3.0

[LunaPrivada.jsx](../src/components/whatsapp/LunaPrivada.jsx) muestra:

- El mensaje y la intención.
- Marca, modelo, cilindraje y año.
- Cada pieza con su cantidad y si es de un par, el lado, la posición y el color, las medidas y especificaciones, la marca del repuesto, y si es original, alterno o juego.
- Los ajustes («El de 5 pines») y los pasos del lector (par por lado, especificación que no es pieza, juego de cuatro…).
- La normalización y los filtros por nivel.
- Los resultados con existencia, precio, cantidad pedida, importe y si entra al subtotal.
- Los descartados con descripción, existencia, precio de lista y motivo.
- Los subtotales confirmado y provisional, los cambios detectados antes de responder, la decisión del supervisor (afirmaciones autorizadas y bloqueadas) y los tiempos por etapa.

Cada corrección humana guarda la evidencia en el formato **`luna_correccion_v1`**: motor, moto, piezas con especificaciones y líneas con `precio_centavos`. Es el formato que leerá la memoria visual 3.0. Se recorta para no pasar el límite de 8000 bytes de la columna.

## 12. HERMES COMERCIAL 50 y A/B (secciones 9 y 10)

Detalle completo: [EXAMEN_50](CRM_LUNA_ETAPA_2_9_2_1_EXAMEN_50.md).

- **Diseño**:
  - 50 conversaciones y **215 turnos del cliente**, entre 4 y 7 por conversación.
  - 12 reales anonimizadas y 38 sintéticas.
  - Expectativas escritas **antes** de ejecutar.
- **A/B con el mismo catálogo ficticio y las mismas expectativas**:
  - A (motor de `2cbfcc3f9`, extraído con `git show`): **17/50**, 22 parciales, 11 fallidas, **2 críticos**.
  - B: **50/50, 0 críticos**.
- **Primera corrida de B, antes de corregir el motor**: 29/50 con 11 críticos.
  - Una causa era del **verificador**: los precios de las opciones no contaban como respaldados. Se corrigió validándolos contra el catálogo.
  - El resto eran defectos reales (§4).
  - **Ninguna expectativa se modificó.**
- **Sobreajuste**: el 50/50 se midió sobre la misma muestra con que se corrigió. **Se recomienda que Codex escriba un examen ciego** (§15).
- **Inventario real (solo lectura)**: **50/50, 0 errores críticos**, 0 precios inventados, 0 existencias falsas, 0 totales incorrectos y 0 fugas, en 215 turnos y 95 productos cotizados. 10 comprobaciones son **NO VERIFICABLES**: 8 montos propios del catálogo ficticio y 2 decisiones que dependen de la existencia. Antes de clasificarlas, la cifra bruta era 41 aprobadas y 9 parciales, también con 0 críticos ([examen50-real-solo-lectura-sin-clasificar.json](evidencias/luna2921/examen50-real-solo-lectura-sin-clasificar.json)). Tiempo con la API de administración: mediana 0.7 s y p95 9.9 s por turno.
- **No es una ejecución de GPT-6 Luna**: es el motor determinista.

## 13. Pruebas (sección 11)

| Suite | Resultado |
|---|---|
| [tests/luna29.test.js](../tests/luna29.test.js) + [tests/lunaPrivada.test.js](../tests/lunaPrivada.test.js) (las 132 anteriores) | **132/132**. Una expectativa anterior cambió; ver la nota debajo |
| [tests/luna2921.test.js](../tests/luna2921.test.js), nueva: fallos 1 y 2, pares, precios, diccionario, memoria, intenciones, 21 manipulaciones, examen 50, integración, fidelidad del ficticio | **122/122** |
| [tests/lunaFuenteVentas.test.js](../tests/lunaFuenteVentas.test.js), nueva: paginación de marcas y modelos, errores del diccionario, suplidor | **4/4** |
| **Total Luna** | **258/258** |
| Paridad del inventario ficticio con `get_productos_paginados` real (PostgreSQL aislado, intercalación C) | **79/79** |
| Borrador SQL de modos (PostgreSQL aislado) | **14/14** |
| Compilación de la interfaz (`vite build` a una carpeta temporal, no a `dist/`) | **OK** |
| Suite completa del proyecto (`npx vitest run`) | 2068/2074 en la corrida completa. Las 6 fallas son de PDF, ticket e-CF, secretos y cliente genérico, ajenas a Luna, y **pasan al correrlas aisladas** (30/30 y 13/13): tiempos agotados por la carga de la corrida completa |

**Expectativa anterior que cambió (documentado).** En [scripts/luna2912/casos.mjs](../scripts/luna2912/casos.mjs), C14 «cadena para CG200» esperaba el código CD-CG200. Al ampliar el catálogo ficticio con 3 cadenas para la CG200 (428-118, 428-120 y 520-118), lo correcto pasa a ser **preguntar cuál**: `requiere_aclaracion`. Se cambió por la ampliación del catálogo, no para aprobar.

## 14. Revisión de alta profundidad y candado

`/code-review high` sobre [src/lib/lunaFuenteVentas.js](../src/lib/lunaFuenteVentas.js) y [inventarioFicticio.mjs](../supabase/functions/_shared/luna29/inventarioFicticio.mjs) en **4 pasadas**; la última incluyó también LunaPrivada.jsx. Hallazgos corregidos:

| Hallazgo | Severidad | Estado |
|---|---|---|
| Marcas y modelos cortados a 1000 filas sin error, o a menos si el servidor tiene «Max rows» menor | importante | **Corregido**: se pagina hasta recibir una página vacía. Pruebas con 1000 y con 500 por página |
| El orden del ficticio no era el de la base. Producción usa `en_US.UTF-8` (consultado en solo lectura); los NULL no iban al final | importante | **Corregido de forma aproximada**: orden `en_US` con ICU, NULL al final y, en empate, primero la de menos puntuación. La paridad usa `C` (`colacion: 'C'`). **Pendiente**: comprobarlo contra un PostgreSQL `en_US` |
| ILIKE: comodines `%`, `_` y `\`, y NULL | importante / menor | **Corregido**: el patrón completo como en SQL; NULL no pasa |
| Equivalentes: orden, existencia y original; preferido por defecto | menor | **Corregido**: como `sugerir_equivalentes_disponibles` (preferido, existencia, margen; NULL primero) |
| Evidencia de la corrección por encima de 8000 bytes | importante | **Corregido**: recorte con prueba |
| `btrim`, conteo de consultas, contador de fallos simulados, caché de expresiones, tope de 50 000, 42883, precio de lista de los descartados, `precio_centavos` | menores | **Corregidos** |
| Si el diccionario falla, la sesión se queda sin él | ya existía | **Corregido**: se reintenta en el turno siguiente sin volver a cargar marcas y modelos |
| El suplidor no distingue «consulta fallida» de «sin respaldo» | ya existía | **Pendiente**: `verificarSuplidores` (módulo del agente publicado) devuelve lo mismo en los dos casos. Arreglarlo exige cambiar ese módulo. Mientras tanto, una falla nunca se vuelve «confirmado» |
| El ficticio no aplica la vigencia de 24 h del suplidor | menor | **Pendiente**, documentado en el archivo |
| Paginación por posición (si se agregan filas mientras carga) | menor | **Pendiente**, de bajo impacto |

**Candado:** **NO se aprobó.** Cada pasada encontró algo nuevo y la regla es no aprobar huellas sin revisión. Se deja para la **revisión independiente de Codex**. El candado solo bloquea publicar, y en esta etapa no se publica nada.

## 15. Riesgos y pendientes

1. **Sobreajuste del examen.** Recomendación: 20 o más conversaciones ciegas escritas por Codex, en grupos parecidos, sin ver el motor.
2. **Candado sin aprobar** (§14).
3. **Suplidor**: no distingue falla de «sin respaldo» (§14).
4. **Intercalación en_US** aproximada en el ficticio (§14). Afecta solo al laboratorio ficticio, no al real.
5. **Rendimiento**: B hace unas 5.3 consultas por turno frente a 3.6 de A, porque recotiza la lista completa al agregar piezas. Con el inventario real, p95 de 9.8 s con la API de administración (una consulta a la vez); en producción el cliente es directo.
6. **La regla «una persona dio otro precio → derivar»** también deriva si la persona se equivocó de pieza. Es lo prudente, pero puede derivar de más.
7. **Elegir entre opciones por palabras** («la de 100 BM150») exige que la combinación sea única. Si hay 2 o más, se vuelve a preguntar.
8. **Origen real de 12 conversaciones**: están anonimizadas y reescritas; no son textos literales.
9. **GPT-6 Luna**: ninguna cifra mide su redacción. Haría falta una corrida de pago autorizada.

## 16. Costos

0 llamadas de IA y **US$0** en todas las pruebas, el examen y las corridas reales. Las lecturas del inventario real usan la API de administración en solo lectura, sin costo por consulta.

## 17. Archivos

**Motor**, en [supabase/functions/_shared/luna29/](../supabase/functions/_shared/luna29/):

- Nuevos: `especificaciones.mjs`, `integracionCrm.mjs`.
- Cambiados: `moto`, `pedido`, `estado`, `intencion`, `buscador`, `cotizacion`, `supervisor`, `respuesta`, `motor` (VERSION `luna-2.9.2.1`), `diccionario` (127 conceptos), `catalogoFicticio` (+33 productos de prueba) e `inventarioFicticio`.

**Laboratorio**: [LunaPrivada.jsx](../src/components/whatsapp/LunaPrivada.jsx) y [lunaFuenteVentas.js](../src/lib/lunaFuenteVentas.js).

**Scripts**, en [scripts/luna2921/](../scripts/luna2921/):

- `auditoria-rapida.mjs`
- `probar-loncin.mjs`, `probar-platina.mjs`, `probar-pares.mjs`
- `examen50.mjs` y `examen50/conversaciones.mjs`
- `comparar.mjs`, `vocabulario.mjs`, `probar-sql.mjs`, `comun.mjs`

Cambios menores en scripts anteriores:

- [luna2912/probar-loncin.mjs](../scripts/luna2912/probar-loncin.mjs): la guarda de ejecución ya no se activa al importarlo desde otro script.
- [luna2912/paridad-sql.mjs](../scripts/luna2912/paridad-sql.mjs): usa `colacion: 'C'`.
- [luna2912/casos.mjs](../scripts/luna2912/casos.mjs): C14 (§13).

**SQL**, borradores no aplicados: `sql/luna_2921_modos_borrador.sql` y `sql/luna_2921_modos_borrador_revertir.sql`.

## 18. Evidencia de que no se envió ni se publicó nada

- Ninguna Edge Function cambió desde el inicio de la etapa: `auditoria-rapida --solo-lectura`, comprobación `edge functions sin despliegues`.
- No hay funciones ni tablas `luna29_*` en producción (`nada de 2.9 aplicado`).
- `crm_ia_config.modo = 'luna'` sin cambios.
- El motor no tiene código de envío. La integración solo devuelve acciones. Las pruebas bloquean la red (`fetch`) y verifican 0 llamadas.
- `dist/` no se tocó: la compilación se hizo en una carpeta temporal.

## 19. Comandos de auditoría rápida

```bash
node scripts/luna2921/auditoria-rapida.mjs --sin-produccion    # suites, paridad, SQL en banco, Platina/pares/Loncin, examen 50, A/B
node scripts/luna2921/auditoria-rapida.mjs --solo-lectura      # inventario real READ ONLY + estado de producción
node scripts/luna2921/probar-platina.mjs [--ficticio]
node scripts/luna2921/probar-pares.mjs   [--ficticio]
node scripts/luna2921/probar-loncin.mjs  [--ficticio]
node scripts/luna2921/examen50.mjs [--solo-lectura] [--motor <carpeta>] [--json <archivo>]
node scripts/luna2921/comparar.mjs [--base <commit>]
node scripts/luna2921/vocabulario.mjs [--ficticio]
node scripts/luna2921/probar-sql.mjs
npx vitest run tests/luna29.test.js tests/lunaPrivada.test.js tests/luna2921.test.js tests/lunaFuenteVentas.test.js
```

Todos son seguros por defecto y dan PASS / FAIL / OMITIDO / NO VERIFICABLE.

## 20. Checklist para Codex

- [ ] «Para Platina 100 necesito pistón estándar y juntas de cilindro» con el inventario real: sin Wstandar, Y-6221 a RD$549.99
- [ ] «…guardalodo delantero blanco y dos espejos»: los dos espejos (360530272-0001 y 360500269-0001)
- [ ] Loncin original: RD$1,485.00 / RD$2,143.49
- [ ] Conversación de memoria: total sin espejos; la Platina no se mezcla
- [ ] Las 21 manipulaciones del supervisor
- [ ] HERMES COMERCIAL 50 en ficticio y en real; A/B
- [ ] Examen ciego propio, recomendado
- [ ] Revisión independiente y, si corresponde, aprobación del candado
- [ ] Borrador SQL de modos en un banco propio
- [ ] Confirmar que no hay despliegues ni SQL aplicado

## 21. Commits

| Hash | Commit |
|---|---|
| `deac37791f2a33ecb4816f06f2570a40696701d6` | Luna 2.9.2.1: motor — «estándar» nunca es marca (Wstandar), pares por lado, especificaciones, ajustes elípticos y supervisor independiente |
| `05706ab0c37cefdb783910cbb69b7e00cf021835` | Luna 2.9.2.1: laboratorio — precios exactos por defecto, «Ver cómo buscó Luna» ampliado y fuente de lectura corregida |
| `edac994a985cd684755dd00c812bbdb286328612` | Luna 2.9.2.1: pruebas — fallos de Codex, pares, memoria, 21 manipulaciones del supervisor, integración apagada y fidelidad del ficticio |
| `afd31bcec8394f0f725b56c31f72208469a0a63c` | Luna 2.9.2.1: scripts (HERMES COMERCIAL 50, A/B, Platina/pares/Loncin, vocabulario, auditoría rápida) y borrador SQL de modos (NO aplicado) |
| `9e2fa7c9a173bd42c1efede0925ca96ef89acc2a` | Luna 2.9.2.1: informe para Codex, examen 50, diccionario, publicación y evidencia |

Además, el commit que agrega esta tabla al informe.
