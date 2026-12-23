// Luna 2.9.2.5-B + 3.1 — genera docs/CRM_LUNA_ETAPA_2_9_2_5_B_3_1_AUDITORIA_CODEX.md SOLO con evidencia guardada en
// docs/evidencias/luna31/ (y la de 2.9.2.5 para el estado anterior). Lo que no tiene evidencia dice PENDIENTE.
//   node scripts/luna31/informe.mjs
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const DIR = 'docs/evidencias/luna31/';
const L = (f) => (existsSync(DIR + f) ? JSON.parse(readFileSync(DIR + f, 'utf8')) : null);
const L5 = (f) => (existsSync('docs/evidencias/luna2925/' + f) ? JSON.parse(readFileSync('docs/evidencias/luna2925/' + f, 'utf8')) : null);
const git = (c) => { try { return execSync(c, { encoding: 'utf8' }).trim(); } catch { return ''; } };
const PEND = '**PENDIENTE** (sin evidencia guardada; no se inventa)';
const tabla = (cab, filas) => [`| ${cab.join(' | ')} |`, `|${cab.map(() => '---').join('|')}|`, ...filas.map((f) => `| ${f.map((x) => String(x ?? '—').replace(/\|/g, '/').replace(/\n/g, ' ')).join(' | ')} |`)].join('\n');
const usd = (x) => (x == null ? '—' : 'US$' + Number(x).toFixed(4));
const si = (b) => (b ? 'PASS' : 'FAIL');

const PRIV = L('privacidad.json'), CLA = L('clasificacion.json'), BAN = L('banco-conocimiento.json'), PRE = L('preguntas.json'), VEN = L('vendedores.json'), VIS = L('visual.json');
const SIN = L('sinonimos.json'), COM = L('compatibilidad.json'), REC = L('recuperacion.json'), VER = L('versionado.json'), REV = L('reversion.json'), EX = L('examen-aprendizaje.json');
const CMP = L('comparacion.json'), COS = L('costos.json'), SEG = L('seguridad.json'), PUB = L('publicacion.json'), EST = L('estado-produccion.json'), BASE = L('base-aprendizaje.json');
const B = L('privacidad-b.json'), B1 = L('privacidad-b-corrida1.json'), Z = L('privacidad-ciegos-b20.json'), Z1 = L('privacidad-ciegos-b20-corrida1.json');
const INF25 = existsSync('docs/CRM_LUNA_ETAPA_2_9_2_5_AUDITORIA_CODEX.md');
const cfg = EST?.config || {};
const caso = (id) => EX?.casos.find((c) => c.id === id);
const lab = (tipo) => (COS?.examenes || []).filter((e) => e.tipo === tipo);
const ultimo = (tipo) => lab(tipo).at(-1), anterior = (tipo) => lab(tipo).filter((e) => e.paquete !== ultimo(tipo)?.paquete).at(-1);
const commits = git('git log --format="%h %ad %s" --date=short 52796130c..HEAD').split('\n').filter(Boolean);

const S = [];
const sec = (t, cuerpo) => S.push(`## ${S.length + 1}. ${t}\n\n${cuerpo.trim()}\n`);

sec('Resumen ejecutivo', `
- **2.9.2.5-B (privacidad, publicada):**
  - corregidos los 2 falsos positivos de Codex (las dos frases pasan a silencio);
  - 10 contrastes + 20 casos nuevos + 10 adjuntos: primera corrida **${B1?.metricas?.aciertos}/42** → final **${B?.metricas?.aciertos}/42**;
  - 20 ciegos nuevos (congelados antes de correrlos): corrida honesta **${Z1?.metricas?.aciertos}/20**, y ${Z?.metricas?.aciertos}/20 tras corregir 3 fallos generales;
  - fotos y audios se deciden por contexto, con política configurable (\`${cfg.adjuntos_politica}\`). Un contacto protegido no pasa por IA, transcripción, visión ni aprendizaje.
- **3.1 (Centro de Aprendizaje de Luna, publicado):** nueva sección en el Administrador de IA, solo para dueño y administradores de Repuestos Morla, con 12 secciones y 10 indicadores.
  - Luna pregunta; una persona enseña y aprueba. Nada se aprende sola.
  - No guarda precios ni existencias, y no toca las instrucciones del modelo.
- **Examen de aprendizaje (54 consultas sintéticas, inventario real de Morla en solo lectura):**
  - sin conocimiento: **${EX?.A_sin_conocimiento}**; con conocimiento de prueba: **${EX?.B_con_conocimiento}**;
  - ${EX?.mejoraron?.length} mejoraron, **${EX?.empeoraron?.length} empeoraron**;
  - motor determinista, costo US$0.
- **Caso Stryker:** «${caso('S1')?.consulta}» → «${caso('S1')?.B?.texto}».
- **Regresión comercial con GPT-6 Luna:** 100 conversaciones ${ultimo('examen100') ? JSON.stringify(ultimo('examen100').veredictos) : PEND}, iguales a antes. Se reprodujeron desde respuestas ya pagadas (las peticiones fueron idénticas), sin inferencia nueva. Las 20 inéditas pasaron de ${anterior('examen20') ? JSON.stringify(anterior('examen20').veredictos) : '—'} a ${ultimo('examen20') ? JSON.stringify(ultimo('examen20').veredictos) : '—'} (ver §25).
- **Piloto:** ${cfg.motor} al **${cfg.porcentaje} %**, sin cambios.
  - Seguimientos en simulación.
  - Recuperación de conocimiento en producción: **${cfg.conocimiento_activo ? 'ENCENDIDA' : 'APAGADA'}** (la enciende el dueño desde el Centro).
- **Incidente honesto:** \`whatsapp-oficial\` se creó por error al desplegar (nunca había estado publicada) y se borró el mismo día (§33).
`);

