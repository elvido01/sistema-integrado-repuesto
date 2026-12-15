# CRM Luna — Etapa 2.7: seguimiento de cotizaciones sin respuesta

Auditoría y entrega para revisión de Codex. Fecha: 15/12/2026. Rama `feat/mercancias-filtros`.

Leyenda usada en todo el documento:

- **DESARROLLO**: probado solo en el banco aislado (PostgreSQL 17 embebido + proveedor falso).
- **SIMULACIÓN**: instalado en producción, evalúa con datos reales, **no envía nada**.
- **PRODUCCIÓN (envío real)**: **NO ACTIVADO**. Requiere autorización expresa del propietario.

---

## 1. Resumen ejecutivo

- Se auditó el commit `b6903b4fc` (2.7 original). Nunca se instaló en producción. Tenía defectos que impedían activarlo con seguridad (sección 4.1), así que se reescribió.
- La 2.7 nueva está **instalada en producción en modo simulación** para Repuestos Morla (única empresa con configuración):
  - tablas y funciones en `luna_privada`;
  - dos cron;
  - función `luna-seguimiento`;
  - apartado web «Seguimiento automático de Luna»;
  - sección nueva en el correo diario de las 8:00.
- **El envío real necesita tres llaves y las tres están apagadas** (verificado en producción el 15/12):
  1. `config_27.envio_real_autorizado = false`. Solo se cambia con SQL; la aplicación lo rechaza.
  2. Modo `simulacion`.
  3. El secreto `LUNA_27_ENVIO_REAL` no existe en la función.
- Pruebas ejecutadas: integración 39/39 (incluye 3 de estrés con 100 intentos concurrentes), unitarias 31/31, examen de seguimiento 57/57. Costo de IA: 0.
- Resultado real con los datos de Morla:
  - **0 de 12** cotizaciones pendientes serían contactadas.
  - 9 tienen la ventana de 24 h vencida, 2 tienen actividad posterior y 1 no tiene mensaje del cliente.
  - Ninguna está identificada con un cliente de facturación.
  - El 90 % de las ventas de los últimos 30 días fue a «cliente de contado».
  - Conclusión: hoy el valor está en la **bandeja de revisión humana**, no en el envío automático (sección 16).

## 2. Funcionalidades implementadas

| Sub-etapa | Qué hace | Estado |
|---|---|---|
| 2.7.1 Identificación | Teléfono dominicano normalizado (809/829/849, 1809, +1809, 001…) → 10 dígitos. Fuentes, todas dentro de la misma empresa: ficha, chat, contacto CRM, otro chat, teléfono del cliente, solicitud. 1 candidato = identificado; más de 1 = ambiguo, va a revisión; nunca por nombre. Vínculo manual con evidencia (`vinculos_27`), anulable. | SIMULACIÓN |
| 2.7.2 Compra | 8 estados: compro_cotizado, compra_parcial, compro_otro, pedido_pendiente, rechazo, contacto_posterior, negociando, sin_compra_detectada; más no_verificable. Sin cliente, o con ≥ 20 % de ventas de contado, la ausencia de factura **no** prueba nada → no_verificable → bloqueo. «Verificado: no compró» lo marca una persona. | SIMULACIÓN |
| 2.7.3 Duplicados | Reserva = fila en `intentos_27`: único por oportunidad y por mensaje de precio, único parcial por id externo. Lock consultivo por empresa. Re-evaluación fresca dentro del lock. `Idempotency-Key` = id de la reserva. Límites: 1 por cotización, 1 por cliente cada 7–90 días, mínimo 18 h, ventana de 24 h, 9:00–18:00 RD, días permitidos, límite diario 1–50. Un timeout queda **incierto**: nunca se reenvía y se concilia leyendo el historial de Zernio. | DESARROLLO (el envío real nunca corrió) |
| 2.7.4 Mensajes | Dos plantillas deterministas (general / con `{pieza}`). Validación: 20–280 caracteres, sin números, sin precio, descuento, existencia, entrega, «automático», enlaces ni @. La pieza se nombra solo si es corta y limpia. No toca el modelo de Luna. | SIMULACIÓN |
| 2.7.5 Administración | Apartado en CRM Agente (dueño/admin). Modos, horas, días, espera, límites, plantillas, pausa de emergencia. Bandeja con acciones: aprobar, rechazar, editar, posponer, comprado, verificar sin compra, vincular/desvincular, excluir, derivar, consentimiento. | PUBLICADO (web), en simulación |
| 2.7.6 Métricas | Embudo completo. Ventas tras seguimiento: **confirmadas** (misma pieza, 7 días), **potenciales** (otra compra del cliente) y **simulados que compraron solos** (línea base). Filtros por fecha y vendedor. | PUBLICADO |
| Auditoría diaria | `resumen_27_html` agrega un párrafo al correo de las 8:00. Mismo horario y destinatario. Si falla devuelve null y el correo sale igual. | SIMULACIÓN (no se envió ningún correo de prueba) |

