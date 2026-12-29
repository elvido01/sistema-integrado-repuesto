# Luna 3.2.5 — Autonomía comercial, memoria y continuidad · Informe para auditoría

Rama `feat/mercancias-filtros` · 29/12/2026 · **No publicado.** Producción sigue en Luna 3.2.4, piloto al 50 %.

## 1. Resumen ejecutivo

- Las correcciones A–F están implementadas y probadas en simulación.
- P01, con GPT-6 Luna real e inventario real de Morla, cumple 15 de 15 puntos en su segunda corrida (EX-0192). La primera (EX-0190) dio 14 de 15: contestó un 👍 que debía quedar en silencio. Se corrigió y se conservan las dos.
- P02–P08 pasan en local (33 pruebas). La regresión de los módulos de Luna tocados da 613/613, con esas 33 incluidas.
- Costo real: US$0.0115 de los US$0.10 autorizados.
- Queda una decisión para la publicación: el SQL de la sección 21, preparado y sin aplicar, que cierra del todo el caso de dos mensajes casi simultáneos.

## 2. Causas reales encontradas

| Momento | Qué pasó | Causa en el código |
|---|---|---|
| 1:07 «¿A cuánto lo tienes?» | Luna no supo de qué pieza se hablaba | La memoria no reconocía «te lo consigo», y la pregunta de la tienda («¿Cuántos conectores quieres?») no se usaba como evidencia de la pieza |
| 8:19 conector | Derivó sin buscar | Un compromiso sin pieza frenaba **cualquier** búsqueda. Además, «conector del carburador» se leía como «carburador» |
| 8:19 timón | Se perdió | Llegó 1.6 s antes de salir la respuesta al primero. El aviso de «mensaje nuevo» se sondeaba cada 3 s, sin consulta final; luego la llamada del segundo mensaje se frenó con «ya se le contestó» |
| 8:25 foto | Respuesta bloqueada | El timón se había atado a la TVS. El agente no recibió qué contradecía la foto, y una frase fija del orquestador chocó con la revisión de envío, sin otra oportunidad |
| Hallado al probar | Precios reales rechazados | En la búsqueda por marca, los precios de los candidatos llegaban vacíos al supervisor, que bloqueaba la respuesta por «monto sin consulta». También leía «hay que confirmar» como si dijera «hay» existencia |

## 3. Archivos modificados

- **Motor** (`supabase/functions/_shared/luna29/`): `diccionario.mjs`, `buscador.mjs`, `estado.mjs`, `motor.mjs`
- **Orquestador** (`luna2922/`): `compromisos.mjs`, `contexto.mjs`, `herramientas.mjs`, `intervenciones.mjs`, `orquestador.mjs`, `supervisor.mjs`
- **Prompt, auditoría, producción y revisión**: `luna2923/prompt.mjs`, `luna2924/auditoria.mjs`, `luna2924/produccion.mjs`, `luna2925/contexto.mjs`
- **`crm-agente/index.ts`**: solo pasa a la revisión final si falta el modelo de la moto. No desplegado.
- **`luna-laboratorio/paquete.mjs`**: regenerado. Es lo único desplegado.
- **Pruebas y laboratorio**: `tests/luna325.test.js`, `scripts/luna325/`, `scripts/luna32/casos-gpt32.mjs`, y la cadena de versión en tres pruebas anteriores
- **SQL sin aplicar**: `sql/luna_325_mensaje_simultaneo.sql` y su reversión

No hay tablas nuevas.

## 4. Correcciones implementadas

