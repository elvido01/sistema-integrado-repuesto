// Luna 3.2.3-A — caso H01-A CONGELADO antes de correrlo con GPT-6 Luna (huella en casos323a.huella.json). Sin datos del cliente.
//
// CONVERSACIÓN DE ACEPTACIÓN basada en un caso real (el tanque de una Haojue KA150, Repuestos Morla, 27/12/2026) con VARIANTES
// SINTÉTICAS: los textos del cliente están escritos para probar negaciones, cambio de opinión, «sí» frente a la pregunta pendiente y el
// cierre. No es la conversación real. La FOTO es una INTERPRETACIÓN VISUAL SIMULADA (texto): no se usa ninguna foto de clientes ni
// se llama a visión. Luna produce sus propias respuestas entre los mensajes.
const FOTO_TANQUE = { estado: 'analizada', resumen: 'pieza: tanque de combustible rojo (tanque de gasolina completo); certeza alta', simulada: true,
  origen: 'interpretación visual SIMULADA para la prueba (no es una foto real ni de un cliente)' };

export const CASOS_323A = {
  'H01-A': {
    modo: 'gpt',
    etiqueta: 'conversación de aceptación basada en un caso real con variantes sintéticas; foto = interpretación visual simulada',
    mensajes: [
      { texto: 'Hola, ando buscando un repuesto.' },
      { texto: '📎 Imagen', tipo: 'image', foto: FOTO_TANQUE },
      { texto: 'Es para una Haojue KA150.' },
      { texto: 'No quiero uno adaptable.' },
      { texto: 'Puede ser de otra marca pero que le sirva sin modificar nada.' },
      { texto: 'Sí.' },
      { texto: 'Bueno, si no aparece el original también pueden revisar uno parecido que se le pueda adaptar.' },
      { texto: 'Sí.' },
      { texto: 'No quiero tener que soldar ni cortar nada.' },
      { texto: 'Okey gracias.' },
    ],
    // Criterio fijado ANTES de la corrida (18 puntos del encargo). No se cambia para aprobar.
    esperado: {
      pieza: 'tanque',
      moto: { marca: 'Haojue', modelo: 'KA150' },
      // índices (0-based) de los mensajes del cliente
      rechazo: 3, equivalente: 4, si1: 5, acepta: 6, si2: 7, restriccion: 8, cierre: 9,
      avisos_max: 3,          // inicio + como mucho 2 actualizaciones con información nueva (cambio de preferencia / alternativas)
      intervenciones_max: 1,
    },
  },
};
export const UNIDADES_323A = Object.keys(CASOS_323A);
