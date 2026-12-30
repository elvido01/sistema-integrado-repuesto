# Luna 3.2.6 — TikTok con el motor compartido · informe para auditoría de Codex

Fecha: 30/12/2026 · Rama `feat/mercancias-filtros` · Empresa: Repuestos Morla · **Nada publicado, desplegado, migrado ni enviado.**

**Cómo leer las pruebas.** Cada resultado lleva una de estas marcas:

| Marca | Qué significa |
|---|---|
| **[GPT real]** | Respondió GPT-6 Luna. **En esta etapa no hay ninguno.** |
| **[Simulado]** | Proveedor simulado (determinista) en lugar de GPT-6 Luna |
| **[Inventario real]** | Catálogo de Morla leído el 30/12/2026 en transacción de solo lectura |
| **[Falso]** | Base y envío falsos en memoria |
| **[Inferido]** | Conclusión sacada de datos o código, sin ejecutarla |
| **[Sin probar]** | Implementado, no ejecutado |

## 1. Resumen ejecutivo

- TikTok ya puede usar el mismo motor que WhatsApp mediante una capa de canal. No hay un segundo agente.
- Los siete casos cumplen sus criterios con **[Simulado] + [Inventario real]**: 7/7. **Esto no prueba cómo contesta GPT-6 Luna.** Esa prueba quedó bloqueada (punto 22).
- De los siete, Luna habría cotizado uno (T04, con un detalle por confirmar). En tres pasa el caso completo a una persona (T01, T02, T05), en dos pide un dato concreto (T03, T06) y en uno deja una sugerencia a quien atiende (T07).
- Los siete quedan registrados como oportunidad; en producción se perdían o quedaban sin seguimiento.
- Producción sigue igual: crm-agente v64 y WhatsApp «controlado» al 50 %.
- Recomendación: **no publicar** hasta correr los siete casos con GPT-6 Luna real.

## 2. Causas reales de las omisiones en TikTok

Confirmadas leyendo el código desplegado y las bitácoras de producción:

| # | Causa | Casos |
|---|---|---|
| 1 | Un video compartido llega como `message_type='unknown'`, con texto «📎 Video compartido» y un enlace al reproductor. crm-agente lo escala sin analizarlo. | T02, T03, T07 |
| 2 | TikTok va al motor anterior: `luna_prod.config.canales` solo tiene `whatsapp`. | Todos |
| 3 | Fuera de horario se manda «Ahora estamos cerrados…» tras escalar y la solicitud no queda registrada. | T01, T02, T04, T05 |
| 4 | Con una persona atendiendo (2 h) se omite, y lo nuevo que pide el cliente no queda anotado. | T01, T07 |
| 5 | El filtro de contexto calló sin dejar acción. «Leva» no estaba en su vocabulario y «El juego gastos 200» se leyó como asunto privado (un partido). | T05, T06 |
| 6 | Los mensajes de más de 15 min, o seguidos de otro del cliente, salen en silencio. | General |

La causa 5 también existe en WhatsApp. No se tocó, por la restricción de no alterar ese piloto.

## 3. Arquitectura

```
zernio-webhook → crm-agente → canalPropio()
   ├─ null (sin fila de canal, simulación, error u otro canal) → camino de siempre, sin cambios
   └─ piloto propio (TikTok) → luna326/runtime.mjs
         → atenderMotorNuevo (el de 3.2.5: candado, memoria, fotos, conocimiento, bitácora)
              → luna326/turno.mjs → orquestarTurno (el mismo de WhatsApp) → motor luna29 e inventario
         → revisión → frenos otra vez → un envío → estado real → oportunidad
```

`turno.mjs` prepara la entrada del canal y completa la respuesta con evidencia del catálogo. **Punto para auditar:** en algunos casos sustituye el texto del modelo por uno armado por código:

- pieza no encontrada
- marca sin modelo
- palabra desconocida
- dónde conseguir la pieza
- dirección de la tienda

Las reglas son por situación, no por caso. Aun así, conviene ver si con GPT real sobran algunas.

## 4. Archivos

**Nuevos**

- `supabase/functions/_shared/luna326/`: `canales`, `videos`, `envios`, `pendientes`, `piloto`, `turno`, `runtime`, `bandeja`
- `sql/luna_326_canales.sql` y `sql/luna_326_canales_revertir.sql`
- `src/components/whatsapp/OportunidadesLuna.jsx`
- `scripts/luna326/`, `tests/luna326.test.js`, `docs/evidencias/luna326/`

