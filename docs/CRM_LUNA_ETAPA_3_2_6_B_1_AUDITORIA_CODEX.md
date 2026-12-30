# CRM Luna — Etapa 3.2.6-B.1: administrador vigente y reversión por empresa

30/12/2026 · rama `feat/mercancias-filtros` · base `60e081d4f` (3.2.6-B)

Etiquetas: **[I]** implementado · **[L]** probado localmente · **[P]** verificado en producción, solo lectura · **[Pub]** pendiente de publicación · **[Aut]** pendiente de autorización.

## 1. Resumen ejecutivo

| Fallo | Corrección | Estado |
|---|---|---|
| Un administrador suspendido con sesión abierta podía manejar los pilotos | Las cinco funciones administrativas de 3.2.6 revisan cuenta, membresía y rol en cada llamada | [I][L] |
| La reversión funcional afectaba a todas las empresas | `luna_prod_canal_revertir` revierte un canal de la empresa activa. La global quedó aparte y protegida | [I][L] |

B01–B10: **72/72**. Nada publicado, desplegado ni migrado. OpenAI: US$0.00. El candado sigue bloqueando.

**Decisiones que conviene confirmar:**

1. **La regla nueva quita acceso administrativo a una persona de Morla** en las funciones de 3.2.6 [P]. Su perfil dice vendedor, pero su fila de empresa todavía dice administrador (sección 4). Si debe serlo, hay que corregir su rol en la pantalla de Usuarios.
2. **El mismo fallo sigue abierto en las funciones de WhatsApp que ya están en producción** (sección 22, R1). No se tocaron por la restricción de alcance.

## 2. Archivos modificados

| Archivo | Cambio |
|---|---|
| `sql/luna_326_canales.sql` | `_luna326_rol`, `_luna326_admin`, `luna_prod_canal_revertir`; `luna_prod_canal_cambiar` reforzada |
| `sql/luna_326a_cierre.sql` | La bandeja y los videos usan la misma validación |
| `sql/luna_326b_cierre_sombra.sql` | Comparación reforzada; una evaluación a medias no se guarda si apagaron el canal |
| `sql/luna_326b_cierre_revertir_plataforma.sql` | Antes `…_revertir_funcional.sql`. Global, con protecciones |
| `sql/luna_326b_cierre_emergencia.sql`, `…_retiro_estructural.sql`, `luna_326_canales_revertir.sql`, `luna_326a_cierre_revertir.sql` | Solo comentarios y mensajes |
| `scripts/luna326b1/probar326b1.mjs` | **Nuevo.** B01–B10 |
| `scripts/luna326*/` | Datos ficticios con membresía, y autorización para la global |

No cambió nada en `supabase/`, `src/` ni `dist/`.

## 3. Administradores suspendidos

`_luna326_admin()` reemplaza a `_luna_motor_admin()` en las funciones de 3.2.6. En cada llamada exige:

1. sesión y empresa activa (`auth.uid()`, `get_user_tenant()`);
2. cuenta existente en `auth.users`, sin `deleted_at` ni `banned_until` vigente;
3. fila en `profiles`;
4. fila en `usuarios_empresas` para esa empresa;
5. rol vigente `owner` o `admin`.

Si falta algo, responde 42501. `profiles` y `usuarios_empresas` no tienen campo de activo/inactivo [P].

**Por qué no se reforzó `_luna_motor_admin()`:** también la usan `luna_motor_cambiar`, `luna_motor_regresar`, `luna_motor_panel`, `luna_motor_decisiones`, `luna_privacidad_panel` y `luna_retro_registrar`, que manejan WhatsApp y otras áreas en producción [P].

## 4. Membresía y rol vigente

La pantalla de Usuarios solo cambia `profiles.role`; `usuarios_empresas.rol` conserva el valor anterior. Aceptar cualquiera de los dos, como antes, deja entrar a quien ya perdió el cargo.

| Empresa | Rol que manda |
|---|---|
| La del perfil de la persona | `profiles.role` |
| Cualquier otra | `usuarios_empresas.rol` |
| Sin fila en `usuarios_empresas` | Ninguno: no hay membresía |

