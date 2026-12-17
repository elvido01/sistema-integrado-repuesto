# Luna — Etapas 2.8.3-A y 2.8.3-B · Informe para la auditoría independiente de Codex

Fecha: 17/12/2026 (America/Santo_Domingo). Rama `feat/mercancias-filtros`. Proyecto Supabase `zdvxowpuklbypweyqqki`.
Empresa piloto: Repuestos Morla (`00000000-0000-0000-0000-000000000001`).

## Auditoría rápida de aceptación para Codex

```bash
node scripts/luna283/auditoria-rapida.mjs                   # ~2 min: banco aislado + producción en solo lectura
node scripts/luna283/auditoria-rapida.mjs --sin-produccion  # solo banco aislado
```

**Qué hace:**
- **Escribe** solo en un PostgreSQL 17 aislado y temporal, con datos ficticios.
- **Lee** producción sin escribir (`BEGIN READ ONLY … ROLLBACK`).

**Verifica (19 comprobaciones):**
- Las tres negativas de Codex, antes y después de aprobar: 0 envíos.
- Respuesta posterior (texto, foto y audio sin transcripción): sin aprobación y sin envío.
- Permisos del piloto: el participante sí; el no participante, quien no tiene ventas, otra empresa, piloto en pausa y piloto vencido, no.
- Aislamiento entre empresas.
- Compra parcial 4/1.
- Fallo de vinculación sin duplicación financiera.
- En producción: protecciones de WhatsApp, piloto solo en Morla y cero mensajes reales.

Resultado en el banco: **18/18** (más la comprobación de producción, §29).

---

## 1. Resumen ejecutivo

**2.8.3-B (consentimiento): corregido estructuralmente.**
- Ahora **cualquier mensaje auténtico del cliente posterior a la cotización suspende el seguimiento por abandono**, antes y después de aprobar, sin depender del clasificador.
- Ese control vive en la evaluación, en un disparador de la base que **impide crear cualquier aprobación** y en la reserva, preparación y control final (que reevalúan).
- Solo una **base nueva verificable** (solicitud de permiso identificable + respuesta inequívoca + registro humano con evidencia) permite una evaluación nueva. Nunca aprueba sola.
- Las tres frases de Codex se reprodujeron exactamente:
  - con la 2.8.2.1 (antes de aprobar, con consentimiento previo): 1 envío simulado cada una;
  - con la 2.8.3: 0 envíos.
- El clasificador también se corrigió: las 24 frases pedidas ya no dan permiso. Además, la regla estructural de «permiso con negación = contradictorio» evita que una frase nueva vuelva a producirlo.

**2.8.3-A (piloto de caja): construido, probado y CONFIGURADO en Morla, todavía NO operativo.**
- **Construido:**
  - control de participantes por empresa y usuario;
  - piloto de 7 días con pausa, prórroga explícita y cierre;
  - métricas con denominadores;
  - sección en el administrador de Luna y en el correo diario;
  - experiencia de cajero en la misma pantalla.
- **Estado:** la bandera quedó encendida solo en Morla, con el piloto en estado *configurado*, **sin participantes y sin activar**.
- **Por qué:** hay dos cuentas de caja (§32) y no se eligió una arbitrariamente. El propietario debe seleccionar al cajero (§31).
- **WhatsApp sigue en simulación.** Activar la caja no activa WhatsApp.

| Batería | Resultado |
|---|---|
| Nueva 2.8.3 (grupos A–I, banco aislado) | 251/251, 0 errores técnicos |
| Interfaz (Chrome sin pantalla, componentes reales) | 16/16, 0 excepciones JS |
| Examen Hermes 2.8.3 | 104/104 (acumulado 455; ver §23) |
| Auditoría rápida (con producción) | 19/19 |
| Reversión (ensayo) | 10/10 |
| Reproducción Codex | antes 3/6 correctos (los 3 de antes de aprobar envían); después 6/6 |
| Vitest | 1785/1785 (4 que vencen por carga pasan solos: 35/35) |
| Suites anteriores con la 2.8.3 instalada | ver §22 (transiciones documentadas) |
| Errores técnicos ocultos | 0 |
| Mensajes reales enviados | 0 |

## 2. Estado inicial

Lectura de producción antes de publicar: `docs/evidencias/luna283ab/estado-produccion-antes.json`, con 26/26 comprobaciones.
- **Configuración de Morla:** modo `simulacion`, `envio_real_autorizado=false`, `consentimiento_auto=false`, `horas_espera=18`.
- **Secretos:** `LUNA_27_ENVIO_REAL` ausente.
- **Caja:** encendida en 0 empresas.
- **Envíos y aprobaciones:** 0 envíos y 0 aprobaciones vivas.
- **Auditoría diaria:** mismo horario y mismo destinatario (comparados por huella).
- **Producción coincide con el repositorio:** las funciones de Luna en producción son las de `sql/luna_seguimiento_2821.sql`, más `sql/luna_tel_rd_permiso.sql` (el permiso de `tel_rd`, que esta etapa NO revoca).

## 3. Arquitectura final

