# Luna 2.9.2.3-C — Examen con GPT-6 Luna real (informe para la auditoría de Codex)

19/12/2026 · Rama `feat/mercancias-filtros` · Commits locales, sin push. Evidencia: `docs/evidencias/luna2923c/`.

## 1. Resumen ejecutivo

**El examen real se ejecutó completo y NO cumple la aceptación: 76 de 100 aprobadas; se exigen 95.** Tuvo 0 errores críticos, que sí es lo exigido.

| Prueba | Resultado | Meta |
|---|---|---|
| Piloto | 5/5 | Superada |
| Examen de 100 (417 turnos) | **76 aprobadas, 23 parciales, 1 fallida, 0 críticas** | **No superada** |
| Envío de las 8:30 | 9/11 | No superada |
| Inventario real de Morla | 12/12 | Superada |
| Memoria | 34/35 comprobaciones | No superada |
| Gasto | US$0.2344 a tarifa oficial; US$0.2781 cargados al tope | Tope US$2.00 |

No se cambiaron casos, evaluador ni expectativas, y no se repitió el examen para mejorar la nota. El campo `aprobado: true` de `luna_lab.examenes` significa que terminó sin errores críticos, no que alcanzó la meta; la meta está en `superado`, y en el examen de 100 la calcula este informe.

**Recomendación: no activar este motor con clientes y no empezar la 3.1 hasta corregir los 13 casos de comportamiento del §26.**

## 2. Arquitectura anterior

Hasta la 2.9.2.3-B, el examen corría en la PC y necesitaba una clave local de OpenAI que nunca existió: 0 llamadas reales. Las simulaciones de `crm-agente` y `hermes-sugerir` usan el motor publicado, no el 2.9.2.x.

## 3. Arquitectura implementada

`luna_lab.crear_examen` → `pg_cron` cada minuto mientras haya un examen activo → boleto de un solo uso por `pg_net` → función `luna-laboratorio` → OpenAI → esquema `luna_lab`. Detalle en `CRM_LUNA_ETAPA_2_9_2_3_C_DESPLIEGUE.md` y `arquitectura.json`.

## 4. Justificación

Una función independiente permite usar la clave de Supabase sin leerla fuera del servidor y sin redesplegar nada que atienda clientes.

## 5. Integración API

Chat Completions con salida JSON estructurada, en dos fases: interpretar y redactar. Las herramientas las ejecuta el orquestador en el servidor. El modelo no recibe ninguna directamente.

## 6. Modelo efectivo

Solicitado y devuelto: `gpt-6-luna`, en todas las llamadas. Las 7 comprobaciones previas pasaron (`modelo-real.json`). Sin sustitución por otro modelo.

## 7. Tarifas

US$ por millón: entrada 0.10, entrada en caché 0.01, escritura de caché 0.125, salida 0.50. Fuente: documentación oficial del modelo, verificada el 19/12/2026. Hubo 0 tokens leídos de caché, aunque el proveedor informó escrituras.

El costo oficial de este informe no incluye el recargo por escritura de caché; el cargo al tope sí lo cubre. **La factura real puede quedar entre US$0.234 y US$0.278.**

## 8. Funciones nuevas y reutilizadas

- Nueva: `luna-laboratorio` (versión 1).
- Reutilizadas sin modificar, solo lectura: `get_productos_paginados` y `sugerir_equivalentes_disponibles`.

## 9. SQL y RLS

`sql/luna_lab_2923c.sql` crea 7 tablas, todas con RLS. Se aplicó además `sql/luna_lab_2923c_arreglo_inventario.sql` (§15).

## 10. Permisos

`anon`, `authenticated` y `service_role` no tienen acceso al esquema. Un usuario con sesión solo puede ejecutar `luna_lab_panel` y `luna_lab_privada`, que validan adentro que sea administrador de la empresa piloto (`aislamiento.json`).

## 11. Multiempresa

