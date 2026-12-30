# CRM Luna — Etapa 3.2.6-B: seguridad, permisos, reversión segura y sombra de TikTok

Repuestos Morla · 30/12/2026 · rama `feat/mercancias-filtros` · base `65b2a7744` (3.2.6-A)

> **Actualizado por 3.2.6-B.1** (`docs/CRM_LUNA_ETAPA_3_2_6_B_1_AUDITORIA_CODEX.md`): `luna_326b_cierre_revertir_funcional.sql` ahora es `luna_326b_cierre_revertir_plataforma.sql`, solo para toda la plataforma. Las secciones 10, 27 y 28 y el riesgo R4 se leen con ese informe.

**Nada de esto está publicado, desplegado ni migrado.** Etiquetas usadas: **[I]** implementado en el repositorio · **[L]** probado localmente (Postgres desechable, datos inventados) · **[P]** verificado en producción solo en lectura · **[Pub]** pendiente de publicación · **[Aut]** pendiente de autorización.

## 1. Resumen ejecutivo

| Tema | Resultado |
|---|---|
| Permisos de la bandeja | Pertenecer a la empresa ya no da acceso. Hace falta ser dueño/administrador o tener el permiso `whatsapp-crm` («Sales Hub»). [I][L] |
| Reversión | Las dos reversiones que borraban tablas quedaron anuladas. La nueva conserva todo y se puede deshacer. [I][L] |
| Sombra de TikTok | Aislada: escribe solo en dos tablas propias, no tiene función de envío y no ve la respuesta activa. Apagada. [I][L] |
| WhatsApp | «Controlado» al 50 %, sin cambios. [P] |
| Pruebas | P01–P15 aprobadas: 150/150 comprobaciones de base y motor, 40/40 de interfaz. [L] |
| Gasto de OpenAI | US$0.00. Cero mensajes. |
| Candado | Bloquea, como debe. No se aprobó. [Aut] |

**Tres cosas que Codex y la persona dueña deben saber antes de publicar:**

1. **Hoy nadie tiene concedido `whatsapp-crm`** en `user_module_permissions` [P]. Al publicar solo entrarán dueños y administradores, hasta que se conceda a cada vendedor o supervisor en «Usuarios y permisos».
2. **Problema anterior y fuera de alcance:** la política RLS de `sales_conversations` solo compara la empresa [P]. Un empleado sin CRM no entra a la bandeja nueva, pero podría leer conversaciones consultando esa tabla directamente. No se tocó porque la usan otros módulos. Requiere una etapa propia (sección 23, R1).
3. **Defecto de 3.2.6 corregido aquí:** al activar TikTok, el selector no creaba la fila de `luna_prod.conversaciones` que `luna_prod_tomar` necesita. El motor nuevo no habría contestado nunca. Ahora la crea `_luna_canal_asignar`.

## 2. Archivos modificados

| Archivo | Cambio |
|---|---|
| `sql/luna_326_canales.sql` | Quita versiones viejas y permisivas de las funciones de bandeja y videos; sello de funciones; `_luna_canal_asignar` |
| `sql/luna_326a_cierre.sql` | Roles, permisos, visibilidad por persona, validación del responsable |
| `sql/luna_326b_cierre_sombra.sql` | **Nuevo.** Tablas y funciones de la sombra |
| `sql/luna_326b_cierre_emergencia.sql` | **Nuevo.** Nivel 1 |
| `sql/luna_326b_cierre_revertir_funcional.sql` | **Nuevo.** Nivel 2 |
| `sql/luna_326b_cierre_retiro_estructural.sql`, `…_restaurar_retiro.sql` | **Nuevos.** Nivel 3 y su recuperación |
| `sql/luna_326_canales_revertir.sql`, `sql/luna_326a_cierre_revertir.sql` | Anuladas: solo lanzan un error que remite a la nueva |
| `supabase/functions/_shared/luna326/sombra.mjs` | **Nuevo.** Puerta de la sombra |
| `supabase/functions/_shared/luna326/runtime.mjs` | Límite de 1.5 s, comentarios fuera, revisión del interruptor antes de enviar |
| `supabase/functions/_shared/luna326/bandeja.mjs` | `permisosDe` igual a la base |
| `supabase/functions/crm-agente/index.ts` | Usa la sombra aislada; un canal con piloto propio no entra al camino de WhatsApp |
| `src/components/whatsapp/OportunidadesLuna.jsx` | Botones según permisos; sin permiso no aparece |
| `scripts/luna326*/`, `tests/luna326*.test.js` | Bancos y pruebas |

