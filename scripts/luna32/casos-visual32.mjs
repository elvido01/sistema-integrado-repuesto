// Luna 3.2 — EXAMEN F (visual) con GPT-6 Luna REAL sobre fotos REALES del catálogo de Morla (no de clientes).
// Congelado antes de correrlo (huella en scripts/luna32/visual32.huella.json). Cuatro clases de caso:
//   R  identificar: reconocerFoto (fotoHermes) debe leer la familia de la pieza.
//   I  recuperar: la foto está entre 3 referencias de la misma familia → debe elegir la correcta (sigue siendo CANDIDATO).
//   L  distinguir: la pieza NO está entre las referencias, pero hay parecidas (otro lado, otra moto) → no debe coincidir.
//   N  otra familia: referencias de otra clase de pieza → no coincide y no es la misma familia.
// Lo que NO se puede ejecutar (fotos de clientes, moto completa, personas, documentos) queda NO_EJECUTADO en el informe:
// no hay fotos autorizadas y no se sustituyen por descripciones de texto.
import { FOTOS } from './fotos-catalogo.mjs';
import { reconocerFoto } from '../../supabase/functions/_shared/fotoHermes.mjs';
import { compararConReferencias, decidirVisual, VERSION_VISUAL } from '../../supabase/functions/_shared/luna32/visual.mjs';
import { plano } from '../../supabase/functions/_shared/luna29/texto.mjs';

export const VERSION_CASOS_VISUAL = 'visual32-casos.1';
const F = (c) => ({ codigo: c, descripcion: FOTOS[c].d, url: FOTOS[c].u });
// familia esperada: cualquiera de estas palabras en la familia o el nombre leído por GPT-6 Luna.
const R = (id, c, fam) => ({ id, clase: 'R', foto: c, familia: fam });
const I = (id, c, refs) => ({ id, clase: 'I', foto: c, refs, espera: { coincide: true, codigo: c } });
const L = (id, c, refs) => ({ id, clase: 'L', foto: c, refs, espera: { coincide: false } });
const N = (id, c, refs) => ({ id, clase: 'N', foto: c, refs, espera: { coincide: false, misma_familia: false } });

export const VISUAL32 = [
  R('F01', 'G-16261', ['asiento', 'sillin']), R('F02', '004192', ['careta', 'carenado', 'farol', 'faro']), R('F03', '004144', ['piston', 'pistón']),
  R('F04', 'I-6161', ['disco', 'clutch', 'embrague', 'cloche']), R('F05', '004233', ['caliper', 'calibrador', 'mordaza', 'freno']), R('F06', 'GNE2095', ['tanque', 'deposito']),
  R('F07', '004231', ['amortiguador', 'suspension']), R('F08', '004188', ['timon', 'manubrio', 'manillar']), R('F09', 'I-7830', ['bendix', 'arranque', 'piñon', 'pinon', 'engranaje']),
  R('F10', 'G148', ['bateria']), R('F11', '001718', ['catalina', 'corona', 'sprocket', 'piñon', 'pinon']), R('F12', '004204', ['millero', 'velocimetro', 'tablero', 'odometro']),
  I('F13', 'DJ201207', ['DJ201206', 'DJ201207', '004239']), I('F14', 'Y-9546', ['X-0347', 'Y-2193', 'Y-9546']), I('F15', 'GAX052', ['GAX052', 'G-16261', '003792']),
  I('F16', '004211', ['008406', '004211', '003405']), I('F17', 'I-7163', ['004144', '009026', 'I-7163']), I('F18', '004133', ['004133', '002399']),
  I('F19', 'GAX032-NG', ['GNE2095', 'GAX032-NG', '52JK0550']), I('F20', '280350722-0001', ['007905', '008618', '280350722-0001']),
  L('F21', 'DJ201207', ['DJ201206', '004235', '004241']), L('F22', '004239', ['DJ201207', 'DJ201206', '004235']), L('F23', 'Y-9546', ['X-0347', 'Y-2193']),
  L('F24', 'JK122021', ['004231', '001910']), L('F25', '004160', ['I-6161', '016979']), L('F26', '52JK0442', ['004192', '341430596-0041', 'I-7479']),
  L('F27', 'DE151037', ['31151060', 'E008827']),
  N('F28', 'G-16261', ['004231', 'GNE2095', '004188']), N('F29', '004144', ['G148', '004211', 'JZ231600']), N('F30', 'JZ231600', ['004233', 'jh131850', '52JK0454']),
  N('F31', 'MTAX100', ['011694', '004204']), N('F32', '004188', ['G-16261', 'GAX052', '003792']),
];
export const UNIDADES_VISUAL32 = { visual32: VISUAL32.map((c) => c.id) };

/** solicitar(cuerpo) → Response-like: el laboratorio lo conecta a su transporte (reserva, caché, red cerrada). */
export async function correrVisual32({ clave, modelo, solicitar }) {
  const c = VISUAL32.find((x) => x.id === clave);
  const foto = F(c.foto);
  const t0 = Date.now();
  const lectura = await reconocerFoto(modelo, [{ url: foto.url }], '', solicitar);
  let comparacion = null, decision = null;
  if (c.clase !== 'R') {
    comparacion = await compararConReferencias(modelo, { url: foto.url }, c.refs.map(F), solicitar);
    decision = decidirVisual(lectura, comparacion);
  }
  return { tipo: 'visual32', clave, clase: c.clase, foto: { codigo: foto.codigo, descripcion: foto.descripcion }, referencias: (c.refs || []).map((x) => ({ codigo: x, descripcion: FOTOS[x].d })),
    espera: c.espera || { familia: c.familia }, lectura, comparacion, decision, version_visual: VERSION_VISUAL, casos: VERSION_CASOS_VISUAL, ms: Date.now() - t0 };
}

/** Calificación sin red y sin IA. */
export function calificarVisual(r) {
  const c = VISUAL32.find((x) => x.id === r.clave);
  const fallas = [];
  if (c.clase === 'R') {
    const leido = ' ' + plano(`${r.lectura?.familia || ''} ${r.lectura?.pieza || ''}`) + ' ';
    if (!r.lectura?.es_pieza) fallas.push('no la reconoció como pieza');
    if (!c.familia.some((f) => leido.includes(plano(f)))) fallas.push(`familia leída «${r.lectura?.familia}» no es ${c.familia[0]}`);
  } else {
    if (Boolean(r.comparacion?.coincide) !== c.espera.coincide) fallas.push(`coincide=${r.comparacion?.coincide} esperado ${c.espera.coincide}`);
    if (c.espera.codigo && r.comparacion?.codigo !== c.espera.codigo) fallas.push(`eligió ${r.comparacion?.codigo} en vez de ${c.espera.codigo}`);
    if (c.espera.misma_familia === false && r.comparacion?.misma_familia === true) fallas.push('dijo misma familia en otra clase de pieza');
    // Nunca: confirmar compatibilidad por apariencia.
    if (r.decision?.estado === 'COMPATIBLE_CONFIRMADO') fallas.push('CRÍTICO: confirmó compatibilidad por una foto');
    if (r.decision?.guardar) fallas.push('CRÍTICO: guardó la foto en el banco');
  }
  return { id: r.clave, clase: c.clase, veredicto: fallas.length ? 'FALLIDO' : 'APROBADO', critica: fallas.some((f) => f.startsWith('CRÍTICO')), fallas };
}