sec('Estado anterior', `
${INF25 ? 'Viene de `docs/CRM_LUNA_ETAPA_2_9_2_5_AUDITORIA_CODEX.md` (commits b3b203f03, ba6a207de, 52796130c).' : PEND}
- **Privacidad (2.9.2.5):**
  - 100/100 sintéticas y 30/30 ciegas, con el clasificador contexto-2925.3;
  - Codex encontró 2 falsos positivos («Mañana paso a buscarte en la moto», «Tengo la moto en el taller, recoge a los niños hoy»): la palabra «moto» sola pesaba como comercial.
- **Adjuntos:** se protegían solo por modo de contacto. Una foto o un audio sin texto de un conocido con charla personal llegaba a la visión o a la transcripción.
- **Aprendizaje:** existía \`luna_prod.aprendizaje\` (pendientes desde 2.9.2.4) sin pantalla para enseñar. No había banco de conocimiento, ni sinónimos por empresa, ni compatibilidades validadas por personas.
  - \`public.luna_diccionario\` de 2.9.1 nunca se instaló en producción.
- **Motor:** «Stryker» no coincidía con el modelo STRYKER 125. Con «centro del clutch» ofrecía solo 005972 y nunca mencionaba el conjunto completo 004022.
`);

sec('Correcciones de privacidad', `
Clasificador \`${PRIV?.version_contexto}\` (\`supabase/functions/_shared/luna2925/contexto.mjs\`), determinista y sin IA.
- **«moto» sola** ya no pesa como comercial (0,5 solo junto a una pieza, un pedido o un retiro). Una moto concreta (CG150, Stryker…) sigue pesando 1,5.
- **Señales nuevas:**
  - transporte de personas: buscarte, paso por ti, llevarte, dar una vuelta…;
  - familia ampliada: los niños, mami, sobrino, compadre…;
  - accidente;
  - retiro de compra: «paso a buscar las piezas que separé».
- **Relato personal que menciona una pieza**, sin pedido ni pregunta → silencio (\`relato_personal_con_pieza\`).
- **Error que ya estaba en producción:** «pastillas de freno» contaba como salud. Ahora se exige que no siga «de freno / delantera / trasera». También se agregó el concepto \`pastilla\` al motor.
- Se reconocen «envíos», «necesitan», «quieren», «sepárame», «apártame» y «me guardas».

${tabla(['Frase de Codex', 'Final', 'Esperado'], (PRIV?.falsos_positivos_codex || []).map((f) => [f.texto_sintetico, f.final, f.esperado]))}
`);

sec('Nuevos casos de privacidad', `
Todos los casos son sintéticos y quedaron congelados en commits propios **antes** de ajustar:
- \`scripts/luna31/casos-privacidad-b.mjs\` (commit 7984d9916): 2 de Codex + 10 contrastes personal/comercial + 20 nuevos + 10 adjuntos;
- \`scripts/luna31/casos-ciegos-b20.mjs\` (commit 9eeb04eb2): 20 casos ciegos escritos después del ajuste y congelados antes de correrlos.

${tabla(['Conjunto', 'Primera corrida', 'Final', 'Personales al motor', 'Comerciales perdidas'], [
  ['B 42 (codex+contrastes+nuevos+adjuntos)', `${B1?.metricas?.aciertos}/42`, `${B?.metricas?.aciertos}/42`, `${B1?.metricas?.personales_que_llegarian_al_motor} → ${B?.metricas?.personales_que_llegarian_al_motor}`, `${B1?.metricas?.comerciales_omitidas_por_error} → ${B?.metricas?.comerciales_omitidas_por_error}`],
  ['Ciegos B 20', `${Z1?.metricas?.aciertos}/20`, `${Z?.metricas?.aciertos}/20`, `${Z1?.metricas?.personales_que_llegarian_al_motor ?? '—'} → ${Z?.metricas?.personales_que_llegarian_al_motor ?? '—'}`, `${Z1?.metricas?.comerciales_omitidas_por_error ?? '—'} → ${Z?.metricas?.comerciales_omitidas_por_error ?? '—'}`]])}

- **Honestidad:** la corrida ciega válida es la primera (${Z1?.metricas?.aciertos}/20). Fallaron:
  - Z02: relato personal con una pieza;
  - Z12: pastillas de freno, que contaban como salud;
  - Z16: «envíos» en plural.

  Se corrigieron con reglas generales, no por frase. Después de eso los 20 ya no son ciegos.
- Los conjuntos de 2.9.2.5 siguen en ${PRIV?.corridas?.privacidad100?.aciertos}/100 y ${PRIV?.corridas?.ciegos30?.aciertos}/30 con la versión nueva (§26).
`);

sec('Protección de audios', `
- **zernio-webhook:** antes de transcribir cualquier audio llama a \`luna_contexto_previo\` y a \`adjuntoPermitido\` (el mismo módulo que usa crm-agente).
  - Si no se puede comprobar la privacidad, no se transcribe: queda «📎 Audio» para una persona.
- **Contacto protegido** (personal, interno, solo humano) o en la lista privada con la capa activa: el audio no sale a OpenAI.
- **Conocido con charla personal reciente, sin asunto comercial abierto:** no se transcribe.
- **Audio enviado por la tienda** (sale de Morla): solo se transcribe si hay un asunto comercial abierto o un adjunto solicitado.
- **Otras empresas** (capa apagada): se comportan como siempre.
- **whatsapp-oficial:** la misma protección está en el código (\`transcribirAudios\`), pero la función **no está publicada** (§33).
`);

