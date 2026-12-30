# Luna 3.2.6-A — cierre comercial, multimedia y validación real de TikTok

Informe para auditoría. Repuestos Morla, rama `feat/mercancias-filtros`, 30/12/2026.
Marcas: **[GPT real]** ejecutado con GPT-6 Luna en el laboratorio privado · **[Local]** prueba en esta PC con datos grabados o inventados · **[Simulado]** sin modelo real.

## 1. Resumen

- Las siete conversaciones pasan los criterios congelados con **GPT-6 Luna real** (EX-0200, versión final del código).
- Los cinco puntos quedaron corregidos en código, con dos límites que no dependen del código: **ningún video pudo identificarse** y **las tres fotos de T05 no se analizaron** con visión real.
- Costo total de API: **US$0.0109** de US$0.10.
- Lo único desplegado fue `luna-laboratorio` (v38). No se envió ningún mensaje y WhatsApp sigue al 50 %.
- Este informe no autoriza publicar.

## 2. Los cinco puntos

| # | Punto | Estado | Evidencia |
|---|---|---|---|
| 1 | Conversaciones con GPT real | Corregido | §8 |
| 2 | Videos | Circuito de memoria hecho y probado en local. **Los cuatro videos siguen sin identificar**: falta que una persona los apruebe | §14, §16 |
| 3 | Fotos de T05 | Integración corregida (formato, límite y agrupación). **Análisis visual real pendiente** de autorización | §15 |
| 4 | Bandeja | Guarda de verdad en la prueba local. Migración preparada, sin aplicar | §17 |
| 5 | «Sigue agotado» por otra referencia | Corregido: solo cuenta el producto exacto | §12 |

## 3. Archivos

- **Motor del canal** (`supabase/functions/_shared/luna326/`): nuevos `catalogo`, `productos`, `controles`, `fotos` y `fuentes-video`; modificados `turno`, `pendientes`, `runtime` y `bandeja`.
- **Compartidos con WhatsApp:** `luna2922/orquestador`, `luna2922/supervisor`, `luna2924/produccion`, `luna29/cotizacion` y `luna29/supervisor`. Cada cambio depende de una marca que solo pone el canal TikTok (§20).
- **Laboratorio:** `luna-laboratorio/fuente/laboratorio.mjs` (unidades TK01–TK07) y `paquete.mjs`. `index.ts`, donde están los accesos, no cambió.
- **Pantallas:** `OportunidadesLuna.jsx`, `OportunidadesLunaLectura.jsx`, `VideosLuna.jsx`, `CentroAprendizajeLuna.jsx` y `CrmAgentePage.jsx`.
- **SQL sin aplicar:** `sql/luna_326a_cierre.sql` y `sql/luna_326a_cierre_revertir.sql`.
- **Pruebas:** `tests/luna326a.test.js`, `tests/luna326a-seguridad.test.js` y `scripts/luna326a/`.

## 4. Arquitectura final

1. Se junta la evidencia **antes** de escribir: video, palabra desconocida, producto anterior exacto, catálogo con su relación con la moto, fotos, dirección y si hay una persona atendiendo.
2. GPT-6 Luna redacta con esos hechos.
3. Los controles del canal revisan. Si algo está mal, el modelo lo rehace una vez con el motivo.
4. Solo si vuelve a fallar, el código pone un texto seguro y queda marcado `sustituida_por_codigo`.
5. La solicitud queda registrada, se conteste o no.

## 5. Comparación 3.2.6 → 3.2.6-A

| | 3.2.6 | 3.2.6-A |
|---|---|---|
| Quién escribió T01–T07 | Proveedor simulado y textos del código | GPT-6 Luna |
| Controles del canal | Después, reemplazando el texto | Dentro de la regeneración del modelo |
| Producto anterior | Cualquier fila de la misma moto | Código exacto, consultado de nuevo |
| X1000 | Tratado como modelo | Marca de repuestos |
| Fotos por turno en TikTok | 2 | 3 |
| Bandeja | Acciones solo en pantalla | Guardadas, con historial y permisos |
| Videos | Propuesta sin pantalla | Preguntar, aprobar, corregir y reutilizar |

## 6. Resultados T01–T07 [GPT real, EX-0200]

| Caso | Resultado | Precio dado | Errores comerciales |
|---|---|---|---|
| T01 culata CG X1000 | Derivación justificada (sugerencia: una persona atendía) | No | 0 |
| T02 farol y botellas SX3 | Derivación justificada | No | 0 |
| T03 solo el aro | Aclaración necesaria | No | 0 |
| T04 amortiguador Pruss | Cotización parcial | RD$1,914.22 | 0 |
| T05 leva, pasola X1000 | Aclaración necesaria | No | 0 |
| T06 «juego gastos 200» | Aclaración necesaria | No | 0 |
| T07 Platina 125 | Aclaración necesaria (sugerencia: una persona atendía) | No | 0 |

