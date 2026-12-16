# Luna — Etapa 2.7.7: auditoría para Codex

Seguimiento comercial de cotizaciones de Repuestos Morla. Este documento responde a los dos hallazgos críticos de Codex sobre la 2.7 (aprobación manual y supervisor comercial) y documenta las subetapas A–G.

**Estado al cerrar:** publicada en producción en **SIMULACIÓN**. Las tres llaves del envío real siguen apagadas. No se ha enviado ningún mensaje de seguimiento a ningún cliente.

Toda la evidencia está en [`docs/evidencias/luna277/`](evidencias/luna277/). Cada cifra de este informe sale de esos archivos: si una cifra no está ahí, no aparece aquí.

---

## 1. Resumen ejecutivo

**Hallazgo 1 de Codex — aprobación manual.** Al pasar de automático a manual, una oportunidad ya «aprobada» por el sistema se seguía reservando sin que nadie la aprobara.
- El fallo se reprodujo en la 2.7 (prueba A01).
- En la 2.7.7 está corregido dentro de PostgreSQL (A02–A23).
- La aprobación humana es ahora un registro propio con evidencia completa. Vence, se revoca sola ante cualquier cambio relevante, y la reserva la exige en el mismo `SELECT … FOR UPDATE` que concede el envío.

**Hallazgo 2 de Codex — supervisor comercial.** Las dos frases de Codex se rechazan, junto con 46 frases prohibidas más.
- El texto se normaliza antes de revisarlo: acentos, mayúsculas, espacios, emojis, abreviaturas dominicanas e informalidad.
- Las 7 variantes correctas y los 10 modelos técnicos (CG 125, C70, AX100, Cadena 428…) siguen permitidos.
- El mensaje final se revisa **después** de insertar el nombre de la pieza. Si queda dudoso, se usa la plantilla general.

**Subetapas.**

| | Qué es | Estado |
|---|---|---|
| A | Creación temprana desde el mensaje de cotización | Hecha |
| B | Comparación de esperas (simulación histórica) | Hecha |
| C | Consentimiento | Hecho |
| D | Ventas de contado | Hecho, solo sugerencias reversibles |
| E | Seguridad reserva→transmisión | Hecha |
| F | Panel de administración | Hecho |
| G | Auditoría diaria | Hecha |

**Pruebas: 440 de 440.**

| Suite | Resultado |
|---|---|
| Unitarias | 31/31 |
| Integración 2.7 | 39/39 |
| Examen 2.7 | 57/57 |
| Integración 2.7.7 | 210/210 |
| Examen Hermes 2.7.7 | 103/103 |

El examen de seguimiento suma 160 casos (57 + 103).

**Hallazgo principal de la simulación histórica (30 días reales de Morla, solo lectura).**
- La 2.7.7 ve 78 cotizaciones; la 2.7 veía 11.
- Sin embargo, **ninguna** cotización contactable corresponde a un cliente identificable en facturación: 71 de 78 no coinciden con ningún cliente.
- Con la regla vigente (sin compra verificable no se contacta), hoy **nadie** sería contactado.
- Esto es una decisión del dueño, no un fallo técnico (§27 y §35).

## 2. Estado inicial (antes de la 2.7.7, producción, lectura)

**Configuración de Morla (`config_27`)**

| Campo | Valor |
|---|---|
| `modo` | `simulacion` |
| `envio_real_autorizado` | `false` |
| `horas_espera` | 18 |
| límite diario | 20 |

**Datos**
- Intentos de envío: 0.
- Consentimientos: 0.
- Oportunidades: 12, todas con ficha del CRM (9 vencidas por ventana, 3 descartadas).

**Programadores**

| Programador | Horario |
|---|---|
| `luna-27-evaluar` | `*/15 12-23` |
| `luna-27-enviar` | `*/5 13-22` |
| `luna-morla-auditoria-diaria` | `59 11 * * *` |

- Agente normal: `crm_ia_config.modo = luna`.
- Secreto `LUNA_27_ENVIO_REAL`: no existe.

## 3. Arquitectura

```
sales_messages (cotización saliente)
   │  cada 5 min: luna_privada.detectar_277()          [pg_cron, Supabase]
   ▼
oportunidades_27 (origen = mensaje | ficha)
   │  cada 15 min: luna_privada.evaluar_27()           [pg_cron]
   │    identificar → compra_277 → no contacto → consentimiento
   │    → ventana → construir_mensaje_277 (supervisor) → aprobación
   ▼
estado: apto | pendiente_aprobacion | descartado | vencido | comprado …
   │  cada 5 min (13–22 UTC): función luna-seguimiento  [Edge Function]
   │    luna27_reservar (FOR UPDATE + todas las barreras)
   │    → luna27_preparar (revalida y pasa a «transmitiendo»)
   │    → proveedor (Zernio) SOLO si las 3 llaves están encendidas
   │    → luna27_resultado (enviado / incierto / rechazado)
   ▼
intentos_27 · aprobaciones_27 · eventos_27 · vinculos_venta_27
   │  8:00 RD: resumen_27_html() dentro del correo de auditoría existente
```

**Las tres llaves del envío real.** Hacen falta las tres a la vez:
1. `config_27.modo` = `automatico` o `aprobacion` (no `simulacion`);
2. `config_27.envio_real_autorizado = true`, que solo se cambia por SQL, nunca desde la app;
3. el secreto `LUNA_27_ENVIO_REAL = si` en la función.

Todo corre en Supabase (pg_cron + Edge Function): **no depende de la PC del dueño ni de Hermes local.**

## 4. Cambios respecto a la 2.7

