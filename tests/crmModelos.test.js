import { expect, it, vi } from 'vitest';
import { contratoOpenAI, modelosCRM, modelosDeRegistro, modelosDeSesion, LUNA, RESPALDO } from '../supabase/functions/_shared/crmModelos.mjs';
import { verificarLuna } from '../supabase/functions/_shared/crmVerificar.mjs';

it('sin configuración o en prueba conserva la atención anterior', () => {
  expect(modelosCRM('prueba')).toEqual(modelosCRM());
  expect(modelosCRM('desconocido', true).texto).toBe('gpt-4o-mini');
  expect(modelosCRM('prueba', true)).toEqual({ texto: LUNA, vision: LUNA, respaldo: RESPALDO });
  expect(modelosCRM('luna')).toEqual(modelosCRM('prueba', true));
});

it('resuelve dos empresas concurrentes a partir del registro, sin compartir configuración', async () => {
  const db = { from: tabla => ({ select: () => ({ eq: (_, id) => ({ maybeSingle: async () => ({
    data: tabla === 'crm_ia_config' ? { modo: id === 'A' ? 'luna' : 'prueba' } : { tenant_id: id },
  }) }) }) }) };
  const resultados = await Promise.all(['A', 'B'].map(id => modelosDeRegistro(db, 'sales_conversations', id)));
  expect(resultados.map(m => m.texto)).toEqual([LUNA, 'gpt-4o-mini']);
});

it('el simulador obtiene la empresa de la sesión sin parámetros externos', async () => {
  const rpc = vi.fn(async () => ({ data: { modo: 'prueba' } }));
  expect((await modelosDeSesion({ rpc }, true)).texto).toBe(LUNA);
  expect(rpc).toHaveBeenCalledWith('crm_ia_modelos');
});

it('adapta el contrato de Luna y conserva herramientas y esquemas', () => {
  const req = { model: LUNA, temperature: 0.3, max_tokens: 400, tools: [{}], response_format: { type: 'json_schema' } };
  expect(contratoOpenAI(req)).toEqual({ model: LUNA, max_completion_tokens: 400, reasoning_effort: 'none',
    tools: req.tools, response_format: req.response_format });
  expect(contratoOpenAI({ ...req, model: 'gpt-4o-mini' }).temperature).toBe(0.3);
});

const invocacion = { tool_calls: [{ function: { name: 'consultar_pieza', arguments: '{"codigo":"002683"}' } }] };
it('verifica la llamada simulada y la imagen sin ejecutar herramientas', async () => {
  const consulta = vi.fn().mockResolvedValueOnce(invocacion).mockResolvedValueOnce({ content: '{"color":"rojo"}' });
  expect((await verificarLuna(consulta)).modelo).toBe(LUNA);
  expect(consulta).toHaveBeenCalledTimes(2);
  expect(consulta.mock.calls[1][0].messages[0].content[1].image_url.url).toMatch(/^data:image\/png/);
});

it('rechaza respuestas inválidas antes de autorizar un cambio', async () => {
  await expect(verificarLuna(async () => ({}))).rejects.toThrow();
  await expect(verificarLuna(vi.fn().mockResolvedValueOnce(invocacion).mockResolvedValueOnce({ content: '{}' }))).rejects.toThrow();
});
