// ============================================================
// crm-clasificar — El embudo del CRM se mueve solo
// ------------------------------------------------------------
// (07/10/2026) Un modelo barato (gpt-4o-mini, ~US$0.0003 por conversacion)
// lee las conversaciones con mensajes nuevos y decide: que pide el cliente,
// que tan cerca esta de comprar, en que etapa del embudo va y que hacer
// despues. No contesta a nadie: solo clasifica.
//
// La cola y las reglas (no retroceder, respetar lo que movio una persona,
// avisar al dueño) viven en SQL: crm_clasificar_pendientes y
// crm_guardar_clasificacion (sql/crm_clasificador_embudo.sql).
//
// La llama el cron cada 10 min. Body opcional: { limite, dias }.
// ============================================================

// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { modelosDeRegistro } from '../_shared/crmModelos.mjs';
import { fetchOpenAI } from '../_shared/openaiGateway.ts';


const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const ETAPAS = ['nuevo', 'interesado', 'cotizado', 'listo_para_comprar', 'ganado', 'perdido', 'spam'];
const CATEGORIAS = ['precio', 'disponibilidad', 'compatibilidad', 'envio', 'pago', 'reclamo', 'saludo', 'spam', 'otro'];

const INSTRUCCIONES = `Eres el clasificador del CRM de una tienda de repuestos de motocicletas en República Dominicana.
Lees una conversación (cliente ↔ tienda) por WhatsApp, Instagram, TikTok o Facebook y la clasificas. No respondes al cliente.

Etapas del embudo:
- nuevo: SOLO saludó o escribió algo sin mencionar ninguna pieza ni pedir nada concreto.
- interesado: mencionó o preguntó por una pieza, su precio, si hay, si le sirve a su moto, envío. Si nombró una pieza, como mínimo es interesado. También si la tienda quedó en conseguirla o en avisarle cuando llegue.
- cotizado: la TIENDA ya le dio precio o cotización y el cliente no ha confirmado.
- listo_para_comprar: el cliente confirmó que lo quiere ("me lo separa", "guárdamelo", "voy para allá", "ya estoy aquí", "mándamelo", "cómo pago", "a qué cuenta", pide dirección para ir a buscarlo).
- ganado: el cliente ya pagó, transfirió, lo recibió o dice que lo compró.
- perdido: dijo que no, que está caro y no sigue, que ya lo consiguió en otro lado. TAMBIÉN cuando la tienda respondió que NO lo tiene ("no lo tengo", "no líder", "no hay") sin ofrecer alternativa ni quedar en conseguirlo: en ese caso motivo_etapa empieza con "No lo tenemos:" y di la pieza.
  Ojo: si después de eso el cliente pide OTRA pieza, la etapa la decide la conversación más reciente.
- spam: publicidad, cadenas, bots, mensajes que no son de un cliente.

Categoría = lo principal que el cliente quiere AHORA: precio, disponibilidad, compatibilidad, envio, pago, reclamo (garantía, pieza mala, devolución, queja), saludo, spam, otro.
intencion_compra: 0 a 100, qué tan probable es que compre pronto. Súbela si dijo que lo necesita hoy o ya pidió precio de una pieza concreta; bájala si solo curiosea.

Las 3 preguntas de un buen vendedor (qué busca, para cuándo, cuánto quiere gastar). "producto" y "moto" ya dicen qué busca. Además:
- cuando: para cuándo lo necesita, SOLO si se nota en la conversación. "hoy" (lo necesita hoy, la moto está parada, "ahorita", "voy para allá"), "esta_semana" (en estos días, el fin de semana), "sin_prisa" (está averiguando, "más adelante", "para cuando cobre"), "no_dice" si no hay forma de saberlo. No lo inventes.
- presupuesto: qué tipo de precio busca. "economico" (lo más barato, "genérico", "de los baratos", se queja del precio), "original" (original, de marca, la mejor calidad), "monto" (dijo una cantidad: ponla en presupuesto_detalle, ej. "hasta RD$1,500"), "no_dice" si no hay forma de saberlo.
- presupuesto_detalle: la cantidad o frase corta que dijo el cliente sobre el precio; null si no dijo nada.
- tienda_dio_precio: true si en algún mensaje de la TIENDA hay un precio escrito de una pieza (ej. "3,750", "La batería vale 1,300", "700"), aunque después el cliente haya preguntado por otra cosa. Medidas ("120 70 17"), teléfonos y direcciones NO son precios. Un "[audio]" de la tienda no cuenta: no sabes qué dijo. false si no hay ninguno.
Los mensajes vienen en orden, del más viejo al más nuevo. "Gracias por comunicarte con…" y "En este momento no podemos responder…" son saludos automáticos de WhatsApp: no cuentan como que la tienda contestó.
urgente: true solo si el cliente espera respuesta y lleva rato sin ella, o es un reclamo.
"[audio]" o "[image]" significa que mandó un audio o una foto que no puedes ver: no inventes su contenido.
Resumen y siguiente_paso: en español dominicano, cortos (máx 120 caracteres), concretos, para el vendedor.

caso: ¿hace falta que una PERSONA de la tienda decida algo ahora? necesita_persona = true SOLO si el último mensaje es del CLIENTE y espera algo que un bot no puede resolver con el catálogo:
- no_lo_tenemos: pide una pieza que la tienda dijo que no hay, o hay que conseguirla/pedirla.
- reclamo: garantía, pieza mala, devolución, queja.
- precio_especial: pide rebaja, precio por cantidad, fiao o crédito.
- listo_para_comprar: quiere pagar, separar, que se lo envíen o va a ir a buscarlo.
- duda_tecnica: compatibilidad o medida que hay que verificar en la pieza o con un mecánico.
- otro: otra cosa que solo una persona puede decidir.
Si solo saludó, o pregunta precio/existencia de algo normal, o la tienda ya le contestó lo último: necesita_persona = false y motivo = "ninguno".
quiere / se_le_dijo / falta: una línea cada uno (máx 120 caracteres), para que el vendedor entienda sin leer el chat: qué quiere el cliente, qué le dijo ya la tienda (o "nada todavía"), y qué tiene que decidir o hacer la persona.`;