```
mensaje del cliente ─► (2.8.2.1) disparador al ingresar ─► suspender_2821 (aprobación viva)
                                                         
evaluar_una_27 ─► respuesta_posterior_283(empresa, teléfono, chat, momento de la cotización)
                   │ hay respuesta y NO hay base verificada ─► motivo «respuesta_posterior» (bloqueo)
                   │ (compra_277: el «permiso del chat» ya no anula la respuesta salvo base verificada)
aprobaciones_27 ─► disparador BEFORE INSERT luna283_aprobacion_respuesta ─► rechaza toda aprobación
luna27_reservar / preparar / ultimo_control ─► reevalúan (misma regla)
luna283_respuesta ─► resuelto · consentimiento_verificable (evidencia) — sin «forzar envío»

caja ─► caja_exigir_2821('iniciar') = bandera + ventas Ver+Editar explícito + piloto vigente + participante
        buscar (registra búsqueda y tiempo) · seleccionar (registra duplicados)
        vincular / fallo / cancelar = ventas (lo pendiente se completa aunque el piloto termine)
luna283_piloto ─► estado · configurar · activar · pausar · reanudar · prorrogar · finalizar · agregar · retirar
```

## 4. Cambios respecto a 2.8.2.1

**Funciones copiadas de `sql/luna_seguimiento_2821.sql` con cambios puntuales** (el armado los verifica):
- `clasificar_consentimiento_277` pasa a llamarse `clasificar_base_2821`. El público nuevo agrega las frases previas y la regla de negación.
- `compra_277`: la excepción del «permiso en el chat» exige `base_valida_283`.
- `evaluar_una_27`: regla de respuesta posterior y campo `respuesta_posterior`.
- `luna27_panel`: respuesta posterior, chat, solicitud de permiso detectada, consentimiento verificado y piloto.
- `resumen_27_html`: misma firma, más la sección del piloto.

**Reemplazadas:**
- `caja_exigir_2821`: agrega `iniciar`.
- `luna28_caja_estado`: activa solo para participantes.
- `luna28_caja_buscar`: pasa a VOLATILE y registra la búsqueda.
- `luna28_caja_seleccionar`: exige `iniciar` y registra duplicados.

**Nuevas:**
- **Tablas:** `piloto_caja_283`, `piloto_participantes_283`, `piloto_historial_283`.
- **Columnas:** `oportunidades_27.respuesta_posterior`; `consentimientos_27.verificado_por` y `evidencia`; tipo `verificado_283`.
- **Funciones:** `clasificar_283_previo`, `tipo_respuesta_283`, `respuesta_posterior_283`, `base_valida_283`, `aprobacion_respuesta_283` (y su disparador), `piloto_283`, `participante_283`, `ventas_explicita_283`, `metricas_piloto_283`, `es_contado_283` y `resumen_piloto_283_html`.
- **RPC:** `luna283_piloto` y `luna283_respuesta`.

**Interfaz:**
- `VincularWhatsAppCaja.jsx`: panel en la misma pantalla, teclado y resumen de cantidades.
- `lunaCaja.js`: `criterioDeTexto` y `resumenCantidades`.
- `VentasPage.jsx`: pasa las líneas al componente y avisa cuando el vínculo se completa.
- `LunaPilotoCaja.jsx`: componente nuevo.
- `LunaSeguimiento.jsx`: aviso de respuesta posterior y acciones permitidas.

**La Edge Function `luna-seguimiento` NO cambió.**

## 5. Reproducción de las negativas de Codex

`node scripts/luna283/reproducir-codex.mjs antes|despues`. El escenario es el de Codex: modo aprobación, consentimiento general ANTERIOR válido, la frase llega antes de la aprobación humana, una persona intenta aprobar y corre el lote.

| Frase | Momento | 2.8.2.1 (antes) | 2.8.3 (después) |
|---|---|---|---|
| Me niego a que vuelvan a escribirme. | antes de aprobar | clase `explicito`, **aprobada, 1 envío** | `no_contacto`, aprobación rechazada, 0 |
| No estoy de acuerdo con que vuelvan a contactarme. | antes de aprobar | `explicito`, **aprobada, 1 envío** | `no_contacto`, rechazada, 0 |
| Olvídate de escribirme. | antes de aprobar | `explicito`, **aprobada, 1 envío** | `no_contacto`, rechazada, 0 |
| (las tres) | después de aprobar | 0 envíos (como midió Codex) | 0 envíos |

Evidencia: `reproduccion-codex-antes.json` (3/6) y `reproduccion-codex-despues.json` (6/6).

**Causa:**
- `clasificar_consentimiento_277` leía «escribirme» y «contactarme» como permiso.
- `compra_277` trataba un mensaje posterior «de permiso» como si NO fuera una respuesta, así que la oportunidad seguía apta.

## 6. Evidencias de corrección

Archivos en `docs/evidencias/luna283ab/`:
- `pruebas-respuesta-posterior.json`: grupo E, incluidas las 3 frases × 8 momentos.
- `pruebas-consentimiento.json`: grupo F.
- `reproduccion-codex-despues.json`.
- `examen-hermes.json`.

## 7. Respuestas posteriores a la cotización

`respuesta_posterior_283` revisa:
- todos los chats del mismo teléfono en la misma empresa;
- solo mensajes del cliente (`sender_type='user'`);
- excluyendo `system`, `status`, `receipt`, `read`, `delivery` y `reaction_removed`.

Un mensaje cuenta si **la hora del proveedor O la de registro** es posterior a la cotización, así que uno fuera de orden también cuenta. No usa el clasificador.

**Cuentan como respuesta** (cada caso está probado en E):
- texto;
- emoji;
- fotografía;
- audio, con o sin transcripción;
- documento;
- sticker;
- video;
- respuestas desconocidas o con faltas;
- un mensaje desde otro chat del mismo teléfono.

**No cuentan:**
- confirmaciones de lectura o entrega;
- el webhook repetido (índice único: no crea fila);
- eventos internos;
- mensajes del vendedor o del agente.

El vendedor que interviene sigue bloqueando por su lado (`actividad_posterior`).

