import { it, expect } from 'vitest';
import { detectarMoto, prepararMetadatos, completarMoto } from '../supabase/functions/_shared/luna29/moto.mjs';
import { orquestarTurno, estadoInicial2922 } from '../supabase/functions/_shared/luna2922/orquestador.mjs';
import { proveedorSimulado } from '../supabase/functions/_shared/luna2922/proveedores.mjs';

const MORLA = '00000000-0000-0000-0000-000000000001';
const datos = { modelos: ['LONCIN', 'SX1', 'SX2'], marcas: ['LONCIN'] };
const meta = prepararMetadatos(datos);

async function simular(pedido, tenant_id = MORLA) {
  const conversacion = { id: 'prueba', tenant_id, canal: 'whatsapp' };
  const historial = [], log = [], proveedor = proveedorSimulado(), turnos = [];
  let estado = estadoInicial2922({ tenant_id, conversation_id: 'prueba' });
  const conocimiento = {
    tenant: tenant_id, diccionario: [], asociaciones: [], compat: [],
    familias: [{ concepto: 'plastico', modelos: ['cg150', 'pruss'], regla: 'preguntar_variante', buscar: [], exigir: [], expresiones: [] }],
  };
  const inventario = {
    async buscar(f) {
      log.push([f.termino, f.marca, f.modelo]);
      return ['SX30', 'SX2'].map(codigo => ({
        codigo, id: codigo, descripcion: 'PLASTICO LONCIN ' + codigo, existencia: 1, precio: 1000,
      }));
    },
  };
  const fuentes = { metadatos: datos, conocimiento, inventario };
  for (const texto of [pedido, 'Loncin sx3 300cc']) {
    const ahora = 1798472003678 + historial.length * 60000;
    const mensaje = { texto, tipo: 'text', cuando: ahora, id: 'm' + historial.length, tenant_id };
    const fotos = [{ estado: 'analizada', resumen: 'pieza: plástico lateral delantero blanco; moto visible: Loncin; certeza media' }];
    const r = await orquestarTurno({ estado, conversacion, fuentes, proveedor, historial, mensaje, fotos, ahora });
    turnos.push(r);
    estado = r.estado;
    historial.push({ quien: 'cliente', texto, cuando: ahora }, { quien: 'luna', texto: r.texto, cuando: ahora + 1000 });
  }
  return { turnos, log, moto: estado.motor.moto };
}

it.each(['Loncin sx3 300cc', 'Loncin SX-3 300 cc', 'LONCIN SX3 300'])('conserva el modelo declarado de %s', texto => {
  const m = detectarMoto(texto, meta);
  expect(m).toMatchObject({ marca: 'LONCIN', modelo: null, cc: '300', estado: 'no_registrada' });
  expect(m.modelo_texto.replace(/ /g, '')).toBe('sx3');
});

it('respeta el modelo registrado y corrige memoria antigua de marca duplicada', () => {
  expect(detectarMoto('Loncin SX2 250cc', meta).modelo).toBe('SX2');
  const m = completarMoto({ marca: 'LONCIN', modelo: 'LONCIN' }, detectarMoto('SX3 300cc', meta));
  expect(m).toMatchObject({ marca: 'LONCIN', modelo_texto: 'sx3', cc: '300' });
});

it('Morla: la moto llega después de la pieza. Aclara la presentación sin cotizar SX30 ni SX2', async () => {
  const { turnos, log, moto } = await simular('Tienen esos plasticos disponible');
  expect(moto.modelo_texto).toBe('sx3');
  expect(turnos[1].accion).toBe('aclarar');
  expect(turnos[1].texto).toMatch(/kit.*por unidad/i);
  expect(log).toContainEqual(['plastico', 'LONCIN', 'SX3']);
  expect(log.some(([term]) => term.includes('300'))).toBe(true);
  expect(log.some(([, , modelo]) => modelo === 'LONCIN')).toBe(false);
  expect(log.length).toBeLessThanOrEqual(7);
  expect(turnos[1].busquedas[0].estado).toBe('no_encontrado');
});

it('respeta la presentación dicha en el turno anterior', async () => {
  const { turnos } = await simular('Necesito el kit de plásticos');
  expect(turnos[1].texto || '').not.toMatch(/kit.*por unidad/i);
});

it('no extiende la preferencia comercial de Morla a otra tienda', async () => {
  const { turnos } = await simular('Necesito plásticos', '00000000-0000-0000-0000-000000000002');
  expect(turnos[1].texto || '').not.toMatch(/kit.*por unidad/i);
});