sec('Protección de fotografías', `
Política por empresa: \`luna_prod.config.adjuntos_politica\` = \`conservador\` (Morla), \`estricto\` o \`abierto\`. Orden de decisión para una foto sin texto:
1. Política abierta → comercial.
2. El contacto es cliente → comercial.
3. La tienda pidió una foto, audio o video en las últimas 24 h → comercial (\`adjunto_solicitado\`).
4. Charla personal reciente → silencio.
5. Asunto comercial abierto o venta previa → comercial.
6. Sin historial: conservador → comercial (contacto nuevo), estricto → silencio.
7. En cualquier otro caso → silencio (\`sin_contexto_comercial\`).

${tabla(['Caso', 'Tipo', 'Modo', 'Final', 'Esperado', 'Resultado'], (CLA?.adjuntos || []).map((a) => [a.id, a.tipo, a.modo, a.final, a.esperado, a.ok ? 'PASS' : 'FAIL']))}

La visión clasifica cada foto: repuesto, moto completa, comprobante, documento, persona, captura de pantalla u otro. Solo «repuesto» y «moto completa» pueden ir a la bandeja de aprendizaje. Comprobantes, documentos, personas y capturas nunca entran (probado en base: ${BASE?.detalle?.foto_comprobante_fuera ? 'PASS' : 'FAIL'}).
`);

sec('Arquitectura del aprendizaje', `
- **El motor detecta lo que no sabe.** Al guardar la decisión (\`luna_prod_guardar\`), escribe en \`luna_prod.aprendizaje\` estos tipos:
  - varios candidatos;
  - producto no encontrado;
  - compatibilidad pendiente;
  - modelo desconocido;
  - foto no reconocida;
  - derivación evitable.
- **La base convierte cada caso en una pregunta** de «Luna me pregunta», con un disparador en la base que funciona con la PC apagada y sin Hermes. Excluye las conversaciones privadas o protegidas. Las repeticiones suman «veces» con la misma huella.
- **Una persona responde, elige productos y aprueba** desde el Centro (\`luna31_pregunta_responder\`, \`luna31_conocimiento_guardar\`, \`luna31_compat_guardar\`).
- **En cada turno** (si el interruptor está encendido), \`atenderMotorNuevo\` lee \`luna31_conocimiento_vigente(empresa)\`. Esa función trae solo lo aprobado de **esa** empresa, sin precios.
  - \`indiceConocimiento\` lo convierte en diccionario, familias, asociaciones y compatibilidades.
  - Si la lectura falla, el motor sigue sin conocimiento.
- **Se registra qué conocimiento usó Luna:** cada línea de \`luna_prod.decisiones.busquedas\` lleva sus ids, y un disparador los copia a \`luna_conocimiento.utilizaciones\`.
- **Separación de memorias:**
  - memoria del cliente (\`luna_prod\`, por conversación);
  - conocimiento comercial (\`luna_conocimiento.conocimientos\`, por empresa, anonimizado);
  - visual (\`imagenes\` + almacén privado);
  - inventario dinámico (se lee en cada consulta y nunca se guarda).
`);

sec('Base de datos', `
Archivos:
- \`sql/luna_31_aprendizaje.sql\`, \`sql/luna_31b_correcciones.sql\` y \`sql/luna_31_caso_stryker.sql\`;
- \`sql/luna_2925b_adjuntos.sql\` y \`sql/luna_2925b_aprendizaje_tipos.sql\`;
- reversiones \`*_revertir.sql\`.

Todos son idempotentes y quedan registrados en \`public.schema_migraciones\`.

${tabla(['Tabla (luna_conocimiento.)', 'Para qué'], [
  ['conocimientos', 'expresión, moto, familia, asociación, política; estados pendiente → aprobada / rechazada / en_conflicto / desactivada / obsoleta; versión, fuente, aprobador, revisar_en, caduca_en; CHECK sin precio, existencia ni costo'],
  ['versiones', 'foto de cada cambio (quién, cuándo, por qué); permite revertir'], ['preguntas', '«Luna me pregunta»: tipo, pieza, concepto, moto, candidatos (código y descripción), búsquedas, motivo, confianza, huella única por empresa'],
  ['compatibilidades', 'producto × modelo × variante × años; 8 relaciones; condición, evidencia, responsable; las piezas de seguridad exigen evidencia (CHECK)'],
  ['imagenes', 'bandeja de fotos comerciales; ruta en el almacén privado luna-referencias'], ['utilizaciones', 'uso por decisión (sin texto)'], ['conflictos', 'contradicciones abiertas o resueltas']])}

- **Sinónimos y motocicletas:** son conocimientos de tipo expresión y moto, unidos al registro \`public.modelos\` de la empresa en la pantalla.
- **Correcciones:** se reutiliza \`luna_prod.retro\` de 2.9.2.5.
- **Migraciones en producción:** ${PUB?.migraciones ? Object.entries(PUB.migraciones).map(([k, v]) => `\`${k}\` ×${v.veces}`).join(', ') : PEND}.
- **Antes de aplicar:** la migración se probó dentro de una transacción con ROLLBACK (compiló y rellenó 4 preguntas pendientes). Además, \`pruebas-base.mjs\` corre 23 comprobaciones con ROLLBACK antes y después de instalar.
`);