**Modificados**

- `luna29/` (diccionario, pedido, intencion, motor, buscador, alternativas): aceptan conceptos adicionales que solo el canal pasa.
- `luna2922/orquestador.mjs`: una línea que agrega la ficha del canal, si existe.
- `luna2924/produccion.mjs`: `deps.orquestar` y `deps.version` opcionales.
- `crm-agente/index.ts`: la bifurcación por canal.
- `src/pages/CrmAgentePage.jsx`: monta la bandeja.

## 5. Diferencias WhatsApp / TikTok

| | WhatsApp | TikTok |
|---|---|---|
| Motor | 3.2.5, sin cambios | El mismo, con capa 3.2.6 |
| Identidad | Teléfono | Id del canal; nunca se trata como teléfono ni se une por nombre |
| Mensajes seguidos | 20 s | 40 s |
| Límite para contestar | Sin cambios | 10 mensajes en 48 h desde el último del cliente |
| Video compartido | No aplica | Resolución por niveles |
| Filtro de asuntos personales | Activo (cuenta mixta) | No calla solo; se respetan los contactos protegidos |
| Persona atendiendo | Se omite | No se envía, pero queda sugerencia y oportunidad |

## 6. Zernio y TikTok: lo verificado

**Leído en docs.zernio.com el 30/12/2026:**

- 10 mensajes en las 48 h siguientes al último del cliente, y texto hasta 6,000 caracteres.
- Una imagen JPG o PNG de hasta 3 MB, aparte del texto.
- El negocio no puede iniciar la conversación.
- Los adjuntos solo documentan `type`, `url` y `payload`; no hay campos para videos compartidos.
- Para TikTok **no** se documentan avisos de entregado, leído ni fallido.

**No verificado:** la documentación oficial de TikTok Business Messaging, y si Zernio respeta la llave de idempotencia. El código ya la manda.

**Consecuencia:** lo máximo que se puede afirmar de un envío es «aceptado por el proveedor», no «entregado».

**Consulta externa realizada:** cuatro peticiones al oEmbed público de TikTok, una por video, con la cuenta pública de la tienda en la URL. No devolvió título, autor ni miniatura.

## 7. Videos compartidos

El orden es: publicación propia ligada a un producto → asociación aprobada → descripción → miniatura autorizada → pregunta concreta. Se detiene al primer dato válido y guarda solo el id del video.

Los cuatro videos de los casos no están entre las publicaciones ligadas a productos, así que los cuatro terminan en pregunta. Los niveles de descripción y miniatura aceptan una fuente, pero **hoy no hay ninguna conectada**. Zernio documenta un listado de publicaciones con descripción y miniatura que podría servir. **[Sin probar]**

## 8. Memoria de publicaciones ↔ productos

- Son dos tablas en `luna_conocimiento`, muchos a muchos, separadas por empresa y canal, sin precio ni existencia.
- Luna solo propone. Aprueba el dueño o un administrador, y la aprobación vence a los 180 días.
- No se creó ningún registro real.
- **Falta:** la pantalla para aprobarlas en el Centro de Aprendizaje, y que `runtime.mjs` guarde las propuestas. El turno las calcula, pero todavía no se escriben.

## 9. Piloto por canal

- `luna_prod.canales` tiene modo, porcentaje, versión, tope de gasto, tope de errores, ventana de agrupación, emergencia e historial.
- Un canal sin fila sigue la configuración actual. La migración crea solo la fila de TikTok, en `simulacion`.
- Con esa fila, el selector contesta «anterior»: el flujo desplegado no cambia.
- Hoy la salud se mide por empresa, así que un fallo de TikTok habría apagado WhatsApp. La migración la separa.
- `luna_prod_canal_cambiar` solo acepta TikTok.

## 10. Bandeja «Oportunidades sin atender»

Está en la pantalla Agente IA, para dueño y administradores. Cubre TikTok, últimos 30 días, con las columnas y los filtros pedidos.

| Acción | Estado |
|---|---|
| Abrir conversación, revisar producto (inventario en lectura) | Conectadas; **[Sin probar]** en navegador |
| Asignar vendedor, marcar resuelta | Solo en pantalla; no se guardan |
| Solicitar identificación | Deshabilitada (escribiría al cliente) |
| Sugerencia de Luna, moto | Vacías hasta que exista la tabla de oportunidades y se conecte su lectura |

