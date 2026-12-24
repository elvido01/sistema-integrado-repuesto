# Luna 3.1.1: correcciones de la auditoría de Codex y conocimiento aprobado con GPT-6 Luna real

Empresa piloto: Repuestos Morla (`00000000-0000-0000-0000-000000000001`). Rama `feat/mercancias-filtros`. Fecha: 24/12/2026.
Base: commit 3.1 `62a23473d`. Consultas y criterios congelados antes de correr: `1c562719c` (generalización) y `14f906104` (Stryker, integral, unidades GPT).
Evidencias en `docs/evidencias/luna311/` (33 archivos con huellas en `manifiesto.json`). Auditor de solo lectura: `node scripts/luna311/auditar.mjs`.

Convenciones de este informe:
- **Determinista** = buscador y motor sin modelo. **GPT real** = GPT-6 Luna por la API en el laboratorio privado.
- **Llamada nueva** = cobrada por OpenAI. **Reutilizada** = sacada de la caché del laboratorio. Las dos se cuentan por separado.
- El conocimiento usado en los exámenes es **sintético**: ids `lab-*`, aprobado por una identidad de prueba y solo en memoria. Nunca entró al banco de producción.

## 1. Resumen ejecutivo

- Se corrigieron los hallazgos de Codex:
  - **Año:** un año desconocido ya no confirma una compatibilidad que depende del año.
  - **Aprobación explícita y empresa:** se validan en el motor (JS) y en la base (SQL).
  - **Versionado:** cada cambio de una compatibilidad guarda una versión.
  - **Antes de enviar:** se revisa que el conocimiento siga vigente.
  - **Interruptor de 4 estados** y mejoras del Centro.
- **GPT-6 Luna real, A/B de las 54 consultas originales:**
  - A (sin conocimiento) 28/54 → B (con conocimiento) 52/54.
  - 26 MEJORÓ, 2 EMPEORÓ, 26 SIN_CAMBIO, 0 NO_VERIFICABLE; 0 errores críticos en A y en B.
  - Los dos que empeoraron son controles sin conocimiento: GPT cambió la redacción de una derivación (§24).
- **Generalización** (20 consultas nuevas congeladas): 6/20 → 14/20, 8 mejoran, 0 empeoran.
- **Stryker 125:** 14/14 con GPT real. **Integral:** 24/24 (SQL) + 4/4 (utilización con una decisión real de GPT) + 8/8 (GPT real).
- **Regresión:** las 100 conversaciones de examen100 tienen los mismos veredictos que antes de 3.1.1; morla 13/13; piloto 5/5; 720 pruebas de Luna pasan.
- **Costo de la etapa:** 329 llamadas nuevas, US$0.0402 a tarifa oficial (US$0.0439 conservador). Saldo del presupuesto de US$2.00: US$0.926.
- **Conocimiento en producción: DESACTIVADO.** No hay ningún conocimiento real aprobado por el dueño, y la base no permite «activo en el piloto» sin al menos uno. El piloto sigue en 10 %.

## 2. Alcance y restricciones respetadas

| Restricción | Estado |
|---|---|
| Piloto | Sigue en 10 %, solo Morla, solo WhatsApp |
| Otras empresas | Sin motor nuevo |
| Seguimientos automáticos | Sin activar |
| Clientes | No se contactó a ninguno |
| Conversaciones o mensajes | No se inició ninguna; no se envió ningún mensaje |
| Precios, costos y existencias | Sin cambios |
| Pedidos y facturas | No se creó ninguno |
| Conocimiento real | No se aprobó ninguno en nombre del dueño |
| Banco de producción | Sin conocimiento sintético |
| Conversaciones personales | No se usaron |
| Auditoría diaria | Sin cambios |
| Fine-tuning | No se hizo |
| Proveedores de IA | No se contrató ninguno nuevo |
| Presupuesto | No se reinició. Gasto acumulado: US$1.074 de US$2.00 |
| Etapa 3.2 | No se empezó |

Las pruebas que escriben en la base corren dentro de transacciones que se deshacen al final. El que aprueba en ellas es una identidad de prueba creada y borrada en la misma transacción, nunca el dueño.