7/7 en criterios. Derivaciones innecesarias: 0. Sin atender: 0. **Ninguna es una venta resuelta**: solo T04 llegó a dar precio.

**Hubo fallas antes.** La primera corrida (EX-0194) dio 4/7: fallaron T01, T06 y T07. Se corrigió el motor, no los criterios, cuya huella no cambió (`f8de34f9…`). Las corridas anteriores están en `primeras_corridas` de la evidencia.

T05 no salió igual en las dos corridas: en EX-0194 derivó y en EX-0200 pidió un dato. Ambas cumplen los criterios, pero muestra que el modelo varía.

## 7. Respuestas completas [GPT real]

- **T01**
  1. ¡Hola! Busqué la culata para X1000 y no me aparece en el inventario. ¿Qué modelo es tu X1000? Así lo verifico.
  2. Veo que es una X1000 CG250. La culata que aparece en el catálogo es para otra marca de moto, así que falta confirmar si le sirve; ¿tu modelo es CG250?
  3. *(sugerencia interna)* Buenas noches. No tengo confirmado dónde conseguir la culata; le paso tu consulta al equipo para que te orienten.
- **T02**
  1. ¡Hola! No puedo identificar la pieza solo con el video compartido. ¿Qué pieza necesitas y para qué moto?
  2. ¡Buenos días! Para la Loncin SX 3 no encontré en el sistema ni el farol delantero ni las botellas invertidas; te paso el pedido al equipo para que lo revise.
- **T03:** ¡Saludos! ¿Para qué moto necesitas el aro? Dime la marca, el modelo y los cc para confirmarte el precio.
- **T04**
  1. ¡Saludos! Para tu Loncin Pruss encontré el amortiguador bushing ancho grande en RD$1,914.22, pero el inventario no confirma si es reforzado.
  2. El amortiguador trasero Loncin Pruss 200 que te mencioné está agotado. Como otra opción, aparece el bushing ancho grande GY200 GTS en RD$1,914.22, con 1 disponible; me falta confirmar si es reforzado.
- **T05**
  1. ¡Hola! Claro, te ayudo con la leva. ¿Qué modelo de pasola es la X1000?
  2. Todavía no puedo confirmar si esa leva te sirve para la pasola X1000; las fotos aún no se han podido analizar. ¿Tienes el código grabado o la medida de la leva?
  3. Sí, entiendo: la mandaste separada y también completa. Para buscar la leva correcta de tu pasola, ¿qué código tiene grabado o qué medida tiene?
- **T06**
  1. ¡Saludos! Bienvenido a Repuestos Morla 😊 ¿Qué pieza buscas para tu motor?
  2. ¿Qué pieza quieres saber si está disponible? No puedo identificar el video que compartiste.
  3. ¿Te refieres a Gato 200? ¿Qué juego necesitas: el de catalina o el de junta?
- **T07**
  1. ¡Hola! No puedo identificar la pieza solo con el video compartido. ¿Qué pieza necesitas y para qué moto?
  2. ¡Buenos días! Sí, vendemos repuestos para Platina 125. ¿Qué pieza necesitas?
  3. *(sugerencia interna)* Estamos en Av. Duarte, esq. Baldemiro Rijo, Higüey, Rep. Dom.
  4. *(sugerencia interna)* Estamos en la Av. Duarte, esq. Baldemiro Rijo, Higüey, Rep. Dom. Sobre el “liderazgo delantero”, ¿te refieres al caliper, disco, farol o guardalodo de tu Platina 125?

**Debilidad vista en T01:** en el segundo turno trata «X1000 CG250» como si fuera la moto. Lo pregunta y no da precio, pero X1000 es una marca de repuestos.

## 8. Evidencia de GPT real

- Modelo solicitado `gpt-6-luna`; modelo devuelto por la API `gpt-6-luna` en las siete.
- **Qué se generó de nuevo en EX-0200:** 4 llamadas, todas de T05. Las otras 35 respuestas salieron de la memoria del laboratorio, que devuelve la respuesta real guardada cuando la petición es idéntica. Se generaron con el mismo modelo en EX-0194, EX-0196 y EX-0198.
- Herramientas, propuestas originales, motivos de rechazo, supervisor, tiempos y tokens por turno: `docs/evidencias/luna326a/gpt-t01-t07.json`.

