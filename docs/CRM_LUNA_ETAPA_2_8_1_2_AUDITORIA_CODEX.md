# Luna — Etapas 2.8.1 y 2.8.2: auditoría para Codex

Seguimiento comercial de cotizaciones de Repuestos Morla.
- **2.8.1** corrige los hallazgos de Codex sobre la 2.7.7: consentimiento, plantillas y detección de cotizaciones.
- **2.8.2** agrega la vinculación opcional entre una cotización de WhatsApp y la venta en caja.

**Estado al cerrar:** publicadas en producción en **SIMULACIÓN**. La vinculación con caja está publicada detrás de una bandera **apagada en todas las empresas**. No se ha enviado ningún mensaje de seguimiento a ningún cliente.

Toda la evidencia está en [`docs/evidencias/luna2812/`](evidencias/luna2812/). Cada cifra de este informe sale de esos archivos.

---

## 1. Resumen ejecutivo

| Hallazgo de Codex | Estado |
|---|---|
| 5 frases de negativa mal clasificadas («No quiero que me escriban más», «No me puedes escribir», «Prefiero no recibir mensajes», «Llámame, por WhatsApp no», «No quiero que vuelvan a contactarme») | Corregido. Las 5 dan la clase exigida (K01–K05) |
| 2 mensajes comerciales aceptados («Le va a funcionar sin problema», «Se la doy a mitad de lo cotizado») | Corregido. Los rechaza la biblioteca cerrada **y** el supervisor (S01–S04) |
| «¿El precio es RD$ 500?», «Factura pagada por RD$ 500», «428» detectados como cotización | Corregido. Ahora son pregunta / factura / precio ambiguo, y no crean oportunidad (Q01–Q03, Q33–Q35) |

**Novedades:**
- Clasificador de consentimiento con prioridad estricta.
- Revocación con efectos inmediatos.
- Consentimiento por canal y por propósito.
- Solicitud de permiso simulada.
- Biblioteca cerrada de plantillas P1–P4.
- 12 clases de cotización.
- Vinculación con caja (apagada).
- Métricas de atribución.

**Pruebas:** ver §19. No falla ninguna prueba de las baterías del banco. Las 160 del examen previo siguen pasando y se suman 104 casos nuevos: 264 en total.

**Simulación histórica** (30 días reales de Morla, solo lectura), ventana A:

| Etapa | Cotizaciones |
|---|---|
| 2.7 | 16 visibles |
| 2.7.7 | 78 detectadas |
| 2.8.1 | 53 confirmadas (elegibles) + 26 a revisión humana |

La 2.8.1 descarta solo 3 de las 78 de la 2.7.7 (2 conversaciones de factura y 1 referencia de pieza). Encuentra además 4 cotizaciones que la 2.7.7 no veía.

## 2. Estado inicial (producción, lectura, 15/12/2026)

**Configuración de Morla:**
- `modo = simulacion`
- `envio_real_autorizado = false`
- `consentimiento_auto = false`
- `horas_espera = 18`
- `version = 1`
- detección encendida desde 2026-12-15T23:42:30Z

**Datos:**
- 12 oportunidades: 9 vencidas, 2 descartadas por actividad y 1 sin mensaje del cliente.
- Cero intentos de envío.
- Ninguna función `*_28`.

**Programadores:**

| Nombre | Horario |
|---|---|
| `luna-277-detectar` | `*/5 * * * *` |
| `luna-27-evaluar` | `*/15 12-23 * * *` |
| `luna-27-enviar` | `*/5 13-22 * * *` |
| `luna-morla-auditoria-diaria` | `59 11 * * *` |

La foto del horario y del destinatario (por huella md5) se tomó antes de publicar. Se compara en `estado-produccion.json`.

## 3. Arquitectura

Todo sigue en Supabase (PostgreSQL + `pg_cron` + la función `luna-seguimiento`). No depende de la computadora del dueño. Hermes local sigue independiente.

- **2.8.1** cambia funciones de `luna_privada` con la misma firma y agrega tablas nuevas.
- **2.8.2** agrega RPC `public.luna28_caja_*`.
  - Cada una exige pertenecer a la empresa activa y la bandera `feat_luna_vinculacion_caja`, verificada **en el servidor**.
  - En la web, un componente opcional en Ventas llama esas RPC **después** de guardar la factura.

La función `luna-seguimiento` **no cambió** en estas etapas y no se volvió a publicar.

## 4. Cambios respecto a la 2.7.7