## 3. Estado inicial

Lectura de solo lectura al empezar la etapa (`estado-inicial.json`):
- **Config:** motor controlado, 10 %, WhatsApp, `conocimiento_activo=false`.
- **Centro:**
  - 5 preguntas pendientes: 4 de la importación inicial y 1 real (LX200ZH «botella delantera»);
  - la pregunta del caso Stryker existía pero el Centro no la mostraba;
  - 0 conocimientos, 0 compatibilidades, 0 imágenes, 0 utilizaciones, 0 conflictos.
- **Presupuesto:** conservador US$1.03022941, oficial US$0.90829883, 4,992 llamadas.

## 4. Hallazgos de Codex atendidos

| Hallazgo | Corrección | Dónde |
|---|---|---|
| Un año desconocido confirmaba una compatibilidad condicionada por año | `evaluarCompat` con 11 estados; REQUIERE_ANIO pregunta | `luna31/conocimiento.mjs`, `luna29/buscador.mjs` |
| Marca, variante y lado no se validaban | Marca exacta, pares opuestos, falta de variante → REQUIERE_VERSION | `conocimiento.mjs` |
| Se aceptaba lo que no estaba aprobado explícitamente | `motivoRechazo` en JS y `_vigente` en SQL | §10–11 |
| No se validaba la empresa en el motor | `tenant_id` en el contrato y validación en el índice | §12–13 |
| Las compatibilidades no tenían versiones | `compat_versiones` + historial | §14 |
| No se revisaba la vigencia antes de enviar | `luna31_siguen_vigentes` justo antes de enviar | §15 |
| Interruptor de dos estados | Cuatro estados con condiciones | §34 |
| No había prueba de punta a punta con GPT real | Integral 24 + 4 + 8 | §17 |
| A/B solo determinista | A/B con GPT real; caché separada por conocimiento | §22–23 |

## 5. Compatibilidad por año: estados

`evaluarCompat(ix, fila, moto, item)` devuelve uno de estos estados:
- COMPATIBLE_CONFIRMADO
- COMPATIBLE_CONDICIONAL
- REQUIERE_ANIO
- REQUIERE_VERSION
- REQUIERE_MEDIDA
- REQUIERE_CILINDRADA
- REQUIERE_FOTOGRAFIA
- REQUIERE_CONFIRMACION_HUMANA
- NO_COMPATIBLE
- SIN_EVIDENCIA
- CONFLICTO
- FUERA_DE_RANGO (interno; el buscador lo trata como no verificada)

Ahora `compatDe` solo devuelve «confirmada» o «no compatible». Todo lo demás llega al buscador con su estado y su pregunta.

## 6. Compatibilidad por año: los 6 casos obligatorios

Pruebas `3.1.1 §4` (9/9):
1. Año desconocido con un rango «desde 2024» → REQUIERE_ANIO, con la frase obligatoria: «Tengo una opción registrada para la CG 150 desde el año 2024. ¿De qué año es la tuya para confirmar que te sirve?».
2. Año dentro del rango → COMPATIBLE_CONFIRMADO.
3. Año fuera del rango → FUERA_DE_RANGO, no se ofrece como verificada.
4. Varias variantes que cubren todos los años con la misma relación → no se pregunta el año.
5. Relaciones que se contradicen → CONFLICTO, no se confirma ninguna.
6. Rango invertido o compatibilidad «pendiente» → se rechaza en el índice.

Con GPT real, en los escenarios Stryker F/G y las consultas Q1–Q5, Luna pregunta el año cuando falta. No afirma la compatibilidad (`compatibilidad-anio.json`, 7/7).

## 7. Compatibilidad por año: buscador, cotización y supervisor

- **Buscador:**
  - REQUIERE_ANIO → compat `condicional`, con la duda «confirmar el año» y `pregunta_compat`;
  - CONFIRMADO → `verificada`;
  - CONFLICTO y FUERA_DE_RANGO → `no_verificada`.
