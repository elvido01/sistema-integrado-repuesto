import { describe, expect, it } from 'vitest';
import {
  HERRAMIENTAS_CLIENTE, respuestaFija, respuestaRechazo, respuestaSaludo, sinOtrosModelos, buscoBastante, confirmaEscogida, diceCuantas, esCharla, faltaModelo, sinRelleno, diceQueNoHay, esAutomatico, esIlegible, escogeOpcion, fechaSiNoEsHoy, fotoVigente, fotosDeAhora, limpiarRespuesta, ofreceComplemento, pendientesDelCliente, pideLlegar, preciosYaDichos, preguntaDeFoto, repite, respondeComplemento, sinLoNoEscogido, sinMotosRecordadas, soloDelModelo, soloInteres, soloLaPieza, soloPregunta, textoMemoria, traeFoto, traePiezas, vieneAComprar, vistaParaModelo,
} from '../supabase/functions/_shared/agenteRespuesta.mjs';

describe('privacidad', () => {
  it('nada de cartera, ventas ni documentos', () => {
    for (const h of ['cartera_cobrar', 'estado_cliente', 'resumen_dia', 'ventas_periodo', 'cuentas_pagar', 'buscar_documento', 'buscar_cotizacion', 'buscar_ayuda', 'piezas_criticas', 'resolver_entidad', 'verificar_entidad']) {
      expect(HERRAMIENTAS_CLIENTE.has(h)).toBe(false);
    }
    expect(HERRAMIENTAS_CLIENTE.has('buscar_piezas')).toBe(true);
  });
  it('el modelo ve si hay, no cuántas ni dónde', () => {
    const v = vistaParaModelo({ piezas: [{ codigo: 'A', precio: 100, existencia: 6, ubicacion: 'TVG-1', costo: 50 }, { codigo: 'B', existencia: 0 }], nota: 'x' });
    expect(v).toEqual({ piezas: [{ codigo: 'A', precio: 100, disponible: 'HAY' }, { codigo: 'B', disponible: 'AGOTADA' }], nota: 'x' });
  });
});

describe('cuántas quedan', () => {
  it('los casos reales', () => {
    expect(limpiarRespuesta('Tengo el ribete para el LEAD150 a RD$ 1,200. Solo tengo uno disponible. ¿Te gustaría que te lo separemos?'))
      .toBe('Tengo el ribete para el LEAD150 a RD$ 1,200. ¿Te gustaría que te lo separemos?');
    const l = limpiarRespuesta('Opciones:\n- **Clip para plástico** a RD$ 5 (365 disponibles).\n- **Acero negro** a RD$ 200 (12 disponibles).');
    expect(l).toBe('Opciones:\n- Clip para plástico a RD$ 5.\n- Acero negro a RD$ 200.');
    expect(diceCuantas(l)).toBe(false);
  });
  it('con precio en la misma frase no se toca: la para el freno', () => {
    for (const x of ['Hay 12 disponibles a RD$ 200.', 'Me quedan 3 a RD$ 200 cada una.']) {
      expect(limpiarRespuesta(x)).toBe(x);
      expect(diceCuantas(x)).toBe(true);
    }
  });
  it('nunca manda solo la pregunta del final', () => {
    for (const x of ['Sí, en azul me queda una. ¿Para cuándo la necesitas?', 'No, en rojo no; en azul me queda una. ¿Te sirve?', 'Sí, 12 disponibles', 'Hay 3 gomas disponibles', 'En existencia: 12', 'Me quedan 1,200 unidades', 'Quedan aproximadamente 12 unidades']) {
      expect(diceCuantas(limpiarRespuesta(x))).toBe(true);
    }
  });
  it('lo que la primera versión dañaba', () => {
    for (const x of ['El clutch está a RD$ 1,200 disponible para hoy.', 'Tengo el filtro a RD$ 350 disponible.', 'Filtro para Pulsar 150 disponible a RD$ 350',
      '¡Hola! Sí, tengo la careta Platina 125 disponible en azul.', 'El juego trae 4 unidades a RD$ 500', 'Sí, pero me queda una económica a RD$ 400']) {
      expect(limpiarRespuesta(x)).toBe(x);
      expect(diceCuantas(x)).toBe(false);
    }
  });
  it('no toca lo que no es cantidad', () => {
    for (const t of ['Tengo el aceite 20W50 a RD$ 350.', 'La goma 2.75-18 está a RD$ 1,400.', 'Son dos piezas, la de alante y la de atrás.', 'Solo tengo la Michelin 18.',
      'Hay original y económica.', 'El juego trae 4 rolos.', 'No la tengo ahora, ¿te la consigo?', 'Tenemos dos: la negra y la azul.']) {
      expect(limpiarRespuesta(t)).toBe(t);
    }
  });
});