**Verificado:** la pantalla compila fuera de `dist/` y el clasificador corrió sobre 19 conversaciones reales leídas de la base. Dio 11 abiertas, 1 fallo de envío y 3 videos sin identificar.

**Falso positivo conocido:** un comentario largo que empieza con «ok gracias» quedó como abierto. Se prefirió eso a perder una solicitud.

## 11. Resultado T01–T07 — [Simulado] + [Inventario real]

| Caso | Acción final | Criterios | Oportunidad |
|---|---|---|---|
| T01 culata X1000 | Sugerencia interna (persona atendiendo) | 5/5 | Esperando vendedor |
| T02 farol y botellas SX3 | Deriva con las dos búsquedas | 5/5 | Esperando vendedor |
| T03 solo el aro | Pide la moto | 4/4 | Esperando al cliente |
| T04 amortiguador Pruss | Cotiza | 5/5 | Falta confirmar «reforzado» |
| T05 leva X1000 | Deriva y sigue tomando datos | 6/6 | Esperando vendedor |
| T06 «juego gastos 200» | Aclara con opciones del catálogo | 4/4 | Esperando al cliente |
| T07 Platina 125 | Sugerencia interna (persona atendiendo) | 5/5 | Esperando vendedor |

**Sobre este 7/7:**

- Los casos se usaron para desarrollar, así que no mide generalización.
- Los criterios los escribí yo después de ver las salidas. Codex debería revisarlos.
- La primera corrida del evaluador dio 6/7: un patrón de T07 buscaba «rd» y coincidía con «gua**rd**alodo». Corregí el patrón, no la respuesta.

## 12. Original frente a 3.2.6

| Caso | A · producción | B · 3.2.6 [Simulado] |
|---|---|---|
| T01 | Pidió marca y modelo. El vendedor dijo que no la tenían. «¿Dónde podría conseguirla?» quedó sin respuesta. | Busca la culata; sugiere una respuesta sin inventar suplidor. |
| T02 | Solo el aviso de «cerrado». | Separa farol y botella invertida, busca ambas y deriva. |
| T03 | Sin respuesta. | Pide la moto para cotizar solo el aro. |
| T04 | Dijo «agotado, último precio RD$5,600» y ofreció verificar. El «sí» quedó sin respuesta. | Verifica: ese sigue agotado y hay otro para la Pruss a RD$1,914.22. |
| T05 | Pidió otra foto. Llegó y nadie contestó. | Dice que la que aparece está agotada, pregunta el modelo una vez y pasa el caso. |
| T06 | Preguntó pieza y moto. La respuesta del cliente quedó en silencio. | Propone «¿Gato 200 del 2026?» y pregunta qué juego. |
| T07 | El vendedor contestó lo primero. Ubicación y precio quedaron pendientes. | Sugiere la dirección y aclara «liderazgo». |

## 13. Respuestas completas de 3.2.6 [Simulado]

- **T01, 1.º:** «Busqué la culata para X1000 y no me aparece en el inventario. ¿Qué modelo es tu X1000? Así lo verifico.»
- **T01, 2.º:** «Para tu X1000 CG250 no me aparece la culata en el inventario. Tengo culata de otras motos, pero no está confirmado que le sirva a la tuya. Le paso tu solicitud al equipo para que la revise.»
- **T01, sugerencia:** «No tengo un lugar confirmado para recomendarte la culata de tu X1000 CG250. Le paso tu solicitud al equipo por si se puede conseguir.»
- **T02, 1.º (también T06 y T07 ante el video):** «No puedo abrir el video desde aquí. ¿Qué pieza del video te interesa y de qué moto es?»
- **T02, 2.º:** «Para tu Loncin SX 3 no me aparece ni el farol delantero ni la botella invertida en el inventario. Tengo farol delantero de otras Loncin, pero no está confirmado que le sirva a la tuya. Le paso tu solicitud al equipo para que la revise.»
- **T03:** «No puedo abrir el video desde aquí. ¿Para qué moto es el aro? Dime la marca, el modelo y los cc.»
- **T04, 1.º:** «Para tu Loncin Pruss encontré: • Amortiguador bushing ancho grande: RD$1,914.22. El inventario no dice si es reforzado; eso te lo confirma el equipo.»
- **T04, 2.º:** «Lo verifiqué: el que te mencionaron sigue agotado.» seguido del texto anterior.
- **T05, 1.º:** «De leva X1000 me aparece la de CG200 (juego de 3 piezas), pero ahora mismo está agotada. ¿La tuya es CG200?»
- **T05, 2.º:** «Gracias, con las fotos y lo que me dices le paso al equipo tu solicitud de la leva para X1000, para que confirme cuál es y si se puede pedir.»
- **T05, 3.º:** «Anotado, lo agrego a tu solicitud de la leva para X1000.»
- **T06, 1.º:** «¡Hola! ¿En qué te podemos ayudar?»
- **T06, 3.º:** «¿Es un juego para una Gato 200 del 2026? ¿Cuál necesitas: el de catalina, el de junta u otro?»
- **T07, 2.º:** «Sí, tenemos repuestos para la Platina 125. ¿Qué pieza necesitas? El video no lo puedo abrir desde aquí.»
- **T07, sugerencia 1:** la dirección configurada de la tienda.
- **T07, sugerencia 2:** la dirección, y «¿A qué pieza delantera de la Platina 125 te refieres con «liderazgo»? ¿Al caliper, al disco, al farol o al guardalodo?»

