# Luna 3.0 — Proveedores, alternativas y costos

**Fecha de consulta: 18/12/2026.**
- Precios **verificados** en páginas oficiales (fuentes al final).
- Las **estimaciones** se marcan como tales, con su supuesto.
- Todo está en US$; no se convierte a pesos.
- **No se contrató ni activó nada.**

## 1. Precios oficiales consultados

| Servicio | Precio oficial | Notas oficiales |
|---|---|---|
| OpenAI `gpt-6-luna` (en uso) | Entrada US$0.10, entrada en caché US$0.01 y salida US$0.50 por millón de tokens | Las imágenes se cobran como tokens de entrada. Formatos: PNG, JPEG, WEBP y GIF no animado; **HEIC no está soportado**. El multiplicador de imagen de `gpt-6-luna` no está publicado |
| OpenAI `gpt-6-sol` / `gpt-6-astra` | US$2 / 10 de entrada · US$10 / 50 de salida por millón | Para casos difíciles (no recomendado sin examen) |
| OpenAI `gpt-4o` / `gpt-4o-mini` | US$2.50 / 0.15 de entrada · US$10 / 0.60 de salida por millón | Configuración anterior del CRM |
| Google **`gemini-embedding-2`** (estable, abril 2026) | Imagen **US$0.00012 por imagen** (US$0.45 por millón de tokens); por lote **US$0.00006**. Texto US$0.20 por millón | Entradas: texto, imagen (**PNG/JPEG**, hasta 6 por petición), video, audio y PDF. Dimensiones de 128 a 3072 (recomendadas 768, 1536 y 3072), con MRL. En el plan **de pago el contenido no se usa para mejorar los productos de Google**; en el gratuito, sí |
| `gemini-embedding-001` | Solo texto | No es multimodal. Su espacio **no es compatible** con el de `-2`. No encontré una fecha de retiro en las páginas consultadas: el retiro programado que mencionó el dueño queda **pendiente de confirmar** en la página de deprecaciones |
| Google Cloud Vision | US$1.50 por cada 1,000 unidades y **por función** (texto, etiquetas, logotipos, SafeSearch…); localización de objetos US$2.25. Las primeras 1,000 al mes son gratis | Solo hace falta para OCR difícil (empaques) |
| Supabase Pro | US$25 al mes. Disco: 8 GB incluidos, luego US$0.125 por GB. Storage: 100 GB incluidos, luego US$0.0213 por GB. Egreso: 250 GB, luego US$0.09 por GB. Edge Functions: 2 millones incluidas, luego US$2 por millón. Cómputo: Micro US$10, Small 15, Medium 60, Large 110, XL 210 | pgvector: HNSW hasta **2,000 dimensiones** con `vector` y **4,000** con `halfvec`. Supabase recomienda HNSW |
| SigLIP 2 (Google) en Hugging Face | Modelo gratuito, **Apache-2.0** | Se pagaría el servidor. Existe una conversión ONNX de **SigLIP v1** (Xenova) para JavaScript; no encontré SigLIP 2 en ONNX |
| CLIP ViT-B/32 (OpenAI) | — | Su ficha dice que «cualquier uso desplegado… está fuera de alcance» → **se descarta** para producción |

## 2. Costo actual (lo que gasta hoy Luna con fotos)

- **Medido** en el lote visual 2.4: con `gpt-6-luna`, cada llamada de visión usó **≈2,149 tokens de entrada y 84 de salida**, es decir **≈US$0.00026**.
- **Estimado** por turno con foto, sumando 3 a 4 llamadas (mirar, redactar con la foto que se reenvía en el bucle de herramientas, verificar con hasta 3 referencias, y decidir): **≈US$0.001–0.004**.
- **Estimado** para Morla, con 199 fotos en 30 días: **≈US$0.25–0.80 al mes**.
- **El costo no es el problema; el diseño sí.**

## 3. Costo por imagen de las tres arquitecturas (estimación)

Supuestos:
- 1 llamada de visión para **todas** las fotos de un pedido.
- ≈2,200 tokens por imagen, según lo medido.
- La imagen se guarda reducida a ≈250 KB.
- 15% de fotos duplicadas evitadas por hash.
- 10% de reintentos.

| Arquitectura | Qué incluye | US$ por imagen |
|---|---|---|
| **1 · Económica** | Primero el embedding (US$0.00012); visión con `gpt-6-luna` solo en los niveles C–F (≈50%) | ≈**0.00025** |
| **2 · Recomendada** | Visión con `gpt-6-luna` + embedding `gemini-embedding-2@768` siempre, en lote cuando no es urgente | ≈**0.00040** |
| **3 · Máxima precisión** | La recomendada + `gpt-6-sol` en los casos C–E (≈30%: ≈US$0.0054 cada uno) + Cloud Vision OCR en empaques (≈15%: US$0.0015) | ≈**0.0025** |

## 4. Volumen diario de fotos (todas las empresas)

Usando la arquitectura recomendada, con 30 días por mes.

| Fotos por día | Al mes | Visión + embedding | Storage (retención de 30 días) | Total estimado al mes |
|---|---|---|---|---|
| 100 | 3,000 | US$1.20 | 0.75 GB (incluido) | **≈US$1.2** |
| 500 | 15,000 | US$6.00 | 3.8 GB (incluido) | **≈US$6** |
| 1,000 | 30,000 | US$12.00 | 7.5 GB (incluido) | **≈US$12** |
| 5,000 | 150,000 | US$60.00 | 37.5 GB (incluido) | **≈US$60** |

