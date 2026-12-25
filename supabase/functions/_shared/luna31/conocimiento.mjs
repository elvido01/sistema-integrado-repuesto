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
//
// 3.1.2 (auditoría de Codex sobre 3.1.1): los modelos, marcas y versiones se comparan como IDENTIFICADORES pieza por
//   pieza (luna312/afirmaciones: V1 ≠ V10, PRO ≠ PROXIMA, CG150 ≠ CG1500) y lo que dijo el cliente lleva polaridad
//   («No es Sport» NIEGA Sport). Una marca exigida y no confirmada se pregunta. Coincidencia parcial = candidata, nunca
//   confirmación. Varias relaciones: gana la más específica y, a igual especificidad, una contradicción = CONFLICTO.
import { plano } from '../luna29/texto.mjs';
import { compararId, claveId, polaridad, leerAfirmaciones, DIMENSION } from '../luna312/afirmaciones.mjs';

export const VERSION_CONOCIMIENTO = 'conocimiento-31.2';
export const RELACIONES_REEMPLAZO = new Set(['sinonimo_exacto', 'nombre_alternativo', 'error_escritura', 'coloquial']);
export const RELACIONES = ['sinonimo_exacto', 'nombre_alternativo', 'error_escritura', 'coloquial', 'componente_relacionado', 'conjunto_completo', 'variante', 'compatibilidad'];
export const COMPAT = ['compatible', 'compatible_condicion', 'segun_anio', 'segun_version', 'segun_medida', 'requiere_adaptacion', 'no_compatible', 'pendiente'];
/** Formas de escribir la misma expresión (máx. 12): «posapies» → «posapie»; «suelas del freno» → «suelitas de freno»; «cerebro» → «serebro». */
export function formasDe(expresion) {
  const ws = String(expresion || '').split(' ').filter(Boolean);
  if (!ws.length || ws.length > 4) return [];
  const pal = (w) => {
    if (w.length < 4 || ['de', 'del', 'la', 'el', 'los', 'las'].includes(w)) return [w];
    const f = new Set([w]);
    const sing = /[aeo]s$/.test(w) ? w.slice(0, -1) : w, plur = /[aeo]$/.test(w) ? w + 's' : w;
    for (const x of [sing, plur]) f.add(x);
    const m = sing.match(/^(.{3,})([ao])$/);
    if (m) { f.add(m[1] + 'it' + m[2]); f.add(m[1] + 'it' + m[2] + 's'); }
    for (const x of [...f]) { const ses = x.replace(/c(?=[ei])/g, 's').replace(/z/g, 's'); if (ses !== x) f.add(ses); }
    return [...f];
  };
  // Solo cambia el núcleo (la primera palabra) y «de»/«del»; el resto queda como lo aprobó el dueño.
  const resto = ws.slice(1);
  const restos = resto.includes('del') ? [resto.join(' '), resto.map((w) => (w === 'del' ? 'de' : w)).join(' ')] : resto.includes('de') ? [resto.join(' '), resto.map((w) => (w === 'de' ? 'del' : w)).join(' ')] : [resto.join(' ')];
  const out = pal(ws[0]).flatMap((h) => restos.map((r) => (r ? h + ' ' + r : h)));
  return [...new Set(out)].filter((x) => x !== expresion).slice(0, 12);
}
export const TIPOS_MOTOR = new Set(['expresion', 'moto', 'familia', 'asociacion']);
/** Estados de una compatibilidad evaluada para (producto, moto del cliente). */
export const ESTADOS_COMPAT = ['COMPATIBLE_CONFIRMADO', 'COMPATIBLE_CONDICIONAL', 'REQUIERE_MARCA', 'REQUIERE_MODELO', 'REQUIERE_ANIO', 'REQUIERE_VERSION',
  'REQUIERE_CILINDRADA', 'REQUIERE_MEDIDA', 'REQUIERE_LADO', 'REQUIERE_POSICION', 'REQUIERE_TIPO_FRENO', 'REQUIERE_FOTOGRAFIA', 'REQUIERE_CONFIRMACION_HUMANA',
  'SIN_EVIDENCIA', 'FUERA_DE_RANGO', 'NO_COMPATIBLE', 'CONFLICTO'];
