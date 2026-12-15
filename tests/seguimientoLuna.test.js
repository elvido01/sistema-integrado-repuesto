import {describe,it,expect} from 'vitest';
import {decidirSeguimiento as f,MENSAJE} from '../supabase/functions/_shared/seguimientoLuna.mjs';
const H=3600000;
const T=Date.UTC(2026,11,15,14);
const BOOL=['consentimiento','excluido','compra','respuesta','pendiente','humano','duplicado'];
const base=(o={})=>({consentimiento:true,excluido:false,compra:false,respuesta:false,pendiente:false,humano:false,duplicado:false,precioMs:T-19*H,ultimoClienteMs:T-21*H,...o});
describe('decidirSeguimiento',()=>{
  it('caso apto',()=>expect(f(base(),T)).toEqual({ok:true,motivo:'apto'}));
  it.each(BOOL)('falta %s',k=>{const c=base();delete c[k];expect(f(c,T)).toEqual({ok:false,motivo:'datos_faltantes'});});
  it.each(BOOL)('%s no booleano',k=>{expect(f(base({[k]:'true'}),T).ok).toBe(false);expect(f(base({[k]:1}),T).ok).toBe(false);});
  it.each([null,undefined,[],'x',42])('entrada inválida %s',c=>expect(f(c,T).ok).toBe(false));
  it.each([NaN,Infinity,-1,0,1.5,'1',null])('timestamp inválido %s',v=>{
    expect(f(base({precioMs:v}),T).ok).toBe(false);
    expect(f(base({ultimoClienteMs:v}),T).ok).toBe(false);
    expect(f(base(),v).ok).toBe(false);
  });
  it('rechaza campos extra con datos personales',()=>expect(f(base({telefono:'x'}),T).motivo).toBe('campos_no_permitidos'));
  it('rechaza clave símbolo',()=>expect(f({...base(),[Symbol('s')]:1},T).ok).toBe(false));
  it('rechaza prototipo heredado',()=>expect(f(Object.create(base()),T).ok).toBe(false));
  it('rechaza getter',()=>{const c=base();Object.defineProperty(c,'compra',{get:()=>false,enumerable:true});expect(f(c,T).ok).toBe(false);});
  it('proxy que lanza',()=>expect(f(new Proxy(base(),{ownKeys(){throw new Error('x');}}),T).ok).toBe(false));
  it('precio futuro',()=>expect(f(base({precioMs:T+H}),T).motivo).toBe('contradictorio'));
  it('cliente escribió tras precio sin respuesta',()=>expect(f(base({ultimoClienteMs:T-H}),T).motivo).toBe('contradictorio'));
  it('cliente escribió tras precio con respuesta',()=>expect(f(base({ultimoClienteMs:T-H,respuesta:true}),T).motivo).toBe('respuesta'));
  it('sin consentimiento',()=>expect(f(base({consentimiento:false}),T).motivo).toBe('sin_consentimiento'));
  it.each(['excluido','compra','respuesta','pendiente','humano','duplicado'])('bloquea %s',k=>expect(f(base({[k]:true}),T)).toEqual({ok:false,motivo:k}));
  it('límite 18h',()=>{
    expect(f(base({precioMs:T-18*H,ultimoClienteMs:T-19*H}),T).ok).toBe(true);
    expect(f(base({precioMs:T-18*H+1,ultimoClienteMs:T-19*H}),T).motivo).toBe('antes_de_18h');
  });
  it('límite 24h',()=>{
    const p=T;
    expect(f(base({ultimoClienteMs:p-24*H+1}),T).ok).toBe(true);
    expect(f(base({ultimoClienteMs:p-24*H}),T).motivo).toBe('fuera_ventana_24h');
  });
  const at=(h,m,s)=>Date.UTC(2026,11,15,h+4,m,s);
  const c=x=>base({precioMs:x-19*H,ultimoClienteMs:x-20*H});
  it.each([[9,0,0,true],[8,59,59,false],[17,59,59,true],[18,0,0,false],[3,0,0,false]])('hora RD %i:%i:%i',(h,m,s,ok)=>{const x=at(h,m,s);expect(f(c(x),x).ok).toBe(ok);});
  it('no muta entrada congelada',()=>expect(()=>f(Object.freeze(base()),T)).not.toThrow());
});
describe('MENSAJE',()=>{
  it('breve, de cotización, sin presión ni datos',()=>{
    expect(MENSAJE.length).toBeLessThan(200);
    expect(MENSAJE).toMatch(/cotizaci/i);
    expect(MENSAJE).not.toMatch(/descuento|oferta|stock|existencia|quedan|últim|urgente|promo|gratis|garantiz|\d|@/i);
  });
});

import { procesarSeguimiento } from '../supabase/functions/_shared/seguimientoLuna.mjs';
it('no contacta en simulación, ante compra ni sin reserva',async()=>{
  const d={ahora:()=>T,activo:false,reservar:async()=>null};
  expect(await procesarSeguimiento({datos:base()},d)).toBe('apto');
  d.activo=true;
  expect(await procesarSeguimiento({datos:base({compra:true})},d)).toBe('compra');
  expect(await procesarSeguimiento({datos:base()},d)).toBe('descartado');
});
it('un timeout deja el intento bloqueado y no cambia de canal',async()=>{
  let llamadas=0, libre=true;
  const d={ahora:()=>T,activo:true,reservar:async()=>{if(!libre)return null;libre=false;return {id:'abc'}},
    enviar:async()=>{llamadas++;throw Error('timeout')}};
  const estados=await Promise.all(Array.from({length:40},()=>procesarSeguimiento({datos:base()},d)));
  expect(llamadas).toBe(1);
  expect(estados.filter(e=>e==='incierto')).toHaveLength(1);
  expect(await procesarSeguimiento({datos:base()},d)).toBe('descartado');
});
