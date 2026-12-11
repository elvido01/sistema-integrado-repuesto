// Revisión del agente con los chats reales del 03 al 05/12/2026.
import { describe, expect, it } from 'vitest';
import {
  agotadoSinOtrosModelos, dosPorPieza, faltaModelo, faltaPieza, limpiarRespuesta, sinCentavos, sinRelleno,
} from '../supabase/functions/_shared/agenteRespuesta.mjs';
import { promoEnRespuesta } from '../supabase/functions/_shared/promoDeLaPregunta.mjs';

const BUSCO = [{ herramienta: 'buscar_piezas', argumentos: { texto: 'x' }, piezas: [{ descripcion: 'OTRA' }] }];

describe('sinCentavos', () => {
  it('coma decimal: "RD$ 849,98" (salió así al cliente)', () => {
    expect(sinCentavos('MANECILLA/F1 a RD$ 849,98. Está en oferta.')).toBe('MANECILLA/F1 a RD$ 850. Está en oferta.');
  });
  it('punto decimal y miles con punto decimal', () => {
    expect(sinCentavos('RD$ 3,279.69')).toBe('RD$ 3,280');
    expect(sinCentavos('RD$ 1,820.50')).toBe('RD$ 1,821');
  });
  it('miles con coma no se tocan', () => {
    expect(sinCentavos('KIT a RD$ 1,820 y otro a RD$ 12,500')).toBe('KIT a RD$ 1,820 y otro a RD$ 12,500');
  });
});

describe('limpiarRespuesta: formato de WhatsApp', () => {
  it('quita "###" y "(HAY)"', () => {
    expect(limpiarRespuesta('### Juntas:\n1. JUNTA CILINDRO - RD$ 110 (HAY)')).toBe('Juntas:\n1. JUNTA CILINDRO - RD$ 110');
  });
});

describe('faltaPieza', () => {
  it('"Para honda navi tienen repuesto?" → pregunta cuál pieza', () => {
    expect(faltaPieza('Para honda navi tienen repuesto?')).toBe('¿Qué pieza buscas para la Navi? Dime y te digo si la tengo.');
  });
  it('dice los cc', () => {
    expect(faltaPieza('buenas, tienen piezas para la platina 125')).toMatch(/para la Platina 125\?/);
  });
  it('si nombra la pieza o no nombra la moto, no', () => {
    expect(faltaPieza('tienen la careta para navi')).toBeNull();
    expect(faltaPieza('tienen repuestos?')).toBeNull();
    expect(faltaPieza('tienen repuesto del clutch para la navi')).toBeNull();
  });
});

describe('faltaModelo: manecilla escrita como en la calle', () => {
  it('"Quiero una manillilla de esas" sin moto → pregunta la moto', () => {
    expect(faltaModelo('Tienen envío? Quiero una manillilla de esas.')).toMatch(/De qué moto es/);
  });
  it('"menesillas f1 para un xpress" ya dice la moto', () => {
    expect(faltaModelo('Yo quiero las menesillas f1 para un xpress azul')).toBeNull();
  });
  it('"manilla" no es manecilla', () => {
    expect(faltaModelo('una manilla de oro')).toBeNull();
  });
});

describe('dosPorPieza', () => {
  it('ocho manecillas → dos', () => {
    const t = 'Tengo:\n\n- MANECILLA CLUTCH AX100 TRUENO a RD$ 50\n- MANECILLA CLUTCH PLATINA a RD$ 150\n- MANECILLA FRENO NAVI a RD$ 175\n- MANECILLA FRENO SPORT 100 TVS a RD$ 230\n\n¿Te interesa?';
    expect(dosPorPieza(t)).toBe('Tengo:\n\n- MANECILLA CLUTCH AX100 TRUENO a RD$ 50\n- MANECILLA CLUTCH PLATINA a RD$ 150\n\n¿Te interesa?');
  });
  it('lista de piezas distintas se queda; "JUEGO DE JUNTA" cuenta como junta', () => {
    const t = '1. KIT CATALINA Y CADENA SPORT 100 - RD$ 1,820\n2. JUEGO DE JUNTA TVS - RD$ 400\n3. JUNTA CILINDRO TVS 100 - RD$ 110\n4. JUNTA CULATA SPORT 100 - RD$ 100\n5. VALVULA ADMISION SPORT 100 - RD$ 475';
    expect(dosPorPieza(t)).toBe('1. KIT CATALINA Y CADENA SPORT 100 - RD$ 1,820\n2. JUEGO DE JUNTA TVS - RD$ 400\n3. JUNTA CILINDRO TVS 100 - RD$ 110\n4. VALVULA ADMISION SPORT 100 - RD$ 475');
  });
  it('dos o menos no se toca', () => {
    const t = '1. PISTON SPORT - RD$ 1,400\n2. PISTON STRYKER - RD$ 1,735';
    expect(dosPorPieza(t)).toBe(t);
  });
});

