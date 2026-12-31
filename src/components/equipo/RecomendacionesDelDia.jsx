import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { ToastAction } from '@/components/ui/toast';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { Sparkles, RefreshCw, Film, X, EyeOff, Wand2 } from 'lucide-react';
import { EncargoArte } from '@/components/equipo/EncargoArte';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { subirClip } from '@/lib/subirClip';
import { ideaSinGuion, avanceSemana } from '@/lib/videoSinGuion';

// Qué promocionar hoy.
//
// El dueño lo dijo así: "de los productos que Hermes diariamente me recomienda
// promocionar, yo poder elegir uno o dos y que se lo envíe al Comercial-
// Creativo". El cerebro que elige llevaba meses hecho —mira margen, rotación
// de 30 y 60 días, existencia y capital dormido— y no estaba enchufado a
// nada. Esto es el enchufe.
//
// Cada pieza llega con su PORQUÉ escrito. Una lista de códigos y márgenes
// obliga a hacer la cuenta mental cada mañana; "tienes RD$5,566 dormidos ahí"
// se decide de un vistazo.
//
// No hay tarjeta de autorización: la autorización es el clic. La tarjeta
// ámbar existe para cuando Hermes propone por su cuenta.

const MAX = 2;
const POR_TANDA = 5;

