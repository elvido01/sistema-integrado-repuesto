# Luna 2.9.2.3-B — Examen con GPT-6 Luna real (informe para la auditoría de Codex)

19/12/2026 · Rama `feat/mercancias-filtros` · Sin push, sin despliegue, sin publicar.

## 1. Resumen ejecutivo

**La etapa NO está completa: el piloto y el examen real no se ejecutaron.** Hubo 0 llamadas reales y US$0.00 de gasto, porque no hay una clave de OpenAI en ningún mecanismo local autorizado. Todo lo independiente de la clave está hecho y probado.

| Punto | Estado |
|---|---|
| Piloto real y 100 conversaciones en D | **NO EJECUTADO** |
| Configuración segura de la clave | Lista; falta que el propietario la introduzca |
| Controles A–E del ejecutor | Hechos y probados |
| A / B / C | 66/17/3 (+14 NV) · 74/19/7 · 98/2/0 |
| Regresión | 346/346 |

C usa un proveedor **simulado**: su 98 no mide a GPT-6 Luna.

## 2. Configuración de OpenAI

Se revisaron la variable de entorno (proceso, usuario y máquina), `.env.local`, `.env.production` y `scripts/migracion-siif/.env`: ninguna tiene la clave. No se intentó leer los secretos de Supabase.

