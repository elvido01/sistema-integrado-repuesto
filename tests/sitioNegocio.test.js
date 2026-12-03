import { describe, it, expect } from 'vitest';
import { negocioDelDominio, dominioDeTienda, haySesionGuardada } from '../src/lib/sitioNegocio.js';

const almacen = (claves) => ({ length: claves.length, key: (i) => claves[i] });

describe('sitioNegocio (página pública de repuestosmorla.com)', () => {
  it('reconoce el dominio con y sin www, y nada más', () => {
    expect(negocioDelDominio('repuestosmorla.com')).toBeTruthy();
    expect(negocioDelDominio('WWW.repuestosmorla.com')).toBeTruthy();
    expect(negocioDelDominio('motoflow.com.do')).toBeNull();
    expect(negocioDelDominio('repuestos-morla.pages.dev')).toBeNull();
  });
  it('la tienda usa el dominio viejo de Pages; los demás dominios quedan igual', () => {
    expect(dominioDeTienda('www.repuestosmorla.com')).toBe('repuestos-morla.pages.dev');
    expect(dominioDeTienda('repuestos-morla.pages.dev')).toBe('repuestos-morla.pages.dev');
  });
  it('con sesión guardada el personal sigue directo al sistema', () => {
    expect(haySesionGuardada(almacen(['otra', 'sb-abc123-auth-token']))).toBe(true);
    expect(haySesionGuardada(almacen(['otra']))).toBe(false);
    expect(haySesionGuardada(null)).toBe(false);
  });
});
