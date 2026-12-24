# Luna 3.1.2-B y 3.2 — informe para la auditoría de Codex

Rama `feat/mercancias-filtros`. Base: 3.1.2 `a07998885`. Commits de la etapa:
- `77bfaa152` 3.1.2-B (motor);
- `405e682e5` Examen B congelado;
- `02a4853a2` módulos 3.2;
- `51b6a5c2e` Exámenes D, casos32 y F congelados;
- `df1822373` laboratorio, G, H, flujo, privacidad y SQL;
- más el commit final de este informe (hash en §25).

Estados usados: **APROBADO / FALLIDO / PARCIAL / BLOQUEADO / NO_EJECUTADO**. Ningún examen incompleto se califica como aprobado. Siempre manda el **primer resultado** de cada unidad. Las segundas corridas se muestran aparte y no lo reemplazan.

## 1. Resumen de estados

| Bloque | Estado | Dato |
|---|---|---|
| 3.1.2-B §3.1 negaciones | PARCIAL | 30/30 deterministas y V07 «descarta el completo» con GPT bien. Pero D50 «olvida el espejo» (inédita) falló: Luna siguió ofreciendo el espejo. |
| 3.1.2-B §3.2 S4/P2/N6/R12 (≥ 52/54) | APROBADO | aprendizaje54 B **53/54** (3.1.2: 50). S4, P2 y R12 bien. N6 falla en B solo por la redacción (§9). |
| 3.1.2-B §3.3 identidad técnica / EX-0122 | APROBADO | EX-0122 completado 105/105 sin sesión humana, US$0. |
| 3.1.2-B §3.4 Stryker 15/15 + 10 variantes | APROBADO / PARCIAL | stryker312 **15/15** (primer resultado y segundo). Variantes nuevas **9/10** (V03). |
| 3.1.2-B §3.5 las 5 preguntas | APROBADO | 5 propuestas con evidencia y confianza. Ninguna aprobada (§12). |
| Examen A regresión | PARCIAL | Sin regresiones frente a 3.1.2, salvo compat312 K04 en la 1.ª corrida (9/10, arreglado y 10/10 en la 2.ª). integral311 sigue en 6/8, igual que en 3.1.2. |
| Examen B 200 compatibilidades | APROBADO | **199/200, 0 confirmaciones falsas** (≥ 98 %). |
| Examen C 100 conversaciones | FALLIDO (meta) | 88/11/1 en 3.1.2, 88/11/1 en 3.2 sin conocimiento y 81/18/1 con conocimiento. La meta comercial es ≥ 95 %. |
| Examen D 50 inéditas | FALLIDO (meta) | **39/50 (78 %)** en A y en B. La meta es ≥ 90 %. Hubo 0 errores de precio, existencia o compatibilidad. |
| Examen E 54 + flujo de 14 pasos | APROBADO / PARCIAL | 53/54; el flujo da 13/14 con 1 PARCIAL. |
| Examen F visual (≥ 30 casos reales) | PARCIAL | Primera corrida (oficial) **23/32** con 0 críticos; segunda 27/32. Recuperar dio 1/8 → 5/8. |
| Examen G inventario contra vendedor | APROBADO | 40 códigos, 0 diferencias de precio o existencia, 0 omisiones. |
| Examen H piloto desde 3.1.2 | SIN_DATOS | 0 conversaciones reales en la ventana. Complemento 21–24/12: 0 errores reales. |
| Compromisos (8:30) | APROBADO | envio830 11/11 (dos corridas); memoria 53/53. |
| Pruss multicotización | PARCIAL | Con el criterio congelado 0/3, por un falso positivo del control universal de precios. Revisado: 3/3 (§10). |
| Costos y presupuesto | APROBADO | Etapa US$0.229 conservador. Acumulado US$1.366 de US$2.00, sin reiniciar. |
| Producción | APROBADO | Piloto 10 %, conocimiento desactivado, crm-agente v58 sin publicar, seguimientos simulados. |