const ESQUEMA = {
  name: 'clasificacion_crm',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['etapa', 'motivo_etapa', 'categoria', 'intencion_compra', 'urgente', 'producto', 'moto', 'cuando', 'presupuesto', 'presupuesto_detalle', 'tienda_dio_precio', 'resumen', 'siguiente_paso', 'caso'],
    properties: {
      etapa: { type: 'string', enum: ETAPAS },
      motivo_etapa: { type: 'string' },
      categoria: { type: 'string', enum: CATEGORIAS },
      intencion_compra: { type: 'integer' },
      urgente: { type: 'boolean' },
      producto: { type: ['string', 'null'] },
      moto: { type: ['string', 'null'] },
      // (12/11/2026) Para cuándo y cuánto (idea del video del "ARM").
      cuando: { type: 'string', enum: ['hoy', 'esta_semana', 'sin_prisa', 'no_dice'] },
      presupuesto: { type: 'string', enum: ['economico', 'original', 'monto', 'no_dice'] },
      presupuesto_detalle: { type: ['string', 'null'] },
      tienda_dio_precio: { type: 'boolean' },
      resumen: { type: 'string' },
      siguiente_paso: { type: 'string' },
      // (20/10/2026) El caso para una persona (sql/crm_casos.sql).
      caso: {
        type: 'object',
        additionalProperties: false,
        required: ['necesita_persona', 'motivo', 'quiere', 'se_le_dijo', 'falta'],
        properties: {
          necesita_persona: { type: 'boolean' },
          motivo: { type: 'string', enum: ['ninguno', 'no_lo_tenemos', 'reclamo', 'precio_especial', 'listo_para_comprar', 'duda_tecnica', 'otro'] },
          quiere: { type: 'string' },
          se_le_dijo: { type: 'string' },
          falta: { type: 'string' },
        },
      },
    },
  },
};

async function clasificar(modelos: any, apiKey: string, conv: any) {
  const charla = (conv.mensajes || [])
    .map((m: any) => `[${m.cuando}] ${m.de === 'cliente' ? 'CLIENTE' : 'TIENDA'}: ${m.texto}`)
    .join('\n');
  const res = await fetchOpenAI('chat/completions', 'crm-clasificar', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: modelos.texto,
      temperature: 0,
      response_format: { type: 'json_schema', json_schema: ESQUEMA },
      messages: [
        { role: 'system', content: INSTRUCCIONES },
        { role: 'user', content: `Canal: ${conv.platform}. Etapa actual: ${conv.etapa}.\n\nConversación:\n${charla}` },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return { resultado: JSON.parse(data.choices[0].message.content), tokens: data.usage?.total_tokens ?? null };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });

  const apiKey = Deno.env.get('OPENAI_API_KEY');
  if (!apiKey) return json({ ok: false, error: 'Falta OPENAI_API_KEY' }, 500);

  let body: any = {};
  try { body = await req.json(); } catch { /* el cron manda {} */ }
  const limite = Math.min(Number(body?.limite) || 25, 100);
  const dias = Math.min(Number(body?.dias) || 7, 60);

  const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: cola, error } = await supabase.rpc('crm_clasificar_pendientes', { p_limite: limite, p_dias: dias });
  if (error) return json({ ok: false, error: error.message }, 500);

  const hechos: any[] = [];
  for (const conv of cola || []) {
    try {
      if (!conv.mensajes?.length) continue;
      const { resultado, tokens } = await clasificar(await modelosDeRegistro(supabase, 'sales_conversations', conv.id), apiKey, conv);
      const { data: r, error: e } = await supabase.rpc('crm_guardar_clasificacion', {
        p_conversation_id: conv.id, p_resultado: resultado, p_hasta: conv.last_user_message_at, p_tokens: tokens,
      });
      if (e) throw e;
      hechos.push({ id: conv.id, ...r, tokens });
    } catch (err) {
      console.error('[crm-clasificar]', conv.id, err?.message || err);
      hechos.push({ id: conv.id, ok: false, error: String(err?.message || err) });
    }
  }
  return json({ ok: true, revisadas: hechos.length, hechos });
});
