import { afterEach, expect, it, vi } from 'vitest';
import { ponerFotoProducto } from '../src/lib/fotoProducto';

const mocks = vi.hoisted(() => ({
  upload: vi.fn(async () => ({ error: null })),
  remove: vi.fn(async () => ({})),
  getPublicUrl: () => ({ data: { publicUrl: 'nueva.jpg' } }),
  rpc: vi.fn(async () => ({ error: null })),
}));
vi.mock('@/lib/customSupabaseClient', () => ({
  supabase: { storage: { from: () => mocks }, rpc: mocks.rpc },
}));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const producto = { id: 'demo', codigo: '011985', descripcion: 'Kit', imagen_url: 'anterior.jpg' };
function simularFoto(verificar) {
  vi.stubGlobal('Image', class {
    width = 120;
    height = 80;
    set src(url) { if (url) this.onload(); }
  });
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  vi.stubGlobal('document', { createElement: () => ({
    getContext: () => ({ drawImage: vi.fn(), fillRect: vi.fn() }),
    toBlob: cb => cb(new Blob(['kit'])),
  }) });
  return ponerFotoProducto({ tenantId: 'empresa', producto, archivo: new Blob(['recorte']), verificar });
}

it('si otra persona cambió la foto, retira solo la nueva carga sin llamar al guardado', async () => {
  await expect(simularFoto(async () => ({ ...producto, imagen_url: 'otra.jpg' }))).rejects.toThrow('cambió');
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.remove).toHaveBeenCalledWith([mocks.upload.mock.calls[0][0]]);
});

it('al aceptar el reemplazo solo envía el id y la nueva imagen', async () => {
  await expect(simularFoto(async () => producto)).resolves.toBe('nueva.jpg');
  expect(mocks.rpc).toHaveBeenCalledWith('equipo_foto_guardar', { p_producto_id: 'demo', p_url: 'nueva.jpg' });
  expect(mocks.remove).not.toHaveBeenCalled();
});
