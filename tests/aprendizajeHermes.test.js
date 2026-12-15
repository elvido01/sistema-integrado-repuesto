import { describe, it, expect } from 'vitest';
import { propuestasHermes } from '../src/lib/aprendizajeHermes.mjs';

describe('propuestasHermes', () => {
  it('ignora claves desconocidas y datos inválidos', () => {
    const r = propuestasHermes([
      { clave: 'precio', a_favor: 9, en_contra: 0 },
      { clave: 'foto', a_favor: -1, en_contra: 0 },
      { clave: 'foto', a_favor: '3', en_contra: 1 },
      { clave: 'modelo', a_favor: 2.5, en_contra: 1 },
      null,
      'texto'
    ]);
    expect(r).toEqual([]);
  });

  it('devuelve lista vacía si la entrada no es un arreglo', () => {
    expect(propuestasHermes(null)).toEqual([]);
    expect(propuestasHermes(undefined)).toEqual([]);
    expect(propuestasHermes({ clave: 'foto' })).toEqual([]);
  });

  it('no propone por debajo del umbral de 5 hilos', () => {
    const [p] = propuestasHermes([{ clave: 'foto', a_favor: 3, en_contra: 1 }]);
    expect(p.estado).toBe('insuficiente');
    expect(p.texto).toBeNull();
  });

  it('propone agregar con relación 2:1 y suma filas duplicadas', () => {
    const [p] = propuestasHermes([
      { clave: 'envio', a_favor: 3, en_contra: 1 },
      { clave: 'envio', a_favor: 3, en_contra: 2 }
    ]);
    expect(p).toMatchObject({ a_favor: 6, en_contra: 3, total: 9, estado: 'agregar' });
    expect(p.texto).toContain('envío');
    expect(p.texto).toContain('seguridad');
  });

  it('propone reducir sin eliminar requisitos de seguridad', () => {
    const [p] = propuestasHermes([{ clave: 'medida', a_favor: 1, en_contra: 8 }]);
    expect(p.estado).toBe('reducir');
    expect(p.texto).toContain('no repetir');
    expect(p.texto).toContain('seguridad');
  });

  it('marca revisión sin propuesta ante empate o conflicto', () => {
    const r = propuestasHermes([
      { clave: 'cierre', a_favor: 4, en_contra: 4 },
      { clave: 'modelo', a_favor: 5, en_contra: 3 }
    ]);
    expect(r.map((p) => p.clave)).toEqual(['modelo', 'cierre']);
    for (const p of r) {
      expect(p.estado).toBe('revision');
      expect(p.texto).toBeNull();
    }
  });
});
