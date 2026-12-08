import React, { useState, useEffect } from 'react';
import { tipoDeIlustracion, ETIQUETA_ILUSTRATIVA } from '@/lib/tiendaCatalogo';

// ============================================================
// La imagen de una pieza en la tienda.
// Foto real si la tiene y carga. Si no tiene o falla: un DIBUJO de línea del
// tipo de pieza (no parece foto a propósito) con «Imagen ilustrativa». Nunca la
// foto de otra referencia. La caja mide lo mismo con foto o con dibujo para que
// las tarjetas no salten; cuando suben la foto, sustituye al dibujo sola.
// ============================================================

const T = { fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' };

const DIBUJOS = {
  cadena: (
    <g {...T}>
      {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={14 + i * 19} y={30} width={26} height={18} rx={9} />)}
      {[0, 1, 2, 3, 4].map((i) => <circle key={`c${i}`} cx={23 + i * 19} cy={39} r={2.5} />)}
    </g>
  ),
  catalina: (
    <g {...T}>
      <circle cx={60} cy={40} r={22} />
      <circle cx={60} cy={40} r={7} />
      {Array.from({ length: 12 }).map((_, i) => {
        const a = (i * Math.PI) / 6;
        return <line key={i} x1={60 + Math.cos(a) * 22} y1={40 + Math.sin(a) * 22} x2={60 + Math.cos(a) * 29} y2={40 + Math.sin(a) * 29} />;
      })}
    </g>
  ),
  amortiguador: (
    <g {...T}>
      <circle cx={60} cy={10} r={5} /><circle cx={60} cy={72} r={5} />
      <rect x={52} y={15} width={16} height={22} rx={3} />
      <path d="M60 37v10" />
      <path d="M46 44l28 5-28 5 28 5-28 5 28 3" />
      <rect x={55} y={60} width={10} height={7} rx={2} />
    </g>
  ),
  manecilla: (
    <g {...T}>
      <circle cx={26} cy={30} r={8} />
      <path d="M34 28c20-4 44 2 66 14 4 2 3 7-2 6-22-6-42-9-62-8" />
      <path d="M18 30H8" />
    </g>
  ),
  freno: (
    <g {...T}>
      <path d="M20 52V32c0-11 18-18 40-18s40 7 40 18v20H20Z" />
      <path d="M24 42h72M40 43v9m40-9v9" />
    </g>
  ),
  cable: (
    <g {...T}>
      <path d="M12 56c56 12 14-38 52-38 22 0 14 26 40 26" />
      <path d="M8 52h8v8H8zM104 40h8v8h-8z" />
    </g>
  ),
  filtro: (
    <g {...T}>
      <rect x={30} y={12} width={60} height={54} rx={6} />
      {[40, 50, 60, 70, 80].map((x) => <path key={x} d={`M${x} 20v38`} />)}
    </g>
  ),
  aceite: (
    <g {...T}>
      <path d="M40 22h34l10 10v38H36V26z" />
      <path d="M52 22v-8h12v8M84 36h10v14" />
      <rect x={44} y={42} width={30} height={16} rx={2} />
    </g>
  ),
  goma: (
    <g {...T}>
      <circle cx={60} cy={40} r={30} />
      <circle cx={60} cy={40} r={18} />
      <circle cx={60} cy={40} r={4} />
      {Array.from({ length: 8 }).map((_, i) => {
        const a = (i * Math.PI) / 4;
        return <line key={i} x1={60 + Math.cos(a) * 4} y1={40 + Math.sin(a) * 4} x2={60 + Math.cos(a) * 18} y2={40 + Math.sin(a) * 18} />;
      })}
    </g>
  ),
  casco: (
    <g {...T}>
      <path d="M26 54c0-24 14-40 36-40 20 0 32 14 32 34v8H50" />
      <path d="M26 54h24l6-14h38" />
      <path d="M26 54v8h22" />
    </g>
  ),
  bombillo: (
    <g {...T}>
      <circle cx={60} cy={32} r={18} />
      <path d="M52 50v10h16V50M54 64h12M54 26c2-4 6-6 10-6" />
    </g>
  ),
  bujia: (
    <g {...T}>
      <rect x={52} y={8} width={16} height={12} rx={2} />
      <path d="M48 20h24l-4 10H52zM54 30h12v24H54zM58 54v10M58 64h8" />
    </g>
  ),
  espejo: (
    <g {...T}>
      <ellipse cx={48} cy={30} rx={26} ry={16} />
      <path d="M66 42l18 26M84 68h10" />
    </g>
  ),
  bateria: (
    <g {...T}>
      <rect x={24} y={24} width={72} height={42} rx={4} />
      <path d="M36 24v-6h10v6M74 24v-6h10v6M38 44h8M78 40v8M74 44h8" />
    </g>
  ),
  motor: (
    <g {...T}>
      <rect x={30} y={30} width={60} height={34} rx={4} />
      <path d="M38 30V14h44v16M44 14v-4m32 4v-4M30 46H18m84 0H90M42 64v8m36-8v8" />
      <circle cx={60} cy={47} r={8} />
    </g>
  ),
  electrico: (
    <g {...T}>
      <rect x={30} y={18} width={60} height={44} rx={5} />
      <path d="M64 24l-10 16h12l-10 16M18 30h12M18 50h12M90 40h12" />
    </g>
  ),
  carroceria: (
    <g {...T}>
      <path d="M14 56c8-22 30-34 56-34 18 0 30 6 36 16l-6 18z" />
      <path d="M34 56c4-10 14-16 26-16" />
    </g>
  ),
  generico: (
    <g {...T}>
      <circle cx={60} cy={40} r={14} />
      <circle cx={60} cy={40} r={5} />
      {Array.from({ length: 8 }).map((_, i) => {
        const a = (i * Math.PI) / 4;
        return <line key={i} x1={60 + Math.cos(a) * 14} y1={40 + Math.sin(a) * 14} x2={60 + Math.cos(a) * 22} y2={40 + Math.sin(a) * 22} />;
      })}
    </g>
  ),
};

