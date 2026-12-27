# Luna 3.2.3-A — Preferencias, confirmaciones breves y protección de modelos

Para: Codex (auditoría) y el dueño. Base: commit 36150bde9 (3.2.3). Versión nueva: **luna-3.2.3-A**. Producción sin publicar.

## 1. Resumen
Se corrigieron los tres problemas que encontró la auditoría de 3.2.3:
- **Negaciones.** «No quiero uno adaptable» ya no se lee como que acepta adaptar.
- **Respuestas de más.** Un «sí» suelto ya no recibe «el equipo sigue revisando».
- **Modelos.** QX150 ya no se cambia solo por LX150.

El motor no se reconstruyó: se reutilizaron el motor luna29, el orquestador, el supervisor, las intervenciones y el laboratorio.

Resultados:
- H01-A con GPT-6 Luna: **18/18 en la primera corrida** (EX-0186), US$0.0031 oficial.
- Pruebas deterministas: A1–A3 71/71 y A4 6/6 con el inventario real.
- Regresión crítica 3.2.1: 51/51.
- Suites de Luna relacionadas: 949/951. Las 2 que fallan ya fallaban antes de 3.2.3: pantalla de 2923c y «memoria entre procesos» de 2923.

## 2. Causa raíz
1. `leerPreferencia()` buscaba palabras sueltas:
   - «adaptable» o «adaptar» bastaban para marcar que acepta adaptar, aunque llevaran un «no» delante.
   - La lista de negaciones solo tenía «adaptad…».
   - No distinguía otra marca de instalación directa (equivalente) de adaptación física.
   - Guardaba una sola preferencia global, no una por pieza.
2. El control del supervisor «no calla un asunto abierto» obligaba a contestar cuando había un caso abierto. Solo dejaba pasar sin respuesta un acuse o una despedida, pero no un «sí» sin pregunta pendiente. Por eso el orquestador corregía con una «respuesta mínima».
3. El corrector ortográfico de moto.mjs trataba una letra distinta en un código (QX150 → LX150) como un error de ortografía seguro, con confianza 0.85, y lo daba por confirmado.

## 3. Archivos
**Modificados en supabase/functions/_shared:**
- `luna29/alternativas.mjs`: lector por cláusulas, preferencias por pieza.
- `luna29/motor.mjs`: preferencia por pieza, rechazo, ambigüedad, «¿cuál de los dos?» y versión.
- `luna29/moto.mjs`: «código distinto», `modelo_dicho` y `modelo_sugerido`.
- `luna29/estado.mjs`: el modelo que confirmó el cliente no se vuelve a sugerir.
- `luna2922/orquestador.mjs`: pieza tomada de la foto, omisión sin GPT, novedad de preferencia y contradicción visual.
- `luna2922/supervisor.mjs`: exención de una omisión que tiene motivo verificable.
- `luna2922/intervenciones.mjs`: novedad silenciosa.
- `luna2922/contexto.mjs`: modelo dicho frente al del catálogo y `contradiccionVisual`.
- `luna2922/herramientas.mjs`: indicaciones de preferencia y moto para GPT.
- `luna2924/auditoria.mjs` y `luna2924/produccion.mjs`: versión.

**Nuevos:**
- `luna2922/omision.mjs`
- `tests/luna323a.test.js`
- `scripts/luna323a/*`: casos, evaluador, huella, lanzar, exportar, seco, deterministas, estado de producción y auditor.

**Ajustados:**
- `scripts/luna32/casos-gpt32.mjs`: H01-A y los campos nuevos del turno.
- `scripts/luna31/inventario-lectura.mjs`: preferencia y omisión por turno.
- `tests/luna323.test.js` y `tests/luna322a.test.js`: versión.
- `scripts/luna323/auditar.mjs`: acepta la versión 3.2.3-A.
- El paquete del laboratorio.

No se tocaron SQL, la web, crm-agente ni otros módulos.

## 4. Negaciones antes/después
| Frase | 3.2.3 | 3.2.3-A |
|---|---|---|
| No quiero uno adaptable | adaptable | solo_exacta (adaptación = no) |
| No quiero adaptar nada | adaptable | solo_exacta |
| No acepto adaptables | null | solo_exacta |
| No tiene que ser original, pero no quiero modificar nada | adaptable | equivalente_directo (original no, equivalente sí, adaptación no) |
| Quiero el original, pero si no aparece puede ser uno adaptable | solo_exacta | adaptable condicionado (si_no_hay_original) |
| No quiero uno adaptable, pero puede ser de otra marca si le sirve igual | solo_exacta | equivalente_directo |
| Antes te dije que podía ser adaptable, pero mejor búscame el original | adaptable | solo_exacta (lo que contó del pasado no cuenta) |
| No quiero tener que soldar ni cortar nada | null | restricciones sin_soldar y sin_cortar |

