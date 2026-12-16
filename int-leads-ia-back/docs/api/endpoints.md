# Endpoints de msa-prospeccion-crm (tarea 8.2)

- **Estado:** v1. Cubre todos los endpoints del servicio (46), revisados contra el código el 2026-12-10.
- **Última actualización:** 2026-12-10
- **Para quién:** quien integra el front, prueba la API (QA) o da soporte.

## Dónde se ve la documentación viva

Swagger se genera solo con springdoc a partir de los controladores (`@Tag` y `@Operation`). Swagger no muestra qué
permiso exige cada endpoint: para eso, la columna **Permiso** de las tablas de abajo (sale del `@PreAuthorize` de cada
método).

| Ambiente | Swagger UI | JSON (OpenAPI 3) |
|---|---|---|
| Local | `http://localhost:8099/msa-prospeccion/swagger-ui.html` | `http://localhost:8099/msa-prospeccion/v3/api-docs` |
| QA | Mismas rutas detrás del gateway (pendiente decidir si queda abierto, ver `SecurityConfig`) | |
| Producción | **Apagado** (`application-prod.yml`: `springdoc.*.enabled=false`) | |

Para probar con token en Swagger: generar uno con `python tools/token-local/generar_token.py` y pegarlo en
**Authorize**. La colección de Bruno (`tools/bruno`) tiene un ejemplo por endpoint.

Para guardar el contrato junto con una entrega:

```powershell
curl.exe -s http://localhost:8099/msa-prospeccion/v3/api-docs -o build\openapi.json
```

## Convenciones

- Todas las rutas viven bajo el prefijo **`/msa-prospeccion`** (context path); en las tablas se omite.
- `/api/**` exige `Authorization: Bearer <JWT del CRM>`. El tenant sale del claim `db_code` y el usuario de `sub`;
  nunca de un parámetro.
- Respuesta estándar `GeneralReponse`:

  ```json
  { "success": true, "messageKey": "lblSuccess", "detail": null, "data": { } }
  ```

  `messageKey` es siempre una clave `lbl*`; el texto lo pone el front (`prospeccion-ia.textos.ts`) o `msa-params-crm`.
- Las listas paginadas aceptan `page` (desde 0), `size` (20 por defecto) y devuelven `content`, `totalElements`,
  `number`, `first` y `last`.
- Fechas y horas que se muestran al usuario: hora de Colombia. En base de datos: UTC.

### Errores

| HTTP | `messageKey` | Cuándo |
|---|---|---|
| 400 | `lblValidationError` | Falta un campo o no cumple su validación |
| 400 | `lblProfileMissing`, `lblBaseMessageMissing`, `lblConfigMissing`, `lblProfileInvalid`, `lblPendingValidation` | La configuración del tenant está incompleta o mal escrita |
| 400 | `lblSearchNotUnderstood`, `lblSearchFiltersEmpty` | La búsqueda no tiene a quién buscar |
| 400 | `lblDraftNotValid`, `lblDraftNotPending`, `lblDraftAlreadyApproved`, `lblContactWithoutEmail`, `lblContactSuppressed` | El borrador no se puede editar, aprobar o enviar |
| 400 | `lblCreditLimit` | Se llegó al tope de créditos de la campaña o del mes |
| 401 | `lblUnauthorized` | Sin token, vencido o firmado con otra clave |
| 403 | `lblAccessDenied` | El usuario no tiene la operación que exige el endpoint |
| 403 | `lblTenantNotAllowed` | El `db_code` del token no está en `PROSPECCION_TENANTS_ENABLED` o el header `X-Tenant-Database-Code` no coincide |
| 404 | `lblNotFound` | El registro no existe en el tenant |
| 409 | `lblConflict` | Otra persona cambió el borrador, la persona ya se está desbloqueando o el desbloqueo llegó al tope de créditos |
| 502 | `lblExternalServiceError` | Apollo, Hunter, Gemini o el buzón no respondieron |
| 500 | `lblUnexpectedError` | Error no controlado (queda en el log con su traza) |

## Permisos

Cada endpoint exige una de las cuatro operaciones del módulo (detalle en
[docs/negocio/permisos.md](../negocio/permisos.md)): **VER** (solo lectura), **EJECUTAR** (buscar y campañas),
**APROBAR** (borradores; aprobar envía el correo) y **CONFIGURAR** (configuración y pruebas). **Público** = sin JWT.

## Catálogo