| Área | 2.7.7 | 2.8.1 / 2.8.2 |
|---|---|---|
| Consentimiento | 4 clases (explícito, ambiguo, no_contacto, negativo) | 9 clases con prioridad: no_contacto > revocación > canal_prohibido > negativo > temporal > ambiguo/afirmativo > explícito / explícito_llamada |
| Revocación | Solo bloqueaba al evaluar | Al detectarla: revoca consentimientos y aprobaciones, cancela reservas no transmitidas, cierra oportunidades y deja evidencia con fecha |
| Canal / propósito | No existían | `canal` (whatsapp / llamada) y `proposito` (seguimiento_cotizacion / promociones). Solo WhatsApp + seguimiento habilita |
| Plantillas | Texto de la empresa revisado por el supervisor | Biblioteca cerrada P1–P4 con versión y aprobador. El texto final debe ser **idéntico** a una plantilla aprobada ya con la pieza puesta |
| Edición manual | Texto libre revisado por el supervisor | Solo se elige una plantilla (P1–P4) |
| Detección | Sí/no (`es_cotizacion_277`) | 12 clases. Solo la confirmada es elegible; la probable va a revisión |
| Compra | Vínculo manual desde el panel | + vínculo desde caja con clases completa, parcial, diferente, equivalente revisada y pendiente; factura anulada o devuelta → revisión humana |

## 5. Reproducción de los hallazgos (2.7.7)

Banco con `sin2812`:
- «No quiero que me escriban más» → `ambiguo`
- «No me puedes escribir» → `explicito`
- Codex supervisor: la 2.7.7 aceptaba ambos mensajes.
- «¿El precio es RD$ 500?» → `crm_texto_es_precio` = true, crea oportunidad.

La simulación histórica corre las funciones reales de la 2.7.7 en un banco aparte (`clasificar(true)` en `scripts/luna2812/simulacion-historica.mjs`).

## 6. Consentimiento: clasificador (2.8.1-A)

Función `luna_privada.clasificar_consentimiento_277(texto)`. Mantiene la misma firma, así que todas las llamadas existentes usan la nueva.

- **Normalización:** sin acentos ni mayúsculas, y con formas dominicanas.
  - wasap, wsp, wpp → whatsapp
  - porfa, xfa → por favor
  - nn, nop → no
  - msj → mensaje
  - q, k, xq, mna…
- **Orden:** gana la primera clase que aplica, en el orden de la especificación.
- **Excepción:** si el mismo mensaje permite llamar y prohíbe escribir, es `canal_prohibido`, no exclusión total.
- **Afirmativo:** «sí», «ok», «dale» o «está bien» sueltos → `afirmativo`. **Nunca** es consentimiento.
- **Preguntar el precio no es consentimiento.**

Evidencia: 57 frases en `pruebas-consentimiento.json` (K01–K57) y 38 en el examen (`validacion_consentimiento`, `real_anonimizado`, `regresion`).

## 7. Revocación con efectos inmediatos

`luna_privada.revocaciones_281(empresa)` corre cada 5 minutos dentro de `detectar_277` (programador existente).
- Recorre los mensajes de clientes desde la última pasada **con un solape de 48 h**, para no perder mensajes guardados con su hora original.
- Es idempotente: una evidencia por mensaje en `revocaciones_28`.

`aplicar_revocacion_281` hace, en una transacción:
1. Revoca consentimientos.
   - Exclusión o revocación: todos.
   - Canal prohibido: los de WhatsApp.
   - Negativa: los de WhatsApp registrados antes del mensaje.
2. Revoca aprobaciones no usadas.
3. Cancela reservas `reservado`, es decir, todavía no transmitidas.
4. Cierra las oportunidades abiertas del chat o teléfono: `excluido` (pidio_no_contacto / prohibio_whatsapp) o `descartado` (negativa_cliente).
5. Registra evento y evidencia con conteos y fecha.

Lo **ya transmitido** no se toca: se concilia como siempre. Además, `consentimiento_vigente_277` ignora cualquier consentimiento con un mensaje bloqueante posterior. Así, una negativa posterior gana aunque la pasada todavía no haya corrido.

E2E: K58–K62, K69–K70, K73 y X08, X09, X17.

**Defecto encontrado en esta etapa y corregido:** la primera versión usaba una marca de agua sin solape y no veía mensajes con hora anterior a la última pasada (K58, K59 y K61 fallaron). Se agregó el solape de 48 h. En Morla son unos 160 mensajes cada 48 h, un costo despreciable.

## 8. Consentimiento por canal y propósito

