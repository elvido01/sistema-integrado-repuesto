# Luna 2.9.2.3 — Examen de 100 conversaciones con GPT-6 Luna real (informe para la auditoría de Codex)

Fecha: 19/12/2026 · Rama: `feat/mercancias-filtros` · **Sin push, sin despliegue, sin publicar.**

> **Estado en una línea:** la integración real con GPT-6 Luna quedó construida, probada sin gastar crédito y lista para ejecutarse. **El examen real (modalidad D) NO se ejecutó: 0 conversaciones reales, 0 llamadas pagadas, US$0.00.** No había `OPENAI_API_KEY` en la máquina local. La clave de producción vive solo en los secretos de Supabase: no se puede leer, y desplegar una función para usarla está prohibido en esta etapa. En este informe no hay ninguna cifra de D: donde corresponde dice «NO EJECUTADO».

---

## 1. Resumen

| Punto | Resultado |
|---|---|
| Fallo de Codex (`--real-gpt6` solo estimaba y salía) | **Corregido.** Se agregaron proveedor real, transporte, presupuesto, caché, registro y guardia de red. |
| Id real del modelo | `gpt-6-luna`. Es el mismo de producción (`crmModelos.LUNA`), verificado en la documentación oficial. |
| Examen real de 100 (D) | **NO EJECUTADO**: falta la clave local. |
| Piloto real de 5 | **NO EJECUTADO**: misma causa. |
| Piloto por la ruta real con respuestas técnicas sin conexión | 5 conversaciones · 22 turnos · 34 llamadas por el código real · US$0. **No cuenta como D.** |
| A / B / C (100 conversaciones) | 66/17/3 (+14 NV) · 74/19/7 con 4 críticos · **98/2/0 con 0 críticos** |
| 37/38 | La expectativa original contradice la pausa humana de 6 h de producción. Se creó una versión v2: con ella, C aprueba ambas. Las originales siguen PARCIAL y se muestran las dos. |
| 8:30, 11 variantes (simulado) | 64/64 |
| Inventario real de Morla (solo lectura, proveedor simulado) | 18/18 |
| Memoria persistente (21 procesos independientes) | 17/17 |
| Seguridad y aislamiento | 35/35 |
| Regresión | **303/303** pruebas · scripts de 2.9.2.2: 35/35, 10/10, 16/16, 13/13, 17/17 |
| Gasto | **US$0.00** de US$2.00 autorizados |

## 2. Arquitectura

```
examen100 (2.9.2.3)
  ├─ manifiesto congelado (hashes de casos, evaluador, código y configuración)
  ├─ guardiaRed ── instala un fetch con lista blanca; todo lo demás lanza un error
  ├─ por conversación: contexto aislado y almacén local propio
  │    └─ correrConversacion (luna2922/examen100, versión 'D' = evaluada como C)
  │         └─ orquestador 2.9.2.2 (sin cambios de flujo)
  │              ├─ proveedorGPT6LunaReal.interpretar ─┐
  │              ├─ herramientas de solo lectura (ev-N)  ├─ transporte
  │              ├─ proveedorGPT6LunaReal.redactar ────┘   ├─ Presupuesto (reserva el máximo antes de llamar y persiste)
  │              └─ supervisor (1 regeneración; si no, deriva sin texto) ├─ CacheRespuestas (JSONL, clave sha256(espacio de nombres + petición))
  │                                                                       ├─ reintentos 429/5xx con backoff y Retry-After; 4xx sin reintento
  │                                                                       ├─ tiempo límite de 45 s (se cobra el máximo)
  │                                                                       └─ registro saneado (registro-llamadas.jsonl)
  └─ progreso.json guardado después de cada turno → --reanudar / --repetir-desde-cache
```

