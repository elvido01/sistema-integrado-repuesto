# Manual: prueba interna de WhatsApp de Luna

**Para el propietario de Repuestos Morla.**

Esta prueba sirve para comprobar, **con su propio WhatsApp**, que los botones de permiso funcionan de verdad antes de usarlos con clientes.

> **Hoy la prueba está APAGADA.** No se ha enviado ningún mensaje. Solo se hará cuando usted lo autorice por escrito, **después** de la revisión de Codex.

> **Antes de la prueba hay que publicar la corrección 2.8.3-B.3.1.** Codex encontró dos fallos en el control final del laboratorio:
> - aceptaba un cambio de conversación de Zernio;
> - una sesión nueva podía autorizar un mensaje reservado en una sesión anterior.
>
> La B.3.1 los corrige y está probada en un entorno aislado, pero todavía **no está publicada**. Hasta publicarla, la prueba no debe encenderse.
>
> Con la B.3.1, si cambia su número, su conversación o la cuenta de WhatsApp durante la prueba, el sistema bloquea el mensaje y **apaga la prueba**. Para seguir hará falta una autorización nueva.
>
> Detalle técnico: [CRM_LUNA_ETAPA_2_8_3_B31_AUDITORIA_CODEX.md](CRM_LUNA_ETAPA_2_8_3_B31_AUDITORIA_CODEX.md).

Mientras dure la prueba:
- Solo se le escribe a **su número**. A ningún cliente.
- Como máximo, **5 mensajes** en **30 minutos**.
- Si algo falla, **no se reintenta solo**.
- Las ventas, las facturas, el inventario y el piloto de caja de caja1 **no se tocan**.

---

## 1. Lo que usted debe autorizar

1. **Su número de WhatsApp** personal, el que va a usar para la prueba.
2. **Su usuario de MotoFlow** que podrá iniciar la prueba: debe ser administrador de Repuestos Morla.
3. **El permiso para encender la prueba** por un tiempo corto. Por ejemplo: «autorizo la prueba interna por 60 minutos hoy».

Sin estas tres cosas, la prueba no puede arrancar.

## 2. Cómo entregar su número de forma segura

- **No** lo escriba en un archivo, en un correo ni en un mensaje a otras personas.
- Dígalo directamente en la conversación con Claude o con el técnico autorizado, cuando se pida.
- El número se guarda en la **bóveda privada** de Supabase (Vault). No queda en el programa ni en Git ni en los informes.
- En pantalla siempre aparece tapado, así: **\*\*\*-\*\*\*-1234** (solo los últimos 4 dígitos).

## 3. Cómo comprobar que el destinatario es el correcto

1. Abra **Luna → Laboratorio de WhatsApp**.
2. En «Destinatario autorizado» deben aparecer **los últimos 4 dígitos de su número**.
3. Si no coinciden, **no siga** y avise.

## 4. El primer mensaje: lo escribe usted

WhatsApp solo deja que la tienda le escriba si **usted escribió primero** en las últimas 24 horas.

Desde **su WhatsApp autorizado**, escriba al número de Repuestos Morla:

> **Hola, prueba interna MotoFlow**

En el laboratorio, «Ventana de 24 h» debe decir **abierta**.

*(Luna puede contestarle normalmente a ese primer saludo: es un mensaje común.)*

## 5. Abrir el laboratorio e iniciar la sesión

1. En MotoFlow: **WhatsApp → Luna → «Laboratorio de WhatsApp»**.
2. Revise los tres recuadros:
   - **SIMULACIÓN**: no envía nada.
   - **PRUEBA INTERNA**: debe decir **AUTORIZADA (temporal)**.
   - **PRODUCCIÓN COMERCIAL**: **Bloqueada**. Debe seguir así.
3. Pulse **«Iniciar sesión de prueba»**. Verá:
   - **Sesión: abierta**;
   - **usados 0 · restantes 5**;
   - **la hora en que vence** (30 minutos).

## 6. Comprobar los botones

1. Pulse **«Enviar solicitud de prueba»**.
2. En su teléfono llegará **un solo mensaje** que empieza con **«PRUEBA INTERNA MOTOFLOW»**, con tres botones:
   - **Sí, escríbanme**
   - **No, gracias**
   - **Yo les aviso**
3. En el laboratorio, el mensaje debe aparecer como **enviado** con **id confirmado**.

## 7. Comprobar el permiso (botón «Sí»)

1. En su teléfono, pulse **«Sí, escríbanme»**.
2. Pulse **«Actualizar»** en el laboratorio. Debe ver:
   - **Respuesta: si · permiso: vigente · evento verificado**.
3. **Luna NO debe contestarle** a ese botón como si fuera una consulta de piezas.
4. Pulse **«Enviar seguimiento de prueba»**. Llegará **un** mensaje:
   - «PRUEBA INTERNA MOTOFLOW — ¡Saludos! ¿Pudo resolver con la pieza que le cotizamos?…»
5. Actualice: el permiso debe decir **consumido**.
6. Pulse otra vez «Enviar seguimiento de prueba»: **no debe salir nada**. El permiso sirve una sola vez.

## 8. Comprobar una negativa (botón «No»)

1. Pulse **«Enviar solicitud de prueba»** (otra vez).
2. En su teléfono, pulse **«No, gracias»**.
3. «Enviar seguimiento de prueba» debe quedar **sin efecto**: no sale ningún mensaje.

## 9. Comprobar que no se duplica

- Pulse el mismo botón dos veces en su teléfono: el laboratorio lo registra **una sola vez**.
- Revise en su WhatsApp que llegó **un mensaje por cada envío**, nunca dos iguales.

## 10. Cerrar la sesión

1. Pulse **«Cerrar sesión ahora»**.
2. Verifique en el laboratorio:
   - **Sesión: cerrada**;
   - ningún mensaje «reservado» (en cola);
   - el permiso que no se usó queda **cancelado**.
3. Si pulsa un botón viejo en su teléfono después de cerrar, **no pasa nada**.

La sesión se cierra sola a los 30 minutos o al llegar a 5 mensajes.

## 11. Pausa inmediata (emergencia)

Hay dos formas:
- En el laboratorio, pulse **«Cerrar sesión ahora»**.
- O pida apagar la prueba interna por completo. Es una sola instrucción en la base:
  `select luna_privada.b3_desactivar('00000000-0000-0000-0000-000000000001', 'emergencia');`

Cualquiera de las dos deja de enviar al momento.

## 12. Cómo comprobar los resultados

En el laboratorio:
- **Historial de mensajes**: qué se envió, si el id quedó confirmado y qué resultado tuvo.
- **Historial de eventos**: cada botón recibido y si se aceptó o se rechazó (y por qué).

Además, el técnico puede correr la verificación de solo lectura:
`node scripts/luna283b23/estado-produccion.mjs despues`

---

## Lista de aceptación (marque cada punto)

- [ ] Recibí un solo mensaje.
- [ ] Los botones aparecen correctamente.
- [ ] El botón positivo registra el permiso.
- [ ] El botón negativo bloquea el seguimiento.
- [ ] Luna no responde al botón como si fuera una consulta.
- [ ] No se generan mensajes duplicados.
- [ ] El seguimiento utiliza un solo permiso.
- [ ] La sesión queda cerrada.
- [ ] Ningún cliente fue contactado.

Si **todas** están marcadas, la integración real con su WhatsApp quedó verificada.

Encender el envío a **clientes** es otra decisión aparte, que necesita su autorización expresa.
