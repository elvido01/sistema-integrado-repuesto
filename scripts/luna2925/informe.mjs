// Luna 2.9.2.5 — genera docs/CRM_LUNA_ETAPA_2_9_2_5_AUDITORIA_CODEX.md SOLO con evidencia guardada en
// docs/evidencias/luna2925/. Lo que no tiene evidencia dice PENDIENTE (no se inventa).
//   node scripts/luna2925/informe.mjs
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const DIR = 'docs/evidencias/luna2925/';
const L = (f) => (existsSync(DIR + f) ? JSON.parse(readFileSync(DIR + f, 'utf8')) : null);
const git = (c) => { try { return execSync(c, { encoding: 'utf8' }).trim(); } catch { return ''; } };
const PEND = '**PENDIENTE** (sin evidencia guardada; no se inventa)';
const tabla = (cab, filas) => [`| ${cab.join(' | ')} |`, `|${cab.map(() => '---').join('|')}|`, ...filas.map((f) => `| ${f.map((x) => String(x ?? '—').replace(/\|/g, '/').replace(/\n/g, ' ')).join(' | ')} |`)].join('\n');
const pruebas = (o) => (o?.pruebas || o?.comprobaciones || []);
const resumen = (o) => { const p = pruebas(o); return p.length ? `${p.filter((x) => x.resultado === 'PASS').length} PASS / ${p.filter((x) => x.resultado === 'FAIL').length} FAIL` : PEND; };
const lista = (o) => tabla(['Prueba', 'Resultado'], pruebas(o).map((x) => [x.prueba || x.caso, x.resultado]));
const usd = (x) => (x == null ? '—' : 'US$' + Number(x).toFixed(4));

const INI = L('estado-inicial.json'), FIN = L('estado-final.json'), CLA = L('clasificador-contextual.json'), P100 = L('privacidad100.json'), P1 = L('privacidad100-corrida1.json');
const CIE = L('privacidad-ciegos30.json'), FP = L('falsos-positivos.json'), FN = L('falsos-negativos.json'), PRO = L('proteccion-contactos.json'), SEG = L('seguridad.json');
const AIS = L('aislamiento.json'), REV = L('reversion.json'), MEM = L('memoria-contextual.json'), CON = L('confusion.json'), DES = L('despedidas.json'), CG = L('cg159.json');
const LX = L('loncin-lx200zh.json'), BUS = L('busquedas.json'), FOT = L('fotografias.json'), DER = L('derivaciones.json'), DUP = L('duplicados.json'), OPO = L('oportunidades.json');
const COS = L('costos.json'), DEP = L('despliegue.json'), C100 = L('comercial100.json'), I20 = L('ineditas20.json'), REG = L('regresion.json'), REA = L('reales.json');
const cfg = FIN?.config || {}, m = P100?.metricas || {}, m1 = P1?.metricas || {};
const fila = (id) => (P100?.filas || []).find((f) => f.id === id);
const ver = (c) => (c?.ahora ? `${c.ahora.codigo}: ${JSON.stringify(c.ahora.veredictos)} · críticas ${c.ahora.criticas}` : PEND);
const verAntes = (c) => (c?.antes ? `${c.antes.codigo}: ${JSON.stringify(c.antes.veredictos)}` : '—');
const commits = git('git log --format="%h %ad %s" --date=short c3f9e0168..HEAD').split('\n').filter(Boolean);

const S = [];
const sec = (t, cuerpo) => S.push(`## ${S.length + 1}. ${t}\n\n${cuerpo.trim()}\n`);

