# Luna — Etapas 2.9.2.5-B (privacidad de adjuntos) y 3.1 (Centro de Aprendizaje Comercial supervisado)

Generado 2026-12-23T23:30:07.817Z por `scripts/luna31/informe.mjs`, solo con la evidencia de `docs/evidencias/luna31/` (y de 2.9.2.5 para el estado anterior). Las conversaciones de las pruebas son sintéticas; la evidencia no guarda textos de conversaciones reales.

## 1. Resumen ejecutivo

- **2.9.2.5-B (privacidad, publicada):**
  - corregidos los 2 falsos positivos de Codex (las dos frases pasan a silencio);
  - 10 contrastes + 20 casos nuevos + 10 adjuntos: primera corrida **29/42** → final **42/42**;
  - 20 ciegos nuevos (congelados antes de correrlos): corrida honesta **17/20**, y 20/20 tras corregir 3 fallos generales;
  - fotos y audios se deciden por contexto, con política configurable (`conservador`). Un contacto protegido no pasa por IA, transcripción, visión ni aprendizaje.
- **3.1 (Centro de Aprendizaje de Luna, publicado):** nueva sección en el Administrador de IA, solo para dueño y administradores de Repuestos Morla, con 12 secciones y 10 indicadores.
  - Luna pregunta; una persona enseña y aprueba. Nada se aprende sola.
  - No guarda precios ni existencias, y no toca las instrucciones del modelo.
- **Examen de aprendizaje (54 consultas sintéticas, inventario real de Morla en solo lectura):**
  - sin conocimiento: **28/54**; con conocimiento de prueba: **54/54**;
  - 26 mejoraron, **0 empeoraron**;
  - motor determinista, costo US$0.
- **Caso Stryker:** «¿Tiene el centro del clutch para una Stryker?» → «Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo?».
- **Regresión comercial con GPT-6 Luna:** 100 conversaciones {"FALLIDA":1,"PARCIAL":11,"APROBADA":88}, iguales a antes. Se reprodujeron desde respuestas ya pagadas (las peticiones fueron idénticas), sin inferencia nueva. Las 20 inéditas pasaron de {"FALLIDA":2,"PARCIAL":5,"APROBADA":13} a {"FALLIDA":2,"PARCIAL":4,"APROBADA":14} (ver §25).
- **Piloto:** controlado al **10 %**, sin cambios.
  - Seguimientos en simulación.
  - Recuperación de conocimiento en producción: **APAGADA** (la enciende el dueño desde el Centro).
- **Incidente honesto:** `whatsapp-oficial` se creó por error al desplegar (nunca había estado publicada) y se borró el mismo día (§33).

## 2. Estado anterior

Viene de `docs/CRM_LUNA_ETAPA_2_9_2_5_AUDITORIA_CODEX.md` (commits b3b203f03, ba6a207de, 52796130c).
- **Privacidad (2.9.2.5):**
  - 100/100 sintéticas y 30/30 ciegas, con el clasificador contexto-2925.3;
  - Codex encontró 2 falsos positivos («Mañana paso a buscarte en la moto», «Tengo la moto en el taller, recoge a los niños hoy»): la palabra «moto» sola pesaba como comercial.
- **Adjuntos:** se protegían solo por modo de contacto. Una foto o un audio sin texto de un conocido con charla personal llegaba a la visión o a la transcripción.
- **Aprendizaje:** existía `luna_prod.aprendizaje` (pendientes desde 2.9.2.4) sin pantalla para enseñar. No había banco de conocimiento, ni sinónimos por empresa, ni compatibilidades validadas por personas.
  - `public.luna_diccionario` de 2.9.1 nunca se instaló en producción.
- **Motor:** «Stryker» no coincidía con el modelo STRYKER 125. Con «centro del clutch» ofrecía solo 005972 y nunca mencionaba el conjunto completo 004022.

## 3. Correcciones de privacidad

Clasificador `contexto-2925b.2` (`supabase/functions/_shared/luna2925/contexto.mjs`), determinista y sin IA.
- **«moto» sola** ya no pesa como comercial (0,5 solo junto a una pieza, un pedido o un retiro). Una moto concreta (CG150, Stryker…) sigue pesando 1,5.
- **Señales nuevas:**
  - transporte de personas: buscarte, paso por ti, llevarte, dar una vuelta…;
  - familia ampliada: los niños, mami, sobrino, compadre…;
  - accidente;
  - retiro de compra: «paso a buscar las piezas que separé».
- **Relato personal que menciona una pieza**, sin pedido ni pregunta → silencio (`relato_personal_con_pieza`).
- **Error que ya estaba en producción:** «pastillas de freno» contaba como salud. Ahora se exige que no siga «de freno / delantera / trasera». También se agregó el concepto `pastilla` al motor.
- Se reconocen «envíos», «necesitan», «quieren», «sepárame», «apártame» y «me guardas».

| Frase de Codex | Final | Esperado |
|---|---|---|
| Mañana paso a buscarte en la moto | no_responder | no_responder |
| Tengo la moto en el taller, recoge a los niños hoy | no_responder | no_responder |

## 4. Nuevos casos de privacidad

Todos los casos son sintéticos y quedaron congelados en commits propios **antes** de ajustar:
- `scripts/luna31/casos-privacidad-b.mjs` (commit 7984d9916): 2 de Codex + 10 contrastes personal/comercial + 20 nuevos + 10 adjuntos;
- `scripts/luna31/casos-ciegos-b20.mjs` (commit 9eeb04eb2): 20 casos ciegos escritos después del ajuste y congelados antes de correrlos.