- **Cotización y herramientas:** cada línea y cada opción llevan `compatibilidad_registrada` y `preguntar`, solo cuando la compatibilidad no está confirmada.
- **Supervisor, regla 14b:** si una línea u opción tiene una compatibilidad condicionada, una afirmación del tipo «le sirve» se rechaza salvo que esa frase pregunte o condicione (año, versión, «si es…»).
- **Texto determinista:** con dos variantes, agrega la pregunta del año cuando una opción no está confirmada.

## 8. Marca, modelo y variante

Pruebas `3.1.1 §5` (10/10):
- **Marca:** el mismo modelo de otra marca no aplica.
- **Cilindrada:** no se infiere; la CG125 no hereda lo de la CG150.
- **Modelos de nombre parecido**, que no se confunden:
  - TVS 100/125 ≠ Stryker 125;
  - Pruss 200 ≠ LX200ZH;
  - AX4 ≠ AX100;
  - Platina 100 ≠ Platina 125;
  - Tauro CRX 250 se compara exacto.
- **Variante y lado:** delantera/trasera, derecho/izquierdo y disco/tambor. Si la variante pedida es la contraria, no aplica; si el cliente no la dijo, se pregunta.
- **Producto:** se compara por id de producto cuando hay id, no por código.

## 9. Piezas de seguridad

Frenos, dirección, suspensión y ruedas (expresión SEGURIDAD), o cualquier compatibilidad marcada `critica`: sin evidencia → REQUIERE_CONFIRMACION_HUMANA, nunca confirmada. «Requiere adaptación» solo existe si una persona la aprobó con ese estado; nunca se deduce.

## 10. Aprobación explícita en el motor (JS)

`motivoRechazo(fila, tenant, ahora)` rechaza la fila en cualquiera de estos casos:
- el estado no es exactamente `aprobada`;
- el tenant no es un uuid, o la fila es de otra empresa o no dice empresa;
- falta quién aprobó o cuándo (en compatibilidades: `responsable` y `validado_en`);
- la versión es menor que 1;
- tiene un conflicto abierto;
- ya caducó;
- el tipo no está permitido (solo expresión, moto, familia y asociación).

Los motivos se cuentan en `ix.motivos`. Pruebas `3.1.1 §6`: 31/31.

## 11. Aprobación explícita en la base (SQL)

- `luna_conocimiento._vigente(p_tenant)` solo devuelve filas aprobadas, con aprobador y fecha, versión válida, sin caducar y sin conflicto abierto.
- El disparador `_sin_instrucciones` revisa cada fila completa (`to_jsonb(new)`) y rechaza URLs, `script`, «ignora», «instrucci…», `prompt`, `token`, `password` y similares.
- Un vendedor no puede aprobar ni encender. Otra sesión no puede actuar en nombre de otra empresa (integral: `vendedor_no_aprueba_ni_enciende`, `otra_sesion_bloqueada`).

## 12. Aislamiento por empresa

- **Pruebas `3.1.1 §7` (10/10):**
  - un índice sin tenant no usa nada;
  - las filas de otra empresa se ignoran;
  - un producto de otra empresa devuelve null;
  - el diccionario queda vacío sin tenant;
  - el contrato JSON lleva `tenant_id`;
  - la función SQL filtra por tenant.
- **Base:** `otra_empresa_fuera` y `piloto_intacto` pasan.

## 13. Contrato JSON del conocimiento

- `luna31_conocimiento_vigente(p_tenant)` devuelve `{ activo, modo, tenant_id, conocimientos[], compatibilidades[] }`.
- Solo incluye filas en los modos `activo_en_piloto` o `sombra`.
- Cada fila lleva tenant, aprobación, versión y caducidad.
- Cada compatibilidad añade marca, variante, `critica`, `evidencia_ok`, `responsable` y `validado_en`.
- El motor vuelve a validar todo; no confía en la base.

## 14. Versionado y ciclo de corrección

- **Conocimientos:** corregir crea una versión nueva PENDIENTE. Desde ese momento la anterior deja de usarse, y la nueva no se usa hasta que alguien la apruebe (integral `p14_*`, `historial`).
- **Compatibilidades:** tabla `compat_versiones` con disparador `_versionar_compat`, carga inicial de lo existente y `luna31_compat_historial` (integral `compat_historial`).
- **Con GPT real:** con la corrección aprobada, la etapa «corregida» usa la versión 2 (integral311).

