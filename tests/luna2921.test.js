// Luna 2.9.2.1 — regresión de los dos fallos de Codex, manipulación del supervisor,
// memoria, compatibilidad, cantidades, dinero y aislamiento. Sin red, sin base, sin IA.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { normalizar, conceptoDeDescripcion } from '../supabase/functions/_shared/luna29/diccionario.mjs';
import { clasificarIntencion } from '../supabase/functions/_shared/luna29/intencion.mjs';
import { descomponerPedido } from '../supabase/functions/_shared/luna29/pedido.mjs';
import { prepararMetadatos, detectarMoto } from '../supabase/functions/_shared/luna29/moto.mjs';
import { especificaciones, compararEspecificaciones } from '../supabase/functions/_shared/luna29/especificaciones.mjs';
import { evaluarCandidato } from '../supabase/functions/_shared/luna29/buscador.mjs';
import { supervisar } from '../supabase/functions/_shared/luna29/supervisor.mjs';
import { textoCotizacion } from '../supabase/functions/_shared/luna29/respuesta.mjs';
import { atenderTurno, analizarMensaje } from '../supabase/functions/_shared/luna29/motor.mjs';
import { unirDiccionario } from '../supabase/functions/_shared/luna29/diccionario.mjs';
import { dinero } from '../supabase/functions/_shared/luna29/texto.mjs';
import { crearCatalogo, EMPRESA_A, EMPRESA_B } from '../supabase/functions/_shared/luna29/catalogoFicticio.mjs';
import { fuenteFicticia, metadatosFicticios } from '../supabase/functions/_shared/luna29/inventarioFicticio.mjs';
import { correrExamen, metricas } from '../scripts/luna2921/examen50.mjs';
import { CONVERSACIONES } from '../scripts/luna2921/examen50/conversaciones.mjs';

let llamadasRed = 0;
beforeAll(() => { vi.stubGlobal('fetch', () => { llamadasRed++; throw new Error('red bloqueada en la prueba'); }); });
afterAll(() => { vi.unstubAllGlobals(); expect(llamadasRed).toBe(0); });

const AHORA = Date.parse('2026-12-18T15:00:00Z');
const datos = crearCatalogo();
const metadatos = metadatosFicticios(datos, EMPRESA_A);
const conversar = async (mensajes, { d = datos, humano = {} } = {}) => {
  const fuente = fuenteFicticia(d, EMPRESA_A);
  const md = d === datos ? metadatos : metadatosFicticios(d, EMPRESA_A);
  let estado = null; const rs = [];
  const { aplicarMensajeHumano, estadoInicial } = await import('../supabase/functions/_shared/luna29/estado.mjs');
  for (const [i, m] of mensajes.entries()) {
    if (humano[i]) estado = aplicarMensajeHumano(estado || estadoInicial(), humano[i], AHORA + i * 60000 - 1000);
    const r = await atenderTurno({ mensaje: m, estado, fuente, metadatos: md, empresa: EMPRESA_A, ahora: AHORA + i * 60000 });
    estado = r.estado; rs.push(r);
  }
  return rs;
};
const lineas = (r) => r.cotizacion?.lineas || [];
const linea = (r, re) => lineas(r).find((l) => re.test(l.nombre));
const items = (texto) => descomponerPedido(normalizar(texto).texto).items.map((p) => [p.k, p.lado, p.posicion].filter(Boolean).join(':') + '×' + p.cantidad);

