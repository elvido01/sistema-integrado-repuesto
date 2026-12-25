# Luna 3.2.1 — Razonamiento comercial y aplicación del conocimiento (informe para auditoría Codex)

Fecha: 24/12/2026 · rama `feat/mercancias-filtros` · auditor: `node scripts/luna321/auditar.mjs --sin-gasto` (2-3 s, sin OpenAI, sin envíos, sin escrituras).

## 1. Resumen de cambios
- **Motor (determinista, luna29)**: palabras genéricas («led», «china», «alterno», «barato»…) ya no se toman por modelo; corrección «no es platina 100, es la 125»; conceptos bendix, pedal/palanca de cambio, goma/gomita/llanta, kit de plásticos; batería y goma **por medida** no exigen moto; «la goma estribo» no es una goma de rueda.
- **Memoria de artículos**: «olvida/descarta el X», «cambia el delantero por el trasero / el izquierdo no, el derecho», «de esos dos solo uno», «lo demás déjalo igual».
- **Familia aprobada con alcance**: si el cliente nombra la palabra que exige una familia aprobada («centro») junto a la moto de esa familia (Stryker), se busca esa pieza; otra moto o sin conocimiento → no se adivina. Precio, existencia y compatibilidad siguen saliendo del inventario.
- **Supervisor/orquestador**: regla «no calla un asunto abierto» (reclamación, reserva, pago, devolución, garantía, compromiso… no se omiten: se derivan con resumen interno estructurado); intención estabilizada cuando hay una promesa del vendedor abierta o el análisis determinista ve reclamación; «responder» que es solo una pregunta → «aclarar».
- **Intenciones**: reserva «me lo guardas/apartas»; reclamación «mal servicio / nunca me llamaron».
- **Visual**: referencias rotuladas con su descripción **sin colores** (visual-32.4).

## 2. Causas raíz
- **88 → 81 con conocimiento**: el conocimiento no añade tokens (prompt del primer turno idéntico en 100/100). La diferencia es muestreo de GPT: B venía de caché y C eran muestras nuevas. Con el evaluador v2, B 99/1 y C 91/9. Causas reales: omitir con un asunto abierto (64, 71, 87), intención inestable ante promesas del vendedor (62, 65, 87), «responder» donde tocaba aclarar (05). 51, 68 y 95 son falsos positivos del criterio de texto congelado.
- **Derivaciones faltantes**: 64, 71 y 87 no derivaban (asunto abierto). 37 y 38 ocurren con un humano atendiendo (pausa correcta).
- **Inéditas D**: conceptos sin diccionario (bendix, pedal de cambio), medidas que exigían moto, palabras genéricas leídas como modelo, corrección de cc sin repetir la marca.
- **Visual**: con el color del inventario el texto pesaba más que la foto; sin descripción, F22 coincidió con una pieza parecida (falsa).

## 3. Archivos
Motor: `supabase/functions/_shared/luna29/{moto,diccionario,especificaciones,motor,pedido,estado,intencion}.mjs`, `luna2922/{supervisor,orquestador}.mjs`, `luna32/visual.mjs`, `luna-laboratorio/paquete.mjs` (regenerado). Pruebas: `tests/luna321.test.js`. Scripts: `scripts/luna321/` (ineditas321, congelados321.huella.json, seco321, banco-motor, memoria-articulos, criticos, lanzar321, exportar321, estado-produccion, auditar). Ajustes menores: `scripts/luna32/{casos-gpt32,compat200,evaluar32}.mjs`. Evidencias: `docs/evidencias/luna321/`. **Sin cambios en el frontend ni en crm-agente.**