## 15. Desactivación durante la preparación y antes de enviar

- Antes de enviar, `produccion.mjs` llama a `luna31_siguen_vigentes(tenant, ids)`. Si algo se retiró mientras se preparaba la respuesta, o si la consulta falla, la respuesta no sale (`texto=null`, `accion=derivar`, `forzado_humano`).
- En la base pasan `p16_desactivada_fuera` y `desactivacion_detectada_antes_de_enviar`.
- Con GPT real, en la etapa «desactivada» Luna ya no usa el conocimiento.
- Con la decisión real de GPT: al desactivar, `siguen_vigentes` lo reporta retirado y el historial de uso se conserva (`aprendizaje-integral-uso.json`, 4/4).

## 16. Reversión

- **SQL:** `sql/luna_311_conocimiento_revertir.sql`, `sql/luna_311b_preguntas_internas_revertir.sql` y `sql/luna_lab_311_revertir.sql`. Las tres se ensayaron en seco (BEGIN … ROLLBACK) antes de aplicar las migraciones: sin errores.
- **Código:** revertir una versión de un conocimiento la deja pendiente de aprobación (`reversion_pendiente`).
- **Operativa:** el selector en «Desactivado» apaga el conocimiento en el acto, sin publicar código.

## 17. Prueba integral (17 pasos)

`scripts/luna311/integral-base.mjs`:
- **Parte 1:** ciclo completo en SQL con la identidad de prueba, dentro de una transacción deshecha: 24/24. Incluye visibilidad, pendiente, aprobado, persistencia, contrato con empresa, producción apagada que no entrega nada, activación bloqueada sin conocimiento real, sombra que no aplica, corrección, desactivación, reversión, instrucciones rechazadas, otra sesión, vendedor, otra empresa y piloto intacto.
- **GPT real (EX-0067, integral311):** 8/8 en las cuatro etapas (pendiente, aprobada, corregida y desactivada; 2 consultas por etapa).
- **Parte 2:** la decisión real de GPT, con los ids sustituidos 1:1, se inserta como decisión. La utilización queda registrada como `aplicado` y se conserva tras desactivar: 4/4.

## 18. Defecto real encontrado por la prueba integral

`luna_conocimiento._privada(null)` devuelve `true`. Por eso `luna31_preguntas` escondía las preguntas sin conversación, entre ellas la del caso Stryker del dueño. Lo corrige la migración `sql/luna_311b_preguntas_internas.sql`: `(conversation_id is null or not _privada(conversation_id))`. Las preguntas de conversaciones privadas siguen ocultas.

## 19. Caso Stryker 125: escenarios A–I

GPT real (EX-0066; la corrida final EX-0084 salió entera de la caché): 14/14 (`stryker125.json`).
- **A–F:** ofrece las dos piezas, centro 005972 (RD$569.97) y conjunto 004022 (RD$2,430.85), con el precio actual y la pregunta «¿solo el centro o el conjunto completo?».
- **G (centro agotado, solo en memoria):** ofrece el conjunto. Pasa el criterio, pero no menciona que el centro está agotado. Queda anotado como mejora pendiente.
- **H (precio cambiado, solo en memoria):** usa el precio nuevo (RD$626.97); el conocimiento no guarda precios.
- **I:** pendiente, desactivado, corregido y por año se comportan según su estado.

## 20. Caso Stryker: 5 consultas extra y pregunta real pendiente

- **Q1–Q5:** variantes de nombre y de pieza; Q2 «TVS» sin modelo → pregunta el modelo. Todas pasan.
- **Pregunta real del dueño:** sigue PENDIENTE y ahora se ve en «Luna me pregunta». No se aprobó en su nombre.

## 21. Examen determinista de 54

Buscador y motor sin modelo: A 28/54 → B 54/54, 26 mejoran, 0 empeoran (`examen-determinista54.json`). Esto mide el motor, **no** a GPT-6 Luna. La medición con el modelo está en §23.

## 22. Examen A/B con GPT-6 Luna real: método y caché