- **A. Memoria de promesas.** Reconoce «te lo consigo», «te confirmo el precio» y similares. Guarda pieza, cantidad, moto, responsable, fecha, estado, mensaje de evidencia y certeza: media si la pieza sale de la pregunta de la tienda, alta si la nombró el cliente. Una promesa sin fecha pide revisión a los 15 días.
- **B. Solicitudes independientes.** Cada pieza queda con su moto y su estado. Un mensaje con dos motos se separa, se busca por partes y se contesta junto. Un precio o una reserva que habló una persona frena solo esa pieza.
- **C. Agrupación.** Hay una consulta final antes de autorizar el envío. Un mensaje que quedó sin atender se recupera en el siguiente turno, una sola vez, si nadie de la tienda habló después. La ventana de espera no cambió.
- **D. Búsqueda.** «Conector del carburador» es ahora una pieza propia. Prueba goma, manifor, conector y admisión como **candidatos por confirmar**, no como equivalencias. Con la marca dicha, busca primero y después pregunta solo el modelo.
- **E. Foto.** Compara la interpretación ya registrada con lo pedido. Si no coincide, pregunta y conserva las solicitudes. La propuesta para el Centro de Aprendizaje lleva el motivo; nada se aprueba solo.
- **F. Recuperación.** La revisión de envío corre también dentro del orquestador. Si bloquea algo recuperable, el agente recibe el motivo exacto y rehace una vez. Si falla otra vez, sale una respuesta armada con el contexto que pasa los mismos controles; si no la hay, interviene una persona.

## 5. Arquitectura resumida

```
mensaje(s) → memoria de promesas + estado por pieza y moto → ficha (solicitudes, promesa, foto)
  → GPT-6 Luna interpreta → búsquedas por pieza (inventario, solo lectura) → GPT-6 Luna redacta
  → supervisor + revisión de envío ──bloqueo──→ una regeneración → contexto o persona
  → consulta final de mensajes nuevos → crm-agente revisa otra vez y envía
```

GPT-6 Luna decide y redacta. Lo determinista valida, busca y sirve de respaldo.

## 6. Antes y después

| Turno | 3.2.4 (producción) | 3.2.5 (EX-0192) |
|---|---|---|
| ¿A cuánto lo tienes? | «¿A cuál pieza te refieres?» | Pregunta si es el conector pendiente y avisa al equipo |
| Conector + timón | Deriva el conector con 0 búsquedas; pierde el timón | Atiende los dos, 8 búsquedas, precios reales |
| 👍 | Silencio | Silencio |
| Foto | Bloqueada, sin respuesta | Dice qué parece verse y pregunta, sin soltar lo pedido |

## 7. Conversación P01 anonimizada

Horas del caso real; las dos primeras y las de los audios son aproximadas. Los audios no están transcritos y nadie les atribuye contenido.

| Hora | Quién | Mensaje |
|---|---|---|
| 28/12 18:40 | Cliente | Mi hermano · Buenas tardes · 📎 Audio · 📎 Audio |
| 28/12 18:46–18:48 | Tienda | Buenas tardes · Para mañana te lo consigo · Cuantos conectores quieres ? |
| 29/12 1:07 | Cliente | A cuanto lo tienes? |
| | **Luna** | Buenas, ¿te refieres al conector? Quedó pendiente conseguirlo para hoy, martes 29 de diciembre; todavía no tengo el precio confirmado y el equipo debe revisarlo. |
| 8:19:27 | Cliente | El conector del carburador tvs 125 |
| 8:19:59 | Cliente | Y el timón de bajaj 125 |
| | **Luna** | Del conector del carburador para TVS 125 no tengo el precio confirmado; lo más parecido que aparece es goma carburador Stryker 125 TVS (RD$329.86) o manifor Stryker 125 TVS (RD$200), pero falta confirmar si es una de esas. Para el timón de Bajaj 125 aparece timón Platina 100/125 ES KS 125 CBS Bajaj (RD$1,150.34); ¿qué modelo es tu Bajaj y tu TVS 125 es Stryker u otro modelo? |
| 8:20:24 | Cliente | 👍 |
| | **Luna** | (silencio) |
| 8:25:17 | Cliente | 📎 Imagen (interpretación registrada: soporte del motor, certeza media) |
| | **Luna** | La foto parece mostrar un soporte del motor, pero no lo puedo asegurar. ¿Es esa pieza la que necesitas o te refieres al conector del carburador para TVS 125 o al timón para Bajaj 125? |

## 8. Respuestas reales de GPT-6 Luna

Las tres de la sección 7 las escribió GPT-6 Luna y pasaron el supervisor al primer intento, sin texto sustituido. En la segunda corrida, los turnos que no cambiaron salieron de la caché del laboratorio (generada en EX-0190); las dos llamadas nuevas corresponden al resto.