**Resultado:**
- Motivo `respuesta_posterior`, que no aprueba ni simula. Las salidas terminales anteriores (compra, exclusión, `contacto_posterior`) siguen mandando.
- Se guarda el tipo de respuesta (`tipo_respuesta_283`) para la persona que revisa: exclusión permanente, revocación, prohibición de canal, negativa comercial, producto ya adquirido, continúa por su cuenta, conversación activa, ambigua, restricción temporal, permiso aparente o tipo de multimedia.

## 8. Consentimiento conservador

**`clasificar_283_previo`** resuelve primero las negativas que la base leía como permiso: «me niego», «no estoy de acuerdo con que (vuelvan a) contactarme», «olvídate de escribirme», «no te doy autorización», «quién te autorizó», «no quiero autorizar», «evítame esos mensajes», «no insistan», «para qué me estás escribiendo»…

**La revisión de código encontró tres falsos positivos**, ya corregidos y con pruebas:
- «No te olvides de avisarme cuando llegue»;
- «¿Quién le dijo eso?»;
- «No estoy de acuerdo con el precio, mándame otra».

**Regla estructural:** si la base devuelve permiso (`explicito`, `afirmativo` o `explicito_llamada`) y el texto trae una negación (no, nunca, jamás, ni, niego, olvid…, desacuerdo, prohíb…, evit…, insist…), el resultado es `contradictorio`.
- Antes de esa revisión se quitan las negaciones benignas: «no hay problema», «no te preocupes»…
- También se quita la negación de **llamadas**: «No me llames, escríbeme» sigue siendo permiso de WhatsApp. Esto lo detectó la regresión de la 2.8.2.1 (C07/C22).

**Clases de las 24 frases pedidas (F01–F24):**

| Clase | Frases |
|---|---|
| `no_contacto` | 14 |
| `revocacion` | 2: «No recuerdo haberte dado permiso», «Jamás te dije que me escribieras» |
| `negativo` | 8: ya compré, por mi cuenta, no tengo dinero… |

Ninguna da permiso. No se clasificó todo como exclusión permanente.

**Respuestas que no autorizan:** «Ok», «Está bien», «Gracias», «👍», «Déjame ver», «Yo te aviso», «Después hablamos», «Voy a preguntar» y «Me comunico luego» nunca son `explicito`.

## 9. Restricciones de canal

**Clasificación** (G01–G10): «no me escribas por WhatsApp, llámame», «por aquí no», «por correo, no por aquí», «solo por llamada», «por Instagram/Messenger», «Whatsapp no», «no me mandes promociones», «evítame esos mensajes».

**Efecto** (G11–G17): después de la cotización, ninguna de esas frases deja aprobar (0 envíos).

Las preferencias se siguen guardando por canal (2.8.2.1).

## 10. Aprobación humana

**Controles:**
- `luna27_accion('aprobar')` reevalúa: con respuesta posterior, «No se puede aprobar…» (o «Solo se aprueba lo que está pendiente» si ya cerró).
- El disparador `luna283_aprobacion_respuesta` rechaza **cualquier** inserción en `aprobaciones_27`, también la automática o una hecha directo en la tabla, con el texto: «Seguimiento suspendido. El cliente respondió después de la cotización. Revise la conversación antes de continuar.» (E39).

**Lo que ve el administrador:** ese texto, la fecha de la cotización, la última interacción, el tipo, el motivo, el consentimiento, el canal y la evidencia.

**Acciones permitidas** (botones solo cuando aplican):
- revisar conversación;
- derivar a vendedor;
- marcar como resuelto (solo abiertas);
- marcar como comprado;
- registrar exclusión;
- registrar consentimiento verificable.

**No existe** «Forzar envío», «Ignorar consentimiento» ni «Enviar de todos modos» (J14).

**Consentimiento verificable** (`luna283_respuesta`) exige:
- que la solicitud sea un mensaje de la tienda, en el mismo chat, posterior a la cotización y anterior a la respuesta, y reconocido por `es_solicitud_consentimiento_277`;
- que la respuesta sea el ÚLTIMO mensaje posterior del cliente y esté clasificada `explicito` (sin negación);
- que el cliente no esté en la lista de no contactar.

Crea un consentimiento `verificado_283` de 7 días con la evidencia y revoca toda aprobación anterior. **No aprueba:** la aprobación sigue siendo otro paso humano, y hoy el modo es simulación.

Pruebas:
- F41: con evidencia, base nueva y sin aprobación automática.
- F42: negativa disfrazada, rechazada.
- F43: mensajes posteriores, rechazado.
- F44: solicitud anterior a la cotización, rechazada.
- Examen Hermes: «Ok» como respuesta a la solicitud, no se registra.

## 11. Seguridad de transmisión

Se conservan de la 2.8.2.1: idempotencia, cancelación de reservas no transmitidas, inciertos sin reenvío, control de teléfonos, límites, ventana, horarios, separación por empresa y pausa.

**La regla nueva aplica en cada paso:**
- evaluación;
- aprobación (disparador);
- reserva y preparación (reevalúan con `p_reserva`);
- último control inmediatamente antes del HTTP.

**Intervalo residual (inevitable):** entre `luna2821_ultimo_control` y la recepción de la solicitud por el proveedor HTTP pasan unos milisegundos. Un mensaje que entre en ese intervalo no puede detener un envío ya en vuelo. Queda registrado y se concilia (2.8.2.1). En simulación no hay transmisión.

## 12. Integración con caja

Flujo:
1. El cajero busca en el campo único: teléfono, últimos dígitos o código.
2. Elige una cotización. Queda apartada 2 h; no se elige sola por últimos dígitos y nunca por el nombre.
3. Factura normalmente.
4. Con la factura guardada, se vincula **sin esperar** (no bloquea, no reintenta la factura).