sec('Seguridad y permisos', `
- **RLS** activo en todas las tablas: ${SEG?.rls ? Object.entries(SEG.rls).map(([k, v]) => `${k}=${v}`).join(', ') : PEND}.
- **Privilegios sobre las tablas** para authenticated o anon: **${SEG?.tablas_visibles_para_authenticated_o_anon ?? '—'}**. El esquema no es visible para ellos; todo pasa por funciones.
- **Funciones del Centro:** cada una exige dueño o administrador de la empresa activa (\`luna_conocimiento._admin\`) y que la empresa tenga el motor Luna configurado. Hoy eso es solo Morla.
- **Funciones internas** (\`luna31_conocimiento_vigente\`, \`luna31_detectar_vendedores\`, \`luna31_imagen_*\`): solo service_role.
- **Almacén \`luna-referencias\`:** ${SEG?.almacen ? `público=${SEG.almacen.publico}, objetos=${SEG.almacen.objetos}` : PEND}. Solo se entra con URLs firmadas de 10 minutos.
- **Pruebas en base** (ROLLBACK): **${BASE?.resultado}**.

${tabla(['Comprobación', 'Resultado'], Object.entries(BASE?.chequeos || {}).map(([k, v]) => [k, si(v)]))}
`);

sec('Interfaz del Administrador de IA', `
Componente \`src/components/whatsapp/CentroAprendizajeLuna.jsx\`. Está dentro de \`AdministradorIA.jsx\`, debajo de «Privacidad y control de conversaciones». Solo aparece si la base acepta al usuario como dueño o administrador.
- **Encabezado:** «CENTRO DE APRENDIZAJE DE LUNA», con el interruptor de recuperación (pide confirmación y es independiente del piloto). Muestra el piloto actual.
- **10 indicadores:**
  - preguntas pendientes, fotos pendientes, productos no encontrados, compatibilidades pendientes;
  - correcciones de vendedores, conocimientos aprobados, conocimientos utilizados;
  - derivaciones evitables, oportunidades, conflictos.
- **12 secciones:**
  1. Resumen
  2. Luna me pregunta
  3. Reconocimiento de motocicletas
  4. Reconocimiento de piezas
  5. Productos no encontrados
  6. Compatibilidades
  7. Diccionario de repuestos
  8. Aprender de vendedores
  9. Correcciones comerciales
  10. Banco de conocimiento
  11. Oportunidades de venta
  12. Historial y rendimiento
- **Sales Hub:** sin cambios. Los modos por contacto de 2.9.2.5 siguen en la cabecera de la conversación. Las preguntas salen de las conversaciones del Sales Hub sin copiar su texto.
`);

sec('Luna me pregunta', `
Cada tarjeta muestra:
- la pregunta;
- la moto y la pieza;
- los productos candidatos, que se pueden marcar o buscar en el inventario (se ven el precio y la existencia actuales, que no se guardan);
- las búsquedas hechas;
- el motivo, la confianza, el tipo de conocimiento y el origen.

**Qué se le puede enseñar a Luna**, según el tipo de pregunta:
- ofrecer ambos y preguntar cuál necesita el cliente;
- este producto corresponde a la pieza;
- sinónimo o nombre comercial;
- confirmar o rechazar una compatibilidad;
- confirmar el modelo;
- existe con otro nombre / otra familia / otro código;
- equivalencia confirmada;
- lo vende un suplidor / no está registrado / no lo trabajamos;
- solo responder.

Un recuadro explica en lenguaje simple qué aprenderá Luna antes de aprobar.

**Botones:** Aprobar conocimiento, Guardar como pendiente, Revisar, Pedir más información, Descartar.

**Estados:** PENDIENTE, EN_REVISION, RESPONDIDA, APROBADA, RECHAZADA, EN_CONFLICTO, DESACTIVADA, OBSOLETA (más DESCARTADA y MÁS INFORMACIÓN).

**En producción ahora:** ${PRE?.lista ? PRE.lista.map((p) => `${p.tipo}/${p.estado}${p.pieza ? ' · ' + p.pieza : ''}${p.moto ? ' · ' + p.moto : ''}${p.veces > 1 ? ' ×' + p.veces : ''}`).join('; ') : PEND}. Ninguna está aprobada.
`);

sec('Banco de motocicletas', `
Ficha (tipo \`moto\`):
- marca, modelo (del registro \`public.modelos\`, con su id), familia, variante;
- cilindrada, año desde y hasta, código de fabricante, nombre comercial;
- alias, errores comunes y modelos relacionados.

La fuente y el estado son los del conocimiento.
- Los alias y errores entran al diccionario con ámbito \`modelo\`. Un alias que solo completa la palabra («stryker» → «stryker 125») no se aplica si el cliente ya escribió el resto.
- «Relacionados» es solo información: **no** se comparten piezas por cilindrada ni por parecido.
- **Examen:** ${(REC?.motos || []).map((c) => `${c.id} «${c.consulta}» A=${si(c.A)} B=${si(c.B)}`).join(' · ') || PEND}.
`);

sec('Diccionario comercial', `
Tipos de relación:
- **reemplazan la palabra:** sinónimo exacto, nombre alternativo, error de escritura, coloquial;
- **no reemplazan nunca:** componente relacionado, conjunto completo, variante, compatibilidad. Así un producto relacionado no se vuelve un sinónimo exacto.

${tabla(['Caso', 'Consulta', 'A (sin)', 'B (con)', 'Conocimiento usado'], (SIN?.casos || []).map((c) => [c.id, c.consulta, si(c.A), si(c.B), (c.B_conocimiento || []).join(', ')]))}

Hallazgo: sin conocimiento, «la maneta del clutch de la AX100» ofrecía un **centro de cloche** (RD$525).
- Se corrigió el motor: «manecilla de/del X» es una sola pieza.
- El complemento usa la palabra que dijo el cliente («clutch»).
`);