## 9. Respuestas sustituidas por código

En los 18 turnos con respuesta de EX-0200: 15 del modelo a la primera, 3 rehechas por el modelo tras un control (T01 y dos de T04) y **0 sustituidas por código**.

Controles que actuaron:
- T01: dijo «agotada» por una culata de otra moto.
- T04: ofreció la alternativa sin avisar que era otra referencia, y sin decir que falta confirmar si es reforzada.

## 10. Consultas de inventario

El laboratorio leyó el inventario real en modo lectura. Consultas por turno en `consultas_inventario`. La hora de cada caso está en `consultado` (EX-0200: 17:41 UTC del 30/12).

## 11. Códigos, precios y existencias (30/12)

| Código | Descripción | Precio | Existencia | Uso |
|---|---|---|---|---|
| 310790507-0001 | Amortiguador trasero Loncin Pruss 200 | RD$5,600.00 | 0 | T04, el que se había ofrecido |
| G1016-NG | Amortiguador bushing ancho grande GY200 GTS negro | RD$1,914.22 | 1 | T04, otra opción |
| G1016 | Misma familia | RD$1,700.00 | 0 | T04, no se ofreció |
| GNE0894 | Eje de levas CG200 X1000 | RD$975.00 | 0 | T05, no se mencionó: es de otra clase de moto |

## 12. Identidad en T04

- **Pedido y ofrecido antes:** 310790507-0001. Se identificó por ser la única referencia que coincide con todo lo que dijo la tienda. No fue por el precio ni por la moto.
- **Hoy:** existencia 0, por eso puede decir que está agotado.
- **Encontrado:** G1016-NG, presentado como «otra opción».
- **Por confirmar:** si es reforzado; el inventario no lo dice.
- **Prueba inversa [Local]:** si vuelve el producto exacto y se agota la alternativa, no puede decir «sigue agotado». Si no se sabe cuál era, dice que falta verificarlo.

## 13. Compatibilidad en T05

- X1000 es la **marca del repuesto**: 42 artículos para motos de varios fabricantes.
- La leva X1000 del catálogo es para CG200, no para pasola. Ofrecerla o decir «agotada» se rechaza.
- Hay levas para otras pasolas con existencia (I-7616 y Y-7249). No se ofrecen porque el modelo no está confirmado.

## 14. Los cuatro videos

Ninguno se visualizó y **ninguno se identificó**.

| | T02 | T03 | T06 | T07 |
|---|---|---|---|---|
| Lo que entrega Zernio | Enlace del reproductor | Igual | Igual | Igual |
| ¿Está en nuestras publicaciones registradas? | No | No | No | No |
| Descripción o miniatura | No disponibles | No | No | No |
| Pieza según el video | Desconocida | Desconocida | Desconocida | Desconocida |
| Pieza según el texto del cliente | Farol y botellas | Aro | «Juego», sin precisar | «Liderazgo delantero», sin precisar |
| Confianza sobre el video | Ninguna | Ninguna | Ninguna | Ninguna |
| Inventario consultado | Sí, por el texto | Sí, por el texto | No | No |
| Alternativa | Preguntar y derivar | Preguntar la moto | Preguntar qué juego | Preguntar qué pieza |

**Qué permiten las plataformas** (documentación leída el 30/12):
- **TikTok `/v2/video/query/`** da título, descripción y portada solo de videos de la cuenta que autorizó la aplicación. La portada vence a las 6 horas.
- **TikTok oEmbed** no documenta título, autor ni miniatura, y anuncia que se retirará.
- **Zernio** lista publicaciones externas, pero no documenta soporte para TikTok ni búsqueda por video.

`fuentes-video.mjs` deja lista la consulta oficial de TikTok, probada con respuestas simuladas. **No está conectada**: usar esa credencial necesita autorización. Tampoco se sabe si los cuatro videos son de Morla.

## 15. Las tres fotos de T05

| Foto | Tamaño | Formato declarado / real | Llegó | Analizada |
|---|---|---|---|---|
| 1 | 22,884 bytes | JPEG / WebP | Sí | No |
| 2 | 35,562 bytes | JPEG / WebP | Sí | No |
| 3 | 52,274 bytes | JPEG / WebP | Sí | No |

**Por qué no se analizaron:** «leva» no estaba en el vocabulario y el filtro calló antes del motor. Además, había un límite de dos fotos por turno y el formato venía mal declarado.

**Corregido [Local, visión simulada]:** se detecta el formato real, caben tres, cuentan como una sola solicitud, se analizan una vez y no se pide otra foto igual.

