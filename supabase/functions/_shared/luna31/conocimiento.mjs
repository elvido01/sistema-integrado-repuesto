// Luna 3.1 / 3.1.1 — conocimiento comercial SUPERVISADO aplicado al motor (determinista, sin red, sin IA).
//
// El conocimiento lo aprueba una persona en el Centro de Aprendizaje (luna_conocimiento.*). Aquí solo llega lo
// APROBADO y vigente de UNA empresa (luna31_conocimiento_vigente). Nada de esto cambia instrucciones de sistema:
// son datos estructurados que el motor usa para BUSCAR. Precios y existencias NUNCA salen de aquí: se leen del
// inventario en cada turno.
//
// 3.1.1 (auditoría de Codex): este módulo NO confía en quien le pasa las filas. Cada fila debe traer, ella misma,
//   · estado === 'aprobada' (ausente, null, vacío o cualquier otro estado = se ignora);
//   · tenant_id igual al de la empresa que atiende (sin empresa en el índice = no se usa NADA);
//   · aprobación humana verificable (aprobado_por + aprobado_en; en compatibilidades responsable + validado_en);
//   · versión válida, tipo permitido, sin conflicto abierto, sin caducar y datos completos.
// Compatibilidades: una relación condicionada (año, versión, medida, variante) NUNCA sale como confirmada si falta
// el dato del cliente; el motor pregunta ese dato. Dos relaciones que se contradicen = no se confirma nada.
//
// Tipos que el motor usa:
//   expresion      «guardafango» = guardalodo (solo sinónimo exacto, nombre alternativo, error de escritura o coloquial
//                  reemplazan texto; un componente relacionado, conjunto o variante NO es sinónimo)
//   moto           alias y errores frecuentes de un modelo registrado («strykers» → STRYKER)
//   familia        «centro de cloche»: buscar el centro solo y el completo, exigir «centro», preguntar cuál
//   asociacion     esta pieza (+ moto) → estos códigos del inventario (precio y existencia del momento)
//   compatibilidad producto × modelo (× marca, variante, años): ver evaluarCompat
// Los tipos 'politica' y relaciones informativas se guardan y se muestran, pero el motor no los aplica todavía.
import { plano } from '../luna29/texto.mjs';

export const VERSION_CONOCIMIENTO = 'conocimiento-31.1.1';
export const RELACIONES_REEMPLAZO = new Set(['sinonimo_exacto', 'nombre_alternativo', 'error_escritura', 'coloquial']);
export const RELACIONES = ['sinonimo_exacto', 'nombre_alternativo', 'error_escritura', 'coloquial', 'componente_relacionado', 'conjunto_completo', 'variante', 'compatibilidad'];
export const COMPAT = ['compatible', 'compatible_condicion', 'segun_anio', 'segun_version', 'segun_medida', 'requiere_adaptacion', 'no_compatible', 'pendiente'];
export const TIPOS_MOTOR = new Set(['expresion', 'moto', 'familia', 'asociacion']);
/** Estados de una compatibilidad evaluada para (producto, moto del cliente). */
export const ESTADOS_COMPAT = ['COMPATIBLE_CONFIRMADO', 'COMPATIBLE_CONDICIONAL', 'REQUIERE_ANIO', 'REQUIERE_VERSION', 'REQUIERE_MEDIDA', 'REQUIERE_CILINDRADA',
  'REQUIERE_FOTOGRAFIA', 'REQUIERE_CONFIRMACION_HUMANA', 'NO_COMPATIBLE', 'FUERA_DE_RANGO', 'SIN_EVIDENCIA', 'CONFLICTO'];
const AMBITOS = new Set(['texto', 'marca', 'modelo', 'pieza', 'posicion', 'lado', 'color']);
const TIPO_DICC = { sinonimo_exacto: 'sinonimo', nombre_alternativo: 'alias', error_escritura: 'correccion', coloquial: 'regional' };
// Piezas de seguridad: una compatibilidad sin evidencia técnica escrita no se confirma nunca.
const SEGURIDAD = /fren|banda|pastilla|zapata|caliper|mordaza|llanta|aro|rueda|rin|amortigu|suspens|barra|horquilla|direcci|manubrio|timon|rolinera_direccion|tijera/;
const OPUESTOS = [['delantero', 'trasero'], ['derecho', 'izquierdo'], ['disco', 'tambor']];

