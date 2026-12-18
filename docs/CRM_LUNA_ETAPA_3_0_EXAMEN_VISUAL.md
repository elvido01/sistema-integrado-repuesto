# Luna 3.0 — Examen visual de Hermes y métricas

**Estado: PREPARADO, 0 de 200 casos.** Todavía no existe un conjunto de fotos autorizado y verificado, así que **no se inventan casos ni resultados.**

- Código: [scripts/luna30/examen/examen.mjs](../scripts/luna30/examen/examen.mjs).
- Estado actual: [docs/evidencias/luna30/examen-visual-estado.json](evidencias/luna30/examen-visual-estado.json).

## 1. Composición (200 casos de evaluación)

| Categoría | Casos |
|---|---|
| Motos completas | 40 |
| Fotos parciales de motos | 30 |
| Repuestos individuales | 40 |
| Piezas eléctricas y conectores | 20 |
| Parecidas pero incompatibles | 20 |
| Empaques y códigos | 15 |
| Baja calidad | 15 |
| Varias imágenes en una solicitud | 10 |
| Desconocidas o irrelevantes | 10 |

**Condiciones que se marcan en cada caso:**
- Fondo complejo, poca luz, ángulo distinto.
- Pieza usada, nueva, sucia, modificada, original o alternativa.
- Motos parecidas, modelo antiguo, modelo nuevo.
- Foto que no permite identificar.

## 2. Formato de cada caso

Ver `PLANTILLA_CASO` en el código. Cada caso lleva:

- `id`, `categoria`, `condiciones`.
- `imagenes`: ruta **privada no versionada**, sha256, origen y **permiso documentado**.
- `grupo`: el mismo artículo, captura o moto lleva el mismo grupo.
- `particion`: `referencia` o `evaluacion`.
- `verdad`: tipo, marca, modelo, generación, año (solo si se puede verificar), categoría, código, rasgos, compatibles conocidas, quién lo verificó y cuándo.
- `esperado`: acción comercial (cotizar, cotizar con confirmación, aclarar algo específico, revisión interna, derivar al vendedor, abstenerse), incertidumbre permitida y lo que **no debe** hacer.

## 3. Reglas contra la contaminación

- Las fotos del mismo artículo, captura o moto comparten `grupo`.
- **Un grupo nunca puede estar a la vez en referencias y en evaluación** cuando se mide generalización. `validar()` lo rechaza y está probado.
- Las fotos de evaluación nunca se cargan al banco de referencias.
- Si después pasan al banco, se arma un examen nuevo.

## 4. Métricas (`metricas()`)

- **Exactitud por nivel:** marca, modelo, generación, tipo de pieza y producto exacto.
- **Recuperación:** Precision@1 y Recall@5.
- **Errores y prudencia:**
  - Identificación incorrecta (afirmó algo equivocado), tasa de abstención y falsos positivos (afirmó un producto equivocado).
  - **Compatibilidades incorrectas**, la métrica principal.
  - Casos enviados a revisión, fotos pedidas de nuevo y derivaciones innecesarias.
- **Negocio y costo:**
  - Cotizaciones obtenidas y tiempo por imagen.
  - Costo por imagen y por identificación correcta.
  - Tiempo de revisión humana y reutilización de referencias.

**Abstenerse no es un error. Confirmar una pieza incompatible es el error más grave.**

## 5. Objetivos de aceptación propuestos

Son metas para el piloto. **No** son resultados:

- **Compatibilidades incorrectas = 0** en los casos «parecidas pero incompatibles». Es bloqueante.
- Identificación incorrecta en el nivel A ≤ 3%. El umbral de A se calibra para eso con `calibrar()`, usando un conjunto independiente.
- Las fotos repetidas que pide Luna deben bajar frente a la línea base actual (§6).
- Recall@5 de familia de pieza **mayor que con las referencias de la semana anterior**. Esa es la prueba de que el sistema aprende.
- Sin porcentajes de precisión prometidos antes de medirlos.

## 6. Línea base disponible hoy

| Medida | Valor | Fuente |
|---|---|---|
| Familia de pieza en fotos **de catálogo** (24 casos, etapa 2.4) | GPT-6 Luna 22/24 · gpt-4o 21/24 · gpt-4o-mini 19/24 | `node_modules/bench/d91a7d2ee1a79a22-fotos.jsonl` (privado) |
| Textos fijos de foto en Morla (30 días) | «foto clara» 9 · «otro ángulo» 4 · «¿cuál de las piezas?» 1 · «En la foto veo» 16 | Producción, solo lectura |
| Derivaciones por «foto dudosa» (30 días) | 27 | `crm_agente_acciones` |

## 7. Cómo comprobar que el sistema mejora

Se evalúa con el **mismo conjunto de evaluación** cada semana mientras crece el banco de referencias, y se grafica Recall@5 y la tasa de nivel A correcto según la cantidad de referencias verificadas.

El prototipo muestra este mecanismo con imágenes **sintéticas**: la recuperación pasa de 0.40 a 0.93 al agregar referencias verificadas. **Eso no es precisión real.**

## 8. Recursos pendientes para llenar el examen

1. La **decisión del dueño** sobre la base autorizada para usar fotos de clientes, o usar solo fotos propias y del catálogo.
2. ≈60 motos fotografiadas por el personal en el taller o la tienda, con permiso del dueño de la moto: frente, trasera, laterales, tanque y farol.
3. ≈150 repuestos del inventario de Morla fotografiados por el personal, incluidos los pares parecidos pero incompatibles: izquierda y derecha, delantero y trasero, generaciones.
4. Fotos del catálogo IA ya aprobadas (284 en `product-images`; 154 productos de Morla tienen foto).
5. Un experto que llene `verdad` y `esperado`, unas 4–6 horas para 200 casos (**estimación**).
