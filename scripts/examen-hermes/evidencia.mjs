import {confundeCaja,faltaPieza,varianteSinEvidencia} from '../../supabase/functions/_shared/validacionComercial.mjs';

export function revisarIdentificacion(datos,casos,variantes=false) {
  if (!esDinamico(datos)) throw Error('Se necesitan resultados dinámicos');
  return datos.map(x => {
    if(!x.dec.enviar)return x;
    const pregunta=casos[x.i].p;
    const motivo=confundeCaja(pregunta,x.respuesta,piezasDe(x,casos))
      ? 'aclarar si busca caja completa o reparación'
      : faltaPieza({pregunta,borrador:x.respuesta}) ? 'confirmar la pieza antes de cotizar por modelo'
      : variantes ? varianteSinEvidencia({pregunta,borrador:x.respuesta},piezasDe(x,casos)) : '';
    return motivo ? {...x,retenida:true,dec:{enviar:false,intencion:'otro',motivo:'Revisión local: '+motivo}} : x;
  });
}

export function esDinamico(filas, revision = false) {
  if (!filas.some(x => x.evidencia !== undefined)) return false;
  if (revision) throw Error('La revisión histórica solo admite candidatos fijos');
  if (!filas.every(x => Array.isArray(x.evidencia) &&
    x.evidencia.every(h => Array.isArray(h?.piezas)))) throw Error('Lote con evidencia incompleta');
  return true;
}

export function piezasDe(x, casos) {
  return x.evidencia?.flatMap(h => h.piezas) ?? casos[x.i].piezas;
}
