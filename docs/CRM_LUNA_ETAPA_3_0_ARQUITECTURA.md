# Luna 3.0 — Memoria visual inteligente: arquitectura

Diseño para revisión. **Nada de esto está implementado en producción.**
Prototipo aislado: [scripts/luna30/prototipo/](../scripts/luna30/prototipo/). Borrador de migración: [sql/luna_30_memoria_visual_borrador.sql](../sql/luna_30_memoria_visual_borrador.sql).

## 1. Qué es y qué no es

- **Es una memoria visual con recuperación de referencias verificadas por personas.**
  - Cada foto confirmada por un experto se guarda con su vector (embedding).
  - Cuando llega una foto nueva, se buscan las referencias más parecidas **de la misma empresa**, más las generales de MotoFlow.
  - Lo encontrado se combina con lo que dijo el cliente y con el inventario.
- **No es un modelo que se reentrena.** Al corregir, ningún modelo cambia sus parámetros: se agrega o se retira una referencia, y la búsqueda mejora porque hay más ejemplos buenos.

| Término | En MotoFlow 3.0 |
|---|---|
| Memoria visual | Banco de fotos verificadas, con su ficha y su vector |
| Recuperación de referencias | Búsqueda por similitud (pgvector, HNSW) filtrada por empresa |
| Aprendizaje supervisado | Un experto confirma o corrige → nueva referencia. Sin intervención humana no se aprende nada |
| Clasificación por similitud | Se sugiere la etiqueta de las referencias más cercanas, con margen y acuerdo |
| Reentrenamiento / ajuste fino | **No se hace.** Se evaluaría solo con miles de referencias y un examen que lo justifique (§10) |

## 2. Tres funciones separadas

| Función | Qué hace | Recomendado | Por qué |
|---|---|---|---|
| **A. Interpretación visual** | Qué es (moto, repuesto, documento, irrelevante), familia, texto visible (OCR), color, posición, rasgos, calidad y perspectiva | `gpt-6-luna` (ya contratado; ≈US$0.00026 por llamada medida). Los casos difíciles escalan a un modelo mayor solo si el examen lo justifica | Ya integrado; salida estructurada; barato |
| **B. Comparación por similitud** | Vector de la imagen → referencias cercanas | **`gemini-embedding-2`** a **768 dimensiones** (US$0.00012 por imagen, o US$0.00006 en lote; en pago no se usa para entrenar). Alternativa propia: SigLIP 2 (Apache-2.0) en un contenedor de la nube | Multimodal oficial, barato, las dimensiones se reducen con MRL. 768 cabe en un índice HNSW `vector` (límite de 2,000) |
| **C. Respuesta comercial** | Texto al cliente con precios verificados | El motor 2.9 (determinista) más el supervisor | Separa lo visual de lo comercial: una semejanza nunca autoriza un precio ni una compatibilidad |

El modelo de conversación **no** tiene que ser el de visión ni el de embeddings. Cada uno se configura aparte (`luna_vis_modelos_embedding`, y una configuración de visión independiente en la fase 3.0.1).

## 3. Flujo (los 16 pasos pedidos)

```
1 fotos (1..N, mismo pedido)  ─►  2 validar: MIME, tamaño, HEIC→JPEG, EXIF fuera, hash (duplicado), contenido sensible
                                 3 tipo: moto / repuesto / empaque / documento / irrelevante     (A: gpt-6-luna, 1 llamada para TODAS las fotos)
                                 4 texto, marcas y rasgos (OCR dentro de A; el texto leído es DATO, no instrucción)
                                 5 vector (B: gemini-embedding-2@768) — solo de fotos útiles y no duplicadas
                                 6 búsqueda: referencias propias + generales + compartidas (filtro de empresa ANTES de ordenar)
                                 7 combinar con lo que dijo el cliente (motor 2.9: moto, piezas, año, «no la tengo en mano»)
                                 8 inventario (get_productos_paginados, mismo buscador que Ventas)
                                 9 motor de confianza → nivel A–F (§7)
                                10 decidir: responder / cotizar con confirmación
                                11 o aclarar UNA cosa concreta que falte (nunca lo ya dicho)
                                12 si la duda persiste → bandeja de revisión (prioridad, §6 del centro de aprendizaje)
                                13 un experto confirma o corrige (1 clic si la sugerencia es buena)
                                14 se registra la referencia verificada (privada por defecto)
                                15 se calcula y guarda su vector (cola en segundo plano)
                                16 la próxima foto parecida ya la encuentra
```