Efecto en los datos actuales [P]: de 49 asignaciones administrativas quedan 48. Pierde una, en Morla; no gana ninguna. Todas las personas con empresa tienen su fila de membresía.

## 5. Funciones protegidas

| Función | Validación |
|---|---|
| `luna_prod_canal_cambiar` | `_luna326_admin()` |
| `luna_prod_canal_revertir` | `_luna326_admin()` |
| `luna326b_sombra_comparacion` | `_luna326_admin()` y papel administrador |
| `luna326_videos`, `luna326_video_decidir` | `_luna326_admin()` y papel administrador |
| `luna326_oportunidades`, `luna326_oportunidad_accion` | `_luna326a_papel_de`, sobre el mismo rol vigente |

`_luna326_rol` y `_luna326_admin` no las puede ejecutar ningún rol directamente. Todas mantienen `SECURITY DEFINER` y `search_path` vacío.

## 6. Reversión individual

`luna_prod_canal_revertir(p_canal, p_motivo)`:

- toma la empresa de la sesión y no acepta `tenant_id`;
- solo admite TikTok y exige motivo;
- bloquea la fila del canal y la deja en `anterior`, 0 % y emergencia;
- guarda usuario, empresa, canal, fecha, motivo y configuración anterior;
- si ya estaba revertida, responde `ya_estaba` y no escribe.

No cambia funciones, permisos, la bandeja ni datos comerciales.

`luna_prod_canal_cambiar` también se ajustó: si no se indica `p_emergencia`, la emergencia se mantiene. Antes se levantaba sola al cambiar de modo.

## 7. Individual y global

| Nivel | Mecanismo | Alcance | Quién |
|---|---|---|---|
| 1. Emergencia | `luna_326b_cierre_emergencia.sql` | TikTok de Morla | Plataforma |
| 2. **Normal** | `luna_prod_canal_revertir` | Un canal de la empresa activa | Dueño o administrador |
| 3. Global | `luna_326b_cierre_revertir_plataforma.sql` | **Todas las empresas** | Plataforma |
| 4. Estructural | `luna_326b_cierre_retiro_estructural.sql` | Todas las empresas | Plataforma, con autorización aparte |

La global rechaza cualquier sesión de usuario y los roles `anon`, `authenticated` y `service_role`. Además pide declarar una autorización `PLATAFORMA` y cuántas empresas tienen un piloto encendido; si el número no coincide, se detiene. La autorización se gasta al usarla.

## 8. Aislamiento entre dos empresas [L]

Conversaciones ficticias por motor, antes y después de revertir TikTok de A:

| Canal | Antes | Después |
|---|---|---|
| A · TikTok | 30 en sombra | 30 en motor anterior |
| A · WhatsApp 50 % | 9 nuevo, 21 anterior | Igual, una por una |
| B · TikTok 25 % | 7 nuevo, 26 anterior | Igual, una por una |
| B · WhatsApp 75 % | 26 nuevo, 8 anterior | Igual, una por una |

Las definiciones y permisos de todas las funciones públicas quedaron idénticos, igual que los permisos y RLS de las tablas.

## 9. Conservación de datos [L]

Datos de las dos empresas juntas, comparados por cantidad y md5 de todas las filas:

| Tabla | Antes | Después | Contenido |
|---|---|---|---|
| Oportunidades | 6 | 6 | Idéntico |
| Historial de oportunidades | 10 | 10 | Idéntico |
| Publicaciones | 4 | 4 | Idéntico |
| Productos y aprobaciones | 6 | 6 | Idéntico |
| Memoria de sombra | 2 | 2 | Idéntico |
| Evaluaciones de sombra | 2 | 2 | Idéntico |

Otras once tablas (configuración, permisos, usuarios, mensajes, conversaciones, productos…) también quedaron idénticas. Lo único nuevo es la fila de auditoría en `canales_historial`.

## 10. Idempotencia y reactivación [L]

Repetir la reversión no cambia la fila ni duplica el historial. Volver a correr las migraciones no enciende el piloto. Solo lo enciende `luna_prod_canal_cambiar` con `p_emergencia => false`, y los datos se ven igual que antes.