- **`oportunidades_27.ficha` pasa a ser opcional.** Nuevas columnas: `origen`, `cotizador`, `detectado_en`, `ficha_vinculada_en`, `producto_id`, `ventana_hasta`, `consentimiento`, `consentimiento_id`, `aprobacion_id`, `huella_aprobacion`, `supervisor`.
- **`intentos_27` tiene dos estados nuevos**, `transmitiendo` y `cancelado`. La unicidad pasa a índices parciales que ignoran las reservas canceladas, porque una reserva cancelada nunca llegó al proveedor.
- **Tablas nuevas:**
  - `aprobaciones_27`: la evidencia de cada aprobación;
  - `vinculos_venta_27`: vínculos reversibles con ventas de contado.
- **`config_27` tiene columnas nuevas:**
  - `version`, que sube en cada cambio por disparador;
  - `aprobacion_horas` (por defecto 4, rango 1–24);
  - `margen_ventana_min` (por defecto 60, rango 30–180);
  - `consentimiento_auto` (por defecto `false`, solo por SQL);
  - `deteccion_desde`, que es el momento de la instalación: lo anterior no se recoge;
  - `propuesta_consentimiento`.
- **Supervisor comercial nuevo:** `supervisor_277`, `normalizar_277`, reglas por categoría y `pieza_segura_277`.
- **Preparación en dos pasos:** `luna27_preparar` vuelve a validar todas las barreras justo antes de transmitir.
- **Programador nuevo:** `luna-277-detectar` cada 5 minutos.
- **Panel nuevo:** `luna27_panel` recibe filtros (`p_filtros jsonb`) y la interfaz se rehízo con carteles de modo.

## 5. Reproducción del fallo de aprobación

Prueba A01 en un banco con la 2.7 sin corregir (`sin277: true`):
1. Configuración en automático. Una oportunidad queda `aprobado` por el sistema, sin `decidido_por`.
2. El administrador cambia a `aprobacion` (manual).
3. `luna27_reservar` **concede** la reserva y el mensaje saldría sin que nadie lo aprobara.

Evidencia (`validacion-aprobaciones.json`, A01):
```json
{"version":"2.7","antes":{"estado":"aprobado","decidido_por":null},
 "despues":{"estado":"aprobado","decidido_por":null},"reserva":"concedida","conclusion":"fallo reproducido"}
```

## 6. Evidencia de la corrección de aprobación

Mismo guion en la 2.7.7 (A02):
- `despues.estado = pendiente_aprobacion`;
- `reserva = negada`;
- `aprobaciones_automaticas_revocadas = 1`.

**Qué hace la 2.7.7**

- **La aprobación es un registro (`aprobaciones_27`).** Guarda:
  - tipo (`automatica` / `humana`) y aprobador;
  - hora y empresa;
  - oportunidad;
  - huella del mensaje y teléfono;
  - alcance y origen;
  - versión de configuración;
  - fecha de vencimiento;
  - motivo y hora de revocación;
  - hora de uso.

  La prueba A05 comprueba cada campo.
- **La reserva exige** (`aprobacion_valida_277`, dentro de `luna27_reservar` y otra vez en `luna27_preparar`):
  - en modo `aprobacion`, una aprobación **humana** vigente, no usada, no revocada, de la versión de configuración actual, con la misma huella de mensaje y el mismo teléfono;
  - en modo `automatico`, una aprobación automática de la versión actual.
- **Invalidación automática.** Un disparador `after update` sobre `config_27` (A20) se activa también si el cambio se hace a mano por SQL. Revoca las aprobaciones al:
  - cambiar de modo (A07, A08, A09);
  - activar la pausa (A10);
  - editar el mensaje (A11) o cambiar el teléfono (A12);
  - cambiar el cliente vinculado (A13) o revocar el consentimiento (A14);
  - cambiar de producto (A15) o recibir una cotización nueva (A16).

  Las reservas pendientes se cancelan antes de transmitir (A07, A10).
- **Permisos** (A17, A18, A19):
  - aprobar solo puede un administrador de la empresa, vía `luna27_accion`;
  - un vendedor no puede, ni por RPC directa;
  - el administrador de otra empresa no puede;
  - el usuario de la app no puede escribir en las tablas privadas.
- **Vencimiento:** por defecto 4 h, configurable entre 1 y 24 h (A06, F08).
- **Uso único:** una aprobación usada no respalda un segundo envío (A22).
- **En simulación no se aprueba nada** (A21).
- **Las métricas separan** aprobaciones automáticas, humanas, revocadas, vencidas y pendientes (A23).

## 7. Reproducción de la plantilla insegura

En la 2.7 el filtro solo buscaba importes con cifras. Las frases de Codex pasaban:
- «¡Saludos! Tenemos la pieza en tienda y se la llevamos mañana.»
- «Consulte nuestro catálogo en ejemplo.com/piezas»

## 8. Evidencia de la corrección del supervisor

**Resultados** (`validacion-comercial.json`, pruebas B01–B62)

| Texto | Motivos de rechazo |
|---|---|
| Frase 1 de Codex | `entrega`, `existencia`, `no_es_seguimiento` |
| Frase 2 de Codex | `contacto`, `enlace`, `no_es_seguimiento` |

- Biblioteca: 48 frases prohibidas rechazadas y 7 variantes correctas permitidas.
- 10 modelos permitidos: CG 125, C70, C90, AX100, Cadena 428, Xpress 125…
- 10 piezas dudosas pasan a la plantilla general.

**Categorías revisadas**
- precio y condiciones económicas (importe en letras, descuento, crédito, financiamiento, separación, regalo, oferta, %);
- existencia y disponibilidad;
- entrega y plazos;
- compatibilidad;
- garantía y originalidad;
- enlaces, redes, teléfonos y correos;
- presión de venta;
- automatización;
- «no es un seguimiento».

