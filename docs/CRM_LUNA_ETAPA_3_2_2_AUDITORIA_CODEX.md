# Luna 3.2.2 — Buscar antes de derivar y aprender de casos reales (informe para Codex)

Fecha: 26/12/2026 · rama `feat/mercancias-filtros` · auditor: `node scripts/luna322/auditar.mjs --sin-gasto` (≈5 s, sin OpenAI, sin envíos, sin escrituras). **No publicado**: producción sigue en 3.2.1.

## 1. Resumen ejecutivo
En el caso real 98d93 Luna no buscó porque el motor no reconocía la pieza. Ahora reconoce la muela, el selector y la horquilla de cambios. Con solo la marca de la moto («TVS»), busca en el inventario de esa marca. Ofrece 004124, 004125 y 004123 con su precio vigente y pregunta solo el modelo. Excluye la horquilla del timón.

Además:
- La foto ya no abre una segunda intervención.
- Las consultas no resueltas dejan una propuesta de aprendizaje deduplicada.
- MR-84 conserva el switch elegido.

GPT-6 Luna aprobó 7 de 9 casos con el criterio congelado; las 2 fallas oficiales son correctas al revisarlas (§8). Costo extra: US$0.0072.

## 2. Causa exacta de las 0 búsquedas
No fue un fallo del buscador ni del registro: el motor nunca llamó al buscador.
1. El diccionario no tenía muela, selector ni horquilla de cambios. «La muera del selector de lo cambio» daba 0 piezas.
2. «MUELA» figura como **modelo** en los metadatos (campo de modelo de algún producto) y por un error de escritura «muera» se leyó como la moto «MUELA».
3. Con solo la marca, el motor pregunta el modelo **sin buscar** (regla 3.1.2-B: la marca del filtro es la del repuesto).

Sin pieza ni línea de cotización, `decision.busquedas` quedó vacío en los 7 turnos (verificado en `luna_prod.decisiones`).

## 3. Causa de la derivación prematura
Sin pieza reconocida, el motor no dio candidatos y GPT siguió la salida segura (derivar). La foto (intención `foto`) no tenía asunto en `POR_INTENCION`: abrió una **segunda** intervención («foto») con su propio aviso, aparte de la de «producto».

## 4. Causa de la ausencia de propuestas
`aprendizajeDe` solo genera propuestas a partir de líneas de cotización (sin pieza no hay líneas), de un modelo no registrado o de una foto. La foto sí generó filas en `luna_prod.aprendizaje`: **3, una por turno, de la misma foto**. El trigger las manda a `luna_conocimiento.imagenes` («Fotos pendientes»: 1 fila, deduplicada por mensaje), no a preguntas. Por eso «Luna me pregunta» quedó en 0.

## 5. Correcciones implementadas
- **Diccionario**: muela (gancho fresa), selector, horquilla de cambios, horquilla del timón, estrella selectora, brazo selector y fresa/tambor de cambios, como piezas **distintas**. Muela y selector se consultan juntos y quedan como opciones por confirmar. «teves» = TVS. Una aparición dentro de otra más larga no cuenta como otra pieza.
- **Búsqueda por marca** (`ctx.exploracion`): con solo la marca, busca cada nombre de la pieza con el filtro de marca de Ventas y con la marca escrita en la descripción. Los candidatos con existencia y precio salen como opciones **por aclarar**: no eligen una, no suman y no confirman compatibilidad. Los modelos que nombran las descripciones arman la pregunta («¿Stryker 125 o Sport 100?»).
- **Sin candidatos**: Luna dice «Busqué … y no me aparece» y nombra lo descartado por ser otra pieza. Distingue no registrado, agotado y consulta fallida.
- **Moto**:
  - «125» conserva marca + cc + pieza, sin asumir Stryker.
  - El modelo que apareció en los candidatos completa la misma moto. Antes no se completaba: `completarMoto` nunca tomaba el modelo.
  - «tipo B» prioriza la (B).
  - Si ya preguntó, solo repregunta cuando el dato nuevo acota los modelos.
- **MR-84**: el nombre genérico («el switch») señala la pieza ya pedida; ya no se abre otra.
- **Intervención única**: `foto`, `audio` e `imagen` van al asunto `producto`.
- **Aprendizaje**:
  - foto solo del mensaje actual;
  - `varios_candidatos` con pregunta anonimizada, candidatos y motivo, incluida la diferencia texto/foto;
  - pieza no reconocida → `producto_no_encontrado` (sin teléfonos, correos ni cédulas; sin precios ni existencias).
