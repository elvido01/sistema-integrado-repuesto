// Casos de Morla del 15/12/2026, minimizados. Se conservan los errores de
// transcripción relevantes y el orden de los turnos, sin adjuntos ni identidad.
import { revisarTurno } from '../../supabase/functions/_shared/contextoMixto.mjs'
import { validarComercio } from '../../supabase/functions/_shared/validacionComercial.mjs'
import { repite } from '../../supabase/functions/_shared/agenteRespuesta.mjs'
import { strict as assert } from 'node:assert'

export function regresionesMorla() {
  const resultados = []
  const aro = {
    pregunta:'Aro #10 trasero Gacela BZ 150. ¿Para qué la foto? Estoy cotizando.',
    borrador:'Te pedimos la foto para confirmar que sea el aro correcto, porque no encontramos una coincidencia exacta con Gacela BZ 150. ¿Tienes la medida del aro o puedes mandarnos una foto?',
    herramientas:[{herramienta:'buscar_piezas', piezas:[]}]
  }
  const validar = borrador => validarComercio({enviar:true, intencion:'pedido'}, {...aro,borrador})
  assert.equal(validar(aro.borrador).enviar,true,'Una solicitud de foto no equivale a un encargo')
  assert.equal(validar(aro.borrador+' Mañana te pedimos el aro.').enviar,false)
  resultados.push('Aro trasero · permite solicitar una foto sin prometer suministro')

  const mixto = (anterior,ultimo,audio) => revisarTurno({
    actual:'📎 Imagen\n🎤 '+audio,hayFoto:true,esAudio:true,ultimo,
    historial:[{quien:'cliente',texto:anterior},{quien:'tienda',texto:ultimo},
      {quien:'cliente',texto:'📎 Imagen'},{quien:'cliente',texto:'🎤 '+audio}]
  })
  const ultimo='¿De qué modelo de Express es? Si puedes, mándame una foto del deslizador para identificarlo bien.'
  const pieza=mixto('Delizador de cadenita del Express',ultimo,'El analizador se perdió.')
  assert.equal(pieza.tipo,'aclarar')
  assert.match(pieza.pregunta,/modelo.*Express/)
  assert.doesNotMatch(pieza.pregunta,/foto|imagen|tensor|guía|precio|disponible/i)
  assert.equal(repite(pieza.pregunta,ultimo),false)
  resultados.push('Deslizador Express · pregunta solo el modelo, sin volver a pedir imagen')

  const pago=mixto('Mañana me ayudas para rebajar unos dólares.','Está bien.',
    'Buenos días, hasta cuando tú puedas, por favor, me mezclas eso al esquil.')
  assert.equal(pago.tipo,'contabilidad')
  assert.equal(pago.pregunta,'')
  resultados.push('Ajuste de pago · revisión humana sin sugerir productos')
  return resultados
}