**Normalización** (`normalizar_277`)
- minúsculas, sin acentos, sin emojis ni signos, espacios colapsados;
- abreviaturas: q/k/ke→que, xq/pq→porque, pa→para, tmb→también, mñn/mna→mañana, aki→aquí, ta→está, «tenemo/llevamo»→«tenemos/llevamos».

Lo comprueban B21, B23–B29.

**Orden de construcción** (`construir_mensaje_277`)
1. Plantilla de producto, si la pieza es segura.
2. Si no, plantilla de la empresa.
3. Si no, plantilla de fábrica.
4. Si no, plantilla general.

El texto **final**, con la pieza ya insertada, pasa por el supervisor (B60, B61). Una plantilla insegura guardada a mano por SQL se ignora y se usa la de fábrica (B62). Las frases de Codex tampoco se aceptan como plantilla ni como edición manual (B58).

**Rendimiento.** Las reglas se compilan en una expresión por categoría (9 en total). PostgreSQL guarda solo 32 expresiones compiladas por sesión: más que eso obliga a recompilar en cada llamada.

## 9. Creación temprana (subetapa A)

`detectar_277()` corre cada 5 minutos y crea la oportunidad a partir del **mensaje saliente con precio**:
- Luna, o un vendedor desde el teléfono o desde el panel (C01–C03);
- estado del mensaje `sent`/`delivered`/`read`;
- en WhatsApp, no en grupo, con un mensaje previo del cliente;
- sin teléfonos, sin cilindradas sueltas, sin solo modelos y códigos;
- que no sea un aviso automático ni un seguimiento anterior;
- dentro de las últimas 48 h y posterior a `deteccion_desde`.

**Falsos positivos descartados:** C05–C17.

**Garantías**
- **Lo histórico no se convierte en oportunidad** (C18, C19): `deteccion_desde` es el momento de la instalación en producción, 15/12/2026 23:42 UTC.
- **Una ficha del CRM que aparece después se une a la oportunidad existente, sin duplicar** (C04).
- Dos precios en el mismo chat dan una sola oportunidad, la del último (C20).
- La detección es idempotente (C21).
- Funciona con audio transcrito (C22).
- Está aislada por empresa (C23) y no corre en modo desactivado (C24).
- **La espera mínima de 18 h no cambia**: la oportunidad se crea antes, pero no se contacta antes (C01, C25).

**Simulación histórica, 2.7 contra 2.7.7** (§21)
- La 2.7 solo veía las 11 cotizaciones con ficha, con una mediana de 1.126 min (≈19 h) desde el precio hasta la ficha.
- La 2.7.7 ve 78, como máximo 5 min después del precio.

## 10. Identificación del cliente

`identificar_27`, sin cambios de criterio respecto a la 2.7:
- teléfono normalizado (`tel_rd`) contra clientes, contactos de WhatsApp y solicitudes de la **misma empresa**;
- nunca por nombre;
- nunca se fusionan clientes ambiguos.

La 2.7.7 añade índices de expresión sobre `tel_rd(...)` en `sales_conversations`, `clientes`, `crm_whatsapp_contacts` y `solicitudes_clientes`.

**Resultado en datos reales** (78 cotizaciones)

| Situación | Cotizaciones |
|---|---|
| Identificado | 3 |
| Sin teléfono | 4 |
| Sin coincidencia | 71 |

Hay 49 clientes distintos.

## 11. Vinculación de ventas de contado (subetapa D)

**Qué se hizo**
- `sugerencias_venta_277` / `luna27_sugerencias_venta` proponen ventas de mostrador «al contado» parecidas. Deben ser de la misma empresa, posteriores a la cotización, con un máximo de 7 días y con producto coincidente.
- Son **solo una sugerencia** que el administrador ve como «compra probable, no es prueba» (E01, E02).
- Vincular: `luna27_accion('vincular_venta')` marca la oportunidad como comprada o con compra parcial (E03, E04, E05).
- Desvincular: la oportunidad se reabre y el vínculo queda anulado, pero trazable (E06).

**Qué no cambia (E08)**
- La factura, su detalle, el cliente fiscal, el NCF y los importes.
- No hay ningún cambio fiscal, financiero ni de caja.
- La vinculación en el momento de facturar (en caja) **no se construyó**. Se deja como decisión del dueño detrás de una bandera (§27).

**Rechazos:** E09–E14 (otra empresa, anulada, anterior, fuera de plazo, cliente con nombre). Un vendedor no vincula (E16); vincular dos veces deja un solo vínculo vivo (E19); se respeta el punto en el tiempo (E20).

## 12. Consentimiento (subetapa C)

**Alcances:** `general`, `cotizacion` (una oportunidad) y `pieza`. Opcionalmente, una vigencia `vigente_hasta` (D29–D31).

**Clasificación de respuestas** (`clasificar_consentimiento_277`, D01–D23)

| Clase | Ejemplos |
|---|---|
| explícito | «Sí, escríbeme mañana», «avísame», «me puedes contactar» |
| ambiguo | «Ok», «Gracias», «👍», «Sí» solo, «ok te aviso», preguntar el precio |
| negativo | «No gracias», «mejor no» |
| no contacto | «No me escriban más», «STOP», «Déjeme tranquilo», «borren mi número» |

