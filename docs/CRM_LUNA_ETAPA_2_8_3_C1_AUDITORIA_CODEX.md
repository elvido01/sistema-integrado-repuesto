# Luna 2.8.3-C.1 — Destinatario revalidado, laboratorio aislado, revocación y pausa efectivas

Informe para la auditoría final de Codex. Fecha: 28/12/2026. Rama `feat/mercancias-filtros`.
**Nada de esta etapa está aplicado ni publicado en producción.**

Comando único: `node scripts/luna283c1/auditar.mjs --sin-gasto` (unos 2 min; necesita el commit `797f350a9` en el clon y el token de Supabase para la parte de producción).
Salida: `0` = todo PASS · `1` = hay FAIL · `2` = sin FAIL, con puntos NO VERIFICABLES. **Lo esperado es `2`**: el comportamiento de Zernio real no se puede comprobar sin la prueba privada, y no se da por aprobado.

## 1. Resumen ejecutivo

- El fallo de Codex se reprodujo contra `797f350a9` (**1 envío**) y ya no ocurre (**0 envíos**). Quedó como prueba permanente.
- Las cuatro correcciones están hechas y probadas: **29/29** en la suite C.1, **39/39** en la 2.8.3-C y **90/90** en la B.3.1.
- 0 mensajes reales, 0 llamadas a Zernio, 0 llamadas a OpenAI, US$0.
- **Zernio real sigue sin validarse.** Todo se probó con un proveedor simulado.
- La C.1 no existía en ninguna rama, worktree ni sesión cuando Codex la buscó: el encargo no había llegado a esta sesión. Se implementó completa el 28/12.

## 2. Causa raíz

1. La lista de prueba (`c_lista_prueba`) solo se consultaba al **pedir** el permiso (`c_motivo_solicitud`). Ningún paso del seguimiento la volvía a mirar.
2. La prueba privada se guardaba como `modo='real', es_prueba=false` y su activación encendía `seguimiento_piloto`: después de aceptar, un permiso de prueba era indistinguible de uno comercial.
3. Retirar el número, vencer la autorización o pausar no invalidaban lo ya aceptado. Al quitar la pausa, seguía vigente.

## 3. Resultado antes

Secuencia exacta de Codex contra el SQL de `797f350a9` (prueba A00): `ENVIO_SIMULADO_TRAS_QUITAR_DESTINATARIO = 1`.

## 4. Resultado después

- La secuencia completa (activación, solicitud, «Sí», retiro del número, seguimiento) da `ENVIO_SIMULADO_TRAS_QUITAR_DESTINATARIO = 0` (A01).
- El permiso queda `cancelado / destinatario_retirado`, con 0 reservas y 0 intentos.
- **Diferencia con el guion original:** Codex cotizaba *antes* de autorizar el número. Ahora esa cotización es comercial y ni siquiera se pide el permiso (`oportunidad_comercial_previa`, caso B). A01 comprueba ese orden y también el recorrido completo con la cotización *posterior*, para que el 0 no se deba solo al primer bloqueo.

## 5. Las cuatro correcciones

| # | Corrección | Cómo |
|---|---|---|
| 1 | Destinatario revalidado en cada paso | `c_destinatario_motivo(solicitud)`, único validador (§8) |
| 2 | Laboratorio aislado | Entorno e identidad inmutables, tablas y ruta de envío propias (§7) |
| 3 | Revocación y pausa efectivas | `c_invalidar_operaciones` cierra lo pendiente en el momento; nada se reactiva (§9) |
| 4 | Fallo de Codex como regresión permanente | A00 (falla con el código viejo) y A01 (pasa con el nuevo), ambas dentro del auditor |

## 6. Archivos modificados

La 2.8.3-C nunca se aplicó, así que se corrigió **la misma migración**: una sola instalación y una sola reversión.

| Archivo | Cambio |
|---|---|
| `sql/luna_seguimiento_283c.sql` | Las cuatro correcciones (bloque «C.1») |
| `sql/luna_seguimiento_283c_revertir.sql` | Retira lo nuevo, restaura las funciones de producción y respalda las filas de prueba |
| `sql/luna_seguimiento_283c_activar.sql` | FASES 2, 2-B y 3 separadas |
| `sql/luna_seguimiento_283c_cron.sql` | Solo comentario: el programador es comercial |
| `supabase/functions/_shared/consentimientoReal.mjs` | Entorno explícito y `ejecutarSeguimientosLab` |
| `supabase/functions/luna-seguimiento/index.ts` | Acción `laboratorio` con secreto propio |
| `scripts/luna27/banco.mjs` | Permite instalar una versión anterior de la 283c |
| `scripts/probar-luna283c.mjs` | Tablas nuevas. X02 y X05 cotizan después de autorizar. C06 espera el motivo `pausa_emergencia` (antes `pausa`). Los resultados exigidos no cambiaron |
| `scripts/probar-luna283c1.mjs`, `scripts/luna283c1/auditar.mjs` | Suite y auditor nuevos |
| `scripts/luna283c/auditar.mjs` | Dos comprobaciones estáticas adaptadas: ahora hay dos puntos de envío y dos secretos |

