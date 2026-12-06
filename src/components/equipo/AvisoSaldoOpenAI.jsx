import React, { useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { estadoSaldoOpenAI } from '@/lib/arteConPlantilla';

// (05/12/2026) OpenAI no deja leer el saldo prepagado con la llave de la app.
// Lo que sí se sabe: si el último trabajo falló porque se acabó el crédito. Se
// apaga solo cuando otro trabajo termina bien. Solo lee lo que ya trae equipo_panel.
// (06/12/2026) «Ya recargué»: lo esconde para ESE fallo (se guarda en este navegador);
// si después falla otro trabajo por saldo, vuelve a salir.
const RECARGAR = 'https://platform.openai.com/settings/organization/billing/';
const CLAVE = 'equipo-aviso-openai-recargado';

export function AvisoSaldoOpenAI({ trabajos }) {
  const e = useMemo(() => estadoSaldoOpenAI(trabajos), [trabajos]);
  const [recargado, setRecargado] = useState(() => { try { return localStorage.getItem(CLAVE) || ''; } catch { return ''; } });
  if (!e.sinCredito || recargado === e.desde) return null;
  const hora = new Date(e.desde).toLocaleString('es-DO', { day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit' });
  const yaRecargue = () => {
    try { localStorage.setItem(CLAVE, e.desde); } catch { /* sin almacenamiento: solo por ahora */ }
    setRecargado(e.desde);
  };
  return (
    <div className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
      <a href={RECARGAR} target="_blank" rel="noopener noreferrer"
        title={`El último arte falló porque OpenAI no tiene saldo${e.trabajo ? ` (${e.trabajo})` : ''}. Recarga y luego pulsa Reintentar en ese trabajo.`}
        className="flex items-center gap-1.5 hover:underline">
        <AlertTriangle className="h-4 w-4" />
        OpenAI sin saldo desde {hora}: el arte con IA no sale
        <span className="ml-1 inline-flex items-center gap-0.5 underline">Recargar <ExternalLink className="h-3 w-3" /></span>
      </a>
      <button type="button" onClick={yaRecargue} title="Esconde este aviso. Si otro arte vuelve a fallar por saldo, sale otra vez."
        className="rounded-md border border-red-300 bg-white px-2 py-0.5 text-red-700 hover:bg-red-100">
        Ya recargué
      </button>
    </div>
  );
}

export default AvisoSaldoOpenAI;