## 11. Operaciones en curso [L]

| Situación | Resultado |
|---|---|
| Revierten mientras el motor nuevo piensa | No se envía; la solicitud pasa a la bandeja y se avisa |
| Webhook repetido de ese mensaje | Ningún motor lo contesta por segunda vez |
| Mensaje posterior a la reversión | Lo atiende solo el motor anterior |
| Sombra a medias | Se cierra como omitida: conserva su costo, sin propuesta ni memoria |

La no duplicación depende del índice único `crm_agente_acciones_mensaje_uq`, que existe en producción [P].

## 12. Resultados B01–B10 [L]

| Prueba | Resultado | Prueba | Resultado |
|---|---|---|---|
| B01 Administrador activo | 5/5 | B06 Conservación | 3/3 |
| B02 Suspendido | 5/5 | B07 Idempotencia y reactivación | 6/6 |
| B03 Eliminado o sin membresía | 11/11 | B08 Global protegida | 9/9 |
| B04 Sin privilegios | 9/9 | B09 Operación en curso | 9/9 |
| B05 Dos empresas | 11/11 | B10 Integridad | 4/4 |

También se repitieron solo las comprobaciones de 3.2.6-B que dependen de lo cambiado: P03–P05, P07–P11, P13 y N03. Todas aprobadas. Las migraciones 3.2.6 y 3.2.6-A pasan 14/14 y 46/46. No se repitió la interfaz porque no cambió.

Límites: PGlite ejecuta una operación a la vez, así que el bloqueo de fila entre dos conexiones simultáneas no se probó con concurrencia real. En B09, la reserva del motor anterior se simula con la misma tabla y su índice único; no se ejecuta `crm-agente` completo.

## 13. Motor comercial

Huella `993e23e11586564f5cc4353a3506f11a256527c6244a6da89aa7a51c4df2aa88`, igual a EX-0200. Sin diferencias en `supabase/` desde `60e081d4f`.

## 14. Gasto

US$0.00. Ninguna llamada a modelos.

## 15. Producción intacta [P]

WhatsApp «controlado» al 50 %, última modificación 25/12/2026. No existen objetos de 3.2.6 y `luna_prod_motor_para` no está modificado. Solo se hicieron lecturas.

## 16. Candado

**Bloquea.** Solo se comprobó en lectura. No se usó `--aprobar` ni se cambiaron sus reglas o registros.

## 17. SQL pendientes de revisión

Huellas sha256 en `docs/evidencias/luna326b1/huellas.json`. **El candado no exige los dos marcados con \*; hay que revisarlos igual.**

| Archivo | Funciones | Escribe | Alcance | Quién | Efectos secundarios | Recuperación |
|---|---|---|---|---|---|---|
| `luna_326_canales.sql` \* | `_luna326_rol`, `_luna326_admin`, `luna_prod_canal_cambiar`, `luna_prod_canal_revertir`, `_luna_canal_motor`, `_luna_canal_asignar`, `luna_prod_salud_canal`, `_luna326_sellar`; parchea `luna_prod_motor_para` y `luna_prod_salud` | `canales`, `canales_historial`, `conversaciones`, `sellos_326`; crea tablas | Funciones: empresa activa o la de la conversación. Parches: comunes a todas | Migración: plataforma. Uso: administrador o servicio | Modifica el selector común; sin fila de canal responde igual | Nivel 2 o 3 |
| `luna_326a_cierre.sql` | `_luna326a_*`, `luna326_oportunidad*`, `luna326_video*` | `oportunidades`, su historial, `publicaciones`, `publicacion_productos`; versión de la fila TikTok | Empresa activa o la de la conversación | «Sales Hub», administrador o servicio según función | Añade columnas e índices | Nivel 3 |
| `luna_326b_cierre_sombra.sql` | `luna326b_sombra_tomar`, `_guardar`, `_comparacion` | `sombra_memoria`, `sombra_evaluaciones` | Empresa de la conversación o activa | Servicio; comparación, administrador | Ninguno fuera de sus tablas | Nivel 2 |
| `luna_326b_cierre_emergencia.sql` | — | `canales`, `canales_historial` | Solo TikTok de Morla | Plataforma | Apaga motor nuevo y sombra | `luna_prod_canal_cambiar` |
| `luna_326b_cierre_revertir_plataforma.sql` | Restaura `luna_prod_motor_para` y `luna_prod_salud` | `canales`, `canales_historial`; permisos de funciones | **Todas las empresas** | Plataforma con doble declaración | Cierra la bandeja de todas | Repetir las migraciones |
| `luna_326b_cierre_retiro_estructural.sql` | — | Mueve 8 tablas a `luna_resguardo` | **Todas las empresas** | Plataforma, autorización aparte | La función deja de existir en la práctica | `…_restaurar_retiro.sql` |
| `luna_326b_cierre_restaurar_retiro.sql` | — | Devuelve las tablas | **Todas las empresas** | Plataforma | Ninguno si ya existen: se detiene | — |
| `luna_326a_cierre_revertir.sql`, `luna_326_canales_revertir.sql` \* | — | Nada: solo lanzan un error | — | — | — | — |

