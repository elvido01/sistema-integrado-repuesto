import {describe,it,expect} from 'vitest';
import {esDinamico,piezasDe} from '../scripts/examen-hermes/evidencia.mjs';
it('no atribuye precios fijos a búsquedas vacías ni mezcla lotes',()=>{
  const x={i:0,evidencia:[]}, f={i:0}, casos=[{piezas:[{precio:100}]}];
  expect(piezasDe(x,casos)).toEqual([]);
  expect(piezasDe(f,casos)).toEqual(casos[0].piezas);
  expect(esDinamico([x])).toBe(true);
  expect(()=>esDinamico([x,f])).toThrow();
  expect(()=>esDinamico([x],true)).toThrow();
});
import {terminos,candidatos} from '../scripts/examen-hermes/buscadorDinamico.mjs';

const filas=[
  {descripcion:'Llanta trasera 90/90-18 negra',codigo:'LL-9018',existencia:0},
  {descripcion:'Llanta trasera 90/90-18 negra',codigo:'LL-9019',existencia:5},
  {descripcion:'Balata delantera CB190R 2020',codigo:'BA-190',existencia:2},
  {descripcion:'Casco rojo talla M',codigo:'CA-01',existencia:1}
];

describe('terminos',()=>{
  it('normaliza, quita tildes y vacias, singulariza familias',()=>{
    expect(terminos('Llantas  TRASERAS para la moto')).toEqual(['llanta','traseras']);
  });
  it('separa letras de numeros y conserva modelo y año',()=>{
    expect(terminos('Balata CB190R año 2020')).toEqual(['balata','cb','190','r','2020']);
  });
  it('ignora consultas vacias o invalidas',()=>{
    expect(terminos('')).toEqual([]);
    expect(terminos(null)).toEqual([]);
    expect(terminos('  ¿? ')).toEqual([]);
  });
});

describe('candidatos',()=>{
  it('exige todos los terminos y ordena disponibles primero',()=>{
    const r=candidatos('llanta trasera negra',filas);
    expect(r.map(f=>f.codigo)).toEqual(['LL-9019','LL-9018']);
  });
  it('coincide modelo y año',()=>{
    expect(candidatos('balatas cb190r 2020',filas).map(f=>f.codigo)).toEqual(['BA-190']);
  });
  it('busca por codigo',()=>{
    expect(candidatos('ca-01',filas).map(f=>f.codigo)).toEqual(['CA-01']);
  });
  it('no inventa coincidencias parciales',()=>{
    expect(candidatos('casco azul',filas)).toEqual([]);
  });
  it('no responde a numeros solos',()=>{
    expect(candidatos('2020',filas)).toEqual([]);
    expect(candidatos('90 18',filas)).toEqual([]);
  });
  it('maximo 8 resultados',()=>{
    const muchas=Array.from({length:12},(_,i)=>({descripcion:'Filtro aceite',codigo:'F-'+i,existencia:i%2}));
    expect(candidatos('filtros',muchas)).toHaveLength(8);
  });
  it('filas invalidas',()=>{
    expect(candidatos('llanta',null)).toEqual([]);
  });
});

it('no mezcla un número de código con una cilindrada',()=>{
  expect(candidatos('casco 01',filas)).toEqual([]);
});
