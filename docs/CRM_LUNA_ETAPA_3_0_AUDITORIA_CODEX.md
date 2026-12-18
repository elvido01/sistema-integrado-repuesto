# Luna 2.4 → 3.0 — Informe principal para la auditoría de Codex

Repuestos Morla · Rama `feat/mercancias-filtros` · 18/12/2026

> **Nada de esto está en producción.** No se desplegó ninguna Edge Function, no se aplicó ninguna migración, no se cambió ningún dato, no se envió ningún mensaje ni se contrató ningún servicio. Las lecturas de producción fueron en `READ ONLY` y con GET a la API de administración.

## Resumen ejecutivo

**Qué hace hoy Luna con una foto.** Zernio la entrega al webhook. Este guarda **solo el primer adjunto** y **solo la URL**: no copia la imagen. En el turno siguiente, `hermes-sugerir` hace lo siguiente:

- Toma **como máximo 2 fotos** de las últimas 24 h, y de esas solo las de los últimos 30 minutos.
- Las descarga con la llave de Zernio. **Descarta HEIC.**
- Se las muestra a **GPT-6 Luna** con `detail:'high'` en tres momentos: mirar, redactar y verificar contra hasta 3 fotos del catálogo.

**Qué no hace:**
- No guarda lo que vio.
- No recuerda fotos anteriores.
- No agrupa más de 2 fotos.
- No reconoce motos completas: las trata como «no es una pieza».
- No identifica marca, modelo ni generación a la vista: solo los acepta si están escritos.
- No tiene banco visual, vectores ni aprendizaje.

**Modelo visual real:** `gpt-6-luna`, **el mismo** que redacta. Un solo `modo` en `crm_ia_config` decide ambos, y Morla está en `luna`.

**Por qué pide fotos una y otra vez.** No es por el modelo de visión, sino por la lógica alrededor:

1. Textos **fijos** («¿Puedes enviarme una foto clara de la pieza completa… y decirme de qué moto es?», «…otra foto desde un ángulo distinto») que no miran la conversación.
2. Las fotos de moto completa terminan en «manda la pieza».
3. Límite de 2 fotos, y solo el primer adjunto.
4. La moto solo vale si está escrita, y `mirarFoto` solo ve 2 mensajes y 400 caracteres.
5. Lo visto se pierde al terminar el turno.
6. El supervisor deriva cuando hay foto aunque el texto bastara: **27 veces en 30 días**.
7. El prompt de redacción pide fotos y no entiende «no la tengo en mano».

En los 6 casos del 17/12, el modelo **sí** reconoció la pieza cuando la había (caso D) o la procesó con certeza media (caso C). La falla estuvo en la lógica.

**Arquitectura recomendada (3.0):**
- Memoria visual de **referencias verificadas por personas**. Es recuperación de referencias, no reentrenamiento.
- Tres funciones separadas:
  - Interpretación: `gpt-6-luna`, con su propia configuración de visión.
  - Similitud: `gemini-embedding-2` a 768 dimensiones, en pgvector HNSW dentro del mismo Supabase.
  - Respuesta: el motor 2.9 con su supervisor.
- Fotos en un bucket **privado**. Privado por empresa por defecto, con conocimiento general de MotoFlow aparte.
- Una semejanza **nunca** confirma compatibilidad ni precio.

**Costo:**
- Hoy: ≈US$0.25–0.80 al mes para Morla (199 fotos en 30 días).
- 3.0 recomendada: ≈**US$0.0004 por imagen**. Unos US$1.2 al mes con 100 fotos diarias y US$60 al mes con 5,000.
- Por empresa: ≈**US$0.24–0.46 al mes**, con 20 fotos diarias.
- Detalle y fuentes oficiales en [COSTOS](CRM_LUNA_ETAPA_3_0_COSTOS.md).

**Qué implementar primero:** **3.0.1**, las correcciones del flujo actual. Cuesta US$0, resuelve los casos A–F y no necesita proveedores nuevos. En paralelo, el **MVP**: guardar en privado fotos propias y del catálogo, y una bandeja mínima para que el dueño verifique.

