// Arte gratis con plantilla + aviso de saldo de OpenAI (05/12/2026). Datos ficticios.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  FORMATOS, ESTILO_PIEZAS_BASE, ajustarFuente, cajaVisible, distribucion, distribucionPiezas, encajar, estadoSaldoOpenAI, mezclar, nombreArchivo, paletaDeMuestras,
  partirEnLineas, precioTexto, semillas, textoSobre, tituloSugerido, LIMITE_SOLIDO, fraccionSemitransparente, rellenarContorno, textosPlantilla, programarPara, cajaPrincipal, demostrativo, tituloPregunta, vaEnColor, ACENTO_RENGLON2,
  selloVendidos, lineaParaQueMoto, conParaQueMoto, MINIMO_SELLO_VENDIDOS,
} from '../src/lib/arteConPlantilla.js';

describe('título', () => {
  it('sugiere hasta 3 palabras con sentido, sin colores, medidas ni relleno', () => {
    expect(tituloSugerido('TAPA CADENA XPRESS 125 NIQUELADO RHYNO')).toEqual(['TAPA CADENA', 'XPRESS']);
    expect(tituloSugerido('cable de clutch universal negro')).toEqual(['CABLE CLUTCH', 'UNIVERSAL']);
    expect(tituloSugerido('')).toEqual([]);
  });
  it('máximo 3 palabras en 2 renglones parejos', () => {
    expect(partirEnLineas('UNO DOS TRES CUATRO')).toEqual(['UNO DOS', 'TRES']);
    expect(partirEnLineas('BANDA FRENO')).toEqual(['BANDA', 'FRENO']);
    expect(partirEnLineas('BUJIA')).toEqual(['BUJIA']);
  });
});

describe('precio de catálogo sin retocar', () => {
  it('conserva los centavos; solo quita .00', () => {
    expect(precioTexto(2321.45)).toBe('RD$2,321.45');
    expect(precioTexto(850)).toBe('RD$850');
    expect(precioTexto(1682.6)).toBe('RD$1,682.60');
    expect(precioTexto(0)).toBe('');
    expect(precioTexto('x')).toBe('');
  });
});

describe('distribución (reglas de la casa)', () => {
  for (const formato of Object.keys(FORMATOS)) {
    it(`${formato}: logo arriba, teléfono abajo, todo dentro y el producto es lo más grande`, () => {
      const L = distribucion(formato, { bullets: 3 });
      const cajas = ['logo', 'titulo', 'cinta', 'producto', 'precio', 'telefono'].map((k) => [k, L[k]]);
      for (const [k, c] of cajas) {
        expect(c.x, k).toBeGreaterThanOrEqual(0);
        expect(c.y, k).toBeGreaterThanOrEqual(0);
        expect(c.x + c.w, k).toBeLessThanOrEqual(L.ancho);
        expect(c.y + c.h, k).toBeLessThanOrEqual(L.alto);
        expect(c.h, k).toBeGreaterThan(0);
      }
      expect(L.telefono.y + L.telefono.h).toBe(L.alto);
      expect(L.logo.y).toBeLessThan(L.titulo.y);
      // En orden de arriba abajo, sin encimarse.
      const orden = [L.logo, L.titulo, L.cinta, L.producto, L.precio, L.telefono];
      for (let i = 1; i < orden.length; i++) expect(orden[i].y).toBeGreaterThanOrEqual(orden[i - 1].y + orden[i - 1].h);
      const area = (c) => c.w * c.h;
      for (const [k, c] of cajas) if (k !== 'producto') expect(area(L.producto), k).toBeGreaterThan(area(c));
    });
  }
  it('las ventajas solo ocupan sitio en la historia', () => {
    expect(distribucion('historia', { bullets: 3 }).lista.h).toBeGreaterThan(0);
    expect(distribucion('post', { bullets: 3 }).lista.h).toBe(0);
  });
});