// Solo letras, números y espacios cortos: un conocimiento no puede traer órdenes, enlaces ni precios.
const palabra = (x, n = 60) => plano(String(x ?? '')).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const lista = (x, n = 12) => (Array.isArray(x) ? x : []).map((v) => palabra(v)).filter(Boolean).slice(0, n);
const claveModelo = (s) => plano(s).replace(/ /g, '');
const esUuid = (x) => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const fecha = (x) => { const t = Date.parse(x); return Number.isFinite(t) ? t : null; };

/**
 * ¿Esta fila se puede usar? Devuelve null si sí, o el motivo si no. Se aplica a TODO tipo (también los futuros).
 * `aprobacion` = [campo de la persona, campo de la fecha] según la tabla de origen.
 */
export function motivoRechazo(f, tenant, ahora = Date.now(), aprobacion = ['aprobado_por', 'aprobado_en']) {
  if (!f || typeof f !== 'object') return 'fila vacía';
  if (f.estado !== 'aprobada') return 'estado ' + (f.estado == null || f.estado === '' ? 'ausente' : f.estado);
  if (!esUuid(tenant)) return 'índice sin empresa';
  if (!esUuid(f.tenant_id)) return 'fila sin empresa';
  if (f.tenant_id !== tenant) return 'otra empresa';
  if (!f[aprobacion[0]] || !fecha(f[aprobacion[1]])) return 'sin aprobación humana verificable';
  if (!(Number.isInteger(Number(f.version)) && Number(f.version) >= 1)) return 'versión inválida';
  if (f.en_conflicto === true || f.conflicto_abierto === true) return 'conflicto pendiente';
  if (f.caduca_en && (fecha(f.caduca_en) ?? 0) <= ahora) return 'caducado';
  return null;
}