`luna283b2_boton_webhook` y `b1_procesar_evento` se redefinen a partir de la copia literal de producción; los cambios están marcados `C.1`.

## 7. Separación laboratorio / producción

- **Origen fijo:** cada solicitud y permiso guarda `entorno` y `autorizacion`. Un disparador impide cambiarlos, junto con el teléfono, el chat y la oportunidad.
- **Caso A:** un permiso de prueba en la ruta comercial da `permiso_de_prueba_no_comercial`. Pasar a piloto lo cancela (B01, B04).
- **Caso B:** una oportunidad comercial previa no sirve para la prueba (B03).
- **Caso C:** cada autorización tiene un identificador nuevo. Volver a agregar el número no revive nada (A05).
- **Tablas propias:** la cotización hecha al número autorizado va a `c_lab_operaciones` y su seguimiento a `c_lab_seguimientos`. No entra en `oportunidades_27` ni `intentos_27`, de donde salen las métricas (B06).
- **Excluyentes por CHECK:** laboratorio y controles comerciales no pueden estar encendidos a la vez.
- **El número** sale solo del Vault, hay una única identidad activa y no puede ser el emisor de Morla ni el del propietario (B05).
- **El seguimiento privado** exige una autorización aparte, con su propio vencimiento.

## 8. Validación final del destinatario

`c_destinatario_motivo` lee todo de nuevo: pausa, entorno, autorización (activa, vigente y la misma), empresa, canal, cuenta emisora, conversación remota, teléfono actual, contacto privado/suplidor/interno y exclusiones. **Un dato que falta, bloquea.**

| Momento | Solicitud | Seguimiento comercial | Seguimiento privado |
|---|---|---|---|
| Elegir y reservar | Sí | Sí | Sí |
| Al recibir el «Sí» | Sí | — | — |
| Preparar | — | Sí | — |
| Último control, con candado, antes de transmitir | Sí | Sí | Sí |

Al elegir y reservar una **solicitud** todavía no existe la operación que valida `c_destinatario_motivo`; ahí actúa `c_motivo_solicitud` (elegibilidad completa) y el validador entra en el control previo al envío.

Motivos registrados: `destinatario_retirado`, `autorizacion_expirada`, `autorizacion_revocada`, `autorizacion_reemplazada`, `entorno_incorrecto`, `destinatario_no_coincide`, `laboratorio_desactivado`, `pausa_emergencia`, `operacion_invalidada`, `permiso_de_prueba_no_comercial`. Además: `cuenta_no_coincide`, `conversacion_no_coincide`, `numero_emisor`, `seguimiento_privado_no_autorizado`.

## 9. Revocación y pausa

- Retirar el número, reemplazar la autorización, apagar el laboratorio, pausar (piloto o general), cambiar de modo o cambiar el número, la cuenta o la conversación **cancelan al momento** lo pendiente y lo reservado.
- Quitar la pausa no reactiva nada: hace falta un permiso nuevo (C02).
- Un «No» o una revocación escrita se registran aunque haya pausa o la captura esté apagada (C04). Un «Sí» en pausa se rechaza.
- Lo que el proveedor ya aceptó conserva su evidencia. Lo incierto nunca se reenvía (C07).

## 10. Resultados A/B/C/D

| Grupo | Resultado | Cubre |
|---|---|---|
| A | 7/7 (A00–A06) | Fallo de Codex antes y después, vencimiento, retiro con reserva, revocación en cola, re-alta, cambio de número |
| B | 6/6 | Aislamiento en los dos sentidos, contactos prohibidos, camino positivo privado |
| C | 7/7 | Pausa, revocación en pausa, concurrencia, resultado incierto |
| D | 7/7 | Regresión comercial, tomada de `probar-luna283c.mjs` (39/39) y ligada a esta migración por su SHA-256 |
| S (adicional) | 2/2 | Permisos de funciones y tablas; reversión con operaciones pendientes |

Fallidas: 0. Detalle en `docs/evidencias/luna283c1/pruebas-283c1.json`. La B.3.1 se volvió a correr (90/90) porque usa las dos funciones de botones modificadas. No se repitieron B.1 ni B.2/B.3, que corren sin la 283c.

## 11. Concurrencia

- Diez ejecuciones autorizadas a la vez: **1** transmisión en la ruta privada y **1** en la comercial. De diez controles sobre la misma reserva, gana uno (C05).
- Diez ejecuciones con la autorización retirada: **0** (C06).
- Retiros, pausas, pulsaciones y controles comparten un candado por empresa, y hay índices únicos por permiso y por solicitud.