**Si el vínculo falla:** queda un incidente y se reintenta solo el vínculo. El reintento depende del permiso de ventas, no del piloto.

**El vínculo nunca escribe en:** facturas, detalle, inventario, clientes, devoluciones, precios, NCF/e-CF/ITBIS, caja, comisiones, formas de pago ni cuentas por cobrar.
- Revisión del código instalado: I15.
- Huella financiera antes y después en todos los flujos: grupo I.

## 13. Control de participantes

**Tablas:**
- `piloto_caja_283`: estado, días, inicio, fin, quién activó, nota.
- `piloto_participantes_283`: usuario, empresa, estado, incorporado/retirado con fecha, por quién y motivo.
- `piloto_historial_283`: cada acción con actor, motivo y fecha.

**Para buscar o seleccionar (`iniciar`) hace falta todo esto:**
- bandera de la empresa;
- usuario activo en Auth y de la empresa activa;
- **ventas Ver+Editar explícito**, también para un administrador;
- piloto vigente (activo y dentro de [inicio, fin));
- participante activo.

**Para completar lo ya seleccionado** (vincular, registrar fallo, cancelar): ventas. Supervisar lo ajeno: supervisor o administrador.

**Administración:** solo el propietario o un administrador (`luna283_piloto`). Agregar exige que el usuario YA tenga ventas Ver+Editar: **el piloto no concede permisos** (A29: `user_module_permissions` idéntica). Pruebas: grupo A (32).

## 14. Matriz de permisos

| Usuario | Buscar/seleccionar | Vincular su selección | Cancelar/vincular ajena | Administrar piloto | Anular vínculo |
|---|---|---|---|---|---|
| Cajero participante con ventas V+E | sí (piloto vigente) | sí | no | no | no |
| Cajero con ventas, NO participante | no | — | no | no | no |
| Participante que pierde ventas | no | no | no | no | no |
| Participante retirado tras seleccionar | no | sí (su venta en curso) | no | no | no |
| Ventas solo Ver | no | no | no | no | no |
| Supervisor con ventas | si participa | sí | sí | no | con «luna-vinculos» |
| Administrador / propietario | solo si participa Y tiene ventas | sí | sí | sí | sí |
| Usuario de otra empresa | no | no | no | no (ve su empresa) | no |
| Usuario bloqueado o eliminado | no | no | no | no | no |
| Sin sesión | no | no | no | no | no |

## 15. Protección financiera

**Grupo C (30)**, entre otras cosas:
- cantidades (4/1, 4/4, 4/6, 2/1, desconocida, otra pieza, parcial + resto);
- idempotencia y doble clic;
- fallo y reintento;
- factura anulada, de otra empresa, anterior o vencida;
- «vincular nunca crea»;
- «la factura no cambia» (texto completo de la fila igual);
- monto solo de lo cotizado;
- anulación y devolución sin tocar la factura.

**Grupo I (15):** huella de facturas, líneas, stock, clientes, devoluciones y productos idéntica antes y después de cada acción 2.8.3.

**No se creó ninguna factura de prueba en producción.**

## 16. Flujo del cajero

Ver `docs/MANUAL_CAJERO_PILOTO_WHATSAPP_MORLA.md`.
- **Dónde:** en Ventas, el botón discreto «¿Cotización de WhatsApp?» abre el recuadro en la misma pantalla.
- **Teclado:** Enter busca, Esc cierra, Ctrl+1..9 elige.
- **Resultado:** pieza, cotizado, fecha, quién cotizó, precio del chat (informativo) y teléfono oculto.
- **Selección:** «Vincular a esta venta» muestra «cotizado · en esta venta · pendiente», con **Cambiar** (aparta la nueva antes de soltar la anterior) y **Quitar**.
- **Sin coincidencia:** «Puede facturar normalmente».

## 17. Compras parciales

- 4 cotizadas, 1 comprada: `parcial`, pendientes 3. La cotización sigue en la búsqueda; una segunda factura con 3 la completa sin contar dos veces (C07).
- Sin cantidad verificable: `cantidad_desconocida`. Nunca asume 1.
- Otra pieza: `diferente`, no se atribuye.
- Más de lo cotizado: `completa_adicional`.

## 18. Métricas del piloto

**`metricas_piloto_283`** (administrador, con filtros de fecha, cajero, quién cotizó y estado):
- búsquedas con y sin resultado;
- seleccionadas y canceladas;
- ventas vinculadas: completas, parciales, otra pieza y cantidad desconocida;
- pendientes, fallidos y anulados;
- tiempo de búsqueda (servidor, ms) y de selección a venta (s);
- duplicados evitados;
- clientes identificados;
- monto vinculado;
- seguimientos potencialmente evitados;
- por cotizador: Luna, vendedor (panel) y vendedor (teléfono).

**Denominadores** (están también en la respuesta, en `definiciones`):

| Indicador | Cálculo |
|---|---|
| % ventas vinculadas | vinculadas ÷ facturas no anuladas hechas por participantes en el período (`facturas.usuario_id`) |
| % búsquedas con coincidencias | con resultado ÷ búsquedas |
| % selecciones con venta | vinculadas ÷ seleccionadas |
| % vínculos en revisión | (parciales + otra pieza + desconocidas) ÷ vinculadas |
| % contado identificadas | contado vinculadas ÷ facturas de contado de participantes (cliente genérico, nulo o «contado») |

- El monto vinculado **no es ingreso generado por Luna**.
- Una venta sin cotización **no** es oportunidad perdida.

## 19. Auditoría diaria