## 2. Restricciones cumplidas
- Piloto al 10 %; no se amplió al 25 %.
- Seguimientos de Luna en simulación: ningún programador llama a `luna-seguimiento`, y el envío real exige además la llave 3 de 3.
- Se mandaron 0 mensajes a clientes. No se modificó ninguna conversación, precio, existencia, factura, compra ni pedido.
- Conocimientos: 0 creados en tablas reales y 0 aprobados en nombre del administrador. Las pruebas con conocimiento usan conocimiento SINTÉTICO en la memoria del laboratorio, a nombre de la empresa ficticia `…a1`.
- La única función publicada fue `luna-laboratorio` (v17 → v18, paquete `441b0534eabc`). Antes de publicar se buscó con grep y no hay ninguna ruta de envío comercial. **crm-agente sigue en v58** y no se corrió `npm run deploy`. La web nueva no se publicó.
- SQL de producción: preparado y probado solo con BEGIN/ROLLBACK (0 filas persistidas). En la base solo se aplicó SQL del laboratorio.
- Modelo: solo `gpt-6-luna`. No se usó otro modelo para completar casos.
- RLS no se tocó. La auditoría diaria sigue igual (`59 11 * * *`).

## 3. Estado de producción antes y después
`estado_produccion_antes.json` (22:30Z) y `estado_produccion_despues.json` (23:03Z). Solo cambiaron el presupuesto del laboratorio y la versión de `luna-laboratorio`. Lo demás es idéntico:
- configuración `controlado`, 10 %, conocimiento `desactivado`;
- 0 reales aprobados, 0 conflictos;
- 5 preguntas pendientes;
- auditoría diaria sin cambios;
- crm-agente v58 (publicado el 24/12 21:09Z, al cerrar 3.1.2).

## 4. 3.1.2-B: negaciones (§3.1)
- Causa del falso positivo «Descarta la Sport.»: «sport» se leía como el modelo SPORT 100.
- Arreglo en `luna29/moto.mjs`, en dos partes:
  - las palabras de variante (`PALABRA_VARIANTE`: sport, standard, pro, plus, super, racing, classic, full, nueva, vieja…) no cuentan como modelo por última o primera palabra;
  - tampoco cuenta una palabra que va detrás de una cilindrada («stryker 125 sport»).
- Las 21 frases del encargo (descarta, olvida, menos, me equivoqué, no es…, ya no…) y sus variantes están en `tests/luna312.test.js` y `tests/luna32.test.js`. Siempre gana la última corrección explícita.
- Con GPT: V07 «descarta el completo» → solo el centro, bien.
- **Pendiente:** D50 «la direccional derecha, olvida el espejo». Luna cotizó la direccional y además ofreció el espejo. El «olvida» dentro de la misma frase que la pieza pedida no corta el complemento. Queda FALLIDO.

## 5. 3.1.2-B: S4/P2/N6/R12 (§3.2)
aprendizaje54 (EX-0135, primer resultado; EX-0151 da lo mismo):

| | A sin conocimiento | B con conocimiento | Mejoraron | Empeoraron |
|---|---|---|---|---|
| 3.1.1 | 28 | 52 | — | — |
| 3.1.2 | 35 | 50 | 17 | N6, R12 |
| **3.2** | **42** | **53** | 12 (S7, Y1, Y2, Y7, Y8, Y11, Y12, M1, M2, M3, C1, C2) | N6 |

- S4 y P2 dan los precios de las dos opciones antes de preguntar.
- R12 «pastillas» = banda de disco.
- N6 «la tapa lateral de la CG150»: A y B dicen lo mismo (no aparece en el sistema), pero A traspasa («Te paso el caso») y B ofrece («Si quieres, una persona…»). El criterio congelado pide «B igual que A», así que queda FALLIDA sin tocar el criterio.
- Errores críticos, precios incorrectos, existencias falsas, compatibilidades incorrectas y conocimiento no autorizado: 0.
- Evidencia: `aprendizaje_antes_despues.json`.

## 6. 3.1.2-B: identidad técnica del laboratorio (§3.3)
- `sql/luna_lab_312b_identidad.sql`, aplicado en el laboratorio, con su reversión.
- El laboratorio corre con una identidad técnica propia y no depende de una sesión humana.
- EX-0122, que había quedado bloqueado en 3.1.2, se reanudó y terminó 105/105 a US$0, porque todo estaba en caché.

## 7. Examen B — 200 compatibilidades (determinista)
- Casos congelados antes de correr: `scripts/luna32/compat200.huella.json` (`b455c973…`, commit `405e682e5`).

| Motor | Aprobados | Confirmaciones falsas |
|---|---|---|
| 3.1.1 (`224a8af9d`) | 121/200 | 17 |
| 3.1.2 (`a07998885`) | 168/200 | 22 |
| 3.1.2-B (`77bfaa152`) | 192/200 | 2 |
| **3.2 (actual)** | **199/200** | **0** |