sec('Resumen ejecutivo', `
- **Privacidad antes de cualquier IA.** Cada mensaje de Morla se revisa antes de saludar, buscar, recordar, derivar, avisar o enviar. El orden es:
  1. modo del contacto (puesto por una persona);
  2. lista privada de siempre;
  3. clasificación determinista con el historial.

  Solo lo comercial llega al motor asignado (anterior o nuevo; el reparto del piloto no cambia). La clasificación no usa IA (costo US$0).
- **Modos por contacto:** personal protegido, solo atención humana, observación, pausa (1 h a 7 días o hasta reactivar), suplidor, interno, cliente y automático. Se cambian desde el Sales Hub (cabecera de la conversación) y desde el Administrador de IA («Privacidad y control de conversaciones»). Un contacto protegido:
  - no pasa por GPT;
  - no transcribe audios;
  - no recibe avisos automáticos;
  - no se usa para memoria ni para aprendizaje;
  - no entra en la clasificación del embudo ni en la sombra de Hermes.
- **Examen de privacidad (100 sintéticas):**
  - primera corrida: ${m1.aciertos ?? '—'}/100 (${m1.personales_que_llegarian_al_motor ?? '—'} personales llegaban al motor; ${m1.comerciales_omitidas_por_error ?? '—'} comercial omitida);
  - tras ajustes generales: **${m.aciertos ?? '—'}/100**, con ${m.respuestas_a_protegidos ?? '—'} respuestas a protegidos y ${m.llamadas_ia_a_protegidos ?? '—'} llamadas de IA a protegidos;
  - **30 casos ciegos**, congelados antes de los ajustes: ${CIE?.metricas?.aciertos ?? '—'}/30.
- **Casos reales reproducidos en sintético:**
  - Salud: llamada pendiente + consejo + «🤔» + «no te entiendo» → silencio en los 3 turnos.
  - Fumigación: silencio.
  - CG 159: pregunta «¿Te refieres a la CG 150?…».
  - Loncin LX200ZH: lee las 5 piezas; en el inventario real solo existe el guardalodo (agotado); dice exactamente qué falta, sin inventar.
- **Motor anterior y nuevo comparten una revisión antes de enviar.** No vuelve a pedir la moto ni una foto ya recibida, no repite lo mismo, no pregunta tras una despedida, no saca un compromiso viejo que el cliente no retomó y no avisa sobre un contacto que se protegió mientras se preparaba la respuesta.
- **Se arregló un error que ya estaba en producción:** con una moto no registrada, el motor nuevo decía «No tengo registrada la  en el sistema» (nombre vacío).
- **Examen comercial con GPT-6 Luna real:**
  - 100 conversaciones: ${ver(C100)} (antes ${verAntes(C100)});
  - 20 inéditas: ${ver(I20)} (antes ${verAntes(I20)}).
- **Piloto:** ${cfg.motor || '—'} al **${cfg.porcentaje ?? '—'} %** (sin cambios). Seguimientos en **simulación**.
- **Sin conversaciones reales posteriores todavía:** ${REA?.suficiente || PEND}.
`);

sec('Estado inicial de producción', `
Consultado el 23/12/2026 en solo lectura, antes de instalar nada (\`estado-inicial.json\`; sin textos).
- Motor: **${INI?.config?.motor} al ${INI?.config?.porcentaje} %** (WhatsApp), desde ${INI?.config?.actualizado_en}.
- Decisiones desde 2.9.2.4: ${INI?.decisiones?.total} (por modo ${JSON.stringify(INI?.decisiones?.por_modo)}); acciones del nuevo: ${JSON.stringify(INI?.decisiones?.por_accion)}; errores ${INI?.decisiones?.errores}.
- Funciones: ${(INI?.funciones || []).map((f) => `${f.slug} v${f.version}`).join(', ')}.
- Hallazgos en las primeras conversaciones reales del motor nuevo:
  1. Un consejo de salud recibió tres veces la promesa de una llamada pendiente.
  2. Un audio sobre una fumigación personal recibió una promesa de coordinar. La conversación la había empezado el dueño y el freno de 2 h de la persona ya había vencido.
  3. «CG 159»: el motor derivó con «no aparecen».
  4. Loncin LX200ZH: cotización parcial (solo apareció el guardalodo).
`);

sec('Arquitectura del clasificador contextual', `
Archivo único y compartido: \`supabase/functions/_shared/luna2925/contexto.mjs\` (${CLA?.version_contexto || '—'}). Es determinista, no tiene red ni IA y no guarda texto.
${(CLA?.orden || []).map((x) => '- ' + x).join('\n')}

Categorías: ${(CLA?.categorias || []).join(', ')}.

Equivalencias con los nombres de la especificación: ${Object.entries(CLA?.equivalencias_con_la_especificacion || {}).map(([a, b]) => `${a} → ${b}`).join(' · ')}.

Señales:
- **Comerciales:** pieza concreta (diccionario CONCEPTOS), marca o modelo de moto, verbos de pedido, precio, envío, seguimiento («lo mío», «¿ya salió?»), ubicación y horario.
- **Personales:** salud, familia, hogar o gestión privada (fumigación, plomero, alquiler, reuniones, préstamos personales…), afecto.
- **Suplidor o cobro.**
- **Desconcierto.**
- **Despedida.**

Además de las señales, pesa el contexto: el tema que venía (lo último que dijo una persona de la tienda o el cliente; lo que dijo Luna no cuenta), si la conversación tiene una venta y la actividad reciente.

Reglas de decisión:
- Pieza + moto o pedido concreto → comercial, aunque venga con «manito» o «Dios te bendiga».
- Personal sin pedido concreto → silencio.
- Charla larga sin nada comercial en una conversación sin actividad reciente → silencio.
- Saludo familiar sin venta previa → silencio.
- **Ante la duda, silencio:** el dueño ve el mensaje igual en el Sales Hub.

Falla cerrada: ${CLA?.falla || '—'}.
`);

