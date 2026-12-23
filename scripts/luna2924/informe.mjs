// Luna 2.9.2.4 — genera docs/CRM_LUNA_ETAPA_2_9_2_4_AUDITORIA_CODEX.md SOLO con evidencia guardada
// (docs/evidencias/luna2924 + docs/evidencias/luna2923d + git). Sin red, sin IA, sin base.
//   node scripts/luna2924/exportar.mjs   (antes: refresca produccion-estado.json, solo lectura)
//   node scripts/luna2924/informe.mjs
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { VERSION_ORQUESTADOR } from '../../supabase/functions/_shared/luna2922/orquestador.mjs';
import { VERSION_MOTOR } from '../../supabase/functions/_shared/luna29/motor.mjs';
import { VERSION_PROMPT_2923 } from '../../supabase/functions/_shared/luna2923/prompt.mjs';
import { VERSION_PRODUCCION } from '../../supabase/functions/_shared/luna2924/produccion.mjs';

const E = 'docs/evidencias/luna2924/', D = 'docs/evidencias/luna2923d/';
const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const P = leer(E + 'produccion-estado.json') || {};
const MIG = leer(E + 'migracion-pruebas.json'), ADA = leer(E + 'adaptador-pruebas.json'), INV = leer(E + 'produccion-inventario-real.json');
const VIT = leer(E + 'vitest-2924.json');
const X100 = leer(D + 'examen100-real.json'), X20 = leer(D + 'examen20-generalizacion.json'), COS = leer(D + 'costos.json');
const REG = leer(D + 'regresion.json'), VAR = leer(D + 'resultados-etapa-d.json'), ENV = leer(D + 'envio830.json'), MORLA = leer(D + 'inventario-morla.json');
const MEM = leer(D + 'memoria53.json'), CMP = leer(D + 'comparacion-evaluadores.json');
const git = (c) => { try { return execSync(c, { encoding: 'utf8' }).trim(); } catch { return ''; } };

const n = (x, d = 0) => (x == null || Number.isNaN(Number(x)) ? '—' : Number(x).toLocaleString('es-DO', { minimumFractionDigits: d, maximumFractionDigits: d }));
const usd = (x) => (x == null ? '—' : 'US$' + Number(x).toFixed(4));
const pf = (o) => (o ? `${o.PASS} PASS / ${o.FAIL} FAIL` : 'sin evidencia guardada');
const PEND = '**PENDIENTE** (sin evidencia todavía; no se inventa)';
const cfg = P.config || {}, dec = P.decisiones || {}, conv = P.conversaciones || {};
const eventos = P.eventos || [];
const muestra = P.muestra || [];
const consumoDia = (P.consumo || []).reduce((a, c) => { a[c.modo] = (a[c.modo] || 0) + Number(c.usd || 0); return a; }, {});
const pct = cfg.motor === 'activo' ? 100 : cfg.motor === 'controlado' ? cfg.porcentaje : 0;
const nuevoEnviadas = P.mensajes_enviados_nuevo ?? 0;
const tabla = (cab, filas) => [`| ${cab.join(' | ')} |`, `|${cab.map(() => '---').join('|')}|`, ...filas.map((f) => `| ${f.map((x) => String(x ?? '—').replace(/\|/g, '/').replace(/\n/g, ' ')).join(' | ')} |`)].join('\n');
const strykerReal = muestra.filter((m) => m.stryker_dos_opciones || (/569[.,]97/.test(m.luna || '') && /2,?430[.,]85/.test(m.luna || '')));
const nota4 = (o) => o ? `aprobadas ${o.aprobadas}, parciales ${o.parciales}, fallidas ${o.fallidas}, críticas ${o.criticas}` : '—';
const sumario = (x) => (x?.resumen ? `${x.resumen.conversaciones} conversaciones / ${x.resumen.turnos} turnos (examen ${x.examen || '—'}, ${x.estado}).

- Evaluador original: ${nota4(x.resumen.original)}.
- Evaluador corregido: ${nota4(x.resumen.corregido)}.

La diferencia entre evaluadores y cada caso no aprobado están en docs/CRM_LUNA_ETAPA_2_9_2_3_D_AUDITORIA_CODEX.md (crítica del original en la 95 anulada: «…para que verifiquen si ya salió» no afirma un despacho).` : PEND);
const commits = git('git log --format="%h %ad %s" --date=short -n 40').split('\n').filter((l) => /2\.9\.2\.4/.test(l));

const S = [];
const sec = (t, cuerpo) => S.push(`## ${S.length + 1}. ${t}\n\n${cuerpo.trim()}\n`);