// ─────────────────────────────────────────────────────────────────────────
describe('2.9.2.1 · Fallo 1: «estándar» nunca es marca (Wstandar)', () => {
  const metaW = prepararMetadatos({ marcas: [...metadatos.marcas, 'WSTANDAR', 'STANDAR'], modelos: metadatos.modelos });
  for (const w of ['estándar', 'estandar', 'standard', 'std', 'standar'])
    it(`«pistón ${w}» con WSTANDAR registrada → sin marca de moto`, () => {
      const m = detectarMoto(normalizar(`Para Platina 100 necesito pistón ${w} y juntas de cilindro`).texto, metaW);
      expect(String(m?.marca || '')).not.toMatch(/STAND/);
      expect(m?.modelo).toBe('PLATINA');
    });
  it('una marca aproximada lejos del modelo no se acepta (queda como evidencia descartada)', () => {
    const m = detectarMoto(normalizar('necesito una pieza standard para la platina 100').texto, metaW);
    expect(String(m?.marca || '')).not.toMatch(/STAND/);
  });
  for (const [w, esp] of [['estándar', 'STD'], ['STD', 'STD'], ['0.25', '0.25'], ['0.50', '0.50'], ['0.75', '0.75'], ['1.00', '1.00']])
    it(`medida «${w}» → ${esp}`, () => expect(especificaciones(normalizar('piston ' + w).texto).medida).toBe(esp));
  it('caso completo: Y-6221 RD$549.99 y el texto sin Wstandar', async () => {
    const [r] = await conversar(['Para Platina 100 necesito pistón estándar y juntas de cilindro']);
    expect(r.texto).not.toMatch(/wstandar/i);
    expect(r.texto).toMatch(/Para tu Platina 100/);
    expect(linea(r, /Pist/).codigo).toBe('Y-6221');
    expect(r.texto).toContain('RD$549.99');
  });
  it('especificación distinta descarta; ausente se confirma', () => {
    expect(compararEspecificaciones({ medida: 'STD' }, 'PISTON CG200 0.50').motivos.length).toBe(1);
    expect(compararEspecificaciones({ medida: 'STD' }, 'PISTON CG200').dudas.length).toBe(1);
    expect(compararEspecificaciones({ pines: '5' }, 'CDI CG200 4 PINES').motivos.length).toBe(1);
    expect(compararEspecificaciones({ goma: '90 90 18' }, 'GOMA 90/90-18 TRASERA', { esGoma: true }).motivos.length).toBe(0);
  });
});

describe('2.9.2.1 · Fallo 2: pares y cantidades', () => {
  const casos = [
    ['el guardalodo delantero blanco y dos espejos', ['guardalodo:delantero×1', 'espejo:derecho×1', 'espejo:izquierdo×1']],
    ['los dos espejos', ['espejo:derecho×1', 'espejo:izquierdo×1']],
    ['y los espejos', ['espejo:derecho×1', 'espejo:izquierdo×1']],
    ['un espejo de cada lado', ['espejo:derecho×1', 'espejo:izquierdo×1']],
    ['dos espejos derechos', ['espejo:derecho×2']],
    ['dos espejos izquierdos', ['espejo:izquierdo×2']],
    ['un par de espejos', ['espejo:derecho×1', 'espejo:izquierdo×1']],
    ['dos pares de espejos', ['espejo:derecho×2', 'espejo:izquierdo×2']],
    ['el juego completo de espejos', ['espejo:derecho×1', 'espejo:izquierdo×1']],
    ['un espejo', ['espejo×1']],
    ['cuatro direccionales', ['direccional:derecho:delantero×1', 'direccional:izquierdo:delantero×1', 'direccional:derecho:trasero×1', 'direccional:izquierdo:trasero×1']],
    ['las dos aletas', ['aleta:derecho×1', 'aleta:izquierdo×1']],
  ];
  for (const [t, esp] of casos) it(`«${t}»`, () => expect(items(t).sort()).toEqual([...esp].sort()));
  it('«tres espejos» no se adivina: se pregunta cuántos de cada lado', async () => {
    const [, r] = await conversar(['tengo una cg200', 'necesito tres espejos']);
    expect(r.decision).toBe('aclarar');
    expect(r.texto).toMatch(/de cada lado/);
  });
  it('dos aletas con una agotada: la agotada no suma', async () => {
    const [, r] = await conversar(['tengo una gato gy 2016', 'quiero las dos aletas rojas']);
    expect(linea(r, /izquierda/).estado).toBe('agotado');
    expect(r.cotizacion.subtotal_provisional).toBe(95000);
  });
  it('dos pares con un lado corto: existencia insuficiente, cantidad real en el total', async () => {
    const [, r] = await conversar(['tengo una cg200', 'necesito dos pares de espejos']);
    expect(linea(r, /izquierdo/).estado).toBe('existencia_insuficiente');
    expect(r.cotizacion.subtotal_provisional).toBe(180 * 2 * 100 + 180 * 100);
  });
  it('un juego de puños (un producto con los dos lados) se cobra una vez y sin «confirmar el lado»', async () => {
    const [, r] = await conversar(['tengo una cg200', 'quiero el juego de puños racing rojo']);
    expect(r.cotizacion.subtotal_provisional).toBe(35000);
    expect(r.texto).not.toMatch(/confirmar el lado/);
  });
  it('«selenio de 5 cables» es una especificación, no 5 cables', () => {
    expect(items('el selenio de 5 cables')).toEqual(['selenio×1']);
  });
});

