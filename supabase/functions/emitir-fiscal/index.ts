// @ts-nocheck
// deno-lint-ignore-file
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";
import forge from "https://esm.sh/node-forge@1.3.1";
import { buildEcfXml, facturaToEcfInput, notaToEcfInput, buildAnecfXml, buildRfceXml, buildAcecfXml, rncValidoDgii, compradorIdentificado, tipoEcfDeCliente, nowDgiiDateTime, problemaPropinaEcf } from "./dgii_xml_builder.ts";
import { buildEcfFromTestRow, buildRfceFromTestRow } from "./dgii_certif_builder.ts";
import { signEcfXml, signXmlGenerico } from "./dgii_signer.ts";
import { buildRfceDesdeEcf } from "./dgii_rfce_produccion.ts";
import { codigoProvinciaMunicipio } from "./dgii_municipios.ts";
import { dgiiFetch, multipartXml, authenticate, enviarEcf, consultarEstado, consultarTrackIds, enviarAnulacion, enviarRfce, enviarAprobacionComercial } from "./dgii_client.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

const normalizeDgiiDate = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const raw = String(value).trim();
  let m = raw.match(/^(\d{2})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-20${m[3]}`;
  m = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (m) return raw;
  m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return raw;
};

// ============================================================
// resolveEmisorConfig
// ============================================================
// Devuelve el config del emisor con fallback automatico a config_empresa.
// Sin esto, cada tenant nuevo requeria UPDATE manual de SQL para meter
// direccion/email/telefono (sino DGII rechaza con "400 DireccionEmisor").
//
// Mapping config_empresa -> emisor:
//   rnc          -> rnc_emisor       (si falta en integ.config)
//   nombre       -> nombre_emisor    (si falta en integ.config)
//   direccion1   -> direccion        (si falta)
//   telefono     -> telefono         (si falta)
//   email        -> email            (si falta)
//
// Los campos municipio/provincia/nombre_comercial NO estan en
// config_empresa todavia — siguen requiriendo seteo manual en
// integraciones_fiscales.config hasta que el uploader los pida.
//
// integ.config SIEMPRE gana sobre config_empresa (es el origen
// "fiscal", mas autoritativo).
async function resolveEmisorConfig(supabase, tenantId, integConfig) {
  if (!tenantId) return integConfig || {};
  const cfg = { ...(integConfig || {}) };

  // Si ya tiene todos los campos criticos, no hace falta tocar nada.
  const needsFallback =
    !cfg.direccion || !cfg.email || !cfg.telefono ||
    !cfg.rnc_emisor || !cfg.nombre_emisor;
  if (!needsFallback) return await razonSocialDelRegistro(supabase, cfg);

  try {
    const { data: empresa } = await supabase
      .from("config_empresa")
      .select("rnc, nombre, direccion1, email, telefono")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (empresa) {
      if (!cfg.rnc_emisor && empresa.rnc) cfg.rnc_emisor = empresa.rnc;
      if (!cfg.nombre_emisor && empresa.nombre) cfg.nombre_emisor = empresa.nombre;
      if (!cfg.direccion && empresa.direccion1) cfg.direccion = empresa.direccion1;
      if (!cfg.telefono && empresa.telefono) cfg.telefono = empresa.telefono;
      if (!cfg.email && empresa.email) cfg.email = empresa.email;
      // Borrado a propósito en el formulario: no se rellena con el de la empresa.
      if (!cfg.nombre_comercial && !cfg.nombre_comercial_borrado && empresa.nombre) cfg.nombre_comercial = empresa.nombre;
    }
  } catch (err) {
    console.warn("[resolveEmisorConfig] fallback config_empresa fallo:", err.message);
  }
  return await razonSocialDelRegistro(supabase, cfg);
}

// (23/11/2026) La razón social del e-CF es la que la DGII tiene para el RNC
// (Aponte: "La Razón Social debe corresponder al RNC"). El trigger
// trg_dgii_emisor_razon_del_registro ya la pone al guardar la configuración;
// esto cubre lo que no pasa por él: el RNC/nombre que vino de config_empresa
// (que es el nombre del negocio). Misma regla: razon_social_manual gana; RNC
// fuera del listado no se toca; el nombre previo pasa a nombre_comercial si
// estaba vacío (y no se borró a propósito). Se mira el listado en cada emisión
// (una búsqueda por llave): si la recarga semanal trae un nombre nuevo, sale
// ese sin esperar a que alguien re-guarde la configuración.
const normNombre = (s) => String(s || "").trim().toUpperCase().replace(/\s+/g, " ");
async function razonSocialDelRegistro(supabase, cfg) {
  const manual = String(cfg.razon_social_manual || "").trim();
  if (manual) { cfg.nombre_emisor = manual; return cfg; }
  const rnc = String(cfg.rnc_emisor || "").replace(/\D/g, "");
  if (!rnc) return cfg;
  try {
    const { data, error } = await supabase
      .from("dgii_contribuyentes")
      .select("razon_social")
      .eq("rnc", rnc)
      .maybeSingle();
    if (error) {
      console.warn("[razonSocialDelRegistro] no se pudo leer el listado DGII:", error.message);
      return cfg;
    }
    const razon = String(data?.razon_social || "").trim();
    if (!razon) return cfg;
    const previo = String(cfg.nombre_emisor || "").trim();
    if (previo && normNombre(previo) !== normNombre(razon)
        && !String(cfg.nombre_comercial || "").trim() && !cfg.nombre_comercial_borrado) {
      cfg.nombre_comercial = previo;
    }
    cfg.nombre_emisor = razon;
  } catch (err) {
    console.warn("[razonSocialDelRegistro] no se pudo leer el listado DGII:", err.message);
  }
  return cfg;
}

// (04/11/2026) El AMBIENTE manda: 'Produccion' = modo 'produccion' (la caja web
// y la del móvil esperan el e-NCF, la cola de reintentos corre); cualquier otro
// = modo 'pruebas'. Antes el ambiente y el modo se guardaban por separado y
// elegir 'Produccion' gastaba números reales mientras la caja seguía en pruebas.
//
// Pasar a producción revisa lo que la DGII exige antes de encender; si algo
// falta, guarda los demás datos, se queda en pruebas y dice qué falta. Al
// encender se anota config.produccion_desde: la cola de reintentos nunca emite
// una venta hecha antes (ya se entregó sin comprobante).
// (11/11/2026) Hace falta E31 o E32, no las dos: hay negocios autorizados solo
// para consumo y otros (BRIMAR) que solo facturan a empresas con RNC. La que
// falte se avisa al encender, igual que la E34.
const SECUENCIAS_AVISO = [
  ["31", "E31 (crédito fiscal): las ventas a clientes con RNC o cédula válida (salvo los marcados consumo) no se podrán facturar"],
  ["32", "E32 (consumo): las ventas a consumidor (cliente sin RNC o cédula válida, o marcado consumo) no se podrán facturar"],
  ["34", "E34 (nota de crédito): las devoluciones no llevarán nota"],
];

// Anula en la DGII un rango de e-NCF que no se usó (ANECF) y marca las filas
// locales como anuladas (las aceptadas por la DGII nunca). (11/11/2026) Sale
// de la acción dgii_anular_ecf para que la reemisión de un rechazado la use.
// marcarLocal=false: la reemisión de un rechazado no marca filas (la fila ya
// lleva el número nuevo; si el update principal falló aún tendría el viejo).
async function anularEncfDgii(supabase, tenantId, { ncf_inicial, ncf_final, fecha_anulacion, marcarLocal = true } = {}) {
      if (!ncf_inicial) throw new Error("ncf_inicial requerido");
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("No hay config DGII directo");
      const ambiente = integ.config.ambiente || "TesteCF";
      const anecfXml = buildAnecfXml({
        rnc_emisor: integ.config.rnc_emisor,
        fecha_anulacion: fecha_anulacion || new Date().toISOString(),
        ncf_inicial,
        ncf_final: ncf_final || ncf_inicial,
      });
      const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
      const { xmlFirmado } = await signXmlGenerico(anecfXml, cert, privateKey);
      const auth = await authenticate(cert, privateKey, ambiente);
      const respuesta = await enviarAnulacion(xmlFirmado, auth.token, ambiente);
      // (11/11/2026) Un 200 no basta: la DGII contesta codigo 15 "Satisfactorio"
      // cuando anula; otra cosa es que no lo hizo.
      const satisf = String(respuesta?.codigo ?? "") === "15" || /satisfactorio/i.test(String(respuesta?.nombre || ""));
      if (!satisf) throw new Error(`La DGII no anuló ${ncf_inicial}: ${JSON.stringify(respuesta?.mensajes || respuesta).slice(0, 250)}`);

      if (!marcarLocal) return { ok: true, ambiente, ncf_inicial, ncf_final: ncf_final || ncf_inicial, respuesta };
      // 4. Marcar las filas en documentos_fiscales como anuladas
      // Fase 0.7: NO sobreescribir filas en estados terminales DGII
      // (aceptado / aceptado_condicional). Anular un e-CF ya aceptado
      // por DGII tiene implicaciones legales y no debe pasar silencioso.
      const { data: anuladas, error: updErr } = await supabase
        .from("documentos_fiscales")
        .update({
          estado: "anulado",
          estado_dgii: "anulado",
          updated_at: new Date().toISOString(),
        })
        .eq("tenant_id", tenantId)
        .gte("encf", ncf_inicial)
        .lte("encf", ncf_final || ncf_inicial)
        .not("estado_dgii", "in", "(aceptado,aceptado_condicional)")
        .select("id, encf, estado_dgii");

      if (updErr) {
        console.error("[dgii_anular_ecf] error actualizando documentos_fiscales:", updErr);
      }

      // Recolectar e-NCFs que NO se actualizaron (ya estaban aceptados)
      const { data: bloqueados } = await supabase
        .from("documentos_fiscales")
        .select("encf, estado_dgii")
        .eq("tenant_id", tenantId)
        .gte("encf", ncf_inicial)
        .lte("encf", ncf_final || ncf_inicial)
        .in("estado_dgii", ["aceptado", "aceptado_condicional"]);

      if (bloqueados && bloqueados.length > 0) {
        console.warn(
          `[dgii_anular_ecf] AVISO: ${bloqueados.length} e-CF ya aceptados por DGII NO fueron anulados localmente. Anulacion sigue valida en DGII; revisar manualmente:`,
          bloqueados.map(b => b.encf).join(", ")
        );
      }

      return {
        ok: true,
        ambiente,
        ncf_inicial,
        ncf_final: ncf_final || ncf_inicial,
        respuesta,
        anuladas_localmente: anuladas?.length ?? 0,
        ya_aceptadas_dgii_no_modificadas: bloqueados?.length ?? 0,
        bloqueados: bloqueados?.map(b => b.encf) ?? [],
      };
}

// (11/12/2026) La «Fecha Vencimiento» va con cada rango de producción
// (ecf_secuencias.fecha_vencimiento, sql/ecf_secuencia_vencimiento_por_rango.sql).
// E32 y E34 no la llevan: la DGII los autoriza con «Fecha Vencimiento: N/A».
const TIPOS_SIN_VENCIMIENTO = ["32", "34"];
const llevaVencimientoSecuencia = (tipo) => !TIPOS_SIN_VENCIMIENTO.includes(String(tipo));
const isoADgii = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
// Vencida = ya pasó el día completo en hora de RD.
const fechaVencida = (iso) => new Date(`${String(iso).slice(0, 10)}T23:59:59-04:00`).getTime() < Date.now();

// { fecha: 'DD-MM-AAAA' | null, desde, vencida } del rango activo de producción; null si no hay rango.
async function vencimientoDelRango(supabase, tenantId, tipo) {
  const { data, error } = await supabase.from("ecf_secuencias")
    .select("desde, fecha_vencimiento")
    .eq("tenant_id", tenantId).eq("tipo_ecf", String(tipo)).eq("serie", "E")
    .eq("ambiente", "Produccion").eq("activo", true)
    .maybeSingle();
  if (error?.code === "42703") return { sinColumna: true }; // falta correr el SQL
  if (error) throw new Error(`No se pudo leer el rango E${tipo}: ${error.message}`);
  if (!data) return null;
  const fecha = isoADgii(data.fecha_vencimiento);
  return { fecha, desde: Number(data.desde), vencida: fecha ? fechaVencida(data.fecha_vencimiento) : false };
}

// Rangos activos de producción con su fecha. Si la base aún no tiene la
// columna (falta correr el SQL), se leen sin ella; otro error se lanza.
async function leerRangosProduccion(supabase, tenantId, columnas) {
  const q = (cols) => supabase.from("ecf_secuencias").select(cols)
    .eq("tenant_id", tenantId).eq("ambiente", "Produccion").eq("activo", true);
  let { data, error } = await q(`${columnas}, fecha_vencimiento`);
  let sinColumna = false;
  if (error?.code === "42703") { sinColumna = true; ({ data, error } = await q(columnas)); }
  if (error) throw new Error(`No se pudieron leer las secuencias: ${error.message}`);
  const rangos = data || [];
  // Sin la columna no se sabe la fecha: quien lee no la revisa.
  rangos.sinColumna = sinColumna;
  return rangos;
}

// soloCert = la empresa ya emite y solo se cambia el certificado: se revisa
// el certificado (y que la DGII lo acepte), no las secuencias ni los datos.
async function requisitosProduccion(supabase, tenantId, config, soloCert = false) {
  const faltas: string[] = [];
  const avisos: string[] = [];
  const cfg = await resolveEmisorConfig(supabase, tenantId, config);
  let tipos: string[] = [];
  if (!soloCert) {
  const doc = String(cfg.rnc_emisor || "").replace(/\D/g, "");
  if (doc.length !== 9 && doc.length !== 11) faltas.push("RNC o cédula del emisor (9 u 11 dígitos)");
  if (!cfg.nombre_emisor) faltas.push("razón social");
  if (!cfg.direccion) faltas.push("dirección de la empresa (Configuración → Empresa)");
  // Sin código el builder omite Municipio/Provincia (opcionales en el XSD): avisar, no bloquear.
  if (!codigoProvinciaMunicipio(cfg.municipio, "municipio")) avisos.push(`el municipio "${cfg.municipio || ""}" no se reconoce: el e-CF sale sin municipio`);
  if (!codigoProvinciaMunicipio(cfg.provincia, "provincia")) avisos.push(`la provincia "${cfg.provincia || ""}" no se reconoce: el e-CF sale sin provincia`);
  // (11/12/2026) El vencimiento va con cada rango (no uno de la empresa).
  const secs = await leerRangosProduccion(supabase, tenantId, "tipo_ecf, hasta, ultimo");
  const conNumeros = (secs || []).filter((x) => Number(x.ultimo || 0) < Number(x.hasta || 0));
  for (const s of conNumeros) {
    if (secs.sinColumna || !llevaVencimientoSecuencia(s.tipo_ecf)) continue;
    // Frena solo por lo que el sistema emite (E31); de los demás, aviso.
    const lista = String(s.tipo_ecf) === "31" ? faltas : avisos;
    if (!s.fecha_vencimiento) lista.push(`la fecha de vencimiento del rango E${s.tipo_ecf} (columna «Vence» en Secuencias e-NCF)`);
    else if (fechaVencida(s.fecha_vencimiento)) lista.push(`un rango E${s.tipo_ecf} vigente (venció el ${isoADgii(s.fecha_vencimiento)})`);
  }
  tipos = conNumeros.map((x) => x.tipo_ecf).sort();
  if (!tipos.includes("31") && !tipos.includes("32")) faltas.push("una secuencia de PRODUCCIÓN E31 (crédito fiscal) o E32 (consumo) con números disponibles (cárgala en «Secuencias e-NCF autorizadas»)");
  // Sin ninguna de las dos ya es una falta: no se repite como aviso.
  const hayVenta = tipos.includes("31") || tipos.includes("32");
  for (const [t, txt] of SECUENCIAS_AVISO) if (!tipos.includes(t) && (hayVenta || t === "34")) avisos.push(`sin secuencia ${txt}`);
  }

  let cert = null, privateKey = null;
  try {
    const p = await loadAndParseP12(supabase, cfg);
    cert = p.cert; privateKey = p.privateKey;
    const vence = p.metadata?.valid_to ? new Date(p.metadata.valid_to) : null;
    if (p.metadata?.self_signed) faltas.push("un certificado de una entidad autorizada (el cargado es de prueba, auto-firmado)");
    else if (vence && vence < new Date()) faltas.push(`un certificado vigente (venció el ${vence.toISOString().slice(0, 10)})`);
  } catch (e) {
    faltas.push(`un certificado que abra con su contraseña (${String(e?.message || e).slice(0, 120)})`);
  }
  // Lo que de verdad dice si la DGII nos deja entrar: autenticar en producción.
  if (cert && !faltas.length) {
    try { await authenticate(cert, privateKey, "Produccion"); }
    catch (e) { faltas.push(`que la DGII de producción acepte el certificado (${String(e?.message || e).slice(0, 160)}). ¿La empresa ya terminó la certificación?`); }
  }
  return { faltas, avisos, tipos };
}

// antes = { modo, ambiente, activo } de la fila como estaba.
// revisarCert = se está subiendo un certificado nuevo (con la empresa ya en
// producción también se revisa: uno malo dejaría todas las ventas sin e-CF).
async function aplicarModoSegunAmbiente(supabase, tenantId, integId, configIn, antes, revisarCert = false) {
  const config = { ...configIn };
  const yaEnProduccion = antes?.modo === "produccion";
  const activoAntes = antes?.activo ?? true;
  const guardar = async (cfg, modo, activo) => {
    const { data: upd, error } = await supabase.from("integraciones_fiscales")
      .update({ config: cfg, modo, activo, updated_at: new Date().toISOString() })
      .eq("id", integId).select("id");
    if (error) throw new Error(`Error guardando config: ${error.message}`);
    if (!upd?.length) throw new Error("No se guardó la configuración (0 filas)");
  };

  if (config.ambiente !== "Produccion") {
    await guardar(config, "pruebas", activoAntes);
    return { ok: true, modo: "pruebas", encendida: false };
  }

  const encendida = !yaEnProduccion;
  let tipos: string[] = [];
  // Una empresa que ya emite no se revisa (ni se apaga) por guardar otro dato.
  let avisos: string[] = [];
  if (encendida || revisarCert) {
    const r = await requisitosProduccion(supabase, tenantId, config, !encendida);
    if (r.faltas.length) {
      const motivo = "Falta: " + r.faltas.join("; ") + ".";
      if (yaEnProduccion) {
        // Certificado nuevo malo con la empresa emitiendo: no se toca nada.
        return { ok: false, error: `No se cambió el certificado; se sigue usando el anterior. ${motivo}` };
      }
      const previo = antes?.ambiente && antes.ambiente !== "Produccion" ? antes.ambiente : "CerteCF";
      await guardar({ ...configIn, ambiente: previo }, "pruebas", activoAntes);
      return { ok: true, modo: "pruebas", encendida: false, rechazo: `Datos guardados, pero sigue en pruebas. ${motivo}` };
    }
    tipos = r.tipos;
    avisos = r.avisos;
  }
  config.callback_url ||= `${Deno.env.get("SUPABASE_URL")}/functions/v1/dgii-callback`;
  if (encendida) config.produccion_desde = new Date().toISOString();
  await guardar(config, "produccion", encendida ? true : activoAntes);
  return { ok: true, modo: "produccion", encendida, tipos, avisos };
}

// ============================================================
// CONTRATO EmisorAdapter
// ============================================================
// Cada proveedor de facturación electrónica implementa este contrato.
// El handler principal selecciona el adapter según `integraciones_fiscales.proveedor`
// y llama estos dos métodos. Para agregar un nuevo proveedor:
//   1. Implementar las dos funciones (testConnection, emitirFactura).
//   2. Registrarlo en ADAPTADORES con su key (ej. "alegra", "dgii_directo").
//   3. Insertar fila en integraciones_fiscales con `proveedor = '<key>'` y
//      `config` con los datos que el adapter espera.
//
// CONTRATO:
//
//   testConnection(config) -> { ok: boolean, ...info }
//     Valida credenciales/config. NO emite nada. Lanza si falla.
//
//   emitirFactura(supabase, config, factura, detalles, cliente) -> {
//     proveedor_invoice_id: string,    // id que devuelve el proveedor / TrackId DGII
//     proveedor_number:     string,    // numero comercial / fullNumber
//     ncf:                  string,    // NCF / e-NCF asignado
//     request_payload:      object,    // lo que enviamos (para auditoria)
//     response_payload:     object,    // lo que recibimos (para auditoria)
//   }
//     - Recibe el cliente Supabase (service role) por si necesita persistir
//       datos del proveedor en tablas (ej. fiscal_contact_id en clientes).
//     - Recibe `config` desde integraciones_fiscales.config (ya parseado).
//     - Lanza Error con mensaje legible si falla; el handler lo registra.
// ============================================================

// ============================================================
// HELPERS: Cifrado AES-256-GCM para passwords de certificado
// ============================================================
// El password del .p12 se almacena en integraciones_fiscales.config
// cifrado con AES-256-GCM. La master key (32 bytes en base64) vive
// en la variable de entorno DGII_MASTER_KEY del edge function. La
// edge function nunca expone la clave al frontend.
//
// Para generar la master key una sola vez (en consola local):
//   openssl rand -base64 32
// Y configurarla:
//   supabase secrets set DGII_MASTER_KEY=<base64-output>

async function getMasterKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("DGII_MASTER_KEY");
  if (!raw) {
    throw new Error(
      "DGII_MASTER_KEY no esta configurada. Genera una con `openssl rand -base64 32` y registrala con `supabase secrets set DGII_MASTER_KEY=...`"
    );
  }
  const keyBytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  if (keyBytes.byteLength !== 32) {
    throw new Error("DGII_MASTER_KEY debe ser 32 bytes (256 bits) en base64");
  }
  return await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptPassword(plain: string): Promise<{ iv: string; ciphertext: string }> {
  const key = await getMasterKey();
  const iv = crypto.getRandomValues(new Uint8Array(12)); // 96 bits para GCM
  const enc = new TextEncoder();
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    enc.encode(plain)
  );
  return {
    iv: btoa(String.fromCharCode(...iv)),
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(ct))),
  };
}

async function decryptPassword(ciphertextB64: string, ivB64: string): Promise<string> {
  const key = await getMasterKey();
  const iv = Uint8Array.from(atob(ivB64), (c) => c.charCodeAt(0));
  const ct = Uint8Array.from(atob(ciphertextB64), (c) => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}

// ============================================================
// HELPERS: Log de documentos fiscales (e-CF) en BD + Storage
// ============================================================
// Cada e-CF emitido genera una fila en `documentos_fiscales`
// (proveedor='dgii_directo'). El XML firmado se guarda en el
// bucket privado `ecf-xmls` con path:
//   <tenant_id>/<año>/<mes>/<encf>.xml
// para retencion legal de 10 anos.

async function logEcfStart(supabase, params) {
  // params: { tenantId, factura_id, tipo_ecf, encf, ambiente }
  const { data, error } = await supabase
    .from("documentos_fiscales")
    .insert({
      tenant_id: params.tenantId,
      factura_id: params.factura_id || null,
      proveedor: "dgii_directo",
      tipo_documento: "factura",
      tipo_ecf: params.tipo_ecf,
      encf: params.encf,
      ambiente: params.ambiente,
      estado: "procesando",
      ncf: params.encf,
    })
    .select()
    .single();
  if (error) throw new Error(`Error iniciando log e-CF: ${error.message}`);
  return data;
}

async function logEcfXmlGenerated(supabase, docId, xmlPath, requestPayload) {
  const { error } = await supabase
    .from("documentos_fiscales")
    .update({
      xml_firmado_path: xmlPath,
      request_payload: requestPayload,
      updated_at: new Date().toISOString(),
    })
    .eq("id", docId);
  if (error) throw new Error(`Error registrando XML: ${error.message}`);
}

async function logEcfSent(supabase, docId, trackId) {
  const { error } = await supabase
    .from("documentos_fiscales")
    .update({
      track_id: trackId,
      estado_dgii: "enviado",
      estado: "emitido",
      emitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", docId);
  if (error) throw new Error(`Error registrando envio: ${error.message}`);
}

async function logEcfArecf(supabase, docId, estado, payload) {
  // estado: 'aceptado' | 'rechazado' | 'aceptado_condicional'
  const { error } = await supabase
    .from("documentos_fiscales")
    .update({
      estado_dgii: estado,
      arecf_recibido_at: new Date().toISOString(),
      arecf_payload: payload,
      dgii_messages: payload?.mensajes || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", docId);
  if (error) throw new Error(`Error registrando ARECF: ${error.message}`);
}

// (10/10/2026) Revisión automática de los e-CF que quedaron "enviado".
// El E31 no se acepta en el acto: la DGII lo valida después y nadie volvía a
// preguntar; uno rechazado más tarde quedaba como bueno en MotoFlow. Lo
// llama una tarea programada (x-cron-secret) cada 10 minutos. Autentica una
// vez por empresa; si falta el TrackId (se perdió al guardar) lo recupera
// por el e-NCF. Rechazado → aviso a quien hizo la venta.
const normalizarEstadoDgii = (est) => {
  const e = String(est?.estado || est?.Estado || est?.codigo || "").toLowerCase();
  if (e.includes("condicional")) return "aceptado_condicional";
  if (e.includes("aceptado") || e === "1") return "aceptado";
  if (e.includes("rechaz") || e === "0") return "rechazado";
  return "enviado";
};

async function revisarPendientesDgii(supabase) {
  const desde = new Date(Date.now() - 15 * 86400000).toISOString();
  const { data: docs, error } = await supabase
    .from("documentos_fiscales")
    .select("id, tenant_id, factura_id, encf, track_id, tipo_ecf, ambiente, emitido_por, emitted_at")
    .eq("proveedor", "dgii_directo")
    .eq("estado", "emitido")
    .eq("estado_dgii", "enviado")
    .eq("ambiente", "Produccion")
    .gte("emitted_at", desde)
    .lte("emitted_at", new Date(Date.now() - 60000).toISOString())
    .order("emitted_at", { ascending: true })
    .limit(40);
  if (error) throw new Error(`revisar pendientes: ${error.message}`);
  const resumen = { revisados: 0, aceptados: 0, rechazados: 0, siguen: 0, errores: [] };
  const porEmpresa = new Map();
  for (const d of docs || []) {
    if (String(d.track_id || "").startsWith("RFCE-")) continue; // el RFCE contesta en el acto
    if (!porEmpresa.has(d.tenant_id)) porEmpresa.set(d.tenant_id, []);
    porEmpresa.get(d.tenant_id).push(d);
  }
  for (const [tenantId, lista] of porEmpresa) {
    try {
      const { data: integ } = await supabase.from("integraciones_fiscales").select("config")
        .eq("tenant_id", tenantId).eq("proveedor", "dgii_directo").maybeSingle();
      if (!integ?.config) throw new Error("sin config DGII");
      const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
      const auth = await authenticate(cert, privateKey, "Produccion");
      for (const d of lista) {
        resumen.revisados++;
        try {
          let track = d.track_id;
          if (!track) {
            const t = await consultarTrackIds(integ.config.rnc_emisor, d.encf, auth.token, "Produccion");
            const arr = Array.isArray(t) ? t : (t?.trackIds || t?.TrackIds || []);
            const ult = arr[arr.length - 1];
            track = ult?.trackId || ult?.TrackId || null;
            if (track) {
              const { error: e } = await supabase.from("documentos_fiscales").update({ track_id: track }).eq("id", d.id);
              if (e) resumen.errores.push(`${d.encf}: guardar track: ${e.message}`);
            }
          }
          if (!track) { resumen.siguen++; continue; }
          const est = await consultarEstado(track, auth.token, "Produccion");
          const norm = normalizarEstadoDgii(est);
          if (norm === "enviado") { resumen.siguen++; continue; }
          await logEcfArecf(supabase, d.id, norm, est);
          if (norm === "rechazado") {
            resumen.rechazados++;
            const { data: f } = await supabase.from("facturas").select("numero").eq("id", d.factura_id).maybeSingle();
            const motivo = JSON.stringify(est?.mensajes || est?.Mensajes || est).slice(0, 400);
            if (d.emitido_por) {
              const { error: e } = await supabase.from("notificaciones").insert({
                tenant_id: tenantId, user_id: d.emitido_por, tipo: "ecf_rechazado",
                titulo: `La DGII rechazó el ${d.encf} (factura #${f?.numero ?? "?"})`,
                mensaje: `Hay que corregir y volver a emitir. Motivo: ${motivo}`,
              });
              if (e) resumen.errores.push(`${d.encf}: aviso: ${e.message}`);
            }
          } else resumen.aceptados++;
        } catch (e) {
          resumen.errores.push(`${d.encf}: ${String(e?.message || e).slice(0, 200)}`);
        }
      }
    } catch (e) {
      resumen.errores.push(`empresa ${String(tenantId).slice(0, 8)}: ${String(e?.message || e).slice(0, 200)}`);
    }
  }
  return resumen;
}

