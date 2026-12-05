// =====================================================================
// Emparejar una línea de factura de compra (leída de la foto) con un
// producto del inventario. (16/11/2026, regla del código 04/12/2026)
// ---------------------------------------------------------------------
// REGLA DEL DUEÑO (04/12/2026): "EL CÓDIGO SIEMPRE DEBE SER EL ORIGINAL DE LA
// COMPRA". La memoria del suplidor (aprendida sola por parecido) y la
// referencia ("PRO TAPER", "1.40X17", que comparten todos los colores)
// cambiaban X-0983 cover NEGRO por X-0980 AMARILLO y X-0175 aro NATURAL por
// X-0180 MORADO: la mercancía entraba en el artículo que no era.
// Ahora, en este orden:
//   1. el MISMO código de la factura (si es la misma pieza);
//   2. la memoria del suplidor, la referencia o el código con letras delante
//      (V004264, TVS003730, I-8527H) SOLO si el código de nuestro producto
//      contiene el de la factura: es el mismo código con la letra de la casa.
// Cualquier otro parecido no empareja: la línea queda con el código original
// (en rojo, para crearla o buscarla) y un aviso dice a qué se parece.
// =====================================================================
import { supabase } from '@/lib/customSupabaseClient';

const CAMPOS = 'id, codigo, descripcion, costo, itbis_pct, referencia, suplidor_id, marca_id, modelos_ids, activo, reemplazado_por';
const VACIAS = new Set(['DE', 'DEL', 'LA', 'EL', 'LOS', 'LAS', 'PARA', 'CON', 'SIN', 'POR', 'UND', 'UNIDAD', 'PAR', 'JUEGO', 'KIT', 'SET', 'TIPO', 'NEW', 'NUEVO',
  // (05/12/2026) Marcas y relleno que traen casi todas las líneas de un suplidor:
  // "FAROL ... RHYNO" y "TORNILLO ... RHYNO" no se parecen por decir RHYNO.
  'RHYNO', 'RHYNOS', 'RHINO', 'RHYN', 'GATO', 'VINI', 'HAO', 'RACING', 'ORIGINAL', 'ORIGINALES', 'ORG', 'OEM', 'JGO', 'PCS', 'UNIV', 'UNIVERSAL',
  'HONDA', 'YAMAHA', 'SUZUKI', 'BAJAJ', 'TVS', 'HAOJUE', 'LONCIN']);
// "(100PCS)", "(100 PCS)", "100-PCS": cantidad del paquete, no la pieza.
const PAQUETE = /\d+\s*-?\s*(PCS|PZS|PC|UDS)\b/g;

const sinTildes = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const escRegex = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** "31200-CG200-VI" → "31200CG200VI": la referencia sin espacios ni signos. */
export const normRef = (v) => sinTildes(v).replace(/[^A-Z0-9]/g, '');
/** Palabras que distinguen la pieza ("CG-200" = "CG200"), sin las de relleno. */
export const palabras = (v) => {
  const trozos = sinTildes(v).replace(PAQUETE, ' ').split(/[\s/,()]+/);
  // Pegadas ("CG-200" = "CG200") y también sueltas ("MUFFLER-LX200ZH-AI" trae
  // LX200ZH). Las sueltas solo si tienen letra: un "125" o "100" suelto lo
  // comparten piezas que no tienen nada que ver.
  const todas = [
    ...trozos.map((p) => p.replace(/[^A-Z0-9]/g, '')),
    ...trozos.flatMap((p) => p.split(/[^A-Z0-9]+/)).filter((p) => /[A-Z]/.test(p)),
  ];
  return new Set(todas.filter((p) => p.length >= 3 && !VACIAS.has(p)));
};
/** Chasis (VIN): 17 pegados, con letras y números; el código solo ya es la unidad. */
const esChasis = (v) => {
  const c = sinTildes(v).trim();
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(c) && /[A-Z]/.test(c) && /\d/.test(c);
};
/** Palabras en común; una abreviatura cuenta ("RETROV" = "RETROVISOR", "IZQ" = "IZQUIERDO"). */
export const palabrasEnComun = (a, b) => {
  const B = [...palabras(b)];
  let n = 0;
  for (const p of palabras(a)) {
    if (B.some((q) => q === p || q.startsWith(p) || p.startsWith(q))) n += 1;
  }
  return n;
};
/**
 * ¿El código de nuestro producto es el mismo de la factura, quizá con la
 * letra de la casa delante o detrás? TVS003730 ⊃ 003730, I-8527H ⊃ I-8527.
 * X-0180 no contiene X-0175: es otro código, otra pieza.
 */
