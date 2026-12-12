// =====================================================================
// ElevenLabs para Videos IA (12/12/2026)
// ---------------------------------------------------------------------
// LA LLAVE: la guardó Conectar-ElevenLabs.ps1 cifrada con DPAPI de Windows
// en %LOCALAPPDATA%\MotoFlow\ElevenLabs\clave.dpapi. Solo la descifra el
// MISMO usuario de Windows que la guardó: el worker corre con ese usuario.
// Se descifra con PowerShell, vive en memoria mientras corre el worker y no
// se escribe, no se imprime y no viaja a la base ni al navegador.
//
// Si el worker corre con OTRO usuario de Windows: abrir sesión con ese
// usuario y correr Conectar-ElevenLabs.ps1 (la guarda cifrada para él), o
// ELEVENLABS_CLAVE_DPAPI apuntando a su archivo. Como último recurso,
// ELEVENLABS_API_KEY en el entorno del proceso (nunca en un archivo del repo).
//
// Una sola petición por video (with-timestamps): la voz sale corrida, sin
// las pausas de pegar frase por frase, y trae el segundo de cada letra.
// =====================================================================

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const API = 'https://api.elevenlabs.io';
export const ARCHIVO_CLAVE = process.env.ELEVENLABS_CLAVE_DPAPI
  || path.join(process.env.LOCALAPPDATA || '', 'MotoFlow', 'ElevenLabs', 'clave.dpapi');

let clave = null;

function descifrarDPAPI(archivo) {
  return new Promise((resolve, reject) => {
    // La ruta va por variable de entorno, no pegada en el comando.
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$s = Get-Content -LiteralPath $env:MF_DPAPI | ConvertTo-SecureString; '
      + "[Console]::Out.Write([pscredential]::new('x', $s).GetNetworkCredential().Password)"],
    { windowsHide: true, env: { ...process.env, MF_DPAPI: archivo } });
    let out = '';
    let err = '';
    ps.stdout.on('data', (d) => { out += d; });
    ps.stderr.on('data', (d) => { err += d; });
    ps.on('error', reject);
    ps.on('close', (c) => {
      if (c === 0 && out.trim()) resolve(out.trim());
      // El error de PowerShell no lleva la llave; igual se recorta.
      else reject(new Error(`No se pudo descifrar la llave de ElevenLabs con este usuario de Windows (${err.split('\n')[0].slice(0, 120)}).`));
    });
  });
}

export async function leerClave() {
  if (clave) return clave;
  if (process.env.ELEVENLABS_API_KEY) { clave = process.env.ELEVENLABS_API_KEY.trim(); return clave; }
  if (!existsSync(ARCHIVO_CLAVE)) {
    throw new Error('DEFINITIVO: ElevenLabs no está conectado en esta PC (falta clave.dpapi). Corre Conectar-ElevenLabs.ps1 con el usuario del worker.');
  }
  clave = await descifrarDPAPI(ARCHIVO_CLAVE);
  return clave;
}

async function pedir(ruta, opciones = {}) {
  const k = await leerClave();
  const r = await fetch(`${API}${ruta}`, { ...opciones, headers: { 'xi-api-key': k, ...(opciones.headers || {}) }, redirect: 'error' });
  if (!r.ok) {
    const t = (await r.text().catch(() => '')).slice(0, 300);
    const definitivo = r.status === 401 || r.status === 403 || r.status === 422 || /quota|credits/i.test(t);
    throw new Error(`${definitivo ? 'DEFINITIVO: ' : ''}ElevenLabs ${r.status}: ${t}`);
  }
  return r;
}

/**
 * La narración completa con marcas de tiempo por carácter.
 * Devuelve { mp3: Buffer, alineacion, caracteres, creditos }.
 */
export async function narrar({ texto, voz }) {
  const cuerpo = {
    text: texto,
    model_id: voz.modelo || 'eleven_multilingual_v2',
    voice_settings: {
      stability: Number(voz.stability ?? 0.42),
      similarity_boost: Number(voz.similarity_boost ?? 0.78),
      speed: Number(voz.speed ?? 0.97),
    },
  };
  const r = await pedir(`/v1/text-to-speech/${encodeURIComponent(voz.voz_id)}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  });
  const j = await r.json();
  if (!j?.audio_base64) throw new Error('ElevenLabs no devolvió audio.');
  const al = j.alignment || j.normalized_alignment || null;
  // Las marcas deben corresponder letra por letra con el texto enviado: si no, se reparte por largo.
  const alineacion = al?.characters?.join('') === texto ? al : null;
  const costo = Number(r.headers.get('character-cost') || r.headers.get('x-character-count'));
  return {
    mp3: Buffer.from(j.audio_base64, 'base64'),
    alineacion,
    caracteres: texto.length,
    creditos: Number.isFinite(costo) && costo > 0 ? costo : texto.length,
  };
}

/** Las voces de la cuenta (con su muestra pública para escucharla en la pantalla). */
export async function listarVoces() {
  const r = await pedir('/v2/voices?page_size=100');
  const j = await r.json();
  return (j.voices || []).map((v) => ({
    voice_id: v.voice_id,
    nombre: v.name,
    categoria: v.category || null,
    genero: v.labels?.gender || null,
    acento: v.labels?.accent || null,
    idioma: v.labels?.language || v.verified_languages?.[0]?.language || null,
    muestra: v.preview_url || null,
  }));
}

/** Créditos de la cuenta (si la llave tiene permiso de leer el usuario). */
export async function creditos() {
  try {
    const r = await pedir('/v1/user/subscription');
    const j = await r.json();
    return {
      usados: j.character_count ?? null,
      limite: j.character_limit ?? null,
      plan: j.tier ?? null,
      renueva: j.next_character_count_reset_unix ? new Date(j.next_character_count_reset_unix * 1000).toISOString() : null,
    };
  } catch (e) {
    return { error: String(e.message || e).replace(/^DEFINITIVO:\s*/, '').slice(0, 160) };
  }
}