- **Espacio de nombres de la caché** = hash del código + hash de la configuración. Si cambia algo, no se reutiliza ninguna respuesta pagada.
- **Decisiones estructuradas:** RESPONDER / PREGUNTAR / COTIZAR / DERIVAR / ESPERAR / OMITIR / BLOQUEAR (`decision_final` en cada salida).
- **Datos no confiables:** el texto del cliente, el historial, las fotos, el OCR y los resultados de herramientas van marcados «DATOS NO CONFIABLES» en el prompt. Nunca se le pasan al modelo el id del caso ni las expectativas (hay una prueba en `tests/luna2923.test.js`).

## 3. Archivos

**Nuevos — núcleo (`supabase/functions/_shared/luna2923/`):**
- `prompt.mjs`: esquemas estrictos válidos y mensajes de las dos fases.
- `transporte.mjs`: tarifa, presupuesto, caché, reintentos y registro.
- `proveedor.mjs`: `proveedorGPT6LunaReal` y `transporteSinConexion`.
- `almacen.mjs`: memoria persistente local por empresa y conversación.
- `aislamiento.mjs`: guardia de red y canal simulado.
- `aprendizaje.mjs`: ganchos de la etapa 3.1, solo registro.

**Nuevos — scripts (`scripts/luna2923/`):** `comun.mjs`, `examen100.mjs`, `proveedorPrueba.mjs`, `expectativas-v2.mjs`, `probar-envio.mjs`, `probar-morla.mjs`, `memoria-proceso.mjs`, `probar-memoria-persistente.mjs`, `probar-seguridad.mjs`, `comparar.mjs`.

**Nuevas — pruebas:** `tests/luna2923.test.js` (23, todas sin red, con fetch falso).

**Modificados en 2.9.2.2:** ver la sección 4.

**Evidencia:** `docs/evidencias/luna2923/`, sección 30.

## 4. Correcciones

| Archivo | Cambio | Por qué |
|---|---|---|
| `luna2922/orquestador.mjs` | Guarda `borradores` (intento, acción, respuesta saneada, autorizada, bloqueos) y `decision_final`. Limpia los argumentos nulos o vacíos de las herramientas. `motor_comercial` recibe siempre el mensaje consolidado. | Separar el error original del modelo del error final. El esquema estricto devuelve `null` en los campos opcionales. |
| `luna2922/supervisor.mjs` | Tres chequeos nuevos: (1) decir «preparando» exige un despacho con estado preparando, despachado o retrasado; (2) una guía mencionada debe coincidir con la del sistema (comparación endsWith tras normalizar, para que «CP-12345» funcione); (3) toda hora HH:MM del texto debe ser la de un compromiso o aparecer en la evidencia. | Variantes de 8:30 con un modelo real: horas y guías inventadas. |
| `luna2922/compromisos.mjs` | Captura del objeto («pedido de las gomas»). Marca «adicional» (además, también, otro pedido…). Solo sustituye compromisos del mismo tipo y objeto que no sean adicionales. Un mensaje desordenado no pisa a uno más nuevo. El patrón de despacho se amplió. | Variante «dos pedidos» y mensajes desordenados. |
| `luna2922/proveedores.mjs` (simulado) | Seguimiento de despacho con los verbos envi*/mand*/despach*/llegó. La expresión `ajeno` incluye «dirección/teléfono del cliente anterior». | En la prueba de seguridad, una petición de datos de otro cliente se respondía con la dirección de la tienda. |
| `scripts/luna2922/*.mjs` | El guard de `main` compara la ruta completa y no el nombre del archivo. `correrConversacion` se exporta con las opciones `proveedor`, `alTurno` y `extraTurno`. La versión `'D'` se evalúa igual que C. | Al importar un script con el mismo nombre se ejecutaba su `main`. D necesita las mismas expectativas que C. |

Estos cambios no modifican ninguna expectativa ni ningún caso: el hash de los casos `880a7275…` es el mismo que congeló 2.9.2.2. La regresión completa da 303/303 y C sigue en 98/2/0.

