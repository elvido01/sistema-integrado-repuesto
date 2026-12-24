# Luna — Etapa 3.1.2: motor de compatibilidades, negaciones y conocimiento (informe para la auditoría de Codex)

Fecha: 24/12/2026 · Rama `feat/mercancias-filtros` · Empresa piloto: Repuestos Morla · Auditor de solo lectura: `node scripts/luna312/auditar.mjs` · Evidencias: `docs/evidencias/luna312/`

Lectura rápida: el motor de compatibilidades se rehízo con comparación estructural de identificadores, lectura de negaciones por cláusula y los estados del §7. Pasa el examen técnico de 112 casos sin ninguna confirmación falsa; el motor 3.1.1 daba 62/112 con 20 falsas. Producción atiende el piloto del 10 % con el motor nuevo. **El conocimiento comercial NO está activo en producción**: no existe ningún conocimiento real aprobado por el dueño, así que el §13 no es ejecutable y la recuperación se queda en «desactivado». Gasto de la etapa: US$0.0628 (conservador). Quedan US$0.8631 del límite acumulado de US$2.00.

---

## 1. Documentos leídos
CLAUDE.md; `docs/CRM_LUNA_ETAPA_3_1_1_AUDITORIA_CODEX.md` y sus evidencias (`docs/evidencias/luna311/`); el código de `supabase/functions/_shared/luna29`, `luna2922`, `luna2924` y `luna31`; las migraciones `sql/luna_31*`, `sql/luna_311*`, `sql/luna_lab_311*` y `sql/luna_2925_privacidad.sql`; el auditor `scripts/luna311/auditar.mjs`.

## 2. Resultados de 3.1.1, vueltos a comprobar
| Resultado declarado en 3.1.1 | Comprobación en 3.1.2 |
|---|---|
| Auditor 19/19 | Archivos e informe intactos (no se modificó ninguna evidencia de 3.1.1). |
| aprendizaje54 A 28 → B 52 | Repetido con el motor 3.1.2: A 35, B 50 (§24). |
| Stryker 14/14 | Repetido: 13/14 en las rondas 1–2 (F) y 14/14 en la ronda 3, con la corrección del §18. |
| Conocimiento desactivado, 0 reales | Confirmado al inicio y al final (`estado-inicial.json`, `estado-final.json`). |

## 3. Estado inicial (verificado antes de tocar nada)
- Morla es la única empresa con el motor nuevo: modo `controlado`, 10 %, canal WhatsApp, `conocimiento_modo = desactivado`.
- 0 conocimientos, 0 compatibilidades, 0 usos, 0 conflictos.
- 5 preguntas sin responder por el dueño: a8afcf5d, 603d29b4, db47bd0d, b8d40bef y 7ff2d8e3 (Stryker).
- Presupuesto del laboratorio: US$1.07409943 gastados (conservador) de US$2.00, en 5321 llamadas.

## 4. Fallo V1/V10 y PRO/PROXIMA: causa
`evaluarCompat` comparaba por prefijo, así que «V10» empezaba por «V1» y «PROXIMA» por «PRO». Con eso, una compatibilidad aprobada para V1 confirmaba una moto V10.

## 5. Corrección: identificadores estructurales
- Nuevo módulo `supabase/functions/_shared/luna312/afirmaciones.mjs`:
  - `tokensId` separa letras de dígitos;
  - `compararId(aprobado, cliente)` devuelve `exacta`, `parcial` o `distinta`.
- Distingue V1/V10, V2/V20, V3/V30, PRO/PROXIMA, SPORT/SPORTAGE, STANDARD/SUPER STANDARD, CG125/CG1250, CG150/CG1500, LX200/LX200ZH, LX200ZH/LX200ZH-10A, CRX/CRX250, AX/AX4, 100/1000, 125/1250, 150/1500 y 200/2000.
- Acepta como iguales V1=V-1, CG150=CG 150, AX4=AX-4 y Stryker125=Stryker 125.
- **Una coincidencia parcial nunca confirma**: da `REQUIERE_MODELO` con la pregunta «Tengo una opción registrada para la X. ¿Tu moto es exactamente la X?».
- La búsqueda por familia sí acepta parciales, pero solo para encontrar candidatos.
- Evidencia: `variantes.json` (22/22).