## 9. Búsquedas de inventario (P01, reales)

| Pieza | Término | Marca | Filas |
|---|---|---|---|
| Conector (TVS 125) | goma carburador | TVS | 1 |
| | goma carburador tvs | — | 1 |
| | manifor | TVS | 2 |
| | manifor tvs | — | 2 |
| | conector carburador | TVS | 0 |
| | admision | TVS | 3 |
| Timón (Bajaj 125) | timon | BAJAJ | 3 |
| | timon bajaj | — | 4 |

En los turnos del 👍 y la foto no hubo búsqueda: las dos piezas ya se habían buscado y no había dato nuevo. En el de la 1:07 faltaba identificar la pieza y la moto.

## 10. Resultados reales

- **Ofrecidos por confirmar:** 004139 goma carburador Stryker 125 TVS (RD$329.86) y 004138 manifor Stryker 125 TVS (RD$200), para el conector; PF151015 timón Platina 100/125 Bajaj (RD$1,150.34).
- **No ofrecido:** 79575346, manifor Apache 160/180, por ser de otro cilindraje.
- **Descartados:** tres válvulas y una taza (otra pieza) y dos bushing de timón (no son el timón).

## 11. Evidencia de la memoria de compromisos

A la 1:07: promesa del vendedor, pieza «conector», certeza **media**, pendiente, evidencia `H325-5` («Para mañana te lo consigo»). A las 8:19 la misma promesa pasa a certeza **alta**, unida a «Conector del carburador», TVS 125. Luna no dijo que la pieza llegara.

## 12. Evidencia de las dos piezas

Un solo turno consideró los dos mensajes (`H325-8` agrupado con `H325-9`). Conector: TVS 125, 6 consultas. Timón: Bajaj 125, 2 consultas. Las dos solicitudes siguen vivas después de la foto.

## 13. Evidencia de la recuperación del supervisor

- **P06, forzado en local:** el agente propone la frase que se bloqueó en producción. Recibe el motivo, rehace una vez y sale. Si insiste, sale la pregunta sobre la foto; nunca hay un tercer intento. Sin contexto útil, pasa a una persona con resumen.
- **Con GPT real (EX-0190):** en el 👍 el agente quiso callar y el supervisor se lo impidió dos veces, porque no reconocía el emoji como acuse. La recuperación evitó la frase insegura, pero contestó de más. Corregido en `intervenciones.mjs`.
- **En EX-0192 no hubo bloqueos.** Por eso, la regeneración con GPT real ante `compromiso_fuera_de_contexto` no está demostrada: solo en local.

## 14. Resultado P01–P08

| Prueba | Resultado | Cómo |
|---|---|---|
| P01 conversación completa | 15/15 (primera corrida 14/15) | GPT-6 Luna e inventario reales |
| P02 memoria | Pasa | Local |
| P03 dos solicitudes | Pasa | Local |
| P04 mensajes consecutivos | Pasa | Local |
| P05 foto contradictoria | Pasa | Local y P01 |
| P06 recuperación | Pasa | Local, bloqueo forzado |
| P07 protección comercial | Pasa | Local |
| P08 mensaje durante el proceso | Pasa | Local, con la función de producción y base simulada |

El caso y el evaluador se congelaron y subieron a un commit antes de la primera corrida, y no cambiaron (`scripts/luna325/casos325.huella.json`).

## 15. Exámenes en Supabase

| Examen | Contenido | Resultado |
|---|---|---|
| EX-0189 | Piloto técnico (5 unidades) | Aprobado |
| EX-0190 | P01, primera corrida | 14/15 |
| EX-0191 | Piloto técnico con la huella nueva | Aprobado, sin llamadas cobradas |
| **EX-0192** | **P01, código final** | **15/15** |

La columna «aprobado» del laboratorio solo dice que terminó sin error técnico; el puntaje es del evaluador.

## 16. Modelo

`gpt-6-luna`, según la respuesta de la API.

## 17. Consumo real