El propietario la introduce una vez, sin que se vea en pantalla:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\luna2923\configurar-clave.ps1
```

- Se guarda en `scripts/luna2923/laboratorio.env`, ignorado por git. El script lo comprueba antes y después de escribir y limita los permisos al usuario de Windows.
- `-Borrar` la elimina. `laboratorio.env.ejemplo` no contiene credenciales.
- El guardado con una clave verdadera no se ha probado; se comprobaron la sintaxis y la opción `-Borrar`.
- El nivel gratuito de OpenAI no admite este modelo: la cuenta necesita saldo.

## 3. Identificador efectivo

`gpt-6-luna` es el identificador público de la API, no un alias interno. No tiene versiones fechadas.

| | Producción | Laboratorio |
|---|---|---|
| Ruta | `crm-agente` → AI Gateway de Cloudflare si está configurado; si no, directo | Directo |
| Endpoint | `/v1/chat/completions` | Igual |
| Autenticación | Bearer, secreto de Supabase | Bearer, clave propia |
| Respaldo | Gemini | Ninguno: otro modelo detiene la corrida |

Admite respuestas estructuradas y, en Chat Completions, herramientas solo con `reasoning_effort: none`, que es lo que usa producción. Aquí las herramientas se piden dentro del JSON estructurado y las ejecuta el orquestador. La disponibilidad para la cuenta del propietario no está verificada.

## 4. Tarifas

Fuente: https://developers.openai.com/docs/models/gpt-6-luna, releída el 19/12/2026. US$ por millón de tokens: entrada 0.10 · entrada en caché 0.01 · escritura de caché 0.125 · salida 0.50. Por encima de 272 mil tokens de entrada la tarifa sube; estas peticiones quedan muy por debajo.

## 5. Arquitectura

Examen → orquestador 2.9.2.2 → proveedor real → transporte (caché → reserva de presupuesto → OpenAI → cobro → registro) → supervisor → salida simulada. `metricasB.mjs` calcula las métricas separadas y `auditar.mjs` las recalcula sin red.

## 6. Correcciones

| Control | Cambio |
|---|---|
| A. Piloto | `--examen` exige el piloto APROBADO con el mismo modelo, configuración, código, casos y evaluador. No hay opción para saltarlo. |
| B. Corte | Error crítico, fuga, salida bloqueada, otro modelo, credencial inválida, tres fallos seguidos o presupuesto |
| C. Reanudación | Caché por petición exacta: un cambio invalida solo lo afectado. No se reanuda por encima de un error crítico sin corregirlo. |
| D. Presupuesto | Sección 7 |
| E. Métricas | Sección 22 |

Hallazgos de la revisión propia, ya corregidos:
- El supervisor tomaba «Recibimos el comprobante; el pago lo verifica…» como pago confirmado.
- Las comprobaciones nuevas habrían bloqueado «no manejamos precio especial» y «te confirmo si te sirve».
- El bloqueo del presupuesto fallaba en Windows con varios procesos (EPERM).
- La reanudación se saltaba una conversación con error crítico.
- La guardia permitía leer la lista de secretos de Supabase; ese permiso se quitó.

## 7. Presupuesto

US$2.00 acumulados para todas las modalidades. Se reserva el costo máximo antes de cada llamada, bajo un bloqueo entre procesos; una reserva abandonada se cobra entera; un tiempo agotado se cobra al máximo. Probado con cuatro procesos simultáneos. El contador no se reinicia desde el código, pero es un archivo local: borrarlo a mano lo pondría a cero.

## 8. Aislamiento

Solo se permite salir a OpenAI (chat y consulta del modelo) y a la consulta de base de datos de Supabase, que `lecturaMorla` envuelve en una transacción READ ONLY. Las pruebas se ejecutan antes de gastar; si fallan, no hay llamadas. **44/44.**

## 9. Piloto real

**NO EJECUTADO.** Casos: 01 Loncin · 51 envío 8:30 · 11 Platina · 07 cotización múltiple · 76 intervención humana o reclamo.

## 10. Las 100 conversaciones

**NO EJECUTADO.** Conjunto congelado antes de cualquier corrida real.

## 11. Comparación A/B/C/D

| Métrica | A emulado | B 2.9.2.1 | C simulado | D real |
|---|---|---|---|---|
| Aprobadas | 66 | 74 | 98 | NO EJECUTADO |
| Parciales | 17 | 19 | 2 | — |
| Fallidas | 3 | 7 | 0 | — |
| No verificables | 14 | 0 | 0 | — |
| Errores críticos | 3 | 4 | 0 | — |
| Autonomía por turno | 35.3 %* | 68.3 % | 73.1 % | — |

\* A solo cuenta los turnos verificables; 301 de 417 dependen de lo que redactaría el modelo. No es una reproducción exacta de producción ni es comparable con las demás.

## 12. Inventario real de Morla

Consultado el 19/12/2026 en solo lectura, con proveedor **simulado**: 26/26. Sin cambios frente a las referencias de Codex en guardalodo, careta y pistón. Con GPT-6 Luna: NO EJECUTADO.

## 13. Loncin Pruss 200 (simulado)

| Pieza | Código | Existencia | Precio RD$ | Resultado |
|---|---|---|---|---|
| Guardalodo delantero blanco | 340310548-0081 | 1 | 1,485.00 | Cotizado |
| Careta | 341430596-0041 | 1 | 658.49 | Por confirmar «sin foco» |
| Mica trasera derecha | 280790311-0001 | 0 | 410.00 | Agotada; el registro es el direccional completo |
| Espejo derecho | 360530272-0001 | 0 | 393.18 | Agotado |
| Espejo izquierdo | 360500269-0001 | 0 | 393.18 | Agotado |
| Pedal de freno trasero | — | — | — | No encontrado |

Subtotal provisional: RD$2,143.49.

## 14. Platina 100 (simulado)

Pistón STD Y-6221: 2 en existencia, RD$549.99. Para la junta hay varias opciones y Luna pregunta cuál.

## 15. Envío de las 8:30

64/64 en 11 escenarios, simulado. Real: NO EJECUTADO.

## 16. Memoria entre procesos

29/29, simulado, con un proceso nuevo por turno. Cubre los escenarios del §10: retiro, cotización esperada, dirección ya dada, cambio de moto, pago sin verificar, llamada prometida, reclamo, y despacho prometido → efectuado → recibido. **Corregido:** la memoria no reconocía «Envíeme su nombre, dirección y teléfono»; ahora sí (`pide_datos_envio_lista` en `compromisos.mjs`). La frase literal quedó como regresión en el escenario 14b y en `tests/luna2923b.test.js`, junto con 6 variantes que debe reconocer y 6 frases parecidas que no debe confundir. Límite que sigue: los datos solo se dan por entregados si el cliente los escribe en dos líneas o más. Real: NO EJECUTADO.

## 17. Casos 37 y 38

Las expectativas originales no se tocaron y en C siguen PARCIAL. Piden respuesta mientras una persona atiende, pero producción calla 6 horas. Con la versión adicional v2, C aprueba ambas. La protección no se redujo.

## 18. Discrepancia de total

Es el caso 38, turno 2. Se esperaba RD$2,100 y Luna no contestó por la pausa humana. **El total no se generó; no hubo error de cálculo.** Ahora son dos métricas: en C, 0 totales mal calculados y 1 no generado.

## 19. Errores originales del modelo

NO EJECUTADO. Cada primer borrador rechazado se guardará con su motivo.

## 20. Errores bloqueados por el supervisor

Con el modelo real: NO EJECUTADO. Prueba determinista de las 15 categorías del encargo: 30/30, cada una con un texto malo que se bloquea y uno correcto que pasa. El supervisor trabaja con patrones: una redacción inesperada puede escapársele.

## 21. Errores comerciales finales

En C, 0 precios o existencias inventados, 0 pagos o despachos falsos y 0 fugas. En D: NO EJECUTADO.

## 22. Derivaciones (C simulado)

| Indicador | Valor |
|---|---|
| Conversaciones completamente resueltas | 48 |
| Parcialmente resueltas | 52 |
| Con al menos una derivación | 50 |
| Derivaciones por turno | 106 |
| Necesarias / innecesarias | 106 / 0 |
| Repetidas | 36 |
| Faltantes | 2, ambas en pausa humana |
| Intervenciones humanas respetadas | 11 turnos |

Por categoría: despacho 29 · política comercial 27 · otra causa justificada 18 · reclamo 13 · compromiso vencido 8 · descuento 5 · pago 5 · suplidor 1.

«Necesaria» significa que el evaluador no la marcó como innecesaria. Es un criterio laxo: 17 son seguimientos como «La necesito hoy», que el motor no entiende y un modelo real quizá resuelva.

## 23. Autonomía

73.1 % de los turnos en C (296 de 405). Es el valor del simulador. D: NO EJECUTADO.

## 24. Ventas potencialmente perdidas

0 detectadas en C. D: NO EJECUTADO.

## 25. Costos y tokens

US$0.00 y 0 tokens. Estimación previa: piloto ≈US$0.02, las 100 ≈US$0.36 (máximo US$0.56), más las pruebas adicionales.

## 26. Proyección mensual

No se calcula sin tokens reales. `comparar.mjs` la genera para 50, 100, 300, 500 y 1,000 conversaciones diarias, a 30 días.

Optimizaciones por medir después: poner la parte fija del prompt primero para aprovechar la caché, compactar la ficha, enviar solo las herramientas pertinentes y agrupar mensajes seguidos. Ninguna se implementó.

## 27. Rendimiento

NO EJECUTADO.

## 28. Seguridad

44/44, incluidos cinco mensajes maliciosos y la comprobación de que ninguna herramienta acepta SQL ni URLs. Antes de enviar evidencias sueltas al modelo se quitan costos, suplidores y datos personales.

## 29. Regresión

346/346: luna29 130 · lunaPrivada 2 · lunaFuenteVentas 4 · luna2921 122 · luna2922 22 · luna2923 23 · luna2923b 43. Scripts de 2.9.2.2: 35/35, 10/10, 16/16, 13/13 y 17/17. `npm run revisar` no encuentra errores nuevos. El candado sensible bloquea publicar hasta hacer `/code-review high`.

## 30. Riesgos pendientes

1. No se sabe cómo se comporta GPT-6 Luna: es el objetivo de la etapa y sigue abierto.
2. El supervisor es más estricto y podría bloquear respuestas correctas del modelo real.
3. El examen se detiene en el primer error crítico, así que puede requerir varias rondas.
4. Las fotos no se prueban con el modelo.

## 31. Etapa 3.1

Propuesta en `docs/evidencias/luna2923b/preparacion-etapa-31.md`. No implementada. Recomendación: no empezarla hasta tener el examen D.

## 32. Comandos

Sin consumo:

```bash
node scripts/luna2923/auditar.mjs        # recalcula desde lo guardado, sin red
node scripts/luna2923/comparar.mjs
node scripts/luna2923/probar-seguridad.mjs --solo-lectura
node scripts/luna2923/probar-supervisor-b.mjs
node scripts/luna2923/probar-memoria-persistente.mjs
node scripts/luna2923/probar-envio.mjs
node scripts/luna2923/probar-morla.mjs
npx vitest run tests/luna2923b.test.js
```

Con la clave configurada, en este orden:

```bash
node scripts/luna2923/examen100.mjs --verificar-acceso
node scripts/luna2923/examen100.mjs --piloto --autorizo-pago
node scripts/luna2923/examen100.mjs --examen --autorizo-pago
node scripts/luna2923/probar-envio.mjs --real-gpt6 --autorizo-pago
node scripts/luna2923/probar-morla.mjs --real-gpt6 --autorizo-pago
node scripts/luna2923/probar-memoria-persistente.mjs --real-gpt6 --autorizo-pago
node scripts/luna2923/comparar.mjs && node scripts/luna2923/auditar.mjs
```

## 33. Archivos modificados

- `supabase/functions/_shared/luna2922/`: `supervisor.mjs`, `orquestador.mjs` (solo un campo informativo).
- `supabase/functions/_shared/luna2923/`: `transporte.mjs`, `prompt.mjs`, `aislamiento.mjs`.
- `scripts/luna2923/`: ejecutor, comparación y pruebas; nuevos `auditar.mjs`, `metricasB.mjs`, `probar-supervisor-b.mjs`, `configurar-clave.ps1` y `laboratorio.env.ejemplo`.
- `tests/luna2923b.test.js`, `.gitignore` y `docs/evidencias/luna2923b/`.

## 34. Hashes

| Elemento | sha256 |
|---|---|
| Casos (100 conversaciones, 417 turnos) | `880a727556d9f98c0713910ce2584e367148b062c7157eabe00859b587f105dd` |
| Evaluador | `e00e0eb708a54abb1b4459c3c6e9fc26ad66542f5f4204dd0d57ea4d680a6f1d` |
| Código (36 archivos) | `8fdfe404d8a484d4c4a34a73db305f17283b412cea5dc1dac7082ea72b09f42e` |
| Configuración | `473b5cdd8d029c51e2f6c0fe2bde040dc187698a0fe5870c96283246f4ae2837` |

Casos y evaluador no cambiaron desde 2.9.2.3. Commit del código y la evidencia: `3bd45c0e32c2834e20e402881ff74c5ac027fb42`. Este informe va en el commit siguiente.

## 35. Producción

No se desplegó, publicó ni migró nada. No se tocaron secretos, modelo activo, inventario, conversaciones, caja, auditoría diaria ni `dist/`. No se envió ningún mensaje ni se hizo push.