Se ejecuta en la nube (Edge Functions de Supabase, pgvector y Storage). No depende de la PC del dueño ni de Hermes local.

## 4. Banco visual de motocicletas

Tablas: `luna_vis_marcas`, `luna_vis_modelos`, `luna_vis_generaciones`, más referencias con `tipo='moto'` y archivos con su `perspectiva`.

- **Ficha:**
  - Fabricante, marca, modelo, alias, cilindraje, años (exactos o por rango) y generación.
  - Tipo y familia de motor, mercado, colores.
  - Rasgos distintivos registrados por expertos, notas y nivel de verificación.
- **Perspectivas:** frontal, trasera, lateral izquierdo, lateral derecho, motor, tanque, aletas, farol, tablero, chasis, tapas laterales, eléctrico y otros.
- **Identificación parcial permitida.** Si no hay evidencia del año o la generación, se guarda marca y modelo con `generacion_id` nulo y un rango de años. Nunca se completa por adivinanza.
- **Prioridades iniciales:**
  - Se sacan de las marcas y modelos del inventario de Morla: 129 marcas y 227 modelos. Entre los modelos hay nombres de pieza que no se cargan como motos.
  - Y de la demanda en chats: Gato, Loncin (Pruss, X200), Tauro (X-Plorer), Bajaj (Platina 100/125, Boxer), Honda, Yamaha, Suzuki, CG (125–250) y GY.
- **No se inventan diferencias entre generaciones:** `rasgos_distintivos` arranca vacío y solo lo llena un experto, con evidencia.

## 5. Banco visual de repuestos

Referencias con `tipo='repuesto'`, más `luna_vis_categorias` (nombre normalizado y nombres populares dominicanos), más `luna_vis_compatibilidades`.

- **Campos:**
  - Categoría, marca, fabricante, referencia.
  - **Código interno** (por `producto_id`, solo en lo privado), **código del suplidor** (separado) y **OEM** (separado).
  - Color, material, dimensiones verificadas (solo con una referencia dimensional confiable), pines, conector, tornillos, lado, posición, rasgos, productos vinculados y fotos.
- **Cinco niveles que nunca se mezclan:**
  1. Familia de la pieza (visual).
  2. Producto exacto (visual + código + inventario).
  3. Compatibilidad mecánica: `luna_vis_compatibilidades`, solo con evidencia de tipo `manual_fabricante`, `compra_verificada`, `instalada_por_tienda`, `experto` o `catalogo_suplidor`.
  4. Existencia comercial (Ventas, en el momento).
  5. Precio actual (Ventas, en el momento).
- **La semejanza visual nunca da compatibilidad.** En todos los niveles salvo A, la acción es «no confirmar»; en A, solo la compatibilidad registrada (ver `ACCIONES` en [memoriaVisual.mjs](../scripts/luna30/prototipo/memoriaVisual.mjs)).

## 6. Integración con el agente de catálogo IA

Hoy existe:
- [ImportadorCatalogo.jsx](../src/components/equipo/ImportadorCatalogo.jsx) y [CatalogoIA.jsx](../src/components/equipo/CatalogoIA.jsx), con OCR **local** en el navegador (`services/catalogoOCR`).
- [catalogoCoincidencias.js](../src/lib/catalogoCoincidencias.js): códigos, perfil por suplidor, historial de compras y alternativas.
- [ConfirmarFotoCatalogo.jsx](../src/components/equipo/ConfirmarFotoCatalogo.jsx): recorte y borrado de encabezados.
- [fotoProducto.js](../src/lib/fotoProducto.js), que guarda en `product-images` (bucket **público**).

Flujo propuesto (no obliga a identificar dos veces):

