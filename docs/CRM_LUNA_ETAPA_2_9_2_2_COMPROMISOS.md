# Luna 2.9.2.2 — Memoria persistente de compromisos comerciales

Código: [compromisos.mjs](../supabase/functions/_shared/luna2922/compromisos.mjs) y [tiempo.mjs](../supabase/functions/_shared/luna2922/tiempo.mjs). Base de datos (borrador, **no aplicado**): [sql/luna_2922_compromisos_borrador.sql](../sql/luna_2922_compromisos_borrador.sql).

Pruebas:
- `node scripts/luna2922/probar-compromisos.mjs`: **35/35**.
- Pruebas de la base: **22/22** en PostgreSQL aislado.

## 1. Por qué una entidad nueva

| Tabla existente | Por qué no sirve |
|---|---|
| `public.compromisos` | Son **pagos de la empresa** (nombre, monto, forma de pago, recurrente) |
| `public.promesas_clientes` | 0 filas; sin conversación, hora, evidencia, versión ni historial. Queda enlazable (`promesa_cliente_id`) |

Entidad nueva: `luna_compromisos_comerciales`, con su historial `luna_compromisos_historial`.

## 2. Campos

| Grupo | Campos |
|---|---|
| Identidad | `id`, `tenant_id`, `conversation_id`, `cliente_id` (solo verificado), `canal` |
| Qué es | `tipo_compromiso`, `clase`, `descripcion` |
| Quién | `responsable_tipo`, `responsable_usuario_id` |
| Origen | `fuente_mensaje_id`, `fecha_compromiso` (fecha **original** del mensaje) |
| Cuándo | `fecha_prevista`, `hora_prevista`, `zona_horaria`, `fecha_aproximada`, `hora_inferida`, `certeza`, `condicion` |
| Estado | `estado`, `prioridad`, `confianza`, `origen` (detectado o confirmado por una persona), `requiere_revision` |
| Vínculos | `producto_id`, `cotizacion_id`, `pedido_id`, `factura_id`, `despacho_id`, `promesa_cliente_id` |
| Control | `evidencia` (sin datos personales), `idempotencia`, `sustituye_a`, `creado_en`, `actualizado_en`, `cumplido_en`, `cancelado_en`, `motivo_cierre`, `version` |

**Tipos:** despacho, enviar_recibo, enviar_factura, enviar_cotizacion, consultar_suplidor, averiguar, avisar_llegada, llamar, reserva, pieza_pendiente, llegada_mercancia, retiro e intencion_compra.

## 3. Estados

detectado · propuesto · confirmado · pendiente · en_proceso · próximo a vencer (menos de 2 h) · vencido (pide revisión) · cumplido · cancelado · sustituido · en disputa · pendiente de verificación.

**Reglas que no se relajan:**
- **Nunca** se pasa a «cumplido» por la fecha. Solo lo hacen una persona o una declaración explícita («ya se lo enviamos»), y en ese caso queda `verificacion_cumplimiento`.
- La intención de compra queda «detectado», con prioridad baja: no es una compra.
- Un mensaje ambiguo queda «detectado» o con certeza «ambigua», nunca «confirmado».
- La reserva prometida en el chat queda «pendiente de verificación»: no es una reserva del sistema.

## 4. Clases (A–I)

| Clase | Significado | Estado inicial |
|---|---|---|
| A · promesa_vendedor | «Mañana te lo envío» | pendiente |
| B · solicitud_cliente | «Me mandan el recibo» | pendiente (responsable: tienda) |
| C · intencion_cliente | «Mañana paso a buscarlo», «me lo llevo» | detectado |
| D · estimacion_llegada | «El millero llega en enero» | pendiente de verificación |
| E · reserva_sistema | Solo con un registro del sistema (no existe hoy) | — |
| F · historica | Información pasada | — |
| G · cancelado | «Ya no lo envíes» | cancela el abierto que corresponde |
| H · sustituido | Nueva fecha u hora del mismo tipo | el anterior pasa a sustituido y se anota la contradicción |
| I · pendiente_verificar | Afirmación sin respaldo | pendiente de verificación |