describe('no repetirse y contestar junto', () => {
  it('detecta la misma respuesta (Carlos Javier)', () => {
    const a = 'Tengo el ribete de la tapa frontal para el VINI LEAD150 a RD$ 1,200. ¿Te gustaría que te lo separemos?';
    expect(repite(a, `${a} Solo tengo uno disponible.`)).toBe(true);
    expect(repite('¿Para qué moto es? Mándame una foto y te digo el precio.', a)).toBe(false);
    for (const [x, y] of [['el filtro de aceite para la Navi 2022 original Honda está a RD$ 450', 'el filtro de aire para la Navi 2022 original Honda está a RD$ 450'],
      ['La goma Michelin trasera 2.75-17 original está a RD$ 2,400', 'La goma Michelin trasera 2.75-18 original está a RD$ 2,400'],
      ['La careta negra de la Platina original Bajaj está a RD$ 1,658', 'La careta azul de la Platina original Bajaj está a RD$ 1,658'],
      ['No la tengo ahora, pero la puedo conseguir con mi suplidor, te aviso', 'No la tengo ahora, pero la puedo conseguir con mi suplidor, te aviso']]) {
      expect(repite(x, y)).toBe(false);
    }
    const dos = 'Tengo la careta Platina 125 negra a RD$ 1,658 y la azul a RD$ 1,700. ¿Para cuándo la necesitas?';
    expect(repite('Tengo la careta Platina 125 azul a RD$ 1,700. ¿Para cuándo la necesitas?', dos)).toBe(false);
    expect(repite('Tengo la careta Platina 125 negra a RD$ 1,700 y la azul a RD$ 1,658. ¿Para cuándo la necesitas?', dos)).toBe(false);
    expect(repite('Sí, la careta negra Platina 125 Bajaj original está a RD$ 1,658', 'Tengo la careta negra Platina 125 Bajaj original a RD$ 1,658')).toBe(true);
    const largo = 'Tenemos el juego de plásticos completo para la Platina 125 en negro, azul y rojo, con careta, tapas laterales, guardalodo delantero y trasero, falda de asiento y tanque, todos originales Bajaj. El juego sale en RD$ 12,500 y las piezas sueltas desde RD$ 1,200. Hacemos envío a todo el país por Caribe Pack. ¿Cuál color prefieres y a qué ciudad te lo mandamos hoy mismo?';
    expect(repite(largo, largo.slice(0, 300))).toBe(true);
    expect(repite('Hola, ¿en qué te ayudamos?', 'Hola, ¿en qué te ayudamos?')).toBe(false);
  });
  it('junta lo que falta por contestar (Reginald)', () => {
    expect(pendientesDelCliente([
      { quien: 'nosotros', texto: 'Hola' }, { quien: 'cliente', texto: 'Quiero una careta de baja 125 azul negro' },
      { quien: 'cliente', texto: 'Completa' }, { quien: 'cliente', texto: 'Y cuánto cuesta' },
    ])).toEqual(['Quiero una careta de baja 125 azul negro', 'Completa', 'Y cuánto cuesta']);
    expect(pendientesDelCliente([{ quien: 'cliente', texto: 'a' }, { quien: 'nosotros', texto: 'b' }])).toEqual([]);
  });
});

describe('automáticos', () => {
  it('el aviso de cerrado no es una respuesta', () => {
    expect(esAutomatico('Gracias por escribirnos. Ahora estamos cerrados; mañana a las 8:00 a.m. te contestamos.')).toBe(true);
    expect(esAutomatico('Gracias por escribirnos, sí la tengo')).toBe(false);
  });
});

describe('antes de decir que no hay', () => {
  it('reconoce el no', () => {
    for (const t of ['No la tengo ahora', 'No tengo plásticos de esa', 'Esa está agotada', 'No hay en este momento', 'no contamos con ese']) expect(diceQueNoHay(t)).toBe(true);
    for (const t of ['Sí la tengo', 'No tienes que venir', 'Tengo la careta']) expect(diceQueNoHay(t)).toBe(false);
  });
  it('piezas_por_moto en cero no basta (la careta Baja 125)', () => {
    expect(buscoBastante([{ herramienta: 'piezas_por_moto', piezas: [] }])).toBe(false);
    expect(buscoBastante([{ herramienta: 'buscar_piezas', piezas: [{}] }])).toBe(true);
    expect(buscoBastante([{ herramienta: 'buscar_piezas', piezas: [] }])).toBe(false);
    expect(buscoBastante([{ herramienta: 'buscar_piezas', piezas: [] }, { herramienta: 'buscar_piezas', piezas: [] }])).toBe(true);
    expect(buscoBastante([{ herramienta: 'buscar_piezas', error: 'x' }])).toBe(false);
  });
});

describe('lo de ahora', () => {
  it('la foto de hace horas no se mezcla (documento de la Navi + careta)', () => {
    const f = [{ url: 'careta', cuando: '2026-12-01T14:56:02+00:00' }, { url: 'documento', cuando: '2026-12-01T01:00:00+00:00' }];
    expect(fotosDeAhora(f).map((x) => x.url)).toEqual(['careta']);
    expect(fotosDeAhora([f[0], { url: 'b', cuando: '2026-12-01T14:50:00+00:00' }])).toHaveLength(2);
    expect(fotosDeAhora([{ url: 'x' }])).toHaveLength(1);
  });
  it('lo ilegible y lo de ayer no cuentan como pregunta', () => {
    expect(esIlegible('[Unsupported message]')).toBe(true);
    expect(esIlegible('mensaje')).toBe(false);
    expect(pendientesDelCliente([
      { quien: 'cliente', texto: 'de ayer', cuando: '2026-11-30T14:00:00Z' },
      { quien: 'cliente', texto: '[Unsupported message]', cuando: '2026-12-01T14:54:00Z' },
      { quien: 'cliente', texto: 'necesito esto', cuando: '2026-12-01T14:56:00Z' },
    ])).toEqual(['necesito esto']);
  });
});