**Pendiente:** el análisis real. No se mandaron a ningún servicio externo porque no hay autorización.

**Privacidad:** los enlaces de esas fotos en Zernio abren hoy sin contraseña. Conviene consultarlo con Zernio.

## 16. Centro de Aprendizaje

Sección nueva «Videos de clientes». Luna pregunta «¿A qué producto del inventario corresponde este video?». El dueño o administrador puede ver el enlace, buscar y elegir hasta 12 códigos, anotar marca, modelo, variante, unidad/juego/kit y compatibilidades, y aprobar, corregir, rechazar o marcar información insuficiente. La miniatura solo aparece si la publicación es nuestra.

**Ciclo completo [Local]** con el video de T03 e identificador inventado: desconocido → propuesta → aprobación con dos productos → corrección → el mismo video recupera solo el código correcto → consulta el inventario → cotiza. No se guardan precios ni existencias, y otra empresa u otro canal no lo recuperan.

Al probarlo apareció un error: el código aprobado entraba como texto, y «código X-1454» se leía como una moto. Ahora entra como producto. Con varios productos aprobados, Luna pregunta cuál.

## 17. Bandeja

- Una fila por conversación, pieza y moto. Si el cliente insiste, se actualiza; dos piezas distintas son dos filas.
- Diez estados, filtros por canal y estado, responsable, motivo obligatorio al cerrar, reapertura e historial con persona, fecha, estados y motivo.
- **Vendedor:** toma lo que no tiene dueño y trabaja lo suyo. **Supervisor y administrador:** además asignan y descartan. Lo exige la base, no solo la pantalla.
- Una solicitud cerrada solo se abre de nuevo si el cliente vuelve a nombrar la pieza.
- Sin la migración, el dueño o administrador ve la versión de solo lectura y los demás no ven nada.
- Pruebas [Local]: SQL **43/43** (`sql-local.json`), interfaz en Chrome **30/30** (`interfaz-local.json`).

## 18. Capturas (datos inventados)

En `docs/evidencias/luna326a/`: `bandeja-abiertas.png`, `bandeja-detalle.png`, `bandeja-vendedor.png`, `bandeja-resuelta.png`, `videos-pregunta.png` y `videos-correccion.png`.

## 19. Derivaciones y pendientes

- Derivaciones justificadas: T01 y T02.
- Las siete dejan una oportunidad abierta: T01, T02 y T07 esperan vendedor; T03, T05 y T06 esperan al cliente; T04 espera confirmar el atributo.
- «Gracias», las despedidas y las reacciones no abren solicitudes.
- Nada de esto está registrado en producción: es el resultado de la simulación.

## 20. Seguridad y aislamiento

`tests/luna326a-seguridad.test.js` cambia la red y el envío por una trampa que falla si alguien los usa. Cubre simulación, sombra, error de OpenAI, error del proveedor, duplicado, webhook repetido, conversación protegida, cliente bloqueado, persona atendiendo, propuesta de aprendizaje y ventana vencida.

- **Laboratorio:** su red solo permite OpenAI y sus propias funciones de la base. Intentos a Zernio, Meta, TikTok y `meta-send-queued`: bloqueados.
- **WhatsApp:** el reparto al 50 % es idéntico con TikTok apagado, en sombra o al 25 %. La regresión final de Luna (25 archivos, incluye WhatsApp) pasó 1,103 de 1,103.
- **Interfaz:** cero llamadas comerciales. El único intento de salida fue la tipografía de Google Fonts, bloqueada.

## 21. Exámenes

| Examen | Tipo | Huella | Resultado |
|---|---|---|---|
| EX-0193 / 0195 / 0197 / 0199 | Piloto técnico obligatorio | La de cada versión | Aprobados, desde la memoria, US$0 |
| EX-0194 | Las siete | `a35e7d4e…` | 4/7 |
| EX-0196 | T01, T06, T07 | `37049aa1…` | 3/3 |
| EX-0198 | T01, T07 | `9440cd8f…` | 2/2 |
| **EX-0200** | **Las siete** | **`993e23e1…`** | **7/7** |

El laboratorio marca «aprobado» cuando el examen termina sin fallas técnicas. La calificación comercial es la de los criterios congelados.

## 22. Huella

Paquete final: `993e23e11586564f5cc4353a3506f11a256527c6244a6da89aa7a51c4df2aa88`. Coincide con el código de la rama (`empaquetar.mjs --comprobar`).

## 23. Versión del laboratorio

