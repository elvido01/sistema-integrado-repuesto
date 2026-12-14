// Detectar las piezas en la foto de la moto con Gemini (13/12/2026).
// El dueño: "le di la foto de la moto y las fotos de las piezas con sus
// nombres... que el agente detecte automáticamente la pieza y cualquier cosa
// la corrijo manualmente". Gemini 2.5 Flash devuelve, por pieza, la caja y una
// máscara (PNG) recortada a la caja; la pantalla la vuelve polígono
// (poligonosDeMascara en src/lib/videosIA.js) y la deja «por revisar».
// JS puro (fetch + base64): corre en la función y en Node para probar.

export const MODELO_DETECTAR = 'gemini-2.5-flash';

const aBase64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** { b64, mime } de una imagen por URL (solo de los orígenes permitidos). */
export async function imagenDe(url, permitidos = []) {
  if (!permitidos.some((o) => url.startsWith(o))) throw new Error(`Imagen de un origen no permitido: ${url.slice(0, 80)}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo abrir la imagen (${r.status}).`);
  const mime = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
  if (!mime.startsWith('image/')) throw new Error('Eso no es una imagen.');
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Imagen de más de 8 MB.');
  return { b64: aBase64(bytes), mime };
}

// Piezas que van por dentro: no se ven, se marca la tapa o el bloque donde viven.
// El dueño (13/12): «los discos de clutch van dentro de la máquina».
const ALOJAMIENTOS = [
  [/clutch|embrague|pianito|margarita|prensa/, 'the CLUTCH COVER: the large rounded cover on the side of the engine crankcase'],
  [/piston|anilla|biela|valvula|arbol de leva|leva|cadenilla|tensor|balancin/, 'the ENGINE CYLINDER and cylinder head: the finned block on top of the crankcase'],
  [/ciguenal|engranaje|caja de cambio|bomba de aceite|rolinera|rodamiento|eje de cambio/, 'the ENGINE CRANKCASE: the lower central block of the engine'],
  [/estator|magneto|volante|bobina de carga/, 'the MAGNETO / STATOR COVER on the side of the crankcase (if this side has none, the crankcase)'],
  [/ramal|arnes|cableado/, 'the middle of the frame under the fuel tank and seat, where the wiring harness runs'],
];
const sinTilde = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function alojamiento(nombre, pista = '') {
  const t = sinTilde(`${nombre} ${pista}`);
  const hit = ALOJAMIENTOS.find(([re]) => re.test(t));
  return hit ? hit[1] : null;
}

