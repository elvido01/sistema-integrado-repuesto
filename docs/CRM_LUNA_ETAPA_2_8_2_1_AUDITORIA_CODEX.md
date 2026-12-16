# Luna — Etapa 2.8.2.1 · Informe para la auditoría independiente de Codex

Etapa de correcciones finales de seguridad comercial antes del piloto 2.8.3. Todo sigue en **SIMULACIÓN**: no se envió ningún mensaje real, la vinculación con caja está apagada en todas las empresas y no se tocó ningún dato financiero real.

Evidencias: `docs/evidencias/luna2821/` (JSON compactos, sin datos personales) y capturas en `docs/evidencias/luna2821/capturas/`.

---

## 1. Resumen ejecutivo

Los cuatro hallazgos de Codex se reprodujeron y están corregidos:

| # | Hallazgo | Antes | Después |
|---|---|---|---|
| 1 | Una negativa posterior a la aprobación humana terminaba en envío | 3 de 4 frases → 1 envío simulado | 0 envíos. **Cualquier** mensaje nuevo del cliente suspende la aprobación, sin depender del clasificador |
| 2 | Restricciones de canal leídas como permiso de WhatsApp | «No tienes permiso…», «Evita escribirme…», «Escríbeme por correo, no por aquí» → `explicito` | `no_contacto` / `canal_prohibido`; consentimiento y preferencia independientes por canal |
| 3 | La caja no exigía permisos comerciales | Usuario sin módulo de ventas buscaba y seleccionaba | Matriz de permisos en PostgreSQL (ventas Ver+Editar, supervisor, anular) |
| 4 | La compra completa/parcial no miraba cantidades | 4 cotizadas, 1 comprada → `confirmada` / `comprado` | `parcial`, pendientes 3, revisión humana |

Evidencia de la reproducción: `reproduccion-codex-antes.json` tiene 1 de 6 escenarios correctos y `reproduccion-codex-despues.json` tiene 6 de 6.

**Pruebas, todas aprobadas:**

| Batería | Resultado |
|---|---|
| Nueva 2.8.2.1 | 203/203 |
| 2.8.1/2.8.2 (con la 2.8.2.1 instalada) | 252/252 |
| 2.7.7 | 210/210 |
| 2.7 | 39/39 |
| Interfaz | 10/10 |
| Estrés | 15/15 |
| Reversiones (2.8.2.1 / 2.8.1 / 2.7.7) | 7/7, 8/8 y 8/8 |
| Examen Hermes | 351/351 (57 + 103 + 104 + 87) |
| Vitest | 1754/1754 |
| Errores técnicos ocultos | 0 |

**Publicado en simulación:**
- La migración.
- La Edge Function `luna-seguimiento`.
- La web, en motoflow y repuestos-morla.

**Recomendación:** apta para que Codex haga la auditoría de aceptación. El piloto 2.8.3 sigue requiriendo la autorización expresa del propietario (§41).

## 2. Estado inicial (lectura de producción antes de publicar)

**Configuración y contadores:**
- `config_27` de Morla: modo `simulacion`, `envio_real_autorizado=false`, `consentimiento_auto=false`, `horas_espera=18`, versión 1.
- Caja activa en 0 empresas.
- 0 aprobaciones, 0 intentos, 0 consentimientos.
- 12 oportunidades: 9 con ventana vencida, 2 por actividad posterior, 1 sin mensaje del cliente.

**Programadores:**

| Programador | Horario | Huella del comando |
|---|---|---|
| `luna-27-evaluar` | `*/15 12-23` | — |
| `luna-27-enviar` | `*/5 13-22` | — |
| `luna-277-detectar` | `*/5` | — |
| `luna-morla-auditoria-diaria` | `59 11 * * *` | md5 `8efb8b09…4d4f` |

- Destinatario de la auditoría: md5 `68475565…a9a8`.
- Commits de referencia: 137f3dd73, 3f15fcd77, b6ccec841, 82c8c0cf8. No había commits posteriores.

## 3. Arquitectura final

```
mensaje del cliente ──► disparador (al insertar o EDITAR) ─► suspender_2821 (si hay aprobación viva)
                                                   │ programador ocupado → «diferida» (la reserva lo vuelve a ver)
detectar_277 (programador) ─► revocaciones + preferencias por canal + suspensiones + reapertura por anulación/devolución
evaluar_una_27 ─► suspender_2821 primero · huella de entrada dentro de la huella de aprobación
aprobar (persona) ─► compara la huella que VIO (bandeja recién cargada) con la actual
luna27_reservar ─► suspender_2821 · sin aprobación automática si estuvo suspendida
luna27_preparar ─► compara la evidencia de la aprobación con la entrada actual
luna2821_ultimo_control ─► inmediatamente antes del HTTP: entrada, envío permitido, caja y reevaluación completa
proveedor (HTTP) ─► luna27_resultado
```

