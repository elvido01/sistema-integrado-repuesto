import React from 'react';

// *negrita*, _cursiva_, ~tachado~ y enlaces, como los pinta WhatsApp.
const PARTES = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]}'"])|(?<![\p{L}\p{N}])([*_~])(?=\S)([^\n]*?\S)\2(?![\p{L}\p{N}])/gu;
const MARCA = { '*': 'strong', _: 'em', '~': 's' };

const pintar = (texto) => {
  const salida = [];
  let fin = 0;
  for (const m of texto.matchAll(PARTES)) {
    if (m.index > fin) salida.push(texto.slice(fin, m.index));
    if (m[1]) {
      salida.push(<a key={m.index} href={m[1]} target="_blank" rel="noreferrer noopener" className="text-sky-700 underline break-all">{m[1]}</a>);
    } else {
      const Marca = MARCA[m[2]];
      salida.push(<Marca key={m.index}>{pintar(m[3])}</Marca>);
    }
    fin = m.index + m[0].length;
  }
  if (fin < texto.length) salida.push(texto.slice(fin));
  return salida;
};

const TextoWhatsApp = ({ texto }) => <>{pintar(String(texto || ''))}</>;
export default TextoWhatsApp;