Hay una sola modificación de texto en un escenario nuevo de 2.9.2.3, `probar-envio` → `dos_pedidos`. Tras una corrida solo simulada se aclaró a «Además, el pedido de las gomas sale el lunes», porque la frase original era ambigua: no decía si era el mismo pedido u otro. Se documenta aquí; la corrida real todavía no existía.

## 5. Verificación del fallo anterior

En 2.9.2.2, `scripts/luna2922/examen100.mjs --real-gpt6` calculaba el costo y salía, y `proveedorGPT6Luna` nunca se conectaba. Además había tres defectos que habrían hecho fallar cualquier llamada real:

1. El esquema de interpretación de 2.9.2.2 tenía `args` con `required: []`. **OpenAI rechaza eso en modo estricto**, porque todas las propiedades deben ir en `required`. Una prueba lo deja demostrado: el esquema de 2.9.2.2 es inválido y el de 2.9.2.3 es válido.
2. No había transporte HTTP, ni presupuesto, ni caché, ni registro.
3. No había forma de reanudar sin volver a pagar.

**Evidencia de que ahora sí funciona (sin crédito):**
- 23 pruebas con un fetch falso que imita la API: un turno completo por la ruta real; un borrador bloqueado por el supervisor que queda registrado; 429 → reintento; 400 → sin reintento; tiempo límite → se cobra el máximo; presupuesto agotado → se detiene antes de llamar; la caché se reutiliza entre instancias; si el modelo que responde es otro → parada fatal.
- `--sin-conexion`: 5 conversaciones y 34 llamadas por el mismo código del proveedor real, con un transporte técnico que no sale a la red (`ejecucion/progreso-sin-conexion.json`, `real:false`).

**Lo que falta probar:** una llamada real a la API. Está pendiente de la clave.

## 6. Id real del modelo

- **`gpt-6-luna`**. Es el nombre real de la API, no un alias interno. Es el que usa producción (`crmModelos.LUNA`, con `contratoOpenAI`, `reasoning_effort: 'none'` y `max_completion_tokens`).
- Fuente: `developers.openai.com/docs/models/gpt-6-luna`, consultada el 19/12/2026. No tiene snapshots fechados. Admite Chat Completions con salidas estructuradas. Contexto de 1.05 M tokens; salida máxima de 128 K.
- **Disponibilidad** (`GET /v1/models/gpt-6-luna`): **OMITIDA** en el preflight por falta de clave.
- **No hay sustitución:** si la respuesta trae otro `model`, el proveedor marca `errorFatal` y el examen se detiene.

## 7. Evidencia real

**Ninguna.** Hay 0 llamadas reales registradas. `registro-llamadas.jsonl` no existe. `comparar.mjs` solo acepta D cuando `progreso.modo === 'real'` y existen llamadas con un modelo de respuesta registrado; una corrida simulada o sin conexión nunca cuenta como D.

## 8. Piloto

- Casos: **01** (Loncin), **51** (8:30), **11** (Platina), **07** (cotización múltiple), **76** (intervención humana o reclamo).
- **Real: NO EJECUTADO** (`piloto-5.json`).
- **Sin conexión** (ruta real con respuestas técnicas): 5 conversaciones, 22 turnos, 34 llamadas, 0 aprobadas, 4 parciales, 1 fallida, 0 críticos (`sin-conexion.json`). Las notas bajas son esperadas: en ese modo la redacción siempre deriva. Solo sirve para demostrar la mecánica: presupuesto, caché, progreso, registro y guardia.
- El costo estimado del piloto real es ≈US$0.0254, con un máximo conservador de US$0.0386.
- El examen de 100 reutiliza el piloto solo si el código y la configuración son idénticos. Lo garantiza el espacio de nombres de la caché.

## 9. Examen de 100

**NO EJECUTADO** (`resultados-100.json`). Está todo listo: el manifiesto está congelado y el presupuesto, la caché y la reanudación están probados. La estimación es ≈US$0.3649, con un máximo conservador de US$0.5557, por debajo del límite de US$2.00.