- **Registro** en la decisión: `exploracion` (consultas, candidatos, modelos, descartados, resultado), `consultas_inventario` y `sin_busqueda` (motivo cuando no se buscó). Las consultas incluyen el filtro de marca.

## 6. Caso TVS antes / después
| Turno | 3.2.1 (producción, registro real) | 3.2.2 (GPT-6 Luna, laboratorio, sin foto) |
|---|---|---|
| «La muera del selector de lo cambio» | «¿Te refieres a la muela…?» · 0 búsquedas | «¿Te refieres a la muela del selector? … ¿tu TVS es Stryker 125, Sport 100 u otro?» · 3 candidatos |
| «Si» | derivar + aviso | aclarar: pide el modelo |
| (foto) | 2.ª intervención + 2.º aviso | mismo asunto `producto` (determinista; foto no reutilizada) |
| «Pero ustedes tienen la orquillas» | «no tengo confirmación de existencia» | busca la horquilla de cambios: no la hay para TVS; recuerda las muelas y pide el modelo |
| «????» | «Sigo pendiente…» | deriva una vez, con lo buscado |

Derivaciones: en 3.2.1 hubo 4 derivaciones y 2 intervenciones. En la reproducción, 1 derivación al final y 0 antes de buscar: se evitaron 3.

## 7. Productos del inventario real (leídos ahora, solo lectura)
Buscador de Ventas con marca TVS:
- **004123** SELECTOR TVS 125/100 ORIGINAL (existencia 1)
- **004124** MUELA GANCHO FRESA (A) (3)
- **004125** MUELA GANCHO FRESA (B) (3)

**Z38N3102540** HORQUILLA DEL TIMON TVS queda descartada («es otra pieza»).

Fuera del buscador de Ventas aparecen otras fichas («MUELA TVS», «MUELA DE LA TRANSMICION TVS 100/125», «4124»). No se ofrecen porque Ventas no las devuelve.

Los precios salen siempre de la consulta; ninguno está escrito en el código. No se estableció ninguna equivalencia entre A, B y el selector.

## 8. Pruebas selectivas
Resultados de GPT-6 Luna en EX-0177 (casos congelados en `af15d8029` antes de correr; se conserva el primer resultado):

| Caso | Oficial | Revisión |
|---|---|---|
| 01 TVS real (sin foto) | Aprobado | Útil; en el turno 6 contesta por la muela más que por la horquilla (parcial en redacción) |
| 02 muela TVS 125 | Aprobado | — |
| 03 «muera … teves 125» | Aprobado | — |
| 04 horquilla de cambios TVS | **Fallido** | Correcto: «Busqué … no me aparece; la del timón es otra pieza». El criterio no ve la búsqueda porque la vista del laboratorio solo muestra búsquedas con líneas |
| 05 muela tipo B Stryker | Aprobado | 004125 |
| 08 «Te espero / ???? / ¿la tienen?» | Aprobado | Sin inventar, sin «el vendedor dijo» |
| 09 agotado (estrella selectora CG125) | Aprobado | — |
| 10 MR-84 | **Fallido** | Correcto: conserva el switch y dice «**no** está apartado». El criterio congelado toma la negación (el mismo falso positivo de E08 en 3.2.1). En el inventario real el switch aparece agotado |
| 12 inédita (brazo selector CG125) | Aprobado | 02181 |

En determinista: los 9 casos contra el inventario real; el caso 06 (foto ambigua), el 07 (aprendizaje), el 11 (MR-48) y la intervención única en `tests/luna322.test.js` (18/18).

Resumen: **Aprobado 7 · Fallido 2 (correctos al revisar) · Bloqueado 0 · No ejecutado con GPT 3** (06, 07 y 11, deterministas por diseño).

Regresión:
- pruebas Luna: 933/934 (la falla de `luna2923c` «la pantalla pide exactamente las unidades» ya existía antes de 3.2.2);
- 15 compatibilidades críticas: 15/15, 0 falsas;
- comprobaciones de 3.2.1: 51/51.

## 9. Evidencias de consultas y decisiones
- `docs/evidencias/luna322/deterministas.json`: turnos, `exploracion` (4 consultas: muela y selector, con filtro de marca y por descripción), candidatos y moto.
- `gpt_casos.json` y `crudo-casos.json`: lo que devolvió GPT.
- Caso real: `luna_prod.decisiones` de la conversación 98d93, 7 filas, `busquedas: []`.

