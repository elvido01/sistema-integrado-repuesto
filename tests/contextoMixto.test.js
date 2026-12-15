import { describe, it, expect } from 'vitest';
import { regresionesMorla } from '../scripts/examen-hermes/regresionesMorla.mjs';
import { validarComercio } from '../supabase/functions/_shared/validacionComercial.mjs';

it('mantiene las tres regresiones de Morla fuera del denominador de 200',()=>{
  expect(regresionesMorla()).toHaveLength(3);
});
it.each(['Te pedimos la foto y la pieza','Te la pedimos mañana','Te pido una imagen y te consigo el aro',
  'Te pedimos la foto. Luego te pedimos la pieza','Te pedimos la foto para encargarlo al suplidor'])(
  'no confunde la petición de foto con un compromiso real: %s',borrador=>{
    expect(validarComercio({enviar:true},{borrador,herramientas:[]}).enviar).toBe(false);
  });
import { sinSolicitudDeFoto, contextoMixto } from '../supabase/functions/_shared/contextoMixto.mjs';

const prev = 'Busco el deslizador de cadenita para mi moto Express';

it.each([
  ['tienen la careta Navi','Tenemos varios colores','CARETA NAVI COLORES'],
  ['tiene esa bomba','Tenemos la bomba AX100','BOMBA AX100'],
  ['banda platina','La banda delantera está agotada','BANDA DEL PLATINA'],
])('retiene una variante sin confirmar: %s',(pregunta,borrador,descripcion)=>{
  const d=validarComercio({enviar:true},{pregunta,borrador,herramientas:[{herramienta:'buscar_piezas',piezas:[{descripcion,existencia:1}]}]});
  expect(d.enviar).toBe(false);
  expect(d.motivo).toContain('confirmar');
});

describe('sinSolicitudDeFoto', () => {
  it('quita solo la solicitud de foto y conserva la promesa', () => {
    expect(sinSolicitudDeFoto('Te pedimos la foto y te pedimos la pieza al suplidor')).toBe('y te pedimos la pieza al suplidor');
  });
  it('variante imagen con te la pedimos', () => {
    expect(sinSolicitudDeFoto('Te pido una imagen, mañana te la pedimos')).toBe('manana te la pedimos');
  });
  it('variante que nos envies una foto', () => {
    expect(sinSolicitudDeFoto('Te pedimos que nos envíes una foto; lo encargamos al suplidor')).toBe('lo encargamos al suplidor');
  });
  it('no oculta te pedimos la pieza', () => {
    expect(sinSolicitudDeFoto('Te pedimos la pieza')).toBe('te pedimos la pieza');
  });
});

describe('contextoMixto', () => {
  it('detecta contabilidad', () => {
    expect(contextoMixto({ actual: 'Quiero aplicar la factura al abono' }).tipo).toBe('contabilidad');
  });
  it('cambio de tema a recibo tras deslizador', () => {
    expect(contextoMixto({ actual: 'me mandas el recibo', anterior: prev, hayFoto: true, esAudio: true }).tipo).toBe('contabilidad');
  });
  it('audio ambiguo con foto pide solo modelo', () => {
    const r = contextoMixto({ actual: 'cuánto cuesta ese', anterior: prev, hayFoto: true, esAudio: true });
    expect(r.tipo).toBe('aclarar');
    expect(r.pregunta).toMatch(/modelo/);
    expect(r.pregunta).not.toMatch(/tensor|guia|\d/);
  });
  it('sin foto es normal', () => {
    expect(contextoMixto({ actual: 'cuánto cuesta ese', anterior: prev, hayFoto: false, esAudio: true }).tipo).toBe('normal');
  });
  it('tensor no se equipara', () => {
    expect(contextoMixto({ actual: 'y el tensor', anterior: prev, hayFoto: true, esAudio: true }).tipo).toBe('normal');
  });
  it('guia no se equipara', () => {
    expect(contextoMixto({ actual: 'y la guía', anterior: prev, hayFoto: true, esAudio: true }).tipo).toBe('normal');
  });
  it('con modelo dado no pregunta', () => {
    expect(contextoMixto({ actual: 'es el modelo 150', anterior: prev, hayFoto: true, esAudio: true }).tipo).toBe('normal');
  });
  it('contable previo no contamina', () => {
    expect(contextoMixto({ actual: 'hola', anterior: 'te envié el recibo' }).tipo).toBe('normal');
  });
});