`consentimientos_27.canal` (whatsapp | llamada) y `.proposito` (seguimiento_cotizacion | promociones), con restricciones.
- Solo `canal = whatsapp` **y** `proposito = seguimiento_cotizacion` habilita el seguimiento.
- Permiso para llamar ≠ permiso de WhatsApp (K63, K74). Permiso de promociones ≠ seguimiento (K64).
- El panel registra a mano con canal y propósito explícitos.

## 9. Solicitud de permiso (simulación)

`solicitudes_consentimiento_28` deja evidencia de dos cosas:
- **simulada:** el texto fijo que se le *habría* enviado a una cotización sin consentimiento. No se envía nada (K67: cero llamadas salientes).
- **observada:** cuando en el chat aparece una pregunta de permiso, se guardan la pregunta, la respuesta y su clase (K66).

La captura automática (`consentimiento_auto`) sigue **apagada** en producción. Con ella apagada, un «Sí, escríbeme» queda como `sugerido` y una persona lo registra. Un «sí» suelto nunca se registra, ni siquiera con la captura encendida (K65).

## 10. Políticas consultadas (WhatsApp y Zernio)

Se leyeron las páginas oficiales:
- WhatsApp Business Messaging Policy (actualizada el 23/09/2026);
- la guía de opt-in de Meta;
- la página de precios;
- los términos de Zernio (07/12/2026) y el índice de su documentación. **No** se leyeron las subpáginas.

| Requisito de WhatsApp/Meta | Cómo lo cumple Luna |
|---|---|
| Tener el número y el permiso (opt-in) del cliente | Consentimiento registrado por WhatsApp para el seguimiento |
| Respetar cualquier pedido de bloqueo o baja, también por categoría | Revocación inmediata y exclusión |
| Fuera de la ventana de 24 h, solo plantillas aprobadas por Meta | Luna solo escribe **dentro** de la ventana, con margen de 60 min |
| Las llamadas requieren su propio permiso | Permiso por canal |

El permiso por categoría de mensaje es una recomendación, no una obligación. Luna lo aplica igual: el propósito.

Zernio no publica reglas propias sobre consentimiento ni sobre la ventana: se rige por las de Meta.

**Recomendación (no aplicada sin el dueño):** pedir el permiso con el texto fijo de §9 al final de la cotización y registrar solo respuestas explícitas.

## 11. Biblioteca cerrada de plantillas (2.8.1-B)

Tabla `plantillas_28`: id, versión, texto, variables, estado, origen, aprobador y fecha.

| Id | Texto | Variables |
|---|---|---|
| P1 | ¡Saludos! 😊 ¿Pudo resolver con la pieza que le cotizamos? Si todavía la necesita, estamos a la orden para ayudarle. | — |
| P2 | ¡Saludos! ¿Pudo resolver con {pieza}? Si todavía la necesita, con gusto le ayudamos. | pieza |
| P3 | ¡Hola! Queríamos saber si pudo resolver con su consulta. Estamos a su disposición para ayudarle. | — |
| P4 | ¡Saludos! ¿Necesita alguna información adicional sobre {pieza}? Con gusto le ayudamos. | pieza |

Las cuatro son de origen sistema, versión 1, aprobadas por «Propietario (especificación 2.8.1)».

**Reglas:**
- `validar_mensaje_28` exige que el mensaje **final**, ya con la pieza, sea idéntico a una plantilla aprobada del sistema **y** pase el supervisor. Si no, devuelve `texto_fuera_de_biblioteca`.
- Se valida en tres puntos: al construir, al editar y en `luna27_preparar`, justo antes de transmitir (S48).
- Un texto de la empresa queda como **propuesta pendiente**. Aprobarla (`luna28_plantilla_aprobar`) registra responsable y fecha, pero durante el piloto (`solo_plantillas_sistema = true`) no se usa.
- Una edición manual solo elige P1–P4. El texto libre se rechaza (S44).
- La pieza pasa por `pieza_segura_277`, ampliada con una lista de inyecciones. Si no es segura, se usa P1.

Los modelos válidos siguen funcionando en P2 y P4: CG 125, C70, C90, AX100, Cadena 428, Xpress 125 (S28–S33).

## 12. Supervisor (defensa adicional)

El supervisor se mantiene como segunda capa y se amplía con:
- mitad, especial y dos por uno;
- «se la doy»;
- entrega («en su casa», «te la ponemos», «pase ahora»);
- compatibilidad (funciona, le va, le cae, perfecto, anillo al dedo, sin problema);
- la categoría `interno`: suplidor, proveedor, margen.