## 18. Orden de futuras migraciones [Aut]

1. `sql/luna_326_canales.sql`
2. `sql/luna_326a_cierre.sql`
3. `sql/luna_326b_cierre_sombra.sql`

No hay una cuarta. Después se despliega `crm-agente` y se publica la web. Las tres son transaccionales y repetibles, y dejan TikTok en `simulacion`.

## 19. Activar TikTok en sombra [Aut]

Con sesión de administrador, después de publicar:

```sql
select public.luna_prod_canal_cambiar('tiktok', 'sombra', 0, false, 'inicio de sombra autorizado');
```

## 20. Desactivar solo TikTok

```sql
select public.luna_prod_canal_revertir('tiktok', 'motivo');
```

Si no hay una sesión de administrador disponible: `sql/luna_326b_cierre_emergencia.sql`.

## 21. Reversión funcional individual

1. Entrar con la empresa correcta activa.
2. Correr la instrucción de la sección 20 y confirmar `ok: true`.
3. Confirmar que TikTok responde `anterior` y que WhatsApp conserva su porcentaje.
4. Atender en la bandeja lo que haya quedado esperando vendedor.
5. Para volver a encender, usar la sección 19.

La función necesita una sesión real: desde el editor SQL sin usuario responde «Sin empresa activa». Todavía no tiene botón en la web.

## 22. Riesgos pendientes

| # | Riesgo | Recomendación |
|---|---|---|
| R1 | Las funciones de producción que usan `_luna_motor_admin()` conservan el fallo: una persona suspendida o a la que retiraron el cargo podría cambiar el piloto de **WhatsApp** mientras su sesión siga válida | Etapa corta aparte para aplicar la misma validación |
| R2 | La persona de Morla con roles contradictorios | Confirmar su cargo y corregirlo |
| R3 | RLS de `sales_conversations` solo por empresa (anterior a esta etapa) | Etapa aparte |
| R4 | Nadie tenía el permiso `whatsapp-crm` al cerrar 3.2.6-B | Concederlo al publicar |
| R5 | Entre la última revisión y el envío queda un margen muy corto en el que una reversión ya no detiene ese mensaje | Aceptable; el mensaje no se duplica |

## 23. Comandos para Codex

```bash
git diff 60e081d4f -- sql scripts
# PGLITE=<carpeta con @electric-sql/pglite>  FUNCIONES=<json con las definiciones vigentes>
node scripts/luna326b1/probar326b1.mjs
node scripts/luna326b1/probar326b1.mjs B02 B05 B08
node scripts/luna2923c/empaquetar.mjs --comprobar
node scripts/candado-sensible.mjs
```

Puntos que más conviene mirar: `_luna326_rol`, el orden de comprobaciones de `luna_prod_canal_revertir`, las protecciones de `luna_326b_cierre_revertir_plataforma.sql` y el corte de `luna326b_sombra_guardar` cuando el canal se apagó.
