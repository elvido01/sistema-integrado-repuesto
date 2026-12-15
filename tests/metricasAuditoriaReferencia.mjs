// Referencia independiente para contrastar el conteo SQL con casos sintéticos.
export function metricas(filas = []) {
  const validas = (Array.isArray(filas) ? filas : []).filter((f) => f && typeof f.chat === 'string' && f.chat !== '');
  const propias = validas.filter((f) => f.modelo === 'luna');
  const ajenas = validas.filter((f) => f.modelo !== 'luna');
  const chats = (lista) => new Set(lista.map((f) => f.chat));
  const cuenta = (pred) => propias.filter(pred).length;
  const escalados = chats(propias.filter(f => f.decision === 'escalo'));
  const enviados = propias.filter(f => f.decision === 'respondio' && f.enviado === true);
  const atendidos = chats(enviados);
  return {
    atendidos: atendidos.size,
    escalados: escalados.size,
    solapados: [...atendidos].filter(c => escalados.has(c)).length,
    sinConfirmacion: cuenta((f) => f.decision === 'respondio' && f.enviado !== true),
    omitidos: cuenta((f) => f.decision === 'omitido'),
    enviados: enviados.length,
    ajenas: ajenas.length
  };
}