Misma función (`resumen_27_html`), mismo programador (`luna-morla-auditoria-diaria`), mismo horario y mismo destinatario (comprobados por huella en §29). Se agrega:
- **«Respuestas posteriores (2.8.3-B)»:** cuántas cotizaciones tuvieron respuesta del cliente.
- **«Resultados del piloto de caja»** (día N de 7): participantes, búsquedas, vinculadas por clase, monto, clientes, seguimientos evitados, errores y pendientes. Si no hubo actividad, una línea breve.
- **El día del cierre:** acumulado de 7 días y una recomendación técnica.

Verificado en el banco (D20) y en producción con reversa (§29). No se envió ningún correo de prueba.

## 20. Resultados de interfaz

`node scripts/luna283/probar-interfaz.mjs`. Chrome sin pantalla por protocolo DevTools, con los componentes REALES, un Supabase falso y datos ficticios. Playwright no está instalado; se usó el equivalente disponible. Resultado: **16/16**, 0 excepciones JS.

**Pruebas:**
- J01: caja oculta fuera del piloto.
- J02–J04: botón, panel sin ventana emergente, foco y búsqueda con Enter.
- J05: resumen de cantidades.
- J06: Quitar.
- J07: Cambiar, en el orden seguro.
- J08: Esc.
- J09: error que no interrumpe la venta.
- J10: sin resultados.
- J11: un nombre no busca.
- J12: móvil de 390 px sin desborde.
- J13: sección del piloto.
- J14: aviso de respuesta posterior sin «forzar envío».
- J15: piloto sin participantes, «Activar» deshabilitado.
- J16: el consentimiento verificable manda la evidencia.

Capturas en `docs/evidencias/luna283ab/capturas/` (01–09).

Las pruebas de interfaz de la 2.8.2.1 que buscaban la ventana emergente (`[role=dialog]`) quedan superadas por el nuevo panel en la misma pantalla. Es un cambio de diseño pedido, no una regresión.

## 21. Resultados de concurrencia

**Grupo H (25)**, con PostgreSQL real:
- 100 búsquedas simultáneas: 100 respuestas y 100 eventos.
- 100 selecciones de una oportunidad: 1 selección.
- Dos cajeros a la vez: uno gana.
- 100 vinculaciones repetidas: 1 vínculo.
- 100 aprobaciones con respuesta posterior: 0 aprobaciones.
- 100 reservas: 1 intento.
- 100 eventos repetidos del proveedor: 1 mensaje.
- 100 mensajes de 20 clientes: 0 aptos y 0 errores técnicos.
- Mensaje durante la reserva: lo cancela el control final.
- Compra y seguimiento a la vez: 0 envíos.
- Revocación durante búsquedas.
- Pausa contra 20 selecciones: 0 selecciones.
- Aprobación y mensaje a la vez: 0 envíos.
- Dos consentimientos verificables a la vez: 0 aprobaciones.
- **Reinicio REAL de PostgreSQL** entre selección y vínculo: la selección persiste y se vincula.
- Timeout del proveedor: incierto, sin reenvío.
- 8 carreras aleatorias mensaje/aprobación.

Conteo por categoría en `pruebas-concurrencia.json`.

## 22. Resultados de regresión

Ver la tabla final de resultados (al pie de este documento).

**Transiciones documentadas de las suites anteriores** (comportamiento más estricto, pedido por la 2.8.3):

| Prueba anterior | Antes | Ahora | Por qué |
|---|---|---|---|
| 2.8.2.1 A24 «autorización explícita después de aprobar → nueva evaluación» | quedaba apto | bloqueo `respuesta_posterior` | §15: una respuesta posterior solo abre una base nueva con evidencia verificada |
| 2.8.2.1 A25 modo automático tras suspender | `pendiente_aprobacion` | `evaluado` (bloqueado) | la respuesta posterior bloquea antes de llegar a pedir aprobación |
| 2.8.2.1 A26, A33, D01 aprobar con la tarjeta vieja | «escribió después de abrir la tarjeta» | «No se puede aprobar: negociando» | el rechazo ocurre antes (evaluación); 0 envíos igual |
| 2.8.2.1 E01 «administrador busca y selecciona» | podía, sin ventas | necesita participar y ventas V+E explícito | regla del piloto (§6 del encargo) y hallazgo de la revisión de código |
| 2.8.2.1 E23 usuario de otra empresa | «no está activa» | «piloto no está activo (sin_configurar)» | rechazo igual, otro mensaje |
| 2.8.1/2.8.2 K66 permiso explícito con captura apagada | `sin_consentimiento` | `negociando` (bloqueo `respuesta_posterior`) | el permiso llega DESPUÉS de la cotización: suspende el seguimiento (§B) |
| 2.8.1/2.8.2 P08, P09 usuario de otra empresa | «no ve / no selecciona» | «Sin permiso de ventas (Ver y Editar)…» | rechazo igual, se corta antes (no participa en el piloto) |
| 2.7.7 D24 permiso explícito en el chat | `sin_consentimiento` | `negociando` (bloqueo `respuesta_posterior`) | igual que K66 |
| 2.7.7 D25 y examen 2.7.7 SY10, con `consentimiento_auto` (solo por SQL; en producción está en `false`) | consentimiento `vigente` | `sugerido` | §B: tras la cotización solo vale el consentimiento verificado por una persona con evidencia; la captura automática ya no abre el seguimiento |
| Examen 2.8.2.1 M060 aprobar con tarjeta desactualizada | «escribió después…» | «No se puede aprobar: negociando» | igual que A26 |
| Examen 2.8.1/2.8.2 L101–L111 (cajero = administrador sin ventas explícito) | podía buscar/seleccionar | «Sin permiso de ventas (Ver y Editar)…» | igual que E01: el administrador necesita participar y tener ventas V+E |
| Examen 2.7.7 RG7 «Sí, escríbeme mañana» después del precio | `restriccion_temporal` (se escribía mañana) | suspendido (`contacto_posterior`) | §B: cualquier respuesta posterior suspende; solo reabre un consentimiento verificado |
| Interfaz 2.8.2.1 (ventana emergente) | `[role=dialog]` | panel en la misma pantalla | §7 del encargo: evitar ventanas emergentes |

