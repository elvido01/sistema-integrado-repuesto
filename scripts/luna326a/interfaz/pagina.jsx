import React from 'react';
import { createRoot } from 'react-dom/client';
import '@/index.css';
import OportunidadesLuna from '@/components/whatsapp/OportunidadesLuna';
import { CentroAprendizajeLuna } from '@/components/whatsapp/CentroAprendizajeLuna';
const q = new URLSearchParams(location.search);
createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-5xl space-y-3 bg-slate-50 p-4"><p className="text-xs text-slate-500">Banco local · datos inventados</p>
  {q.get('v') === 'videos' ? <CentroAprendizajeLuna /> : <OportunidadesLuna tenantId="local" esAdmin={q.get('admin') === '1'} />}</main>);
