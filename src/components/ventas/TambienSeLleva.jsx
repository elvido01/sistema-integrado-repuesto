import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link2, Plus, X } from 'lucide-react';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { idsParaComplementos, motivoComplemento } from '@/lib/complementosVenta';

// (01/12/2026) "También se lleva": hasta 3 piezas con existencia que van con lo que
// se está facturando (historial de 12 meses + reglas por tipo; get_complementos_venta).
// Es una franja: no abre ventana, no roba el foco y no toca la fila amarilla.
// Si algo falla, simplemente no sale.
const TambienSeLleva = ({ items, currentItem, activo, tenantId, nivel, bloqueado, movil, onAgregar }) => {
  const { toast } = useToast();
  const [lista, setLista] = useState([]);
  const [agregando, setAgregando] = useState(null);
  const [esAdmin, setEsAdmin] = useState(false);
  const [relacionar, setRelacionar] = useState(null); // { id, codigo, texto } de la pieza a la que se le pone pareja
  const [guardando, setGuardando] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  const pedido = useRef(0);

  const ids = useMemo(() => idsParaComplementos(items, currentItem), [items, currentItem]);
  const clave = ids.join(',');

  // Quién puede tocar las parejas lo dice la base, para la empresa ACTIVA.
  useEffect(() => {
    let vivo = true;
    setEsAdmin(false);
    supabase.rpc('complementos_puedo_editar').then(({ data, error }) => { if (vivo) setEsAdmin(!error && data === true); }, () => {});
    return () => { vivo = false; };
  }, [tenantId]);

  useEffect(() => {
    const n = (pedido.current += 1);
    if (!activo || !clave) { setLista([]); setRelacionar(null); return undefined; }
    const t = setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc('get_complementos_venta', { p_ids: clave.split(','), p_limite: 3, p_nivel: nivel });
        if (n === pedido.current) setLista(error ? [] : (data || []));
      } catch { if (n === pedido.current) setLista([]); }
    }, 350);
    return () => clearTimeout(t);
  }, [clave, activo, nivel, vuelta]);

  // Lo que se muestra nunca puede ser algo que ya está en la factura.
  const enFactura = new Set(ids);
  const visibles = lista.filter((c) => !enFactura.has(c.id) && enFactura.has(c.con_id));
  const ultimoId = ids[ids.length - 1];
  const ultima = [...items, currentItem].find((x) => String(x?.producto_id) === ultimoId);
  const puedeRelacionar = esAdmin && !movil && !!ultima;

  const agregar = async (c) => {
    if (agregando || bloqueado) return;
    setAgregando(c.id);
    try { await onAgregar(c); } finally { setAgregando(null); }
  };

  const marcar = async (a, b, estado, aviso) => {
    const { error } = await supabase.rpc('complemento_marcar', { p_a: a, p_b: b, p_estado: estado });
    if (error) { toast({ title: 'No se pudo guardar', description: error.message, variant: 'destructive' }); return false; }
    toast({ title: aviso });
    setVuelta((v) => v + 1);
    return true;
  };

  // Por código y sin abrir el buscador de Ventas: aquel puede traer piezas (y mover
  // inventario) de otra empresa.
  const guardarPareja = async () => {
    const codigo = relacionar.texto.trim();
    if (!codigo || guardando) return;
    setGuardando(true);
    try {
      const { data, error } = await supabase.from('productos').select('id, codigo').ilike('codigo', codigo.replace(/[\\%_]/g, '\\$&')).eq('tenant_id', tenantId).order('activo', { ascending: false }).limit(1);
      const p = data?.[0];
      if (error || !p) { toast({ title: 'No encontrado', description: error?.message || `No hay producto con el código ${codigo}.`, variant: 'destructive' }); return; }
      if (await marcar(relacionar.id, p.id, 'fijo', `${p.codigo} se sugerirá con ${relacionar.codigo}`)) setRelacionar(null);
    } finally { setGuardando(false); }
  };

  if (!activo || !clave || (!visibles.length && !puedeRelacionar)) return null;

  // Que el clic no le quite el cursor a la fila amarilla.
  const sinFoco = { tabIndex: -1, onMouseDown: (e) => e.preventDefault() };

  return (
    <div className={`flex items-center gap-2 border-t border-sky-200 bg-sky-50 px-3 py-1 text-xs text-sky-900 ${movil ? 'overflow-x-auto' : 'flex-wrap'}`}>
      {visibles.length > 0 && <span className="shrink-0 font-bold">También se lleva:</span>}
      {visibles.map((c) => (
        <span key={c.id} className="flex shrink-0 items-center rounded border border-sky-300 bg-white">
          <button type="button" {...sinFoco} disabled={!!agregando || bloqueado} onClick={() => agregar(c)}
            title={`${motivoComplemento(c)}. Hay ${Number(c.existencia)}. Clic para agregar 1.`}
            className="flex items-center gap-1 px-2 py-0.5 hover:bg-sky-100 disabled:opacity-50">
            <Plus className="h-3 w-3 text-emerald-700" />
            <span className="max-w-[260px] truncate">{c.descripcion}</span>
            <b>{Number(c.precio).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
            {c.confirmar_moto && <span className="rounded bg-amber-100 px-1 font-semibold text-amber-800">¿qué moto?</span>}
          </button>
          {esAdmin && (
            <button type="button" {...sinFoco} title={`No sugerir esta con ${c.con_codigo}`}
              onClick={() => marcar(c.con_id, c.id, 'oculto', 'Ya no se sugiere con esa pieza')}
              className="border-l border-sky-200 px-1 py-0.5 text-sky-500 hover:bg-rose-50 hover:text-rose-700">
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      {puedeRelacionar && !relacionar && (
        <button type="button" {...sinFoco} onClick={() => setRelacionar({ id: ultima.producto_id, codigo: ultima.codigo, texto: '' })}
          title={`Elegir qué sugerir cuando se venda ${ultima.codigo}`}
          className="ml-auto flex shrink-0 items-center gap-1 text-sky-700 hover:underline">
          <Link2 className="h-3 w-3" /> Relacionar
        </button>
      )}
      {relacionar && (
        <span className="ml-auto flex shrink-0 items-center gap-1">
          Con <b>{relacionar.codigo}</b> sugerir
          <input autoFocus value={relacionar.texto} placeholder="código + Enter" disabled={guardando}
            onChange={(e) => setRelacionar((r) => (r ? { ...r, texto: e.target.value } : r))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); guardarPareja(); }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setRelacionar(null); }
            }}
            className="w-32 rounded border border-sky-300 bg-white px-1 py-0.5 uppercase" />
          <button type="button" {...sinFoco} title="Cancelar" onClick={() => setRelacionar(null)}><X className="h-3 w-3" /></button>
        </span>
      )}
    </div>
  );
};

export default TambienSeLleva;
