# Luna 3.2.4 — Loncin SX3 300 cc

Prueba del 28 de diciembre de 2026, sin despliegue. La versión 3.2.3-A seleccionaba LONCIN como marca y modelo al procesar «Loncin sx3 300cc». Los metadatos reales de Morla incluían LONCIN, SX1 y SX2, sin SX3. El nuevo motor conserva el modelo declarado en `modelo_texto`, separado del modelo de catálogo, y guarda el cilindraje 300. La similitud con SX2 o SX30 no autoriza una venta.

## Reproducción

Se usó el proveedor conversacional simulado, la interpretación previa de la imagen como texto, una ficha de prueba que reproduce los alcances de las reglas aprobadas y la fuente de inventario de solo lectura de `scripts/luna31/inventario-lectura.mjs`. No se transmitió la imagen ni se invocó GPT.

1. «Tienen esos plasticos disponible» → solicita marca, modelo y cc.
2. «Loncin sx3 300cc» → busca plástico con filtros LONCIN y SX3, plástico SX3 por descripción, plástico con modelo SX3, plástico Loncin 300, tapa lateral SX3, carenado SX3 y plástico SX 3. Sin coincidencia segura. Pregunta «¿Los plásticos los quieres en kit o juego completo, o por unidad?».

Las familias aprobadas para CG150 y Pruss siguen limitadas a esos modelos. Para los modelos no registrados de Morla se usa solo la pregunta de presentación cuando existe una regla de plásticos activa. No se transfieren códigos ni compatibilidades. No se modificó la base de conocimientos.

## Cobertura de WhatsApp

En la ventana de la auditoría anterior (27 de diciembre desde las 12 h hasta el corte del 28, hora dominicana), cinco chats sin asignación se explican por decisiones previas al reparto. Dos registraron atención humana, uno se clasificó como familiar y dos registraron silencio por ambigüedad o agradecimiento. No se atribuye una decisión a mensajes individuales sin traza. La hora exacta del cambio al 50 % no figuraba en el historial de configuración. No se cambiaron los controles de privacidad.

## Verificación sin gasto

```sh
node node_modules/vitest/vitest.mjs run tests/luna324.test.js tests/luna29.test.js tests/lunaPlasticos.test.js tests/luna322a.test.js tests/luna323.test.js tests/luna323a.test.js
node scripts/luna2923c/empaquetar.mjs --comprobar
```

261 pruebas aprobadas en seis archivos. Paquete local 9cedcbff1d490aa8. Pendiente de validación con GPT real antes de recomendar una ampliación del piloto.
