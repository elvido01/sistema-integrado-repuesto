import {it, expect} from 'vitest'
import {pedidoPruss, consultarVentas, normalizarPedido} from '../supabase/functions/_shared/pedidoLuna.mjs'
import {faltaModelo} from '../supabase/functions/_shared/agenteRespuesta.mjs'

const inicio = 'Me gustaría cotizar algunas piezas de un loncing 200 pru'
const piezas = 'El guarda lodo de alante blanco la careta sin el foco y la parte de atrás la mica derecha de atrás los dos espejos y el pedal de frenos de atrás'
it('recuerda la moto del turno anterior', () => {
  expect(faltaModelo(piezas, inicio)).toBeNull()
  expect(normalizarPedido(inicio)).toContain('Loncin Pruss 200')
  expect(pedidoPruss('Honda 200 ' + piezas)).toEqual([])
})
it('separa lados, agotados y piezas incorrectas', async () => {
  const crear = (descripcion, existencia, precio) => ({descripcion, existencia, precio})
  const datos = [crear('GUARDALODO DELANTERO BLANCO',1,1485),crear('CARETA PORTA FAROL',1,658.49),
    crear('FAROL DIRECCIONAL DELANTERO DERECHO',1,410),crear('FAROL DIRECCIONAL TRASERO DERECHO',0,410),
    crear('ESPEJO DERECHO',0,393.18),crear('ESPEJO IZQUIERDO',-1,393.18),crear('MANESILLA DE FRENO DELANTERO',2,475)]
  const filas = await consultarVentas(pedidoPruss(inicio+' '+piezas),async (q,m,b)=>{
    expect([m,b]).toEqual(['prus','loncin'])
    return datos
  })
  expect(filas.map(f=>f.importe)).toEqual([1485,658.49,0,0,0,undefined])
  expect(filas[5].estado).toMatch(/Sin coincidencia/)
})