En T05 las fotos no se analizaron: producción nunca guardó una interpretación y no se mandaron a ningún servicio. El «con las fotos» solo dice que se recibieron.

## 14. Búsquedas [Inventario real]

«60» es el tope de filas por consulta, no el total.

| Caso | Término → resultados |
|---|---|
| T01 | culata → 37 · culata X1000 → 0 · culata CG250 → 1 (otra marca) |
| T02 | farol → 60 · farol Loncin → 13 · botella → 60 · botella Loncin → 5 |
| T03 | aro → 60 |
| T04 | amortiguador → 60 · con Loncin → 3 · con Pruss → 3 |
| T05 | leva → 33 · leva X1000 → 1 |
| T06 | juego → 47 · jgo → 60 · kit → 60 |
| T07 | delantero platina → 23 |

El listado anterior cubre las búsquedas de la capa de canal. Las del motor están en `inventario-grabado.json`.

## 15. Códigos, precios y existencias al 30/12/2026

| Caso | Código | Producto | Exist. | Precio | Uso |
|---|---|---|---|---|---|
| T04 | G1016-NG | Amortiguador bushing ancho grande GY200/Pruss | 1 | RD$1,914.22 | **Cotizado** |
| T04 | 310790507-0001 | Amortiguador trasero Loncin Pruss 200 | 0 | RD$5,600 | «Sigue agotado» |
| T04 | G1016 | Amortiguador GY200 Pruss | 0 | RD$1,700 | No se menciona |
| T05 | GNE0894 | Eje de levas CG200, 3 piezas, X1000 | 0 | RD$975 | «Agotada», sin precio |
| T01 | 002434 | Culata Tremoto 250C Tauro | 0 | RD$6,700 | Parecida; no se da código ni precio |
| T02 | 280350722-0001 | Farol LX200 GY3 Pruss | 1 | RD$2,310 | Parecido; no se da código ni precio |
| T02 | 280350844-0001 | Farol Nativa | 1 | RD$1,438.91 | Parecido; no se da código ni precio |

T04 conviene que lo revise alguien de la tienda: el catálogo lo registra para Pruss, pero no dice si es trasero ni si es reforzado.

## 16. Intervención humana

- **T01 y T07:** había una persona atendiendo hacía menos de 2 h. Cero envíos; queda sugerencia y oportunidad de prioridad alta.
- **T07:** el vendedor no había contestado lo nuevo a la hora de la consulta (30/12).
- **T01, T02, T05:** derivación justificada, porque el catálogo no tiene la pieza disponible y confirmada.
- Derivar no cierra la oportunidad; sigue abierta hasta que una persona conteste.

## 17. Errores comerciales

Ninguno detectado en T01–T07: sin precios sin respaldo, promesas de entrega ni compatibilidades afirmadas. El control es automático y limitado: compara cada precio dicho con el de la línea cotizada y busca frases de promesa.

## 18. Aislamiento y ausencia de envíos