Pruebas:
- Las 14 negaciones y las 10 aceptaciones del encargo están en `tests/luna323a.test.js` (A1).
- Mensajes sin preferencia («Necesito el tanque», «Si») devuelven null.
- Dimensiones que se guardan: original, equivalente, adaptación, usado, restricciones y condición, más la etiqueta.
- Lo que se dice de una pieza no pasa a otra pieza de la misma cotización.
- Si el cliente rechaza después de haber aceptado, la búsqueda guardada no se le vuelve a ofrecer.
- Si dice dos cosas contrarias sin resolver, se le pregunta: «¿Te sirve una pieza que haya que adaptar, o solo una que monte sin modificar nada?».

## 5. Confirmaciones breves
`omision.mjs` decide sin GPT. Solo se omite cuando el mensaje **entero** es «sí», «ok», «gracias», 👍 o parecido, no hay ninguna pregunta nuestra pendiente y lo pedido ya está derivado o respondido.

Cada omisión lleva un motivo verificable:
- `confirmacion_sin_pregunta_pendiente`
- `agradecimiento_cierre`
- `mensaje_repetido_sin_novedad`
- `vendedor_atendiendo`

Cuándo no se omite:
- **Cliente dando información nueva.** Estos mensajes siempre van al agente: «Sí, y cuánto cuesta», «Gracias, tienen también los espejos».
- **Pedido, pago o envío.** Nunca se omiten solos: «Sí, envíamelo», «Ya pagué», «Confírmame el envío».
- **«Sí» a una pregunta nuestra.** Se lee contra esa pregunta. «¿Te sirve uno parecido…?» + «sí» acepta y se investiga.

Otros cambios:
- El supervisor ya no exige contestar cuando la omisión trae motivo.
- Si no trae motivo, la sigue bloqueando (está probado).
- Los mensajes seguidos se siguen agrupando.
- El control humano se mantiene: la pausa de 6 se revisa antes que la omisión.

## 6. Protección de modelos
**Códigos de letras y cifras:**
- Si el código tiene una letra distinta al del catálogo (QX150 frente a LX150), ahora queda **por confirmar**.
- La memoria guarda `modelo_dicho` = QX150 y `modelo_sugerido` = LX150. El texto de la moto es el que escribió el cliente.
- Pregunta del motor: «Me indicas QX150. En nuestro catálogo me aparece LX150. ¿Me confirmas cuál de los dos modelos es el tuyo?».
- Si el cliente repite QX150, se guarda como no registrada con `confirmada_cliente`: no se le vuelve a sugerir LX150 y no se cotiza la pieza de la LX150.
- Si dice LX150, esa queda confirmada.
- Un «sí» suelto no dice cuál de los dos; se le pregunta una vez: «¿Es la QX150 o la LX150?».

**Lo que no cambia:**
- Normalización segura: KA150, KA 150, KA-150 y Ka150 se leen como el mismo modelo.
- CG125 y CG150 siguen siendo motos distintas.
- Pruss 200 frente a Pruss 250 queda por confirmar.
- Un error de ortografía en un nombre sin cifras («strker 125») sigue corrigiéndose solo.
- El alias aprobado del diccionario sigue valiendo.

**Verificado contra el inventario real:** se tomaron 47 códigos del catálogo de Morla y a cada uno se le cambió una letra. Ninguno quedó confirmado como el del catálogo (A4).

**Foto contra texto:** `contradiccionVisual` conserva la moto que dijo el cliente y marca la contradicción en la ficha. No reemplaza nada.

## 7. Conversación H01-A
Es una conversación de aceptación basada en un caso real (el tanque de una Haojue KA150), con variantes sintéticas. La foto es una interpretación visual **simulada**: no se usó ninguna foto de clientes.

| # | Cliente | Luna (GPT-6 Luna) |
|---|---|---|
| 1 | Hola, ando buscando un repuesto. | ¿qué repuesto necesitas? … marca y modelo |
| 2 | [foto simulada: tanque rojo] | Ya vi que buscas un tanque de gasolina rojo. ¿Qué marca y modelo es tu moto? |
| 3 | Es para una Haojue KA150. | no encontré el tanque rojo … le paso tu pedido (aviso: inicio) |
| 4 | No quiero uno adaptable. | solo el original o exacto, nada adaptable |
| 5 | Puede ser de otra marca pero que le sirva sin modificar nada. | otra marca solo si está verificada y monta sin modificar |
| 6 | Sí. | (omitido: confirmacion_sin_pregunta_pendiente) |
| 7 | Bueno, si no aparece el original… uno parecido que se le pueda adaptar. | también pueden revisar uno parecido … fotos de soportes y llave (aviso: actualización de alternativas) |
| 8 | Sí. | (omitido: confirmacion_sin_pregunta_pendiente) |
| 9 | No quiero tener que soldar ni cortar nada. | solo opciones que monten sin soldar ni cortar (aviso: actualización de preferencia) |
| 10 | Okey gracias. | (omitido: agradecimiento_cierre) |

Puntos del evaluador congelado: 1–18 PASS. Detalle en `docs/evidencias/luna323a/gpt_h01a.json`.

## 8. Memoria y preferencias por turno
- Turnos 3 a 10: la moto es Haojue KA150 (no registrada, declarada por el cliente).
- Turno 4: solo_exacta (adaptación = no).
- Turno 5: equivalente_directo (equivalente = sí, adaptación = no).
- Turno 7: adaptable condicionado (adaptación = sí, condición si_no_hay_original; se conserva que acepta equivalente).
- Turno 9: se suman las restricciones sin_soldar y sin_cortar.
- Turnos omitidos (6, 8 y 10): el registro del turno no repite la preferencia, pero el estado sí la conserva (ver pendientes).

