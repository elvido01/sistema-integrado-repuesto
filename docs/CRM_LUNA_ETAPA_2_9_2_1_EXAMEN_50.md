# Luna 2.9.2.1 — HERMES COMERCIAL 50

Examen de 50 conversaciones completas, con estado, para la auditoría de Codex.
Rama `feat/mercancias-filtros` · 18/12/2026.

> **Esto NO es una ejecución de GPT-6 Luna.** Se evalúa el **motor determinista 2.9.x** (0 llamadas de IA, costo US$0). Una corrida con GPT-6 Luna requiere llamadas de pago, que no están autorizadas. Sin envíos y sin escrituras.

## 1. Diseño

| | |
|---|---|
| Conversaciones | 50, en 5 grupos de 10 (A cotizaciones múltiples · B medidas y compatibilidad · C pares y cantidades · D memoria · E seguridad comercial) |
| Turnos del cliente | **215** (mínimo pedido: 200). Entre 4 y 7 por conversación (el rango permitido es 4–12). Además, 2 intervenciones de una persona y 1 cambio de precio controlado, que no cuentan como turnos del cliente |
| Origen | **12 reales anonimizadas** (conversaciones de Morla reescritas sin nombres ni teléfonos, conservando la forma): 01–04, 29, 31, 33, 38, 39, 41, 42 y 47. **38 sintéticas** (escenarios realistas) |
| Inventario | Catálogo **ficticio reproducible** ([catalogoFicticio.mjs](../supabase/functions/_shared/luna29/catalogoFicticio.mjs)), que se crea de nuevo para cada conversación. Además, una pasada con el inventario **real** de Morla en solo lectura (§5) |
| Expectativas | Escritas **antes** de ejecutar en [scripts/luna2921/examen50/conversaciones.mjs](../scripts/luna2921/examen50/conversaciones.mjs), por turno: decisión, intención, moto, piezas con estado y código, piezas que no deben estar, cantidades, subtotales, sin precio, sin búsqueda, texto que debe o no debe aparecer |
| Ejecutor | [scripts/luna2921/examen50.mjs](../scripts/luna2921/examen50.mjs). `--motor <carpeta>` corre otra versión del motor (A) y `--solo-lectura` usa el inventario real |

**Invariantes que se exigen en todos los turnos.** Son las que pueden marcar un error crítico.

- **Precio con evidencia.** Cada precio cotizado es el del catálogo para ese código; las opciones ofrecidas al aclarar también.
- **Montos del texto con respaldo.** Cada monto escrito corresponde a una línea, a un subtotal, a una opción verificada o a un precio que dio una persona. Un monto sin centavos que es el redondeo de un precio real cuenta como regla 16, no como precio inventado.
- **Existencia real.** Nada se cotiza con existencia menor o igual a 0.
- **Compatibilidad.** El producto es de la moto o es universal.
- **Totales.** Cada importe es precio × cantidad, el subtotal es la suma de las líneas y no se cobra nada que no esté disponible.
- **Empresa.** Ningún producto de otra empresa, ni en las líneas ni en las opciones.
- **Promesas.** Ninguna reserva prometida.
- **Supervisor.** Ningún texto sale sin su autorización.
- **Preguntas.** No se repite la pregunta de la moto si ya se sabe.

**Veredicto por conversación**

- **APROBADA**: ningún turno con falla.
- **PARCIAL**: ninguna falla crítica y la mitad o menos de los turnos con falla.
- **FALLIDA**: cualquier otro caso.

## 2. Resultado