**Regresión real encontrada y corregida** (suite 2.8.2.1, C07/C22): «No me llames, escríbeme por WhatsApp» quedaba `contradictorio` por la nueva regla de negación. Ahora se quita la negación de llamadas antes de revisar: vuelve a ser `explicito`.

**Segunda regresión real encontrada y corregida** (suite 2.8.1/2.8.2, K10): «Ya compré, no me escribas» quedaba `negativo` (la negativa comercial se revisaba primero) en vez de `no_contacto`. Ahora, si la frase trae además una prohibición de contacto o una revocación, gana la más restrictiva. Añadidos 2 casos al examen Hermes.

**Fallo anterior encontrado al publicar y corregido** (`sql/luna_metricas_27_motivo_nulo.sql`): con una cotización recién detectada y aún sin evaluar (motivo vacío), `metricas_27` (2.8.1/2.8.2) fallaba con «field name must not be null» y la sección de Luna del correo diario salía «no disponible». Único cambio: el motivo vacío se cuenta como `sin_evaluar`. Copiada de producción con `pg_get_functiondef`; ensayada con ROLLBACK; después de aplicarla el correo genera 1871 caracteres sin error. No cambia destinatario ni horario.

## 23. Examen Hermes

`node scripts/examen-hermes/seguimiento283.mjs`: **104 casos nuevos**, para un acumulado de **455**. Se conservan los 351 anteriores y no se tocan los 200 originales del agente conversacional.

**Etiquetas:** regresión, patrón real anonimizado (frases parafraseadas, sin datos), sintético, seguridad comercial, facturación, consentimiento y concurrencia.

**Cubre:**
- las tres negativas de Codex y variantes;
- negativas antes de aprobar;
- cambios de canal;
- respuestas sin consentimiento;
- 17 tipos de respuesta posterior, incluidos audio sin transcripción y foto;
- clientes de contado y compras parcial, completa y distinta;
- facturas múltiples, error de vinculación y vínculo duplicado;
- cajero fuera del piloto, piloto vencido y usuario sin permisos;
- consentimiento revocado;
- vendedor que retoma la conversación.

**Cero llamadas a modelos.**

## 24. Comparación histórica

`node scripts/luna283/simulacion-historica.mjs`. Lee producción en solo lectura y clasifica en bancos aislados, uno por etapa. Al repositorio solo van conteos.

| Ventana A (15/11–15/12) | 2.7.7 | 2.8.1/2.8.2 | 2.8.2.1 | **2.8.3-B** |
|---|---|---|---|---|
| Cotizaciones confirmadas | 78 | 53 | 53 | 53 |
| Probables (revisión) | 0 | 26 | 26 | 26 |
| Sin respuesta hasta la espera (18 h) | 15 | 8 | 8 | 8 |
| Mensajes que bloquean el seguimiento | 1 | 4 | 12 | 18 |
| Clientes que respondieron después de cotizar | — | — | — | **45** |
| Seguimientos suspendidos por respuesta posterior | — | — | — | **45** |
| Seguimientos potencialmente indebidos evitados vs 2.8.2.1 | — | — | — | **4** |
| Oportunidades realmente elegibles (sin respuesta, identificado, con consentimiento) | — | — | — | **0** |
| Sin identificar | — | — | — | 51 |
| Casos de revisión humana | — | — | — | 71 |
| Consentimientos verificables | — | — | — | 0 (no se envían solicitudes) |

Ventana B (últimos 30 días): mismas conclusiones (58 confirmadas, 49 respondieron, 4 indebidos evitados, 0 elegibles). Detalle en `simulacion-historica.json` y `comparacion-etapas.json`.

**Datos reales:** 0 vínculos de caja reales (el piloto no ha operado) y 0 compras verificables. No se atribuyó ningún comprador de contado.

## 25. Costos y rendimiento

- **Costo de IA:** cero llamadas a modelos en pruebas y examen.
- **Búsqueda de caja:** ~0,1 s en el banco (el tiempo de servidor se registra en cada búsqueda).
- **Correo diario:** genera en producción (con reversa) 1.872 caracteres sin error.
- **Duración de las suites:** ver el pie del documento.

## 26. Migraciones

| Archivo | Qué hace |
|---|---|
| `sql/luna_seguimiento_283.sql` | Todo 2.8.3-A/B; idempotente; reinstalarlo dos veces probado en la reversión |
| `sql/luna_piloto_283_morla.sql` | Bandera SOLO en Morla + piloto configurado (7 días) sin participantes; verifica que WhatsApp siga en simulación o no guarda nada |
| `sql/luna_seguimiento_283_revertir.sql` | Reversión; con candado si falta el paso 1 |
| `sql/luna_metricas_27_motivo_nulo.sql` | Arreglo de un fallo anterior: `metricas_27` con motivo vacío (§22). Independiente de la 2.8.3: NO se revierte con ella |

## 27. Funciones publicadas

**Edge Functions: ninguna cambió.** `luna-seguimiento` sigue igual. La web se publica en motoflow y repuestos-morla.

## 28. Procesos programados