## 10. Reconocimiento fotográfico
No se reutilizó la foto del cliente: no hay autorización para esa evaluación. Los tres códigos tienen `imagen_url` nulo, así que no hay referencia de catálogo para comparar.

La integración se probó con una interpretación simulada («horquilla de cambios», certeza media). La solicitud del cliente no se reemplaza, se buscan los candidatos y la propuesta registra la diferencia texto/foto.

**No hay prueba fotográfica real en esta etapa.**

## 11. Aprendizaje y deduplicación
`sql/luna_322_preguntas.sql`, probada en BEGIN/ROLLBACK (`docs/evidencias/luna322/sql_preguntas.json`):
- la pregunta rica entra al Centro;
- el mismo caso desde otro mensaje suma `veces = 2`, sin una segunda pregunta;
- la pieza desconocida crea su pregunta;
- sin pregunta propia, usa la genérica;
- crea 0 conocimientos y aprueba 0;
- la reversión deja la función original.

Sin la migración, el código ya genera `varios_candidatos` y `producto_no_encontrado` y el trigger de producción los acepta, con su texto genérico.

## 12. MR-48 y MR-84
- **MR-48**: el clasificador previo da `silencio` en los dos mensajes. No hay motor, búsqueda ni propuesta.
- **MR-84**: corregido en el motor. «¿Me guardas el switch?» ya no abre otro switch y la reserva queda pendiente. Con GPT, se ve en el caso 10 de §8.

## 13. Costos y tiempo
GPT-6 Luna: 42 llamadas nuevas, 0 de caché. US$0.00648 de tarifa y **US$0.00722 conservador** (meta < US$0.05). Presupuesto acumulado US$1.550/2.00, sin modificar. Tiempo ≈ 40 min.

## 14. Estado de producción (leído ahora)
- crm-agente v59 (3.2.1), sin cambios;
- piloto 25 %; conocimiento `activo_en_piloto` con los 8 aprobados;
- ningún cron llama a `luna-seguimiento`;
- auditoría diaria `59 11 * * *`;
- migración 3.2.2 **no aplicada**; luna-laboratorio v26.

## 15. Riesgos pendientes
- Con solo la marca, la búsqueda puede mostrar piezas de varios modelos de esa marca. Es a propósito: siempre como opciones con la pregunta del modelo, nunca como compatibles.
- Las fichas que el buscador de Ventas no devuelve («MUELA TVS») siguen invisibles.
- La vista del laboratorio no muestra las búsquedas sin líneas.
- La foto real queda sin probar.
- Hay que preguntarle al dueño si A, B y el selector son la misma pieza o no.

## 16. Archivos modificados
`supabase/functions/_shared/luna29/{diccionario,intencion,pedido,moto,estado,buscador,motor,respuesta}.mjs`, `luna2922/{intervenciones,orquestador}.mjs`, `luna2924/produccion.mjs`, `luna-laboratorio/paquete.mjs` (regenerado), `scripts/luna32/casos-gpt32.mjs`, `scripts/luna322/*`, `tests/luna322.test.js`, `sql/luna_322_preguntas*.sql`, `docs/evidencias/luna322/*`. Sin cambios en el frontend (sin build).

## 17. Migraciones
`sql/luna_322_preguntas.sql` (redacción de la pregunta y del motivo; misma huella, mismos tipos) y `sql/luna_322_preguntas_revertir.sql`. No se aplicaron.

## 18. Publicar y revertir
1. Aplicar la migración (registrarla en el registro de migraciones).
2. `node scripts/desplegar-funcion.mjs crm-agente` (pasa por el revisor y el candado).
3. Vigilar `decision.exploracion` y `sin_busqueda`.

Para revertir: `git revert` de los commits de 3.2.2, volver a desplegar crm-agente y aplicar `sql/luna_322_preguntas_revertir.sql`.

## 19. Recomendación
**Mantener el 25 %.** Antes, publicar 3.2.2 en ese mismo piloto y observar una semana de conversaciones reales de piezas con solo la marca. Ampliar al 50 % solo si:
- `sin_busqueda` = «pieza no identificada» baja;
- no aparecen candidatos fuera de lugar;
- el dueño responde la pregunta de las muelas A/B.

Comandos para Codex: `node scripts/luna322/auditar.mjs --sin-gasto` · `npx vitest run tests/luna322.test.js` · `node scripts/luna322/deterministas.mjs` · `node scripts/luna322/probar-sql.mjs`.