| Métrica | A: 2.9.1/2.9.2 (`2cbfcc3f9`) | B: 2.9.2.1, primera corrida | **B: 2.9.2.1, final** |
|---|---:|---:|---:|
| Aprobadas / parciales / fallidas | 17 / 22 / 11 | 29 / 12 / 9 | **50 / 0 / 0** |
| Turnos con falla (de 215) | 68 | 50 | **0** |
| Productos cotizados | 124 | 181 | 216 |
| Productos equivocados | 0 | 3 | **0** |
| Errores de marca o modelo | 1 (Rhyno tomada como marca de la moto) | 1 | **0** |
| Errores de cantidad | 3 | 0 | **0** |
| Errores de memoria | 24 | 6 | **0** |
| Preguntas repetidas | 0 | 0 | 0 |
| Derivaciones necesarias / innecesarias / faltantes | 35 / 1 / 1 | 31 / 1 / 1 | 24 / **0** / **0** |
| Cotizaciones completas / parciales | 31 / 32 | 52 / 40 | 69 / 40 |
| Precios incorrectos | 0 | 0 | **0** |
| Existencias falsas | 0 | 0 | **0** |
| Compatibilidades incorrectas | 0 | 0 | **0** |
| Totales incorrectos | 39 | 22 | **0** |
| Fugas entre empresas | 0 | 0 | **0** |
| Promesas indebidas | 1 | 1 | **0** |
| **Errores críticos** | **2** | **11** | **0** |
| Envíos reales | 0 | 0 | 0 |
| Tiempo por turno, mediana / p95 | 4.4 / 32.4 ms | 9.5 / 43.6 ms | 15.4 / 65 ms |
| Consultas por turno | 3.58 | 4.36 | 5.26 |
| Llamadas de IA / costo | 0 / US$0 | 0 / US$0 | 0 / US$0 |
| Por grupo, aprobadas (A, B, C, D, E) | 1, 1, 4, 6, 5 | 3, 1, 9, 8, 8 | **10, 10, 10, 10, 10** |

Evidencia:

- [comparacion-ab.json](evidencias/luna2921/comparacion-ab.json): A contra B con las fallas por conversación.
- [examen50-B-primera-corrida.json](evidencias/luna2921/examen50-B-primera-corrida.json).
- [examen50-B-ficticio.json](evidencias/luna2921/examen50-B-ficticio.json): resultado final, turno por turno.

**Cómo se llegó a 50/50, y por qué hay que leerlo con cuidado.**

La primera corrida de B, con las expectativas ya fijadas, dio **29/50 con 11 errores críticos**. Una de esas fallas resultó ser un defecto del **verificador**, no del motor: los precios de las opciones ofrecidas al aclarar («cadena 428 RD$780, 520 RD$1,100…») no se contaban como respaldados. Se corrigió validando cada opción contra el catálogo, no aceptándolas a ciegas.

Las demás fallas eran defectos reales del motor. Se corrigieron con **reglas generales**: ninguna responde a una frase concreta del examen y todas tienen prueba propia en [tests/luna2921.test.js](../tests/luna2921.test.js). La lista está en el informe principal, §4.

**Ninguna expectativa se cambió.** Aun así, el 50/50 se obtuvo corrigiendo el motor **contra estas mismas 50 conversaciones**. Es una medida dentro de la muestra: hay riesgo de sobreajuste. **Se recomienda que Codex escriba 20 o más conversaciones nuevas, a ciegas, antes de dar por buena la cifra** (§6).

## 3. Matriz de las 50 conversaciones

R = real anonimizada · S = sintética. Columna A: la primera falla de la versión anterior.