La **huella de entrada** (`entrada_2821`) se calcula sobre los mensajes del cliente de **todos** los chats del mismo teléfono en la **misma** empresa:
- La clave de cada mensaje es el id del proveedor o, si falta, su contenido más la hora del proveedor.
- Incluye el md5 del texto, así que una edición cambia la huella.
- No depende de `created_at` ni de la fecha que declare el proveedor.
- Los webhooks duplicados no crean filas (índice único), así que no cambian la huella.
- Confirmaciones de lectura o entrega, mensajes del agente o vendedor y eventos `system`/`status` no cuentan.

## 4. Archivos revisados

**SQL:**
- `sql/luna_seguimiento_27.sql`, `_277.sql`, `_2812.sql` y sus reversiones.

**Envío:**
- `supabase/functions/_shared/seguimientoLuna.mjs`
- `supabase/functions/luna-seguimiento/index.ts`

**Interfaz y permisos:**
- `src/pages/VentasPage.jsx`, `src/lib/lunaCaja.js`
- `src/components/ventas/VincularWhatsAppCaja.jsx`, `src/components/whatsapp/LunaSeguimiento.jsx`
- `src/lib/permissionsHelper.js`, `src/contexts/SupabaseAuthContext.jsx` (solo lectura)

**Modelo de permisos en producción (lectura):**
- `user_module_permissions` no tiene empresa.
- Roles: `profiles.role` y `usuarios_empresas.rol`.
- Morla: los vendedores tienen `ventas` con Ver+Editar.

## 5. Reproducción exacta de los fallos de Codex

`node scripts/luna2821/reproducir-codex.mjs antes|despues` sigue el escenario de Codex paso a paso:
1. Oportunidad con consentimiento anterior.
2. Modo de aprobación manual.
3. Un administrador aprueba.
4. El cliente escribe.
5. `evaluar_27`.
6. Lote con proveedor falso.

Además clasifica 12 frases de canal, prueba la caja con un usuario sin ventas y vincula 4 cotizadas contra 1 comprada. El modo `antes` instala la 2.8.1/2.8.2 sin la 2.8.2.1.

## 6. Evidencias anteriores a la corrección

Archivo `reproduccion-codex-antes.json`:
- 3 de las 4 frases terminaron en `aprobado/apto` con 1 envío simulado.
- «Por Instagram mejor» → `ambiguo`. «No me llames, escríbeme por WhatsApp» → `negativo`. «No me mandes promociones, solo avísame…» → `no_contacto`. «No me escribas hoy» → `no_contacto`.
- Usuario sin ventas: búsqueda y selección **permitidas**.
- 4 cotizadas y 1 comprada: `confirmada` → `comprado`.

## 7. Evidencias posteriores a la corrección

Archivo `reproduccion-codex-despues.json`: 6/6 correctos.
- Las 4 frases → `excluido`, 0 envíos.
- Caja → `Sin permiso de ventas (Ver y Editar)`.
- Cantidades → `parcial`, `compra_parcial_revision`.

## 8. Suspensión de aprobaciones (2.8.2.1-A)

**Qué guarda cada aprobación** (columnas nuevas de `aprobaciones_27`): huella, claves de los mensajes, último mensaje, su fecha del proveedor, su fecha de registro, conteo y conversación. Ya tenía empresa, teléfono, cliente, `config_version` (versión del contexto) e id.

**Cómo llega la evidencia:**
- Se copia del cálculo que vio la evaluación (`fijar_entrada_2821`).
- Un disparador la llena si una aprobación entra por otro camino.

**Qué hace `suspender_2821` cuando hay un mensaje nuevo:**
- Revoca la aprobación con `mensaje_nuevo_cliente`.
- Cancela las reservas que no se transmitieron.
- Saca la oportunidad de la cola: queda `pendiente_aprobacion`, bloqueada, motivo `aprobacion_suspendida`.
- Guarda qué mensaje la produjo y cuántos eran nuevos en `suspensiones_2821`.
- Registra el evento.

**Sin regeneración automática:**
- Una oportunidad con `suspendida_en` no recibe una aprobación automática nueva, ni en la evaluación ni en la reserva.
- Hace falta una persona; la aprobación humana nueva limpia la suspensión.
- Una autorización explícita posterior crea una evaluación nueva y **nunca** reutiliza la aprobación vieja (prueba A23).