S05–S27 prueban 23 frases adversarias, con variaciones de mayúsculas, emojis, audio y habla dominicana, contra **las dos capas**.

## 13. Detección de cotizaciones (2.8.1-C)

`luna_privada.clase_cotizacion_281(texto, tipo, contexto_previo, búsqueda_de_Luna)` evalúa en este orden:

1. **no_comercial / seguimiento**: sin números, o foto/archivo.
2. **administrativo**: teléfono.
3. **factura**: factura, recibo, NCF, conduce.
4. **confirmacion_pago**: pago **hecho** («ya pagó», depositado, transferencia recibida).
5. **administrativo**: balance, cuota, préstamo.
6. **pregunta_comercial**: toda frase con número es pregunta.
7. **codigo_interno**.
8. **modelo_moto**.
9. **cotización o referencia**, según monto, moneda, verbo de precio y contexto. El contexto es la pregunta del cliente en las últimas 24 h o la búsqueda de piezas de Luna.
   - confirmada / probable / precio_ambiguo / referencia_producto.

Solo la **confirmada** crea una oportunidad elegible. La **probable** crea una oportunidad que queda en revisión humana (`cotizacion_probable`) y nunca es apta.

Se aplica en los dos caminos (mensaje y ficha del CRM), de forma incremental. Las oportunidades viejas sin clase se clasifican al evaluar (Q41).

**Defectos encontrados con datos reales y corregidos** (§21):
- números con forma de dinero junto a una pieza, sin verbo («La careta 700 y el farol 2,300» tras «¿tienes?»);
- ofertas de financiamiento confundidas con pagos («inicial de 30,000 y 15 pagos de…»);
- «Ya le deposité…» clasificado como referencia.

## 14. Integración con caja (2.8.2)

En Ventas aparece el botón «Vincular cotización de WhatsApp» **solo** si `luna28_caja_estado()` dice activa.

**Búsqueda** (`luna28_caja_buscar`):
- por teléfono (cualquier formato);
- por últimos 4–7 dígitos, que da **solo candidatos**;
- por código corto de 6 caracteres;
- por número de solicitud;
- por cliente de la venta;
- por lista de pendientes de los últimos 30 días.

Se muestran como máximo 20 resultados.

**Ficha** (`ficha_caja_28`):
- nombre;
- teléfono **oculto**;
- fecha;
- pieza y códigos;
- precio del chat marcado «solo informativo»;
- quién cotizó;
- estado.

**Nunca** se muestra la conversación.

**Flujo:**
1. **Seleccionar**: candado por oportunidad; el mismo cajero recibe la misma selección; otro cajero recibe «Otra caja ya tiene seleccionada». Cancela reservas no transmitidas y dura 2 h. Mientras está viva, el seguimiento queda bloqueado (`vinculo_caja_pendiente`).
2. **Guardar la factura**, como siempre: no se toca.
3. **Vincular** (`luna28_caja_vincular(selección, factura)`), después de guardar.
   - Es idempotente.
   - Rechaza: otra factura, otra empresa, factura anulada, factura anterior a la selección, factura posterior al vencimiento.
   - Clasifica por productos: completa, parcial, diferente o pendiente de confirmación.
   - Escribe en `vinculos_venta_27`, cancela reservas, revoca aprobaciones y reevalúa.
4. **Si el vínculo falla por la red**:
   - la factura queda guardada;
   - aviso discreto;
   - `luna28_caja_registrar_fallo` deja el incidente y el seguimiento sigue bloqueado;
   - la web reintenta **solo** el vínculo (cola local por empresa).
   - Un **rechazo del servidor** no se reintenta.
5. **Anular o reclasificar** (`luna28_caja_anular`): solo un administrador, con motivo.
   - «Equivalente revisada» cierra como compra.
   - Anular deja `revision_humana = vinculo_anulado`.
   - Reactivar exige una nota.

**Factura vinculada anulada o con devolución** → `vinculo_factura_anulada` / `vinculo_con_devolucion`. Es revisión humana y no hay reactivación automática.

## 15. Privacidad y aislamiento

- No se fusionan clientes, no se vincula por nombre y no se vincula solo por los últimos dígitos.
- Todas las RPC verifican la empresa activa (`get_user_tenant()`).
- Las tablas de `luna_privada` no se leen desde la app.
- `anon` no ejecuta nada de caja.
- La bandera solo la cambia el propietario por SQL: el disparador `luna28_bandera_caja` rechaza el cambio si viene de `authenticated` o `anon`, aunque tuviera permiso de tabla (P15).