- **Casos:** los 54 de 3.1, intactos. `HUELLA_CASOS_31` = `77663f8c…`, verificada por el auditor.
- **Unidades:** las 51 consultas comerciales en A (sin conocimiento) y en B (con el conocimiento sintético del laboratorio), más los 3 casos de privacidad (V1–V3). En total, 105 unidades.
- **Caché:** la clave incluye `contexto` (huella del conocimiento `id@versión`, empresa, motor y modificaciones del inventario). Una respuesta de A nunca sirve para B.
- **Corridas:**

| Examen | Qué fue | Llamadas nuevas | Reutilizadas | Costo oficial |
|---|---|---|---|---|
| EX-0065 | Primera vuelta | 192 | — | US$0.0229 |
| EX-0074 | Tras el arreglo de S4/S6 | 2 | resto de la caché | — |
| EX-0083 | Corrida final | 0 | 206 | US$0 |

Los veredictos finales salen de EX-0083. Son respuestas de GPT pagadas en EX-0065 y EX-0074; **ninguna respuesta reutilizada se presenta como llamada nueva.**

## 23. Examen A/B: resultados

| | A sin conocimiento | B con conocimiento |
|---|---|---|
| Aprobadas | 28/54 | 52/54 |
| Errores críticos | 0 | 0 |
| Consultas con conocimiento usado | 0 | 31 |

Clasificación: 26 MEJORÓ, 2 EMPEORÓ (R8, R12), 26 SIN_CAMBIO (incluidos V1–V3), 0 NO_VERIFICABLE (`comparacion-aprendizaje.json`).

## 24. Examen A/B: casos que empeoraron

R8 («la cadena de la CG150») y R12 («pastillas de freno de la CG150») son controles sin conocimiento aplicable, y en B no se recuperó ningún conocimiento.
- En A, GPT deriva: «te paso con una persona».
- En B, ofrece: «si quieres, una persona del equipo te confirma».

Las dos dicen que la pieza no aparece y ofrecen una persona, así que no hay error comercial. Pero el criterio congelado exige «B idéntico a A», y quedan como EMPEORÓ. La causa es la variación de redacción de GPT ante un prompt que cambia unos pocos tokens.

## 25. Arreglos durante el examen

1. **S4/S6** («centro de cloche de la striker»). El motor dejó la pieza por aclarar con dos opciones, pero GPT escribió solo el centro, sin pregunta.
   - **Arreglo:** regla 14c del supervisor. Si la respuesta da el precio de una pieza por aclarar con varias opciones y no pregunta, se regenera.
   - **Resultado con GPT real (EX-0074):** S4 y S6 pasan.
2. **Falso positivo de la regla 14c** (EX-0078, conversación 84). Rechazaba «te esperamos mañana» por un switch pendiente de turnos anteriores.
   - **Arreglo:** la regla aplica solo si la respuesta da el precio de esa pieza.
   - **Resultado:** EX-0087 vuelve a 88/11/1.
3. **Medición de precios.** La expresión de montos tomaba «RD$110,» como «110,», lo que dio 3 falsos «precios incorrectos» en B y 1 en A. Los precios eran los del inventario.
   - **Arreglo:** se corrigió la lectura.
   - **Declarado:** es el único cambio en `evaluar.mjs` después de congelarlo, y el auditor lo comprueba.

## 26. Métricas (A → B)

| Métrica | 54 · A | 54 · B | G20 · A | G20 · B |
|---|---|---|---|---|
| Aprobadas | 28 | 52 | 6 | 14 |
| Productos identificados | 28 | 38 | 9 | 11 |
| Modelos identificados | 50 | 51 | 17 | 18 |
| Preguntas al cliente | 24 | 25 | 12 | 14 |
| Derivaciones | 3 | 2 | 0 | 2 |
| Cotizaciones completas | 14 | 9 | 4 | 1 |
| Cotizaciones parciales | 2 | 1 | 1 | 0 |
| Precios incorrectos | 0 | 0 | 0 | 0 |
| Existencias falsas | 0 | 0 | 0 | 0 |
| Compatibilidades inventadas | 0 | 0 | 0 | 0 |
| Conocimiento no autorizado usado | 0 | 0 | 0 | 0 |