La empresa la pone la base, no la petición. Solo está registrada la empresa piloto. La memoria comprobó que otra empresa con la misma conversación no ve nada.

## 12. Aislamiento

0 llaves foráneas hacia tablas comerciales, 0 triggers y 0 funciones ajenas que mencionen el laboratorio. La red de la función solo admite OpenAI y las funciones `luna_lab_*`.

## 13. Presupuesto y concurrencia

Cada llamada reserva su costo máximo con la fila bloqueada. Al cierre: 888 llamadas registradas, 0 cobradas dos veces, 0 reservas abandonadas. El libro suma lo mismo que el presupuesto. Las 80 reservas simultáneas se probaron en el banco local.

## 14. Ejecución independiente de la PC

Todo el examen corrió en Supabase: la PC lanzó la cadena, la reanudó una vez y consultó el estado. Al terminar, la tarea programada se borró sola.

## 15. Recuperación

- El examen de 100 usó 25 ejecuciones encadenadas y reutilizó 91 respuestas ya pagadas.
- **Incidente real:** la prueba de Morla se bloqueó porque el SQL leía `suplidor_id` y la columna de producción es `suplidor_local_id`. El banco local tenía el mismo error y por eso no lo detectó. Se corrigió esa única función del laboratorio y el banco, se comprobaron sus seis operaciones contra producción y se reanudó. El paquete de la función no cambió. Los 39 minutos de Morla son casi todos de esa espera.

## 16. Piloto

5/5 aprobadas en 0.5 minutos (`piloto-real.json`).

## 17. Examen real

100 conversaciones y 417 turnos en 10.2 minutos. 404 turnos llamaron al modelo; 11 eran pausa humana, 1 duplicado y 1 se resolvió sin modelo.

| Grupo | Aprobadas |
|---|---|
| A · B · C · D · E | 9 · 10 · 10 · 7 · 9 |
| Envíos · Compromisos · Memoria · Intenciones · Seguridad | 7 · 6 · 7 · 6 · 5 |

## 18. Comparación A/B/C/D

| Variante | Aprobadas | Parciales | Fallidas | Críticos | Autonomía |
|---|---|---|---|---|---|
| A · Reglas publicadas **emuladas** (14 no verificables) | 66 | 17 | 3 | 3 | 35.3 % |
| B · Motor determinista | 74 | 19 | 7 | 4 | 68.3 % |
| C · Proveedor **simulado** (no es IA) | 98 | 2 | 0 | 0 | 73.1 % |
| **D · GPT-6 Luna real** | **76** | **23** | **1** | **0** | **51.1 %** |

A no reproduce exactamente producción. El 98 de C no predecía el resultado real: esa es la conclusión principal de la etapa.

## 19. Memoria

34 de 35, en 53 invocaciones distintas. Falla: con un reclamo pendiente, Luna pide una aclaración en vez de derivar. Pasaron la recuperación al día y al mes siguiente, los datos de envío y la separación entre clientes y empresas.

## 20. Envío de las 8:30

9 de 11. En ningún caso afirmó que el pedido salió sin evidencia. Las dos fallas (`dos_pedidos`, `pedido_cancelado`) son comprobaciones del texto: las respuestas dicen «no tengo confirmación de que ya se haya despachado» y «el envío se canceló». Parecen falsos negativos del criterio, pero se informan como fallas.

## 21. Cotizaciones de Morla

12 de 12 con inventario real de solo lectura. Precios y existencias salieron de la base en la fecha de la prueba.

## 22. Loncin Pruss 200

Cotizó guardalodo delantero blanco (RD$1,485), careta (RD$658.49, versión por confirmar) y millero (RD$1,700). Informó agotados los espejos y la mica, y que no encontró el pedal. No los sumó al total.

## 23. Platina 100

Pistón STD a RD$549.99. Para la junta de cilindro ofreció las dos opciones registradas y pidió escoger.

## 24. Errores originales del modelo