Huellas sha256: `docs/evidencias/luna326b/huellas.json`.

## 3. Corrección de permisos

Antes, `_luna326a_papel()` devolvía «vendedor» a cualquiera con un rol en la empresa. `usuarios_empresas.rol = 'vendedor'` es el valor habitual de casi todo el personal, así que caja, almacén o contabilidad entraban.

Ahora `_luna326a_papel_de(usuario, empresa)` niega por defecto y exige, en este orden:

1. pertenecer a la empresa **activa** (`profiles` o `usuarios_empresas`);
2. cuenta vigente (`auth.users`: ni suspendida ni borrada);
3. módulo `whatsapp-crm` no apagado en `config_empresa.modulos_deshabilitados`;
4. ser `owner`/`admin` en esa empresa, **o** tener `can_view` de `whatsapp-crm`.

Los cambios exigen además `can_edit`. Son las claves y tablas que ya usan `RouteGuard`, `canAccess` y la pantalla de Usuarios: no se inventó ningún permiso. Un permiso concedido por la persona dueña se respeta aunque la persona tenga otra función.

## 4. Matriz real

| Acción | Administrador | Supervisor + CRM | Vendedor + CRM | Solo `can_view` | Sin CRM | Sin sesión |
|---|---|---|---|---|---|---|
| Ver oportunidades | Todas | Todas menos las privadas | Suyas y libres | Según su papel | No | No |
| Tomar | Sí | Sí | Solo libres | No | No | No |
| Cambiar estado, resolver | Sí | Sí | Solo suyas | No | No | No |
| Asignar, reasignar | Sí | Sí | No | No | No | No |
| Descartar, reabrir | Sí | Sí | No | No | No | No |
| Lista de responsables | Sí | Sí | No la recibe | No la recibe | No | No |
| Videos: ver, aprobar, rechazar | Sí | No | No | No | No | No |
| Piloto TikTok, comparación de sombra | Sí | No | No | No | No | No |

Administrador = `owner` o `admin`. Supervisor = `gerente` o `supervisor`. «Privada» = conversación marcada personal, interna o de suplidor. Un vendedor debe tomar la oportunidad antes de trabajarla.

## 5. Funciones SQL revisadas

| Función | Quién la ejecuta | Resultado |
|---|---|---|
| `_luna326a_papel` y auxiliares `_papel_de`, `_edita`, `_privada` | Nadie directamente | Corregida; sin permisos para ningún rol |
| `luna326_oportunidades` | authenticated | Corregida: filas por persona, responsables solo a jefes, filtro validado |
| `luna326_oportunidad_accion` | authenticated | Corregida: exige edición, dueño de la fila y responsable válido |
| `luna326_oportunidad` | service_role | Sin cambios; valida que la conversación sea de la empresa |
| `luna326_videos`, `luna326_video_decidir` | authenticated | Añaden módulo activo y cuenta vigente a `_luna_motor_admin()` |
| `luna326_video`, `luna326_video_proponer` | service_role | Sin cambios de lógica |
| `luna_prod_canal_cambiar` | authenticated | Correcta: dueño/administrador, solo TikTok, motivo e historial |
| `luna_prod_motor_para` | Como estaba | El parche llama a `_luna_canal_asignar` |
| `luna_prod_salud_canal` | service_role | Correcta |
| `luna326b_sombra_tomar`, `…_guardar` | service_role | Nuevas |
| `luna326b_sombra_comparacion` | authenticated | Nueva; solo administrador |

Las que leen tablas son `SECURITY DEFINER` con `search_path` vacío. Ninguna función del navegador acepta `tenant_id`: sale de `get_user_tenant()`, y luego se comprueba la membresía. RLS sigue encendido y ni `anon` ni `authenticated` tienen permisos sobre las tablas (P06).

## 6. Empleados sin permiso CRM

Diez perfiles probados contra las seis funciones del navegador: caja, almacén, mecánica, contabilidad, gerente sin CRM, permiso retirado, cuenta suspendida, cuenta borrada, sin empresa y superadministrador sin membresía. Todos rechazados y ninguna fila cambió (P04). La pantalla tampoco muestra la bandeja (P15).