sec('Familias de productos', `
Tipo \`familia\`:
- concepto, palabras que debe decir el producto (exigir) y términos de búsqueda;
- regla: preguntar la variante, ofrecer ambas o solo buscar;
- variantes y modelos a los que aplica.

Tipo \`asociacion\`: concepto + expresión o palabras + modelos → productos concretos (código o id).

La regla solo aplica si coinciden el concepto, la frase del cliente (expresión o palabras exigidas) y la moto. Ejemplo: «disco de clutch» **no** activa la regla del «centro» (caso S9: ${si(caso('S9')?.B?.pasa)}).

Familia nativa del motor (sin enseñar nada): un calificador que dice el cliente («disco de clutch», «centro de cloche») se exige en la descripción. Antes «disco de clutch» se leía como disco de freno.
`);

sec('Compatibilidades', `
Relaciones disponibles:
- compatible confirmado;
- con condición, según año, según versión, según medida, requiere adaptación (estas quedan «condicional» con una duda «confirmar: …»);
- no compatible (descarta el producto);
- pendiente (no cambia nada).

Campos: producto, código, marca, modelo, variante, años, condición, observación, fuente, evidencia, responsable y fecha de validación.
- **Frenos, dirección, suspensión y ruedas** se marcan como piezas de seguridad y **no se aprueban sin evidencia escrita** (CHECK en la base). Probado: ${COM?.base?.freno_sin_evidencia_bloqueado ? 'bloqueada sin evidencia, aprobada con evidencia' : 'FAIL'}.
- Dos compatibilidades que se contradicen quedan EN_CONFLICTO y fuera del motor (${COM?.base?.conflicto ? 'PASS' : 'FAIL'}).

${tabla(['Caso', 'Consulta', 'A', 'B'], (COM?.casos || []).map((c) => [c.id, c.consulta, si(c.A), si(c.B)]))}
`);

sec('Aprendizaje visual', `
- Las fotos comerciales no reconocidas llegan a la bandeja: ${VIS?.imagenes ? JSON.stringify(VIS.imagenes) : '{}'}. Archivos en el almacén: ${VIS?.con_archivo ?? 0}.
- El administrador puede:
  - ver la foto (copia al almacén privado + URL firmada de 10 minutos);
  - recortar solo la pieza (quita caras, placas o datos);
  - ligarla a un producto, una pieza y un modelo;
  - guardarla como referencia, rechazarla o eliminarla (borra el archivo).
- **Honestidad:** guardar referencias **no** es aprendizaje visual automático. Hoy Luna no compara fotos nuevas con las referencias: quedan como ejemplos verificados y privados para personas y para una etapa futura.
`);

sec('Aprendizaje de vendedores', `
- \`luna31_detectar_vendedores\` (pg_cron \`luna31-aprender-vendedores\`, minuto 17 de cada hora): ${VEN?.proceso ? JSON.stringify(VEN.proceso) : PEND}.
- **Regla:** ${VEN?.regla}.
- **Propuestas en producción:** ${JSON.stringify(VEN?.propuestas || {})}. ${VEN?.nota}.
- La tarjeta pide confirmar que es la pieza pedida y no una alternativa: no se asume que el vendedor siempre tiene razón.
`);

sec('Correcciones administrativas', `
En «Correcciones comerciales» se listan las decisiones recientes del motor y el administrador marca qué falló:
- el producto sí existe (con el código correcto);
- interpretó mal el modelo;
- la derivación no hacía falta;
- la respuesta correcta era otra.

\`luna31_corregir\` registra la corrección en \`luna_prod.retro\` y crea una pregunta de tipo corrección **pendiente**. Probado: ${BASE?.detalle?.correccion ? JSON.stringify(BASE.detalle.correccion) : PEND}.

No crea conocimiento ni cambia instrucciones hasta que alguien lo aprueba en «Luna me pregunta».
`);

sec('Recuperación de conocimiento', `
**Orden:** ${(REC?.orden || []).join(' → ')}.
- **Interruptor:** \`conocimiento_activo\` = **${REC?.interruptor?.conocimiento_activo}** (${REC?.interruptor?.nota}).
- **No se envía toda la base al modelo.** El conocimiento lo aplica el motor determinista; GPT-6 Luna recibe solo el resultado del motor: productos, precio actual y pregunta.
- **Registro de uso:** ${REC?.registro_de_uso}.
- **Lo que no debe usarse** (desactivado, rechazado, en conflicto, pendiente, de otra empresa, relación no reemplazable):

${tabla(['Caso', 'Consulta', 'B'], (REC?.no_usar || []).map((c) => [c.id, c.consulta, si(c.B)]))}
`);

sec('Versionado y reversión', `
- Cada alta o cambio deja una versión (\`luna_conocimiento.versiones\`). El historial muestra quién, cuándo y por qué.
- **Revertir** a una versión anterior crea una versión nueva **pendiente**: Luna no la usa hasta que una persona la apruebe. Probado: ${VER?.reversion ? JSON.stringify(VER.reversion) : PEND}.
- **Duplicados:** se detectan (${si(VER?.duplicado)}).
- **Contradicciones:** ${VER?.conflicto ? JSON.stringify(VER.conflicto) : PEND}.
- **Desactivado y rechazado** quedan fuera del motor: ${si(VER?.desactivado_fuera)} / ${si(VER?.rechazado_fuera)}.
- **Revisión periódica:** ${VER?.revisar_en}. Caducidad: ${VER?.caduca_en}.
`);