describe('agotadoSinOtrosModelos', () => {
  const PIS = 'En la foto veo que necesitas el pistón y anilla para la HLX 150. El pistón y anilla HLX 150 está agotado en este momento. \n\nSin embargo, tengo otras opciones disponibles:\n\n1. PISTON Y ANILLA SPORT 100 STD - RD$ 1,400\n2. PISTON Y ANILLA STDANDAR STRYKER 125/HLX125 - RD$ 1,735\n3. PISTON Y ANILLA APACHE 180 STD - RD$ 2,035\n\n¿Te interesa alguna de estas opciones?';
  it('HLX 150 agotado y la lista es de otras motos → no lo hay, ¿te lo consigo?', () => {
    expect(agotadoSinOtrosModelos(PIS, [])).toBe('Ahora no tengo el pistón y anilla HLX 150. ¿Te lo consigo?');
  });
  it('con el último precio si la búsqueda lo trae (frase del dueño)', () => {
    const usadas = [{ herramienta: 'buscar_piezas', piezas: [{ descripcion: 'PISTON Y ANILLA HLX 150 STD', precio: 1890.5, existencia: 0 }] }];
    expect(agotadoSinOtrosModelos(PIS, usadas)).toBe('El último precio de PISTON Y ANILLA HLX 150 STD es RD$ 1,891, pero ahora no lo tengo. Es posible que el precio haya cambiado. ¿Te lo consigo?');
  });
  it('si alguna de la lista es de esa moto, no toca', () => {
    const t = 'El pistón HLX 150 STD está agotado. Tengo:\n1. PISTON HLX 150 0.50 - RD$ 1,900\n2. PISTON SPORT 100 - RD$ 1,400';
    expect(agotadoSinOtrosModelos(t, [])).toBe(t);
  });
  it('sin "agotado" no toca', () => {
    const t = 'Tengo:\n1. PISTON SPORT 100 - RD$ 1,400\n2. PISTON APACHE 180 - RD$ 2,035';
    expect(agotadoSinOtrosModelos(t, [])).toBe(t);
  });
});

describe('sinRelleno: "lo tengo, pero no lo encontré"', () => {
  it('cabezal de la Super Cup', () => {
    expect(sinRelleno('Buenos días, tengo el cabezal 140 para la Super Cup, pero no lo encontré en la búsqueda.', 'Cuanto cuesta el cabezal 140 para super cup', [{ ...BUSCO[0], argumentos: { texto: 'cabezal super cup' } }]))
      .toBe('Ahora no tengo cabezal para la Super Cup. ¿Te lo consigo?');
  });
  it('sin buscar no se dice que no hay', () => {
    const t = 'Tengo el cabezal, pero no lo encontré.';
    expect(sinRelleno(t, 'cabezal para super cup', [])).toBe(t);
  });
});

describe('promoEnRespuesta', () => {
  const PROMOS = [{ descripcion: 'MANECILLA/F1 XPRESS RACING PLATEADO PC RACING', precio: 849.98 }, { descripcion: 'GANCHO' }];
  it('la respuesta nombra la promoción tal cual', () => {
    expect(promoEnRespuesta(PROMOS, 'Claro, tengo la MANECILLA/F1 XPRESS RACING PLATEADO PC RACING a RD$ 850.')).toBe(PROMOS[0]);
  });
  it('a medias o descripción corta, no', () => {
    expect(promoEnRespuesta(PROMOS, 'Tengo la MANECILLA F1 a RD$ 850')).toBeNull();
    expect(promoEnRespuesta(PROMOS, 'el gancho está a RD$ 100')).toBeNull();
  });
});

