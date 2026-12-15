const H=3600000;
const BOOL=['consentimiento','excluido','compra','respuesta','pendiente','humano','duplicado'];
const NUM=['precioMs','ultimoClienteMs'];
const PERMITIDOS=new Set([...BOOL,...NUM]);
export const MENSAJE='¡Saludos! Le escribimos por la cotización que le compartimos. Si tiene alguna duda, estamos a la orden para ayudarle. Si prefiere no recibir más mensajes, solo díganos.';
const no=motivo=>({ok:false,motivo});
const esMs=v=>Number.isSafeInteger(v)&&v>0;
export function decidirSeguimiento(c,ahoraMs){
  let d;
  try{
    if(c===null||typeof c!=='object'||Array.isArray(c))return no('datos_invalidos');
    const p=Object.getPrototypeOf(c);
    if(p!==Object.prototype&&p!==null)return no('datos_invalidos');
    const k=Reflect.ownKeys(c);
    if(k.some(x=>!PERMITIDOS.has(x)))return no('campos_no_permitidos');
    d={};
    for(const x of k){
      const s=Object.getOwnPropertyDescriptor(c,x);
      if(!s||!('value' in s))return no('datos_invalidos');
      d[x]=s.value;
    }
  }catch{return no('datos_invalidos');}
  if(!esMs(ahoraMs))return no('reloj_invalido');
  for(const b of BOOL)if(typeof d[b]!=='boolean')return no('datos_faltantes');
  for(const n of NUM)if(!esMs(d[n]))return no('datos_faltantes');
  if(d.precioMs>ahoraMs||d.ultimoClienteMs>ahoraMs)return no('contradictorio');
  if(d.ultimoClienteMs>d.precioMs&&!d.respuesta)return no('contradictorio');
  if(!d.consentimiento)return no('sin_consentimiento');
  for(const b of ['excluido','compra','respuesta','pendiente','humano','duplicado'])if(d[b])return no(b);
  if(ahoraMs-d.precioMs<18*H)return no('antes_de_18h');
  const gap=ahoraMs-d.ultimoClienteMs;
  if(gap<0||gap>=24*H)return no('fuera_ventana_24h');
  const h=new Date(ahoraMs-4*H).getUTCHours();
  if(!Number.isFinite(h))return no('reloj_invalido');
  if(h<9||h>=18)return no('fuera_horario');
  return{ok:true,motivo:'apto'};
}

/** Solo la llamada que recibe la reserva exclusiva puede tocar el proveedor.
 * Un timeout no demuestra un fallo de entrega. Nunca reintentar a ciegas. */
export async function procesarSeguimiento(c, deps) {
  const decision = decidirSeguimiento(c.datos, deps.ahora());
  if (!decision.ok || !deps.activo) return decision.motivo;
  const reserva = await deps.reservar(c);
  if (!reserva) return 'descartado';
  let resultado;
  try {
    resultado = await deps.enviar({
      conversationId: reserva.conversacion, accountId: reserva.cuenta,
      texto: MENSAJE, idMensaje: reserva.id,
    });
  } catch {
    return 'incierto';
  }
  const externo = resultado?.body?.data?.messageId;
  if (!resultado?.ok || resultado.body?.success === false || !externo) return 'incierto';
  await deps.confirmar(reserva.id, String(externo), MENSAJE);
  return 'enviado';
}