describe('fotos', () => {
  it('reconoce la foto pendiente aunque después escriba', () => {
    expect(traeFoto(['📎 Imagen', 'Necesito esto para rápido'])).toBe(true);
    expect(traeFoto(['[mandó una foto]'])).toBe(true);
    expect(traeFoto(['¿te mando una foto?'])).toBe(false);
  });
  it('careta Bajaj sin modelo: pregunta, una vez', () => {
    const v = { es_pieza: true, pieza: 'una careta negra', marca: 'Bajaj', modelo: '', texto: '' };
    const p = preguntaDeFoto(v, '');
    expect(p).toBe('En la foto veo una careta negra Bajaj, ¿de qué modelo es la moto?');
    expect(soloPregunta(p)).toBe(true);
    expect(preguntaDeFoto(v, p)).toBe(null);
    expect(preguntaDeFoto({ ...v, modelo: 'Platina 125' }, '')).toBe(null);
    expect(preguntaDeFoto({ ...v, marca: '' }, '')).toBe('En la foto veo una careta negra, ¿de qué marca y modelo es la moto?');
    expect(preguntaDeFoto({ ...v, es_pieza: false }, '')).toBe(null);
    expect(preguntaDeFoto(null, '')).toBe(null);
  });
  const LISTA = 'Tengo varias opciones de careta para la Platina 125:\n\n1. Careta negra azul Platina 125 Bajaj a RD$ 1,658 (disponible).\n2. Careta negro/rojo Platina CBS Bajaj original a RD$ 1,591 (disponible).\n3. Careta delantera baja con foco LED GTS a RD$ 1,450 (disponible).\n\n¿Te interesa alguna de estas?';
  const CORRIDO = 'Tengo la careta negra azul para la Platina 125 a RD$ 1,658 (disponible). También tengo la careta negro/rojo Platina CBS original a RD$ 1,591 (disponible).\n\n¿Te interesa alguna de estas?';
  const cual = (x, u) => escogeOpcion(x, u)?.pieza || null;
  it('"la 1" o "la negra azul" escoge; cantidad, cierre, pregunta o lo que no está claro, no', () => {
    for (const x of ['la 1', 'La 1.', 'quiero la primera', 'opción 1', '1', 'ok la numero 1 por favor', 'me interesa la 1', 'la negra azul', 'la azul por favor', 'quiero la de 1,658', 'la de RD$ 1658', 'para platina 125']) expect([x, cual(x, LISTA)]).toEqual([x, 'Careta negra azul Platina 125 Bajaj']);
    for (const x of ['la negra azul', 'la negra', 'la primera', 'la azul', 'la de 1658']) expect([x, cual(x, CORRIDO)]).toEqual([x, 'careta negra azul para la Platina 125']);
    for (const x of ['la segunda', 'la roja', 'la original', 'la CBS']) expect([x, cual(x, CORRIDO)]).toEqual([x, 'careta negro/rojo Platina CBS original']);
    for (const x of ['dame 2', 'sepárame la 1', 'la 1 y la 2', 'la 7', 'la 125', 'paso a buscarla', '', 'me interesa', 'sí', 'no', 'no la negra', 'gracias', '¿la negra azul?', 'la careta', 'cuanto la azul', 'la azul de boxer', 'la negra la mandan']) expect([x, cual(x, LISTA)]).toEqual([x, null]);
    expect(cual('la 1', '¿De qué modelo es la moto?')).toBe(null);
  });
  it('una sola ofrecida: "me interesa" vale; agotada o ya confirmada, no', () => {
    const una = 'Tengo esta: Careta negra azul Platina 125 Bajaj a RD$ 1,658 (disponible). ¿Es la que buscas?';
    for (const x of ['sí', 'me interesa', 'esa', 'ok dale']) expect([x, cual(x, una)]).toEqual([x, 'Careta negra azul Platina 125 Bajaj']);
    expect(cual('sí', 'Está a RD$ 1,658. ¿Para cuándo la necesitas?')).toBe(null);
    expect(cual('sí', 'El último precio de esa careta es RD$ 3,100, pero ahora no la tengo. ¿Te la consigo? ¿Te interesa?')).toBe(null);
    const c = confirmaEscogida(escogeOpcion('la negra azul', CORRIDO), 'Hacemos envíos a todo el país');
    expect(c).toBe('Perfecto: careta negra azul para la Platina 125, RD$ 1,658. ¿Pasas por la tienda o te hacemos el envío?');
    expect(cual('la negra azul', c)).toBe(null);
    expect(confirmaEscogida({ pieza: 'x', monto: '5' }, 'Abrimos de 8 a 6')).toContain('¿Cuándo pasas');
    expect(confirmaEscogida({ pieza: 'x', monto: '5' }, 'No hacemos envíos')).toContain('¿Cuándo pasas');
    expect(repite(c, CORRIDO)).toBe(false);
  });
  it('si esa misma me intereza', () => {
    const u = 'La careta que me muestras es la careta negra azul para la Platina 125. La tengo disponible a RD$ 1,658. ¿Te interesa?';
    for (const x of ['si esa misma me intereza', 'sí', 'esa misma', 'perfecto me interesa']) expect([x, cual(x, u)]).toEqual([x, 'careta negra azul para la Platina 125']);
    expect(cual('sí', 'Sí, la tengo a RD$ 1,658. ¿Te interesa?')).toBe(null);
    for (const x of ['si esa misma me intereza', 'ta buena esa', 'esa es la mia', 'la quiero']) expect([x, soloInteres(x, u)]).toEqual([x, true]);
    for (const x of ['sepáramela', 'paso a buscarla', 'mándame la cuenta', 'cómo pago', 'voy para allá', 'envíamela']) expect([x, soloInteres(x, u)]).toEqual([x, false]);
    expect(soloInteres('sí', 'Perfecto: careta, RD$ 1,658. ¿Pasas por la tienda o te hacemos el envío?')).toBe(false);
    expect(soloInteres('sí', '¿Te la separamos?')).toBe(false);
    expect(preciosYaDichos('Está a RD$ 1,658. ¿Pasas a buscarla?', u)).toBe(true);
    expect(preciosYaDichos('Está a RD$ 1,700', u)).toBe(false);
    expect(preciosYaDichos('¿Pasas a buscarla?', u)).toBe(true);
  });
  it('después de escoger no ofrece la otra', () => {
    const n = [CORRIDO, 'Perfecto: careta negra azul para la Platina 125, RD$ 1,658. ¿Pasas por la tienda o te hacemos el envío?'];
    const r = 'La careta negra azul para la Platina 125 está disponible a RD$ 1,658. También tengo la careta negro/rojo Platina CBS original a RD$ 1,591.\n\nEstamos ubicados en Av. Duarte. Abrimos de 8:00 a.m. a 7:00 p.m.\n\n¡Te esperamos!';
    const q = 'pasare por la tienda, mandame la ubicacion';
    expect(sinLoNoEscogido(r, n, q)).toBe('La careta negra azul para la Platina 125 está disponible a RD$ 1,658.\n\nEstamos ubicados en Av. Duarte. Abrimos de 8:00 a.m. a 7:00 p.m.\n\n¡Te esperamos!');
    expect(sinLoNoEscogido(r, [CORRIDO], q)).toBe(r);
    expect(sinLoNoEscogido(r, n, '¿y la otra?')).toBe(r);
    const nuevo = 'La goma está a RD$ 900.';
    expect(sinLoNoEscogido(nuevo, n, 'mándame una goma')).toBe(nuevo);
  });
  it('viene a comprar', () => {
    const u = 'Perfecto: careta negra azul para la Platina 125, RD$ 1,658. ¿Pasas por la tienda o te hacemos el envío?';
    for (const x of ['Pasaré por la tienda, mándame la ubicación', 'voy para allá']) expect([x, vieneAComprar(x, u)]).toEqual([x, true]);
    expect(vieneAComprar('mándame la ubicación', u)).toBe(false);
    expect(vieneAComprar('no voy hoy', u)).toBe(false);
    expect(vieneAComprar('voy para allá', 'Buenas tardes, ¿en qué te ayudamos?')).toBe(false);
  });
  it('memoria de otros días', () => {
    expect(textoMemoria(null)).toBe('');
    expect(textoMemoria({ lineas: [], motos: [] })).toBe('');
    expect(textoMemoria({ motos: ['Platina 125'], lineas: [{ cuando: '28/11/2026', quien: 'cliente', texto: 'tienen tanque' }] }))
      .toBe('Motos que ha nombrado: Platina 125.\n[28/11/2026] Cliente: tienen tanque');
    const mm = 'Motos que ha nombrado: Platina 125.';
    expect(soloPregunta(sinMotosRecordadas('Buenas tardes. ¿Es para la Platina 125?', mm))).toBe(true);
    expect(soloPregunta(sinMotosRecordadas('¿Es para la Platina 125? Está a RD$ 900', mm))).toBe(false);
    expect(soloPregunta(sinMotosRecordadas('¿Es para la Platina 125?', ''))).toBe(false);
    const ahora = Date.parse('2026-12-02T01:00:00Z'); // 9 pm del 1 en RD
    expect(fechaSiNoEsHoy('2026-12-01T13:00:00Z', ahora)).toBe('');
    expect(fechaSiNoEsHoy('2026-12-01T03:00:00Z', ahora)).toBe('[30/11] ');
    expect(fechaSiNoEsHoy(undefined, ahora)).toBe('');
  });
  it('la foto ya contestada no manda', () => {
    const f = [{ url: 'careta', cuando: '2026-12-01T15:47:00Z' }];
    expect(fotoVigente(f, { cuando: '2026-12-01T16:10:00Z', texto: '¡Te esperamos!' })).toEqual({ pendiente: false, sigue: false });
    expect(fotoVigente(f, { cuando: '2026-12-01T15:30:00Z', texto: 'Hola' })).toEqual({ pendiente: true, sigue: true });
    expect(fotoVigente(f, { cuando: '2026-12-01T15:48:00Z', texto: 'En la foto veo una careta, ¿de qué modelo es la moto?' })).toEqual({ pendiente: false, sigue: true });
    expect(fotoVigente(f, undefined).sigue).toBe(true);
    expect(fotoVigente([], undefined).sigue).toBe(false);
  });
  it('banda de freno: ni tuercas ni gomitas', () => {
    const l = 'Tengo varias opciones de banda de freno para la Platina 125:\n\n1. BANDA DELANTERA PLATINA 125 BAJAJ ORG a RD$ 330 (disponible).\n2. SPRING BANDA FRENO PLATINA 100/125 ES BAJAJ a RD$ 27 (disponible).\n3. TUERCA BARRILLA FRENO PLATINA 125 BAJAJ a RD$ 315 (disponible).\n4. GOMITA PEDAL FRENO PLATINA 100/125 ENDURIX a RD$ 50 (disponible).\n\n¿Te interesa alguna de estas?';
    const u = (t) => ({ herramienta: 'buscar_piezas', argumentos: { texto: t }, piezas: [{}] });
    expect(soloLaPieza(l, [u('banda de freno platina 125')])).toBe('Tengo esta: BANDA DELANTERA PLATINA 125 BAJAJ ORG a RD$ 330 (disponible). ¿Es la que buscas?');
    expect(soloLaPieza(l, [u('bandas freno'), u('banda platina')])).toContain('Tengo esta: BANDA');
    expect(soloLaPieza(l, [u('banda de freno'), u('gomita')])).toBe(l);
    expect(soloLaPieza(l, [u('zapata')])).toContain('3. TUERCA');
    expect(soloLaPieza(l, [u('zapata')])).not.toContain('GOMITA');
    expect(soloLaPieza(l, [])).toBe(l);
  });
  it('segunda venta en el mismo chat: la banda sale con nombre y precio', () => {
    const perf = 'Perfecto: careta negra azul para la Platina 125, RD$ 1,658. ¿Pasas por la tienda o te hacemos el envío?';
    const banda = 'Tengo esta: BANDA DELANTERA PLATINA 125 BAJAJ ORG a RD$ 330 (disponible). ¿Es la que buscas?';
    const r = confirmaEscogida(escogeOpcion('si', banda), 'Enviamos a todo el país');
    expect(r).toBe('Perfecto: BANDA DELANTERA PLATINA 125 BAJAJ ORG, RD$ 330. ¿Pasas por la tienda o te hacemos el envío?');
    expect(sinLoNoEscogido(r, [CORRIDO, perf, banda], 'si')).toBe(r);
    expect(sinLoNoEscogido('Está a RD$ 330.', [CORRIDO, perf, banda], 'ok')).toBe('Está a RD$ 330.');
    expect(limpiarRespuesta('Av. Duarte.\n\n¿Te esperamos?')).toBe('Av. Duarte.\n\n¡Te esperamos!');
  });
  it('ofrece un complemento y entiende la respuesta', () => {
    const info = 'Enviamos a todo el país';
    const o = { n: 1, pieza: 'BANDA DELANTERA PLATINA 125 BAJAJ ORG', monto: '1,330' };
    const c = { pieza: 'SPRING BANDA FRENO PLATINA 100/125 ES BAJAJ', monto: 27 };
    const t = ofreceComplemento(o, c, []);
    expect(t).toBe('Perfecto: BANDA DELANTERA PLATINA 125 BAJAJ ORG, RD$ 1,330. Con esa también se lleva: SPRING BANDA FRENO PLATINA 100/125 ES BAJAJ, RD$ 27. ¿Te lo agregamos?');
    expect(ofreceComplemento(o, c, ['hola', t])).toBe(null);
    expect(ofreceComplemento(o, null, [])).toBe(null);
    expect(ofreceComplemento(o, { pieza: 'X'.repeat(250), monto: 5 }, [])).toBe(null);
    expect(escogeOpcion('si', t)).toBe(null);
    for (const x of ['si', 'Sí, agrégalo', 'ok dale', 'los dos', 'claro por favor', 'si ponlo']) {
      expect([x, confirmaEscogida(respondeComplemento(x, t), info)]).toEqual([x, 'Perfecto: BANDA DELANTERA PLATINA 125 BAJAJ ORG, RD$ 1,330, y SPRING BANDA FRENO PLATINA 100/125 ES BAJAJ, RD$ 27. Total RD$ 1,357. ¿Pasas por la tienda o te hacemos el envío?']);
    }
    for (const x of ['no', 'No gracias', 'solo la banda'.replace(' banda', ''), 'nada más', 'no por ahora', 'así está bien']) {
      expect([x, confirmaEscogida(respondeComplemento(x, t), info)]).toEqual([x, 'Perfecto: BANDA DELANTERA PLATINA 125 BAJAJ ORG, RD$ 1,330. ¿Pasas por la tienda o te hacemos el envío?']);
    }
    for (const x of ['¿y sirve para la 100?', 'si, la paso a buscar', 'sepáramela', 'no me la baja?', 'cuánto todo', 'gracias', '']) expect([x, respondeComplemento(x, t)]).toEqual([x, null]);
    expect(respondeComplemento('si', '¿Te lo agregamos?')).toBe(null);
    const si = confirmaEscogida(respondeComplemento('si', t), info);
    expect(sinLoNoEscogido('Son RD$ 1,357. El spring está a RD$ 27.', [t, si], 'ok')).toBe('Son RD$ 1,357. El spring está a RD$ 27.');
    const no = confirmaEscogida(respondeComplemento('no', t), info);
    expect(sinLoNoEscogido('La banda a RD$ 1,330. También el spring a RD$ 27.', [t, no], 'mándame la ubicación')).toBe('La banda a RD$ 1,330.');
  });
  it('pide cómo llegar', () => {
    for (const x of ['pasare por la tienda, mandame la ubicacion', '¿Dónde están?', 'a qué hora cierran', 'cómo llego']) expect([x, pideLlegar(x)]).toEqual([x, true]);
    for (const x of ['sepáramela', 'paso a buscarla', 'mándame la cuenta']) expect([x, pideLlegar(x)]).toEqual([x, false]);
  });
  it('la misma lista con otra pregunta al final es repetir', () => {
    expect(repite(CORRIDO.replace('¿Te interesa alguna de estas?', '¿Te interesa la careta negra azul?'), CORRIDO)).toBe(true);
    expect(repite('Tengo la careta negra azul para la Platina 125 a RD$ 1,658. ¿Pasas a buscarla?', CORRIDO)).toBe(false);
  });
  it('solo las del modelo de la foto, máximo 2', () => {
    expect(soloDelModelo(LISTA, 'Platina 125')).toBe('Tengo esta: Careta negra azul Platina 125 Bajaj a RD$ 1,658 (disponible). ¿Es la que buscas?');
    expect(soloDelModelo(LISTA, 'Platina')).toContain('2. Careta negro/rojo');
    expect(soloDelModelo(LISTA, 'Platina')).not.toContain('LED');
    expect(soloDelModelo(LISTA, 'Address')).toContain('2. Careta negro/rojo');
    expect(soloDelModelo(LISTA, 'Address')).not.toContain('3.');
    expect(soloDelModelo('a\n1. x CG-150\n2. y CBS\n3. z CG 150\nb', 'CG150')).toBe('a\n1. x CG-150\n2. z CG 150\nb');
    expect(soloDelModelo('Está a RD$ 1,200', 'Navi')).toBe('Está a RD$ 1,200');
    expect(soloDelModelo(LISTA, '')).toBe(LISTA);
  });
  it('una pregunta no afirma nada; un precio o un "no hay" sí', () => {
    for (const x of ['¿De qué moto es?', 'En la foto se ve una careta, ¿de qué modelo es?', 'Buenas tardes. ¿De qué moto es y de qué color la quieres?', 'Claro. Mándame otra foto más de cerca.']) expect(soloPregunta(x)).toBe(true);
    for (const x of ['Está a RD$ 1,200', 'Sí la tengo', 'No tengo esa', 'Está agotada', 'Hay en negro', 'Sí, esa le sirve a tu CG150, ¿te la separo?', 'Esa le sirve a tu Platina, ¿te la separo?',
      'Esa es la careta de la Platina, son 1,200 pesos', 'Las gomas cuestan 1,500', 'Están disponibles', 'Esa es la careta de la Platina. ¿La quieres?', '']) expect(soloPregunta(x)).toBe(false);
  });
});

