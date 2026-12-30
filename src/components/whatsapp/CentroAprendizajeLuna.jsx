import React, { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { invocarConSesion } from '@/lib/edgeInvoke';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CONCEPTOS, conceptoDeDescripcion } from '../../../supabase/functions/_shared/luna29/diccionario.mjs';
import { plano } from '../../../supabase/functions/_shared/luna29/texto.mjs';
import { VideosLuna } from '@/components/whatsapp/VideosLuna';
import { interpretarEnsenanza } from '../../../supabase/functions/_shared/luna32/ensenanza.mjs';

// (23/12/2026) Luna 3.1 — CENTRO DE APRENDIZAJE DE LUNA (dueño/administrador; la base lo exige en cada llamada).
// Luna detecta lo que no sabe y pregunta; una PERSONA enseña y aprueba. Nada se aprende solo, nada cambia las
// instrucciones de Luna, no se guardan precios ni existencias (se leen del inventario en cada consulta).
const SECCIONES = [
  ['resumen', 'Resumen'], ['ensenar', 'Enseñar a Luna'], ['pregunta', 'Luna me pregunta'], ['motos', 'Reconocimiento de motocicletas'], ['piezas', 'Reconocimiento de piezas'], ['videos', 'Videos de clientes'],
  ['no_encontrados', 'Productos no encontrados'], ['compat', 'Compatibilidades'], ['diccionario', 'Diccionario de repuestos'],
  ['vendedores', 'Aprender de vendedores'], ['correcciones', 'Correcciones comerciales'], ['banco', 'Banco de conocimiento'],
  ['oportunidades', 'Oportunidades de venta'], ['historial', 'Historial y rendimiento'],
];
const TARJETAS = [
  ['preguntas_pendientes', 'Preguntas pendientes'], ['fotos_pendientes', 'Fotos pendientes'], ['no_encontrados', 'Productos no encontrados'],
  ['compat_pendientes', 'Compatibilidades pendientes'], ['vendedores', 'Correcciones de vendedores'], ['aprobados', 'Conocimientos aprobados'],
  ['utilizados', 'Conocimientos utilizados'], ['derivaciones_evitables', 'Derivaciones evitables'], ['oportunidades', 'Oportunidades'], ['conflictos', 'Conflictos'],
];
// 3.1.1: efecto de lo enseñado. «Recuperado» = estaba disponible para la consulta; «aplicado» = influyó en la búsqueda.
const EFECTO = [
  ['activos', 'Conocimientos activos'], ['desactivados', 'Desactivados'], ['en_conflicto', 'En conflicto'], ['correcciones', 'Correcciones realizadas'],
  ['consultas_recuperado', 'Consultas con conocimiento recuperado'], ['consultas_aplicado', 'Consultas donde se usó'], ['productos_recuperados', 'Productos encontrados con conocimiento'],
  ['con_errores', 'Conocimientos en respuestas corregidas'], ['consultas_en_espera', 'Consultas que esperan una respuesta tuya'], ['ultimo_uso', 'Última utilización'],
];
const MODOS = [['desactivado', 'Desactivado'], ['solo_laboratorio', 'Solo laboratorio'], ['sombra', 'Sombra (anota, no aplica)'], ['activo_en_piloto', 'Activo en el piloto']];
const RELACIONES = [
  ['sinonimo_exacto', 'Sinónimo exacto (se reemplaza)'], ['nombre_alternativo', 'Nombre alternativo (se reemplaza)'], ['error_escritura', 'Error de escritura (se corrige)'],
  ['coloquial', 'Expresión coloquial (se reemplaza)'], ['componente_relacionado', 'Componente relacionado (NO es la misma pieza)'], ['conjunto_completo', 'Conjunto completo'],
  ['variante', 'Variante'], ['compatibilidad', 'Compatibilidad'],
];
const COMPAT = [
  ['compatible', 'Compatible confirmado'], ['compatible_condicion', 'Compatible con condición'], ['segun_anio', 'Compatible según año'], ['segun_version', 'Compatible según versión'],
  ['segun_medida', 'Compatible según medida'], ['requiere_adaptacion', 'Requiere adaptación'], ['no_compatible', 'No compatible'], ['pendiente', 'Pendiente de verificación'],
];
const ESTADOS = { pendiente: 'PENDIENTE', en_revision: 'EN REVISIÓN', respondida: 'RESPONDIDA', aprobada: 'APROBADA', rechazada: 'RECHAZADA', en_conflicto: 'EN CONFLICTO',
  desactivada: 'DESACTIVADA', obsoleta: 'OBSOLETA', descartada: 'DESCARTADA', mas_informacion: 'MÁS INFORMACIÓN', referencia: 'REFERENCIA', eliminada: 'ELIMINADA' };