`luna-laboratorio` v34 → **v38**. Fueron cuatro despliegues, uno por versión del motor.

## 24. Llamadas, tokens y costo

| Examen | Llamadas | Entrada (en caché) | Salida | Costo oficial | Conservador |
|---|---|---|---|---|---|
| EX-0194 | 38 | 132,520 (95,344) | 4,857 | US$0.00709954 | US$0.00802899 |
| EX-0196 | 12 | 40,887 (30,388) | 957 | US$0.00183228 | US$0.00209476 |
| EX-0198 | 6 | 21,414 (16,239) | 771 | US$0.00106539 | US$0.00119476 |
| EX-0200 | 4 | 15,514 (10,826) | 656 | US$0.00090506 | US$0.00102226 |
| **Total** | **60** | **210,335 (152,797)** | **7,241** | **US$0.01090227** | **US$0.01234077** |

Visión: US$0.

## 25. Producción antes y después

| | Antes | Después |
|---|---|---|
| crm-agente | v64 | v64 |
| meta-send-queued | v50 | v50 |
| zernio-webhook | v25 | v25 |
| luna-laboratorio | v34 | v38 |
| WhatsApp | controlado, 50 % | controlado, 50 % |
| Objetos de 3.2.6 en la base | 0 | 0 |

Mensajes reales enviados por esta etapa: **0**. El agente anterior sigue contestando TikTok como antes; no se tocó.

## 26. Riesgos

1. El modelo varía: 7/7 en una corrida no garantiza todas las conversaciones.
2. Publicar `crm-agente` lleva también archivos compartidos con WhatsApp. Las pruebas pasan, pero no se comparó con tráfico real.
3. Mientras nadie apruebe videos, Luna seguirá preguntando la pieza.
4. **Hallazgo anterior a esta etapa, no corregido:** cuando se pide solo un código, el revisor de cotizaciones compartido puede rechazarlo como «otra pieza» y derivar. Se observó en TikTok; en WhatsApp se deduce del código y no se probó.
5. El candado de publicación está bloqueando por los dos SQL nuevos. Falta `/code-review high`; no se aprobó.

## 27. Migraciones

Orden: `sql/luna_326_canales.sql` y después `sql/luna_326a_cierre.sql`. Ninguna está aplicada. No tocan ventas, compras, productos, existencias ni consentimientos.

## 28. Publicación y reversión (cuando se autorice)

1. Correr `/code-review high` sobre los archivos que indique el candado y corregir.
2. Aplicar las dos migraciones. TikTok queda en simulación.
3. Desplegar `crm-agente`.
4. Publicar la web.

Reversión: `luna_326a_cierre_revertir.sql` y luego `luna_326_canales_revertir.sql`. Probada en local: funciones, columnas e índices vuelven a quedar iguales. **Borra las oportunidades y aprobaciones que se hayan registrado**; conviene exportarlas antes.

## 29. Activar TikTok en sombra

Con sesión de administrador:

```sql
select luna_prod_canal_cambiar(p_canal => 'tiktok', p_modo => 'sombra', p_porcentaje => 0, p_emergencia => false, p_motivo => 'observar 3.2.6-A');
```

El agente anterior sigue contestando y Luna solo anota qué habría dicho. Tiene costo de API.

## 30. TikTok al 25 % con WhatsApp al 50 %

```sql
select luna_prod_canal_cambiar(p_canal => 'tiktok', p_modo => 'controlado', p_porcentaje => 25, p_emergencia => false, p_motivo => 'piloto 25 %');
```

Para apagarlo, la misma llamada con `p_emergencia => true`. WhatsApp se guarda en otra tabla y no cambia (probado en local).

## 31. Verificación mínima sin gasto

```bash
node scripts/luna2923c/empaquetar.mjs --comprobar      # huella 993e23e1…
node scripts/luna326a/examen326a.mjs --grabado         # 7/7 con proveedor simulado
npx vitest run tests/luna326                           # 85 pruebas
```

1. Leer `gpt-t01-t07.json` y juzgar las respuestas contra `scripts/luna326a/criterios326a.mjs`.
2. Revisar en `turno.mjs` las secciones 2 a 4 y, en `controles.mjs`, la identidad del producto anterior.
3. Revisar los permisos en `luna326_oportunidad_accion` y `luna326_video_decidir`.
4. Confirmar que `de_publicacion` solo se asigna en `turno.mjs`.
5. Opcional, con PGlite: `scripts/luna326a/probar-sql326a.mjs` y `scripts/luna326a/interfaz/probar.mjs`. La cabecera de cada uno dice qué necesita.