export function promptDetectar(moto, piezas, vista = '') {
  const lista = piezas.map((p, i) => {
    const dentro = alojamiento(p.nombre, p.pista);
    return `${i + 1}. "${p.nombre}"${p.foto ? ' (reference photo provided below)' : ''}${p.pista ? ` — catalog description: ${p.pista}` : ''}${dentro ? ` — INTERNAL part, not visible: segment ${dentro}, and still use the label "${p.nombre}"` : ''}`;
  }).join('\n');
  return `The FIRST image is a photo of a motorcycle${moto ? ` (${moto})` : ''}${vista ? `, seen from its ${vista}` : ''}.
Find these parts MOUNTED ON THE MOTORCYCLE in the first image:
${lista}

Part names are in Dominican Spanish. Glossary: aro = wheel rim; guardalodo = fender/mudguard (delantero = front, trasero = rear); careta / portafarol = headlight cowl; farol = headlight; stop = tail light; direccional = turn signal; manecilla = brake/clutch lever; cover de manecillas = hand guards; protector/cover del tanque = tank shroud; tanque = fuel tank; asiento = seat; burro (centro/lateral) = center/side stand; pateo = kick-start lever; pedal de cambio = gear shift pedal; catalina = rear sprocket; piñón = front sprocket; cadena = drive chain; caliper = brake caliper; disco de freno = brake disc; amortiguador = shock absorber; barra / horquilla = front fork; tijera = swingarm; mofle / escape = exhaust muffler; culata = cylinder head; cilindro = cylinder; pistón, anilla = piston, piston rings (internal); cigüeñal = crankshaft (internal); disco clutch, pianito, margarita, campana = clutch plates and clutch hub (internal); ramal = wiring harness (internal, mark the frame area under the tank/seat where it runs); estator / bobina de encendido = stator (internal, magneto cover); carburador = carburetor; filtro de aire = air filter box; radiador = radiator; retrovisor = mirror; manubrio = handlebar; velocímetro = speedometer/dashboard.

After the motorcycle photo there may be reference photos, each one preceded by the part name. They show the loose spare part as sold (not mounted), only so you know what it looks like. Never segment the reference photos.

Give the segmentation masks for those parts on the FIRST image. Output a JSON list where each entry contains the 2D bounding box in the key "box_2d" ([ymin, xmin, ymax, xmax] normalized to 0-1000 on the first image), the segmentation mask in key "mask", and the exact part name as written above in key "label".
Segment only the visible surface of that part (for a headlight: the lens and its housing; for a fairing or cover: that plastic panel; for a wheel rim: the rim itself, not the whole wheel area).
INTERNAL parts that cannot be seen (inside the engine or another housing: clutch discs/plates, clutch springs, piston, piston rings, cylinder kit, valves, camshaft, crankshaft, bearings, gaskets, oil pump, gearbox gears, timing chain, stator, filters...) must be marked on the outer cover or housing where they live: clutch parts → the clutch cover on the side of the engine crankcase; piston, rings, cylinder, valves → the engine cylinder and head; stator → the magneto cover; gears → the crankcase. Never mark an internal part on a wheel, hub or brake disc.
If a part does not exist on this side of the motorcycle and is not internal, leave it out. One entry per part.`;
}

/**
 * Llama a Gemini. foto y piezas[].foto son { b64, mime }.
 * Devuelve [{ label, box_2d, mask }] tal como lo da el modelo (mask = data URL PNG).
 */
export async function detectarPiezas({ apiKey, moto, vista = '', foto, piezas, modelo = MODELO_DETECTAR, maxTokens = 16384, segundos = 100 }) {
  if (!apiKey) throw new Error('Falta la llave de Gemini.');
  const parts = [{ text: promptDetectar(moto, piezas, vista) }, { inline_data: { mime_type: foto.mime, data: foto.b64 } }];
  piezas.forEach((p) => {
    if (!p.foto) return;
    parts.push({ text: `Reference photo of "${p.nombre}" (loose part, NOT the motorcycle):` });
    parts.push({ inline_data: { mime_type: p.foto.mime, data: p.foto.b64 } });
  });
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal: AbortSignal.timeout(segundos * 1000),
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini respondió ${r.status}: ${String(j?.error?.message || '').slice(0, 200)}`);
  const texto = (j.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('').trim();
  const fin = j.candidates?.[0]?.finishReason || '';
  if (fin === 'MAX_TOKENS') throw new Error(`Gemini se pasó del tope de salida (${texto.length} letras).`);
  const limpio = texto.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  let lista;
  try { lista = JSON.parse(limpio); } catch { throw new Error('Gemini no devolvió una lista válida.'); }
  if (!Array.isArray(lista)) lista = lista?.items || [];
  const uso = j.usageMetadata || {};
  // Solo forma y tamaño (nada de la imagen): para saber si las máscaras llegan.
  console.log('detectar', JSON.stringify(lista.map((x) => ({ label: x?.label, caja: x?.box_2d, mascara: typeof x?.mask === 'string' ? `${x.mask.slice(0, 22)}…(${x.mask.length})` : null }))));
  return {
    piezas: lista.filter((x) => Array.isArray(x?.box_2d) && x.box_2d.length === 4).map((x) => ({
      label: String(x.label || ''), box_2d: x.box_2d.map(Number), mask: typeof x.mask === 'string' ? x.mask : null,
    })),
    tokens: { entrada: uso.promptTokenCount || 0, salida: uso.candidatesTokenCount || 0 },
    con_mascara: lista.filter((x) => typeof x?.mask === 'string' && x.mask.length > 30).length,
  };
}