export function RecomendacionesDelDia({ onEncargado, onUsar, onArteGratis = null, trabajos, enfocar, pausarRetomar = false }) {
  const { toast } = useToast();
  // >>> LA LISTA ENTERA, DE CINCO EN CINCO <<<
  // Antes se pedían 5 y el botón de refrescar volvía a pedir las mismas 5:
  // el dueño le daba y no cambiaba nada. Ahora se pide la lista completa
  // —ya viene ordenada por rondas: la mejor de cada tipo, después la segunda
  // de cada tipo...— y el botón pasa a la tanda siguiente. Al llegar al final
  // vuelve a pedirla, por si algo cambió mientras tanto.
  const [todas, setTodas] = useState([]);
  const [tanda, setTanda] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [elegidos, setElegidos] = useState([]);
  const [enfoque, setEnfoque] = useState('');
  const [formato, setFormato] = useState('historia');
  // (04/10/2026) "No siempre quiero competir por precio": sin descuento, el
  // Creativo no lo menciona y al publicar no nace código.
  // (05/10/2026) "El 5% de descuento solo se activará de manera manual": desmarcada.
  const [conDescuento, setConDescuento] = useState(false);
  // (04/10/2026) "Reel con tu video": clips del teléfono que el Creativo usa
  // en vez de generar tomas (sql/reel_con_tus_videos.sql).
  const { tenantId } = useAuth();
  const [clips, setClips] = useState([]);          // [{ nombre, url }]
  const [subiendo, setSubiendo] = useState(null);  // { nombre, pct }
  const entradaClip = useRef(null);

  const elegirClips = async (files) => {
    const lista = Array.from(files || []);
    if (entradaClip.current) entradaClip.current.value = '';
    for (const f of lista) {
      if (clips.length >= 4) { toast({ title: 'Máximo 4 clips por reel' }); break; }
      setSubiendo({ nombre: f.name, pct: 0 });
      try {
        const url = await subirClip(f, tenantId, (pct) => setSubiendo({ nombre: f.name, pct }));
        setClips((xs) => [...xs, { nombre: f.name, url }].slice(0, 4));
      } catch (e) {
        toast({ variant: 'destructive', title: `No se subió ${f.name}`, description: e.message, duration: 10000 });
      }
    }
    setSubiendo(null);
  };
  const [enviando, setEnviando] = useState(false);
  // El encargo en curso: se sigue aquí mismo hasta que la pieza llega. Ya no
  // va a "Esperando tu aprobación" ni por el canal de Hermes.
  const [encargo, setEncargo] = useState(null);
  // Los que el dueño ya cerró o ya usó: no se le vuelven a poner delante
  // cada vez que el panel se refresca, ni al volver a abrir la página. Se
  // guardan en este navegador; si no se puede, se recuerdan hasta recargar.
  const [ignorados, setIgnorados] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem('equipo_encargos_cerrados') || '[]')); }
    catch { return new Set(); }
  });
  const ignorar = (id) => setIgnorados((s) => {
    const n = new Set(s).add(id);
    try { localStorage.setItem('equipo_encargos_cerrados', JSON.stringify([...n].slice(-50))); } catch { /* sin almacenamiento */ }
    return n;
  });

  // >>> SI LA PÁGINA SE RECARGÓ A MITAD DE UN ENCARGO, SE RETOMA <<<
  // La tarjeta del encargo vive en la memoria de la pantalla. Sin esto, un F5
  // mientras el creativo trabaja la hacía desaparecer, y la pieza quedaba
  // solo en "Esperando tu aprobación" — donde aprobarla NO llena el
  // formulario de publicar.
  //
  // Y lo mismo con una pieza YA ACEPTADA en las últimas 12 horas: el
  // formulario de publicar vive en la memoria de la pantalla y se vacía al
  // recargar. La pieza ya no sale en la barra (lo encargado se esconde 14
  // días), así que sin esto no había forma de recuperarla.
  useEffect(() => {
    if (encargo || pausarRetomar || !Array.isArray(trabajos)) return;
    const ahora = Date.now();
    const delPanel = (w) => w.origin_platform === 'panel' && w.tipo === 'promocion' && !ignorados.has(w.id);
    const vivo = trabajos.find((w) => delPanel(w)
      && ['pending', 'processing', 'waiting_approval'].includes(w.estado)
      && ahora - new Date(w.creado_en).getTime() < 24 * 3600 * 1000);
    const aceptada = !vivo && trabajos.find((w) => delPanel(w)
      && w.estado === 'completed'
      && w.resultado?.estado === 'arte' && w.resultado?.arte_imagen_id
      && w.terminado_en && ahora - new Date(w.terminado_en).getTime() < 12 * 3600 * 1000);
    const retomar = vivo || aceptada;
    // Sin las piezas: la tarjeta las busca por el código que va en el pedido.
    if (retomar) setEncargo({ trabajoId: retomar.id, productos: [] });
  }, [trabajos, encargo, ignorados, pausarRetomar]);

  // (21/11/2026) Publicada en el Paso 3: la tarjeta de esa pieza se cierra y
  // no se retoma (antes seguía ofreciendo "Volver a usarla").
  useEffect(() => {
    const f = (ev) => {
      // Una publicación general (sin pieza) no cierra el encargo abierto.
      if (!ev?.detail?.productoId) return;
      setEncargo((e) => {
        if (e?.trabajoId) ignorar(e.trabajoId);
        return null;
      });
    };
    window.addEventListener('equipo-ia:publicada', f);
    return () => window.removeEventListener('equipo-ia:publicada', f);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // >>> CUANDO LA LISTA GENERAL MANDA AQUÍ <<<
  // Las promociones del panel ya no se aprueban en "Esperando tu
  // aprobación": se aprueban aquí, en el paso 2. Aquella lista solo avisa y
  // trae el encargo hasta esta tarjeta — aunque el dueño lo hubiera cerrado,
  // porque ahora lo está pidiendo él.
  const caja = useRef(null);
  useEffect(() => {
    if (!enfocar?.trabajoId) return;
    setEncargo((e) => (e?.trabajoId === enfocar.trabajoId ? e : { trabajoId: enfocar.trabajoId, productos: [] }));
    caja.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [enfocar]);

  const cargar = useCallback(() => {
    setCargando(true);
    supabase.rpc('equipo_candidatos_promocion', { p_limite: 40 })
      .then(({ data, error }) => {
        setCargando(false);
        if (error) return;
        setTodas(Array.isArray(data) ? data : []);
        setTanda(0);
        setElegidos([]);
      });
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  // >>> UNA FOTO NUEVA = UNA CANDIDATA MÁS <<<
  // Aquí solo salen piezas con foto. Cuando "Fotos del día" avisa que se
  // puso una (desde la pantalla o desde la app móvil), la lista se vuelve a
  // pedir SIN soltar lo que el dueño ya marcó ni moverle la tanda.
  useEffect(() => {
    const alPonerFoto = () => {
      supabase.rpc('equipo_candidatos_promocion', { p_limite: 40 })
        .then(({ data, error }) => {
          if (error || !Array.isArray(data)) return;
          setTodas(data);
          setElegidos((s) => s.filter((id) => data.some((p) => p.id === id)));
          setTanda((t) => (t * POR_TANDA < data.length ? t : 0));
        });
    };
    window.addEventListener('equipo-ia:foto-puesta', alPonerFoto);
    // (06/10/2026) Y cuando algo se manda a publicar o Hermes encarga las del
    // día: el Filtro Navi seguía aquí ya programado porque la lista se pidió
    // antes y nadie la volvía a pedir.
    window.addEventListener('equipo-ia:candidatas-cambian', alPonerFoto);
    return () => {
      window.removeEventListener('equipo-ia:foto-puesta', alPonerFoto);
      window.removeEventListener('equipo-ia:candidatas-cambian', alPonerFoto);
    };
  }, []);

  // Un encargo nuevo (del dueño o de Hermes) saca la pieza de la lista.
  const firmaTrabajos = (trabajos || []).filter((w) => w.tipo === 'promocion').map((w) => w.id).sort().join(',');
  const primeraFirma = useRef(true);
  useEffect(() => {
    if (primeraFirma.current) { primeraFirma.current = false; return; }
    window.dispatchEvent(new CustomEvent('equipo-ia:candidatas-cambian'));
  }, [firmaTrabajos]);

  // >>> TU VIDEO DE LA SEMANA (07/12/2026) <<<
  // Del video de tendencias 2027: lo que más vende es la persona del negocio en
  // cámara, sin guion. Hasta hoy no se había hecho ni un reel con «Subir mi
  // video». Meta: 2 por semana; las dos primeras recomendadas, con qué decir.
  const [videosSemana, setVideosSemana] = useState(null);
  useEffect(() => {
    let vivo = true;
    supabase.rpc('equipo_videos_propios_semana')
      .then(({ data, error }) => { if (vivo && !error) setVideosSemana(Number(data) || 0); }, () => {});
    return () => { vivo = false; };
  }, [firmaTrabajos]);
  const paraGrabar = todas.slice(0, 2);
  const firmaGrabar = paraGrabar.map((p) => p.id).join(',');
  const [motosDe, setMotosDe] = useState({});
  useEffect(() => {
    let vivo = true;
    for (const p of paraGrabar) {
      if (motosDe[p.id]) continue;
      supabase.rpc('equipo_datos_arte', { p_producto: p.id })
        .then(({ data }) => { if (vivo) setMotosDe((m) => ({ ...m, [p.id]: data?.modelos || [] })); }, () => {});
    }
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaGrabar]);
  const avance = avanceSemana(videosSemana);
  const grabarEsta = (p) => {
    setElegidos([p.id]);
    toast({ title: 'Elegida para tu video', description: 'Abajo sale «Subir mi video»: graba con el teléfono en vertical y súbelo.' });
  };

  const totalTandas = Math.max(1, Math.ceil(todas.length / POR_TANDA));
  const lista = todas.slice(tanda * POR_TANDA, (tanda + 1) * POR_TANDA);

  // Lo elegido se conserva al pasar de tanda: así se puede escoger una de la
  // primera y otra de la tercera. Abajo se dice cuáles, porque la elegida
  // puede no estar a la vista.
  const otras = () => {
    if (tanda + 1 < totalTandas) setTanda((t) => t + 1);
    else cargar();
  };
  const nombresElegidos = todas.filter((p) => elegidos.includes(p.id)).map((p) => p.descripcion);

  const alternar = (id) => setElegidos((s) => {
    if (s.includes(id)) return s.filter((x) => x !== id);
    if (s.length >= MAX) return s;   // dos como mucho: es una promoción, no un catálogo
    return [...s, id];
  });

  // >>> "NO PROMOCIONAR" (03/12/2026) <<<
  // El dueño: "hay productos tan comunes que no vale la pena hacer sus
  // promociones". Sale de la lista para siempre (Paso 1 y Hermes) hasta que se
  // le dé "volver a proponer" abajo.
  const [noPromo, setNoPromo] = useState([]);
  const [verNoPromo, setVerNoPromo] = useState(false);
  const ocupadoNoPromo = useRef(new Set()); // un doble clic no manda dos veces
  const cargarNoPromo = useCallback(() => {
    supabase.rpc('equipo_no_promocionar_lista').then(({ data, error }) => {
      if (!error && Array.isArray(data)) setNoPromo(data);
    });
  }, []);
  useEffect(() => { cargarNoPromo(); }, [cargarNoPromo]);

  const volverAPromocionar = async (prod) => {
    const id = prod.producto_id || prod.id;
    if (ocupadoNoPromo.current.has(id)) return;
    ocupadoNoPromo.current.add(id);
    const { data, error } = await supabase.rpc('equipo_volver_a_promocionar', { p_producto_id: id });
    ocupadoNoPromo.current.delete(id);
    if (error || !data?.ok) {
      toast({ variant: 'destructive', title: 'No se pudo', description: error?.message || 'No estaba marcada.' });
      return;
    }
    toast({ title: 'Vuelve a proponerse', description: prod.descripcion });
    cargarNoPromo();
    window.dispatchEvent(new CustomEvent('equipo-ia:candidatas-cambian'));
  };

  const noPromocionar = async (prod) => {
    if (ocupadoNoPromo.current.has(prod.id)) return;
    ocupadoNoPromo.current.add(prod.id);
    const { data, error } = await supabase.rpc('equipo_no_promocionar', { p_producto_id: prod.id });
    ocupadoNoPromo.current.delete(prod.id);
    if (error || !data?.ok) {
      toast({ variant: 'destructive', title: 'No se pudo', description: error?.message || 'Inténtalo otra vez.' });
      return;
    }
    // Fuera de la lista y de lo elegido, sin mover la tanda.
    setTodas((xs) => {
      const quedan = xs.filter((x) => x.id !== prod.id);
      // Si era la única de la última tanda, se vuelve a la anterior.
      setTanda((t) => (t * POR_TANDA < quedan.length ? t : Math.max(0, Math.ceil(quedan.length / POR_TANDA) - 1)));
      return quedan;
    });
    setElegidos((xs) => xs.filter((x) => x !== prod.id));
    cargarNoPromo();
    toast({
      title: 'No se promociona más',
      description: `${prod.descripcion}. Ni aquí ni en lo que elige Hermes.`,
      action: (
        <ToastAction altText="Deshacer" onClick={() => volverAPromocionar({ producto_id: prod.id, descripcion: prod.descripcion })}>
          Deshacer
        </ToastAction>
      ),
    });
  };

  const encargar = async () => {
    if (!elegidos.length || enviando) return;
    // Las piezas elegidas, ANTES de recargar la lista: el formulario de
    // publicar las necesita (código, precio, existencia del sistema) y
    // cargar() vacía la selección.
    const piezasElegidas = todas.filter((p) => elegidos.includes(p.id))
      .sort((a, b) => Number(b.precio || 0) - Number(a.precio || 0));
    setEnviando(true);
    const { data, error } = await supabase.rpc('equipo_encargar_promocion', {
      p_producto_ids: elegidos,
      p_enfoque: enfoque.trim() || null,
      p_formato: formato,
      p_con_descuento: conDescuento,
      p_clips: clips.length ? clips.map((c) => c.url) : null,
    });
    setEnviando(false);
    if (error) {
      toast({ variant: 'destructive', title: 'No se pudo encargar', description: error.message });
      return;
    }
    // Un ok que no hizo nada es peor que un error: el error se ve. La base
    // es idempotente por pieza, enfoque y día, así que volver a mandar lo
    // mismo devuelve el trabajo de antes SIN encargar nada — y hasta hoy
    // esto cantaba "Encargado" igual. El dueño se quedaba mirando un panel
    // vacío convencido de que venía en camino.
    if (data?.duplicado) {
      toast({
        title: 'Eso ya se encargó hoy',
        description: 'Te enseño aquí mismo cómo va. Si quieres otro distinto, cámbiale el enfoque.',
      });
    } else {
      toast({
        title: data?.revivido ? 'Reenviado al Comercial-Creativo' : 'Encargado al Comercial-Creativo',
        description: 'Te enseño la pieza aquí mismo en cuanto esté.',
      });
    }
    setClips([]);
    // Duplicado o no, hay un trabajo: se sigue igual.
    if (data?.trabajo_id) {
      setEncargo({ trabajoId: data.trabajo_id, productos: piezasElegidas });
    }
    setEnfoque('');
    cargar();
    if (onEncargado) onEncargado(data?.trabajo_id);
  };

  return (
    <div ref={caja} className="mb-4 scroll-mt-4 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      {/* El título, el para qué y el refresco, todo en un renglón: la barra
          está arriba del todo y cada línea que ocupe empuja lo demás. */}
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
          <Sparkles className="h-4 w-4 text-violet-500" />
          Paso 1 · Qué promocionar hoy
        </span>
        <p className="flex-1 text-[11px] text-slate-500">
          Elige una o dos y se las mando al Comercial-Creativo. No se publica nada:
          vuelve a ti para que lo apruebes.
        </p>
        {todas.length > POR_TANDA && (
          <span className="text-[10px] text-slate-400">
            {tanda + 1} de {totalTandas}
          </span>
        )}
        <button type="button" onClick={otras} disabled={cargando}
          title={tanda + 1 < totalTandas ? 'Ver otras cinco' : 'Volver a las primeras'}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40">
          <RefreshCw className={`h-3.5 w-3.5 ${cargando ? 'animate-spin' : ''}`} />
          {tanda + 1 < totalTandas ? 'Otras' : 'Primeras'}
        </button>
      </div>

      {!cargando && videosSemana !== null && paraGrabar.length > 0 && (
        <div className="mb-2 rounded-lg border border-red-100 bg-red-50/50 p-2 text-[11px]">
          <p className="flex flex-wrap items-center gap-x-2 font-semibold text-red-800">
            <Film className="h-3.5 w-3.5" />
            Tu video de la semana: {avance.hechos} de {avance.meta}{avance.listo ? ' ✅' : ''}
            <span className="font-normal text-slate-500">
              Tú o un empleado en el mostrador, 15 segundos, sin guion: lo que más vende en 2027.
            </span>
          </p>
          {!avance.listo && (
            <div className="mt-1 space-y-1">
              {paraGrabar.map((p) => {
                const idea = ideaSinGuion(p.descripcion, motosDe[p.id]);
                return (
                  <div key={p.id} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 text-slate-700">
                      <b>{p.descripcion}</b>
                      {idea && <> · con la pieza en la mano di: <i>«{idea}»</i> y enséñala de cerca.</>}
                    </span>
                    <button type="button" onClick={() => grabarEsta(p)} disabled={enviando}
                      className="rounded-md border border-red-300 bg-white px-2 py-0.5 font-bold text-red-700 hover:bg-red-100 disabled:opacity-50">
                      Grabar esta
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {cargando && <p className="py-2 text-center text-[11px] text-slate-400">Mirando el catálogo…</p>}

      {!cargando && lista.length === 0 && (
        <p className="py-2 text-center text-[11px] text-slate-400">
          Nada que recomendar ahora mismo. Lo que ya se mandó a publicar en
          los últimos 60 días, lo elegido para hoy y lo marcado «No promocionar» no sale.
        </p>
      )}

      {/* Las cinco en fila. En pantalla chica bajan a tres, a dos y a una:
          mejor eso que una barra que se salga por el lado. */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {lista.map((p) => {
          const puesto = elegidos.includes(p.id);
          const lleno = elegidos.length >= MAX && !puesto;
          return (
            <div key={p.id} className="relative">
            <button
              type="button"
              onClick={() => alternar(p.id)}
              disabled={lleno}
              title={p.razon}
              className={`flex h-full w-full items-start gap-2 rounded border p-2 pb-5 text-left transition ${
                puesto ? 'border-violet-400 bg-violet-50' : 'border-slate-200 bg-white hover:border-slate-300'
              } ${lleno ? 'opacity-40' : ''}`}
            >
              <img src={p.imagen_url} alt={p.descripcion}
                className="h-11 w-11 shrink-0 rounded border border-slate-200 object-contain" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-bold leading-tight text-slate-800">{p.descripcion}</p>
                <p className="text-[10px] text-slate-500">
                  RD${Number(p.precio || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                  {' · '}{p.codigo}
                </p>
                {/* El porqué. Es lo único que hace que esto sea una
                    recomendación y no un listado. Recortado a tres renglones
                    para que las cinco tarjetas midan igual; el completo sale
                    al pasar el mouse por encima. */}
                <p className="mt-0.5 line-clamp-3 text-[10px] leading-snug text-violet-700">{p.razon}</p>
              </div>
              <span className={`mt-0.5 h-4 w-4 shrink-0 rounded border ${
                puesto ? 'border-violet-500 bg-violet-500' : 'border-slate-300'}`}>
                {puesto && <span className="block text-center text-[10px] leading-4 text-white">✓</span>}
              </span>
            </button>
            <button type="button" onClick={() => noPromocionar(p)}
              title="No promocionar esta pieza (es muy común). Sale de la lista y Hermes no la elige."
              className="absolute bottom-1 right-1 flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-semibold text-slate-400 hover:bg-red-50 hover:text-red-600">
              <EyeOff className="h-3 w-3" /> No promocionar
            </button>
            </div>
          );
        })}
      </div>

      {noPromo.length > 0 && (
        <div className="mt-1.5 text-[10px] text-slate-500">
          <button type="button" onClick={() => setVerNoPromo((v) => !v)} className="font-semibold hover:text-slate-800 hover:underline">
            No se promocionan ({noPromo.length}) {verNoPromo ? '▲' : '▼'}
          </button>
          {verNoPromo && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {noPromo.map((x) => (
                <span key={x.producto_id} className="flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5">
                  <span className="max-w-[220px] truncate" title={x.descripcion}>{x.descripcion}</span>
                  <button type="button" onClick={() => volverAPromocionar(x)}
                    className="font-semibold text-violet-700 hover:underline">volver a proponer</button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {elegidos.length > 0 && (
        // Formato, enfoque y botón en una sola fila debajo de las tarjetas.
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2">
          <span className="max-w-full truncate text-[10px] font-semibold text-violet-700"
            title={nombresElegidos.join(' · ')}>
            Elegidas: {nombresElegidos.join(' · ')}
          </span>
          <div className="flex gap-1">
            {[['historia', 'Historia 9:16'], ['feed', 'Feed cuadrado']].map(([v, txt]) => (
              <button key={v} type="button" onClick={() => setFormato(v)}
                className={`rounded px-2.5 py-1 text-[10px] font-bold ${
                  formato === v ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {txt}
              </button>
            ))}
          </div>
          <label className="flex cursor-pointer items-center gap-1 rounded bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-700"
            title="Sin descuento: no se menciona descuento ni código en textos ni en el reel">
            <input type="checkbox" checked={conDescuento} onChange={(e) => setConDescuento(e.target.checked)} />
            Con 5% de descuento
          </label>
          <Input value={enfoque} onChange={(e) => setEnfoque(e.target.value)}
            placeholder="Enfoque, opcional. Ej.: para el que le está fallando el arranque."
            className="h-8 min-w-[220px] flex-1 text-xs" />
          {/* Con UNA pieza elegida se pueden subir videos propios: el reel se
              hace con ellos (la pieza real, y solo se paga la voz). */}
          {elegidos.length === 1 && (
            <>
              <input ref={entradaClip} type="file" accept="video/*" multiple className="hidden"
                onChange={(e) => elegirClips(e.target.files)} />
              <button type="button" disabled={!!subiendo || enviando || clips.length >= 4}
                onClick={() => entradaClip.current?.click()}
                title="Clips grabados con el teléfono, en vertical, de 5 a 20 segundos (hasta 4)"
                className="flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-1 text-[10px] font-bold text-red-700 hover:bg-red-100 disabled:opacity-50">
                <Film className="h-3.5 w-3.5" />
                {subiendo ? `Subiendo ${subiendo.pct}%…` : clips.length ? 'Otro video' : 'Subir mi video'}
              </button>
            </>
          )}
          {/* (06/12/2026) La misma pieza, dibujada gratis con la plantilla (sin IA de
              imágenes): abre «Arte gratis con plantilla» con ella cargada. No encarga nada. */}
          {elegidos.length === 1 && onArteGratis && !clips.length && (
            <button type="button" disabled={enviando}
              onClick={() => { const p = todas.find((x) => x.id === elegidos[0]); if (p) onArteGratis(p); }}
              title="Dibuja esta pieza gratis con la plantilla (US$0, sin IA de imágenes)"
              className="flex h-8 items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50">
              <Wand2 className="h-3.5 w-3.5" /> Arte gratis con plantilla
            </button>
          )}
          <Button type="button" size="sm" disabled={enviando || !!subiendo} onClick={encargar}>
            {enviando ? 'Encargando…'
              : clips.length ? `Encargar el reel con ${clips.length === 1 ? 'mi video' : `mis ${clips.length} videos`}`
                : `Encargar ${elegidos.length === 1 ? 'esta pieza' : 'estas dos'} al Comercial-Creativo`}
          </Button>
          {clips.length > 0 && (
            <div className="flex w-full flex-wrap gap-1">
              {clips.map((c, i) => (
                <span key={c.url} className="flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-[10px] text-red-800">
                  <Film className="h-3 w-3" /> Clip {i + 1}: {c.nombre}
                  <button type="button" onClick={() => setClips((xs) => xs.filter((x) => x.url !== c.url))}
                    title="Quitar este clip" className="hover:text-red-600"><X className="h-3 w-3" /></button>
                </span>
              ))}
              <span className="text-[10px] text-slate-500">
                El Creativo mira tus clips, escribe el guion y tú lo revisas en el Paso 2 antes de hacer el reel.
              </span>
            </div>
          )}
        </div>
      )}

      {/* La pieza del encargo, aquí mismo: sin pasar por el canal de Hermes.
          Al usarla, llena el formulario de "Publicar una promoción". */}
      {encargo && (
        <EncargoArte
          key={encargo.trabajoId}
          trabajoId={encargo.trabajoId}
          productos={encargo.productos}
          onUsar={(prefill) => {
            if (onUsar) onUsar(prefill);
            ignorar(encargo.trabajoId);
            setEncargo(null);
          }}
          onCerrar={() => {
            ignorar(encargo.trabajoId);
            setEncargo(null);
          }}
          // El trabado queda cerrado y se sigue el nuevo, con las mismas piezas.
          onReencargado={(nuevoId) => {
            ignorar(encargo.trabajoId);
            setEncargo({ trabajoId: nuevoId, productos: encargo.productos });
          }}
        />
      )}
    </div>
  );
}

export default RecomendacionesDelDia;