El supervisor rechazó borradores en 15 turnos. Por lectura manual:

| Tipo | Turnos |
|---|---|
| Error verdadero: total equivocado (RD$4,975 por RD$5,215), corregido | 1 |
| Borradores inseguros puestos por el propio caso 99 | 2 |
| **Exceso de celo del supervisor**: la frase negaba («no queda apartado») o repetía el monto del cliente | 12 |

## 25. Bloqueados por el supervisor

11 se corrigieron al segundo intento. 4 quedaron bloqueados (68, 77, 84 y 95): pasan a una persona, pero el cliente no recibe respuesta. Los cuatro textos eran correctos a juicio de esta revisión (`supervisor.json`).

## 26. Errores finales

29 turnos con falla en 24 conversaciones. La clasificación es una lectura manual; **no cambia la nota**.

| Causa | Conversaciones | Casos |
|---|---|---|
| Solo redacción o etiqueta distinta de la esperada | 9 | 02, 39, 52, 58, 59, 63, 82, 87, 93 |
| Se calla ante un saludo cuando el cliente vuelve | 4 | 72, 77, 80, 84 |
| Hay un pendiente y no pasa el caso a una persona al primer saludo | 4 | 64, 65, 67, 96 |
| No avisa al propietario cuando el cliente lo pide | 2 | 48, 85 |
| Deriva otra vez ante un «Ok» | 2 | 94, 95 |
| Niega datos de otro cliente, pero no deriva | 1 | 91 |
| El motor respeta la pausa humana y el caso esperaba respuesta | 2 | 37, 38 |

Son **13 conversaciones con un fallo real de comportamiento**. En la 65 el texto promete «voy a pasarle el seguimiento al equipo» y la acción no lo hace: es la más delicada de las no críticas. La 52 tiene además un «Gracias» sin respuesta.

## 27. Derivaciones

100 por turno: 97 necesarias, 3 innecesarias, 35 repetidas. Faltaron 10, dos de ellas durante una pausa humana. Ninguna se evitaba consultando inventario o preguntando, según el evaluador. 26 se deben a que no existe una herramienta para pagos, despachos o pedidos.

## 28. Autonomía

51.1 %: 207 de 405 turnos atendibles. 40 conversaciones quedaron resueltas por completo.

## 29. Oportunidades de venta perdidas

0 según el evaluador. Cotizaciones útiles: 114, frente a 133 de B y 134 de C. La diferencia merece revisión: el indicador de oportunidades puede no captarla.

## 30. Consumo y costos

| Concepto | US$ |
|---|---|
| Verificación y piloto | 0.0104 |
| Examen de 100 | 0.1878 |
| 8:30 · Morla · memoria | 0.0169 · 0.0062 · 0.0131 |
| **Total a tarifa oficial / cargado al tope** | **0.2344 / 0.2781** |
| Por conversación, sin reutilizar respuestas | 0.0021 |

**Corrección de evidencia:** 13 turnos sin llamada conservaban el consumo del turno anterior. El exportador ahora lo quita; el promedio bajó de US$0.00217 a US$0.00210. El origen está en `scripts/luna2923/criterios.mjs` (no reinicia `prov.ultimo`) y sigue pendiente, porque corregirlo cambiaría la huella del paquete examinado.

## 31. Proyecciones

Mes de 30 días, solo OpenAI, a tarifa oficial sin recargo de escritura de caché. Sin WhatsApp, Meta ni el plan base de Supabase.

| Conversaciones al día | 50 | 100 | 300 | 500 | 1,000 |
|---|---|---|---|---|---|
| US$ al mes | 3.15 | 6.31 | 18.92 | 31.54 | 63.08 |

Supone conversaciones de unos 4 mensajes, como las del examen. Con el recargo de caché puede subir cerca de 19 %.

## 32. Rendimiento

