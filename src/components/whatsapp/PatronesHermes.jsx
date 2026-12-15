import React from 'react';
import { propuestasHermes } from '../../lib/aprendizajeHermes.mjs';

const ESTADOS = {
  agregar: 'Proponer agregar',
  reducir: 'Proponer reducir',
  revision: 'Requiere revisión humana',
  insuficiente: 'Datos insuficientes'
};

export default function PatronesHermes({ filas = [], onPreparar, ocupado }) {
  const items = propuestasHermes(filas);

  const preparar = (p) => {
    if (!p.texto || typeof onPreparar !== 'function') return;
    onPreparar(p.texto);
  };

  return (
    <section className="rounded border p-3 text-sm space-y-2">
      <h3 className="font-semibold">Correcciones de los vendedores</h3>
      <p className="text-xs text-gray-600">
        Conteo de hilos de los últimos 90 días donde la respuesta humana agregó (+) o quitó (−) un tema frente al bot.
        Se excluyen los hilos con cambios en ambos sentidos. Con cinco hilos y una mayoría de dos a uno, puedes preparar una regla para revisarla antes de guardar.
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-gray-500">Sin datos válidos.</p>
      ) : (
        <ul className="divide-y">
          {items.map((p) => (
            <li key={p.clave} className="py-2 flex flex-col gap-1">
              <div className="flex justify-between gap-2">
                <span className="font-medium">{p.clave === "envio" ? "envío" : p.clave}</span>
                <span className="text-xs text-gray-600">
                  +{p.a_favor} / −{p.en_contra} · {ESTADOS[p.estado]}
                </span>
              </div>
              {p.texto && <p className="text-xs bg-gray-50 rounded p-1">{p.texto}</p>}
              {p.texto && (
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => preparar(p)}
                  className="self-start rounded bg-blue-600 px-2 py-1 text-xs text-white hover:bg-blue-700"
                >
                  {ocupado ? 'Hay un borrador o acción en curso' : 'Copiar regla a borrador'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