Pruebas: P01–P20.

## 16. Lo que la caja NUNCA modifica

Cliente, RNC, NCF, e-CF, ITBIS, totales, precio, costo, descuentos, inventario, CxC, caja, contabilidad, comisiones, formas de pago.

Las RPC de vínculo no reciben precio ni montos (F12). Ninguna función `luna28_*` / `*_28` escribe en tablas financieras: se revisa el código instalado (F13). Huella md5 de facturas, líneas, inventario, clientes, devoluciones y productos antes y después de cada operación (F01–F10). En la web, el vínculo corre después de guardar y no se espera para imprimir.

## 17. Migraciones

| Archivo | Qué hace |
|---|---|
| `sql/luna_seguimiento_2812.sql` | 2.8.1 + 2.8.2 en una transacción. Idempotente: se instaló dos veces seguidas en el ensayo (§28) |
| `sql/luna_seguimiento_2812_revertir.sql` | Reversión (§28) |

Ambos terminan con `registrar_migracion`.

**Columnas nuevas:**
- `config_empresa.feat_luna_vinculacion_caja` (false);
- `config_27.solo_plantillas_sistema` (true) y `revocacion_desde`;
- `oportunidades_27.clase_cotizacion` y `revision_humana`;
- `consentimientos_27.canal` y `proposito`.

**Tablas nuevas:** `plantillas_28`, `revocaciones_28`, `solicitudes_consentimiento_28`, `vinculos_caja_28`.

## 18. Funciones

**Nuevas:**
- `render_plantilla_28`, `validar_mensaje_28`
- `clase_cotizacion_281`, `clase_cotizacion_msg_281`
- `consentimiento_detalle_281`, `aplicar_revocacion_281`, `revocaciones_281`
- `caja_28`, `codigo_corto_28`, `ficha_caja_28`, `bandera_caja_protegida_28`
- `public.luna28_plantilla_aprobar`
- `public.luna28_caja_estado`, `luna28_caja_buscar`, `luna28_caja_seleccionar`, `luna28_caja_cancelar`, `luna28_caja_vincular`, `luna28_caja_registrar_fallo`, `luna28_caja_anular`

**Cambiadas con la misma firma:**
- `normalizar_277`, `clasificar_consentimiento_277`, `consentimiento_vigente_277`
- `supervisor_reglas_277`, `pieza_segura_277`, `construir_mensaje_277`, `cfg_27`
- `es_cotizacion_277`, `detectar_277`, `compra_277`
- `evaluar_una_27`, `evaluar_27`, `luna27_preparar`
- `luna27_config_guardar`, `luna27_accion`
- `metricas_27`, `luna27_panel`, `resumen_27_html`

**Permisos:** `luna27_preparar` solo `service_role`; las `luna28_*` solo `authenticated`.

## 19. Resultados de pruebas

| Batería | Archivo | Resultado |
|---|---|---|
| Unitarias (vitest, todo el proyecto) | `tests/*.test.js` | **1746/1746** (incluye las 31 de `seguimientoLuna.test.js`) |
| — nuevas de caja | `tests/lunaCaja.test.js` | **15/15** |
| Integración 2.7 | `scripts/probar-seguimiento-luna.mjs` | **39/39** |
| Integración 2.7.7 | `scripts/probar-luna277.mjs` | **210/210** |
| Integración 2.8.1/2.8.2 | `scripts/probar-luna2812.mjs` | **252/252** |
| Examen 2.7 | `scripts/examen-hermes/seguimiento27.mjs` | **57/57** |
| Examen 2.7.7 | `scripts/examen-hermes/seguimiento277.mjs` | **103/103** |
| Examen 2.8.1/2.8.2 | `scripts/examen-hermes/seguimiento2812.mjs` | **104/104** |
| Reversión 2.8 | `scripts/luna2812/validar-reversion.mjs` | 8/8 pasos |
| Reversión 2.7.7 (sobre 2.7.7 pura) | `scripts/luna277/validar-reversion.mjs` | ver §28 |

**Integración 2.8.1/2.8.2 por grupo, frente al mínimo pedido:**

| Grupo | Tema | Pruebas | Mínimo |
|---|---|---|---|
| K | Consentimiento | 74 | 60 |
| S | Supervisor y plantillas | 50 | 50 |
| Q | Detección de cotizaciones | 42 | 40 |
| C | Caja | 31 | 30 |
| P | Aislamiento y permisos | 20 | 20 |
| X | Concurrencia y recuperación | 20 | 20 |
| F | Regresión financiera | 15 | 15 |