## 3. Archivos nuevos y modificados

Nuevos:

- `sql/luna_seguimiento_27_auditoria.sql`
- `sql/luna_seguimiento_27_revertir.sql`
- `src/components/whatsapp/LunaSeguimiento.jsx`
- `scripts/luna27/banco.mjs` (banco PostgreSQL aislado)
- `scripts/examen-hermes/seguimiento27.mjs`
- `docs/evidencias/luna27/integracion.json`
- `docs/evidencias/luna27/examen-seguimiento.json`
- `docs/evidencias/luna27/casos-reales.json`
- este documento

Reescritos (venían de b6903b4fc):

- `sql/luna_seguimiento_27.sql`
- `sql/luna_seguimiento_27_cron.sql`
- `supabase/functions/luna-seguimiento/index.ts`
- `supabase/functions/_shared/seguimientoLuna.mjs`
- `scripts/probar-seguimiento-luna.mjs`
- `tests/seguimientoLuna.test.js`

Modificados:

- `src/pages/CrmAgentePage.jsx`: una línea que monta el apartado.
- `scripts/desplegar-funcion.mjs`: `luna-seguimiento` en la lista sin JWT.
- `sql/pago_teruel_t02_00115767.sql`: endurecido tras code-review high; ya ejecutado, ajeno a Luna.
- `scripts/revision-sensible.json`: aprobación del candado.

No se tocó:

- el agente de Luna, su modelo y sus prompts;
- `crm_seguimientos_automaticos()`;
- `luna_privada.resumen()`;
- el cron de auditoría;
- Hermes (sigue siendo independiente: el CRM no depende de él).

## 4. Arquitectura final

```
pg_cron luna-27-evaluar (*/15, 8:00–19:59 RD)
  └─ luna_privada.evaluar_27()  ── try-lock global + lock por empresa
       ├─ crea oportunidades_27 desde crm_seguimiento (estado precio_enviado) + último mensaje de precio
       └─ evaluar_una_27(): huella → identificar_27 → compra_27 → cadena de bloqueos → estado
            (simulación: marca simulado_en; aprobación: pendiente_aprobacion; automático: aprobado)

pg_cron luna-27-enviar (*/5, 9:00–18:59 RD)
  └─ disparar_envio_27(): SIN HTTP salvo que alguna empresa tenga envio_permitido
       y haya aprobados o inciertos → net.http_post a luna-seguimiento con x-luna-cron = llave

Edge luna-seguimiento (sin JWT, llave obligatoria; llave inválida → 403)
  └─ ejecutarLote(): simulación → cero llamadas
       envío real (llave 3) → concilia inciertos (GET historial) → por cada aprobado:
       luna27_reservar (lock + re-evaluación) → POST Zernio con Idempotency-Key (timeout 15 s)
       → luna27_resultado (enviado | incierto | rechazado_proveedor); se detiene ante el primer incierto

Web (dueño/admin) → luna27_panel / config_guardar / pausa / accion / buscar_cliente
  (security definer; empresa = get_user_tenant(); admin_27 verifica rol)
```

### 4.1 Hallazgos de la auditoría de b6903b4fc (motivo de la reescritura)