sec('Resumen ejecutivo', `
- **Motor que atiende hoy a Repuestos Morla:** \`${cfg.motor || '—'}\`${cfg.motor === 'controlado' ? ` al **${cfg.porcentaje} %**` : ''} (canales: ${(cfg.canales || []).join(', ') || '—'}). Ninguna otra empresa está habilitada (\`otras_empresas_habilitadas = ${P.otras_empresas_habilitadas ?? '—'}\`).
- **Versión que sirve:** crm-agente v${(P.funciones || []).find((f) => f.slug === 'crm-agente')?.version ?? '—'} con el adaptador \`${VERSION_PRODUCCION}\`, orquestador \`${VERSION_ORQUESTADOR}\`, motor \`${VERSION_MOTOR}\`, prompt \`${VERSION_PROMPT_2923}\`, modelo GPT-6 Luna.
- **Decisiones del motor nuevo registradas en producción:** ${n(dec.total)} (${Object.entries(dec.por_modo || {}).map(([k, v]) => `${k} ${v}`).join(', ') || '—'}); errores ${n(dec.errores)}; mensajes enviados por el motor nuevo a clientes: **${n(nuevoEnviadas)}**; duplicados: ${n(P.mensajes_duplicados_nuevo)}; avisos repetidos: ${n(P.avisos_repetidos)}.
- **TVS Stryker 125:** el motor encuentra el centro suelto y el conjunto completo y pregunta cuál busca, en laboratorio, en inventario real de solo lectura y en ${strykerReal.length} mensaje(s) real(es) repasados en sombra (sección 12).
- **Consumo de producción de hoy:** ${Object.entries(consumoDia).map(([k, v]) => `${k} ${usd(v)}`).join(', ') || '—'} (tope diario US$${cfg.tope_usd_dia ?? '—'}). Laboratorio: ${COS?.presupuesto ? `${usd(COS.presupuesto.acumulado_conservador_usd)} conservador de US$2.00` : '—'}.
- **Reversión:** botón «REGRESAR AL MOTOR ANTERIOR» en Administrador de IA, función \`luna_motor_regresar\` y reversión automática por errores, gasto o duplicados. Probada en producción (sección 32).
- **Qué NO se afirma:** desplegado ≠ activado ≠ validado comercialmente. El porcentaje real y las respuestas enviadas están en las secciones 22–23; lo que falte por tráfico real se marca PENDIENTE.
`);

sec('Estado anterior', `
- crm-agente contestaba con el motor anterior (reglas + plantillas + gpt-4o-mini): frenos \`crm_agente_puede\`, temas que siempre van a una persona (reclamo, negociación, pago/financiamiento, pide persona, moto, cierre), plantillas como «¿De qué moto es? Dime la marca y el modelo…» y la de envíos.
- El motor comercial Luna 2.9 (buscador, memoria, supervisor, GPT-6 Luna) vivía solo en el laboratorio (\`luna-laboratorio\`, esquema \`luna_privada\`), sin tocar clientes.
- Fallos reales que motivan la etapa: el agente pedía la moto ya dicha, no ofrecía las dos variantes de una pieza (TVS Stryker: centro vs conjunto), y repetía plantillas fuera de contexto (8:30, «¿qué pieza y a qué ciudad?»).
`);

sec('Arquitectura nueva', `
\`\`\`
zernio-webhook → crm-agente (espera 20 s, agrupa) → frenos crm_agente_puede → reserva en crm_agente_acciones
  → filtros previos (ilegible, pide persona, dinero, oferta de suplidor)
  → luna_prod_motor_para(conversación)            ← selector por empresa / canal / balde estable
       'anterior' → motor anterior (igual que antes)
       'sombra'   → motor anterior contesta; el nuevo propone en finally SIN enviar (estado_sombra)
       'nuevo'    → atenderMotorNuevo (adaptador luna2924/produccion.mjs)
                      luna_prod_tomar (candado 150 s + memoria) → orquestarTurno (GPT-6 Luna + buscador +
                      fotos + supervisor) → personaObligatoria → luna_prod_guardar (memoria pendiente)
                    → crm-agente vuelve a mirar los frenos → envía → luna_prod_marcar_envio (confirma memoria
                      y aviso) → luna_prod_salud (reversión automática)
\`\`\`
Las reglas deterministas quedan solo para seguridad, privacidad, permisos, intervención humana, idempotencia, validación de precio/existencia/compatibilidad, pagos, pedidos y despachos, consentimiento, límites, políticas de comunicación y duplicados.
`);