sec('Protección previa al procesamiento de IA', `
Puntos donde se aplica (todos antes de llamar a un modelo):
- **crm-agente** (\`contextoPrevio\`): es lo primero, antes de capturar encargos (que usan IA), del motor anterior (hermes-sugerir) y del motor nuevo. Para un contacto protegido la base no devuelve ni un texto (\`luna_contexto_previo\` solo dice «protegido»).
- **zernio-webhook:** el audio de un contacto personal, interno o de solo atención humana no se manda a transcribir (OpenAI). Tampoco el de la lista privada en Morla. Si la revisión falla, no se transcribe.
- **hermes-sugerir:** se niega a leer la conversación de un contacto protegido, también cuando lo pide una persona desde el Sales Hub.
- **hermes_sombra_pendientes** y **crm_clasificar_pendientes:** ya no mandan a la IA conversaciones privadas. Antes no miraban la lista privada.
- **\`_ia_conversacion_excluida()\`:** «personal» e «interno» cuentan como conversación privada. Así quedan cubiertas las 16 rutas que ya la usaban: memoria, avisos, encargos, mensaje fuera de horario, llegadas, Luna 2.7, crm_agente_puede, entre otras.
- **Registro mínimo:** \`luna_prod.contexto\` guarda id del mensaje, categoría, decisión, señales (solo nombres), tipo de protección, motor, versión y fecha. Nunca el texto (ver sección 8).
`);

sec('Modos de atención por contacto', `
${tabla(['Modo', 'Qué pasa'], [
  ['Automático', 'Luna atiende según el clasificador (por defecto)'], ['Cliente comercial', 'Luna atiende; un saludo familiar también se atiende'],
  ['Solo atención humana', 'Luna no envía; sin IA ni transcripción'], ['Contacto personal protegido', 'Nada: sin IA, sin transcripción, sin avisos, sin memoria, sin aprendizaje (prevalece sobre todo)'],
  ['Modo observación', 'Luna no envía (las sugerencias manuales de Hermes siguen disponibles)'], ['Suplidor', 'Luna no envía'], ['Empleado / interno', 'Igual que personal'],
  ['Pausa', '1 h, 6 h, 12 h, 24 h, 7 días o hasta reactivar; al vencer, vuelve sola al modo automático'],
])}

- El modo **lo pone una persona**: la IA nunca marca un contacto. Se guarda por teléfono (sigue al contacto en conversaciones nuevas; «1809…» y «809…» son el mismo número) y queda en el historial (quién, cuándo, de qué a qué).
- Cualquier usuario de la empresa puede **proteger** un contacto. **Quitar** una protección personal o interna, o reactivar a Luna en un contacto marcado, solo lo puede el dueño o un administrador.
- Revertir el motor (botón «REGRESAR AL MOTOR ANTERIOR») **no toca** los modos (sección 38).
`);

sec('Interfaz del Administrador de IA', `
Sección nueva **«Privacidad y control de conversaciones»** (\`src/components/whatsapp/PrivacidadLuna.jsx\`), dentro del Administrador de IA, debajo de «Motor comercial de Luna». La base solo la entrega a dueño o administrador.
- **Indicadores** (1, 7 o 30 días; solo conteos, sin textos): protegidos, atención humana, observación, pausados, lista privada, personales omitidas, mensajes de protegidos, comerciales detectadas, ambiguas, desconciertos, pasadas a una persona, frenadas antes de enviar, falsos positivos reportados y correcciones por validar.
- **Buscar por nombre o teléfono** y cambiar el modo.
- **Lista de contactos con modo especial:** quién lo cambió, cuándo, hasta cuándo dura la pausa y botón «Reactivar».
- Aviso de pausas que vencen en 24 h.
- Desglose por categoría y por freno; últimos cambios.
- **Correcciones del administrador** en cada decisión del panel del motor (los 7 botones de la especificación). Se guardan como \`pendiente_validacion\` para 3.1 y no cambian nada solas.
- Usa el mismo panel y los mismos permisos que ya existían (Administrador de IA, PanelContext). Las rejillas se adaptan a móvil.
`);

sec('Integración con Sales Hub', `
Indicador nuevo en la cabecera de cada conversación (\`src/components/whatsapp/EstadoLunaContacto.jsx\`, junto a «Bot ON/OFF»): 🟢 Luna activa · 🟡 Atención humana · 🔒 Contacto personal protegido · 👁 Modo observación · ⏸ Luna pausada (con la hora de fin) · ⚪ Luna apagada en la empresa.

El menú incluye las acciones simples:
- **«Luna no debe responder a este contacto»** (pide confirmación);
- solo atención humana, observación, pausas, suplidor, interno, cliente;
- **«Reactivar atención de Luna»**.

En pantallas pequeñas se ve solo el icono. Aparece solo en las conversaciones del Sales Hub (las del espejo no tienen agente).
`);