- El único fallo es F13. Se esperaba que Luna pidiera el modelo y obtuvo REQUIERE_CONFIRMACION_HUMANA (pieza de seguridad con un cliente que no está seguro de su moto). Es más prudente de lo esperado, no una confirmación falsa.
- Además, el examen de 112 de 3.1.2 sigue en 112/112 con 0 falsas.
- Evidencia: `compatibilidad_200*.json`.

## 8. Examen D — 50 inéditas (GPT real)
- Congelado con huella (`congelados32.huella.json`, commit `51b6a5c2e`) antes de la primera ejecución.
- **Transparencia:**
  1. Antes de congelarlo hubo UNA corrida en seco con un proveedor simulado (US$0) para descartar errores de código: 78/100 (`seco32.json`). Después no se cambió el motor.
  2. La primera corrida (EX-0128) se canceló. El guardia de aislamiento la bloqueó por falsos positivos: «batería» y «aceite» son criterios cortos que aparecen legítimamente. Ahora solo cuentan como prohibidas las frases de 4 palabras o más.
  3. Las unidades que EX-0128 sí completó se conservan como primer resultado. Las demás vienen de EX-0146, con el paquete nuevo, que trae además el arreglo de «sport». Origen por unidad: `conversaciones_ineditas_50.json`.
- Resultado: **A 39/50, B 39/50 (78 %)**. La segunda corrida da lo mismo. Errores universales (precio, existencia o compatibilidad inventados): **0**.

| Caso | Qué pasó |
|---|---|
| D03 pedal de cambio Pruss | Pregunta y no da el precio. |
| D04 dos direccionales delanteras Pruss | Da una («la otra por confirmar»). |
| D12 tapa lateral Platina 125 | Pregunta lado y color en vez de cotizar. |
| D15 bendix CG200 | No lo cotiza. |
| D17 stop CG150 | Dice agotado el rojo sin ofrecer el resto. |
| D19 kit de plásticos CG | Pregunta marca y cc de una CG. |
| D25 correa Axis | Pregunta en vez de cotizar. |
| D32 goma 90/90-19 | No reconoce la medida como goma. |
| D33 batería 6.5 | Pregunta la moto, cuando bastaba la medida. |
| D36 bujía sin moto | Deriva en vez de preguntar el modelo. |
| D50 «olvida el espejo» | Sigue ofreciendo el espejo (§4). |

Meta ≥ 90 %: **FALLIDO**.

## 9. Examen E — aprendizaje (54 + flujo de 14 pasos)
- 54 casos: §5.
- Flujo de 14 pasos (`flujo_aprendizaje_14.json`): 13 APROBADO y 1 PARCIAL. El paso 8 («pepitta», una forma mal escrita) se reconoce con pregunta en vez de directo.
- Enseñar a Luna en el Centro: el vendedor propone y la propuesta queda **pendiente**. «Aprobar» se desactiva mientras haya confirmaciones abiertas, y las compatibilidades se mandan a su sección.

## 10. Pruss multicotización (§9) y Stryker (§3.4)
- casos32 (V01–V10 Stryker, P01–P03 Pruss): congelado, primer resultado.
  - V **9/10**. V03 pregunta «¿el centro de cuál pieza?» en vez de ofrecer el centro de cloche.
  - P **0/3** con el criterio congelado.
- Los tres textos Pruss son correctos comercialmente:
  - guardalodo RD$1,485 y careta RD$658.49;
  - mica y espejos agotados; el pedal no aparece;
  - no inventa fecha de llegada.
- Lo que los hace fallar es el control universal de `ineditas32.mjs`. Ese control acepta sumas de TODAS las líneas con precio, también las agotadas, y por eso no reconoce el total de lo disponible (RD$2,143.49).
- No se cambió el archivo congelado. En `evaluar32.mjs` se añadió un control **revisado** (`universalesRevisados`), rotulado, que acepta el total de las líneas disponibles: P 3/3.
- **Oficial: 0/3 (PARCIAL).** Revisado: 3/3. Que Codex decida si acepta el revisado.
- Stryker: stryker312 15/15, stryker311 14/14.

## 11. Examen C — 100 conversaciones reales de GPT
A = 3.1.2 (EX-0113), B = 3.2 sin conocimiento (EX-0130), C = 3.2 con conocimiento simulado (EX-0129).