describe('revisión 02/12: sin relleno, pregunta antes de buscar, sin charla', () => {
  // (11/12/2026) Cada caso con la búsqueda de SU pieza: «no la tengo» solo si la buscó.
  const busco = ['gomas honda lead 100', 'kit plastico adress', 'bateria platina 100', 'banda freno', 'careta platina 125', 'filtro']
    .map((texto) => ({ herramienta: 'buscar_piezas', argumentos: { texto }, piezas: [{ descripcion: 'CORREA HONDA LED 100' }] }));
  it('pide el modelo o la medida', () => {
    expect(faltaModelo('🎤 Hey hermano, envíame una cotización de una batería para el motor mío')).toContain('¿De qué moto es?');
    expect(faltaModelo('una batería para la platina 125')).toBe(null);
    expect(faltaModelo('una batería', 'Cliente: es para un CG 150')).toBe(null);
    expect(faltaModelo('una batería', 'Motos que ha nombrado: Navi 110.')).toBe(null);
    expect(faltaModelo('una batería para una honda')).toContain('¿De qué moto es?'); // la marca sola no dice cuál
    expect(faltaModelo('Buenas tarde, tienen gomas para Honda Lead 100')).toContain('medida');
    expect(faltaModelo('goma 3.00-10')).toBe(null);
    expect(faltaModelo('goma 90/90 18')).toBe(null);
    expect(faltaModelo('la goma del burro')).toBe(null);
    expect(faltaModelo('cuanto vale el aceite')).toBe(null);
    expect(faltaModelo('careta y banda')).toBe(null); // dos piezas: que lo vea la IA
  });
  it('sin relleno: solo la pieza que pidió', () => {
    const goma = 'Buenas tardes, tengo gomas para la Honda Lead 100. Aquí están:\n\n- CORREA HONDA LED 100 a RD$ 600 (disponible).\n- BATERIA 5 A-BS H-LEAD 100 GEL ECO a RD$ 1,075 (disponible).\n\n¿Te interesa alguna de estas?';
    expect(sinRelleno(goma, 'tienen gomas 3.50-10 para lead 100', busco)).toBe('Ahora no tengo goma para la Lead 100. ¿Te la consigo?');
    expect(sinRelleno(goma, 'tienen gomas', [])).toBe(goma); // no buscó: no se atreve a decir que no hay
    const kit = 'Hola, el kit de plásticos para la Address está agotado. Sin embargo, tengo algunas piezas disponibles:\n\n- COVER SWITCH ADDRESS COLORES PC a RD$ 150 (disponible).\n- CADENITA DISTRIBUCION 92L a RD$ 350 (disponible).\n\n¿Para cuándo lo necesitas?';
    expect(sinRelleno(kit, 'el kit de plástico de adress pico z rojos', busco)).toBe('Ahora no tengo kit de plásticos. ¿Te lo consigo?');
    const bat = 'Tengo varias baterías:\n\n- BATERIA 6.5 AH GTS a RD$ 1,000.\n- FILTRO DE ACEITE a RD$ 158.\n- BATERIA YT4L-BS GEL ECO a RD$ 986.\n\n¿Te interesa alguna?';
    expect(sinRelleno(bat, 'batería para la platina 100', busco)).toBe('Tengo varias baterías:\n\n- BATERIA 6.5 AH GTS a RD$ 1,000.\n- BATERIA YT4L-BS GEL ECO a RD$ 986.\n\n¿Te interesa alguna?');
    const una = '1. BANDA DELANTERA PLATINA 125 BAJAJ ORG a RD$ 330 (disponible).\n2. SPRING BANDA FRENO PLATINA a RD$ 27 (disponible).';
    expect(sinRelleno(una, '¿Tienen banda de freno?', busco)).toBe('Tengo esta: BANDA DELANTERA PLATINA 125 BAJAJ ORG a RD$ 330 (disponible). ¿Es la que buscas?');
    const todas = '1. Careta negra azul a RD$ 1,658.\n2. Careta roja a RD$ 1,591.';
    expect(sinRelleno(todas, 'careta platina 125', busco)).toBe(todas);
    expect(sinRelleno('Tengo el filtro a RD$ 170.', 'filtro', busco)).toBe('Tengo el filtro a RD$ 170.');
    expect(sinRelleno('- GOMA DEL BURRO a RD$ 50.\n- GOMA 300-17 a RD$ 1,200.', 'goma 300-17', busco)).toBe('Tengo esta: GOMA 300-17 a RD$ 1,200. ¿Es la que buscas?');
  });
  it('charla sin pregunta: no se contesta', () => {
    expect(esCharla('Ya voy , toy entregando la ropa', 'Oks')).toBe(true);
    expect(esCharla('Eso e gana de vender 👍🏼', 'disculpa pence que te habia respondido')).toBe(true);
    expect(esCharla('👍🏼🙏', '')).toBe(true);
    expect(esCharla('Bendiciones', '')).toBe(true);
    expect(esCharla('Ok', 'Ahora no tengo esa goma. ¿Te la consigo?')).toBe(false); // acepta
    expect(esCharla('dale', '¿Pasas por la tienda o te hacemos el envío? 🙂')).toBe(false);
    expect(esCharla('Ok gracias, cuanto vale la banda', '')).toBe(false);
    expect(esCharla('Gracias, y la careta?', '')).toBe(false);
    expect(esCharla('Hermano bendiciones 🙏🙏', '')).toBe(false); // puede venir la pregunta
    expect(esCharla('Necesito una banda', '')).toBe(false);
  });
});

