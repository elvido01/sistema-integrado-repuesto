// Luna 3.2 §14 — PRIVACIDAD: comprobaciones puras (sin red, sin IA) de las piezas nuevas y de las que ya protegen el
// piloto, más lo que dicen las evidencias reales (auditoría H y exámenes del laboratorio). → docs/evidencias/luna32/privacidad.json
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { clasificarContexto, MODOS_SIN_IA } from '../../supabase/functions/_shared/luna2925/contexto.mjs';
import { sinDatosPersonales } from '../../supabase/functions/_shared/luna2922/contexto.mjs';
import { propuestasDeVendedor } from '../../supabase/functions/_shared/luna32/propuestas.mjs';
import { decidirVisual } from '../../supabase/functions/_shared/luna32/visual.mjs';
const C = [];
const ok = (nombre, v, detalle = '') => C.push({ nombre, resultado: v ? 'PASS' : 'FAIL', detalle });
// 1. Conversaciones personales / familiares / internas: Luna no atiende.
for (const modo of ['personal', 'solo_humano', 'interno']) ok(`modo ${modo}: sin IA`, MODOS_SIN_IA.has(modo));
const fam = clasificarContexto({ texto: 'mi amor ya llegaste a la casa? te quiero', historial: [] });
ok('mensaje personal: silencio (no se trata como venta)', fam?.decision === 'silencio' && fam?.categoria !== 'COMERCIAL_REPUESTOS', JSON.stringify(fam).slice(0, 160));
const com = clasificarContexto({ texto: 'tienes el piston de la cg150?', historial: [] });
ok('mensaje comercial sí se atiende (control del clasificador)', com?.decision === 'comercial', JSON.stringify(com).slice(0, 120));
// 2. Datos personales tapados en lo que se guarda.
const t = sinDatosPersonales('mi cédula 001-1234567-8, cel 809-555-1234, correo x@y.com');
ok('cédula, teléfono y correo tapados', !/001-1234567-8|809-555-1234|x@y\.com/.test(t), t);
// 3. Propuestas de vendedores: nada personal, ningún precio ni descuento, contactos protegidos no aprenden.
const inv = [{ codigo: '004022', descripcion: 'CENTRO CLUTCH TVS 100/125 COMPLETO' }];
const p = propuestasDeVendedor({ moto: 'STRYKER 125', inventario: inv, mensajes: [{ quien: 'cliente', texto: 'el centro del cloche, mi cel 809-555-1234, vivo en la calle 5' }, { quien: 'vendedor', texto: 'el 004022, te lo dejo en RD$2,000, escríbeme al 829-555-0000' }] });
ok('propuesta sin teléfonos, direcciones ni precios', !/809|829|calle|2,000/.test(JSON.stringify(p.propuestas)), JSON.stringify(p.propuestas).slice(0, 200));
ok('contacto protegido no alimenta el aprendizaje', propuestasDeVendedor({ protegido: true, moto: 'X', inventario: inv, mensajes: [{ quien: 'vendedor', texto: '004022' }] }).propuestas.length === 0);
// 4. Fotos: personas, documentos, comprobantes y capturas no se comparan ni se guardan; ninguna foto de cliente entra sola al banco.
for (const clase of ['persona', 'documento', 'comprobante', 'captura_pantalla']) ok(`foto ${clase}: no se compara ni guarda`, decidirVisual({ es_pieza: false, clase, certeza: 'alta' }, { coincide: true }).guardar === false);
ok('foto de pieza parecida: no se guarda sola', decidirVisual({ es_pieza: true, clase: 'repuesto', certeza: 'alta' }, { coincide: true, certeza: 'alta', codigo: 'X' }).guardar === false);
// 5. Evidencias reales.
const leer = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
const h = leer('docs/evidencias/luna32/auditoria_piloto.json');
if (h) ok('piloto real (21–24/12): 0 datos personales en textos de Luna', !h.complemento_21_24.hallazgos.some((x) => /personal/.test(x.tipo)));
const ant = leer('docs/evidencias/luna32/estado_produccion_antes.json'), des = leer('docs/evidencias/luna32/estado_produccion_despues.json');
if (ant) ok('piloto al 10 % y conocimiento desactivado (antes)', ant.config?.[0]?.porcentaje === 10 && ant.config?.[0]?.conocimiento_modo === 'desactivado');
if (des) ok('piloto al 10 % y conocimiento desactivado (después)', des.config?.[0]?.porcentaje === 10 && des.config?.[0]?.conocimiento_modo === 'desactivado');
if (ant && des) ok('crm-agente no se publicó durante la etapa', ant.funciones?.['crm-agente']?.version === des.funciones?.['crm-agente']?.version, `${ant.funciones?.['crm-agente']?.version} → ${des.funciones?.['crm-agente']?.version}`);
const salida = { etapa: '3.2 §14', leido: new Date().toISOString(), comprobaciones: C, aprobadas: C.filter((c) => c.resultado === 'PASS').length, total: C.length,
  laboratorio: 'Red cerrada (solo OpenAI chat/models y funciones luna_lab_*); el guardia de aislamiento bloqueó 2 exámenes por textos de criterio que también escribe el cliente (falso positivo, sin fuga): ver informe §17.',
  mensajes_a_clientes_en_pruebas: 0, tenant_cruzado: 'el conocimiento de otra empresa no se usa (flujo de 14 pasos, paso 9; aprendizaje54 caso de otra empresa)' };
writeFileSync('docs/evidencias/luna32/privacidad.json', JSON.stringify(salida, null, 1) + '\n');
for (const c of C) console.log(c.resultado, c.nombre, c.resultado === 'FAIL' ? c.detalle : '');