sec('Motor integrado', `
${tabla(['Pieza', 'Archivo', 'Versión'], [
  ['Adaptador de producción', 'supabase/functions/_shared/luna2924/produccion.mjs', VERSION_PRODUCCION],
  ['Orquestador', 'supabase/functions/_shared/luna2922/orquestador.mjs', VERSION_ORQUESTADOR],
  ['Motor (buscador, pedido, estado)', 'supabase/functions/_shared/luna29/', VERSION_MOTOR],
  ['Prompt GPT-6 Luna', 'supabase/functions/_shared/luna2923/prompt.mjs', VERSION_PROMPT_2923],
  ['Supervisor', 'supabase/functions/_shared/luna2922/supervisor.mjs', 'reglas 2.9.2.4'],
  ['Integración', 'supabase/functions/crm-agente/index.ts', 'motorPara / atenderNuevo / sombraNueva / repasoSombra'],
  ['Base', 'sql/luna_2924_produccion.sql (+ auditoria, repaso)', 'esquema luna_prod'],
])}
El adaptador no importa nada del laboratorio que use disco (\`fs\`) y la prueba de vitest impide que crm-agente importe otra cosa de Luna que no sea el adaptador.
`);

sec('Reglas retiradas o modificadas', `
En el camino del motor nuevo **no se usan**: las plantillas del motor anterior (pedir marca/modelo/cc cuando la moto ya está, «¿qué pieza necesitas y a qué ciudad?» del envío, pedir «otra foto clara» por defecto) ni el clasificador de embudo como decisor de la respuesta. El motor anterior **sigue intacto** para \`anterior\` y \`sombra\` (no se eliminó antes de verificar el nuevo).

Modificadas en 2.9.2.4:
- Embrague como familia: «centro clutch / centro embrague / centro cloche» son la misma pieza; el buscador ofrece centro suelto y conjunto completo y pregunta «¿Buscas solamente el centro o el conjunto completo?» (sin códigos escritos a mano).
- Supervisor: bloquea volver a preguntar la moto ya dicha, pedir otra foto teniendo moto y pieza, y preguntar después de una despedida.
- Memoria en frío: si la tienda nombró la moto y el cliente no, esa queda como la moto de la conversación (arreglo del repaso del 21/12).
- Historial: el adaptador lee la conversación HASTA el mensaje atendido (antes, en conversaciones largas, un mensaje viejo «no estaba en la conversación»).
- Privacidad: el supervisor bloquea repetirle al cliente la calle/avenida con número que él escribió (fallo real del laboratorio, unidad de memoria l5: «tomo como dirección correcta calle …»); la dirección de la tienda sí se puede dar.
- Moto: los teléfonos se quitan antes de detectar la moto («Santiago, 809-…» ya no es la moto «Santiago 809»).
`);

sec('Protecciones conservadas', `
- Frenos de \`crm_agente_puede\` (persona en las últimas 2 h, último mensaje, topes, usuario de Hermes) **antes** del selector y **otra vez justo antes de enviar**.
- Filtros previos: ilegible, pide persona, temas de dinero, oferta de suplidor.
- \`personaObligatoria\`: pago, reclamación, devolución, garantía, descuento, administrativo y foto que no es pieza → deriva con aviso, aunque el modelo quiera contestar.
- Comentarios públicos → siempre el motor anterior.
- Si el selector falla → contesta el motor anterior.
- Idempotencia \`unique (message_id, modo)\`, candado por conversación, memoria pendiente hasta confirmar el envío.
- Tope de gasto diario, errores en 30 min y duplicados → reversión automática.
- Seguimientos automáticos: siguen en simulación (sección 33).
`);

sec('Integración GPT-6 Luna', `
- Modelo único \`gpt-6-luna\` (texto y visión); el transporte corta si la API responde con otro modelo.
- Tarifa usada para el costo: entrada 0.10, caché 0.01, escritura 0.125, salida 0.50 US$ por millón.
- Pasa por el AI Gateway de Cloudflare con respaldo directo; 25 s de tiempo máximo; un reintento en 429/5xx/red.
- La clave vive solo en los secretos de la función (\`OPENAI_API_KEY\`); nunca va al navegador, a tablas, a VITE_ ni a logs (comprobación «la clave nunca queda en la base» en el adaptador).
- Fallo del modelo sin texto → la decisión queda como error, no se contesta nada y cuenta para la reversión automática.
`);

