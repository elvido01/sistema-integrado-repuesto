# Examen aislado de Hermes para Repuestos Morla

## Etapa 2.6.3

La preparación ejecuta tres regresiones locales anonimizadas mediante `regresionesMorla.mjs`. Si falla una se detiene antes de cambiar la clave. Se verifican la solicitud de foto sin promesa de encargo, la aclaración del modelo después de una foto y un audio, y la derivación de asuntos contables. Se usan fragmentos de texto y señales de adjuntos. Estas comprobaciones no evalúan la transcripción ni la visión y se cuentan aparte de los 200 pares.

En los lotes dinámicos, `--variantes` en `informe.mjs` y `detalle.mjs` aplica a las respuestas guardadas la revisión de identificación, posición y colores. Por ejemplo, `node scripts/examen-hermes/detalle.mjs node_modules/bench/etapa-263.html --variantes`. Comparar ambos lotes con los mismos controles. Un importe presente en la lista de candidatos no garantiza que se haya elegido la pieza correcta.

## Etapa 2.6.2

Usar una copia privada de productos activos de Morla en `node_modules/bench/catalogo.json`. Exportar a JSON la consulta siguiente, sin agregar costos, proveedores, cantidades ni identificadores de clientes.

```sql
select v.codigo, v.descripcion, v.precio, (v.existencia > 0)::int as existencia
from public.v_productos_catalogo v
join public.productos p on p.id = v.id
where p.activo and p.tenant_id = '00000000-0000-0000-0000-000000000001'
  and v.precio > 0
order by p.id;
```

Con los mismos 200 casos, ejecutar `node scripts/examen-hermes/preparar.mjs --dinamico`. Añadir `--comprobar` para validar la compilación sin cambiar la clave del lote. Seguir el procedimiento de despliegue temporal, piloto y ejecución que figura abajo. Retirar la función y la copia de catálogo al terminar. Nunca versionar el catálogo ni el paquete temporal.

Cada modelo elige los términos y puede obtener hasta ocho coincidencias por búsqueda. El índice exige todos los términos significativos y prioriza las piezas disponibles. Es un simulador en memoria, con diferencias frente al RPC de producción. Los resultados guardan la evidencia después de filtrar compatibilidad. Un arreglo vacío significa que no hay evidencia y nunca se rellena con los tres candidatos históricos.

Generar el detalle con `node scripts/examen-hermes/detalle.mjs node_modules/bench/etapa-262.html`. Revisar los importes, las variantes y las afirmaciones de existencia contra la evidencia de cada respuesta. Comparar por separado las preguntas aclaratorias y las cotizaciones. La decisión de enviar no implica que la venta se haya resuelto.

Para comparar retenciones sobre los mismos borradores, agregar `--identificacion` a `informe.mjs` y `detalle.mjs`. Esta revisión local puede retener una oferta de reparación en lugar de caja de cloche y una cotización que solo identifica la moto. No genera nuevas respuestas ni sustituye el archivo original.

## Etapa 2.6

Usar la misma muestra y los mismos antecedentes del lote anterior. Guardar el identificador del lote anterior antes de ejecutar `preparar.mjs --antecedentes`. Generar un HTML distinto para cada ejecución con `node scripts/examen-hermes/detalle.mjs node_modules/bench/etapa-26.html`.

El filtro «Aclaraciones de la etapa 2.6» identifica las autorizaciones que antes se bloqueaban por falta de consulta válida. Revisar esas preguntas y las nuevas cotizaciones contra los candidatos. Contar por separado silencios, derivaciones y aprobaciones. La diferencia entre ejecuciones también incluye variación del modelo. Pedir un dato no implica resolver la venta.

## Etapa 2.4

Para el control visual guardar en node_modules/bench/fotos.json una lista local de productos activos de Morla con codigo, descripcion, familia y url pública del catálogo. Seleccionar una imagen por familia y revisar los sinónimos en calificarFoto.mjs antes de ejecutar. No incluir imágenes de conversaciones. Usar preparar.mjs --antecedentes --fotos. El paquete temporal incluye únicamente las URL de la muestra visual, sin las fichas de respuesta. El proveedor de visión recibe los bytes de cada archivo y un mensaje sin descripción del producto.

Ejecutar ejecutar.mjs --fotos --piloto, después ejecutar.mjs --fotos y generar el HTML con detalle-fotos.mjs. Los tres grupos son GPT-4o mini directo, GPT-6 Luna y GPT-4o, que es el modelo de visión predeterminado para la configuración anterior. La mediana incluye la lectura del archivo. El indicador verifica únicamente familia y clasificación positiva del objeto. No certifica compatibilidad, SKU, precisión del OCR ni venta. La verificación posterior con hasta tres fotos de referencia y el comportamiento ante mensajes reales se prueban por separado del reconocimiento. Los enlaces a las fotos en el informe requieren conexión. Eliminar la función temporal al terminar los lotes.

## Etapa 2.3.1

Instalar las funciones de sql/crm_antecedentes_suplidores.sql y sql/crm_importar_existencias_suplidor.sql antes de publicar el CRM. La primera consulta compras pagadas o pendientes con cantidad positiva y códigos aprendidos sin conflictos del mismo proveedor. No confirma inventario ni expone nombres o costos. La segunda admite lotes parciales de hasta 500 referencias explícitas, con vista previa. Solo para dueños y administradores de la empresa activa. Ninguna cantidad se infiere del historial.

En el panel del agente elegir el suplidor local correcto y cargar el CSV con encabezado codigo_motoflow;codigo_suplidor;existencia;confirmado_en. Conservar los ceros a la izquierda. Usar cantidades enteras, cero para agotados y la fecha real del reporte con zona horaria. Cada fila identifica explícitamente los dos códigos. El sistema no empareja proveedores por nombre. Si la lista es parcial, los registros omitidos mantienen su fecha anterior. Las confirmaciones de más de 24 horas no habilitan encargos.