export const contieneCodigo = (codigoProducto, codigoFactura) => {
  const f = normRef(codigoFactura);
  if (f.length < 4) return false;
  // Hasta 4 letras delante y 2 detrás; nada de números de más (X-01750 no es X-0175).
  return new RegExp(`^[A-Z]{0,4}${escRegex(f)}[A-Z]{0,2}$`).test(normRef(codigoProducto));
};

/**
 * Elige entre los candidatos (sin tocar la base: se prueba solo).
 * item: { code, reference, description }; candidatos: productos;
 * memoria: el producto que la memoria del suplidor tiene para ese código (o null).
 * → { producto, motivo, aviso }
 */
export function elegirProducto(item, suplidorId, candidatos, memoria = null, reemplazos = {}) {
  const code = sinTildes(item.code).trim();
  const ref = normRef(item.reference);
  const desc = item.description || '';
  const todos = [...new Map((candidatos || []).filter(Boolean).map((p) => [p.id, p])).values()];
  // (05/12/2026) Un artículo APAGADO no recibe mercancía. Solo cuenta por su
  // código (exacto o con la letra de la casa), y entonces la compra entra en el
  // que lo reemplazó (fusión: I-9703 → I-7409). Por referencia o parecido, ni
  // se mira. reemplazos: id del apagado → producto vigente | 'error'.
  const unicos = todos.filter((p) => p.activo !== false);
  const reemplazoDe = (p) => (p && p.activo === false ? (reemplazos[p.id] || null) : null);
  const mismoSup = (p) => !!suplidorId && p.suplidor_id === suplidorId;
  const comun = (p) => palabrasEnComun(desc, `${p.descripcion || ''} ${p.referencia || ''}`);
  // (05/12/2026) Aun del MISMO suplidor la descripción tiene que parecerse: la
  // foto a veces corre los códigos una fila (OC-0357 de Almonte: el código del
  // farol quedó en el tornillo). Sin una palabra en común, la línea queda en
  // rojo con aviso en vez de meter el farol en el tornillo.
  // Si un lado no trae palabras útiles (solo marca, o ficha sin descripción),
  // no hay con qué comparar: no se pone en rojo por eso.
  const sinPalabras = (p) => palabras(desc).size === 0 || palabras(`${p.descripcion || ''} ${p.referencia || ''}`).size === 0;
  const pareceMismo = (p) => sinPalabras(p) || comun(p) >= 1 || esChasis(p.codigo);

  // 1. El MISMO código de la factura, si la descripción se parece.
  const esCodigo = (p) => sinTildes(p.codigo).trim() === code;
  const exacto = unicos.find(esCodigo) || null;
  if (!exacto) {
    // Apagados con este código, o con la letra de la casa ("9703" → I-9703).
    const apagados = todos.filter((p) => p.activo === false && (esCodigo(p) || contieneCodigo(p.codigo, code)))
      .sort((x, y) => Number(esCodigo(y)) - Number(esCodigo(x)));
    if (apagados.some((p) => reemplazoDe(p) === 'error')) {
      return {
        producto: null,
        motivo: 'error_reemplazo',
        aviso: `El código ${item.code} es de un artículo apagado y no se pudo ver por cuál se reemplazó (falló la conexión). Vuelva a leer la factura.`,
      };
    }
    for (const a of apagados) {
      const nuevo = reemplazoDe(a);
      // Se compara con la ficha vieja o con la nueva (la fusión pudo cambiar la descripción).
      if (nuevo && (pareceMismo(a) || pareceMismo(nuevo))) {
        return { producto: nuevo, motivo: 'reemplazado', aviso: null };
      }
    }
  }
  if (exacto && pareceMismo(exacto)) return { producto: exacto, motivo: 'codigo', aviso: null };
  // La IA a veces cruza las columnas Código y Referencia: el código impreso
  // vino en la referencia (I-3383 leído como referencia, PW-3712 como código).
  const refTxt = sinTildes(item.reference).trim();
  if (!exacto && ref.length >= 4) {
    const porRefCodigo = unicos.find((p) => sinTildes(p.codigo).trim() === refTxt);
    // Aun del mismo suplidor, la descripción tiene que parecerse: es otro código.
    if (porRefCodigo && pareceMismo(porRefCodigo)) return { producto: porRefCodigo, motivo: 'codigo_en_referencia', aviso: null };
  }

  // 2. Mismo código con la letra de la casa: por memoria, por referencia o
  // por el código con letras delante. Nunca un código distinto.
  if (memoria && memoria.activo !== false && memoria.id !== exacto?.id && contieneCodigo(memoria.codigo, code) && pareceMismo(memoria)) {
    return { producto: memoria, motivo: 'memoria', aviso: null };
  }
  // Misma referencia Y el mismo código con la letra de la casa: dos pruebas
  // juntas, no se pide además la descripción.
  if (ref.length >= 4) {
    const porRef = unicos.filter((p) => p !== exacto && normRef(p.referencia) === ref && contieneCodigo(p.codigo, code));
    const elegido = porRef.find(mismoSup) || (porRef.length === 1 ? porRef[0] : null);
    if (elegido) return { producto: elegido, motivo: 'referencia', aviso: null };
  }
  if (code.length >= 4) {
    const conLetras = new RegExp(`^[A-Z]{1,4}-?${escRegex(code)}$`);
    const prefijo = unicos
      .filter((p) => p !== exacto && mismoSup(p) && conLetras.test(sinTildes(p.codigo).trim()) && pareceMismo(p))
      .sort((x, y) => comun(y) - comun(x))[0];
    if (prefijo) return { producto: prefijo, motivo: 'codigo_suplidor', aviso: null };
  }

  // Apagado sin reemplazo (o que no se parece): el código está tomado; no se
  // engancha ni se vuelve a crear con ese código.
  const apagadoMismo = !exacto ? todos.find((p) => p.activo === false && esCodigo(p)) : null;
  if (apagadoMismo) {
    const nuevo = reemplazoDe(apagadoMismo);
    return {
      producto: null,
      motivo: 'otro_articulo',
      aviso: nuevo
        ? `El código ${apagadoMismo.codigo} está APAGADO: se reemplazó por ${nuevo.codigo} "${String(nuevo.descripcion || '').trim()}", pero esta línea no se le parece. Si es la misma pieza, búsquela; si no, créela con otro código.`
        : `El código ${apagadoMismo.codigo} es de un artículo APAGADO ("${String(apagadoMismo.descripcion || '').trim()}"). Busque la pieza vigente o créela con otro código.`,
    };
  }
  if (exacto) {
    return {
      producto: null,
      motivo: 'otro_articulo',
      aviso: `El código ${exacto.codigo} ya es "${String(exacto.descripcion || '').trim()}": no parece el mismo artículo. Búsquelo o créelo con otro código (p. ej. con la letra del suplidor delante).`,
    };
  }
  // Se parece a otra pieza con OTRO código: no se cambia el código, se avisa.
  const parecido = (memoria && memoria.activo !== false && !contieneCodigo(memoria.codigo, code) ? memoria : null)
    || (ref.length >= 4 ? unicos.find((p) => normRef(p.referencia) === ref && (!suplidorId || mismoSup(p))) : null);
  if (parecido) {
    return {
      producto: null,
      motivo: 'parecido_otro_codigo',
      aviso: `La factura dice ${item.code}. Se parece a ${parecido.codigo} "${String(parecido.descripcion || '').trim()}", pero es otro código: si es la misma pieza, búsquela; si no, créela con ${item.code}.`,
    };
  }
  return { producto: null, motivo: 'nuevo', aviso: null };
}

