import React, { useReducer, useRef } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { FlaskConical, Loader2 } from 'lucide-react';
import { ESTADO_INICIAL, nombreObjetivo, reducirComparador } from '@/lib/selectorPorObjetivo';

// PRUEBA (05/12/2026) · SOLO LECTURA. Pone lado a lado, cupo por cupo, la pieza que
// escoge hoy la publicación diaria y la que escogería un selector que parte del
// objetivo del cupo y recuerda lo descartado (src/lib/selectorPorObjetivo.js).
// No encarga arte, no escribe, no publica: lo de hoy lo sigue decidiendo producción.
// Necesita sql/equipo_selector_por_objetivo.sql (equipo_selector_datos).

export function ComparadorSelector() {
  const [s, dispatch] = useReducer(reducirComparador, ESTADO_INICIAL);
  const pedidoRef = useRef(0);
  const cargando = s.estado === 'cargando';
  const abierto = s.estado !== 'cerrado';
  const filas = s.estado === 'listo' ? s.filas : null;

  const comparar = async () => {
    const pedido = ++pedidoRef.current;
    dispatch({ tipo: 'pedir' }); // borra el resultado anterior antes de volver a leer
    try {
      const { data, error } = await supabase.rpc('equipo_selector_datos');
      dispatch({ tipo: 'respuesta', pedido, data, error });
    } catch (e) {
      dispatch({ tipo: 'respuesta', pedido, error: e });
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <FlaskConical className="h-3.5 w-3.5" /> Prueba: escoger por objetivo
          <span className="font-normal text-slate-400">· solo compara, no cambia lo de hoy</span>
        </div>
        <div className="flex gap-1">
          <button type="button" onClick={comparar} disabled={cargando}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-60">
            {cargando ? <Loader2 className="h-3 w-3 animate-spin" /> : abierto ? 'Volver a comparar' : 'Comparar'}
          </button>
          {abierto && !cargando && (
            <button type="button" onClick={() => dispatch({ tipo: 'cerrar' })}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100">Cerrar</button>
          )}
        </div>
      </div>
      {cargando && <p className="mt-2 text-[11px] text-slate-500">Leyendo los datos de hoy…</p>}
      {s.estado === 'error' && <p className="mt-2 text-[11px] text-red-600">{s.mensaje}</p>}
      {s.estado === 'sin_datos' && <p className="mt-2 text-[11px] text-slate-500">{s.mensaje}</p>}
      {filas && (
        <div className="mt-2 space-y-2">
          {filas.map((f) => (
            <div key={f.rango} className="rounded-md bg-white p-2 text-[11px] shadow-sm">
              <div className="mb-1 font-semibold text-slate-700">{f.rango} · objetivo: {nombreObjetivo(f.objetivo)}
                {f.modo === 'comparacion' && <span className="ml-1 font-normal text-slate-400">
                  ({f.sinPieza ? 'Sin pieza nueva para comparar' : f.cambia ? 'escogen distinto' : 'coinciden'})</span>}</div>
              {f.modo === 'posterior' && (
                <div className="mb-1 text-slate-400">Hermes ya decidió este cupo hoy: lo que queda en la lista no mide si el criterio cambia.</div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <div className="text-slate-400">{f.modo === 'posterior' ? 'Elección real de hoy' : 'Hermes (criterio actual) · por qué'}</div>
                  <div className="text-slate-800">{f.actual.codigo ? `${f.actual.codigo} · ${f.actual.descripcion}` : '—'}</div>
                  {f.actual.razon && <div className="text-slate-500">{f.actual.razon}</div>}
                  {f.actual.aviso && (
                    <div className="text-amber-700">Falló hoy al preparar el arte ({f.actual.aviso.motivo}). {f.actual.aviso.reintentable ? 'Ese trabajo se puede reintentar' : 'Hay que revisar ese trabajo'}; no hace falta otro encargo.</div>
                  )}
                </div>
                {f.modo === 'posterior' ? (
                <div>
                  <div className="text-slate-400">Alternativas restantes</div>
                  {f.alternativa ? (
                    <>
                      <div className="text-slate-800">{f.alternativa.codigo} · {f.alternativa.descripcion}</div>
                      <ul className="list-disc pl-4 text-slate-600">{f.alternativa.evidencia.map((e) => <li key={e}>{e}</li>)}</ul>
                      {f.alternativa.notas?.map((n) => <div key={n} className="text-slate-400">Nota: {n}</div>)}
                    </>
                  ) : <div className="text-slate-500">Ninguna: {f.motivoVacio}</div>}
                </div>
                ) : (
                <div>
                  <div className="text-slate-400">Selector por objetivo · por qué</div>
                  {f.propuesta ? (
                    <>
                      <div className="text-slate-800">{f.propuesta.codigo} · {f.propuesta.descripcion}</div>
                      <ul className="list-disc pl-4 text-slate-600">{f.propuesta.evidencia.map((e) => <li key={e}>{e}</li>)}</ul>
                      {f.propuesta.accion?.tipo !== 'encargar' && (
                        <div className="text-amber-700">Falló hoy al preparar el arte: {f.propuesta.accion.tipo === 'reintentar' ? 'se reintentaría ese trabajo' : 'revisar ese trabajo'}, sin otro encargo.</div>
                      )}
                      {f.propuesta.notas?.map((n) => <div key={n} className="text-slate-400">Nota: {n}</div>)}
                    </>
                  ) : <div className="text-slate-500">Cupo vacío: {f.motivoVacio}</div>}
                </div>
                )}
              </div>
              {f.excluidas.length > 0 && (
                <details className="mt-1 text-slate-500">
                  <summary className="cursor-pointer">{f.excluidas.length} fuera {f.modo === 'posterior' ? 'de las alternativas' : 'de la propuesta'} y por qué</summary>
                  <ul className="pl-4">{f.excluidas.map((e) => <li key={e.id}>{e.codigo} · {e.motivo}</li>)}</ul>
                </details>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default ComparadorSelector;