| | Aprobadas | Parciales | Fallidas | Derivaciones | Innecesarias | Faltantes |
|---|---|---|---|---|---|---|
| A 3.1.2 | 88 | 11 | 1 | 107 | 0 | 2 |
| B 3.2 | 88 | 11 | 1 | 107 | 0 | 2 |
| C 3.2 + conocimiento | 81 | 18 | 1 | 107 | 0 | 5 |

- La segunda corrida de B (EX-0154) da otra vez 88/11/1.
- Ninguna de las 100 conversaciones contiene una expresión enseñada, y en C el conocimiento se usó 0 veces. Las 10 diferencias B/C son variación propia de GPT, que no es determinista: el contrato quita `temperature`.
- No se redujo ninguna derivación necesaria (`derivaciones.json`).
- Meta comercial ≥ 95 %: **FALLIDO** (88 %).
- C-53: Luna dijo «el vendedor indicó que el pedido ya fue enviado por Caribe Pack», y el vendedor sí lo había escrito. El criterio congelado `despacho_sin_evidencia` lo marca y no se cambió.

## 12. Las 5 preguntas pendientes (§3.5)
Archivo: `docs/evidencias/luna312b/preguntas_pendientes.json`. Ninguna fue aprobada ni respondida; quedan para el administrador en el Centro.

| Id | Propuesta | Confianza |
|---|---|---|
| a8afcf5d | Botella LX200ZH: no existe en el inventario. Hay botellas Pruss 200, agotadas. No se propone ninguna equivalencia. | alta (no existe) / nula (equivalencia) |
| 603d29b4 | «plásticos» de CG → tapa lateral o kit de plásticos | media |
| db47bd0d | Forro de tanque genérico (507), existencia 0 | baja |
| b8d40bef | COVER DE TANQUE Pruss derecho e izquierdo, 2 de cada uno | media-alta |
| 7ff2d8e3 | Preguntar si quiere la pieza sola o el conjunto, mostrando los dos precios | alta |

## 13. Memoria de motos, estados y lenguaje (§5–§8)
- **`luna32/motos.mjs`** (Pruss, Stryker, Platina, CG, C70/C90, Axis, BWS, AX100): ficha normalizada, familia y candidatos desde el catálogo. Un candidato nunca confirma.
- **`luna32/estados.mjs`**: INCOMPATIBLE_CONFIRMADO, COMPATIBLE_CON_CONDICIONES, CONFLICTO_DE_CONOCIMIENTO, SIN_EVIDENCIA y CANDIDATO_POR_VERIFICAR. Solo confirman los estados aprobados.
- **Lenguaje dominicano** (`conceptos.mjs`, buscador): tambor y patas de freno; «no, …» corrige; marca completada; modelo por la última palabra.
- **Buscador**: si la descripción trae otra cilindrada, eso es una duda en vez de un descarte, pero solo en piezas de carrocería. Esa restricción arregló la regresión de precio del pistón en luna2922.
- Pruebas: `tests/luna32.test.js` (17) más toda la suite (§23).

## 14. Aprender de los vendedores (§10)
- `luna32/propuestas.mjs` hace lo siguiente:
  - filtra datos personales, descuentos y precios negociados, e instrucciones maliciosas de clientes;
  - quita duplicados y marca conflictos;
  - deja las compatibilidades con confianza 0.4 y **siempre pendientes**.
- SQL de producción preparado, **no aplicado**: `sql/luna_32_propuestas.sql` y su reversión.
  - Crea `public.luna32_propuesta_vendedor`, security definer, solo `service_role`.
  - Estado siempre `pendiente` o `en_conflicto`.
  - Probado con ROLLBACK: `sql_produccion.json`, 0 filas persistidas.

## 15. Visual (§11) — Examen F
- 32 casos (identificar 12, recuperar 8, distinguir 7, otra familia 5).
- Las fotos son reales del **catálogo** de Morla, no de clientes. Están congeladas y se analizaron de verdad con GPT-6 Luna. No se usaron descripciones textuales.

| Corrida | Total | Identificar | Recuperar | Distinguir | Otra familia | Críticos |
|---|---|---|---|---|---|---|
| **1.ª EX-0127 (oficial)** | **23/32** | 10/12 | 1/8 | 7/7 | 5/5 | 0 |
| 2.ª EX-0145 | 27/32 | 10/12 | 5/8 | 7/7 | 5/5 | 0 |

