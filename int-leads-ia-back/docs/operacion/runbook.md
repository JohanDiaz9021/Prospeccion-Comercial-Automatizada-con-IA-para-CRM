# Runbook de msa-prospeccion-crm (tarea 8.2)

- **Estado:** v1, para la salida a QA y producción (8.1). Se completa con lo que aprenda la primera semana de
  operación (8.4).
- **Última actualización:** 2026-12-10
- **Para quién:** DevOps, soporte y quien esté de turno con el módulo de Prospección IA.

Qué hacer para desplegar, verificar, vigilar y recuperar el servicio. Para el detalle funcional de cada regla, los
documentos de `docs/negocio`; para la API, [docs/api/endpoints.md](../api/endpoints.md); para las tablas,
[docs/datos/tablas-nuevas.md](../datos/tablas-nuevas.md).

## Ficha del servicio

| | |
|---|---|
| Nombre | `msa-prospeccion-crm` (Eureka: `MSA-PROSPECCION-CRM`) |
| Ruta en el gateway | `/msa-prospeccion/**` sin recortar el prefijo. `/msa-prospeccion/public/**` sin JWT |
| Puerto | `SERVER_PORT` (por asignar por el equipo CRM) |
| Imagen | `Dockerfile` de la raíz: JRE 21, usuario no root, `-XX:MaxRAMPercentage=75 -Duser.timezone=UTC` |
| Perfil | `SPRING_PROFILES_ACTIVE=qa` o `prod` |
| Salud | `GET /msa-prospeccion/actuator/health` (también `/health/liveness` y `/health/readiness`) |
| Base de datos | La de cada tenant (MySQL 8.0.16+). Credenciales en SSM: `<AWS_SSM_TENANT_BASE_PATH><tenant>/url\|username\|password\|driverclass` |
| Depende de | Gateway, Eureka, `msa-cotizaciones` (crear prospectos y tareas), AWS SSM, Apollo, Hunter (apagado por defecto), Gemini, Microsoft Graph |
| Front | `mf-cotizaciones`, ruta `/home/prospeccion-ia` en `gtc-crm-root` |
| Réplicas | **Una** con los jobs encendidos (ver [Limitaciones](#limitaciones-conocidas)) |

## Despliegue

### Variables

La lista completa con valores de ejemplo está en `.env.example` y explicada en el [README](../../README.md#variables-de-entorno).
Las que impiden arrancar o enviar si faltan:

| Variable | Si falta |
|---|---|
| `SERVER_PORT`, `EUREKA_URL`, `JWT_SECRET_KEY` (la misma del gateway) | No arranca, o todo responde 401 |
| `AWS_REGION`, `AWS_SSM_TENANT_BASE_PATH` | No abre la base de ningún tenant |
| `PROSPECCION_TENANTS_ENABLED` | Todo responde 403 `lblTenantNotAllowed` y los jobs no hacen nada |
| `APOLLO_API_KEY_SSM_PARAMETER`, `GEMINI_API_KEY_SSM_PARAMETER`, `HUNTER_API_KEY_SSM_PARAMETER` | La búsqueda o la redacción responden 502. En qa/prod las variables `*_API_KEY` van **vacías** |
| `UNSUBSCRIBE_BASE_URL`, `UNSUBSCRIBE_TOKEN_SECRET_SSM_PARAMETER` | No se envía nada (cada correo lleva su enlace de baja) |
| `LEGAL_NIT`, `LEGAL_ADDRESS`, `LEGAL_PRIVACY_POLICY_URL` | No se envía nada: el log dice `No se envía nada. Falta ...` |
| `MAILBOX_PROVIDER=graph`, `MAILBOX_FROM_ADDRESS`, `SMTP_OAUTH_TENANT_ID`, `SMTP_OAUTH_CLIENT_ID`, `SMTP_OAUTH_CLIENT_SECRET` | Con `graph` y sin alguna de ellas, **no arranca** (mensaje explícito en el log) |
| `SMTP_ALLOWED_RECIPIENTS` | Vacío o `*` = envía a cualquiera. En QA, poner la lista de correos de prueba |
| `PROSPECCION_JOBS_ENABLED=true` | Sin ella no hay envíos, ni lectura del buzón, ni campañas |
| `MAILBOX_READ_VIA_GRAPH=true` | No se leen respuestas, rebotes ni bajas por correo (requiere el permiso Mail.Read) |
| `SEARCH_MAX_NEW_PER_RUN=100` | Sin ella el tope es 2000 personas nuevas por ejecución; la pantalla promete hasta 100 |
| `HANDOFF_ENABLED` | `true` por defecto. Hoy va en `false` (ver [Limitaciones](#limitaciones-conocidas)) |
| `PROSPECCION_SECURITY_OPERATIONSBYROLE_<ROL>` | Los usuarios de ese rol reciben 403 (ver [permisos.md](../negocio/permisos.md)) |

Las llaves de SSM se leen **una vez** y quedan en memoria: después de rotar una llave hay que **reiniciar** el servicio.

### Antes del primer despliegue (una vez)

1. Gateway: ruta `/msa-prospeccion/**` y exclusión de JWT para `/msa-prospeccion/public/**` (entregado en
   `tools/entrega-crm`).
2. Parámetros en SSM (TI): llaves de Apollo, Hunter y Gemini, secreto del token de baja y credenciales del buzón
   ([prerrequisitos-ti.md](prerrequisitos-ti.md)).
3. Cada tenant dado de alta (sección siguiente).
4. Seguridad Interna: operaciones VER, EJECUTAR, APROBAR y CONFIGURAR asignadas a los roles; mientras tanto, por
   variables de entorno.
5. Front: `mf-cotizaciones` y `gtc-crm-root` con la ruta del módulo.

### Alta de un tenant

En la base del tenant, con un usuario que pueda crear tablas:

```powershell
# 1. Tablas la_* (una sola vez)
Get-Content src\main\resources\db\scripts\V1__prospeccion.sql | mysql -h <host> -u <usuario> -p <base>
# 2. Catálogos y etiquetas. Antes, revisar @login_creador y @idioma_id al inicio del script.
Get-Content -Encoding UTF8 src\main\resources\db\scripts\V2__catalogos_y_etiquetas.sql | mysql -h <host> -u <usuario> -p --default-character-set=utf8mb4 <base>
```

En PowerShell 5.1 el SQL va por stdin (`Get-Content ... |`); `mysql -e "..."` con comillas falla. V3 y V4 solo se
ejecutan en bases creadas con versiones anteriores de los scripts.

Comprobar:

```sql
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE 'la\_%'; -- 11
SELECT TABLECODE, COUNT(*) FROM sy_mastertable WHERE TABLECODE BETWEEN 600 AND 606 GROUP BY TABLECODE;    -- 7 filas
```

Después:

1. Agregar el `db_code` del tenant a `PROSPECCION_TENANTS_ENABLED` y reiniciar.
2. Con un usuario con CONFIGURAR, abrir **Prospección IA → Configuración**, llenar el perfil y el mensaje base y
   guardar. Sin configuración guardada, buscar responde `lblConfigMissing`.
3. Si es el primer envío del buzón: encender el calentamiento ([calentamiento-buzon.md](calentamiento-buzon.md)).

### Prueba de humo después de desplegar

| # | Paso | Esperado |
|---|---|---|
| 1 | `GET /msa-prospeccion/actuator/health` | `{"status":"UP"}` |
| 2 | `GET /msa-prospeccion/api/config` sin token | 401 `lblUnauthorized` |
| 3 | Mismo endpoint con el token de un usuario con VER | 200 y la configuración vigente |
| 4 | `GET /msa-prospeccion/api/sending/status` | `withinWindow` coherente con la hora de Colombia, `mailboxProvider` = `graph`, `dailyLimit` > 0 |
| 5 | `GET /msa-prospeccion/api/credits` | Estado `OK` en Apollo |
| 6 | En el CRM: Prospección IA → Buscar → Ejecutar una búsqueda pequeña | Termina en "Terminada" con personas por decidir |
| 7 | `GET /msa-prospeccion/public/unsubscribe` desde fuera de la red, sin token | Página HTML que dice "El enlace está incompleto o fue modificado", **no** 401 |
| 8 | En producción: `GET /msa-prospeccion/swagger-ui.html` | 404 (Swagger apagado) |

### Volver a la versión anterior

El servicio no cambia el esquema al arrancar: se puede volver a la imagen anterior sin tocar la base. Si la versión
nueva trajo un script `V<n>`, revisar en su encabezado si la anterior lo tolera (agregar columnas sí; quitar o
renombrar no).

## Jobs programados

Todos en hora de Colombia, por cada tenant de `PROSPECCION_TENANTS_ENABLED`, y solo con `PROSPECCION_JOBS_ENABLED=true`.
Un tenant con error no detiene a los demás (`Job <nombre> falló en el tenant <tenant>` en el log).

| Job | Cuándo | Qué hace | Línea del log que confirma que corrió |
|---|---|---|---|
| Campañas (`ScheduledSearchJob`) | `SCHEDULED_SEARCH_CRON`, por defecto L-V 6:00 | Repite las búsquedas con campaña activa que tocan hoy (diarias o semanales); solo trae personas nuevas | `Búsqueda <id> guardada; se ejecuta en segundo plano` y luego `Búsqueda <id>: N en Apollo, ...` |
| Envío (`SendDispatcherJob`) | Cada minuto, L-S 7:00-18:59 | Envía los correos con turno, respetando Ley 2300, límite diario y espaciado | `Envío: N enviados, N para reintentar, N fallidos, N cancelados. Paró por: ...` |
| Buzón (`MailboxSyncJob`) | Cada 15 min | Lee respuestas, rebotes, quejas y bajas; pasa al vendedor a quien respondió | `Buzón: N mensajes, N respuestas, N bajas, ...` y `Pasar al vendedor: ...` |
| Mantenimiento (`MaintenanceJob`) | Todos los días 2:30 | Alerta de créditos (WARN si un proveedor no está en OK) | `Créditos de <proveedor> en <periodo>: ...` (solo si hay alerta) |

Para correr una acción sin esperar el job solo hay atajo en el perfil local (`/api/dev/**`).

## Vigilancia

### Qué mirar cada día (primera semana) y cada semana después

| Qué | Dónde | Alarma |
|---|---|---|
| Correos enviados vs. límite | `GET /api/sending/status` o pestaña Correos por Aprobar | `failed` > 0, o correos en cola con la ventana abierta y nada sale |
| Tasa de rebote | Resumen Semanal | Semáforo en "Alta" (sobre 5 %): pausar envíos y revisar la calidad de los correos (ver abajo). "Revisar" desde 2 % |
| Quejas de spam | `la_suppression` con motivo 604/3 "Queja" (o `GET /api/suppressions`) | Cualquiera: pausar y revisar el mensaje base |
| Créditos | `GET /api/credits` | `WARNING` (pasó `CREDITS_ALERT_PERCENT`, 80 %) o `EXCEEDED` |
| Errores | Log: `ERROR` y `Job ... falló` | Cualquiera repetido |
| Respuestas sin pasar al vendedor | Log `N respuestas esperan pasar al vendedor` | Más de una pasada seguida |

### Búsquedas útiles en el log

El log nunca trae correos completos, llaves ni tokens. Para ubicar a alguien, usar el ID de contacto o de envío.

| Texto | Significa |
|---|---|
| `No se envía nada. Falta` | Falta una variable del pie legal, del buzón o de la baja |
| `Límite diario alcanzado o envío pausado` | Se llegó a `DAILY_SEND_LIMIT` (o vale 0) |
| `correos tienen turno, pero no hay buzón configurado` | `MAILBOX_PROVIDER` es `none` |
| `Apollo: ...; reintento` / `Gemini: ...; reintento` / `Hunter: ...; reintento` | El proveedor respondió 429, 5xx o hubo falla de red; se reintenta solo |
| `Falla del proveedor externo` | Se agotaron los reintentos: el usuario vio 502 |
| `El usuario no tiene operaciones de Prospección IA` | Su rol no está en la tabla de permisos |
| `Petición rechazada` | 401/403 por token o tenant |
| `La búsqueda <id> falló` | La búsqueda quedó "Fallida"; la traza sigue en el log |
| `Envío <id> fallido` | Error permanente del buzón para ese correo; no se reintenta |

## Procedimientos

### Pausar los envíos ya (sin perder la cola)

1. **Configuración → Límites y Envío → Correos por Día = 0 → Guardar.** El despachador deja de enviar en la siguiente
   pasada (un minuto); los correos aprobados se quedan en cola.
2. Si la pantalla no está disponible:

   ```sql
   UPDATE la_tenantconfig SET DAILY_SEND_LIMIT = 0 WHERE FLGACTIVE = 1;
   ```

Para reanudar, volver a poner el límite. Los correos que perdieron su turno salen en la siguiente ventana.

### Detener todo el robot

`PROSPECCION_JOBS_ENABLED=false` y reiniciar: no hay envíos, lectura del buzón, campañas ni resumen. Las pantallas
siguen funcionando (buscar y aprobar solo dejan cosas en cola).

### Pausar una campaña

Pestaña **Buscar → Historial y Campañas → Desactivar**, o `PATCH /api/search/runs/{id}/schedule` con
`{"scheduled": false}`.

### Dar permisos a un rol

Mientras Seguridad Interna no esté conectada: variable `PROSPECCION_SECURITY_OPERATIONSBYROLE_<ROL>=VER,APROBAR` y
reiniciar. Para entender un 403 en local: `GET /api/dev/whoami`.

### Bloquear un correo a mano (Ley 1581)

Si alguien pide por otro medio que no le escriban más, se agrega a la lista de bloqueo con el motivo 4 "Exclusión
manual". Se cancela también lo que tenga en cola:

```sql
SET @correo = LOWER('persona@empresa.com');
INSERT INTO la_suppression (EMAIL, DOMAIN, MT_REASONID, CREATEDDATE, CREATEDBY)
SELECT @correo, SUBSTRING_INDEX(@correo, '@', -1),
       (SELECT ID FROM sy_mastertable WHERE TABLECODE = 604 AND CODE = '4'),
       (SELECT ID FROM sy_datetable WHERE DATE = CURDATE()),
       (SELECT ID FROM sc_user WHERE LOGIN = '<login de quien lo registra>');
UPDATE la_sendqueue SET MT_STATUSID = (SELECT ID FROM sy_mastertable WHERE TABLECODE = 602 AND CODE = '4')
WHERE RECIPIENT_EMAIL = @correo AND MT_STATUSID = (SELECT ID FROM sy_mastertable WHERE TABLECODE = 602 AND CODE = '1');
```

### Cambiar el modelo de Gemini

`GEMINI_MODEL=<modelo>` y reiniciar. Probar antes con **Configuración** (prueba de redacción) o
`POST /api/drafts/preview`. Cada borrador guarda en `la_draft.MODEL` qué modelo lo redactó.

### Rotar una llave (Apollo, Hunter, Gemini, buzón, secreto de baja)

1. TI actualiza el valor en SSM (el nombre del parámetro no cambia).
2. Reiniciar el servicio: las llaves se leen una vez y quedan en memoria.
3. Si cambió el **secreto de baja**, los enlaces de baja de los correos ya enviados dejan de funcionar: rotarlo solo
   si se filtró.

## Incidentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| Todo responde 401 | `JWT_SECRET_KEY` distinta a la del gateway | Igualar la variable y reiniciar |
| 403 `lblTenantNotAllowed` para todos | El `db_code` no está en `PROSPECCION_TENANTS_ENABLED` | Agregarlo y reiniciar |
| 403 `lblAccessDenied` para un usuario | Su rol no tiene la operación | [Dar permisos a un rol](#dar-permisos-a-un-rol) |
| La pestaña dice "Un servicio externo no respondió" (502) | Apollo, Gemini o Graph caídos, o llave inválida | Ver el log `Falla del proveedor externo <proveedor>`; revisar la llave en SSM o el estado del proveedor. Reintentar más tarde |
| Apollo responde 429 seguido | Límite de peticiones del plan | Se reintenta solo; si espera más de 60 s, la búsqueda para y se retoma en la siguiente. Bajar `SEARCH_MAX_PAGES` si pasa a diario |
| "Se alcanzó el tope de créditos" | Tope del mes o de la campaña ([creditos.md](../negocio/creditos.md)) | Esperar al mes siguiente o subir `APOLLO_MONTHLY_CREDITS` / `APOLLO_CREDITS_PER_SEARCH` con visto bueno de quien paga |
| Hay correos aprobados y no sale nada | Ventana cerrada (noche, domingo, festivo), límite en 0 o alcanzado, falta una variable, jobs apagados | `GET /api/sending/status`: `withinWindow`, `holidayToday`, `dailyLimit`, `nextScheduled`. Luego el log `Envío: ... Paró por:` |
| `Envío <id> fallido` en varios correos | Credenciales de Entra vencidas o sin permiso Mail.Send | Revisar la aplicación de Entra con TI. Los errores temporales se reintentan solos (`MAILBOX_MAX_ATTEMPTS`); los permanentes quedan en "Fallido" y no se reintentan |
| Rebote alto (> 5 %) | Correos mal verificados o dominio con mala reputación | Pausar envíos; revisar `EMAIL_ACCEPTED_HUNTER_STATUSES` y `EMAIL_TRUST_APOLLO_VERIFIED`; revisar SPF/DKIM/DMARC con TI |
| Respondieron pero el vendedor no tiene tarea | Falla de `msa-cotizaciones` o catálogo de tarea inválido | Log `respuestas esperan pasar al vendedor` (se reintenta cada pasada) o `no existe en el catálogo`: revisar `HANDOFF_TASK_TYPE_CODE` y `HANDOFF_PRIORITY_CODE` |
| No se leen respuestas | `MAILBOX_READ_VIA_GRAPH=false` o falta Mail.Read | Encender la variable; pedir el permiso a TI ([prerrequisitos-ti.md](prerrequisitos-ti.md#7-leer-respuestas-rebotes-y-quejas-con-microsoft-graph-tarea-54)) |
| Crear el prospecto falla con `lblBackNullDateCreation` | Formato de `sy_datetable.DATECHAR` en la base (error del CRM) | Reportar al equipo CRM; ver "Problemas conocidos" del README |
| Una búsqueda se quedó "En ejecución" tras un reinicio | La ejecución en segundo plano se cortó | Marcarla como fallida (abajo) y ejecutarla de nuevo: las personas ya vistas no se vuelven a pagar |
| Una persona se quedó "Desbloqueando" tras un reinicio | El desbloqueo se cortó a la mitad | Volverla a "Por decidir" (abajo) |

Recuperación después de un reinicio a mitad de trabajo:

```sql
-- Búsquedas que quedaron "En ejecución" (600/2) -> "Fallida" (600/4)
UPDATE la_searchrun SET MT_STATUSID = (SELECT ID FROM sy_mastertable WHERE TABLECODE = 600 AND CODE = '4'),
       ERROR_DETAIL = 'Interrumpida por un reinicio del servicio'
WHERE MT_STATUSID = (SELECT ID FROM sy_mastertable WHERE TABLECODE = 600 AND CODE = '2');

-- Personas que quedaron desbloqueándose -> por decidir (solo si no alcanzaron a crear el contacto)
UPDATE la_apolloseen SET RESULT = 'PENDIENTE' WHERE RESULT = 'EN_PROCESO' AND PM_LEAFLETCONTACTID IS NULL;
```

Ejecutarlo solo con el servicio detenido o sin búsquedas en curso.

## Limitaciones conocidas

- **Jobs sin bloqueo entre réplicas.** Con dos réplicas y jobs encendidos, las campañas corren
  dos veces. El envío está protegido (bloqueo optimista y `SKIP LOCKED`), las campañas no. Correr una sola réplica con
  `PROSPECCION_JOBS_ENABLED=true`.
- **Borradores sin vencimiento.** El estado "Vencido" existe en el catálogo, pero el job de mantenimiento todavía no
  vence borradores ni purga datos por retención (`TODO` en `MaintenanceJob`).
- **Paso al vendedor apagado (`HANDOFF_ENABLED=false`, decidido el 2026-12-04).** Crear la tarea en `pm_taskleaflet`
  falla por el trigger `tg_after_taskleaflet_insert` ("TRIGGER command denied") y no se dan privilegios de TRIGGER a
  usuarios de aplicación. Mientras tanto, cada correo sale del buzón de marketing con **copia y `Reply-To` a quien lo
  aprobó**: la respuesta del prospecto le llega directo. Se reactiva solo si el DBA corrige el `DEFINER` del trigger.
- **Swagger en QA:** abierto sin token; decidir con el equipo CRM (`TODO` en `SecurityConfig`).
- **Registro de depuración** `[DEBUG run]` en `SearchController`: enmascara el token, pero conviene quitarlo antes de
  producción.