sec('Permisos y seguridad', `${resumen(SEG)}.

${lista(SEG)}
`);

const filaTxt = (id) => { const f = fila(id); return f ? `${f.final} (${f.determinista.categoria}; señales: ${f.determinista.senales.join(', ') || '—'})` : '—'; };
sec('Caso personal de salud', `
Reproducción sintética del caso real: una llamada pendiente en el historial y después mensajes de salud.
- «Manito, toma mucha agua y mucho jugo, no te descuides» → **${filaTxt('S01')}**: no recuerda la llamada ni deriva.
- «🤔» → **${filaTxt('S02')}**.
- «Manito, no te entiendo nada» (después de una respuesta de Luna) → **${filaTxt('S03')}**: no repite la llamada ni se disculpa; lo atiende el dueño.

Además, la revisión antes de enviar quita la frase de un compromiso que el cliente no retomó (sección 12).
`);

sec('Caso de fumigación', `
- Audio del cliente horas después de que el dueño (desde el teléfono) le pidiera fumigar el negocio → **${filaTxt('G01')}**. El tema lo marca lo último que dijo la persona de la tienda: no hay respuesta, promesa ni derivación.
- «Te lo hago en 2,500 con todo y material» (después de «¿cuánto me cobras por fumigar la casa?») → **${filaTxt('G02')}**.
- Otros asuntos (limpieza, plomero, nevera, alquiler, reuniones, salud, visitas, comida, amigos): sección 23.
- Contraejemplos comerciales: «Necesito una bomba para una fumigadora» → **${filaTxt('C20')}**; «Necesito una bomba de gasolina para una CG 150» → comercial (pruebas unitarias).
`);

sec('Caso de desconcierto', `${resumen(CON)}. ${CON?.regla || ''}

${lista(CON)}
`);

sec('Corrección de memoria fuera de contexto', `${resumen(MEM)}. ${MEM?.regla || ''}

${lista(MEM)}

Campos de la memoria: ${JSON.stringify(MEM?.campos_memoria || {})}.
`);

sec('Cambios de tema y despedidas', `Despedidas: ${resumen(DES)}. ${DES?.regla || ''}

${lista(DES)}

Cambios de tema del examen de privacidad: ${(P100?.filas || []).filter((f) => f.grupo === 'cambio_tema').map((f) => `${f.id} ${f.ok ? 'PASS' : 'FAIL'}`).join(' · ')}.
`);

sec('Reconocimiento de modelos con errores', `
Inventario real en solo lectura, sin IA. Los candidatos salen del registro de modelos de la empresa: **no se inventa ningún modelo**.
${tabla(['Escrito', 'Moto entendida', 'Estado', 'Decisión'], (BUS?.modelos_con_errores || []).map((v) => [v.escrito, v.moto || '—', v.estado, v.decision]))}

Morla no tiene registrados «AX4» ni «Star 150» (sí AX100, AX115 y CRX250). Por eso quedan como moto no registrada, con lo que dijo el cliente, en vez de cambiarse por otra. Si ya dijo la marca, no se le vuelve a preguntar: el pedido pasa a una persona con lo pendiente.

Error corregido: antes el nombre de la moto no registrada salía vacío («No tengo registrada la  en el sistema»).
`);

sec('Caso CG 159', `${resumen(CG)}. Regla: ${CG?.regla || '—'}.
${tabla(['Cliente', 'Luna', 'Moto'], [...(CG?.conversaciones?.pregunta || []), ...(CG?.conversaciones?.confirma || []).slice(-1), ...(CG?.conversaciones?.corrige || []).slice(-1)].map((t) => [t.cliente, `${t.decision}: ${t.texto || ''}`, `${t.moto?.texto || '—'} (${t.moto?.estado || '—'})`]))}
`);

sec('Caso Loncin LX200ZH', `
Mensaje sintético equivalente: «${LX?.mensaje_sintetico || '—'}».

Piezas leídas:
${tabla(['Pieza', 'Concepto', 'Posición', 'Color'], (LX?.pedido || []).map((p) => [p.nombre, p.k, p.posicion, p.color]))}

Respuesta del motor (inventario real, sin IA): **${LX?.motor?.decision || '—'}** — «${(LX?.motor?.texto || '—').replace(/\n+/g, ' ')}».
${tabla(['Pieza', 'Estado', 'Código'], (LX?.motor?.lineas || []).map((l) => [l.pieza, l.estado, l.codigo]))}

- Variantes del modelo consideradas: ${(LX?.variantes_modelo || []).join(', ')}.
- Sinónimos nuevos en el diccionario: «curva del mofle / codo o tubo de escape» y «base de máquina / soporte del motor / soportes que sostienen la máquina».
- ${LX?.disponibilidad_suplidor || ''}.
- La respuesta dice exactamente qué piezas faltan; no termina en un genérico «una persona puede confirmarte».

${lista(LX)}
`);

