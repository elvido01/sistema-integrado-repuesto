# Propuesta de mejoras futuras para MotoFlow (ideas sacadas de Clonify)

> 03/12/2026 · Estado: **PROPUESTA — no aprobada, nada construido.**
> Fuente: análisis de https://clonify.com/ y https://clonify.com/pricing.

## Qué es Clonify (para el contexto)

Plataforma española (Marea Kiss LLC) para **vender cursos y mentorías**. Lema: *"La plataforma para vender cursos y mentorías que se maneja hablando con tu IA"*.

- Web, páginas de venta con dominio propio, campus de cursos, cobros con Stripe, email marketing, contactos, bandeja, reuniones y webinars.
- **"Clones de IA":** asistente entrenado con tus cursos, videos y PDF. Contesta por la web, **WhatsApp e Instagram**; si no sabe, **pasa a una persona**.
- **Se maneja desde Claude o ChatGPT por MCP**, o con el asistente del panel. Los correos se envían solo después de confirmar.
- Sin clonación de voz ni de cara. Sin TikTok.

### Sus precios (euros al mes)

| Plan | Precio | Respuestas del clon | Contactos | Equipo |
|---|---|---|---|---|
| Starter | 97 € | 1,000 | 5,000 | 10 personas |
| Pro | 197 € | 2,200 | 20,000 | sin tope |
| Scale | 397 € | 4,500 | 50,000 | sin tope |

- No hay prueba gratis: **garantía de 14 días** (devuelven el primer pago entero). Sin permanencia.
- Respuestas extra: 100 por 10–12 €. Avisos al **75 % y 90 %**; al llegar al tope **el clon se pausa** hasta comprar más. Tiene recarga automática con tope de gasto.

## Dónde está MotoFlow frente a Clonify

| Clonify | MotoFlow hoy |
|---|---|
| Clon que contesta por WhatsApp e Instagram | ✅ Agente del CRM (crm-agente + hermes-sugerir), con supervisor, frenos y examen |
| Pasa a una persona si no sabe | ✅ Escala y avisa en la campanita |
| Se maneja desde Claude/ChatGPT por MCP | 🟡 Hay MCP, pero lo usa el agente por dentro; el cliente no lo conecta a su propia IA |
| Cobra por respuestas, con topes | ❌ El agente no se cobra aparte |
| Garantía en vez de prueba gratis | ❌ |
| Sin facturación, inventario ni impuestos | ✅ Ventaja de MotoFlow: inventario, caja, préstamos, DGII/e-CF |

## Mejoras propuestas

### 1. Cobrar el agente IA por respuestas
- Planes del agente con **X respuestas al mes**, y paquetes extra para cuando se acaben.
- Avisos **dentro de MotoFlow** al 75 % y al 90 %, no por Telegram.
- Al llegar al tope el agente **deja de contestar solo y pasa todo a sugerencias** (la persona decide). Nunca se apaga la bandeja.
- Lo cobrado sube junto con el costo real de OpenAI (gpt-4o-mini por el AI Gateway).
- *Por definir:* precios en RD$, qué cuenta como una respuesta (¿cada mensaje enviado?, ¿las sugerencias también?), recarga automática con tope.

### 2. Garantía de 14 días en lugar de prueba gratis
- El cliente paga desde el primer día y se compromete más. Si no le sirve, se le devuelve el primer pago.
- Encaja con el plan de comercialización: ver `docs/PLAN_COMERCIALIZACION_2026-10.md`.

### 3. Mensaje de venta: "el sistema que se maneja hablando con tu IA"
- MotoFlow ya tiene agente, MCP y Hermes. Falta **contarlo así** en la página, la promo de MotoFlow y las demos.

### 4. MCP para el dueño de cada empresa
- Que el dueño conecte **su** Claude o ChatGPT y pregunte: "¿cuánto vendí hoy?", "¿qué tengo que pedir?", "¿quién me debe?".
- **Solo lectura** al principio. Cualquier acción que cambie algo (pedido, mensaje, gasto) lleva confirmación, como Clonify con los correos.
- Cada respuesta solo con datos de **su** empresa: `get_user_tenant()`, nunca `profiles.tenant_id`.

### 5. Recarga automática con tope de gasto (después de la 1)
- Si se acaban las respuestas, comprar un paquete solo, sin pasar de un tope mensual que el dueño elige.

## Antes de construir
- Que el dueño apruebe cuáles van y en qué orden.
- Números reales: cuántas respuestas manda hoy el agente por empresa al mes (`crm_agente_acciones`) y cuánto cuesta cada una.
- No se revisaron los términos legales de Clonify, su API, si el clon contesta en español ni si sus precios incluyen IVA.

Relacionado: [[decisiones]] · plan de comercialización · agente IA del CRM.
