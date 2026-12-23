# Preparación de la etapa 3.1 (NO iniciada)

Registrado el 23/12/2026 al cerrar la etapa 2.9.2.5. Nada de esto está activo. La etapa 3.1 no empieza sin autorización.

## Lo que ya queda guardado para 3.1 (pendiente de validación; nada se aplica solo)

- `luna_prod.retro`: correcciones del administrador desde el panel del motor. Tipos: no debió responder, es personal, sí era comercial, el producto sí existe, interpretó mal el modelo, respuesta correcta, derivación innecesaria. Todas quedan en `pendiente_validacion`.
- `luna_prod.contexto`: una fila por mensaje revisado antes del motor. Guarda categoría, decisión, señales (solo nombres), motor y freno antes de enviar. **No guarda texto.**
- `luna_prod.aprendizaje`: oportunidades del motor nuevo, ya existente desde 2.9.2.4.

## Candidatos para 3.1

1. **Memoria con vigencia y evidencia por item.** Hoy la memoria guarda tipo, pieza, moto, fuente, fecha, estado y certeza. Faltan la vigencia explícita y la evidencia por item.
2. **Búsqueda progresiva, nivel 7.** Equivalencias de suplidor. No está implementado en el motor.
3. **Bitácora de búsqueda completa.** Término, interpretación, filtros, sinónimos, descartes con motivo y confianza. Hoy se guardan las búsquedas del motor nuevo (`decisiones.busquedas`), pero no los descartes con motivo.
4. **Indicador de oportunidad comercial pendiente** en el panel, a partir de `luna_prod.aprendizaje` y de las derivaciones sin cierre. Sin seguimientos automáticos.
5. **Validar las correcciones de `luna_prod.retro`** y decidir cuáles pasan al diccionario de la empresa.
6. **`whatsapp-oficial`.** Los modos por contacto todavía no frenan la transcripción de audios en esa ruta. Morla no la usa: entra por Zernio.
7. **Revisar con el dueño los contactos «ambiguos en silencio»** del panel de privacidad. El clasificador prefiere callar ante la duda; hay que medir cuántas ventas se pierden por eso.

## Condiciones

- Piloto en 10 %. No se sube sin autorización.
- Seguimientos en simulación.
- Sin textos de conversaciones privadas en evidencias ni en aprendizaje.