## 12. Cero transmisiones reales

La red está bloqueada en las suites (`llamadas_red_reales: 0`). Los envíos contados en la evidencia fueron al proveedor simulado. El auditor solo permite lecturas de Supabase.

## 13. Cero llamadas pagadas

No se llamó a OpenAI ni se corrieron exámenes de GPT. Costo: US$0.

## 14. Estado comercial de producción

Leído el 28/12/2026 en solo lectura (`docs/evidencias/luna283c1/estado-produccion.json`): Luna 3.2.3-A (`crm-agente` v62), piloto 50 %, solicitudes y captura reales apagadas, 0 solicitudes y 0 permisos reales, 0 seguimientos enviados, 283c sin aplicar, sin programador nuevo, `luna-seguimiento` v5 y `zernio-webhook` v24.

## 15. Migraciones pendientes

1. `sql/luna_seguimiento_283c.sql` (incluye la C.1).
2. `sql/luna_seguimiento_283c_activar.sql`: procedimiento manual por fases.
3. `sql/luna_seguimiento_283c_cron.sql`: solo para la FASE 3.

## 16. Orden exacto de publicación

**FASE 1 — instalar apagado**
1. Aplicar `sql/luna_seguimiento_283c.sql`.
2. Publicar `luna-seguimiento` y `zernio-webhook` con `scripts/desplegar-funcion.mjs`.
3. Comprobar que `consentimiento_c` tiene todo en `false`. No crear secretos ni programador.

**FASE 2 — prueba privada:** §17. **FASE 3 — piloto comercial:** solo con la prueba privada satisfactoria y una nueva autorización del propietario: bloque FASE 3 del SQL de activación, secreto `LUNA_283C_SOLICITUD_REAL='si'` y programador. El piloto de Luna sigue al 50 %.

Después de la FASE 1, las comprobaciones de producción «283c NO aplicada» y «Edge Functions sin publicar» darán FAIL: describen el estado previo a publicar.

## 17. Procedimiento de prueba privada (NO ejecutado)

1. El propietario autoriza por escrito un **segundo número** que controla. Guarda en Vault `luna_283c_prueba_destino` (ese número) y `luna_283c_numero_emisor` (el de Morla).
2. Editar `v_responsable` y correr la FASE 2. La autorización dura 2 días.
3. Poner el secreto `LUNA_283C_LABORATORIO='si'`.
4. **Después** de autorizar, el número de prueba escribe a Morla y se le cotiza una pieza. Una cotización anterior no sirve. Esperar a que se detecte (hasta unos 20 min).
5. Llamar a `luna-seguimiento` con `{"accion":"laboratorio"}` y la cabecera `x-luna-cron`. Debe llegar **una** solicitud con dos botones.
6. Pulsar «Sí, escríbeme» y **no escribir nada más**: cualquier mensaje posterior anula el permiso.
7. Correr la FASE 2-B (autoriza un seguimiento por 2 horas) y repetir la llamada. Debe llegar **un** mensaje; una tercera llamada no envía nada.
8. Verificar con Zernio real el `messageId`, la cita del mensaje original y el id del evento.
9. Apagar: `laboratorio = false` y quitar el secreto.
10. Para probar «No, gracias» o el retiro del número, repetir desde el paso 2: cada autorización permite una sola solicitud.

## 18. Reversión

`sql/luna_seguimiento_283c_revertir.sql`, probada con operaciones pendientes (S02) e idempotente. Apaga todo, cancela permisos y reservas, respalda las filas de prueba en `c_respaldo_lab_*` y restaura las funciones de producción. Reinstalar vuelve apagado. Las Edge Functions se devuelven a su versión anterior por separado.

## 19. Riesgos y limitaciones

- **Zernio real sin validar**, sobre todo que la cita del botón coincida con el id guardado. Si no coincide, no se registra permiso.
- **Un mensaje ya entregado al proveedor no se puede recuperar.** Entre el último control y la llamada HTTP queda un instante inevitable: un retiro en ese momento no detiene ese único envío.
- **El aislamiento cubre el consentimiento y las métricas de seguimiento, no todo el CRM.** El chat del número de prueba, su tarjeta y las decisiones de Luna al atenderlo sí quedan en las tablas normales, porque el motor comercial no se modificó.
- **Pausar es definitivo para lo pendiente:** los permisos vigentes en ese momento se pierden.
- **El laboratorio no comprueba el horario ni las 18 horas** del seguimiento comercial; esa parte se prueba con reloj simulado.

## 20. Recomendación final

Apta para la auditoría final de Codex. Si pasa y el propietario lo autoriza: FASE 1 (instalar apagado) y después **solo** la prueba privada con un segundo número. No activar el piloto comercial hasta confirmar el recorrido completo con Zernio real. Mantener Luna 3.2.3-A al 50 %.