/** Convierte las filas aprobadas en un índice que el motor consulta. Filas inválidas se ignoran (se cuentan, con su motivo). */
export function indiceConocimiento(filas = {}, { tenant = null, ahora = Date.now() } = {}) {
  const ix = { version: VERSION_CONOCIMIENTO, tenant: esUuid(tenant) ? tenant : null, diccionario: [], familias: [], asociaciones: [], compat: [], ignorados: 0, total: 0, motivos: {} };
  const ignorar = (m) => { ix.ignorados++; ix.motivos[m] = (ix.motivos[m] || 0) + 1; };
  const rows = Array.isArray(filas) ? filas : Array.isArray(filas?.conocimientos) ? filas.conocimientos : [];
  for (const f of rows) {
    ix.total++;
    const no = motivoRechazo(f, ix.tenant, ahora);
    if (no) { ignorar(no); continue; }
    if (!TIPOS_MOTOR.has(f.tipo)) { ignorar('tipo no permitido'); continue; }
    const d = f.datos && typeof f.datos === 'object' ? f.datos : {};
    const version = Number(f.version);
    if (f.tipo === 'expresion') {
      const expresion = palabra(d.expresion), interpretacion = palabra(d.interpretacion);
      const ambito = AMBITOS.has(d.ambito) ? d.ambito : 'pieza';
      if (!expresion || !interpretacion || expresion === interpretacion || !RELACIONES_REEMPLAZO.has(d.relacion)) { ignorar('datos incompletos o relación que no reemplaza'); continue; }
      ix.diccionario.push({ expresion, interpretacion, ambito, tipo: TIPO_DICC[d.relacion], confianza: 0.92, ambiguo: false, estado: 'aprobada', fuente: 'empresa', conocimiento_id: f.id, version });
    } else if (f.tipo === 'moto') {
      const modelo = palabra(d.modelo, 40);
      if (!modelo) { ignorar('datos incompletos'); continue; }
      for (const a of [...lista(d.alias), ...lista(d.errores)]) if (a && a !== modelo) ix.diccionario.push({ expresion: a, interpretacion: modelo, ambito: 'modelo', tipo: 'alias', confianza: 0.92, ambiguo: false, estado: 'aprobada', fuente: 'empresa', conocimiento_id: f.id, version });
    } else if (f.tipo === 'familia') {
      const concepto = palabra(d.concepto, 30).replace(/ /g, '_');
      const buscar = lista(d.buscar, 6), exigir = lista(d.exigir, 4), expresiones = lista(d.expresiones, 12);
      if (!concepto || (!buscar.length && !exigir.length)) { ignorar('datos incompletos'); continue; }
      ix.familias.push({ id: f.id, version, concepto, buscar, exigir, expresiones, modelos: lista(d.modelos, 20).map(claveModelo),
        regla: ['preguntar_variante', 'ofrecer_ambas', 'solo_buscar'].includes(d.regla) ? d.regla : 'solo_buscar' });
    } else if (f.tipo === 'asociacion') {
      const concepto = palabra(d.concepto, 30).replace(/ /g, '_');
      const productos = (Array.isArray(d.productos) ? d.productos : []).map((p) => ({ codigo: String(p?.codigo || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 30), producto_id: esUuid(p?.producto_id) ? p.producto_id : null })).filter((p) => p.codigo).slice(0, 6);
      if (!concepto || !productos.length) { ignorar('datos incompletos'); continue; }
      ix.asociaciones.push({ id: f.id, version, concepto, exigir: lista(d.exigir, 4), expresiones: lista(d.expresiones, 12), modelos: lista(d.modelos, 20).map(claveModelo), productos });
    }
  }
  for (const c of Array.isArray(filas?.compatibilidades) ? filas.compatibilidades : []) {
    ix.total++;
    const no = motivoRechazo(c, ix.tenant, ahora, ['responsable', 'validado_en']);
    if (no) { ignorar('compatibilidad: ' + no); continue; }
    if (!COMPAT.includes(c.relacion) || c.relacion === 'pendiente' || !(c.codigo || c.producto_id) || !palabra(c.modelo, 60)) { ignorar('compatibilidad: datos incompletos'); continue; }
    const desde = Number(c.anio_desde) || null, hasta = Number(c.anio_hasta) || null;
    if (desde && hasta && desde > hasta) { ignorar('compatibilidad: años invertidos'); continue; }
    ix.compat.push({ id: c.id, version: Number(c.version), codigo: String(c.codigo || ''), producto_id: esUuid(c.producto_id) ? c.producto_id : null, modelo: claveModelo(c.modelo), modelo_texto: palabra(c.modelo, 60),
      marca: c.marca ? claveModelo(c.marca) : null, variante: lista(String(c.variante || '').split(/[ ,/]+/), 4), relacion: c.relacion, anio_desde: desde, anio_hasta: hasta,
      condicion: palabra(c.condicion, 120) || null, critica: c.critica === true, evidencia: c.evidencia_ok === true || !!palabra(c.evidencia, 300) });
  }
  return ix;
}

/** ¿Aplica una familia/asociación a este artículo? Concepto igual + palabras exigidas (o una expresión) + moto si la limita. */
function aplica(regla, item, moto) {
  if (regla.concepto !== item.k) return false;
  const frase = ' ' + plano(item.frase || item.texto || '') + ' ';
  const porExpresion = regla.expresiones.some((e) => frase.includes(' ' + e + ' '));
  const porExigir = regla.exigir.length > 0 && regla.exigir.every((w) => frase.includes(' ' + w + ' ') || frase.includes(' ' + w));
  if (!porExpresion && !porExigir) return false;
  if (regla.modelos.length) {
    const m = moto?.modelo ? claveModelo(moto.modelo) : moto?.modelo_texto ? claveModelo(moto.modelo_texto) : null;
    if (!m || !regla.modelos.some((x) => m.startsWith(x) || x.startsWith(m))) return false;
  }
  return true;
}

/** Lo que el conocimiento aprobado le dice al buscador sobre ESTE artículo. */
export function conocimientoParaItem(ix, item, moto) {
  if (!ix || !ix.tenant || !item?.k) return null;
  const familias = ix.familias.filter((f) => aplica(f, item, moto));
  const asociaciones = ix.asociaciones.filter((a) => aplica(a, item, moto));
  if (!familias.length && !asociaciones.length) return null;
  return {
    usados: [...familias, ...asociaciones].map((x) => ({ id: x.id, version: x.version })),
    buscar: [...new Set(familias.flatMap((f) => f.buscar))],
    exigir: [...new Set(familias.flatMap((f) => f.exigir))],
    preguntarVariante: familias.some((f) => f.regla === 'preguntar_variante'),
    codigos: [...new Set(asociaciones.flatMap((a) => a.productos.map((p) => p.codigo)))],
  };
}