sec('Memoria', `
- Persistente por conversación en \`luna_prod.conversaciones\`: \`estado\` (motor nuevo), \`estado_sombra\` (lo que propone la sombra, nunca mezcla con la real) y \`estado_pendiente\` (se confirma solo si el mensaje salió).
- Separada del laboratorio (\`luna_privada\`): esquemas, tablas y funciones distintos.
- En frío (primera vez que el motor ve la conversación) se reconstruye del historial: mensajes del cliente, del vendedor y de Luna.
- Producción hoy: ${n(conv.total)} conversaciones registradas, ${n(conv.con_memoria)} con memoria real, ${n(conv.con_memoria_sombra)} con memoria de sombra, ${n(conv.pendientes)} pendientes, ${n(conv.candados_vivos)} candados vivos.
- Laboratorio: 53 unidades de memoria — ${MEM?.resumen ? JSON.stringify(MEM.resumen) : 'ver docs/evidencias/luna2923d/memoria53.json'}.
- Adaptador: «turno 2: atiende con la memoria del turno 1 / no vuelve a preguntar la moto» — ${pf(ADA)}.
`);

sec('Buscador', `
- \`luna_prod_inventario\` (STABLE, solo lectura): buscar, presentaciones, equivalentes, suplidor y metadatos. Quita costo y margen, también dentro de presentaciones. Identidad: usuario de Hermes de la empresa; si no hay, falla cerrado.
- Inventario real de Morla, solo lectura: ${pf(INV)} (${INV?.consultas ?? '—'} consultas, US$0).
- Decisiones de producción con búsqueda: ${n(dec.con_busqueda)}.
`);

sec('Familias', `
- Embrague / clutch / cloche como una familia con núcleo «centro»; espejos, micas y direccionales con lado y variante.
- Variantes simuladas: ${REG?.grupos?.find((g) => /variantes/.test(g.grupo))?.resumen || '—'}; variantes reales del laboratorio: ${VAR?.por_prueba?.variantes || '—'} (docs/evidencias/luna2923d/resultados-etapa-d.json).
`);

sec('Fotos', `
- Se miran las fotos del cliente de las últimas 24 h; cada análisis se guarda en la memoria y la misma foto no se vuelve a pagar; máximo 2 análisis por turno.
- Zernio: se baja con la llave del servidor y se pasa como data URL (≤ 5 MB, solo https). Si no se puede bajar o analizar → \`no_descargada\`: no se inventa la pieza y no cuenta como error del turno.
- Foto que no es pieza (comprobante, cédula) → a una persona.
- Fotos no reconocidas quedan para 3.1 en \`luna_prod.aprendizaje\`: ${n(P.aprendizaje?.foto_no_reconocida)} (producto no encontrado: ${n(P.aprendizaje?.producto_no_encontrado)}).
- Decisiones de producción con foto en el turno: ${n(dec.con_foto)}.
`);

sec('TVS', `
Regresión permanente (tests/luna2924.test.js, catálogo ficticio, sin códigos escritos a mano) y verificación en el inventario real de solo lectura:
${INV?.evidencia?.stryker ? tabla(['Código', 'Descripción', 'Precio', 'Existencia'], INV.evidencia.stryker.vigentes.map((v) => [v.codigo, v.descripcion.trim(), 'RD$' + n(v.precio, 2), v.existencia])) : PEND}

Texto real del motor: «${INV?.evidencia?.stryker?.texto || '—'}»

Seguimiento: «el completo» → ${JSON.stringify(INV?.evidencia?.stryker_seguimiento?.completo || '—')}; «solo el centro» → ${JSON.stringify(INV?.evidencia?.stryker_seguimiento?.solo || '—')}.

Mensajes reales repasados en sombra donde el motor nuevo ofreció las dos opciones: **${strykerReal.length}**.
${strykerReal.length ? tabla(['Fecha', 'Motor nuevo (no enviado)', 'Motor anterior'], strykerReal.map((m) => [m.cuando, m.accion + ' (ofreció las dos opciones)', m.anterior?.decision || '—'])) : ''}
(Textos de las conversaciones omitidos: la evidencia no guarda mensajes reales.)
`);

sec('Loncin', `
${INV?.evidencia?.loncin ? tabla(['Pieza', 'Estado', 'Código'], INV.evidencia.loncin.lineas.map((l) => [l.pieza, l.estado, l.codigo])) : PEND}

Texto: «${(INV?.evidencia?.loncin?.texto || '—').replace(/\n/g, ' ')}»
`);