## 7. Aislamiento entre empresas

Oportunidades, videos, productos, responsables e historial están separados (P05). Actuar sobre una fila ajena devuelve el mismo mensaje que si no existiera. Cambiar la empresa activa a una donde no se es miembro no da acceso. Quien administra otra empresa es solo vendedor aquí, y solo si tiene el permiso.

## 8. Restricciones de vendedores

No ven ni tocan lo de otra persona, no asignan, no descartan, no reabren y no reciben la lista de empleados. Las conversaciones privadas no les aparecen (P03). En el historial de sus propias oportunidades sí ven el nombre de quien intervino antes.

## 9. Protección de aprobaciones

Solo dueño o administrador ve y decide videos. No se puede vincular un código de otra empresa. La sombra no puede crear propuestas ni conocimientos.

## 10. Reversión sin pérdida

| Nivel | Archivo | Qué hace |
|---|---|---|
| 1. Emergencia | `luna_326b_cierre_emergencia.sql` | TikTok y su sombra vuelven al motor anterior. Datos y bandeja siguen |
| 2. Funcional | `luna_326b_cierre_revertir_funcional.sql` | Restaura selector y salud, retira permisos de ejecución, conserva todas las tablas |
| 3. Estructural | `luna_326b_cierre_retiro_estructural.sql` | Excepcional. **Mueve** las tablas a `luna_resguardo`; no borra |

El nivel 3 exige autorización escrita en la sesión y el nivel 2 previo, revisa dependencias, compara cantidades y se deshace solo si no cuadran. Ningún script contiene `DROP TABLE`, `TRUNCATE`, `DELETE` ni eliminación de columnas (P08).

**Cambios de otras personas:** el nivel 2 quita solo los trozos marcados `(3.2.6)`; si no los reconoce, se detiene sin tocar nada. Al reinstalar, un sello md5 por función evita pisar una que alguien haya modificado.

## 11. Conservación antes/después [L]

| Tabla | Filas antes | Filas después | Contenido |
|---|---|---|---|
| `luna_prod.oportunidades` | 4 | 4 | Idéntico |
| `luna_prod.oportunidades_historial` | 9 | 9 | Idéntico |
| `luna_conocimiento.publicaciones` | 2 | 2 | Idéntico |
| `luna_conocimiento.publicacion_productos` | 3 | 3 | Idéntico |
| `luna_prod.sombra_memoria` | 1 | 1 | Idéntico |
| `luna_prod.sombra_evaluaciones` | 1 | 1 | Idéntico |

Se compara el md5 de todas las filas, no solo la cantidad. El selector y la salud quedan byte a byte como en la copia de producción usada en la prueba. El detalle está en `p01-p14-local.json` (P08, N03).

## 12. Reactivación

Volver a correr las tres migraciones recupera responsables, estados, motivos, historial y videos aprobados (P09). TikTok **no** se enciende solo: queda en emergencia hasta que un administrador lo cambie.

## 13. Modo sombra de TikTok

1. El motor anterior atiende y termina.
2. Después, `evaluarSombra` reserva la evaluación (`luna326b_sombra_tomar`).
3. Luna lee la conversación **hasta** ese mensaje, consulta inventario y propone.
4. Se guarda la propuesta y, solo entonces, la base anota qué hizo el motor activo.

Usa su propia memoria (`sombra_memoria`), candado, versión, gasto y tope: no comparte `decisiones`, `consumo`, `aprendizaje` ni el estado de la conversación.

Se registran: referencia al mensaje, contexto visto, ambas decisiones, consultas, productos, compatibilidad y descartes, precio, disponibilidad, derivación, omisión, pendientes, supervisor, tiempo, costo, incidencias e intervención humana. No se copia la conversación ni el razonamiento del modelo.

`luna326b_sombra_comparacion(desde, hasta)` devuelve respondidas, con precio, derivaciones que podrían evitarse, errores, oportunidades potenciales y costo estimado al 25/50/75/100 %, con el aviso de que no son ventas. Por ahora se consulta por SQL o RPC: no tiene pantalla.

Estimación de costo: TikTok recibió 54 mensajes de clientes en 30 días [P]. Con el promedio de US$0.00068 por decisión del motor nuevo en WhatsApp [P], evaluar todos costaría alrededor de US$0.04 al mes. TikTok puede costar más si llegan fotos.

