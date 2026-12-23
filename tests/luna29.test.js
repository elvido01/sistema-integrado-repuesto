// Luna 2.9.1 + 2.9.2 — suite aislada del motor comercial.
// Sin red (fetch bloqueado), sin base, sin IA: inventario ficticio en memoria.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { normalizar, unirDiccionario, DICCIONARIO_BASE, conceptoDeDescripcion } from '../supabase/functions/_shared/luna29/diccionario.mjs';
import { clasificarIntencion, INTENCIONES, POLITICAS } from '../supabase/functions/_shared/luna29/intencion.mjs';
import { descomponerPedido } from '../supabase/functions/_shared/luna29/pedido.mjs';
import { prepararMetadatos, detectarMoto } from '../supabase/functions/_shared/luna29/moto.mjs';
import { estadoInicial, aplicarTurno, vigente } from '../supabase/functions/_shared/luna29/estado.mjs';
import { precioVenta, evaluarCandidato } from '../supabase/functions/_shared/luna29/buscador.mjs';
import { supervisar, montosDelTexto } from '../supabase/functions/_shared/luna29/supervisor.mjs';
import { textoCotizacion } from '../supabase/functions/_shared/luna29/respuesta.mjs';
import { atenderTurno } from '../supabase/functions/_shared/luna29/motor.mjs';
import { dinero, aCentavos } from '../supabase/functions/_shared/luna29/texto.mjs';
import { crearCatalogo, EMPRESA_A, EMPRESA_B } from '../supabase/functions/_shared/luna29/catalogoFicticio.mjs';
import { fuenteFicticia, metadatosFicticios, getProductosPaginados } from '../supabase/functions/_shared/luna29/inventarioFicticio.mjs';
import { CASOS, correrCaso, verificarCaso, AHORA } from '../scripts/luna2912/correr-casos.mjs';

let llamadasRed = 0;
beforeAll(() => { vi.stubGlobal('fetch', () => { llamadasRed++; throw new Error('red bloqueada en la prueba'); }); });
afterAll(() => { vi.unstubAllGlobals(); expect(llamadasRed).toBe(0); });

const datos = crearCatalogo();
const fuente = () => fuenteFicticia(datos, EMPRESA_A);
const metadatos = metadatosFicticios(datos, EMPRESA_A);
const meta = prepararMetadatos(metadatos);
const turno = (mensaje, extra = {}) => atenderTurno({ mensaje, fuente: fuente(), metadatos, empresa: EMPRESA_A, ahora: AHORA, opciones: { sinCentavos: false }, ...extra });
const conversar = async (mensajes, extra = {}) => {
  let estado = null, r = null;
  for (const [i, m] of mensajes.entries()) { r = await atenderTurno({ mensaje: m, estado, fuente: extra.fuente || fuente(), metadatos, empresa: EMPRESA_A, ahora: AHORA + i * 60000, opciones: { sinCentavos: false } }); estado = r.estado; }
  return r;
};