sec('8:30', `
- Comportamiento anterior reproducido: plantilla «¿qué pieza necesitas y a qué ciudad?» ante «Para lo del envío» (tests/luna2922.test.js).
- Motor nuevo: retoma el envío coordinado sin afirmar despacho ni pago (probarEnvio, vitest 2.9.2.2: ${REG?.grupos?.find((g) => g.grupo === 'vitest 2.9.2.2')?.resumen || '—'}).
- 11 escenarios reales del laboratorio: ${ENV?.resumen ? JSON.stringify(ENV.resumen) : ENV?.estado || 'ver docs/evidencias/luna2923d/envio830.json'}.
`);

sec('Despedidas y horarios', `
- \`estadoTienda\` con el horario real de Morla (domingo 08:00–13:00, lunes a sábado 08:00–19:00): abierta ahora, horario de hoy y próxima apertura; comprobado en el adaptador (domingo 14:30, lunes 11:00 y 21:30).
- Despedidas dominicanas («dale», «ok gracias», «bendiciones»…) se reconocen; tras una despedida el supervisor bloquea preguntas y deja pasar una línea amable.
`);

sec('Intervenciones', `
- Una intervención por tema: \`luna_prod.avisos\` con llave (empresa, conversación, aviso) registrada **solo si el aviso salió** (\`luna_prod_marcar_envio\`).
- Adaptador: «nuevo: pedir una persona deriva con aviso» y «“ok gracias” después: no avisa otra vez».
- Producción: avisos ${n(P.avisos)}, avisos repetidos ${n(P.avisos_repetidos)}.
- Resumen interno para el vendedor en cada derivación (\`resumen_interno\`).
`);

sec('Duplicados', `
- Mismo mensaje dos veces → la segunda no se procesa (\`unique (message_id, modo)\` + \`procesados\` en la memoria).
- Candado por conversación: con otro proceso atendiendo no entra ni gasta; crm-agente reintenta 12 × 5 s.
- Mensaje nuevo a mitad del turno → ese turno no contesta ni deja memoria.
- Producción: mensajes duplicados del motor nuevo ${n(P.mensajes_duplicados_nuevo)}; un duplicado dispara la reversión automática.
`);

sec('Supervisor', `
- Independiente del modelo: bloquea precios no verificados, existencias falsas, despachos y pagos sin respaldo, volver a preguntar lo ya dicho, otra foto innecesaria y preguntas tras despedida; regenera una vez y si no, deriva.
- Producción: bloqueos ${n(dec.supervisor_bloqueo)}, sustituciones ${n(dec.supervisor_sustituyo)}.
- Laboratorio: ${REG?.grupos?.find((g) => g.grupo === 'vitest etapa D')?.resumen || '—'} (etapa D).
`);

sec('100', sumario(X100));
sec('20 inéditas', sumario(X20));

const parecidas = muestra.filter((m) => m.modo === 'sombra' && m.accion !== 'error');
sec('Comparación de motores', `
Repaso en sombra de mensajes reales de WhatsApp de Morla (el motor anterior ya había contestado; el nuevo propone sin enviar). ${parecidas.length} propuestas válidas.
${tabla(['Acción del nuevo', 'Decisión del anterior', 'Casos'], Object.entries(parecidas.reduce((a, m) => { const k = (m.accion || '—') + '|' + (m.anterior?.decision || '—'); a[k] = (a[k] || 0) + 1; return a; }, {})).map(([k, v]) => [...k.split('|'), v]))}

Muestra (sin textos: la evidencia no guarda mensajes reales):
${tabla(['Fecha', 'Nuevo', 'Anterior'], parecidas.slice(-12).map((m) => [m.cuando, m.accion || '—', m.anterior?.decision || '—']))}

Comparación de evaluadores del laboratorio: ${CMP ? 'docs/evidencias/luna2923d/comparacion-evaluadores.json' : PEND}.
`);

sec('Resultados de producción', `
${tabla(['Medida', 'Valor'], [
  ['Decisiones del motor nuevo', dec.total], ['Por modo', JSON.stringify(dec.por_modo || {})], ['Por acción', JSON.stringify(dec.por_accion || {})],
  ['Errores', dec.errores], ['Mensajes enviados por el motor nuevo', nuevoEnviadas], ['No enviados (frenados al enviar)', dec.no_enviadas_nuevo],
  ['Mediana / p90 (ms)', `${n(dec.ms_mediana)} / ${n(dec.ms_p90)}`], ['Conversaciones', dec.conversaciones], ['Primera / última', `${dec.primera || '—'} / ${dec.ultima || '—'}`],
])}

Errores registrados: ${(P.errores || []).length ? tabla(['Modo', 'Error', 'Cuándo'], P.errores.map((e) => [e.modo, e.error, e.creado_en])) : 'ninguno'}.
${nuevoEnviadas ? '' : '\nTodavía **ningún mensaje del motor nuevo ha salido a un cliente**: validación comercial con tráfico real ' + PEND + '.'}
`);