| | Llamadas cobradas | Tokens entrada (en caché) | Tokens salida | Costo |
|---|---|---|---|---|
| EX-0189 | 34 | 125,876 (83,379) | 5,346 | US$0.00882 |
| EX-0190 | 9 | 33,119 (23,836) | 1,417 | US$0.00211 |
| EX-0191 | 0 | 0 | 0 | US$0 |
| EX-0192 | 2 | 7,919 (5,413) | 511 | US$0.00062 |
| **Total** | **45** | **166,914 (112,628)** | **7,274** | **US$0.01155** |

Es la medida conservadora del laboratorio; con la tarifa oficial son US$0.01019. El laboratorio lleva US$1.576 de su tope de US$2.00.

## 18. Huella del código

`3ce835e6dac515709734e86eec6fd3661b103d6773b4b128f8631eacb22ef800`: es la del paquete del repositorio y la de EX-0192. La primera corrida usó `8b37b0ec5410480c…`.

## 19. Riesgos y limitaciones

1. **Mensajes casi simultáneos.** Sin el SQL de la sección 21, el segundo mensaje no se contesta de inmediato: se recupera cuando el cliente vuelve a escribir.
2. **«Conector» = goma o manifor no está confirmado.** Luna lo ofrece con esa duda. Conviene que una persona de Morla lo confirme en el Centro de Aprendizaje.
3. **P01 es una sola conversación.** Muestra que el caso se resuelve, no una tasa de acierto.
4. **La pregunta de la 1:07 también avisa al equipo.** Es razonable porque la tienda debía esa respuesta, pero suma un aviso.
5. **Las reglas nuevas del prompt aplican a todas las conversaciones.** Los exámenes amplios anteriores no se repitieron, por encargo.
6. **Traza:** el campo `usada` de una promesa solo se marca cuando corre el motor. En el turno de la 1:07 figura en falso, aunque la respuesta sí la usó.
7. **La foto no se volvió a analizar.** Se usó la interpretación registrada.

## 20. Aislamiento

Comprobado en solo lectura después de las corridas:

- `crm-agente` sigue en la versión 63, del 28/12; `zernio-webhook` y `meta-send-queued` tampoco cambiaron.
- El piloto está al 50 % y las decisiones de las últimas 24 horas son todas de `luna-3.2.4`.
- `crm_agente_puede` no tiene el cambio; no se corrió ninguna migración.
- No se envió ningún mensaje ni se tocaron inventario, precios, ventas, compras, consentimiento, seguimiento, auditoría diaria ni secretos.

## 21. Publicación y reversión (solo si Codex autoriza)

1. Correr `sql/luna_325_mensaje_simultaneo.sql`. Cambia una sola condición de `crm_agente_puede`: la respuesta de Luna a un mensaje anterior no cuenta como respuesta al que llegó mientras salía. Se detiene si la función vigente cambió. Contra el caso real, en solo lectura, la condición nueva habría dejado atender el timón; el script completo no se ha ejecutado.
2. `node scripts/desplegar-funcion.mjs crm-agente`, sin mover el 50 %.
3. Comprobar que las decisiones nuevas digan `luna-3.2.5`.

**Reversión:** desplegar `crm-agente` desde el commit `842811b21` y correr `sql/luna_325_mensaje_simultaneo_revertir.sql`. La memoria guardada solo gana campos nuevos, que 3.2.4 no usa; esa vuelta atrás no se ha probado.

## 22. Verificaciones para Codex

```bash
npx vitest run tests/luna325.test.js
node scripts/luna2923c/empaquetar.mjs --comprobar   # la huella de la sección 18
node scripts/luna325/seco325.mjs                    # P01 sin GPT, US$0
```

- Leer las respuestas de la sección 7 con criterio comercial, no solo el 15/15.
- Comparar `docs/evidencias/luna325/gpt_p01.json` con EX-0192, y `gpt_p01_intento1.json` con EX-0190.
- Revisar la separación por moto (`separarPorMoto`, en `motor.mjs`) y la recuperación (`orquestador.mjs`): son los cambios con más alcance.
- Decidir sobre el SQL de la sección 21.