const rango = (c) => (c.anio_desde && c.anio_hasta ? `entre ${c.anio_desde} y ${c.anio_hasta}` : c.anio_desde ? `desde el año ${c.anio_desde}` : c.anio_hasta ? `hasta el año ${c.anio_hasta}` : '');
const cubre = (c, anio) => (!c.anio_desde || anio >= c.anio_desde) && (!c.anio_hasta || anio <= c.anio_hasta);
/** Los rangos juntos cubren todos los años (sin huecos, abiertos por los dos lados). */
function cubrenTodo(rs) {
  if (rs.some((c) => !c.anio_desde && !c.anio_hasta)) return true;
  const o = [...rs].sort((a, b) => (a.anio_desde || 0) - (b.anio_desde || 0));
  if (o[0].anio_desde) return false;
  let fin = o[0].anio_hasta;
  for (const c of o.slice(1)) { if (fin == null) return true; if (!c.anio_desde || c.anio_desde > fin + 1) return false; fin = c.anio_hasta == null ? null : Math.max(fin, c.anio_hasta); }
  return fin == null;
}

/**
 * Compatibilidad aprobada para (producto, moto del cliente, artículo pedido). null = no hay conocimiento que aplique.
 * Devuelve { estado, relacion, ids, condicion, motivo, pregunta }. Nunca infiere por cilindrada ni por parecido.
 */