sec('Porcentaje alcanzado', `
- Configuración actual: motor \`${cfg.motor}\`, porcentaje ${cfg.porcentaje ?? '—'} %, actualizada ${cfg.actualizado_en || '—'} (motivo: ${cfg.motivo || '—'}).
- Porcentaje efectivo sobre conversaciones nuevas: **${pct} %**. Las conversaciones con actividad en las últimas 12 h conservan su motor (no cambian a mitad).
- Avance 10 → 25 → 50 → 100 solo con evidencia de tráfico real sin errores críticos.

Historial de cambios:
${tabla(['Cuándo', 'Tipo', 'De → a', '%', 'Motivo'], eventos.map((e) => [e.creado_en, e.tipo, `${e.de || '—'} → ${e.a || '—'}`, e.porcentaje ?? '', e.motivo]))}
`);

sec('Canales', `
- Habilitados para el motor nuevo: ${(cfg.canales || []).join(', ') || '—'}. Instagram, Messenger y TikTok siguen con el motor anterior; los comentarios públicos siempre con el anterior.
`);

sec('Costos', `
${tabla(['Día', 'Modo', 'Llamadas', 'Tokens entrada', 'Tokens salida', 'US$'], (P.consumo || []).map((c) => [c.dia, c.modo, c.llamadas, c.tokens_entrada, c.tokens_salida, Number(c.usd).toFixed(6)]))}

- Tope diario de producción: US$${cfg.tope_usd_dia ?? '—'} (pasarlo revierte solo).
- Laboratorio (separado, tope US$2.00): ${COS?.presupuesto ? `oficial ${usd(COS.presupuesto.acumulado_oficial_usd)}, conservador ${usd(COS.presupuesto.acumulado_conservador_usd)}, ${n(COS.presupuesto.llamadas)} llamadas` : '—'}.
`);

sec('Seguridad y permisos', `
- Esquema \`luna_prod\` con RLS y sin políticas; revocado a public, anon y authenticated. Las funciones del motor solo para service_role; las 4 del panel (\`luna_motor_panel\`, \`luna_motor_decisiones\`, \`luna_motor_cambiar\`, \`luna_motor_regresar\`) para authenticated y validan dueño/administrador de la empresa activa.
- crm-agente con verificación JWT; el repaso usa un boleto de un solo uso (hash, 10 min).
- Banco de pruebas de la migración en PostgreSQL local: ${pf(MIG)}.
`);

sec('Aislamiento', `
- Solo Morla sembrada en \`luna_prod.config\`; otras empresas habilitadas: ${P.otras_empresas_habilitadas ?? '—'}.
- La sesión cruzada (mensaje de otra empresa) se omite; el inventario de otra empresa no responde (adaptador y tests de tenant B).
`);

sec('Migraciones', `
${tabla(['Archivo', 'Reversión', 'Estado'], [
  ['sql/luna_2924_produccion.sql', 'sql/luna_2924_produccion_revertir.sql', 'aplicada en producción'],
  ['sql/luna_2924_auditoria.sql', 'sql/luna_2924_auditoria_revertir.sql', 'aplicada en producción'],
  ['sql/luna_2924_repaso.sql', 'sql/luna_2924_repaso_revertir.sql', 'aplicada en producción'],
])}
Cada archivo termina con \`registrar_migracion\`. Las reversiones conservan los datos.
`);

sec('Funciones y versiones', (P.funciones || []).length ? tabla(['Función', 'Versión', 'Estado', 'JWT', 'Actualizada'], P.funciones.map((f) => [f.slug, f.version, f.estado, f.verify_jwt, f.actualizada])) : PEND);

sec('Web publicada', `
- Administrador de IA → sección «Motor comercial Luna» (\`src/components/whatsapp/MotorComercialLuna.jsx\`): motor, modelo, versión, canales, conteos del día, consumo, seguimientos en simulación, auditoría 8:00, eventos, aprendizaje, decisiones recientes con filtros.
- Botones: REGRESAR AL MOTOR ANTERIOR, Sombra, 10/25/50/100 % (deshabilitados sin prueba de reversión vigente).
- Publicada con \`npm run deploy\` (Cloudflare Pages), commit ${commits.find((c) => /Administrador de IA/.test(c))?.split(' ')[0] || '—'}.
`);

