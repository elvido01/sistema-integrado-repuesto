// (03/12/2026) Página pública de Repuestos Morla en https://repuestosmorla.com.
// TikTok rechazó el perfil de desarrollador porque la web, sin iniciar sesión,
// no decía qué vende el negocio ni quién es la empresa. Ver src/lib/sitioNegocio.js.
// Nombre, logo y teléfono salen de la configuración de la tienda pública (no se
// escriben aquí); productos, de los publicados en la tienda.
import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet';
import { MapPin, Clock, Phone, Mail, ShoppingBag, Tag, LogIn, MessageCircle, Wrench } from 'lucide-react';
import { fetchTiendaConfig, fetchProductosTienda, buildWhatsAppUrl } from '@/services/ecommerceService';

const DIRECCION = 'Av. Duarte esq. Baldemiro Rijo, Higüey, República Dominicana';
const CORREO = 'contacto@repuestosmorla.com';
const QUE_VENDEMOS = [
  'Frenos: bandas, pastillas y discos',
  'Cloche, cadenas, piñones y kits de arrastre',
  'Piezas de motor: pistones, cigüeñales, válvulas y juntas',
  'Sistema eléctrico: baterías, bombillos, CDI y reguladores',
  'Aceites y lubricantes',
  'Gomas y tubos',
  'Manecillas, espejos, carenados y accesorios',
];

const precio = (n) => (n || n === 0)
  ? new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP', minimumFractionDigits: 2 }).format(n)
  : '';

export default function NegocioPublicoPage({ dominioTienda }) {
  const [cfg, setCfg] = useState(null);
  const [productos, setProductos] = useState([]);

  useEffect(() => {
    let vivo = true;
    fetchTiendaConfig(dominioTienda).then((c) => { if (vivo) setCfg(c); });
    fetchProductosTienda(dominioTienda, { page: 1, pageSize: 8 })
      .then((r) => { if (vivo) setProductos((r.productos || []).filter((p) => p.imagen_url).slice(0, 8)); });
    return () => { vivo = false; };
  }, [dominioTienda]);

  const nombre = cfg?.nombre ? cfg.nombre.replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase()) : 'Repuestos Morla';
  const telefono = cfg?.telefono || '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <Helmet>
        <title>{nombre} · Repuestos de motocicletas en Higüey</title>
        <meta name="description" content={`${nombre}: tienda de repuestos y accesorios para motocicletas en Higüey, República Dominicana. Frenos, cloche, motor, eléctricos, aceites y gomas.`} />
      </Helmet>

      <header className="bg-[#0b1e3a] text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            {cfg?.logo_url && <img src={cfg.logo_url} alt={nombre} className="h-12 w-12 rounded-lg bg-white object-contain p-1" />}
            <span className="text-lg font-bold">{nombre}</span>
          </div>
          <a href="/entrar" className="flex items-center gap-1.5 rounded-md border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">
            <LogIn className="h-4 w-4" /> Entrar al sistema
          </a>
        </div>
        <div className="mx-auto max-w-5xl px-4 pb-10 pt-6">
          <h1 className="text-3xl font-black leading-tight md:text-4xl">Repuestos y accesorios para motocicletas</h1>
          <p className="mt-2 max-w-2xl text-slate-300">
            Somos una tienda de repuestos de motos en Higüey, República Dominicana. Vendemos en el
            mostrador, por WhatsApp y con envío.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <a href="/tienda" className="flex items-center gap-1.5 rounded-md bg-amber-400 px-4 py-2 font-semibold text-slate-900 hover:bg-amber-300">
              <ShoppingBag className="h-4 w-4" /> Ver el catálogo
            </a>
            <a href="/promos" className="flex items-center gap-1.5 rounded-md bg-white/10 px-4 py-2 font-semibold hover:bg-white/20">
              <Tag className="h-4 w-4" /> Promociones de la semana
            </a>
            {telefono && (
              <a href={buildWhatsAppUrl(telefono)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 rounded-md bg-green-500 px-4 py-2 font-semibold hover:bg-green-600">
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-10 px-4 py-10">
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-xl font-bold"><Wrench className="h-5 w-5 text-amber-500" /> Qué vendemos</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {QUE_VENDEMOS.map((x) => (
              <li key={x} className="rounded-lg border border-slate-200 bg-white px-3 py-2">{x}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-slate-500">Para las marcas más usadas en el país: Bajaj, Honda, Yamaha, Suzuki y otras.</p>
        </section>

        {productos.length > 0 && (
          <section>
            <h2 className="mb-3 text-xl font-bold">Algunos de nuestros productos</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {productos.map((p) => (
                <a key={p.id} href={p.ecommerce_slug ? `/tienda/${p.ecommerce_slug}` : '/tienda'} className="rounded-lg border border-slate-200 bg-white p-2 hover:shadow">
                  <div className="flex h-28 items-center justify-center">
                    <img src={p.imagen_url} alt={p.descripcion || p.nombre || ''} className="max-h-full max-w-full object-contain" loading="lazy" />
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs font-medium">{p.descripcion || p.nombre}</p>
                  {p.precio ? <p className="text-sm font-bold">{precio(p.precio)}</p> : null}
                </a>
              ))}
            </div>
            <a href="/tienda" className="mt-3 inline-block text-sm font-semibold text-blue-700 hover:underline">Ver todo el catálogo →</a>
          </section>
        )}

        <section className="grid gap-6 md:grid-cols-2">
          <div>
            <h2 className="mb-3 text-xl font-bold">Quiénes somos</h2>
            <p className="text-slate-600">
              {nombre} es un negocio dominicano de venta de repuestos para motocicletas, ubicado en Higüey,
              provincia La Altagracia. Atendemos a motoconchistas, mecánicos, talleres y dueños de motos de toda la
              zona Este.
            </p>
          </div>
          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm">
            <p className="flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-slate-400" /> {DIRECCION}</p>
            <p className="flex gap-2"><Clock className="h-4 w-4 shrink-0 text-slate-400" /> Lunes a sábado, 8:00 a. m. – 7:00 p. m. · Domingo, 8:00 a. m. – 1:00 p. m.</p>
            {telefono && <p className="flex gap-2"><Phone className="h-4 w-4 shrink-0 text-slate-400" /> <a href={`tel:${telefono.replace(/\D/g, '')}`} className="hover:underline">{telefono}</a></p>}
            <p className="flex gap-2"><Mail className="h-4 w-4 shrink-0 text-slate-400" /> <a href={`mailto:${CORREO}`} className="hover:underline">{CORREO}</a></p>
          </div>
        </section>

        <section lang="en" className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
          <h2 className="mb-1 font-bold text-slate-800">About us</h2>
          <p>
            {nombre} is a motorcycle spare parts and accessories store in Higüey, Dominican Republic. We sell brakes,
            clutch and drive parts, engine parts, electrical parts, oils, tires and accessories, in store, through
            WhatsApp and social media, with delivery. We use our own business software (MotoFlow) to manage
            inventory, sales and customer messages.
          </p>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-slate-500">
          <span>© {new Date().getFullYear()} {nombre} · Higüey, República Dominicana</span>
          <span className="flex gap-3">
            <a href="/privacy" className="hover:underline">Privacidad</a>
            <a href="/terms" className="hover:underline">Términos</a>
            <a href="/data-deletion" className="hover:underline">Borrar mis datos</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