/**
 * Sigue reemplazado_por hasta un artículo activo (hasta 3 saltos, por si se
 * fusionó dos veces). → producto | null (sin reemplazo vivo) | 'error'.
 */
export async function seguirReemplazo(id, campos = CAMPOS) {
  let sigue = id;
  for (let salto = 0; salto < 3 && sigue; salto += 1) {
    const { data, error } = await supabase.from('productos').select(campos).eq('id', sigue).maybeSingle();
    if (error) return 'error';
    if (!data) return null;
    if (data.activo !== false) return data;
    sigue = data.reemplazado_por;
  }
  return null;
}

/**
 * El artículo VIGENTE de un código, para teclearlo o crearlo a mano: si el que
 * tiene ese código está apagado por una fusión, el que lo reemplazó.
 * → { producto, apagado, error }: producto = el vigente (o null);
 *   apagado = la ficha apagada con ese código (si la hay).
 */
export async function vigentePorCodigo(code, campos = '*') {
  const esc = (v) => String(v).replace(/[%_\\]/g, (c) => `\\${c}`);
  const sel = campos === '*' ? '*' : `${campos}, activo, reemplazado_por`;
  const { data, error } = await supabase.from('productos').select(sel).ilike('codigo', esc(String(code).trim())).limit(5);
  if (error) return { producto: null, apagado: null, error };
  const filas = data || [];
  const vivo = filas.find((p) => p.activo !== false);
  if (vivo) return { producto: vivo, apagado: null, error: null };
  const apagado = filas[0] || null;
  if (!apagado) return { producto: null, apagado: null, error: null };
  const nuevo = apagado.reemplazado_por ? await seguirReemplazo(apagado.reemplazado_por, sel) : null;
  if (nuevo === 'error') return { producto: null, apagado, error: new Error('no se pudo ver el reemplazo') };
  return { producto: nuevo, apagado, error: null };
}