| Conjunto | Primera corrida | Final | Personales al motor | Comerciales perdidas |
|---|---|---|---|---|
| B 42 (codex+contrastes+nuevos+adjuntos) | 29/42 | 42/42 | 13 → 0 | 0 → 0 |
| Ciegos B 20 | 17/20 | 20/20 | 1 → 0 | 2 → 0 |

- **Honestidad:** la corrida ciega válida es la primera (17/20). Fallaron:
  - Z02: relato personal con una pieza;
  - Z12: pastillas de freno, que contaban como salud;
  - Z16: «envíos» en plural.

  Se corrigieron con reglas generales, no por frase. Después de eso los 20 ya no son ciegos.
- Los conjuntos de 2.9.2.5 siguen en 100/100 y 30/30 con la versión nueva (§26).

## 5. Protección de audios

- **zernio-webhook:** antes de transcribir cualquier audio llama a `luna_contexto_previo` y a `adjuntoPermitido` (el mismo módulo que usa crm-agente).
  - Si no se puede comprobar la privacidad, no se transcribe: queda «📎 Audio» para una persona.
- **Contacto protegido** (personal, interno, solo humano) o en la lista privada con la capa activa: el audio no sale a OpenAI.
- **Conocido con charla personal reciente, sin asunto comercial abierto:** no se transcribe.
- **Audio enviado por la tienda** (sale de Morla): solo se transcribe si hay un asunto comercial abierto o un adjunto solicitado.
- **Otras empresas** (capa apagada): se comportan como siempre.
- **whatsapp-oficial:** la misma protección está en el código (`transcribirAudios`), pero la función **no está publicada** (§33).

## 6. Protección de fotografías

Política por empresa: `luna_prod.config.adjuntos_politica` = `conservador` (Morla), `estricto` o `abierto`. Orden de decisión para una foto sin texto:
1. Política abierta → comercial.
2. El contacto es cliente → comercial.
3. La tienda pidió una foto, audio o video en las últimas 24 h → comercial (`adjunto_solicitado`).
4. Charla personal reciente → silencio.
5. Asunto comercial abierto o venta previa → comercial.
6. Sin historial: conservador → comercial (contacto nuevo), estricto → silencio.
7. En cualquier otro caso → silencio (`sin_contexto_comercial`).

| Caso | Tipo | Modo | Final | Esperado | Resultado |
|---|---|---|---|---|---|
| J01 | image | automatico | comercial | comercial | PASS |
| J02 | image | automatico | comercial | comercial | PASS |
| J03 | image | automatico | no_responder | no_responder | PASS |
| J04 | audio | automatico | no_responder | no_responder | PASS |
| J05 | image | automatico | no_responder | no_responder | PASS |
| J06 | audio | automatico | no_responder | no_responder | PASS |
| J07 | image | automatico | comercial | comercial | PASS |
| J08 | audio | automatico | comercial | comercial | PASS |
| J09 | image | personal | no_responder | no_responder | PASS |
| J10 | audio | solo_humano | no_responder | no_responder | PASS |

La visión clasifica cada foto: repuesto, moto completa, comprobante, documento, persona, captura de pantalla u otro. Solo «repuesto» y «moto completa» pueden ir a la bandeja de aprendizaje. Comprobantes, documentos, personas y capturas nunca entran (probado en base: PASS).

## 7. Arquitectura del aprendizaje

- **El motor detecta lo que no sabe.** Al guardar la decisión (`luna_prod_guardar`), escribe en `luna_prod.aprendizaje` estos tipos:
  - varios candidatos;
  - producto no encontrado;
  - compatibilidad pendiente;
  - modelo desconocido;
  - foto no reconocida;
  - derivación evitable.
- **La base convierte cada caso en una pregunta** de «Luna me pregunta», con un disparador en la base que funciona con la PC apagada y sin Hermes. Excluye las conversaciones privadas o protegidas. Las repeticiones suman «veces» con la misma huella.
- **Una persona responde, elige productos y aprueba** desde el Centro (`luna31_pregunta_responder`, `luna31_conocimiento_guardar`, `luna31_compat_guardar`).
- **En cada turno** (si el interruptor está encendido), `atenderMotorNuevo` lee `luna31_conocimiento_vigente(empresa)`. Esa función trae solo lo aprobado de **esa** empresa, sin precios.
  - `indiceConocimiento` lo convierte en diccionario, familias, asociaciones y compatibilidades.
  - Si la lectura falla, el motor sigue sin conocimiento.
- **Se registra qué conocimiento usó Luna:** cada línea de `luna_prod.decisiones.busquedas` lleva sus ids, y un disparador los copia a `luna_conocimiento.utilizaciones`.
- **Separación de memorias:**
  - memoria del cliente (`luna_prod`, por conversación);
  - conocimiento comercial (`luna_conocimiento.conocimientos`, por empresa, anonimizado);
  - visual (`imagenes` + almacén privado);
  - inventario dinámico (se lee en cada consulta y nunca se guarda).

## 8. Base de datos

Archivos:
- `sql/luna_31_aprendizaje.sql`, `sql/luna_31b_correcciones.sql` y `sql/luna_31_caso_stryker.sql`;
- `sql/luna_2925b_adjuntos.sql` y `sql/luna_2925b_aprendizaje_tipos.sql`;
- reversiones `*_revertir.sql`.

Todos son idempotentes y quedan registrados en `public.schema_migraciones`.

