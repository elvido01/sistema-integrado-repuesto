// (06/12/2026) Padres y teléfonos ya no bloquean la inscripción: solo se avisa.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { faltanContactos, telefonoFamilia } from '@/lib/colegio';

describe('faltanContactos', () => {
  it('familia completa → nada que avisar', () => {
    const r = faltanContactos({ madre_nombre: 'Ana', madre_celular: '809-000-0000', padre_telefono: '809-000-0001' });
    expect(r).toEqual({ falta: [], sinRecordatorios: false });
  });
  it('sin padres ni teléfonos → avisa todo y que no habrá recordatorios', () => {
    const r = faltanContactos({});
    expect(r.falta).toHaveLength(3);
    expect(r.sinRecordatorios).toBe(true);
  });
  it('el número en «Teléfono» cuenta igual que en «Celular»', () => {
    const r = faltanContactos({ padre_nombre: 'José', madre_telefono: '8090000000', padre_telefono: '8090000001' });
    expect(r.falta).toEqual([]);
  });
  it('solo el tutor con teléfono: faltan los de madre y padre, pero sí recibe recordatorios', () => {
    const r = faltanContactos({ tutor_nombre: 'Tía', tutor_telefono: '809-111-2222' });
    expect(r.falta).toEqual(['el teléfono de la madre', 'el teléfono del padre']);
    expect(r.sinRecordatorios).toBe(false);
  });
  it('número corto no cuenta', () => {
    expect(faltanContactos({ madre_nombre: 'A', madre_celular: '809', padre_celular: '8090000000' }).falta).toEqual(['el teléfono de la madre']);
  });
});

describe('telefonoFamilia', () => {
  it('tutor primero, luego madre (celular, teléfono), luego padre, luego residencial', () => {
    expect(telefonoFamilia({ tutor_telefono: '809-111-1111', madre_celular: '809-222-2222' })).toBe('809-111-1111');
    expect(telefonoFamilia({ madre_telefono: '809-333-3333', padre_celular: '809-444-4444' })).toBe('809-333-3333');
    expect(telefonoFamilia({ padre_telefono: '809-555-5555' })).toBe('809-555-5555');
    expect(telefonoFamilia({ telefono_residencial: '809-666-6666' })).toBe('809-666-6666');
    expect(telefonoFamilia({})).toBe('');
    expect(telefonoFamilia(null)).toBe('');
  });
});

describe('el formulario ya no bloquea por padres ni teléfonos', () => {
  const ui = readFileSync(new URL('../src/components/colegio/EstudianteFormModal.jsx', import.meta.url), 'utf8');
  it('sin los onError de padres/teléfonos y con el aviso', () => {
    expect(ui).not.toMatch(/Faltan los padres|Falta el teléfono de la madre|Falta el teléfono del padre/);
    expect(ui).toMatch(/faltanContactos\(fam\)/);
    expect(ui).toMatch(/no recibirá recordatorios de pago/);
  });
  it('lo demás sigue obligatorio (nombres, curso, mensualidad, foto)', () => {
    expect(ui).toMatch(/Escribe nombres y apellidos/);
    expect(ui).toMatch(/Escoge curso y tanda/);
    expect(ui).toMatch(/Falta la mensualidad/);
    expect(ui).toMatch(/La foto del estudiante es obligatoria/);
  });
});