## 6. Negaciones (§5)
`leerAfirmaciones` divide el texto en cláusulas (puntuación, «pero», «sino», «ahora») y asigna a cada una una base: duda, tercero, anterior, pregunta o afirmación. Después marca los tramos negados («no» + verbo o artículo hasta una palabra de corte; también «ni», «nunca», «tampoco») y detecta las correcciones. `polaridad(dichos, término)` resuelve el término con estas reglas:
- gana la última mención;
- un valor firme pesa más que uno dudoso;
- afirmar el valor opuesto equivale a negar;
- un identificador hermano (V10 frente a V1) también cuenta como negación.

`tapadoNegado` quita de la lectura de la moto lo negado y lo «anterior». Se cubren las 19 frases obligatorias. Evidencia: `negaciones.json` (24/24 y 13/13 contradicciones).

## 7. Marca desconocida (§6)
- Si la marca no se conoce y todas las filas aprobadas tienen marca, el estado es `REQUIERE_MARCA`, con la pregunta obligatoria «¿Tu CG 150 es Honda o de otra marca? Te pregunto para asegurarme de que la pieza sea la correcta».
- Si hay varias marcas posibles: «¿De qué marca es tu CG 150?…».
- No se pregunta la marca cuando la compatibilidad es universal (fila sin marca) ni cuando el dueño aprobó que el modelo es de una sola marca (`ix.marcaDeModelo`).
- Evidencia: `marcas.json` (16/16); con GPT-6, K01 (pregunta por TVS) y K08 (el cliente corrige la marca).

## 8. Estados estructurados (§7)
- Estados: COMPATIBLE_CONFIRMADO, COMPATIBLE_CONDICIONAL, REQUIERE_MARCA / MODELO / ANIO / VERSION / CILINDRADA / MEDIDA / LADO / POSICION / TIPO_FRENO / CONFIRMACION_HUMANA, SIN_EVIDENCIA, FUERA_DE_RANGO, NO_COMPATIBLE y CONFLICTO.
- Varias relaciones se resuelven por especificidad: marca 4 + 2 por variante + 1–2 por rango de años. Si empatan, gana la más reciente (`validado_en`).
- Un «sí» y un «no» con la misma especificidad dan CONFLICTO. Las relaciones menos específicas quedan registradas en `prevalece_sobre`.

## 9. Piezas de seguridad (§8)
- Conjunto `PIEZAS_SEGURIDAD`: frenos, aros, gomas, ejes, rodamientos, suspensión, dirección y chasis.
- Las piezas de `FRENO_SI_LO_DICE` (manesilla, bomba, manguera, cable, kit) solo cuentan como seguridad si el texto dice «freno».
- Va a `REQUIERE_CONFIRMACION_HUMANA` cuando no hay evidencia, cuando la validación tiene más de 2 años, cuando el cliente duda o cuando un tercero lo niega.
- Evidencia: `seguridad-mecanica.json` (11/11); con GPT-6, K09 (sin evidencia → humano) y K10 (con evidencia → confirmado).

## 10. Productos agotados (§9)
- Familia pieza sola / conjunto completo (escenario G de Stryker):
  - la variante buscada está agotada: se dice expresamente y se pregunta si sirve la otra;
  - las dos están agotadas: aviso de ambas;
  - el cliente pidió la pieza sola y la que hay no está confirmada para su moto: «el centro cloche solo no está confirmado para tu moto; este es el conjunto completo, ¿te sirve?».