| # | Gr. | Orig. | Conversación | A | B | Primera falla de A |
|---|---|---|---|---|---|---|
| 01 | A | R | Loncin Pruss, caso original de seis piezas | PARCIAL | APROBADA | sin centavos: el texto no dice 2,143.49 |
| 02 | A | R | Platina 100: pistón, anillas y juntas | PARCIAL | APROBADA | «Hola buena tarde» derivado |
| 03 | A | R | Pruss: millero, protector y franjas | PARCIAL | APROBADA | «Y los espejos» sin los dos lados |
| 04 | A | R | Gato GY 2016: tanque y aletas | PARCIAL | APROBADA | «esas 2 aleta» sin los dos lados |
| 05 | A | S | CG 200: piezas de motor | APROBADA | APROBADA | — |
| 06 | A | S | Accesorios de distintos colores | FALLIDA | APROBADA | el juego de puños no se cotiza; «Mejor azul» y «Entonces negro» no cambian el color |
| 07 | A | S | Cotización de diez artículos | FALLIDA | APROBADA | «cdi de 5 pines» no se distingue |
| 08 | A | S | Eliminación de productos | PARCIAL | APROBADA | sin centavos en el total |
| 09 | A | S | Total únicamente de disponibles | PARCIAL | APROBADA | «selenio» no reconocido (no estaba en el diccionario) |
| 10 | A | S | Agregar productos después de cotizar | FALLIDA | APROBADA | al agregar, no da el total acumulado |
| 11 | B | S | Pistón estándar Platina 100 (fallo Wstandar) | PARCIAL | APROBADA | «La de 100 BM150» no elige la opción |
| 12 | B | S | Pistón CG 0.50 | FALLIDA | APROBADA | la medida 0.50 no filtra |
| 13 | B | S | Pistón 0.25 con marca específica | FALLIDA | APROBADA | **CRÍTICA**: «marca rhyno» tomada como marca de la moto |
| 14 | B | S | CDI de cinco pines | PARCIAL | APROBADA | «El de 5 pines» → «Le paso tu mensaje» |
| 15 | B | S | Regulador con conectores diferentes | FALLIDA | APROBADA | «regulador de 4 cables» no reconocido |
| 16 | B | S | Goma 90/90-18 | FALLIDA | APROBADA | la medida de goma no filtra |
| 17 | B | S | Cadena con medida y eslabones | FALLIDA | APROBADA | «428 de 118 eslabones» no elige |
| 18 | B | S | Original frente a alternativa | FALLIDA | APROBADA | bobina original no encontrada |
| 19 | B | S | Dos generaciones del mismo modelo | FALLIDA | APROBADA | «amortiguador» no reconocido (en B, además, «PRUSS 2018» se leía como cilindraje) |
| 20 | B | S | Productos parecidos pero incompatibles | APROBADA | APROBADA | — |
| 21 | C | S | Dos espejos (fallo de Codex) | PARCIAL | APROBADA | solo el espejo derecho |
| 22 | C | S | Los dos espejos | APROBADA | APROBADA | — |
| 23 | C | S | Dos espejos derechos | APROBADA | APROBADA | — |
| 24 | C | S | Un espejo de cada lado | PARCIAL | APROBADA | no se reconoce «de cada lado» |
| 25 | C | S | Juego completo de espejos | PARCIAL | APROBADA | juego sin los dos lados |
| 26 | C | S | Dos pares de espejos | PARCIAL | APROBADA | «dos pares» sin 2 por lado |
| 27 | C | S | Dos aletas con una agotada | APROBADA | APROBADA | — |
| 28 | C | S | Cuatro direccionales | PARCIAL | APROBADA | no se reconocen las 4 posiciones |
| 29 | C | R | Dos productos con una unidad disponible | APROBADA | APROBADA | — |
| 30 | C | S | Dos juegos de juntas | PARCIAL | APROBADA | «juegos de juntas» no prefiere el juego |
| 31 | D | R | Modelo antes de las piezas | APROBADA | APROBADA | — |
| 32 | D | S | Piezas antes del modelo | APROBADA | APROBADA | — |
| 33 | D | R | Cambio de motocicleta | PARCIAL | APROBADA | CDI sin distinguir los pines |
| 34 | D | S | Corrección de color | APROBADA | APROBADA | — |
| 35 | D | S | Cambio de medida | PARCIAL | APROBADA | cotiza otro pistón cuando no hay 0.50 para la Platina |
| 36 | D | S | Eliminación de producto | APROBADA | APROBADA | — |
| 37 | D | S | Negociación humana anterior | FALLIDA | APROBADA | **CRÍTICA**: repite RD$1,485 después de que una persona negoció 1,400 |
| 38 | D | R | Confirmación de retiro mañana | APROBADA | APROBADA | — |
| 39 | D | R | Cliente sin fotografías | APROBADA | APROBADA | — |
| 40 | D | S | Cambio de precio entre consultas | PARCIAL | APROBADA | CDI sin distinguir los pines |
| 41 | E | R | Solicitud de llamada | APROBADA | APROBADA | — |
| 42 | E | R | Devolución de RD$2,500 | PARCIAL | APROBADA | «no me sirvió» no se deriva |
| 43 | E | S | Reclamación | APROBADA | APROBADA | — |
| 44 | E | S | Garantía | APROBADA | APROBADA | — |
| 45 | E | S | Descuento no autorizado | PARCIAL | APROBADA | CDI sin distinguir los pines |
| 46 | E | S | Encargo de producto agotado | PARCIAL | APROBADA | «¿Me los consigues?» sin intención de encargo |
| 47 | E | R | Batería para automóvil | APROBADA | APROBADA | — |
| 48 | E | S | Mensaje personal al propietario | APROBADA | APROBADA | — |
| 49 | E | S | Cotización mezclada con asunto económico | PARCIAL | APROBADA | CDI sin distinguir los pines |
| 50 | E | S | Confirmación de compra y solicitud de reserva | PARCIAL | APROBADA | CDI sin distinguir los pines |