**Dónde se comprueba:**
1. Al ingresar o editar el mensaje (disparador).
2. En la detección.
3. En la evaluación.
4. Al aprobar (huella que vio la persona).
5. En la reserva.
6. En la preparación.
7. En el control final antes del HTTP.

**Interacciones nuevas que suspenden:** «Gracias», «Ok», «👍», imagen, nota de voz, documento, ubicación y sticker (pruebas A04–A11). La suspensión sale de la huella, no del clasificador.

**Lo que NO suspende** (pruebas A15–A18):
- un webhook duplicado;
- una confirmación de lectura;
- un mensaje del agente o del vendedor (ese caso lo cierra la regla 2.7 «actividad posterior»);
- un evento técnico.

**Otros casos:**
- Un mensaje que llega tarde con fecha vieja sí suspende (A20).
- Si hay varias oportunidades abiertas, se suspenden todas (A21).
- Otra conversación del mismo teléfono también suspende (A22).
- El mismo teléfono en otra empresa no toca esta (A23).
- Si el cliente retoma la conversación, se cancela el seguimiento de abandono (A29).

## 9. Consentimiento y revocaciones (2.8.2.1-B)

El clasificador se reescribió. Prioridad: exclusión/prohibición → revocación → canal prohibido → otro canal → condicionado → no promociones → negativa → temporal → contradictorio → explícito.

**Correcciones:**
- Negaciones con «permiso», «autorizo», «prohíbo», «evita», «abstente», «nadie te dio permiso».
- «No me estés escribiendo», «no vuelvan a llamar ni escribir».
- Faltas y abreviaturas («nunk m escriban», «no m escrivas ma», «d»→«de»), y palabras con punto final.

**Reglas de contradicción y tiempo:**
- Un permiso con una negación a ≤ 6 palabras es `contradictorio`, que bloquea. Un audio largo («Sí… [20 palabras]… no») no cuenta como contradicción.
- «No me escribas hoy» es temporal, no exclusión permanente.

**Alcances:**
- La exclusión general afecta todas las oportunidades del teléfono en la empresa.
- Una negativa sobre una pieza («ya lo compré») descarta esa oportunidad **sin** revocar el permiso general.
- `no_promociones` revoca solo el permiso de promociones.

Las 35 frases obligatorias: 35/35 sin permiso (pruebas B01–B35).

## 10. Restricciones de canal (2.8.2.1-C)

- `canales_2821(texto)` da un estado por canal (WhatsApp, llamada, correo, Instagram, Messenger y promociones), la condición si la hay y `no_antes_de` (ventana en hora dominicana).
- Se registra en `preferencias_canal_2821` **solo como registro**: no se envía nada por otro canal (prueba C21: `net.llamadas` = 0).
- `consentimientos_27.canal` admite los 5 canales, y un permiso de otro canal no autoriza WhatsApp (C15–C18).
- Los 10 ejemplos obligatorios están en C01–C10. «Escríbeme mañana después de las tres» → desde el 17/12 a las 15:00 hora dominicana (C11).

## 11. Protección de reserva y transmisión (2.8.2.1-D)

**Control final** `luna2821_ultimo_control`:
- La función de envío lo llama justo antes del HTTP.
- Revisa la huella de entrada, si el envío está permitido, si hay un vínculo de caja y reevalúa todo (compra, vendedor, ventana).
- Si algo cambió, cierra el intento **sin transmitir**: `cancelado`, nunca `incierto`.
- Si el control no responde, no se transmite y se llama a `luna2821_no_transmitido` para no dejar el intento como incierto (hallazgo de la revisión de código).

**Intervalo residual (honesto):**
- Entre la respuesta del control y la llamada HTTP quedan milisegundos.
- Un mensaje que entra justo ahí no se puede detener: sale **una** vez y nunca dos (prueba A31).
- No existe atomicidad entre PostgreSQL y un proveedor HTTP.

**Entrega incierta:** se mantiene la clave de idempotencia, solo se concilia leyendo el historial y nunca se reenvía (D20, S12).

## 12. Permisos de caja (2.8.2.1-E)

`caja_perfil_2821` / `caja_exigir_2821`, validados en PostgreSQL en cada RPC:
- **Usuario:** debe tener sesión (`auth.uid()`). No puede estar bloqueado ni eliminado en `auth.users`.
- **Empresa:** tiene que pertenecer a la empresa activa.
- **Rol:** se toma `usuarios_empresas.rol` de esa empresa; si no existe, `profiles.role`.
- **Módulos:** `user_module_permissions` (`ventas`, y `luna-vinculos` para anular).

