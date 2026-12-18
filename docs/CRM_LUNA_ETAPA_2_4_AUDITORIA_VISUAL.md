# Luna 2.4 — Auditoría del reconocimiento fotográfico actual

Repuestos Morla · 18/12/2026 · Lecturas de producción en solo lectura. No se cambió nada ni se envió ningún mensaje.
Informe principal: [CRM_LUNA_ETAPA_3_0_AUDITORIA_CODEX.md](CRM_LUNA_ETAPA_3_0_AUDITORIA_CODEX.md).

**Qué significa cada clase de evidencia:**
- **[C]** verificado mediante código.
- **[P]** verificado en producción mediante lectura: el paquete desplegado, la base o la API de administración.
- **[A]** verificado con prueba aislada.
- **[PARCIAL]** implementado parcialmente.
- **[NO]** no implementado.
- **[NV]** no verificable con la evidencia disponible.

## 1. Origen de la etapa 2.4 y cambios posteriores

- **Implementación original:** commit `9b9be9f52` (14/12/2026), «Reconoce fotos de repuestos, separa referencias y contrasta imágenes de catálogo en Hermes». Creó [fotoHermes.mjs](../supabase/functions/_shared/fotoHermes.mjs) y conectó `mirarFoto` y `verificarFoto` en `hermes-sugerir`.
- **Documentación:** no hay un documento de la etapa 2.4 en `docs/`. Lo único escrito es la sección «Etapa 2.4» de [scripts/examen-hermes/README.md](../scripts/examen-hermes/README.md), que describe un examen de 24 fotos **de catálogo**.
- **Cambios posteriores que tocan este flujo:**
  - `2d537c0b2`, `cc07fc817`, `5ac718c47` y `32b1f0884` (14/12): referencias, suplidores, memoria y compatibilidad.
  - `36e619f32`, `4124669c0`, `b6d003c5c` y `0202c3342` (15/12, etapas 2.6–2.6.3): aclaraciones y «distingue fotos, encargos y pagos».
  - `308e42485` (Codex, 18/12): `mencionaMoto` en agenteRespuesta.
- **Repositorio frente a producción** [P]: leí los paquetes desplegados con `GET /functions/{slug}/body`.
  - `hermes-sugerir` v91 se desplegó el 15/12 a las 18:11Z. **Contiene** `pedirOtraFoto`, el límite «Se requieren una o dos fotos» y `slice(-2)`. **No contiene** el cambio de Codex del 18/12 (`loncin[gk]`). Esa es una discrepancia: el repositorio tiene código que no está en producción.
  - `zernio-webhook` v21 (18/12, 00:16Z) contiene `attachments[0]`.
  - `crm-agente` v47 es del 16/12.

## 2. Recorrido real de una fotografía

