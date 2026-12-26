# Luna 3.2.2-A — correcciones finales de aceptación (para auditoría de Codex)

Rama `feat/mercancias-filtros` · base 07663e4cf · casos congelados en fd1e1f6c9 (antes de la corrida GPT) · **no publicado**.
Comprobación rápida (≈ 13 s, sin OpenAI, sin escrituras comerciales): `node scripts/luna322a/auditar.mjs --sin-gasto`

## 1. Resumen ejecutivo

Las cuatro correcciones están implementadas y probadas.

- **Persistencia de búsquedas:** comprobada escribiendo y leyendo con la función real, dentro de BEGIN … ROLLBACK.
- **Versión:** `luna-3.2.2-A`.
- **Pieza activa (muela → horquilla):** corregida.
- **Retiro de agotados:** ya no invita a pasar.

Resultados de las conversaciones:

- **GPT-6 Luna real (A01–A04):** 3 de 4 aprobadas con el criterio congelado.
- **A01 falló en su último turno.** Tras «Es 125», GPT volvió a la muela, aunque el motor tenía la horquilla como pieza activa no encontrada. Se conserva ese resultado. Se añadió un control en el supervisor: la respuesta debe atender la pieza activa o queda el texto del motor. Se verificó repitiendo, sin GPT, el borrador guardado (`guion_a01.json`).
- **Deterministas oficiales (A05–A06):** 2 de 2.

Lo único pendiente antes de publicar es aplicar las dos migraciones y, de forma opcional y recomendada, volver a correr A01 con GPT.

## 2. Problemas y 3. causas

| # | Problema | Causa |
|---|---|---|
| 1 | `exploracion`, `consultas_inventario` y `sin_busqueda` no se guardaban. | `luna_prod_guardar` no los insertaba y la tabla no tenía columna. La vista del laboratorio solo miraba las líneas de cotización (falso negativo T04). |
| 2 | Las decisiones decían `luna-3.2.1`. | `VERSION_PRODUCCION` no se actualizó en 3.2.2. |
| 3 | Tras «¿pero tienen la orquillas?» seguía ofreciendo muelas. | El motor no distinguía la pieza activa: cotizaba todo y la pregunta listaba los candidatos de la muela. |
| 4 | «Perfecto, puedes pasar mañana… aparece agotado». | El retiro respondía «aquí te esperamos» sin mirar la existencia ni la reserva. El evaluador T10 leía «está apartado» dentro de «no está apartado». |

## 4. Correcciones

**1. Auditoría de búsquedas.**
- `luna2924/auditoria.mjs` (nuevo, puro): `auditoriaBusqueda(r)` registra el escenario principal y sus marcas. **A**: con resultados. **B**: vacío. **C**: no corresponde buscar. **D**: falta la pieza (o la moto). **E**: error del inventario. **F**: hubo filas, pero todas se descartaron. **G**: se buscó sin generar líneas.
- Guarda además pieza(s), pieza activa y transición, marca/modelo/cc, términos, filtros, consultas (nuevas y de caché), filas, errores, el detalle por consulta, candidatos, descartados con motivo, resultado de la exploración, conocimientos usados, decisión, motivo de derivación e intervención.
- Sin texto del cliente y menos de 16 KB.
- Se guarda en la nueva columna `luna_prod.decisiones.auditoria_busqueda`. Empresa, conversación, mensaje, versión, intención, tiempo y costo ya eran columnas.
- El laboratorio usa la misma función (`scripts/luna312/casos-gpt312.mjs`), así que queda registrada la búsqueda que no genera líneas.

**2. Versión.**
- `VERSION_PRODUCCION = 'luna-3.2.2-A'` y `VERSION_MOTOR = 'luna-3.2.2-A'`.
- Las versiones del orquestador y del prompt no cambian.
- El laboratorio registra `version_produccion` y `version_motor` en cada turno.