**Reglas**
- **Solo cuenta una respuesta explícita a una SOLICITUD previa** del negocio (D24, D26).
- Lo detectado en el chat es una **sugerencia**: no se registra nada salvo que la empresa active `consentimiento_auto` por SQL (D24, D25). En producción está apagado.
- **El no contacto prevalece** sobre cualquier permiso anterior y alcanza cotizaciones futuras (D33, D34).
- Revocar bloquea al instante (D32).
- Un vendedor no registra consentimientos (D35).
- Está aislado por empresa (D36).
- La evaluación no escribe mensajes de propuesta (D37).

**Política de WhatsApp** (verificada en las fuentes oficiales)
- Fuera de la ventana de 24 h, un mensaje iniciado por la empresa necesita opt-in.
- Un mensaje del cliente por sí solo no es opt-in.
- La baja debe respetarse.
- Desde noviembre de 2024 el opt-in puede ser general, sin nombrar el canal.

Fuentes:
- developers.facebook.com/docs/whatsapp/overview/getting-opt-in
- business.whatsapp.com/policy

**En producción no se registró ningún consentimiento** (0, ver `estado-produccion.json`).

## 13. Seguridad reserva → transmisión (subetapa E)

**Dos pasos**
- `luna27_reservar` revisa todas las barreras con `FOR UPDATE` y deja el intento `reservado`.
- `luna27_preparar` vuelve a revisar todo y lo pasa a `transmitiendo` justo antes de llamar al proveedor.

**Diez barreras probadas entre la reserva y la preparación** (F01–F10). Si después de reservar ocurre cualquiera de estas cosas, la reserva se cancela y **no se transmite**:
- el vendedor escribe;
- el cliente responde;
- el cliente compra;
- se activa la pausa;
- se revoca el consentimiento;
- se cambia a manual o a simulación;
- se cambia la plantilla;
- se edita el teléfono;
- vence la ventana.

**Intervalo residual documentado (F12, F13).** Una vez el intento está en `transmitiendo`, ningún cambio lo cancela: el mensaje pudo haber salido.
- El intervalo va desde `luna27_preparar` hasta que el proveedor responde. Normalmente son milisegundos a pocos segundos, con un máximo igual al tiempo de espera de la llamada HTTP.
- Un cambio que llegue en ese intervalo no impide **ese** envío, pero sí cualquier envío posterior.

**Entregas inciertas.** **Nunca se reenvía un envío incierto** (F14–F16, F19).
- Proveedor colgado, respuesta aceptada sin id, respuesta tardía o caída de la base al anotar el resultado dejan el intento en `incierto`. El lote se detiene.
- La conciliación lo busca en el historial del chat.

**Otros casos**
- Rechazo definitivo del proveedor: `rechazado_proveedor`, sin reintento (F17).
- Proceso muerto tras reservar: la reserva se libera a los 10 min y no sale nada (F18).
- Reinicio **real** de PostgreSQL entre reservar y preparar (F20).
- Resultado repetido: queda un solo registro (F21).

## 14. Prevención de duplicados

- Índices únicos parciales: uno por oportunidad y uno por `(empresa, mensaje de precio)`, ignorando las reservas canceladas.
- Mismo cliente en tres chats con la misma pieza: un solo envío (S03).
- 100 reservas simultáneas de la misma oportunidad: una concedida (S01).
- 100 lotes concurrentes sobre 100 aptos: se respeta el tope diario y no hay duplicados (S02).
- 40 aptos con 40 lotes y tope de 20: como máximo 20 (S07).
- Revocación concurrente: nada se transmite después de revocar (S05).
- Cada lote tiene un tope de intentos de reserva (4 × máximo por lote) para que no gire sin fin.

## 15. Cambios en la administración (subetapa F)

[`src/components/whatsapp/LunaSeguimiento.jsx`](../src/components/whatsapp/LunaSeguimiento.jsx):
- **Carteles de modo:**
  - «SIMULACIÓN — NO SE ENVIARÁN MENSAJES»;
  - aprobación manual;
  - automático;
  - desactivado;
  - pausa de emergencia, en rojo.
- **Configuración plegable** con espera, límite, vencimiento de aprobación y margen de ventana. Al cambiar de modo pide confirmación y explica que se revocan las aprobaciones.
- **Filtros:** estado, motivo, ventana, consentimiento y producto. Se pasan al servidor (`p_filtros`, prueba G05).
- **Indicadores:** unos 30, entre detectadas, aptas, aprobaciones por tipo, consentimientos por clase, intentos por estado y motivos de descarte.
- **Tarjeta por oportunidad** (escritorio y móvil):
  - tiempo restante de ventana;
  - consentimiento con alcance y vigencia;
  - aprobación y revocación;
  - historial;
  - sugerencias de venta de contado con vincular/desvincular;
  - vincular cliente.

**Seguridad del panel** (G01–G10)
- La app no puede autorizar el envío real ni cambiar `consentimiento_auto`, `deteccion_desde` o `version`.
- Un vendedor no configura ni ve el panel.
- Las empresas están aisladas entre sí.
- Los límites se validan en la base.
- Dos administradores que guardan a la vez se serializan.

## 16. Migraciones

| Archivo | Qué hace | Producción |
|---|---|---|
| `sql/luna_seguimiento_277.sql` | Toda la 2.7.7 en una transacción; idempotente: re-instalarla dos veces seguidas pasa (§28) | Aplicado el 15/12/2026 23:42 UTC; registrado con `registrar_migracion` |
| `sql/luna_seguimiento_277_revertir.sql` | Reversión a la 2.7 | No aplicado; validado en el banco (§28) |

**Ensayo previo en producción:**
- se corrió una copia sin `begin;`/`commit;`/registro dentro de `BEGIN … ROLLBACK`: 22 funciones, panel con 5 argumentos, programadores correctos, llaves apagadas;
- después se comprobó que no había quedado nada (0 funciones 277, 0 programador nuevo).

## 17. Funciones

