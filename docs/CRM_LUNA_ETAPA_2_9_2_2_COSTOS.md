# Luna 2.9.2.2 — Costos y tokens con GPT-6 Luna como agente principal

**Etiquetas.** **MEDIDO**: sale de una ejecución real. **ESTIMADO**: es un cálculo. **TARIFA**: es el precio oficial registrado. No se hizo ninguna llamada de pago en esta etapa.

## 1. Tarifa

| Modelo | Entrada | Entrada en caché | Salida | Fuente |
|---|---|---|---|---|
| `gpt-6-luna` | US$0.10 por millón | US$0.01 por millón | US$0.50 por millón | TARIFA registrada en [CRM_LUNA_ETAPA_3_0_COSTOS.md](CRM_LUNA_ETAPA_3_0_COSTOS.md), consultada el 18/12/2026 en la página oficial. **Debe volver a verificarse antes de autorizar la modalidad D** |

## 2. Lo que gasta hoy el agente publicado (MEDIDO)

Fuente: lote 2.6.3 de 200 casos ([examen-200.json](evidencias/luna2912/examen-200.json)).

- 7,572 tokens de entrada por caso, de los que **95.3 % van en caché**.
- 96 tokens de salida por caso.
- 3.16 llamadas por caso.
- **≈US$0.000156 por caso.**

## 3. La nueva arquitectura por turno (ESTIMADO)

La estimación usa el tamaño **real** de la ficha y de las evidencias en las 417 respuestas simuladas del examen ([examen100-simulado.json](evidencias/luna2922/examen100-simulado.json)):

| Concepto | Estimación |
|---|---|
| Llamadas por turno | ≈1.95 (interpretar + redactar; 0 en duplicados, pausas y validaciones; +1 si el supervisor pide regenerar) |
| Tokens de entrada / salida por turno | ≈2,338 / ≈166 |
| Costo por turno sin caché | **≈US$0.00032** |
| Costo por turno con 50 % de caché (prompt permanente y ficha repetida) | ≈US$0.00022 |
| Costo por conversación (4.17 turnos) | ≈US$0.0013 sin caché · ≈US$0.0009 con caché |

**Cómo se reparte** (estimado, por turno sin caché):

| Componente | Costo | Detalle |
|---|---|---|
| Interpretación | ≈US$0.00013 | Prompt permanente (≈650 tokens) + ficha (≈1,100) |
| Redacción | ≈US$0.00017 | Prompt + ficha + evidencias + salida |
| Supervisión | US$0 | Determinista. La regeneración ocurre en <1 % de los turnos del examen: 2 de 417 |
| Memoria | US$0 | Detector determinista. Su costo en la base es despreciable |
| Visión | ≈US$0.00026 por foto (MEDIDO en 2.4) | Se **reutiliza** la interpretación: no se paga dos veces por la misma foto |
| Consultas a Supabase | Sin costo por consulta (plan Pro) | ≈3 por turno en el examen (1,256 en 417 turnos, en su mayoría el buscador de Ventas) |

## 4. Proyección por volumen (ESTIMADO)

Supuestos: 4.17 turnos por conversación; 20 % de las conversaciones con una foto (US$0.00026 cada una).

| Conversaciones por día | Sin caché, por día / mes | Con 50 % de caché, por día / mes | Publicado (MEDIDO), por día / mes |
|---|---|---|---|
| 100 | US$0.14 / US$4.12 | US$0.09 / **US$2.80** | US$0.07 / US$2.10 |
| 500 | US$0.69 / US$20.60 | US$0.47 / **US$14.01** | US$0.35 / US$10.52 |
| 1,000 | US$1.37 / US$41.19 | US$0.93 / **US$28.03** | US$0.70 / US$21.05 |
| 5,000 | US$6.87 / US$205.96 | US$4.67 / **US$140.15** | US$3.51 / US$105.23 |

**Lectura:** con caché, la nueva arquitectura cuesta **≈1.3 veces** lo publicado. Lo publicado aprovecha un 95 % de caché que la nueva todavía no tiene medido. A cambio, deja de mandar plantillas sin contexto.

## 5. Controles de gasto (implementados)

- Ficha compacta en vez del historial completo.
- Fragmentos selectivos.
- Herramientas con respuestas recortadas (8 candidatos como máximo).
- Caché por turno.
- 12 herramientas por turno como máximo.
- 1 regeneración como máximo.
- Presupuesto por conversación: 60 llamadas o US$0.05; al agotarse, **se deriva sin inventar**.
- Presupuesto diario por empresa (`luna2922_config.presupuesto_usd_dia`, US$0.50 por defecto): al agotarse se mantiene la versión vigente.
- Supervisión determinista y reutilización visual.
- Sin catálogo completo.
- Registro de consumo en `luna_decisiones` (borrador).

## 6. Examen con GPT-6 Luna real (modalidad D)

`node scripts/luna2922/examen100.mjs --real-gpt6` solo imprime el costo; no llama a nada.

- **Estimado:** ≈**US$0.14** = 417 turnos × (≈2,400 de entrada y ≈170 de salida).
- **Con regeneraciones y salidas más largas:** hasta ≈**US$0.22**.
- **Requisitos para ejecutarlo:** `--autorizo-pago`, `LUNA_2922_EXAMEN_REAL=si` y la clave, más la **autorización expresa del propietario**.