**Escenarios de estrés:**

| Escenario | Prueba | Resultado |
|---|---|---|
| 100 reservas concurrentes | X01 | exactamente 1 |
| 100 vínculos repetidos | X02 | 1 creado, 99 repetidos, 0 errores técnicos |
| 100 lotes concurrentes | X03 | 3 envíos simulados, sin duplicados |
| Dos programadores a la vez | X04 | sin duplicados |
| Reinicio real de PostgreSQL entre guardar y vincular | X07 | el reintento funciona |

Las conexiones cortadas por el reinicio se cuentan en X20; no se ocultan.

Todas las categorías de resultado están en `pruebas-concurrencia.json`:
- rechazo correcto;
- error técnico: **0**;
- petición fallida: **0**;
- reservas concedidas y negadas;
- cancelaciones antes de transmitir;
- intentos de transmisión;
- envíos simulados;
- inciertos;
- vínculos creados, repetidos y fallidos.

## 20. Examen Hermes

Total: 57 + 103 + 104 = **264** casos. Los 200 casos originales no se leen ni se tocan, y no hay llamadas a modelos.

Etiquetas de la extensión 2.8.1/2.8.2:

| Etiqueta | Casos |
|---|---|
| real_anonimizado | 18 |
| regresion | 14 |
| validacion_consentimiento | 31 |
| seguridad_comercial | 18 |
| sintetico | 11 |
| integracion_caja | 12 |

Los casos `real_anonimizado` son formas de escribir vistas en chats reales de Morla (lectura del 15/12), **parafraseadas**, sin nombres ni números.

## 21. Simulación histórica

`scripts/luna2812/simulacion-historica.mjs`:
- Producción en `BEGIN READ ONLY … ROLLBACK`.
- Los textos se clasifican en memoria, en dos PostgreSQL aislados con las funciones reales de cada etapa: la 2.7.7 tal cual y la 2.8.1.
- Al repositorio solo van conteos.

| | Ventana A (15/11 22:19 → 15/12 22:19 UTC) | Ventana B (últimos 30 días) |
|---|---|---|
| Mensajes salientes con números (filtro común) | 143 | 144 |
| 2.7: cotizaciones con ficha | 16 | 16 |
| 2.7.7: detectadas | 78 | 79 |
| 2.8.1: confirmadas (elegibles) | 53 | 54 |
| 2.8.1: probables (revisión) | 26 | 26 |
| 2.8.1 descarta de las de 2.7.7 | 3 (2 factura, 1 referencia) | 3 |
| 2.8.1 nuevas que 2.7.7 no veía | 4 | 4 |
| Mensajes de clientes | 1.058 | 1.066 |
| Bloqueos por mensaje del cliente, 2.7.7 → 2.8.1 | 1 → 4 | 1 → 4 |

**Primera corrida.** La 2.8.1 descartaba 21 de las 78 de la 2.7.7 (12 como «referencia de pieza», 3 como «pago»). Se miraron los textos **solo en consola**, sin guardarlos, y eran cotizaciones reales. Se corrigió el clasificador (§13) y se volvió a correr. Así se presentan ambas cifras: no se cambió el criterio para mejorar el resultado, se corrigió un defecto real.

**Limitación:** la clasificación de consentimiento de 2.8.1 encuentra 62 respuestas «afirmativo» («ok», «sí»). Ninguna vale como permiso.

## 22. Comparación de etapas

`comparacion-etapas.json`:

| Etapa | Ventana A |
|---|---|
| 2.7 | 16 cotizaciones visibles |
| 2.7.7 | 78 detectadas, 1 bloqueo por mensaje del cliente |
| 2.8.1 | 53 elegibles + 26 a revisión; 4 bloqueos (más negativas reconocidas) |
| 2.8.2 potencial | 285 facturas en el periodo, 6 sin cliente |

**Sobre la 2.8.2 potencial:** **no son vínculos**. La integración está apagada y nadie vinculó nada. Tampoco se infiere quién compró.

**Limitación:** Morla factura muchas ventas de mostrador a un «cliente genérico», no a «sin cliente», así que el universo real de contado es mayor que 6. No se estimó para no inventar.

## 23. Métricas y auditoría diaria (§14)

`metricas_27` agrega:
- cotizaciones recibidas, confirmadas y probables;
- precios ambiguos;
- descartadas;
- exclusiones por consentimiento y revocaciones;
- solicitudes de permiso simuladas;
- sin respuesta;
- identificados;
- compraron en mostrador;
- ventas completas y parciales vinculadas;
- productos diferentes;
- vínculos pendientes, fallidos y anulados;
- seguimientos evitados por compra;
- monto relacionado.