**Nuevas o reemplazadas en `luna_privada`:**
- `normalizar_277`, `supervisor_reglas_277`, `supervisor_patrones_277`, `supervisor_categorias_277`, `supervisor_277`, `es_seguimiento_277`, `pieza_segura_277`, `texto_prohibido`, `pieza_ok`, `plantilla_ok`, `construir_mensaje_277`;
- `cfg_27`;
- `clasificar_consentimiento_277`, `es_solicitud_consentimiento_277`, `consentimiento_conversacion_277`, `consentimiento_vigente_277`;
- `productos_cotizados_277`, `sugerencias_venta_277`, `compra_277`;
- `es_cotizacion_277`, `detectar_277`;
- `aprobacion_valida_277`, `revocar_aprobaciones_277`, `config_version_277`, `config_invalidar_277`;
- `evaluar_una_27`, `liberar_reservas_277`, `evaluar_27`;
- `disparar_envio_27`, `metricas_27`, `resumen_27_html`.

**Públicas (RPC, con permisos):**
- `luna27_por_enviar`, `luna27_reservar`, `luna27_preparar`, `luna27_resultado`;
- `luna27_config_guardar`, `luna27_pausa`, `luna27_accion`;
- `luna27_sugerencias_venta`, `luna27_panel`.

**Función de Supabase `luna-seguimiento`:** el lote ahora hace reservar → preparar → enviar → resultado. Si la preparación falla, cuenta `cancelado`. Desplegada el 15/12/2026.

## 18. Programadores

| Programador | Horario | Cambio |
|---|---|---|
| `luna-277-detectar` | `*/5 * * * *` | nuevo |
| `luna-27-evaluar` | `*/15 12-23 * * *` | sin cambio |
| `luna-27-enviar` | `*/5 13-22 * * *` | sin cambio |
| `luna-morla-auditoria-diaria` | `59 11 * * *` (8:00 RD menos un minuto) | sin cambio; mismo destinatario |

## 19. Resultados completos de pruebas

| Suite | Archivo | Resultado |
|---|---|---|
| Unitarias (lote, proveedor falso) | `tests/seguimientoLuna.test.js` | **31/31** |
| Integración 2.7 | `scripts/probar-seguimiento-luna.mjs` | **39/39** |
| Examen Hermes 2.7 | `scripts/examen-hermes/seguimiento27.mjs` | **57/57** |
| Integración 2.7.7 | `scripts/probar-luna277.mjs` | **210/210** |
| Examen Hermes 2.7.7 | `scripts/examen-hermes/seguimiento277.mjs` | **103/103** |

**Integración 2.7.7 por grupo del script.** Las letras del script no coinciden con las letras de las subetapas de la especificación.

| Grupo del script | Tema | Subetapa | Pruebas |
|---|---|---|---|
| A | Aprobación | corrección 1 | 23 |
| B | Supervisor comercial | corrección 2 | 62 |
| C | Creación temprana | A | 25 |
| D | Consentimiento | C | 37 |
| E | Ventas de contado | D | 20 |
| F | Reserva → transmisión | E | 21 |
| G | Administración y auditoría | F, G | 15 |
| S | Concurrencia y estrés | — | 7 |

**La subetapa B (esperas)** no se mide con pruebas unitarias. Se mide con la simulación histórica sobre datos reales (§21–§22). Esas 7 esperas por 78 cotizaciones son 546 evaluaciones, no 40 pruebas.

**Categorías contadas en la última corrida** (`pruebas-integracion.json`). Las cifras de concurrencia varían un poco entre corridas.

| Categoría | Cantidad |
|---|---|
| rechazo correcto | 100 |
| error técnico | 0 |
| petición fallida | 0 |
| reserva concedida | 83 |
| reserva negada | 3.455 |
| cancelado antes de transmitir | 12 |
| intento de transmisión | 68 |
| envío simulado confirmado | 62 |
| incierto | 4 |
| rechazado por el proveedor | 1 |

**Entorno de pruebas:** PostgreSQL 17 aislado y temporal en esta máquina, con proveedor de mensajería falso y sin datos reales. Ninguna prueba usa `catch(() => null)`: los errores se cuentan.

## 20. Examen Hermes

- 103 casos nuevos, todos aprobados:

  | Etiqueta | Casos |
  |---|---|
  | `real_anonimizado` | 46 |
  | `regresion_fallo_real` | 12 |
  | `seguridad_comercial` | 25 |
  | `sintetico` | 20 |

- Con los 57 de la 2.7 suman **160**.
- Cero llamadas a modelos y cero envíos reales.
- Los casos «real_anonimizado» reproducen la forma de chats reales con nombres, teléfonos y precios inventados.

## 21. Simulación histórica

**Cómo se hizo**
- Morla, 15/11/2026 → 15/12/2026, producción en **solo lectura** (`BEGIN READ ONLY … ROLLBACK`, 7,5 s).
- Punto en el tiempo correcto: solo mensajes y facturas con `created_at` anterior o igual al momento simulado.

**Cotizaciones detectadas por la 2.7.7: 78**

| Quién cotizó | Cotizaciones |
|---|---|
| Luna | 27 |
| Vendedor desde el teléfono | 50 |
| Vendedor desde el panel | 1 |

- La 2.7 veía 11 (las que tenían ficha); 67 solo son visibles en la 2.7.7.
- Detección: la 2.7 tardaba una mediana de 1.126 min (promedio 1.180); la 2.7.7, como máximo 5 min.
- En la 2.7 real (producción) hubo 0 intentos. De sus 12 oportunidades, 9 vencieron por ventana: con 18 h de espera, la ventana de 24 h casi siempre se cierra antes.