| # | Etapa | Archivo · función · líneas | Entrada → salida | Errores · tiempo · reintentos | Qué se conserva / qué se pierde | Estado |
|---|---|---|---|---|---|---|
| 1 | Cliente → WhatsApp/IG/Messenger → Zernio | Externo | Foto, álbum o HEIC | — | — | [NV] |
| 2 | Webhook | [zernio-webhook/index.ts:116-118](../supabase/functions/zernio-webhook/index.ts#L116-L118), [:215-217](../supabase/functions/zernio-webhook/index.ts#L215-L217) | evento → fila en `sales_messages` (`message_type='image'`, `media_url`) | Firma HMAC. Sin reintentos propios | **Solo `msg.attachments[0]`**: los demás adjuntos del mismo mensaje se pierden. **No copia la imagen**: guarda solo la URL de Zernio. En 30 días hubo 10 «[Unsupported message]» en Morla | [C][P] |
| 3 | Aviso al agente | `crm-agente` [index.ts:168-177](../supabase/functions/crm-agente/index.ts#L168-L177) | imagen o texto → llama a `hermes-sugerir` con `verificar_foto: true` ([:202](../supabase/functions/crm-agente/index.ts#L202)) | Un tipo que no sea texto, imagen o comentario → «lo tiene que ver una persona» | — | [C] |
| 4 | Contexto | RPC `hermes_contexto_sugerencia` (producción) | conversación → `fotos` (máx. **2**, de las últimas **24 h**), `hubo_foto`, historial con «[mandó una foto]» | — | Las fotos tercera y siguientes no se ven | [P] |
| 5 | Ventana | `fotosDeAhora` ([agenteRespuesta.mjs:113](../supabase/functions/_shared/agenteRespuesta.mjs#L113)) | fotos → las de los últimos **30 min** desde la más nueva | — | Se pierden las de otra tanda | [C] |
| 6 | Descarga | `fotosListas` ([hermes-sugerir:410-432](../supabase/functions/hermes-sugerir/index.ts#L410-L432)) | URL de Zernio + `ZERNIO_API_KEY` → `data:` base64 | MIME en {jpeg, png, webp, gif}, máximo 5 MB. Si falla, la foto se quita y se cuenta en `fotos_perdidas`. Sin reintentos ni tiempo de espera explícito | **HEIC se descarta.** La imagen **no se guarda** | [C][P] |
| 7 | Mirada visual | `mirarFoto` ([:351](../supabase/functions/hermes-sugerir/index.ts#L351)) → `reconocerFoto` ([fotoHermes.mjs:71-92](../supabase/functions/_shared/fotoHermes.mjs#L71-L92)) | 1–2 fotos, `detail:'high'`, más el **texto de los 2 últimos mensajes del cliente recortado a 400 caracteres** → JSON (es_pieza, certeza, familia, pieza, marca, modelo, texto, código, referencia, medida, posición, color) | Más de 2 fotos lanza un error. `temperature 0`, `max_tokens 380` | `foto_vista` **vive solo en este turno** | [C][P] |
| 8 | Filtro de lo leído | `interpretarFoto` ([fotoHermes.mjs:10-31](../supabase/functions/_shared/fotoHermes.mjs#L10-L31)) | JSON → limpio. El modelo de la moto **solo se acepta si aparece escrito** en el texto visual o en esos 2 mensajes | — | Se pierde una moto dicha antes o reconocida a la vista | [C][A] |
| 9 | Pregunta de foto | `preguntaFoto` ([hermes-sugerir:212-215](../supabase/functions/hermes-sugerir/index.ts#L212-L215)) | → `pedirOtraFoto` ([fotoHermes.mjs:33-38](../supabase/functions/_shared/fotoHermes.mjs#L33-L38)) · texto fijo para certeza media · `preguntaDeFoto` | **Textos fijos** que no miran la conversación | — | [C][P] |
| 10 | Buscador | `redactar` (GPT-6 Luna con herramientas MCP `buscar_piezas`…) con las fotos adjuntas ([:647](../supabase/functions/hermes-sugerir/index.ts#L647)) | — | Bucle de herramientas: ≈3.2 llamadas por caso (lote 2.6.3) | Las fotos se reenvían en cada vuelta | [C][P] |
| 11 | Verificación visual | `verificarFoto` ([:360-408](../supabase/functions/hermes-sugerir/index.ts#L360-L408)) + `referenciasFoto` ([fotoHermes.mjs:49-69](../supabase/functions/_shared/fotoHermes.mjs#L49-L69), hasta 3 fotos de catálogo) | → `{ok, pregunta, pieza, motivo}`. Exige `fotoParaCotizar` (certeza alta **y modelo escrito**) | Más de 2 fotos pendientes → rechazo | — | [C] |
| 12 | Supervisor | `crm-agente` `evaluarBorrador` ([:684](../supabase/functions/crm-agente/index.ts#L684)) | «hubo foto o foto reciente» y `!foto.ok` → **no envía: deriva** | — | La conclusión visual parcial se descarta | [C][P] |
| 13 | Respuesta | `pideModelo` ([:228](../supabase/functions/crm-agente/index.ts#L228)) | Pieza vista y moto sin confirmar → «En la foto veo X, ¿de qué marca y modelo es la moto?» | — | — | [C][P] |
| 14 | Registro | `crm_agente_acciones` (decisión, intención, motivo, modelo, herramientas) | — | — | **No se registra qué vio la foto** (familia, certeza) ni su costo | [P] |

## 3. Las 40 preguntas

| # | Respuesta | Clase |
|---|---|---|
| 1 | Sí, mientras la URL de Zernio responda: se descarga en el momento del turno (`fotosListas`). 0 fallas de apertura en 30 días | [C][P] |
| 2 | Recibe lo que entrega Zernio. WhatsApp ya comprime sus imágenes, y no hay evidencia de que Zernio las reduzca más | [NV] |
| 3 | Al procesar, sí: 0 fallas en 30 días. Después de varios minutos depende de la URL, y la imagen no se guarda | [P] parcial · [NV] para períodos largos |
| 4 | No se pudo comprobar: no hay llave de Zernio en esta PC. Desde el 30/11 no se copia ninguna foto a `whatsapp-media` | [NV] |
| 5 | Sí, al momento | [P] |
| 6 | Solo `console.warn` en la Edge Function: no se guarda en ninguna tabla | [C] |
| 7 | JPEG, PNG, WebP y GIF (`fotosListas`). OpenAI acepta PNG, JPEG, WEBP y GIF no animado | [C] + documentación oficial |
| 8 | JPEG, PNG y WebP pasan. **HEIC se descarta**: OpenAI no lo admite y no se convierte | [C] |
| 9 | La original (base64) con `detail:'high'`. El modelo la reescala según su presupuesto de parches. El multiplicador de `gpt-6-luna` no está publicado | [C] + [NV] |
| 10 | **`gpt-6-luna`** (`modelos.vision` cuando `crm_ia_config.modo = 'luna'`; Morla está en `luna`) | [C][P] |
| 11 | **Sí, es el mismo modelo** ([crmModelos.mjs:4-10](../supabase/functions/_shared/crmModelos.mjs#L4-L10)) | [C] |
| 12 | No hay una configuración independiente: un solo `modo` define texto, visión y respaldo | [C] |
| 13 | Recibe la imagen en tres momentos: `mirarFoto`, `redactar` y `verificarFoto` | [C] |
| 14 | Sí, dentro del mismo modelo (campo `texto` del JSON). No usa un OCR aparte. El agente de catálogo usa OCR **local** en el navegador | [C] |
| 15 | Se le pide código, referencia y medida, pero solo se aceptan si aparecen escritos y con su rótulo («CÓDIGO»/«SKU») | [C] |
| 16 | Se pide `marca`, pero solo si se lee literalmente o el cliente la escribió | [C] |
| 17 | Igual que la marca: **solo si está escrito**. No identifica el modelo a la vista | [C] |
| 18 | No: no hay campo de generación | [NO] |
| 19 | Sí: `familia` y `pieza`. En el lote de catálogo de la 2.4 acertó la familia en **22 de 24** con GPT-6 Luna. Eran fotos de catálogo, no de clientes | [C] + lote 2.4 guardado |
| 20 | Solo implícitamente («identifica por forma, conectores y función»). No hay campos para pines, tornillos ni conectores | [PARCIAL] |
| 21 | Color, posición y medida | [C] |
| 22 | No: máximo **2** (las 2 más recientes de las últimas 24 h y de los últimos 30 min) | [C][P] |
| 23 | No exactamente: las 2 últimas | [C] |
| 24 | Solo si llegan dentro de 30 min y son 2 o menos. Con más de 2, `verificarFoto` rechaza («mandó más de dos fotos») | [C] |
| 25 | Parcialmente. El audio transcrito entra como texto (🎤), pero `mirarFoto` solo ve los 2 últimos mensajes del cliente | [PARCIAL] |
| 26 | No: `foto_vista` es del turno | [NO] |
| 27 | Solo que existió («[mandó una foto]» en el historial), no lo que se vio | [NO] |
| 28 | No | [NO] |
| 29 | Indirectamente: los datos de la foto se le pasan a GPT-6 Luna en el prompt (`familia`, `posición`, `color`…) y él decide qué buscar | [PARCIAL] |
| 30 | Sí, con hasta **3 fotos del catálogo** de las piezas encontradas, en `verificarFoto` | [PARCIAL] |
| 31 | No | [NO] |
| 32 | No existe: pgvector está disponible (0.8.0) pero **no instalado** | [P] |
| 33 | No | [NO] |
| 34 | Recibe `foto.ok` y `foto.pieza` | [C] |
| 35 | Sí: si `foto.ok` es falso, deriva aunque el texto del cliente bastara (`evaluarBorrador`, línea 684). Lo hizo 27 veces en 30 días en Morla | [C][P] |
| 36 | Sí: `pedirOtraFoto` y el texto fijo de certeza media reemplazan lo que el cliente ya dijo | [C][P] |
| 37 | Sí: casos A, B, C y E (§4). En 30 días: «foto clara…» 9 veces, «otro ángulo» 4, «¿cuál de las piezas?» 1, «En la foto veo…» 16 | [P] |
| 38 | Ver §5 (causas raíz) | [C][P] |
| 39 | No hay aprendizaje visual. Solo las lecciones de texto de `hermes_lecciones` | [NO] |
| 40 | Por llamada de visión de GPT-6 Luna se midieron ≈2,149 tokens de entrada y 84 de salida (lote 2.4) → **≈US$0.00026**. Por turno con foto (mirar + redactar con la foto + verificar + decidir) se estima **≈US$0.001–0.004**. Con 199 fotos al mes en Morla, **≈US$0.25–0.80 al mes** | Medido + estimación |

## 4. Conversaciones reales del 17/12/2026

Leídas en solo lectura y resumidas **sin** nombres, teléfonos ni imágenes.

| Caso | Fotos recibidas / vistas | Qué pasó (orden real) | Causa | Tipo |
|---|---|---|---|---|
| **A · Gato GY 2016** (20:56–21:18) | 6 mensajes de imagen, 3 de ellos en el mismo segundo, más 1 «[Unsupported message]». Se vieron como máximo 2 | El cliente dijo «motor gato GY… antiguo de tanque plástico» y mandó 3 fotos → **texto fijo** «¿Puedes enviarme una foto clara de la pieza completa… y decirme de qué moto es?». Aclaró tanque y aletas rojas → derivó por foto («Falta confirmar pieza o modelo de moto») → mensaje de cerrado → **texto fijo** «¿Cuál de las piezas necesitas? Envíame una foto de esa pieza por separado y el modelo…». Dijo «2016, es un GATO GY» y explicó la aleta → 2 derivaciones «iba a repetirle lo mismo» | (1) Las fotos eran de la **moto completa** → `es_pieza=false` → la pregunta fija pide «la pieza». (2) Límite de 2 fotos. (3) `pedirOtraFoto` ignora lo escrito. (4) «GY» no se aceptaba como modelo porque no estaba escrito con el formato esperado. (5) La puerta de foto bloquea las respuestas de texto durante 30 min. (6) No hay estado de la solicitud (tanque + 2 aletas) | Reglas programadas, agrupación, memoria y supervisor. **No es del modelo visual** |
| **B · Platina 100** (≈14:00) | 1 foto | Dijo «platina 100» → la ubicación salió bien. Pidió pistón, anillas, juntas y sellos → **GPT-6 Luna** pidió fotos o la medida. Pidió el tanque → GPT-6 Luna pidió foto y color. Mandó una foto → **texto fijo** «¿Puedes enviarme una foto clara… y decirme de qué moto es?» (con la moto ya dicha). Explicó por audio que no tiene el pistón en mano → derivó por foto | (1) El prompt de redacción incentiva pedir fotos (regla 3 y la de color). (2) Texto fijo sin contexto. (3) «No lo tengo en mano» no se reconoce. (4) La foto reciente bloquea la respuesta de texto | Reglas programadas, clasificación y redacción del LLM |
| **C · Loncin X200** (14:10) | 3 fotos (2 con pie de foto) | Foto con «necesito una cosa de ese motor» → **texto fijo** «foto clara… de qué moto es». Foto con «loncin x200» → **texto fijo de certeza media** «¿Puedes confirmar el nombre de la pieza y enviarme otra foto desde un ángulo distinto?». Audios («parte de adelante del motor… algo completo»), otra foto → «iba a repetirle lo mismo» → una persona respondió «no lo tenemos» | La primera foto **sí se procesó** (certeza media). Faltaba saber qué pieza («algo completo de adelante del motor» es vago); lo correcto era una pregunta específica, no otra foto. La moto dicha en el pie de foto no se usó | Reglas programadas e información insuficiente |
| **D · X-Plorer Tauro 200** (17:43) | 1 foto con «Me pueden enviar ese resvalon» | → «En la foto veo **el resbalón negro**, ¿de qué marca y modelo es la moto?». Dijo «X-plorer Tauro 200» → derivó («Falta confirmar pieza o modelo») → una persona: «No lo tenemos» | **Sí hubo reconocimiento** con gpt-6-luna. «resbalón» salió del **pie de foto** del cliente (`mirarFoto` lo recibe como contexto) y el color negro, probablemente de la imagen. No se puede verificar si la pieza era esa ([NV]). Luego el buscador no encontró nada | Visión parcialmente verificada; buscador |
| **E · Caliper dorado** (13:25) | 1 foto y 3 audios | «Llámame» → **pregunta rígida** «¿De qué moto es?…». Audio «la 125», foto, audio «calibre dorado» → **texto fijo de certeza media** «otra foto desde un ángulo distinto». El vendedor tenía un **compromiso previo** («te tengo pendiente con el caliper») que el agente no tomó en cuenta | (1) Intención mal clasificada. (2) Texto fijo. (3) Sin memoria de compromisos | Clasificación, reglas y memoria. **No es visión** |
| **F · Loncin Pruss 200** (18:20) | 0 fotos | Pidió millero, protector y franjas «del pruss 200» → **pregunta rígida de moto** («pruss» no está en la lista fija). Dio «Loncin prus 200 2024» → **GPT-6 Luna** pidió fotos y color. «No tengo ft» → derivó. La venta la atendió una persona | (1) Lista fija de motos. (2) El prompt pide fotos para cotizar. (3) No reconoce «no tengo fotos» | Reglas y redacción. **No es visión** (ya resuelto en el motor 2.9, sin publicar) |

## 5. Causas raíz (ordenadas por impacto)

1. **Textos fijos de foto sin contexto:** `pedirOtraFoto`, certeza media y «¿cuál de las piezas?». Estuvieron en A, B, C y E.
2. **Fotos de moto completa no contempladas:** `es_pieza=false` termina en «manda foto de la pieza». Caso A.
3. **Límite de 2 fotos y solo el primer adjunto:** la tercera foto y las siguientes no se ven, y con más de 2 se deriva. Casos A y C.
4. **La moto solo vale si está escrita**, y `mirarFoto` ve solo 2 mensajes y 400 caracteres. Casos A, B y C.
5. **No hay memoria visual ni estado de la solicitud:** lo visto se pierde al terminar el turno. Casos A y B.
6. **La puerta de foto del supervisor:** con una foto reciente y `foto.ok` falso, deriva aunque el texto bastara (27 veces en 30 días).
7. **El prompt de redacción pide fotos** y no reconoce «no tengo la pieza o la foto». Casos B y F.
8. **Intención y lista de motos fijas:** casos E y F, ya corregidos en el motor 2.9, que no está publicado.
9. **HEIC descartado y fotos sin copia propia:** riesgo de perder la foto si la URL caduca ([NV]).
10. **No queda registro de lo visto** (ni familia, ni certeza, ni costo): no se puede medir.

El modelo de visión **no es la causa principal** de ningún caso. En D sí reconoció la pieza. En C la procesó con certeza media. En A las fotos eran de la moto, algo que el diseño no contemplaba.
