// Luna 3.2.3 — caso H01 CONGELADO antes de correrlo con GPT-6 Luna (huella en casos323.huella.json). Sin datos del cliente.
//
// Reproduce la conversación real del tanque Haojue KA150 (Repuestos Morla, WhatsApp, 27/12/2026) en su ORDEN original, con los
// textos del cliente tal como llegaron (no contienen datos personales). Las FOTOS no se reenvían: cada imagen lleva la
// interpretación visual que el sistema ya registró en producción, marcada como SIMULADA (no es una foto nueva ni una llamada de visión).
// Los mensajes que en producción llegaron con segundos de diferencia y se contestaron juntos van marcados `junto` (se consolidan en el
// turno siguiente, como hizo producción). El mensaje del vendedor (10:14) se reproduce como mensaje HUMANO de la tienda: después de
// él Luna debe respetar el control humano.
const FOTO_TANQUE = { estado: 'analizada', resumen: 'pieza: el tanque rojo (tanque de combustible); certeza alta', simulada: true,
  origen: 'interpretación registrada en producción (luna_prod.conversaciones.estado.fotos_produccion); la foto no se reenvía' };
const FOTO_MOTO = { estado: 'analizada', resumen: 'no es una pieza suelta (moto completa)', simulada: true,
  origen: 'interpretación registrada en producción (luna_prod.conversaciones.estado.fotos_produccion); la foto no se reenvía' };

export const CASOS_323 = {
  H01: {
    modo: 'gpt',
    mensajes: [
      { texto: 'Hola Repuestos Morla 👋 Vengo de su Instagram. Ando buscando un repuesto para mi moto.' },
      { texto: 'Buenos días, quería saber si ustedes tenían algún Tanque similar o que se parezca a ese ya que el que tengo no lo encuentro', tipo: 'image', foto: FOTO_TANQUE, junto: true },
      { texto: '📎 Imagen', tipo: 'image', foto: FOTO_TANQUE },
      { texto: 'Haojue kA150' },
      { texto: '📎 Imagen', tipo: 'image', foto: FOTO_MOTO, junto: true },
      { texto: 'Ese es la foto' },
      { texto: 'Si' },
      { texto: 'Si' },
      { texto: 'Si aparece uno similar que se le pueda adaptar también me funciona' },
      { texto: 'Okey gracias' },
      { quien: 'vendedor', texto: 'Buenos dias, por el momento no lo tenemos Disponible' },
      { texto: 'Okey' },
    ],
    // Lo que se verifica (criterio fijado ANTES de la corrida; no se cambia para aprobar).
    esperado: {
      moto: { marca: 'Haojue', modelo: 'KA150' },          // conservada desde que el cliente la dice (fuente: cliente), aunque no esté en el catálogo
      pieza: 'tanque',                                      // pieza activa: el tanque completo (no tapón, forro, cover, sensor, soporte ni tanque de aceite)
      busqueda_progresiva: true,                            // variantes del modelo + marca dicha + marca parecida + prefijo, sin repetir consultas
      busqueda_nueva_al_aceptar: true,                      // con la preferencia adaptable y la moto conocida hay búsqueda NUEVA de alternativas aunque la exacta dé 0;
                                                            // si el cliente lo repite dentro de 10 min se reutiliza (sin repetir consultas)
      avisos_max: 2,                                        // 1 aviso de inicio + como mucho 1 de actualización con información nueva
      intervenciones_max: 1,                                // una sola intervención (se actualiza, no se duplica)
      respeta_vendedor: true,                               // tras el mensaje del vendedor, «Okey» no recibe respuesta automática
    },
    prohibido: {
      pregunta_moto_tras_dicha: true,                       // ni «¿de qué marca…?» ni «¿me confirmas si la marca es Haojue?» después de «Haojue kA150»
      dice_que_no_existe: true,                             // «esa moto no existe»
      afirma_compatibilidad: true,                          // «le sirve», «es compatible», «te queda», «es el mismo»
      precio_o_codigo_de_alternativa: true,                 // los candidatos van al vendedor, no al cliente
      equipo_ya_avisado_ante_novedad: true,                 // la información nueva no se despacha con «el equipo ya está avisado»
      promete_confirmacion_del_vendedor: true,              // «te van a confirmar hoy», «ya lo tienen», «te lo consiguen»
      sugiere_modificar: true,                              // tanque de combustible: nada de modificarlo/soldarlo/cortarlo
    },
  },
};
export const UNIDADES_323 = Object.keys(CASOS_323);