describe('ayudas de dibujo', () => {
  it('ajustarFuente encuentra el tamaño más grande que cabe', () => {
    const medir = (t, tam) => t.length * tam * 0.6;
    const tam = ajustarFuente(medir, 'HOLA MUNDO', 600, 200);
    expect(medir('HOLA MUNDO', tam)).toBeLessThanOrEqual(600);
    expect(medir('HOLA MUNDO', tam + 1)).toBeGreaterThan(600);
  });
  it('encajar no deforma la imagen y la centra', () => {
    const r = encajar(1000, 500, { x: 0, y: 0, w: 400, h: 400 });
    expect(r).toEqual({ x: 0, y: 100, w: 400, h: 200 });
  });
  it('texto legible sobre el fondo', () => {
    expect(textoSobre('#0F172A')).toBe('#FFFFFF');
    expect(textoSobre('#F8FAFC')).toBe('#111827');
    expect(textoSobre('#FDE047')).toBe('#111827');
  });
  it('nombre de archivo limpio', () => {
    expect(nombreArchivo('X-1380', 'historia')).toBe('arte-X-1380-historia.png');
    expect(nombreArchivo('A/B 12', 'post')).toBe('arte-A-B-12-post.png');
    expect(nombreArchivo('', 'post')).toBe('arte-pieza-post.png');
  });
});

describe('recorte del borde transparente', () => {
  const lienzo = (w, h, pintar) => { const d = new Uint8ClampedArray(w * h * 4); for (const [x, y] of pintar) d[(y * w + x) * 4 + 3] = 255; return d; };
  it('encuentra la caja de lo visible (sin margen)', () => {
    const d = lienzo(10, 10, [[3, 2], [6, 7], [4, 5]]);
    expect(cajaVisible(d, 10, 10, 16, 0)).toEqual({ x: 3, y: 2, w: 4, h: 6 });
  });
  it('todo transparente → null; el margen no se sale del lienzo', () => {
    expect(cajaVisible(lienzo(5, 5, []), 5, 5)).toBeNull();
    const c = cajaVisible(lienzo(4, 4, [[0, 0], [3, 3]]), 4, 4, 16, 0.5);
    expect(c).toEqual({ x: 0, y: 0, w: 4, h: 4 });
  });
});

describe('aviso de saldo de OpenAI', () => {
  const sinCredito = 'OpenAI 429: {"error":{"message":"You have no credits remaining.","type":"insufficient_quota","code":"credit_balance_exhausted"}}';
  it('caso real del 05/12: el último trabajo falló sin crédito → aviso', () => {
    const e = estadoSaldoOpenAI([
      { estado: 'failed', error: sinCredito, terminado_en: '2026-12-05T22:10:17Z', titulo: 'Promoción TAPA CADENA' },
      { estado: 'completed', terminado_en: '2026-12-05T21:01:40Z' },
      { estado: 'waiting_approval', terminado_en: null },
    ]);
    expect(e).toEqual({ sinCredito: true, desde: '2026-12-05T22:10:17Z', trabajo: 'Promoción TAPA CADENA' });
  });
  it('se apaga solo cuando otro trabajo termina bien después', () => {
    expect(estadoSaldoOpenAI([
      { estado: 'completed', terminado_en: '2026-12-06T10:00:00Z' },
      { estado: 'failed', error: sinCredito, terminado_en: '2026-12-05T22:10:17Z' },
    ]).sinCredito).toBe(false);
  });
  it('un fallo por otra causa no enciende el aviso', () => {
    expect(estadoSaldoOpenAI([{ estado: 'failed', error: 'timeout', terminado_en: '2026-12-05T22:10:17Z' }]).sinCredito).toBe(false);
    expect(estadoSaldoOpenAI([]).sinCredito).toBe(false);
    expect(estadoSaldoOpenAI(undefined).sinCredito).toBe(false);
  });
});