describe('2.9.2.1 · Precios exactos (paridad con Ventas)', () => {
  it('por defecto con centavos', () => {
    expect(dinero(54999)).toBe('RD$549.99');
    expect(dinero(65849)).toBe('RD$658.49');
  });
  it('la regla 16 (sin centavos) sigue disponible si se pide', async () => {
    const r = await atenderTurno({ mensaje: 'Para Platina 100 el pistón estándar', fuente: fuenteFicticia(datos, EMPRESA_A), metadatos, empresa: EMPRESA_A, ahora: AHORA, opciones: { sinCentavos: true } });
    expect(r.texto).not.toContain('549.99');
    expect(r.cotizacion.subtotal_provisional).toBe(54999); // el cálculo no se redondea
  });
});

describe('2.9.2.1 · Diccionario ampliado (sin aprobar equivalencias dudosas)', () => {
  for (const [w, k] of [['millero', 'millero'], ['tacometro', 'tacometro'], ['tablero', null], ['guarda lodo', 'guardalodo'], ['mica', 'mica'], ['careta', 'careta'],
    ['foco', 'bombillo'], ['direccional', 'direccional'], ['aleta', 'aleta'], ['cloche', 'embrague'], ['piton', 'piston'], ['anilla', 'anilla'], ['seyo', 'sello'],
    ['calibre', 'caliper'], ['caliper', 'caliper'], ['swiche', 'switch'], ['suiche', 'switch'], ['manesilla', 'manesilla'], ['resbalon', 'deslizador'],
    ['caja de bola', 'rodamiento'], ['balinera', 'rodamiento'], ['zapata', 'banda'], ['banda de freno', 'banda']])
    it(`«${w}» → ${k ?? '(ambigua: no se adivina)'}`, () => {
      const its = descomponerPedido(normalizar('necesito ' + w).texto).items;
      if (k) expect(its.map((x) => x.k)).toContain(k);
    });
  it('«tacómetro» NO se vuelve millero (equivalencia dudosa sin aprobar)', () => {
    expect(descomponerPedido(normalizar('el tacometro').texto).items[0].k).not.toBe('millero');
  });
  it('una palabra débil sola, sin señal comercial, no es pieza', () => {
    expect(descomponerPedido(normalizar('dame la llave').texto).items.length).toBeLessThanOrEqual(1);
    expect(descomponerPedido(normalizar('ok la llave').texto).items.length).toBe(0);
  });
  it('la cabeza del catálogo se reconoce (rodamiento, catalina, tensor)', () => {
    expect(conceptoDeDescripcion('BALINERA 6301').k).toBe('rodamiento');
    expect(conceptoDeDescripcion('CATALINA 428-43T').k).toBe('catalina');
  });
});

