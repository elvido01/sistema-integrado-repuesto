// Luna 2.9.2.3 — UN turno en un proceso independiente: lee el estado del almacén local, atiende, guarda y termina.
// Lo usa probar-memoria-persistente.mjs (cada llamada es un proceso nuevo). argv[2] = directorio, argv[3] = clave del paso.
import { AlmacenLocal } from '../../supabase/functions/_shared/luna2923/almacen.mjs';
import { PASOS, turnoMemoria } from './casos-memoria.mjs';
import { crearProveedores } from './proveedorPrueba.mjs';

const paso = PASOS.find((x) => x.k === process.argv[3]);
const almacen = new AlmacenLocal(process.argv[2]);
const prov = crearProveedores('memoria');
const { estado, salida } = await turnoMemoria(paso, almacen.leer(paso.tenant, paso.conv), prov.nuevo());
prov.cerrar();
almacen.guardar(paso.tenant, paso.conv, estado);
const r = prov.resumen();
process.stdout.write(JSON.stringify({ ...salida, pid: `${process.pid}-${performance.timeOrigin}`, llamadas: r.llamadas || 0, modelos: r.modelos_respuesta || [], costo_usd: r.costo_oficial_usd || 0 }));
