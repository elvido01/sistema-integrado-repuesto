# Luna 3.0 — Centro de aprendizaje de Luna (diseño funcional)

**Prototipo navegable:** [prototipos/luna30/centro-aprendizaje.html](../prototipos/luna30/centro-aprendizaje.html). Se abre con doble clic. Usa datos ficticios y dibujos en lugar de fotos, no tiene red y **no está conectado** a MotoFlow.

## Integración prevista en MotoFlow (fase 3.0.5)

- **Página y navegación:**
  - Página `src/pages/CentroAprendizajeLuna.jsx`, registrada en `PanelContext.jsx` con la clave `luna-aprendizaje` (dentro de `componentMapping`), con `RouteGuard`.
  - Entrada en el `Sidebar`, bajo «CRM → Agente IA → Centro de aprendizaje», agregándola a la configuración del menú de la empresa en la base.
  - Funciona en teléfono y en computadora (tarjetas en una columna en pantallas pequeñas).
- **Permisos:**
  - Módulo `luna_aprendizaje` en `user_module_permissions`. `can_view` permite ver la bandeja; `can_edit` permite confirmar y corregir.
  - El dueño y los administradores lo tienen siempre (`luna_vis_es_experto`).
- **Empresa:** la activa (`get_user_tenant`). `luna_vis_config` la enciende por empresa; hoy está **apagada**.
- **Datos:**
  - Solo se usan funciones: `luna_vis_resolver_revision`, `luna_vis_retirar_referencia` y `luna_vis_revocar_archivo`.
  - Las fotos se muestran con URL firmadas de vida corta del bucket privado `luna-vision`.

## Secciones

### A. Resumen general

Tarjetas con:
- Fotos recibidas, analizadas y pendientes.
- Motos y repuestos identificados.
- Identificaciones corregidas, referencias verificadas y modelos registrados.
- Precisión medida, que se muestra **solo** si existe un examen visual; si no, dice «sin medir».
- Ahorro estimado, costo de procesamiento (de `luna_vis_costos`) y evolución semanal.

### B. Bandeja de aprendizaje

Solo lo que Luna **no** identificó con seguridad (niveles B–F), ordenado por **prioridad** (§D, aprendizaje activo).

Cada tarjeta muestra:
- La foto principal y las fotos relacionadas.
- La fecha y el tipo de consulta.
- El **contexto comercial mínimo**: lo que dijo el cliente sobre la pieza o la moto, **sin** nombre, teléfono ni chat completo.
- El reconocimiento propuesto, los rasgos detectados y el texto leído (marcado como «dato»).
- Las posibles coincidencias con su similitud, la duda concreta y el motivo de la revisión.
- El estado, la prioridad y cuánto tiempo lleva pendiente.

### C. Identificación por el experto

- **Confirmar con 1 clic** («✓ Confirmar "Aleta de tanque · Gato GY"»).
- **Corregir:**
  - Tipo, marca, modelo, generación, año o rango, y pieza.
  - Rasgos distintivos.
  - Producto del inventario.
  - Motos compatibles, solo con evidencia.
- **Otras acciones:** registrar una referencia nueva, imagen insuficiente, desconocida, duplicada, descartar o pedir segunda revisión.
- Todo lo que se guarda es **privado** de la empresa. Compartirlo es una decisión aparte y está prohibido para fotos de clientes.

### D. Comparador visual

Foto del cliente y referencia más cercana lado a lado, con zoom. Muestra:
- Rasgos que coinciden y diferencias a revisar.
- Marca, modelo y estado de cada referencia.
- La similitud, rotulada como «**parecido visual, NO probabilidad ni compatibilidad**».
- La información que aportó el experto.

### E. Banco de referencias

- **Búsqueda** por foto (fase 3.0.4), nombre, modelo, marca, categoría, código, suplidor o estado.
- Editar, **fusionar duplicados** (por hash perceptual), retirar e historial de cambios.
- Muestra los usos, aciertos y correcciones de cada referencia.

### F. Historial de aprendizaje

Registra:
- Qué dijo Luna, qué corrigió el experto, quién y cuándo.
- Qué referencia se creó.
- Cuántas veces se reutilizó, cuántos aciertos y cuántas correcciones posteriores tuvo (`usos`, `aciertos` y `correcciones`).

### G. Notificaciones internas

- Una campana con un contador dentro de MotoFlow.
- **Un resumen agrupado** (por motivo o por grupo de fotos parecidas) a media mañana y otro a media tarde, **no** un aviso por foto.
- Se revisa por lotes desde el teléfono o la computadora.
- Sin WhatsApp, correo ni avisos externos en esta etapa.

## Aprendizaje activo: qué fotos ver primero

`prioridad()` en [memoriaVisual.mjs](../scripts/luna30/prototipo/memoriaVisual.mjs).

- **Suben la prioridad:**
  - Buena calidad de foto.
  - Intención de compra.
  - Consulta sin resultados.
  - Piezas o motos que se repiten.
  - Conflicto entre foto y texto (nivel E).
  - Modelos con poca cobertura.
  - Pieza desconocida (F).
- **Baja la prioridad:** los casi duplicados.
- **Agrupación** (`agruparPendientes`):
  - Las fotos parecidas se juntan para revisarlas en lote.
  - **No se copia ninguna etiqueta** a todo el grupo. El experto confirma cuáles son la misma moto o pieza y puede separar las que no.
  - Ejemplo: 20 fotos de una moto desconocida forman un grupo; el experto confirma 17 y aparta 3.
- **Meta:** que el dueño dedique pocos minutos al día y solo a lo que más enseña.

## Lo que el prototipo demuestra y lo que no

- **Demuestra:** la navegación, las acciones (confirmar, corregir, retirar, segunda revisión), la agrupación de avisos y la búsqueda en el banco, todo en memoria.
- **No demuestra:** el reconocimiento real, la conexión a la base ni los permisos reales. Esas partes se prueban en [probar-sql.mjs](../scripts/luna30/probar-sql.mjs) (22 PASS) y en el prototipo de memoria (36/36).