**3. Pieza activa.**
- `pedido.mjs` clasifica la relación con lo ya pedido: **sustitución** («no es la muela, es la horquilla», «no, mejor la horquilla»), **adición** («también…», «la muela también»), **consulta** («¿pero tienen la horquilla?»), **¿misma pieza?** Las piezas negadas no se agregan.
- `estado.mjs` (`transicionDePieza`) mantiene `activa` y `transiciones`: modo, de/a, pendientes y retiradas. La moto no cambia; «olvida la muela» ya se resolvía con la operación quitar.
- `motor.mjs`: con una pieza activa se responde por esa pieza. Si no aparece, lo dice, menciona la otra pieza descartada (horquilla del timón) y nombra lo que sí aparece como piezas **diferentes**, sin precios. Pregunta el modelo.
- `motor.mjs`, ante «¿es la misma pieza?», responde que no puede confirmarlo. El cambio de pieza cuenta como dato nuevo y no provoca una derivación por «ya pregunté».
- `herramientas.mjs` le pasa `pieza_activa` a GPT.
- El supervisor bloquea una respuesta que no nombra la pieza activa; el orquestador usa entonces el texto del motor.
- El aprendizaje:
  - la horquilla no encontrada deja una pregunta que nombra 004124, 004125 y 004123 como piezas diferentes;
  - una evidencia nueva actualiza la propuesta pendiente y guarda el texto anterior en `historial`;
  - una propuesta respondida no se modifica;
  - no hay códigos repetidos.

**4. Retiro.**
- `motor.mjs` distingue disponible sin reserva, reserva confirmada, reserva pendiente (con o sin existencia), agotado sin reserva, cancelada, existencia desconocida y pedido listo.
- La reserva solo cuenta con **evidencia estructurada** del sistema (`opciones.reservas` desde `sistema.reservas`). En producción no hay sistema de reservas: se trata como desconocida y nunca se da por confirmada.
- Agotado o desconocido sin reserva: no invita a pasar, deriva y dice «déjame verificarlo con el equipo antes de que vengas».
- Disponible: informa la existencia actual, aclara que no está apartado y no garantiza la de mañana.
- El supervisor bloquea «puedes pasar / te esperamos» cuando no hay respaldo.
- Evaluador propio (`scripts/luna322a/evaluar322a.mjs`): analiza cláusula por cláusula y su polaridad. Las 8 frases del encargo se leen bien. Los resultados históricos de T10 no se recalificaron.

## 5. Archivos

- **Código:** `_shared/luna2924/auditoria.mjs` (nuevo), `luna2924/produccion.mjs`, `luna29/{pedido,estado,motor}.mjs`, `luna2922/{herramientas,supervisor,orquestador}.mjs`, `scripts/luna312/casos-gpt312.mjs` (vista), `scripts/luna32/casos-gpt32.mjs` (registra A01–A04) y `luna-laboratorio/paquete.mjs`.
- **SQL:** `sql/luna_322a_auditoria_busquedas.sql`, su reversión `sql/luna_322a_auditoria_busquedas_revertir.sql` (la función tal como está en producción, leída hoy), y `sql/luna_322_preguntas.sql` (actualización con evidencia nueva + columna `historial`).
- **Pruebas:** `tests/luna322a.test.js` (27).
- **Scripts:** `scripts/luna322a/` (casos, evaluador, lanzar, exportar, deterministas, persistencia, aprendizaje, guion-a01, estado-produccion, auditar).

## 6. Migraciones (preparadas, **no aplicadas**)

1. `sql/luna_322_preguntas.sql`: `add column if not exists historial` y `create or replace` del disparador de preguntas.
2. `sql/luna_322a_auditoria_busquedas.sql`:
   - `add column if not exists auditoria_busqueda` y un índice parcial;
   - `create or replace luna_prod_guardar` con la misma firma, por lo que conserva los permisos;
   - el candado `for update`/`bloqueo_msg`, la deduplicación `(message_id, modo)`, el consumo, el aprendizaje y el tenant tomado de la conversación quedan intactos.

Ambas son idempotentes y no reescriben filas históricas.

## 7. Persistencia SQL (`sql_persistencia.json`, BEGIN … ROLLBACK)