**Limitaciones**
- La identificación usa la tabla de clientes de hoy.
- Las ventas de contado no se atribuyen a un cliente.
- Los duplicados se aproximan por teléfono.

## 22. Comparación de esperas

Cada fila cuenta las 78 cotizaciones, excluyentes por orden de motivo. «Contactable por tiempo» significa sin respuesta del cliente, sin actividad del vendedor, sin compra verificada, con la ventana abierta y con teléfono. **No incluye consentimiento.**

| Espera | Cliente respondió | Actividad del vendedor | Ventana vencida | Apta | Duplicado | Contactable por tiempo | De ellas identificadas | Con consentimiento real |
|---|---|---|---|---|---|---|---|---|
| 2 h | 60 | 53 | 3 | 12 | 1 | 11 | 0 | 0 |
| 4 h | 61 | 55 | 3 | 11 | 1 | 10 | 0 | 0 |
| 6 h | 62 | 55 | 2 | 11 | 1 | 10 | 0 | 0 |
| 8 h | 62 | 56 | 3 | 10 | 1 | 9 | 0 | 0 |
| 12 h | 62 | 56 | 5 | 8 | 1 | 7 | 0 | 0 |
| 16 h | 63 | 57 | 5 | 7 | 0 | 7 | 0 | 0 |
| 18 h | 63 | 57 | 5 | 7 | 0 | 7 | 0 | 0 |

**Margen promedio de ventana al momento del contacto:** 1.025 min con 2 h de espera; 174 min con 18 h.

**Lectura honesta**
- Bajar la espera de 18 h a 2 h sube los contactables de 7 a 11 en 30 días. Es poco, porque la mayoría de los clientes responde antes.
- Ninguno es hoy identificable ni tiene consentimiento, así que ninguna espera cambia el resultado real mientras sigan las reglas actuales.
- Con 78 cotizaciones la muestra es pequeña: **no se puede afirmar** que una espera más corta recupere ventas.

**Recomendación:** mantener **18 h** en producción, sin cambios. Si el dueño decide probar menos, hacerlo con un mínimo de 12 h y el margen de ventana de 60 min, primero en simulación durante 2 semanas.

## 23. Costos y rendimiento

Ver `rendimiento.json`. Lo **medido** se midió en el banco local (PostgreSQL 17, Windows, 30 días de historia, 10 mensajes por chat); no es la base de producción. Lo **proyectado** es una estimación lineal y va aparte.

**Medido** (`rendimiento.json`; los ciclos corren cada 5 min para la detección y cada 15 min para la evaluación)

| Conversaciones/día | Mensajes en tabla | Oportunidades abiertas | Detección, primera / incremental | Evaluación, primera / siguiente | Por oportunidad | Panel |
|---|---|---|---|---|---|---|
| 100 | 28.400 | 200 | 59 ms / 42 ms | 11,4 s / 4,2 s | 21 ms | 1,8 s |
| 500 | 142.000 | 732 | 300 ms / 224 ms | 148,5 s / 23,1 s | 31,5 ms | 8,3 s |
| 1.000 | 284.000 | 1.465 | 47,1 s / 114,5 s | 748,7 s / 112,1 s | 76,5 ms | 14,7 s |
| 5.000 | — | — | **no medido** | **no medido** | — | — |

**Hallazgo.** Entre 500 y 1.000 conversaciones por día el costo deja de ser lineal:
- la detección incremental pasa de 0,22 s a 114,5 s;
- la evaluación siguiente pasa de 31,5 a 76,5 ms por oportunidad.

La corrida de 5.000 se detuvo a mano porque habría tardado horas. **No se publica ninguna cifra de 5.000.**

**Contexto real.** Morla tiene hoy unas **5,7 conversaciones y 65 mensajes por día** (producción, últimos 30 días). El caso de 100 por día ya es unas 17 veces su volumen, así que para Morla el costo es despreciable.

**Pendiente.** Antes de usar la 2.7.7 en una empresa de 1.000 o más conversaciones diarias hay que optimizar:
- revisar el plan de `detectar_277` a ese volumen;
- revisar la evaluación de la primera pasada.

**Proyectado** (estimación lineal desde 1.000/día; optimista, porque el costo no es lineal):
- 5 empresas de 1.000/día: unos 560 s de evaluación por ciclo;
- 20 empresas: unos 2.240 s por ciclo, que **no cabe** en un ciclo de 15 minutos.

**Costo de IA:** cero llamadas a modelos. Todo es SQL y no hay dependencias nuevas. El único costo es CPU de la base cada 5 y 15 minutos.

**Optimizaciones de esta etapa:**
- expresiones regulares consolidadas (por debajo del caché de 32);
- normalización con 2 expresiones;
- filtro barato (`LIKE`) antes de clasificar el consentimiento;
- índices por teléfono normalizado;
- índice parcial `luna277_sm_agente` para la detección.

A 100 conversaciones por día, la evaluación siguiente pasó de 49 ms a 21 ms por oportunidad.

## 24. Estado de las tres llaves

Verificado en producción el 15/12/2026 (`estado-produccion.json`, solo lectura):

| Llave | Valor |
|---|---|
| `config_27.modo` (Morla) | `simulacion` |
| `config_27.envio_real_autorizado` | `false` |
| Secreto `LUNA_27_ENVIO_REAL` | **ausente** (lista de nombres de secretos) |
| Empresas fuera de simulación | 0 |

## 25. Evidencia de cero envíos

En producción, después de publicar:
- intentos: 0;
- mensajes con `raw_data.origen = 'luna_seguimiento_27'` en los chats: 0;
- consentimientos: 0;
- aprobaciones: 0;
- vínculos de venta: 0.