const AMBITOS = new Set(['texto', 'marca', 'modelo', 'pieza', 'posicion', 'lado', 'color']);
const TIPO_DICC = { sinonimo_exacto: 'sinonimo', nombre_alternativo: 'alias', error_escritura: 'correccion', coloquial: 'regional' };
// Piezas de seguridad: una compatibilidad sin evidencia técnica escrita no se confirma nunca.
// 3.1.2: por CLAVE de pieza (antes era una búsqueda de letras: «faro» contenía «aro»). Frenos, dirección, suspensión,
// ruedas, ejes, rodamientos y estructura. Manecilla, bomba, manguera y cable cuentan si el cliente dice «freno».
export const PIEZAS_SEGURIDAD = new Set(['pedal_freno', 'palanca_freno', 'caliper', 'banda', 'pastilla', 'disco', 'tambor', 'aro', 'rayo', 'goma', 'eje',
  'rodamiento', 'amortiguador', 'barra', 'botella', 'timon', 'taza', 'brazo', 'catre']);
const FRENO_SI_LO_DICE = new Set(['manesilla', 'bomba', 'manguera', 'cable', 'kit']);
const OTROS_NOMBRES_SEGURIDAD = /^(?:fren\w*|llanta|rueda|rin|neumatico|zapata|mordaza|suspension|horquilla|direccion|manubrio|rolinera|balinera|cojinete|chasis|basculante|tijera)$/;
export const esSeguridad = (item) => {
  if (!item) return false;
  const partes = String(item.k || '').split('_');
  if (partes.some((p) => PIEZAS_SEGURIDAD.has(p) || OTROS_NOMBRES_SEGURIDAD.test(p))) return true;
  return FRENO_SI_LO_DICE.has(String(item.k || '')) && /\bfren/.test(plano([item.frase, item.texto].filter(Boolean).join(' ')));
};
const VIGENCIA_SEGURIDAD_MS = 2 * 365 * 86400000; // una compatibilidad de seguridad validada hace más de 2 años se revisa

// Solo letras, números y espacios cortos: un conocimiento no puede traer órdenes, enlaces ni precios.
const palabra = (x, n = 60) => plano(String(x ?? '')).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const lista = (x, n = 12) => (Array.isArray(x) ? x : []).map((v) => palabra(v)).filter(Boolean).slice(0, n);
// 3.1.2: la variante es una FRASE («super standard» es una sola versión, no «super» + «standard»). Si todas sus palabras
// son lado/posición/freno/alimentación («delantero derecho»), cada una se evalúa por separado.
const variantes = (x) => String(x || '').split(/[,/;]+/).map((v) => palabra(v, 40)).filter(Boolean)
  .flatMap((v) => (v.split(' ').every((w) => DIMENSION[claveId(w)]) ? v.split(' ') : [v])).slice(0, 4);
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
  const ix = { version: VERSION_CONOCIMIENTO, tenant: esUuid(tenant) ? tenant : null, diccionario: [], familias: [], asociaciones: [], compat: [], marcaDeModelo: {}, ignorados: 0, total: 0, motivos: {} };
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
      // 3.1.2 (G1/G2/G5): la MISMA expresión aprobada dicha de otra forma: singular/plural, diminutivo, seseo, «de»/«del».
      // No es un sinónimo nuevo (no se guarda nada): son formas de lo que el dueño ya aprobó, con menos confianza.
      for (const v of formasDe(expresion)) if (v !== interpretacion && !ix.diccionario.some((x) => x.expresion === v)) ix.diccionario.push({ expresion: v, interpretacion, ambito, tipo: TIPO_DICC[d.relacion], confianza: 0.85, ambiguo: false, estado: 'aprobada', fuente: 'empresa', conocimiento_id: f.id, version, forma_de: expresion });
    } else if (f.tipo === 'moto') {
      const modelo = palabra(d.modelo, 40);
      if (!modelo) { ignorar('datos incompletos'); continue; }
      for (const a of [...lista(d.alias), ...lista(d.errores)]) if (a && a !== modelo) ix.diccionario.push({ expresion: a, interpretacion: modelo, ambito: 'modelo', tipo: 'alias', confianza: 0.92, ambiguo: false, estado: 'aprobada', fuente: 'empresa', conocimiento_id: f.id, version });
      // 3.1.2: «este modelo solo lo hace esta marca» (lo aprobó una persona): no se pregunta la marca de una Stryker.
      if (palabra(d.marca, 30)) ix.marcaDeModelo[claveId(modelo)] = { marca: claveId(d.marca), id: f.id, version };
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
      marca: palabra(c.marca, 30) ? claveId(c.marca) : null, marca_texto: palabra(c.marca, 30) || null, variante: variantes(c.variante), relacion: c.relacion, anio_desde: desde, anio_hasta: hasta,
      condicion: palabra(c.condicion, 120) || null, critica: c.critica === true, evidencia: c.evidencia_ok === true || !!palabra(c.evidencia, 300), validado_en: fecha(c.validado_en) });
  }
  return ix;
}