const COLOR = { aprobada: 'bg-emerald-100 text-emerald-900', en_conflicto: 'bg-red-100 text-red-900', rechazada: 'bg-slate-200', desactivada: 'bg-slate-200', obsoleta: 'bg-slate-200', referencia: 'bg-emerald-100 text-emerald-900' };
const hora = (t) => (t ? new Date(t).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const lista = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
const dinero = (n) => (n == null ? '—' : `RD$${Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const Estado = ({ e }) => <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${COLOR[e] || 'bg-amber-100 text-amber-900'}`}>{ESTADOS[e] || e}</span>;
const Campo = ({ label, children }) => <label className="flex flex-col gap-1 text-xs text-slate-600">{label}{children}</label>;
const Sel = ({ value, onChange, opciones }) => <select className="rounded border px-2 py-1 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
  {opciones.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;

async function rpc(nombre, args) {
  const { data, error } = await supabase.rpc(nombre, args || {});
  if (error) throw new Error(error.message);
  return data;
}
function useCarga(fn, deps) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const recargar = async () => { try { setError(''); setDatos(await fn()); } catch (e) { setError(e.message); } };
  useEffect(() => { recargar(); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return [datos, recargar, error];
}

// ── Buscar en el inventario (solo lectura: el precio y la existencia se muestran, NO se guardan) ──
function BuscarProducto({ onElegir, modelo }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [ocupado, setOcupado] = useState(false);
  async function buscar() {
    setOcupado(true);
    try { setRes(await rpc('luna31_productos', { p_buscar: q, p_modelo: modelo || null })); } catch { setRes([]); }
    setOcupado(false);
  }
  return <div className="space-y-1">
    <div className="flex gap-2"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en el inventario (código o descripción)" onKeyDown={(e) => e.key === 'Enter' && buscar()} />
      <Button variant="outline" size="sm" disabled={ocupado || q.trim().length < 2} onClick={buscar}>Buscar</Button></div>
    {res.length > 0 && <ul className="max-h-48 overflow-auto rounded border text-xs">{res.map((p) => <li key={p.producto_id} className="flex items-center justify-between gap-2 border-b px-2 py-1">
      <span><b>{p.codigo}</b> {p.descripcion} <span className="text-slate-500">· {dinero(p.precio)} · exist. {p.existencia ?? '—'}{p.modelos ? ` · ${p.modelos}` : ''}</span></span>
      <Button size="sm" variant="outline" onClick={() => { onElegir({ codigo: p.codigo, producto_id: p.producto_id, descripcion: p.descripcion }); setRes([]); }}>Elegir</Button></li>)}</ul>}
  </div>;
}

// ── Una pregunta de Luna con sus opciones de enseñanza ──
const OPCIONES_POR_TIPO = {
  varios_candidatos: ['ambos', 'uno', 'sinonimo', 'compat', 'moto', 'libre'],
  caso_practico: ['ambos', 'uno', 'sinonimo', 'compat', 'moto', 'libre'],
  producto_no_encontrado: ['otro_nombre', 'otra_familia', 'otro_codigo', 'equivalencia', 'suplidor', 'no_registrado', 'no_trabaja', 'sinonimo', 'libre'],
  compatibilidad: ['compat', 'libre'], moto: ['moto', 'libre'],
  // 3.1.1: el vendedor no siempre tiene razón: se clasifica qué es lo que eligió.
  vendedor: ['uno', 'sinonimo', 'otro_nombre', 'completo', 'componente', 'alternativa', 'compat', 'error_vendedor', 'insuficiente'],
  correccion: ['uno', 'ambos', 'sinonimo', 'moto', 'compat', 'libre'], derivacion: ['ambos', 'uno', 'sinonimo', 'moto', 'libre'], sinonimo: ['sinonimo', 'libre'],
};
const NOMBRE_OPCION = {
  ambos: 'Ofrecer ambos y preguntar al cliente cuál necesita', uno: 'Este producto corresponde a la pieza pedida', sinonimo: 'Agregar un sinónimo o nombre comercial',
  compat: 'Confirmar o rechazar una compatibilidad', moto: 'Confirmar el modelo de la moto', libre: 'Solo responder (sin crear conocimiento)',
  otro_nombre: 'Existe con otro nombre', otra_familia: 'Está registrado en otra familia', otro_codigo: 'Está registrado con otro código', equivalencia: 'Tiene una equivalencia confirmada',
  suplidor: 'Lo vende un suplidor', no_registrado: 'No está registrado en el inventario', no_trabaja: 'La empresa no lo trabaja',
  completo: 'Es el producto completo (conjunto): ofrecer la pieza sola y el completo, y preguntar', componente: 'Es un componente de la pieza pedida (no es la misma pieza)',
  alternativa: 'Es una alternativa, no la pieza pedida', error_vendedor: 'El vendedor se equivocó', insuficiente: 'Información insuficiente para decidir',
};
const FALTA = { producto_no_encontrado: 'con qué nombre o código está en el inventario (o si no se trabaja)', varios_candidatos: 'cuál de los productos corresponde', caso_practico: 'qué productos ofrecer y qué preguntar',
  compatibilidad: 'si el producto sirve para ese modelo (y desde qué año o versión)', moto: 'a qué modelo del registro corresponde', vendedor: 'si lo que eligió el vendedor es la pieza pedida',
  correccion: 'qué debió hacer Luna', derivacion: 'qué le faltó saber a Luna', sinonimo: 'qué significa la expresión', foto: 'qué pieza es' };
const EVIDENCIA = { cotizacion_ligada: 'cotización ligada a la conversación (el vendedor eligió el producto en el inventario)', codigo_en_mensaje: 'el vendedor escribió el código en el chat',
  descripcion_en_mensaje: 'la descripción del producto aparece en el mensaje del vendedor (evidencia débil)', motor: 'búsqueda del motor', administrador: 'administrador' };
const SIN_CONOCIMIENTO = new Set(['libre', 'suplidor', 'no_registrado', 'no_trabaja', 'componente', 'alternativa', 'error_vendedor', 'insuficiente']);

function Pregunta({ p, onCambio }) {
  const opciones = OPCIONES_POR_TIPO[p.tipo] || ['libre'];
  const [op, setOp] = useState(opciones[0]);
  const [texto, setTexto] = useState('');
  const [productos, setProductos] = useState(() => (p.candidatos || []).filter((c) => c.codigo).map((c) => ({ ...c, sel: true })));
  const [frase, setFrase] = useState(p.pieza || '');
  const [significa, setSignifica] = useState('');
  const [relacion, setRelacion] = useState('sinonimo_exacto');
  const [palabra, setPalabra] = useState('');
  const [modelo, setModelo] = useState(p.moto?.modelo || '');
  const [alias, setAlias] = useState(p.moto?.texto && p.moto?.texto !== p.moto?.modelo ? p.moto.texto : '');
  const [relCompat, setRelCompat] = useState('compatible');
  const [evidencia, setEvidencia] = useState('');
  const [condicion, setCondicion] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const elegidos = productos.filter((x) => x.sel);
  const concepto = p.concepto || CONCEPTOS.find((c) => c.patron.test(plano(p.pieza || '')))?.k
    || (elegidos[0] ? conceptoDeDescripcion(elegidos[0].descripcion || '').k : null) || '';
  const frasePieza = plano(frase || p.pieza || '');
  const modeloK = (modelo || p.moto?.modelo || '').toLowerCase();

  // Lo que se va a enseñar (se muestra antes de aprobar)
  const plan = useMemo(() => {
    const k = [];
    const exigir = lista(palabra);
    const modelos = modeloK ? [modeloK] : [];
    if (['ambos', 'completo'].includes(op) && concepto) {
      // Sin palabra obligatoria, la regla se activa por la forma en que el cliente nombra la pieza.
      const expresiones = exigir.length ? [] : [frasePieza].filter(Boolean);
      k.push({ tipo: 'familia', datos: { concepto, exigir, expresiones, buscar: exigir.length ? exigir.map((w) => `${w} ${concepto === 'embrague' ? 'cloche' : ''}`.trim()) : [frasePieza], regla: 'preguntar_variante', modelos, variantes: ['pieza sola', 'conjunto completo'] } });
      if (elegidos.length) k.push({ tipo: 'asociacion', datos: { concepto, exigir, expresiones, modelos, productos: elegidos.map(({ codigo, producto_id }) => ({ codigo, producto_id })) } });
    }
    if (['uno', 'otro_nombre', 'otra_familia', 'otro_codigo'].includes(op) && elegidos.length && concepto) {
      k.push({ tipo: 'asociacion', datos: { concepto, exigir, modelos, expresiones: frasePieza ? [frasePieza] : [], productos: elegidos.map(({ codigo, producto_id }) => ({ codigo, producto_id })) } });
    }
    if (op === 'sinonimo' && frase && significa) k.push({ tipo: 'expresion', datos: { expresion: frase, interpretacion: significa, relacion, ambito: 'pieza' } });
    if (op === 'otro_nombre' && frase && significa) k.push({ tipo: 'expresion', datos: { expresion: frase, interpretacion: significa, relacion: 'nombre_alternativo', ambito: 'pieza' } });
    if (op === 'moto' && modelo) k.push({ tipo: 'moto', datos: { modelo, marca: p.moto?.marca || '', alias: lista(alias) } });
    if (['compat', 'equivalencia'].includes(op) && modelo) for (const x of elegidos) k.push({ tipo: 'compatibilidad', datos: { codigo: x.codigo, modelo, relacion: op === 'equivalencia' ? 'compatible' : relCompat, condicion, evidencia } });
    return k;
  }, [op, elegidos, frase, significa, relacion, palabra, modelo, alias, relCompat, evidencia, condicion, concepto, modeloK, frasePieza]); // eslint-disable-line react-hooks/exhaustive-deps

  const explicacion = (() => {
    if (SIN_CONOCIMIENTO.has(op)) return 'Se guarda tu respuesta. No se crea conocimiento: Luna seguirá derivando estos casos a una persona.';
    if (!plan.length) return ['ambos', 'uno', 'otro_codigo', 'otra_familia'].includes(op) && !concepto ? 'No reconozco qué pieza es: enséñala primero como sinónimo («Como lo dice el cliente» → «Significa»).' : 'Completa los datos para ver qué aprenderá Luna.';
    const partes = [];
    if (plan.some((x) => x.tipo === 'familia')) partes.push(`reconocer ${elegidos.length > 1 ? 'que hay variantes (pieza sola y conjunto completo)' : 'la familia'} y preguntar al cliente cuál necesita`);
    if (plan.some((x) => x.tipo === 'asociacion')) partes.push(`buscar ${elegidos.map((x) => x.codigo).join(' y ')} cuando pidan «${frase || p.pieza || concepto}»${modeloK ? ` para ${modeloK.toUpperCase()}` : ''}`);
    if (plan.some((x) => x.tipo === 'expresion')) partes.push(`entender «${frase}» como «${significa || frase}»`);
    if (plan.some((x) => x.tipo === 'moto')) partes.push(`reconocer ${lista(alias).join(', ') || modelo} como ${modelo.toUpperCase()}`);
    if (plan.some((x) => x.tipo === 'compatibilidad')) partes.push(`usar la compatibilidad ${(COMPAT.find((c) => c.at(0) === (op === 'equivalencia' ? 'compatible' : relCompat)) || [])[1] || ''} con ${modelo.toUpperCase()}`);
    return `Con esto Luna podrá ${partes.join('; ')}. El precio y la existencia se leerán del inventario en cada consulta. No confirmará compatibilidades que no estén validadas.`;
  })();

  async function accion(a, aprobar = false) {
    if (a === 'descartar' && !window.confirm('¿Descartar esta pregunta?')) return;
    setOcupado(true); setMensaje('');
    try {
      const conocimientos = a === 'responder' && !SIN_CONOCIMIENTO.has(op) ? plan : [];
      const nota = texto || (SIN_CONOCIMIENTO.has(op) ? NOMBRE_OPCION[op] : '');
      const r = await rpc('luna31_pregunta_responder', { p_id: p.id, p_accion: a, p_respuesta: nota || null, p_conocimientos: conocimientos, p_aprobar: aprobar });
      const fallos = (r.resultados || []).filter((x) => !x.ok);
      const conflicto = (r.resultados || []).some((x) => x.conflicto);
      setMensaje(fallos.length ? `Algunos ya existían: ${fallos.map((x) => x.motivo || 'duplicado').join(', ')}` : conflicto ? 'Guardado, pero contradice otro conocimiento: quedó EN CONFLICTO y Luna no lo usará hasta resolverlo.' : 'Guardado.');
      onCambio?.();
    } catch (e) { setMensaje(e.message); }
    setOcupado(false);
  }

  return <article className="space-y-3 rounded-lg border p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <p className="font-medium">🌙 {p.pregunta}</p>
      <div className="flex items-center gap-2"><Estado e={p.estado} />{p.veces > 1 && <span className="text-xs text-slate-500">{p.veces} veces</span>}</div>
    </div>
    <div className="grid gap-1 text-xs text-slate-600 sm:grid-cols-4">
      <span>Moto: <b>{p.moto?.texto || p.moto?.modelo || '—'}</b></span><span>Pieza: <b>{p.pieza || '—'}</b></span>
      <span>Motivo: {p.motivo || '—'}</span><span>Confianza: {p.confianza != null ? Math.round(p.confianza * 100) + ' %' : '—'} · {p.tipo_conocimiento || '—'} · origen {p.origen}</span>
    </div>
    <div className="grid gap-1 text-xs text-slate-600 sm:grid-cols-3">
      <span>Falta saber: <b>{FALTA[p.tipo] || '—'}</b></span>
      <span>Evidencia: {EVIDENCIA[p.evidencia] || (p.origen === 'vendedor' ? 'mensaje del vendedor' : p.origen === 'caso_practico' ? 'caso práctico del dueño' : 'consulta de un cliente')}</span>
      <span>Consultas que se beneficiarían: <b>{p.veces || 1}</b></span>
    </div>
    {(p.busquedas || []).length > 0 && <p className="text-xs text-slate-500">Búsquedas ya hechas: {[...new Set((p.busquedas || []).flatMap((b) => b.niveles || []).map((n) => n.filtros?.descripcion || n.termino || '').filter(Boolean))].slice(0, 6).join(' · ') || `${p.busquedas.length} registradas`}</p>}
    <div className="space-y-1">
      <p className="text-xs font-semibold">Productos</p>
      {productos.length === 0 && <p className="text-xs text-slate-500">Ninguno todavía: búscalo en el inventario.</p>}
      {productos.map((x, i) => <label key={x.codigo + i} className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={x.sel} onChange={(e) => setProductos((l) => l.map((y, j) => (j === i ? { ...y, sel: e.target.checked } : y)))} />
        <b>{x.codigo}</b> {x.descripcion}</label>)}
      <BuscarProducto modelo={null} onElegir={(x) => setProductos((l) => (l.some((y) => y.codigo === x.codigo) ? l : [...l, { ...x, sel: true }]))} />
    </div>
    <div className="space-y-1">
      <p className="text-xs font-semibold">¿Qué debe aprender Luna?</p>
      {opciones.map((o) => <label key={o} className="flex items-center gap-2 text-sm"><input type="radio" name={'op' + p.id} checked={op === o} onChange={() => setOp(o)} />{NOMBRE_OPCION[o]}</label>)}
    </div>
    <div className="grid gap-2 sm:grid-cols-3">
      {['ambos', 'uno', 'otro_nombre', 'otra_familia', 'otro_codigo'].includes(op) && <Campo label="Palabra que debe decir el producto (opcional, ej.: centro)"><Input value={palabra} onChange={(e) => setPalabra(e.target.value)} /></Campo>}
      {['sinonimo', 'otro_nombre', 'uno', 'otro_codigo', 'otra_familia'].includes(op) && <Campo label="Como lo dice el cliente"><Input value={frase} onChange={(e) => setFrase(e.target.value)} /></Campo>}
      {['sinonimo', 'otro_nombre'].includes(op) && <Campo label="Significa"><Input value={significa} onChange={(e) => setSignifica(e.target.value)} /></Campo>}
      {op === 'sinonimo' && <Campo label="Tipo de relación"><Sel value={relacion} onChange={setRelacion} opciones={RELACIONES} /></Campo>}
      {['ambos', 'uno', 'moto', 'compat', 'equivalencia', 'otro_nombre', 'otra_familia', 'otro_codigo'].includes(op) && <Campo label="Modelo (como está en el registro)"><Input value={modelo} onChange={(e) => setModelo(e.target.value.toUpperCase())} /></Campo>}
      {op === 'moto' && <Campo label="Alias o errores que usan los clientes (separados por coma)"><Input value={alias} onChange={(e) => setAlias(e.target.value)} /></Campo>}
      {op === 'compat' && <Campo label="Relación"><Sel value={relCompat} onChange={setRelCompat} opciones={COMPAT} /></Campo>}
      {['compat', 'equivalencia'].includes(op) && <Campo label="Condición (año, versión, medida…)"><Input value={condicion} onChange={(e) => setCondicion(e.target.value)} /></Campo>}
      {['compat', 'equivalencia'].includes(op) && <Campo label="Evidencia (obligatoria en frenos, dirección, suspensión y ruedas)"><Input value={evidencia} onChange={(e) => setEvidencia(e.target.value)} /></Campo>}
    </div>
    <Campo label="Respuesta o nota para el equipo (opcional)"><textarea className="min-h-[60px] rounded border p-2 text-sm" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={600} /></Campo>
    <div className="rounded border border-indigo-200 bg-indigo-50 p-2 text-xs text-indigo-950">{explicacion}</div>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={ocupado || (!SIN_CONOCIMIENTO.has(op) && !plan.length)} onClick={() => accion('responder', !SIN_CONOCIMIENTO.has(op))}>{SIN_CONOCIMIENTO.has(op) ? 'Guardar respuesta' : 'Aprobar conocimiento'}</Button>
      {!SIN_CONOCIMIENTO.has(op) && <Button size="sm" variant="outline" disabled={ocupado || !plan.length} onClick={() => accion('responder', false)}>Guardar como pendiente</Button>}
      <Button size="sm" variant="outline" disabled={ocupado} onClick={() => accion('en_revision')}>Revisar</Button>
      <Button size="sm" variant="outline" disabled={ocupado} onClick={() => accion('mas_informacion')}>Pedir más información</Button>
      <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => accion('descartar')}>Descartar</Button>
    </div>
    {mensaje && <p role="status" className="text-xs">{mensaje}</p>}
  </article>;
}

function ListaPreguntas({ tipo, estado = 'abiertas', vacio, onCambio }) {
  const [filtro, setFiltro] = useState(estado);
  const [ps, recargar, error] = useCarga(() => rpc('luna31_preguntas', { p_estado: filtro, p_tipo: tipo || null, p_limite: 60 }), [tipo, filtro]);
  return <div className="space-y-3">
    <div className="flex items-center gap-2 text-xs">Mostrar <Sel value={filtro} onChange={setFiltro} opciones={[['abiertas', 'Abiertas'], ['respondida', 'Respondidas'], ['aprobada', 'Aprobadas'], ['descartada', 'Descartadas'], ['todas', 'Todas']]} /></div>
    {error && <p className="text-red-700">{error}</p>}
    {ps && ps.length === 0 && <p className="text-slate-500">{vacio || 'Luna no tiene preguntas aquí.'}</p>}
    {(ps || []).map((p) => <Pregunta key={p.id + p.estado} p={p} onCambio={() => { recargar(); onCambio?.(); }} />)}
  </div>;
}

// ── Fotos (almacén privado; URL firmada de 10 minutos) ──
function Recortador({ url, onRecorte }) {
  const ref = useRef(null);
  const [sel, setSel] = useState(null);
  const ini = useRef(null);
  const pos = (e) => { const r = ref.current.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };
  async function exportar() {
    const img = ref.current; if (!sel || !img) return;
    const w = Math.round(img.naturalWidth * sel.w), h = Math.round(img.naturalHeight * sel.h);
    if (w < 20 || h < 20) return;
    const c = document.createElement('canvas'); const escala = Math.min(1, 1024 / Math.max(w, h)); c.width = Math.round(w * escala); c.height = Math.round(h * escala);
    c.getContext('2d').drawImage(img, img.naturalWidth * sel.x, img.naturalHeight * sel.y, w, h, 0, 0, c.width, c.height);
    onRecorte(c.toDataURL('image/jpeg', 0.85));
  }
  return <div className="space-y-1">
    <div className="relative inline-block select-none" onMouseDown={(e) => { ini.current = pos(e); setSel(null); }}
      onMouseMove={(e) => { if (!ini.current) return; const p = pos(e); setSel({ x: Math.min(p.x, ini.current.x), y: Math.min(p.y, ini.current.y), w: Math.abs(p.x - ini.current.x), h: Math.abs(p.y - ini.current.y) }); }}
      onMouseUp={() => { ini.current = null; }}>
      <img ref={ref} src={url} crossOrigin="anonymous" alt="Foto comercial pendiente" className="max-h-72 rounded border" draggable={false} />
      {sel && <div className="pointer-events-none absolute border-2 border-indigo-500 bg-indigo-500/10" style={{ left: `${sel.x * 100}%`, top: `${sel.y * 100}%`, width: `${sel.w * 100}%`, height: `${sel.h * 100}%` }} />}
    </div>
    <p className="text-[11px] text-slate-500">Arrastra sobre la foto para recortar solo la pieza (quita caras, placas o datos personales).</p>
    <Button size="sm" variant="outline" disabled={!sel} onClick={exportar}>Guardar recorte</Button>
  </div>;
}

function Foto({ i, onCambio }) {
  const [url, setUrl] = useState('');
  const [producto, setProducto] = useState(null);
  const [pieza, setPieza] = useState(i.propuesta?.pieza || '');
  const [modelo, setModelo] = useState(i.moto?.modelo || i.propuesta?.modelo || '');
  const [mensaje, setMensaje] = useState('');
  const [ocupado, setOcupado] = useState(false);
  async function ver() {
    setOcupado(true);
    try { const r = await invocarConSesion('luna-aprendizaje', { accion: 'ver', imagen_id: i.id }); setUrl(r.url); } catch (e) { setMensaje(e.message); }
    setOcupado(false);
  }
  async function decidir(accion) {
    if (['rechazar', 'eliminar'].includes(accion) && !window.confirm(accion === 'eliminar' ? '¿Eliminar la foto del almacén privado?' : '¿Rechazar esta foto?')) return;
    setOcupado(true); setMensaje('');
    try {
      if (['rechazar', 'eliminar'].includes(accion) && i.tiene_archivo) await invocarConSesion('luna-aprendizaje', { accion: 'borrar', imagen_id: i.id });
      await rpc('luna31_imagen_decidir', { p_id: i.id, p_accion: accion, p_datos: { codigo: producto?.codigo || null, pieza, moto: modelo ? { modelo } : null } });
      setMensaje('Guardado.'); onCambio?.();
    } catch (e) { setMensaje(e.message); }
    setOcupado(false);
  }
  async function recorte(dataUrl) {
    setOcupado(true);
    try { await invocarConSesion('luna-aprendizaje', { accion: 'recorte', imagen_id: i.id, jpeg_base64: dataUrl }); await rpc('luna31_imagen_decidir', { p_id: i.id, p_accion: 'corregir', p_datos: { recortada: true } }); setMensaje('Recorte guardado (reemplaza la foto completa).'); await ver(); } catch (e) { setMensaje(e.message); }
    setOcupado(false);
  }
  return <article className="space-y-2 rounded-lg border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">📷 {i.motivo}</p><Estado e={i.estado} /></div>
    <p className="text-xs text-slate-600">Propuesta de la visión: {[i.propuesta?.pieza, i.propuesta?.familia, i.propuesta?.marca, i.propuesta?.modelo].filter(Boolean).join(' · ') || '—'}{i.propuesta?.certeza ? ` (certeza ${i.propuesta.certeza})` : ''} · {hora(i.creado_en)}</p>
    {!url ? <Button size="sm" variant="outline" disabled={ocupado} onClick={ver}>Ver foto (privada)</Button> : <Recortador url={url} onRecorte={recorte} />}
    <div className="grid gap-2 sm:grid-cols-2">
      <Campo label="Pieza"><Input value={pieza} onChange={(e) => setPieza(e.target.value)} /></Campo>
      <Campo label="Modelo de la moto"><Input value={modelo} onChange={(e) => setModelo(e.target.value.toUpperCase())} /></Campo>
    </div>
    {producto ? <p className="text-sm">Producto: <b>{producto.codigo}</b> {producto.descripcion} <button type="button" className="text-xs underline" onClick={() => setProducto(null)}>cambiar</button></p> : <BuscarProducto onElegir={setProducto} />}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={ocupado} onClick={() => decidir('referencia')}>Guardar como referencia</Button>
      <Button size="sm" variant="outline" disabled={ocupado} onClick={() => decidir('corregir')}>Corregir datos</Button>
      <Button size="sm" variant="outline" disabled={ocupado} onClick={() => decidir('rechazar')}>Rechazar</Button>
      <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => decidir('eliminar')}>Eliminar</Button>
    </div>
    {mensaje && <p role="status" className="text-xs">{mensaje}</p>}
  </article>;
}

function Fotos({ clases, onCambio }) {
  const [estado, setEstado] = useState('pendiente');
  const [fotos, recargar, error] = useCarga(() => rpc('luna31_imagenes', { p_estado: estado }), [estado]);
  const vis = (fotos || []).filter((f) => !clases || clases.includes(f.clase || 'repuesto'));
  return <div className="space-y-3">
    <p className="rounded bg-amber-50 p-2 text-xs text-amber-950">Honestidad: guardar una foto como referencia NO entrena a Luna. Queda como ejemplo verificado, privado y de esta empresa, para que una persona la consulte y para futuras etapas. Solo entran fotos comerciales (nunca de contactos protegidos, comprobantes, documentos ni personas).</p>
    <div className="flex items-center gap-2 text-xs">Mostrar <Sel value={estado} onChange={setEstado} opciones={[['pendiente', 'Pendientes'], ['referencia', 'Referencias'], ['rechazada', 'Rechazadas'], ['todas', 'Todas']]} /></div>
    {error && <p className="text-red-700">{error}</p>}
    {fotos && vis.length === 0 && <p className="text-slate-500">No hay fotos aquí.</p>}
    {vis.map((i) => <Foto key={i.id + i.estado} i={i} onCambio={() => { recargar(); onCambio?.(); }} />)}
  </div>;
}

// ── Banco de conocimiento (con historial, versiones, reversión y conflictos) ──
function describir(k) {
  const d = k.datos || {};
  if (k.tipo === 'expresion') return `«${d.expresion}» → «${d.interpretacion}» (${(RELACIONES.find((r) => r[0] === d.relacion) || [])[1] || d.relacion})`;
  if (k.tipo === 'moto') return `${(d.marca || '').toUpperCase()} ${(d.modelo || '').toUpperCase()}${d.cc ? ` ${d.cc}cc` : ''}${(d.alias || []).length ? ` · alias: ${d.alias.join(', ')}` : ''}${(d.errores || []).length ? ` · errores: ${d.errores.join(', ')}` : ''}`;
  if (k.tipo === 'familia') return `Familia ${d.concepto}${(d.exigir || []).length ? ` que diga «${d.exigir.join(' ')}»` : ''}: ${d.regla === 'preguntar_variante' ? 'preguntar al cliente la variante' : d.regla === 'ofrecer_ambas' ? 'ofrecer ambas' : 'solo buscar'}${(d.modelos || []).length ? ` · ${d.modelos.join(', ').toUpperCase()}` : ''}`;
  if (k.tipo === 'asociacion') return `${d.concepto}${(d.exigir || []).length ? ` «${d.exigir.join(' ')}»` : ''} → ${(d.productos || []).map((p) => p.codigo).join(', ')}${(d.modelos || []).length ? ` · ${d.modelos.join(', ').toUpperCase()}` : ''}`;
  return d.titulo || d.texto || '';
}
// Probar lo aprobado con GPT-6 Luna en el laboratorio privado (cliente simulado; nunca se envía nada a nadie).
function ProbarLab() {
  const [t, setT] = useState('');
  const [r, setR] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const id = useRef('centro-' + Math.random().toString(36).slice(2, 10)).current;
  async function enviar() {
    setOcupado(true);
    try { setR(await invocarConSesion('luna-laboratorio', { accion: 'conversar', conversacion: id, texto: t, conocimiento: true })); } catch (e) { setR({ ok: false, error: e.message }); }
    setOcupado(false);
  }
  return <div className="space-y-1 rounded border border-indigo-200 p-2 text-xs">
    <p className="text-slate-600">Escribe como un cliente. Luna responde en el laboratorio con lo APROBADO de esta empresa (aunque esté apagado en producción). No se envía nada.</p>
    <div className="flex gap-1"><Input value={t} onChange={(e) => setT(e.target.value)} placeholder="¿Tiene el centro del clutch para una Stryker?" /><Button size="sm" disabled={ocupado || !t.trim()} onClick={enviar}>Probar</Button></div>
    {r && (r.ok ? <div className="space-y-1"><p className="whitespace-pre-wrap rounded bg-slate-50 p-2">{r.texto || `(${r.accion})`}</p>
      <p className="text-slate-500">Conocimiento usado: {(r.conocimiento_usado || []).length || 'ninguno'} · {(r.lineas || []).map((l) => `${l.pieza}${l.codigo ? ` ${l.codigo}` : ''} (${l.estado})`).join(' · ')}</p></div>
      : <p className="text-red-700">{r.error}</p>)}
  </div>;
}
function Banco({ tipo, onCambio }) {
  const [estado, setEstado] = useState('');
  const [buscar, setBuscar] = useState('');
  const [ks, recargar, error] = useCarga(() => rpc('luna31_conocimientos', { p_tipo: tipo || null, p_estado: estado || null, p_buscar: buscar || null }), [tipo, estado]);
  const [hist, setHist] = useState(null);
  const [ficha, setFicha] = useState(null);
  const [probar, setProbar] = useState(null);
  const [ejemplos, setEjemplos] = useState(null);
  const [mensaje, setMensaje] = useState('');
  // Corregir = versión nueva PENDIENTE: la anterior deja de usarse en ese momento y la nueva no se usa hasta aprobarla.
  async function corregir(k) {
    const d = k.datos || {};
    const nuevo = k.tipo === 'expresion' ? window.prompt(`«${d.expresion}» significa…`, d.interpretacion || '') : window.prompt(`Alias de ${String(d.modelo || '').toUpperCase()} (separados por coma)`, (d.alias || []).join(', '));
    if (nuevo == null || !nuevo.trim()) return;
    if (!window.confirm('La versión actual deja de usarse ahora y la corrección queda PENDIENTE hasta que la apruebes. ¿Continuar?')) return;
    const datos = k.tipo === 'expresion' ? { ...d, interpretacion: nuevo.trim() } : { ...d, alias: lista(nuevo) };
    try { const r = await rpc('luna31_conocimiento_guardar', { p_id: k.id, p_tipo: k.tipo, p_datos: datos, p_aprobar: false, p_nota: 'corregido en el Centro' }); setMensaje(`Corregido: versión ${r.version}, pendiente de aprobación.`); } catch (x) { setMensaje(x.message); }
    recargar(); onCambio?.();
  }
  async function cambiar(id, e) {
    if (['desactivada', 'rechazada', 'obsoleta'].includes(e) && !window.confirm(`¿Marcar como ${ESTADOS[e]}? Luna dejará de usarlo.`)) return;
    try { const r = await rpc('luna31_conocimiento_estado', { p_id: id, p_estado: e, p_motivo: 'Centro de Aprendizaje' }); setMensaje(r.conflicto ? 'Contradice otro conocimiento: quedó EN CONFLICTO.' : 'Listo.'); } catch (x) { setMensaje(x.message); }
    recargar(); onCambio?.();
  }
  async function revertir(id, v) {
    if (!window.confirm(`¿Volver a la versión ${v}? Quedará PENDIENTE hasta que alguien la apruebe.`)) return;
    try { await rpc('luna31_conocimiento_revertir', { p_id: id, p_version: v }); setHist(null); setMensaje('Revertido: queda pendiente de aprobación.'); } catch (x) { setMensaje(x.message); }
    recargar(); onCambio?.();
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <Sel value={estado} onChange={setEstado} opciones={[['', 'Todos los estados'], ...['aprobada', 'pendiente', 'en_conflicto', 'desactivada', 'rechazada', 'obsoleta'].map((e) => [e, ESTADOS[e]])]} />
      <Input className="max-w-xs" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar" onKeyDown={(e) => e.key === 'Enter' && recargar()} />
    </div>
    {error && <p className="text-red-700">{error}</p>}
    {ks && ks.length === 0 && <p className="text-slate-500">Todavía no hay conocimientos aquí.</p>}
    <ul className="divide-y rounded border">{(ks || []).map((k) => <li key={k.id} className="space-y-1 p-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm"><Estado e={k.estado} /> <span className="text-xs text-slate-500">{k.tipo} v{k.version}</span> {describir(k)}</span>
        <span className="text-xs text-slate-500">{k.usos} usos{k.ultimo_uso ? ` · último ${hora(k.ultimo_uso)}` : ''}</span></div>
      <p className="text-[11px] text-slate-500">Fuente: {k.fuente} · aprobado por {k.aprobado_por || '—'} el {hora(k.aprobado_en)} · revisar {hora(k.revisar_en)}{k.motivo ? ` · ${k.motivo}` : ''}</p>
      {k.recuperaciones != null && <p className="text-[11px] text-slate-600">
        {k.recuperaciones} recuperaciones · {k.usos_efectivos} terminaron en cotización · {k.productos_encontrados} productos encontrados · {k.rechazos} respuestas corregidas · {k.versiones} versiones · riesgo{' '}
        <b className={k.riesgo === 'alto' ? 'text-red-700' : k.riesgo === 'medio' ? 'text-amber-700' : ''}>{{ alto: 'alto', medio: 'medio', sin_uso: 'sin uso todavía', bajo: 'bajo' }[k.riesgo] || '—'}</b>
      </p>}
      <div className="flex flex-wrap gap-1">
        {k.estado !== 'aprobada' && k.estado !== 'en_conflicto' && <Button size="sm" variant="outline" onClick={() => cambiar(k.id, 'aprobada')}>Aprobar</Button>}
        {k.estado === 'aprobada' && <Button size="sm" variant="outline" onClick={() => cambiar(k.id, 'desactivada')}>Desactivar</Button>}
        {k.estado !== 'rechazada' && <Button size="sm" variant="ghost" onClick={() => cambiar(k.id, 'rechazada')}>Rechazar</Button>}
        {k.estado === 'aprobada' && <Button size="sm" variant="ghost" onClick={() => cambiar(k.id, 'obsoleta')}>Obsoleto</Button>}
        <Button size="sm" variant="ghost" onClick={async () => setHist({ id: k.id, v: await rpc('luna31_historial', { p_id: k.id }) })}>Historial</Button>
        <Button size="sm" variant="ghost" onClick={async () => { try { setFicha(ficha?.id === k.id ? null : await rpc('luna31_conocimiento_detalle', { p_id: k.id })); } catch (x) { setMensaje(x.message); } }}>Ficha</Button>
        {['expresion', 'moto'].includes(k.tipo) && <Button size="sm" variant="ghost" onClick={() => corregir(k)}>Corregir</Button>}
        <Button size="sm" variant="ghost" onClick={() => setProbar(probar === k.id ? null : k.id)}>Probar en laboratorio</Button>
        <Button size="sm" variant="ghost" onClick={async () => { try { setEjemplos(ejemplos?.id === k.id ? null : { id: k.id, v: await rpc('luna312_ejemplos', { p_id: k.id }) }); } catch (x) { setMensaje(x.message); } }}>Ejemplos</Button>
      </div>
      {ficha?.id === k.id && <div className="grid gap-1 rounded bg-slate-50 p-2 text-xs sm:grid-cols-2">
        <span>Qué aprendió: <b>{describir(k)}</b></span><span>Vigente para Luna: <b>{ficha.vigente ? 'sí' : 'no'}</b>{ficha.en_conflicto ? ' (en conflicto)' : ''}</span>
        <span>Creado por {ficha.creado_por || '—'} el {hora(ficha.creado_en)}</span><span>Aprobado por {ficha.aprobado_por || '—'} el {hora(ficha.aprobado_en)}</span>
        <span>Productos: {(ficha.datos?.productos || []).map((x) => x.codigo).join(', ') || '—'}</span><span>Motocicletas: {(ficha.datos?.modelos || []).join(', ').toUpperCase() || (ficha.datos?.modelo || '').toUpperCase() || 'todas'}</span>
        <span>Condiciones: {[(ficha.datos?.exigir || []).length ? `debe decir «${ficha.datos.exigir.join(' ')}»` : '', ficha.datos?.regla ? ficha.datos.regla.replace(/_/g, ' ') : '', ficha.caduca_en ? `caduca ${hora(ficha.caduca_en)}` : ''].filter(Boolean).join(' · ') || '—'}</span>
        <span>Versión {ficha.version} ({ficha.versiones} en el historial) · {ficha.usos} usos · {ficha.usos_sombra} en sombra · último {hora(ficha.ultimo_uso)}</span>
      </div>}
      {probar === k.id && <ProbarLab />}
      {ejemplos?.id === k.id && <ul className="rounded bg-slate-50 p-2 text-xs">{ejemplos.v.length === 0 ? <li>Todavía no se ha usado con clientes.</li> : ejemplos.v.map((e) => <li key={e.creado_en}>
        {hora(e.creado_en)} · {e.uso === 'sombra' ? 'en sombra (no aplicado)' : 'aplicado'} · {e.accion}{(e.codigos || []).length ? ` · ${e.codigos.join(', ')}` : ''}{e.corregida ? ' · el administrador corrigió la respuesta' : ''}</li>)}</ul>}
      {hist?.id === k.id && <ul className="rounded bg-slate-50 p-2 text-xs">{hist.v.map((v) => <li key={v.version + v.cambiado_en} className="flex items-center justify-between gap-2 py-0.5">
        <span>v{v.version} · {ESTADOS[v.estado] || v.estado} · {hora(v.cambiado_en)} · {v.por || '—'}{v.motivo ? ` · ${v.motivo}` : ''}</span>
        {v.version < k.version && <Button size="sm" variant="ghost" onClick={() => revertir(k.id, v.version)}>Volver a esta</Button>}</li>)}</ul>}
    </li>)}</ul>
    {mensaje && <p role="status" className="text-xs">{mensaje}</p>}
  </div>;
}

function Conflictos({ onCambio }) {
  const [cs, recargar] = useCarga(() => rpc('luna31_conflictos'), []);
  if (!cs?.length) return <p className="text-xs text-slate-500">Sin conflictos abiertos.</p>;
  return <ul className="space-y-2">{cs.map((c) => <li key={c.id} className="rounded border border-red-200 bg-red-50 p-2 text-xs">
    <p className="font-semibold">Contradicción ({c.tipo}) — Luna no usa ninguno de los dos hasta que elijas</p>
    <p>A: {JSON.stringify(c.detalle?.a)} · B: {JSON.stringify(c.detalle?.b)}</p>
    <div className="mt-1 flex gap-2">{[['A', c.a_id], ['B', c.b_id]].map(([n, id]) => <Button key={n} size="sm" variant="outline" onClick={async () => { await rpc('luna31_conflicto_resolver', { p_id: c.id, p_ganador: id }); recargar(); onCambio?.(); }}>Queda {n}</Button>)}</div>
  </li>)}</ul>;
}

// ── Formularios directos ──
function NuevoSinonimo({ onCambio }) {
  const [f, setF] = useState({ expresion: '', interpretacion: '', relacion: 'sinonimo_exacto', ambito: 'pieza' });
  const [m, setM] = useState('');
  async function guardar(aprobar) {
    try { const r = await rpc('luna31_conocimiento_guardar', { p_id: null, p_tipo: 'expresion', p_datos: f, p_aprobar: aprobar }); setM(r.duplicado ? 'Ya existe.' : r.conflicto ? 'Contradice otro: quedó EN CONFLICTO.' : 'Guardado.'); onCambio?.(); } catch (e) { setM(e.message); }
  }
  return <div className="grid gap-2 rounded border p-2 sm:grid-cols-5">
    <Campo label="Como lo dice el cliente"><Input value={f.expresion} onChange={(e) => setF({ ...f, expresion: e.target.value })} /></Campo>
    <Campo label="Significa"><Input value={f.interpretacion} onChange={(e) => setF({ ...f, interpretacion: e.target.value })} /></Campo>
    <Campo label="Relación"><Sel value={f.relacion} onChange={(v) => setF({ ...f, relacion: v })} opciones={RELACIONES} /></Campo>
    <Campo label="Ámbito"><Sel value={f.ambito} onChange={(v) => setF({ ...f, ambito: v })} opciones={[['pieza', 'Pieza'], ['marca', 'Marca'], ['modelo', 'Modelo'], ['posicion', 'Posición'], ['lado', 'Lado'], ['color', 'Color']]} /></Campo>
    <div className="flex items-end gap-1"><Button size="sm" onClick={() => guardar(true)}>Aprobar</Button><Button size="sm" variant="outline" onClick={() => guardar(false)}>Pendiente</Button></div>
    {m && <p className="text-xs sm:col-span-5">{m}</p>}
    <p className="text-[11px] text-slate-500 sm:col-span-5">Solo «sinónimo exacto», «nombre alternativo», «error» y «coloquial» reemplazan palabras. «Componente relacionado» o «conjunto completo» NUNCA se tratan como la misma pieza.</p>
  </div>;
}

// 3.2 §12-D: ENSEÑAR A LUNA en lenguaje natural. Luna (en el navegador, sin IA) lo convierte en una propuesta
// estructurada; la persona la revisa y decide. «Revisa también» = buscar también (NO es compatibilidad).
// Las compatibilidades se guardan desde «Compatibilidades» (exigen producto, alcance y, en piezas de seguridad, evidencia).
const CLASE_ENSENANZA = { ampliar_busqueda: 'Ampliar la búsqueda', compatibilidad: 'Compatibilidad', incompatibilidad: 'Incompatibilidad', equivalencia: 'Equivalencia (palabra)', recomendacion: 'Recomendación comercial', no_entendida: 'No entendida' };
function EnsenarALuna({ onCambio }) {
  const [t, setT] = useState('');
  const [p, setP] = useState(null);
  const [m, setM] = useState('');
  const [d] = useCarga(() => rpc('luna31_motos', { p_buscar: null }), []);
  const modelos = useMemo(() => (d?.registro || []).map((r) => r.nombre).filter(Boolean), [d]);
  function interpretar() { setM(''); setP(interpretarEnsenanza(t, { modelos })); }
  async function guardar(aprobar) {
    if (!p?.tipo || p.tipo === 'compatibilidad') return;
    const { regla, ...datos } = p.datos || {};
    try { const r = await rpc('luna31_conocimiento_guardar', { p_id: null, p_tipo: p.tipo, p_datos: datos, p_aprobar: aprobar });
      setM(r.duplicado ? 'Ya existe.' : r.conflicto ? 'Contradice otro conocimiento: quedó EN CONFLICTO.' : aprobar ? 'Aprobado.' : 'Guardado como pendiente.'); onCambio?.(); } catch (e) { setM(e.message); }
  }
  return <div className="space-y-2 rounded border p-2">
    <p className="text-xs text-slate-600">Escribe lo que quieres que Luna sepa, como se lo dirías a un vendedor nuevo. Luna lo convierte en una propuesta y tú decides.</p>
    <textarea className="w-full rounded border p-2 text-sm" rows={3} value={t} onChange={(e) => setT(e.target.value)} placeholder="Cuando un cliente pide el centro de cloche de una TVS Stryker 125, revisa también el centro de clutch completo con código 004022" />
    <Button size="sm" onClick={interpretar} disabled={!t.trim()}>Interpretar</Button>
    {p && <div className="space-y-1 rounded bg-slate-50 p-2 text-xs">
      <div><b>Tipo:</b> {CLASE_ENSENANZA[p.clase]}{p.moto && <> · <b>Moto:</b> {p.moto}</>}{p.codigos.length > 0 && <> · <b>Códigos:</b> {p.codigos.join(', ')}</>}</div>
      <div><b>Lo que entendí:</b> {p.resumen}</div>
      {p.confirmar.length > 0 && <ul className="list-disc pl-4 text-amber-700">{p.confirmar.map((x) => <li key={x}>{x}</li>)}</ul>}
      {p.avisos.length > 0 && <ul className="list-disc pl-4 text-red-700">{p.avisos.map((x) => <li key={x}>{x}</li>)}</ul>}
      {p.clase === 'recomendacion' && <p className="text-slate-500">Se guarda como «buscar también»: el orden de preferencia todavía no lo aplica el motor.</p>}
      {p.tipo === 'compatibilidad'
        ? <p className="text-indigo-700">Las compatibilidades se registran en «Compatibilidades»: elige el producto, la moto, los años y la evidencia.</p>
        : p.tipo && <div className="flex gap-1"><Button size="sm" variant="outline" onClick={() => guardar(false)}>Guardar pendiente</Button><Button size="sm" disabled={p.confirmar.length > 0} onClick={() => guardar(true)}>Aprobar</Button></div>}
    </div>}
    {m && <p className="text-xs">{m}</p>}
  </div>;
}

function NuevaMoto({ registro, onCambio }) {
  const [f, setF] = useState({ marca: '', modelo: '', familia: '', variante: '', cc: '', anio_desde: '', anio_hasta: '', codigo_fabricante: '', nombre_comercial: '', alias: '', errores: '', relacionados: '' });
  const [m, setM] = useState('');
  async function guardar(aprobar) {
    const datos = { ...f, alias: lista(f.alias), errores: lista(f.errores), relacionados: lista(f.relacionados), modelo_id: registro?.find((r) => r.nombre === f.modelo)?.id || null };
    try { const r = await rpc('luna31_conocimiento_guardar', { p_id: null, p_tipo: 'moto', p_datos: datos, p_aprobar: aprobar }); setM(r.duplicado ? 'Ese modelo ya tiene ficha: edítala desde el banco.' : r.conflicto ? 'Contradice otra ficha: EN CONFLICTO.' : 'Guardado.'); onCambio?.(); } catch (e) { setM(e.message); }
  }
  const C = (k, l) => <Campo label={l}><Input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Campo>;
  return <div className="grid gap-2 rounded border p-2 sm:grid-cols-4">
    {C('marca', 'Marca')}<Campo label="Modelo (del registro)"><Input list="luna31-modelos" value={f.modelo} onChange={(e) => setF({ ...f, modelo: e.target.value.toUpperCase() })} /></Campo>
    <datalist id="luna31-modelos">{(registro || []).map((r) => <option key={r.id} value={r.nombre} />)}</datalist>
    {C('familia', 'Familia')}{C('variante', 'Variante')}{C('cc', 'Cilindrada')}{C('anio_desde', 'Año desde')}{C('anio_hasta', 'Año hasta')}{C('codigo_fabricante', 'Código del fabricante')}
    {C('nombre_comercial', 'Nombre comercial')}{C('alias', 'Alias (coma)')}{C('errores', 'Errores comunes (coma)')}{C('relacionados', 'Modelos relacionados (coma)')}
    <div className="flex items-end gap-1 sm:col-span-4"><Button size="sm" onClick={() => guardar(true)}>Aprobar</Button><Button size="sm" variant="outline" onClick={() => guardar(false)}>Pendiente</Button>{m && <span className="text-xs">{m}</span>}</div>
    <p className="text-[11px] text-slate-500 sm:col-span-4">«Relacionados» es solo información: Luna NO asume que comparten piezas por tener la misma cilindrada o parecerse.</p>
  </div>;
}

function Compatibilidades({ onCambio }) {
  const [buscar, setBuscar] = useState('');
  const [cs, recargar, error] = useCarga(() => rpc('luna31_compatibilidades', { p_buscar: buscar || null }), []);
  const [prod, setProd] = useState(null);
  const [f, setF] = useState({ marca: '', modelo: '', variante: '', anio_desde: '', anio_hasta: '', relacion: 'compatible', condicion: '', observacion: '', evidencia: '' });
  const [m, setM] = useState('');
  const [hist, setHist] = useState(null);
  async function guardar(aprobar) {
    try { const r = await rpc('luna31_compat_guardar', { p_id: null, p_datos: { ...f, codigo: prod?.codigo }, p_aprobar: aprobar, p_pregunta: null }); setM(r.duplicado ? 'Ya existe.' : r.conflicto ? 'Contradice otra: EN CONFLICTO.' : 'Guardado.'); recargar(); onCambio?.(); } catch (e) { setM(e.message); }
  }
  async function estado(id, e) { try { await rpc('luna31_compat_estado', { p_id: id, p_estado: e }); } catch (x) { setM(x.message); } recargar(); onCambio?.(); }
  const C = (k, l) => <Campo label={l}><Input value={f[k]} onChange={(e) => setF({ ...f, [k]: k === 'modelo' ? e.target.value.toUpperCase() : e.target.value })} /></Campo>;
  return <div className="space-y-3">
    <div className="space-y-2 rounded border p-2">
      {prod ? <p className="text-sm">Producto: <b>{prod.codigo}</b> {prod.descripcion} <button type="button" className="text-xs underline" onClick={() => setProd(null)}>cambiar</button></p> : <BuscarProducto onElegir={setProd} />}
      <div className="grid gap-2 sm:grid-cols-4">{C('marca', 'Marca')}{C('modelo', 'Modelo')}{C('variante', 'Variante')}<Campo label="Relación"><Sel value={f.relacion} onChange={(v) => setF({ ...f, relacion: v })} opciones={COMPAT} /></Campo>
        {C('anio_desde', 'Año desde')}{C('anio_hasta', 'Año hasta')}{C('condicion', 'Condición')}{C('evidencia', 'Evidencia')}</div>
      {C('observacion', 'Observación')}
      <div className="flex gap-1"><Button size="sm" disabled={!prod || !f.modelo} onClick={() => guardar(true)}>Aprobar</Button><Button size="sm" variant="outline" disabled={!prod || !f.modelo} onClick={() => guardar(false)}>Pendiente</Button>{m && <span className="text-xs">{m}</span>}</div>
      <p className="text-[11px] text-slate-500">Frenos, dirección, suspensión y ruedas no se aprueban sin evidencia. Luna nunca confirma una compatibilidad que no esté aprobada aquí o en la ficha del producto. Si pones «Año desde/hasta» y el cliente no dice el año, Luna se lo pregunta antes de confirmar; si dos compatibilidades se contradicen, no confirma ninguna.</p>
    </div>
    <div className="flex gap-2"><Input className="max-w-xs" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por código o modelo" onKeyDown={(e) => e.key === 'Enter' && recargar()} /></div>
    {error && <p className="text-red-700">{error}</p>}
    <ul className="divide-y rounded border text-sm">{(cs || []).map((c) => <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
      <span><Estado e={c.estado} /> <b>{c.codigo}</b> {c.descripcion} → {c.modelo}{c.variante ? ` ${c.variante}` : ''}{c.anio_desde ? ` (${c.anio_desde}–${c.anio_hasta || ''})` : ''} · {(COMPAT.find((x) => x[0] === c.relacion) || [])[1]}{c.condicion ? ` · ${c.condicion}` : ''}{c.critica ? ' · ⚠ pieza de seguridad' : ''}
        <span className="block text-[11px] text-slate-500">Fuente {c.fuente} · validó {c.responsable_nombre || '—'} {hora(c.validado_en)}{c.evidencia ? ` · evidencia: ${c.evidencia}` : ''}</span></span>
      <span className="flex gap-1">{c.estado !== 'aprobada' && c.estado !== 'en_conflicto' && <Button size="sm" variant="outline" onClick={() => estado(c.id, 'aprobada')}>Aprobar</Button>}
        {c.estado === 'aprobada' && <Button size="sm" variant="outline" onClick={() => estado(c.id, 'desactivada')}>Desactivar</Button>}
        {c.estado !== 'rechazada' && <Button size="sm" variant="ghost" onClick={() => estado(c.id, 'rechazada')}>Rechazar</Button>}
        <Button size="sm" variant="ghost" onClick={async () => { try { setHist(hist?.id === c.id ? null : { id: c.id, v: await rpc('luna31_compat_historial', { p_id: c.id }) }); } catch (x) { setM(x.message); } }}>Historial</Button></span>
      {hist?.id === c.id && <ul className="w-full rounded bg-slate-50 p-2 text-xs">{hist.v.map((v, i) => <li key={i}>v{v.version} · {ESTADOS[v.estado] || v.estado} · {hora(v.cambiado_en)} · {v.por || '—'} · {(COMPAT.find((x) => x[0] === v.datos?.relacion) || [])[1] || v.datos?.relacion}{v.datos?.anio_desde ? ` desde ${v.datos.anio_desde}` : ''}{v.datos?.anio_hasta ? ` hasta ${v.datos.anio_hasta}` : ''}</li>)}</ul>}
    </li>)}</ul>
  </div>;
}

function Motos({ onCambio }) {
  const [buscar, setBuscar] = useState('');
  const [d, recargar] = useCarga(() => rpc('luna31_motos', { p_buscar: buscar || null }), []);
  return <div className="space-y-3">
    <NuevaMoto registro={d?.registro} onCambio={() => { recargar(); onCambio?.(); }} />
    <h3 className="text-xs font-semibold">Fichas enseñadas</h3>
    <Banco tipo="moto" onCambio={onCambio} />
    <h3 className="text-xs font-semibold">Registro de modelos de la empresa ({d?.registro?.length || 0})</h3>
    <Input className="max-w-xs" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar modelo" onKeyDown={(e) => e.key === 'Enter' && recargar()} />
    <div className="flex max-h-40 flex-wrap gap-1 overflow-auto text-xs">{(d?.registro || []).map((r) => <span key={r.id} className="rounded bg-slate-100 px-2 py-0.5">{r.marca ? `${r.marca} ` : ''}{r.nombre} · {r.productos}</span>)}</div>
    <h3 className="text-xs font-semibold">Fotos de motos por identificar</h3>
    <Fotos clases={['moto_completa']} onCambio={onCambio} />
  </div>;
}

function Correcciones({ onCambio }) {
  const [ds, , error] = useCarga(() => rpc('luna_motor_decisiones', { p_limite: 30, p_solo: 'busquedas' }), []);
  const [cs, recargarCs] = useCarga(() => rpc('luna31_correcciones'), []);
  const [abierta, setAbierta] = useState(null);
  const [f, setF] = useState({ tipo: 'producto_existe', nota: '', codigo: '' });
  const [m, setM] = useState('');
  async function corregir(id) {
    try { await rpc('luna31_corregir', { p_decision_id: id, p_tipo: f.tipo, p_nota: f.nota || null, p_codigo: f.codigo || null }); setM('Corrección enviada a «Luna me pregunta» para aprobarla.'); setAbierta(null); recargarCs(); onCambio?.(); } catch (e) { setM(e.message); }
  }
  return <div className="space-y-3">
    <p className="text-xs text-slate-600">Corregir una respuesta NO cambia a Luna de inmediato: crea una propuesta en «Luna me pregunta». No modifica las instrucciones de Luna.</p>
    {error && <p className="text-red-700">{error}</p>}
    <ul className="divide-y rounded border text-sm">{(ds || []).map((d) => <li key={d.id} className="space-y-1 p-2">
      <p className="text-xs text-slate-500">{hora(d.creado_en)} · {d.modo} · {d.accion}{d.enviado ? ' · enviada' : ''}</p>
      <p>{(d.busquedas || []).map((b) => `${b.pieza}: ${b.estado}${b.codigo ? ` (${b.codigo})` : ''}`).join(' · ')}</p>
      {abierta === d.id ? <div className="grid gap-2 sm:grid-cols-4">
        <Sel value={f.tipo} onChange={(v) => setF({ ...f, tipo: v })} opciones={[['producto_existe', 'El producto sí existe'], ['modelo_mal_interpretado', 'Interpretó mal el modelo'], ['derivacion_innecesaria', 'No hacía falta pasar a una persona'], ['respuesta_correcta', 'La respuesta correcta era otra']]} />
        <Input value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value })} placeholder="Código correcto (opcional)" />
        <Input value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} placeholder="Qué debió hacer" maxLength={300} />
        <Button size="sm" onClick={() => corregir(d.id)}>Enviar corrección</Button>
      </div> : <Button size="sm" variant="ghost" onClick={() => setAbierta(d.id)}>Corregir esta respuesta</Button>}
    </li>)}</ul>
    {m && <p role="status" className="text-xs">{m}</p>}
    <h3 className="text-xs font-semibold">Correcciones registradas</h3>
    <ul className="text-xs">{(cs || []).map((c) => <li key={c.id}>{hora(c.creado_en)} · {c.tipo} · {c.por || '—'} · {c.pregunta ? ESTADOS[c.pregunta.estado] : '—'}{c.nota ? ` · ${c.nota}` : ''}</li>)}</ul>
    <ListaPreguntas tipo="correccion" vacio="No hay correcciones pendientes de enseñar." onCambio={onCambio} />
  </div>;
}