El agente normal sigue con `crm_ia_config.modo = luna`, sin tocar. La auditoría diaria se genera dentro de una transacción de **solo lectura**, sin error y sin escribir nada.

## 26. Limitaciones

- **Intervalo residual (§13):** un cambio que llega mientras el intento está `transmitiendo` no detiene ese envío.
- **Clientes que no se pueden identificar.** La identificación depende del teléfono: un cliente sin ficha ni contacto en la empresa no se identifica. Hoy son 71 de 78.
- **Ventas de contado.** Solo se sugieren; no hay prueba automática de compra.
- **Clasificador de consentimiento por reglas.** Ante la duda responde «ambiguo», que no cuenta como permiso. Puede perder permisos reales escritos de forma rara, pero no inventa permisos.
- **Rendimiento:** medido en el banco local, no en producción.
- **Simulación histórica:**
  - usa la tabla de clientes de hoy;
  - lo que «volvió» o «compró» es lo que pasó **sin** seguimiento, no un efecto de Luna;
  - no hay datos para estimar ventas recuperadas, y **no se estiman**.

## 27. Riesgos pendientes

1. **Regla de compra no verificable.** Con la regla vigente, casi ninguna cotización real sería contactable, así que el seguimiento no tendría efecto. Cambiarla sin una forma de saber si el cliente ya compró al contado podría escribirle a quien ya compró. **Decisión del dueño.**
2. **Consentimiento.** Hoy hay 0 registrados. Sin consentimiento real no se debe enviar fuera de la ventana de 24 h. Hay que decidir cómo se pide.
3. **Plantilla aprobada por Meta.** Fuera de la ventana de 24 h WhatsApp exige plantilla. La 2.7.7 solo envía **dentro** de la ventana (con 60 min de margen).
4. **Vinculación en caja.** No está construida. Si se construye, debe ir detrás de una bandera y con revisión del candado de caja.
5. **Escala.** Por encima de unas 500 conversaciones por día la detección y la evaluación se vuelven lentas (§23). No afecta a Morla (5,7 por día), pero hay que optimizar antes de llevar la 2.7.7 a una empresa grande.
6. **Envío real.** Nunca se ha probado contra Zernio real, por decisión expresa. El primer envío real deberá ser con aprobación manual y un límite diario bajo.

## 28. Reversión

**Orden**
1. `sql/luna_seguimiento_277_revertir.sql`
2. `sql/luna_seguimiento_27.sql`
3. `sql/luna_seguimiento_27_cron.sql`
4. `sql/luna_seguimiento_27_auditoria.sql`
5. Volver a desplegar `luna-seguimiento` desde el commit `5c7176e91`.

**Garantías** (validadas en el banco, `validacion-reversion.json`)
- Las oportunidades sin ficha que tienen un intento no cancelado se conservan con `ficha = id`, para que bloqueen el duplicado. Solo se borran las canceladas.
- Un intento `transmitiendo` queda `incierto`: se concilia y no se reenvía.
- Los consentimientos por pieza o con vencimiento se **revocan**, para que no se vuelvan permanentes.
- Se borran las funciones e índices 277.
- El panel vuelve a 4 argumentos y `ficha` vuelve a ser obligatoria.
- La 2.7 funciona después de revertir.
- Re-instalar la 2.7.7 dos veces seguidas funciona.

## 29. Activación futura (NO hecha)

Solo con autorización expresa del dueño, y en este orden:
1. **Decisiones pendientes (§35).** Cómo pedir y registrar el consentimiento, y qué hacer con los clientes no identificables.
2. **Aprobación manual.** `luna27_config_guardar` con `modo = 'aprobacion'` y un límite diario bajo (p. ej. 5).
3. **Autorizar por SQL.** `update luna_privada.config_27 set envio_real_autorizado = true where empresa = <Morla>`, hecho por el dueño o con su autorización escrita.
4. **Secreto.** `LUNA_27_ENVIO_REAL = si` en Supabase.
5. **Primera semana.**
   - Aprobar a mano cada envío.
   - Revisar la auditoría diaria.
   - Ante cualquier duda, activar la pausa de emergencia: corta en el siguiente ciclo y revoca las aprobaciones.

## 30. Archivos cambiados

**Nuevos**
- `sql/luna_seguimiento_277.sql`
- `sql/luna_seguimiento_277_revertir.sql`
- `scripts/probar-luna277.mjs`
- `scripts/examen-hermes/seguimiento277.mjs`
- `scripts/luna277/simulacion-historica.sql`
- `scripts/luna277/simulacion-historica.mjs`
- `scripts/luna277/rendimiento.mjs`
- `scripts/luna277/validar-reversion.mjs`
- `scripts/luna277/estado-produccion.mjs`
- `docs/evidencias/luna277/*.json` (12 archivos)
- este documento

**Modificados**
- `supabase/functions/_shared/seguimientoLuna.mjs`
- `src/components/whatsapp/LunaSeguimiento.jsx`
- `scripts/luna27/banco.mjs`
- `scripts/probar-seguimiento-luna.mjs`
- `tests/seguimientoLuna.test.js`
- `docs/evidencias/luna27/*.json` (regenerados)
- `dist/` (compilación de la web)

## 31. Commits

| Commit | Contenido |
|---|---|
| `5c7176e91` | Luna 2.7 (base auditada por Codex) |
| `fc2001da1` | Informe 2.7 |
| `137f3dd73` | **Luna 2.7.7**: código, SQL, pruebas, evidencias, informe y `dist/` |
| (este) | Hashes en §31 |