## 4. Fallos antes → después
| Fallo | Antes | Después |
|---|---|---|
| Inéditas D03 D04 D12 D15 D17 D25 D32 D33 D36 D50 | ✗ | ✓ (GPT, EX-0158) |
| D19 «cg 2025» | ✗ | ✗ pendiente |
| Conocimiento 64, 71, 87 (omitía asunto abierto) | ✗ | ✓ |
| Conocimiento 62, 65 (promesa del vendedor) | ✗ | ✓ |
| Conocimiento 05 (responder → aclarar) | ✗ | ✓ (EX-0164) |
| Conocimiento 51, 68, 95 | ✗ | ✗ criterio de texto (comportamiento correcto al revisar) |
| examen100 62 | ✗ | ✓ |
| Stryker V03 «solo el centro, no el completo» | ✗ sin línea | ✓ centro de cloche 005972 RD$569.97 (EX-0163) |
| Pruss P01–P03 | 0/3 congelado | 0/3 congelado, 3/3 revisado (respuestas de caché, no son ejecuciones nuevas) |
| Visual F13 F19 F20 | ✗ | 32.3: ✓ · 32.4: ✗ (piden etiqueta; sin falsas) |
| Visual F22 (control) | ✓ | 32.3: ✗ **falsa** · 32.4: ✓ |

## 5. Pruebas ejecutadas
- **A**: vitest de los 21 archivos Luna: **925/925**; `tests/luna321.test.js` 29/29.
- **B**: los fallos históricos (tabla §4), en seco 10/11 y con GPT.
- **C/E** (`criticos.mjs` → `fase_c_e.json`): **51/51**. Compat 16/16 (15 críticas + 0 falsas), inventario 5/5 contra `public.productos` en solo lectura, aprendizaje 13/13 (revocado, rechazado, pendiente y otra empresa NO se usan; la familia de la Stryker no aplica a CG150), memoria 5/5, los 10 obligatorios 10/10, seguridad 2/2. Memoria de artículos (12 expresiones + base) 13/13.
- compat200 **199/200, 0 falsas**; las 15 críticas 15/15.

## 6. Pruebas omitidas y por qué
Las 2,620 pruebas generales, el examen comercial completo de 100, compat de 200 con GPT, las 50 inéditas y aprendizaje54 completos: prohibidos o innecesarios por el encargo. Solo se corrió lo que tocan los cambios. Sin build porque el frontend no cambió.

## 7. Conversaciones GPT reales (GPT-6 Luna, laboratorio aislado, 0 envíos)
| Examen | Unidades | Resultado oficial |
|---|---|---|
| EX-0155 / EX-0162 piloto | 5 + 5 | 5/5, 5/5 |
| EX-0156 conocimiento100 (fallos) | 11 | 7/11 v2 (+05 en EX-0164 → 8/11) |
| EX-0157 examen100 62 | 1 | 1/1 |
| EX-0158 inéditas D (fallos) | 11 | 10/11 |
| EX-0159 casos32 V03 + Pruss | 4 | 0/4 congelado (todo de caché) |
| EX-0163 casos32 V03 | 1 | 1/1 |
| EX-0160 / EX-0165 visual | 6 / 4 | 4/6 (1 falsa) / 1/4 (0 falsas) |
| **EX-0161 10 inéditas nuevas** (congeladas en 460f170a1 antes de correr) | 10 | **8/10** primer resultado |

E06 («quita la careta») y E08 (compromiso a las 10) fallan el criterio de texto congelado: la respuesta dice «quité la careta» y «no está apartado». Al revisarlas el comportamiento es correcto, pero cuenta el primer resultado: **8/10**.

## 8. Reutilización de caché
Hubo 86 llamadas registradas, 27 de ellas reutilizadas de caché. Seis unidades salieron 100 % de caché (casos32 en EX-0159, F13 y otra en la ronda 2): **no se presentan como ejecuciones nuevas**. Los cambios del motor posteriores a GPT no cambian la clave de caché; los cambios de prompt (visual-32.3/32.4, la redacción con la línea nueva de V03) sí la invalidaron.