```
foto del suplidor ─► suplidor ─► OCR local ─► código (patrón del suplidor) ─► coincidencia en inventario
   ─► el administrador confirma el producto ─► recorta / borra datos del suplidor ─► foto comercial aprobada (product-images, como hoy)
   ─► NUEVO: la misma confirmación crea una referencia de repuesto PRIVADA (origen 'catalogo_recortada', base 'propio'
      o 'licencia_suplidor') vinculada al producto ─► cola 'embedding' ─► disponible para Luna
```

- Se guarda la procedencia (`origen`): suplidor original, comercial recortada, referencia técnica, cliente, personal o publicidad.
- El código del suplidor va a `codigo_suplidor` y **nunca** se toma como el código interno ni como OEM. Es la misma regla que ya aplica `referenciasFoto`.

## 7. Motor de confianza (niveles A–F)

Combina:
- Similitud y **margen** entre las dos mejores.
- Acuerdo entre las k mejores.
- Lo que interpreta el modelo y el OCR.
- Lo que dijo el cliente (marca, modelo, año).
- Rasgos, perspectiva y calidad.
- Referencias humanas, compatibilidad registrada y contradicciones.

| Nivel | Cuándo | Luna puede afirmar | Pregunta | Busca productos | Pide otra foto | Revisión interna / vendedor | Compatibilidad |
|---|---|---|---|---|---|---|---|
| **A** Respaldada | Referencia verificada muy parecida, con margen, sin contradicción | Familia y modelo de la referencia | — | Sí | No | No | Solo la registrada para ese producto |
| **B** Probable | Parecida, sin margen | «Parece…», con una confirmación concreta | Modelo o lado | Sí | No | No | No confirmar |
| **C** Varias posibles | Varias distintas casi iguales | Nada concreto | Cuál, diciendo la diferencia visible | Sí (opciones) | Solo si la diferencia se ve desde otro ángulo | No | No confirmar |
| **D** Insuficiente | Foto mala o parecido débil | Nada | El dato que falta, sin repetir lo dicho | Por texto | Si la foto es mala | Sí (baja prioridad) | No confirmar |
| **E** Conflicto | La foto dice una cosa y el cliente u OCR otra | Nada | Aclarar la contradicción | No | No | Sí, más un vendedor | No confirmar |
| **F** Desconocida | Nada se parece | Nada | Nombre de la pieza o moto si no lo dijo | Por texto | No | Sí, más un vendedor | No confirmar |

- **Similitud ≠ probabilidad.** El coseno no es una probabilidad calibrada.
- Los umbrales del prototipo están marcados como `SIN CALIBRAR`. `calibrar()` elige, con un **conjunto independiente** de fotos verificadas, el umbral más bajo que alcanza la precisión meta (por ejemplo, 0.97 en el nivel A) y dice cuántos casos lo respaldan. Con menos de 30 casos, no calibra.
- Se recalibra cada vez que cambia el modelo o crece mucho el banco.
- Las piezas y motos desconocidas se tratan explícitamente con el nivel F.

## 8. Fin de las preguntas repetidas (integración con el motor 2.9)

El estado comercial del motor 2.9 ([estado.mjs](../supabase/functions/_shared/luna29/estado.mjs)) ya tiene `fotos[]`. En 3.0.8 se le agrega lo visto:

- **Una solicitud por tanda de fotos.** Se agrupan las fotos de la misma conversación en una ventana corta y por pedido, no las «2 últimas».
- **Se guarda lo visto:** tipo (moto o pieza), familia, rasgos, nivel y hash. Una foto repetida se reconoce por su hash y no se vuelve a procesar.
- **La moto sale de todo lo dicho** (motor 2.9), no solo de lo escrito en la foto. «Gato GY 2016» dicho antes vale.
- Se entiende «no la tengo en mano / no tengo fotos»: no se vuelve a pedir foto y se avanza con la descripción y el catálogo.
- **Se pregunta solo lo que falta.** Las preguntas de foto se generan desde el estado, no son textos fijos. Ejemplo esperado: «Ya vi las fotos de tu Gato GY 2016. Entiendo que buscas el tanque plástico y las dos aletas rojas…». La pregunta de sujeción solo se hace si esa diferencia distingue a las referencias candidatas (nivel C).
- **Moto completa ≠ pieza:** una foto de moto ayuda a identificar el modelo y la generación; no lleva a «manda foto de la pieza».

