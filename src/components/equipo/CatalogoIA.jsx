import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { supabase } from '@/lib/customSupabaseClient';
import { ponerFotoProducto } from '@/lib/fotoProducto';
import { consultasCatalogo } from '@/services/catalogoConsultas';
import { ImportadorCatalogo } from './ImportadorCatalogo';

function LoteEmpresa({ tenantId }) {
  const consultas = useMemo(() => consultasCatalogo(supabase, tenantId), [tenantId]);
  const [lista, setLista] = useState(null);
  const [intento, reintentar] = useState(0);
  useEffect(() => {
    let vigente = true;
    setLista(null);
    consultas.suplidores().then(datos => {
      if (vigente) setLista(datos);
    }).catch(() => { if (vigente) setLista(false); });
    return () => { vigente = false; };
  }, [consultas, intento]);

  const ocr = useMemo(() => {
    let lector;
    return {
      async leer(file) {
        lector ??= import('@/services/catalogoOCR').then(m => m.crearLector());
        return (await lector).leer(file);
      },
      cerrar() {
        lector?.then(l => l.cerrar()).catch(() => {});
        lector = null;
      },
    };
  }, []);
  useEffect(() => ocr.cerrar, [ocr]);
  if (lista === null) return <p>Cargando suplidores…</p>;
  if (!lista?.length) return <p>{lista === false ? 'No se pudieron cargar los suplidores.' : 'No hay suplidores disponibles.'}
    <button type="button" className="ml-2 underline" onClick={() => reintentar(i => i + 1)}>Reintentar</button></p>;
  return <ImportadorCatalogo suplidores={lista} leerTexto={ocr.leer} cerrarOCR={ocr.cerrar}
    buscarProductos={consultas.buscar} cargarPerfil={consultas.perfil} consultarProducto={consultas.producto}
    guardarFoto={(producto, archivo) => ponerFotoProducto({ tenantId, producto, archivo, verificar: consultas.producto })} />;
}

export function CatalogoIA() {
  const { tenantId } = useAuth();
  return tenantId ? <div className="mb-4"><LoteEmpresa key={tenantId} tenantId={tenantId} /></div> : null;
}
