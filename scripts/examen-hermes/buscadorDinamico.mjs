const VACIAS=new Set(['de','del','la','las','el','los','un','una','unos','unas','y','o','u','a','al','en','con','para','por','que','me','mi','se','busco','quiero','necesito','hay','tienes','tienen','favor','moto','motos','ano']);
const FAMILIAS={llantas:'llanta',balatas:'balata',cascos:'casco',espejos:'espejo',filtros:'filtro',bujias:'bujia',cadenas:'cadena',faros:'faro',manijas:'manija',aceites:'aceite',rines:'rin',cables:'cable',pastillas:'pastilla',amortiguadores:'amortiguador'};
const esNumero=w=>/^\d+$/.test(w);

export function terminos(texto){
  if(typeof texto!=='string')return [];
  const s=texto.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/([a-z])(\d)/g,'$1 $2').replace(/(\d)([a-z])/g,'$1 $2')
    .replace(/[^a-z0-9]+/g,' ').trim();
  if(!s)return [];
  const out=s.split(' ').map(w=>Object.hasOwn(FAMILIAS,w)?FAMILIAS[w]:w).filter(w=>!VACIAS.has(w));
  return [...new Set(out)];
}

export function prepararIndice(filas){
  const indice=new Map();
  for(const f of filas){
    for(const w of terminos(f?.descripcion)){
      if(!indice.has(w))indice.set(w,[]);
      indice.get(w).push(f);
    }
  }
  return indice;
}

export function candidatos(texto,filas,indice){
  const t=terminos(texto);
  if(!t.length||t.every(esNumero)||!Array.isArray(filas))return [];
  const idx=indice??prepararIndice(filas);
  const listas=t.map(w=>idx.get(w)??[]).sort((a,b)=>a.length-b.length);
  const otras=listas.slice(1).map(l=>new Set(l));
  const codigo=texto.trim().toUpperCase();
  const exactas=filas.filter(f=>String(f?.codigo??'').toUpperCase()===codigo);
  return (exactas.length?exactas:listas[0].filter(f=>otras.every(s=>s.has(f))))
    .sort((a,b)=>Number(b.existencia>0)-Number(a.existencia>0)).slice(0,8);
}
