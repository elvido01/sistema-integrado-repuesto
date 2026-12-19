# Luna 2.9.2.3-C — Laboratorio privado en Supabase: arquitectura, despliegue y reversión

19/12/2026 · **Desplegado y examen ejecutado con autorización del propietario.** Resultado: 76/100, no alcanza la meta. Ver [el informe](CRM_LUNA_ETAPA_2_9_2_3_C_AUDITORIA_CODEX.md). Lo que sigue es el plan tal como se preparó.

El informe de auditoría (`CRM_LUNA_ETAPA_2_9_2_3_C_AUDITORIA_CODEX.md`) se escribe con los resultados reales, después de correr el examen.

## Por qué una función nueva

| Opción | Decisión | Motivo |
|---|---|---|
| A. Reutilizar `crm-agente` (`simular`) o `hermes-sugerir` (`simulacion`) | No | Corren el motor publicado, no el 2.9.2.x. Reciben solo 12 mensajes, cambian a Gemini si OpenAI falla y no informan el consumo |
| B. Adaptador sobre esas funciones | No | Obliga a redesplegar funciones que atienden clientes |
| **C. Función independiente** | **Sí** | No toca nada de producción. Contiene el motor 2.9.2.x, los casos y el evaluador congelados |

## Cómo funciona

```
Administrador o PC ──► luna_lab.crear_examen ──► pg_cron (cada minuto, solo con un examen activo)
                                                    │ boleto de un solo uso (pg_net)
                                                    ▼
                                        función luna-laboratorio ──► api.openai.com (gpt-6-luna)
                                                    │ reserva ► llama ► cobra
                                                    ▼
                                        esquema luna_lab (casos, libro de costos, memoria simulada)
```

- **Sin la PC.** Corre por lotes de hasta 85 segundos que se encadenan solos. Al terminar, el despachador se borra.
- **No se paga dos veces.** Cada respuesta pagada queda guardada por la huella de su petición. Si una ejecución muere, la siguiente repite la conversación con lo guardado, a US$0.
- **Presupuesto en la base.** Antes de cada llamada se reserva su costo máximo con la fila bloqueada. Si no cabe en US$2.00, no sale. Un resultado incierto se carga completo. Reanudar no reinicia el contador.
- **La cadena se frena sola.** Verificación del modelo → piloto de 5 → 100 → envío de las 8:30 → Morla → memoria. Sin piloto aprobado con ese mismo código, el de 100 no arranca. Un error comercial crítico lo detiene.
- **Una caída no se califica.** Si falla OpenAI, la red o la base, la conversación se repite; no se guarda como «derivar».

## Seguridad

| Riesgo | Control |
|---|---|
| Que alguien llame a la función | Exige un boleto de 256 bits de un solo uso (la base guarda solo su hash) o la sesión de un administrador de Morla. Lo demás recibe 401 o 403 |
| Que se use como proxy de OpenAI | No acepta modelo, instrucciones, direcciones ni herramientas desde fuera |
| Que escriba o envíe algo | La red de la función está cerrada: solo el chat de OpenAI, la ficha del modelo y las funciones `luna_lab_*` |
| Que cambie el inventario | Se lee en una transacción de solo lectura: PostgreSQL rechaza cualquier escritura |
| Que se vea la clave de OpenAI | La lee la función en el servidor. No se imprime, no se guarda y no se devuelve |
| Que se mezclen empresas | La empresa la pone la base. Las tablas no las puede leer ningún rol de la API |

Límite: la función comparte la cuenta de OpenAI con producción. Hace como mucho dos llamadas a la vez para no competir con los clientes.

## Qué se publicaría

| Componente | Qué es |
|---|---|
| `sql/luna_lab_2923c.sql` | Esquema `luna_lab` (7 tablas) y 13 funciones `public.luna_lab_*`. Sin llaves, columnas ni triggers en tablas comerciales |
| `supabase/functions/luna-laboratorio` | Función nueva, con `--no-verify-jwt`: valida el acceso adentro |

No cambia ninguna función existente, secreto, pantalla, `dist/`, tarea programada, precio ni existencia. No se sube nada a GitHub.

## Pasos

1. `node scripts/correr-sql.mjs sql/luna_lab_2923c.sql`
2. `node scripts/desplegar-funcion.mjs luna-laboratorio`
3. `node scripts/luna2923c/nube.mjs --verificar-produccion` (solo lectura) y tres llamadas sin credenciales, que deben dar 401.
4. `node scripts/luna2923c/nube.mjs --lanzar --autorizo-pago`
5. `node scripts/luna2923c/nube.mjs --estado` y, al terminar, `--exportar`.
6. `node scripts/luna2923c/auditar.mjs`

Gasto estimado de la cadena completa: unos US$0.50. Tope: US$2.00. Si el piloto falla, se corrige y se vuelve a desplegar **solo** `luna-laboratorio`.

## Reversión

```
node scripts/luna2923c/nube.mjs --exportar
node scripts/correr-sql.mjs sql/luna_lab_2923c_revertir.sql
supabase functions delete luna-laboratorio --project-ref zdvxowpuklbypweyqqki
```

Para frenar sin borrar: `node scripts/luna2923c/nube.mjs --pausar EX-000N`. La reversión completa se probó en PostgreSQL 17: no deja nada del laboratorio, las tablas comerciales quedan iguales y se puede volver a instalar.

## Pruebas locales

Con PostgreSQL 17 real y OpenAI **simulado**. Miden la maquinaria, no a GPT-6 Luna.

| Prueba | Archivo de evidencia |
|---|---|
| Base: permisos, RLS, empresas, 80 reservas simultáneas, estados, abandono, reversión | `pruebas-base.json` |
| Cadena completa: 100 conversaciones, 417 turnos | `pruebas-funcion-cadena.json` |
| Fallos: 401, 429, 503, corte de red, otro modelo, muerte a mitad, presupuesto agotado, pausa, inyección | `pruebas-funcion-fallos.json` |

La revisión de código encontró 16 problemas; los 16 están corregidos y con prueba o comprobación. Los que podían falsear el examen:

- Una caída de OpenAI se guardaba como si Luna hubiera decidido derivar.
- Reanudar con código nuevo borraba resultados ya pagados.
- «Soy de Santiago» contaba como nombre y daba los datos de envío por completos.

Además, al preparar el examen aparecieron dos defectos del motor, también corregidos: la evidencia de compromisos llegaba cortada al modelo y los identificadores de compromisos podían repetirse entre instancias.

## Pantalla

`src/components/whatsapp/LaboratorioLuna.jsx`, dentro del Administrador de IA. Solo existe con `npx vite --mode laboratorio`; la compilación normal no genera ese archivo. No está publicada.