Para ensayar con historial usar la opción --antecedentes de preparar.mjs. El archivo privado node_modules/bench/antecedentes.json debe contener objetos con codigo (interno), compra_anterior y codigo_conocido, obtenidos de la consulta de antecedentes para productos activos únicos del lote. Solo se anota referencia_historica si el stock local es cero. El control --comercio tiene 12 escenarios, incluidos historial sin stock y dos precios. Los resultados dependen de la instantánea y de la variabilidad del modelo.

## Etapa 2.3

El lote de 200 conserva la instantánea original sin datos de suplidores. Para los 10 escenarios comerciales sintéticos ejecutar `node scripts/examen-hermes/ejecutar.mjs --comercio` y `node scripts/examen-hermes/detalle-comercio.mjs`. Se guardan por separado. La consulta real requiere empresa activa, código único, suplidor activo, bandera de disponibilidad positiva, al menos una unidad y actualización en las últimas 24 horas. Este umbral es una decisión inicial y no asegura la reserva. El modelo solo recibe el indicador de confirmación. La prueba no consulta a proveedores externos.

## Etapa 2.2

El lote de 200 sigue sin historial para comparar con las versiones anteriores. El paquete incluye además 12 controles ficticios independientes. Ejecutar `node scripts/examen-hermes/ejecutar.mjs --memoria` con la misma función temporal y generar el informe con `node scripts/examen-hermes/detalle-memoria.mjs`. Los controles usan historial sintético y no llaman la base de datos. No sumar sus aprobaciones al lote comercial.

Antes de desplegar hermes-sugerir comprobar que exista la función de sql/crm_memoria_hermes_v2.sql. Lee hasta 80 mensajes del mismo hilo de la empresa activa, de entre 1 y 180 días, bajo las políticas de acceso del usuario. Para las últimas horas se usa el contexto de conversación. Los encargos se consultan por separado según su estado actual. No se crea una segunda copia del historial ni se recuperan conversaciones por similitud telefónica.

## Etapa 2.1

Reutilizar el mismo casos.json para comparar con la fase anterior. No repetir la consulta SQL si se quiere congelar el inventario. Cada ejecución nueva genera otra clave y otro archivo de resultados. El buscador filtra los candidatos devueltos por la herramienta según la pregunta y el término de búsqueda. No interpreta la falta de coincidencias como inventario agotado.

Para auditar un lote de esta fase realizado antes del control final del supervisor, ejecutar `node scripts/examen-hermes/informe.mjs --revision` y `node scripts/examen-hermes/detalle.mjs --revision`. La revisión usa los borradores originales y el conjunto máximo de candidatos compatibles con la pregunta. No conoce los términos intermedios de las herramientas, por lo que puede subestimar las retenciones. No sobrescribe las respuestas del proveedor. Los lotes futuros compilados con el supervisor nuevo incluyen el control en línea y no necesitan esta opción.

Compara la redacción y la supervisión de 200 consultas de texto con el mismo conjunto de candidatos para ambos modelos. La prueba usa los módulos locales de Hermes. No modifica el modelo del CRM ni envía mensajes. No mide el flujo completo de producción, las respuestas fijas, las promociones, el historial, la visión ni la capacidad del buscador en vivo.

1. Desde la raíz, crear node_modules/bench como directorio privado temporal. Ejecutar muestra.sql con acceso autorizado y guardar el resultado JSON en node_modules/bench/casos.json. Revisar el resultado antes de usarlo. La consulta conserva solo palabras autorizadas, excluye conversaciones privadas y limita los candidatos de inventario a tres. El campo d estima cuántos términos se perdieron al normalizar. Una lista vacía significa información insuficiente.
2. Ejecutar `node scripts/examen-hermes/preparar.mjs`. Este script extrae las funciones de la versión local y compila el fragmento aislado.ts con esbuild. Si cambia el código de origen, revisar las secciones extraídas antes de publicar. El paquete temporal lleva los casos filtrados y solo la huella de la clave aleatoria. Nunca versionar el paquete, la clave, los resultados ni el informe privado.
3. Desplegar el archivo generado node_modules/bench/index.js como función temporal examen-hermes-morla-temporal con JWT obligatorio. También exige la clave de la ejecución y caduca en una hora. Ejecutar `node scripts/examen-hermes/ejecutar.mjs --piloto`, comprobar los modelos y luego ejecutar el mismo comando sin --piloto. Se cobran las llamadas al proveedor. Repetir solo el ejecutor para reintentar pares incompletos sin regenerar la clave. No cambiar de muestra durante la ejecución.
4. Ejecutar `node scripts/examen-hermes/informe.mjs` y `node scripts/examen-hermes/detalle.mjs`. El último genera el informe HTML local. Al terminar, retirar la función temporal. Eliminar los archivos temporales según la política de retención de la empresa.

La asignación de candidatos es fija por consulta. El modelo puede consultar buscar_piezas varias veces y siempre recibe la misma lista. No hay sustitución por Gemini. La decisión de enviar es hipotética. Revisar aparte si el repuesto, la moto, el precio y la existencia coinciden. La comparación automática de precios solo detecta importes con signo de pesos y compara con los precios redondeados de la lista.

El costo es una estimación de tokens de texto de llamadas exitosas con tarifas estándar de entrada, caché y salida en USD por millón consultadas el 14 de diciembre de 2026. Verificar las fichas de [Mini](https://developers.openai.com/api/docs/models/gpt-4o-mini) y [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) antes de repetir.