// (16/10/2026) Comprador real de una venta financiada por terceros (Caminero →
// MotoPréstamos). Al grabar, procesar_financiamiento_terceros le pone a la
// factura la ficha de la financiera (la CxC es de ella) y deja al comprador
// solo como nombre: sin esto el e-CF salía sin cédula y el de RD$250,000 o más
// no se podía emitir. El comprador se toma de la solicitud ("SOLICITUD #N" en
// las notas de la factura) y, si ahí falta el documento, de su carta de ruta.
async function compradorReal(supabase, factura, cliente) {
  if (compradorIdentificado(cliente?.rnc)) return cliente;
  const m = String(factura?.notas || "").match(/SOLICITUD #(\d+)/);
  if (!m) return cliente;
  const { data: sol } = await supabase.from("solicitudes_compras")
    .select("id, cliente_id, cliente_nombre, cliente_rnc")
    .eq("tenant_id", factura.tenant_id).eq("numero", Number(m[1]))
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!sol) return cliente;
  let ficha = null;
  if (sol.cliente_id) {
    const { data } = await supabase.from("clientes").select("*").eq("id", sol.cliente_id).maybeSingle();
    ficha = data;
  }
  let doc = [sol.cliente_rnc, ficha?.rnc, ficha?.codigo].find((d) => compradorIdentificado(d)) || null;
  if (!doc) {
    const { data: cartas } = await supabase.from("cartas_ruta").select("cliente_cedula")
      .eq("solicitud_id", sol.id).order("created_at", { ascending: false }).limit(5);
    doc = (cartas || []).map((c) => c.cliente_cedula).find((d) => compradorIdentificado(d)) || null;
  }
  if (!doc) return cliente;
  return {
    ...(ficha || cliente || {}),
    nombre: String(sol.cliente_nombre || "").trim() || ficha?.nombre || factura.manual_cliente_nombre || cliente?.nombre,
    rnc: String(doc).trim(),
    tipo_ncf: ficha?.tipo_ncf || "02",
  };
}

// (10/10/2026) Cola de reintento. Una venta de una empresa con e-CF en
// PRODUCCIÓN que quedó sin comprobante (la DGII falló, se cayó la conexión)
// se vuelve a emitir sola, reusando el e-NCF y el XML que ya tomó. Ventanas:
// de 3 minutos (deja terminar la venta en curso) a 72 horas. Salta anuladas
// y devueltas. Máximo 10 por vuelta (límite de tiempo de la función).
const MAX_INTENTOS_ECF = 6;
async function reintentarPendientesDgii(supabase) {
  const resumen = { candidatas: 0, emitidas: [], fallidas: [] };
  const { data: integs } = await supabase
    .from("integraciones_fiscales").select("tenant_id, config")
    .eq("proveedor", "dgii_directo").eq("activo", true).eq("modo", "produccion");
  let restantes = 10;
  for (const { tenant_id, config } of integs || []) {
    if (restantes <= 0) break;
    // (04/11/2026) Lo vendido antes de encender producción ya se entregó sin
    // comprobante: la cola no lo toca (config.produccion_desde).
    const hace72 = Date.now() - 72 * 3600000;
    const corte = Date.parse(config?.produccion_desde || "") || 0;
    const { data: facts } = await supabase
      .from("facturas").select("id, numero, usuario_id, created_at")
      .eq("tenant_id", tenant_id).is("ncf", null).neq("estado", "ANULADA").eq("es_saldo_inicial", false)
      .gte("created_at", new Date(Math.max(hace72, corte)).toISOString())
      .lte("created_at", new Date(Date.now() - 3 * 60000).toISOString())
      .order("created_at", { ascending: true }).limit(30);
    if (!facts?.length) continue;
    const ids = facts.map((f) => f.id);
    const { data: devs } = await supabase.from("devoluciones").select("factura_id").in("factura_id", ids);
    const devueltas = new Set((devs || []).map((d) => d.factura_id));
    const { data: docs } = await supabase.from("documentos_fiscales")
      .select("factura_id, estado, retry_count").in("factura_id", ids);
    const docDe = new Map((docs || []).map((d) => [d.factura_id, d]));
    for (const f of facts) {
      if (restantes <= 0) break;
      const d = docDe.get(f.id);
      if (devueltas.has(f.id) || d?.estado === "emitido") continue;
      if ((d?.retry_count || 0) >= MAX_INTENTOS_ECF) continue;
      restantes--; resumen.candidatas++;
      try {
        const r = await emitirFacturaFiscal(supabase, tenant_id, f.id, null);
        resumen.emitidas.push(`#${f.numero} ${r.ncf}`);
        if (f.usuario_id) {
          await supabase.from("notificaciones").insert({
            tenant_id, user_id: f.usuario_id, tipo: "ecf_emitido_tarde",
            titulo: `La factura #${f.numero} ya tiene su e-CF (${r.ncf})`,
            mensaje: "Se emitió después de la venta porque la DGII no respondió a tiempo. Reimprímela desde Transacciones y entrégale la nueva al cliente.",
          });
        }
      } catch (e) {
        const msg = String(e?.message || e).slice(0, 300);
        resumen.fallidas.push(`#${f.numero}: ${msg}`);
        const intentos = (d?.retry_count || 0) + 1;
        if (intentos >= MAX_INTENTOS_ECF && f.usuario_id) {
          await supabase.from("notificaciones").insert({
            tenant_id, user_id: f.usuario_id, tipo: "ecf_no_emitido",
            titulo: `La factura #${f.numero} sigue SIN e-CF tras ${intentos} intentos`,
            mensaje: `Hay que revisarla a mano. Último error: ${msg}`,
          });
        }
      }
    }
  }
  return resumen;
}

// (10/10/2026) Salud DGII de cada empresa, una vez al día (plan, paso 4).
// Certificado: se abre el .p12 y se lee su vencimiento (no está guardado en
// otro lado). Secuencias: lo que queda del rango autorizado y su fecha de
// vencimiento. Avisa con alertas_avisar (campana del superadmin y, si es
// urgente, chat de Hermes). El título lleva el "escalón" (30/15/7 días) para
// que cada escalón avise una vez y no todos los días.
async function saludDgii(supabase) {
  const resumen = { empresas: 0, avisos: [] };
  const avisar = async (tenant, titulo, mensaje, urgente, cadaHoras) => {
    const { error } = await supabase.rpc("alertas_avisar", {
      p_tipo: "alerta_dgii", p_tenant: tenant, p_titulo: titulo, p_mensaje: mensaje,
      p_urgente: urgente, p_cada_horas: cadaHoras,
    });
    resumen.avisos.push(error ? `ERROR aviso: ${error.message}` : titulo);
  };
  const { data: integs } = await supabase.from("integraciones_fiscales")
    .select("tenant_id, config, modo").eq("proveedor", "dgii_directo").eq("activo", true);
  for (const integ of integs || []) {
    resumen.empresas++;
    const { data: emp } = await supabase.from("config_empresa").select("nombre")
      .eq("tenant_id", integ.tenant_id).maybeSingle();
    const nombre = emp?.nombre || String(integ.tenant_id).slice(0, 8);
    // Certificado
    try {
      const { cert } = await loadAndParseP12(supabase, integ.config);
      const dias = Math.ceil((cert.validity.notAfter.getTime() - Date.now()) / 86400000);
      const fecha = cert.validity.notAfter.toISOString().slice(0, 10);
      if (dias <= 30) {
        const escalon = dias <= 0 ? "VENCIDO" : dias <= 7 ? "vence en 7 días o menos" : dias <= 15 ? "vence en 15 días o menos" : "vence en 30 días o menos";
        await avisar(integ.tenant_id, `Certificado digital de ${nombre}: ${escalon}`,
          `Vence el ${fecha} (${dias} días). Renuévalo con la entidad certificadora y súbelo en Configuración → DGII. Sin certificado vigente la empresa NO puede emitir e-CF.`,
          dias <= 7, dias <= 7 ? 24 : 24 * 20);
      }
    } catch (e) {
      await avisar(integ.tenant_id, `No se pudo abrir el certificado digital de ${nombre}`,
        `MotoFlow no puede firmar sus e-CF: ${String(e?.message || e).slice(0, 200)}. Revisa el archivo y la contraseña en Configuración → DGII.`,
        true, 24);
    }
    if (integ.modo !== "produccion") continue;
    // Secuencias de producción
    const secs = await leerRangosProduccion(supabase, integ.tenant_id, "tipo_ecf, desde, hasta, ultimo")
      .catch((e) => { resumen.avisos.push(`ERROR secuencias de ${nombre}: ${e.message}`); return Object.assign([], { sinColumna: true }); });
    for (const s of secs || []) {
      const total = Number(s.hasta) - Number(s.desde) + 1;
      const quedan = Number(s.hasta) - Number(s.ultimo);
      if (quedan <= Math.max(5, Math.ceil(total * 0.1))) {
        await avisar(integ.tenant_id, `Secuencia E${s.tipo_ecf} de ${nombre} se está agotando`,
          `Quedan ${quedan} de ${total} números (hasta E${s.tipo_ecf}${String(s.hasta).padStart(10, "0")}). Solicita un nuevo rango en la Oficina Virtual de la DGII y cárgalo en MotoFlow antes de que se acabe.`,
          quedan <= 2, quedan <= 2 ? 24 : 72);
      }
    }
    // (11/12/2026) Vencimiento de cada rango (los que lo llevan), juntos por fecha.
    const porFecha = new Map();
    for (const s of secs || []) {
      if (secs.sinColumna || !llevaVencimientoSecuencia(s.tipo_ecf)) continue;
      if (Number(s.hasta) - Number(s.ultimo) <= 0) continue;
      if (!s.fecha_vencimiento) {
        const e31 = String(s.tipo_ecf) === "31";
        await avisar(integ.tenant_id, `Al rango E${s.tipo_ecf} de ${nombre} le falta la fecha de vencimiento`,
          `${e31 ? "Sin esa fecha no se emiten facturas de crédito fiscal (E31)." : `Ponla antes de usar E${s.tipo_ecf}.`} Va en Configuración → DGII → Secuencias e-NCF (columna «Vence»), tal como sale en la autorización de la DGII.`,
          e31, e31 ? 24 : 24 * 7);
        continue;
      }
      const k = String(s.fecha_vencimiento).slice(0, 10);
      porFecha.set(k, [...(porFecha.get(k) || []), `E${s.tipo_ecf}`]);
    }
    for (const [iso, lista] of porFecha) {
      const vence = new Date(`${iso}T23:59:59-04:00`);
      const dias = Math.ceil((vence.getTime() - Date.now()) / 86400000);
      if (dias <= 30) {
        await avisar(integ.tenant_id, `Las secuencias ${lista.join(", ")} de ${nombre} vencen ${dias <= 0 ? "YA" : "pronto"}`,
          `Fecha de vencimiento: ${isoADgii(iso)} (${dias} días). Solicita las nuevas en la Oficina Virtual de la DGII y cárgalas con su fecha.`,
          dias <= 7, dias <= 7 ? 24 : 24 * 7);
      }
    }
  }
  return resumen;
}