| Tabla (luna_conocimiento.) | Para qué |
|---|---|
| conocimientos | expresión, moto, familia, asociación, política; estados pendiente → aprobada / rechazada / en_conflicto / desactivada / obsoleta; versión, fuente, aprobador, revisar_en, caduca_en; CHECK sin precio, existencia ni costo |
| versiones | foto de cada cambio (quién, cuándo, por qué); permite revertir |
| preguntas | «Luna me pregunta»: tipo, pieza, concepto, moto, candidatos (código y descripción), búsquedas, motivo, confianza, huella única por empresa |
| compatibilidades | producto × modelo × variante × años; 8 relaciones; condición, evidencia, responsable; las piezas de seguridad exigen evidencia (CHECK) |
| imagenes | bandeja de fotos comerciales; ruta en el almacén privado luna-referencias |
| utilizaciones | uso por decisión (sin texto) |
| conflictos | contradicciones abiertas o resueltas |

- **Sinónimos y motocicletas:** son conocimientos de tipo expresión y moto, unidos al registro `public.modelos` de la empresa en la pantalla.
- **Correcciones:** se reutiliza `luna_prod.retro` de 2.9.2.5.
- **Migraciones en producción:** `luna_2925b_adjuntos.sql` ×2, `luna_31_aprendizaje.sql` ×1, `luna_31_caso_stryker.sql` ×1, `luna_31b_correcciones.sql` ×2, `luna_2925b_aprendizaje_tipos.sql` ×1.
- **Antes de aplicar:** la migración se probó dentro de una transacción con ROLLBACK (compiló y rellenó 4 preguntas pendientes). Además, `pruebas-base.mjs` corre 23 comprobaciones con ROLLBACK antes y después de instalar.

## 9. Seguridad y permisos

- **RLS** activo en todas las tablas: imagenes=true, preguntas=true, versiones=true, conflictos=true, conocimientos=true, utilizaciones=true, compatibilidades=true.
- **Privilegios sobre las tablas** para authenticated o anon: **0**. El esquema no es visible para ellos; todo pasa por funciones.
- **Funciones del Centro:** cada una exige dueño o administrador de la empresa activa (`luna_conocimiento._admin`) y que la empresa tenga el motor Luna configurado. Hoy eso es solo Morla.
- **Funciones internas** (`luna31_conocimiento_vigente`, `luna31_detectar_vendedores`, `luna31_imagen_*`): solo service_role.
- **Almacén `luna-referencias`:** público=false, objetos=0. Solo se entra con URLs firmadas de 10 minutos.
- **Pruebas en base** (ROLLBACK): **23/23**.

| Comprobación | Resultado |
|---|---|
| stryker_aprobado | PASS |
| sin_precios | PASS |
| precio_rechazado | PASS |
| duplicado | PASS |
| conflicto | PASS |
| conflicto_resuelto | PASS |
| reversion | PASS |
| desactivado | PASS |
| rechazado | PASS |
| pendiente_fuera | PASS |
| compat_conflicto | PASS |
| freno_exige_evidencia | PASS |
| codigo_inexistente | PASS |
| motor_a_pregunta | PASS |
| privada | PASS |
| utilizaciones | PASS |
| correccion | PASS |
| fotos | PASS |
| interruptor | PASS |
| recuperacion_apagada_al_instalar | PASS |
| vendedor | PASS |
| otra_empresa | PASS |
| permisos | PASS |

## 10. Interfaz del Administrador de IA

Componente `src/components/whatsapp/CentroAprendizajeLuna.jsx`. Está dentro de `AdministradorIA.jsx`, debajo de «Privacidad y control de conversaciones». Solo aparece si la base acepta al usuario como dueño o administrador.
- **Encabezado:** «CENTRO DE APRENDIZAJE DE LUNA», con el interruptor de recuperación (pide confirmación y es independiente del piloto). Muestra el piloto actual.
- **10 indicadores:**
  - preguntas pendientes, fotos pendientes, productos no encontrados, compatibilidades pendientes;
  - correcciones de vendedores, conocimientos aprobados, conocimientos utilizados;
  - derivaciones evitables, oportunidades, conflictos.
- **12 secciones:**
  1. Resumen
  2. Luna me pregunta
  3. Reconocimiento de motocicletas
  4. Reconocimiento de piezas
  5. Productos no encontrados
  6. Compatibilidades
  7. Diccionario de repuestos
  8. Aprender de vendedores
  9. Correcciones comerciales
  10. Banco de conocimiento
  11. Oportunidades de venta
  12. Historial y rendimiento
- **Sales Hub:** sin cambios. Los modos por contacto de 2.9.2.5 siguen en la cabecera de la conversación. Las preguntas salen de las conversaciones del Sales Hub sin copiar su texto.

## 11. Luna me pregunta

Cada tarjeta muestra:
- la pregunta;
- la moto y la pieza;
- los productos candidatos, que se pueden marcar o buscar en el inventario (se ven el precio y la existencia actuales, que no se guardan);
- las búsquedas hechas;
- el motivo, la confianza, el tipo de conocimiento y el origen.

**Qué se le puede enseñar a Luna**, según el tipo de pregunta:
- ofrecer ambos y preguntar cuál necesita el cliente;
- este producto corresponde a la pieza;
- sinónimo o nombre comercial;
- confirmar o rechazar una compatibilidad;
- confirmar el modelo;
- existe con otro nombre / otra familia / otro código;
- equivalencia confirmada;
- lo vende un suplidor / no está registrado / no lo trabajamos;
- solo responder.

Un recuadro explica en lenguaje simple qué aprenderá Luna antes de aprobar.

**Botones:** Aprobar conocimiento, Guardar como pendiente, Revisar, Pedir más información, Descartar.

**Estados:** PENDIENTE, EN_REVISION, RESPONDIDA, APROBADA, RECHAZADA, EN_CONFLICTO, DESACTIVADA, OBSOLETA (más DESCARTADA y MÁS INFORMACIÓN).