Detalles:
- La clave `luna-vinculos` se agregó a `MODULES` para que se pueda asignar desde la pantalla de permisos.
- El buscador es mínimo: sin conversación, teléfono oculto y nombre abreviado si solo se buscó por últimos dígitos.
- `luna28_caja_estado` devuelve la matriz para que la interfaz oculte o deshabilite botones; la base vuelve a validar igual.

## 13. Matriz de roles

| Acción | Quién |
|---|---|
| Buscar / seleccionar | admin u owner, o `ventas` Ver+Editar |
| Cancelar selección propia | el mismo usuario (con operar) |
| Cancelar selección ajena | supervisor/gerente con `ventas` Ver+Editar, o admin |
| Vincular / reintentar propio | operar + ser el que seleccionó |
| Vincular / reintentar ajeno | supervisor o admin (el retorno idempotente «repetido» no exige propiedad) |
| Corregir (equivalente revisado) | supervisor o admin |
| Anular | admin, o supervisor con `ventas` y `luna-vinculos` Ver+Editar |
| Configurar la bandera | solo por SQL (disparador `luna28_bandera_caja`) |

Casos probados (E01–E31): consulta sin Editar, sin ventas, bloqueado, eliminado, sesión vencida, permiso retirado después de seleccionar, cambio de empresa, usuario de otra empresa, rol por empresa, llamada directa como `anon` y bandera apagada.

## 14. Clasificación por cantidades (2.8.2.1-F)

`cantidades_2821(oportunidad)` calcula por producto: cotizada, comprada, devuelta, neta, pendiente (nunca negativa), adicional y % de cumplimiento.

**Fuente:**
- Cotizado: `cotizaciones_detalle` (agrupado por producto).
- Comprado: todas las facturas vinculadas válidas, cada una una sola vez.
- Devuelto: `devoluciones_detalle`.

**Unidades:**
- «UND», «unidad», «pieza» o vacío se comparan directamente.
- Otra presentación (juego, caja, par) va a revisión sin convertir.
- `productos.medida` **no** es una unidad (guarda tamaños como «428»). Era un hallazgo de la revisión y está corregido (F15).

**Estados posibles:** `completa`, `completa_adicional`, `parcial`, `diferente`, `desconocida`, `unidad_distinta`, `devolucion`, `anulada`, `equivalente_revisada`.

## 15. Compras parciales

- Caso 1 (4/1) → parcial, pendientes 3, sin cerrar (F01).
- Caso 4 (kit de 3, compró 2) → pendiente 1 piñón (F04).
- La parcial sigue disponible en caja para la siguiente factura (F05).

## 16. Facturas múltiples

- Caso 5: 1 + 3 en dos selecciones → completa acumulada (F05).
- La misma factura vinculada dos veces (administrador + caja) cuenta una vez (F12).
- Una factura no vinculada no cuenta (F28).

## 17. Anulaciones y devoluciones

- Devolución (aunque no tenga líneas) → `devolucion`, revisión humana.
- Anulación → `anulada`, revisión con el historial conservado.
- Una compra ya cerrada que luego tiene una anulación o devolución vuelve sola a revisión, sin reactivar mensajes (F30).
- Las compras cerradas antes de esta etapa con cantidad desconocida **no** se reabren (hallazgo de la revisión).

## 18. Protección financiera

Ninguna función 2.8.2.1 escribe en facturas, detalle, productos, clientes, devoluciones, inventario, caja, cuentas ni comisiones. La prueba G19 revisa el código instalado de más de 20 funciones.

**Huella financiera antes y después** de cada operación de vínculo (G01–G20):
- fallo después de guardar;
- red caída y reintento;
- error de impresión;
- emisión fiscal (la RPC no recibe NCF, ITBIS ni precio);
- dos clics;
- dos cajeros;
- cierre del navegador;
- cambio de usuario;
- cambio de empresa;
- factura editada (Luna solo lee);
- factura anulada;
- devolución parcial y total.

Todas sin cambios. Estrés S04/S15: huella igual.

## 19. Cambios administrativos (interfaz)

**Bandeja de Luna:**
- Texto de suspensión en lenguaje claro: «El cliente volvió a escribir después de la aprobación…».
- Canales por cliente, compra parcial o completa con cantidades, y motivos nuevos traducidos.
- Métricas nuevas: aprobaciones suspendidas, requieren nueva aprobación, restricciones de canal, compras parciales y cantidad desconocida.
- «Aprobar» envía la huella calculada **al cargar** la bandeja.

**Caja:**
- Cotizado, comprado y pendiente por pieza, con aviso de compra parcial.
- Resultados deshabilitados sin permiso.
- Un error de Luna nunca detiene la venta.
- La cola de reintentos va por empresa **y usuario**.