async function logEcfAecf(supabase, docId, estado, payload) {
  // estado: 'aprobado' | 'rechazado' (B2B tipo 31)
  const { error } = await supabase
    .from("documentos_fiscales")
    .update({
      aecf_estado: estado,
      aecf_recibido_at: new Date().toISOString(),
      aecf_payload: payload,
      updated_at: new Date().toISOString(),
    })
    .eq("id", docId);
  if (error) throw new Error(`Error registrando AECF: ${error.message}`);
}

async function logEcfError(supabase, docId, errorMessage) {
  const { error } = await supabase
    .from("documentos_fiscales")
    .update({
      estado: "error",
      error_message: errorMessage,
      retry_count: 1, // se incrementa via stored procedure si reintentamos
      updated_at: new Date().toISOString(),
    })
    .eq("id", docId);
  if (error) console.error("[emitir-fiscal] Error registrando error:", error);
}

async function uploadSignedXml(supabase, tenantId, encf, xmlString) {
  // path: <tenant>/<año>/<mes>/<encf>.xml
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const path = `${tenantId}/${year}/${month}/${encf}.xml`;

  // upsert: true — el XML para un mismo e-NCF es determinístico. Si la
  // misma operación se reintenta (timeout, auth DGII falló, etc.) no
  // queremos que el storage bloquee el retry. En producción, si el
  // e-NCF es realmente nuevo (correlativo único), nunca habrá colisión.
  const { error: upErr } = await supabase.storage
    .from("ecf-xmls")
    .upload(path, new Blob([xmlString], { type: "application/xml" }), {
      upsert: true,
      contentType: "application/xml",
    });
  if (upErr) throw new Error(`Error subiendo XML firmado: ${upErr.message}`);
  return path;
}

// ============================================================
// HELPERS: Carga y parsing del certificado .p12 (DGII)
// ============================================================
// loadAndParseP12 baja el .p12 del Storage, descifra el password,
// y parsea el archivo con node-forge para devolver:
//   - cert     : objeto X.509 del emisor (uso en metadata)
//   - privateKey: clave privada (para firma XAdES-BES en futuro)
//   - metadata : { subject_cn, issuer_cn, valid_from, valid_to, serial }
// La password en plaintext NUNCA sale de esta funcion.

async function loadAndParseP12(supabase, config) {
  const path = config?.certificado_storage_path;
  const ctEnc = config?.certificado_password_enc;
  const ivEnc = config?.certificado_password_iv;
  if (!path) throw new Error("No hay certificado_storage_path en la config");
  if (!ctEnc || !ivEnc) throw new Error("No hay password cifrado en la config");

  // 1. Bajar el .p12 desde Storage privado
  const { data: blob, error: dlErr } = await supabase.storage
    .from("certificados-dgii")
    .download(path);
  if (dlErr) throw new Error(`No se pudo bajar el .p12: ${dlErr.message}`);
  const buf = new Uint8Array(await blob.arrayBuffer());

  // 2. Descifrar el password con la master key
  const password = await decryptPassword(ctEnc, ivEnc);

  // 3. Parsear el .p12 con node-forge
  let p12;
  try {
    // forge necesita el DER como binary string
    let bin = "";
    for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    const p12Asn1 = forge.asn1.fromDer(bin);
    p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password);
  } catch (e) {
    throw new Error(`No se pudo abrir el .p12 (password incorrecto o archivo invalido): ${e.message}`);
  }

  // 4. Extraer cert y private key
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag });
  const cert = certBags[forge.pki.oids.certBag]?.[0]?.cert;
  if (!cert) throw new Error("El .p12 no contiene certificado X.509");

  const keyBags = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag });
  const privateKey = keyBags[forge.pki.oids.pkcs8ShroudedKeyBag]?.[0]?.key
    ?? p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag]?.[0]?.key;
  if (!privateKey) throw new Error("El .p12 no contiene la clave privada");

  // 5. Metadata legible
  const getField = (name, attrs) => attrs.getField(name)?.value || null;
  const metadata = {
    subject_cn:  getField("CN", cert.subject),
    subject_o:   getField("O",  cert.subject),
    subject_c:   getField("C",  cert.subject),
    issuer_cn:   getField("CN", cert.issuer),
    issuer_o:    getField("O",  cert.issuer),
    valid_from:  cert.validity.notBefore.toISOString(),
    valid_to:    cert.validity.notAfter.toISOString(),
    serial:      cert.serialNumber,
    self_signed: cert.subject.hash === cert.issuer.hash,
  };

  return { cert, privateKey, metadata };
}

// ============================================================
// ADAPTER: ALEGRA
// ============================================================
// Estado: ✅ producción. Funciona con la API REST de Alegra.
// Config esperada:
//   { user: string, token: string }