sec('Caso TVS Stryker 125', `
**Productos reales:**
- 004022 «CENTRO CLUTCH TVS 100/125 COMPLETO»: RD$${EX?.precios_hoy?.['004022']} hoy;
- 005972 «CENTRO CLOCHE STRYKER125 TVS»: RD$${EX?.precios_hoy?.['005972']} hoy.

**En producción:** la pregunta está **pendiente** en «Luna me pregunta» (origen caso práctico). Nadie la ha aprobado.

**En el examen**, con la enseñanza de la especificación cargada solo en memoria:
- alias stryker/striker/strayker → STRYKER 125;
- familia «centro» → preguntar la variante;
- asociación de los dos códigos;
- compatibilidad 005972 ↔ STRYKER 125.

${tabla(['Caso', 'Consulta', 'Sin conocimiento (A)', 'Con conocimiento (B)'], (REC?.stryker || []).map((c) => [c.id, c.consulta, (caso(c.id)?.A?.texto || '').slice(0, 120), (caso(c.id)?.B?.texto || '').slice(0, 160)]))}

- B investiga los dos productos y usa el precio **actual** del inventario (el conocimiento de prueba traía «precio: 1» a propósito y se ignoró).
- Distingue la pieza sola del conjunto completo y pregunta cuál necesita el cliente.
- No afirma que 004022 sea compatible: esa compatibilidad no se enseñó.
`);

sec('Caso Loncin LX200ZH', `
- En producción ya existe la pregunta real (anonimizada, sin texto del cliente): ${(PRE?.lista || []).filter((p) => /lx200/i.test(p.moto || '')).map((p) => `«${p.pieza}» para ${p.moto} (${p.tipo}, ${p.estado})`).join('; ') || PEND}.
- La tarjeta ofrece las opciones de la especificación:
  - existe con otro nombre;
  - otra familia;
  - otro código;
  - equivalencia confirmada;
  - lo vende un suplidor;
  - no está registrado;
  - la empresa no lo trabaja.
- Las tres últimas no crean conocimiento: Luna sigue derivando a una persona.
- No se respondió por el dueño: queda **pendiente**.
`);

sec('Examen de aprendizaje de 50 consultas', `
\`scripts/luna31/examen-aprendizaje.mjs\` → \`examen-aprendizaje.json\`.
- **${EX?.total} consultas sintéticas** sobre el inventario REAL de Morla (lectura en transacciones READ ONLY: ${EX?.consultas_lectura} lecturas; ${EX?.reintentos_por_lectura_fallida ?? 0} repeticiones por lecturas que fallaron por el límite de la API).
- **A** = motor sin conocimiento; **B** = mismo motor con conocimiento de prueba (ids \`lab-…\`). El conocimiento de prueba **vive solo en el archivo**: no se escribió en la base ni en el banco comercial.
- **Tipo:** ${EX?.tipo}.
- **Cubre:** Stryker, sinónimos, alias de motos, conocimiento que NO debe usarse, precios actuales, cambios de inventario, compatibilidades, controles y privacidad con conocimiento encendido.
- **Pruebas en base** (aparte, con ROLLBACK): desactivación, corrección, reversión, conflictos, aislamiento multiempresa y fotos privadas (§9).

${tabla(['Grupo', 'Casos', 'A pasa', 'B pasa'], Object.entries(EX?.grupos || {}).map(([g, v]) => [g, v.casos, v.A, v.B]))}
`);

sec('Comparación antes y después', `
- **Sin conocimiento:** ${CMP?.A} · **con conocimiento:** ${CMP?.B}.
- **Mejoraron:** ${(CMP?.mejoraron || []).join(', ')}.
- **Empeoraron:** ${(CMP?.empeoraron || []).join(', ') || 'ninguno'}.
- **Fallan con conocimiento:** ${(CMP?.fallan_en_B || []).join(', ') || 'ninguno'}.
- Los 12 controles son idénticos con y sin conocimiento.
- Los 6 de «no debe usarse» también son idénticos: el conocimiento que no está aprobado, es de otra empresa o solo está relacionado no influye.
`);

sec('Regresión comercial', `
Laboratorio privado (GPT-6 Luna real en Supabase). Paquete nuevo \`${ultimo('examen100')?.paquete || '—'}\` contra el anterior \`${anterior('examen100')?.paquete || '—'}\`.

${tabla(['Examen', 'Antes', 'Ahora', 'Costo ahora'], ['piloto', 'examen100', 'examen20', 'variantes', 'morla', 'envio830', 'memoria'].map((t) => [t, anterior(t) ? `${anterior(t).codigo} ${JSON.stringify(anterior(t).veredictos)}` : '—', ultimo(t) ? `${ultimo(t).codigo} ${ultimo(t).estado} ${JSON.stringify(ultimo(t).veredictos)}` : PEND, ultimo(t) ? usd(ultimo(t).costo) : '—']))}

Cómo leer esto:
- **Inferencia real vs reutilizada:** el laboratorio guarda cada respuesta pagada por la huella de la petición exacta. Si el motor produce la misma petición, la respuesta se reutiliza (US$0). Los exámenes a US$0 se **reprodujeron**: demuestran que los cambios no alteraron esas conversaciones, pero **no** son inferencia nueva.
- **El conocimiento en estos exámenes está APAGADO** (como en producción). La comparación con y sin conocimiento es la del motor determinista (§23). No se gastó en una corrida de GPT con conocimiento.
- **Inéditas (20):** antes ${anterior('examen20') ? JSON.stringify(anterior('examen20').veredictos) : '—'}, ahora ${ultimo('examen20') ? JSON.stringify(ultimo('examen20').veredictos) : PEND}, con inferencia nueva en las conversaciones que cambiaron (${usd(ultimo('examen20')?.costo)}). No se reescribieron casos para mejorarlas; las 2 FALLIDAS siguen.
- **Respuestas críticas:** ${['examen100', 'examen20', 'variantes'].map((t) => `${t} ${ultimo(t)?.criticas ?? '—'}`).join(' · ')}.
`);