/** Busca los candidatos en la base y elige. codigosSuplidor: memoria del suplidor. */
export async function buscarProductoDeLinea(item, suplidorId, codigosSuplidor = {}) {
  const code = String(item.code || '').trim();
  if (!code) return { producto: null, porMemoria: false, aviso: null };

  // Memoria del suplidor: solo cuenta si es el mismo código con la letra de la
  // casa (ver elegirProducto); el código exacto de la factura va primero.
  let memoria = null;
  const enMemoria = codigosSuplidor[code.toUpperCase()];
  if (enMemoria?.producto_id) {
    const { data } = await supabase.from('productos').select(CAMPOS).eq('id', enMemoria.producto_id).maybeSingle();
    memoria = data || null;
  }

  const esc = (v) => String(v).replace(/[%_\\]/g, (c) => `\\${c}`);
  // El código exacto viene dentro de "termina en el código" (V004264 también);
  // con códigos cortos solo el exacto, para no traer media tienda.
  // El exacto va en su propia consulta: entre 60 que terminan igual se podía quedar fuera.
  const consultas = [supabase.from('productos').select(CAMPOS).ilike('codigo', esc(code)).limit(5)];
  if (code.length >= 4) consultas.push(supabase.from('productos').select(CAMPOS).ilike('codigo', `%${esc(code)}`).order('codigo').limit(60));
  // Referencia con cualquier separador: "31200 CG200 VI" encuentra "31200-CG200-VI".
  const trozosRef = sinTildes(item.reference).split(/[^A-Z0-9]+/).filter(Boolean);
  if (normRef(item.reference).length >= 4) {
    consultas.push(supabase.from('productos').select(CAMPOS).ilike('referencia', `%${trozosRef.map(esc).join('%')}%`).limit(20));
    // Columnas cruzadas: el código impreso pudo venir como referencia.
    consultas.push(supabase.from('productos').select(CAMPOS).ilike('codigo', esc(String(item.reference).trim())).limit(5));
  }
  const res = await Promise.all(consultas.map((q) => q.then((r) => r.data || [], () => [])));
  const candidatos = res.flat();
  // Apagados por fusión con este código (o con la letra de la casa): el que los
  // reemplazó, por id (el mismo artículo puede venir de dos consultas).
  const reemplazos = {};
  const codeN = sinTildes(code).trim();
  const apagados = new Map(candidatos
    .filter((p) => p.activo === false && p.reemplazado_por
      && (sinTildes(p.codigo).trim() === codeN || contieneCodigo(p.codigo, code)))
    .map((p) => [p.id, p]));
  for (const [id, a] of apagados) reemplazos[id] = await seguirReemplazo(a.reemplazado_por);
  const r = elegirProducto(item, suplidorId, candidatos, memoria, reemplazos);
  return { producto: r.producto, porMemoria: r.motivo === 'memoria', aviso: r.aviso, motivo: r.motivo };
}