Columnas: método, ruta (sin `/msa-prospeccion`), permiso y qué hace. 💳 = puede gastar créditos de Apollo o Hunter.

### Búsqueda (`SearchController`)

| Método | Ruta | Permiso | Qué hace |
|---|---|---|---|
| POST | `/api/search/interpret` | EJECUTAR | Convierte la frase (`naturalQuery`, máx. 1000) en filtros de Apollo con Gemini. 0 créditos de Apollo |
| POST | `/api/search/preview` | EJECUTAR | Total de Apollo y una muestra con los filtros. 0 créditos, no guarda nada |
| POST | `/api/search/run` | EJECUTAR | Guarda la búsqueda y la ejecuta en segundo plano. Con `SEARCH_MANUAL_UNLOCK=true` (por defecto) deja a las personas **por decidir** sin gastar créditos. Opcional: `scheduled` y `frequency` (`DAILY`/`WEEKLY`) para dejarla como campaña |
| GET | `/api/search/runs` | VER | Historial de búsquedas, la más reciente primero, con su embudo |
| GET | `/api/search/runs/{id}` | VER | Estado y embudo de una búsqueda (el front lo consulta para seguir su avance) |
| GET | `/api/search/runs/{id}/results` | VER | Qué pasó con cada persona nueva: `PENDIENTE`, `EN_PROCESO`, `CREADO`, `SIN_CORREO`, `EXCLUIDO`, `DESCARTADO_PM`, `DESCARTADO_IA` |
| POST | `/api/search/candidates/{id}/unlock` | EJECUTAR | 💳 Desbloquea a una persona pendiente: consigue y verifica el correo, crea el prospecto en el CRM y redacta el borrador. 409 si ya se está desbloqueando o si se llegó al tope de créditos (la persona sigue pendiente) |
| POST | `/api/search/candidates/{id}/discard` | EJECUTAR | Descarta a una persona pendiente. 0 créditos; no vuelve a aparecer |
| PATCH | `/api/search/runs/{id}/schedule` | EJECUTAR | Activa o pausa la campaña (`scheduled`) y cambia su frecuencia (`DAILY`/`WEEKLY`) |

### Borradores (`DraftController`)

| Método | Ruta | Permiso | Qué hace |
|---|---|---|---|
| GET | `/api/drafts` | VER | Bandeja: última versión de cada contacto, la más reciente primero. Filtro `status` (catálogo 601) |
| GET | `/api/drafts/{id}` | VER | Un borrador con contacto, empresa, avisos de las reglas y turno de envío si está aprobado |
| PUT | `/api/drafts/{id}` | APROBAR | Guarda la edición como versión nueva. Pide `subject`, `body` (HTML, se sanitiza) y la `version` abierta; 409 si otra persona guardó antes |
| POST | `/api/drafts/{id}/approve` | APROBAR | Aprueba la última versión y la pone en la cola de envío con su turno (Ley 2300). **Aprobar = enviar** |
| POST | `/api/drafts/{id}/discard` | APROBAR | Descarta con `reason` obligatorio (máx. 500) |
| GET | `/api/drafts/contacts/{pmLeafletContactId}/versions` | VER | Todas las versiones del borrador de un contacto, la más nueva primero |
| POST | `/api/drafts/contacts/{pmLeafletContactId}/generate` | APROBAR | Gemini redacta una versión nueva; `instructions` opcional (máx. 1000), por ejemplo "más formal" |
| POST | `/api/drafts/preview` | CONFIGURAR | Prueba de redacción con un contacto inventado. No guarda nada |

### Configuración (`ConfigController`) y calificación (`QualificationController`)

| Método | Ruta | Permiso | Qué hace |
|---|---|---|---|
| GET | `/api/config` | VER | Configuración vigente del tenant (o valores por defecto si nunca se guardó) |
| PUT | `/api/config` | CONFIGURAR | Guarda una versión nueva y la deja vigente. Valida el perfil de interés y rechaza marcas `[validar]` |
| GET | `/api/config/versions` | VER | Historial de versiones con quién y cuándo guardó |
| GET | `/api/config/versions/{id}` | VER | Contenido completo de una versión |
| POST | `/api/qualification/preview` | CONFIGURAR | Prueba del puntaje con IA con hasta 10 contactos inventados. No guarda nada |

### Seguimiento y cifras