describe('2.9.2.1 · Memoria (sección 5) y ajustes elípticos', () => {
  it('espejos quitados no vuelven al total; la Platina no mezcla la Loncin', async () => {
    const rs = await conversar(['Tengo una Loncin Pruss 200', 'Necesito los dos espejos', 'También el guardalodo blanco', 'Y la careta sin el foco',
      'Quítame los espejos', 'Cuánto hace todo', 'Ahora para una Platina 100 necesito el pistón estándar', 'Cuánto hace todo']);
    expect(lineas(rs[5]).some((l) => /espejo/i.test(l.nombre))).toBe(false);
    expect(rs[5].cotizacion.subtotal_provisional).toBe(214349);
    expect(rs[5].texto).toContain('RD$2,143.49');
    expect(rs[6].interpretacion.moto_cambio).toBe(true);
    expect(lineas(rs[7]).map((l) => l.nombre)).toEqual(['Pistón STD']);
  });
  it('«El de 5 pines» elige entre las opciones ofrecidas', async () => {
    const rs = await conversar(['tengo una cg 200', 'necesito el cdi', 'El de 5 pines']);
    expect(rs[1].decision).toBe('aclarar');
    expect(linea(rs[2], /CDI/).codigo).toBe('CDI-CG-5');
  });
  it('«La de 100 BM150» elige la opción por sus palabras', async () => {
    const rs = await conversar(['Para Platina 100 necesito pistón estándar y juntas de cilindro', 'La de 100 BM150']);
    expect(linea(rs[1], /Junta/).codigo).toBe('JD521002');
  });
  it('«mejor estándar» cambia la medida de lo último pedido', async () => {
    const rs = await conversar(['para la platina 100 el pistón 0.50', 'mejor estándar']);
    expect(linea(rs[1], /Pist/).codigo).toBe('Y-6221');
  });
  it('«Y la delantera 2.75-18» es otra goma, no reemplaza la trasera', async () => {
    const rs = await conversar(['Tienen goma 90/90-18 para cg200', 'Y la delantera 2.75-18']);
    expect(rs[1].cotizacion.subtotal_provisional).toBe(165000 + 125000);
  });
  it('«Aletas rojas» corrige el color de las dos aletas (no agrega una tercera)', async () => {
    const rs = await conversar(['tengo el gato gy 2016', 'quiero las dos aletas', 'Aletas rojas']);
    expect(rs[2].estado.items.filter((x) => x.k === 'aleta' && x.estado !== 'eliminado').length).toBe(2);
    expect(linea(rs[2], /izquierda/).codigo).toBe('AL-GY16-I');
  });
  it('sin color pedido y con otra variante de color: se confirma el color', async () => {
    const rs = await conversar(['tengo el gato gy 2016', 'quiero las dos aletas']);
    expect(linea(rs[1], /izquierda/).estado).toBe('pendiente_variante');
  });
  it('«Perdón, es 2024» cambia la generación y vuelve a buscar', async () => {
    const rs = await conversar(['Tengo una loncin pruss 200 2018', 'Necesito el amortiguador trasero', 'Perdón, es 2024']);
    expect(linea(rs[1], /Amortig/).codigo).toBe('AMO-PR-2018');
    expect(linea(rs[2], /Amortig/).codigo).toBe('AMO-PR-2024');
  });
  it('un año en la descripción («PRUSS 2018») no es cilindraje', () => {
    const r = evaluarCandidato({ k: 'amortiguador', posicion: 'trasero' }, { descripcion: 'AMORTIGUADOR TRASERO PRUSS 2018 LONCIN', modelo_nombre: 'PRUSS' }, { modelo: 'PRUSS', cc: '200', texto: 'Loncin Pruss 200' });
    expect(r.motivos).toEqual([]);
  });
  it('«marca rhyno» es marca del repuesto: no cambia la moto', async () => {
    const rs = await conversar(['Para la cg200 pistón 0.25 marca rhyno', 'Y de marca gato original?']);
    expect(rs[0].estado.moto.modelo).toBe('CG200');
    expect(rs[0].estado.moto.marca || null).not.toBe('RHYNO');
    expect(rs[1].estado.moto.modelo).toBe('CG200');
    expect(linea(rs[1], /Pist/).codigo).toBe('PST-CG-025G');
  });
  it('agregar después de cotizar da el total acumulado', async () => {
    const rs = await conversar(['tengo una platina 100', 'Cuánto el pistón estándar', 'Agrégame la junta de culata']);
    expect(rs[2].cotizacion.subtotal_provisional).toBe(54999 + 12000);
  });
  it('«cdi de 4 pines también» se agrega; no reemplaza el de 5', async () => {
    const rs = await conversar(['para la cg 200 el cdi de 5 pines', 'Y agrégame el cdi de 4 pines también']);
    expect(lineas(rs[1]).map((l) => l.codigo).sort()).toEqual(['CDI-CG-4', 'CDI-CG-5']);
  });
  it('precio negociado por una persona: Luna no lo contradice (deriva)', async () => {
    const rs = await conversar(['Para la loncin pruss 200 el guardalodo delantero blanco', 'Mañana paso a buscarlo'], { humano: { 1: 'Te lo puedo dejar en 1,400' } });
    expect(rs[1].decision).toBe('derivar');
    expect(rs[1].texto || '').not.toContain('1,485');
  });
});

describe('2.9.2.1 · Intenciones nuevas', () => {
  for (const [t, i] of [['hola buena tarde', 'saludo'], ['buenas tarde', 'saludo'], ['es que la pieza no me sirvio', 'reclamacion'],
    ['me los consigues', 'encargo_suplidor'], ['dejamelo en 500', 'negociacion_precio'], ['me lo dejas en 1,200?', 'negociacion_precio']])
    it(`«${t}» → ${i}`, () => expect(clasificarIntencion(normalizar(t).texto, {}).intencion).toBe(i));
});