async function alegraFetch(path, method, user, token, payload) {
  const basic = btoa(`${user}:${token}`);
  const resp = await fetch(`https://api.alegra.com/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${basic}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(`Alegra ${resp.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

async function alegraTestConnection(config) {
  const result = await alegraFetch("/companies", "GET", config.user, config.token);
  return { ok: true, company: result.name || result.id };
}

async function alegraGetOrCreateContact(supabase, config, cliente) {
  // Si ya tiene fiscal_contact_id, retornarlo
  if (cliente.fiscal_contact_id) return cliente.fiscal_contact_id;

  const payload = {
    name: [{ firstName: cliente.nombre }],
    identification: cliente.rnc || undefined,
    phonePrimary: cliente.telefono || undefined,
    email: cliente.email || undefined,
    address: { address: cliente.direccion || undefined },
    type: ["client"],
  };

  const resp = await alegraFetch("/contacts", "POST", config.user, config.token, payload);
  const contactId = String(resp.id);

  // Guardar fiscal_contact_id en clientes
  await supabase
    .from("clientes")
    .update({ fiscal_contact_id: contactId, updated_at: new Date().toISOString() })
    .eq("id", cliente.id);

  return contactId;
}

async function alegraEmitirFactura(supabase, config, factura, detalles, cliente) {
  // 1. Obtener/crear contacto
  let contactId = null;
  if (cliente && cliente.id !== "00000000-0000-0000-0000-000000000000") {
    contactId = await alegraGetOrCreateContact(supabase, config, cliente);
  }

  // 2. Preparar líneas
  const items = detalles.map((d) => ({
    name: d.descripcion || "Producto",
    quantity: d.cantidad,
    price: d.precio,
    discount: d.descuento_monto || 0,
    tax: [{ percentage: (d.itbis_pct || 0.18) * 100 }],
  }));

  // 3. Crear factura
  const invoicePayload = {
    date: new Date(factura.fecha).toISOString().split("T")[0],
    dueDate: factura.forma_pago === "CREDITO"
      ? new Date(new Date(factura.fecha).getTime() + (factura.dias_credito || 30) * 86400000).toISOString().split("T")[0]
      : new Date(factura.fecha).toISOString().split("T")[0],
    client: contactId ? { id: contactId } : undefined,
    items,
    paymentMethod: factura.forma_pago === "CONTADO" ? "cash" : "credit",
    observations: factura.notas || "",
  };

  const resp = await alegraFetch("/invoices", "POST", config.user, config.token, invoicePayload);

  return {
    proveedor_invoice_id: String(resp.id || ""),
    proveedor_number: resp.numberTemplate?.fullNumber || resp.number || null,
    ncf: resp.stamp?.trackId || null,
    response_payload: resp,
    request_payload: invoicePayload,
  };
}

// ============================================================
// ADAPTER: DGII DIRECTO
// ============================================================
// Estado: 🚧 stub — pendiente Fase 3 del proyecto de integración nativa
// con DGII (ver feat/dgii-directo).
//
// Config esperada (cuando se implemente):
//   {
//     rnc_emisor:                 string,
//     nombre_emisor:              string,
//     ambiente:                  'TesteCF' | 'CerteCF' | 'Produccion',
//     certificado_storage_path:   string,   // path en Supabase Storage al .p12 cifrado
//     certificado_password_enc:   string,   // password del .p12 cifrado con AES-256-GCM
//     callback_url:               string,   // endpoint publico para ARECF/AECF
//   }
//
// Pasos pendientes de implementacion:
//   - Cargar .p12 desde storage + descifrar password.
//   - Generar XML por tipo de e-CF (31, 32, 33, 34, 41, 43, 44, 45, 46, 47).
//   - Firma XAdES-BES con el certificado.
//   - POST a endpoint de DGII (Recepcion / Anulacion / Consulta).
//   - Recibir TrackId, persistir, polling de estado.
//   - Almacenar XML firmado en Storage por 10 anos.

// testConnection: valida que el .p12 se pueda abrir con la password
// y que los campos del config esten completos. NO contacta DGII (eso
// requiere que ya este declarado el callback URL en OFV).
async function dgiiDirectoTestConnection(config) {
  if (!config?.rnc_emisor) throw new Error("rnc_emisor no configurado");
  if (!config?.nombre_emisor) throw new Error("nombre_emisor no configurado");
  if (!config?.certificado_storage_path) throw new Error("Sube tu .p12 primero");
  if (!config?.certificado_password_enc) throw new Error("Falta password cifrado");
  // No podemos llamar loadAndParseP12 aqui sin supabase client — lo hace
  // la accion dgii_validate_certificate. testConnection solo valida campos.
  return {
    ok: true,
    rnc: config.rnc_emisor,
    ambiente: config.ambiente || "TesteCF",
    note: "Use 'Validar' para parsear el .p12 y 'Enviar a DGII' para una prueba real.",
  };
}

// emitirFactura: flujo completo end-to-end para DGII directo.
// 1. Genera e-NCF (correlativo del tenant)
// 2. Construye XML segun tipo (31 B2B / 32 B2C, segun cliente)
// 3. Carga .p12 y firma con XAdES-BES
// 4. Sube XML firmado al bucket ecf-xmls (retencion 10 anos)
// 5. Autentica con DGII (semilla -> firma -> token JWT)
// 6. POST RecepcionECF -> recibe TrackId
// 7. Retorna en el formato del contrato EmisorAdapter
async function dgiiDirectoEmitirFactura(supabase, config, factura, detalles, cliente, opts = {}) {
  // opts (10/10/2026, cola de reintento):
  //   encfPrevio / xmlPathPrevio: el e-NCF (y el XML firmado) que ya tomó un
  //     intento fallido de ESTA factura. Se reusan: otro número dejaría un
  //     hueco en la secuencia, y el mismo XML conserva código de seguridad/QR.
  //   fechaVencPrevia: la FechaVencimientoSecuencia que se le dio a ese número.
  //   alAsignar(info): avisa en cuanto hay e-NCF (y luego XML) para guardarlo
  //     antes de hablar con la DGII.
  // 1. Determinar tipo y generar eNCF correlativo
  let tipoEcf = tipoEcfDeCliente(cliente);  // mismo criterio que el builder
  const ambiente = config.ambiente || "TesteCF";
  const esReintento = !!opts.encfPrevio;

  // Correlativo atómico de ESTA empresa. (10/10/2026) get_next_encf la sacaba
  // del usuario de la sesión, que aquí no existe (service key): "Sin tenant en
  // sesion" en todos los intentos. sql/dgii_encf_por_empresa.sql
  let encf = opts.encfPrevio || null;
  if (encf) tipoEcf = String(encf).slice(1, 3); // el número manda: mismo tipo del primer intento

  // (11/12/2026) En producción la FechaVencimientoSecuencia es la del RANGO
  // de ese tipo (la de su autorización), no una general de la empresa. Sin
  // fecha o vencida, se frena ANTES de tomar el número. La fecha usada se
  // guarda con el número (alAsignar) y el reintento usa esa misma.
  const fechaPorRango = ambiente === "Produccion" && llevaVencimientoSecuencia(tipoEcf);
  let fechaRango = null;
  let rangoAntes = null;
  if (fechaPorRango) {
    const leido = await vencimientoDelRango(supabase, factura.tenant_id, tipoEcf);
    const sinColumna = !!leido?.sinColumna; // base sin la columna todavía: queda la fecha de la empresa
    rangoAntes = sinColumna ? null : leido;
    if (!encf && !sinColumna) {
      if (!rangoAntes) {
        throw new Error(
          `No hay rango E${tipoEcf} de producción cargado. Cárgalo (con su fecha de vencimiento) en Configuración → DGII → Secuencias e-NCF. No se gastó ningún número.`,
        );
      }
      if (!rangoAntes.fecha) {
        throw new Error(
          `Falta la fecha de vencimiento del rango E${tipoEcf}. Ponla en Configuración → DGII → Secuencias e-NCF (columna «Vence»), ` +
          "tal como sale en la autorización de la DGII. No se gastó ningún número.",
        );
      }
      if (rangoAntes.vencida) {
        throw new Error(
          `El rango E${tipoEcf} venció el ${rangoAntes.fecha}. Pide uno nuevo en la Oficina Virtual de la DGII y cárgalo con su fecha. No se gastó ningún número.`,
        );
      }
    } else if (encf) {
      // Reintento: si el número es del rango cargado, su fecha de AHORA (por
      // si se corrigió con el lápiz); si ya se cargó otro, la que se le dio.
      const n = Number(String(encf).slice(3));
      fechaRango = rangoAntes?.fecha && n >= rangoAntes.desde ? rangoAntes.fecha : (opts.fechaVencPrevia || null);
    }
  }

  if (!encf) {
    // (14/10/2026) La DGII rechaza el E32 de RD$250,000 o más sin comprador
    // identificado (código 1381, "RNCComprador ... es obligatorio") y el número
    // queda gastado: D Mario FT-6, E320000000002, RD$514,999. Se frena ANTES
    // de tomar el número.
    if (tipoEcf === "32" && Number(factura.total || 0) >= 250000 && !compradorIdentificado(cliente?.rnc)) {
      throw new Error(
        "Factura de consumo de RD$250,000 o más: la DGII exige la cédula, el RNC o el pasaporte del cliente. " +
        "Asígnale a la venta un cliente con su documento y vuelve a emitir. No se gastó ningún número.",
      );
    }
    // (13/11/2026) Propina que no puede ir en el e-CF: también ANTES del número.
    const malPropina = problemaPropinaEcf(factura, detalles, cliente, tipoEcf);
    if (malPropina) throw new Error(`${malPropina} No se gastó ningún número.`);
    const { data: nuevo, error: encfErr } = await supabase.rpc("get_next_encf_empresa", {
      p_tenant: factura.tenant_id,
      p_tipo_ecf: tipoEcf,
      p_ambiente: ambiente,
    });
    if (encfErr || !nuevo) {
      throw new Error(
        `No se pudo asignar e-NCF (${tipoEcf}/${ambiente}): ${encfErr?.message || "secuencia agotada o no configurada en ecf_secuencias"}`
      );
    }
    encf = nuevo;
    if (fechaPorRango && rangoAntes) {
      // Se relee: pudo cargarse un rango nuevo entre la lectura y el número.
      const n = Number(String(encf).slice(3));
      const ahora = await vencimientoDelRango(supabase, factura.tenant_id, tipoEcf).catch(() => null);
      if (ahora?.fecha && n >= ahora.desde) fechaRango = ahora.fecha;
      else if (n >= rangoAntes.desde) fechaRango = rangoAntes.fecha;
    }
    await opts.alAsignar?.({ encf, fecha_vencimiento: fechaRango });
  }

  // 2-3. Cargar .p12; XML: el MISMO del intento anterior si quedó guardado
  const { cert, privateKey } = await loadAndParseP12(supabase, config);
  let xmlFirmado = null, digestValue = "", signatureValue = "", xmlPath = null;
  if (opts.xmlPathPrevio) {
    const { data: blob } = await supabase.storage.from("ecf-xmls").download(opts.xmlPathPrevio);
    if (blob) {
      xmlFirmado = await blob.text();
      xmlPath = opts.xmlPathPrevio;
      signatureValue = (xmlFirmado.match(/<SignatureValue>([^<]+)</) || [])[1] || "";
      digestValue = (xmlFirmado.match(/<DigestValue>([^<]+)</) || [])[1] || "";
    }
  }
  if (!xmlFirmado) {
    const configXml = fechaRango ? { ...config, fecha_vencimiento_secuencia: fechaRango } : config;
    const input = facturaToEcfInput(factura, detalles, cliente, configXml, encf);
    const xmlSinFirmar = buildEcfXml(input.tipo_ecf, input);
    const firmado = await signEcfXml(xmlSinFirmar, cert, privateKey);
    xmlFirmado = firmado.xmlFirmado; digestValue = firmado.digestValue; signatureValue = firmado.signatureValue;
    // 4. Guardar XML firmado en Storage privado
    xmlPath = await uploadSignedXml(supabase, factura.tenant_id, encf, xmlFirmado);
    await opts.alAsignar?.({ encf, xml_path: xmlPath });
  }

  // (10/10/2026) Lo que el recibo necesita para la representación impresa:
  // QR (consultatimbre), código de seguridad y fecha de firma. Se guarda en
  // documentos_fiscales.request_payload.impresion para reimprimir igual.
  const delXml = (tag) => (xmlFirmado.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1] || null;
  const impresion = {
    encf,
    tipo_ecf: tipoEcf,
    ambiente,
    codigo_seguridad: String(signatureValue || "").slice(0, 6),
    fecha_firma: delXml("FechaHoraFirma"),
    fecha_emision: delXml("FechaEmision"),
    fecha_vencimiento: delXml("FechaVencimientoSecuencia"),
    monto_total: delXml("MontoTotal"),
    rnc_emisor: delXml("RNCEmisor"),
    rnc_comprador: delXml("RNCComprador"),
  };

  // 5. Autenticar con DGII
  const auth = await authenticate(cert, privateKey, ambiente);
  const rncArchivo = String(config.rnc_emisor || "").replace(/\D/g, "");
  const fileName = `${rncArchivo}${encf}.xml`;

  // 6a. (10/10/2026) Consumo < RD$250,000: NO va a la recepción normal. Va su
  //     RESUMEN (RFCE) al canal de resúmenes, con el mismo código de seguridad
  //     que imprime el QR. El e-CF completo ya quedó firmado y guardado (paso 4).
  //     Mismo camino que la DGII aceptó en la certificación (Paso 2 y 4).
  const montoTotal = Number((xmlFirmado.match(/<MontoTotal>([^<]+)<\/MontoTotal>/) || [])[1] || 0);
  if (tipoEcf === "32" && montoTotal < 250000) {
    const codigoSeguridad = String(signatureValue || "").slice(0, 6);
    const rfce = buildRfceDesdeEcf(xmlFirmado, codigoSeguridad);
    const { xmlFirmado: rfceFirmado } = await signEcfXml(rfce, cert, privateKey);
    const respuesta = await enviarRfce(rfceFirmado, auth.token, ambiente, fileName);
    const estadoRfce = String(respuesta?.estado || respuesta?.Estado || "").toLowerCase();
    if (estadoRfce.includes("rechaz")) {
      throw new Error(`DGII rechazó el resumen (RFCE) de ${encf}: ${JSON.stringify(respuesta?.mensajes || respuesta).slice(0, 400)}`);
    }
    return {
      proveedor_invoice_id: `RFCE-${encf}`,
      proveedor_number: encf,
      ncf: encf,
      request_payload: {
        tipo_ecf: tipoEcf,
        ambiente,
        via: "rfce",
        impresion,
        xml_path: xmlPath,
        codigo_seguridad: codigoSeguridad,
        digest_value: digestValue,
        signature_value: signatureValue.slice(0, 100) + "...",
      },
      response_payload: respuesta,
    };
  }

  // 6b. Enviar e-CF. En un reintento, primero se pregunta si la DGII ya lo
  //     tiene (el intento anterior pudo llegar y caerse después): reenviarlo
  //     sería un duplicado.
  let recepcion = null;
  if (esReintento) {
    try {
      const t = await consultarTrackIds(config.rnc_emisor, encf, auth.token, ambiente);
      const arr = Array.isArray(t) ? t : (t?.trackIds || t?.TrackIds || []);
      const ult = arr[arr.length - 1];
      const tid = ult?.trackId || ult?.TrackId;
      if (tid) recepcion = { trackId: tid, ya_recibido: true, consulta: ult };
    } catch (_) { /* si la consulta falla, se envía normal */ }
  }
  if (!recepcion) recepcion = await enviarEcf(xmlFirmado, auth.token, ambiente, fileName);
  const trackId = recepcion.trackId || recepcion.TrackId || recepcion.trackid;
  if (!trackId) {
    throw new Error(
      `DGII no devolvio TrackId. Respuesta: ${JSON.stringify(recepcion).slice(0, 300)}`
    );
  }

  // 7. Retornar en formato EmisorAdapter (lo persiste el handler en
  //    documentos_fiscales con la columna ncf=encf y track_id=trackId)
  return {
    proveedor_invoice_id: trackId,
    proveedor_number: encf,
    ncf: encf,
    request_payload: {
      tipo_ecf: tipoEcf,
      ambiente,
      impresion,
      xml_path: xmlPath,
      digest_value: digestValue,
      signature_value: signatureValue.slice(0, 100) + "...",
    },
    response_payload: recepcion,
  };
}

// ============================================================
// (10/10/2026) Emitir una factura: la usa la venta (acción emitir_factura) y
// la cola de reintento (dgii_reintentar_pendientes). Devuelve el resultado o
// lanza.
// ============================================================
// opts.docReservado (11/11/2026): id de la fila que dgii_reemitir_rechazado ya
// apartó en "procesando"; esa no cuenta como "se está emitiendo en otro lado".
async function emitirFacturaFiscal(supabase, tenantId, factura_id, callerUserId, opts = {}) {

  // 0. (19/11/2026) Plan FREE: sin facturación electrónica, aunque le haya
  //    quedado la integración de la prueba (decisión del dueño). Va antes de
  //    tocar la DGII: el trigger de facturas no frena a esta función (escribe
  //    como service_role). sql/plan_free.sql
  const { data: planVigente } = await supabase.rpc("_plan_vigente", { p_tenant: tenantId });
  if (String(planVigente || "").toUpperCase() === "FREE") {
    throw new Error("El plan FREE no incluye facturación electrónica. Viene desde el plan BÁSICO.");
  }

  // 1. Cargar integración del tenant
  const { data: integ, error: integError } = await supabase
    .from("integraciones_fiscales")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("activo", true)
    .single();

  if (integError || !integ) {
    throw new Error("No hay integración fiscal activa para esta empresa");
  }

  const adaptador = ADAPTADORES[integ.proveedor];
  if (!adaptador) throw new Error(`Proveedor '${integ.proveedor}' no soportado`);

  // 2. Cargar factura
  const { data: factura, error: facturaError } = await supabase
    .from("facturas")
    .select("*")
    .eq("id", factura_id)
    .eq("tenant_id", tenantId)
    .single();

  if (facturaError || !factura) throw new Error("Factura no encontrada");
  // (11/11/2026) Una venta anulada no lleva comprobante nuevo (la cola ya lo
  // saltaba; el Monitor y la reemisión de rechazados no).
  if (String(factura.estado || "").toUpperCase() === "ANULADA") throw new Error("La factura está anulada: no se le emite comprobante");

  // 3. Verificar que no esté ya emitida
  const { data: existingDoc } = await supabase
    .from("documentos_fiscales")
    .select("id, estado")
    .eq("factura_id", factura_id)
    .eq("estado", "emitido")
    .maybeSingle();

  if (existingDoc) {
    throw new Error("Esta factura ya tiene un documento fiscal emitido");
  }

  // 4. Cargar detalles
  const { data: detalles } = await supabase
    .from("facturas_detalle")
    .select("*")
    .eq("factura_id", factura_id);

  if (!detalles?.length) throw new Error("Factura sin detalle");

  // 5. Cargar cliente
  let cliente = null;
  if (factura.cliente_id) {
    const { data: clienteData } = await supabase
      .from("clientes")
      .select("*")
      .eq("id", factura.cliente_id)
      .single();
    cliente = clienteData;
  }
  cliente = await compradorReal(supabase, factura, cliente);

  // 6. Registro. (10/10/2026) Si un intento anterior de ESTA factura falló,
  //    se reusa su fila: guarda el e-NCF (y el XML) que ya tomó.
  // Con docReservado se usa ESA fila (las notas guardan el mismo factura_id).
  const { data: previo } = opts.docReservado
    ? await supabase.from("documentos_fiscales")
      .select("id, estado, retry_count, request_payload, updated_at")
      .eq("id", opts.docReservado).maybeSingle()
    : await supabase
      .from("documentos_fiscales")
      .select("id, estado, retry_count, request_payload, updated_at")
      .eq("factura_id", factura.id)
      .in("estado", ["error", "procesando"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
  if (previo?.estado === "procesando" && previo.id !== opts.docReservado && Date.now() - new Date(previo.updated_at).getTime() < 3 * 60 * 1000) {
    throw new Error("Esta factura ya se está emitiendo en este momento; espera un minuto.");
  }
  let docFiscal;
  if (previo) {
    const { data: reusado, error: reErr } = await supabase
      .from("documentos_fiscales")
      .update({
        estado: "procesando", error_message: null,
        retry_count: (previo.retry_count || 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", previo.id)
      .select()
      .single();
    if (reErr || !reusado) throw new Error(`Error retomando el documento fiscal: ${reErr?.message || "sin fila"}`);
    docFiscal = reusado;
  } else {
    // Fase 3.3: guardar emitido_por para trazabilidad (art. 38 NES DGII).
    const { data: nuevo, error: docError } = await supabase
      .from("documentos_fiscales")
      .insert({
        tenant_id: tenantId,
        factura_id: factura.id,
        proveedor: integ.proveedor,
        tipo_documento: "factura",
        estado: "procesando",
        emitido_por: callerUserId,
      })
      .select()
      .single();
    if (docError) throw new Error(`Error creando documento fiscal: ${docError.message}`);
    docFiscal = nuevo;
  }
  const asignadoAntes = docFiscal.request_payload?.encf_asignado || null;
  const xmlAntes = docFiscal.request_payload?.xml_path_asignado || null;
  // Guarda el e-NCF/XML en cuanto existen, ANTES de hablar con la DGII.
  const alAsignar = async (info) => {
    const rp = { ...(docFiscal.request_payload || {}), encf_asignado: info.encf };
    if (info.xml_path) rp.xml_path_asignado = info.xml_path;
    if (info.fecha_vencimiento) rp.fecha_vencimiento_asignada = info.fecha_vencimiento;
    docFiscal.request_payload = rp;
    const { error: e } = await supabase.from("documentos_fiscales")
      .update({ request_payload: rp, updated_at: new Date().toISOString() })
      .eq("id", docFiscal.id);
    if (e) console.error("guardar e-NCF asignado:", e.message);
  };

  // 7. Emitir via adaptador
  try {
    const configEmisor = await resolveEmisorConfig(supabase, tenantId, integ.config);
    const resultado = await adaptador.emitirFactura(
      supabase, configEmisor, factura, detalles, cliente,
      {
        encfPrevio: asignadoAntes, xmlPathPrevio: xmlAntes, alAsignar,
        fechaVencPrevia: docFiscal.request_payload?.fecha_vencimiento_asignada || null,
      },
    );

    // 8. Actualizar como emitido
    // Para DGII directo, persistir tambien tipo_ecf, track_id, xml_path, ambiente
    const updatePayload = {
      estado: "emitido",
      proveedor_invoice_id: resultado.proveedor_invoice_id,
      proveedor_number: resultado.proveedor_number,
      ncf: resultado.ncf,
      request_payload: resultado.request_payload,
      response_payload: resultado.response_payload,
      emitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    if (integ.proveedor === "dgii_directo") {
      updatePayload.track_id = resultado.proveedor_invoice_id;  // mismo valor
      updatePayload.encf = resultado.ncf;
      updatePayload.tipo_ecf = resultado.request_payload?.tipo_ecf || null;
      updatePayload.ambiente = resultado.request_payload?.ambiente || null;
      updatePayload.xml_firmado_path = resultado.request_payload?.xml_path || null;
      // El RFCE contesta en el acto (Aceptado / Aceptado Condicional);
      // el e-CF normal queda "enviado" hasta consultar su TrackId.
      // (10/10/2026) La DGII contesta "Aceptado" / "Aceptado Condicional" y el
      // CHECK de la columna solo admite aceptado | aceptado_condicional | ...:
      // sin normalizar, el update fallaba callado y la fila se quedaba
      // en "procesando" sin e-NCF (primera venta real de D Mario).
      const estadoInmediato = (() => {
        if (resultado.request_payload?.via !== "rfce") return "";
        const e = String(resultado.response_payload?.estado || resultado.response_payload?.Estado || "").toLowerCase();
        if (e.includes("condicional")) return "aceptado_condicional";
        if (e.includes("aceptado")) return "aceptado";
        if (e.includes("rechaz")) return "rechazado";
        return "";
      })();
      updatePayload.estado_dgii = estadoInmediato || "enviado";
    }
    const { error: updErr } = await supabase
      .from("documentos_fiscales")
      .update(updatePayload)
      .eq("id", docFiscal.id);
    if (updErr) {
      // El comprobante YA salió a la DGII: no se puede perder el e-NCF.
      console.error("documentos_fiscales update:", updErr.message);
      // Respaldo SIN las columnas con índice único (encf, track_id): fue un
      // índice único el que tumbó el update del E310000000001 de D Mario.
      // ncf y request_payload.impresion bastan para reimprimir y rastrear.
      const { error: updErr2 } = await supabase.from("documentos_fiscales").update({
        estado: "emitido", ncf: resultado.ncf,
        tipo_ecf: updatePayload.tipo_ecf ?? null, ambiente: updatePayload.ambiente ?? null,
        request_payload: resultado.request_payload, response_payload: resultado.response_payload,
        error_message: `update parcial: ${updErr.message}`.slice(0, 500),
        emitted_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", docFiscal.id);
      if (updErr2) console.error("documentos_fiscales update de respaldo:", updErr2.message);
    }

    if (resultado.ncf) {
      await supabase
        .from("facturas")
        .update({ ncf: resultado.ncf })
        .eq("id", factura.id);
    }

    return {
      ok: true,
      factura_id: factura.id,
      proveedor_invoice_id: resultado.proveedor_invoice_id,
      proveedor_number: resultado.proveedor_number,
      ncf: resultado.ncf,
      impresion: resultado.request_payload?.impresion || null,
    };

  } catch (emitError) {
    // Marcar como error
    await supabase
      .from("documentos_fiscales")
      .update({
        estado: "error",
        error_message: emitError.message,
        retry_count: (docFiscal.retry_count || 0) + (previo ? 0 : 1),
        updated_at: new Date().toISOString(),
      })
      .eq("id", docFiscal.id);

    throw emitError;
  }
}

// ============================================================
// REGISTRO DE PROVEEDORES
// ============================================================
const ADAPTADORES = {
  alegra: {
    testConnection: alegraTestConnection,
    emitirFactura: alegraEmitirFactura,
  },
  dgii_directo: {
    testConnection: dgiiDirectoTestConnection,
    emitirFactura: dgiiDirectoEmitirFactura,
  },
  // Agregar aqui futuros adapters: alanube, dgmax, voxel, etc.
};

// ============================================================
// HANDLER PRINCIPAL
// ============================================================

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { action } = body;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // Verificar autenticacion. Hay dos modos:
    //   1) Usuario normal con JWT — el tenant viene del profile.
    //   2) Cron / service-role con service_role key — el tenant
    //      viene de body.service_tenant_id o del header X-Tenant-Id.
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No autorizado");
    const token = authHeader.replace("Bearer ", "");

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const isServiceRole = !!serviceKey && token === serviceKey;

    // ── ACTION: dgii_revisar_pendientes ── (tarea programada, todas las empresas)
    // La clave x-cron-secret (secreto CRON_SECRET_FISCAL) SOLO abre esta acción.
    if (action === "dgii_revisar_pendientes" || action === "dgii_reintentar_pendientes" || action === "dgii_salud") {
      const cronSecret = Deno.env.get("CRON_SECRET_FISCAL") ?? "";
      const esCron = !!cronSecret && req.headers.get("x-cron-secret") === cronSecret;
      if (!esCron && !isServiceRole) throw new Error("No autorizado");
      const resumen = action === "dgii_revisar_pendientes"
        ? await revisarPendientesDgii(supabase)
        : action === "dgii_salud"
          ? await saludDgii(supabase)
          : await reintentarPendientesDgii(supabase);
      return new Response(JSON.stringify({ ok: true, ...resumen }), { status: 200, headers: corsHeaders });
    }

    let tenantId;
    // Fase 3.3: ID del caller para trazabilidad (emitido_por).
    // En modo service_role queda NULL (cron / system).
    let callerUserId: string | null = null;
    if (isServiceRole) {
      // Modo cron/system: confiar en body.service_tenant_id o header X-Tenant-Id
      tenantId = body.service_tenant_id || req.headers.get("X-Tenant-Id");
      if (!tenantId) {
        throw new Error("service_tenant_id requerido cuando se usa service_role");
      }
    } else {
      // Modo usuario normal: validar JWT y leer profile
      const { data: { user }, error: userError } = await supabase.auth.getUser(token);
      if (userError || !user) throw new Error("Token inválido");
      callerUserId = user.id;

      // (10/10/2026) La EMPRESA ACTIVA, no profiles.tenant_id. El dueño trabaja
      // varias empresas y su perfil no tiene una fija: con profiles.tenant_id
      // la primera factura real de D Mario ni se intentó ("Usuario sin
      // tenant"). get_user_tenant() con la sesión del usuario resuelve la
      // empresa activa y comprueba que tenga acceso a ella.
      const comoUsuario = createClient(
        Deno.env.get("SUPABASE_URL") ?? "",
        Deno.env.get("SUPABASE_ANON_KEY") ?? "",
        { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } },
      );
      const { data: tenantActivo } = await comoUsuario.rpc("get_user_tenant");
      if (!tenantActivo) throw new Error("Usuario sin empresa activa");
      tenantId = tenantActivo;
    }

    // ── ACTION: test_connection ──
    if (action === "test_connection") {
      const { proveedor, config } = body;
      const adaptador = ADAPTADORES[proveedor];
      if (!adaptador) throw new Error(`Proveedor '${proveedor}' no soportado`);

      const result = await adaptador.testConnection(config);
      return new Response(JSON.stringify({ ok: true, ...result }), {
        status: 200,
        headers: corsHeaders,
      });
    }

    // ── ACTION: emitir_factura ──
    if (action === "emitir_factura") {
      const { factura_id } = body;
      if (!factura_id) throw new Error("factura_id es requerido");
      const r = await emitirFacturaFiscal(supabase, tenantId, factura_id, callerUserId);
      return new Response(JSON.stringify(r), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_save_certificate_meta ──
    // Llamada por el frontend DESPUES de subir el .p12 al Storage privado
    // (path: <tenant_id>/certificado.p12). Recibe el password en plaintext,
    // lo cifra con la master key y lo guarda en integraciones_fiscales.config.
    if (action === "dgii_save_certificate_meta") {
      const {
        rnc_emisor, nombre_emisor, ambiente, callback_url,
        fecha_vencimiento_secuencia, certificado_password, storage_path,
        municipio, provincia, nombre_comercial,
      } = body;

      if (!certificado_password) throw new Error("certificado_password es requerido");
      if (!storage_path) throw new Error("storage_path es requerido");

      // Cifrar password
      const { iv, ciphertext } = await encryptPassword(certificado_password);

      const config = {
        rnc_emisor: rnc_emisor || null,
        nombre_emisor: nombre_emisor || null,
        nombre_comercial: nombre_comercial || null,
        municipio: municipio || null,
        provincia: provincia || null,
        ambiente: ambiente || "TesteCF",
        callback_url: callback_url || null,
        fecha_vencimiento_secuencia: normalizeDgiiDate(fecha_vencimiento_secuencia),
        certificado_storage_path: storage_path,
        certificado_password_enc: ciphertext,
        certificado_password_iv: iv,
      };

      // (29/10/2026) Probar que la contraseña abre el .p12 ANTES de guardar.
      // Antes se guardaba cualquier cosa y el error salía después, al firmar.
      try {
        await loadAndParseP12(supabase, config);
      } catch (e) {
        const msg = String(e?.message || e);
        return new Response(JSON.stringify({
          ok: false,
          error: /password|MAC/i.test(msg)
            ? "La contraseña no abre este certificado. Revisa la contraseña que te dio la entidad certificadora (DigiFirma, Cámara TIC, etc.) y vuelve a subirlo."
            : `El archivo no es un certificado .p12 válido: ${msg}`,
        }), { status: 200, headers: corsHeaders });
      }

      // Upsert en integraciones_fiscales (una fila por tenant + proveedor)
      const { data: existente } = await supabase
        .from("integraciones_fiscales")
        .select("id, modo, activo, config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      // Lo que ya tenía (dirección, produccion_desde...) se conserva; un campo
      // dejado en blanco no borra el guardado. La metadata era del certificado viejo.
      if (existente?.config) {
        for (const [k, v] of Object.entries(existente.config)) {
          if (config[k] == null && v != null && k !== "metadata") config[k] = v;
        }
      }

      let integId = existente?.id;
      if (!integId) {
        // Se crea en pruebas; si pidió Producción, aplicarModoSegunAmbiente
        // revisa los requisitos y lo sube.
        const { data: nueva, error: insErr } = await supabase
          .from("integraciones_fiscales")
          .insert({
            tenant_id: tenantId,
            proveedor: "dgii_directo",
            config: { ...config, ambiente: config.ambiente === "Produccion" ? "CerteCF" : config.ambiente },
            activo: true,
            modo: "pruebas",
          })
          .select("id").single();
        if (insErr) throw new Error(`Error creando integracion: ${insErr.message}`);
        integId = nueva.id;
      }

      const antes = existente
        ? { modo: existente.modo, ambiente: existente.config?.ambiente, activo: existente.activo }
        : { modo: "pruebas", ambiente: "CerteCF", activo: true };
      const r = await aplicarModoSegunAmbiente(supabase, tenantId, integId, config, antes, true);
      // Un solo .p12 por empresa en el bucket: se borra el que sobra (el viejo
      // si se aceptó el nuevo; el nuevo si se rechazó).
      const pathViejo = existente?.config?.certificado_storage_path;
      const sobra = r.ok ? (pathViejo && pathViejo !== storage_path ? pathViejo : null)
                         : (storage_path !== pathViejo ? storage_path : null);
      if (sobra) {
        const { error: rmErr } = await supabase.storage.from("certificados-dgii").remove([sobra]);
        if (rmErr) console.warn("[emitir-fiscal] no se pudo borrar el .p12 sobrante:", rmErr.message);
      }
      return new Response(JSON.stringify(r), {
        status: 200, headers: corsHeaders,
      });
    }

    // ── ACTION: dgii_requisitos_produccion ── (04/11/2026) solo LEE: dice qué le
    // falta a la empresa para pasar a Producción, sin cambiar nada.
    if (action === "dgii_requisitos_produccion") {
      const { data: integ } = await supabase.from("integraciones_fiscales")
        .select("config, modo").eq("tenant_id", tenantId).eq("proveedor", "dgii_directo").maybeSingle();
      if (!integ?.config) throw new Error("No hay configuracion DGII directo para este tenant");
      const r = await requisitosProduccion(supabase, tenantId, integ.config);
      return new Response(JSON.stringify({ ok: true, modo: integ.modo, listo: !r.faltas.length, ...r }), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_activar ── (04/11/2026) volver a encender tras «Desactivar».
    // Lo vendido mientras estuvo apagada no se emite: si está en producción,
    // el corte de la cola pasa a ahora.
    if (action === "dgii_activar") {
      const { data: integ } = await supabase.from("integraciones_fiscales")
        .select("id, config, modo").eq("tenant_id", tenantId).eq("proveedor", "dgii_directo").maybeSingle();
      if (!integ?.id) throw new Error("No hay configuracion DGII directo para este tenant");
      const config = integ.modo === "produccion"
        ? { ...(integ.config || {}), produccion_desde: new Date().toISOString() }
        : integ.config;
      const { data: upd, error } = await supabase.from("integraciones_fiscales")
        .update({ activo: true, config, updated_at: new Date().toISOString() })
        .eq("id", integ.id).select("id");
      if (error) throw new Error(error.message);
      if (!upd?.length) throw new Error("No se activó (0 filas)");
      return new Response(JSON.stringify({ ok: true, modo: integ.modo }), { status: 200, headers: corsHeaders });
    }

    if (action === "dgii_update_config_meta") {
      const {
        rnc_emisor, nombre_emisor, ambiente, callback_url, fecha_vencimiento_secuencia,
        municipio, provincia, nombre_comercial,
      } = body;
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("id, config, modo, activo")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.id) throw new Error("No hay configuracion DGII directo para este tenant");

      const config = {
        ...(integ.config || {}),
        rnc_emisor: rnc_emisor || integ.config?.rnc_emisor || null,
        nombre_emisor: nombre_emisor || integ.config?.nombre_emisor || null,
        // (23/11/2026) Texto vacío a propósito = se borra (antes quedaba el
        // viejo y la RI seguía con él) y se marca para que la emisión no lo
        // rellene con el nombre de la empresa. null/ausente = se conserva.
        ...(typeof nombre_comercial === "string"
          ? { nombre_comercial: nombre_comercial.trim() || null, nombre_comercial_borrado: !nombre_comercial.trim() }
          : { nombre_comercial: integ.config?.nombre_comercial || null }),
        municipio: municipio || integ.config?.municipio || null,
        provincia: provincia || integ.config?.provincia || null,
        ambiente: ambiente || integ.config?.ambiente || "TesteCF",
        callback_url: callback_url || null,
        // (11/12/2026) En producción la pantalla no la manda (va por rango): se conserva.
        fecha_vencimiento_secuencia: fecha_vencimiento_secuencia === undefined
          ? (integ.config?.fecha_vencimiento_secuencia || null)
          : normalizeDgiiDate(fecha_vencimiento_secuencia),
      };

      // El ambiente decide el modo; a Producción solo si cumple todo.
      const r = await aplicarModoSegunAmbiente(supabase, tenantId, integ.id, config,
        { modo: integ.modo, ambiente: integ.config?.ambiente, activo: integ.activo });
      return new Response(JSON.stringify(r), {
        status: 200, headers: corsHeaders,
      });
    }

    // ── ACTION: dgii_test_xml_generation ──
    // DEV/QA: dado un factura_id existente, genera el XML del e-CF
    // que se enviaria a DGII (sin firmar, sin enviar). Util para
    // inspeccionar visualmente que el XML tiene la forma correcta
    // antes de avanzar con firma y envio.
    if (action === "dgii_test_xml_generation") {
      const { factura_id, encf_override } = body;
      if (!factura_id) throw new Error("factura_id requerido");

      // Cargar config del emisor
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("No hay config DGII directo para este tenant");

      // Cargar factura + detalles + cliente
      const { data: factura, error: fErr } = await supabase
        .from("facturas")
        .select("*")
        .eq("id", factura_id)
        .eq("tenant_id", tenantId)
        .single();
      if (fErr || !factura) throw new Error("Factura no encontrada");

      const { data: detalles } = await supabase
        .from("facturas_detalle")
        .select("*")
        .eq("factura_id", factura_id);
      if (!detalles?.length) throw new Error("Factura sin detalle");

      let cliente = null;
      if (factura.cliente_id) {
        const { data: c } = await supabase
          .from("clientes")
          .select("*")
          .eq("id", factura.cliente_id)
          .maybeSingle();
        cliente = c;
      }
      cliente = await compradorReal(supabase, factura, cliente);

      // Determinar tipo_ecf basado en si el cliente tiene RNC (B2B=31, B2C=32)
      const detectedTipo = tipoEcfDeCliente(cliente);  // mismo criterio que el builder
      // Generar e-NCF de prueba que coincida con el tipo detectado
      const encf = encf_override || `E${detectedTipo}0000000001`;

      let xml, input;
      try {
        const configEmisor = await resolveEmisorConfig(supabase, tenantId, integ.config);
        input = facturaToEcfInput(factura, detalles, cliente, configEmisor, encf);
        xml = buildEcfXml(input.tipo_ecf, input);
      } catch (xmlErr) {
        // Error con contexto: que datos teniamos
        throw new Error(
          `Generando XML: ${xmlErr.message} | factura.numero=${factura.numero} cliente_id=${factura.cliente_id || 'null'} detalles=${detalles?.length || 0} config_keys=${Object.keys(integ.config || {}).join(',')}`
        );
      }

      return new Response(JSON.stringify({
        ok: true,
        encf,
        tipo_ecf: input.tipo_ecf,
        xml,
        input,  // util para debugging
      }), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_test_xml_sign ──
    // DEV/QA: toma una factura, genera el XML del e-CF, lo FIRMA
    // con el .p12 cargado y devuelve el XML firmado para inspeccion.
    // Sin enviar a DGII todavia. Util para validar el chunk 3d.
    if (action === "dgii_test_xml_sign") {
      const { factura_id, encf_override } = body;
      if (!factura_id) throw new Error("factura_id requerido");

      // 1. Cargar config del emisor
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("No hay config DGII directo para este tenant");

      // 2. Cargar factura + detalles + cliente
      const { data: factura, error: fErr } = await supabase
        .from("facturas")
        .select("*")
        .eq("id", factura_id)
        .eq("tenant_id", tenantId)
        .single();
      if (fErr || !factura) throw new Error("Factura no encontrada");

      const { data: detalles } = await supabase
        .from("facturas_detalle")
        .select("*")
        .eq("factura_id", factura_id);
      if (!detalles?.length) throw new Error("Factura sin detalle");

      let cliente = null;
      if (factura.cliente_id) {
        const { data: c } = await supabase
          .from("clientes")
          .select("*")
          .eq("id", factura.cliente_id)
          .maybeSingle();
        cliente = c;
      }
      cliente = await compradorReal(supabase, factura, cliente);

      // 3. Generar XML
      const tipoEcf = tipoEcfDeCliente(cliente);  // mismo criterio que el builder
      const encf = encf_override || `E${tipoEcf}0000000001`;

      let xml, input;
      try {
        const configEmisor = await resolveEmisorConfig(supabase, tenantId, integ.config);
        input = facturaToEcfInput(factura, detalles, cliente, configEmisor, encf);
        xml = buildEcfXml(input.tipo_ecf, input);
      } catch (xmlErr) {
        throw new Error(
          `Generando XML: ${xmlErr.message} | factura.numero=${factura.numero} cliente_id=${factura.cliente_id || 'null'} detalles=${detalles?.length || 0}`
        );
      }

      // 4. Cargar el .p12 + descifrar password + parsear (cert + privateKey)
      const { cert, privateKey, metadata } = await loadAndParseP12(supabase, integ.config);

      // 5. Firmar el XML
      let firmado;
      try {
        firmado = await signEcfXml(xml, cert, privateKey);
      } catch (signErr) {
        throw new Error(`Firmando XML: ${signErr.message}`);
      }

      return new Response(JSON.stringify({
        ok: true,
        encf,
        tipo_ecf: input.tipo_ecf,
        xml_sin_firmar: xml,
        xml_firmado: firmado.xmlFirmado,
        digest_value: firmado.digestValue,
        signature_value_preview: firmado.signatureValue.slice(0, 80) + "...",
        cert_metadata: metadata,
      }), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_test_nota_xml ──
    // DEV/QA: simula una nota (33 o 34) sobre una factura existente.
    // El usuario pasa: factura_id_original, tipo ('33' o '34'),
    // codigo_modificacion (1-6), razon (opcional), e items del ajuste
    // (si no se pasan, asume 100% devolucion = todos los items originales).
    if (action === "dgii_test_nota_xml") {
      const {
        factura_id_original,
        tipo: tipoSolicitado,
        codigo_modificacion,
        razon_modificacion,
        items_ajuste,
        encf_override,
      } = body;
      if (!factura_id_original) throw new Error("factura_id_original requerido");

      const tipo = (tipoSolicitado === "33" || tipoSolicitado === "debito") ? "33" : "34";

      // 1. Cargar config del emisor
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("No hay config DGII directo");

      // 2. Cargar factura original (que se modifica)
      const { data: facturaOrig } = await supabase
        .from("facturas")
        .select("*")
        .eq("id", factura_id_original)
        .eq("tenant_id", tenantId)
        .single();
      if (!facturaOrig) throw new Error("Factura original no encontrada");

      // 3. Necesitamos su e-NCF. Si la factura ya fue emitida via DGII directo,
      //    tendra documentos_fiscales con encf. Si no, el ncf de la factura.
      let encfOriginal = facturaOrig.ncf;
      if (!encfOriginal || !encfOriginal.match(/^E\d{12}$/)) {
        // buscar en documentos_fiscales
        const { data: docOrig } = await supabase
          .from("documentos_fiscales")
          .select("encf")
          .eq("factura_id", factura_id_original)
          .eq("tenant_id", tenantId)
          .not("encf", "is", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        encfOriginal = docOrig?.encf;
      }
      if (!encfOriginal || !encfOriginal.match(/^E\d{12}$/)) {
        // Fallback: usar un encf placeholder de prueba (E31...)
        encfOriginal = "E310000000001";
      }

      // 4. Items del ajuste — si no se pasan, usamos todos los detalles
      //    de la factura original (devolucion total)
      let itemsNota = items_ajuste;
      if (!Array.isArray(itemsNota) || itemsNota.length === 0) {
        const { data: detalles } = await supabase
          .from("facturas_detalle")
          .select("*")
          .eq("factura_id", factura_id_original);
        itemsNota = (detalles || []).map(d => ({
          descripcion: d.descripcion,
          cantidad: d.cantidad,
          precio: d.precio,
          descuento: d.descuento,
          itbis_pct: d.itbis_pct,
          importe: d.importe,
        }));
      }

      // 5. Cargar cliente (si la factura era B2B)
      let cliente = null;
      if (facturaOrig.cliente_id) {
        const { data: c } = await supabase
          .from("clientes")
          .select("*")
          .eq("id", facturaOrig.cliente_id)
          .maybeSingle();
        cliente = c;
      }
      cliente = await compradorReal(supabase, facturaOrig, cliente);

      // 6. e-NCF de la nota (placeholder para test)
      const encf = encf_override || `E${tipo}0000000001`;

      // 7. Generar input + XML
      let xml, input;
      try {
        const configEmisor = await resolveEmisorConfig(supabase, tenantId, integ.config);
        input = notaToEcfInput(
          { fecha: new Date().toISOString(), items: itemsNota, tipo: tipo === "33" ? "debito" : "credito" },
          { ncf: encfOriginal, fecha: facturaOrig.fecha, numero: facturaOrig.numero, cliente_id: facturaOrig.cliente_id },
          cliente,
          configEmisor,
          encf,
          { codigo_modificacion: codigo_modificacion || "3", razon_modificacion: razon_modificacion || null }
        );
        xml = buildEcfXml(input.tipo_ecf, input);
      } catch (xmlErr) {
        throw new Error(
          `Generando XML Tipo ${tipo}: ${xmlErr.message} | factura_orig=${facturaOrig.numero} encf_orig=${encfOriginal} items=${itemsNota.length}`
        );
      }

      return new Response(JSON.stringify({
        ok: true,
        encf,
        tipo_ecf: tipo,
        encf_modificado: encfOriginal,
        codigo_modificacion: input.referencia.codigo_modificacion,
        xml,
        input,
      }), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_sign_external_xml ──
    // Firma cualquier XML externo (ej. el XML de postulacion FI-GDF-016
    // que genera DGII en OFV) con el .p12 del tenant. Util para tramites
    // administrativos en OFV que requieren firma del emisor.
    if (action === "dgii_sign_external_xml") {
      const { xml } = body;
      if (!xml || typeof xml !== "string") throw new Error("xml requerido (string)");

      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("Sube tu .p12 primero en Configuracion → Integracion Fiscal");

      const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
      const { xmlFirmado, digestValue, signatureValue, _diag } = await signXmlGenerico(xml, cert, privateKey);

      return new Response(JSON.stringify({
        ok: true,
        xml_firmado: xmlFirmado,
        // DEBUG: info para diagnosticar "Firma Invalida"
        _debug: {
          xml_input_length: xml.length,
          xml_input_first100: xml.substring(0, 100),
          xml_input_has_crlf: xml.includes("\r\n"),
          xml_input_has_xmldecl: xml.startsWith("<?xml"),
          digest_value: digestValue,
          signature_value_preview: signatureValue?.slice(0, 60),
          xml_firmado_length: xmlFirmado.length,
          // bytes exactos canonicalizados (base64) para verificar offline
          canonical1_b64: _diag?.canonical1_b64,
          canonical1_len: _diag?.canonical1_len,
          canonicalSignedInfo_b64: _diag?.canonicalSignedInfo_b64,
          canonicalSignedInfo_len: _diag?.canonicalSignedInfo_len,
        },
      }), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_certif_send_row ──
    // Procesa UNA fila del set de pruebas DGII (Paso 2 certificacion).
    // El frontend parsea el xlsx y manda fila por fila para mostrar
    // progreso en UI sin timeouts.
    //
    // Body: { row: <fila xlsx>, kind: 'ECF' | 'RFCE' }
    // Returns: { ok, encf, tipo_ecf, track_id, estado_dgii, xml_firmado, errors? }
    if (action === "dgii_certif_send_row") {
      const { row, kind, ecf_row } = body;
      if (!row) throw new Error("row requerido");
      const sheetKind = (kind || "ECF").toUpperCase();
      const tipoEcf = String(row.TipoeCF || "").trim();
      const encf = String(row.ENCF || "").trim();
      if (!tipoEcf || !encf) throw new Error("La fila no tiene TipoeCF/ENCF");

      // 1. Cargar config + cert
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("Config DGII directo ausente. Sube tu .p12 primero.");
      // El set oficial del Portal de Certificacion DGII debe correr siempre
      // contra CerteCF, aunque el certificado tenga TesteCF configurado para
      // pruebas iniciales/pre-certificacion.
      const ambiente = "CerteCF";

      // 2. Para RFCE: derivar CodigoSeguridadeCF de la firma del ECF Tipo 32
      //    correspondiente (estilo dgii-ecf: primeros 6 chars del SignatureValue).
      //    NO agregamos salt — la spec DGII pide que el mismo ECF se envie
      //    despues del RFCE (Fase 4). Si el RFCE usa codigo derivado del
      //    SignatureValue del ECF original, ambos comparten el mismo codigo
      //    y DGII los matchea correctamente.
      let codigoSegRfce = null;
      let manualEcfForRfce = null;
      if (sheetKind === "RFCE") {
        if (!ecf_row) {
          return new Response(JSON.stringify({
            ok: false,
            step: "build",
            error: "Para RFCE se requiere ecf_row (fila ECF correspondiente con mismo ENCF)",
            encf, tipo_ecf: tipoEcf,
          }), { status: 200, headers: corsHeaders });
        }
        try {
          const xmlEcf = buildEcfFromTestRow(ecf_row);
          const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
          const signedEcf = await signEcfXml(xmlEcf, cert, privateKey);
          codigoSegRfce = (signedEcf.signatureValue || "").slice(0, 6);
          if (!codigoSegRfce || codigoSegRfce.length !== 6) {
            throw new Error(`No se pudo extraer codigo de seguridad valido (got: '${codigoSegRfce}')`);
          }
          const rncManual = String(ecf_row.RNCEmisor || integ.config.rnc_emisor || "").replace(/\D/g, "");
          const encfManual = String(ecf_row.ENCF || encf).trim();
          manualEcfForRfce = {
            xml_firmado: signedEcf.xmlFirmado,
            xml_firmado_length: signedEcf.xmlFirmado.length,
            signature_prefix: codigoSegRfce,
            rnc_emisor: rncManual,
            encf: encfManual,
            file_name: `${rncManual}${encfManual}.xml`,
          };
        } catch (e) {
          return new Response(JSON.stringify({
            ok: false,
            step: "derive_codigo",
            error: e.message,
            encf, tipo_ecf: tipoEcf,
          }), { status: 200, headers: corsHeaders });
        }
      }

      // 3. Generar XML segun kind (RFCE recibe codigo derivado)
      let xmlSinFirmar;
      let codigoSegDebug = null;
      try {
        if (sheetKind === "RFCE") {
          // Inyectar el codigo derivado en la row antes de buildear
          xmlSinFirmar = buildRfceFromTestRow({ ...row, CodigoSeguridadeCF: codigoSegRfce });
        } else {
          xmlSinFirmar = buildEcfFromTestRow(row);
        }
        const m = xmlSinFirmar.match(/<CodigoSeguridadeCF>([^<]+)<\/CodigoSeguridadeCF>/);
        codigoSegDebug = m?.[1] || null;
      } catch (e) {
        return new Response(JSON.stringify({
          ok: false,
          step: "build",
          error: e.message,
          encf, tipo_ecf: tipoEcf,
        }), { status: 200, headers: corsHeaders });
      }

      // 3. Firmar
      let xmlFirmado;
      try {
        const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
        const signed = await signEcfXml(xmlSinFirmar, cert, privateKey);
        xmlFirmado = signed.xmlFirmado;

        // 4. Auth + enviar
        // CRITICO: filename debe ser <RNC><eNCF>.xml (DGII rechaza otros).
        const rncEmisor = String(row.RNCEmisor || integ.config.rnc_emisor || "").replace(/\D/g, "");
        const fileName = `${rncEmisor}${encf}.xml`;
        const auth = await authenticate(cert, privateKey, ambiente);
        const recepcion = sheetKind === "RFCE"
          ? await enviarRfce(xmlFirmado, auth.token, ambiente, fileName)
          : await enviarEcf(xmlFirmado, auth.token, ambiente, fileName);

        return new Response(JSON.stringify({
          ok: true,
          encf,
          tipo_ecf: tipoEcf,
          kind: sheetKind,
          ambiente,
          track_id: recepcion.trackId || recepcion.TrackId || null,
          estado_dgii: recepcion.estado || recepcion.Estado || "enviado",
          response_payload: recepcion,
          xml_firmado_length: xmlFirmado.length,
          codigo_seguridad: codigoSegDebug,
          manual_ecf: manualEcfForRfce,
        }), { status: 200, headers: corsHeaders });
      } catch (e) {
        return new Response(JSON.stringify({
          ok: false,
          step: "send",
          error: e.message,
          encf, tipo_ecf: tipoEcf,
          xml_firmado_length: xmlFirmado?.length || 0,
          codigo_seguridad: codigoSegDebug,
        }), { status: 200, headers: corsHeaders });
      }
    }

    // ── ACTION: dgii_certif_sign_only ──
    // Genera + firma el XML de un caso (Fase 4 ECF Tipo 32 < 250K) pero NO
    // lo envia a DGII. El XML firmado se devuelve para que el frontend lo
    // descargue y el usuario lo suba MANUALMENTE en el portal DGII (cajita
    // "Facturas de consumo < 250Mil").
    if (action === "dgii_certif_sign_only") {
      const { row } = body;
      if (!row) throw new Error("row requerido");

      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("Config DGII directo ausente");

      const xmlSinFirmar = buildEcfFromTestRow(row);
      const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
      const signed = await signEcfXml(xmlSinFirmar, cert, privateKey);
      const encf = String(row.ENCF || "").trim();
      const rncEmisor = String(row.RNCEmisor || integ.config.rnc_emisor || "").replace(/\D/g, "");
      const fileName = `${rncEmisor}${encf}.xml`;

      return new Response(JSON.stringify({
        ok: true,
        xml_firmado: signed.xmlFirmado,
        xml_firmado_length: signed.xmlFirmado.length,
        encf,
        tipo_ecf: String(row.TipoeCF),
        ambiente: "CerteCF",
        rnc_emisor: rncEmisor,
        file_name: fileName,
      }), { status: 200, headers: corsHeaders });
    }

    // Paso 3 certificacion: genera, firma y envia una Aprobacion Comercial (ACECF).
    if (action === "dgii_certif_send_acecf_row") {
      const { row } = body;
      if (!row) throw new Error("row requerido");

      const pick = (...keys) => {
        for (const key of keys) {
          if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== "") return row[key];
        }
        return "";
      };
      const cleanRnc = (v) => String(v || "").replace(/\D/g, "");
      const normalizeMonto = (v) => Number(String(v || "0").replace(/,/g, "")) || 0;

      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("Config DGII directo ausente. Sube tu .p12 primero.");

      const input = {
        rnc_emisor: cleanRnc(pick("RNCEmisor", "RNC Emisor", "RNC del Emisor", "RncEmisor")),
        encf: String(pick("eNCF", "ENCF", "NCFElectronico", "NCF Electronico")).trim(),
        fecha_emision: pick("FechaEmision", "Fecha Emision"),
        monto_total: normalizeMonto(pick("MontoTotal", "Monto Total")),
        rnc_comprador: cleanRnc(pick("RNCComprador", "RNC Comprador", "RNC del Comprador", "RncComprador") || integ.config.rnc_emisor),
        estado: String(pick("Estado", "EstadoAprobacion", "Estado Aprobacion") || "1").trim(),
        detalle_motivo_rechazo: pick("DetalleMotivoRechazo", "Detalle Motivo Rechazo", "MotivoRechazo", "Motivo Rechazo"),
        // El builder convierte las fechas (fechaDgiiDesdeXlsx). Sin dato: hora de RD.
        fecha_hora_aprobacion_comercial:
          pick("FechaHoraAprobacionComercial", "Fecha Hora Aprobacion Comercial") || nowDgiiDateTime(),
      };

      let xmlSinFirmar;
      let xmlFirmado;
      try {
        xmlSinFirmar = buildAcecfXml(input);
        const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
        const signed = await signXmlGenerico(xmlSinFirmar, cert, privateKey);
        xmlFirmado = signed.xmlFirmado;

        const ambiente = "CerteCF";
        const auth = await authenticate(cert, privateKey, ambiente);
        const fileName = `${input.rnc_comprador}${input.encf}.xml`;
        const recepcion = await enviarAprobacionComercial(xmlFirmado, auth.token, ambiente, fileName);

        return new Response(JSON.stringify({
          ok: true,
          encf: input.encf,
          ambiente,
          estado_aprobacion: input.estado,
          response_payload: recepcion,
          xml_firmado_length: xmlFirmado.length,
        }), { status: 200, headers: corsHeaders });
      } catch (e) {
        return new Response(JSON.stringify({
          ok: false,
          step: xmlSinFirmar ? "send" : "build",
          error: e.message,
          encf: input.encf,
          xml_firmado_length: xmlFirmado?.length || 0,
        }), { status: 200, headers: corsHeaders });
      }
    }

    // Paso 4 certificacion: genera comprobantes simulados "reales" por tipo
    // y los envia a CerteCF. Para Tipo 32 < 250K envia RFCE y devuelve el
    // e-CF completo firmado para subirlo manualmente en el portal.
    if (action === "dgii_simulacion_send_case") {
      const { caso } = body;
      if (!caso?.tipo || !caso?.encf) throw new Error("caso.tipo y caso.encf son requeridos");

      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("Config DGII directo ausente. Sube tu .p12 primero.");

      const cfg = integ.config || {};
      const ambiente = "CerteCF";
      const pad = (n) => String(n).padStart(2, "0");
      const today = new Date();
      const fechaEmision = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
      const fechaDgii = `${pad(today.getDate())}-${pad(today.getMonth() + 1)}-${today.getFullYear()}`;
      // FechaVencimientoSecuencia es OBLIGATORIO en el XSD DGII. Prioridad:
      //   1) la del caso (viene del xlsx oficial DGII del Paso 4 — la correcta)
      //   2) la configurada por el tenant
      //   3) fallback a 5 años futuro (no recomendado — DGII puede rechazar)
      const fechaVencimientoSecuencia = normalizeDgiiDate(caso.fecha_vencimiento_secuencia
        || cfg.fecha_vencimiento_secuencia
        || cfg.fecha_vencimiento_ecf
        || `31-12-${today.getFullYear() + 5}`);
      const emisor = {
        rnc: String(cfg.rnc_emisor || "").replace(/\D/g, ""),
        razon_social: cfg.nombre_emisor || "EMPRESA CERTIFICACION",
        nombre_comercial: cfg.nombre_comercial || cfg.nombre_emisor || "EMPRESA CERTIFICACION",
        direccion: cfg.direccion || "DIRECCION CERTIFICACION",
        municipio: "010100",
        provincia: "010000",
        telefono: cfg.telefono ? [cfg.telefono] : [],
        email: cfg.email || null,
      };
      const compradorB2B = {
        rnc: "131880681",
        razon_social: "COMPRADOR CERTIFICACION SRL",
        direccion: "AVENIDA PRUEBA 1",
        email: "comprador@example.com",
      };
      const resolveAmounts = (casoActual, tipoActual, gravado = true) => {
        const fallbackBase = tipoActual === "32" ? 250000 : 1000;
        const explicitBase = Number(casoActual.monto_base || 0);
        const explicitTotal = Number(casoActual.monto || casoActual.monto_total || 0);
        const explicitItbis = Number(casoActual.total_itbis || casoActual.itbis_total || 0);

        if (!gravado) {
          const total = explicitTotal || explicitBase || fallbackBase;
          return { base: total, itbis: 0, total };
        }

        const base = explicitBase || (explicitTotal ? Number((explicitTotal / 1.18).toFixed(2)) : fallbackBase);
        const itbis = explicitItbis || Number((base * 0.18).toFixed(2));
        const total = explicitTotal || Number((base + itbis).toFixed(2));
        return { base, itbis, total };
      };
      const item = (descripcion, amounts, gravado = true) => {
        // En e-CF, MontoItem es base sin ITBIS. El ITBIS vive en Totales.
        const base = Number(amounts.base || 0);
        return {
          descripcion,
          cantidad: 1,
          precio_unitario: base,
          indicador_facturacion: gravado ? "1" : "4",
          monto_item: base,
          unidad_medida: "43",
        };
      };
      const totals = (amounts, gravado = true) => ({
        monto_gravado_total: gravado ? amounts.base : 0,
        monto_gravado_18: gravado ? amounts.base : 0,
        monto_exento: gravado ? 0 : amounts.total,
        itbis_total: gravado ? amounts.itbis : null,
        total_itbis_18: gravado ? amounts.itbis : 0,
        monto_total: amounts.total,
      });
      const baseInput = (tipo, casoActual, comprador, opts = {}) => {
        const gravado = opts.gravado !== false;
        const amounts = resolveAmounts(casoActual, tipo, gravado);
        return ({
        tipo_ecf: tipo,
        encf: caso.encf,
        fecha_emision: fechaEmision,
        fecha_vencimiento_secuencia: fechaVencimientoSecuencia,
        emisor,
        comprador,
        items: [item(`SIMULACION E-CF TIPO ${tipo}`, amounts, gravado)],
        totales: totals(amounts, gravado),
        forma_pago: "01",
        referencia: opts.referencia || null,
        });
      };

      const { cert, privateKey } = await loadAndParseP12(supabase, cfg);
      const auth = await authenticate(cert, privateKey, ambiente);

      try {
        let xmlSinFirmar;
        let sendKind = "ECF";
        let manualEcf = null;
        const tipo = String(caso.tipo);
        if (caso.rfce) {
          const ecfInput = baseInput("32", caso, null);
          const xmlEcf = buildEcfXml("32", ecfInput);
          const signedEcf = await signEcfXml(xmlEcf, cert, privateKey);
          const codigoSeg = (signedEcf.signatureValue || "").slice(0, 6);
          const fileNameEcf = `${emisor.rnc}${caso.encf}.xml`;
          manualEcf = {
            xml_firmado: signedEcf.xmlFirmado,
            xml_firmado_length: signedEcf.xmlFirmado.length,
            file_name: fileNameEcf,
            encf: caso.encf,
            rnc_emisor: emisor.rnc,
            signature_prefix: codigoSeg,
          };
          xmlSinFirmar = buildRfceFromTestRow({
            TipoeCF: "32",
            ENCF: caso.encf,
            TipoIngresos: "01",
            TipoPago: "1",
            RNCEmisor: emisor.rnc,
            RazonSocialEmisor: emisor.razon_social,
            FechaEmision: fechaDgii,
            MontoGravadoTotal: ecfInput.totales.monto_gravado_total,
            MontoGravadoI1: ecfInput.totales.monto_gravado_18,
            TotalITBIS: ecfInput.totales.itbis_total,
            TotalITBIS1: ecfInput.totales.total_itbis_18,
            MontoTotal: ecfInput.totales.monto_total,
            CodigoSeguridadeCF: codigoSeg,
          });
          sendKind = "RFCE";
        } else if (tipo === "33" || tipo === "34") {
          if (!caso.referencia?.encf) throw new Error(`Tipo ${tipo} requiere referencia.encf`);
          xmlSinFirmar = buildEcfXml(tipo, baseInput(tipo, caso, compradorB2B, {
            referencia: {
              encf_modificado: caso.referencia.encf,
              fecha_ncf_modificado: caso.referencia.fecha || fechaDgii,
              codigo_modificacion: "3",
              razon_modificacion: tipo === "33" ? "Cargo posterior de simulacion" : "Descuento de simulacion",
            },
          }));
        } else {
          const comprador = ["31", "44", "45"].includes(tipo)
            ? compradorB2B
            : tipo === "32"
              ? compradorB2B
            : tipo === "41"
              ? { rnc: "131880681", razon_social: "VENDEDOR SIMULACION SRL", direccion: "DIRECCION VENDEDOR" }
              : ["46", "47"].includes(tipo)
                ? { id_extranjero: "EXT12345", razon_social: "FOREIGN CUSTOMER LLC", pais_destino: "US", direccion: "FOREIGN ADDRESS" }
                : null;
          const gravado = !["43", "44", "46", "47"].includes(tipo);
          const input = baseInput(tipo, caso, comprador, { gravado });
          if (tipo === "46") {
            const monto = Number(input.totales.monto_total || 0);
            input.items = input.items.map((it) => ({
              ...it,
              indicador_facturacion: "3",
              monto_item: monto,
              precio_unitario: monto,
            }));
            input.totales = {
              monto_gravado_total: monto,
              monto_gravado_0: monto,
              itbis_total: 0,
              total_itbis_0: 0,
              monto_total: monto,
              monto_periodo: monto,
              valor_pagar: monto,
            };
          }
          if (tipo === "44") {
            input.totales.monto_periodo = input.totales.monto_total;
            input.totales.valor_pagar = input.totales.monto_total;
          }
          if (tipo === "41") {
            const baseRetencion = Number(input.totales.monto_gravado_18 || input.totales.monto_gravado_total || 0);
            const itbisRetenido = Number((baseRetencion * 0.18).toFixed(2));
            const isrRetenido = Number((baseRetencion * 0.10).toFixed(2));
            input.items = input.items.map((it) => ({
              ...it,
              indicador_bien_servicio: "2",
              indicador_agente_retencion: "1",
              monto_itbis_retenido: itbisRetenido,
              monto_isr_retenido: isrRetenido,
            }));
            input.totales.total_itbis_retenido = itbisRetenido;
            input.totales.total_isr_retencion = isrRetenido;
          }
          if (tipo === "47") {
            const monto = Number(input.totales.monto_total || 0);
            const isrRetenido = Number((monto * 0.27).toFixed(2));
            input.items = input.items.map((it) => ({
              ...it,
              indicador_bien_servicio: "2",
              indicador_agente_retencion: "1",
              monto_itbis_retenido: "0.00",
              monto_isr_retenido: isrRetenido,
            }));
            input.totales.monto_periodo = monto;
            input.totales.valor_pagar = input.totales.monto_total;
            input.totales.total_isr_retencion = isrRetenido;
          }
          xmlSinFirmar = buildEcfXml(tipo, input);
        }

        const signed = sendKind === "RFCE"
          ? await signEcfXml(xmlSinFirmar, cert, privateKey)
          : await signEcfXml(xmlSinFirmar, cert, privateKey);
        const fileName = `${emisor.rnc}${caso.encf}.xml`;

        // Modo "solo firmar" (sign_only): genera y firma el XML pero NO lo
        // envía a DGII. Útil cuando el Paso 4 ya está cerrado en DGII pero
        // necesitamos el XML para subirlo manualmente al Paso 5 (RI).
        if (caso.sign_only === true) {
          return new Response(JSON.stringify({
            ok: true,
            tipo,
            encf: caso.encf,
            ambiente,
            kind: sendKind,
            track_id: null,
            estado_dgii: "sign_only",
            sign_only: true,
            response_payload: { mode: "sign_only", note: "XML firmado sin enviar a DGII" },
            xml_firmado_length: signed.xmlFirmado.length,
            xml_firmado: signed.xmlFirmado,
            file_name: fileName,
            manual_ecf: manualEcf,
          }), { status: 200, headers: corsHeaders });
        }

        const recepcion = sendKind === "RFCE"
          ? await enviarRfce(signed.xmlFirmado, auth.token, ambiente, fileName)
          : await enviarEcf(signed.xmlFirmado, auth.token, ambiente, fileName);

        return new Response(JSON.stringify({
          ok: true,
          tipo,
          encf: caso.encf,
          ambiente,
          kind: sendKind,
          track_id: recepcion.trackId || recepcion.TrackId || null,
          estado_dgii: recepcion.estado || recepcion.Estado || "enviado",
          response_payload: recepcion,
          xml_firmado_length: signed.xmlFirmado.length,
          xml_firmado: signed.xmlFirmado,
          file_name: fileName,
          manual_ecf: manualEcf,
        }), { status: 200, headers: corsHeaders });
      } catch (e) {
        return new Response(JSON.stringify({
          ok: false,
          step: "send",
          error: e.message,
          tipo: caso.tipo,
          encf: caso.encf,
        }), { status: 200, headers: corsHeaders });
      }
    }

    // ── ACTION: dgii_certif_check_status ──
    // Consulta el estado en DGII de un TrackId previamente enviado.
    // ── ACTION: dgii_certif_trackids ──
    // Solo lectura: para cada e-NCF, los TrackId que tiene la DGII (CerteCF por
    // defecto). Dice si un comprobante del set se recibio y en que estado, aunque
    // el XML firmado se haya perdido.
    // ── ACTION: dgii_probar_autenticacion ── (10/10/2026, diagnóstico)
    // Solo AUTENTICA (semilla → firma → validar) contra el ambiente pedido y
    // devuelve la respuesta cruda de la DGII. No emite ni gasta e-NCF.
    if (action === "dgii_probar_autenticacion") {
      const { data: integ } = await supabase
        .from("integraciones_fiscales").select("config")
        .eq("tenant_id", tenantId).eq("proveedor", "dgii_directo").maybeSingle();
      if (!integ?.config) throw new Error("Sin config DGII directo");
      const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
      const bases = { TesteCF: "https://ecf.dgii.gov.do/TesteCF", CerteCF: "https://ecf.dgii.gov.do/CerteCF", Produccion: "https://ecf.dgii.gov.do/eCF" };
      const resultados = [];
      for (const amb of (body.ambientes || ["CerteCF", "Produccion"])) {
        const r = { ambiente: amb, relay: !!Deno.env.get("DGII_RELAY_URL") && !!Deno.env.get("DGII_RELAY_KEY") };
        try {
          const rs = await dgiiFetch(`${bases[amb]}/Autenticacion/api/Autenticacion/Semilla`, { headers: { Accept: "application/xml,text/xml" } });
          const semilla = await rs.text();
          r.semilla_status = rs.status;
          r.semilla = semilla.slice(0, 300);
          const { xmlFirmado: firmado } = await signXmlGenerico(semilla, cert, privateKey);
          // body.basura: manda un XML sin firmar (separa bloqueo por IP de bloqueo por contenido)
          const xmlFirmado = body.basura ? "<SemillaModel><valor>x</valor></SemillaModel>" : firmado;
          if (body.devolver_firmado) r.firmado = firmado;
          for (const ruta of ["autenticacion/api/Autenticacion/ValidarSemilla", "Autenticacion/api/Autenticacion/ValidarSemilla"]) {
            const mp = multipartXml(xmlFirmado, "semilla.xml");
            const rv = await dgiiFetch(`${bases[amb]}/${ruta}`, { method: "POST", headers: mp.headers, body: mp.body });
            const txt = await rv.text();
            (r.validar ||= []).push({ ruta, status: rv.status, headers: Object.fromEntries(rv.headers), cuerpo: txt.slice(0, 600) });
          }
        } catch (e) { r.error = String(e?.message || e); }
        resultados.push(r);
      }
      return new Response(JSON.stringify({ ok: true, resultados }), { status: 200, headers: corsHeaders });
    }

    if (action === "dgii_certif_trackids") {
      const encfs = Array.isArray(body.encfs) ? body.encfs.slice(0, 60) : [];
      if (!encfs.length) throw new Error("encfs requerido");
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("Config DGII directo ausente");
      const ambiente = body.ambiente || "CerteCF";
      const rnc = String(integ.config.rnc_emisor || "").replace(/\D/g, "");
      const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
      const auth = await authenticate(cert, privateKey, ambiente);
      const resultados = [];
      for (const encf of encfs) {
        resultados.push({ encf, trackids: await consultarTrackIds(rnc, String(encf), auth.token, ambiente) });
      }
      return new Response(JSON.stringify({ ok: true, ambiente, rnc, resultados }), { status: 200, headers: corsHeaders });
    }

    if (action === "dgii_certif_check_status") {
      const { track_id } = body;
      if (!track_id) throw new Error("track_id requerido");

      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("Config DGII directo ausente");
      const ambiente = "CerteCF";

      const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
      const auth = await authenticate(cert, privateKey, ambiente);
      const estado = await consultarEstado(track_id, auth.token, ambiente);

      return new Response(JSON.stringify({
        ok: true,
        track_id,
        ambiente,
        estado,
      }), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_send_to_dgii ──
    // FLUJO COMPLETO: factura → XML → firma → auth DGII → envio → TrackId
    // Tambien escribe en documentos_fiscales y guarda el XML en Storage.
    if (action === "dgii_send_to_dgii") {
      const { factura_id, encf_override } = body;
      if (!factura_id) throw new Error("factura_id requerido");

      // 1. Cargar config
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("No hay config DGII directo");
      const ambiente = integ.config.ambiente || "TesteCF";

      // 2. Cargar factura + detalles + cliente
      const { data: factura } = await supabase
        .from("facturas").select("*").eq("id", factura_id).eq("tenant_id", tenantId).single();
      if (!factura) throw new Error("Factura no encontrada");

      const { data: detalles } = await supabase
        .from("facturas_detalle").select("*").eq("factura_id", factura_id);
      if (!detalles?.length) throw new Error("Factura sin detalle");

      let cliente = null;
      if (factura.cliente_id) {
        const { data: c } = await supabase
          .from("clientes").select("*").eq("id", factura.cliente_id).maybeSingle();
        cliente = c;
      }

      // 3. Generar e-NCF (en test usamos placeholder; en produccion get_next_encf)
      const isB2B = !!(cliente?.rnc);
      const tipoEcf = isB2B ? "31" : "32";
      const encf = encf_override || `E${tipoEcf}0000000001`;

      // 4. Iniciar log
      const docFiscal = await logEcfStart(supabase, {
        tenantId, factura_id, tipo_ecf: tipoEcf, encf, ambiente,
      });

      try {
        // 5. Generar XML
        const configEmisor = await resolveEmisorConfig(supabase, tenantId, integ.config);
        const input = facturaToEcfInput(factura, detalles, cliente, configEmisor, encf);
        const xmlSinFirmar = buildEcfXml(input.tipo_ecf, input);

        // 6. Cargar .p12 y firmar
        const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
        const { xmlFirmado } = await signEcfXml(xmlSinFirmar, cert, privateKey);

        // 7. Guardar XML firmado en Storage (para retencion 10 anos)
        const xmlPath = await uploadSignedXml(supabase, tenantId, encf, xmlFirmado);
        await logEcfXmlGenerated(supabase, docFiscal.id, xmlPath, { input });

        // 8. Autenticar contra DGII y enviar
        const auth = await authenticate(cert, privateKey, ambiente);
        const recepcion = await enviarEcf(xmlFirmado, auth.token, ambiente);
        const trackId = recepcion.trackId || recepcion.TrackId || recepcion.trackid;

        if (!trackId) {
          throw new Error(`DGII no devolvio TrackId. Respuesta: ${JSON.stringify(recepcion).slice(0, 300)}`);
        }

        // 9. Registrar envio
        await logEcfSent(supabase, docFiscal.id, trackId);

        return new Response(JSON.stringify({
          ok: true,
          encf,
          tipo_ecf: tipoEcf,
          ambiente,
          trackId,
          xml_path: xmlPath,
          recepcion,
          documento_id: docFiscal.id,
        }), { status: 200, headers: corsHeaders });

      } catch (err) {
        await logEcfError(supabase, docFiscal.id, err.message || String(err));
        throw err;
      }
    }

    // ── ACTION: dgii_emitir_nota_credito ──
    // (14/11/2026) Nota de crédito electrónica (E34) de una DEVOLUCIÓN de venta.
    // El documento se une a la devolución (documentos_fiscales.devolucion_id,
    // factura_id NULL): así reimprimir la factura, el 607 y la cola de
    // reintentos nunca agarran la nota. Mismos cuidados que la factura:
    //   · se valida TODO antes de tomar número;
    //   · el e-NCF y el XML se guardan en cuanto existen; un reintento los
    //     reusa (no deja huecos) y primero pregunta si la DGII ya lo tiene;
    //   · nombre de archivo RNC+eNCF.xml (multipart como la factura).
    // Body: { devolucion_id, razon_modificacion? }. Código de modificación 3
    // ("corrige montos": devolución parcial o total de mercancía).
    if (action === "dgii_emitir_nota_credito") {
      const { devolucion_id, razon_modificacion } = body;
      if (!devolucion_id) throw new Error("devolucion_id requerido");

      const { data: integ } = await supabase.from("integraciones_fiscales").select("config")
        .eq("tenant_id", tenantId).eq("proveedor", "dgii_directo").eq("activo", true).maybeSingle();
      if (!integ?.config) throw new Error("Esta empresa no tiene la facturación electrónica activa.");
      const ambiente = integ.config.ambiente || "TesteCF";

      const { data: devolucion } = await supabase.from("devoluciones").select("*")
        .eq("id", devolucion_id).eq("tenant_id", tenantId).maybeSingle();
      if (!devolucion) throw new Error("Devolución no encontrada");

      // Ya emitida: se devuelve la que hay (nunca dos notas por una devolución)
      // y se repara el vínculo con la devolución si un guardado anterior falló.
      // Si la DGII la RECHAZÓ, se rehace con otro número: la fila rechazada
      // pasa a 'error' guardando su número para darlo de baja (ANECF).
      let { data: vivo } = await supabase.from("documentos_fiscales")
        .select("id, estado, estado_dgii, encf, track_id, retry_count, request_payload, updated_at, devolucion_id")
        .eq("devolucion_id", devolucion_id).in("estado", ["procesando", "emitido"]).maybeSingle();
      if (vivo?.estado === "emitido" && vivo.estado_dgii === "rechazado") {
        const rp = vivo.request_payload || {};
        const { data: suelta, error: eS } = await supabase.from("documentos_fiscales").update({
          estado: "error",
          error_message: `La DGII rechazó ${vivo.encf}: se rehace con otro número (dar de baja ${vivo.encf}).`,
          request_payload: { ...rp, encf_asignado: null, xml_path_asignado: null,
            encf_rechazado: vivo.encf, historial_rechazos: [...(rp.historial_rechazos || []), { encf: vivo.encf }] },
          updated_at: new Date().toISOString(),
        }).eq("id", vivo.id).eq("estado", "emitido").select("id");
        if (eS || !suelta?.length) throw new Error(`No se pudo apartar la nota rechazada: ${eS?.message || "otro usuario la está rehaciendo"}`);
        const { error: eD } = await supabase.from("devoluciones")
          .update({ encf: null, documento_fiscal_id: null, ncf_modificado: null }).eq("id", devolucion_id).select("id");
        if (eD) throw new Error(`No se pudo soltar la nota rechazada de la devolución: ${eD.message}`);
        vivo = null;
      }
      if (vivo?.estado === "emitido") {
        if (devolucion.encf !== vivo.encf || devolucion.documento_fiscal_id !== vivo.id) {
          const { error: eL } = await supabase.from("devoluciones")
            .update({ encf: vivo.encf, documento_fiscal_id: vivo.id, ncf_modificado: vivo.request_payload?.encf_modificado || devolucion.ncf_modificado })
            .eq("id", devolucion_id).select("id");
          if (eL) throw new Error(`La nota ${vivo.encf} existe pero no se pudo unir a la devolución: ${eL.message}`);
        }
        return new Response(JSON.stringify({ ok: true, ya_emitida: true, encf: vivo.encf, trackId: vivo.track_id, documento_id: vivo.id }),
          { status: 200, headers: corsHeaders });
      }
      if (vivo?.estado === "procesando" && Date.now() - new Date(vivo.updated_at).getTime() < 3 * 60 * 1000) {
        throw new Error("Esta nota de crédito ya se está emitiendo; espera un minuto.");
      }

      const { data: devDetalles } = await supabase.from("devoluciones_detalle").select("*").eq("devolucion_id", devolucion_id);
      if (!devDetalles?.length) throw new Error("La devolución no tiene artículos");

      const { data: facturaOrig } = await supabase.from("facturas").select("*")
        .eq("id", devolucion.factura_id).eq("tenant_id", tenantId).maybeSingle();
      if (!facturaOrig) throw new Error("Factura original no encontrada");

      let encfOriginal = /^E3[12]\d{10}$/.test(String(facturaOrig.ncf || "")) ? facturaOrig.ncf : null;
      if (!encfOriginal) {
        const { data: docOrig } = await supabase.from("documentos_fiscales").select("encf")
          .eq("factura_id", facturaOrig.id).eq("tenant_id", tenantId).eq("estado", "emitido")
          .not("encf", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle(); // revisado: el último emitido de la factura
        encfOriginal = /^E3[12]\d{10}$/.test(String(docOrig?.encf || "")) ? docOrig.encf : null;
      }
      if (!encfOriginal) {
        throw new Error(`La factura #${facturaOrig.numero} no salió con comprobante electrónico (E31/E32): no se le puede hacer nota de crédito electrónica.`);
      }

      // Un intento anterior de ESTA devolución que falló (o quedó colgado).
      const { data: previo } = vivo ? { data: vivo } : await supabase.from("documentos_fiscales")
        .select("id, estado, encf, retry_count, request_payload, updated_at")
        .eq("devolucion_id", devolucion_id).eq("estado", "error").order("created_at", { ascending: false }).limit(1).maybeSingle(); // revisado: el último intento fallido
      const yaTieneNumero = !!previo?.request_payload?.encf_asignado;

      // Más de 30 días: la nota ya no rebaja el ITBIS (IndicadorNotaCredito 1).
      // Hasta confirmarlo con el contador, no se emite automática. Un reintento
      // que YA tomó número no se frena: su envío pudo haber llegado.
      const enRD = (v) => {
        const t = String(v || "");
        if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
        const d = new Date(t);
        return isNaN(d.getTime()) ? t.slice(0, 10) : d.toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
      };
      const hoyRD = enRD(new Date().toISOString());
      const fechaFact = enRD(facturaOrig.fecha);
      const dias = Math.round((Date.parse(`${hoyRD}T12:00:00Z`) - Date.parse(`${fechaFact}T12:00:00Z`)) / 86400000);
      if (!yaTieneNumero && (!(dias >= 0) || dias > 30)) {
        throw new Error(`La factura es del ${fechaFact} (${dias} días). Pasados 30 días la nota de crédito ya no rebaja el ITBIS: consúltelo con su contador antes de emitirla. No se gastó ningún número.`);
      }

      // Descripción de cada artículo: la de la factura original.
      const { data: detFact } = await supabase.from("facturas_detalle").select("producto_id, descripcion, naturaleza, precio").eq("factura_id", facturaOrig.id);
      // La línea de la factura del mismo producto y precio (la devolución
      // copia el precio de la línea); si no hay, la del mismo producto.
      const lineaDe = (d) => (detFact || []).find((f) => f.producto_id === d.producto_id && Math.abs((Number(f.precio) || 0) - (Number(d.precio) || 0)) < 0.005)
        || (detFact || []).find((f) => d.producto_id && f.producto_id === d.producto_id) || null;
      const itemsNota = devDetalles.map((d) => ({
        descripcion: lineaDe(d)?.descripcion || "Artículo devuelto",
        naturaleza: lineaDe(d)?.naturaleza || null,
        cantidad: Number(d.cantidad) || 0,
        precio: Number(d.precio) || 0,
        itbis: d.itbis,
      }));

      let cliente = null;
      if (facturaOrig.cliente_id) {
        const { data: c } = await supabase.from("clientes").select("*").eq("id", facturaOrig.cliente_id).maybeSingle();
        cliente = c;
      }
      cliente = await compradorReal(supabase, facturaOrig, cliente);
      const configEmisor = await resolveEmisorConfig(supabase, tenantId, integ.config);
      const motivoNotas = String(devolucion.notas || "").match(/^\[Motivo:\s*([^\]]*)\]/)?.[1] || "";
      const opcionesNota = {
        codigo_modificacion: "3",
        razon_modificacion: (razon_modificacion || motivoNotas || "Devolución de mercancía").slice(0, 90),
        indicador_nota_credito: "0",
      };
      // Armar el XML ANTES de tomar número: un error de datos no gasta e-NCF.
      buildEcfXml("34", notaToEcfInput({ fecha: `${hoyRD}T12:00:00-04:00`, items: itemsNota, tipo: "credito" },
        { ncf: encfOriginal, fecha: fechaFact }, cliente, configEmisor, "E340000000000", opcionesNota));

      // Fila del documento: la de un intento fallido de ESTA devolución, o nueva.
      // Se toma SOLO si sigue como se leyó: dos personas reintentando a la vez
      // no pueden emitir dos notas.
      let doc;
      if (previo) {
        const { data: r, error: e } = await supabase.from("documentos_fiscales")
          .update({ estado: "procesando", error_message: null, retry_count: (previo.retry_count || 0) + 1, updated_at: new Date().toISOString() })
          .eq("id", previo.id).eq("estado", previo.estado).eq("updated_at", previo.updated_at).select();
        if (e) throw new Error(`No se pudo retomar la nota: ${e.message}`);
        if (!r?.length) throw new Error("Esta nota de crédito ya se está emitiendo; espera un minuto.");
        doc = r[0];
      } else {
        const { data: r, error: e } = await supabase.from("documentos_fiscales").insert({
          tenant_id: tenantId, devolucion_id, factura_id: null, proveedor: "dgii_directo",
          tipo_documento: "nota_credito", tipo_ecf: "34", estado: "procesando", ambiente, emitido_por: callerUserId,
        }).select().single();
        if (e || !r) throw new Error(`No se pudo registrar la nota: ${e?.message || "sin fila"}`);
        doc = r;
      }
      const guardarTraza = async (extra) => {
        doc.request_payload = { ...(doc.request_payload || {}), ...extra };
        const { data: g, error: e } = await supabase.from("documentos_fiscales")
          .update({ request_payload: doc.request_payload, updated_at: new Date().toISOString() }).eq("id", doc.id).select("id");
        // Sin guardar el número no se sigue: un reintento tomaría otro (hueco).
        if (e || !g?.length) throw new Error(`No se pudo guardar el número de la nota: ${e?.message || "sin fila"}`);
      };

      try {
        let encf = doc.request_payload?.encf_asignado || null;
        const esReintento = !!encf;
        if (!encf) {
          const { data: nuevo, error: encfErr } = await supabase.rpc("get_next_encf_empresa", {
            p_tenant: tenantId, p_tipo_ecf: "34", p_ambiente: ambiente,
          });
          if (encfErr || !nuevo) throw new Error(`No hay números de nota de crédito (E34, ${ambiente}): ${encfErr?.message || "secuencia agotada o no cargada"}`);
          encf = nuevo;
          await guardarTraza({ encf_asignado: encf });
        }

        const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
        let xmlFirmado = null, signatureValue = "", xmlPath = doc.request_payload?.xml_path_asignado || null;
        if (xmlPath) {
          const { data: blob } = await supabase.storage.from("ecf-xmls").download(xmlPath);
          if (blob) {
            xmlFirmado = await blob.text();
            signatureValue = (xmlFirmado.match(/<SignatureValue>([^<]+)</) || [])[1] || "";
          }
        }
        if (!xmlFirmado) {
          const input = notaToEcfInput({ fecha: `${hoyRD}T12:00:00-04:00`, items: itemsNota, tipo: "credito" },
            { ncf: encfOriginal, fecha: fechaFact }, cliente, configEmisor, encf, opcionesNota);
          const firmado = await signEcfXml(buildEcfXml(input.tipo_ecf, input), cert, privateKey);
          xmlFirmado = firmado.xmlFirmado; signatureValue = firmado.signatureValue;
          xmlPath = await uploadSignedXml(supabase, tenantId, encf, xmlFirmado);
          await guardarTraza({ xml_path_asignado: xmlPath });
        }
        const delXml = (t) => (xmlFirmado.match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1] || null;
        const impresion = {
          encf, tipo_ecf: "34", ambiente,
          codigo_seguridad: String(signatureValue || "").slice(0, 6),
          fecha_firma: delXml("FechaHoraFirma"), fecha_emision: delXml("FechaEmision"),
          monto_total: delXml("MontoTotal"), rnc_emisor: delXml("RNCEmisor"), rnc_comprador: delXml("RNCComprador"),
          // Lo que dice el e-CF: el 607 declara ESTOS montos (no los de la devolución).
          total_itbis: delXml("TotalITBIS") || "0",
          encf_modificado: encfOriginal,
        };

        const auth = await authenticate(cert, privateKey, ambiente);
        const fileName = `${String(configEmisor.rnc_emisor || integ.config.rnc_emisor || "").replace(/\D/g, "")}${encf}.xml`;
        let recepcion = null;
        if (esReintento) {
          try {
            const t = await consultarTrackIds(configEmisor.rnc_emisor, encf, auth.token, ambiente);
            const arr = Array.isArray(t) ? t : (t?.trackIds || t?.TrackIds || []);
            const ult = arr[arr.length - 1];
            const tid = ult?.trackId || ult?.TrackId;
            if (tid) recepcion = { trackId: tid, ya_recibido: true, consulta: ult };
          } catch (_) { /* si la consulta falla, se envía normal */ }
        }
        if (!recepcion) recepcion = await enviarEcf(xmlFirmado, auth.token, ambiente, fileName);
        const trackId = recepcion.trackId || recepcion.TrackId || recepcion.trackid;
        if (!trackId) throw new Error(`La DGII no devolvió TrackId. Respuesta: ${JSON.stringify(recepcion).slice(0, 300)}`);

        // La nota YA está en la DGII: no se puede perder. Si el guardado
        // completo falla (índices únicos), se guarda sin esas columnas.
        const comun = {
          estado: "emitido", estado_dgii: "enviado", ncf: encf, proveedor_number: encf, tipo_ecf: "34", ambiente,
          xml_firmado_path: xmlPath,
          request_payload: { ...(doc.request_payload || {}), tipo_ecf: "34", ambiente, impresion, xml_path: xmlPath, encf_modificado: encfOriginal },
          response_payload: recepcion, emitted_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        };
        const { data: u1, error: updErr } = await supabase.from("documentos_fiscales")
          .update({ ...comun, encf, proveedor_invoice_id: trackId, track_id: trackId }).eq("id", doc.id).select("id");
        let avisoGuardado = null;
        if (updErr || !u1?.length) {
          const { data: u2, error: updErr2 } = await supabase.from("documentos_fiscales")
            .update({ ...comun, error_message: `update parcial: ${updErr?.message || "sin fila"}`.slice(0, 500) }).eq("id", doc.id).select("id");
          if (updErr2 || !u2?.length) avisoGuardado = `La DGII recibió ${encf} (TrackId ${trackId}) pero no se pudo guardar: anótelo y avise a soporte.`;
        }
        const { data: d1, error: devErr } = await supabase.from("devoluciones")
          .update({ encf, documento_fiscal_id: doc.id, ncf_modificado: encfOriginal }).eq("id", devolucion_id).select("id");
        if (devErr || !d1?.length) avisoGuardado = avisoGuardado || `La nota ${encf} salió, pero no se pudo unir a la devolución: vuelva a buscar la factura y pulse «Emitir nota ahora» (no emite otra, solo la une).`;

        return new Response(JSON.stringify({
          ok: true, encf, tipo_ecf: "34", encf_modificado: encfOriginal, ambiente, trackId,
          xml_path: xmlPath, documento_id: doc.id, impresion, aviso: avisoGuardado,
        }), { status: 200, headers: corsHeaders });
      } catch (err) {
        const { error: eErr } = await supabase.from("documentos_fiscales").update({
          estado: "error", error_message: String(err?.message || err).slice(0, 500), updated_at: new Date().toISOString(),
        }).eq("id", doc.id).select("id");
        if (eErr) console.error("nota: marcar error:", eErr.message);
        throw err;
      }
    }

    // ── ACTION: dgii_consultar_estado ──
    // Dado un TrackId, consulta a DGII el estado actual del e-CF.
    if (action === "dgii_consultar_estado") {
      const { track_id, documento_id } = body;
      if (!track_id) throw new Error("track_id requerido");

      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("No hay config DGII directo");
      const ambiente = integ.config.ambiente || "TesteCF";

      const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
      const auth = await authenticate(cert, privateKey, ambiente);
      const estado = await consultarEstado(track_id, auth.token, ambiente);

      // Normalizar estado para nuestra columna estado_dgii
      const estadoNormalizado = (() => {
        const e = String(estado.estado || estado.codigo || "").toLowerCase();
        if (e.includes("aceptado_condicional") || e.includes("condicional")) return "aceptado_condicional";
        if (e.includes("aceptado") || e === "1") return "aceptado";
        if (e.includes("rechazado") || e === "0") return "rechazado";
        return "enviado";
      })();

      // Si nos dieron un documento_id, actualizamos la fila
      if (documento_id) {
        await logEcfArecf(supabase, documento_id, estadoNormalizado, estado);
      }

      return new Response(JSON.stringify({
        ok: true,
        track_id,
        ambiente,
        estado: estadoNormalizado,
        respuesta: estado,
      }), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_list_documentos ──
    // Devuelve los documentos fiscales del tenant (con filtros opcionales).
    // Util para una pestaña/lista de "e-CF emitidos" en el frontend.
    if (action === "dgii_list_documentos") {
      const { tipo_ecf, estado, desde, hasta, limit } = body;
      let query = supabase
        .from("documentos_fiscales")
        .select("id, factura_id, tipo_ecf, encf, track_id, estado, estado_dgii, aecf_estado, ambiente, emitted_at, arecf_recibido_at, error_message, xml_firmado_path, created_at, usada:arecf_payload->secuenciaUtilizada, usada2:arecf_payload->SecuenciaUtilizada, anul_rech:request_payload->anulacion_rechazado")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .order("created_at", { ascending: false })
        .limit(Math.min(parseInt(limit) || 100, 500));

      if (tipo_ecf) query = query.eq("tipo_ecf", tipo_ecf);
      if (estado)   query = query.eq("estado", estado);
      if (desde)    query = query.gte("created_at", desde);
      if (hasta)    query = query.lte("created_at", hasta);

      const { data, error } = await query;
      if (error) throw new Error(`Error listando documentos: ${error.message}`);

      // (03/12/2026) pendiente_baja (solo lectura): un rechazado que se reemitió A MANO
      // queda 'anulado' en el sistema, y el botón Anular no salía para él aunque la DGII
      // dijera que NO contó el número (Oscar E310000000001). Se marca solo si: la DGII
      // dijo secuenciaUtilizada=false, la fila es del ambiente en que está HOY la empresa
      // (el ANECF va a ese ambiente) y no hay ya una baja hecha. Si la config no se lee,
      // no se marca nada.
      const { data: integL, error: eIntegL } = await supabase.from("integraciones_fiscales")
        .select("config").eq("tenant_id", tenantId).eq("proveedor", "dgii_directo").maybeSingle();
      if (eIntegL) console.error("[dgii_list_documentos] config:", eIntegL.message);
      const ambienteHoy = eIntegL ? null : (integL?.config?.ambiente || null);
      const documentos = (data || []).map(({ usada, usada2, anul_rech, ...d }) => ({
        ...d,
        pendiente_baja: !!ambienteHoy && d.ambiente === ambienteHoy
          && d.estado === "anulado" && d.estado_dgii === "rechazado"
          && (usada ?? usada2) === false && !(anul_rech?.ok && anul_rech?.encf === d.encf),
      }));

      return new Response(JSON.stringify({ ok: true, documentos }), {
        status: 200, headers: corsHeaders,
      });
    }

    // ── ACTION: dgii_validate_certificate ──
    // Carga el .p12 desde Storage, descifra el password con la master key,
    // parsea el certificado con node-forge y devuelve metadata. Tambien
    // persiste la metadata en integraciones_fiscales.config.metadata.
    if (action === "dgii_validate_certificate") {
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("id, config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();

      if (!integ) throw new Error("No hay configuracion DGII directo para este tenant");

      const { metadata } = await loadAndParseP12(supabase, integ.config);

      // Persistir metadata en config para mostrarla sin re-cargar el .p12
      const newConfig = { ...(integ.config || {}), metadata };
      await supabase
        .from("integraciones_fiscales")
        .update({ config: newConfig, updated_at: new Date().toISOString() })
        .eq("id", integ.id);

      return new Response(JSON.stringify({ ok: true, metadata }), {
        status: 200, headers: corsHeaders,
      });
    }

    // ── ACTION: dgii_delete_certificate ──
    // Elimina el .p12 del Storage y la fila de integraciones_fiscales
    // para el proveedor 'dgii_directo' del tenant. Deja el sistema
    // como si nunca se hubiera configurado.
    if (action === "dgii_delete_certificate") {
      // 1. Cargar la integracion existente para conocer el path
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("id, config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();

      // 2. Borrar el archivo del Storage si esta el path
      if (integ?.config?.certificado_storage_path) {
        const path = integ.config.certificado_storage_path;
        const { error: rmErr } = await supabase.storage
          .from("certificados-dgii")
          .remove([path]);
        if (rmErr) {
          // No bloqueante: dejamos log y seguimos limpiando la BD
          console.warn("[emitir-fiscal] no se pudo borrar del storage:", rmErr.message);
        }
      }

      // 3. Borrar la fila de integraciones_fiscales
      if (integ?.id) {
        const { error: delErr } = await supabase
          .from("integraciones_fiscales")
          .delete()
          .eq("id", integ.id);
        if (delErr) throw new Error(`Error borrando integracion: ${delErr.message}`);
      }

      return new Response(JSON.stringify({ ok: true, deleted: !!integ?.id }), {
        status: 200, headers: corsHeaders,
      });
    }

    // ── ACTION: dgii_certificate_info ──
    // Devuelve metadata del certificado actual del tenant (si existe).
    // No descifra el password ni descarga el .p12 — solo info publica.
    if (action === "dgii_certificate_info") {
      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config, activo, updated_at")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();

      if (!integ) {
        return new Response(JSON.stringify({ ok: true, configured: false }), {
          status: 200, headers: corsHeaders,
        });
      }

      const cfg = integ.config || {};
      return new Response(JSON.stringify({
        ok: true,
        configured: !!cfg.certificado_storage_path,
        rnc_emisor: cfg.rnc_emisor,
        nombre_emisor: cfg.nombre_emisor,
        nombre_comercial: cfg.nombre_comercial || null,
        municipio: cfg.municipio || null,
        provincia: cfg.provincia || null,
        ambiente: cfg.ambiente,
        callback_url: cfg.callback_url,
        fecha_vencimiento_secuencia: cfg.fecha_vencimiento_secuencia || null,
        storage_path: cfg.certificado_storage_path,
        metadata: cfg.metadata || null,
        activo: integ.activo,
        updated_at: integ.updated_at,
      }), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_anular_ecf ──
    // Anula uno o varios e-NCF previamente emitidos. Genera un ANECF
    // firmado y lo envia al endpoint de anulaciones.
    // ── ACTION: dgii_reemitir_rechazado (11/11/2026) ──
    // Una factura que la DGII RECHAZÓ no se puede reenviar con el mismo e-NCF:
    // la DGII devuelve el TrackId viejo con el mismo rechazo (BRIMAR
    // E310000000001). Se emite con el número siguiente (camino normal de
    // emitirFacturaFiscal, ya con la causa corregida) y el rechazado se anula
    // con ANECF si la DGII dijo que no lo contó como usado.
    if (action === "dgii_reemitir_rechazado") {
      const { documento_id } = body;
      if (!documento_id) throw new Error("documento_id requerido");
      const { data: doc } = await supabase.from("documentos_fiscales")
        .select("id, factura_id, encf, ncf, tipo_ecf, ambiente, estado, estado_dgii, updated_at, request_payload, arecf_payload")
        .eq("id", documento_id).eq("tenant_id", tenantId).maybeSingle();
      if (!doc) throw new Error("Documento no encontrado");
      if (doc.estado_dgii !== "rechazado") throw new Error("Este comprobante no está rechazado por la DGII");
      if (doc.estado === "anulado") throw new Error("Este comprobante ya se dio de baja; no se reemite");
      // logEcfStart pone tipo_documento='factura' también en las notas: se mira el tipo.
      const tipoDoc = String(doc.tipo_ecf || String(doc.encf || doc.ncf || "").slice(1, 3));
      if (!doc.factura_id || ["33", "34"].includes(tipoDoc)) {
        throw new Error("Solo se reemiten facturas; una nota de crédito/débito rechazada se rehace desde la devolución");
      }
      const rp = doc.request_payload || {};
      // Fila recién rechazada (emitido): el rechazado es SU número. Fila de un
      // reintento de reemisión que falló (error/procesando): el de la traza, y
      // si ese intento ya tomó número nuevo, se reusa.
      const fresca = doc.estado === "emitido";
      const rechazado = fresca ? (doc.encf || doc.ncf) : (rp.encf_rechazado || doc.encf || doc.ncf);
      const nuevoPrevio = !fresca && rp.encf_asignado && rp.encf_asignado !== rechazado ? rp.encf_asignado : null;
      // Historial: un segundo rechazo no borra el registro del primero (ni si
      // su anulación quedó pendiente).
      const historial = fresca
        ? [...(rp.historial_rechazos || []), ...(rp.encf_rechazado ? [{ encf: rp.encf_rechazado, anulacion: rp.anulacion_rechazado || null }] : [])]
        : (rp.historial_rechazos || []);
      const traza = {
        encf_rechazado: rechazado,
        rechazo_anterior: fresca ? { arecf: doc.arecf_payload, impresion: rp.impresion || null, xml_path: rp.xml_path || null } : (rp.rechazo_anterior || null),
        historial_rechazos: historial,
      };
      // Devuelta del todo = no hay venta que comprobar.
      const { data: devs } = await supabase.from("devoluciones").select("id").eq("factura_id", doc.factura_id).limit(1); // revisado: solo importa si existe alguna, no cuál
      if (devs?.length) throw new Error("La factura tiene una devolución: no se reemite. Revisa el caso a mano.");
      // Se aparta la fila en "procesando": un segundo clic a la vez no pasa.
      // Una apartada hace más de 3 min (función caída) se puede retomar.
      const hace3 = new Date(Date.now() - 3 * 60000).toISOString(); // mismo plazo que emitirFacturaFiscal
      const { data: apartada } = await supabase.from("documentos_fiscales")
        .update({
          estado: "procesando",
          // El número nuevo de un intento fallido se reusa, pero el XML se
          // vuelve a armar: si el fallo fue de contenido, ya está corregido.
          request_payload: {
            ...traza,
            ...(nuevoPrevio ? { encf_asignado: nuevoPrevio } : {}),
            ...(nuevoPrevio && rp.fecha_vencimiento_asignada ? { fecha_vencimiento_asignada: rp.fecha_vencimiento_asignada } : {}),
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", doc.id).eq("estado_dgii", "rechazado")
        .or(`estado.in.(emitido,error),and(estado.eq.procesando,updated_at.lt.${hace3})`)
        .select("id");
      if (!apartada?.length) throw new Error("Este comprobante ya se está reemitiendo; espera un minuto y refresca.");

      let r;
      try {
        r = await emitirFacturaFiscal(supabase, tenantId, doc.factura_id, callerUserId, { docReservado: doc.id });
      } catch (e) {
        // Lo que falla antes de emitir (factura no encontrada, ya emitida…)
        // no debe dejar la fila trabada en "procesando".
        const { error: eSuelta } = await supabase.from("documentos_fiscales")
          .update({ estado: "error", error_message: String(e?.message || e).slice(0, 500), updated_at: new Date().toISOString() })
          .eq("id", doc.id).eq("estado", "procesando").select("id");
        if (eSuelta) console.error("[reemitir] soltar fila:", eSuelta.message);
        throw e;
      }
      // La traza del rechazo se queda junto al comprobante nuevo.
      const { data: actual } = await supabase.from("documentos_fiscales").select("request_payload").eq("id", doc.id).maybeSingle();
      const { data: conTraza, error: eTraza } = await supabase.from("documentos_fiscales")
        .update({ request_payload: { ...(actual?.request_payload || {}), ...traza } })
        .eq("id", doc.id).select("id");
      if (eTraza || !conTraza?.length) console.error("[reemitir] no se guardó la traza del rechazo:", eTraza?.message || "0 filas", traza);

      // Se anula solo si la DGII dijo que NO contó el número como usado, y en
      // el MISMO ambiente donde se rechazó (uno de certificación no se toca en producción).
      const arecf = traza.rechazo_anterior?.arecf || doc.arecf_payload || {};
      const usada = arecf.secuenciaUtilizada ?? arecf.SecuenciaUtilizada;
      const ambienteAhora = r.impresion?.ambiente || doc.ambiente;
      let anulacion = null;
      if (!rechazado || rechazado === r.ncf) {
        anulacion = null;
      } else if (usada !== false) {
        anulacion = { ok: false, omitida: true, motivo: "la DGII no confirmó que el número quedara sin usar" };
      } else if (doc.ambiente && doc.ambiente !== ambienteAhora) {
        anulacion = { ok: false, omitida: true, motivo: `se rechazó en ${doc.ambiente} y la empresa ahora está en ${ambienteAhora}` };
      } else {
        try {
          anulacion = await anularEncfDgii(supabase, tenantId, { ncf_inicial: rechazado, marcarLocal: false });
        } catch (e) {
          anulacion = { ok: false, error: String(e?.message || e).slice(0, 300) };
        }
      }
      // Queda guardado: si la anulación falló o se saltó, se sabe cuál falta.
      if (anulacion) {
        const { data: fila } = await supabase.from("documentos_fiscales").select("request_payload").eq("id", doc.id).maybeSingle();
        const { error: eAn } = await supabase.from("documentos_fiscales")
          .update({ request_payload: { ...(fila?.request_payload || {}), anulacion_rechazado: { encf: rechazado, ...anulacion, respuesta: undefined, en: new Date().toISOString() } } })
          .eq("id", doc.id).select("id");
        if (eAn) console.error("[reemitir] guardar anulación:", eAn.message);
      }
      return new Response(JSON.stringify({ ...r, encf_rechazado: rechazado, anulacion }), { status: 200, headers: corsHeaders });
    }

    if (action === "dgii_anular_ecf") {
      // (03/12/2026) El Monitor manda el ambiente de la fila: si la empresa cambió de
      // ambiente desde que se cargó la pantalla, el ANECF iría a otro lado. Se frena.
      if (body.ambiente_esperado) {
        const { data: integA } = await supabase.from("integraciones_fiscales")
          .select("config").eq("tenant_id", tenantId).eq("proveedor", "dgii_directo").maybeSingle();
        const ambA = integA?.config?.ambiente || "TesteCF"; // mismo valor que usa anularEncfDgii
        if (ambA !== body.ambiente_esperado) {
          throw new Error(`Ese comprobante es de ${body.ambiente_esperado} y la empresa ahora está en ${ambA}: no se anula desde aquí. Refresca la pantalla.`);
        }
      }
      const r = await anularEncfDgii(supabase, tenantId, body);
      return new Response(JSON.stringify(r), { status: 200, headers: corsHeaders });
    }

    // ── ACTION: dgii_enviar_rfce ──
    // Envia un Resumen de Facturas de Consumo (Tipo 32) en batch.
    // Toma todos los e-CF Tipo 32 del rango de fechas que aun no se
    // hayan reportado, los firma juntos en un RFCE y envia a DGII.
    if (action === "dgii_enviar_rfce") {
      const { fecha_inicio, fecha_fin } = body;
      if (!fecha_inicio || !fecha_fin) throw new Error("fecha_inicio y fecha_fin requeridos");

      const { data: integ } = await supabase
        .from("integraciones_fiscales")
        .select("config")
        .eq("tenant_id", tenantId)
        .eq("proveedor", "dgii_directo")
        .maybeSingle();
      if (!integ?.config) throw new Error("No hay config DGII directo");
      const ambiente = integ.config.ambiente || "TesteCF";

      // 1. Cargar todos los Tipo 32 del rango que aun no fueron incluidos en RFCE
      const { data: docs, error: docsErr } = await supabase
        .from("documentos_fiscales")
        .select("id, encf, factura_id")
        .eq("tenant_id", tenantId)
        .eq("tipo_ecf", "32")
        .gte("emitted_at", fecha_inicio)
        .lte("emitted_at", fecha_fin)
        .is("track_id", null);  // no enviados aun (RFCE no asigna trackId individual)
      if (docsErr) throw new Error(`Error cargando docs: ${docsErr.message}`);
      if (!docs?.length) throw new Error("No hay e-CF Tipo 32 pendientes en el rango");

      // 2. Cargar las facturas para obtener montos
      const facturaIds = docs.map(d => d.factura_id).filter(Boolean);
      const { data: facturas } = await supabase
        .from("facturas")
        .select("id, total, itbis, subtotal")
        .in("id", facturaIds);
      const factById = new Map((facturas || []).map(f => [f.id, f]));

      const facturasResumen = docs.map(d => {
        const f = factById.get(d.factura_id) || {};
        return {
          encf: d.encf,
          monto_total: Number(f.total) || 0,
          total_itbis: Number(f.itbis) || 0,
          monto_gravado: Number(f.subtotal) || 0,
        };
      });

      // 3. Generar RFCE
      const rfceInput = {
        rnc_emisor: integ.config.rnc_emisor,
        fecha_inicio,
        fecha_fin,
        facturas: facturasResumen,
      };
      const rfceXml = buildRfceXml(rfceInput);

      // 4. Cargar .p12 + firmar
      const { cert, privateKey } = await loadAndParseP12(supabase, integ.config);
      const { xmlFirmado } = await signXmlGenerico(rfceXml, cert, privateKey);

      // 5. Autenticar y enviar
      const auth = await authenticate(cert, privateKey, ambiente);
      const respuesta = await enviarRfce(xmlFirmado, auth.token, ambiente);

      // 6. Marcar todos los docs como enviados via RFCE
      const trackId = respuesta.trackId || respuesta.TrackId || `RFCE-${Date.now()}`;
      await supabase
        .from("documentos_fiscales")
        .update({
          track_id: trackId,
          estado_dgii: "enviado_rfce",
          estado: "emitido",
          updated_at: new Date().toISOString(),
        })
        .in("id", docs.map(d => d.id));

      return new Response(JSON.stringify({
        ok: true,
        ambiente,
        cantidad_resumenes: facturasResumen.length,
        track_id: trackId,
        respuesta,
      }), { status: 200, headers: corsHeaders });
    }

    throw new Error(`Acción '${action}' no reconocida. Use: test_connection, emitir_factura, dgii_save_certificate_meta, dgii_certificate_info, dgii_validate_certificate, dgii_delete_certificate, dgii_list_documentos, dgii_test_xml_generation, dgii_test_xml_sign, dgii_test_nota_xml, dgii_send_to_dgii, dgii_consultar_estado, dgii_anular_ecf, dgii_enviar_rfce`);

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Error desconocido";
    const errorStack = error instanceof Error ? error.stack : undefined;
    console.error("[emitir-fiscal] ERROR:", errorMessage);
    if (errorStack) console.error("[emitir-fiscal] STACK:", errorStack);
    return new Response(JSON.stringify({
      ok: false,
      error: errorMessage,
      // Include stack in dev/test for easier debugging (remove in production)
      _debug_stack: errorStack || null,
    }), { status: 400, headers: corsHeaders });
  }
});