## 9. Búsquedas
- Turno 3: 7 consultas progresivas de la búsqueda exacta, sin repetir ninguna. Escenario F.
- Turnos 4 y 5: ninguna búsqueda de alternativas, porque el cliente no las había autorizado.
- Turno 7: 3 consultas de alternativas nuevas. Escenarios D, G y H.
- Turno 9: la búsqueda del turno 7 se reutilizó (sin consultas nuevas).
- No hubo lecturas de inventario por las omisiones.

## 10. Alternativas aceptadas y descartadas
- 5 candidatos, todos tanques completos de otras motos, **por revisar** (sin compatibilidad confirmada). Van al vendedor; al cliente no se le dan nombres, códigos ni precios.
- 15 descartados: accesorios (tapón, forro, flota, tanque de aceite) y piezas de otra moto sin verificar.
- No se hicieron alternativas antes de la autorización del turno 7.

## 11. Derivaciones e intervenciones
- Una sola intervención (int-ah5561) y 3 avisos sin duplicar:
  - inicio
  - alternativas
  - preferencia sin soldar ni cortar
- Los cambios de preferencia de los turnos 4 y 5 se guardaron en el caso **sin avisar**, porque todavía no había candidatos que revisar (novedad silenciosa).
- Ninguna promesa de confirmación, compatibilidad ni precio.

## 12. Identificación de exámenes
- **EX-0185:** piloto técnico, 5/5, US$0. Se corrió porque la huella cambió.
- **EX-0186:** H01-A, 18/18.

Corrió una sola vez; no hizo falta repetirlo.

## 13. Modelo
gpt-6-luna en el 100 % de las llamadas.

## 14. Huella
- Paquete del laboratorio: `dc9a7e31808ef1c7…`. Es la misma del examen EX-0186 y del código final; lo comprueba el auditor.
- El caso y el evaluador se congelaron en el commit e2ec92ea4 a las 16:14:32, antes del examen, que empezó a las 16:15:35.

## 15. Llamadas, caché, tokens y costo
| Concepto | Valor |
|---|---|
| Llamadas nuevas | 15 (0 de caché) |
| Tokens de entrada | 47,105 (30,983 cacheados por OpenAI) |
| Tokens de salida | 2,366 |
| Costo oficial | US$0.003105 |
| Costo conservador | US$0.003508 |
| Piloto | US$0 |

- Las pruebas deterministas (A1–A4, regresión, en seco) costaron US$0.
- Presupuesto del laboratorio: US$1.5633 gastados de US$2.00.

## 16. Piloto 25 %
Sin cambios: 25 %, solo WhatsApp, conocimiento_modo activo_en_piloto, 8 conocimientos aprobados y 0 compatibilidades nuevas.

## 17. Seguimientos en simulación
No se activó ninguno. El cron preexistente `crm-seguimientos-automaticos` sigue igual. La auditoría diaria se mantiene a las 59 11 * * *.

## 18. Pendientes (honestos)
- **Preferencia en los turnos omitidos.** La omisión sin GPT no copia `preferencia_detalle` en el registro del turno. El estado la conserva, pero la auditoría de ese turno la muestra vacía. Es de presentación; no se cambió para no alterar la huella probada.
- **Nombre de la pieza en la memoria.** «si no aparece el original» deja «Tanque rojo original» como nombre de la pieza. El texto al cliente lo limpia, pero el nombre guardado no.
- **Vocabulario del lector de preferencias.** Es determinista y cubre el vocabulario del encargo y sus variantes. Frases muy distintas pueden quedar en null; en ese caso decide GPT-6 Luna con la ficha.
- **Pieza tomada de la foto.** Solo se toma con certeza alta y si el cliente no nombró ninguna pieza. Una foto mal interpretada abriría una pieza equivocada, que el cliente puede corregir.
- **Contradicción foto/moto.** Solo se probó con interpretaciones simuladas; necesita que la interpretación visual traiga «moto visible: …».
- **Fallas preexistentes.** Siguen las 2 fallas de tests/luna2923 y luna2923c.

## 19. Publicación y reversión
**No se publicó.** crm-agente sigue en la versión 60 (26/12), con luna-3.2.2-A en producción y 0 decisiones con luna-3.2.3-A. Solo se desplegó `luna-laboratorio`.

**Para publicar** (decisión del dueño): `npm run deploy` y la función crm-agente, con el candado y la revisión.

**Para revertir:** `git revert` de los commits de 3.2.3-A y volver a desplegar el laboratorio. Producción no requiere nada.

## 20. Recomendación
Aprobar 3.2.3-A para producción junto con 3.2.3, que tampoco está publicada, manteniendo el piloto al 25 %. Antes de pasar al 50 %, revisar una semana de decisiones reales con estos indicadores:
- `motivo_omision`
- `preferencia_detalle`
- motos por_confirmar con «código distinto»