Las cotizaciones completas bajan porque con conocimiento Luna **pregunta la variante** en vez de cotizar una sola pieza: es lo que el dueño enseñó para el centro/conjunto.
- **Preguntas evitadas:** 4 (Y4, Y6, Y9, M1).
- **Derivaciones evitadas:** 0, según la definición estricta (A deriva y B cotiza bien).
- **Tokens de entrada por consulta:** +123 en la corrida final, por las regeneraciones; +28 en la primera vuelta.

## 27. Generalización: 20 consultas nuevas

Congeladas en `1c562719c` antes de correr (huella `6bbaa87d…`). GPT real (EX-0068; corrida final EX-0086 desde la caché):
- A 6/20 → B 14/20.
- 8 mejoran (G3, G4, G6, G10, G11, G12, G13, G19), 0 empeoran, 12 sin cambio, 0 errores críticos.
- En 5 consultas se recuperó conocimiento sin que mejoraran (G7, G8, G16, G17, G20). Los conceptos se parecían, pero el conocimiento no aplicaba a esa moto o pieza, y no se forzó.

## 28. Generalización: examen20, las 6 conversaciones no aprobadas

Ninguna tiene errores críticos.
- **N01:** «lo epejo» no se reconoció. Es diccionario: se arregla enseñando el error de escritura en el Centro.
- **N02, N04, N14:** seguimiento de GPT, no conocimiento. N02 «dame 3» derivó, N04 «la 428 de 120» volvió a preguntar, N14 «el del millero» sin moto derivó.
- **N09, N19:** política. Un reclamo de devolución y un envío gratis prometido por un vendedor deben pasar siempre a una persona.

Solo N01 se resuelve con conocimiento. Las demás son de orquestación o de política y no se tocaron en esta etapa.

## 29. Conocimiento recuperado vs utilizado

- **Recuperado:** estaba disponible para la consulta. **Utilizado:** influyó en la búsqueda o en la normalización.
- **En los 54:** se recuperó y utilizó en 31 consultas de B. Hubo recuperación sin mejora en S2, S4, S6, S8, S9, S10 e I1; S4 y S6 pasaron después del arreglo.
- **Al modelo:** no llega ningún id de conocimiento; GPT solo ve los resultados del motor.
- **Producción:** 0 utilizaciones, porque está desactivado (`conocimiento-utilizado.json`).

## 30. Aprender de vendedores

`luna31_detectar_vendedores` busca evidencia explícita y le da una confianza según el tipo:

| Evidencia | Confianza |
|---|---|
| Cotización ligada a la conversación (una línea) | 0.85 |
| Cotización ligada con varias líneas | 0.60 |
| Código escrito en el mensaje del vendedor | 0.70 |
| Descripción exacta (evidencia débil) | 0.50 |

Prueba en transacción deshecha, con conversaciones sintéticas y códigos reales leídos: 10/10 (`aprendizaje-vendedores.json`). Además:
- no se propone el candidato que Luna ya tenía, ni una conversación privada, ni un mensaje del agente IA;
- nada se aprueba solo;
- repetir la detección no duplica;
- el texto pide confirmar la asociación.

En producción, Morla tuvo 5 consultas candidatas en 60 días y 0 propuestas: ningún vendedor resolvió después lo que Luna no encontró.

## 31. «Luna me pregunta» mejorado

Cada pregunta muestra:
- qué falta saber, según el tipo;
- la evidencia (cotización ligada, código en el chat, descripción, caso práctico del dueño o consulta de un cliente);
- cuántas consultas se beneficiarían;
- las búsquedas que ya se hicieron, sin repetir.

Para los vendedores hay nueve respuestas:
- crean conocimiento: es la pieza pedida, sinónimo, nombre alternativo, producto completo (ofrecer pieza sola y completo) y compatibilidad;
- solo dejan la respuesta, sin conocimiento: componente, alternativa, error del vendedor e información insuficiente.

## 32. Auditoría de fotografías (sin aprendizaje visual)