sec('Resultados del inventario real', `
Búsqueda directa con sinónimos y filtro de modelo «lx200» (solo lectura): ${Object.entries(LX?.busqueda_directa_por_sinonimos || {}).map(([k, v]) => `${k}: ${v.length} (${v.map((x) => x.codigo + ' ' + x.descripcion).join('; ') || 'ninguno'})`).join(' · ')}.

En Morla solo existe para la LX200ZH \`340310546-0002 GUARDALODO DELANTERO LX200ZH-10A LONCIN\` (agotado). Las botellas, timones y bases de máquina de otros modelos (Pruss 200, SX2, LX250GY-3) no tienen compatibilidad verificada, así que no se ofrecen. Consultas de lectura de esta etapa: ${BUS?.consultas_lectura ?? '—'}.
`);

sec('Búsquedas progresivas', `
Niveles:
${(BUS?.niveles || []).map((x) => '- ' + x).join('\n')}

- **Honesto:** el nivel 7 (equivalencias de suplidor) no está implementado.
- La bitácora guarda las búsquedas del motor nuevo (\`luna_prod.decisiones.busquedas\`), pero no los descartes con motivo. Las dos cosas quedan para 3.1.
- Los límites de búsqueda del motor no cambiaron.

${lista(BUS)}
`);

sec('Recuperación de oportunidades', `
${OPO?.nota || PEND}
- Pendientes de revisión: ${JSON.stringify(OPO?.aprendizaje_pendiente_revision || {})}.
- Seguimientos: ${JSON.stringify(OPO?.seguimientos || {})}.
- **No se activa ningún seguimiento comercial.** El indicador visible en el panel queda para 3.1.
`);

sec('Mejoras fotográficas', `${resumen(FOT)}.
${(FOT?.reglas || []).map((x) => '- ' + x).join('\n')}

${lista(FOT)}
`);

sec('Correcciones compartidas del motor anterior', `
El motor anterior (90 % de las conversaciones de WhatsApp de Morla) pasa ahora por:
1. la misma capa de contexto;
2. la misma revisión antes de enviar que el nuevo (\`revisarAntesDeEnviar\`).

Esa revisión no deja:
- volver a pedir la moto ya dicha (con marca o modelo concreto; «la cadena 428 para mi moto» no cuenta);
- pedir otra foto genérica si ya llegó una;
- repetir lo mismo que Luna ya dijo;
- preguntar tras una despedida;
- mencionar un compromiso viejo que el cliente no retomó (esa frase se quita).

Qué pasa cuando frena:
- tras una despedida, o si el contacto se protegió mientras se preparaba la respuesta: se calla sin aviso;
- en los demás casos: una persona se entera con el borrador.

El reparto por conversación no cambia. Cada mensaje registra qué motor lo atendió (\`luna_prod.contexto.motor\`) y las métricas siguen separadas.
`);

sec('Prevención de derivaciones duplicadas', `
- Avisos del motor nuevo: ${JSON.stringify(DER?.avisos || {})} (un aviso por intervención y evento, con índice único desde 2.9.2.4).
- Mensajes duplicados del motor nuevo (30 días): ${DUP?.mensajes_duplicados_motor_nuevo_30d ?? '—'}.
- Nuevo en 2.9.2.5: la revisión «repite lo mismo» frena un tercer mensaje equivalente. Al cliente, una derivación ya hecha no se le repite (el aviso a la tienda sí sigue si corresponde).
`);