describe('revisión 03/12: saludo sin piezas, sin otras motos, cerrar el no', () => {
  it('solo saluda: se le saluda, sin piezas', () => {
    expect(respuestaSaludo('Hola buenas')).toBe('¡Hola, buenas! ¿En qué te podemos ayudar?');
    expect(respuestaSaludo('Hermano')).toBe('¡Hola! ¿En qué te podemos ayudar?');
    expect(respuestaSaludo('Buen día, bendiciones hermano 🙏')).toBe('¡Buenos días! ¿En qué te podemos ayudar?');
    expect(respuestaSaludo('Buenas tardes')).toBe('¡Buenas tardes! ¿En qué te podemos ayudar?');
  });
  it('08/12: «Buen días» y variantes también son saludo (la IA le mandó switches)', () => {
    expect(respuestaSaludo('Buen días')).toBe('¡Buenos días! ¿En qué te podemos ayudar?');
    expect(respuestaSaludo('buena tarde')).toBe('¡Buenas tardes! ¿En qué te podemos ayudar?');
    expect(respuestaSaludo('Buen tardes amigo')).toBe('¡Buenas tardes! ¿En qué te podemos ayudar?');
    expect(respuestaSaludo('Buena noche')).toBe('¡Buenas noches! ¿En qué te podemos ayudar?');
    expect(respuestaSaludo('Buen días, tiene switch?')).toBeNull();
  });
  it('08/12: traePiezas detecta precios o piezas buscadas', () => {
    expect(traePiezas('Tenemos el switch a RD$350')).toBe(true);
    expect(traePiezas('Cuesta 350 pesos')).toBe(true);
    expect(traePiezas('¡Buenos días! ¿En qué te podemos ayudar?')).toBe(false);
    expect(traePiezas('Hola', [{ herramienta: 'buscar_piezas', piezas: [{ codigo: 'X' }] }])).toBe(true);
    expect(traePiezas('Hola', [{ herramienta: 'buscar_piezas', piezas: [] }])).toBe(false);
  });
  it('saludo con pregunta NO es saludo', () => {
    expect(respuestaSaludo('Hola, tienen banda de freno?')).toBeNull();
    expect(respuestaSaludo('Hermano tienes la careta')).toBeNull();
    expect(respuestaSaludo('ok')).toBeNull();
  });
  it('"no me interesa" se cierra con una frase', () => {
    const ult = 'Tengo esta: BANDA X a RD$ 330. ¿Te interesa?';
    for (const t of ['No, no me interesa', 'no gracias', 'Ahora no', 'lo voy a pensar', 'No']) {
      expect(respuestaRechazo(t, ult)).toBe('Está bien, a la orden 🙏. Aquí estamos para lo que necesites.');
    }
  });
  it('un "no" que sigue la venta no se cierra', () => {
    expect(respuestaRechazo('No, la de la Platina', '¿Te interesa?')).toBeNull();
    expect(respuestaRechazo('no tienes otra?', '¿Te interesa?')).toBeNull();
    expect(respuestaRechazo('No', 'Tengo esta: X. ¿Es la que buscas?')).toBeNull();
    expect(respuestaRechazo('no gracias', '')).toBeNull();
  });
  it('respuestaFija elige saludo o cierre', () => {
    expect(respuestaFija('Hola', '')?.tipo).toBe('saludo');
    expect(respuestaFija('no me interesa', '¿Te interesa?')?.tipo).toBe('rechazo');
    expect(respuestaFija('tienen gomas?', '')).toBeNull();
  });
  it('no ofrece piezas de otra moto', () => {
    const r = 'No tengo el millero digital para el Tauro 150 BZ. Pero tengo otros milleros digitales disponibles:\n- MILLERO DIGITAL HONDA NAVI RHYNO a RD$ 2,849.\n- MILLERO DIGITAL CG150 a RD$ 2,000.\n¿Te interesa alguno?';
    expect(sinOtrosModelos(r)).toBe('No tengo el millero digital para el Tauro 150 BZ. ¿Te lo consigo?');
    expect(sinOtrosModelos('No tengo la batería para la Lead 100 en este momento. Tengo:\n- BATERIA 5AH GTS a RD$ 900')).toBe('No tengo la batería para la Lead 100. ¿Te la consigo?');
  });
  it('si alguna es de esa moto, o no hay lista, no se toca', () => {
    const r = 'No tengo la careta para la Platina 125, pero tengo:\n1. CARETA ROJA PLATINA 125 a RD$ 1,500';
    expect(sinOtrosModelos(r)).toBe(r);
    const s2 = 'No tengo plásticos de la pasola Loncin ZX150 en este momento. ¿Te gustaría que te ayude a conseguirlos?';
    expect(sinOtrosModelos(s2)).toBe(s2);
  });
});

