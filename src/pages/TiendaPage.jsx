import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Helmet } from 'react-helmet';
import { Search, Store, ChevronLeft, ShoppingCart, MessageCircle, Share2, X, BellRing } from 'lucide-react';
import {
  fetchTiendaConfig, fetchMotosTienda, fetchCatalogoTienda, fetchFichaTienda, buildWhatsAppUrl,
} from '@/services/ecommerceService';
import { dominioDeTienda } from '@/lib/sitioNegocio';
import {
  leerEstadoUrl, urlDeEstado, slugDeRuta, agregarAlCarrito, cambiarCantidad, quitarDelCarrito,
  unidades, carritoGuardado, formatoRD,
} from '@/lib/tiendaCatalogo';
import ImagenPieza from '@/components/tienda/ImagenPieza';
import AvisoTienda from '@/components/tienda/AvisoTienda';
import CarritoTienda from '@/components/tienda/CarritoTienda';

// ============================================================
// Tienda pública (08/12/2026, revisión «Mi moto»).
// Solo lo publicado de la empresa del dominio. Mi moto (marca → modelo) sale de
// los modelos de la empresa con piezas publicadas; disponibles primero y los
// agotados a un toque, con «Avísame cuando vuelva». Todo el filtro vive en la
// URL: el enlace se comparte (y lo manda el agente) y abre la tienda igual.
// El carrito pide por WhatsApp: es una solicitud, no compra ni reserva.
// ============================================================

const POR_PAGINA = 24;
const CLAVE_ESTADO = 'motoflow_tienda_estado';

const precioTexto = (p) => (Number(p) > 0 ? formatoRD(p) : 'Precio a consultar');

// Nombre de la tienda en dos tonos, como el letrero: «REPUESTOS» / «MORLA».
function Letrero({ nombre }) {
  const partes = String(nombre || 'Tienda').trim().split(/\s+/);
  const ultima = partes.length > 1 ? partes.pop() : '';
  return (
    <div className="font-extrabold leading-[1.05] tracking-wide text-white text-sm sm:text-base">
      {partes.join(' ')}{ultima && <><br /><b className="text-[#fead58] text-lg sm:text-xl">{ultima}</b></>}
    </div>
  );
}

function Moto() {
  return (
    <svg className="hidden sm:block w-44 text-[#ffc382]" viewBox="0 0 220 120" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="47" cy="82" r="25" /><circle cx="178" cy="82" r="25" />
      <path d="m47 82 30-42 36 42H47m66 0 26-35h-38l-11-8H62m77 8 14-22h23m-24 0 26 57M79 40l13 12 16-9h26m-27 40 11 12h21" />
    </svg>
  );
}