## 14. Protección contra envíos

- `sombra.mjs` no recibe funciones de envío ni de aviso.
- Lista cerrada: cuatro lecturas y dos funciones propias. Lo demás lanza `SombraBloqueada`; diez intentos de salirse fueron bloqueados.
- La tabla tiene `check (not enviado)`: la base rechaza marcar una evaluación como enviada.
- Doce tablas reales comparadas por contenido antes y después: sin cambios (P10).

## 15. WhatsApp al 50 %

En producción sigue «controlado», 50 %, solo `whatsapp`, última modificación 25/12/2026 [P]. En local, cada conversación recibe el mismo motor con TikTok en sombra (P12). Los errores y gastos de la sombra no cuentan para su reversión automática. Si la base tarda, la consulta del canal se abandona a los 1.5 s y sigue el motor activo.

## 16. Duplicados

Una evaluación por mensaje y versión, aunque el webhook llegue varias veces. Con mensajes seguidos se evalúa el último. Comentarios, mensajes propios y contactos protegidos ni se reservan. Un fallo del motor anterior no autoriza a la sombra a contestar (P11). Las políticas de TikTok no se tocaron.

## 17. Interruptor de emergencia

Apaga motor nuevo y sombra; TikTok vuelve al motor anterior. Si se activa mientras Luna prepara una respuesta, se revisa justo antes de enviar: no sale, la solicitud queda para una persona y se avisa (P13). Entre esa revisión y el envío queda un margen de milisegundos.

## 18. Resultados P01–P15 [L]

| Prueba | Resultado | Prueba | Resultado |
|---|---|---|---|
| P01 Administrador | 10/10 | P09 Reactivación | 7/7 |
| P02 Supervisor | 9/9 | P10 Sombra con trampa | 12/12 |
| P03 Vendedor | 20/20 | P11 Duplicados | 7/7 |
| P04 Sin CRM | 13/13 | P12 WhatsApp + sombra | 9/9 |
| P05 Entre empresas | 15/15 | P13 Emergencia | 10/10 |
| P06 Sin sesión | 5/5 | P14 Motor aprobado | 3/3 |
| P07 Responsable inválido | 11/11 | P15 Interfaz | 12 propias, 40/40 en total |
| P08 Reversión | 11/11 | N03 Nivel 3 (extra) | 7/7 |

Más una comprobación de cero conexiones de red. Regresión: SQL 3.2.6 14/14, SQL 3.2.6-A 46/46 y 236 pruebas unitarias en los cinco archivos que dependen de lo cambiado. No se corrió la suite general.

P10 falló en la primera corrida: si el modelo no respondía, la salida de emergencia del código contaba como una evaluación normal. Ahora cuenta como error, para no inflar la calidad de la sombra.

Límites del banco: PGlite no es el servidor de Supabase. `_luna_contacto_estado`, `luna_contexto_previo` e inventario son sustitutos simples; el modelo es falso. Las funciones que se parchean sí son copias de las vigentes en producción.

## 19. Comparación con el motor aprobado

Huella `993e23e11586564f5cc4353a3506f11a256527c6244a6da89aa7a51c4df2aa88`, la misma de EX-0200. En `supabase/functions` solo cambiaron `runtime.mjs`, `bandeja.mjs`, `sombra.mjs` y `crm-agente/index.ts`, que no forman parte del paquete evaluado. No hizo falta repetir el examen.

## 20. Gasto de API

US$0.00. No se llamó a ningún modelo.

## 21. Estado del candado

**Bloquea.** Solo se corrió la comprobación de lectura. No se usó `--aprobar` ni se cambiaron sus reglas.

## 22. Archivos pendientes de revisión

En el candado: `luna_326a_cierre.sql`, `luna_326a_cierre_revertir.sql` y los cinco `luna_326b_cierre_*.sql`.

**El candado no los exige, pero también deben revisarse:** `sql/luna_326_canales.sql`, `sql/luna_326_canales_revertir.sql`, `_shared/luna326/sombra.mjs`, `_shared/luna326/runtime.mjs`, `_shared/luna326/bandeja.mjs`, `crm-agente/index.ts` y `OportunidadesLuna.jsx`.

## 23. Riesgos y limitaciones