import { horarioDeLaTienda } from '../supabase/functions/_shared/agenteRespuesta.mjs';

describe('horario verificado con código (03/12)', () => {
  const tienda = 'Av. Duarte, Higüey\nAbrimos de lunes a sábado de 8:00 a.m. a 7:00 p.m. y los domingos de 8:00 a.m. a 1:00 p.m.\nEnviamos a todo el país.';
  it('copia exacta del domingo = seguro', () => {
    expect(horarioDeLaTienda('Abrimos los domingos de 8:00 a.m. a 1:00 p.m. ¡Te esperamos!', tienda)).toBe(true);
  });
  it('lunes a sábado también', () => {
    expect(horarioDeLaTienda('De lunes a sábado abrimos de 8:00 a.m. a 7:00 p.m.', tienda)).toBe(true);
  });
  it('hora cambiada o día cambiado = decide la IA', () => {
    expect(horarioDeLaTienda('Los domingos abrimos de 8:00 a.m. a 7:00 p.m.', tienda)).toBe(false);
    expect(horarioDeLaTienda('Los sábados abrimos de 8:00 a.m. a 1:00 p.m.', tienda)).toBe(false);
  });
  it('sin horas, sin día o con precio = decide la IA', () => {
    expect(horarioDeLaTienda('Abrimos temprano', tienda)).toBe(false);
    expect(horarioDeLaTienda('Abrimos de 8:00 a.m. a 1:00 p.m.', tienda)).toBe(false);
    expect(horarioDeLaTienda('Los domingos de 8:00 a.m. a 1:00 p.m. y la banda está a RD$ 330', tienda)).toBe(false);
  });
});