## 5. Detección: las 15 frases del encargo

Todas se detectan con su tipo, su clase y su fecha. Mensaje de referencia: viernes 18/12, 5:38 p. m.

| Frase | Tipo · clase | Fecha prevista |
|---|---|---|
| Mañana te lo envío | despacho · A | 19/12 |
| Alrededor de las 8:30 sale tu pedido | despacho · A | 19/12 08:30 (aprox., inferida; la hora ya pasó hoy) |
| Te voy a mandar el recibo | enviar_recibo · A | sin fecha |
| Cuando llegue el suplidor te aviso | avisar_llegada · A | condición «cuando llegue el suplidor» |
| Déjame investigar con otro distribuidor | consultar_suplidor · A | sin fecha |
| Te tengo pendiente el caliper | pieza_pendiente · A | sin fecha |
| Te voy a preparar la cotización | enviar_cotizacion · A | sin fecha |
| Te envío la factura en un momento | enviar_factura · A | hoy, certeza ambigua |
| Te guardamos esa pieza hasta mañana | reserva · A | pendiente de verificación |
| El millero llega en enero | llegada_mercancia · D | 01/01/2027 (ambigua, mes) |
| Voy a consultar si lo conseguimos | consultar_suplidor · A | sin fecha |
| Mañana paso a buscarlo (cliente) | retiro · C | 19/12 |
| Te llamo cuando llegue | llamar · A | condición |
| Después del mediodía hacemos el despacho | despacho · A | hoy, después del mediodía (aprox.) |
| El lunes me llega la mercancía | llegada_mercancia · D | 21/12 |

**Hechos que se registran:**
- comprobante recibido (una foto después de pedir la cuenta, o «baucher» o «transferí»);
- datos de envío entregados (después de que se piden);
- precio informado por una persona;
- pago declarado por la tienda, sin respaldo contable;
- contradicciones.

## 6. Fechas y horas (America/Santo_Domingo)

- **Se resuelven una sola vez**, contra la fecha **original** del mensaje. «Mañana» no se recalcula al leer la memoria.
- **Cubren:** hoy, mañana (y «en la mañana» como franja), pasado mañana, días de la semana (la próxima ocurrencia), «el 2 de enero», «en enero», la próxima semana, horas con o sin a. m. y p. m., «alrededor de», franjas (temprano, después del mediodía, en la tarde o la noche) y condiciones (cuando llegue o pase…).
- **Ambiguo se queda ambiguo:** «ahorita», «en un ratico», «más tarde» y «en un momento» no tienen hora.
- **Verificado:** cambio de día, semana, mes y año, fines de semana, horas ambiguas, «el martes en la mañana», compromisos sin fecha, fecha modificada, vencidos y conversaciones retomadas días después.
- **Vencimiento:**
  - hora exacta + 30 min;
  - hora aproximada o inferida + 90 min;
  - franja de mañana: 12:00;
  - solo el día: 23:59;
  - mes: el primer día del mes siguiente.

  Vencido = `requiere_revision`.

## 7. Seguridad en la base (borrador)

- **RLS:** los miembros ven solo su empresa activa; las decisiones solo las ven los administradores.
- **Escritura** únicamente por funciones:
  - `registrar` (servidor): idempotente y fuera de orden → sustituido;
  - `cambiar_estado` (personas): versión optimista; cancelar o disputar solo un administrador;
  - `vencer` (reloj);
  - `guardar_decision` (servidor);
  - `purgar` (retención mínima de 30 días).
- **Evidencia** con datos personales enmascarados en la base (`luna2922_sin_datos_personales`).
- **Probado:**
  - aislamiento entre empresas y cambio de empresa activa;
  - vendedor, administrador y anónimo;
  - duplicados, fuera de orden y correcciones simultáneas;
  - reaplicar con datos, reversión y reinstalación.

## 8. Panel

«COMPROMISOS COMERCIALES DE LUNA» ([CompromisosLuna.jsx](../src/components/whatsapp/CompromisosLuna.jsx)), en simulación. Ver el informe §13.