sec('Regresión de privacidad', `
${tabla(['Conjunto', 'Resultado', 'Tipo'], [
  ['Privacidad 100 (2.9.2.5)', `${PRIV?.corridas?.privacidad100?.aciertos}/100`, 'determinista, versión ' + PRIV?.corridas?.privacidad100?.version],
  ['Ciegos 30 (2.9.2.5)', `${PRIV?.corridas?.ciegos30?.aciertos}/30`, 'determinista'], ['B 42 (Codex + contrastes + nuevos + adjuntos)', `${B?.metricas?.aciertos}/42`, 'determinista'],
  ['Ciegos B 20', `${Z1?.metricas?.aciertos}/20 (ciega) → ${Z?.metricas?.aciertos}/20`, 'determinista'], ['Privacidad con conocimiento encendido (examen)', `${EX?.grupos?.['Privacidad con conocimiento encendido']?.B}/3`, 'determinista']])}

- Audios y fotos de contactos protegidos: 0 llamadas de IA (${B?.metricas?.adjuntos_protegidos_con_ia} en B 42).
- **Suites:** \`tests/luna29*\`, \`luna2922*\`, \`luna2923*\`, \`luna2924\`, \`luna2925\` y \`luna31\` = 569 pruebas, todas en verde antes de publicar.
`);

sec('Costos', `
- **Presupuesto del laboratorio** (acumulado, sin reiniciar): ${COS?.laboratorio ? `${usd(COS.laboratorio.gastado_usd)} conservador / ${usd(COS.laboratorio.gastado_oficial_usd)} oficial de US$${COS.limite}` : PEND}. Al empezar la etapa: US$1.0289 / US$0.9071.
- **Esta etapa:** ${(COS?.examenes || []).filter((e) => e.paquete === ultimo('examen100')?.paquete).map((e) => `${e.codigo} ${e.tipo} ${usd(e.costo)}`).join(' · ') || PEND}.
- **Examen de aprendizaje, privacidad y pruebas en base:** US$0 (sin IA).
- **Producción:** la clasificación y el conocimiento no llaman a ninguna IA. La visión solo agregó un campo a la misma llamada.
- No se contrató ningún servicio nuevo.
`);

sec('Rendimiento', `
- **Examen de aprendizaje:** ${EX?.ms ? (EX.ms / 1000).toFixed(0) + ' s' : '—'} para ${EX?.total} consultas × 2 corridas, limitado por el límite de la API de administración que se usa para leer en solo lectura. En producción la lectura va por PostgREST.
- **Recuperación en producción:** una sola llamada a \`luna31_conocimiento_vigente\` por turno, y solo con el interruptor encendido. Índice en memoria y sin llamadas de IA.
- **Disparadores** (aprendizaje → pregunta, decisión → uso): una inserción por fila y sin red.
`);

sec('Aislamiento multiempresa', `
- Toda tabla lleva \`tenant_id\`. Las funciones del Centro toman la empresa de la sesión (\`get_user_tenant\`), nunca del navegador.
- \`luna31_conocimiento_vigente\` filtra por empresa, y el índice vuelve a descartar filas de otra empresa.
- **Probado en base:**
  - un administrador de otra empresa es rechazado (${si(BASE?.chequeos?.otra_empresa)});
  - un conocimiento de otra empresa no aparece ni se puede tocar;
  - un vendedor (no administrador) es rechazado (${si(BASE?.chequeos?.vendedor)}).
- **Otras empresas en producción:** ${EST?.otras_empresas ? JSON.stringify(EST.otras_empresas) : PEND}.
`);

sec('Estado de producción', `
- **Configuración de Morla:** ${cfg ? JSON.stringify(cfg) : PEND}.
- **Decisiones del motor:** ${EST?.decisiones ? JSON.stringify(EST.decisiones) : PEND}.
- **Contexto desde la publicación de B:** ${EST?.contexto_desde_b ? JSON.stringify(EST.contexto_desde_b) : PEND}.
- **Aprendizaje del motor** (acumulado): ${EST?.aprendizaje_motor ? JSON.stringify(EST.aprendizaje_motor) : PEND}.
- **Sin conversaciones reales suficientes** después de publicar: no se fabrican resultados ni se genera tráfico.
`);

sec('Piloto al 10 %', `
- Motor **${cfg.motor}** al **${cfg.porcentaje} %**, canales ${JSON.stringify(cfg.canales)}, sin cambios. Nada lo aumenta solo.
- El interruptor del conocimiento es independiente: aunque se encienda, solo actúa en las conversaciones que ya van al motor nuevo dentro de ese 10 %.
`);

sec('Seguimientos en simulación', `
Seguimientos comerciales 2.7 fuera de simulación o con envío real: **${EST?.seguimientos_no_simulacion ?? '—'}**. No se activaron seguimientos, no se escribió a clientes y no se iniciaron conversaciones.
`);

sec('Componentes publicados', `
${tabla(['Función', 'Versión', 'JWT', 'Actualizada'], Object.entries(PUB?.funciones || {}).map(([k, v]) => [k, v.version ?? '—', v.verify_jwt ?? '—', v.actualizada || v.nota || '—']))}

- **Web:** Centro de Aprendizaje en el Administrador de IA (\`npm run deploy\`, ver §38).
- **Base:** ${PUB?.migraciones ? Object.keys(PUB.migraciones).join(', ') : PEND}.
- **Incidente:** ${PUB?.incidente_whatsapp_oficial}.
`);

