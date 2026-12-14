import React, { useEffect, useRef, useState } from 'react';
import { aprenderPerfil, interpretarFoto, alternativas, sugerirProductos } from '@/lib/catalogoCoincidencias';

function Foto({ file }) {
  const [url, setUrl] = useState();
  useEffect(() => {
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return <a href={url} target="_blank" rel="noreferrer"><img className="h-24 w-24 object-contain" src={url} alt={file.name} /></a>;
}

// Montar con key={tenantId} para descartar el lote al cambiar de empresa.
export function ImportadorCatalogo({ suplidores = [], leerTexto, buscarProductos, cerrarOCR, cargarPerfil }) {
  const [resumen, setResumen] = useState('');
  const [id, setId] = useState('');
  const [lote, setLote] = useState([]);
  const [activo, setActivo] = useState(false);
  const cancelar = useRef(false);
  useEffect(() => () => { cancelar.current = true; }, []);
  const suplidor = suplidores.find(s => String(s.id) === id);
  const actualizar = (i, cambios) => setLote(prev => prev.map((f, j) => i === j ? { ...f, ...cambios } : f));

  async function analizar(indices, manual = false) {
    cancelar.current = false;
    setActivo(true);
    setResumen('Revisando catálogo y compras del suplidor…');
    try {
      const perfil = aprenderPerfil(await cargarPerfil(suplidor.id));
      setResumen(perfil.conocidos.size + ' códigos distintos · ' + (perfil.patrones.length
        ? 'Formatos frecuentes (A = letra, 0 = dígito) · ' + perfil.patrones.slice(0, 4).join(' · ')
        : 'Sin patrón suficiente. Busca por etiqueta o escribe el código.'));
      for (const i of indices) {
        if (cancelar.current) break;
        const fila = lote[i];
        actualizar(i, { estado: 'Analizando…', productos: [], opciones: [], ...(manual ? {} : { codigo: '', lectura: null }) });
        try {
          const texto = manual ? '' : await leerTexto(fila.file);
          const lectura = manual ? fila.lectura : interpretarFoto(texto, perfil);
          const codigos = manual ? fila.codigo.split(',') : lectura.codigos;
          if (cancelar.current) break;
          actualizar(i, { codigo: codigos.join(', '), lectura });
          const resultado = await sugerirProductos(codigos, suplidor.id, buscarProductos, perfil, !manual && lectura.dudoso);
          actualizar(i, { ...resultado, opciones: resultado.productos.length ? [] : alternativas(texto, perfil) });
        } catch {
          actualizar(i, { estado: 'Error de lectura o consulta. Reintenta o escribe el código' });
        }
      }
    } catch {
      setResumen('No se pudo consultar el catálogo o las compras. Reintenta el análisis.');
    } finally {
      cerrarOCR?.();
      setActivo(false);
    }
  }

  const control = 'rounded-md border px-3 py-2 text-sm disabled:opacity-50';
  return <section className="space-y-3 rounded-xl border p-4">
    <h3 className="font-semibold">Catálogo IA · Fotos de suplidores</h3>
    <p className="text-sm">Elige fotos de un mismo suplidor. El navegador lee las imágenes localmente y consulta los códigos en MotoFlow. Puedes corregirlos antes de volver a buscar. No se guarda ningún cambio.</p>
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Suplidor" className={control} disabled={activo} value={id} onChange={e => {
        setId(e.target.value);
        setResumen('');
        setLote(prev => prev.map(({ file }) => ({ file })));
      }}>
        <option value="">Selecciona un suplidor</option>
        {suplidores.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
      </select>
      <input aria-label="Fotos del lote" type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={activo}
        onChange={e => {
          setLote(Array.from(e.target.files, file => ({ file })));
          e.target.value = '';
        }} />
      <button type="button" className={control + ' bg-blue-600 text-white'} disabled={!suplidor || !lote.length || activo || !leerTexto || !buscarProductos}
        onClick={() => analizar(lote.map((_, i) => i))}>Analizar lote ({lote.length})</button>
      {activo ? <button type="button" className={control} onClick={() => { cancelar.current = true; }}>Detener después de esta foto</button>
        : !!lote.length && <button type="button" className={control} onClick={() => setLote([])}>Vaciar lote</button>}
    </div>
    <p role="status" className="text-xs text-slate-600">{resumen}</p>
    <div className="max-h-[60vh] overflow-auto divide-y">
      {lote.map(({ file, codigo = '', estado, productos, lectura, opciones }, i) => <div key={i} className="flex flex-wrap gap-3 py-3 text-sm">
        <Foto file={file} />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="break-all">{file.name} · <strong>{estado || 'Pendiente'}</strong></p>
          <div className="flex flex-wrap gap-2">
            <input className={control + ' min-w-0'} aria-label={'Código de ' + file.name} placeholder="Código o lista con comas" disabled={activo}
              value={codigo} onChange={e => actualizar(i, { codigo: e.target.value, productos: [], opciones: [], estado: 'Sin consultar' })} />
            <button type="button" className={control} disabled={activo || !suplidor || !codigo.trim() || !buscarProductos}
              onClick={() => analizar([i], true)}>Buscar código</button>
          </div>
          {!!lectura?.referencias.length && <p>Referencia leída · {lectura.referencias.join(', ')}</p>}
          {!!lectura?.modelos.length && <p>Modelo leído · {lectura.modelos.join(', ')}</p>}
          {productos?.map(p => <p key={p.id}><b>{p.codigo}</b> · {p.descripcion} · {p.compradoAlSuplidor === true ? 'Compra confirmada' : p.compradoAlSuplidor === false ? 'Asignado en catálogo, sin compra confirmada' : 'Historial desconocido'}</p>)}
          {!!opciones?.length && <div className="rounded bg-amber-50 p-2 text-amber-950">
            <strong>Solo por descripción · verificar antes de elegir</strong>
            {opciones.map(p => <div key={p.id} className="mt-2">
              <b>{p.codigo}</b> · {p.descripcion}
              <p className="text-xs">{p.puntos} puntos · {p.motivos.join(' · ')}{p.modeloPendiente && ' · Modelo por confirmar'}</p>
            </div>)}
          </div>}
        </div>
      </div>)}
    </div>
  </section>;
}
