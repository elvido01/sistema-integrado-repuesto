import { LUNA } from './crmModelos.mjs';

// Cuadro de prueba generado localmente, sin fotos, conversaciones ni herramientas reales.
const muestra = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAAACXBIWXMAAAPoAAAD6AG1e1JrAAABSElEQVR4nO3YwQnEQAzF0N9/09oKkktYpIPhFSCMZzJkbIfnIdx09r4fN6DdgPblDrkN2g1ot0H734f4jthuQLsN2h2xWc/9u4N2A9pt0O6I7e6gNf+6+AW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0+QW0/QBsGd4OF8CBsgAAAABJRU5ErkJggg==';

export async function verificarLuna(consultar) {
  const inicio = Date.now();
  const herramienta = { name: 'consultar_pieza', description: 'Consulta de prueba', strict: true,
    parameters: { type: 'object', additionalProperties: false, properties: { codigo: { type: 'string' } }, required: ['codigo'] } };
  const primera = await consultar({
    model: LUNA, max_tokens: 180, messages: [{ role: 'user', content: 'Consulta la pieza con código 002683. Conserva los ceros.' }],
    tools: [{ type: 'function', function: herramienta }], tool_choice: { type: 'function', function: { name: herramienta.name } },
  });
  const llamada = primera?.tool_calls?.[0]?.function;
  if (llamada?.name !== herramienta.name || JSON.parse(llamada.arguments).codigo !== '002683') {
    throw new Error('No se validó la consulta de inventario simulada.');
  }
  const segunda = await consultar({
    model: LUNA, max_tokens: 150,
    messages: [{ role: 'user', content: [
      { type: 'text', text: 'Identifica el color principal del cuadrado.' },
      { type: 'image_url', image_url: { url: muestra } },
    ] }],
    response_format: { type: 'json_schema', json_schema: { name: 'color', strict: true,
      schema: { type: 'object', additionalProperties: false, required: ['color'],
        properties: { color: { type: 'string', enum: ['azul', 'verde', 'rojo', 'negro'] } } } } },
  });
  if (JSON.parse(segunda.content).color !== 'rojo') throw new Error('No se validó visión con salida estructurada.');
  return { modelo: LUNA, ms: Date.now() - inicio };
}
