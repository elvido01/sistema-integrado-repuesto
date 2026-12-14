export const LUNA = 'gpt-6-luna';
export const RESPALDO = 'gemini-3.5-flash-lite';

export function modelosCRM(modo, simulacion = false) {
  const nuevo = modo === 'luna' || (simulacion && modo === 'prueba');
  return {
    texto: nuevo ? LUNA : 'gpt-4o-mini',
    vision: nuevo ? LUNA : 'gpt-4o',
    respaldo: nuevo ? RESPALDO : 'gemini-2.5-flash',
  };
}

// Nunca se comparte estado de una solicitud con otra en el mismo proceso Edge.
export async function modelosDeSesion(cliente, simulacion) {
  const { data, error } = await cliente.rpc('crm_ia_modelos');
  if (error) console.warn('[crm-modelos] configuración no disponible', error.code);
  return modelosCRM(data?.modo, simulacion);
}

export async function modelosDeRegistro(admin, tabla, id) {
  if (!id || !['sales_conversations', 'sales_ai_training_logs'].includes(tabla)) return modelosCRM();
  const { data: registro } = await admin.from(tabla).select('tenant_id').eq('id', id).maybeSingle();
  if (!registro?.tenant_id) return modelosCRM();
  const { data, error } = await admin.from('crm_ia_config').select('modo')
    .eq('tenant_id', registro.tenant_id).maybeSingle();
  if (error) console.warn('[crm-modelos] lectura fallida', error.code);
  return modelosCRM(data?.modo);
}

export function contratoOpenAI(peticion) {
  if (peticion.model !== LUNA) return peticion;
  const { temperature, max_tokens, ...resto } = peticion;
  return { ...resto, reasoning_effort: 'none',
    ...(max_tokens ? { max_completion_tokens: max_tokens } : {}) };
}