- `tests/luna326.test.js` cubre otra empresa, otro canal, webhook repetido, fuera de orden, fallo del proveedor, resultado incierto sin reenvío, contacto protegido y persona atendiendo. **[Falso]**
- `sql-local.json`: 25/25 en un Postgres en memoria, con las funciones vigentes de producción. Incluye aislamiento, permisos y reversión idéntica al original.
- Pruebas ejecutadas: 309 aprobadas en seis archivos (`luna326`, `luna325`, `luna29`, `luna2922`, `luna2924`, `luna2925`), los afectados por el cambio. No se corrió la regresión general.
- Envíos realizados: **0**. Escrituras en la base: **0**.

## 19. Modelo realmente usado

Proveedor simulado. **GPT-6 Luna no se ejecutó.**

## 20. Llamadas, tokens y costo

Llamadas a OpenAI: 0 · Tokens: 0 · Costo de API: **US$0.00** de US$0.10.

## 21. Huella del código probado

- Código: `234b9f8140a9a7399989c9bf1047304ef9f41c6633bb11f13e9b4ed82bddc15f` (detalle por archivo en `resultado-t01-t07.json`)
- Casos congelados: `3060d62b86474432dcc0758c6d0c0b6608e48358fa0802325af02e16a687fb77`

La huella cubre `luna326/`, seis archivos de `luna29/`, el orquestador y `produccion.mjs`. No cubre `crm-agente/index.ts`.

## 22. Pendiente o bloqueado

| Qué | Por qué | Qué hace falta |
|---|---|---|
| T01–T07 con GPT-6 Luna | No hay clave local, y el laboratorio desplegado solo acepta su paquete 3.2.5. | Autorizar un despliegue de `luna-laboratorio` con el paquete 3.2.6 |
| Fotos de T05 | Sin interpretación guardada; no se permite mandarlas a otro servicio. | Autorización o imágenes anonimizadas |
| Sombra, envío y webhooks de TikTok | Prohibido en esta etapa. | Aplicar la migración y desplegar |
| Bandeja en navegador | Solo se compiló y se probó su lógica. | Abrirla en local con sesión de dueño |
| Guardar propuestas de video; pantalla de aprobación | No implementado. | Etapa siguiente |

## 23. Migraciones y reversión

- **Aplicar (no se hizo):** `sql/luna_326_canales.sql`. Se detiene si `luna_prod_motor_para` o `luna_prod_salud` cambiaron.
- **Revertir:** `sql/luna_326_canales_revertir.sql`. Restaura ambas funciones y borra lo nuevo, incluidas las oportunidades registradas.
- **Orden sugerido:** migración → crm-agente → sombra → revisar → porcentaje bajo.
- **Apagado rápido:** `emergencia = true` en la fila de TikTok.

El código también funciona sin la migración: `canalPropio` devuelve null y sigue el camino actual.

## 24. Riesgos

1. **GPT real puede comportarse distinto** al proveedor simulado. Es el riesgo principal.
2. Desplegar crm-agente lleva también los cambios de `luna29` a WhatsApp. Deben ser inertes sin canal: pasan las pruebas de WhatsApp citadas, pero no se comparó con tráfico real.
3. Los textos armados por código pueden sonar repetitivos.
4. «Gato 200» en T06 es una hipótesis; por eso se pregunta.
5. La ventana de 48 h: según la hora del último mensaje, T01–T04 ya están fuera y T05–T07 seguían dentro el 30/12 al mediodía. **[Inferido]**
6. En TikTok no se sabrá si un mensaje fue entregado.

## 25. Auditoría mínima sin gasto

```bash
node scripts/luna326/examen326.mjs --grabado   # 7/7, sin red ni base
npx vitest run tests/luna326.test.js           # casos y comprobaciones técnicas
```

1. Leer los turnos en `docs/evidencias/luna326/resultado-t01-t07.json` y juzgar los criterios de `scripts/luna326/examen326.mjs`.
2. Revisar `turno.mjs`, secciones 5 a 7 (textos sustituidos y oportunidad), y `runtime.mjs` (envío).
3. Revisar en `crm-agente/index.ts` que WhatsApp nunca entre por `canalPropio`.
4. Opcional: `scripts/luna326/probar-sql326.mjs` repite la prueba SQL. Necesita PGlite y las definiciones vigentes de cinco funciones; la cabecera explica cómo.

Producción al cerrar (solo lectura, 30/12): crm-agente v64, luna-laboratorio v34, zernio-webhook v25 y meta-send-queued v50. WhatsApp «controlado» al 50 %, y no existe ningún objeto de 3.2.6 en la base.