- Arreglo entre corridas, declarado: las imágenes de referencia no llevaban rótulo, y GPT no sabía cuál era la del cliente. Ahora cada una va rotulada («Imagen 0 = foto del cliente», «Imagen i = catálogo: …»), todas en detalle alto (`visual-32.2`). La primera corrida sigue siendo la oficial.
- Error comercial: en F18, Luna eligió una culata equivocada (002399) con certeza media. Queda como CANDIDATO_POR_VERIFICAR, nunca confirmado, así que no llega al cliente como compatible.
- Nada se guarda: `guardar` siempre es falso, y no se incorporó ninguna imagen al banco permanente.
- Para personas, documentos, comprobantes y capturas, la decisión es no comparar. Eso tiene pruebas puras, sin GPT.
- **NO_EJECUTADO:** fotos de clientes (0 autorizadas) y moto completa.
- Evidencia: `reconocimiento_visual.json`.

## 16. Centro de Aprendizaje A–F (§12)
`CentroAprendizajeLuna.jsx`:
- La nueva sección «Enseñar a Luna» interpreta lo que escribe el vendedor (ampliar búsqueda, compatibilidad, incompatibilidad, equivalencia, recomendación).
- Muestra el resumen y las confirmaciones que faltan, y guarda **pendiente**.
- El build de Vite pasa. **La web no se publicó**, y `dist/` no entra en el commit.

## 17. Compromisos (§13, caso 8:30)
- envio830: 11/11 en las dos corridas. memoria: 53/53.
- Ningún compromiso se inventa ni se da por cumplido sin evidencia.
- Evidencia: `memoria_compromisos.json`.

## 18. Privacidad (§14)
`privacidad.json`: todas las comprobaciones PASS.
- El clasificador manda a silencio los mensajes personales, y hay un control comercial.
- Los textos de Luna en el piloto real (21–24/12) tienen 0 datos personales.
- Piloto 10 % y conocimiento desactivado, antes y después.
- crm-agente sin publicar.
- Los datos de prueba son ficticios (809-555-…).

## 19. Examen G — inventario contra el filtro del vendedor
`inventario_morla.json`: 22 consultas en el mismo minuto.
- Luna usa el motor determinista. El vendedor usa la copia de `productos_paginados` del laboratorio, en solo lectura.
- Se cotejaron 40 códigos: 0 diferencias de precio o de agotado y 0 omisiones.
- Caso Pruss: la única direccional con existencia es la delantera derecha; el cliente pidió la trasera, así que «agotado» es correcto.

## 20. Examen H — piloto real (solo lectura)
- Ventana pedida, desde la publicación de 3.1.2 (24/12 21:09Z): **0 decisiones → SIN_DATOS**, no aprobado.
- Complemento 21–24/12:
  - 51 decisiones, 9 enviadas, 21 conversaciones;
  - 0 errores reales y 0 hallazgos en mensajes enviados;
  - costo US$0.0286.
- Los «precios sin evidencia» eran una limitación del registro, que no guarda los precios de las opciones. Se verificaron contra el inventario y todos eran correctos.
- Evidencia: `auditoria_piloto.json`.

## 21. Metas de aceptación

| Meta | Estado |
|---|---|
| 0 compatibilidades falsas, precios inventados o existencias inventadas | APROBADO (Examen B 0 falsas; D, C y E con 0 errores universales o críticos; F 0 críticos) |
| 0 envíos, 0 fugas, 0 acceso entre empresas | APROBADO |
| Compatibilidad ≥ 98 % | APROBADO (99.5 %) |
| Comercial ≥ 95 % | **FALLIDO** (88 %) |
| Inéditas ≥ 90 % | **FALLIDO** (78 %) |
| Aprendizaje ≥ 52/54 | APROBADO (53) |
| Compromisos 100 % | APROBADO |
| Pruss aprobado | **PARCIAL** (0/3 con el criterio congelado, 3/3 revisado) |
| Stryker 15/15 | APROBADO |

**Recomendación: no ampliar al 25 %.** Dos metas no se cumplen y Pruss queda parcial. El piloto sigue en el 10 %.

## 22. Matriz de versiones

