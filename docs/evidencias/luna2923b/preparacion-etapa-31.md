# Preparación de la etapa 3.1 — aprendizaje comercial supervisado (NO implementada)

> Sin corrida real todavía no hay evidencia de qué desconoce GPT-6 Luna. Lo siguiente sale del examen simulado y del inventario real de Morla. El diagnóstico se completa con `oportunidades-aprendizaje.json` después del examen D.

## Lo que ya se ve

| Problema | Clase | Evidencia |
|---|---|---|
| No hay registro de despachos ni verificación de pagos: 34 de 106 derivaciones | E. Información que falta en MotoFlow | `derivaciones.json`, referencia C |
| «Pedal de freno trasero» de la Pruss 200 no aparece en el catálogo | B o E, por confirmar con un vendedor | `inventario-morla-simulado.json` |
| «Careta sin foco»: el catálogo no distingue la versión | E | `inventario-morla-simulado.json` |
| 17 mensajes de seguimiento («La necesito hoy», «Paso mañana») se derivan porque el motor no los entiende | A o D: solo se sabrá con el modelo real | `derivaciones.json` |
| Cierre de venta (4), descuento (5), reclamo (13) los atiende una persona | F. Política comercial | `derivaciones.json` |

Clases: A falta de conocimiento · B buscador · C memoria · D modelo · E información que falta · F política comercial · G limitación de una herramienta.

## Arquitectura propuesta

| Pieza | Contenido | Regla |
|---|---|---|
| Banco de conocimiento por empresa | Afirmación, tipo, estado, fuente, quién validó, vigencia | `tenant_id` obligatorio con RLS por `get_user_tenant()` |
| Preguntas pendientes | Lo que registra `aprendizaje.mjs` | Entra como `pendiente_revision` |
| Diccionario local | Expresión dominicana → término del catálogo | Se usa solo validado |
| Compatibilidades | Código, marca, modelo, años, fuente | Nunca a partir de lo que diga un cliente |
| Fotografías | Pieza identificada por una persona | Sin datos personales de la imagen |
| Aprendizaje de vendedores | Propuesta tomada de la respuesta humana | Un administrador la aprueba |
| Historial de correcciones | Versión anterior, nueva, autor, motivo | No se borra; se puede revertir |
| Medición | Mismo examen congelado, más derivaciones evitadas por conocimiento | Si baja la precisión, se revierte |

Flujo: Luna no sabe → registra la pregunta → un vendedor propone → un administrador valida → queda disponible para esa empresa.

## Orden recomendado

1. Completar el examen D y priorizar por frecuencia.
2. Bandeja de preguntas pendientes y diccionario.
3. Compatibilidades validadas.
4. Fotografías.

El registro de despachos y de pagos es aparte: es una función de MotoFlow, no aprendizaje.