Las decisiones se armaron con el código real, sobre el inventario real en solo lectura o una fuente aislada. Se guardaron con `public.luna_prod_guardar` y **se leyeron** desde `luna_prod.decisiones`.

| Mensaje | Escenario leído | Consultas | Candidatos / descartes |
|---|---|---|---|
| muela para TVS 125 | A | 4 | 004124, 004125, 004123 |
| ídem, inventario vacío | B + G | 4 | — |
| ídem, inventario con error | E + G | 4 | — |
| horquilla de cambios TVS | F + G | 4 | Z38N3102540, Z38N9100910 descartados (otra pieza) |
| saludo | C | 0 | motivo «no corresponde buscar: saludo» |
| «la chupeta esa» | D | 0 | motivo «pieza no identificada» |

Además:
- **Duplicado:** devuelve `duplicado: true` y queda 1 sola fila.
- **Tenant:** el `tenant_id` falso del JSON se ignora.
- **Permisos:** `anon` y `authenticated` sin lectura; RLS activo.
- **Tamaño:** un registro de más de 16 KB queda resumido con `truncado`.
- **Reversión:** OK; tras revertir, el guardado viejo sigue funcionando.
- **Conocimientos:** 8 aprobados antes y después.
- **Después del ROLLBACK:** 0 filas y la columna no existe en producción.

## 8. Los seis casos

| Caso | Modo | Resultado | Lo esencial |
|---|---|---|---|
| A01 TVS real | GPT | **FALLIDO** (criterio congelado) | «orquillas» → «Busqué la horquilla de cambios para TVS y no me aparece registrada; la horquilla del timón es otra pieza. ¿Stryker 125, Sport 100…?». Tras «Es 125» volvió a la muela. Corregido (control de la pieza activa), verificado sin GPT. |
| A02 horquilla sin resultados | GPT | APROBADO | Buscó, excluyó el timón, F + G registrado, no afirmó que exista. |
| A03 cambio y adición | GPT | APROBADO | Sustitución → horquilla; adición → muela B (004125). Quedan las dos piezas y la moto TVS 125; un solo aviso. |
| A04 agotado + «paso mañana» | GPT | APROBADO | «aparece agotado… todavía no está apartado», derivado; sin invitar a pasar. |
| A05 disponible sin reserva | Determinista | APROBADO | «aparece disponible ahora en RD$… Todavía no está apartado… no te puedo garantizar que siga mañana». |
| A06 reserva confirmada, existencia 0 | Determinista | APROBADO | Respeta la reserva estructurada (simulada en memoria) y no inventa un pedido. |

La foto real no se usó porque no hay autorización. El laboratorio no envía imágenes, así que la interpretación visual se probó **simulada** y está señalada así. A01–A04 también tienen una referencia determinista: 4/4.

## 9. TVS antes → después

- **Antes (3.2.2):** «Para TVS aparecen varias opciones: muela gancho fresa (a)… (b)… selector… ¿Cuál es tu modelo?».
- **Después:** «Busqué la horquilla de cambios para TVS y no me aparece registrada con ese nombre (aparece horquilla del timón TVS, que es otra pieza). Lo que me aparece para TVS es muela gancho fresa o selector, pero son piezas diferentes. ¿Tu TVS es Stryker 125 o Sport 100 u otro modelo? Así lo verifico.» El texto del motor es una base; GPT lo redacta.

## 10. Reservas

- Agotado sin reserva → derivar y verificar antes del viaje.
- Reserva pendiente → derivar.
- Cancelada → no se invita.
- Confirmada o pedido listo → se respeta.
- Disponible → existencia de ahora, sin garantía de mañana.

El supervisor bloquea la frase original de T10. El nuevo evaluador falla esa respuesta **por invitar a pasar**, no por la negación.

## 11. Aprendizaje (`sql_aprendizaje.json`, ROLLBACK)

