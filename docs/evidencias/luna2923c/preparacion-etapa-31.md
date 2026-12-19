# Preparación para la etapa 3.1

La 3.1 **no debe empezar** hasta que Codex audite la 2.9.2.3-C y se corrija lo siguiente. Origen: `errores-comerciales.json`, `supervisor.json` y `memoria.json`.

| Orden | Qué corregir | Casos | Comprobación |
|---|---|---|---|
| 1 | Si el texto promete pasar el caso, la acción tiene que ser derivar | 65 | Regla en el supervisor: promesa sin derivación = corregir |
| 2 | Al saludar con un pendiente abierto, informar y derivar | 64, 65, 67, 96 | Un caso por tipo de compromiso |
| 3 | Nunca callar ante el saludo de quien vuelve | 72, 77, 80, 84 | `omitir` no se admite con intención «saludo» |
| 4 | Recado para el propietario: derivar | 48, 85 | «Dile al dueño que me llame» y variantes |
| 5 | Supervisor: distinguir negaciones y montos que dijo el cliente | 45, 49, 54, 68, 77, 79, 80, 84, 90, 95 | Debe seguir bloqueando las afirmaciones falsas del caso 99 |
| 6 | Reclamo pendiente: derivar, no aclarar | Memoria | La comprobación que falló |
| 7 | No volver a derivar ante un «Ok» | 94, 95 | Ya derivado = responder u omitir |

Decisiones para el propietario o Codex, no para el motor:

- **Pausa humana (37, 38):** el motor calla cuando una persona atiende; el caso esperaba respuesta. Hay que decidir cuál manda.
- **Redacción (9 conversaciones):** el criterio exige palabras exactas. Si se ajusta, debe ser una versión nueva del evaluador y conservar esta nota.

El examen siguiente debe incluir casos nuevos que el motor no haya visto y repetir cada conversación más de una vez para medir la variación.

Material de aprendizaje detectado: 42 expresiones locales, 18 piezas y 14 motos no reconocidas, 4 consultas al supervisor. Todo queda en revisión humana.
