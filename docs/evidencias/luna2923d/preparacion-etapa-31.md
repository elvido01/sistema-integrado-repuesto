# Preparación de la etapa 3.1: centro de aprendizaje supervisado

Este documento es solo una propuesta. En la 2.9.2.3-D y la 2.9.2.4 no se implementó nada de esto.

## 1. Qué hay para aprender hoy

Todo esto queda en revisión humana. Nada se incorpora solo al motor.

| Fuente | Tipo | Cantidad | Dónde |
|---|---|---|---|
| Laboratorio 2.9.2.3-D | expresiones locales | 48 | `docs/evidencias/luna2923d/oportunidades-aprendizaje.json` |
| Laboratorio 2.9.2.3-D | piezas no reconocidas | 18 | ídem |
| Laboratorio 2.9.2.3-D | motos no reconocidas | 19 | ídem |
| Laboratorio 2.9.2.3-D | consultas al supervisor | 2 | ídem |
| Producción 2.9.2.4 | fotos no reconocidas, productos no encontrados | crece con el tráfico | tabla `luna_prod.aprendizaje` (estado `pendiente_revision`) |
| Inéditas EX-0038 | derivaciones faltantes (N01 y N19), aclarar en vez de cotizar (N02, N04, N05, N14) | 7 conversaciones | `examen20-generalizacion.json` |

## 2. Propuesta: centro de aprendizaje supervisado

1. **Bandeja de revisión.** Va dentro del Administrador de IA, solo para el dueño o el administrador de la empresa. Cada elemento muestra:
   - el texto o la foto, sin datos personales;
   - lo que Luna entendió;
   - lo que hizo;
   - una propuesta de corrección (sinónimo, pieza, moto o regla de derivación).
2. **Decisión humana.** Hay tres opciones: aprobar, corregir o descartar. Sin aprobación no cambia nada del motor.
3. **Diccionario por empresa y con versión.** Lo aprobado entra al diccionario de esa empresa (`ambito`: marca, modelo, pieza o expresión) con estado y versión. Se puede desactivar sin borrarlo. Lo de Morla no pasa a otras empresas.
4. **Fotos.** Una foto aprobada queda asociada al producto del catálogo de la empresa. No se entrena ningún modelo; la siguiente foto parecida se compara contra estas referencias.
5. **Re-examen antes de publicar.** Cada lote aprobado corre:
   - la regresión local, sin costo;
   - las 100 y las 20 congeladas, dentro del presupuesto del laboratorio.

   Si alguna nota baja, el lote no se publica.
6. **Registro.** Por cada cambio se guarda quién lo aprobó, cuándo, qué cambió y qué examen lo respaldó, con reversión por lote.
7. **Límites.** Nunca se aprenden precios, existencias, pagos, despachos ni promesas comerciales: eso sigue saliendo del sistema. Tampoco se aprenden datos personales.

## 3. Orden sugerido

1. Primero, tráfico real del motor nuevo en Morla (2.9.2.4), hasta tener un volumen que permita priorizar.
2. Después, la bandeja de solo lectura con lo acumulado.
3. Luego, aprobar y versionar el diccionario.
4. Por último, el re-examen automático por lote y las referencias de fotos.

## 4. Lo que no se debe hacer

- Incorporar expresiones o fotos sin revisión.
- Ajustar el motor a las 20 inéditas: dejarían de servir como medida de generalización.
- Mezclar el aprendizaje de una empresa con el de otra.