## 9. Comparación antes/después (muestra; no se extrapola a las 100)
- Comercial en la muestra de fallos (12): oficial **9/12 = 75 %**; revisado 12/12. No se alcanza ≥ 95 % oficial.
- Inéditas nuevas: **8/10** (meta 9/10, no cumplida oficialmente).
- Compat crítica 15/15 ✓ · derivaciones omitidas en la muestra: 0 ✓ · errores críticos (precio, existencia o compatibilidad inventados): 0 ✓.
- Pruss: congelado 0/3, revisado 3/3 · Stryker ✓ · 8:30 ✓ · «olvida el espejo» ✓.

## 10. Errores pendientes
D19 «cg 2025» (familia CG sin modelo) · visual F13/F19/F20 (con 32.4 piden etiqueta en vez de reconocer: falla segura) · criterios de texto congelados demasiado amplios (51, 68, 95, E06, E08, suma de Pruss).

## 11. Privacidad y aislamiento
Lab sin rutas de envío (0 zernio/graph.facebook en el paquete); fotos y contactos siguen en el clasificador previo; el conocimiento de otra empresa no se usa (prueba C/E); ninguna clave en evidencias.

## 12. Centro de Aprendizaje «Enseñar a Luna»
Ya está completo en `src/components/whatsapp/CentroAprendizajeLuna.jsx`:
- preguntas pendientes con propuesta;
- Enseñar a Luna (marca y modelo, expresiones, compatibilidades);
- fotos privadas con recorte;
- relacionar productos;
- aprobar, rechazar, corregir (versión nueva pendiente), desactivar/obsoleto (revocar);
- historial con reversión, conflictos y «Probar en laboratorio».

En producción quedan 5 preguntas pendientes, **0 conocimientos reales aprobados** y el modo comercial `desactivado`. Lo aprobado persiste en `luna_conocimiento`, pero no se usa en ventas mientras el modo siga desactivado. Se puede publicar por separado, porque el motor vive en crm-agente y no cambia. Límite: «Corregir» solo existe para expresiones y motos; las compatibilidades se rechazan y se vuelven a enseñar. **No se publicó ni se aprobó nada.**

## 13. Costos y tiempo
Gasto extra **US$0.0223** (oficial y conservador; meta < US$0.15). Presupuesto acumulado US$1.388/2.00, sin reinicio. Tiempo ≈ 45 min (19:41 → 20:25); cada corrida GPT reducida, unos 10 min.

## 14. Estado de producción
crm-agente v58 (sin cambios) · piloto 10 % · conocimiento desactivado · seguimientos en simulación (ningún cron llama a luna-seguimiento; el único con «seguimiento» es el CRM viejo `crm-seguimientos-automaticos`) · auditoría diaria `59 11 * * *` intacta · luna-laboratorio v20.

## 15. Riesgos
- La regla «asunto abierto» aumenta las derivaciones, a propósito.
- Con visual-32.4 se reconoce menos: es preferible a una coincidencia falsa.
- La familia aprobada depende de un `exigir` bien escrito por el administrador.

## 16. Publicar y revertir
**No publicar todavía**: dos metas oficiales no se cumplen (comercial y 9/10).
- Para publicar más adelante, primero hacen falta exámenes nuevos congelados. Después se despliega crm-agente con `node scripts/desplegar-funcion.mjs crm-agente`, que pasa por el candado.
- Revertir: `git revert <commit>` y volver a desplegar luna-laboratorio (`node scripts/luna2923c/empaquetar.mjs && node scripts/desplegar-funcion.mjs luna-laboratorio`). La producción no cambió.

## 17. Comandos para Codex
```
node scripts/luna321/auditar.mjs --sin-gasto
npx vitest run tests/luna321.test.js
node scripts/luna321/criticos.mjs
node scripts/luna321/memoria-articulos.mjs
node scripts/luna321/seco321.mjs D03 D04 D12 D15 D17 D19 D25 D32 D33 D36 D50
node scripts/luna32/compat200.mjs --solo-imprimir
```