1. **Inserción de mensajes con `raw_data.autor = 'seguimiento_luna'`.** El disparador `_ia_captura_respuesta_humana` solo salta `autor = 'agente'`. Cada seguimiento se habría registrado como respuesta humana: contamina el aprendizaje y bloquea la conversación. Corregido: `autor = 'agente'`.
2. **Una sola llave (`activo`) para el envío real**, que además se cambiaba con un UPDATE manual sin registro. Corregido: tres llaves independientes y eventos auditados.
3. **Sin `Idempotency-Key` ni conciliación.** Un intento con `externo` nulo se quedaba así para siempre. Corregido: la clave es el id de la reserva y la conciliación lee el historial con ventana de −60 s.
4. **Sin límite de tiempo en la llamada a Zernio**: un proveedor colgado bloqueaba el lote. Corregido: `AbortSignal.timeout` de 15 s, y un timeout queda incierto.
5. **El cron llamaba por HTTP cada 5 min usando un JWT anónimo guardado en Vault.** Corregido: sin HTTP salvo trabajo real, sin JWT, llave propia.
6. **Empresa fija (Morla) en el código.** Corregido: multiempresa con `config_27` por empresa.
7. **Faltaban:** límite diario, días de la semana, modos, bandeja, métricas, auditoría diaria, reversión, consentimiento con alcance y revocación, y vínculo manual con historial. Implementados.
8. **Ventana de 24 h medida mal**: en la vista se medía desde el precio y en JS desde el último mensaje. Unificado: desde el último mensaje del cliente.

## 5. Migraciones aplicadas (producción, 15/12/2026 20:35–20:36 UTC)

| Archivo | md5 del archivo | Registro |
|---|---|---|
| `sql/luna_seguimiento_27.sql` | 4eee4a1b7a728f2c222085d50a05737e | registrar_migracion 1x |
| `sql/luna_seguimiento_27_cron.sql` | ef3714f00186c1711edefe51715d7250 | 1x |
| `sql/luna_seguimiento_27_auditoria.sql` | 8685b95afe37b8d4f1f3f0ae22666890 | 1x |

Antes de aplicarlas, las tres se ensayaron juntas en producción dentro de una transacción con ROLLBACK, con evaluación incluida. El resultado coincidió con el de después de instalar.

`luna_privada.encolar()` cambió solo para agregar la sección 2.7. md5 de `prosrc` tras instalar: `e50f357392df3e25140c324afac9733c`; el original era `b18992c5…`. La reversión lo restaura.

## 6. Funciones publicadas

- **Edge `luna-seguimiento`**, desplegada dos veces el 15/12. La segunda versión responde 403 con llave inválida; antes respondía 500.
  - Sin `x-luna-cron` → 403 (verificado).
  - Llave falsa → 403 (verificado).
  - Llave real → `200 {"envioReal":false,"pendientes":0,"conciliar":0,"conteo":{}}` (verificado, cero llamadas a Zernio).
- **RPC de servicio** (solo `service_role` + llave): `luna27_por_enviar`, `luna27_reservar`, `luna27_resultado`.
- **RPC de administración** (`authenticated`, filtradas por rol y empresa): `luna27_panel`, `luna27_config_guardar`, `luna27_pausa`, `luna27_accion`, `luna27_buscar_cliente`.
- **Web**: publicada en Cloudflare (motoflow y repuestos-morla). `index-1ee1a98a.js` verificado en motoflow.com.do.

## 7. Configuración de los procesos programados

| Job | Horario (UTC) | Hora RD | Qué hace |
|---|---|---|---|
| `luna-27-evaluar` | `*/15 12-23 * * *` | 8:00–19:59 | SQL puro: evaluar_27() |
| `luna-27-enviar` | `*/5 13-22 * * *` | 9:00–18:59 | `disparar_envio_27()`: devuelve null sin HTTP mientras ninguna empresa tenga las llaves 1+2 |
| `luna-morla-auditoria-diaria` | `59 11 * * *` | 7:59 | Sin cambios de horario ni destinatario (Vault `luna_morla_destino`) |

El cron existente `crm-seguimientos-automaticos`, que crea las fichas, no se tocó.

## 8. Estado real de producción y simulación (verificado 15/12/2026 ~20:40 UTC)

- `config_27`: 1 empresa (Morla), `modo = simulacion`, `envio_real_autorizado = false`, `pausa = false`.
- `intentos_27`: **0**. Mensajes insertados por 2.7 en `sales_messages`: **0**.
- `oportunidades_27`: 12 en total. 9 vencido/ventana_vencida, 2 descartado/actividad_posterior, 1 descartado/sin_mensaje_cliente. Simulados: 0.
- Secreto `LUNA_27_ENVIO_REAL`: no existe.
- Correo diario: la sección se generó en una lectura de prueba (686 caracteres). **No se envió ningún correo de prueba.**