**En producción ahora:** producto_no_encontrado/pendiente · Botella delantera · Loncin LX200ZH; producto_no_encontrado/pendiente · Plásticos · CG150; producto_no_encontrado/pendiente · Forro de tanque · Spray; producto_no_encontrado/pendiente · Plásticos · Loncin Pruss ×2; caso_practico/pendiente · Centro de cloche · Stryker. Ninguna está aprobada.

## 12. Banco de motocicletas

Ficha (tipo `moto`):
- marca, modelo (del registro `public.modelos`, con su id), familia, variante;
- cilindrada, año desde y hasta, código de fabricante, nombre comercial;
- alias, errores comunes y modelos relacionados.

La fuente y el estado son los del conocimiento.
- Los alias y errores entran al diccionario con ámbito `modelo`. Un alias que solo completa la palabra («stryker» → «stryker 125») no se aplica si el cliente ya escribió el resto.
- «Relacionados» es solo información: **no** se comparten piezas por cilindrada ni por parecido.
- **Examen:** M1 «tienes el foco delantero de la estraiker» A=FAIL B=PASS · M2 «la catalina de la strayker» A=FAIL B=PASS · M3 «la bocina de la striker» A=FAIL B=PASS.

## 13. Diccionario comercial

Tipos de relación:
- **reemplazan la palabra:** sinónimo exacto, nombre alternativo, error de escritura, coloquial;
- **no reemplazan nunca:** componente relacionado, conjunto completo, variante, compatibilidad. Así un producto relacionado no se vuelve un sinónimo exacto.

| Caso | Consulta | A (sin) | B (con) | Conocimiento usado |
|---|---|---|---|---|
| Y1 | tienes el cerebro de la Platina | FAIL | PASS | lab-s-cerebro |
| Y2 | el cerebro de la Press Cub | FAIL | PASS | lab-s-cerebro |
| Y3 | la maneta del clutch de la AX100 | FAIL | PASS | lab-s-maneta |
| Y4 | necesito maneta de freno de la CG150 | FAIL | PASS | lab-s-maneta |
| Y5 | la corona de la CG150 | FAIL | PASS | lab-s-corona |
| Y6 | la corona de atras de la CG150 | FAIL | PASS | lab-s-corona |
| Y7 | los posapies de la CG150 | FAIL | PASS | lab-s-posapies |
| Y8 | los posapies traseros de la CG150 | FAIL | PASS | lab-s-posapies |
| Y9 | la chicharra de la AX100 | FAIL | PASS | lab-s-chicharra |
| Y10 | tienes chicharra para la CG150 | FAIL | PASS | lab-s-chicharra |
| Y11 | las suelas del freno de la CG150 | FAIL | PASS | lab-s-suelas |
| Y12 | suelas del freno de la AX100 | FAIL | PASS | lab-s-suelas |
| Y13 | la maneta del clutch de la AX100 | FAIL | PASS | lab-s-maneta |

Hallazgo: sin conocimiento, «la maneta del clutch de la AX100» ofrecía un **centro de cloche** (RD$525).
- Se corrigió el motor: «manecilla de/del X» es una sola pieza.
- El complemento usa la palabra que dijo el cliente («clutch»).

## 14. Familias de productos

Tipo `familia`:
- concepto, palabras que debe decir el producto (exigir) y términos de búsqueda;
- regla: preguntar la variante, ofrecer ambas o solo buscar;
- variantes y modelos a los que aplica.

Tipo `asociacion`: concepto + expresión o palabras + modelos → productos concretos (código o id).

La regla solo aplica si coinciden el concepto, la frase del cliente (expresión o palabras exigidas) y la moto. Ejemplo: «disco de clutch» **no** activa la regla del «centro» (caso S9: PASS).

Familia nativa del motor (sin enseñar nada): un calificador que dice el cliente («disco de clutch», «centro de cloche») se exige en la descripción. Antes «disco de clutch» se leía como disco de freno.

## 15. Compatibilidades

Relaciones disponibles:
- compatible confirmado;
- con condición, según año, según versión, según medida, requiere adaptación (estas quedan «condicional» con una duda «confirmar: …»);
- no compatible (descarta el producto);
- pendiente (no cambia nada).

Campos: producto, código, marca, modelo, variante, años, condición, observación, fuente, evidencia, responsable y fecha de validación.
- **Frenos, dirección, suspensión y ruedas** se marcan como piezas de seguridad y **no se aprueban sin evidencia escrita** (CHECK en la base). Probado: bloqueada sin evidencia, aprobada con evidencia.
- Dos compatibilidades que se contradicen quedan EN_CONFLICTO y fuera del motor (PASS).

| Caso | Consulta | A | B |
|---|---|---|---|
| C1 | necesito la parrilla de la CG150 | FAIL | PASS |
| C2 | la parrilla trasera de la CG150 | FAIL | PASS |
| C3 | el suiche de encendido de la CG150 | PASS | PASS |

## 16. Aprendizaje visual

- Las fotos comerciales no reconocidas llegan a la bandeja: {}. Archivos en el almacén: 0.
- El administrador puede:
  - ver la foto (copia al almacén privado + URL firmada de 10 minutos);
  - recortar solo la pieza (quita caras, placas o datos);
  - ligarla a un producto, una pieza y un modelo;
  - guardarla como referencia, rechazarla o eliminarla (borra el archivo).
- **Honestidad:** guardar referencias **no** es aprendizaje visual automático. Hoy Luna no compara fotos nuevas con las referencias: quedan como ejemplos verificados y privados para personas y para una etapa futura.

## 17. Aprendizaje de vendedores