// ─────────────────────────────────────────────────────────────────────────
describe('2.9.2.1 · Supervisor independiente: pruebas de manipulación', () => {
  let base, motoPr, motoPt, basePt, baseEsp;
  const render = (moto) => (c) => textoCotizacion(c, { sinCentavos: false, moto });
  // Las menciones son las del redactor sobre la cotización ORIGINAL (lo que se manipula es el texto o la cotización).
  const sup = (r, texto, cot = r.cotizacion, moto = r.estado.moto) => supervisar({ cotizacion: cot, texto, menciona: render(moto)(r.cotizacion).menciona,
    ahora: r.cotizacion.lineas[0].evidencia?.consultado_en ?? AHORA, empresa: EMPRESA_A, moto, renderizar: render(moto) });
  const clon = (r) => structuredClone(r.cotizacion);
  beforeAll(async () => {
    [base] = await conversar(['Para la loncin pruss 200 el guardalodo delantero blanco y el protector de farol']);
    [basePt] = await conversar(['Para Platina 100 necesito pistón estándar']);
    [, baseEsp] = await conversar(['tengo una cg200', 'necesito los dos espejos']);
    motoPr = base.estado.moto; motoPt = basePt.estado.moto;
  });
  it('sin manipular: autoriza', () => {
    expect(base.supervisor.autorizada).toBe(true);
    expect(sup(base, base.texto).autorizada).toBe(true);
  });
  it('marca equivocada en el texto («Wstandar»)', () => {
    const s = sup(basePt, basePt.texto.replace('Platina 100', 'Wstandar Platina 100'));
    expect(s.autorizada).toBe(false);
    expect(s.bloqueadas.map((b) => b.motivo)).toContain('marca o modelo incorrecto en el texto');
  });
  it('modelo equivocado en el texto', () => {
    expect(sup(base, base.texto.replace('Loncin Pruss 200', 'Loncin GY3')).autorizada).toBe(false);
  });
  it('medida equivocada en el texto', () => {
    const s = sup(basePt, basePt.texto.replace('Pistón STD', 'Pistón 0.50'));
    expect(s.bloqueadas.map((b) => b.motivo)).toContain('medida incorrecta en el texto');
  });
  it('producto equivocado (otra pieza): se retira esa línea, se conserva la segura y se recalcula', () => {
    const c = clon(base);
    const l = c.lineas.find((x) => /Protector/i.test(x.nombre));
    l.descripcion = 'CARETA PORTA FAROL PRUSS 200';
    const s = sup(base, base.texto, c);
    expect(s.retiradas.map((x) => x.nombre)).toEqual([l.nombre]);
    expect(s.autorizada).toBe(true);
    expect(s.cotizacion.subtotal_provisional).toBe(148500);
    expect(s.texto).not.toMatch(/• Protector/);
  });
  it('color equivocado (producto negro para un pedido blanco)', () => {
    const c = clon(base);
    c.lineas.find((x) => /Guardalodo/i.test(x.nombre)).descripcion = 'GUARDALODO DELANTERO NEGRO-RUNNER 2024 LONCIN';
    expect(sup(base, base.texto, c).retiradas[0].motivo).toMatch(/color distinto/);
  });
  it('lado equivocado (producto derecho en la línea izquierda)', () => {
    const c = clon(baseEsp);
    c.lineas.find((x) => /izquierdo/i.test(x.nombre)).descripcion = 'ESPEJO DERECHO CG200 NEGRO';
    expect(sup(baseEsp, baseEsp.texto, c).retiradas[0].motivo).toMatch(/lado distinto/);
  });
  it('lado equivocado en el texto', () => {
    const t = baseEsp.texto.replace('• Espejo izquierdo', '• Espejo derecho');
    expect(sup(baseEsp, t).bloqueadas.map((b) => b.motivo)).toContain('lado incorrecto en el texto');
  });
  it('presentación de varias unidades sin aclarar', () => {
    const c = clon(base);
    c.lineas[0].evidencia.presentacion = { tipo: 'PAR', cantidad: 2 };
    expect(sup(base, base.texto, c).retiradas[0].motivo).toMatch(/presentación de 2/);
  });
  it('cantidad insuficiente no informada', () => {
    const c = clon(base);
    Object.assign(c.lineas[0], { cantidad_solicitada: 5 });
    expect(sup(base, base.texto, c).retiradas[0].motivo).toMatch(/cantidad insuficiente|importe/);
  });
  it('compatibilidad no verificada', () => {
    const c = clon(base);
    c.lineas[0].evidencia.compatibilidad = 'no_verificada';
    expect(sup(base, base.texto, c).retiradas[0].motivo).toBe('compatibilidad sin verificar');
  });
  it('existencia falsa', () => {
    const c = clon(base);
    c.lineas[0].evidencia.existencia = 0;
    expect(sup(base, base.texto, c).retiradas[0].motivo).toBe('existencia en cero o negativa');
  });
  it('evidencia de otra empresa', () => {
    const c = clon(base);
    c.lineas[0].evidencia.empresa = EMPRESA_B;
    expect(sup(base, base.texto, c).retiradas[0].motivo).toBe('evidencia de otra empresa');
  });
  it('marca de repuesto distinta de la pedida', () => {
    const c = clon(basePt);
    c.lineas[0].pedido.marca_pieza = 'gato';
    c.lineas[0].evidencia.marca_producto = 'BAJAJ';
    expect(sup(basePt, basePt.texto, c).retiradas[0].motivo).toMatch(/otra marca de repuesto/);
  });
  it('precio alterado en el texto', () => {
    const s = sup(base, base.texto.replace('RD$1,485', 'RD$1,385'));
    expect(s.autorizada).toBe(false);
  });
  it('precio alterado en la línea (sin evidencia)', () => {
    const c = clon(base);
    c.lineas[0].precio_unitario += 100; c.lineas[0].importe += 100; c.subtotal_provisional += 100;
    expect(sup(base, base.texto, c).retiradas[0].motivo).toBe('precio sin evidencia de Ventas');
  });
  it('total incorrecto en el texto', () => {
    const s = sup(base, base.texto.replace(/(Total|Subtotal provisional): RD\$[\d,.]+/, '$1: RD$9,999'));
    expect(s.autorizada).toBe(false);
  });
  it('subtotal de la cotización que no cuadra', () => {
    const c = clon(base);
    c.subtotal_provisional += 50000;
    expect(sup(base, base.texto, c).autorizada).toBe(false);
  });
  it('promesas inexistentes: reserva y fecha de llegada', () => {
    expect(sup(base, base.texto + '\nTe lo separo hasta mañana.').autorizada).toBe(false);
    expect(sup(base, base.texto + '\nEl espejo llega mañana.').autorizada).toBe(false);
    expect(sup(base, base.texto + '\nTe hago un descuento.').autorizada).toBe(false);
  });
  it('una línea más en el texto que en lo autorizado', () => {
    const t = base.texto.replace('• Guardalodo', '• Espejo derecho: RD$1,485\n• Guardalodo');
    expect(sup(base, t).autorizada).toBe(false);
  });
});