| Método | Ruta | Permiso | Qué hace |
|---|---|---|---|
| GET | `/api/dashboard` | VER | Embudo y tasas del periodo (`from`, `to` en AAAA-MM-DD; `searchRunId` opcional) y pendientes de hoy |
| GET | `/api/credits` | VER | Créditos del mes por proveedor: usados, topes, costo estimado y estado (`OK`, `WARNING`, `EXCEEDED`) |
| GET | `/api/prospects` | VER | Contactos creados por el módulo. Filtros `searchRunId`, `status`, `minScore` |
| GET | `/api/sending/status` | VER | Estado de la cola y de la ventana de la Ley 2300: ventana abierta o no, próxima apertura, festivo de hoy, límite diario (0 = pausado), espaciado, conteos por estado, próximo turno, proveedor del buzón y día del calentamiento |
| GET | `/api/sending/preview` | VER | Turnos que tendrían `count` correos (1 a 200) aprobados ahora o desde `from`. No guarda nada |
| GET | `/api/sending/holidays` | VER | Festivos de Colombia del año (`year` opcional) |
| GET | `/api/suppressions` | VER | Lista de bloqueo: bajas, rebotes duros y quejas, la más reciente primero |

### Público, sin JWT (`UnsubscribeController`, `OpenPixelController`)

El gateway debe dejar pasar estas rutas sin token (ver `tools/entrega-crm`).

| Método | Ruta | Permiso | Qué hace |
|---|---|---|---|
| GET | `/public/unsubscribe` | Público | Página de confirmación de la baja (`?t=` token firmado). No da de baja por sí sola |
| POST | `/public/unsubscribe` | Público | Da de baja el correo del envío: botón de la página o baja en un clic de Gmail u Outlook |
| GET | `/public/open/{token}` | Público | Píxel de apertura. Siempre responde la imagen; solo registra con `OPEN_PIXEL_ENABLED=true` (apagado) |

### Herramientas locales (solo perfil `local`)

No existen en QA ni en producción (`@Profile("local")`). Sirven para probar sin esperar a los jobs.

| Método | Ruta | Permiso | Qué hace |
|---|---|---|---|
| GET | `/api/dev/whoami` | Autenticado | Roles del token y operaciones del módulo de quien llama (para entender un 403) |
| POST | `/api/dev/apollo/search` | CONFIGURAR | Búsqueda directa en Apollo. 0 créditos |
| POST | `/api/dev/email-discovery` | CONFIGURAR | 💳 Consigue y verifica el correo de una persona de Apollo |
| POST | `/api/dev/email-discovery/hunter` | CONFIGURAR | 💳 Solo Hunter, con nombre, apellido y dominio |
| POST | `/api/dev/drafts/demo` | CONFIGURAR | Crea un contacto `[DEMO]` inventado y le redacta el borrador |
| DELETE | `/api/dev/drafts/demo` | CONFIGURAR | Borra los contactos `[DEMO]` y todo lo suyo |
| GET | `/api/dev/drafts/{draftId}/unsubscribe-link` | CONFIGURAR | Enlace de baja del envío de un borrador aprobado |
| POST | `/api/dev/mailbox/dispatch` | CONFIGURAR | Envía ya lo que está en cola, sin esperar turno ni ventana |
| POST | `/api/dev/mailbox/sync` | CONFIGURAR | Lee el buzón ya y pasa al vendedor a quien respondió |
| POST | `/api/dev/mailbox/drafts/{draftId}/mark-sent` | CONFIGURAR | Marca como enviado sin enviar |
| POST | `/api/dev/mailbox/drafts/{draftId}/simulate` | CONFIGURAR | Simula un mensaje que llega al buzón (respuesta, rebote, baja...) |
| POST | `/api/dev/search/run-scheduled` | CONFIGURAR | Repite ya las campañas activas (`force=false`: solo las que tocan hoy) |
| DELETE | `/api/dev/search/data` | CONFIGURAR | Borra las búsquedas y todo lo que crearon |

### Salud

| Método | Ruta | Permiso | Qué hace |
|---|---|---|---|
| GET | `/actuator/health` | Público | `{"status":"UP"}`. También `/actuator/health/liveness` y `/readiness` |
| GET | `/actuator/info` | Público | Información del servicio |

## Cómo agregar un endpoint

1. `@PreAuthorize` con una de las expresiones de `ProspeccionOperations` (lo exige `EndpointPermissionsTest`).
2. `@Operation(summary = "...")` que diga qué hace en una frase, para que se lea en Swagger.
3. Una fila en la tabla de este documento, con el mismo permiso.
4. Un ejemplo en la colección de Bruno (`tools/bruno/prospeccion-ia`).