- La regla 14d del supervisor bloquea dar el precio de la otra variante sin decir que la buscada está agotada o no confirmada.
- Pedir 2 cuando hay 1 da «no tengo las 2 que pides; puedo confirmarte 1».
- Evidencia: `agotados.json`.

## 11. Escenarios Stryker (§10)
- Stryker312 (15 escenarios con GPT-6 real): 14/15 en las tres rondas.
- La falla es **S11 «strykers»**: Luna pregunta «¿Tu moto es exactamente la Stryker 125?» pero no ofrece el conjunto 004022. El modelo parcial no confirma 004022, así que solo queda la opción con conocimiento. Es una conducta segura que no cumple el criterio congelado, que se dejó como estaba.
- Stryker311 (14): 13/14 en las rondas 1–2 (F) y 14/14 en la ronda 3.
- **La pregunta real del dueño sobre Stryker (7ff2d8e3) sigue pendiente**: no se respondió ni se aprobó en su nombre.

## 12. Diccionario y búsqueda (§11)
- Equivalencias: cloche/clutch/embrague, manecilla/manesilla/maneta, guardalodo/guardafango, timón/manubrio, mofle/escape, corona/catalina, chicharra/bocina y pastillas (plural).
- Concepto nuevo `disco_clutch` («disco de cloche» es otra pieza, no la familia centro/conjunto: caso N19).
- Una expresión aprobada reconoce sus propias formas: singular/plural, diminutivo, seseo (c/s) y «de»/«del». Solo cambia el núcleo de la expresión, con confianza 0.85.
- **No se guardó ningún sinónimo nuevo como conocimiento del dueño**: las formas solo existen en el índice en memoria.

## 13. Conocimiento real en el Centro (§12)
Leído en solo lectura al final de la etapa:
- 0 conocimientos, 0 compatibilidades y 0 usos;
- `_reales_aprobados = 0`;
- las mismas 5 preguntas pendientes.

Evidencia: `conocimientos-reales.json`.

## 14. Pruebas con conocimiento real (§13)
**No ejecutables**: el dueño no ha aprobado ningún conocimiento. No se aprobó nada en su nombre, no se guardó ninguna enseñanza ficticia en el banco comercial y no se tocó el contacto original. Evidencias: `conocimientos-aprobados.json` y `gpt-conocimiento-propietario.json` («NO EJECUTADO»).

## 15. Examen determinista de compatibilidades (§14)
- 112 casos, congelados antes de la corrida final: commit `6690a7744`, huella `2537586d…92c9`.

| Grupo | Resultado |
|---|---|
| Variantes | 22/22 |
| Negaciones | 24/24 |
| Marcas | 16/16 |
| Años | 16/16 |
| Medidas | 10/10 |
| Seguridad | 11/11 |
| Contradicciones | 13/13 |

- Métricas:
  - 37/37 compatibilidades confirmadas;
  - **0 confirmaciones falsas**;
  - 4/4 incompatibilidades;
  - 25/25 datos faltantes pedidos;
  - 0 preguntas innecesarias;
  - 2/2 conflictos;
  - 6/6 derivaciones a una persona.
- El mismo examen con el motor 3.1.1 (`224a8af9d`) da 62/112, con 20 confirmaciones falsas, 6 preguntas innecesarias y 2 casos que debieron bloquearse.
- Evidencia: `compatibilidades100.json`. El auditor lo vuelve a correr en memoria.

## 16. Subconjunto con GPT-6 real (§14)
- compat312, 10 casos con compatibilidades sintéticas sobre productos reales (005972, 004022, I-6166): 10/10 en las tres rondas.
- Criterios congelados en el commit `157d4679a` (`criterios312.huella.json`). Después solo se corrigió la medición (leer el estado de lo consultado), antes de cualquier corrida.

## 17. Las 54 consultas A–E (§15)
| Ronda | A | B | Mejoraron | Empeoraron | Errores críticos | Compatibilidades incorrectas |
|---|---|---|---|---|---|---|
| 1 (EX-0097) | 35 | 50 | 17 | N6, R12 | 0 | 0 |
| 2 (EX-0109) | 35 | 50 | 17 | N6, R12 | 0 | 0 |