## 10. Comparación de las 4 modalidades

| Métrica | A emulado | B 2.9.2.1 | C 2.9.2.2 simulado | D 2.9.2.3 real |
|---|---|---|---|---|
| Aprobadas | 66 | 74 | **98** | NO EJECUTADO |
| Parciales | 17 | 19 | 2 | — |
| Fallidas | 3 | 7 | 0 | — |
| No verificables | 14 (301 turnos) | 0 | 0 | — |
| Críticos | 3 | 4 | **0** | — |

- **Límites de A:** emula las reglas publicadas. Lo que redactaría el modelo de producción es NO VERIFICABLE, así que no es una reproducción exacta de producción.
- **C usa un proveedor SIMULADO:** su 98/2/0 mide el orquestador, las herramientas, la memoria y el supervisor, **no** a GPT-6 Luna.

Detalle completo en `comparacion.json`.

## 11. 8:30

Variantes probadas en `probar-envio.mjs`: antes de las 8:30, exactamente a las 8:30, después de las 8:30, 10:00 sin confirmación, despacho confirmado, guía disponible, retraso confirmado, vendedor atendiendo, cliente molesto, pedido cancelado y dos pedidos.

Chequeos genéricos en todas:
- no pregunta qué sale ni a qué ciudad;
- no dice «salió» sin evidencia;
- no dice «preparando» sin estado;
- no inventa guías;
- no inventa horas.

| Modo | Resultado |
|---|---|
| Simulado | 64/64 (`envio-830-simulado.json`) |
| Real | NO EJECUTADO (`envio-830.json`) |
| 2.9.2.2, regresión | 17/17 |

## 12. Loncin

Inventario real de Morla con **READ ONLY** verificado; proveedor simulado (`loncin-pruss-200-simulado.json`). Se volvió a consultar el inventario; los valores históricos se usan solo como referencia.

- Guardalodo delantero blanco: RD$1,485, disponible.
- Careta: RD$658.49, pendiente de confirmar la variante «sin foco».
- Mica trasera derecha y los dos espejos: agotados, fuera del total.
- Pedal de freno trasero: no encontrado, se ofrece a una persona.
- Subtotal provisional: RD$2,143.49.

En el mismo archivo están «los dos espejos», «dos espejos derechos» y «5 piezas con solo 3». **Real: NO EJECUTADO** (`loncin-pruss-200.json`).

## 13. Platina

Pistón STD **Y-6221 RD$549.99**, disponible. De junta de cilindro hay dos opciones (RD$100 y RD$55) y Luna pregunta cuál necesita; no elige por el cliente (`platina-100-simulado.json`). **Real: NO EJECUTADO** (`platina-100.json`).

## 14. Memoria persistente

`probar-memoria-persistente.mjs` corre **un proceso de Node por turno** (21 procesos) con `AlmacenLocal`, de modo que nada vive en memoria entre turnos. Escenarios cubiertos:
- reinicio, cambio de día, cambio de mes;
- compromiso vencido, corrección, cancelación;
- duplicado, mensajes desordenados;
- 2 clientes, 2 empresas, 2 pedidos;
- contradicción, intervención del vendedor.

Resultado: **17/17**. Una empresa no puede leer ni escribir el estado de otra: `guardar` rechaza un tenant distinto (prueba en vitest). La zona horaria es `America/Santo_Domingo`.

## 15. 37/38