## 9. Resultados de pruebas unitarias

`npx vitest run tests/seguimientoLuna.test.js` → **31/31** (15/12/2026). Cubre:

- clasificación de la respuesta de Zernio: solo `messageId` confirma, 4xx = rechazo, el resto es incierto;
- conciliación por historial;
- límite de tiempo;
- lote en simulación sin llamadas;
- parada ante el primer incierto.

Suite completa del repo (dentro de `npm run deploy`): 1728/1731. Las 3 que fallan son las conocidas por tiempo (pdfGeneradores, ecfTicketQr, sinSecretos), que **solas pasan 66/66**. La web se publicó con build y wrangler tras comprobarlo.

## 10. Resultados de integración

`node scripts/probar-seguimiento-luna.mjs` → **39/39** en 81 s, con PostgreSQL 17 real y aislado, las mismas migraciones que producción y un proveedor falso. Evidencia: `docs/evidencias/luna27/integracion.json` (`envios_reales: 0`).

Escenarios 1–30 (los obligatorios):

1. no respondió
2. compró lo cotizado
3. compró otra pieza
4. compra parcial
5. sin teléfono
6. teléfono repetido
7. dos conversaciones
8. varias cotizaciones en el mismo chat
9. vendedor asignado
10. respondió antes
11. pidió no recibir mensajes
12. sin consentimiento
13. sin vínculo de facturación
14. identificación ambigua
15. fuera de horario
16. ventana vencida
17. pérdida de conexión
18. timeout
19. webhook duplicado
20. reinicio entre reserva y envío
21. dos ejecuciones simultáneas
22. otro tenant
23. precio cambió
24. agotado
25. pausa
26. vendedor interviene durante la reserva
27. compra durante el proceso
28. 200 sin id
29. lote repetido 3 veces
30. reactivación tras pausa

Escenarios 34–39:

34. seguridad del texto
35. normalización de teléfonos
36. modo aprobación
37. simulación con autorización real → cero HTTP
38. correo diario intacto
39. reversión completa y reinstalación

## 11. Resultados de concurrencia

| Prueba | Resultado |
|---|---|
| 31. 100 reservas simultáneas sobre la misma oportunidad | 1 reserva, 99 negadas, 0 errores |
| 32. 100 lotes simultáneos con proveedor falso | **1 envío** |
| 33. 100 clientes distintos con límite diario 20 | 100 aptos, **20 reservas** |

## 12. Evidencias de prevención de duplicados

- **Base de datos:**
  - `intentos_27`: unique(oportunidad), unique(empresa, precio_msg) y unique parcial(externo).
  - `oportunidades_27`: unique(empresa, precio_msg) y unique(empresa, ficha).
  - `sales_messages`: unique(tenant, platform, external_message_id), con `ON CONFLICT`.
- **Lógica:**
  - lock consultivo por empresa y re-evaluación dentro de la reserva;
  - `duplicado_cotizacion` y `duplicado_cliente` (en simulación también cuenta `simulado_en`);
  - un incierto solo puede pasar a enviado, nunca a reenviar.
- **Proveedor** (verificado en el openapi de Zernio):
  - misma `Idempotency-Key` y mismo cuerpo → devuelve la respuesta original;
  - mismo key con otro cuerpo → 422;
  - key en curso → 409;
  - vigencia de 24 h.
- **Pruebas:** 7, 8, 19, 20, 21, 29, 31, 32; en el examen, S19–S21.

## 13. Resultados del examen de Hermes

- **Los 200 casos originales no se modificaron ni se re-ejecutaron.** La 2.7 no cambia el agente, el modelo ni los prompts de Luna, así que repetirlos costaría llamadas pagadas sin medir nada nuevo.
- **Extensión independiente:** `node scripts/examen-hermes/seguimiento27.mjs` → **57/57**. 13 casos son patrones reales anonimizados y 44 son sintéticos, etiquetados en el JSON.
  - Categorías: identificación, compra, consentimiento, duplicados, seguridad, decisión y personalización.
  - Cero llamadas a modelos. Mediana de evaluación en el JSON.