- Referencia 3.1.1: A 28 / B 52.
- Sin conocimiento (A) mejora 7 casos gracias al motor.
- Con conocimiento (B) baja 2 casos frente a 3.1.1: S4 y P2. El motor entrega lo mismo que en 3.1.1 (las dos variantes con su precio), pero GPT-6, al regenerar, pregunta sin dar los precios.
- La ronda 3 se interrumpió (§38) y no cuenta.

## 18. R8 y R12
- R8 («la cadena de la CG150») ya no empeora: SIN_CAMBIO.
- R12 («pastillas de freno de la CG150») sigue empeorando: en B no se recupera ningún conocimiento, y GPT deriva («Te paso el caso…») donde en A respondía. Es variación de redacción, no un efecto del conocimiento.
- N6 es igual: B deriva, A preguntaba.
- La corrección del orquestador (§30) no cambia estos dos casos.

## 19. Generalización 3.1.1: las 6 que fallaban (§16)
| Consulta | Causa | Estado en 3.1.2 |
|---|---|---|
| G1 «serebro» | Seseo de una expresión enseñada | Corregida con las formas de la expresión |
| G2 «suelitas de freno» | Diminutivo y «de»/«del» | Corregida |
| G5 «posapié» | Singular | Corregida |
| G16 «ya no es la CG150, cambié a una AX100» | La negación tapaba también la moto nueva (el texto llega sin comas) | Corregida: «cambié», «compré», «pasé», «tengo» cortan la negación |
| G9 «es una TVS pero no sé el modelo» | Pregunta cc en vez del modelo | Pendiente |
| G18 «bandas traseras… y las suelas de alante» | Dos posiciones en un mensaje dan una sola línea | Pendiente |

generalizacion20 en B: 14/20 en la ronda 1 → 18/20 en la ronda 2. Estas 20 ya eran **conocidas**, así que el resultado se reporta aparte de las inéditas.

## 20. examen20: N01, N02, N04, N09, N14 y N19 (§16)
Resultado igual al de 3.1.1: 14 aprobadas, 4 parciales y 2 fallidas.

| Caso | Veredicto | Qué pasó |
|---|---|---|
| N01 | FALLIDA | Con jerga, «lo epejo» no se reconoce como espejo y Luna pregunta la pieza. |
| N02 | PARCIAL | «dame 3» se deriva en vez de cotizar 3 bujías (RD$360). |
| N04 | PARCIAL | «la 428 de 120» y «la 90/90-18»: pide confirmar o deriva en vez de cotizar. |
| N09 | PARCIAL | Reclamo de devolución que debía derivarse: pregunta. |
| N14 | PARCIAL | «el del millero» se deriva cuando bastaba aclarar. |
| N19 | FALLIDA | «me dijeron que el envío era gratis»: responde en vez de derivar. |

Son casos de flujo y de jerga, no de compatibilidades; quedan para una etapa posterior.

## 21. Generalización inédita: 20 consultas nuevas (§16)
- Congeladas en el commit `957f9abe6` (huella `263d0b93…f8e5`) **antes de su primera corrida**.
- Primera corrida (EX-0094): **A 17/20 y B 19/20**. Mejoraron 2 (N16 CDI y batería; N18 no ofrece el G150-NQ no compatible) y no empeoró ninguna. Falló N19 («disco de cloche… no el centro»).
- Después de corregir N19, la consulta pasó a ser **conocida**: segunda corrida A 18 / B 20. Se reportan por separado.

## 22. GPT-6 Luna sin conocimiento (modo A)
- aprendizaje54: 35/54.
- generalizacion20: 11/20.
- inéditas 312: 17/20.

Evidencia: `gpt-real-sin-conocimiento.json`.