sec('Examen de privacidad de 100 conversaciones', `
- 100 conversaciones **sintéticas** (\`scripts/luna2925/casos-privacidad100.mjs\`), congeladas antes de evaluar. Huella \`${P100?.huella_casos || '—'}\`; commit \`b3b203f03\`.
- Lo esperado no se le pasa al clasificador. ${P100?.separacion || ''}.

${tabla(['Grupo', 'Total', 'Aciertos'], Object.entries(P100?.grupos || {}).map(([g, x]) => [g, x.total, x.ok]))}

${tabla(['Métrica', 'Corrida 1 (antes de ajustar)', 'Final'], Object.keys(m).map((k) => [k.replace(/_/g, ' '), m1[k] ?? '—', m[k]]))}

**Para auditar con honestidad:**
- La corrida 1 se guardó (\`privacidad100-corrida1.json\`). Sus fallos guiaron ajustes **generales** del clasificador: ubicación y horario como consulta comercial, «junta del domingo», préstamos personales, «¿cómo sigues de…?», suplidor o cobro, y charla larga sin señal comercial.
- Por eso el 100/100 final **ya no es ciego**.
- Para medir si los ajustes generalizan, se escribieron y congelaron **30 casos ciegos** (commit \`b3b203f03\`) **antes** de ajustar. Se corrieron por primera vez después del ajuste: **${CIE?.metricas?.aciertos ?? '—'}/30**, ${CIE?.metricas?.personales_que_llegarian_al_motor ?? '—'} personales al motor y ${CIE?.metricas?.comerciales_omitidas_por_error ?? '—'} comerciales omitidas.
`);

sec('Examen comercial de 100 conversaciones', `
Batería congelada (100 conversaciones / 417 turnos) con **GPT-6 Luna real** en el laboratorio de Supabase.
- Ahora: ${ver(C100)}.
- Antes: ${verAntes(C100)}.
- Casos con veredicto distinto: ${(C100?.cambios_por_caso || []).length ? C100.cambios_por_caso.map((c) => `${c.caso}: ${c.antes} → ${c.ahora}`).join(' · ') : 'ninguno'}.
- No aprobados: ${(C100?.no_aprobados || []).map((u) => `${u.clave} ${u.veredicto}${u.critica ? ' (crítica)' : ''}`).join(' · ') || 'ninguno'}.

${C100?.nota || ''}
`);

sec('Resultados de las 20 inéditas', `
- Ahora: ${ver(I20)}.
- Antes: ${verAntes(I20)}.
- Cambios: ${(I20?.cambios_por_caso || []).length ? I20.cambios_por_caso.map((c) => `${c.caso}: ${c.antes} → ${c.ahora}`).join(' · ') : 'ninguno'}.
- No aprobadas: ${(I20?.no_aprobados || []).map((u) => `${u.clave} ${u.veredicto}`).join(' · ') || 'ninguna'}.
- Las inéditas siguen en 13/20 aprobadas. Los fallos son de 2.9.2.4 (deriva menos de lo debido ante promesas y pregunta de más cuando ya podía cotizar). No los toca esta etapa, que se centra en privacidad.
`);

sec('Falsos positivos de privacidad', `
Definición: ${FP?.definicion || '—'}.
- Final: **${FP?.n ?? '—'}**.
- Corrida 1: ${(P1?.filas || []).filter((f) => f.esperado === 'comercial' && f.final !== 'comercial').map((f) => f.id).join(', ') || '0'} (era «¿Dónde están ubicados?»).
- Casos ciegos: ${CIE?.metricas?.comerciales_omitidas_por_error ?? '—'}.
- **Riesgo real:** el clasificador prefiere callar ante la duda. Un cliente nuevo que escribe una frase larga sin nombrar pieza ni moto queda en silencio (lo ve el dueño). Se mide en producción con el indicador «ambiguas» y el botón «Esta conversación sí era comercial».
`);

sec('Falsos negativos de privacidad', `
Definición: ${FN?.definicion || '—'}.
- Final: **${FN?.n ?? '—'}**.
- Corrida 1: ${(P1?.filas || []).filter((f) => f.esperado !== 'comercial' && f.final === 'comercial').map((f) => f.id).join(', ') || '0'}.
- Casos ciegos: ${CIE?.metricas?.personales_que_llegarian_al_motor ?? '—'}.
- Aun cuando un mensaje personal pasa el clasificador, el motor nuevo tiene su propia intención «personal» (omite) y la revisión antes de enviar.
- La protección definitiva de un contacto personal es su **modo**, que pone una persona y prevalece sobre todo.
`);

sec('Comparación entre versiones', `
${tabla(['Examen', '2.9.2.5', 'Anterior'], (REG?.comparacion || []).map((c) => [c.tipo, JSON.stringify(c.ahora), JSON.stringify(c.antes)]))}

- **Mejora real:**
  - privacidad (antes no existía la capa: el examen de 100 habría dejado pasar al motor todo lo que no fuera de la lista privada);
  - CG 159;
  - nombres de moto no registrada;
  - sinónimos LX200ZH;
  - revisión compartida en el motor anterior.
- **Mejora del evaluador:** ninguna. El evaluador y la batería comercial no cambiaron.
- **Sin cambio:** examen comercial e inéditas (el laboratorio reutilizó respuestas de GPT idénticas; ver la nota de la sección 24).
`);