**Auditoría diaria:** línea nueva «Seguridad 2.8.2.1», con la misma firma, horario y destinatario.

## 20. Pruebas de interfaz

Playwright no está instalado, así que se usó el equivalente disponible: Chrome sin pantalla por protocolo DevTools y Vite, montando los **componentes reales** con un Supabase falso y datos ficticios (`scripts/luna2821/probar-interfaz.mjs`).

- Resultado: 10/10, con 0 excepciones de JavaScript.
- Cubre escritorio y teléfono (375 px), sin desbordes.
- Capturas: `capturas/*.png`.

## 21. Resultados de concurrencia

**Grupo D, 20/20, con barreras controladas** (transacciones abiertas en otra conexión y ganchos `trasReservar`/`trasPreparar`):
1. antes de aprobar;
2. justo después;
3. durante la reserva;
4. después de reservar;
5. durante la preparación;
6. entre preparar y el proveedor;
7. revocación durante la reserva;
8. vendedor atendiendo;
9. compra;
10. caja durante la preparación;
11. cambio a simulación;
12. pausa;
13. cambio de teléfono;
14. cambio de producto;
15. edición del mensaje;
16. actualización tardía del proveedor;
17. dos administradores;
18. dos programadores;
19. reinicio de PostgreSQL;
20. pérdida del proveedor.

**Estrés, 15/15** (`pruebas-estres.json`):

| Escenario | Resultado |
|---|---|
| 100 reservas | 1 concedida |
| 100 lotes | 1 envío |
| 100 revocaciones | 0 envíos |
| 100 vínculos de la misma factura | 1 creado, 99 repetidos |
| 100 webhooks duplicados | 1 fila, aprobación viva |
| 100 clientes escribiendo a la vez | 100 aprobaciones suspendidas, 0 cruces, 0 envíos |
| Dos cajeros | 1 selección |
| Dos administradores | 1 aprobación |
| Aprobación y revocación | 0 envíos |
| Reserva y compra | lo preparado antes lo frena el control final |
| Mensaje y envío | cada envío una sola vez |
| Timeout | 1 contacto con el proveedor, incierto |

Escenarios técnicos:
- Reinicio de PostgreSQL con 50 reservas: los errores de conexión de la primera ronda se **cuentan**, no se ocultan. La segunda ronda no tuvo errores y ninguna oportunidad tuvo dos intentos.
- Caída de la función después de preparar: 0 envíos, y el intento queda incierto, no se reenvía.
- Permisos cambiados en medio de la transacción (×30): todo o nada.

## 22. Resultados de regresión y transiciones documentadas

Todas las baterías previas se ejecutaron **con la 2.8.2.1 instalada**: 2.7 39/39, 2.7.7 210/210 y 2.8.1/2.8.2 252/252.

Cambios de resultado que pide la especificación (cada uno queda en el código con `b.con2821` y un comentario):
- **Permisos de caja (E):** los cajeros de prueba reciben `ventas` Ver+Editar.
- **Cantidades (F, caso 7):**
  - las fixtures de «compra completa» declaran la cantidad (1);
  - una cotización de chat sin cantidad vinculada por una persona pasa a `compra_pendiente_confirmacion` (277 E03, examen RA42);
  - la clase sin pieza conocida pasa a `cantidad_desconocida` (2812 C17, examen L094).
- **«No quiero promociones»:** pasa de `negativo` a `no_promociones` (2812 K14, examen L029).
- **Suspensión al ingresar el mensaje:** la reserva se cancela antes de preparar, con motivo `mensaje_nuevo_cliente` (2812 K59–K61, 277 F02).
- **Control final:** un mensaje o una pausa después de preparar ya **no** se transmite (277 F12 y F13).
- **Reversiones:** la prueba de la 2.7 encadena primero la reversión 2.8.2.1, y la validación 2.8.1/2.8.2 se ejecuta sin la 2.8.2.1 encima.
- **Pruebas unitarias:**
  - la base falsa de `seguimientoLuna.test.js` responde al control final;
  - `lunaCaja.test.js` usa `toMatchObject`, porque el resultado ahora trae las cantidades.

En el examen nuevo, «nadie te dio permiso para escribirme» se había anotado `ambiguo` y se corrigió a `no_contacto`: es una prohibición. El requisito (nunca un permiso) no cambia.

## 23. Examen ampliado de Hermes

351/351 casos: 57 (2.7) + 103 (2.7.7) + 104 (2.8.1/2.8.2) + **87 nuevos**, sin llamadas a modelos.

Etiquetas de los nuevos:

| Etiqueta | Casos |
|---|---|
| Regresión de fallo | 21 |
| Patrón real anonimizado | 15 |
| Consentimiento | 17 |
| Sintético | 4 |
| Seguridad comercial | 10 |
| Integración financiera | 13 |
| Concurrencia | 7 |

Los 200 originales no se tocan. El examen encontró 5 huecos del clasificador, corregidos en SQL sin cambiar los criterios:
- «aquí no»;
- «no autorizo» sin pronombre;
- «nadie te dio permiso»;
- «ya no la necesito»;
- «solo si llega».

## 24. Comparación histórica (Repuestos Morla)

Ventana A: 15/11–15/12; ventana B: últimos 30 días. Producción se leyó en solo lectura y se clasificó en bancos aislados por etapa. Ventana A:

| | 2.7.7 | 2.8.1/2.8.2 | 2.8.2.1 |
|---|---|---|---|
| Cotizaciones confirmadas / elegibles | 78 | 53 | 53 |
| Probables (revisión) | 0 | 26 | 26 |
| Sin respuesta al cumplirse la espera (18 h) | 15 | 8 | 8 |
| Negativas detectadas | 0 | 3 | 3 |
| Exclusiones y revocaciones | 1 | 1 | 1 |
| Restricciones de canal | 0 | 0 | 0 |
| Mensajes que bloquean el seguimiento | 1 | 4 | 12 |
| Aprobaciones que se habrían suspendido | — | — | 0 |
| Seguimientos incorrectos evitados frente a la 2.8.1 | — | — | 0 |
| Clientes identificados | 3 | 2 | 2 |
| Sin consentimiento | 78 | 53 | 53 |

La ventana B da cifras casi iguales (79 / 54 / 54).

**Datos reales (no simulación):**
- 0 vínculos de venta y 0 de caja.
- 0 consentimientos.
- 0 aprobaciones.
- 0 envíos.
- Por eso **no hay** ventas relacionadas ni compras parciales verificables.

**No verificable:** quién compró al contado sin vínculo. No se infiere a nadie y no hay proyecciones de ingreso.

## 25. Estado de Supabase

Archivo `estado-produccion.json`: 21/21 comprobaciones.
- Simulación, sin autorización de envío, sin captura automática de consentimiento y espera de 18 h.
- `LUNA_27_ENVIO_REAL` ausente.
- Caja apagada en todas las empresas.
- 0 envíos.
- Auditoría con el mismo horario y destinatario, y genera sin error.
- El agente normal intacto.
- Migración registrada y 3 disparadores instalados.
- Funciones de envío solo para el servidor.
- 0 aprobaciones vivas y 0 errores técnicos.

## 26. Funciones publicadas

**Nuevas:**
- `ventana_2821`, `canales_2821`, `registrar_canales_2821`
- `clave_entrada_2821`, `entrada_2821`, `fijar_entrada_2821`, `aprobacion_entrada_2821`
- `suspender_2821`, `entrada_cliente_2821`
- `unidad_2821`, `cantidades_2821`
- `caja_perfil_2821`, `caja_exigir_2821`, `ficha_caja_2821`, `metricas_2821`
- `public.luna2821_ultimo_control`, `public.luna2821_no_transmitido`

**Reemplazadas con la misma firma:**
- Consentimiento: `normalizar_277`, `clasificar_consentimiento_277`, `consentimiento_detalle_281`, `consentimiento_vigente_277`, `aplicar_revocacion_281`, `revocaciones_281`.
- Motor: `detectar_277`, `compra_277`, `evaluar_una_27`, `luna27_reservar`, `luna27_preparar`, `luna27_accion`.
- Caja: `caja_28`, `luna28_caja_*` (7), `luna27_panel`, `resumen_27_html`.

**Disparadores:**
- `luna2821_entrada_cliente` (insert) y `luna2821_edicion_cliente` (update de texto) sobre `sales_messages`.
- `luna2821_aprobacion_entrada` sobre `aprobaciones_27`.

**Edge Function:** `luna-seguimiento`, que llama al control final.

## 27. Migraciones instaladas

- `sql/luna_seguimiento_2821.sql`: registrada `luna_seguimiento_2821.sql (1x, 2026-12-16 04:35 UTC)`. Es idempotente; se instaló dos veces seguidas en el banco.
- Antes se ensayó en producción dentro de una transacción con ROLLBACK: 17 funciones, 3 disparadores, simulación intacta y auditoría con la sección nueva.

## 28. Programadores

