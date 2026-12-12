// Prueba del motor SIN gastar créditos ni tocar la base (12/12/2026):
// la Pruss del preset (src/lib/videosIAPruss.json) con la voz y las marcas
// de tiempo que ya grabó el prototipo de Codex.
//
//   node scripts/videosIA/probar-pruss.mjs [vertical|cuadrado|horizontal|todos] [--lamina] [--precios] [--codigos] [--subtitulos] [--salida carpeta]
// (los precios de prueba son los de catálogo del 12/12; en un video real salen de la base al armarlo)
//
// PROTOTIPO: carpeta del prototipo (por defecto Documents\ChatGPT\motoflow promocion).
import { mkdtemp, readFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import path from 'node:path';
import { renderizar, lamina } from './motor.mjs';
import { tiemposDelGuion, guionInicial } from '../../src/lib/videosIA.js';

const RAIZ = path.resolve(import.meta.dirname, '..', '..');
const PROTO = process.env.PROTOTIPO || path.join(homedir(), 'Documents', 'ChatGPT', 'motoflow promocion');
const args = process.argv.slice(2);
const soloLamina = args.includes('--lamina');
const iSal = args.indexOf('--salida');
const SALIDA = iSal >= 0 ? path.resolve(args[iSal + 1]) : path.join(PROTO, 'desde-motoflow');
const pedido = args.find((a) => ['vertical', 'cuadrado', 'horizontal', 'todos'].includes(a)) || 'vertical';
const formatos = pedido === 'todos' ? ['vertical', 'cuadrado', 'horizontal'] : [pedido];

const preset = JSON.parse(await readFile(path.join(RAIZ, 'src/lib/videosIAPruss.json'), 'utf8'));
const alineacion = JSON.parse((await readFile(path.join(PROTO, 'Pruss/tiempos.json'), 'utf8')).replace(/^﻿/, ''));
const nombres = ['Portafarol', 'Farol delantero', 'Covers de manecillas', 'Protectores del tanque de gasolina'];
const guion = guionInicial({ moto: 'Loncin Pruss 200', empresa: 'Repuestos Morla', escenas: nombres.map((nombre) => ({ nombre })) });

await mkdir(SALIDA, { recursive: true });
for (const formato of formatos) {
  const cfg = {
    formato,
    moto: { titulo: 'Pruss 200', marca: 'Loncin', modelo: 'Pruss 200', foto: path.join(RAIZ, 'public', preset.foto), ancho: preset.ancho, alto: preset.alto },
    escenas: preset.zonas.map((z, i) => ({ ...z, precio: [658.49, 2310, 499.99, 1150][i], codigo: preset.sugerencias[Object.keys(preset.sugerencias)[i]][0] || '', nombre: ['Portafarol', 'Farol delantero', 'Cover de manecillas', 'Protectores del tanque'][i], foto: path.join(PROTO, 'Pruss', z.foto_prototipo) })),
    guion,
    empresa: { nombre: 'Repuestos Morla', logo: path.join(PROTO, 'Pruss', '2.png'), whatsapp: '809-000-0000', direccion: '' },
    opciones: { precios: args.includes('--precios'), codigos: args.includes('--codigos'), subtitulos: args.includes('--subtitulos'), musica: true, efectos: true },
  };
  if (soloLamina) {
    const tiempos = tiemposDelGuion(guion, { alineacion, duracion: alineacion.character_end_times_seconds.at(-1) });
    const f = await lamina({ cfg, tiempos, archivo: path.join(SALIDA, `lamina-${formato}.jpg`) });
    console.log('lámina:', f);
    continue;
  }
  const dir = await mkdtemp(path.join(tmpdir(), 'video-ia-'));
  try {
    const t0 = Date.now();
    const r = await renderizar({
      cfg, audio: path.join(PROTO, 'Pruss', 'continua.mp3'), alineacion, dir,
      salida: path.join(SALIDA, `Pruss-MotoFlow-${formato}.mp4`),
      avance: (p, paso) => process.stdout.write(`\r${paso} ${p}%   `),
    });
    console.log(`\n${formato}: ${r.salida} · ${r.duracion.toFixed(1)} s · ${r.cuadros} cuadros · ${((Date.now() - t0) / 1000).toFixed(0)} s de trabajo`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