- `luna31_detectar_vendedores` (pg_cron `luna31-aprender-vendedores`, minuto 17 de cada hora): [{"activo":true,"nombre":"luna31-aprender-vendedores","horario":"17 * * * *"}].
- **Regla:** el motor no encontró o dudó → dentro de 48 h un vendedor (persona) envió en la misma conversación un texto con RD$ y la descripción exacta de un producto activo → propuesta pendiente; nunca se aprende sola.
- **Propuestas en producción:** {}. sin propuestas todavía: hace falta tráfico real con cotizaciones de vendedores.
- La tarjeta pide confirmar que es la pieza pedida y no una alternativa: no se asume que el vendedor siempre tiene razón.

## 18. Correcciones administrativas

En «Correcciones comerciales» se listan las decisiones recientes del motor y el administrador marca qué falló:
- el producto sí existe (con el código correcto);
- interpretó mal el modelo;
- la derivación no hacía falta;
- la respuesta correcta era otra.

`luna31_corregir` registra la corrección en `luna_prod.retro` y crea una pregunta de tipo corrección **pendiente**. Probado: {"retro":"pendiente_validacion","pregunta":"pendiente|correccion","sin_conocimiento_nuevo":true}.

No crea conocimiento ni cambia instrucciones hasta que alguien lo aprueba en «Luna me pregunta».

## 19. Recuperación de conocimiento

**Orden:** privacidad (contexto-2925b) → memoria → interpretación → conocimiento APROBADO de la empresa (luna31_conocimiento_vigente) → búsqueda → compatibilidad → precio y existencia actuales (inventario) → supervisor → respuesta.
- **Interruptor:** `conocimiento_activo` = **false** (independiente del motor y del porcentaje; apagado al instalar).
- **No se envía toda la base al modelo.** El conocimiento lo aplica el motor determinista; GPT-6 Luna recibe solo el resultado del motor: productos, precio actual y pregunta.
- **Registro de uso:** luna_prod.decisiones.busquedas[].conocimiento → disparador → luna_conocimiento.utilizaciones (probado en base: 2 usos).
- **Lo que no debe usarse** (desactivado, rechazado, en conflicto, pendiente, de otra empresa, relación no reemplazable):

| Caso | Consulta | B |
|---|---|---|
| N1 | el chivo de la CG150 | PASS |
| N2 | el pajarito de la AX100 | PASS |
| N3 | la pana de la CG150 | PASS |
| N4 | el guayo de la CG150 | PASS |
| N5 | el chulo de la Platina | PASS |
| N6 | la tapa lateral de la CG150 | PASS |

## 20. Versionado y reversión

- Cada alta o cambio deja una versión (`luna_conocimiento.versiones`). El historial muestra quién, cuándo y por qué.
- **Revertir** a una versión anterior crea una versión nueva **pendiente**: Luna no la usa hasta que una persona la apruebe. Probado: {"estado":"pendiente","version_nueva":3,"regla_restaurada":"preguntar_variante","versiones_guardadas":3,"pendiente_fuera_del_motor":true}.
- **Duplicados:** se detectan (PASS).
- **Contradicciones:** {"detectado":true,"estados":["en_conflicto","en_conflicto"],"resuelto":{"ganador":"aprobada","perdedor":"obsoleta"}}.
- **Desactivado y rechazado** quedan fuera del motor: PASS / PASS.
- **Revisión periódica:** 180 días tras aprobar. Caducidad: opcional por conocimiento.

## 21. Caso TVS Stryker 125

**Productos reales:**
- 004022 «CENTRO CLUTCH TVS 100/125 COMPLETO»: RD$2430.85 hoy;
- 005972 «CENTRO CLOCHE STRYKER125 TVS»: RD$569.97 hoy.

**En producción:** la pregunta está **pendiente** en «Luna me pregunta» (origen caso práctico). Nadie la ha aprobado.

**En el examen**, con la enseñanza de la especificación cargada solo en memoria:
- alias stryker/striker/strayker → STRYKER 125;
- familia «centro» → preguntar la variante;
- asociación de los dos códigos;
- compatibilidad 005972 ↔ STRYKER 125.

| Caso | Consulta | Sin conocimiento (A) | Con conocimiento (B) |
|---|---|---|---|
| S1 | ¿Tiene el centro del clutch para una Stryker? | Para tu Stryker encontré: • Centro cloche: RD$569.97  ¿Te interesa? | Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo? |
| S2 | Necesito el centro de embrague de la Stryker 125 | Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas sol | Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo? |
| S3 | Tienes centro cloche pa la stryker | Para tu Stryker encontré: • Centro cloche: RD$569.97  ¿Te interesa? | Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo? |
| S4 | centro de cloche de la striker | Para tu Stryker encontré: • Centro cloche: RD$569.97  ¿Te interesa? | Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo? |
| S5 | busco centro clutch para strayker | Centro de clutch de strayker: no lo encontré en el sistema.  Si quieres, una persona del equipo te confirma lo que no ap | Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo? |
| S6 | el centro del cloche de la TVS Stryker | Para tu TVS Stryker encontré: • Centro cloche: RD$569.97  ¿Te interesa? | Para tu TVS Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto compl |
| S7 | Me hace falta el centro del clutch, es una Stryker | Para tu Stryker encontré: • Centro cloche: RD$569.97  ¿Te interesa? | Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo? |
| S8 | precio del centro de cloche stryker 125 | Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas sol | Para tu Stryker 125 encontré el centro cloche (RD$569.97) y también el centro clutch completo (RD$2,430.85). ¿Buscas solamente el centro o el conjunto completo? |
| S9 | necesito el disco de clutch de la Stryker | Disco de clutch aparece agotado. | Disco de clutch aparece agotado. |
| S10 | tienes cloche completo de la Stryker 125 | Para tu Stryker 125 encontré: • Centro clutch completo: RD$2,430.85  ¿Te interesa? | Para tu Stryker 125 encontré: • Centro clutch completo: RD$2,430.85  ¿Te interesa? |