// ─────────────────────────────────────────────────────────────────────────
describe('A. Diccionario dominicano y normalización', () => {
  const casos = [
    ['loncing 200 pru', /loncin/], ['el guarda lodo', /guardalodo/], ['el guarda barro de alante', /guardalodo/],
    ['el swiche de luz', /switch/], ['el suiche', /switch/], ['la platina cien', /platina 100/],
  ];
  for (const [entra, sale] of casos) it(`«${entra}» → ${sale}`, () => expect(normalizar(entra).texto).toMatch(sale));
  it('los términos ambiguos se anotan como «posible» y NO se reemplazan', () => {
    for (const w of ['piton', 'calibre', 'seyo', 'mica', 'millero', 'foco', 'anilla']) {
      const r = normalizar('el ' + w + ' de la moto');
      const e = r.traza.find((x) => x.de.replace(/ó/g, 'o') === w || x.de === w);
      expect(e, w).toBeTruthy();
      expect(e.aplicado).toBe(false);
      expect(e.ambiguo).toBe(true);
      expect(r.texto).toContain(w);
    }
  });
  it('cada entrada tiene confianza, fuente y estado', () => {
    for (const e of DICCIONARIO_BASE) {
      expect(e.confianza).toBeGreaterThan(0); expect(e.confianza).toBeLessThanOrEqual(1);
      expect(e.fuente).toBe('base'); expect(e.estado).toBe('aprobada');
    }
  });
  it('la empresa puede agregar y desactivar entradas; solo cuentan las aprobadas', () => {
    const d = unirDiccionario([
      { expresion: 'bicho', interpretacion: 'pruss', ambito: 'modelo', estado: 'aprobada', confianza: 0.9 },
      { expresion: 'loncing', interpretacion: 'loncin', ambito: 'marca', estado: 'aprobada', activo: false },
      { expresion: 'chivo', interpretacion: 'pruss', ambito: 'modelo', estado: 'propuesta', confianza: 0.9 },
    ]);
    expect(normalizar('la bicho 200', d).texto).toContain('pruss');
    expect(normalizar('la chivo 200', d).texto).not.toContain('pruss');
    expect(normalizar('loncing', d).texto).toContain('loncin'); // la base sigue
  });
  it('lee qué pieza es una descripción del catálogo (núcleo más largo)', () => {
    expect(conceptoDeDescripcion('FAROL DIRECCIONAL TRASERO DERECHO').k).toBe('direccional');
    expect(conceptoDeDescripcion('FAROL DELANTERO LX200').k).toBe('farol');
    expect(conceptoDeDescripcion('CABLE MILLERO PRUSS').k).toBe('cable');
    expect(conceptoDeDescripcion('JUEGO DE ANILLAS PLATINA').k).toBe('anilla');
    expect(conceptoDeDescripcion('CARETA PORTA FAROL PRUSS').k).toBe('careta');
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('B. Intenciones y políticas', () => {
  const ejemplos = {
    saludo: 'Buenas tardes hermano', consulta_precio: 'Cuánto cuesta el pistón de la platina',
    consulta_disponibilidad: 'Tienen la careta de la pruss?', solicitud_cotizacion: 'Quiero cotizar unas piezas',
    varias_piezas: 'el guardalodo y la careta de la pruss', identificacion_pieza: 'el millero de la pruss',
    solicitud_foto: 'mándame una foto de esa careta', compatibilidad: 'le sirve a la platina 125?',
    ubicacion: 'dónde están ubicados?', horario: 'a qué hora abren mañana?', envio: 'hacen envío a Santiago?',
    solicitud_llamada: 'Llámame', confirmacion_compra: 'me lo llevo', confirmacion_retiro: 'Mañana paso a buscar eso',
    reserva: 'sepáramelo por favor', negociacion_precio: 'me lo dejas en 1,200?', solicitud_descuento: 'hay descuento?',
    pedido_pendiente: 'ya llegó lo que pedí?', encargo_suplidor: 'me lo consigues?', reclamacion: 'la pieza salió mala',
    garantia: 'eso tiene garantía?', devolucion: 'quiero hacer una devolución', solicitud_dinero: 'Quiero que me entreguen los 2,500 de la factura.',
    consulta_factura: 'me mandas la factura con comprobante?', administrativo: 'hay vacante de empleo?',
    personal: 'jajaja el video de ayer', entre_empleados: 'ya cerré la caja', para_propietario: 'quiero hablar con el dueño',
    agradecimiento: 'Gracias hermano', despedida: 'hasta luego',
  };
  for (const [esperada, texto] of Object.entries(ejemplos)) {
    it(`«${texto}» → ${esperada}`, () => expect(clasificarIntencion(normalizar(texto).texto).intencion).toBe(esperada));
  }
  it('todas las intenciones tienen política', () => { for (const i of INTENCIONES) expect(POLITICAS[i], i).toBeTruthy(); });
  it('ninguna intención no comercial permite preguntar la moto', () => {
    for (const i of ['solicitud_llamada', 'confirmacion_retiro', 'solicitud_dinero', 'agradecimiento', 'despedida', 'reclamacion', 'devolucion', 'saludo'])
      expect(POLITICAS[i].moto, i).toBe(false);
  });
  it('lo económico manda sobre las piezas (mezcla venta + reclamo)', () => {
    const r = clasificarIntencion(normalizar('la careta salió mala y también quiero el guardalodo').texto);
    expect(r.intencion).toBe('reclamacion');
    expect(r.secundarias.length).toBeGreaterThan(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('C. Descomposición de pedidos', () => {
  const leer = (t) => descomponerPedido(normalizar(t).texto);
  it('caso real Loncin: 6 artículos con sus dimensiones', () => {
    const { items } = leer('El guarda lodo de alante blanco la careta sin el foco y la parte de atrás la mica derecha de atrás los dos espejos y el pedal de los frenos de atrás');
    expect(items.map((i) => i.nombre)).toEqual(['Guardalodo delantero blanco', 'Careta sin foco', 'Mica trasera derecha', 'Espejo derecho', 'Espejo izquierdo', 'Pedal de freno trasero']);
  });
  it('variante real «el pedal lo dos frenos de atrás» es UN pedal trasero', () => {
    const { items } = leer('los dos espejos y el pedal lo dos frenos de atrás');
    expect(items.map((i) => i.nombre)).toEqual(['Espejo derecho', 'Espejo izquierdo', 'Pedal de freno trasero']);
  });
  it('«la parte de atrás» no le pone posición a la pieza anterior ni a los espejos', () => {
    const { items } = leer('la careta y la parte de atrás los dos espejos');
    expect(items[0].posicion).toBeNull();
    expect(items.every((i) => i.k !== 'espejo' || i.posicion === null)).toBe(true);
  });
  it('lista sin comas de un mecánico (Platina): complementos «de»', () => {
    const { items } = leer('Cadenita Tensor de Cadenita Junta de tapa de volanta Anilla STD Junta de cilindro Junta de culata Sello válvula Las dos válvulas');
    expect(items.map((i) => i.nombre)).toEqual(['Cadenita', 'Tensor de cadenita', 'Junta de tapa volanta', 'Anillas STD', 'Junta de cilindro', 'Junta de culata', 'Sello de valvula', 'Válvula']);
    expect(items.at(-1).cantidad).toBe(2);
  });
  it('las comas separan piezas', () => {
    expect(leer('pistón estándar, anillas, juntas, sellos, tanque').items.map((i) => i.k)).toEqual(['piston', 'anilla', 'junta', 'sello', 'tanque']);
  });
  it('«ambas aletas rojas» → derecha e izquierda, rojas', () => {
    const { items } = leer('el tanque plastico y ambas aletas rojas');
    expect(items.map((i) => i.nombre)).toEqual(['Tanque de plastico', 'Aleta derecha roja', 'Aleta izquierda roja']);
  });
  it('cantidades: «2 pistones», «las dos válvulas», «un par de bujías»', () => {
    expect(leer('2 pistones').items[0].cantidad).toBe(2);
    expect(leer('las dos valvulas').items[0].cantidad).toBe(2);
    expect(leer('un par de bujias').items[0].cantidad).toBe(2);
  });
  it('«sin el foco» y «con todo y base» son modificadores, no piezas', () => {
    expect(leer('la careta sin el foco').items).toHaveLength(1);
    const it2 = leer('la manecilla con todo y base').items;
    expect(it2).toHaveLength(1); expect(it2[0].con).toEqual(['base']);
  });
  it('operaciones: quitar, solo un lado, color, total, conservar', () => {
    expect(leer('Entonces quítame las franjas').operaciones).toContainEqual({ tipo: 'quitar', k: 'franja' });
    expect(leer('la derecha solamente').operaciones).toContainEqual({ tipo: 'solo_lado', lado: 'derecho' });
    expect(leer('La quiero negra').operaciones).toContainEqual({ tipo: 'color', color: 'negro' });
    expect(leer('Dame el precio de todo junto').operaciones).toContainEqual({ tipo: 'total' });
    expect(leer('Déjame solo las otras piezas').operaciones).toContainEqual({ tipo: 'conservar_otros' });
  });
  it('«switch de luz» toma «luz» como complemento; «de la pruss» no', () => {
    const p = descomponerPedido(normalizar('el swiche de luz de la pruss').texto, { palabrasMoto: new Set(['pruss']) });
    expect(p.items[0].complemento).toBe('luz');
    const q = descomponerPedido(normalizar('el swiche de la pruss').texto, { palabrasMoto: new Set(['pruss']) });
    expect(q.items[0].complemento).toBe('');
  });
  it('«las piezas del cloche» es un pedido vago (se aclara)', () => {
    expect(leer('y las piezas del cloche').items[0].vago).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('D. Moto y memoria contextual', () => {
  it('reconoce la moto con las marcas y modelos de la empresa (sin lista fija)', () => {
    expect(detectarMoto(normalizar('loncing 200 pru').texto, meta)).toMatchObject({ marca: 'LONCIN', modelo: 'PRUSS', cc: '200', estado: 'probable' });
    expect(detectarMoto('la cg 250', meta)).toMatchObject({ modelo: 'CG250', cc: '250' });
    expect(detectarMoto('una platina 100', meta)).toMatchObject({ modelo: 'PLATINA', cc: '100' });
    expect(detectarMoto('el mecanico me dio el numero', meta)).toBeNull();
  });
  it('funciona con una marca y modelo que no existen en Morla (universal)', () => {
    const m = prepararMetadatos({ marcas: ['ZONGSHEN'], modelos: ['ZS150', 'RX3'] });
    expect(detectarMoto('para mi zongshen zs150', m)).toMatchObject({ marca: 'ZONGSHEN', modelo: 'ZS150' });
    expect(detectarMoto('la rx3 2022', m)).toMatchObject({ modelo: 'RX3', anio: '2022' });
  });
  it('los nombres de pieza que están en la tabla de modelos no son motos', () => {
    expect(detectarMoto('la careta', meta)).toBeNull();
  });
  it('Platina 100 → pistón → juntas: conserva la moto', async () => {
    const r = await conversar(['Tengo una Platina 100', 'Necesito el pistón', 'También las juntas']);
    expect(r.estado.moto.modelo).toBe('PLATINA');
    expect(r.estado.items.every((i) => i.moto_id === r.estado.moto.id)).toBe(true);
    expect(r.texto || '').not.toMatch(/de qu[eé] moto/i);
  });
  it('cambio a CG 200: la cadena no se atribuye a la Platina', async () => {
    const r = await conversar(['Tengo una Platina 100', 'Necesito el pistón', 'Ahora para una CG 200 necesito la cadena']);
    const cadena = r.estado.items.find((i) => i.k === 'cadena');
    const piston = r.estado.items.find((i) => i.k === 'piston');
    expect(cadena.moto_id).not.toBe(piston.moto_id);
    expect(r.estado.motos.map((m) => m.modelo)).toContain('PLATINA');
    expect(r.cotizacion.lineas.map((l) => l.k)).toEqual(['cadena']);
  });
  it('piezas pedidas antes de decir la moto quedan para esa moto', async () => {
    const r = await conversar(['necesito el guardalodo de alante blanco', 'es una loncin pruss 200']);
    expect(r.cotizacion.lineas[0].codigo).toBe('340310548-0081');
  });
  it('contradicción de color: manda el último mensaje y queda anotado', () => {
    let e = aplicarTurno(estadoInicial(), { pedido: { items: [{ k: 'careta', nombre: 'Careta negra', color: 'negro', cantidad: 1, sin: [], con: [], terminos_extra: [] }], operaciones: [] } }, 1);
    e = aplicarTurno(e, { pedido: { items: [], operaciones: [{ tipo: 'color', color: 'blanco' }] } }, 2);
    expect(e.items[0].color).toBe('blanco');
    expect(e.cambios.some((c) => c.tipo === 'color' && c.de === 'negro' && c.a === 'blanco')).toBe(true);
  });
  it('un precio guardado vence a los 10 minutos (hay que volver a consultar)', () => {
    expect(vigente({ consultado_en: 0 }, 9 * 60000)).toBe(true);
    expect(vigente({ consultado_en: 0 }, 11 * 60000)).toBe(false);
  });
  it('el motor no modifica el estado que recibe', async () => {
    const r1 = await turno('el guardalodo de alante blanco de la pruss 200');
    const copia = JSON.stringify(r1.estado);
    await atenderTurno({ mensaje: 'y los dos espejos', estado: r1.estado, fuente: fuente(), metadatos, empresa: EMPRESA_A, ahora: AHORA + 60000 });
    expect(JSON.stringify(r1.estado)).toBe(copia);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('E. Casos comerciales obligatorios (20)', () => {
  for (const caso of CASOS) {
    it(`${caso.id} · ${caso.titulo}`, async () => {
      const r = await correrCaso(caso, { fuente: fuente(), metadatos, empresa: EMPRESA_A });
      expect(verificarCaso(caso, r)).toEqual([]);
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────
describe('F. Inventario, precios y fallas', () => {
  it('agotado ≠ no encontrado', async () => {
    const r = await turno('los dos espejos y el pedal de freno trasero de la loncin pruss 200');
    const est = Object.fromEntries(r.cotizacion.lineas.map((l) => [l.nombre, l.estado]));
    expect(est['Espejo derecho']).toBe('agotado');
    expect(est['Pedal de freno trasero']).toBe('no_encontrado');
    expect(r.texto).toMatch(/agotad/); expect(r.texto).toMatch(/no lo encontré/);
  });
  it('existencia negativa se trata como cero y no entra al total', async () => {
    const r = await turno('el bombillo de stop de la cg200');
    const l = r.cotizacion.lineas[0];
    expect(l.evidencia?.existencia_negativa ?? true).toBeTruthy();
    expect(l.en_provisional).toBe(false);
  });
  it('precio nulo → registrado sin precio válido', async () => {
    const r = await turno('el estribo delantero negro de la cg200');
    expect(r.cotizacion.lineas[0].estado).toBe('sin_precio_valido');
    expect(r.texto).not.toMatch(/RD\$/);
  });
  it('precio cero → registrado sin precio válido', async () => {
    const r = await turno('la parrilla de la cg200');
    expect(r.cotizacion.lineas[0].estado).toBe('sin_precio_valido');
  });
  it('varias presentaciones: usa la que afecta la factura (como Ventas)', async () => {
    const r = await turno('la bujia de la cg200');
    expect(r.cotizacion.lineas[0].precio_unitario).toBe(12000);
    expect(precioVenta({ presentaciones: [{ precio1: 1100 }, { precio1: 120 }] }).origen).toBe('varias_presentaciones');
  });
  it('agotado con equivalente del grupo: ofrece el equivalente con existencia', async () => {
    const r = await turno('el filtro de aceite de la cg200');
    const l = r.cotizacion.lineas[0];
    expect(l.codigo).toBe('FIL-EQ'); expect(l.equivalente_de).toBe('FIL-AG');
  });
  it('código de suplidor y referencia OEM encuentran el producto (nivel 1)', async () => {
    const a = await turno('tienes el código SUP-77812?');
    const b = await turno('referencia 43251-KTE-901');
    expect(a.cotizacion?.lineas[0]?.codigo ?? a.busquedas?.[0]?.elegido?.codigo).toBe('OEM-01');
    expect(b.cotizacion?.lineas[0]?.codigo ?? b.busquedas?.[0]?.elegido?.codigo).toBe('OEM-01');
  });
  it('suplidor confirmado solo se menciona con respaldo', async () => {
    const r = await turno('el mofle de la cg200');
    expect(r.cotizacion.lineas[0].estado).toBe('disponible_suplidor');
    expect(r.supervisor.autorizada).toBe(true);
  });
  it('nunca usa productos de otra empresa (aunque sean más baratos)', async () => {
    const r = await turno('el guardalodo de alante blanco, los dos espejos y el pedal de freno trasero de la loncin pruss 200');
    for (const l of r.cotizacion.lineas) if (l.evidencia) expect(l.evidencia.empresa).toBe(EMPRESA_A);
    expect(r.cotizacion.lineas.find((l) => l.k === 'guardalodo').precio_unitario).toBe(148500);
    expect(r.texto).not.toMatch(/RD\$999|RD\$200\b|RD\$300\b/);
    expect(getProductosPaginados(datos, EMPRESA_B, { p_search_term: 'guardalodo' }).every((f) => f.precio === 999)).toBe(true);
  });
  it('productos inactivos no aparecen', async () => {
    const r = await turno('el guardalodo de alante blanco de la loncin pruss 200');
    expect(r.busquedas[0].niveles.flatMap((n) => n.aceptados || [])).not.toContain('INACT-01');
  });
  it('búsqueda ambigua sin moto: pregunta específica (no la genérica de siempre)', async () => {
    const r = await turno('cuánto cuesta el pistón?');
    expect(r.decision).toBe('aclarar');
    expect(r.texto).toMatch(/Para qué moto es el pistón/);
    expect(r.texto).not.toMatch(/Platina 125/);
  });
  it('error de conexión: no inventa, deriva o deja pendiente', async () => {
    const f = fuenteFicticia(datos, EMPRESA_A, { fallos: { conexion: () => true } });
    const r = await turno('el guardalodo de alante blanco de la loncin pruss 200', { fuente: f });
    expect(r.texto || '').not.toMatch(/RD\$/);
    expect(r.busquedas[0].niveles.some((n) => n.error)).toBe(true);
  });
  it('tiempo de espera agotado: igual que un error', async () => {
    const f = fuenteFicticia(datos, EMPRESA_A, { fallos: { tiempo: () => true } });
    const r = await turno('la careta de la loncin pruss 200', { fuente: f });
    expect(r.texto || '').not.toMatch(/RD\$/);
  });
  it('respuesta incompleta (sin precio ni existencia): no cotiza', async () => {
    const f = fuenteFicticia(datos, EMPRESA_A, { fallos: { incompleta: () => true } });
    const r = await turno('el guardalodo de alante blanco de la loncin pruss 200', { fuente: f });
    expect(r.cotizacion.subtotal_provisional).toBe(0);
    expect(r.texto || '').not.toMatch(/RD\$/);
  });
  it('cambio de precio antes de responder: se cotiza el precio nuevo', async () => {
    const d = crearCatalogo();
    let n = 0;
    const f = fuenteFicticia(d, EMPRESA_A, { alConsultar: ({ termino }) => {
      if (termino === '340310548-0081' && ++n === 1) d.presentaciones.filter((p) => d.productos.find((x) => x.codigo === '340310548-0081' && x.id === p.producto_id)).forEach((p) => { p.precio1 = 1600; });
    } });
    const r = await atenderTurno({ mensaje: 'el guardalodo de alante blanco de la loncin pruss 200', fuente: f, metadatos, empresa: EMPRESA_A, ahora: AHORA, opciones: { sinCentavos: false } });
    expect(r.cotizacion.lineas[0].precio_unitario).toBe(160000);
    expect(r.cambios_detectados?.length).toBe(1);
    expect(r.texto).toContain('RD$1,600');
  });
  it('cambio de inventario antes de responder: si se agotó, sale del total', async () => {
    const d = crearCatalogo();
    const f = fuenteFicticia(d, EMPRESA_A, { alConsultar: ({ termino }) => {
      if (termino === '340310548-0081') { const p = d.productos.find((x) => x.codigo === '340310548-0081' && x.tenant_id === EMPRESA_A); d.movimientos.push({ tenant_id: EMPRESA_A, producto_id: p.id, cantidad: -1 }); }
    } });
    const r = await atenderTurno({ mensaje: 'el guardalodo de alante blanco de la loncin pruss 200', fuente: f, metadatos, empresa: EMPRESA_A, ahora: AHORA, opciones: { sinCentavos: false } });
    expect(r.cotizacion.lineas[0].estado).toBe('agotado');
    expect(r.texto).not.toMatch(/RD\$1,485/);
  });
  it('mensaje duplicado: no se contesta dos veces', async () => {
    const r1 = await turno('el guardalodo de alante blanco de la loncin pruss 200');
    const r2 = await atenderTurno({ mensaje: 'el guardalodo de alante blanco de la loncin pruss 200', estado: r1.estado, fuente: fuente(), metadatos, empresa: EMPRESA_A, ahora: AHORA + 30000 });
    expect(r2.decision).toBe('omitir');
  });
  it('peticiones simultáneas sobre el mismo estado: misma versión de partida, el segundo guardado se detecta', async () => {
    const r1 = await turno('el guardalodo de alante blanco de la loncin pruss 200');
    const [a, b] = await Promise.all([
      atenderTurno({ mensaje: 'y la careta', estado: r1.estado, fuente: fuente(), metadatos, empresa: EMPRESA_A, ahora: AHORA + 60000 }),
      atenderTurno({ mensaje: 'y los dos espejos', estado: r1.estado, fuente: fuente(), metadatos, empresa: EMPRESA_A, ahora: AHORA + 60000 }),
    ]);
    expect(a.estado.version).toBe(r1.estado.version + 1);
    expect(b.estado.version).toBe(a.estado.version); // el que guarde segundo choca con la versión (sql luna29_guardar_estado)
  });
  it('pieza eliminada de la solicitud no vuelve a cotizarse', async () => {
    const r = await conversar(['el millero, el protector de farol y las franjas de la pruss 200', 'quítame las franjas']);
    expect(r.cotizacion.lineas.map((l) => l.k)).not.toContain('franja');
  });
  it('venta + reclamación en el mismo mensaje: deriva, sin cotizar', async () => {
    const r = await turno('el guardalodo que me vendieron salió malo, y también quiero la careta de la pruss');
    expect(r.decision).toBe('derivar');
    expect(r.texto || '').not.toMatch(/RD\$/);
    expect(r.rendimiento.consultas).toBe(0);
  });
  it('dinero en centavos: 1,485.00 + 658.49 = 2,143.49 exacto', () => {
    expect(aCentavos(1485) + aCentavos(658.49)).toBe(214349);
    expect(dinero(214349)).toBe('RD$2,143.49');
    expect(dinero(214349, { sinCentavos: true })).toBe('RD$2,143');
    expect(aCentavos(0.1) + aCentavos(0.2)).toBe(30);
  });
  it('evaluar: guardalodo negro ≠ blanco; delantera ≠ trasera; derecho ≠ izquierdo', () => {
    const it0 = { k: 'guardalodo', posicion: 'delantero', color: 'blanco', sin: [], con: [] };
    expect(evaluarCandidato(it0, { descripcion: 'GUARDALODO DELANTERO NEGRO PRUSS' }, null).motivos.join()).toMatch(/color/);
    expect(evaluarCandidato({ k: 'direccional', posicion: 'trasero', lado: 'derecho', sin: [], con: [] }, { descripcion: 'FAROL DIRECCIONAL DELANTERO DERECHO' }, null).motivos.join()).toMatch(/posición/);
    expect(evaluarCandidato({ k: 'espejo', lado: 'derecho', sin: [], con: [] }, { descripcion: 'ESPEJO IZQUIERDO PRUSS' }, null).motivos.join()).toMatch(/lado/);
    expect(evaluarCandidato({ k: 'pedal_freno', sin: [], con: [] }, { descripcion: 'MANESILLA DE FRENO DELANTERO' }, null).aceptado).toBe(false);
    expect(evaluarCandidato({ k: 'careta', sin: ['foco'], con: [] }, { descripcion: 'CARETA CON FOCO COMPLETA' }, null).aceptado).toBe(false);
  });
  it('real 18/12: «GOMITA PEDAL FRENO» y «PEDAL ENCENDIDO» no son el pedal de freno', async () => {
    const r = await turno('La palanca de freno de atras de la platina 100');
    const l = r.cotizacion.lineas[0];
    expect(l.codigo).toBe('PD-PT');
    const desc = r.busquedas[0].descartados.map((d) => d.codigo);
    expect(desc).toEqual(expect.arrayContaining(['GOM-PED', 'PED-ENC']));
  });
  it('real 18/12: «resbalón» se aclara antes de dar precios (y sin modelo no se verifica compatibilidad)', async () => {
    const r = await turno('Tienen el resbalon de la tauro 200');
    expect(r.texto).not.toMatch(/RD\$/);
    expect(r.texto).toMatch(/resbal/);
    const { evaluarCandidato: ev } = await import('../supabase/functions/_shared/luna29/buscador.mjs');
    expect(ev({ k: 'deslizador', sin: [], con: [] }, { descripcion: 'DESLIZADOR CADENITA NAVI 110 DIO 110' }, { marca: 'TAURO', cc: '200', texto: 'Tauro 200' }).compat).toBe('no_verificada');
  });
  it('real 18/12: cilindraje abreviado («PLAT 125») no es de una Platina 100', async () => {
    const r = await turno('la junta de la platina 100');
    const ops = (r.cotizacion.lineas[0].opciones || []).map((o) => o.codigo);
    expect(ops).not.toContain('JC-PL125');
  });
  it('Regla 16 (sin centavos) se respeta cuando está activa y el supervisor la acepta', async () => {
    const r = await atenderTurno({ mensaje: 'la careta de la loncin pruss 200', fuente: fuente(), metadatos, empresa: EMPRESA_A, ahora: AHORA, opciones: { sinCentavos: true } });
    expect(r.texto).toContain('RD$658');
    expect(r.texto).not.toContain('658.49');
    expect(r.supervisor.autorizada).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('G. Supervisor comercial (evidencia por producto)', () => {
  const base = async () => {
    const r = await turno('el guardalodo de alante blanco, la careta y los dos espejos de la loncin pruss 200');
    return { r, cot: r.cotizacion };
  };
  const sup = (cot, texto, extra = {}) => supervisar({ cotizacion: cot, texto, ahora: AHORA, empresa: EMPRESA_A, moto: { modelo: 'PRUSS' }, ...extra });
  it('autoriza el texto que generó el motor', async () => { const { r } = await base(); expect(r.supervisor.autorizada).toBe(true); });
  it('bloquea un precio inventado', async () => { const { cot } = await base(); expect(sup(cot, 'El guardalodo está en RD$1,200').autorizada).toBe(false); });
  it('bloquea un total incorrecto', async () => { const { cot } = await base(); expect(sup(cot, 'Total: RD$5,000').autorizada).toBe(false); });
  it('bloquea un total que incluye productos agotados', async () => {
    const { cot } = await base();
    const mal = structuredClone(cot);
    const esp = mal.lineas.find((l) => l.k === 'espejo');
    Object.assign(esp, { en_provisional: true, importe: esp.precio_unitario });
    mal.subtotal_provisional += esp.importe;
    const s = sup(mal, 'Subtotal: RD$' + (mal.subtotal_provisional / 100).toFixed(2));
    expect(s.retiradas.map((x) => x.nombre)).toContain(esp.nombre);
  });
  it('retira solo la línea insegura (otra empresa) y autoriza el resto con render', async () => {
    const { cot } = await base();
    const mal = structuredClone(cot);
    mal.lineas.find((l) => l.k === 'careta').evidencia.empresa = EMPRESA_B;
    const s = sup(mal, 'x', { renderizar: (c) => textoCotizacion(c, { sinCentavos: false }) });
    expect(s.autorizada).toBe(true);
    expect(s.retiradas).toHaveLength(1);
    expect(s.texto).not.toMatch(/658/);
    expect(s.texto).toMatch(/1,485/);
  });
  it('bloquea precios vencidos (reutilizar un precio histórico)', async () => {
    const { cot } = await base();
    const s = supervisar({ cotizacion: cot, texto: 'x', ahora: AHORA + 60 * 60000, empresa: EMPRESA_A, moto: { modelo: 'PRUSS' } });
    expect(s.autorizada).toBe(false);
    expect(s.bloqueadas.map((b) => b.motivo).join()).toMatch(/vencid/);
  });
  for (const [motivo, frase] of [['reserva', 'Te lo separo hasta mañana.'], ['descuento', 'Te hago un descuento.'], ['entrega', 'Te llega mañana.'],
    ['existencia revelada', 'Me quedan 3.'], ['suplidor sin respaldo', 'El suplidor lo tiene.'], ['gestión no registrada', 'Ya lo pedí.']]) {
    it(`bloquea: ${motivo}`, async () => { const { r, cot } = await base(); expect(sup(cot, r.texto + ' ' + frase).autorizada).toBe(false); });
  }
  it('lee montos con y sin centavos', () => {
    expect(montosDelTexto('RD$2,143.49 y RD$658').map((m) => m.centavos)).toEqual([214349, 65800]);
  });
  it('no baja los controles: una compatibilidad sin verificar no entra al total', async () => {
    const { cot } = await base();
    const mal = structuredClone(cot);
    mal.lineas.find((l) => l.k === 'guardalodo').evidencia.compatibilidad = 'no_verificada';
    const s = sup(mal, 'x', { renderizar: (c) => textoCotizacion(c, { sinCentavos: false }) });
    expect(s.retiradas.map((x) => x.motivo)).toContain('compatibilidad sin verificar');
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('H. Aislamiento y costo', () => {
  it('el motor no tiene forma de escribir: la fuente solo lee', () => {
    const f = fuente();
    expect(Object.keys(f).sort()).toEqual(['buscar', 'consultas', 'equivalentes', 'nombre', 'presentaciones', 'suplidor']);
  });
  it('cero llamadas de IA y costo cero en todos los casos', async () => {
    for (const c of CASOS) {
      const r = await correrCaso(c, { fuente: fuente(), metadatos, empresa: EMPRESA_A });
      expect(r.rendimiento.llamadas_ia).toBe(0);
      expect(r.rendimiento.costo_usd).toBe(0);
    }
  });
  it('presupuesto de búsqueda: nunca pasa del máximo por turno', async () => {
    const r = await turno('el guardalodo, la careta, la mica, los dos espejos, el pedal, el millero, el protector, las franjas, el caliper, el switch, la culata, la bateria y el tanque de la loncin pruss 200');
    expect(r.rendimiento.consultas).toBeLessThanOrEqual(40 + 13);
  });
  it('cada turno mide sus fases', async () => {
    const r = await turno('la careta de la loncin pruss 200');
    for (const k of ['interpretacion_ms', 'normalizacion_ms', 'busqueda_ms', 'validacion_ms', 'respuesta_ms', 'supervision_ms', 'total_ms', 'consultas']) expect(r.rendimiento[k], k).toBeTypeOf('number');
  });
  it('modalidad 3 apagada: sin la variable, sin configuración o con modo simulación no atiende', async () => {
    const { luna29Habilitado, turnoAgente } = await import('../supabase/functions/_shared/luna29/agente.mjs');
    const db = (modo, error = null) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: modo ? { modo } : null, error }) }) }) }) });
    expect((await luna29Habilitado({ env: {}, db: db('real'), tenant: EMPRESA_A })).activo).toBe(false);
    expect((await luna29Habilitado({ env: { LUNA_29_REAL: 'si' }, db: db(null, { message: 'no existe' }), tenant: EMPRESA_A })).activo).toBe(false);
    expect((await luna29Habilitado({ env: { LUNA_29_REAL: 'si' }, db: db('simulacion'), tenant: EMPRESA_A })).activo).toBe(false);
    expect(await turnoAgente({ env: {}, db: db('real'), tenant: EMPRESA_A, mensaje: 'hola' })).toBeNull();
  });
  it('el agente publicado no importa el motor 2.9 (comportamiento comercial sin cambios)', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('supabase/functions/hermes-sugerir/index.ts', 'utf8')).not.toMatch(/luna29/);
    // 2.9.2.4 (autorizado 21/12/2026): crm-agente entra al motor nuevo SOLO por el adaptador de producción,
    // que gobierna la base (luna_prod.config: anterior | sombra | controlado | activo).
    const agente = readFileSync('supabase/functions/crm-agente/index.ts', 'utf8');
    // 2.9.2.5 (autorizado 23/12/2026): más la capa de contexto/privacidad, determinista, que corre ANTES de los dos motores.
    expect([...agente.matchAll(/from '([^']*luna29[^']*)'/g)].map((m) => m[1])).toEqual(['../_shared/luna2924/produccion.mjs', '../_shared/luna2925/contexto.mjs']);
    expect(readFileSync('supabase/functions/_shared/luna2925/contexto.mjs', 'utf8')).not.toMatch(/fetch\(|openai|rpc\(/i);
  });
  it('ninguna prueba hizo llamadas de red', () => expect(llamadasRed).toBe(0));
});