## 5. Tamaño del banco de referencias

- **Vector:** `vector(768)` ≈ 3 KB; con el índice HNSW, unos 6.5 KB por referencia (**estimación**). Con `halfvec`, la mitad.
- **Imagen:** ≈250 KB.
- **Embeddings:** se calculan una sola vez, en lote (US$0.00006).

| Referencias | Embedding una vez | Fotos en Storage | Vectores + índice en disco | Cómputo sugerido | Fijo mensual adicional |
|---|---|---|---|---|---|
| 1,000 | US$0.06 | 0.25 GB | 6.5 MB | Actual | ≈US$0 |
| 10,000 | US$0.60 | 2.5 GB | 65 MB | Actual | ≈US$0 |
| 50,000 | US$3 | 12.5 GB | 325 MB | Actual | ≈US$0 |
| 100,000 | US$6 | 25 GB | 650 MB | Small/Medium si la latencia lo pide | US$0–50 |
| 1,000,000 | US$60 | 250 GB (US$3.2 al mes de Storage) | ≈6.5 GB (≈3.3 GB con `halfvec`) | Medium–Large (el índice debe caber en RAM) | **≈US$60–110** + disco US$0–1 |

- La base actual ocupa 1.7 GB y Storage 2.2 GB (lectura del 18/12), dentro de lo incluido.
- **Regenerar el banco** al cambiar de modelo cuesta lo mismo que la columna «embedding una vez», con el lote.

## 6. Por empresa (supuesto: 20 fotos al día por empresa; Morla tiene ≈7)

| Empresas | Fotos al mes | Procesamiento | Cómputo y almacenamiento adicional | **Por empresa al mes** |
|---|---|---|---|---|
| 10 | 6,000 | US$2.4 | US$0 | **≈US$0.24** |
| 50 | 30,000 | US$12 | US$0 | **≈US$0.24** |
| 100 | 60,000 | US$24 | US$0–15 | **≈US$0.24–0.39** |
| 500 | 300,000 | US$120 | US$60–110 | **≈US$0.36–0.46** |

Las Edge Functions están dentro de los 2 millones de invocaciones incluidas hasta ≈500 empresas, a 3–4 invocaciones por foto.

## 7. Qué baja el costo

| Medida | Ahorro esperado (estimación) |
|---|---|
| Hash exacto y perceptual (no reprocesar duplicados) | 10–20% de las llamadas |
| 1 llamada de visión por **pedido** (hoy las fotos se mandan en 3–4 llamadas) | 60–75% del costo de visión |
| Embedding primero; visión solo si la similitud no basta | Hasta 50% de la visión |
| Lote (Batch) para el banco y la regeneración | 50% del embedding |
| Reutilizar fotos del catálogo IA (ya aprobadas) | Evita revisiones humanas duplicadas |
| Caché de lo visto en el estado comercial (no re-mirar la misma foto en cada turno) | La mayor parte de las llamadas repetidas |

## 8. Recomendación

- **Visión:** `gpt-6-luna`, el mismo proveedor y contrato que ya existen, con una configuración de visión **independiente** para poder cambiarla sin tocar el texto.
- **Embeddings:** `gemini-embedding-2` a 768 dimensiones, en el plan de pago. Requiere **autorización del dueño**, porque es un proveedor nuevo para estas imágenes.
- **Plan B sin proveedor nuevo:** SigLIP 2 (Apache-2.0) en un contenedor de la nube. Da más independencia, pero suma operación y servidor (≈US$20–60 al mes en CPU; **estimación**).
- **Infraestructura:** pgvector en el mismo Supabase (HNSW sobre `vector(768)`, y `halfvec` desde ≈500 mil referencias).
- **Descartados:**
  - CLIP: su licencia y su ficha lo excluyen del uso desplegado.
  - Una base vectorial externa: es otro proveedor y otro costo, y pgvector alcanza para el volumen previsto.
  - Cloud Vision para todo: cuesta US$0.0015 por función, unas 4 veces lo recomendado, y el modelo de visión ya lee el texto.
  - Ajuste fino o reentrenamiento: no hay datos todavía.

## Fuentes (consultadas el 18/12/2026)

- OpenAI, precios: https://developers.openai.com/api/docs/pricing · Guía de imágenes y visión: https://developers.openai.com/api/docs/guides/images-vision
- Google, precios de Gemini: https://aistudio.google.com/docs/pricing · `gemini-embedding-2`: https://aistudio.google.com/docs/models/gemini-embedding-2 · Embeddings: https://aistudio.google.com/docs/embeddings · Comprensión de imágenes: https://aistudio.google.com/docs/image-understanding
- Google Cloud Vision, precios: https://cloud.google.com/vision/pricing
- Supabase, precios: https://supabase.com/pricing · Índices vectoriales: https://supabase.com/docs/guides/ai/vector-indexes · HNSW: https://supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes
- Hugging Face: https://huggingface.co/google/siglip2-base-patch16-224 · https://huggingface.co/google/siglip2-so400m-patch14-384 · https://huggingface.co/openai/clip-vit-base-patch32 · https://huggingface.co/Xenova/siglip-base-patch16-224