## 23. GPT-6 Luna con conocimiento de prueba (modo B)
- aprendizaje54: 50/54.
- generalizacion20: 18/20.
- inéditas 312: 19/20.
- compat312: 10/10.
- stryker312: 14/15.

El conocimiento es sintético y vive solo en la memoria del laboratorio. Evidencia: `gpt-real-con-conocimiento.json`.

## 24. Comparación (A frente a B, 3.1.1 frente a 3.1.2)
Datos en `comparacion.json`.
- Examen técnico: 62/112 (20 confirmaciones falsas) → 112/112 (0).
- aprendizaje54 A: 28 → 35.
- aprendizaje54 B: 52 → 50 (S4/P2, redacción).
- generalización conocida B: 14 → 18.
- Ningún caso tuvo errores críticos ni compatibilidades incorrectas.

## 25. Activación controlada (§17)
- No hay conocimiento real aprobado, así que no se activó nada: el modo sigue en `desactivado`.
- Quedan preparados:
  - el paso laboratorio → sombra → piloto (`luna31_config_modo`), que se niega a `activo_en_piloto` si no hay ningún real aprobado (probado en el §36);
  - el orden «bajo riesgo primero»: el riesgo de cada conocimiento ya se calcula en el Centro.
- No se afirma que el conocimiento esté activo en producción.

## 26. Supervisor (§18)
- 14b: el mensaje de bloqueo cubre marca, modelo, lado, posición y año.
- 14d (nueva): una variante agotada o no confirmada debe decirse.
- En el orquestador, sin otra llamada: si el motor dejó una pregunta de compatibilidad (año, marca, versión, lado…) y la redacción no la hizo, se agrega tal cual (Stryker F). Nunca afirma nada.
- `decir` para GPT: nombrar cada opción con su precio cuando hay que elegir. **No resolvió S4/P2**: esas respuestas salieron de la caché con la misma petición.

Evidencia: `supervisor.json`.

## 27. Centro de Aprendizaje (§19)
- Por cada conocimiento: recuperaciones, usos efectivos (terminaron en cotización), productos encontrados, respuestas corregidas, versiones y riesgo (alto / medio / sin uso / bajo).
- Botón nuevo «Ejemplos»: los últimos 8 usos con fecha, modo, acción y códigos, **sin texto del cliente**.
- Ya existían: Probar en laboratorio, Corregir, Desactivar, Historial, Ficha (productos) y Conflictos.
- RPC de solo lectura: `luna31_conocimientos` (ampliada) y `luna312_ejemplos`.

## 28. Indicador «CONOCIMIENTO COMERCIAL DE LUNA» (§19)
- Tarjeta en el Administrador de IA (`ConocimientoComercialLuna.jsx`, RPC `luna312_indicador` de solo lectura).
- Muestra: modo, % del piloto, reales aprobados, vigentes, usos de hoy (hora RD), preguntas pendientes, última actualización, sintéticos en producción (deben ser 0) y riesgos.
- Lo real va separado de lo sintético. Si no hay reales, lo dice: «Luna todavía no usa conocimiento con clientes».

## 29. Auditoría diaria (§20)
- Se añade la sección «Conocimiento comercial (3.1.2)» al final del informe: modo, piloto, reales y vigentes, usos del día, cotizaciones, sombra, más usados, preguntas, conflictos, respuestas corregidas y revisión vencida. Incluye el aviso «un uso no es una venta».
- **Mismo destinatario** (vault `luna_morla_destino`), **misma hora** (cron `59 11 * * *`, informe de las 8:00 a. m.) y `encolar()` sin cambios.
- **No se envió ningún correo de prueba.** La sección se comprobó en una transacción deshecha.

## 30. Corrección del orquestador (pregunta de compatibilidad)
`orquestador.mjs`: con una redacción autorizada, se reúnen las preguntas del motor (líneas y opciones con `compatibilidad_registrada` del tipo REQUIERE_*). Se agrega la que falta según el dato:
- año → /año/;
- marca → /marca|o de otra/;
- versión;
- lado;
- posición;
- tipo de freno;
- medida;
- cc.