**Atribución, sin inventar:**

| Categoría | Qué significa |
|---|---|
| relacionada_cotizacion | Una persona vinculó la venta |
| posiblemente_influenciada | Cotizó Luna y no hubo seguimiento real |
| recuperada_seguimiento_real | Factura posterior a un seguimiento enviado (hoy: 0) |
| espontanea | — |

Una compra «diferente» no se atribuye (C16).

`resumen_27_html` (misma firma; título «Luna 2.8») agrega dos párrafos: consentimiento y caja. Mismo destinatario y mismo horario (verificado en §24).

## 24. Estado de las llaves en producción

Ver `estado-produccion.json`, con la verificación después de publicar:
- `modo = simulacion`
- `envio_real_autorizado = false`
- `consentimiento_auto = false`
- `horas_espera = 18`
- `LUNA_27_ENVIO_REAL` ausente
- bandera de caja `false` en todas las empresas
- `solo_plantillas_sistema = true`
- horario y destinatario de la auditoría sin cambios
- agente normal (`crm_ia_config.modo = luna`) intacto

## 25. Evidencia de cero envíos

- Producción: cero intentos `enviado` y cero mensajes con origen `luna_seguimiento` en los chats.
- Banco: todos los «envíos» van al proveedor falso.
- Las solicitudes de permiso son solo filas en `solicitudes_consentimiento_28`.

## 26. Costos y rendimiento

Cero llamadas a modelos de IA: todo es SQL.
- La pasada de revocaciones clasifica unos 160 mensajes cada 5 minutos (48 h de solape).
- El ensayo completo en producción (instalar + evaluar + auditoría, dentro de ROLLBACK) respondió en segundos.

## 27. Ajustes a pruebas previas (por cambio de especificación)

Cada ajuste aplica **solo** cuando la 2.8.1 está instalada (`b.con2812`). Con la 2.7.7 pura, las pruebas siguen esperando lo de antes.

| Prueba | Antes | Ahora | Por qué |
|---|---|---|---|
| 2.7 #34 | La plantilla de la empresa se usaba | Queda «pendiente»; se usa P1 | Biblioteca cerrada |
| 2.7 #36 | Edición con texto libre | Edición eligiendo P3 | Biblioteca cerrada |
| 2.7 #39 | Revertir 2.7.7 | Primero revertir 2812 | Orden de reversión |
| Examen 2.7 S44 | Plantilla de la empresa | P1 | Biblioteca cerrada |
| Examen 2.7.7 RG7 | «Sí, escríbeme mañana» = explícito | `restriccion_temporal` | Temporal > explícito |
| 2.7.7 A11, F11 | Edición con texto libre | Edición con P3 | Biblioteca cerrada |
| 2.7.7 B58 | Rechazo con «supervisor» | «supervisor» o «plantillas aprobadas» | Biblioteca cerrada |
| 2.7.7 B60 | Plantilla de producto de la empresa | P2 del sistema | Biblioteca cerrada |
| 2.7.7 D01, D05 | Permiso con fecha = explícito | temporal | Prioridad |
| 2.7.7 D07, D09, D13 | Ok / Está bien / Sí = ambiguo | afirmativo (tampoco es permiso) | Clase nueva |
| 2.7.7 D14 | «ok te aviso» = ambiguo | negativo | Más restrictivo |
| 2.7.7 D24 | «Sí, escríbeme mañana» | «Sí, escríbeme» | Ahora sería temporal |
| 2.7.7 E04, E05 | Parcial o distinta cierran como comprado | Revisión humana | 2.8.2 |

`scripts/luna277/validar-reversion.mjs` corre ahora sobre una instalación 2.7.7 pura (`sin2812`).

## 28. Reversión

**Procedimiento:**
1. `sql/luna_seguimiento_2812_revertir.sql`:
   - quita el disparador y las funciones nuevas, y apaga la bandera;
   - revoca los permisos de otro canal o propósito, para que no pasen a valer para WhatsApp;
   - cierra las selecciones abiertas;
   - **conserva** los datos como evidencia.
2. `sql/luna_seguimiento_277.sql`: devuelve las funciones 2.7.7 con la misma firma.
3. Web: volver a publicar el commit `3f15fcd77`.

**Ensayado** en el banco (`validacion-reversion.json`, 8/8): datos de todas las formas nuevas → revertir → queda la 2.7.7 → facturas idénticas → funciona → reinstalar 2.8 dos veces.