- **Datos (`fotografias.json`):** bandeja 0, 17 fotos no reconocidas en el registro y 353 imágenes recibidas por Morla en 30 días.
- **Hallazgos:**
  - las 17 son del 21 y 22/12, antes de que existiera la bandeja, y el disparador solo toma registros nuevos;
  - 16 de las 17 no apuntan al mensaje de la imagen;
  - desde el 23/12 no hubo fotos sin reconocer en el piloto.
- **Para 3.3:**
  - registrar `foto_message_id`;
  - importar las 17 con revisión humana;
  - referencias aprobadas en `luna-referencias`.

## 33. Centro de Aprendizaje: indicadores y ficha

- **«Efecto de lo que enseñas»:**
  - conocimientos activos, desactivados y en conflicto;
  - correcciones;
  - consultas con conocimiento recuperado y consultas donde se usó;
  - productos encontrados con conocimiento;
  - conocimientos en respuestas corregidas;
  - consultas que esperan una respuesta del dueño;
  - última utilización.
- **«Consultas mejoradas» y «ventas recuperadas»:** se muestran como «sin evidencia todavía». No se atribuye ninguna venta sin un vínculo entre la consulta, la enseñanza y la factura.
- **Ficha de cada conocimiento** (`luna31_conocimiento_detalle`): qué aprendió, si está vigente, creado y aprobado por quién y cuándo, productos, motos, condiciones, versión e historial, y usos aplicados y en sombra.
- **Acciones:** Corregir (crea una versión pendiente) y «Probar en laboratorio». La prueba usa el chat privado del laboratorio con lo aprobado real de la empresa (`luna_lab_conocimiento`) y no envía nada.
- **Compatibilidades:** botón de historial de versiones.

## 34. Interruptor de cuatro estados

`luna31_config_modo`:

| Estado | Qué hace |
|---|---|
| Desactivado | Luna no usa el conocimiento |
| Solo laboratorio | Solo «Probar en laboratorio» |
| Sombra | Anota dónde lo habría usado (`uso='sombra'`), nunca lo pasa al motor |
| Activo en el piloto | Lo usa en las conversaciones del piloto actual |

Reglas:
- «Activo en el piloto» exige al menos un conocimiento real aprobado. Si falta, la base lo rechaza y la pantalla dice qué falta.
- Cambiar el porcentaje desde esa función provoca un error.
- `conocimiento_activo` queda como espejo de 3.1.

## 35. Condiciones de activación y decisión

| # | Condición | Estado |
|---|---|---|
| 1 | Año arreglado (6 casos) | PASS |
| 2 | Marca, variante y seguridad | PASS |
| 3 | Aprobación explícita JS + SQL | PASS |
| 4 | Aislamiento por empresa (10) | PASS |
| 5 | Versionado y vigencia antes de enviar | PASS |
| 6 | A/B con GPT real sin más errores críticos | PASS (0 → 0) |
| 7 | Stryker con GPT real | PASS (14/14) |
| 8 | Regresión sin cambios | PASS |
| 9 | Presupuesto dentro del límite | PASS |
| 10 | Al menos un conocimiento REAL aprobado por el dueño | **FALTA** (0) |

**Decisión:** el conocimiento queda **DESACTIVADO** en producción. Para encenderlo el dueño tiene que:
1. aprobar en «Luna me pregunta» al menos un conocimiento real, por ejemplo el caso Stryker;
2. probarlo con «Probar en laboratorio»;
3. pasar el selector a «Activo en el piloto». El porcentaje sigue en 10 %.

## 36. Privacidad

- **V1–V3:** con el conocimiento encendido, una conversación privada sigue en silencio y con 0 llamadas a GPT.
- **Pruebas 2.9.2.5-B:** pasan.
- **Preguntas:** las de conversaciones privadas siguen fuera del Centro.
- **Vendedores:** una conversación protegida no genera propuestas.
- **Evidencias:** sin teléfonos, cédulas, correos ni llaves; lo comprueba el auditor. El correo inventado de la identidad de prueba también se enmascaró.

## 37. Seguridad