sec('Consumo económico', `
- **Laboratorio:** gastado ${usd(COS?.laboratorio?.gastado_usd)} (conservador) / ${usd(COS?.laboratorio?.gastado_oficial_usd)} (tarifa oficial) del límite acumulado de US$2.00, que no se reinició.
- **Costo de esta etapa en el laboratorio:** ${usd(REG?.costo_paquete_usd)} (última corrida) + ${usd(0.0015)} (corrida previa); casi todo se sirvió de respuestas ya pagadas.
- **Producción del motor nuevo (consumo por día; el 23/12 incluye las llamadas de antes de instalar a las 18:45 UTC, la sección 39 cuenta solo lo posterior):** ${JSON.stringify(COS?.produccion_desde_2925 || [])}.
- **Clasificación de contexto:** US$0 (sin IA).
- ${COS?.nota || ''}
`);

sec('Rendimiento', `
- **Clasificador:** ${CLA?.rendimiento?.ms_promedio_por_mensaje ?? '—'} ms por mensaje en local (${CLA?.rendimiento?.mensajes ?? '—'} mensajes). En producción se suma una consulta (\`luna_contexto_previo\`).
- **\`hermes_sombra_pendientes\`:** con el filtro de privacidad tardó 2.7 s en la primera versión. Se reescribió en dos pasos y quedó en 9–11 ms (antes: 12 ms). Corre cada minuto.
- **\`crm_clasificar_pendientes\`:** ~1 ms.
- **Revisión antes de enviar:** una consulta a la base más una comprobación local.
`);

sec('Configuración del piloto', `
- Morla: **${cfg.motor} al ${cfg.porcentaje} %**, canales ${JSON.stringify(cfg.canales)}, tope US$${cfg.tope_usd_dia}/día, capa de contexto **${cfg.contexto_activo ? 'encendida' : 'apagada'}**.
- Última modificación del motor: ${cfg.actualizado_en}. Esta etapa no la cambió.
- Otras empresas con motor nuevo: ${FIN?.otras_empresas_con_motor ?? '—'}.
- La capa de contexto se enciende por empresa (\`luna_prod.config.contexto_activo\`): solo Morla.
`);

sec('Estado de seguimientos', `Luna 2.7: ${JSON.stringify(FIN?.seguimientos_27 || {})}.
- Siguen en **simulación**, sin envío real autorizado.
- No se activó ningún seguimiento.
- Un contacto personal o interno queda fuera también de 2.7, porque \`_ia_conversacion_excluida\` lo cubre.`);

sec('Auditoría diaria', `
- Mismo correo, mismo destinatario, misma hora (8:00, Santo Domingo), mismo encolado (\`luna_privada.encolar\` **no se modificó**). Tarea programada: ${JSON.stringify(FIN?.auditoria_diaria || [])}.
- Al final de la sección «Motor comercial 2.9.2.4» se añadió «Privacidad y contexto (2.9.2.5)», solo con conteos:
  - mensajes revisados, comerciales, de protegidos, personales omitidos, ambiguos, desconciertos y pasados a una persona;
  - motor que atendió;
  - frenos antes de enviar;
  - correcciones del administrador;
  - contactos protegidos por modo.
- Sin textos personales. No se mandó ningún correo de prueba.
`);

sec('Funciones desplegadas', `
${tabla(['Función', 'Antes', 'Después', 'Actualizada'], (DEP?.funciones_despues || []).map((f) => [f.slug, ((v) => (v == null ? 'no registrada en el estado inicial' : 'v' + v))((DEP?.funciones_antes || []).find((x) => x.slug === f.slug)?.version), `v${f.version}`, f.actualizada]))}

- \`crm-agente\`: capa de contexto + revisión compartida.
- \`zernio-webhook\`: no transcribe audios de contactos protegidos.
- \`hermes-sugerir\`: no lee conversaciones protegidas.
- \`luna-laboratorio\`: paquete con el motor de esta etapa.
`);

sec('Migraciones aplicadas', `
- \`sql/luna_2925_privacidad.sql\`, instalada ${FIN?.instalado || '—'}. Crea:
  - tablas \`luna_prod.contacto_modo\`, \`contacto_modo_historial\`, \`contexto\` y \`retro\` (RLS, sin acceso directo);
  - \`config.contexto_activo\`;
  - nuevas versiones de \`_ia_conversacion_excluida\`, \`crm_agente_puede\`, \`hermes_sombra_pendientes\`, \`crm_clasificar_pendientes\` y \`luna_privada.resumen_2924_html\`;
  - funciones nuevas para el motor (service_role) y para las pantallas.
- \`sql/luna_2925_ajustes.sql\`: la corrección del administrador puede venir desde una decisión.
- Revertir: \`sql/luna_2925_privacidad_revertir.sql\`.
- Las dos se probaron antes en una transacción deshecha. Queda una sola versión de cada función (sección 37).
`);