import { respuestaHorario } from '../supabase/functions/_shared/agenteRespuesta.mjs';

describe('horario lo contesta el código (03/12)', () => {
  const info = 'Abrimos de lunes a sábado de 8:00 a.m. a 7:00 p.m. y los domingos de 8:00 a.m. a 1:00 p.m.\nEnviamos a todo el país por Caribe Pack.';
  it('pregunta solo de horario → el horario escrito, sin lo demás', () => {
    const r = respuestaHorario('¿A qué hora abren el domingo?', info);
    expect(r?.tipo).toBe('horario');
    expect(r.texto).toMatch(/domingos de 8:00 a\.m\. a 1:00 p\.m\./);
    expect(r.texto).not.toMatch(/Caribe/);
    expect(respuestaHorario('Buenas, hasta qué hora están abiertos hoy', info)).not.toBeNull();
    expect(respuestaHorario('horario', info)).not.toBeNull();
  });
  it('mezclada con pieza, feriado o sin horario escrito → la IA', () => {
    expect(respuestaHorario('a qué hora abren y tienen banda de freno?', info)).toBeNull();
    expect(respuestaHorario('abren el feriado?', info)).toBeNull();
    expect(respuestaHorario('¿A qué hora abren el domingo?', 'Enviamos a todo el país.')).toBeNull();
    expect(respuestaHorario('Hola', info)).toBeNull();
  });
});