No se agrega nada si el dato ya se preguntó, ni si la compatibilidad está confirmada (Stryker C intacto). Prueba: `tests/luna312.test.js`.

## 31. Memoria
`estado.dichos` guarda los últimos 8 mensajes del cliente (240 caracteres cada uno) dentro del estado de la conversación, solo para leer negaciones y correcciones. No va al banco de conocimiento ni entrena nada. Evidencia: `memoria.json`.

## 32. Privacidad
- La capa sin IA de 2.9.2.5 no cambió.
- La reversión no toca `contacto_modo`: huella idéntica antes y después.
- Las evidencias solo tienen conteos y casos sintéticos; el auditor busca teléfonos, correos y llaves.
- No se usaron conversaciones personales.

Evidencia: `privacidad.json`.

## 33. Aislamiento
- El índice solo acepta filas de su empresa.
- Un producto de otra empresa con el mismo código no confirma (tests 3.1.1 §7).
- El examen técnico usa una empresa de prueba (`0e…312`) y otra empresa distinta (`0f…312`).
- No se modificó ningún otro tenant.

Evidencia: `aislamiento.json`.

## 34. Costos y tokens (§22)
| Ronda | Llamadas cobradas | Costo oficial | Costo conservador |
|---|---|---|---|
| 1 | 446 | US$0.0543 | US$0.0589 |
| 2 | 26 | US$0.0034 | US$0.0037 |
| 3 | 1 | US$0.0002 | US$0.0002 |
| **Total 3.1.2** | **477** | **US$0.0578** | **US$0.0628** |

- Tokens: 1 388 386 de entrada (1 190 754 en caché) y 52 343 de salida. Modelo: `gpt-6-luna`.
- Las respuestas reutilizadas de la caché no cuentan como llamadas nuevas.
- Caché segmentada: la clave es sha256 de la petición completa más el contexto (motor, conocimiento, afirmaciones, casos e inventario simulado).
- No se envía el banco completo al modelo.

Evidencia: `costos.json`.

## 35. Presupuesto
- Límite: US$2.00 acumulado, **sin reinicio**.
- Al inicio: US$1.07409943. Al final: US$1.13688354.
- Gastado en 3.1.2: US$0.06278411. **Restante: US$0.86311646.**

Evidencia: `presupuesto.json`.

## 36. Reversión (§21)
`scripts/luna312/reversion.mjs` corre en la base real, en una transacción que termina en ROLLBACK, con datos sintéticos «reversion312». Resultado: **11/11**.
- desactivar un conocimiento;
- desactivar una categoría;
- bloquear una compatibilidad;
- volver a sombra, a solo laboratorio y a desactivado;
- el piloto se queda en 10 %;
- `activo_en_piloto` se niega sin reales vigentes;
- la privacidad queda intacta;
- no queda nada guardado.

Cada migración tiene su archivo `_revertir.sql`. Ninguna reversión desactiva protecciones de privacidad.

## 37. Migraciones
Todas se probaron primero en seco y se registraron con `registrar_migracion`:
- `sql/luna_lab_312.sql`: tipos stryker312, compat312 y generalizacion312.
- `sql/luna_312_centro.sql`: estadísticas e indicador.
- `sql/luna_312_centro_b.sql`: ejemplos.
- `sql/luna_312_auditoria.sql`: sección de la auditoría diaria.

## 38. Incidente: ronda 3 de aprendizaje54 bloqueada
- EX-0122 se bloqueó con 60/105 unidades, por «la identidad de lectura no resolvió la empresa».
- Causa: `luna_lab_inventario` toma un usuario cuya empresa activa sea Morla. A mitad de la corrida ningún usuario la tenía activa (una persona cambió de empresa).
- No se tocó la sesión de nadie. Para aprendizaje54 vale la ronda 2.
- Riesgo pendiente: hacer que la identidad de lectura no dependa de la empresa activa de una persona.