- **Transparencia:** en la primera corrida salió 54–55/57 por **errores del examen**, no de Luna:
  1. El caso «domingo» caía en sábado.
  2. El criterio de mensaje prohibía cualquier número, incluido el modelo de la pieza («cadena 428»). La regla del sistema (`pieza_ok`) permite modelos, pero nunca importes. El examen ahora exige: sin números en la plantilla, y sin RD, $ ni pesos en todo el mensaje.
  3. La expresión «RD» sin límites de palabra coincidía con «o**rd**en».

## 14. Análisis anonimizado de casos reales

Fuente: `docs/evidencias/luna27/casos-reales.json`, consulta de solo lectura más un ensayo con ROLLBACK, sin datos personales.

- 12 fichas pendientes en Morla (el 14/12 eran 13; una salió por el proceso existente).
- Teléfonos: 10 dominicanos válidos, 1 sin teléfono, 1 extranjero.
- Identificación: 0 automáticas, 0 ambiguas, 10 sin coincidencia, 2 sin teléfono. 0 coincidencias en otras empresas.
- Compra: 12 no_verificable. Facturas de 30 días: 279, de las cuales 251 (90 %) fueron a cliente de contado.
- Decisión 2.7: **0 contactos**. Motivos: 9 ventana_vencida (26–381 h), 2 actividad_posterior, 1 sin_mensaje_cliente.

## 15. Costos estimados

- **IA:** 0 llamadas (reglas y SQL).
- **Base de datos:**
  - 48 evaluaciones al día, incrementales por huella; con 12 oportunidades tarda milisegundos;
  - 120 disparos al día que hoy devuelven null sin HTTP.
- **Edge:** 0 invocaciones mientras no haya envío real.
- **WhatsApp:** los mensajes irían dentro de la ventana de servicio de 24 h. Según la política vigente de Meta esas respuestas no tienen cargo por plantilla. **No verificado contra el plan de Zernio**: confirmar antes de activar.

## 16. Riesgos conocidos

1. **Valor bajo con el flujo actual.** Las fichas que crea `crm_seguimientos_automaticos` llegan cuando la ventana de 24 h casi o ya se cerró: 9 de 12 vencidas. Si se quiere contactar de verdad, hay que crear la oportunidad desde el mensaje de precio, sin esperar la ficha. Queda como decisión para la 2.8.
2. **Sin consentimiento registrado no se contacta a nadie.** Hoy no hay consentimientos. El propietario debe definir qué cuenta como autorización (decisión legal y comercial).
3. **Ventas de contado (90 %).** Casi todo queda como `compra_no_verificable` y requiere que una persona marque «Verificado: no compró» o vincule el cliente.
4. **La conciliación compara por texto exacto y hora (−60 s).** Si un vendedor envía a mano el mismo texto en ese intervalo, se tomaría como confirmación. Es poco probable y el resultado es «no reenviar», que es el lado seguro.
5. **`luna27_panel` limita la bandeja a 300 filas.** Las métricas no tienen límite.
6. **La función edge sin JWT depende de la llave** guardada en `luna_privada.ajustes_27` (sin acceso para anon ni authenticated). Para rotarla basta un UPDATE.
7. **Ajeno a Luna:** PS-000026 (Teruel) tiene 1 centavo de diferencia entre encabezado y detalle por redondeo. Está documentado y no se corrigió en la base.

## 17. Tareas pendientes

- Decisión del propietario sobre el consentimiento (riesgo 2) y sobre la oportunidad desde el precio (riesgo 1).
- Probar el apartado web con un usuario admin real de Morla. Está publicado, pero nadie lo ha abierto todavía en producción.
- Confirmar los costos y límites del plan de Zernio para mensajes salientes.
- Cuando haya envío real: revisar los primeros 5 en modo aprobación antes de pasar a automático.

## 18. Procedimiento de reversión

- **Inmediato (no destructivo), cualquiera de estos:**
  - botón «Pausa de emergencia» en el apartado;
  - `update luna_privada.config_27 set modo = 'simulacion'`;
  - borrar el secreto `LUNA_27_ENVIO_REAL`.
- **Completo:**
  1. `node scripts/correr-sql.mjs sql/luna_seguimiento_27_revertir.sql`: quita los dos cron, restaura `encolar()` original y borra las funciones y tablas 2.7. Probado en el banco, prueba 39.
  2. `supabase functions delete luna-seguimiento`.
  3. Revertir el commit web y volver a publicar.

## 19. Procedimiento de activación futura (solo con autorización expresa del propietario)