export function evaluarCompat(ix, fila, moto, item = null) {
  if (!ix?.tenant || !ix?.compat?.length || !fila || !moto || !(moto.modelo || moto.modelo_texto)) return null;
  if (fila.tenant_id && fila.tenant_id !== ix.tenant) return null; // producto de otra empresa con el mismo código
  const m = claveModelo(moto.modelo || moto.modelo_texto);
  const marcaMoto = moto.marca ? claveModelo(moto.marca) : null;
  const delProducto = ix.compat.filter((x) => (x.producto_id && fila.id ? x.producto_id === fila.id : x.codigo && x.codigo === fila.codigo) && x.modelo === m
    && !(x.marca && marcaMoto && x.marca !== marcaMoto));
  if (!delProducto.length) return null;
  const frase = ' ' + plano([item?.frase, item?.texto, item?.posicion, item?.lado, item?.medida, moto.texto, moto.version].filter(Boolean).join(' ')) + ' ';
  const dice = (w) => frase.includes(' ' + w);
  // Variante: si el cliente dijo la contraria, esa relación no es de su pieza; si no dijo nada, se pregunta.
  const conVariante = [], faltaVariante = [];
  for (const c of delProducto) {
    if (!c.variante.length) { conVariante.push(c); continue; }
    if (c.variante.some((v) => OPUESTOS.some(([a, b]) => (v.startsWith(a) && dice(b)) || (v.startsWith(b) && dice(a))))) continue;
    if (c.variante.every((v) => dice(v))) conVariante.push(c); else faltaVariante.push(c);
  }
  const base = (estado, rs, extra = {}) => ({ estado, ids: rs.map((c) => ({ id: c.id, version: c.version })), relacion: rs[0]?.relacion || null, condicion: rs[0]?.condicion || null, ...extra });
  const nombreMoto = delProducto[0].modelo_texto.toUpperCase();
  if (!conVariante.length && faltaVariante.length) {
    return base('REQUIERE_VERSION', faltaVariante, { motivo: `registrada solo para la versión ${faltaVariante[0].variante.join(' ')}`, pregunta: `¿Tu pieza es ${faltaVariante[0].variante.join(' ')}?` });
  }
  if (!conVariante.length) return null;
  // Años.
  const anio = Number(moto.anio) || null;
  let aplican;
  if (anio) {
    aplican = conVariante.filter((c) => cubre(c, anio));
    if (!aplican.length) return base('FUERA_DE_RANGO', conVariante, { motivo: `la compatibilidad registrada es ${rango(conVariante[0])}; la moto es ${anio}` });
  } else {
    const relaciones = new Set(conVariante.map((c) => c.relacion));
    const conAnios = conVariante.filter((c) => c.anio_desde || c.anio_hasta);
    if (conAnios.length && !(relaciones.size === 1 && cubrenTodo(conVariante))) {
      return base('REQUIERE_ANIO', conAnios, { motivo: `registrada para la ${nombreMoto} ${rango(conAnios[0])}`,
        pregunta: `Tengo una opción registrada para la ${nombreMoto} ${rango(conAnios[0])}. ¿De qué año es la tuya para confirmar que te sirve?` });
    }
    aplican = conVariante;
  }
  // Contradicción entre relaciones aprobadas que aplican al mismo caso: no se confirma nada, se pide revisión.
  const tipos = new Set(aplican.map((c) => (c.relacion === 'no_compatible' ? 'no' : c.relacion === 'compatible' ? 'si' : c.relacion)));
  if (tipos.size > 1 && (tipos.has('no') || tipos.has('si'))) return base('CONFLICTO', aplican, { motivo: 'dos compatibilidades aprobadas se contradicen: requiere revisión' });
  const c = aplican[0];
  if (c.relacion === 'no_compatible') return base('NO_COMPATIBLE', [c]);
  // Pieza de seguridad: sin evidencia técnica escrita no se confirma (la base ya lo exige; aquí también).
  if ((c.critica || SEGURIDAD.test(String(item?.k || ''))) && !c.evidencia) return base('REQUIERE_CONFIRMACION_HUMANA', [c], { motivo: 'pieza de seguridad sin evidencia técnica registrada' });
  if (c.relacion === 'segun_anio') return anio ? base('COMPATIBLE_CONDICIONAL', [c], { motivo: c.condicion || 'según el año' })
    : base('REQUIERE_ANIO', [c], { motivo: `depende del año en la ${nombreMoto}`, pregunta: `¿De qué año es tu ${nombreMoto}? Así confirmo que te sirve.` });
  if (c.relacion === 'segun_version') return base('REQUIERE_VERSION', [c], { motivo: c.condicion || 'depende de la versión', pregunta: `¿Qué versión es tu ${nombreMoto}?` });
  if (c.relacion === 'segun_medida') return base('REQUIERE_MEDIDA', [c], { motivo: c.condicion || 'depende de la medida', pregunta: '¿Qué medida tiene la tuya?' });
  if (c.relacion === 'compatible_condicion' || c.relacion === 'requiere_adaptacion') return base('COMPATIBLE_CONDICIONAL', [c], { motivo: c.condicion || c.relacion.replace(/_/g, ' ') });
  return base('COMPATIBLE_CONFIRMADO', [c]);
}

/** Compatibilidad 3.1 (se mantiene para quien la usaba): solo la relación CONFIRMADA o «no compatible»; lo demás = null. */
export function compatDe(ix, fila, moto, item = null) {
  const e = evaluarCompat(ix, fila, moto, item);
  if (!e) return null;
  if (e.estado === 'COMPATIBLE_CONFIRMADO') return { id: e.ids[0].id, relacion: 'compatible', estado: e.estado };
  if (e.estado === 'NO_COMPATIBLE') return { id: e.ids[0].id, relacion: 'no_compatible', estado: e.estado };
  return null;
}

/** Diccionario de la empresa (para unirDiccionario/normalizar del motor). Sin empresa en el índice: vacío. */
export const diccionarioDe = (ix) => (ix?.tenant ? ix.diccionario || [] : []);

/** Huella del conocimiento que entra a un turno (para la caché del laboratorio y la auditoría): ids + versiones, sin contenido. */
export function huellaConocimiento(ix) {
  if (!ix?.tenant) return 'ninguno';
  const ids = [...ix.diccionario.map((d) => `${d.conocimiento_id}@${d.version}`), ...ix.familias.map((f) => `${f.id}@${f.version}`), ...ix.asociaciones.map((a) => `${a.id}@${a.version}`), ...ix.compat.map((c) => `${c.id}@${c.version}`)];
  return [...new Set(ids)].sort().join(',') || 'vacio';
}
