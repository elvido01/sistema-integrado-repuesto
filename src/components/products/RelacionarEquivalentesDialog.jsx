// ============================================================
// RelacionarEquivalentesDialog.jsx
// ============================================================
// Vincula dos productos como EQUIVALENTES (mismo stock para la Orden
// Automática). Salió de OrdenCompraPage (14/12/2026) para usarlo también
// desde el clic derecho de Buscar producto, con las MISMAS reglas:
//   - si los dos ya tienen grupo: mismo grupo → aviso; distintos → no se toca
//     (se fusionan en el módulo de grupos de equivalentes);
//   - si uno tiene grupo: el otro entra de sustituto (prioridad 2) y el
//     preferido actual se respeta;
//   - si ninguno tiene: se crea el grupo con el preferido elegido.
//
// Se monta SOLO cuando hace falta ({abierto && <RelacionarEquivalentesDialog/>}):
// adentro abre otro ProductSearchModal, y ProductSearchModal a su vez puede
// abrir este diálogo; montarlo siempre haría una cadena sin fin.
// ============================================================

import React, { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import ProductSearchModal from '@/components/ventas/ProductSearchModal';

/**
 * @param {{ producto_id: string, codigo?: string, descripcion?: string }} productoA
 * @param {string} etiquetaA  texto del recuadro A ("de la orden", "de la búsqueda")
 * @param {string} origen     va en la descripción del grupo creado
 */
const RelacionarEquivalentesDialog = ({ productoA, etiquetaA = 'de la orden', origen = 'Orden de Compra', onClose, onDone }) => {
  const { toast } = useToast();
  const { tenantId } = useAuth();
  const [otro, setOtro] = useState(null);
  const [preferido, setPreferido] = useState('A');
  const [buscando, setBuscando] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    const A = productoA; const B = otro;
    if (!A?.producto_id || !B?.id) return;
    if (A.producto_id === B.id) {
      toast({ variant: 'destructive', title: 'Es el mismo producto' });
      return;
    }
    setGuardando(true);
    try {
      // Si una consulta falla, NO se sigue: con null se creería que no tiene
      // grupo y el producto acabaría en dos grupos.
      const { data: mA, error: eA } = await supabase.from('producto_grupo_miembros').select('grupo_id').eq('producto_id', A.producto_id).maybeSingle();
      if (eA) throw eA;
      const { data: mB, error: eB } = await supabase.from('producto_grupo_miembros').select('grupo_id').eq('producto_id', B.id).maybeSingle();
      if (eB) throw eB;

      if (mA?.grupo_id && mB?.grupo_id) {
        if (mA.grupo_id === mB.grupo_id) {
          toast({ title: 'Ya están relacionados', description: 'Ambos productos pertenecen al mismo grupo.' });
        } else {
          toast({ variant: 'destructive', title: 'Grupos distintos', description: 'Cada producto ya está en un grupo diferente. Fusiónalos desde el módulo de grupos de equivalentes.' });
        }
        return;
      }

      if (mA?.grupo_id || mB?.grupo_id) {
        // Uno ya tiene grupo: el otro entra como sustituto (se respeta el preferido existente)
        const grupoId = mA?.grupo_id || mB.grupo_id;
        const nuevoId = mA?.grupo_id ? B.id : A.producto_id;
        const { error } = await supabase.from('producto_grupo_miembros').insert({ producto_id: nuevoId, grupo_id: grupoId, prioridad: 2 });
        if (error) throw error;
        toast({ title: '🔗 Relacionados', description: 'Se agregó al grupo existente como sustituto (el preferido actual se mantiene).' });
      } else {
        // Ninguno tiene grupo: crear uno nuevo con el preferido elegido
        const nombre = `EQ ${A.codigo || ''} + ${B.codigo || ''}`.trim().slice(0, 60);
        const { data: grupo, error: gErr } = await supabase
          .from('producto_grupos')
          .insert({ tenant_id: tenantId, nombre, descripcion: `Creado desde ${origen} (${A.descripcion || ''})`.slice(0, 200) })
          .select('id')
          .single();
        if (gErr) throw gErr;
        const { error: mErr } = await supabase.from('producto_grupo_miembros').insert([
          { producto_id: A.producto_id, grupo_id: grupo.id, prioridad: preferido === 'A' ? 1 : 2 },
          { producto_id: B.id, grupo_id: grupo.id, prioridad: preferido === 'B' ? 1 : 2 },
        ]);
        if (mErr) throw mErr;
        toast({ title: '🔗 Grupo de equivalentes creado', description: `${A.codigo} y ${B.codigo} ahora cuentan como el mismo stock en la Orden Automática.` });
      }
      onDone?.();
      onClose?.();
    } catch (err) {
      toast({ variant: 'destructive', title: 'No se pudo relacionar', description: err.message });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open && !guardando) onClose?.(); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-purple-700">🔗 Relacionar equivalentes</DialogTitle>
            <DialogDescription className="text-slate-600 text-xs">
              Los productos relacionados cuentan como el MISMO stock en la Orden Automática: si uno tiene existencia, no te sugiere comprar el otro.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="bg-slate-50 border rounded p-2">
              <p className="text-[10px] uppercase font-bold text-slate-400">Producto A ({etiquetaA})</p>
              <p className="font-bold text-slate-800">{productoA?.codigo} — {productoA?.descripcion}</p>
            </div>
            <div className="bg-purple-50 border border-purple-200 rounded p-2">
              <p className="text-[10px] uppercase font-bold text-purple-500">Producto B (equivalente)</p>
              {otro ? (
                <p className="font-bold text-slate-800">{otro.codigo} — {otro.descripcion}</p>
              ) : (
                <p className="text-slate-400 italic">Sin seleccionar…</p>
              )}
              <Button type="button" variant="outline" size="sm" className="mt-1.5" onClick={() => setBuscando(true)}>
                <Search className="w-3.5 h-3.5 mr-1" /> {otro ? 'Cambiar producto' : 'Buscar producto (F3)'}
              </Button>
            </div>
            {otro && (
              <div className="space-y-1">
                <Label className="text-[11px] uppercase font-bold text-slate-600">¿Cuál es el PREFERIDO del grupo?</Label>
                <Select value={preferido} onValueChange={setPreferido}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="A">⭐ {productoA?.codigo} ({etiquetaA})</SelectItem>
                    <SelectItem value="B">⭐ {otro.codigo}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-slate-500">El preferido es el que la Orden Automática pide primero; el otro queda de sustituto. Si uno de los dos ya tiene grupo, el nuevo entra como sustituto y el preferido actual se respeta. Cada noche el sistema deja de preferido al que más vende (salvo que lo fijes a mano en Equivalentes).</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose} disabled={guardando}>Cancelar</Button>
            <Button onClick={guardar} disabled={guardando || !otro} className="bg-purple-600 hover:bg-purple-700 text-white">
              {guardando ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : '🔗'} Relacionar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Buscador para elegir el producto equivalente (solo montado al usarse) */}
      {buscando && (
        <ProductSearchModal
          isOpen
          menuAdmin={false}
          onClose={() => setBuscando(false)}
          onSelectProduct={(p) => {
            setOtro(p);
            setBuscando(false);
          }}
        />
      )}
    </>
  );
};

export default RelacionarEquivalentesDialog;