Producción:
- migración `luna_seguimiento_277.sql` aplicada el 15/12/2026 23:42 UTC;
- función `luna-seguimiento` desplegada;
- web publicada en los proyectos `motoflow` y `repuestos-morla`.

## 32. Comandos reproducibles

```bash
npx vitest run tests/seguimientoLuna.test.js          # 31 unitarias
node scripts/probar-seguimiento-luna.mjs               # 39 integración 2.7
node scripts/examen-hermes/seguimiento27.mjs           # 57 examen 2.7
node scripts/probar-luna277.mjs                        # 210 integración 2.7.7
node scripts/examen-hermes/seguimiento277.mjs          # 103 examen 2.7.7
node scripts/luna277/validar-reversion.mjs             # reversión en banco
node scripts/luna277/rendimiento.mjs                   # rendimiento (lento: ~1 h)
node scripts/luna277/simulacion-historica.mjs          # producción, solo lectura
node scripts/luna277/estado-produccion.mjs             # producción, solo lectura
```

Los bancos necesitan PostgreSQL 17 local (binarios en el PATH). Cada script crea y borra su propio directorio temporal.

## 33. SQL de verificación (solo lectura)

```sql
begin read only;
select modo, envio_real_autorizado, horas_espera, version
  from luna_privada.config_27 where empresa = '00000000-0000-0000-0000-000000000001';
select estado, count(*) from luna_privada.intentos_27 group by estado;           -- esperado: vacío
select count(*) from public.sales_messages where raw_data->>'origen' = 'luna_seguimiento_27';  -- 0
select count(*) from luna_privada.consentimientos_27;                              -- 0
select count(*) from luna_privada.aprobaciones_27 where tipo = 'humana';          -- 0
select jobname, schedule, active from cron.job where jobname like 'luna%' order by 1;
select origen, estado, motivo, count(*) from luna_privada.oportunidades_27 group by 1, 2, 3;
select modo from public.crm_ia_config where tenant_id = '00000000-0000-0000-0000-000000000001';
rollback;
```

## 34. Lista para Codex

| # | Punto | Evidencia | Estado |
|---|---|---|---|
| 1 | Fallo de aprobación reproducido en 2.7 | A01 | ✔ |
| 2 | Corregido dentro de PostgreSQL (reserva y preparación) | A02–A23 | ✔ |
| 3 | Aprobación con aprobador, hora, empresa, oportunidad, mensaje, teléfono, alcance, origen, versión | A05 | ✔ |
| 4 | Invalidación por modo, pausa, mensaje, teléfono, producto, cotización, cliente, consentimiento | A07–A16, A20 | ✔ |
| 5 | Sin aprobación por RPC directa sin permiso | A17–A19 | ✔ |
| 6 | Vencimiento configurable y conservador (4 h; 1–24) | A06, G08 | ✔ |
| 7 | Las dos frases de Codex rechazadas | B01, B02, B58 | ✔ |
| 8 | Normalización (acentos, mayúsculas, espacios, emojis, abreviaturas, informal) | B11–B29 | ✔ |
| 9 | Mensaje final validado tras insertar la pieza; ante la duda, la general | B57, B59–B61 | ✔ |
| 10 | Modelos técnicos permitidos | B56 | ✔ |
| 11 | Creación temprana sin falsos positivos; lo histórico no entra; ficha posterior sin duplicar | C01–C25 | ✔ |
| 12 | Esperas comparadas en datos reales; espera de producción sin cambios | §22 | ✔ |
| 13 | Consentimiento con alcances; el no contacto prevalece; nada ficticio en producción | D01–D37, §25 | ✔ |
| 14 | Contado: solo sugerencias reversibles, sin cambio fiscal | E01–E20 | ✔ |
| 15 | 10 barreras reserva→transmisión; incierto nunca se reenvía | F01–F21 | ✔ |
| 16 | Panel con carteles de modo, filtros, escritorio y móvil | §15, G01–G10 | ✔ |
| 17 | Auditoría con secciones separadas; error visible; 8:00 y destinatario sin cambio | G11, G12, §18 | ✔ |
| 18 | Concurrencia | S01–S07 | ✔ |
| 19 | Reversión validada | `validacion-reversion.json` | ✔ |
| 20 | Tres llaves apagadas, cero envíos en producción | `estado-produccion.json` | ✔ |
| 21 | Rendimiento medido (100/500/1.000) y proyectado por separado; 5.000 no medido | `rendimiento.json` | parcial (§23) |
| 22 | Sin datos personales, claves ni tokens en Git | revisión de los JSON | ✔ |

## 35. Recomendación final

**La 2.7.7 es segura para quedarse en simulación** y corrige los dos hallazgos de Codex con evidencia.

**No se recomienda activar el envío real todavía.** Con los datos reales de 30 días, la regla de compra verificable deja **cero** clientes contactables, y no existe ningún consentimiento registrado. Encenderlo hoy no produciría envíos, o los produciría sin base para hacerlo.

**Decisiones pendientes del dueño**
1. **Política de consentimiento.** Cómo y cuándo se pide permiso al cliente, y con qué texto. Por ejemplo, que Luna lo pregunte al cotizar.
2. **Espera.** Se recomienda mantener 18 h. Bajarla solo con autorización y a no menos de 12 h.
3. **`consentimiento_auto`.** Si una respuesta explícita en el chat se registra sola (alcance: esa cotización) o siempre la confirma una persona. Hoy está apagado.
4. **Clientes no identificables (contado).** Si siguen bloqueados por `compra_no_verificable` o se contactan con alguna salvaguarda.
5. **Vinculación en caja.** Si se construye la vinculación de la venta con la cotización al facturar, detrás de una bandera.
6. **Activación.** Cuándo y con qué límite, siguiendo §29.