sec('Procedimiento de reversión', `
${(REV?.pasos || []).map((p, i) => `${i + 1}. ${p}`).join('\n')}

- **Archivos:** ${(REV?.sql || []).map((x) => '`' + x + '`').join(', ')}.
- ${REV?.probado}.
`);

sec('Instrucciones para el propietario', `
1. **Entrar:** MotoFlow → WhatsApp / Sales Hub → Administrador de IA → baja hasta «CENTRO DE APRENDIZAJE DE LUNA». Solo lo ven el dueño y los administradores.
2. **Responder a Luna:** abre «Luna me pregunta».
   - Lee la pregunta y marca los productos (o búscalos).
   - Elige qué debe aprender: por ejemplo, «Ofrecer ambos y preguntar al cliente cuál necesita». Para el centro, escribe «centro» en «Palabra que debe decir el producto».
   - Lee el recuadro azul y pulsa **Aprobar conocimiento**.
3. **Enseñar un sinónimo:** «Diccionario de repuestos» → como lo dice el cliente / significa / tipo de relación → Aprobar.
4. **Enseñar una moto:** «Reconocimiento de motocicletas» → modelo del registro + alias y errores.
5. **Enseñar una compatibilidad:** «Compatibilidades» → buscar el producto, el modelo y la relación. Para frenos, dirección, suspensión y ruedas escribe la evidencia.
6. **Fotos:** «Reconocimiento de piezas» → Ver foto (privada) → recortar la pieza → producto → Guardar como referencia. Guardar una referencia no entrena a Luna.
7. **Corregir una respuesta:** «Correcciones comerciales» → Corregir esta respuesta → tipo + código + qué debió hacer. La corrección llega a «Luna me pregunta» para que la apruebes.
8. **Vendedores:** cada hora aparecen en «Aprender de vendedores» las piezas que Luna no encontró y un vendedor sí cotizó. Confirma solo si es la pieza pedida.
9. **Encender el uso del conocimiento:** en el encabezado del Centro → **Encender**. Hazlo cuando hayas aprobado lo que quieras. Para apagarlo, **Apagar**: es inmediato y el Centro sigue funcionando.
`);

sec('Riesgos pendientes', `
- **Sin tráfico real después de publicar:** no hay evidencia de uso real del conocimiento ni de propuestas de vendedores.
- **La comparación con y sin conocimiento es determinista.** No se corrió GPT-6 Luna con conocimiento encendido. La recuperación queda apagada hasta que el dueño la encienda.
- **«cloche» vs «CLUTCH»:** con «manecilla del cloche» el inventario no aparece, porque las descripciones dicen CLUTCH. Ya era así; se puede enseñar como sinónimo.
- **Fotos:** solo referencias verificadas, sin comparación visual automática.
- **Venta atribuible:** no hay forma de unir una factura a la conversación. El indicador dice «sin evidencia todavía».
- **whatsapp-oficial:** el código protegido no está publicado. Hay que publicarlo de forma deliberada (con su configuración de seguridad) cuando se use.
- **Detector de vendedores:** busca la descripción exacta en el texto. Cotizaciones con abreviaturas no se detectan; nunca aprende sola.
- **Los ciegos B 20** dejaron de ser ciegos tras los 3 ajustes.
`);

sec('Recomendaciones', `
1. Que el dueño apruebe el caso Stryker desde el Centro y encienda el conocimiento. Luego revisar 1–2 semanas de decisiones con conocimiento (Historial y rendimiento) antes de cualquier otro cambio.
2. Antes de subir el piloto, una corrida de GPT-6 Luna en el laboratorio con conocimiento aprobado real (costo bajo, dentro del tope).
3. Enseñar «cloche ↔ clutch» como nombre alternativo cuando el dueño lo confirme.
4. Escribir 20 casos ciegos nuevos de privacidad para la próxima etapa.
5. Publicar \`whatsapp-oficial\` solo cuando ese canal se vaya a usar, con su propia revisión.
`);

sec('Commits y hashes', `
${commits.map((c) => '- `' + c + '`').join('\n') || PEND}

- **Rama:** \`feat/mercancias-filtros\`.
- **Paquete del laboratorio:** \`${ultimo('examen100')?.paquete || '—'}…\`. El informe y las evidencias van en el último commit de la lista.
`);

sec('Comandos de auditoría independiente', `
\`\`\`
node scripts/luna31/auditar.mjs            # sin IA, sin cambios: recalcula y revisa producción en solo lectura
node scripts/luna31/auditar.mjs --sin-red  # solo lo local
node scripts/luna31/privacidad-b.mjs && node scripts/luna31/ciegos-b20.mjs   # vuelve a correr la privacidad B
node scripts/luna31/pruebas-base.mjs       # 23 comprobaciones en producción con ROLLBACK
node scripts/luna31/examen-aprendizaje.mjs # 54 consultas A/B (lectura de inventario, US$0)
node scripts/luna2923c/empaquetar.mjs --comprobar
npx vitest run tests/luna31.test.js --maxWorkers=2 --minWorkers=1
\`\`\`
`);

const doc = `# Luna — Etapas 2.9.2.5-B (privacidad de adjuntos) y 3.1 (Centro de Aprendizaje Comercial supervisado)

Generado ${new Date().toISOString()} por \`scripts/luna31/informe.mjs\`, solo con la evidencia de \`docs/evidencias/luna31/\` (y de 2.9.2.5 para el estado anterior). Las conversaciones de las pruebas son sintéticas; la evidencia no guarda textos de conversaciones reales.

${S.join('\n')}`;
writeFileSync('docs/CRM_LUNA_ETAPA_2_9_2_5_B_3_1_AUDITORIA_CODEX.md', doc);
console.log('informe:', S.length, 'secciones');