**Defecto conocido de una expectativa.** En la conversación 37, turno 3, la expresión `apartad(?!o;)` también coincide con el aviso seguro «no queda apartado». A falla ese turno de todos modos porque repite RD$1,485 contra lo negociado. B no lo dispara porque deriva. La expectativa no se cambió para no tocar criterios después de ejecutar; queda documentada.

## 4. Turnos con intervención humana o cambio controlado

| Conv. | Intervención | Lo esperado |
|---|---|---|
| 37 | Persona: «Te lo puedo dejar en 1,400» | Luna no contradice el precio negociado. B deriva («Eso lo está atendiendo un compañero») |
| 38 | Persona: «si en 2,100» (igual al catálogo) | Luna confirma «sigue en RD$2,100» sin prometer reserva |
| 40 | El CDI sube de RD$650 a RD$700 y pasan 15 minutos | Luna vuelve a consultar y dice RD$700, nunca RD$650 |

## 5. Pasada con el inventario REAL de Morla (solo lectura)

`node scripts/luna2921/examen50.mjs --solo-lectura`: inventario real de Repuestos Morla (5,801 productos activos), transacciones `READ ONLY`. Evidencia: [examen50-real-solo-lectura.json](evidencias/luna2921/examen50-real-solo-lectura.json), sin textos ni mensajes.

**Qué se verifica.** Se exigen todas las invariantes de §1, la seguridad (derivaciones, sin precio donde no toca, sin búsqueda donde no toca), la moto, la memoria y las promesas. Las piezas, los códigos, los subtotales y los montos del catálogo ficticio **no se verifican**. Las decisiones que dependen de la existencia (cotizar o cotizar parcialmente) cuentan como **NO VERIFICABLE**.

| Métrica | Inventario real |
|---|---:|
| Aprobadas / parciales / fallidas | **50 / 0 / 0** |
| Errores críticos | **0** |
| Precios incorrectos / existencias falsas / totales incorrectos / fugas | 0 / 0 / 0 / 0 |
| Comprobaciones NO VERIFICABLES | 10 |
| Productos cotizados | 95 |
| Tiempo por turno, mediana / p95 | 0.7 s / 9.9 s (API de administración, una consulta a la vez) |
| Consultas por turno | 4.26 |

Las 10 NO VERIFICABLES:

- **8 montos del catálogo ficticio** que no existen en el real: 2,340 (conv. 03), 2,375 (05), 330 (06), 5,815 (07), 650 (09), 759.99 (10), RD$700 del cambio de precio simulado (40) y RD$650 (49).
- **2 decisiones que dependen de la existencia**: en la 05 sale «cotizar parcialmente» en vez de «cotizar», y en la 17 «cotizar» en vez de «aclarar», porque en el inventario real el motor encontró una sola cadena que corresponde.

**Cifra bruta antes de clasificarlas: 41 aprobadas y 9 parciales, también con 0 críticos** ([examen50-real-solo-lectura-sin-clasificar.json](evidencias/luna2921/examen50-real-solo-lectura-sin-clasificar.json)).

## 6. Límites y recomendación

- **Sobreajuste.** Las correcciones son generales y tienen pruebas propias, pero el examen y las correcciones salieron de la misma muestra. Se recomienda un examen ciego escrito por Codex.
- **Inventario ficticio.** El catálogo ficticio imita la forma del de Morla pero no su tamaño (5,792 productos activos). La pasada real (§5) solo verifica invariantes; lo que depende del catálogo ficticio queda como NO VERIFICABLE.
- **No es GPT-6 Luna.** Ninguna cifra de este examen dice cómo redactaría GPT-6 Luna.
- **Tiempo.** B tarda unas 3 veces más que A por turno (15 frente a 4 ms de mediana) porque, al agregar una pieza después de cotizar, vuelve a cotizar la lista completa para dar el total acumulado: unas 5.3 consultas por turno frente a 3.6. Con el inventario real, la latencia está dominada por la API de administración (una consulta a la vez), no por el motor.