| # | Riesgo | Qué hacer |
|---|---|---|
| R1 | RLS de `sales_conversations` solo por empresa (ya existía) | Etapa aparte: exigir `whatsapp-crm`, revisando antes qué módulos la leen |
| R2 | `user_module_permissions` no tiene empresa: el permiso vale en todas las empresas de la persona | Decidir si se separa por empresa |
| R3 | Nadie tiene hoy `whatsapp-crm` | Concederlo antes de anunciar la bandeja |
| R4 | Una sesión abierta sigue siendo válida hasta que expira, aunque se suspenda la cuenta. Las funciones de bandeja ya lo revisan; `luna_prod_canal_cambiar` no | Retirar también el rol al suspender a un administrador |
| R5 | Superadministrador sin membresía no entra | Decisión conservadora; confirmar |
| R6 | La sombra juzga con el inventario del momento en que corre, unos segundos después | Aceptable; tenerlo en cuenta al comparar |
| R7 | La sombra alarga la ejecución en segundo plano de `crm-agente` | Vigilar evaluaciones «en proceso» sin terminar |
| R8 | Si la función se corta durante una evaluación, la fila queda «en proceso» y ese mensaje no se reintenta | La comparación las cuenta en `sin_terminar` |

## 24. Orden exacto de futuras migraciones [Aut]

1. `sql/luna_326_canales.sql`
2. `sql/luna_326a_cierre.sql`
3. `sql/luna_326b_cierre_sombra.sql`

Cada una es transaccional y repetible. Después de la primera, TikTok queda en `simulacion`: el motor anterior sigue contestando.

## 25. Publicación [Aut]

1. Codex revisa y se aprueba el candado con el resultado real.
2. Confirmar WhatsApp «controlado» al 50 % y guardar las definiciones vigentes de `luna_prod_motor_para` y `luna_prod_salud`.
3. Correr las tres migraciones en orden.
4. Confirmar que WhatsApp sigue igual y TikTok responde `anterior` con `simulacion`.
5. Desplegar `crm-agente` con `scripts/desplegar-funcion.mjs`.
6. Publicar la web.
7. Conceder `whatsapp-crm` a quien corresponda y probar con una persona de cada papel.

## 26. Activar la sombra [Aut]

Con sesión de dueño o administrador, después de publicar:

```sql
select public.luna_prod_canal_cambiar('tiktok', 'sombra', 0, false, 'inicio de sombra autorizado');
```

Tope inicial: US$1 al día. Comprobar en la primera hora que `sombra_evaluaciones` crece, que `decisiones` no recibe filas de TikTok y que las respuestas siguen siendo del motor anterior.

## 27. Reversión rápida

Correr `sql/luna_326b_cierre_emergencia.sql`, o con sesión de administrador:

```sql
select public.luna_prod_canal_cambiar('tiktok', 'anterior', 0, true, 'emergencia');
```

## 28. Reversión funcional

1. Correr `sql/luna_326b_cierre_revertir_funcional.sql`.
2. Confirmar WhatsApp al 50 % y TikTok en `anterior`.
3. `crm-agente` puede quedarse desplegado: sin las funciones del canal sigue por el camino de siempre. La bandeja se oculta.

## 29. TikTok al 25 % [Aut]

No autorizado en esta etapa. Requiere resultados de sombra revisados por Codex y autorización expresa:

```sql
select public.luna_prod_canal_cambiar('tiktok', 'controlado', 25, false, 'piloto autorizado');
```

Con unos dos mensajes de clientes al día en TikTok, reunir una muestra útil tomará semanas.

## 30. Lista mínima para Codex

- [ ] `_luna326a_papel_de`, `_luna326a_edita` y `_luna326a_privada` en `luna_326a_cierre.sql`
- [ ] `luna326_oportunidad_accion`: orden de las comprobaciones
- [ ] Expresiones regulares de `luna_326b_cierre_revertir_funcional.sql`
- [ ] `luna326b_sombra_tomar`: tope, duplicados y contacto protegido
- [ ] Lista de lecturas permitidas en `sombra.mjs`
- [ ] `atender`, `sombraDeCanal` y el selector en `crm-agente/index.ts`
- [ ] Riesgos R1 a R5

Para repetir las pruebas: `node scripts/luna326b/probar326b.mjs` y `node scripts/luna326a/interfaz/probar.mjs`, con las variables indicadas en cada archivo.