1. Resolver los riesgos 1–3 de la sección 16.
2. Registrar consentimientos (acción «Registrar consentimiento» o política acordada).
3. SQL: `update luna_privada.config_27 set envio_real_autorizado = true where empresa = '<empresa>';` (llave 1).
4. En el apartado: modo **Aprobación manual** y límite diario bajo, por ejemplo 5 (llave 2).
5. `supabase secrets set LUNA_27_ENVIO_REAL=si` (llave 3). `ZERNIO_API_KEY` ya existe.
6. Aprobar 1 caso y verificar en Zernio y en `intentos_27` que quedó `enviado` con `externo`.
7. Tras 1–2 semanas sin incidentes: modo Automático.

## 20. Hashes de commits

- `b6903b4fc`: 2.7 original (auditada, nunca instalada).
- `5c7176e91`: 2.7 reescrita: SQL, edge, web, pruebas, examen, evidencias.
- Este documento va en el commit siguiente (ver `git log`).

## 21. Consultas y comandos reproducibles

```bash
# Pruebas (no tocan producción)
node scripts/probar-seguimiento-luna.mjs          # 39 integración + estrés
npx vitest run tests/seguimientoLuna.test.js      # 31 unitarias
node scripts/examen-hermes/seguimiento27.mjs      # 57 casos del examen
# Banco: npm install --prefix node_modules/bench/pg27 --ignore-scripts --no-save @embedded-postgres/windows-x64@17.12.0-beta.19 pg@8
```

```sql
-- Estado de producción (solo lectura)
select modo, envio_real_autorizado, pausa, limite_diario from luna_privada.config_27;
select jobname, schedule, active from cron.job where jobname like 'luna%';
select estado, motivo, count(*), count(*) filter (where simulado_en is not null) from luna_privada.oportunidades_27 group by 1,2;
select count(*) from luna_privada.intentos_27;                        -- debe ser 0 mientras no haya envío real
select tipo, motivo, count(*) from luna_privada.eventos_27 group by 1,2;
select md5(prosrc) from pg_proc where proname = 'encolar' and pronamespace = 'luna_privada'::regnamespace;
select length(luna_privada.resumen_27_html(current_date));            -- sección del correo
```

```bash
# Función: debe dar 403 sin llave y con llave falsa
curl -s -o /dev/null -w "%{http_code}" -X POST https://zdvxowpuklbypweyqqki.supabase.co/functions/v1/luna-seguimiento
```

## 22. Checklist de revisión para Codex

- [ ] `config_27.envio_real_autorizado = false` y `modo = 'simulacion'` en producción.
- [ ] `intentos_27` vacío; ningún `sales_messages` con `raw_data->>'origen' = 'luna_seguimiento_27'`.
- [ ] `luna27_config_guardar` rechaza `envio_real_autorizado` (42501).
- [ ] `disparar_envio_27()` devuelve null sin `net.http_post` mientras falte la llave 1 o 2.
- [ ] La edge function no llama a Zernio si `LUNA_27_ENVIO_REAL` ≠ 'si'. Hay que leer `ejecutarLote` y `index.ts`.
- [ ] Un 5xx, un timeout o un 200 sin `messageId` → `incierto`; nunca se reenvía. `luna27_resultado` solo deja pasar incierto → enviado.
- [ ] Sin vinculación por nombre: `identificar_27` solo usa teléfono normalizado e ids, siempre con `tenant_id` = empresa.
- [ ] Todas las RPC admin usan `admin_27()` (`get_user_tenant()` + rol owner/admin) y filtran por esa empresa.
- [ ] Inserción en `sales_messages` con `autor = 'agente'`, para que el disparador de respuesta humana no la capture.
- [ ] Plantillas: `plantilla_ok` y `texto_prohibido` cubren precio, descuento, existencia, entrega, números, enlaces y «automático».
- [ ] La reversión restaura `encolar()` exacto. Comparar md5 con `b18992c5…` tras ejecutarla en el banco.
- [ ] El correo diario no cambió de horario ni destinatario, y no se envió correo de prueba.
- [ ] El examen 2.7 no modifica los 200 casos originales (`scripts/examen-hermes/` sin cambios fuera de `seguimiento27.mjs`).
- [ ] Recomendación final sobre activar: depende de los riesgos 1–3 (sección 16).