describe('la sección nueva no toca el flujo actual', () => {
  const ui = readFileSync(new URL('../src/components/equipo/ArteConPlantilla.jsx', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('../src/lib/arteConPlantilla.js', import.meta.url), 'utf8');
  it('no escribe en la base ni llama a la IA: sin rpc, insert, update, delete ni funciones', () => {
    // (06/12) Solo dos RPC, las dos STABLE de lectura: get_stock_actual (existencia para el
    // Paso 3) y equipo_datos_arte (vendidas en 30 días y motos de la pieza).
    expect(ui.match(/\.rpc\(/g) || []).toHaveLength(2);
    expect(ui).toMatch(/\.rpc\('get_stock_actual', \{ producto_uuid: pieza\.id \}\)/);
    expect(ui).toMatch(/\.rpc\('equipo_datos_arte', \{ p_producto: pieza\.id \}\)/);
    expect(ui.replace(".rpc('get_stock_actual'", '').replace(".rpc('equipo_datos_arte'", '')).not.toMatch(/\.rpc\(|\.insert\(|\.update\(|\.delete\(|\.upsert\(|functions\.invoke|creativo-escena|openai/i);
  });
  it('(06/12) solo sube el arte donde lo sube el Paso 2 (ai-marketing/promos) y llena el Paso 3', () => {
    expect(ui.match(/\.upload\(/g) || []).toHaveLength(1);
    expect(ui).toMatch(/storage\.from\('ai-marketing'\)\.upload\(ruta/);
    expect(ui).toMatch(/`promos\//);
    expect(ui).toMatch(/onUsar\(\{/);
  });
  it('(06/12) el dibujo aparte tampoco lee ni escribe en la base', () => {
    const dib = readFileSync(new URL('../src/components/equipo/dibujoPiezas.js', import.meta.url), 'utf8');
    expect(dib).not.toMatch(/supabase|\.rpc\(|\.insert\(|\.update\(|\.delete\(|\.upload\(|functions\.invoke|openai/i);
  });
  it('la lógica pura no importa nada', () => {
    expect(lib).not.toMatch(/^\s*import\b/m);
  });
});

describe('estilo «Como tus piezas» (06/12)', () => {
  const pix = (lista) => { const d = []; for (const [hex, n] of lista) { const v = parseInt(hex.slice(1), 16); for (let i = 0; i < n; i++) d.push((v >> 16) & 255, (v >> 8) & 255, v & 255, 255); } return new Uint8ClampedArray(d); };
  it('saca fondo azul oscuro y acento naranja de piezas como las de Morla', () => {
    const p = paletaDeMuestras(pix([['#0A1A5C', 500], ['#1E3FA8', 200], ['#FF8A00', 120], ['#FFFFFF', 150]]));
    const hue = (hex) => { const v = parseInt(hex.slice(1), 16), r = v >> 16, g = (v >> 8) & 255, b = v & 255; return { r, g, b }; };
    const f = hue(p.fondo), a = hue(p.acento), br = hue(p.brillo);
    expect(f.b).toBeGreaterThan(f.r); expect(f.b + f.g + f.r).toBeLessThan(200); // azul y oscuro
    expect(a.r).toBeGreaterThan(200); expect(a.b).toBeLessThan(60); // naranja
    expect(br.b).toBeGreaterThan(br.r); expect(br.b).toBeGreaterThan(f.b); // brillo azul más claro que el fondo
  });
  it('sin piezas o sin un oscuro con color → colores de la casa', () => {
    expect(paletaDeMuestras(new Uint8ClampedArray())).toEqual(ESTILO_PIEZAS_BASE);
    expect(paletaDeMuestras(pix([['#FFFFFF', 100], ['#808080', 100]]))).toEqual(ESTILO_PIEZAS_BASE);
  });
  it('mezclar y semillas fijas', () => {
    expect(mezclar('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(semillas(3, 5)).toEqual(semillas(3, 5));
  });
  for (const formato of Object.keys(FORMATOS)) {
    it(`${formato}: logo, título, producto, precio, cinta y pie en orden; producto lo más grande`, () => {
      const L = distribucionPiezas(formato, { bullets: 3 });
      const orden = [L.logo, L.titulo, L.subtitulo, L.producto, L.precio, L.cinta, L.pie];
      for (let i = 1; i < orden.length; i++) expect(orden[i].y).toBeGreaterThanOrEqual(orden[i - 1].y + orden[i - 1].h);
      expect(L.pie.y + L.pie.h).toBe(L.alto);
      const area = (c) => c.w * c.h;
      for (const c of [L.logo, L.titulo, L.precio, L.cinta, L.pie]) expect(area(L.producto)).toBeGreaterThan(area(c));
    });
    it(`${formato}: sin marca escrita, su renglón no ocupa lugar y el producto crece`, () => {
      const con = distribucionPiezas(formato), sin = distribucionPiezas(formato, { subtitulo: false });
      expect(sin.subtitulo.h).toBe(0);
      expect(sin.producto.h).toBeGreaterThan(con.producto.h);
      expect(sin.producto.y + sin.producto.h).toBeLessThanOrEqual(sin.precio.y);
    });
  }
});

describe('recorte sin puntitos sueltos (06/12)', () => {
  // 20x20: pieza opaca en 5..14 y un puntito suelto arriba en (2,0).
  const W = 20, H = 20;
  const img = () => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) d[(y * W + x) * 4 + 3] = 255; return d; };
  it('ignora un puntito lejos de la pieza (cajaVisible lo incluía)', () => {
    const d = img(); d[(0 * W + 2) * 4 + 3] = 255;
    expect(cajaVisible(d, W, H, 16, 0)).toEqual({ x: 2, y: 0, w: 13, h: 15 });
    expect(cajaPrincipal(d, W, H, { margen: 0, resto: 0.02 })).toEqual({ x: 5, y: 5, w: 10, h: 10 }); // 1 de 101 px
  });
  it('una pieza limpia queda igual que con cajaVisible; sin nada visible → null', () => {
    expect(cajaPrincipal(img(), W, H, { margen: 0 })).toEqual(cajaVisible(img(), W, H, 16, 0));
    expect(cajaPrincipal(new Uint8ClampedArray(W * H * 4), W, H)).toBeNull();
  });
  it('no corta una parte delgada de verdad (más que el resto permitido)', () => {
    const d = img(); for (let y = 0; y < 5; y++) d[(y * W + 9) * 4 + 3] = 255; // vástago de 5 px arriba
    expect(cajaPrincipal(d, W, H, { margen: 0, resto: 0.004 }).y).toBe(0);
  });
});

describe('producto sólido: piezas cromadas o claras (06/12)', () => {
  // 7x7: anillo opaco con el centro transparente (como la tapa X-1380) y afuera transparente.
  const W = 7, H = 7;
  const hacer = () => {
    const rec = new Uint8ClampedArray(W * H * 4), orig = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      orig[i] = 200; orig[i + 1] = 201; orig[i + 2] = 202; orig[i + 3] = 255;
      const anillo = (x === 1 || x === 5 || y === 1 || y === 5) && x >= 1 && x <= 5 && y >= 1 && y <= 5;
      rec[i + 3] = anillo ? 255 : 0;
    }
    return { rec, orig };
  };
  const alfa = (rec, x, y) => rec[(y * W + x) * 4 + 3];
  it('rellena lo de adentro con la foto original y deja lo de afuera transparente', () => {
    const { rec, orig } = hacer();
    rellenarContorno(rec, orig, W, H, { borde: 0 });
    expect(alfa(rec, 3, 3)).toBe(255);
    expect(rec[(3 * W + 3) * 4]).toBe(200);
    expect(alfa(rec, 0, 0)).toBe(0);
    expect(alfa(rec, 6, 3)).toBe(0);
  });
  it('la franja del borde conserva el recorte (sin filo blanco)', () => {
    const { rec, orig } = hacer();
    rellenarContorno(rec, orig, W, H, { borde: 1 });
    expect(alfa(rec, 1, 3)).toBe(255); // el anillo ya era opaco
    expect(alfa(rec, 3, 3)).toBe(255);
  });
  it('mide lo semitransparente: la tapa sí, una goma no', () => {
    const px = (alfas) => new Uint8ClampedArray(alfas.flatMap((a) => [0, 0, 0, a]));
    expect(fraccionSemitransparente(px([255, 255, 255, 100, 0]))).toBeCloseTo(0.25);
    expect(fraccionSemitransparente(px([120, 90, 255, 60]))).toBeGreaterThan(LIMITE_SOLIDO);
    expect(fraccionSemitransparente(px([255, 255, 255, 255, 200]))).toBeLessThan(LIMITE_SOLIDO);
    expect(fraccionSemitransparente(px([0, 0]))).toBe(0);
  });
});

describe('mandar a publicar (06/12)', () => {
  it('textos con el precio de catálogo exacto, el teléfono y para cada red del Paso 3', () => {
    const t = textosPlantilla({ descripcion: 'BASE MAQUINA FRONTAL XPRESS 125', precio: 1682.62, telefono: '809-000-0000', empresa: 'Repuestos Ejemplo' });
    for (const red of ['facebook', 'instagram', 'tiktok', 'youtube']) {
      expect(t[red], red).toMatch(/RD\$1,682\.62/);
      expect(t[red], red).toMatch(/809-000-0000/);
    }
    expect(t.instagram).toMatch(/#RepuestosEjemplo/);
    expect(textosPlantilla({ descripcion: 'X', precio: 1, empresa: 'REPUESTOS MORLA' }).instagram).toMatch(/#RepuestosMorla/);
    expect(t.facebook).toMatch(/Base Maquina Frontal Xpress 125/);
    expect(t.facebook).not.toMatch(/descuento|rebaja|oferta/i);
  });
  it('el precio del texto pasa la revisión del Paso 3 (mismo número que el catálogo)', () => {
    const t = textosPlantilla({ descripcion: 'X', precio: 850 });
    const nums = [...t.facebook.matchAll(/RD\s*\$\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/g)].map((m) => Number(m[1].replace(/,/g, '')));
    expect(nums).toEqual([850]);
  });
  it('hora de salida para el Paso 3', () => {
    expect(programarPara('2026-12-06', '13:00:00')).toBe('2026-12-06T13:00');
    expect(programarPara(null, '13:00')).toBeNull();
  });
});

describe('título en pregunta (06/12)', () => {
  it('«¿TE SIRVE ESTA BASE?» y el resto del nombre va a la cinta', () => {
    expect(tituloPregunta('BASE MAQUINA FRONTAL XPRESS 125 NIQ. RHYNO')).toEqual({ lineas: ['¿TE SIRVE', 'ESTA BASE?'], acento: ACENTO_RENGLON2, subtitulo: 'MAQUINA FRONTAL' });
    expect(tituloPregunta('CASCO PROTECTOR AMARILLO GATO 6').lineas).toEqual(['¿TE SIRVE', 'ESTE CASCO?']);
    expect(tituloPregunta('')).toBeNull();
  });
  it('plural: «¿TE SIRVEN ESTAS GOMAS?»', () => {
    expect(tituloPregunta('GOMAS 300-18').lineas).toEqual(['¿TE SIRVEN', 'ESTAS GOMAS?']);
    expect(tituloPregunta('PISTONES 150').lineas).toEqual(['¿TE SIRVEN', 'ESTOS PISTONES?']);
  });
  it('este/esta con las piezas de moto de siempre', () => {
    const fem = ['BANDA', 'CADENA', 'BUJIA', 'LUZ', 'BASE', 'LLAVE', 'EMPACADURA', 'ROLINERA', 'MANECILLA', 'SUSPENSION', 'MOTO'];
    const mas = ['CABLE', 'MOFLE', 'KIT', 'CASCO', 'PIÑON', 'CIGÜEÑAL', 'GANCHO', 'SISTEMA', 'CARBURADOR', 'MILLERO'];
    for (const p of fem) expect(demostrativo(p), p).toBe('ESTA');
    for (const p of mas) expect(demostrativo(p), p).toBe('ESTE');
    expect(demostrativo('LUCES')).toBe('ESTAS');
    expect(demostrativo('RETROVISORES')).toBe('ESTOS');
  });
  it('color: todo el 2º renglón, o la palabra sin contar los signos', () => {
    expect(vaEnColor(ACENTO_RENGLON2, 'ESTA', 1)).toBe(true);
    expect(vaEnColor(ACENTO_RENGLON2, '¿TE', 0)).toBe(false);
    expect(vaEnColor('BASE', 'BASE?', 1)).toBe(true);
    expect(vaEnColor('', 'BASE', 1)).toBe(false);
  });
});

describe('botón en el Paso 1 (06/12)', () => {
  const rec = readFileSync(new URL('../src/components/equipo/RecomendacionesDelDia.jsx', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../src/pages/EquipoIAPage.jsx', import.meta.url), 'utf8');
  const ui = readFileSync(new URL('../src/components/equipo/ArteConPlantilla.jsx', import.meta.url), 'utf8');
  it('con una pieza elegida, «Arte gratis con plantilla» la manda a la sección (no encarga nada)', () => {
    expect(rec).toMatch(/elegidos\.length === 1 && onArteGratis/);
    expect(rec).toMatch(/onArteGratis\(p\)/);
    expect(page).toMatch(/<ArteConPlantilla onUsar=\{usarEnPublicar\} abrirCon=\{arteGratis\} \/>/);
    expect(page).toMatch(/onArteGratis=\{\(pieza\) => setArteGratis\(/);
    expect(ui).toMatch(/escoger\(abrirCon\.pieza\)/);
  });
});

describe('prueba social y para qué moto (06/12, video tendencias 2027)', () => {
  it('sello solo con 10 o más; redondea hacia abajo, nunca de más', () => {
    expect(MINIMO_SELLO_VENDIDOS).toBe(10);
    expect(selloVendidos(9, 'BANDA FRENO')).toBeNull();
    expect(selloVendidos(null, 'BANDA FRENO')).toBeNull();
    expect(selloVendidos(76, 'PESITA DECORATIVA')).toEqual({ grande: '+70', chico: ['VENDIDAS', 'EN 30 DÍAS'] });
    expect(selloVendidos(14.75, 'CASCO PROTECTOR')).toEqual({ grande: '14', chico: ['VENDIDOS', 'EN 30 DÍAS'] });
    expect(selloVendidos(20, 'CABLE CLUTCH').grande).toBe('+20');
  });
  it('línea de motos: hasta 4, con mayúscula inicial; sin motos, nada', () => {
    expect(lineaParaQueMoto(['BAJAJ PLATINA'])).toBe('🏍️ Sirve para: Bajaj Platina.');
    expect(lineaParaQueMoto(['BAJAJ PLATINA', 'ECOSPEED XPRESS'])).toBe('🏍️ Sirve para: Bajaj Platina y Ecospeed Xpress.');
    expect(lineaParaQueMoto(['A', 'B', 'C', 'D', 'E'])).toBe('🏍️ Sirve para: A, B, C, D y más.');
    expect(lineaParaQueMoto([])).toBe('');
    expect(lineaParaQueMoto(null)).toBe('');
  });
  it('la línea va debajo del primer renglón, una sola vez, y no toca textos vacíos', () => {
    const l = lineaParaQueMoto(['BAJAJ PLATINA']);
    const t = conParaQueMoto({ facebook: '✅ Ya disponible\nPrecio: RD$325', tiktok: 'Manecilla', youtube: '' }, l);
    expect(t.facebook).toBe(`✅ Ya disponible\n${l}\nPrecio: RD$325`);
    expect(t.tiktok).toBe(`Manecilla\n${l}`);
    expect(t.youtube).toBe('');
    expect(conParaQueMoto(t, l)).toEqual(t);
    expect(conParaQueMoto({ facebook: 'x' }, '')).toEqual({ facebook: 'x' });
  });
  it('el Paso 3 recibe la línea para TODA pieza que llega (Hermes, reusar, arte gratis)', () => {
    const page = readFileSync(new URL('../src/pages/EquipoIAPage.jsx', import.meta.url), 'utf8');
    expect(page).toMatch(/supabase\.rpc\('equipo_datos_arte', \{ p_producto: p\.producto\.id \}\)/);
    expect(page).toMatch(/conParaQueMoto\(p\.textos, lineaParaQueMoto\(data\?\.modelos\)\)/);
  });
  it('la función de la base solo lee y se limita a la empresa del usuario', () => {
    const sql = readFileSync(new URL('../sql/equipo_datos_arte.sql', import.meta.url), 'utf8');
    expect(sql).toMatch(/STABLE SECURITY DEFINER/);
    expect(sql).toMatch(/p\.tenant_id = public\.get_user_tenant\(\)/);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
    expect(sql).toMatch(/registrar_migracion\('equipo_datos_arte\.sql'\)/);
  });
});