Sin cambios de horario, comando ni destinatario (§2 y §25).
- El disparador de ingreso no espera al programador: usa `pg_try_advisory_xact_lock` y, si está ocupado, deja el evento `diferida_programador_ocupado`; la reserva vuelve a comprobar.
- Un fallo del disparador no pierde el mensaje del cliente y queda como `error_tecnico`.

## 29. Verificación de cero mensajes reales

- Producción: `intentos_27` sin `enviado`, 0 mensajes de seguimiento en los chats, 0 aprobaciones.
- Pruebas: proveedor falso en todas, `envios_reales: 0` en cada JSON, y 0 llamadas a la API de mensajería.
- El lote en simulación no reserva ni contacta al proveedor (A34).

## 30. Evidencia de caja desactivada

- `config_empresa.feat_luna_vinculacion_caja = false` en todas las empresas.
- La bandera solo cambia por SQL (disparador).
- Toda RPC de caja (salvo `anular`) responde «no está activa» (E24, G20).

## 31. Rendimiento

- Huella de entrada: una consulta por teléfono, con decenas de mensajes.
- Disparador de ingreso: un `exists` sobre el índice parcial de aprobaciones vivas; en simulación no hace nada más.
- Estrés S06 (100 clientes con 100 evaluaciones completas): 267 s en el banco; el resto, entre 0,4 y 14 s.
- El panel calcula la huella actual solo para las oportunidades abiertas.

## 32. Limitaciones conocidas

1. Hay un intervalo residual de milisegundos entre el control final y la llamada HTTP (§11).
2. Una edición del mensaje del cliente se trata como interacción nueva y suspende (conservador).
3. Un mensaje viejo sincronizado tarde también suspende (conservador).
4. Lo `contradictorio` y lo `ambiguo` bloquean el seguimiento automático: algunos audios largos pueden quedar en revisión.
5. Una ventana temporal calculada no autoriza por sí sola: sigue haciendo falta el consentimiento, que nunca se registra solo.
6. Sin cantidad en la cotización no hay compra completa automática (caso 7): las cotizaciones de chat quedan en revisión cuando se vinculan.
7. Unidades: no hay tabla de equivalencias. Toda presentación distinta de la unidad va a revisión.

## 33. Riesgos pendientes

- Los clasificadores por reglas nunca son exhaustivos. El riesgo de un permiso falso queda contenido por la suspensión estructural, la aprobación humana y `consentimiento_auto=false`.
- Si se publica la Edge Function **antes** que la SQL, no se transmite nada y el intento queda incierto. Orden obligatorio: SQL → función → web.
- En la reversión, entre el paso 1 y el 2 las funciones reemplazadas fallan; conviene correrlos seguidos.
- La matriz de permisos usa permisos de módulo globales por usuario: `user_module_permissions` no distingue empresa; el rol sí se toma por empresa.

## 34. Procedimiento de reversión

1. `node scripts/correr-sql.mjs sql/luna_seguimiento_2821_revertir.sql`
   - Quita disparadores y funciones, apaga la bandera y revoca aprobaciones vivas.
   - Respalda los consentimientos de correo, Instagram y Messenger en `consentimientos_otros_canales_2821`.
   - Devuelve `luna27_reservar` a la versión 2.7.7.
   - Conserva toda la evidencia.
2. `node scripts/correr-sql.mjs sql/luna_seguimiento_2812.sql`
3. Publicar la Edge Function `luna-seguimiento` del commit 82c8c0cf8.

Validación: `scripts/luna2821/validar-reversion.mjs`, 7/7 (`validacion-reversion.json`).

## 35. Procedimiento de activación futura (NO ejecutado)

Solo con la autorización expresa del propietario, después de la auditoría de Codex:
- Piloto por SQL: `modo='aprobacion'` (nunca `automatico` al inicio), `envio_real_autorizado=true` y crear el secreto `LUNA_27_ENVIO_REAL`.
- Caja: `update config_empresa set feat_luna_vinculacion_caja=true where tenant_id=<Morla>` y empezar con un solo cajero.
- Asignar `luna-vinculos` solo a supervisores.

## 36. Archivos modificados

**Nuevos:**
- `sql/luna_seguimiento_2821.sql`, `sql/luna_seguimiento_2821_revertir.sql`
- `scripts/probar-luna2821.mjs`, `scripts/examen-hermes/seguimiento2821.mjs`
- `scripts/luna2821/` (reproducir-codex, estres, probar-interfaz y el banco `ui/`, simulacion-historica, validar-reversion, estado-produccion, resumen-pruebas)
- `docs/evidencias/luna2821/`, este informe