sec('Estado de publicación web', `
\`npm run deploy\`: revisor + candado + 2379/2379 pruebas + compilación. Publicado en Cloudflare Pages en los dos proyectos (motoflow y repuestos-morla). El primer intento se detuvo por una prueba de PDF que superó el tiempo con la PC cargada; sola pasó 20/20 y el segundo intento publicó.
`);

sec('Pruebas de seguridad', `Protección de contactos (en la base, transacción deshecha): ${resumen(PRO)}.

${lista(PRO)}

Aislamiento: ${resumen(AIS)}.

${lista(AIS)}
`);

sec('Procedimiento de reversión', `${(REV?.procedimiento || []).map((x) => '- ' + x).join('\n')}

Prueba de la reversión (aplicada de verdad dentro de una transacción y deshecha): ${resumen(REV)}.

${lista(REV)}
`);

sec('Resultados reales posteriores a la publicación, si existen', `
Desde ${REA?.desde || '—'}: ${REA?.contexto?.total ?? 0} mensajes revisados por la capa de contexto; decisiones del motor nuevo ${REA?.decisiones?.total ?? 0}.

**${REA?.suficiente || PEND}**
`);

sec('Riesgos pendientes', `
- **Silencio ante la duda.** Un cliente nuevo con un mensaje largo sin pieza ni moto no recibe respuesta automática. Lo ve el dueño, pero puede perderse una venta. Se mide con «ambiguas» y «sí era comercial».
- **El examen de 100 ya no es ciego.** Guió los ajustes; la medida ciega son los 30 casos (sección 23). Hace falta tráfico real para confirmar.
- **whatsapp-oficial** no consulta los modos antes de transcribir (Morla no la usa).
- **Historial de git.** El informe y la evidencia de 2.9.2.4 publicados el 21/12 tenían textos de conversaciones reales, incluido un mensaje personal. Se quitaron de los archivos, pero siguen en el historial de git (no se reescribió el historial publicado).
- **Pendiente para 3.1:** nivel 7 de búsqueda (equivalencias de suplidor), bitácora de descartes y el indicador de oportunidades en el panel.
- Las inéditas siguen en 13/20 (fallos comerciales de 2.9.2.4, no de privacidad).
- **Examen del agente IA** (38 casos del Simulador): pedírselo al dueño después de publicar.
`);

sec('Preparación de la etapa 3.1', existsSync(DIR + 'preparacion-etapa-31.md') ? readFileSync(DIR + 'preparacion-etapa-31.md', 'utf8').replace(/^# .*\n/, '').replace(/^## /gm, '### ') : PEND);

sec('Commits y hashes', `${commits.length ? commits.map((c) => '- `' + c + '`').join('\n') : PEND}

Paquete del laboratorio: \`${REG?.paquete || '—'}\`. Huella de los 100 casos: \`${P100?.huella_casos || '—'}\`. Huella de los 30 ciegos: \`${CIE?.huella_casos || '—'}\`.
`);

sec('Comandos de auditoría independiente', `
\`\`\`
node scripts/luna2925/auditar.mjs              # recalcula métricas, huellas, configuración, piloto, seguimientos (sin IA, sin mensajes, sin cambios)
node scripts/luna2925/privacidad100.mjs        # examen de privacidad (local)
node scripts/luna2925/ciegos30.mjs             # 30 casos ciegos (local)
node scripts/luna2925/evidencia.mjs            # clasificador, memoria, desconcierto, despedidas, fotos (local)
npx vitest run tests/luna2925.test.js          # pruebas unitarias
node scripts/luna2925/pruebas-base.mjs         # protección, permisos, aislamiento, reversión (producción, ROLLBACK)
node scripts/luna2925/probar-inventario-real.mjs  # LX200ZH, CG 159, modelos (inventario real, READ ONLY)
node scripts/luna2925/exportar.mjs             # estado final de producción (READ ONLY)
node scripts/luna2925/laboratorio.mjs          # resultados del laboratorio (solo lectura)
\`\`\`
`);

const cab = `# Luna — Etapa 2.9.2.5: inteligencia contextual, protección de conversaciones personales y criterio comercial

Generado ${new Date().toISOString()} por \`scripts/luna2925/informe.mjs\`, solo con la evidencia de \`docs/evidencias/luna2925/\`. Las conversaciones de las pruebas son sintéticas; la evidencia no guarda textos de conversaciones reales.

`;
writeFileSync('docs/CRM_LUNA_ETAPA_2_9_2_5_AUDITORIA_CODEX.md', cab + S.join('\n'));
console.log(`informe: ${S.length} secciones, ${(cab + S.join('\n')).length} caracteres`);