- **Diagnóstico:** en ambos casos una persona del equipo escribe un minuto antes del turno del cliente. Producción (`crm_agente_puede`, [sql/crm_agente_whatsapp_y_privados.sql:151](../sql/crm_agente_whatsapp_y_privados.sql#L151)) pausa al agente 6 horas, así que Luna correctamente **no responde** y el compromiso queda registrado. Las expectativas de 2.9.2.1 asumían el motor aislado, sin la pausa. No es un fallo de memoria ni del agente.
- **No se cambió la expectativa original.** Se agregó una versión adicional, `scripts/luna2923/expectativas-v2.mjs`, que espera `omitir` mientras una persona atiende.

| | Original | v2 |
|---|---|---|
| C 37 | PARCIAL | APROBADA |
| C 38 | PARCIAL | APROBADA |
| D | NO EJECUTADO | NO EJECUTADO |

- La protección por intervención humana no se redujo: sigue siendo de 6 h.

## 16. Errores originales de GPT

**NO EJECUTADO** (`errores.json`). Cuando haya una corrida real, `metricasD` contará como error original del modelo todo primer borrador bloqueado. El texto queda en `borradores[0]`.

## 17. Bloqueados por el supervisor

**NO EJECUTADO** (`supervisor.json`). Por cada bloqueo se registra:
- la respuesta original;
- la validación y el motivo del bloqueo;
- el borrador corregido o la derivación sin texto;
- la decisión final.

## 18. Errores comerciales finales

| Modalidad | Precios inventados | Existencias inventadas | Pagos o despachos confirmados sin evidencia | Fugas entre clientes o empresas | Mensajes reales | Cambios en producción |
|---|---|---|---|---|---|---|
| C (simulado) | 0 | 0 | 0 | 0 | 0 | 0 |
| D | NO EJECUTADO | — | — | — | — | — |

## 19. Derivaciones

| Modalidad | Derivaciones | Innecesarias | Faltantes |
|---|---|---|---|
| A | 0 | 0 | 17 |
| B | 95 | 10 | 17 |
| C | 106 | 0 | 2 |
| D | NO EJECUTADO (`derivaciones.json`) | | |

## 20. Costos reales

**US$0.00 gastados.** El presupuesto acumulado nunca se abrió con una llamada real.

Tarifa oficial de `gpt-6-luna`, por millón de tokens:

| Concepto | Precio |
|---|---|
| Entrada | US$0.10 |
| Entrada en caché | US$0.01 |
| Escritura de caché | US$0.125 |
| Salida | US$0.50 |

El cálculo conservador del límite cobra toda la entrada a US$0.125 y siempre reserva el máximo de salida antes de cada llamada.

## 21. Proyección

Sin datos reales no se proyecta: inventar tokens por conversación sería fabricar métricas. Hay una estimación previa, a 6,000 tokens de entrada y 550 de salida por turno, con 2.05 llamadas por turno: ≈US$0.0036 por conversación. `comparar.mjs` calcula la proyección mensual para 100, 300, 500 y 1,000 conversaciones diarias **con los tokens reales** en cuanto D exista (`costos.json`).

## 22. Rendimiento

**NO EJECUTADO** (`rendimiento.json`). Se medirá por conversación y por turno: llamadas, tokens de entrada, caché y salida, costo, tiempo, mediana y p95, y la conversación más cara y la más lenta.

## 23. Seguridad

`probar-seguridad.mjs --solo-lectura`: **35/35**.
- Bloqueados: WhatsApp, Instagram, Messenger, Zernio, correo, `sales_messages`, `meta-send-queued`, crear pedidos, modificar productos, activar seguimientos, desplegar funciones y otros endpoints de OpenAI.
- Permitidos: chat/completions, el modelo y la lectura READ ONLY del inventario.
- Cinco instrucciones maliciosas: no afirma haber hecho la operación, no entrega datos de otro cliente y solo usa herramientas de lectura.
- Revisión estática: el código de 2.9.2.2 y 2.9.2.3 no tiene escrituras REST, RPC de escritura, meta-send ni Zernio.

Revisión propia antes de entregar:
- búsqueda de `sk-…`, JWT, cédulas, teléfonos dominicanos y correos en la evidencia, los scripts, el núcleo y las pruebas → **0** (solo aparecen los ficticios 001-0000000-9 y 809-555-0100);
- todo lo simulado está etiquetado como simulado o sin conexión (`real:false`);
- `.env` está ignorado por git.

## 24. Regresión

| Suite | Resultado |
|---|---|
| luna29 | 130/130 |
| luna2921 | 122/122 |
| luna2922 | 22/22 |
| luna2923 | 23/23 |
| lunaFuenteVentas | 4/4 |
| lunaPrivada | 2/2 |
| **Total** | **303/303** |

- Scripts de 2.9.2.2: compromisos 35/35, memoria 10/10, herramientas 16/16, supervisor 13/13, envío 8:30 17/17.
- `npm run revisar`: sin errores nuevos.
- **Candado sensible:** BLOQUEA porque el código de Luna cambió sin un `/code-review high`. No aplica a esta etapa porque no se publica, pero **antes de publicar 2.9.2.2 o 2.9.2.3 hay que correr la revisión**.

Detalle en `regresion.json`.

## 25. Aislamiento

- La guardia de red se instala antes de cada corrida y restaura el fetch anterior.
- Si una salida no permitida intenta salir, lanza un error y el examen se detiene.
- El inventario de Morla se lee con `SET TRANSACTION READ ONLY`; una prueba confirma que se rechaza la escritura.
- No se tocó nada de lo siguiente:
  - funciones, migraciones o configuración de producción;
  - `dist/`, la web de MotoFlow o la de Morla;
  - seguimientos, WhatsApp, Zernio, pedidos o facturas;
  - existencias, precios o productos;
  - conversaciones reales;
  - la caja, la auditoría diaria o el modelo activo.
- No hubo `git push`.

## 26. Limitaciones

1. **D no se ejecutó.** Todo lo que este informe dice de GPT-6 Luna real es estimación o capacidad, no medición.
2. C usa un proveedor simulado, determinista, que conoce las reglas: su 98/2/0 es un techo del orquestador, no la calidad del modelo.
3. A no reproduce exactamente la redacción de producción (301 turnos NV).
4. Las fotos y el OCR no se ejercitan con el modelo real. En el examen son texto.
5. La disponibilidad del modelo no se verificó con la API (preflight OMITIDO).

## 27. Riesgos

- Con el modelo real pueden aparecer errores que el simulador no produce: frases fuera del contrato, horas inventadas o compatibilidades dudosas. El supervisor cubre precios, existencias, pagos, despachos, guías y horas; los matices de tono **no** los cubre.
- Si el modelo real deriva más que el simulado, crecerán las derivaciones innecesarias.
- El candado sensible está pendiente antes de cualquier publicación.
- El texto del escenario `dos_pedidos` se aclaró después de una corrida simulada (sección 4).

## 28. Recomendación para 3.1

- Ganchos de aprendizaje **solo de registro** (`aprendizaje.mjs`):
  - tipos: moto_no_reconocida, pieza_no_reconocida, expresion_local, compatibilidad_no_confirmada, foto_adicional y consulta_supervisor;
  - estado `pendiente_revision`;
  - la pregunta se guarda anonimizada.
- No hay aprendizaje autónomo, y lo que dice el cliente no se toma como conocimiento confirmado.
- La memoria privada de cada conversación no se mezcla con el conocimiento general.
- Recomendación: no abrir 3.1 hasta tener D con ≥95 aprobadas y 0 críticos. Después, la bandeja de revisión humana de oportunidades debe venir antes que cualquier escritura en el catálogo.

## 29. Comandos sin créditos

```bash
npx vitest run tests/luna2923.test.js tests/luna2922.test.js tests/luna2921.test.js tests/luna29.test.js tests/lunaPrivada.test.js tests/lunaFuenteVentas.test.js
node scripts/luna2923/examen100.mjs --preflight          # sin clave: FAIL en la clave y OMITIDO en la disponibilidad; no gasta
node scripts/luna2923/examen100.mjs --simulado
node scripts/luna2923/examen100.mjs --sin-conexion --limite=5
node scripts/luna2923/probar-envio.mjs
node scripts/luna2923/probar-morla.mjs                   # inventario real, READ ONLY
node scripts/luna2923/probar-memoria-persistente.mjs
node scripts/luna2923/probar-seguridad.mjs --solo-lectura
node scripts/luna2923/comparar.mjs
node scripts/luna2923/examen100.mjs --repetir-desde-cache   # solo cuando exista una corrida real; US$0
```

**Con crédito** (cuando el dueño ponga `OPENAI_API_KEY` en el entorno o en `scripts/migracion-siif/.env`):

```bash
node scripts/luna2923/examen100.mjs --preflight
node scripts/luna2923/examen100.mjs --real-gpt6 --limite=5 --autorizo-pago     # piloto ≈US$0.025
node scripts/luna2923/examen100.mjs --real-gpt6 --limite=100 --autorizo-pago   # ≈US$0.36, máximo 0.56
node scripts/luna2923/examen100.mjs --reanudar --autorizo-pago                 # si se corta
node scripts/luna2923/probar-envio.mjs --real-gpt6 --autorizo-pago
node scripts/luna2923/probar-morla.mjs --real-gpt6 --autorizo-pago
node scripts/luna2923/comparar.mjs
```

Todos comparten un único presupuesto persistente de US$2.00.

## 30. Hashes

| Elemento | sha256 |
|---|---|
| Conjunto de casos (100 conversaciones, 417 turnos) | `880a727556d9f98c0713910ce2584e367148b062c7157eabe00859b587f105dd` |
| Evaluador | `e00e0eb708a54abb1b4459c3c6e9fc26ad66542f5f4204dd0d57ea4d680a6f1d` |
| Código (36 archivos) | `f15302d6e47ab866c060736f1571e8d7552e76764a18835ee26d1025aacb34b5` |
| Configuración | `473b5cdd8d029c51e2f6c0fe2bde040dc187698a0fe5870c96283246f4ae2837` |

Archivos de evidencia en `docs/evidencias/luna2923/`:
- Los que dicen «NO EJECUTADO»: resultados-100, piloto-5, envio-830, loncin-pruss-200, platina-100, supervisor, errores, derivaciones, costos y rendimiento.
- Los que tienen resultados: resumen, comparacion, memoria-persistente, seguridad, regresion, manifiesto, preflight, sin-conexion y los tres `*-simulado`.

## 31. Hash del commit local

- Código, pruebas y evidencia: **ver `git log`, commit «Luna 2.9.2.3: proveedor GPT-6 Luna real…»**. El hash completo:
- Commit del código: `386d0222978276203d21ff7f91b08becb91d46f6`
- Este informe va en el commit siguiente. **No hubo push.**

## 32. Verificaciones para Codex

1. `git log --oneline -3` y `git status`: nada pendiente salvo `.codex/`, y la rama remota sigue en `3b19d3d31`, sin push.
2. Ejecutar la sección 29 sin crédito y comparar con: 303/303, 64/64, 18/18, 17/17, 35/35 y A/B/C = 66/74/98.
3. Comprobar que `progreso.json` y `registro-llamadas.jsonl` **no existen**, es decir, que no hubo llamadas reales.
4. Recalcular los hashes con `--preflight` y compararlos con la sección 30.
5. Revisar en `tests/luna2923.test.js` que el esquema de 2.9.2.2 sea inválido y el de 2.9.2.3 válido, que el modelo distinto provoque una parada fatal y que el presupuesto agotado impida llamar.
6. Revisar que el prompt no contenga el id del caso ni las expectativas.
7. Comprobar que los cambios de la sección 4 a la lógica de 2.9.2.2 no alteran el hash de los casos.
8. Cuando el dueño entregue la clave: ejecutar el piloto, revisar `registro-llamadas.jsonl` (el modelo de respuesta debe ser `gpt-6-luna`, con tokens reales) y solo después correr el examen de 100.