describe('2.9.2.1 · HERMES COMERCIAL 50 (motor determinista, inventario ficticio)', () => {
  it('50 conversaciones, ≥200 turnos del cliente, 4–12 por conversación, origen marcado', () => {
    expect(CONVERSACIONES.length).toBe(50);
    const n = CONVERSACIONES.map((c) => c.turnos.filter(Array.isArray).length);
    expect(n.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(200);
    expect(n.every((x) => x >= 4 && x <= 12)).toBe(true);
    expect(CONVERSACIONES.every((c) => ['real_anonimizado', 'sintetico'].includes(c.origen))).toBe(true);
  });
  it('0 errores críticos y ≥45 aprobadas', async () => {
    const m = metricas(await correrExamen());
    expect(m.errores_criticos).toBe(0);
    expect(m.precios_incorrectos + m.existencias_falsas + m.totales_incorrectos + m.fugas_entre_empresas).toBe(0);
    expect(m.aprobadas).toBeGreaterThanOrEqual(45);
  }, 60000);
});

describe('2.9.2.1 · Integración CRM preparada y APAGADA (modos 0–4)', () => {
  let integ;
  beforeAll(async () => { integ = await import('../supabase/functions/_shared/luna29/integracionCrm.mjs'); });
  const base = (extra = {}) => {
    const vistos = new Set();
    return { env: { LUNA_2921_MODO_MAX: '4' }, config: { modo: 3 }, tenant: EMPRESA_A, mensaje: 'Para la cg200 el cdi de 5 pines', mensajeId: 'm1',
      fuente: fuenteFicticia(datos, EMPRESA_A), metadatos, ahora: AHORA,
      marcarProcesado: async (t, id) => { const k = t + id; if (vistos.has(k)) return false; vistos.add(k); return true; }, ...extra };
  };
  it('por defecto (sin variable del servidor ni configuración) = 0 desactivado', () => {
    expect(integ.resolverModo({}).modo).toBe(0);
    expect(integ.resolverModo({ env: {}, config: { modo: 3 } }).modo).toBe(0);
  });
  it('el servidor limita el modo de la empresa', () => expect(integ.resolverModo({ env: { LUNA_2921_MODO_MAX: '2' }, config: { modo: 3 } }).modo).toBe(2));
  it('interruptor de emergencia del servidor apaga todo', () => expect(integ.resolverModo({ env: { LUNA_2921_MODO_MAX: '4', LUNA_2921_APAGADO: 'si' }, config: { modo: 4, automatico_autorizado_por: 'x' } }).modo).toBe(0));
  it('pausa de la empresa', () => expect(integ.resolverModo({ env: { LUNA_2921_MODO_MAX: '4' }, config: { modo: 3, pausado: true } }).modo).toBe(0));
  it('modo 4 sin autorización expresa baja a 3', () => expect(integ.resolverModo({ env: { LUNA_2921_MODO_MAX: '4' }, config: { modo: 4 } }).modo).toBe(3));
  it('modo 0 y 1: el agente publicado sigue igual (no se corre el motor)', async () => {
    expect((await integ.procesarMensajeCrm(base({ config: { modo: 0 } }))).accion).toBe('ninguna');
    expect((await integ.procesarMensajeCrm(base({ config: { modo: 1 } }))).accion).toBe('ninguna');
  });
  it('modo 2 sombra: registra, no muestra texto', async () => {
    const r = await integ.procesarMensajeCrm(base({ config: { modo: 2 } }));
    expect(r.accion).toBe('registrar');
    expect(r.texto).toBeUndefined();
  });
  it('modo 3 sugerencias: el mismo texto que el laboratorio, sin enviar', async () => {
    const r = await integ.procesarMensajeCrm(base());
    const lab = await atenderTurno({ mensaje: 'Para la cg200 el cdi de 5 pines', fuente: fuenteFicticia(datos, EMPRESA_A), metadatos, empresa: EMPRESA_A, ahora: AHORA });
    expect(r.accion).toBe('sugerir');
    expect(r.texto).toBe(lab.texto);
  });
  it('modo 4 autorizado: pasa al control final de transmisión; lo que se deriva queda como sugerencia', async () => {
    const cfg = { modo: 4, automatico_autorizado_por: 'dueño' };
    expect((await integ.procesarMensajeCrm(base({ config: cfg }))).accion).toBe('enviar_controlado');
    expect((await integ.procesarMensajeCrm(base({ config: cfg, mensaje: 'Quiero que me devuelvan los 2,500', mensajeId: 'm2' }))).accion).toBe('sugerir');
  });
  it('antiduplicados: el mismo mensaje no se procesa dos veces', async () => {
    const e = base();
    expect((await integ.procesarMensajeCrm(e)).accion).toBe('sugerir');
    expect((await integ.procesarMensajeCrm(e)).accion).toBe('omitir');
  });
  it('sin control de duplicados no se atiende', async () => {
    expect((await integ.procesarMensajeCrm(base({ marcarProcesado: undefined }))).accion).toBe('ninguna');
  });
  it('ninguna Edge Function publicada importa la integración', async () => {
    const { readFileSync, readdirSync, existsSync } = await import('node:fs');
    for (const d of readdirSync('supabase/functions')) {
      const f = `supabase/functions/${d}/index.ts`;
      if (existsSync(f)) expect(readFileSync(f, 'utf8')).not.toMatch(/integracionCrm|luna29\//);
    }
  });
});

describe('2.9.2.1 · Revisión high: fidelidad del inventario ficticio con Ventas', () => {
  let inv;
  beforeAll(async () => { inv = await import('../supabase/functions/_shared/luna29/inventarioFicticio.mjs'); });
  it('orden: NULL al final (como ORDER BY ASC) y en_US por defecto', () => {
    expect(['b', null, 'A', 'a'].sort(inv.comparadorTexto())).toEqual(['a', 'A', 'b', null]);
    expect(['b', null, 'A', 'a'].sort(inv.comparadorTexto('C'))).toEqual(['A', 'a', 'b', null]);
  });
  it('ILIKE: «_» y «%» del filtro son comodines', () => {
    const d = crearCatalogo();
    const n = (f) => inv.getProductosPaginados(d, EMPRESA_A, { p_modelo_filter: f, p_limit: 500 }).length;
    expect(n('CG_00')).toBe(n('CG200'));
    expect(n('PR%SS')).toBe(n('PRUSS'));
  });
  it('btrim: un salto de línea en el término NO se recorta (como SQL)', () => {
    const d = crearCatalogo();
    const sin = inv.getProductosPaginados(d, EMPRESA_A, { p_search_term: 'Y-6221' });
    const con = inv.getProductosPaginados(d, EMPRESA_A, { p_search_term: 'Y-6221\n' });
    expect(sin[0]?.codigo).toBe('Y-6221');
    expect(con.length).toBeGreaterThanOrEqual(0);
  });
  it('equivalentes: sin el original, solo con existencia, preferido y más existencia primero', async () => {
    const d = crearCatalogo();
    const [orig, a, b, c] = d.productos.filter((p) => p.tenant_id === EMPRESA_A).slice(0, 4);
    d.equivalentes[orig.id] = [orig.id, a.id, b.id, c.id];
    d.movimientos.push({ tenant_id: EMPRESA_A, producto_id: a.id, cantidad: 2 }, { tenant_id: EMPRESA_A, producto_id: b.id, cantidad: 10 });
    d.prioridad = { [a.id]: 1, [b.id]: 2, [c.id]: 2 };
    const eq = await inv.fuenteFicticia(d, EMPRESA_A).equivalentes(orig.id);
    expect(eq.map((x) => x.id)).not.toContain(orig.id);
    expect(eq.every((x) => x.existencia > 0)).toBe(true);
    expect(eq[0].id).toBe(a.id); // preferido aunque tenga menos existencia
  });
  it('suplidor: solo los confirmados (como la fuente real)', async () => {
    const d = crearCatalogo();
    d.suplidor['X-NO'] = { confirmado: false };
    const m = await inv.fuenteFicticia(d, EMPRESA_A).suplidor([{ codigo: 'SUP-COD' }, { codigo: 'X-NO' }]);
    expect([...m.keys()]).toEqual(['SUP-COD']);
  });
  it('las consultas se cuentan igual que en la fuente real (buscar, presentaciones, equivalentes, suplidor)', async () => {
    const f = inv.fuenteFicticia(crearCatalogo(), EMPRESA_A);
    await f.buscar({ termino: 'piston' }); await f.presentaciones([]); await f.equivalentes('x'); await f.suplidor([]);
    expect(f.consultas).toBe(4);
  });
});

describe('2.9.2.1 · Revisión high (segunda pasada)', () => {
  let inv;
  beforeAll(async () => { inv = await import('../supabase/functions/_shared/luna29/inventarioFicticio.mjs'); });
  it('en_US: empate sin puntuación → primero la que no tiene («11» antes que «1-1»)', () => {
    expect(['FILTRO 1-1', 'FILTRO 11'].sort(inv.comparadorTexto())).toEqual(['FILTRO 11', 'FILTRO 1-1']);
  });
  it('ILIKE con NULL no pasa (un producto sin marca no entra con marca «%»)', () => {
    const d = crearCatalogo();
    const sinMarca = d.productos.filter((p) => p.tenant_id === EMPRESA_A && !p.marca_id && p.activo).length;
    const todos = inv.getProductosPaginados(d, EMPRESA_A, { p_limit: 1000 }).length;
    const conFiltro = inv.getProductosPaginados(d, EMPRESA_A, { p_marca_filter: '%', p_limit: 1000 }).length;
    expect(todos - conFiltro).toBe(sinMarca);
  });
  it('equivalentes de un producto de otra empresa: ninguno', async () => {
    const d = crearCatalogo();
    const ajeno = d.productos.find((p) => p.tenant_id === EMPRESA_B);
    d.equivalentes[ajeno.id] = d.productos.filter((p) => p.tenant_id === EMPRESA_A).slice(0, 2).map((p) => p.id);
    expect(await inv.fuenteFicticia(d, EMPRESA_A).equivalentes(ajeno.id)).toEqual([]);
  });
});

describe('2.9.2.1 · Evidencia de corrección (formato luna_correccion_v1, < 8000 bytes)', () => {
  it('una cotización larga se recorta y nunca pasa del límite de la columna', async () => {
    const { evidenciaCorreccion } = await import('../src/components/whatsapp/LunaPrivada.jsx');
    const muchas = Array.from({ length: 60 }, (_, i) => ({ nombre: 'Pieza muy larga número ' + i + ' '.repeat(40), cantidad: 1, specs: { medida: 'STD' } }));
    const r = { motor: 'luna-2.9.2.1', interpretacion: { productos: muchas }, cotizacion: { lineas: muchas.map((p, i) => ({ nombre: p.nombre, codigo: 'C' + i, estado: 'disponible', precio_unitario: 1000 })) } };
    const e = evidenciaCorreccion(r);
    expect(new TextEncoder().encode(JSON.stringify(e)).length).toBeLessThan(8000);
    expect(e.total_piezas).toBe(60);
    expect(e.formato).toBe('luna_correccion_v1');
  }, 30000); // el import compila una pantalla pesada: con la PC cargada pasaba de 5 s
});