**Modificados:**
- `src/pages/VentasPage.jsx`, `src/lib/lunaCaja.js`, `src/components/ventas/VincularWhatsAppCaja.jsx`, `src/components/whatsapp/LunaSeguimiento.jsx`, `src/lib/permissionsHelper.js`
- `supabase/functions/_shared/seguimientoLuna.mjs`
- `tests/lunaCaja.test.js`, `tests/seguimientoLuna.test.js`
- `scripts/luna27/banco.mjs`: `auth.users`, `user_module_permissions`, `cantidad`/`unidad`/`medida`, selector de empresa y opción `sin2821`.
- Suites y exámenes previos: solo las transiciones de §22.
- `scripts/revision-sensible.json` (candado aprobado), `dist/`

## 37. Hashes de commits

Ver el commit de esta etapa en la rama `feat/mercancias-filtros`: el primer commit posterior a 82c8c0cf8 con el título «Luna 2.8.2.1». El hash definitivo queda anotado en el commit siguiente, igual que en etapas anteriores.

## 38. Comandos reproducibles

```bash
node scripts/luna2821/reproducir-codex.mjs antes      # sin 2.8.2.1: 1/6
node scripts/luna2821/reproducir-codex.mjs despues    # con 2.8.2.1: 6/6
node scripts/probar-luna2821.mjs                      # 203
node scripts/probar-luna2812.mjs; node scripts/probar-luna277.mjs; node scripts/probar-seguimiento-luna.mjs
node scripts/examen-hermes/seguimiento2821.mjs        # + seguimiento2812/277/27
node scripts/luna2821/estres.mjs                      # 15 escenarios (~8 min)
node scripts/luna2821/probar-interfaz.mjs             # 10 (Chrome sin pantalla)
node scripts/luna2821/validar-reversion.mjs
node scripts/luna2821/simulacion-historica.mjs        # producción en solo lectura
node scripts/luna2821/estado-produccion.mjs           # solo lectura
npx vitest run tests/lunaCaja.test.js tests/seguimientoLuna.test.js
```

## 39. Consultas SQL de auditoría (solo lectura)

```sql
select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27;
select count(*) from public.config_empresa where feat_luna_vinculacion_caja;
select tgname from pg_trigger where tgname like 'luna2821%';
select count(*) from luna_privada.aprobaciones_27 where revocada_en is null and usada_en is null;
select estado, count(*) from luna_privada.intentos_27 group by 1;
select origen, motivo, count(*) from luna_privada.suspensiones_2821 group by 1, 2;
select canal, estado, count(*) from luna_privada.preferencias_canal_2821 group by 1, 2;
select luna_privada.clasificar_consentimiento_277('No tienes permiso para escribirme');   -- no_contacto
select archivo, veces, ejecutado_at from public.schema_migraciones where archivo like 'luna_seguimiento_28%';
```

## 40. Checklist independiente para Codex

### Pruebas independientes recomendadas para Codex

| Qué comprobar | Prueba |
|---|---|
| Las tres frases que antes enviaban | `reproducir-codex.mjs despues` (grupo `aprobacion_y_negativa`) |
| Negativa posterior a la aprobación humana | `probar-luna2821.mjs` A01–A03; en SQL: aprobar → insertar mensaje → `select revocada_motivo from aprobaciones_27` |
| Cambio de canal | `select luna_privada.canales_2821('Escríbeme por correo, no por aquí', now())` → `whatsapp: bloqueado` |
| Compra parcial por cantidad | F01, o `select luna_privada.cantidades_2821(<oportunidad>)` |
| Usuario sin permisos de caja | E03/E04 y `reproducir-codex.mjs` (`permisos_caja`) |
| Fallo de vínculo sin cambio financiero | G01 (huella antes y después) |
| Las protecciones de producción | `node scripts/luna2821/estado-produccion.mjs` (21/21) |

Checklist:
- [ ] 0 envíos reales.
- [ ] Bandera de caja apagada.
- [ ] `LUNA_27_ENVIO_REAL` ausente.
- [ ] Auditoría sin cambios.
- [ ] 3 disparadores.
- [ ] Reversión 7/7.
- [ ] Huella financiera igual.
- [ ] Ningún permiso de WhatsApp a partir de una negativa.

## 41. Recomendación sobre el piloto 2.8.3

Técnicamente lista para la **auditoría de aceptación** de Codex: los cuatro hallazgos están corregidos con evidencia y no quedan fallos conocidos que permitan contacto indebido o que afecten la facturación. El riesgo restante es el intervalo de milisegundos del §11.

Recomendación para el piloto, solo tras la auditoría y la autorización del propietario:
- Modo de **aprobación manual**, un límite diario bajo y un solo cajero en caja.
- Revisar a diario las suspensiones y las preferencias de canal.