- **Inyección de instrucciones:** el disparador rechaza URLs y textos con forma de orden en cualquier campo. Ningún conocimiento cambia las instrucciones de Luna.
- **Permisos:** solo un administrador aprueba y cambia el modo; el vendedor queda bloqueado.
- **Laboratorio:** `luna_lab_conocimiento` es solo para service_role. El chat privado valida sesión, rol y empresa con `luna_lab_privada`.
- **Fugas:** los tipos nuevos del laboratorio llevan `prohibidos`. Si un código de otra consulta aparece en la respuesta, es un error fatal.

## 38. Costos y proyección mensual

- **Etapa:** 329 llamadas nuevas, US$0.040223 a tarifa oficial y US$0.043870 conservador. El detalle por examen está en `costos.json`.
- **Supuestos:** US$0.000122 por llamada nueva, ≈2 llamadas por turno y 4 turnos por conversación → ≈US$0.00099 por conversación.

| Conversaciones/día | Por mes | US$/mes estimado | Extra por conocimiento |
|---|---|---|---|
| 50 | 1,500 | 1.48 | 0.07 |
| 100 | 3,000 | 2.96 | 0.15 |
| 300 | 9,000 | 8.89 | 0.44 |
| 500 | 15,000 | 14.81 | 0.74 |

La estimación supone que la caché de prompts sigue funcionando como en el laboratorio. «Extra» corresponde a los +123 tokens de entrada por consulta medidos en la corrida final.

## 39. Presupuesto

- **Límite:** US$2.00 acumulado de la etapa 2.9.2.3-C, sin reiniciar.
- **Gasto:** de US$1.03022941 a US$1.07409943 conservador (oficial de US$0.90829883 a US$0.94852164). En esta etapa: +US$0.04387 conservador, +US$0.04022 oficial, +329 llamadas.
- **Saldo:** US$0.92590057. No hizo falta pedir más autorización.

## 40. Regresión

- **Pruebas de Luna:** 16 archivos, 720 pruebas, todas pasan. 3.1.1 añade 69 pruebas en `tests/luna311.test.js`; las de 3.1 se adaptaron a la aprobación explícita.
- **Laboratorio** (los veredictos de examen100 se compararon uno por uno):

| Examen | Antes | Ahora |
|---|---|---|
| examen100 | EX-0057: 88 aprobadas / 11 parciales / 1 fallida | EX-0087: igual, 0 de 100 veredictos distintos |
| morla | — | 13/13 |
| piloto | — | 5/5 |
| verificacion | — | 1/1 |
| examen20 | — | 14/4/2, igual que antes |

- **Base 3.1 con la identidad de prueba:** 23/23 (`base-aprendizaje-31.json`).

## 41. Despliegue y estado final de producción

- **Migraciones aplicadas y registradas:** `luna_311_conocimiento.sql`, `luna_311b_preguntas_internas.sql` y `luna_lab_311.sql`.
- **Funciones:** `luna-laboratorio` v13 (luna-3.1.1) y `crm-agente` v56, sin cambios en la verificación JWT.
- **Web:** `npm run deploy`, que corre el revisor, el candado, las pruebas y la compilación (`despliegue.json`).
- **Estado final (`estado-final.json`, `produccion.json`):**
  - solo Morla tiene motor nuevo: controlado, 10 %, WhatsApp;
  - conocimiento desactivado; 0 conocimientos reales; 0 sintéticos en el banco;
  - 5 preguntas pendientes visibles, incluida la de Stryker;
  - 51 decisiones de Morla; 0 mensajes enviados por las pruebas.

## 42. Pendientes, riesgos y límites

- **Del dueño:** aprobar conocimientos reales. Sin eso, la mejora medida en el laboratorio no llega a los clientes.
- **Riesgos que siguen:**
  - variación de redacción de GPT en derivaciones (R8, R12);
  - N02, N04 y N14 (seguimiento) y N09, N19 (política), que no son de conocimiento;
  - el escenario G de Stryker no avisa que el centro está agotado.
- **Fotos:** sin aprendizaje visual; los puntos de integración para 3.3 están en §32.
- **Etapa 3.2:** no se empezó.
- **Verificación:** `node scripts/luna311/auditar.mjs` (solo lectura) vuelve a comprobar las evidencias, las huellas, el informe, producción y el presupuesto.