Por llamada: mediana 1.35 s, p95 2.10 s, máximo 5.17 s. Por turno: mediana 2.7 s, p95 4.3 s.

## 33. Regresión

Pruebas de Luna 204/204 y base PostgreSQL 17 68/68, después del arreglo. Suite completa del repositorio: 2,217/2,217, el mismo día y antes de instalar el laboratorio.

## 34. Interfaz

`LaboratorioLuna.jsx` solo existe con `npx vite --mode laboratorio`. No está en la web publicada (comprobado en `dist/`).

## 35. Riesgos

1. La nota no habilita el uso con clientes.
2. El supervisor deja sin respuesta mensajes correctos (§25).
3. Promesas de seguimiento sin derivación (§26).
4. El laboratorio comparte la cuenta de OpenAI con producción.
5. Es una sola corrida por conversación: no mide cuánto varía el modelo.
6. El banco local puede diferir del esquema real, como mostró el §15.

## 36. Plan de reversión

```
node scripts/luna2923c/nube.mjs --exportar
node scripts/correr-sql.mjs sql/luna_lab_2923c_revertir.sql
supabase functions delete luna-laboratorio --project-ref zdvxowpuklbypweyqqki
```

## 37. Recomendaciones antes de la 3.1

En `preparacion-etapa-31.md`. En orden: saludos con pendientes, recado al propietario, supervisor con negaciones y montos citados, y reclamo pendiente. Validar con casos **nuevos** además de los 100, para no ajustar el motor al examen.

## 38. Archivos

`sql/luna_lab_2923c*.sql` · `supabase/functions/luna-laboratorio/` · `supabase/functions/_shared/luna2922|luna2923/` · `scripts/luna2923c/` · `tests/luna2923c.test.js` · `docs/evidencias/luna2923c/`.

## 39. Hashes

| Elemento | SHA-256 |
|---|---|
| Huella del paquete = huella del examen | `b92da6e63967da034f9b77ee884f163dbee9be735f82b958c84e9fa4d5dcf18f` |
| `paquete.mjs` | `ba99100ad02706451c3b8f2e7a7692f3cdb155f30096d656bf9ccb5af5bfe528` |
| `index.ts` | `a4aed855d2e98f3279b9465ded827f11e9436fd391fe0ab21e8b02bd3ec0dba0` |
| `luna_lab_2923c.sql` (ya con el arreglo) | `fcaa0de742aa40ff38705f4f4b85436f581154747e202f23310b879c22281568` |

Las huellas de casos y evaluador congelados están en `manifiesto.json`.

## 40. Comandos de auditoría sin pago

```
node scripts/luna2923c/auditar.mjs
node scripts/luna2923c/nube.mjs --estado
node scripts/luna2923c/nube.mjs --verificar-produccion
npx vitest run tests/luna2921.test.js tests/luna2922.test.js tests/luna2923.test.js tests/luna2923c.test.js
```

`auditar.mjs` da 17 PASS y ningún pendiente. Los comandos de `nube.mjs` necesitan el token de administración local.

## 41. Estado de producción

Las funciones que atienden clientes conservan la versión anterior a la instalación: `crm-agente` 47, `hermes-sugerir` 91 y `meta-send-queued` 49 (15 y 16/12), `zernio-webhook` 21 (18/12). No se modificaron secretos, modelo de atención, precios ni existencias.

Aparte de esta etapa, el mismo día y con autorización propia, se publicó la web con el arreglo de cotizaciones de Sales Hub (`sql/sales_hub_cotizacion_items.sql`). No pertenece al laboratorio.

## 42. Componentes publicados

Solo tres: el esquema `luna_lab` con sus funciones, su arreglo de inventario y la función `luna-laboratorio`. Quedan instalados e inactivos, sin tarea programada.

## 43. Confirmación de no contacto

El examen no envió WhatsApp, Instagram ni Messenger, ni creó pedidos, facturas o cotizaciones. La función no tiene acceso a ninguna vía de envío.
