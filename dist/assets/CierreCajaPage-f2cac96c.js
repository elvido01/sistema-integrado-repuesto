import{V as vo,W as ho,aC as jo,r as g,aX as Pt,aY as Z,c1 as uo,s as $,j as t,H as _o,m as No,b0 as yo,bc as Ft,L as na,d as ra,bp as Eo,a6 as Co,I as Xa,a8 as ya,a9 as Ea,aa as Ca,ab as wa,ac as ca,k as Za,a5 as Lt,bw as wo,as as $o,e as To,bq as da,X as So,c2 as Do,c3 as Ao}from"./index-54e9f429.js";import{m as Oo,r as Ro,n as Mo}from"./devolucionEfectivo-6fca9242.js";import{P as Io,a as Po,b as Fo}from"./popover-01b1356c.js";import{C as Lo}from"./calendar-e790b8bb.js";import{T as qt,a as Vt,b as pa,c as q,d as kt,e as M,f as qo}from"./table-e19c478e.js";import{c as Gt}from"./AbrirCajaModal-464d08e3.js";import{C as Vo}from"./coins-c5ffb4f6.js";import{P as zt}from"./printer-8e8e9b6b.js";import"./index-f6b25ece.js";import"./index-ef43f29c.js";import"./chevron-left-0b57ed62.js";import"./lock-open-26c317a2.js";const Ht="id, numero, monto_pagado, fecha, created_at, origen, formas_pago, usuario_id, clientes(nombre)",ko=`${Ht}, caja_cajero_id, caja_asignada_at, caja_externo`,Ka=[{label:"2,000",value:2e3},{label:"1,000",value:1e3},{label:"500",value:500},{label:"200",value:200},{label:"100",value:100},{label:"50",value:50},{label:"25",value:25},{label:"20",value:20},{label:"10",value:10},{label:"5",value:5},{label:"1",value:1},{label:"Cent.",value:0},{label:"Tarjetas",value:0,tipo:"tarjeta"},{label:"Cheques",value:0,tipo:"cheque"},{label:"Tarjetas/Cheques",value:0,tipo:"tarjeta"},{label:"Dólares",value:0,tipo:"dolar"},{label:"Tasa del día",value:0,tipo:"tasa"},{label:"Otros",value:0,tipo:"otro"}],Go=new Set(["20","Cent.","Otros","Tarjetas","Cheques"]),$a=Ka.filter(m=>!Go.has(m.label)),Ta=(m,v)=>{const K=Number(v==null?void 0:v[m.label])||0;return m.tipo==="tasa"?0:m.tipo==="dolar"?K*(Number(v==null?void 0:v["Tasa del día"])||0):m.tipo?K:K*m.value},n=m=>new Intl.NumberFormat("es-DO",{style:"decimal",minimumFractionDigits:2,maximumFractionDigits:2}).format(m||0),j=m=>String(m??"").replace(/[&<>"']/g,v=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[v]),zo=m=>String((m==null?void 0:m.estado)||"").toUpperCase()!=="ANULADA",Ut=m=>zo(m)&&!/ - RECIBO$/i.test(String((m==null?void 0:m.forma_pago)||"")),Bt=m=>{const v=String((m==null?void 0:m.forma_pago)||"").toUpperCase(),K=String((m==null?void 0:m.tipo_pago)||"").toUpperCase(),E=String((m==null?void 0:m.notas)||"").toUpperCase();return v==="EFECTIVO"||E.includes("POS_MOVIL")||E.includes("POS MOVIL")||E.includes("MOVIL")||E.includes("MÓVIL")||K.includes("MOVIL")},oe=()=>{var ft;const{toast:m}=vo(),{user:v,profile:K,empresa:E,tenantId:C}=ho(),{closePanel:Sa,activePanel:ba}=jo(),[T,Jt]=g.useState(Pt()),[ma,Da]=g.useState(1),Aa=Math.max(1,parseInt(E==null?void 0:E.turnos_caja_dia,10)||1),sa=Aa<=1,[d,Wa]=g.useState(null),ia=T?Z(T):null;g.useEffect(()=>{if(ba!=="cierre-caja"||!ia)return;let o=!0;return Gt(ia).then(a=>{o&&Wa(a)}),()=>{o=!1}},[ba,C,ia]);const z=(d==null?void 0:d.modo)==="apertura",V=(d==null?void 0:d.modo)==="varias",[Oa,Ra]=g.useState(null),W=g.useMemo(()=>V?[...(d==null?void 0:d.abiertas)||[],...(d==null?void 0:d.recientes)||[]].filter(o=>(d==null?void 0:d.es_admin)||o.cajero_id===(v==null?void 0:v.id)):[],[V,d,v==null?void 0:v.id]),_=W.find(o=>o.apertura_id===Oa)||null;g.useEffect(()=>{if(!V){Ra(null);return}Ra(o=>{if(o&&W.some(p=>p.apertura_id===o))return o;const a=W.filter(p=>!p.cerrada);return(a.find(p=>p.cajero_id===(v==null?void 0:v.id))||a[0]||{}).apertura_id||null})},[V,W,v==null?void 0:v.id]);const Ma=!!d&&d.fecha===ia;g.useEffect(()=>{z&&Ma&&(d!=null&&d.turno)&&Da(d.turno)},[z,Ma,d==null?void 0:d.turno]);const at=g.useRef(0),[tt,Yt]=g.useState([]),[I,ot]=g.useState("ALL"),[fa,Ia]=g.useState(!1),[Qt,et]=g.useState({});g.useEffect(()=>{et({})},[T,I,Oa]);const[st,it]=g.useState(!1),[Pa,lt]=g.useState(!1),[Fa,Xt]=g.useState(!0),[nt,Zt]=g.useState([]),[xa,Kt]=g.useState(!1),[ga,Wt]=g.useState(null),[rt,ao]=g.useState(()=>localStorage.getItem("cierre_caja_paper")||""),to=o=>{ao(o),localStorage.setItem("cierre_caja_paper",o)},[i,oo]=g.useState(null),[aa,va]=g.useState($a.reduce((o,a)=>({...o,[a.label]:0}),{}));g.useEffect(()=>{(async()=>{const{data:a,error:r}=await $.from("perfiles").select("id, nombre_completo, email").order("nombre_completo");!r&&a&&(Yt(a),ot("ALL"))})()},[v]);const U=g.useCallback(async o=>{const a=!!o;if(!T&&!a)return;a||lt(!0);const r=!a&&(d==null?void 0:d.modo)==="varias"?_:null,p=o||(r?r.fecha:Z(T)),{desde:x,hasta:l}=uo(p),N=!a&&((d==null?void 0:d.modo)==="apertura"&&(d==null?void 0:d.fecha)===p||!!r),c=a?null:++at.current,y=r?r.desde||null:N&&d.desde||null,G=r?Number(r.fondo)||0:N&&Number(d.fondo)||0,la=(r==null?void 0:r.cajero_id)||null,ha=la||(I&&I!=="ALL"?I:null),Ga=(r==null?void 0:r.hasta)||null,P=e=>(!y||!!e&&new Date(e)>=new Date(y))&&(!Ga||!!e&&new Date(e)<new Date(Ga));let A=[],ja=[],ta=[],R=[],oa=[],H=[],J=[],Y=[],Q=[],O=[];try{let e=$.from("facturas").select("id, total, itbis, subtotal, descuento, forma_pago, tipo_pago, monto_recibido, cambio, fecha, created_at, notas, estado, retenido_no_cobrado").eq("tenant_id",C).gte("fecha",x).lte("fecha",l);ha&&(e=e.eq("usuario_id",ha));const{data:s,error:f}=await e;f?console.warn("Error cargando ventas:",f.message):A=(s||[]).filter(Ut);let b=$.from("facturas").select("id, total, itbis, subtotal, descuento, forma_pago, tipo_pago, monto_recibido, cambio, fecha, created_at, notas, estado, retenido_no_cobrado").eq("tenant_id",C).gte("created_at",x).lte("created_at",l);ha&&(b=b.eq("usuario_id",ha));const{data:S,error:h}=await b;if(h)console.warn("Error cargando ventas moviles:",h.message);else{const F=new Set(A.map(u=>u.id)),D=(S||[]).filter(Ut).filter(u=>Bt(u)&&!F.has(u.id));A=[...A,...D]}}catch(e){console.warn("Exception cargando ventas:",e)}try{const{data:e,error:s}=await $.from("devoluciones").select("total_devolucion, efectivo_devuelto, created_at, usuario_id, facturas!inner(forma_pago, tipo_pago, total, retenido_no_cobrado)").eq("tenant_id",C).eq("fecha_devolucion",p);s?console.warn("Error cargando devoluciones:",s.message):ta=e||[]}catch(e){console.warn("Exception cargando devoluciones:",e)}try{const{data:e,error:s}=await $.from("recibos_ingreso").select(ko).eq("tenant_id",C).eq("anulado",!1).eq("fecha",p);if(s){console.warn("Error cargando recibos por fecha:",s.message);const{data:f,error:b}=await $.from("recibos_ingreso").select(Ht).eq("tenant_id",C).eq("anulado",!1).gte("created_at",x).lte("created_at",l);b?console.warn("Error cargando recibos por created_at:",b.message):R=f||[]}else R=e||[];if(r||(d==null?void 0:d.modo)==="varias"){const{data:f,error:b}=await $.from("recibos_ingreso").select("id, fecha, monto_pagado, formas_pago").eq("tenant_id",C).eq("anulado",!1).eq("caja_pendiente",!0).order("fecha",{ascending:!0}).limit(200);b?console.warn("Error cargando recibos sin caja:",b.message):ja=f||[]}console.log(`Recibos encontrados para ${p}:`,R.length,R)}catch(e){console.warn("Exception cargando recibos:",e)}try{const{data:e,error:s}=await $.from("pagos_suplidores").select("monto_pagado, formas_pago, created_at, usuario_id").eq("tenant_id",C).eq("anulado",!1).gte("created_at",x).lte("created_at",l);s?console.warn("Error cargando pagos suplidores:",s.message):oa=e||[]}catch(e){console.warn("Exception cargando pagos suplidores:",e)}try{const{data:e,error:s}=await $.from("gastos_diarios").select("monto, descripcion, tipo_gasto, afecta_caja, cuenta_bancaria_id, es_tercero, concepto_tercero, created_at, usuario_id").eq("tenant_id",C).eq("fecha",p).eq("anulado",!1);if(s)console.warn("Error cargando gastos diarios:",s.message);else{const f=(e||[]).filter(h=>!h.cuenta_bancaria_id&&h.afecta_caja!==!1);J=f.filter(h=>h.es_tercero===!0);const b=h=>/n[oó]mina/i.test(String(h.tipo_gasto||"")),S=f.filter(h=>h.es_tercero!==!0);Y=S.filter(b),H=S.filter(h=>!b(h))}}catch(e){console.warn("Exception cargando gastos diarios:",e)}let za=0;try{const{data:e,error:s}=await $.from("compras").select("numero, total_compra, forma_pago, estado, pagos, created_at, usuario_id").eq("tenant_id",C).ilike("forma_pago","contado").gte("created_at",x).lte("created_at",l);s?console.warn("Error cargando compras de contado:",s.message):za=(e||[]).filter(f=>(f.estado||"")!=="ANULADA"&&P(f.created_at)&&(!la||f.usuario_id===la)).reduce((f,b)=>{const S=Array.isArray(b.pagos)?b.pagos:[];return S.length===0?f+(parseFloat(b.total_compra)||0):f+S.filter(h=>String((h==null?void 0:h.tipo)??"01")==="01"||String((h==null?void 0:h.forma)||"").toLowerCase().includes("efectivo")).reduce((h,F)=>h+(parseFloat(F==null?void 0:F.monto)||0),0)},0)}catch(e){console.warn("Exception cargando compras de contado:",e)}try{const{data:e,error:s}=await $.from("prestamos").select("numero, monto_capital, created_at, created_by, clientes(nombre)").eq("tenant_id",C).ilike("desembolso","efectivo").gte("created_at",x).lte("created_at",l);s?console.warn("Error cargando préstamos en efectivo:",s.message):Q=e||[]}catch(e){console.warn("Exception cargando préstamos en efectivo:",e)}try{const{data:e,error:s}=await $.from("compromisos").select("id, nombre, monto, tipo, forma_pago, fecha_pago").eq("tenant_id",C).eq("activo",!1).gte("fecha_pago",x).lte("fecha_pago",l);if(s)console.warn("Error cargando compromisos pagados:",s.message);else{O=(e||[]).filter(b=>String(b.forma_pago||"Efectivo").toLowerCase().includes("efectivo"));const f=O.filter(b=>String(b.tipo||"").toLowerCase()==="nomina").map(b=>b.id);if(f.length>0){const{data:b}=await $.from("nominas").select("id, compromiso_id, nomina_detalle(neto, pagado_at, gasto_id, empleados(nombre))").eq("tenant_id",C).in("compromiso_id",f).neq("estado","anulada"),S=(b||[]).flatMap(D=>(D.nomina_detalle||[]).map(u=>u.gasto_id)).filter(Boolean),h=new Set;if(S.length>0){const{data:D}=await $.from("gastos_diarios").select("id, anulado").in("id",S);for(const u of D||[])u.anulado&&h.add(u.id)}const F={};for(const D of b||[])F[D.compromiso_id]=(D.nomina_detalle||[]).map(u=>{var L;return{nombre:((L=u.empleados)==null?void 0:L.nombre)||"Empleado",monto:Number(u.neto)||0,yaEnGastos:!!u.gasto_id&&!h.has(u.gasto_id),pagadoAt:u.pagado_at||null}}).filter(u=>u.monto>0).sort((u,L)=>L.monto-u.monto);O=O.map(D=>{const u=F[D.id]||null,L=(u||[]).filter(ea=>ea.yaEnGastos).reduce((ea,Ya)=>ea+Ya.monto,0);return{...D,empleados:u,cubierto:L,monto_efectivo:Math.max((parseFloat(D.monto)||0)-L,0)}})}}}catch(e){console.warn("Exception cargando compromisos pagados:",e)}let Ua=null;if(!a)try{const{data:e,error:s}=await $.rpc("cierre_compromisos_ocultos",{p_tenant:C,p_desde:x,p_hasta:l});s&&(Ua=s.message);const f=new Set(O.map(b=>b.id));for(const b of Array.isArray(e)?e:[])f.has(b.id)||O.push({id:b.id,tipo:b.tipo,fecha_pago:b.fecha_pago,nombre:String(b.tipo||"").toLowerCase()==="nomina"?"Nómina (módulo Nómina)":"Compromiso (solo administrador)",monto:Number(b.monto_efectivo)||0,monto_efectivo:Number(b.monto_efectivo)||0,empleados:null,cubierto:0})}catch(e){Ua=(e==null?void 0:e.message)||"sin conexión"}let X=[];try{const{data:e,error:s}=await $.from("caja_depositos").select("id, monto_caja, moneda, tasa, monto_cuenta, concepto, cuenta_id, created_at, created_by, cuentas_bancarias(banco, alias)").eq("tenant_id",C).eq("fecha",p).eq("anulado",!1).order("created_at");s?console.warn("Error cargando efectivo movido a cuentas:",s.message):X=(e||[]).map(f=>({...f,cuenta:f.cuentas_bancarias?`${f.cuentas_bancarias.banco}${f.cuentas_bancarias.alias?` — ${f.cuentas_bancarias.alias}`:""}`:"cuenta"}))}catch(e){console.warn("Exception cargando efectivo movido a cuentas:",e)}const io=e=>e.caja_asignada_at||e.created_at,lo=e=>e.caja_cajero_id||(e.caja_externo?null:e.usuario_id);if((y||Ga)&&(A=A.filter(e=>P(e.created_at)),ta=ta.filter(e=>P(e.created_at)),R=R.filter(e=>P(io(e))),oa=oa.filter(e=>P(e.created_at)),H=H.filter(e=>P(e.created_at)),J=J.filter(e=>P(e.created_at)),Y=Y.filter(e=>P(e.created_at)),Q=Q.filter(e=>P(e.created_at)),O=O.filter(e=>P(e.fecha_pago)),X=X.filter(e=>P(e.created_at))),la){const e=s=>s===la;ta=ta.filter(s=>e(s.usuario_id)),R=R.filter(s=>e(lo(s))),oa=oa.filter(s=>e(s.usuario_id)),H=H.filter(s=>e(s.usuario_id)),J=J.filter(s=>e(s.usuario_id)),Y=Y.filter(s=>e(s.usuario_id)),Q=Q.filter(s=>e(s.created_by)),X=X.filter(s=>e(s.created_by)),O=[]}const ua=A.filter(e=>{const s=String(e.forma_pago||"").toUpperCase();return s==="CONTADO"||s==="EFECTIVO"}),xt=ua.reduce((e,s)=>e+(parseFloat(s.total)||0),0),no=Ro,gt=Mo,vt=ua.reduce((e,s)=>e+no(s),0),ht=ua.filter(Bt).reduce((e,s)=>e+gt(s),0),jt=e=>{const s=String(e.tipo_pago||"").toUpperCase();return!s||s.includes("EFECTIVO")},ut=ua.filter(e=>!jt(e)).reduce((e,s)=>e+gt(s),0),_t=Math.max(0,xt-vt-ht-ut),ro=A.filter(e=>String(e.forma_pago||"").toUpperCase()==="CREDITO").reduce((e,s)=>e+(parseFloat(s.total)||0),0),co=A.reduce((e,s)=>e+(parseFloat(s.total)||0),0),po=A.reduce((e,s)=>e+(parseFloat(s.itbis)||0),0),bo=A.reduce((e,s)=>e+(parseFloat(s.descuento)||0),0),Nt=ta.filter(e=>{var f;const s=String(((f=e.facturas)==null?void 0:f.forma_pago)||"").toUpperCase();return(s==="CONTADO"||s==="EFECTIVO")&&jt(e.facturas||{})}).reduce((e,s)=>e+Oo(s,s.facturas),0),Ba=R.reduce((e,s)=>e+(parseFloat(s.monto_pagado)||0),0),yt=R.filter(e=>String(e.origen||"").toLowerCase()==="movil").reduce((e,s)=>e+(parseFloat(s.monto_pagado)||0),0),mo=Math.max(0,Ba-yt),Et=e=>{const s=Array.isArray(e.formas_pago)?e.formas_pago:null;return!s||!s.length?parseFloat(e.monto_pagado)||0:s.reduce((f,b)=>f+(String(b.forma||"").toLowerCase().includes("efectivo")&&parseFloat(b.monto)||0),0)},Ha=R.reduce((e,s)=>e+Et(s),0),Ct=Math.max(0,Ba-Ha),Ja=new Map;R.forEach(e=>{(Array.isArray(e.formas_pago)?e.formas_pago:[]).forEach(s=>{var It;if(String(s.forma||"").toLowerCase().includes("efectivo"))return;const f=parseFloat(s.monto)||0;if(f<=0)return;const b=Qa=>String(Qa||"").trim().replace(/\s+/g," "),S=s.alias?`${b(s.alias)}${s.banco?` (${b(s.banco)})`:""}`:[b(s.banco),b(s.cuenta)].filter(Boolean).join(" "),h=b(s.forma)||"Otra forma",F=h.charAt(0).toUpperCase()+h.slice(1).toLowerCase(),D=S?`${F} → ${S}`:F,u=D.toUpperCase(),L=Ja.get(u)||{etiqueta:D,monto:0,detalle:[]};L.monto+=f;const ea=Qa=>String(Qa||"").replace(/\D/g,""),Ya=s.cuenta_id&&/^\d{7}$/.test(String(s.referencia||""))&&ea(s.referencia)!==ea(e.numero)?s.referencia:null;L.detalle.push({cliente:((It=e.clientes)==null?void 0:It.nombre)||"Cliente genérico",recibo:e.numero||"—",pago:Ya,monto:f}),Ja.set(u,L)})});const _a=[...Ja.values()].map(e=>({etiqueta:e.etiqueta,monto:e.monto,detalle:e.detalle})),fo=_a.reduce((e,s)=>e+s.monto,0),wt=Math.round((Ct-fo)*100)/100;_a.length&&wt>=.01&&_a.push({etiqueta:"Sin forma detallada",monto:wt});const $t=H.reduce((e,s)=>e+(parseFloat(s.monto)||0),0),Tt=J.reduce((e,s)=>e+(parseFloat(s.monto)||0),0),St=Y.reduce((e,s)=>e+(parseFloat(s.monto)||0),0),Dt=Q.reduce((e,s)=>e+(parseFloat(s.monto_capital)||0),0),At=e=>e.monto_efectivo!==void 0?parseFloat(e.monto_efectivo)||0:parseFloat(e.monto)||0;O=O.filter(e=>At(e)>0);const Ot=O.reduce((e,s)=>e+At(s),0),Rt=X.reduce((e,s)=>e+(parseFloat(s.monto_caja)||0),0),Mt=oa.reduce((e,s)=>{const f=(s.formas_pago||[]).filter(b=>b.forma==="Efectivo").reduce((b,S)=>b+(parseFloat(S.monto)||0),0);return e+f},0),xo=A.filter(e=>e.forma_pago==="CONTADO").reduce((e,s)=>e+(parseFloat(s.cambio)||0),0),go=A.length,Na={recibosSinCaja:{cantidad:ja.length,monto:ja.reduce((e,s)=>e+Et(s),0),fechas:[...new Set(ja.map(e=>e.fecha).filter(Boolean))]},totalVentas:co,totalVentasContado:xt,totalVentasContadoCaja:_t,totalVentasContadoMovil:ht,totalVentasContadoNoEfectivo:ut,totalRetencionesContado:vt,totalVentasCredito:ro,totalItbis:po,totalDescuento:bo,totalDevoluciones:Nt,totalRecibos:Ba,totalRecibosMovil:yt,totalRecibosCaja:mo,totalRecibosEfectivo:Ha,totalRecibosOtrasFormas:Ct,recibosPorCuenta:_a,totalGastosDiarios:$t,gastosDiarios:H,totalPagosTerceros:Tt,pagosTerceros:J,totalPagosNomina:St,pagosNomina:Y,totalPrestamosEfectivo:Dt,prestamosEfectivo:Q,totalCompromisosEfectivo:Ot,faltaNomina:Ua,compromisosEfectivo:O,totalEfectivoMovido:Rt,efectivoMovido:X,totalPagosSuplidores:Mt,cambioEntregado:xo,cantFacturas:go,comprasContadoEfectivo:za,fondoApertura:G,desde:y,...r?{caja:{apertura_id:r.apertura_id,caja_id:r.caja_id,nombre:r.caja_nombre,cajero_id:r.cajero_id,cajero:r.cajero_nombre}}:{},efectivoEnCaja:_t+Ha-Nt-Mt-$t-Tt-St-Dt-Ot-za-Rt};return a||c!==at.current||(oo(Na),lt(!1)),Na},[T,I,C,d,_]);g.useEffect(()=>{U()},[U]),g.useEffect(()=>{const o=()=>{document.hidden||U()};return window.addEventListener("focus",o),document.addEventListener("visibilitychange",o),()=>{window.removeEventListener("focus",o),document.removeEventListener("visibilitychange",o)}},[U]);const ct=(o,a)=>{if(o.tipo){va(p=>({...p,[o.label]:a}));return}const r=parseInt(a,10);va(p=>({...p,[o.label]:isNaN(r)?0:r}))};g.useEffect(()=>{$.rpc("get_tasa_dia").then(({data:o})=>{const a=Number(o)||0;a>0&&va(r=>Number(r["Tasa del día"])>0?r:{...r,"Tasa del día":a})},()=>{})},[]);const k=g.useMemo(()=>$a.reduce((o,a)=>o+Ta(a,aa),0),[aa]),B=((i==null?void 0:i.efectivoEnCaja)||0)+((i==null?void 0:i.fondoApertura)||0),La=async()=>{var o,a;if(V&&!_){m({variant:"destructive",title:"Escoge la caja",description:"Con varias cajas se cierra una caja a la vez: escoge cuál vas a cerrar."});return}if(V&&((o=i==null?void 0:i.caja)==null?void 0:o.apertura_id)!==_.apertura_id){m({variant:"destructive",title:"Un momento",description:"Todavía se están calculando los montos de esa caja. Vuelve a intentar."});return}if(z&&!Ma){m({variant:"destructive",title:"Un momento",description:"Todavía se está leyendo el turno de la caja de ese día. Vuelve a intentar."});return}if(i!=null&&i.faltaNomina){m({variant:"destructive",title:"Recarga antes de cerrar",description:`No se pudo revisar la nómina pagada del día (${i.faltaNomina}).`});return}it(!0);try{const r=I==="ALL"?"Todos los Cajeros":((a=tt.find(c=>c.id===I))==null?void 0:a.nombre_completo)||"N/A",p={tenant_id:C,fecha:_?_.fecha:Z(T),turno:_?_.turno:ma,cajero_id:_?_.cajero_id:I==="ALL"?v==null?void 0:v.id:I,cajero_nombre:_?`${_.caja_nombre} — ${_.cajero_nombre||""}`:r,total_ventas:(i==null?void 0:i.totalVentas)||0,total_ventas_contado:(i==null?void 0:i.totalVentasContado)||0,total_ventas_contado_caja:(i==null?void 0:i.totalVentasContadoCaja)||0,total_ventas_contado_movil:(i==null?void 0:i.totalVentasContadoMovil)||0,total_ventas_credito:(i==null?void 0:i.totalVentasCredito)||0,total_itbis:(i==null?void 0:i.totalItbis)||0,total_descuento:(i==null?void 0:i.totalDescuento)||0,total_devoluciones:(i==null?void 0:i.totalDevoluciones)||0,total_recibos:(i==null?void 0:i.totalRecibos)||0,total_gastos_diarios:(i==null?void 0:i.totalGastosDiarios)||0,cambio_entregado:(i==null?void 0:i.cambioEntregado)||0,efectivo_en_caja:((i==null?void 0:i.efectivoEnCaja)||0)+((i==null?void 0:i.fondoApertura)||0),total_desglose:k,diferencia:k-(((i==null?void 0:i.efectivoEnCaja)||0)+((i==null?void 0:i.fondoApertura)||0)),desglose:Object.fromEntries(Object.entries(aa).map(([c,y])=>[c,Number(y)||0])),usuario_id:v==null?void 0:v.id,detalle:i?{...i,recibosSinCaja:void 0}:null},{data:x,error:l}=await $.from("cierres_caja").insert([p]).select("id").single();if(l)throw l;const N=(i==null?void 0:i.efectivoEnCaja)||0;if(ga&&N>0&&(x!=null&&x.id)){const{error:c}=await $.rpc("registrar_movimiento_bancario",{p_cuenta_id:ga,p_tipo:"ENTRADA",p_monto:N,p_concepto:_?`Cierre de ${_.caja_nombre} — turno ${_.turno} (${_.fecha})`:`Cierre de caja — turno ${ma} (${Z(T)})`,p_referencia:null,p_origen_tipo:"cierre_caja",p_origen_id:x.id,p_fecha:_?_.fecha:Z(T)});c&&m({variant:"destructive",title:"Cierre grabado, pero no se registró en la cuenta",description:c.message})}else N>0&&!ga&&m({variant:"destructive",title:"El efectivo NO entró a ninguna cuenta",description:`Se cerró la caja con ${n(N)} pero no había cuenta seleccionada. Regístralo a mano en Cuentas Bancarias.`});Fa&&dt(p,i),m({title:"Cierre de Caja",description:_?`El cierre de ${_.caja_nombre} quedó registrado.`:`El cierre del turno ${ma} ha sido registrado exitosamente.`}),va(c=>({...$a.reduce((y,G)=>({...y,[G.label]:0}),{}),"Tasa del día":c["Tasa del día"]||0})),Ia(!1),!sa&&!z&&Da(c=>Math.min(c+1,Aa)),(z||V)&&Gt(ia).then(Wa),U()}catch(r){console.error("Error saving cierre:",r),m({variant:"destructive",title:"Error",description:r.message||"No se pudo registrar el cierre de caja."})}finally{it(!1)}},w=({label:o,value:a,bold:r,isCount:p,siempre:x})=>x||Number(a)>0?t.jsxs("div",{className:`flex justify-between items-center py-1 ${r?"border-t-2 border-morla-blue pt-2":""}`,children:[t.jsx("span",{className:`text-sm ${r?"font-bold text-morla-blue":"text-gray-600"}`,children:o}),t.jsx("span",{className:`font-mono text-sm ${r?"font-bold text-morla-blue text-base":"text-gray-800"}`,children:p?a:n(a)})]}):null,qa=({label:o,value:a})=>t.jsxs("div",{className:"flex justify-between items-center py-1.5 mt-1 border-t-2 border-gray-800",children:[t.jsx("span",{className:"text-sm font-bold text-gray-800 uppercase tracking-wide",children:o}),t.jsx("span",{className:"font-mono text-sm font-bold text-gray-900",children:n(a)})]}),Va=o=>(Number(o==null?void 0:o.totalGastosDiarios)||0)+(Number(o==null?void 0:o.totalPagosNomina)||0)+(Number(o==null?void 0:o.totalPagosTerceros)||0)+(Number(o==null?void 0:o.totalPrestamosEfectivo)||0)+(Number(o==null?void 0:o.totalPagosSuplidores)||0)+(Number(o==null?void 0:o.totalCompromisosEfectivo)||0)+(Number(o==null?void 0:o.comprasContadoEfectivo)||0)+(Number(o==null?void 0:o.totalDevoluciones)||0),ka=o=>(Number((o==null?void 0:o.totalVentasContadoCaja)??(o==null?void 0:o.totalVentasContado))||0)+(Number((o==null?void 0:o.totalRecibosEfectivo)??(o==null?void 0:o.totalRecibos))||0),eo=(o,a)=>{const r=Va(a),p=ka(a),x=(l,N,c=!1,y=!1)=>y||Number(N)>0?`<tr${c?' class="bold"':""}><td>${l}</td><td class="num">${n(N)}</td></tr>`:"";return`
      <!DOCTYPE html>
      <html>
      <head><meta charset="UTF-8">
        <style>
          @page { size: letter; margin: 14mm; }
          html, body { margin: 0; padding: 0; background: #fff; }
          body { font-family: Arial, Helvetica, sans-serif; font-size: 12.5px; color: #000; }
          h1 { font-size: 22px; margin: 0; }
          .sub { font-size: 14px; letter-spacing: 2px; font-weight: bold; margin-top: 2px; }
          .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #000; padding-bottom: 8px; }
          .meta { text-align: right; font-size: 12px; line-height: 1.5; }
          .cols { display: flex; gap: 28px; margin-top: 16px; }
          .col { flex: 1; }
          .sec { font-weight: bold; font-size: 13px; border-bottom: 2px solid #000; padding-bottom: 3px; margin: 14px 0 6px; text-transform: uppercase; }
          table { width: 100%; border-collapse: collapse; }
          td, th { padding: 3px 2px; border-bottom: 1px solid #ddd; }
          th { text-align: left; border-bottom: 1px solid #000; font-size: 11px; }
          .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
          .bold { font-weight: bold; }
          .grande { font-size: 15px; font-weight: bold; }
          .caja { border: 2px solid #000; padding: 6px 10px; display: flex; justify-content: space-between; font-size: 16px; font-weight: bold; margin-top: 10px; }
          .cuadre-final { border: 2px solid #000; margin-top: 14px; }
          .cuadre-final .linea { display: flex; justify-content: space-between; padding: 4px 10px; font-size: 13px; }
          .cuadre-final .total { font-size: 16px; font-weight: bold; padding: 7px 10px; }
          .linea-fuerte { display: flex; justify-content: space-between; border-top: 2px solid #000; margin-top: 4px; padding: 5px 2px 0; font-size: 14px; font-weight: bold; }
          .firmas { display: flex; gap: 60px; margin-top: 60px; }
          .firmas div { flex: 1; border-top: 1px solid #000; text-align: center; padding-top: 4px; font-size: 11px; }
        </style>
      </head>
      <body onload="window.print()">
        <div class="head">
          <div>
            <h1>${j(((E==null?void 0:E.nombre)||"MotoFlow").toUpperCase())}</h1>
            <div class="sub">CIERRE DE CAJA</div>
          </div>
          <div class="meta">
            <div><b>Fecha:</b> ${da(o.fecha)}</div>
            <div><b>Turno:</b> ${o.turno}</div>
            <div><b>Cajero:</b> ${j(o.cajero_nombre)}</div>
            ${o._reimpresion?'<div style="color:#b45309;font-weight:bold">REIMPRESIÓN</div>':""}
          </div>
        </div>
        ${o._reimpresion?`<div style="margin-top:8px;padding:4px 8px;border:1px solid #b45309;color:#b45309;font-size:11px">
          Copia del cierre grabado el ${da(o.created_at||o.fecha)}. No es un cierre nuevo.
          ${o._reconstruido?"<br>Este cierre es anterior al guardado del detalle: el desglose se reconstruyó con los movimientos de esa fecha. Los totales de caja y el conteo de billetes son los que quedaron grabados.":""}
          ${o._descuadre?`<br><b>Ojo:</b> hoy esa fecha da ${n(o._descuadre)} de efectivo, distinto de los ${n(o.efectivo_en_caja)} que se grabaron. Manda lo grabado.`:""}
        </div>`:""}

        <div class="cols">
          <div class="col">
            <!-- Arriba SOLO lo que entró: ventas y cobros. Lo que salió va
                 abajo, cada cosa con su desglose. Mezclar entradas y salidas
                 en una sola lista obligaba a leerla dos veces. -->
            <div class="sec">Entradas del día</div>
            <table><tbody>
              ${x("Ventas Contado Caja",a==null?void 0:a.totalVentasContadoCaja)}
              ${x("Ventas Contado Móvil",a==null?void 0:a.totalVentasContadoMovil)}
              ${x("Ventas por Transferencia/Tarjeta",a==null?void 0:a.totalVentasContadoNoEfectivo)}
              ${Number(a==null?void 0:a.totalRetencionesContado)>0?x("Retenido por clientes (pagan a la DGII)",a==null?void 0:a.totalRetencionesContado):""}
              ${x("Ventas Crédito",a==null?void 0:a.totalVentasCredito)}
              ${x("Total Ventas",a==null?void 0:a.totalVentas,!0)}
              ${Number(a==null?void 0:a.totalRecibosMovil)>0?`
              ${x("Recibos Ingreso Caja",a==null?void 0:a.totalRecibosCaja)}
              ${x("Recibos Ingreso Móvil",a==null?void 0:a.totalRecibosMovil)}`:""}
              ${x("Recibos Ingreso (total)",a==null?void 0:a.totalRecibos,!0)}
              ${Number(a==null?void 0:a.totalRecibosOtrasFormas)>0?`
              ${x("· Recibos en Efectivo",a==null?void 0:a.totalRecibosEfectivo)}
              ${x("· Recibos Transf/Cheque/Tarjeta",a==null?void 0:a.totalRecibosOtrasFormas)}
              ${((a==null?void 0:a.recibosPorCuenta)||[]).map(l=>x(`&nbsp;&nbsp;&nbsp;&nbsp;↳ ${j(l.etiqueta)}`,l.monto,!1,!0)).join("")}`:""}
            </tbody></table>
            <!-- De todo lo que entró, lo que de verdad llegó a la gaveta. -->
            <div class="linea-fuerte"><span>TOTAL INGRESO EN CAJA</span><span>${n(p)}</span></div>

            ${((a==null?void 0:a.gastosDiarios)||[]).length?`
            <div class="sec">Desglose de Gastos</div>
            <table><tbody>
              ${a.gastosDiarios.map(l=>`<tr><td>${j(l.tipo_gasto||"GASTO")}${l.descripcion?` — ${j(l.descripcion)}`:""}</td><td class="num">${n(l.monto)}</td></tr>`).join("")}
              <tr class="bold"><td>Total Gastos</td><td class="num">${n(a==null?void 0:a.totalGastosDiarios)}</td></tr>
            </tbody></table>`:""}

            ${((a==null?void 0:a.pagosNomina)||[]).length?`
            <div class="sec">Nómina pagada hoy (efectivo)</div>
            <table><tbody>
              ${a.pagosNomina.map(l=>`<tr><td>${j(l.descripcion||"NÓMINA")}</td><td class="num">${n(l.monto)}</td></tr>`).join("")}
              <tr class="bold"><td>Total Nómina</td><td class="num">${n(a==null?void 0:a.totalPagosNomina)}</td></tr>
            </tbody></table>`:""}

            ${((a==null?void 0:a.pagosTerceros)||[]).length?`
            <div class="sec">Pagos a terceros (no son gastos de la empresa)</div>
            <table><tbody>
              ${a.pagosTerceros.map(l=>`<tr><td>${j(l.concepto_tercero||"TERCERO")}${l.descripcion?` — ${j(l.descripcion)}`:""}</td><td class="num">${n(l.monto)}</td></tr>`).join("")}
              <tr class="bold"><td>Total entregado a terceros</td><td class="num">${n(a==null?void 0:a.totalPagosTerceros)}</td></tr>
            </tbody></table>`:""}

            ${((a==null?void 0:a.prestamosEfectivo)||[]).length?`
            <div class="sec">Préstamos (Efectivo)</div>
            <table><tbody>
              ${a.prestamosEfectivo.map(l=>{var N;return`<tr><td>${j(((N=l.clientes)==null?void 0:N.nombre)||"PRÉSTAMO")}${l.numero?` — ${j(l.numero)}`:""}</td><td class="num">${n(l.monto_capital)}</td></tr>`}).join("")}
              <tr class="bold"><td>Total Préstamos</td><td class="num">${n(a==null?void 0:a.totalPrestamosEfectivo)}</td></tr>
            </tbody></table>`:""}

            ${((a==null?void 0:a.compromisosEfectivo)||[]).length?`
            <div class="sec">Compromisos (Efectivo)</div>
            <table><tbody>
              ${a.compromisosEfectivo.map(l=>`
                <tr><td>${j(l.nombre||"COMPROMISO")}${l.tipo?` — ${j(l.tipo)}`:""}</td><td class="num">${n(l.monto_efectivo!==void 0?l.monto_efectivo:l.monto)}</td></tr>
                ${(l.empleados||[]).map(N=>`<tr><td style="padding-left:14px;color:#555">· ${j(N.nombre)}${N.yaEnGastos?` <i>(ya salió ${N.pagadoAt?da(N.pagadoAt):"antes"}, en Gastos)</i>`:""}</td><td class="num" style="color:#555">${n(N.monto)}</td></tr>`).join("")}
              `).join("")}
              <tr class="bold"><td>Total Compromisos</td><td class="num">${n(a==null?void 0:a.totalCompromisosEfectivo)}</td></tr>
            </tbody></table>`:""}

            <!-- Las salidas que no tienen desglose propio. Si están en cero no
                 aparecen, pero cuando existen tienen que verse: si no, el
                 GASTO TOTAL de abajo saldría con dinero que no se explica. -->
            ${Number(a==null?void 0:a.totalDevoluciones)>0||Number(a==null?void 0:a.totalPagosSuplidores)>0||Number(a==null?void 0:a.comprasContadoEfectivo)>0?`
            <div class="sec">Otras salidas</div>
            <table><tbody>
              ${x("Devoluciones",a==null?void 0:a.totalDevoluciones)}
              ${x("Pagos Suplidores (Efectivo)",a==null?void 0:a.totalPagosSuplidores)}
              ${x("Compras de contado (Efectivo)",a==null?void 0:a.comprasContadoEfectivo)}
            </tbody></table>`:""}

            <div class="linea-fuerte"><span>GASTO TOTAL</span><span>${n(r)}</span></div>

            ${((a==null?void 0:a.efectivoMovido)||[]).length?`
            <!-- (24/10/2026) No es gasto: el efectivo pasó a una cuenta (compra de
                 dólares, depósito). Va aparte para que el cuadre se vea entero. -->
            <div class="sec">Efectivo movido a cuentas (no es gasto)</div>
            <table><tbody>
              ${a.efectivoMovido.map(l=>`<tr><td>${j(l.cuenta)}${l.moneda&&l.moneda!=="DOP"?` — US$${Number(l.monto_cuenta).toLocaleString("es-DO",{minimumFractionDigits:2})} a ${Number(l.tasa)}`:""}${l.concepto?` · ${j(l.concepto)}`:""}</td><td class="num">${n(l.monto_caja)}</td></tr>`).join("")}
            </tbody></table>
            <div class="linea-fuerte"><span>EFECTIVO MOVIDO A CUENTAS</span><span>${n(a==null?void 0:a.totalEfectivoMovido)}</span></div>`:""}

            <!-- El cierre termina en un solo recuadro: lo que entró, lo que
                 salió y lo que debe haber en la gaveta. La resta a la vista,
                 en vez de un número suelto arriba que hay que ir a comprobar. -->
            <div class="cuadre-final">
              <div class="linea total"><span>EFECTIVO EN CAJA</span><span>${n(a==null?void 0:a.efectivoEnCaja)}</span></div>
              ${Number(a==null?void 0:a.fondoApertura)>0?`<div class="linea"><span>+ FONDO DE APERTURA</span><span>${n(a.fondoApertura)}</span></div>
              <div class="linea total"><span>DEBE HABER EN LA GAVETA</span><span>${n((Number(a.efectivoEnCaja)||0)+Number(a.fondoApertura))}</span></div>`:""}
            </div>
          </div>

          <div class="col">
            <div class="sec">Desglose del Dinero en Caja</div>
            <table>
              <thead><tr><th>Denominación</th><th class="num">Cant.</th><th class="num">Valor</th></tr></thead>
              <tbody>
                ${Ka.filter(l=>Number(o.desglose[l.label]||0)>0&&(l.tipo!=="tasa"||Number(o.desglose.Dólares||0)>0)).map(l=>{const N=o.desglose[l.label]||0,c=Ta(l,o.desglose);return`<tr><td>${l.label}</td><td class="num">${N}</td><td class="num">${l.tipo==="tasa"?"":n(c)}</td></tr>`}).join("")}
                <tr class="grande"><td colspan="2">Total Desglose</td><td class="num">${n(o.total_desglose)}</td></tr>
                <tr class="grande"><td colspan="2">Diferencia${o.diferencia<0?" (FALTANTE)":o.diferencia>0?" (SOBRANTE)":""}</td><td class="num">${n(o.diferencia)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="firmas">
          <div>Cajero</div>
          <div>Supervisor</div>
        </div>
      </body>
      </html>
    `},dt=(o,a)=>{const r=(rt||(E==null?void 0:E.formato_cierre_caja)||"pos_80mm")==="carta",p=Va(a),x=ka(a),l=(c,y,G={})=>G.siempre||Number(y)>0?`<div class="row${G.total?" total-row":""}"><span>${c}:</span><span${G.bold?' class="bold"':""}>${n(y)}</span></div>`:"",N=r?eo(o,a):`
      <!DOCTYPE html>
      <html>
      <head><meta charset="UTF-8">
        <style>
          @page { margin: 0; size: 80mm auto; }
          html, body { margin: 0; padding: 0; background-color: #fff; }
          body {
            width: 68mm; margin: 0; padding: 2mm 4mm;
            box-sizing: border-box; line-height: 1.2;
            font-family: Arial, Helvetica, sans-serif; font-size: 14px;
            font-weight: 700; letter-spacing: 0.2px; color: #000;
            -webkit-print-color-adjust: exact;
          }
          .text-center { text-align: center; }
          .text-right { text-align: right; }
          .bold { font-weight: 900; }
          .separator { border-top: 1px dashed #000; margin: 3px 0; }
          h1 { font-size: 19px; margin: 0; font-weight: 900; }
          p { margin: 1px 0; }
          .row { display: flex; justify-content: space-between; margin-bottom: 1px; }
          .total-row { font-weight: 900; font-size: 16px; border-top: 2px solid #000; padding-top: 3px; margin-top: 4px; }
        </style>
      </head>
      <body onload="window.print()">
        <div class="text-center">
          <h1 class="bold">${j(((E==null?void 0:E.nombre)||"MotoFlow").toUpperCase())}</h1>
          <p style="margin: 2px 0; font-size: 13px;">CIERRE DE CAJA</p>
          ${o._reimpresion?'<p class="bold" style="margin:2px 0;font-size:12px;">** REIMPRESION **</p>':""}
        </div>
        <div class="separator"></div>
        <div class="row"><span>Fecha:</span><span>${da(o.fecha)}</span></div>
        <div class="row"><span>Turno:</span><span>${o.turno}</span></div>
        <div class="row"><span>Cajero:</span><span>${j(o.cajero_nombre)}</span></div>
        <div class="separator"></div>
        <div class="bold" style="margin-bottom: 4px;">ENTRADAS DEL DIA</div>
        ${l("Ventas Contado Caja",a==null?void 0:a.totalVentasContadoCaja)}
        ${l("Cuenta Contado Móvil",a==null?void 0:a.totalVentasContadoMovil)}
        ${l("Ventas Transf./Tarjeta",a==null?void 0:a.totalVentasContadoNoEfectivo)}
        ${Number(a==null?void 0:a.totalRetencionesContado)>0?l("Retenido por clientes",a==null?void 0:a.totalRetencionesContado):""}
        ${l("Ventas Crédito",a==null?void 0:a.totalVentasCredito)}
        ${l("Total Ventas",a==null?void 0:a.totalVentas,{bold:!0})}
        ${Number(a==null?void 0:a.totalRecibosMovil)>0?`
        ${l("Recibos Ingreso Caja",a==null?void 0:a.totalRecibosCaja)}
        ${l("Recibos Ingreso Móvil",a==null?void 0:a.totalRecibosMovil)}`:""}
        ${l("Recibos Ingreso (total)",a==null?void 0:a.totalRecibos)}
        ${Number(a==null?void 0:a.totalRecibosOtrasFormas)>0?`
        ${l("&nbsp;&nbsp;En Efectivo",a==null?void 0:a.totalRecibosEfectivo,{siempre:!0})}
        ${l("&nbsp;&nbsp;Transf/Cheque/Tarjeta",a==null?void 0:a.totalRecibosOtrasFormas)}
        ${((a==null?void 0:a.recibosPorCuenta)||[]).map(c=>l(`&nbsp;&nbsp;&nbsp;&nbsp;↳ ${j(c.etiqueta)}`,c.monto,{siempre:!0})).join("")}`:""}
        <div class="row total-row"><span>TOTAL INGRESO EN CAJA:</span><span>${n(x)}</span></div>
        ${((a==null?void 0:a.gastosDiarios)||[]).length?`
        <div class="separator"></div>
        <div class="bold" style="margin-bottom: 4px;">DESGLOSE DE GASTOS</div>
        ${a.gastosDiarios.map(c=>`
          <div class="row">
            <span style="max-width: 70%;">${j(c.tipo_gasto||"GASTO")}${c.descripcion?` — ${j(c.descripcion)}`:""}</span>
            <span>${n(c.monto)}</span>
          </div>`).join("")}
        <div class="row" style="border-top: 1px solid #000; padding-top: 2px; margin-top: 2px;">
          <span>Total Gastos:</span><span>${n(a==null?void 0:a.totalGastosDiarios)}</span>
        </div>`:""}
        ${((a==null?void 0:a.pagosNomina)||[]).length?`
        <div class="separator"></div>
        <div class="bold" style="margin-bottom: 4px;">NOMINA PAGADA HOY</div>
        ${a.pagosNomina.map(c=>`
          <div class="row">
            <span style="max-width: 70%;">${j(c.descripcion||"NOMINA")}</span>
            <span>${n(c.monto)}</span>
          </div>`).join("")}
        <div class="row" style="border-top: 1px solid #000; padding-top: 2px; margin-top: 2px;">
          <span>Total Nomina:</span><span>${n(a==null?void 0:a.totalPagosNomina)}</span>
        </div>`:""}
        ${((a==null?void 0:a.pagosTerceros)||[]).length?`
        <div class="separator"></div>
        <div class="bold" style="margin-bottom: 4px;">PAGOS A TERCEROS</div>
        ${a.pagosTerceros.map(c=>`
          <div class="row">
            <span style="max-width: 70%;">${j(c.concepto_tercero||"TERCERO")}${c.descripcion?` — ${j(c.descripcion)}`:""}</span>
            <span>${n(c.monto)}</span>
          </div>`).join("")}
        <div class="row" style="border-top: 1px solid #000; padding-top: 2px; margin-top: 2px;">
          <span>Total a terceros:</span><span>${n(a==null?void 0:a.totalPagosTerceros)}</span>
        </div>`:""}
        ${((a==null?void 0:a.prestamosEfectivo)||[]).length?`
        <div class="separator"></div>
        <div class="bold" style="margin-bottom: 4px;">PRÉSTAMOS (EFECTIVO)</div>
        ${a.prestamosEfectivo.map(c=>{var y;return`
          <div class="row">
            <span style="max-width: 70%;">${j(((y=c.clientes)==null?void 0:y.nombre)||c.numero||"PRÉSTAMO")}</span>
            <span>${n(c.monto_capital)}</span>
          </div>`}).join("")}
        <div class="row" style="border-top: 1px solid #000; padding-top: 2px; margin-top: 2px;">
          <span>Total Préstamos:</span><span>${n(a==null?void 0:a.totalPrestamosEfectivo)}</span>
        </div>`:""}
        ${((a==null?void 0:a.compromisosEfectivo)||[]).length?`
        <div class="separator"></div>
        <div class="bold" style="margin-bottom: 4px;">COMPROMISOS (EFECTIVO)</div>
        ${a.compromisosEfectivo.map(c=>`
          <div class="row">
            <span style="max-width: 70%;">${j(c.nombre||"COMPROMISO")}</span>
            <span>${n(c.monto_efectivo!==void 0?c.monto_efectivo:c.monto)}</span>
          </div>
          ${(c.empleados||[]).map(y=>`
          <div class="row">
            <span style="max-width: 70%; padding-left: 8px;">· ${j(y.nombre)}${y.yaEnGastos?" (en Gastos)":""}</span>
            <span>${n(y.monto)}</span>
          </div>`).join("")}`).join("")}
        <div class="row" style="border-top: 1px solid #000; padding-top: 2px; margin-top: 2px;">
          <span>Total Compromisos:</span><span>${n(a==null?void 0:a.totalCompromisosEfectivo)}</span>
        </div>`:""}
        ${Number(a==null?void 0:a.totalDevoluciones)>0||Number(a==null?void 0:a.totalPagosSuplidores)>0||Number(a==null?void 0:a.comprasContadoEfectivo)>0?`
        <div class="separator"></div>
        <div class="bold" style="margin-bottom: 4px;">OTRAS SALIDAS</div>
        ${l("Devoluciones",a==null?void 0:a.totalDevoluciones)}
        ${l("Pagos Suplidores",a==null?void 0:a.totalPagosSuplidores)}
        ${l("Compras de contado",a==null?void 0:a.comprasContadoEfectivo)}`:""}
        <div class="separator"></div>
        <div class="row total-row"><span>GASTO TOTAL:</span><span>${n(p)}</span></div>
        ${((a==null?void 0:a.efectivoMovido)||[]).length?`
        <div class="separator"></div>
        <div class="bold" style="margin-bottom: 4px;">EFECTIVO MOVIDO A CUENTAS (NO ES GASTO)</div>
        ${a.efectivoMovido.map(c=>`
          <div class="row">
            <span style="max-width: 70%;">${c.cuenta}${c.moneda&&c.moneda!=="DOP"?` (US$${Number(c.monto_cuenta).toLocaleString("es-DO",{minimumFractionDigits:2})} a ${Number(c.tasa)})`:""}</span>
            <span>${n(c.monto_caja)}</span>
          </div>`).join("")}
        <div class="row total-row"><span>MOVIDO A CUENTAS:</span><span>${n(a==null?void 0:a.totalEfectivoMovido)}</span></div>`:""}
        <div class="row total-row"><span>EFECTIVO EN CAJA:</span><span>${n(a==null?void 0:a.efectivoEnCaja)}</span></div>
        ${Number(a==null?void 0:a.fondoApertura)>0?`<div class="row"><span>+ FONDO DE APERTURA:</span><span>${n(a.fondoApertura)}</span></div>
        <div class="row total-row"><span>DEBE HABER EN GAVETA:</span><span>${n((Number(a.efectivoEnCaja)||0)+Number(a.fondoApertura))}</span></div>`:""}
        <div class="separator"></div>
        <div class="bold" style="margin-bottom: 4px;">DESGLOSE DINERO EN CAJA</div>
        <div class="row" style="font-size: 12px; border-bottom: 1px solid #000; margin-bottom: 2px;">
          <span style="flex: 1;">DENOM.</span>
          <span class="text-right" style="width: 42px;">CANT.</span>
          <span class="text-right" style="width: 84px;">VALOR</span>
        </div>
        ${Ka.filter(c=>Number(o.desglose[c.label]||0)>0&&(c.tipo!=="tasa"||Number(o.desglose.Dólares||0)>0)).map(c=>{const y=o.desglose[c.label]||0,G=Ta(c,o.desglose);return`<div class="row">
            <span style="flex: 1;">${c.label}</span>
            <span class="text-right" style="width: 42px;">${y}</span>
            <span class="text-right" style="width: 84px;">${c.tipo==="tasa"?"":n(G)}</span>
          </div>`}).join("")}
        <div class="row total-row"><span>Total Desglose:</span><span>${n(o.total_desglose)}</span></div>
        <div class="row" style="margin-top: 6px; font-weight: 900; font-size: 16px;">
          <span>Diferencia${o.diferencia<0?" (FALTANTE)":o.diferencia>0?" (SOBRANTE)":""}:</span>
          <span>${n(o.diferencia)}</span>
        </div>
        <div class="separator"></div>
        <p class="text-center" style="margin-top: 10px; font-size: 13px;">*** FIN DEL CIERRE ***</p>
      </body>
      </html>
    `;Do(N,r?{tipo:"carta"}:{tipo:"ticket",anchoMM:72}).catch(()=>Ao(N))},pt=g.useCallback(async()=>{if(!C)return;const{data:o,error:a}=await $.from("cierres_caja").select("*").eq("tenant_id",C).order("created_at",{ascending:!1}).limit(60);a||Zt(o||[])},[C]);g.useEffect(()=>{xa&&pt()},[xa,pt]);const[bt,mt]=g.useState(null),so=async o=>{mt(o.id);try{const a=!o.detalle,r=o.detalle||await U(o.fecha);if(!r)throw new Error("No se pudo armar el desglose de esa fecha.");const p=Math.abs((Number(r.efectivoEnCaja)||0)-(Number(o.efectivo_en_caja)||0)),x=a?{...r,efectivoEnCaja:o.efectivo_en_caja}:r;dt({...o,_reimpresion:!0,_reconstruido:a,_descuadre:a&&p>.01?r.efectivoEnCaja:null},x)}catch(a){m({variant:"destructive",title:"No se pudo reimprimir",description:a.message})}finally{mt(null)}};return g.useEffect(()=>{const o=a=>{ba==="cierre-caja"&&(a.key==="Escape"&&a.defaultPrevented||(a.key==="F8"&&fa&&(a.preventDefault(),La()),a.key==="Escape"&&(a.preventDefault(),fa?Ia(!1):Sa("cierre-caja"))))};return window.addEventListener("keydown",o),()=>window.removeEventListener("keydown",o)},[fa,La,Sa,ba]),t.jsxs(t.Fragment,{children:[t.jsx(_o,{children:t.jsx("title",{children:"Cierre de Caja — MotoFlow"})}),t.jsx(No.div,{initial:{opacity:0,y:20},animate:{opacity:1,y:0},className:"p-1 md:p-4 bg-gray-100 min-h-full flex flex-col",children:t.jsxs("div",{className:"bg-white p-4 rounded-lg shadow-md flex-grow flex flex-col",children:[t.jsxs("div",{className:"bg-morla-blue text-white py-1.5 rounded-t-lg mb-3 relative",children:[t.jsx("h1",{className:"text-white font-black tracking-[0.25em] italic uppercase text-base drop-shadow-sm text-center",children:"CIERRE DE CAJA"}),t.jsx("button",{type:"button",onClick:()=>U(),disabled:Pa,title:"Actualizar los montos del día",className:"absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded hover:bg-white/20 disabled:opacity-50",children:t.jsx(yo,{className:`w-4 h-4 ${Pa?"animate-spin":""}`})})]}),T&&Z(T)!==Z(Pt())&&t.jsxs("div",{className:"mb-3 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900",children:[t.jsxs("b",{children:["Estás cerrando una fecha pasada: ",Ft(T,"dd/MM/yyyy"),"."]})," ","Las cifras son las de ese día. Si ya vendiste hoy, el efectivo de la gaveta incluye lo de hoy y no va a cuadrar con el conteo."]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-4 gap-x-4 gap-y-2 px-3 py-2 border rounded-lg mb-3",children:[t.jsxs("div",{className:"flex items-center gap-2 min-w-0",children:[t.jsx(na,{className:"font-bold text-xs shrink-0",children:"Fecha"}),t.jsxs(Io,{children:[t.jsx(Po,{asChild:!0,children:t.jsxs(ra,{variant:"outline",className:Eo("flex-1 min-w-0 h-8 justify-start text-left font-normal text-sm px-2",!T&&"text-muted-foreground"),children:[t.jsx(Co,{className:"mr-1.5 h-3.5 w-3.5 shrink-0"}),T?Ft(T,"dd/MM/yyyy"):t.jsx("span",{children:"Seleccione"})]})}),t.jsx(Fo,{className:"w-auto p-0",children:t.jsx(Lo,{mode:"single",selected:T,onSelect:Jt,initialFocus:!0})})]})]}),!sa&&!z&&t.jsxs("div",{className:"flex items-center gap-2 min-w-0",children:[t.jsx(na,{className:"font-bold text-xs shrink-0",children:"Turno"}),t.jsx(Xa,{type:"number",min:"1",max:Aa,value:ma,onChange:o=>Da(parseInt(o.target.value,10)||1),onFocus:o=>o.target.select(),className:"flex-1 min-w-0 h-8 text-center font-bold px-2"})]}),V?t.jsxs("div",{className:"flex items-center gap-2 min-w-0",children:[t.jsx(na,{className:"font-bold text-xs shrink-0",children:"Caja"}),W.length===0?t.jsx("span",{className:"text-xs text-gray-500",children:d!=null&&d.es_admin?"No hay cajas abiertas.":"No tienes una caja abierta."}):t.jsxs(ya,{value:Oa||"",onValueChange:Ra,children:[t.jsx(Ea,{className:"flex-1 min-w-0 h-8 text-sm px-2",children:t.jsx(Ca,{placeholder:"Escoge la caja"})}),t.jsx(wa,{children:W.map(o=>t.jsxs(ca,{value:o.apertura_id,children:[o.caja_nombre," — ",o.cajero_nombre||"cajero"," · ",o.cerrada?"cerrada (rehacer cierre)":`abierta ${new Date(o.desde).toLocaleTimeString("es-DO",{hour:"numeric",minute:"2-digit"})}`]},o.apertura_id))})]}),Number((ft=i==null?void 0:i.recibosSinCaja)==null?void 0:ft.cantidad)>0&&t.jsxs("span",{className:"text-[11px] font-bold text-amber-700",title:`Los grabó otra empresa del grupo sin caja abierta (o con otra fecha). Los de hoy entran a la primera caja que se abra hoy; los demás hay que cuadrarlos a mano. Fechas: ${(i.recibosSinCaja.fechas||[]).join(", ")}`,children:[i.recibosSinCaja.cantidad," recibo(s) de otra empresa sin caja: ",n(i.recibosSinCaja.monto)]})]}):t.jsxs("div",{className:"flex items-center gap-2 min-w-0",children:[t.jsx(na,{className:"font-bold text-xs shrink-0",children:"Caja"}),t.jsxs(ya,{value:"caja1",disabled:!0,children:[t.jsx(Ea,{className:"flex-1 min-w-0 h-8 text-sm px-2",children:t.jsx(Ca,{})}),t.jsx(wa,{children:t.jsx(ca,{value:"caja1",children:"Caja No. 1"})})]}),z&&t.jsxs("span",{className:"text-[11px] text-gray-500 whitespace-nowrap",children:["Turno ",(d==null?void 0:d.turno)||1,d!=null&&d.desde?` · abierto ${new Date(d.desde).toLocaleTimeString("es-DO",{hour:"numeric",minute:"2-digit"})}`:" · desde la mañana",d!=null&&d.requiere_apertura?" · cerrado":""]})]}),!V&&t.jsxs("div",{className:"flex items-center gap-2 min-w-0",children:[t.jsx(na,{className:"font-bold text-xs shrink-0",children:"Cajero"}),t.jsxs(ya,{value:I,onValueChange:ot,children:[t.jsx(Ea,{className:"flex-1 min-w-0 h-8 text-sm px-2",children:t.jsx(Ca,{placeholder:"Seleccione cajero"})}),t.jsxs(wa,{children:[t.jsx(ca,{value:"ALL",className:"font-bold text-morla-blue",children:"📊 Todos los Cajeros (Consolidado)"}),tt.map(o=>t.jsx(ca,{value:o.id,children:o.nombre_completo||o.email},o.id))]})]})]})]}),Pa?t.jsx("div",{className:"flex-grow flex items-center justify-center",children:t.jsx(Za,{className:"h-8 w-8 animate-spin text-morla-blue"})}):i?t.jsxs("div",{className:"grid grid-cols-1 lg:grid-cols-2 gap-6 mb-4",children:[t.jsxs("div",{className:"border rounded-lg p-4 bg-gradient-to-br from-slate-50 to-blue-50",children:[t.jsx("h2",{className:"font-bold text-sm uppercase text-gray-500 tracking-wider mb-3",children:_?`Resumen de ${_.caja_nombre} — ${_.cajero_nombre||""}`:I==="ALL"?"Resumen Total del Día":"Resumen del Turno"}),t.jsxs("div",{className:"space-y-2",children:[t.jsx(w,{label:"Cantidad de Facturas",value:i.cantFacturas,isCount:!0,siempre:!0}),t.jsx(w,{label:"Ventas Contado Caja",value:i.totalVentasContadoCaja}),t.jsx(w,{label:"Cuenta Contado Móvil",value:i.totalVentasContadoMovil}),t.jsx(w,{label:"Ventas por Transferencia/Tarjeta",value:i.totalVentasContadoNoEfectivo}),t.jsx(w,{label:"Retenido por clientes (pagan a la DGII)",value:i.totalRetencionesContado}),t.jsx(w,{label:"Ventas Crédito",value:i.totalVentasCredito}),t.jsx(w,{label:"Total Ventas",value:i.totalVentas,bold:!0}),Number(i.totalRecibosMovil)>0&&t.jsxs(t.Fragment,{children:[t.jsx(w,{label:"Recibos de Ingreso Caja",value:i.totalRecibosCaja}),t.jsx(w,{label:"Recibos de Ingreso Móvil",value:i.totalRecibosMovil})]}),t.jsx(w,{label:"Recibos de Ingreso (total)",value:i.totalRecibos}),Number(i.totalRecibosOtrasFormas)>0&&t.jsxs(t.Fragment,{children:[t.jsx(w,{label:"· Recibos en Efectivo",value:i.totalRecibosEfectivo}),t.jsx(w,{label:"· Recibos Transf/Cheque/Tarjeta",value:i.totalRecibosOtrasFormas}),(i.recibosPorCuenta||[]).map(o=>{const a=!!Qt[o.etiqueta],r=(o.detalle||[]).length>0;return t.jsxs("div",{className:"pl-4",children:[t.jsxs("button",{type:"button",disabled:!r,onClick:()=>et(p=>({...p,[o.etiqueta]:!p[o.etiqueta]})),className:"flex w-full items-center justify-between py-1 text-left disabled:cursor-default",title:r?"Ver los recibos":void 0,children:[t.jsxs("span",{className:"flex items-center gap-1 text-sm text-gray-600",children:[r&&t.jsx(Lt,{className:`h-4 w-4 text-morla-blue transition-transform ${a?"":"-rotate-90"}`}),"↳ ",o.etiqueta,r&&t.jsxs("span",{className:"text-xs text-gray-400",children:["(",o.detalle.length,")"]})]}),t.jsx("span",{className:"font-mono text-sm text-gray-800",children:n(o.monto)})]}),a&&r&&t.jsx("div",{className:"mb-1 ml-5 rounded border border-gray-200 bg-white",children:o.detalle.map((p,x)=>t.jsxs("div",{className:"flex items-center justify-between gap-2 border-b border-gray-100 px-2 py-1 text-xs last:border-b-0",children:[t.jsx("span",{className:"min-w-0 truncate text-gray-700",title:p.cliente,children:p.cliente}),t.jsxs("span",{className:"shrink-0 font-mono text-gray-500",children:[p.recibo,p.pago?` · pago ${p.pago}`:""]}),t.jsx("span",{className:"w-24 shrink-0 text-right font-mono text-gray-800",children:n(p.monto)})]},`${p.recibo}-${x}`))})]},o.etiqueta)})]}),t.jsx(qa,{label:"Total ingreso en caja",value:ka(i)}),t.jsx(w,{label:"Gastos Diarios",value:i.totalGastosDiarios}),t.jsx(w,{label:"Nómina (Efectivo)",value:i.totalPagosNomina}),(i.pagosNomina||[]).length>0&&t.jsx("div",{className:"mt-1 mb-1 ml-3 pl-3 border-l-2 border-gray-200",children:i.pagosNomina.map(o=>t.jsxs("div",{className:"flex justify-between items-center py-0.5",children:[t.jsx("span",{className:"text-xs text-gray-500 truncate pr-2",title:o.descripcion,children:String(o.descripcion||"Nómina").split("—").pop().trim()}),t.jsx("span",{className:"font-mono text-xs text-gray-600 shrink-0",children:n(o.monto)})]},o.id||o.descripcion))}),t.jsx(w,{label:"Pagos a terceros (GPS, seguro...)",value:i.totalPagosTerceros}),t.jsx(w,{label:"Préstamos (Efectivo)",value:i.totalPrestamosEfectivo}),t.jsx(w,{label:"Compromisos (Efectivo)",value:i.totalCompromisosEfectivo}),(i.compromisosEfectivo||[]).filter(o=>(o.empleados||[]).length>0).map(o=>t.jsxs("div",{className:"mt-1 mb-1 ml-3 pl-3 border-l-2 border-gray-200",children:[t.jsx("p",{className:"text-[11px] font-semibold text-gray-400 uppercase tracking-wide",children:o.nombre}),o.empleados.map((a,r)=>t.jsxs("div",{className:"flex justify-between items-center py-0.5",children:[t.jsx("span",{className:`text-xs truncate pr-2 ${a.yaEnGastos?"text-gray-400 line-through":"text-gray-500"}`,children:a.nombre}),t.jsx("span",{className:`font-mono text-xs shrink-0 ${a.yaEnGastos?"text-gray-400 line-through":"text-gray-600"}`,children:n(a.monto)})]},`${o.id}-${r}`)),Number(o.cubierto)>0&&t.jsxs("p",{className:"text-[10px] text-amber-700 leading-snug mt-0.5",children:[n(o.cubierto)," ya salió como gasto el día de cada pago; aquí solo entra"," ",n(o.monto_efectivo),"."]})]},o.id)),t.jsx(w,{label:"Devoluciones",value:i.totalDevoluciones}),t.jsx(w,{label:"Pagos a Suplidores (Efectivo)",value:i.totalPagosSuplidores}),t.jsx(w,{label:"Compras de contado (Efectivo)",value:i.comprasContadoEfectivo}),t.jsx(qa,{label:"Gasto total",value:Va(i)}),(i.efectivoMovido||[]).length>0&&t.jsxs(t.Fragment,{children:[t.jsx("div",{className:"mt-2 mb-1 ml-3 pl-3 border-l-2 border-emerald-200",children:i.efectivoMovido.map(o=>t.jsxs("div",{className:"flex justify-between items-center py-0.5",children:[t.jsxs("span",{className:"text-xs text-gray-500 truncate pr-2",children:[o.cuenta,o.moneda&&o.moneda!=="DOP"?` (US$${Number(o.monto_cuenta).toLocaleString("es-DO",{minimumFractionDigits:2})} a ${Number(o.tasa)})`:"",o.concepto?` · ${o.concepto}`:""]}),t.jsx("span",{className:"font-mono text-xs text-gray-600 shrink-0",children:n(o.monto_caja)})]},o.id))}),t.jsx(qa,{label:"Efectivo movido a cuentas (no es gasto)",value:i.totalEfectivoMovido})]}),t.jsxs("div",{className:"flex justify-between items-center py-2 mt-2 bg-morla-blue/10 rounded px-3 border border-morla-blue/30",children:[t.jsx("span",{className:"font-bold text-morla-blue",children:"Efectivo en Caja"}),t.jsx("span",{className:"font-bold text-morla-blue text-lg font-mono",children:n(i.efectivoEnCaja)})]}),Number(i.fondoApertura)>0&&t.jsxs(t.Fragment,{children:[t.jsxs("div",{className:"flex justify-between px-3 py-1 text-sm",children:[t.jsx("span",{children:"+ Fondo de apertura"}),t.jsx("span",{className:"font-mono",children:n(i.fondoApertura)})]}),t.jsxs("div",{className:"flex justify-between items-center py-2 bg-emerald-50 rounded px-3 border border-emerald-200",children:[t.jsx("span",{className:"font-bold text-emerald-800",children:"Debe haber en la gaveta"}),t.jsx("span",{className:"font-bold text-emerald-800 text-lg font-mono",children:n(B)})]})]})]})]}),t.jsx("div",{className:"border rounded-lg p-4 flex flex-col",children:fa?t.jsxs("div",{className:"flex flex-col h-full",children:[t.jsxs("div",{className:"flex items-center justify-between gap-3 mb-2",children:[t.jsx("h3",{className:"font-bold text-sm uppercase tracking-widest text-gray-600",children:"DESGLOSE DE MONEDAS"}),t.jsxs(ya,{value:"DOP",disabled:!0,children:[t.jsx(Ea,{className:"w-32 h-7 text-xs",children:t.jsx(Ca,{})}),t.jsx(wa,{children:t.jsx(ca,{value:"DOP",children:"DOP - PESO"})})]})]}),t.jsx(wo,{className:"flex-grow border rounded-lg max-h-[380px]",children:t.jsxs(qt,{children:[t.jsx(Vt,{className:"bg-gray-200 sticky top-0 z-10",children:t.jsxs(pa,{className:"h-8",children:[t.jsx(q,{className:"w-20 h-8 py-1 font-bold text-xs",children:"MONEDA"}),t.jsx(q,{className:"w-24 h-8 py-1 font-bold text-center text-xs",children:"CANTIDAD"}),t.jsx(q,{className:"h-8 py-1 text-right font-bold text-xs",children:"VALOR"})]})}),t.jsx(kt,{children:$a.filter(o=>o.tipo!=="tasa").map(o=>{const a=aa[o.label]??0,r=Ta(o,aa);return t.jsxs(pa,{className:"hover:bg-yellow-50/50",children:[t.jsx(M,{className:"py-0.5 font-semibold text-right pr-4 text-sm whitespace-nowrap",children:o.label}),t.jsx(M,{className:"py-0.5 text-center",children:t.jsx(Xa,{type:"number",min:"0",step:o.tipo?"0.01":"1",value:a,onChange:p=>ct(o,p.target.value),onFocus:p=>p.target.select(),onClick:p=>p.target.select(),className:"w-20 mx-auto text-center h-6 text-sm px-1"})}),t.jsx(M,{className:"py-0.5 text-right font-mono text-sm",children:o.tipo==="dolar"?t.jsxs("div",{className:"flex items-center justify-end gap-2",children:[t.jsx("span",{className:"text-xs text-gray-600 font-sans font-semibold whitespace-nowrap",children:"Tasa del día"}),t.jsx(Xa,{type:"number",min:"0",step:"0.01",value:aa["Tasa del día"]??"",onChange:p=>ct({label:"Tasa del día",tipo:"tasa"},p.target.value),onFocus:p=>p.target.select(),onClick:p=>p.target.select(),className:"w-20 text-center h-6 text-sm px-1"}),t.jsx("span",{className:"min-w-[90px]",children:n(r)})]}):n(r)})]},o.label)})}),t.jsx(qo,{className:"sticky bottom-0 bg-yellow-100 z-10",children:t.jsxs(pa,{className:"font-bold",children:[t.jsx(M,{colSpan:2,className:"py-1 text-right text-red-600 uppercase text-sm",children:"TOTAL ==>"}),t.jsx(M,{className:"py-1 text-right text-red-600 font-mono text-base",children:n(k)})]})})]})}),t.jsx("div",{className:"mt-2 px-2.5 py-2 bg-blue-50 border border-blue-200 rounded-lg",children:t.jsx($o,{value:ga,onChange:Wt,moneda:"DOP",contexto:"cierre_caja",label:"Depositar en",inline:!0})}),t.jsxs("div",{className:"mt-3 flex items-center justify-between",children:[t.jsxs("label",{className:"flex items-center gap-2 text-sm cursor-pointer",children:[t.jsx("input",{type:"checkbox",checked:Fa,onChange:o=>Xt(o.target.checked),className:"rounded"}),t.jsx(zt,{className:"h-4 w-4"}),"Imprimir ?"]}),Fa&&t.jsxs("select",{value:rt||(E==null?void 0:E.formato_cierre_caja)||"pos_80mm",onChange:o=>to(o.target.value),className:"h-9 border border-slate-300 rounded px-2 text-xs font-bold bg-white",title:"Papel del impreso — se recuerda en esta PC",children:[t.jsx("option",{value:"pos_80mm",children:"📑 Ticket 80mm"}),t.jsx("option",{value:"carta",children:"📄 Carta (8.5 x 11)"})]}),t.jsxs(ra,{onClick:La,disabled:st,className:"bg-morla-blue hover:bg-morla-blue/90 text-white gap-2",children:[st?t.jsx(Za,{className:"h-4 w-4 animate-spin"}):t.jsx(To,{className:"h-4 w-4"}),"F8 - Grabar y Cerrar ",sa?"Caja":"Turno"]})]}),i&&t.jsxs("div",{className:`mt-3 p-3 rounded-lg text-center font-bold text-sm ${k-B===0?"bg-green-100 text-green-700":k-B<0?"bg-red-100 text-red-700":"bg-yellow-100 text-yellow-700"}`,children:["Diferencia: ",n(k-B),k-B===0&&" ✓ Cuadra",k-B<0&&" (Faltante)",k-B>0&&" (Sobrante)"]})]}):t.jsxs("div",{className:"flex-grow flex flex-col items-center justify-center gap-4",children:[t.jsxs(ra,{onClick:()=>Ia(!0),size:"lg",className:"bg-morla-blue hover:bg-morla-blue/90 text-white px-8 py-6 text-base gap-3 shadow-lg",children:[t.jsx(Vo,{className:"h-5 w-5"}),"Contar Efectivo y Cerrar ",sa?"Caja":"Turno"]}),t.jsxs("p",{className:"text-xs text-gray-400 text-center max-w-[260px]",children:["Se cuentan los billetes y al grabar el desglose ",sa?"la caja queda cerrada":"el turno queda cerrado","."]})]})})]}):null,t.jsxs("div",{className:"mt-4 border rounded-lg",children:[t.jsxs("button",{type:"button",onClick:()=>Kt(o=>!o),className:"w-full flex items-center justify-between px-4 py-2 text-left hover:bg-gray-50 transition-colors",children:[t.jsx("span",{className:"text-sm font-semibold text-gray-700",children:"Cierres anteriores"}),t.jsx(Lt,{className:`h-4 w-4 text-gray-400 transition-transform ${xa?"rotate-180":""}`})]}),xa&&t.jsxs("div",{className:"border-t max-h-72 overflow-y-auto",children:[nt.length===0?t.jsx("p",{className:"px-4 py-3 text-sm text-gray-400 italic",children:"No hay cierres grabados."}):t.jsxs(qt,{children:[t.jsx(Vt,{children:t.jsxs(pa,{children:[t.jsx(q,{className:"text-xs",children:"Fecha"}),t.jsx(q,{className:"text-xs",children:"Turno"}),t.jsx(q,{className:"text-xs",children:"Cajero"}),t.jsx(q,{className:"text-xs text-right",children:"Efectivo"}),t.jsx(q,{className:"text-xs text-right",children:"Contado"}),t.jsx(q,{className:"text-xs text-right",children:"Diferencia"}),t.jsx(q,{className:"text-xs text-right",children:" "})]})}),t.jsx(kt,{children:nt.map(o=>{const a=Number(o.diferencia)||0;return t.jsxs(pa,{children:[t.jsx(M,{className:"text-sm py-1.5",children:da(o.fecha)}),t.jsx(M,{className:"text-sm py-1.5",children:o.turno}),t.jsx(M,{className:"text-sm py-1.5 max-w-[160px] truncate",title:o.cajero_nombre,children:o.cajero_nombre}),t.jsx(M,{className:"text-sm py-1.5 text-right font-mono",children:n(o.efectivo_en_caja)}),t.jsx(M,{className:"text-sm py-1.5 text-right font-mono",children:n(o.total_desglose)}),t.jsx(M,{className:`text-sm py-1.5 text-right font-mono ${Math.abs(a)<.005?"text-green-600":a<0?"text-red-600":"text-amber-600"}`,children:n(a)}),t.jsx(M,{className:"text-right py-1.5",children:t.jsxs(ra,{size:"sm",variant:"outline",className:"h-7 gap-1.5 text-xs",disabled:bt===o.id,onClick:()=>so(o),children:[bt===o.id?t.jsx(Za,{className:"h-3.5 w-3.5 animate-spin"}):t.jsx(zt,{className:"h-3.5 w-3.5"})," Reimprimir"]})})]},o.id)})})]}),t.jsx("p",{className:"px-4 py-2 text-[11px] text-gray-400 italic border-t",children:"Sale marcado como reimpresión. Los cierres grabados desde hoy salen idénticos al original; los anteriores reconstruyen el desglose con los movimientos de esa fecha, y el efectivo y el conteo de billetes son siempre los que quedaron grabados."})]})]}),t.jsx("div",{className:"mt-auto pt-4 flex justify-end items-center space-x-4 border-t",children:t.jsxs(ra,{variant:"outline",onClick:()=>Sa("cierre-caja"),className:"gap-2",children:[t.jsx(So,{className:"h-4 w-4"})," ESC - Salir"]})})]})})]})};export{oe as default};