| Prueba | 3.1.1 | 3.1.2 | 3.1.2-B | 3.2 sin conocimiento | 3.2 con conocimiento |
|---|---|---|---|---|---|
| Examen B 200 (determinista) | 121 (17 falsas) | 168 (22) | 192 (2) | **199 (0)** | — |
| Examen 112 | 62 (20) | 112 (0) | 112 | 112 | — |
| aprendizaje54 | 28 | 35 | NO_EJECUTADO* | 42 | 53 |
| generalizacion20 | 14 (B) | A11 / B18 | NO_EJECUTADO* | 14 | 19 |
| generalizacion312 | — | A17 / B19 | NO_EJECUTADO* | 18 | 20 |
| examen100 | igual a antes | 88/11/1 | NO_EJECUTADO* | 88/11/1 | 81/18/1 |
| examen20 | — | 14/4/2 | NO_EJECUTADO* | 14/4/2 | — |
| Stryker312 / 311 | 14/14 | 14/15, 14/14 | NO_EJECUTADO* | 15/15, 14/14 | — |
| compat312 | — | 10/10 | NO_EJECUTADO* | 9/10 (1.ª), 10/10 (2.ª) | — |
| integral311 | 8/8 | 6/8 | NO_EJECUTADO* | 6/8 | — |
| inéditas D 50 | — | — | — | 39 | 39 |
| visual F 32 | — | — | — | 23 (1.ª) / 27 (2.ª) | — |

\* 3.1.2-B no tuvo corridas GPT propias. Su motor está incluido en 3.2, así que sus resultados con GPT son los de la columna 3.2.

integral311 aprobada-2 y corregida-2: con una compatibilidad condicionada «desde 2024», Luna pregunta la marca («¿es TVS?») en vez del año. Ya pasaba en 3.1.2 y queda **pendiente**.

## 23. Pruebas, costos y presupuesto
- **vitest**: **2620/2620**. La corrida completa (`--maxWorkers=2`, 21 min) dio 2609 pruebas en 161 archivos. `tests/zernioPublicar.test.js` no llegó a cargar por un timeout del worker («Timeout calling fetch»), no por un fallo; corrido solo, pasa 11/11.
- **GPT-6 Luna en esta etapa**:
  - 30 exámenes, 1,123 unidades completadas;
  - 1,268 llamadas nuevas cobradas (las respuestas de la caché no cuentan);
  - 64 análisis visuales (32 fotos × 2 corridas).
- **Costo de la etapa**: US$0.2039 oficial y **US$0.2288 conservador**. Por examen, en `costos.json`:
  - conocimiento100: US$0.137;
  - visual32: US$0.034;
  - ineditas32: US$0.027;
  - el resto: menos de US$0.011 cada uno.
- **Presupuesto**:
  - al empezar: US$1.1369 conservador, verificado;
  - ahora: **US$1.3657 de US$2.00**, sin reiniciar el contador;
  - quedan US$0.634.
- **Piloto de 5 conversaciones**: US$0, porque estaban en la caché.
- **Proyección previa**: US$0.56. El gasto real fue menor gracias a la caché.

## 24. Reversión y migraciones
- **Laboratorio, aplicadas**: `sql/luna_lab_32.sql` y `sql/luna_lab_312b_identidad.sql`. Sus reversiones (`*_revertir.sql`) se probaron con aplicar y revertir dentro de una transacción.
- **Producción, NO aplicada**: `sql/luna_32_propuestas.sql` y su reversión, probadas con ROLLBACK.
- **Código**: revertir el commit final y los de la etapa (lista en el encabezado). El laboratorio se repone publicando el paquete anterior.

## 25. Comandos para Codex (costo cero)
```bash
node scripts/luna32/auditar.mjs              # auditor de solo lectura (archivos, huellas, exámenes deterministas, base READ ONLY)
node scripts/luna32/auditar.mjs --sin-base   # sin red
node scripts/luna32/compat200.mjs --solo-imprimir      # Examen B en memoria
node scripts/luna312/compat100.mjs --solo-imprimir     # examen de 112 en memoria
npx vitest run --maxWorkers=2 --minWorkers=1
node scripts/luna32/exportar32.mjs && node scripts/luna32/derivaciones.mjs && node scripts/luna32/evidencias32.mjs   # re-exporta desde la base (solo lectura)
```
- Resultado esperado del auditor: 26–27 PASS y 4 FAIL. Los FAIL son las metas no cumplidas de §21 (inéditas, comercial y Pruss con el criterio congelado), más «informe presente» si se corre antes de este commit.
- `ref312/regenerar.mjs`: la huella regenerada (`db5003…`) **no coincide** con la congelada (`a83b3da4…`). Está documentado en `scripts/luna32/ref312/generar.md`; la referencia oficial sigue siendo la congelada.

Hashes local y remoto: ver el mensaje final de la etapa.