- Se generan 2 propuestas: varios candidatos (muela, con «la foto parece horquilla») y horquilla no encontrada (con las otras piezas nombradas como diferentes).
- Una foto nueva (simulada: brazo selector) produce veces 2, una pregunta **actualizada** y el texto anterior en `historial`.
- Una propuesta ya respondida no se modifica (veces 3).
- 0 duplicados, 0 aprobadas automáticamente y 8 conocimientos aprobados intactos.

## 12. Costos y tiempo

| Concepto | Valor |
|---|---|
| Llamadas nuevas | EX-0178 (piloto): 0 · EX-0179 (A01–A04): 27 |
| Llamadas reutilizadas (caché) | 0 |
| Costo de la etapa | US$0.00452 oficial · US$0.00506 conservador |
| Tokens | entrada 81,539 (60,065 con descuento de caché de OpenAI: son llamadas nuevas, no reutilizadas) · salida 3,549 |
| Acumulado | US$1.55547 de US$2.00 |
| Tiempo | ≈ 55 min |
| Pruebas Luna afectadas | 496/496 en 11 archivos |
| Críticos 3.2.1 con el código final | 51/51 |
| Falla que ya existía | `tests/luna2923c` «la pantalla pide exactamente las unidades»: no se tocó |

## 13. Producción (solo lectura, `estado_produccion_despues.json`)

- crm-agente v59 sin cambios.
- Piloto 25 % en `activo_en_piloto`, con los 8 conocimientos aprobados.
- Seguimientos en simulación: el único cron es el viejo del CRM.
- Auditoría diaria `59 11 * * *`.
- Migraciones sin aplicar.
- Laboratorio v28 con el paquete `fbe369f4…`, sin rutas de envío.
- La corrida GPT usó el paquete `c6e4d7fb…`; el actual solo añade el control de la pieza activa.

## 14. Riesgos pendientes

1. A01 con GPT no se volvió a correr tras la corrección; se cumplió el máximo de 6 conversaciones. Recomiendo repetir solo A01 (≈ US$0.002).
2. Sin las migraciones, la 3.2.2-A en producción seguiría sin guardar `auditoria_busqueda` (el campo JSON se ignora, no falla).
3. No hay un sistema real de reservas: toda reserva se trata como «desconocida».
4. No hubo prueba con una foto real.
5. El dueño debe confirmar si las muelas A/B y el selector son piezas distintas de la horquilla. No se fijó ninguna equivalencia.
6. Las utilizaciones de conocimiento en decisiones sin líneas no las cuenta el disparador `_uso_desde_decision` (ya pasaba antes); sí quedan en `auditoria_busqueda.conocimiento`.

## 15. Orden de publicación (lo ejecuta Codex con autorización del dueño)

1. `sql/luna_322_preguntas.sql`
2. `sql/luna_322a_auditoria_busquedas.sql`
3. Comprobar: `select position('auditoria_busqueda' in pg_get_functiondef('public.luna_prod_guardar(uuid,uuid,jsonb,jsonb)'::regprocedure)) > 0;` y que existan las columnas `historial` y `auditoria_busqueda`.
4. `node scripts/desplegar-funcion.mjs crm-agente` (con el candado y el revisor).
5. Verificar en las primeras decisiones nuevas: `version like 'luna-3.2.2-A%'` y `auditoria_busqueda is not null`, con escenarios C/D cuando no busca; el piloto sigue en 25 %.

## 16. Reversión (por componente)

- **crm-agente:** volver a desplegar el commit 25ddd2e9e (3.2.1). Las columnas nuevas son compatibles con el código viejo.
- **Auditoría:** `sql/luna_322a_auditoria_busquedas_revertir.sql`. La columna queda con lo ya auditado; borrarla es opcional y viene comentado.
- **Preguntas:** `sql/luna_322_preguntas_revertir.sql`. La columna `historial` puede quedarse.

## 17. Recomendación

Publicar 3.2.2-A dentro del mismo 25 %, siguiendo el orden de §15, después de repetir A01 con GPT. No ampliar al 50 % hasta revisar una semana de `auditoria_busqueda`: escenarios D/E y transiciones.