## 1. Qué hace y qué no hace (con evidencia)

Ver [CRM_LUNA_ETAPA_2_4_AUDITORIA_VISUAL.md](CRM_LUNA_ETAPA_2_4_AUDITORIA_VISUAL.md): §2 el recorrido de 14 pasos con archivo y líneas, y §3 las **40 preguntas** con su clase de evidencia. Lo más importante:

| Hecho | Evidencia |
|---|---|
| Solo el primer adjunto; no copia la imagen | [zernio-webhook/index.ts:116](../supabase/functions/zernio-webhook/index.ts#L116), [:217](../supabase/functions/zernio-webhook/index.ts#L217); paquete desplegado v21 contiene `attachments[0]`; 184 de 199 fotos en 30 días sin copia propia |
| Máximo 2 fotos | RPC `hermes_contexto_sugerencia` (`LIMIT 2`, 24 h); [fotoHermes.mjs:72](../supabase/functions/_shared/fotoHermes.mjs#L72) («Se requieren una o dos fotos»); `verificarFoto` («mandó más de dos fotos») |
| Contexto de 2 mensajes y 400 caracteres | [hermes-sugerir:352](../supabase/functions/hermes-sugerir/index.ts#L352); [fotoHermes.mjs:87](../supabase/functions/_shared/fotoHermes.mjs#L87) |
| Textos fijos | [fotoHermes.mjs:33-38](../supabase/functions/_shared/fotoHermes.mjs#L33-L38); [hermes-sugerir:212-215](../supabase/functions/hermes-sugerir/index.ts#L212-L215). En 30 días: 9 + 4 + 1 + 16 envíos |
| Mismo modelo para visión y texto | [crmModelos.mjs:4-10](../supabase/functions/_shared/crmModelos.mjs#L4-L10); `crm_ia_config.modo = 'luna'` |
| La moto solo si está escrita | [fotoHermes.mjs:19-21](../supabase/functions/_shared/fotoHermes.mjs#L19-L21), [:84](../supabase/functions/_shared/fotoHermes.mjs#L84) |
| Supervisor: foto dudosa → deriva | [crm-agente:684](../supabase/functions/crm-agente/index.ts#L684). 27 casos en 30 días |
| Repositorio frente a producción | `hermes-sugerir` v91 (15/12) **no** contiene el cambio de Codex del 18/12 (`loncin[gk]`, en agenteRespuesta). Discrepancia documentada |
| pgvector | Disponible (0.8.0) y **no** instalado. Ninguna tabla visual de Luna |
| Privacidad | Bucket `whatsapp-media` **público**. `hermes_imagenes` guarda 772 MB en `bytea` |

## 2. Conversaciones del 17/12 (casos A–F) y causas raíz

Ver la tabla de §4 en la [auditoría visual](CRM_LUNA_ETAPA_2_4_AUDITORIA_VISUAL.md), sin datos personales. Resumen:
- **A (Gato GY):** 6 fotos, se vieron 2. Fotos de moto completa con un texto fijo y 3 derivaciones. **Reglas, agrupación y memoria.**
- **B (Platina 100):** texto fijo que pide la moto ya dicha; GPT-6 Luna pidió fotos que el cliente no tenía. **Reglas y redacción.**
- **C (X200):** la foto sí se procesó (certeza media); salió un texto fijo de «otro ángulo» cuando faltaba nombrar la pieza. **Reglas.**
- **D (Tauro):** reconocimiento real («el resbalón negro», con el nombre tomado del pie de foto); el buscador no encontró nada. **Visión parcialmente verificada.**
- **E (caliper):** «Llámame» recibió la pregunta rígida y luego el texto fijo; se ignoró un compromiso del vendedor. **Clasificación y memoria.**
- **F (Pruss):** sin fotos; lista fija de motos y un prompt que pide fotos. **Reglas.** Ya resuelto en el motor 2.9, sin publicar.

Causas ordenadas por impacto: §5 de la auditoría visual.

## 3. Correcciones prioritarias (3.0.1)

1. Preguntas de foto generadas desde el estado, no textos fijos.
2. Todas las fotos del pedido, todos los adjuntos.
3. La moto se lee de toda la conversación (motor 2.9).
4. Distinguir una foto de moto de una foto de pieza.
5. Entender «no la tengo / no tengo foto».
6. La puerta de foto no deriva si el texto basta.
7. Configuración de visión separada.
8. Convertir HEIC a JPEG.
9. Registrar lo visto y su costo.

## 4. Arquitectura recomendada y alternativas descartadas

Detalle en [ARQUITECTURA](CRM_LUNA_ETAPA_3_0_ARQUITECTURA.md): las tres funciones, el flujo de 16 pasos, el banco de motos, el banco de repuestos, la integración con el catálogo IA, el motor A–F, el fin de las preguntas repetidas, la base de datos y los niveles multiempresa.

**Descartadas:**
- **CLIP:** su ficha excluye el uso desplegado.
- **Base vectorial externa:** es un proveedor más y pgvector basta.
- **Cloud Vision para todo:** cuesta unas 4 veces más y el modelo ya lee el texto.
- **Ajuste fino o reentrenamiento:** no hay datos.
- **`gemini-embedding-001`:** es solo texto.
- **Plan gratuito de Gemini:** usa los datos para mejorar sus productos.

## 5. Estado del prototipo y resultados de las pruebas

| Prueba | Resultado | Qué demuestra |
|---|---|---|
| [tests/luna30Prototipo.test.js](../tests/luna30Prototipo.test.js) (red bloqueada) | **36/36** | El **flujo** con imágenes **sintéticas** y un embedding **simulado**: deduplicación, quitar EXIF, referencias verificadas, aislamiento entre empresas, confirmar con 1 clic, corregir, retirar, revocar, agrupar sin propagar, prioridad, niveles A–F, calibración y OCR como dato. **No mide precisión real.** Experimento simulado: recuperación@1 de 0.40 a 0.93 al agregar referencias |
| [scripts/luna30/probar-sql.mjs](../scripts/luna30/probar-sql.mjs) | **22 PASS · 0 FAIL · 1 NO VERIFICABLE** | RLS, CHECK (EXIF, HEIC, foto de cliente, general sin producto), funciones del experto, aislamiento en la búsqueda (con un sustituto `real[]`), cascadas y reversión. Lo **no verificable** es el SQL real de pgvector y Storage: el banco no trae pgvector. Además, la prueba encontró un **error real en la reversión** (falla sin el esquema `storage`), ya corregido |
| [prototipos/luna30/centro-aprendizaje.html](../prototipos/luna30/centro-aprendizaje.html) | Navegable y sin red | Secciones A–G con datos ficticios |
| Examen visual | **0/200 casos** (NO VERIFICABLE) | Formato, cuotas y anti-contaminación probados. Faltan fotos autorizadas |
| Controles existentes (fotoHermes, validacionComercial, compatibilidadHermes, contextoMixto, suplidoresHermes) | **142/142** | Nada de lo publicado se tocó |
| Auditoría `--sin-produccion` | 8 PASS · 2 FAIL · 7 NO IMPLEMENTADO · 2 NO VERIFICABLE | Los FAIL y los NO IMPLEMENTADO **son los hallazgos sobre el código actual**, no fallas del trabajo |
| Auditoría `--solo-produccion` | 8 PASS · 1 FAIL · 1 NO IMPLEMENTADO · 1 NO VERIFICABLE | FAIL = bucket `whatsapp-media` público. 0 despliegues durante la investigación |

## 6. Riesgos pendientes

1. **Proveedor de embeddings:** mandar fotos de clientes a Google necesita la decisión del dueño. El plan B es SigLIP 2 propio.
2. **Base para aprender de fotos de clientes:** decisión del dueño y su asesor legal. No la inventé.
3. **Vigencia de las URL de Zernio:** NO VERIFICABLE sin la llave.
4. **pgvector sin probar:** HNSW con filtro y el recorrido iterativo deben probarse en 3.0.4.
5. **El multiplicador de imagen de `gpt-6-luna` no está publicado:** los costos usan los tokens medidos.
6. **La única línea base visual es con fotos de catálogo** (24 casos), no de clientes.
7. **`whatsapp-media` público:** al cerrarlo hay que revisar quién lo lee.
8. **La 2.9 no está publicada:** 3.0.8 depende de ella.

## 7. Archivos creados y modificados

**Creados:**
- `docs/CRM_LUNA_ETAPA_2_4_AUDITORIA_VISUAL.md` y `docs/CRM_LUNA_ETAPA_3_0_{ARQUITECTURA,CENTRO_APRENDIZAJE,COSTOS,SEGURIDAD,EXAMEN_VISUAL,IMPLEMENTACION,AUDITORIA_CODEX}.md`.
- `scripts/luna30/{auditoria-rapida.mjs, probar-sql.mjs, prototipo/{imagenSintetica,embeddingSimulado,memoriaVisual}.mjs, examen/examen.mjs}`.
- `tests/luna30Prototipo.test.js`.
- `prototipos/luna30/centro-aprendizaje.html`.
- `sql/luna_30_memoria_visual_borrador{,_revertir}.sql`.
- `docs/evidencias/luna30/*.json`.

**Modificados:** ninguno del código publicado, ni de las etapas 2.7, 2.8, 2.9 ni del laboratorio.

## 8. Comandos exactos de auditoría

```bash
node scripts/luna30/auditoria-rapida.mjs --sin-produccion    # código actual + prototipo (vitest, SQL aislado, examen); red bloqueada
node scripts/luna30/auditoria-rapida.mjs --solo-produccion   # producción READ ONLY: paquetes desplegados, modelo, pgvector, buckets, volumen
npx vitest run tests/luna30Prototipo.test.js
node scripts/luna30/probar-sql.mjs
node scripts/luna30/examen/examen.mjs                        # estado del examen visual (0/200)
# Centro de aprendizaje: abrir prototipos/luna30/centro-aprendizaje.html en el navegador
```

## 9. Porcentaje del desarrollo actual que se reutiliza

**Método:** cuento líneas de los módulos existentes relacionados con fotos, catálogo, controles comerciales y conversación. Cada módulo se clasifica como «tal cual», «adaptar» o «reemplazar» según el diseño 3.0.

| Grupo | Líneas | Tal cual | Adaptar | Reemplazar |
|---|---|---|---|---|
| `fotoHermes.mjs` | 93 | 53 (`interpretarFoto`, referencias, esquema) | 30 (`reconocerFoto` para N fotos) | 10 (`pedirOtraFoto`) |
| Partes de fotos en `hermes-sugerir` (145–216 y 350–438) | 161 | 42 (`fotosListas`, descarga segura) | 50 (`verificarFoto`) | 69 (puerta, textos y `mirarFoto` 2×400) |
| Webhook (adjuntos) | 15 | 0 | 15 | 0 |
| Agente de catálogo IA (8 archivos) | 636 | 606 | 30 (gancho hacia el banco) | 0 |
| Controles comerciales (4 archivos) | 321 | 321 | 0 | 0 |
| **Subtotal, código publicado** | **1,226** | **1,022 (83%)** | **125 (10%)** | **79 (6%)** |
| Motor 2.9 (sin los ficticios; aún sin publicar) | 2,211 | 2,111 | 100 (lo visto en el estado) | 0 |

**Resultado:**
- Del código publicado relevante, **≈93% se reutiliza** (83% tal cual y 10% adaptado) y ≈6% se reemplaza.
- Incluyendo el motor 2.9, el porcentaje reutilizable es ≈96%.
- **Ojo:** la 3.0 suma código nuevo (Storage, embeddings, banco y centro de aprendizaje; **estimado** en 3,000–4,000 líneas). Del sistema final, lo ya existente sería ≈45–50%.

## 10. Decisiones que debe tomar el dueño

1. ¿Se autoriza 3.0.1, que cambia el comportamiento del agente en producción con fotos?
2. ¿Proveedor de embeddings: `gemini-embedding-2` (pago) o SigLIP 2 propio?
3. ¿Qué base se usa para aprender de fotos de **clientes**, o se arranca solo con fotos propias y del catálogo (MVP)?
4. ¿Se pasa `whatsapp-media` a privado?
5. Retención de las fotos de cliente que solo se usan para responder: se propone 30 días.
6. ¿Quién es «experto» además del dueño (permiso `luna_aprendizaje`)?
7. ¿Cuándo se publica la 2.9, de la que depende 3.0.8?

## 11. Checklist para Codex

- [ ] `--sin-produccion`: los FAIL y los NO IMPLEMENTADO coinciden con los hallazgos (A02–A10) y P01, P02, P05 y P06 dan PASS.
- [ ] `--solo-produccion`: R01–R03 confirman que lo desplegado es lo analizado y la discrepancia del 18/12; R05 muestra 0 tablas `luna_vis_*`; R09 muestra 0 despliegues.
- [ ] Las pruebas del prototipo dicen «SIMULADO» y no se presentan como precisión.
- [ ] El borrador SQL: aislamiento antes de ordenar; lo general sin producto; la foto de cliente nunca compartida; la configuración no se puede encender; la reversión conserva los datos.
- [ ] Los precios citan la fuente oficial con fecha; las estimaciones están marcadas.
- [ ] Ningún nombre, teléfono, enlace privado ni imagen de cliente en el repositorio.
- [ ] Las etapas 2.7, 2.8, 2.9, el laboratorio, caja1 y la auditoría diaria no se tocaron.

## 12. Commits realizados

Base: `1203e03e6` (cierre de la etapa 2.9).

| Commit | Descripción |
|---|---|
| `c0cd5e7fb57239e92eb8ec544445e4b0a69bcdb8` | Luna 3.0 (preparación): prototipo aislado de memoria visual, borrador SQL con pgvector (NO aplicado), centro de aprendizaje navegable, examen visual y auditoría rápida |
| `df1c730c6990857fecc6ed753725a939b1d4d75f` | Luna 2.4/3.0: auditoría del reconocimiento fotográfico actual y diseño completo de la memoria visual (8 documentos) |
| (siguiente) | Este cuadro de commits en el informe |

Ninguno despliega nada: no tocan `dist/`, Edge Functions ni producción.

## 13. Recomendación

1. Implementar primero **3.0.1**, después de que Codex audite este diseño. Si se puede, sobre la 2.9 publicada.
2. Arrancar el **MVP** con fotos propias y del catálogo: genera referencias verificadas sin decisiones legales ni proveedores nuevos.
3. Decidir el proveedor de embeddings antes de 3.0.4.
4. No encender nada con clientes hasta tener el examen visual con fotos reales verificadas.

## Criterios de aceptación del encargo (24)

Están todos cumplidos, salvo los que dependen de recursos que no existen. Dos quedan documentados como bloqueos: el examen (sin fotos autorizadas) y la parte de pgvector del borrador (el banco no trae pgvector).

- Recorrido completo: ✓.
- Modelo real: ✓.
- Recepción: ✓.
- Varias fotos: ✓.
- Memoria visual actual: ✓.
- Causas de las preguntas repetidas: ✓.
- Casos A–F: ✓.
- Errores visuales separados de los comerciales: ✓.
- Proveedores y costos: ✓.
- Bancos de motos y de repuestos: ✓.
- Bandeja de revisión: ✓.
- Catálogo IA: ✓.
- Multiempresa: ✓.
- Privacidad: ✓.
- Base de datos: ✓.
- Prototipo: ✓ (flujo simulado; bloqueos documentados).
- Examen: ✓ preparado (0/200 por falta de fotos).
- Plan: ✓.
- Decisiones: ✓.
- Sin envíos, sin cambios en producción, sin gastos externos: ✓.
- Informe para Codex: ✓.