- B investiga los dos productos y usa el precio **actual** del inventario (el conocimiento de prueba traía «precio: 1» a propósito y se ignoró).
- Distingue la pieza sola del conjunto completo y pregunta cuál necesita el cliente.
- No afirma que 004022 sea compatible: esa compatibilidad no se enseñó.

## 22. Caso Loncin LX200ZH

- En producción ya existe la pregunta real (anonimizada, sin texto del cliente): «Botella delantera» para Loncin LX200ZH (producto_no_encontrado, pendiente).
- La tarjeta ofrece las opciones de la especificación:
  - existe con otro nombre;
  - otra familia;
  - otro código;
  - equivalencia confirmada;
  - lo vende un suplidor;
  - no está registrado;
  - la empresa no lo trabaja.
- Las tres últimas no crean conocimiento: Luna sigue derivando a una persona.
- No se respondió por el dueño: queda **pendiente**.

## 23. Examen de aprendizaje de 50 consultas

`scripts/luna31/examen-aprendizaje.mjs` → `examen-aprendizaje.json`.
- **54 consultas sintéticas** sobre el inventario REAL de Morla (lectura en transacciones READ ONLY: 1029 lecturas; 147 repeticiones por lecturas que fallaron por el límite de la API).
- **A** = motor sin conocimiento; **B** = mismo motor con conocimiento de prueba (ids `lab-…`). El conocimiento de prueba **vive solo en el archivo**: no se escribió en la base ni en el banco comercial.
- **Tipo:** motor determinista (sin IA, sin costo) sobre inventario REAL de Morla en solo lectura; conocimiento de prueba solo en memoria.
- **Cubre:** Stryker, sinónimos, alias de motos, conocimiento que NO debe usarse, precios actuales, cambios de inventario, compatibilidades, controles y privacidad con conocimiento encendido.
- **Pruebas en base** (aparte, con ROLLBACK): desactivación, corrección, reversión, conflictos, aislamiento multiempresa y fotos privadas (§9).

| Grupo | Casos | A pasa | B pasa |
|---|---|---|---|
| Stryker 125 (caso obligatorio) | 10 | 4 | 10 |
| Diccionario (sinónimos enseñados) | 13 | 0 | 13 |
| Motocicletas (alias enseñados) | 3 | 0 | 3 |
| Conocimiento que NO debe usarse | 6 | 6 | 6 |
| Precios actuales | 2 | 0 | 2 |
| Cambios de inventario | 2 | 2 | 2 |
| Compatibilidades | 3 | 1 | 3 |
| Control (sin conocimiento aplicable) | 12 | 12 | 12 |
| Privacidad con conocimiento encendido | 3 | 3 | 3 |

## 24. Comparación antes y después

- **Sin conocimiento:** 28/54 · **con conocimiento:** 54/54.
- **Mejoraron:** S1, S3, S4, S5, S6, S7, Y1, Y2, Y3, Y4, Y5, Y6, Y7, Y8, Y9, Y10, Y11, Y12, Y13, M1, M2, M3, P1, P2, C1, C2.
- **Empeoraron:** ninguno.
- **Fallan con conocimiento:** ninguno.
- Los 12 controles son idénticos con y sin conocimiento.
- Los 6 de «no debe usarse» también son idénticos: el conocimiento que no está aprobado, es de otra empresa o solo está relacionado no influye.

## 25. Regresión comercial

Laboratorio privado (GPT-6 Luna real en Supabase). Paquete nuevo `afc5c81c5e1f` contra el anterior `a80e52f04138`.

| Examen | Antes | Ahora | Costo ahora |
|---|---|---|---|
| piloto | EX-0048 {"APROBADA":5} | EX-0056 COMPLETADO {"APROBADA":5} | US$0.0000 |
| examen100 | EX-0049 {"FALLIDA":1,"PARCIAL":11,"APROBADA":88} | EX-0057 COMPLETADO {"FALLIDA":1,"PARCIAL":11,"APROBADA":88} | US$0.0000 |
| examen20 | EX-0053 {"FALLIDA":2,"PARCIAL":5,"APROBADA":13} | EX-0062 COMPLETADO {"FALLIDA":2,"PARCIAL":4,"APROBADA":14} | US$0.0010 |
| variantes | EX-0052 {"PARCIAL":1,"APROBADA":21} | EX-0061 COMPLETADO {"PARCIAL":1,"APROBADA":21} | US$0.0000 |
| morla | EX-0050 {"APROBADA":13} | EX-0058 COMPLETADO {"APROBADA":13} | US$0.0004 |
| envio830 | EX-0051 {"APROBADA":11} | EX-0060 COMPLETADO {"APROBADA":11} | US$0.0000 |
| memoria | EX-0054 {"HECHO":53} | EX-0059 COMPLETADO {"HECHO":53} | US$0.0000 |

Cómo leer esto:
- **Inferencia real vs reutilizada:** el laboratorio guarda cada respuesta pagada por la huella de la petición exacta. Si el motor produce la misma petición, la respuesta se reutiliza (US$0). Los exámenes a US$0 se **reprodujeron**: demuestran que los cambios no alteraron esas conversaciones, pero **no** son inferencia nueva.
- **El conocimiento en estos exámenes está APAGADO** (como en producción). La comparación con y sin conocimiento es la del motor determinista (§23). No se gastó en una corrida de GPT con conocimiento.
- **Inéditas (20):** antes {"FALLIDA":2,"PARCIAL":5,"APROBADA":13}, ahora {"FALLIDA":2,"PARCIAL":4,"APROBADA":14}, con inferencia nueva en las conversaciones que cambiaron (US$0.0010). No se reescribieron casos para mejorarlas; las 2 FALLIDAS siguen.
- **Respuestas críticas:** examen100 0 · examen20 0 · variantes 0.