export function IlustracionPieza({ producto, grande = false, chica = false }) {
  const clave = tipoDeIlustracion(producto);
  return (
    <div className="relative w-full h-full flex items-center justify-center bg-gradient-to-br from-[#e8f1fa] to-[#f7fafc] text-[#345e85]" data-ilustracion={clave}>
      <svg viewBox="0 0 120 80" className={grande ? 'w-3/5 h-3/5' : 'w-2/3 h-2/3'} aria-hidden="true">{DIBUJOS[clave] || DIBUJOS.generico}</svg>
      <span title={ETIQUETA_ILUSTRATIVA} className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-white/90 border border-[#d8e1e8] font-semibold text-[#546579] ${chica ? 'bottom-0.5 px-1 text-[8px]' : 'bottom-1.5 px-2 py-0.5 text-[10px]'}`}>
        {chica ? 'Ilustrativa' : ETIQUETA_ILUSTRATIVA}
      </span>
    </div>
  );
}

/** Caja de tamaño fijo (la da el padre) con la foto o el dibujo. */
export default function ImagenPieza({ producto, grande = false, chica = false }) {
  const url = producto?.imagen_url || '';
  const [fallo, setFallo] = useState(false);
  useEffect(() => { setFallo(false); }, [url]);

  if (!url || fallo) return <IlustracionPieza producto={producto} grande={grande} chica={chica} />;
  return (
    <div className="w-full h-full flex items-center justify-center bg-white">
      <img
        src={url}
        alt={producto?.descripcion || 'Foto de la pieza'}
        loading="lazy"
        onError={() => setFallo(true)}
        className={`max-w-full max-h-full object-contain ${grande ? 'p-6' : 'p-3'}`}
      />
    </div>
  );
}