**Ensayo de la migración en producción** dentro de `BEGIN … ROLLBACK`, antes de publicar:
- 19 funciones;
- configuración intacta;
- `evaluar_27()` sin errores (detectó 1 negativa real en 7 días);
- auditoría genera HTML sin error.

Después del ROLLBACK quedaban 0 funciones 2.8.

## 29. Publicación

1. Migración aplicada en Supabase.
2. Web publicada en motoflow y repuestos-morla.
3. `dist/` en el commit `b6ccec841` (rama `feat/mercancias-filtros`, subido).
4. Verificación de producción (§24).

El candado de archivos sensibles se aprobó después de `/code-review high` sobre VentasPage, `lunaCaja.js` y `VincularWhatsAppCaja.jsx`.

**La revisión encontró 5 problemas importantes y 4 menores, todos corregidos:**
- la selección se arrastraba a otra venta → se suelta al vaciar, cambiar de cliente o editar;
- el vínculo se saltaba si fallaba la impresora → ahora va antes de la DGII y la impresión;
- una selección vencida podía vincularse por la vía del «fallo» → servidor y cliente corregidos, prueba C28;
- la cola de reintentos no separaba empresas y podía pisarse → corregido, con pruebas unitarias;
- casos menores: almacenamiento lleno, método «cliente» sin cliente, quitar sin soltar en la base.

## 30. Lo que queda APAGADO

| Llave | Estado |
|---|---|
| Envío real (`modo`, `envio_real_autorizado`, secreto) | Apagado |
| Captura automática de consentimiento | Apagada |
| Vinculación con caja | Apagada en todas las empresas, incluida Morla |
| Plantillas de la empresa | Solo propuestas |

Encender cualquiera es decisión del dueño (§33).

## 31. Limitaciones

- La detección depende del texto. Una cotización hecha solo por foto o nota de voz sin transcripción no se ve.
- `pieza_de_precio` usa la búsqueda de Luna; las cotizaciones de vendedores van con P1.
- La identificación del cliente sigue limitada (ver informe 2.7.7 §10). La caja es justamente la herramienta para cerrar esa brecha, pero está apagada.
- El reintento del vínculo vive en el navegador de esa caja. Si se borra, el incidente sigue visible en la base y el seguimiento sigue bloqueado hasta que un administrador lo resuelva.

## 32. Riesgos pendientes

1. Las negativas en audio dependen de la calidad de la transcripción.
2. Un vendedor podría seleccionar la cotización equivocada. Lo mitigan los candidatos, el teléfono oculto, la clase «diferente» y la anulación con motivo.
3. «Probable» suma 26 oportunidades al mes a revisión humana: carga para el dueño.
4. Ninguna cotización contactable tiene consentimiento registrado hoy. Con la regla vigente, Luna no contactaría a nadie aunque se encendiera.

## 33. Decisiones del dueño pendientes

1. ¿Pedir el permiso al cotizar (texto de §9)?
2. ¿Encender la caja en Morla para un piloto?
3. ¿Aprobar plantillas propias?
4. ¿Quién revisa las «probables»?
5. Las 6 decisiones pendientes de la 2.7.7 siguen abiertas.

## 34. Comandos reproducibles

```bash
node scripts/probar-luna2812.mjs
node scripts/examen-hermes/seguimiento2812.mjs
node scripts/probar-luna277.mjs && node scripts/probar-seguimiento-luna.mjs
node scripts/examen-hermes/seguimiento27.mjs && node scripts/examen-hermes/seguimiento277.mjs
node scripts/luna2812/validar-reversion.mjs
node scripts/luna2812/simulacion-historica.mjs      # solo lectura
node scripts/luna2812/estado-produccion.mjs         # solo lectura
npx vitest run
```

## 35. Lista para Codex

1. Las 5 frases de consentimiento: K01–K05 y examen `regresion`.
2. Los 2 mensajes comerciales: S01–S04.
3. «¿El precio es RD$ 500?», «Factura pagada», «428»: Q01–Q03, Q33–Q35.
4. Revocación con efectos: K58–K62, X08, X09, X17.
5. Canal y propósito: K63, K64, K74.
6. Caja no toca nada financiero: F01–F15.
7. Aislamiento: P01–P20.
8. Concurrencia: X01–X20; errores técnicos 0.
9. Bandera apagada y verificada: `estado-produccion.json`.
10. Reversión ensayada: `validacion-reversion.json`.