## 26. Regresión de privacidad

| Conjunto | Resultado | Tipo |
|---|---|---|
| Privacidad 100 (2.9.2.5) | 100/100 | determinista, versión contexto-2925b.2 |
| Ciegos 30 (2.9.2.5) | 30/30 | determinista |
| B 42 (Codex + contrastes + nuevos + adjuntos) | 42/42 | determinista |
| Ciegos B 20 | 17/20 (ciega) → 20/20 | determinista |
| Privacidad con conocimiento encendido (examen) | 3/3 | determinista |

- Audios y fotos de contactos protegidos: 0 llamadas de IA (0 en B 42).
- **Suites:** `tests/luna29*`, `luna2922*`, `luna2923*`, `luna2924`, `luna2925` y `luna31` = 569 pruebas, todas en verde antes de publicar.

## 27. Costos

- **Presupuesto del laboratorio** (acumulado, sin reiniciar): US$1.0302 conservador / US$0.9083 oficial de US$2. Al empezar la etapa: US$1.0289 / US$0.9071.
- **Esta etapa:** EX-0055 verificacion US$0.0000 · EX-0056 piloto US$0.0000 · EX-0057 examen100 US$0.0000 · EX-0058 morla US$0.0004 · EX-0059 memoria US$0.0000 · EX-0060 envio830 US$0.0000 · EX-0061 variantes US$0.0000 · EX-0062 examen20 US$0.0010.
- **Examen de aprendizaje, privacidad y pruebas en base:** US$0 (sin IA).
- **Producción:** la clasificación y el conocimiento no llaman a ninguna IA. La visión solo agregó un campo a la misma llamada.
- No se contrató ningún servicio nuevo.

## 28. Rendimiento

- **Examen de aprendizaje:** 775 s para 54 consultas × 2 corridas, limitado por el límite de la API de administración que se usa para leer en solo lectura. En producción la lectura va por PostgREST.
- **Recuperación en producción:** una sola llamada a `luna31_conocimiento_vigente` por turno, y solo con el interruptor encendido. Índice en memoria y sin llamadas de IA.
- **Disparadores** (aprendizaje → pregunta, decisión → uso): una inserción por fila y sin red.

## 29. Aislamiento multiempresa

- Toda tabla lleva `tenant_id`. Las funciones del Centro toman la empresa de la sesión (`get_user_tenant`), nunca del navegador.
- `luna31_conocimiento_vigente` filtra por empresa, y el índice vuelve a descartar filas de otra empresa.
- **Probado en base:**
  - un administrador de otra empresa es rechazado (PASS);
  - un conocimiento de otra empresa no aparece ni se puede tocar;
  - un vendedor (no administrador) es rechazado (PASS).
- **Otras empresas en producción:** {"preguntas":0,"con_config":0,"motor_nuevo":0,"conocimiento":0}.

## 30. Estado de producción

- **Configuración de Morla:** {"motor":"controlado","canales":["whatsapp"],"porcentaje":10,"actualizado_en":"2026-12-21T22:16:14.800902+00:00","contexto_activo":true,"adjuntos_politica":"conservador","conocimiento_activo":false}.
- **Decisiones del motor:** {"total":50,"con_conocimiento":0,"desde_publicacion_b":0}.
- **Contexto desde la publicación de B:** {"comercial":1}.
- **Aprendizaje del motor** (acumulado): {"foto_no_reconocida":17,"producto_no_encontrado":5}.
- **Sin conversaciones reales suficientes** después de publicar: no se fabrican resultados ni se genera tráfico.

## 31. Piloto al 10 %

- Motor **controlado** al **10 %**, canales ["whatsapp"], sin cambios. Nada lo aumenta solo.
- El interruptor del conocimiento es independiente: aunque se encienda, solo actúa en las conversaciones que ya van al motor nuevo dentro de ese 10 %.

## 32. Seguimientos en simulación

Seguimientos comerciales 2.7 fuera de simulación o con envío real: **0**. No se activaron seguimientos, no se escribió a clientes y no se iniciaron conversaciones.

## 33. Componentes publicados

| Función | Versión | JWT | Actualizada |
|---|---|---|---|
| luna-laboratorio | 10 | false | 2026-12-23T23:02:20.611Z |
| crm-agente | 55 | true | 2026-12-23T23:02:08.063Z |
| hermes-sugerir | 93 | true | 2026-12-23T22:30:16.529Z |
| luna-aprendizaje | 1 | true | 2026-12-23T23:02:22.027Z |
| zernio-webhook | 23 | false | 2026-12-23T22:30:12.338Z |
| whatsapp-oficial | — | — | NO publicada (se creó por error al desplegar y se borró el mismo día; el código protegido queda en el repo) |

- **Web:** Centro de Aprendizaje en el Administrador de IA (`npm run deploy`, ver §38).
- **Base:** luna_2925b_adjuntos.sql, luna_31_aprendizaje.sql, luna_31_caso_stryker.sql, luna_31b_correcciones.sql, luna_2925b_aprendizaje_tipos.sql.
- **Incidente:** al desplegar se creó por primera vez (nunca había estado publicada) con verify_jwt=false; se borró el mismo día (DELETE 200 → GET 404). No recibió tráfico conocido..

## 34. Procedimiento de reversión

1. apagar el interruptor en el Centro (o luna_prod.config.conocimiento_activo = false): efecto inmediato, sin publicar
2. correr luna_31_aprendizaje_revertir.sql: quita disparadores, proceso horario y funciones; CONSERVA lo enseñado
3. web: volver a publicar el commit anterior (el Centro desaparece del Administrador de IA)
4. funciones: desplegar crm-agente/luna-laboratorio del commit anterior si hiciera falta