/** ¿Aplica una familia/asociación a este artículo? Concepto igual + palabras exigidas (o una expresión) + moto si la limita. */
function aplica(regla, item, moto) {
  if (regla.concepto !== item.k) return false;
  const frase = ' ' + plano(item.frase || item.texto || '') + ' ';
  const porExpresion = regla.expresiones.some((e) => frase.includes(' ' + e + ' '));
  const porExigir = regla.exigir.length > 0 && regla.exigir.every((w) => frase.includes(' ' + w + ' ') || frase.includes(' ' + w));
  // Familia aprobada por concepto y modelo, sin palabras adicionales.
  const porModelo = regla.modelos.length && !regla.expresiones.length && !regla.exigir.length &&
    regla.buscar?.length && ['plastico', 'botella'].includes(item.k);
  if (!porModelo && !porExpresion && !porExigir) return false;
  if (regla.modelos.length) {
    // 3.1.2: pieza por pieza (STRYKER ⊂ STRYKER 125 sí; CG150 vs CG1500 no). Una familia solo orienta la BÚSQUEDA:
    // la coincidencia parcial basta para buscar candidatos; la compatibilidad final la decide evaluarCompat.
    const m = moto?.modelo || moto?.modelo_texto || null;
    if (!m || !regla.modelos.some((x) => compararId(x, m) !== 'distinta')) return false;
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
 * `dichos` = mensajes del cliente en orden (para la polaridad: lo negado, lo dudoso y lo anterior NO son evidencia).
 * Devuelve { estado, relacion, ids, condicion, motivo, pregunta, coincidencia }. Nunca infiere por cilindrada ni por parecido.
 *
 * Orden de las reglas (3.1.2):
 *  1. Modelo como identificador: exacta (CG150 = CG 150) | parcial (STRYKER ⊂ STRYKER 125 → REQUIERE_MODELO) | distinta.
 *  2. Moto sin confirmar (probable, ambigua, por foto con poca confianza) → REQUIERE_MODELO.
 *  3. Marca: otra marca = no aplica; marca negada = no aplica; exigida y desconocida → REQUIERE_MARCA (salvo que una
 *     persona haya aprobado que ese modelo es de una sola marca, o exista una relación sin marca).
 *  4. Variante / lado / posición / freno / alimentación: afirmada = aplica; negada u opuesta = SIN_EVIDENCIA (excluida);
 *     dudosa, atribuida a otro, preguntada, parcial o no dicha → REQUIERE_<dimensión>.
 *  5. Años (como en 3.1.1). 6. Especificidad (marca 4, cada variante 2, rango de años 1-2) y vigencia (validación más
 *     reciente). A igual especificidad, «sí» y «no» = CONFLICTO. 7. Seguridad: sin evidencia, desactualizada o con duda
 *     → REQUIERE_CONFIRMACION_HUMANA. 8. «El mecánico dice que no es la misma» → REQUIERE_CONFIRMACION_HUMANA.
 */
export function evaluarCompat(ix, fila, moto, item = null, dichos = []) {
  if (!ix?.tenant || !ix?.compat?.length || !fila || !moto || !(moto.modelo || moto.modelo_texto)) return null;
  if (fila.tenant_id && fila.tenant_id !== ix.tenant) return null; // producto de otra empresa con el mismo código
  const delProducto = ix.compat.filter((x) => (x.producto_id && fila.id ? x.producto_id === fila.id : x.codigo && x.codigo === fila.codigo));
  if (!delProducto.length) return null;
  const base = (estado, rs, extra = {}) => ({ estado, ids: rs.map((c) => ({ id: c.id, version: c.version })), relacion: rs[0]?.relacion || null, condicion: rs[0]?.condicion || null, ...extra });
  // 1. Modelo.
  const dicho = moto.modelo || moto.modelo_texto;
  const claves = [dicho, ...(moto.cc && !/\d/.test(dicho) ? [dicho + ' ' + moto.cc] : [])];
  const coincide = (c) => { const r = claves.map((k) => compararId(c.modelo_texto, k)); return r.includes('exacta') ? 'exacta' : r.includes('parcial') ? 'parcial' : 'distinta'; };
  const exactos = delProducto.filter((c) => coincide(c) === 'exacta');
  const visible = (s) => String(s || '').toUpperCase();
  // Para preguntar al cliente: «STRYKER 125» → «Stryker 125», «CG150» → «CG 150», «tvs» → «TVS», «honda» → «Honda».
  const bonito = (s) => String(s || '').split(' ').filter(Boolean).map((w) => (/\d/.test(w) ? w.toUpperCase().replace(/^([A-Z]{1,3})(\d{2,4})$/, '$1 $2') : w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ');
  if (!exactos.length) {
    const parciales = delProducto.filter((c) => coincide(c) === 'parcial' && c.relacion !== 'no_compatible');
    if (!parciales.length) return null;
    return base('REQUIERE_MODELO', parciales, { coincidencia: 'parcial', motivo: `registrada para la ${visible(parciales[0].modelo_texto)}; la moto dicha es ${visible(dicho)}`,
      pregunta: `Tengo una opción registrada para la ${bonito(parciales[0].modelo_texto)}. ¿Tu moto es exactamente la ${bonito(parciales[0].modelo_texto)}?` });
  }
  const nombreMoto = visible(exactos[0].modelo_texto);
  // 2. Moto sin confirmar.
  if (['probable', 'ambigua', 'por_confirmar'].includes(moto.estado) || (moto.por_foto && !(Number(moto.confianza) >= 0.85))) {
    return base('REQUIERE_MODELO', exactos, { coincidencia: 'exacta', motivo: 'la moto del cliente no está confirmada', pregunta: `¿Me confirmas que tu moto es una ${bonito(nombreMoto)}?` });
  }
    // La medida NO entra: el lector de especificaciones convierte «super standard» en la medida «STD» y eso se leería como
  // si el cliente hubiera dicho «standard» a secas (visto en el examen de 112, caso A11).
  const dic = [[item?.frase, item?.texto, item?.posicion, item?.lado].filter(Boolean).join(' . '), ...(Array.isArray(dichos) ? dichos : [])].filter(Boolean);
  const leidos = dic.map((d) => leerAfirmaciones(d));
  // 3. Marca.
  const implicita = !moto.marca ? ix.marcaDeModelo?.[claveId(dicho)] || null : null;
  const marcaMoto = moto.marca ? claveId(moto.marca) : implicita?.marca || null;
  let filas = exactos.filter((c) => !(c.marca && marcaMoto && c.marca !== marcaMoto));
  filas = filas.filter((c) => !(c.marca && polaridad(leidos, c.marca).pol === 'niega'));
  if (!filas.length) return null; // es de otra marca
  if (!marcaMoto) {
    const sinMarca = filas.filter((c) => !c.marca), conMarca = filas.filter((c) => c.marca);
    if (conMarca.length && !sinMarca.length) {
      const marcas = [...new Set(conMarca.map((c) => c.marca_texto))].map(bonito);
      const motoTxt = bonito(nombreMoto);
      return base('REQUIERE_MARCA', conMarca, { motivo: `registrada solo para ${marcas.join(' y ')} ${nombreMoto}; la marca de la moto no está confirmada`,
        pregunta: marcas.length === 1 ? `¿Tu ${motoTxt} es ${marcas[0]} o de otra marca? Te pregunto para asegurarme de que la pieza sea la correcta.`
          : `¿De qué marca es tu ${motoTxt}? Te pregunto para asegurarme de que la pieza sea la correcta.` });
    }
    filas = sinMarca;
  }
  // 4. Variantes (versión, lado, posición, freno, alimentación).
  const conVariante = [], falta = [], excluidas = [];
  for (const c of filas) {
    if (!c.variante.length) { conVariante.push(c); continue; }
    const ps = c.variante.map((v) => ({ v, ...polaridad(leidos, v) }));
    const no = ps.find((p) => p.pol === 'niega');
    if (no) excluidas.push({ c, p: no });
    else if (ps.every((p) => p.pol === 'afirma')) conVariante.push(c);
    else falta.push({ c, p: ps.find((p) => p.pol !== 'afirma') });
  }
  if (!conVariante.length) {
    if (falta.length) {
      const { c, p } = falta[0];
      const dim = DIMENSION[claveId(p.v)] || 'version';
      const estado = { lado: 'REQUIERE_LADO', posicion: 'REQUIERE_POSICION', freno: 'REQUIERE_TIPO_FRENO' }[dim] || 'REQUIERE_VERSION';
      const v = visible(p.v);
      const por = p.pol === 'duda' ? '; el cliente no está seguro' : p.pol === 'tercero' ? '; lo dice otra persona, no el cliente' : p.pol === 'pregunta' ? '; el cliente lo pregunta' : p.parcial ? '; dijo una versión parecida, no la misma' : '';
      const pregunta = dim === 'lado' ? `La tengo registrada para el lado ${p.v}. ¿La necesitas del lado ${p.v}?`
        : dim === 'posicion' ? `La tengo registrada como ${p.v}. ¿La necesitas ${p.v}?`
          : dim === 'freno' ? `La tengo registrada para freno de ${p.v}. ¿Tu moto es de ${p.v}?`
            : `La tengo registrada para la versión ${v} de la ${bonito(nombreMoto)}. ¿Tu moto es la ${v}?`;
      return base(estado, falta.map((x) => x.c), { motivo: `registrada solo para la versión ${c.variante.map(visible).join(' ')}${por}`, pregunta, dimension: dim });
    }
    if (excluidas.length) {
      const { c, p } = excluidas[0];
      return base('SIN_EVIDENCIA', excluidas.map((x) => x.c), { excluida: true, motivo: `registrada solo para ${visible(p.v)}; el cliente ${p.otro_valor ? 'dice que es otra' : `dice que no es ${visible(p.v)}`}` });
    }
    return null;
  }
  // 5. Años.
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
        pregunta: `Tengo una opción registrada para la ${bonito(nombreMoto)} ${rango(conAnios[0])}. ¿De qué año es la tuya para confirmar que te sirve?` });
    }
    aplican = conVariante;
  }
  // 6. Especificidad y vigencia: la relación más específica manda; a igual especificidad, una contradicción = revisión.
  const especificidad = (c) => (c.marca ? 4 : 0) + c.variante.length * 2 + (c.anio_desde || c.anio_hasta ? 1 : 0) + (c.anio_desde && c.anio_hasta ? 1 : 0);
  const orden = [...aplican].sort((a, b) => especificidad(b) - especificidad(a) || (b.validado_en || 0) - (a.validado_en || 0));
  const cima = orden.filter((c) => especificidad(c) === especificidad(orden[0]));
  const tipos = new Set(cima.map((c) => (c.relacion === 'no_compatible' ? 'no' : c.relacion === 'compatible' ? 'si' : c.relacion)));
  if (tipos.size > 1 && (tipos.has('no') || tipos.has('si'))) return base('CONFLICTO', cima, { motivo: 'dos compatibilidades aprobadas igual de específicas se contradicen: requiere revisión' });
  const c = cima[0];
  const extra = orden.length > cima.length ? { prevalece_sobre: orden.filter((x) => !cima.includes(x)).map((x) => x.id) } : {};
  if (c.relacion === 'no_compatible') return base('NO_COMPATIBLE', [c], extra);
  // 7. Pieza de seguridad: evidencia técnica escrita, vigente y sin dudas del cliente.
  const seguridad = c.critica || esSeguridad(item);
  if (seguridad && !c.evidencia) return base('REQUIERE_CONFIRMACION_HUMANA', [c], { motivo: 'pieza de seguridad sin evidencia técnica registrada', ...extra });
  if (seguridad && c.validado_en && Date.now() - c.validado_en > VIGENCIA_SEGURIDAD_MS) return base('REQUIERE_CONFIRMACION_HUMANA', [c], { motivo: 'pieza de seguridad con validación de hace más de 2 años: revisar', ...extra });
  if (seguridad && leidos.some((a) => a.duda)) return base('REQUIERE_CONFIRMACION_HUMANA', [c], { motivo: 'pieza de seguridad y el cliente no está seguro de su moto', ...extra });
  // 8. Otra persona le dijo al cliente que no es la misma: no se confirma sin una persona.
  if (leidos.some((a) => a.tercero_niega)) return base('REQUIERE_CONFIRMACION_HUMANA', [c], { motivo: 'otra persona le dijo al cliente que no es la misma pieza o moto', ...extra });
  if (c.relacion === 'segun_anio') return anio ? base('COMPATIBLE_CONDICIONAL', [c], { motivo: c.condicion || 'según el año', ...extra })
    : base('REQUIERE_ANIO', [c], { motivo: `depende del año en la ${nombreMoto}`, pregunta: `¿De qué año es tu ${bonito(nombreMoto)}? Así confirmo que te sirve.`, ...extra });
  if (c.relacion === 'segun_version') return base('REQUIERE_VERSION', [c], { motivo: c.condicion || 'depende de la versión', pregunta: `¿Qué versión es tu ${nombreMoto}?`, ...extra });
  if (c.relacion === 'segun_medida') return base('REQUIERE_MEDIDA', [c], { motivo: c.condicion || 'depende de la medida', pregunta: '¿Qué medida tiene la tuya?', ...extra });
  if (c.relacion === 'compatible_condicion' || c.relacion === 'requiere_adaptacion') return base('COMPATIBLE_CONDICIONAL', [c], { motivo: c.condicion || c.relacion.replace(/_/g, ' '), ...extra });
  return base('COMPATIBLE_CONFIRMADO', [c], { coincidencia: 'exacta', ...(implicita ? { marca_por: 'modelo de una sola marca (aprobado)' } : {}), ...extra });
}

/** Compatibilidad 3.1 (se mantiene para quien la usaba): solo la relación CONFIRMADA o «no compatible»; lo demás = null. */
export function compatDe(ix, fila, moto, item = null, dichos = []) {
  const e = evaluarCompat(ix, fila, moto, item, dichos);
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