describe('sin 🎤 en nuestras respuestas (03/12)', () => {
  it('quita el micrófono del principio', async () => {
    const { limpiarRespuesta } = await import('../supabase/functions/_shared/agenteRespuesta.mjs');
    expect(limpiarRespuesta('🎤 Hermano, sí tenemos mecánicos.')).toBe('Hermano, sí tenemos mecánicos.');
    expect(limpiarRespuesta('Hola 🎤 ok')).toBe('Hola 🎤 ok');
  });
});

describe('no ofrece con precio piezas que no son la buscada (06/12, mofle → emblema)', async () => {
  const { ofreceOtraPieza, piezaBuscada } = await import('../supabase/functions/_shared/agenteRespuesta.mjs');
  const P = (...d) => d.map((descripcion) => ({ descripcion }));
  const busca = (texto, ...piezas) => [{ herramienta: 'buscar_piezas', argumentos: { texto }, piezas: P(...piezas) }];
  it('caso real: buscó mofle y ofreció emblema, cable y goma → no sale', () => {
    expect(ofreceOtraPieza('1. FRONTAL EMBLEMA a RD$ 210', busca('mofle honda super cub c70', 'FRONTAL EMBLEMA SUPER CUB', 'CABLE FRENO C90', 'GOMA TAMBOR C90'))).toBe('mofle');
  });
  it('lo de hoy que sí era la pieza pasa (guardalodo, bomba, goma)', () => {
    expect(ofreceOtraPieza('RD$ 1,150', busca('por lodos cg gato', 'GUARDALODO DELANTERO CG'))).toBeNull();
    expect(ofreceOtraPieza('RD$ 2,190', busca('bomba freno loncin', 'BOMBA FRENO TRASERO LONCIN'))).toBeNull();
    expect(ofreceOtraPieza('RD$ 3,717', busca('gomas loncin xf', 'GOMA DELANTERA 80/90-21 LONCIN'))).toBeNull();
  });
  it('sin precio (dice que no hay) o sin búsqueda: no se mete', () => {
    expect(ofreceOtraPieza('No tengo mofle, ¿te lo consigo?', busca('mofle c70', 'GOMA TAMBOR'))).toBeNull();
    expect(ofreceOtraPieza('RD$ 500', [])).toBeNull();
  });
  it('la pieza buscada es la primera palabra con sentido', () => {
    expect(piezaBuscada('por lodos cg gato')).toBe('lodos');
    expect(piezaBuscada('mofle ripiao honda')).toBe('mofle');
  });
});

describe('palabra corregida por la búsqueda (06/12, gachos → GANCHO)', async () => {
  const { vistaParaModelo } = await import('../supabase/functions/_shared/agenteRespuesta.mjs');
  it('el modelo recibe un aviso claro de qué piezas ofrecer', () => {
    const v = vistaParaModelo({ busqueda: 'manecillas gachos', corregidas: [{ dijo: 'gacho', es: 'gancho' }], piezas: [{ descripcion: 'GANCHO BASE MANECILLA/F1', existencia: 3 }] });
    expect(v.aviso).toMatch(/GANCHO/);
    expect(v.aviso).toMatch(/"gacho"/);
    expect(v.piezas[0].disponible).toBe('HAY');
  });
  it('sin correcciones no hay aviso', () => {
    expect(vistaParaModelo({ piezas: [], corregidas: null }).aviso).toBeUndefined();
  });
});