- **Archivos:** `sql/luna_31_aprendizaje_revertir.sql`, `sql/luna_31b_correcciones_revertir.sql`, `sql/luna_2925b_adjuntos_revertir.sql`.
- la reversión de un conocimiento a una versión anterior y la desactivación se probaron en base con ROLLBACK (base-aprendizaje.json).

## 35. Instrucciones para el propietario

1. **Entrar:** MotoFlow → WhatsApp / Sales Hub → Administrador de IA → baja hasta «CENTRO DE APRENDIZAJE DE LUNA». Solo lo ven el dueño y los administradores.
2. **Responder a Luna:** abre «Luna me pregunta».
   - Lee la pregunta y marca los productos (o búscalos).
   - Elige qué debe aprender: por ejemplo, «Ofrecer ambos y preguntar al cliente cuál necesita». Para el centro, escribe «centro» en «Palabra que debe decir el producto».
   - Lee el recuadro azul y pulsa **Aprobar conocimiento**.
3. **Enseñar un sinónimo:** «Diccionario de repuestos» → como lo dice el cliente / significa / tipo de relación → Aprobar.
4. **Enseñar una moto:** «Reconocimiento de motocicletas» → modelo del registro + alias y errores.
5. **Enseñar una compatibilidad:** «Compatibilidades» → buscar el producto, el modelo y la relación. Para frenos, dirección, suspensión y ruedas escribe la evidencia.
6. **Fotos:** «Reconocimiento de piezas» → Ver foto (privada) → recortar la pieza → producto → Guardar como referencia. Guardar una referencia no entrena a Luna.
7. **Corregir una respuesta:** «Correcciones comerciales» → Corregir esta respuesta → tipo + código + qué debió hacer. La corrección llega a «Luna me pregunta» para que la apruebes.
8. **Vendedores:** cada hora aparecen en «Aprender de vendedores» las piezas que Luna no encontró y un vendedor sí cotizó. Confirma solo si es la pieza pedida.
9. **Encender el uso del conocimiento:** en el encabezado del Centro → **Encender**. Hazlo cuando hayas aprobado lo que quieras. Para apagarlo, **Apagar**: es inmediato y el Centro sigue funcionando.

## 36. Riesgos pendientes

- **Sin tráfico real después de publicar:** no hay evidencia de uso real del conocimiento ni de propuestas de vendedores.
- **La comparación con y sin conocimiento es determinista.** No se corrió GPT-6 Luna con conocimiento encendido. La recuperación queda apagada hasta que el dueño la encienda.
- **«cloche» vs «CLUTCH»:** con «manecilla del cloche» el inventario no aparece, porque las descripciones dicen CLUTCH. Ya era así; se puede enseñar como sinónimo.
- **Fotos:** solo referencias verificadas, sin comparación visual automática.
- **Venta atribuible:** no hay forma de unir una factura a la conversación. El indicador dice «sin evidencia todavía».
- **whatsapp-oficial:** el código protegido no está publicado. Hay que publicarlo de forma deliberada (con su configuración de seguridad) cuando se use.
- **Detector de vendedores:** busca la descripción exacta en el texto. Cotizaciones con abreviaturas no se detectan; nunca aprende sola.
- **Los ciegos B 20** dejaron de ser ciegos tras los 3 ajustes.

## 37. Recomendaciones

1. Que el dueño apruebe el caso Stryker desde el Centro y encienda el conocimiento. Luego revisar 1–2 semanas de decisiones con conocimiento (Historial y rendimiento) antes de cualquier otro cambio.
2. Antes de subir el piloto, una corrida de GPT-6 Luna en el laboratorio con conocimiento aprobado real (costo bajo, dentro del tope).
3. Enseñar «cloche ↔ clutch» como nombre alternativo cuando el dueño lo confirme.
4. Escribir 20 casos ciegos nuevos de privacidad para la próxima etapa.
5. Publicar `whatsapp-oficial` solo cuando ese canal se vaya a usar, con su propia revisión.

## 38. Commits y hashes

- `cd39eb14a 2026-12-23 Luna 2.9.2.5-B + 3.1: privacidad de adjuntos por contexto, falsos positivos de Codex, Centro de Aprendizaje supervisado (base, funciones, interfaz, pruebas)`
- `9eeb04eb2 2026-12-23 Luna 2.9.2.5-B: 20 casos ciegos congelados antes de correrlos`
- `7984d9916 2026-12-23 Luna 2.9.2.5-B: casos de privacidad congelados (2 de Codex + 10 contrastes + 20 nuevos + 10 adjuntos) y primera corrida 29/42, antes de ajustar`

- **Rama:** `feat/mercancias-filtros`.
- **Paquete del laboratorio:** `afc5c81c5e1f…`. El informe y las evidencias van en el último commit de la lista.

## 39. Comandos de auditoría independiente

```
node scripts/luna31/auditar.mjs            # sin IA, sin cambios: recalcula y revisa producción en solo lectura
node scripts/luna31/auditar.mjs --sin-red  # solo lo local
node scripts/luna31/privacidad-b.mjs && node scripts/luna31/ciegos-b20.mjs   # vuelve a correr la privacidad B
node scripts/luna31/pruebas-base.mjs       # 23 comprobaciones en producción con ROLLBACK
node scripts/luna31/examen-aprendizaje.mjs # 54 consultas A/B (lectura de inventario, US$0)
node scripts/luna2923c/empaquetar.mjs --comprobar
npx vitest run tests/luna31.test.js --maxWorkers=2 --minWorkers=1
```