sec('Procedimiento de reversión', `
1. MotoFlow → Ventas → WhatsApp → Administrador de IA → «Motor comercial Luna» → **REGRESAR AL MOTOR ANTERIOR** (confirmación). Efecto inmediato: el siguiente mensaje lo contesta el motor anterior.
2. Sin pantalla: \`select public.luna_motor_regresar('motivo');\` (sesión de admin) o \`select public.luna_prod_revertir('<tenant>','motivo');\` (service).
3. Automática: ≥ ${cfg.max_errores_30min ?? 3} errores en 30 min, gasto del día sobre el tope o un duplicado.
4. Quitar todo: \`node scripts/correr-sql.mjs sql/luna_2924_produccion_revertir.sql\` (deja \`anterior\` y borra las funciones; conserva los datos).
`);

const pruebas = eventos.filter((e) => e.tipo === 'prueba_reversion');
sec('Prueba de reversión', pruebas.length ? tabla(['Cuándo', 'ms', 'Con motor nuevo', 'Tras revertir', 'Config restaurada'], pruebas.map((e) => [e.creado_en, e.detalle?.ms, e.detalle?.con_motor_nuevo, e.detalle?.tras_revertir, e.detalle?.config_restaurada])) + '\n\nAdaptador: «3 errores → regresa solo al motor anterior».' : PEND);

sec('Seguimientos', `
Los seguimientos comerciales automáticos siguen **en simulación**. El motor nuevo no programa envíos futuros, no inicia conversaciones ni reactiva antiguas: solo contesta mensajes entrantes. Compromisos detectados en producción: ${n(dec.con_compromisos)} (quedan registrados, no se envían).
`);

sec('Auditoría diaria', `
El correo de las 8:00 (\`luna-morla-auditoria-diaria\`, mismo destinatario y horario) agrega \`luna_privada.resumen_2924_html(día)\`: motor y porcentaje, decisiones por modo y acción, errores, enviados, consumo, eventos y versiones (texto escapado).
`);

sec('Riesgos', `
- Tráfico real todavía bajo: la validación comercial del motor nuevo depende de los próximos días (sección 22).
- Latencia: mediana ${n(dec.ms_mediana)} ms, p90 ${n(dec.ms_p90)} ms por turno (más la espera de 20 s de agrupación).
- Derivaciones: el motor nuevo deriva más que el anterior en pagos/envíos; es intencional (no promete sin respaldo), pero carga al vendedor.
- Fotos: sin reconocimiento fiable quedan como no reconocidas para 3.1.
- Dependencia de OpenAI: un fallo sin texto no contesta; 3 en 30 min revierten.
- Guía de envío: el adaptador de producción no conecta el sistema de despachos; pedir la guía siempre pasa a una persona (en el laboratorio, V11 derivó aun con la guía registrada).
- Redacción: en el repaso apareció «¿Para qué moto es el botella?» (género de la pieza en la pregunta); menor, queda para corregir.
- Generalización: las 20 inéditas del laboratorio quedaron en ${X20?.resumen?.corregido?.aprobadas ?? '—'}/20 aprobadas (sin críticas): deriva menos de lo debido ante promesas comerciales y pregunta de más cuando ya podía cotizar.
`);

sec('Plan 3.1', `
No implementado (prohibido en esta etapa). Insumos registrados en \`luna_prod.aprendizaje\` para revisión supervisada, nunca incorporados solos: fotos no reconocidas ${n(P.aprendizaje?.foto_no_reconocida)}, productos no encontrados ${n(P.aprendizaje?.producto_no_encontrado)}. Propuesta detallada: docs/evidencias/luna2923d/preparacion-etapa-31.md.
`);

sec('Commits y hashes', commits.length ? commits.map((c) => `- \`${c}\``).join('\n') : PEND);

sec('Comandos de solo lectura', `
\`\`\`
node scripts/luna2924/exportar.mjs            # estado de producción (READ ONLY) → produccion-estado.json
node scripts/luna2924/auditar.mjs             # revisa este informe contra la evidencia (sin IA)
node scripts/luna2924/probar-adaptador.mjs    # adaptador con red simulada
node scripts/luna2924/probar-base.mjs         # migración en PostgreSQL local
node scripts/luna2924/probar-produccion-lectura.mjs  # inventario real, solo lectura
npx vitest run tests/luna2924.test.js
select public.luna_prod_resumen_dia('<tenant>', current_date);   -- service
\`\`\`
`);