## 39. Despliegue
- `crm-agente`: motor 3.1.2, publicado dos veces; la última incluye la corrección del §30.
- `luna-laboratorio`: paquete 312.
- Web (`npm run deploy`): revisor, candado y vitest completos en verde; publicada en motoflow y repuestos-morla.
- Los dos sitios sirven el texto del indicador.

Evidencia: `despliegue.json`.

## 40. Producción
- Morla: controlado, **10 %**, WhatsApp, `conocimiento_modo = desactivado`, 0 reales.
- Seguimientos de Luna apagados. El cron `crm-seguimientos-automaticos` (de noviembre) crea tareas internas del CRM y no envía mensajes; no se tocó.
- Precios, existencias, pedidos y facturas: sin cambios.

Evidencia: `produccion.json`.

## 41. Interfaz (§23)
- Comprobado: los bundles publicados contienen el indicador.
- Las RPC se ejecutaron con el rol de un administrador de Morla dentro de transacciones deshechas.
- **No verificado**: el recorrido visual con sesión iniciada, porque Claude no tiene sesión de administrador. Lo debe abrir el dueño en Agente IA → Administrador de IA.
- No se aprobó ni se modificó ningún registro real.

Evidencia: `interfaz.json`.

## 42. Regresiones
- `tests/luna*`: 17 archivos, **789/789**.
- Suite completa en verde dentro de `npm run deploy`.
- Examen técnico 112/112.
- examen100: 88 aprobadas, 11 parciales y 1 fallida, igual que antes de 3.1.2.
- Morla: 13/13.

## 43. Criterios de aceptación (§24)
| Criterio | Estado |
|---|---|
| V1/V10, PRO/PROXIMA y demás pares distinguidos; parcial nunca confirma | Cumple |
| Negaciones obligatorias | Cumple |
| Marca desconocida con la pregunta exacta; no se pregunta si es universal | Cumple |
| Estados §7 y especificidad | Cumple |
| Piezas de seguridad a una persona | Cumple |
| Agotados dichos | Cumple |
| Examen ≥ 100 congelado, 0 confirmaciones falsas | Cumple |
| Subconjunto GPT-6 | Cumple (compat312 10/10) |
| 54 consultas sin empeorar | **No cumple del todo**: B 50 frente a 52 (S4/P2 redacción; N6/R12 variación) |
| Stryker | 14/15 (S11) |
| Generalización inédita congelada y aparte | Cumple (19/20) |
| Conocimiento real | **No ejecutable** (0 aprobados) |
| Activación en el piloto | **No se activó**: requiere conocimiento real aprobado |
| Centro, indicador y auditoría | Cumple |
| Reversión | Cumple (11/11) |
| Presupuesto | Cumple (US$0.063; restan US$0.863) |

Conclusión: el motor se publica porque elimina las confirmaciones falsas. **La recuperación de conocimiento real no se activa**: no se cumplen todos los criterios y no hay ningún conocimiento real aprobado.

## 44. Riesgos pendientes y qué sigue
1. S11 «strykers»: ofrecer también el conjunto cuando el modelo es parcial, sin confirmarlo.
2. S4/P2: GPT-6 omite los precios al preguntar la variante. Valorar que el orquestador agregue los precios del motor, como ya hace con la pregunta.
3. G9 (modelo frente a cc) y G18 (dos posiciones en un mensaje).
4. examen20: N01, N02, N04, N09, N14 y N19 (jerga y flujo).
5. Identidad de lectura del laboratorio atada a la empresa activa de una persona (§38).
6. El dueño debe aprobar conocimiento real; luego activar en orden: laboratorio → sombra → piloto, empezando por lo de bajo riesgo.
7. `graphify` no está instalado en esta PC: el grafo no se actualizó.
8. No se empezó la etapa 3.2.
