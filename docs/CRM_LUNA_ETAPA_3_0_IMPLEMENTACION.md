# Luna 3.0 — Plan de implementación por etapas

**Nada de este plan está aprobado ni ejecutado.** Cada fase necesita la auditoría de Codex y la autorización del dueño. Los tiempos son **estimaciones**, en días de trabajo.

## Fases

| Fase | Objetivo y funcionalidades | Depende de | Archivos, tablas, Edge Functions e interfaz | Riesgos | Costo | Dificultad | Tiempo | Pruebas obligatorias | Aceptación | Reversión | ¿Autoriza el dueño? |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **3.0.1** Corregir el reconocimiento actual | Quitar los textos fijos (`pedirOtraFoto`, certeza media) y generar la pregunta desde el contexto. Ver todas las fotos del pedido (no 2). Leer la moto de toda la conversación (no 2 mensajes y 400 caracteres). Que una moto completa no termine en «foto de la pieza». Reconocer «no la tengo / no tengo foto». La puerta de foto no deriva si el texto basta. Configuración de visión separada | Ninguna (se puede hacer sobre el agente publicado, o mejor sobre 2.9) | `fotoHermes.mjs`, `hermes-sugerir`, `crm-agente`, `crmModelos.mjs`, RPC `hermes_contexto_sugerencia`, `zernio-webhook` (todos los adjuntos) | Toca el agente en producción | US$0 | Media | 3–5 | Los 6 casos del 17/12 como regresión; las suites actuales `fotoHermes`, `validacionComercial`, etc.; el examen de 200 de texto | Ninguna foto repetida en los casos A–F; 0 bloqueos por un control roto | Volver a desplegar la versión anterior (v91/v47/v21) | **Sí** (cambia el comportamiento en producción) |
| **3.0.2** Almacenamiento y seguridad | Bucket privado `luna-vision`; copia temporal (30 días) de las fotos que se atienden; quitar EXIF; hash; HEIC→JPEG; pasar `whatsapp-media` a privado | — | Migración parcial, Edge Function `luna-vis-ingesta`, Storage | Romper lectores de `whatsapp-media` | Storage incluido | Media | 3 | Revocar, purgar, RLS de Storage, tamaños y formatos | Ninguna foto de cliente pública; purga a los 30 días | Revertir el bucket a público solo si algo se rompe (documentado) | **Sí** (privacidad) |
| **3.0.3** Interpretación y OCR | 1 llamada de visión por pedido con la salida A–F: tipo (moto, pieza, documento), rasgos, OCR como dato, calidad y perspectiva | 3.0.2 | `fotoHermes` v2 y `luna_vis_identificaciones` | Variación del modelo | ≈US$0.00026 por foto | Media | 3 | Examen visual (las categorías disponibles) | Registro de lo visto en el 100% de las fotos | Configuración de visión anterior | Sí |
| **3.0.4** Embeddings y similitud | pgvector, `luna_vis_embeddings` con HNSW, cola en segundo plano, búsqueda aislada y calibración | 3.0.2 y la decisión del proveedor de embeddings | Migración del borrador (bloque VECTOR) y Edge Function `luna-vis-embeddings` | Proveedor nuevo; filtro con HNSW | US$0.00012 por imagen | Media | 4 | V13/V14 en un entorno con pgvector; recorrido iterativo; aislamiento | Ningún resultado de otra empresa; Recall@5 medido | Revertir el SQL (tablas con datos se conservan sin acceso) | **Sí** (proveedor y datos) |
| **3.0.5** Centro de aprendizaje | Bandeja, comparador, banco, historial y avisos agrupados ([diseño](CRM_LUNA_ETAPA_3_0_CENTRO_APRENDIZAJE.md)) | 3.0.4 (el comparador); la bandeja puede empezar con 3.0.3 | `src/pages/CentroAprendizajeLuna.jsx`, `PanelContext`, `Sidebar` y el permiso `luna_aprendizaje` | Que el dueño reciba demasiados avisos | US$0 | Media | 5 | Pruebas de UI; permisos; teléfono | Confirmar con 1 clic; el lote no propaga etiquetas | Ocultar el módulo | Sí |
| **3.0.6** Integración con el catálogo IA | La confirmación del catálogo crea una referencia privada (sin identificar dos veces) | 3.0.4 | `ConfirmarFotoCatalogo.jsx`, `fotoProducto.js` | Confundir el código del suplidor con el interno | ≈US$0 | Baja | 2 | El código del suplidor nunca va como interno | Las fotos aprobadas aparecen en el banco | Quitar el gancho | Sí |
| **3.0.7** Inventario y compatibilidad | `luna_vis_compatibilidades` con evidencia; separar familia, producto, compatibilidad, existencia y precio | 3.0.4 | Tablas y funciones | Compatibilidades mal cargadas | US$0 | Media | 3 | Las 20 parejas «parecidas incompatibles» | 0 compatibilidades sin evidencia | Desactivar las entradas | Sí |
| **3.0.8** Memoria conversacional | Lo visto se guarda en el estado del motor 2.9; agrupación por pedido; duplicados; pregunta solo lo que falta | 2.9 publicada; 3.0.3 | `luna29/estado.mjs`, `motor.mjs` | — | US$0 | Media | 3 | Casos A–F de punta a punta | Ninguna pregunta repetida | Configuración | Sí |
| **3.0.9** Examen visual | Llenar los 200 casos y calibrar los umbrales | Las fotos autorizadas (§8 del examen) | `scripts/luna30/examen` | Contaminación | Tiempo humano | Baja | 2 + revisión | `validar()` | 200 casos válidos y la línea base medida | — | Sí (uso de fotos) |
| **3.0.10** Piloto en Morla | Encendido controlado por empresa (`luna_vis_config`), revisión diaria y métricas | Todas | Configuración | Errores con clientes reales | Según el volumen (§4 de costos) | — | 14 de observación | Panel de métricas | Objetivos del examen | Apagar `luna_vis_config` | **Sí** |

## Qué puede ir en paralelo

- **3.0.1** es independiente de todo y conviene hacerla primero: es la que más ayuda hoy.
- **3.0.2** y **3.0.9**: tomar las fotos del personal y del catálogo puede empezar ya.
- **3.0.3** con **3.0.5**: la bandeja puede funcionar sin similitud.
- **3.0.6** y **3.0.7** van después de 3.0.4, en paralelo entre ellas.
- **3.0.8** necesita la 2.9 publicada.

## Producto mínimo viable (para empezar a juntar conocimiento verificado ya)

1. Aplicar las correcciones de **3.0.1**: dejan de salir las preguntas repetidas.
2. Hacer **3.0.2** acotada: guardar en privado, sin EXIF y con hash, solo las fotos del **personal y del catálogo**. Todavía no las de clientes.
3. Montar **una bandeja mínima** (3.0.5 sin comparador), donde el dueño marca «es tal pieza o moto» en fotos propias.
4. Con ≈200–300 referencias propias, activar **3.0.4** y medir con el examen.

Ventajas: no depende de decidir todavía la base para usar fotos de clientes ni de enviar fotos de clientes a un proveedor nuevo, y genera conocimiento verificado desde la primera semana.

## Dependencias con la 2.9

- La 2.9 (motor comercial, aún sin publicar) ya resuelve la intención, la moto (con una lista de la empresa, no fija), el «llámame» y el «paso a buscar».
- **3.0.1** se puede hacer sobre el agente publicado, pero se duplicaría trabajo. Lo más eficiente es publicar la 2.9 y hacer 3.0.1 como su extensión visual.
