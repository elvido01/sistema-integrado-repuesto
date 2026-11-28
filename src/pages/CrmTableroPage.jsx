// =====================================================================
// TABLERO DE ETAPAS DEL CRM (28/11/2026)
// =====================================================================
// El embudo del Sales Hub como página propia (CRM → Tablero de etapas):
// cada cliente en su etapa (Nuevo → Interesado → Cotizado → Listo para
// comprar → Ganado / Perdido), arrastrable. El clasificador lo mueve solo
// cada 10 minutos donde está encendido; lo movido a mano se respeta 48 h.
// La tarjeta abre la conversación en el Sales Hub.
// =====================================================================
import React from 'react';
import { Helmet } from 'react-helmet';
import { Columns3 } from 'lucide-react';
import { usePanels } from '@/contexts/PanelContext';
import { TableroEtapas } from '@/components/whatsapp/EmbudoCrm';

export default function CrmTableroPage() {
  const { openPanel, activePanel } = usePanels();

  const abrir = (f) => {
    // Los WhatsApp del espejo no están en el Sales Hub: se contestan en
    // WhatsApp Web con la extensión.
    const tel = String(f.customer_phone || '').replace(/\D/g, '');
    if (f.platform === 'whatsapp' && !f.crm_whatsapp_conversation_id && tel.length >= 10) {
      window.open(`https://web.whatsapp.com/send?phone=${tel.length === 10 ? `1${tel}` : tel}`, '_blank', 'noopener');
      return;
    }
    openPanel('whatsapp-crm', { conversationId: f.crm_whatsapp_conversation_id || f.id, t: Date.now() });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3 md:p-4">
      <Helmet><title>Tablero de etapas</title></Helmet>
      <div className="flex items-center gap-2">
        <Columns3 className="h-6 w-6 text-blue-600" />
        <div>
          <h1 className="text-lg font-bold text-slate-800">Tablero de etapas</h1>
          <p className="text-xs text-slate-500">Cada cliente en el paso en que va. El clasificador los mueve solo; tú puedes arrastrarlos.</p>
        </div>
      </div>
      <TableroEtapas activo={activePanel === 'crm-tablero'} onAbrirConversacion={abrir} />
    </div>
  );
}