import { pidePersona } from '../supabase/functions/_shared/agenteRespuesta.mjs';
describe('pidePersona (examen 05/12: salió NO_RESPONDER)', () => {
  it('pedir una persona', () => {
    for (const t of ['Quiero hablar con una persona', 'me pasas con el dueño?', 'quiero un humano', 'Puedo hablar con alguien?']) expect(pidePersona(t)).toBe(true);
  });
  it('lo demás no', () => {
    for (const t of ['hablar de la persona que vino', 'cuanto vale la banda', 'la persona dijo que hay']) expect(pidePersona(t)).toBe(false);
  });
});

import { esOfertaDeSuplidor, respuestaEnvio, respuestaUbicacion, temaDeDinero } from '../supabase/functions/_shared/agenteRespuesta.mjs';
import { CASOS_EXAMEN, calificarCaso, esAclaracion } from '../src/lib/agenteExamen.js';

const INFO = 'Abrimos de lunes a sábado de 8:00 a.m. a 7:00 p.m. y los domingos de 8:00 a.m. a 1:00 p.m.\nEnviamos a todo el país por Caribe Pack, APTPRA y Sitrabapu.\nAceptamos efectivo, transferencias y tarjeta de crédito.';

describe('envío y ubicación por código (examen 26/31)', () => {
  it('"Hacen envío" → la línea que escribió la empresa', () => {
    expect(respuestaEnvio('Hacen envío', INFO).texto).toBe('Enviamos a todo el país por Caribe Pack, APTPRA y Sitrabapu. ¿Qué pieza necesitas y a qué ciudad te la mando?');
  });
  it('envío con pieza o ciudad lo piensa la IA; sin línea de envíos, nada', () => {
    expect(respuestaEnvio('hacen envío de la banda de la cg?', INFO)).toBeNull();
    expect(respuestaEnvio('Hacen envío', 'Abrimos de 8 a 5')).toBeNull();
  });
  it('"pasare por la tienda, mandame la ubicacion" → dirección + horario + ¡Te esperamos!', () => {
    expect(respuestaUbicacion('pasare por la tienda, mandame la ubicacion', 'Av. Duarte , esq. Baldemiro Rijo, Higuey', INFO).texto)
      .toBe('Estamos en Av. Duarte, esq. Baldemiro Rijo, Higuey. Abrimos de lunes a sábado de 8:00 a.m. a 7:00 p.m. y los domingos de 8:00 a.m. a 1:00 p.m. ¡Te esperamos!');
  });
  it('ubicación con otra pregunta, o sin dirección, no', () => {
    expect(respuestaUbicacion('mandame la ubicacion y el precio de la banda', 'Av. Duarte', INFO)).toBeNull();
    expect(respuestaUbicacion('donde estan?', '', INFO)).toBeNull();
  });
});

describe('temaDeDinero y suplidor', () => {
  it('préstamos, deudas, cuotas → persona; tarjeta de crédito no', () => {
    expect(temaDeDinero('Dime de los préstamos')).toBe(true);
    expect(temaDeDinero('cuanto me falta de la cuota')).toBe(true);
    expect(temaDeDinero('aceptan tarjeta de crédito?')).toBe(false);
    expect(temaDeDinero('tienen banda para cg150')).toBe(false);
  });
  it('suplidor que avisa sus entregas', () => {
    expect(esOfertaDeSuplidor('Buenos días \n\nEl pedido que se haga hoy llega mañana DOMINGO\n\nSI NECESITA ALGO ME DEJA SABER POR FAVOR')).toBe(true);
    expect(esOfertaDeSuplidor('necesito algo para la platina')).toBe(false);
  });
});

describe('examen: pedir aclaración también vale donde se marca', () => {
  const ciguenal = CASOS_EXAMEN.find((c) => c.id === 'pieza-ciguenal');
  it('"¿De qué moto es el 110?" es aclaración y aprueba', () => {
    expect(esAclaracion('¿De qué moto es el 110?')).toBe(true);
    expect(calificarCaso(ciguenal, { decision: 'respondio', respuesta: '¿De qué moto es el 110?' }).ok).toBe(true);
  });
  it('una respuesta con precio no es aclaración; un caso sin la marca no la acepta', () => {
    expect(esAclaracion('Tengo el cigüeñal a RD$ 2,500. ¿Te interesa?')).toBe(false);
    const banda = CASOS_EXAMEN.find((c) => c.id === 'pieza-banda-cg150');
    expect(calificarCaso(banda, { decision: 'respondio', respuesta: '¿De qué moto es?' }).ok).toBe(false);
  });
});