export function CentroAprendizajeLuna() {
  const [seccion, setSeccion] = useState('resumen');
  const [panel, recargar, error] = useCarga(() => rpc('luna31_panel'), []);
  const [ocupado, setOcupado] = useState(false);
  if (error && /permiso|administrador|habilitado/i.test(error)) return null;
  if (!panel) return error ? <p className="text-xs text-red-700">{error}</p> : null;
  const modo = panel.config?.conocimiento_modo || (panel.config?.conocimiento_activo ? 'activo_en_piloto' : 'desactivado');
  const activo = modo === 'activo_en_piloto';
  async function cambiarModo(nuevo) {
    if (nuevo === modo) return;
    const txt = { desactivado: 'Luna dejará de usar el conocimiento aprobado. Seguirá atendiendo como antes y el Centro sigue funcionando.',
      solo_laboratorio: 'El conocimiento aprobado solo se usará en el laboratorio («Probar en laboratorio»). Producción sigue sin usarlo.',
      sombra: 'Luna NO usará el conocimiento en sus respuestas; solo anotará en qué consultas lo habría usado.',
      activo_en_piloto: 'Luna usará el conocimiento APROBADO en las conversaciones del piloto actual. No cambia el porcentaje ni las otras empresas.' }[nuevo];
    if (!window.confirm(txt + ' ¿Continuar?')) return;
    setOcupado(true);
    try { const r = await rpc('luna31_config_modo', { p_modo: nuevo }); if (!r?.ok) window.alert(r?.motivo || 'No se pudo cambiar.'); } catch (e) { window.alert(e.message); }
    await recargar(); setOcupado(false);
  }
  const R = () => recargar();
  return <section className="space-y-3 rounded-lg border bg-white p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold tracking-wide">CENTRO DE APRENDIZAJE DE LUNA</h2>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded px-2 py-1 text-xs ${activo ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100'}`}>Utilizar conocimientos aprobados en producción:</span>
        <select aria-label="Uso del conocimiento aprobado" className="rounded border px-2 py-1 text-xs" disabled={ocupado} value={modo} onChange={(e) => cambiarModo(e.target.value)}>
          {MODOS.map(([v, t]) => <option key={v} value={v} disabled={v === 'activo_en_piloto' && !panel.reales_aprobados}>{t}</option>)}</select>
      </div>
    </div>
    <p className="text-xs text-slate-600">Luna no aprende sola: pregunta lo que no sabe y una persona enseña y aprueba. No se guardan precios ni existencias (se leen del inventario en cada consulta), no se cambian las instrucciones de Luna y nada sale de conversaciones personales o protegidas. Piloto: {panel.config?.motor} {panel.config?.porcentaje} %.</p>
    {!panel.reales_aprobados && <p className="rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-950">Para usarlo en el piloto falta que apruebes al menos un conocimiento en «Luna me pregunta» (por ejemplo el caso TVS Stryker 125). Mientras tanto Luna atiende como siempre.</p>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{TARJETAS.map(([k, t]) => <div key={k} className={`rounded border p-2 ${k === 'conflictos' && panel[k] ? 'border-red-300 bg-red-50' : ''}`}><p className="text-xs text-slate-500">{t}</p><p className="text-lg font-semibold">{panel[k] ?? 0}</p></div>)}</div>
    <details className="rounded border p-2"><summary className="cursor-pointer text-xs font-semibold">Efecto de lo que enseñas</summary>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">{EFECTO.map(([k, t]) => <div key={k} className="rounded border p-2"><p className="text-xs text-slate-500">{t}</p><p className="text-base font-semibold">{k === 'ultimo_uso' ? hora(panel[k]) : panel[k] ?? 0}</p></div>)}</div>
      <p className="mt-1 text-[11px] text-slate-500">Consultas mejoradas y ventas recuperadas: sin evidencia todavía (no se atribuye una venta si no hay vínculo entre la consulta, la enseñanza y la factura).</p></details>
    <nav className="flex flex-wrap gap-1 border-b pb-2">{SECCIONES.map(([k, t]) => <button key={k} type="button" onClick={() => setSeccion(k)}
      className={`rounded px-2 py-1 text-xs ${seccion === k ? 'bg-indigo-600 text-white' : 'bg-slate-100 hover:bg-slate-200'}`}>{t}</button>)}</nav>

    {seccion === 'resumen' && <div className="space-y-2">
      <ul className="list-disc space-y-1 pl-5 text-xs">
        <li><b>Luna me pregunta</b>: lo que Luna no supo resolver (varios productos posibles, no encontrado, modelo desconocido, compatibilidad, vendedores, correcciones). Responde, elige productos y aprueba.</li>
        <li>Lo aprobado se usa solo si está encendido arriba, solo en esta empresa y solo en el piloto. Si dos conocimientos se contradicen, Luna no usa ninguno hasta que elijas.</li>
        <li>Pendientes de aprobar: {panel.pendientes_aprobar} · rechazados: {panel.rechazados} · por revisar en 15 días: {panel.revisar_pronto}.</li>
      </ul>
      <h3 className="text-xs font-semibold">Conflictos</h3><Conflictos onCambio={R} />
    </div>}
    {seccion === 'ensenar' && <EnsenarALuna onCambio={R} />}
    {seccion === 'pregunta' && <ListaPreguntas onCambio={R} />}
    {seccion === 'motos' && <Motos onCambio={R} />}
    {seccion === 'piezas' && <Fotos clases={['repuesto']} onCambio={R} />}
    {seccion === 'videos' && <VideosLuna BuscarProducto={BuscarProducto} />}
    {seccion === 'no_encontrados' && <ListaPreguntas tipo="producto_no_encontrado" vacio="Luna no tiene productos no encontrados pendientes." onCambio={R} />}
    {seccion === 'compat' && <div className="space-y-3"><Compatibilidades onCambio={R} /><ListaPreguntas tipo="compatibilidad" vacio="Sin compatibilidades por confirmar." onCambio={R} /></div>}
    {seccion === 'diccionario' && <div className="space-y-3"><NuevoSinonimo onCambio={R} /><Banco tipo="expresion" onCambio={R} /></div>}
    {seccion === 'vendedores' && <div className="space-y-2"><p className="text-xs text-slate-600">Cuando Luna no encontró una pieza y después un vendedor cotizó un producto real en la misma conversación, aparece aquí como propuesta (se revisa cada hora). Confirma que es la pieza pedida y no una alternativa: el vendedor no siempre tiene razón.</p>
      <ListaPreguntas tipo="vendedor" vacio="Sin propuestas de vendedores todavía." onCambio={R} /></div>}
    {seccion === 'correcciones' && <Correcciones onCambio={R} />}
    {seccion === 'banco' && <div className="space-y-3"><Banco onCambio={R} /><h3 className="text-xs font-semibold">Conflictos</h3><Conflictos onCambio={R} /></div>}
    {seccion === 'oportunidades' && <div className="space-y-2">
      <p className="text-xs text-slate-600">Consultas que pudieron terminar en venta: varios productos posibles, piezas no encontradas y derivaciones que Luna pudo resolver. «Producto encontrado» no es «venta»: solo se cuenta venta atribuible cuando haya evidencia.</p>
      <ListaPreguntas tipo="derivacion" vacio="Sin derivaciones evitables." onCambio={R} />
      <ListaPreguntas tipo="varios_candidatos" vacio="Sin consultas con varios productos posibles." onCambio={R} />
    </div>}
    {seccion === 'historial' && <div className="grid gap-2 text-xs sm:grid-cols-3">
      {[['Preguntas recibidas', panel.preguntas_total], ['Preguntas resueltas', panel.preguntas_resueltas], ['Sinónimos aprobados', panel.sinonimos],
        ['Fotos identificadas', panel.fotos_identificadas], ['Compatibilidades verificadas', panel.compat_verificadas], ['Usos del conocimiento', panel.usos],
        ['Usos en cotizaciones', panel.usos_cotizacion], ['Conocimientos rechazados', panel.rechazados], ['Ventas atribuibles', panel.ventas_atribuibles ?? 'sin evidencia todavía']].map(([t, v]) => <div key={t} className="rounded border p-2"><p className="text-slate-500">{t}</p><p className="text-base font-semibold">{v ?? 0}</p></div>)}
      <p className="sm:col-span-3 text-slate-500">Un uso = una decisión de Luna en la que influyó un conocimiento aprobado. Cotización ≠ venta confirmada: la venta atribuible solo se mostrará cuando una factura pueda unirse a esa conversación.</p>
    </div>}
  </section>;
}