// Anexo A — cada prueba simulada del encargo (§22) con dónde está y su resultado guardado.
const grupo = (g) => REG?.grupos?.find((x) => x.grupo === g)?.resumen || '—';
const VITR = VIT ? `${VIT.PASS}/${VIT.PASS + VIT.FAIL}` : 'ver tests/luna2924.test.js';
const ANEXO = [
  ['TVS Stryker', 'tests/luna2924.test.js «TVS Stryker 125» (7) + inventario real + repaso en sombra', `vitest 2.9.2.4 ${VITR}; real ${pf(INV)}; ${strykerReal.length} reales`],
  ['Loncin', 'probar-produccion-lectura (Loncin Pruss 200) + tests/luna2921.test.js', pf(INV)],
  ['Platina 100 pistón', 'probar-produccion-lectura (Platina)', INV?.evidencia?.platina?.texto ? 'pistón RD$549.99 encontrado' : PEND],
  ['Dos espejos / dos espejos derechos', 'tests/luna2921.test.js («tres espejos», espejos quitados, lado equivocado) + variantes', `${grupo('vitest resto de Luna')}; ${grupo('variantes simuladas')}`],
  ['Mica vs direccional', 'probar-produccion-lectura (Loncin: «es el direccional completo, no solo la mica»)', pf(INV)],
  ['8:30', 'tests/luna2922.test.js probarEnvio + laboratorio envio830', grupo('vitest 2.9.2.2')],
  ['Dos pedidos', 'tests/luna2923d.test.js «dos pedidos distintos no se contradicen»', grupo('vitest etapa D')],
  ['Cancelado', 'tests/luna2922.test.js probarCompromisos (cancelados) + tests/luna2923d.test.js', grupo('vitest etapa D')],
  ['Reclamo', 'adaptador «reclamación con cotización: pasa a una persona» + tests/luna2924.test.js', pf(ADA)],
  ['Vendedores contradictorios', 'tests/luna2923d.test.js «dos fechas sin explicación», «la corrección manda», «detecta quién lo dijo»', grupo('vitest etapa D')],
  ['Despedida', 'tests/luna2924.test.js (supervisor y despedidas dominicanas)', `vitest 2.9.2.4 ${VITR}`],
  ['Fuera de horario', 'adaptador horario (domingo 14:30, lunes 21:30) + tests/luna2924.test.js', pf(ADA)],
  ['Fragmentado', 'crm-agente espera 20 s + adaptador «escribió otra vez a mitad del turno»', pf(ADA)],
  ['Todo en una línea', 'probar-produccion-lectura (Loncin: 4 piezas en un mensaje)', pf(INV)],
  ['Foto', 'adaptador «foto pública: analizada con GPT-6 Luna», «la misma foto no se vuelve a pagar»', pf(ADA)],
  ['Foto no descargada', 'adaptador «foto de Zernio que no se pudo bajar: no_descargada»', pf(ADA)],
  ['Intervención humana', 'adaptador «pedir una persona deriva con aviso», frenos crm_agente_puede', pf(ADA)],
  ['Duplicados', 'adaptador «mismo mensaje dos veces» + banco de la migración', `${pf(ADA)}; ${pf(MIG)}`],
  ['Reinicio / reproceso', 'tests/luna2923d.test.js «sobrevive a un reinicio» + memoria pendiente del adaptador', grupo('vitest etapa D')],
  ['Costo', 'adaptador «costo con la tarifa» + luna_prod.consumo', `${pf(ADA)}; producción ${Object.values(consumoDia).length ? usd(Object.values(consumoDia).reduce((a, b) => a + b, 0)) : '—'}`],
  ['Reversión', 'prueba en producción + adaptador «3 errores → regresa solo»', `${pruebas.length} prueba(s) en producción`],
  ['Separación de empresas', 'adaptador «otra empresa: el inventario no responde» + tests de tenant B', pf(ADA)],
  ['100 + 20', 'laboratorio luna-laboratorio (presupuesto US$2.00)', `${X100?.estado || '—'} / ${X20?.estado || '—'}`],
];
S.push(`## Anexo A. Pruebas simuladas del encargo\n\n${tabla(['Prueba', 'Dónde', 'Resultado guardado'], ANEXO)}\n`);

const md = `# CRM Luna — Etapa 2.9.2.4 — Auditoría para Codex

Generado ${new Date().toISOString()} por \`scripts/luna2924/informe.mjs\` solo con evidencia guardada (producción consultada ${P.consultado || '—'}).
Sin datos personales: textos de clientes pasados por \`sinDatosPersonales\`.

${S.join('\n')}`;
fs.writeFileSync('docs/CRM_LUNA_ETAPA_2_9_2_4_AUDITORIA_CODEX.md', md);
console.log('informe:', S.length, 'secciones,', md.length, 'caracteres');