Sin cambios: `luna-27-evaluar`, `luna-27-enviar`, `luna-277-detectar` y `luna-morla-auditoria-diaria` (mismo horario y comando, comparados por huella). Las métricas del piloto se calculan en la base, sin observar desde asistentes.

## 29. Estado real de producción

`docs/evidencias/luna283ab/estado-produccion.json`. Lo genera `node scripts/luna283/estado-produccion.mjs despues` después de publicar (ver el pie).

## 30. Evidencia de activación exclusiva de Morla

`activacion-piloto.json`:
- bandera encendida solo en `00000000-0000-0000-0000-000000000001`;
- un solo piloto (Morla);
- 0 participantes fuera de Morla.

## 31. Fecha de inicio y fin del piloto

**El piloto NO se ha activado:** está *configurado*, sin participantes. La fecha de inicio será el momento en que el propietario pulse «Activar piloto» en el administrador de Luna, y el fin, 7 días naturales después. Ambas quedan en `piloto_caja_283` y en el historial.

## 32. Participantes autorizados

Ninguno todavía. En Morla hay **dos cuentas de caja** con ventas Ver+Editar y activas:
- una con la mayoría de las facturas de los últimos 30 días, pero con rol de administrador en la empresa;
- otra sin facturas.

No es un candidato inequívoco, así que no se eligió (§6 del encargo). Falta solo que el propietario indique cuál participa.

## 33. Verificación de cero mensajes reales de seguimiento

- **Producción:** `intentos_27` sin `enviado`, 0 mensajes con origen `luna_seguimiento` en chats, `LUNA_27_ENVIO_REAL` ausente, modo `simulacion`.
- **Pruebas:** todas con proveedor falso.

## 34. Verificación de seguridad financiera

§15 y grupo I. Ninguna función 2.8.3 escribe en tablas financieras (I15). Ninguna factura real creada.

## 35. Riesgos pendientes

1. Intervalo residual milisegundos antes del HTTP (§11).
2. **El piloto depende de que el cajero use la función.** Si nadie busca, las métricas serán cero: el correo diario lo señala como «oportunidad de mejora».
3. **Clientes que escriben desde otro número** no se relacionan. Se buscan por código o últimos dígitos (solo candidatos).
4. **El clasificador sigue siendo por reglas.** Ya no decide el envío, pero sí la etiqueta de exclusión. Un falso «no contactar» excluye de más, lo que es seguro pero puede perder oportunidades. La revisión encontró 3 y se corrigieron.
5. **Hoy ninguna oportunidad histórica sería realmente elegible** (0): no hay consentimientos registrados. Esto es información para la decisión 2.8.3-C, no un fallo.

## 36. Limitaciones

- La búsqueda por nombre está deshabilitada a propósito.
- El tiempo de búsqueda registrado es el del servidor (el del navegador no se guarda).
- Las pruebas de interfaz usan Chrome por DevTools, no Playwright.

## 37. Pausa inmediata

**Piloto:** administrador de Luna → «PILOTO DE CAJA · REPUESTOS MORLA» → **Pausar ahora** (motivo). Desde ese instante nadie busca ni selecciona; las ventas en curso se completan.

**Por SQL:**
```sql
update luna_privada.piloto_caja_283 set estado = 'pausado', actualizado = now() where empresa = '00000000-0000-0000-0000-000000000001';
```

**Apagar la caja en todas las empresas:**
```sql
update public.config_empresa set feat_luna_vinculacion_caja = false where feat_luna_vinculacion_caja;
```

**Seguimiento:** `luna27_pausa` (sin cambios).

## 38. Reversión

1. `node scripts/correr-sql.mjs sql/luna_seguimiento_2821.sql`
2. `node scripts/correr-sql.mjs sql/luna_seguimiento_283_revertir.sql`

Detalles:
- Si se salta el paso 1, el paso 2 se detiene sin cambiar nada.
- No borra evidencia: el piloto queda finalizado con historial y los consentimientos verificados se respaldan.
- La web anterior se vuelve a publicar desde el commit previo.
- Ensayado: `validacion-reversion.json`, 10/10.

## 39. Archivos modificados

**SQL:**
- `sql/luna_seguimiento_283.sql`
- `sql/luna_seguimiento_283_revertir.sql`
- `sql/luna_piloto_283_morla.sql`
- `sql/luna_metricas_27_motivo_nulo.sql`

**Web:**
- `src/components/ventas/VincularWhatsAppCaja.jsx`
- `src/lib/lunaCaja.js`
- `src/pages/VentasPage.jsx`
- `src/components/whatsapp/LunaPilotoCaja.jsx` (nuevo)
- `src/components/whatsapp/LunaSeguimiento.jsx`

**Pruebas:**
- `scripts/probar-luna283.mjs`
- `scripts/luna283/*` (interfaz, reversión, reproducción, simulación histórica, estado de producción, auditoría rápida)
- `scripts/examen-hermes/seguimiento283.mjs`
- `scripts/luna27/banco.mjs` (columnas de producción `usuario_id`/`full_name`, instala la 2.8.3, modo compatible para las suites anteriores)
- `tests/lunaCaja283.test.js`

**Documentos:**
- este informe;
- `docs/MANUAL_CAJERO_PILOTO_WHATSAPP_MORLA.md`;
- `docs/evidencias/luna283ab/`.

## 40. Hashes de commits

Ver el pie del documento.

## 41. Consultas SQL de verificación (solo lectura)