function MiMoto({ motos, estado, onElegir }) {
  const marca = motos?.find((m) => m.slug === estado.marca) || null;
  return (
    <section className="rounded-2xl bg-gradient-to-r from-[#183350] to-[#233c59] text-white p-5 sm:p-7 flex items-center gap-6">
      <div className="flex-1 min-w-0">
        <div className="text-xs font-extrabold tracking-[0.12em] text-[#ffc382]">REPUESTOS POR MODELO</div>
        <h2 className="text-2xl sm:text-4xl font-extrabold leading-tight mt-1 text-white">Encuentra piezas para tu moto</h2>
        <p className="text-[#e0ebf6] text-sm mt-1.5 mb-3">Elige tu modelo y mira primero lo que hay disponible.</p>
        {motos === null ? (
          <p className="text-sm text-[#e0ebf6]">Cargando modelos…</p>
        ) : motos.length === 0 ? (
          <p className="text-sm text-[#e0ebf6]">Todavía no hay modelos con piezas publicadas. Busca tu pieza por nombre.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-lg">
            <label className="block">
              <span className="text-xs font-semibold">Marca</span>
              <select aria-label="Marca de tu moto" value={estado.marca} onChange={(e) => onElegir(e.target.value, '')}
                className="mt-1 w-full rounded-lg bg-white text-[#152b42] font-bold px-3 py-2.5">
                <option value="">Todas las marcas</option>
                {motos.map((m) => <option key={m.slug} value={m.slug}>{m.marca}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold">Modelo</span>
              <select aria-label="Modelo de tu moto" value={estado.moto} disabled={!marca} onChange={(e) => onElegir(estado.marca, e.target.value)}
                className="mt-1 w-full rounded-lg bg-white text-[#152b42] font-bold px-3 py-2.5 disabled:opacity-60">
                <option value="">{marca ? 'Elige el modelo' : 'Primero la marca'}</option>
                {(marca?.modelos || []).map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {m.nombre} · {m.disponibles > 0 ? `${m.disponibles} disponible${m.disponibles === 1 ? '' : 's'}` : 'agotadas'}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>
      <Moto />
    </section>
  );
}

function Tarjeta({ p, enCarrito, onVer, onAgregar, onAvisar }) {
  const hay = Number(p.existencia) > 0;
  const lleno = hay && enCarrito >= Math.floor(p.existencia);
  return (
    <article className="bg-white border border-[#d8e1e8] rounded-2xl overflow-hidden flex flex-col" data-codigo={p.codigo}>
      <button onClick={() => onVer(p)} className="block aspect-[4/3] w-full overflow-hidden" aria-label={`Ver ${p.descripcion}`}>
        <ImagenPieza producto={p} />
      </button>
      <div className="p-3 flex-1 flex flex-col gap-1">
        <div className={`text-xs font-bold ${hay ? 'text-[#206145]' : 'text-[#8a4a13]'}`}>{hay ? 'Disponible' : 'Agotado'}</div>
        <button onClick={() => onVer(p)} className="text-left text-sm font-semibold text-[#142334] line-clamp-2 hover:underline">{p.descripcion}</button>
        <p className="text-[11px] text-[#546579]">Código {p.codigo}{p.marca_nombre ? ` · ${p.marca_nombre}` : ''}</p>
        <p className="mt-auto pt-1 text-lg font-extrabold text-[#142334]">{precioTexto(p.precio)}</p>
        {hay ? (
          <button onClick={() => onAgregar(p)} disabled={lleno}
            className="rounded-lg border border-[#e68e37] bg-[#ffba70] py-2 text-sm font-bold text-[#1c2a38] disabled:bg-[#e9eef2] disabled:border-[#d8e1e8] disabled:text-[#46596d]">
            {lleno ? 'Máximo en carrito' : 'Agregar al carrito'}
          </button>
        ) : (
          <button onClick={() => onAvisar(p)} className="rounded-lg border border-[#d8e1e8] bg-white py-2 text-sm font-bold text-[#223c56] flex items-center justify-center gap-1.5">
            <BellRing className="w-3.5 h-3.5" /> Avísame cuando vuelva
          </button>
        )}
      </div>
    </article>
  );
}

function Ficha({ p, enCarrito, telefono, onVolver, onAgregar, onAvisar, onMoto }) {
  const hay = Number(p.existencia) > 0;
  const lleno = hay && enCarrito >= Math.floor(p.existencia);
  const larga = p.ecommerce_descripcion && p.ecommerce_descripcion !== p.descripcion ? p.ecommerce_descripcion : '';
  return (
    <div>
      <button onClick={onVolver} className="flex items-center gap-1 text-sm text-[#314c65] mb-4"><ChevronLeft className="w-4 h-4" /> Volver al catálogo</button>
      <div className="bg-white border border-[#d8e1e8] rounded-2xl overflow-hidden grid md:grid-cols-2">
        <div className="aspect-square md:aspect-auto md:min-h-[380px]"><ImagenPieza producto={p} grande /></div>
        <div className="p-5 sm:p-7 flex flex-col gap-2">
          <div className={`text-sm font-bold ${hay ? 'text-[#206145]' : 'text-[#8a4a13]'}`}>{hay ? 'Disponible' : 'Agotado'}</div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#142334]">{p.descripcion}</h1>
          <p className="text-xs text-[#546579]">Código {p.codigo}{p.referencia ? ` · Ref. ${p.referencia}` : ''}{p.marca_nombre ? ` · ${p.marca_nombre}` : ''}</p>
          {larga && <p className="text-sm text-[#314c65] whitespace-pre-line">{larga}</p>}
          {p.compatibles?.length > 0 && (
            <div className="mt-1">
              <p className="text-xs font-semibold text-[#314c65] mb-1">Sirve para</p>
              <div className="flex flex-wrap gap-1.5">
                {p.compatibles.map((c) => (
                  <button key={`${c.marca_slug}-${c.modelo_slug}`} onClick={() => onMoto(c.marca_slug, c.modelo_slug)}
                    className="rounded-full border border-[#d8e1e8] px-2.5 py-1 text-xs text-[#223c56] hover:border-[#173754]">
                    {c.marca} {c.modelo}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="mt-3 rounded-xl bg-[#eff5fa] p-4">
            <p className="text-3xl font-extrabold text-[#142334]">{precioTexto(p.precio)}</p>
            {Number(p.precio) > 0 && <p className="text-[11px] text-[#546579] mb-3">ITBIS incluido</p>}
            {hay ? (
              <button onClick={() => onAgregar(p)} disabled={lleno}
                className="w-full rounded-lg border border-[#e68e37] bg-[#ffba70] py-3 font-bold text-[#1c2a38] disabled:bg-[#e9eef2] disabled:border-[#d8e1e8] disabled:text-[#46596d]">
                {lleno ? 'Máximo en carrito' : 'Agregar al carrito'}
              </button>
            ) : (
              <button onClick={() => onAvisar(p)} className="w-full rounded-lg bg-[#173754] py-3 font-bold text-white flex items-center justify-center gap-2">
                <BellRing className="w-4 h-4" /> Avísame cuando vuelva
              </button>
            )}
          </div>
          {telefono && (
            <a href={buildWhatsAppUrl(telefono, p)} target="_blank" rel="noopener noreferrer"
              className="mt-1 text-center rounded-lg border-2 border-green-600 text-green-700 py-2.5 text-sm font-bold flex items-center justify-center gap-2">
              <MessageCircle className="w-4 h-4" /> Preguntar por WhatsApp
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

const TiendaNotFound = () => (
  <div className="min-h-screen flex items-center justify-center bg-[#f1f5f8]">
    <div className="text-center max-w-md px-6">
      <Store className="w-12 h-12 mx-auto mb-4 text-[#9fb0c0]" />
      <h1 className="text-2xl font-bold text-[#142334] mb-2">Tienda no disponible</h1>
      <p className="text-[#546579] text-sm">Esta tienda no está disponible en este momento.</p>
    </div>
  </div>
);

export default function TiendaPage() {
  const dominio = useMemo(() => dominioDeTienda(window.location.hostname), []);
  const claveCarrito = `motoflow_tienda_carrito:${dominio}`;

  const [config, setConfig] = useState(null);
  const [cargandoTienda, setCargandoTienda] = useState(true);
  const [noExiste, setNoExiste] = useState(false);
  const [motos, setMotos] = useState(null);

  // El estado sale de la URL; si entra a /tienda pelado en la misma visita, el último.
  const [estado, setEstado] = useState(() => {
    const deUrl = leerEstadoUrl(window.location.search);
    if (window.location.search || slugDeRuta(window.location.pathname)) return deUrl;
    try { return { ...deUrl, ...leerEstadoUrl(sessionStorage.getItem(CLAVE_ESTADO) || '') }; } catch { return deUrl; }
  });
  const [texto, setTexto] = useState(estado.q);
  const [catalogo, setCatalogo] = useState(null);
  const [productos, setProductos] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [errorCatalogo, setErrorCatalogo] = useState(false);
  const pedido = useRef(0);

  const [slug, setSlug] = useState(() => slugDeRuta(window.location.pathname));
  const [ficha, setFicha] = useState(null);
  const [fichaNoEsta, setFichaNoEsta] = useState(false);

  const [carrito, setCarrito] = useState(() => {
    try { return carritoGuardado(localStorage.getItem(claveCarrito)); } catch { return []; }
  });
  const [carritoAbierto, setCarritoAbierto] = useState(false);
  const [entrega, setEntrega] = useState('retiro');
  const [aviso, setAviso] = useState(null);
  const [nota, setNota] = useState('');

  useEffect(() => { try { localStorage.setItem(claveCarrito, JSON.stringify(carrito)); } catch { /* sin espacio */ } }, [carrito, claveCarrito]);

  // ── La tienda y sus modelos ──
  useEffect(() => {
    (async () => {
      const cfg = await fetchTiendaConfig(dominio);
      if (!cfg || !cfg.feat_tienda) { setNoExiste(true); setCargandoTienda(false); return; }
      setConfig(cfg);
      setCargandoTienda(false);
      const m = await fetchMotosTienda(dominio);
      setMotos(m || []);
    })();
  }, [dominio]);

  // ── El estado a la URL (enlace para compartir) y a la sesión ──
  useEffect(() => {
    const qs = urlDeEstado(estado, '').replace(/^\?/, '');
    try { sessionStorage.setItem(CLAVE_ESTADO, qs); } catch { /* nada */ }
    if (slug) return;
    const url = urlDeEstado(estado);
    if (url !== window.location.pathname + window.location.search) window.history.replaceState({}, '', url);
  }, [estado, slug]);

  // ── Búsqueda con pausa ──
  useEffect(() => {
    const t = setTimeout(() => setEstado((e) => (e.q === texto.trim() ? e : { ...e, q: texto.trim(), tipo: '' })), 350);
    return () => clearTimeout(t);
  }, [texto]);

  // ── El catálogo ──
  const cargar = useCallback(async (desde) => {
    const n = ++pedido.current;
    setCargando(true);
    setErrorCatalogo(false);
    const r = await fetchCatalogoTienda(dominio, { ...estado, limite: POR_PAGINA, desde });
    if (n !== pedido.current) return;
    setCargando(false);
    if (!r) { setErrorCatalogo(true); return; }
    setCatalogo(r);
    setProductos((ant) => (desde === 0 ? (r.productos || []) : [...ant, ...(r.productos || [])]));
  }, [dominio, estado]);

  useEffect(() => { if (config) cargar(0); }, [config, cargar]);

  // ── La ficha (/tienda/<slug>) ──
  useEffect(() => {
    if (!config || !slug) { setFicha(null); setFichaNoEsta(false); return; }
    let vivo = true;
    fetchFichaTienda(dominio, slug).then((f) => {
      if (!vivo) return;
      setFicha(f);
      setFichaNoEsta(!f);
      // El enlace del aviso que manda el agente: /tienda/<slug>?avisar=1
      if (f && Number(f.existencia) <= 0 && new URLSearchParams(window.location.search).get('avisar') === '1') setAviso(f);
    });
    return () => { vivo = false; };
  }, [config, dominio, slug]);

  useEffect(() => {
    const atras = () => {
      setSlug(slugDeRuta(window.location.pathname));
      if (!slugDeRuta(window.location.pathname)) {
        const e = leerEstadoUrl(window.location.search);
        setEstado(e);
        setTexto(e.q);
      }
    };
    window.addEventListener('popstate', atras);
    return () => window.removeEventListener('popstate', atras);
  }, []);

  const verFicha = useCallback((p) => {
    if (!p?.slug) return;
    window.history.pushState({}, '', `/tienda/${encodeURIComponent(p.slug)}${urlDeEstado(estado, '')}`);
    setFicha(p);
    setSlug(p.slug);
    window.scrollTo({ top: 0 });
  }, [estado]);

  const volver = useCallback(() => {
    window.history.pushState({}, '', urlDeEstado(estado));
    setSlug('');
  }, [estado]);

  const elegirMoto = useCallback((marca, moto) => {
    setEstado((e) => ({ ...e, marca, moto: marca ? moto : '', tipo: '' }));
    if (slug) { window.history.pushState({}, '', urlDeEstado({ ...estado, marca, moto, tipo: '' })); setSlug(''); }
  }, [slug, estado]);

  const agregar = useCallback((p) => {
    const r = agregarAlCarrito(carrito, p);
    if (r.ok) { setCarrito(r.carrito); setNota(`${p.descripcion} en tu carrito.`); }
    else setNota(r.motivo === 'maximo' ? 'Ya tienes en el carrito todo lo que hay de esa pieza.' : 'No se pudo agregar.');
  }, [carrito]);

  const compartir = async () => {
    const url = window.location.origin + urlDeEstado(estado);
    try {
      if (navigator.share) await navigator.share({ title: config?.nombre, url });
      else { await navigator.clipboard.writeText(url); setNota('Enlace copiado.'); }
    } catch { /* canceló */ }
  };

  useEffect(() => { if (!nota) return undefined; const t = setTimeout(() => setNota(''), 2800); return () => clearTimeout(t); }, [nota]);

  if (cargandoTienda) {
    return <div className="min-h-screen flex items-center justify-center bg-[#f1f5f8] text-sm text-[#546579]">Cargando tienda…</div>;
  }
  if (noExiste) return <TiendaNotFound />;

  const marcaSel = motos?.find((m) => m.slug === estado.marca);
  const modeloSel = marcaSel?.modelos.find((m) => m.slug === estado.moto);
  const titulo = catalogo?.moto ? `Para ${catalogo.moto.marca} ${catalogo.moto.modelo}` : modeloSel ? `Para ${marcaSel.marca} ${modeloSel.nombre}` : estado.q ? `Resultados para «${estado.q}»` : 'Todo el catálogo';
  const enCarrito = (id) => carrito.find((l) => l.id === id)?.cantidad || 0;
  const hayFiltros = !!(estado.marca || estado.q || estado.tipo || estado.agotados);

  return (
    <div className="min-h-screen bg-[#f1f5f8] text-[#142334]">
      <Helmet>
        <title>{config?.nombre ? `${config.nombre} — Tienda` : 'Tienda'}</title>
        <meta name="description" content={`Repuestos de ${config?.nombre || 'nuestra tienda'} por modelo de moto. Consulta precios y disponibilidad.`} />
        <meta property="og:title" content={`${config?.nombre || 'Tienda'} — Repuestos por modelo`} />
        {config?.logo_url && <meta property="og:image" content={config.logo_url} />}
      </Helmet>

      <header className="bg-[#112236] text-white sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-3 grid grid-cols-[1fr_auto] sm:grid-cols-[auto_1fr_auto] gap-3 items-center">
          <a href="/tienda" onClick={(e) => { e.preventDefault(); setTexto(''); setEstado({ marca: '', moto: '', agotados: false, q: '', tipo: '' }); window.history.pushState({}, '', '/tienda'); setSlug(''); }}
            className="flex items-center gap-2" aria-label="Inicio de la tienda">
            {config?.logo_url ? <img src={config.logo_url} alt="" className="h-9 w-9 object-contain rounded bg-white" /> : null}
            <Letrero nombre={config?.nombre} />
          </a>
          <form className="flex row-start-2 col-span-2 sm:row-start-auto sm:col-span-1" role="search" onSubmit={(e) => { e.preventDefault(); setEstado((x) => ({ ...x, q: texto.trim(), tipo: '' })); if (slug) volver(); }}>
            <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar repuesto"
              placeholder="Busca una pieza: cable, freno, filtro…" className="min-w-0 w-full rounded-l-lg px-3 py-2.5 text-[#142334]" />
            <button className="rounded-r-lg bg-[#fead58] px-4 font-bold text-[#1c2a38]" aria-label="Buscar"><Search className="w-4 h-4" /></button>
          </form>
          <button onClick={() => setCarritoAbierto(true)} className="rounded-lg border border-[#8596a8] px-3 py-2 font-bold flex items-center gap-2" aria-label="Abrir carrito">
            <ShoppingCart className="w-4 h-4" /> <span data-contador-carrito>{unidades(carrito)}</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-6 pb-24">
        {slug ? (
          ficha ? (
            <Ficha p={ficha} enCarrito={enCarrito(ficha.id)} telefono={config?.telefono} onVolver={volver}
              onAgregar={agregar} onAvisar={setAviso} onMoto={elegirMoto} />
          ) : fichaNoEsta ? (
            <div className="bg-white border border-dashed border-[#d8e1e8] rounded-xl p-6 text-center">
              <p className="font-semibold">Esta pieza ya no está en la tienda.</p>
              <button onClick={volver} className="mt-3 text-sm underline">Ver el catálogo</button>
            </div>
          ) : <p className="text-sm text-[#546579]">Cargando…</p>
        ) : (
          <>
            <MiMoto motos={motos} estado={estado} onElegir={elegirMoto} />

            <div className="flex flex-wrap items-end justify-between gap-3 mt-5 mb-3">
              <div className="min-w-0">
                <h2 className="text-xl font-bold">{titulo}</h2>
                {catalogo && !catalogo.moto_no_encontrada && (
                  <p className="text-sm text-[#546579]" data-resumen>
                    {catalogo.disponibles} disponible{catalogo.disponibles === 1 ? '' : 's'}
                    {catalogo.agotadas > 0 && ` · ${catalogo.agotadas} agotada${catalogo.agotadas === 1 ? '' : 's'}`}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button aria-pressed={!estado.agotados} onClick={() => setEstado((e) => ({ ...e, agotados: false }))}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${!estado.agotados ? 'bg-[#173754] border-[#173754] text-white' : 'bg-white border-[#d8e1e8] text-[#223c56]'}`}>Solo disponibles</button>
                <button aria-pressed={estado.agotados} onClick={() => setEstado((e) => ({ ...e, agotados: true }))}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${estado.agotados ? 'bg-[#173754] border-[#173754] text-white' : 'bg-white border-[#d8e1e8] text-[#223c56]'}`}>Ver agotados también</button>
                {(estado.marca && estado.moto) && (
                  <button onClick={compartir} className="rounded-lg border border-[#d8e1e8] bg-white px-3 py-1.5 text-sm text-[#223c56] flex items-center gap-1.5"><Share2 className="w-3.5 h-3.5" /> Compartir</button>
                )}
                {hayFiltros && (
                  <button onClick={() => { setTexto(''); setEstado({ marca: '', moto: '', agotados: false, q: '', tipo: '' }); }}
                    className="rounded-lg border border-[#d8e1e8] bg-white px-3 py-1.5 text-sm text-[#223c56] flex items-center gap-1"><X className="w-3.5 h-3.5" /> Limpiar</button>
                )}
              </div>
            </div>

            {catalogo?.tipos?.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-2 mb-2 -mx-3 px-3" aria-label="Tipos de pieza">
                <button onClick={() => setEstado((e) => ({ ...e, tipo: '' }))}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs ${!estado.tipo ? 'bg-[#173754] text-white border-[#173754]' : 'bg-white border-[#d8e1e8]'}`}>Todo</button>
                {catalogo.tipos.map((t) => (
                  <button key={t.slug} onClick={() => setEstado((e) => ({ ...e, tipo: e.tipo === t.slug ? '' : t.slug }))}
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs ${estado.tipo === t.slug ? 'bg-[#173754] text-white border-[#173754]' : 'bg-white border-[#d8e1e8]'}`}>
                    {t.nombre} ({t.n})
                  </button>
                ))}
              </div>
            )}

            {errorCatalogo ? (
              <div className="bg-white border border-dashed border-[#d8e1e8] rounded-xl p-6 text-center">
                <p>No se pudo cargar el catálogo.</p>
                <button onClick={() => cargar(0)} className="mt-2 text-sm underline">Intentar de nuevo</button>
              </div>
            ) : catalogo?.moto_no_encontrada ? (
              <div className="bg-white border border-dashed border-[#d8e1e8] rounded-xl p-6 text-center">
                <p className="font-semibold">Ese modelo ya no tiene piezas en la tienda.</p>
                <button onClick={() => elegirMoto('', '')} className="mt-2 text-sm underline">Ver todos los modelos</button>
              </div>
            ) : productos.length === 0 && !cargando && catalogo ? (
              <div className="bg-white border border-dashed border-[#d8e1e8] rounded-xl p-6 text-center" data-vacio>
                {!estado.agotados && catalogo.agotadas > 0 ? (
                  <>
                    <p className="font-semibold">Ahora mismo no hay piezas disponibles{modeloSel ? ' para este modelo' : ''}.</p>
                    <p className="text-sm text-[#546579] mt-1">Hay {catalogo.agotadas} agotada{catalogo.agotadas === 1 ? '' : 's'}: puedes pedir que te avisemos cuando vuelvan.</p>
                    <button onClick={() => setEstado((e) => ({ ...e, agotados: true }))} className="mt-3 rounded-lg bg-[#173754] text-white px-4 py-2 text-sm font-bold">Ver agotadas</button>
                  </>
                ) : (
                  <p>No hay coincidencias. Prueba otro nombre{estado.marca ? ' u otro modelo' : ''}.</p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4" aria-busy={cargando}>
                {productos.map((p) => (
                  <Tarjeta key={p.id} p={p} enCarrito={enCarrito(p.id)} onVer={verFicha} onAgregar={agregar} onAvisar={setAviso} />
                ))}
                {cargando && productos.length === 0 && Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="bg-white border border-[#d8e1e8] rounded-2xl overflow-hidden animate-pulse">
                    <div className="aspect-[4/3] bg-[#e8f1fa]" /><div className="p-3 space-y-2"><div className="h-3 bg-[#eef2f5] rounded" /><div className="h-3 w-2/3 bg-[#eef2f5] rounded" /></div>
                  </div>
                ))}
              </div>
            )}

            {catalogo && productos.length < (catalogo.total || 0) && (
              <div className="text-center mt-6">
                <button onClick={() => cargar(productos.length)} disabled={cargando} className="rounded-lg border border-[#d8e1e8] bg-white px-5 py-2.5 text-sm font-semibold">
                  {cargando ? 'Cargando…' : `Ver más (${catalogo.total - productos.length})`}
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {unidades(carrito) > 0 && !carritoAbierto && (
        <button onClick={() => setCarritoAbierto(true)}
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 rounded-full bg-[#112236] text-white shadow-xl px-5 py-3 font-bold flex items-center gap-2 sm:hidden">
          <ShoppingCart className="w-4 h-4" /> Ver carrito ({unidades(carrito)})
        </button>
      )}
      <p role="status" aria-live="polite" className={`fixed top-20 left-1/2 -translate-x-1/2 z-50 rounded-lg bg-[#265b4a] text-white text-sm px-4 py-2 shadow transition-opacity ${nota ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>{nota}</p>

      <footer className="border-t border-[#d8e1e8] py-5 text-center text-xs text-[#546579]">
        © {new Date().getFullYear()} {config?.nombre} · Los precios y la existencia se confirman al responder tu solicitud.
      </footer>

      <CarritoTienda
        abierto={carritoAbierto} onClose={() => setCarritoAbierto(false)}
        carrito={carrito} setCarrito={setCarrito}
        onCambiarCantidad={(id, n) => setCarrito((c) => cambiarCantidad(c, id, n))}
        onQuitar={(id) => setCarrito((c) => quitarDelCarrito(c, id))}
        dominio={dominio} telefono={config?.telefono} nombreTienda={config?.nombre}
        entrega={entrega} setEntrega={setEntrega}
      />
      {aviso && <AvisoTienda producto={aviso} dominio={dominio} onClose={() => setAviso(null)} />}
    </div>
  );
}