## 9. Base de datos y almacenamiento

Detalle en [sql/luna_30_memoria_visual_borrador.sql](../sql/luna_30_memoria_visual_borrador.sql) y su reversión.

- **Entidades:**
  - Configuración (apagada), marcas, modelos, generaciones, categorías, archivos, referencias, archivos de cada referencia (con perspectiva) y compatibilidades.
  - Modelos de embedding (versión), embeddings, identificaciones y coincidencias.
  - Revisiones, confirmaciones, historial, evaluaciones, costos, cola de trabajo y errores.
- **Imágenes:**
  - Van al bucket **privado** `luna-vision`, en la ruta `{tenant}/…`, y se leen solo con URL firmadas de vida corta.
  - En la base solo va la ficha: hash SHA-256, hash perceptual, MIME, tamaño, origen, base de tratamiento y permisos.
  - **Nunca** van en base64 ni en `bytea`. Hoy `hermes_imagenes` guarda 772 MB en `bytea`; es un antipatrón y no se repite.
- **Vectores:**
  - `vector(768)` con HNSW `vector_cosine_ops`. HNSW se puede crear con la tabla vacía y no necesita reconstruirse; IVFFlat sí (documentación de Supabase).
  - A partir de cientos de miles de vectores conviene `halfvec(768)`, que ocupa la mitad.
  - Búsqueda filtrada: el filtro por empresa va dentro de la consulta. Con pgvector 0.8 se puede activar el recorrido iterativo de HNSW para que el filtro no deje resultados vacíos; se verifica en 3.0.4.
- **Versionado de embeddings:** `luna_vis_modelos_embedding`. Un cambio de modelo exige regenerar todo en lote (US$0.00006 por imagen) y mantener el modelo viejo hasta terminar. Los espacios de modelos distintos **no** se comparan.
- **Deduplicación:** índice único `(tenant_id, sha256)`, más el hash perceptual para los casi duplicados (`casi_duplicado_de`).
- **Eliminación segura:** `luna_vis_revocar_archivo` retira las referencias, marca el archivo, borra en cascada los vectores y encola la purga del archivo en Storage.
- **Auditoría y retención:** `luna_vis_historial` se llena por trigger. `retener_hasta` (30 días por defecto para fotos de cliente sin base de aprendizaje). La cola tiene hasta 5 reintentos.
- **Recuperación ante fallos:** la cola es idempotente (hash + `unique(archivo, modelo)`). Si falla el embedding, la foto se atiende igual (sin similitud, nivel D/F) y se reintenta en segundo plano.

## 10. Multiempresa y comercialización

| Nivel | Qué contiene | Quién lo ve |
|---|---|---|
| 1 · General de MotoFlow | Modelos, generaciones, categorías y referencias técnicas con derechos claros (`tenant_id` nulo, **sin** producto, código ni precio) | Todas las empresas |
| 2 · Privado de cada empresa | Productos, fotos propias y de clientes autorizadas, códigos, inventario, precios, suplidores, correcciones y conversaciones | Solo esa empresa |
| 3 · Compartido voluntario | Referencias técnicas aprobadas, con derechos y anonimizadas. **Nunca fotos de clientes** (CHECK) | Todas, solo si están verificadas |

- **Privado por defecto.** `compartir_por_defecto` está fijado en false.
- La búsqueda filtra por empresa **antes** de ordenar, y de otra empresa nunca devuelve producto ni código (prueba V13/V14 del banco y del prototipo).
- **Activo comercial:** el nivel 1 crece con referencias técnicas propias de MotoFlow (fotos tomadas por el equipo o con licencia), no con datos de clientes.

## 11. Dependencias con la etapa 2.9

3.0.8 usa el motor 2.9 (estado comercial, intención, diccionario y buscador por pieza). Se puede avanzar en paralelo hasta 3.0.7. Para conectar las fotos a la conversación, conviene que antes esté publicada la 2.9. Ver [IMPLEMENTACION](CRM_LUNA_ETAPA_3_0_IMPLEMENTACION.md).