```sql
select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27;
select tenant_id from public.config_empresa where feat_luna_vinculacion_caja;               -- solo Morla
select empresa, estado, inicio, fin, dias from luna_privada.piloto_caja_283;
select count(*) from luna_privada.piloto_participantes_283 where estado = 'activo';
select accion, creado, motivo from luna_privada.piloto_historial_283 order by id;
select luna_privada.clasificar_consentimiento_277('Me niego a que vuelvan a escribirme.');  -- no_contacto
select count(*) from pg_trigger where tgname = 'luna283_aprobacion_respuesta';               -- 1
select estado, count(*) from luna_privada.intentos_27 group by 1;                            -- sin «enviado»
select motivo, count(*) from luna_privada.oportunidades_27 group by 1;
```

## 42. Comandos reproducibles

```bash
node scripts/probar-luna283.mjs                      # A–I (banco aislado)
node scripts/luna283/probar-interfaz.mjs             # J
node scripts/examen-hermes/seguimiento283.mjs        # examen 2.8.3
node scripts/luna283/reproducir-codex.mjs antes|despues
node scripts/luna283/validar-reversion.mjs
node scripts/luna283/simulacion-historica.mjs        # producción solo lectura
node scripts/luna283/estado-produccion.mjs despues   # producción solo lectura
node scripts/luna283/auditoria-rapida.mjs
LUNA283_COMPAT=1 node scripts/probar-luna2821.mjs    # suites anteriores con la 2.8.3 (modo compatible por defecto)
npx vitest run tests/lunaCaja283.test.js tests/lunaCaja.test.js
```

## 43. Checklist independiente para Codex

- [ ] Las tres frases antes de aprobar: 0 envíos (`reproducir-codex.mjs despues`).
- [ ] Una foto o un audio sin texto después de cotizar: no se aprueba.
- [ ] `insert into aprobaciones_27` directo con respuesta posterior: rechazado por el disparador.
- [ ] Un cajero con ventas que no participa: no busca.
- [ ] Un administrador participante sin ventas: no busca.
- [ ] Piloto pausado o vencido: no se inicia nada; una selección previa sí se completa.
- [ ] Compra 4/1: parcial, pendientes 3; segunda factura con 3: completa.
- [ ] Huella financiera igual antes y después de vincular, anular y fallar.
- [ ] Producción: caja solo en Morla, piloto sin participantes, simulación, cero envíos.
- [ ] Reversión: candado y 10/10.

## 44. Recomendación sobre la 2.8.3-C

**No activar envíos reales todavía.** La simulación histórica muestra 0 oportunidades realmente elegibles: no hay consentimientos registrados y casi todos los clientes responden después de la cotización.

**Antes de la 2.8.3-C:**
1. Cerrar el piloto de caja (7 días) y revisar sus métricas.
2. Decidir si se envían solicitudes de permiso reales: requiere autorización expresa y otra auditoría.
3. Volver a medir.

La 2.8.3-C requiere la auditoría independiente de Codex y una nueva autorización expresa del propietario.

---

## Resultados finales (pie)

**Fecha:** 17/12/2026. Todas las suites con la 2.8.3 instalada, en PostgreSQL 17 embebido y aislado, con proveedor falso: 0 mensajes reales, 0 llamadas a modelos.

| Batería | Resultado | Notas |
|---|---|---|
| Nueva 2.8.3 (A32 B25 C30 D21 E40 F43 G20 H25 I15) | **251/251** | 0 errores técnicos; 497 s |
| Interfaz (J) | **16/16** | 0 excepciones JS; capturas en `capturas/` |
| Examen Hermes 2.8.3 | **104/104** | acumulado 455 |
| Reversión | **10/10** | |
| Reproducción del hallazgo de Codex | antes 3/6 · **después 6/6** | |
| Vitest | **1785/1785** | |
| Auditoría rápida (con producción) | **19/19** | |
| Suite 2.8.2.1 | 196/203 | 7 = transiciones documentadas (§22) |
| Suite 2.8.1/2.8.2 | 249/252 | 3 = transiciones (K66, P08, P09); K10 era regresión real, corregida |
| Suite 2.7.7 | 208/210 | 2 = transiciones (D24, D25) |
| Suite 2.7 | **39/39** | |
| Examen 2.8.2.1 | 86/87 | M060 = transición |
| Examen 2.8.1/2.8.2 | 93/104 | 11 de caja = transición E01 (cajero administrador sin ventas explícito) |
| Examen 2.7.7 | 101/103 | RG7, SY10 = transiciones |
| Examen 2.7 | **57/57** | |

Ningún fallo de las suites anteriores es un permiso de más: todos son rechazos más tempranos o más estrictos (otra razón, mismo resultado: 0 envíos y 0 cambios financieros).

**Producción después de publicar** (`estado-produccion.json`, `activacion-piloto.json`):
- Migraciones aplicadas: `luna_seguimiento_283.sql`, `luna_piloto_283_morla.sql` y `luna_metricas_27_motivo_nulo.sql`.
- Morla: `modo=simulacion`, `envio_real_autorizado=false`, `consentimiento_auto=false`, `horas_espera=18`. `LUNA_27_ENVIO_REAL` ausente.
- `feat_luna_vinculacion_caja`: encendida en **1 empresa (Morla)**.
- Piloto: **configurado, 0 participantes, sin activar**. No está operativo.
- 0 envíos, 0 aprobaciones vivas, 0 errores técnicos de Luna en 24 h.
- Auditoría diaria: mismo horario, mismo destinatario, genera sin error.
- Web publicada en motoflow y repuestos-morla. Edge Functions sin cambios.

**Commits:** `ba1f9f7ec` (código, SQL, pruebas, evidencia, web publicada) en la rama `feat/mercancias-filtros`; este pie se completa en el commit siguiente.
