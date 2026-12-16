# Tablas nuevas del módulo (tarea 8.2)

- **Estado:** v1. Describe las 11 tablas `la_*` de `V1__prospeccion.sql` (modelo de datos v3.5) y los catálogos 600 a
  606 de `V2__catalogos_y_etiquetas.sql`, revisados contra los scripts el 2026-12-10.
- **Última actualización:** 2026-12-10
- **Para quién:** el equipo de base de datos del CRM, quien da soporte con SQL y quien cambia el modelo.

## Lo esencial

- Las tablas `la_*` viven en la **base de cada tenant**, junto a las del CRM. Hibernate nunca las crea ni las altera
  (`ddl-auto: none`): se crean con los scripts de `src/main/resources/db/scripts`.
- El módulo **no es dueño** de las tablas del CRM (`pm_*`, `sc_user`, `sy_*`): las lee y, para crear prospectos y
  tareas, llama a `msa-cotizaciones`. Las `la_*` las **extienden** con lo que el CRM no guarda.
- Todas las referencias son FK reales. Llaves únicas `UK_<TABLA>_IDXnn`, foráneas `FK_<TABLA>_IDXnn` e índices
  `IX_<TABLA>_IDXnn`.
- Fechas de negocio (`SCHEDULED_AT`, `SENT_AT`, `OCCURRED_AT`) en **UTC**. Las fechas de auditoría son el `ID` del día
  en `sy_datetable`, como en el resto del CRM.
- Nunca se registra un correo completo en el log: para identificar a alguien se usa el `ID` de `pm_leafletcontact`.

## Scripts y orden

| Script | Cuándo se ejecuta | Qué hace |
|---|---|---|
| `V1__prospeccion.sql` | Una vez por tenant, antes que todo | Crea las 11 tablas `la_*` |
| `V2__catalogos_y_etiquetas.sql` | Después de V1. Revisar `@login_creador` y `@idioma_id` | Catálogos 600 a 606 en `sy_mastertable` y etiquetas `lbl*` (TABLECODE 300/301 y `sy_relationshiplabel`). Se detiene sin insertar si faltan el idioma, el usuario o la fecha de hoy, o si los TABLECODE ya están en uso |
| `V3__evento_paso_al_vendedor.sql` | Solo bases creadas antes de la tarea 5.6 | Agrega el evento 603/6 "Pasó al vendedor". Se puede repetir |
| `V4__desbloqueo_por_el_pm.sql` | Solo bases creadas con un V1 anterior al desbloqueo por la PM | Agrega `la_apolloseen.CANDIDATE` y los resultados `PENDIENTE`, `EN_PROCESO`, `DESCARTADO_PM` |

Una base nueva solo necesita **V1 y V2**: ya traen lo de V3 y V4. Requiere MySQL 8.0.16 o superior (por los `CHECK` y
el índice por expresión de `la_tenantconfig`). Pasos y comandos en el [runbook](../operacion/runbook.md#alta-de-un-tenant).

## Relaciones

```mermaid
erDiagram
    la_tenantconfig ||--o{ la_searchrun : "configuración usada"
    la_searchrun ||--o{ la_searchrun : "campaña -> ejecuciones"
    la_searchrun ||--o{ la_apolloseen : "personas vistas"
    la_searchrun ||--o{ la_contactext : "origen"
    la_searchrun ||--o{ la_creditledger : "gasto"
    pm_leaflet ||--o| la_leafletext : "empresa"
    pm_leafletcontact ||--o| la_contactext : "contacto"
    pm_leafletcontact ||--o{ la_evidence : "origen de cada dato"
    pm_leafletcontact ||--o{ la_draft : "versiones del correo"
    pm_leafletcontact ||--o| la_apolloseen : "si se creó"
    la_draft ||--o| la_sendqueue : "envío"
    la_sendqueue ||--o{ la_emailevent : "eventos"
    la_sendqueue ||--o{ la_suppression : "originó la baja"
```

Camino de una persona: `la_apolloseen` (Apollo la trajo) → al desbloquearla, `pm_leafletcontact` + `la_contactext` +
`la_evidence` → `la_draft` (una fila por versión) → al aprobar, `la_sendqueue` → `la_emailevent` (enviado, respuesta,
rebote, baja...) → si pidió la baja, rebotó o se quejó, `la_suppression`.

## Columnas comunes

Todas las tablas `la_*` tienen estas columnas; no se repiten abajo.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `ID` | INT(11) | No | Llave primaria, autoincremental |
| `CREATEDDATE` | INT(11) | No | Día de creación → `sy_datetable.ID` (RESTRICT) |
| `CREATEDBY` | INT(11) | No | Quién creó → `sc_user.ID`. En las ejecuciones automáticas de una campaña, quien creó la campaña |
| `LASTUPDATEDDATE` | INT(11) | Sí | Día del último cambio → `sy_datetable.ID` |
| `LASTUPDATEDBY` | INT(11) | Sí | Quién hizo el último cambio → `sc_user.ID` |

## Tablas

### la_tenantconfig

Configuración del robot por tenant, **versionada**: cada vez que se guarda en la pantalla se crea una fila nueva y solo
una tiene `FLGACTIVE = 1` (lo garantiza `UK_LA_TENANTCONFIG_IDX01`, un índice único sobre una expresión).

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `PROFILE_OF_INTEREST` | TEXT | Sí | JSON del perfil de interés: qué vende la empresa, exclusiones y días para volver a contactar ([perfil-de-interes.md](../negocio/perfil-de-interes.md)) |
| `BASE_MESSAGE` | TEXT | Sí | Correo modelo que Gemini adapta a cada persona ([mensaje-base.md](../negocio/mensaje-base.md)) |
| `SCORE_THRESHOLD` | INT(11) | Sí | Puntaje mínimo (0-100). Solo se usa con la calificación con IA encendida (`QUALIFICATION_ENABLED`, apagada) |
| `DAILY_SEND_LIMIT` | INT(11) | Sí | Correos por día. Vacío = 20. **0 = envío pausado**. Durante el calentamiento manda el escalón del día si es menor |
| `MIN_SPACING_SECONDS` | INT(11) | Sí | Espera mínima entre correos. Vacío = 120 |
| `MAILBOX_SSM_KEY` | VARCHAR(255) | Sí | Nombre del parámetro SSM del buzón (nunca la credencial). Solo lo exige el proveedor `gmail`; con `graph` (el elegido) o `smtp` las credenciales salen de las variables del servicio |
| `COMPANY_LINKEDIN_URL` | VARCHAR(500) | Sí | LinkedIn de la empresa para el pie del correo. Fuera del diagrama v3.5 |
| `FLGACTIVE` | TINYINT(1) | No | 1 = versión vigente |

### la_searchrun

Cada búsqueda ejecutada, a mano o por una campaña.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `TENANTCONFIGID` | INT(11) | No | Versión de la configuración usada → `la_tenantconfig` |
| `PM_LISTCONTACTID` | INT(11) | Sí | Lista del CRM donde quedan los contactos → `pm_list_contact` |
| `NATURAL_QUERY` | VARCHAR(1000) | Sí | Lo que escribió la persona. Vacío si usó solo filtros |
| `FILTERS_JSON` | JSON | No | Filtros enviados a Apollo (cargos, niveles, ubicaciones, sectores, tamaños, palabras clave) |
| `FOUND_COUNT` | INT(11) | No | Personas que Apollo tiene con esos filtros |
| `NEW_COUNT` | INT(11) | No | Personas nuevas traídas (las ya vistas en `la_apolloseen` no cuentan) |
| `QUALIFIED_COUNT` | INT(11) | No | Personas que pasaron el puntaje (con la calificación apagada, todas las no excluidas) |
| `MT_STATUSID` | INT(11) | No | Estado → `sy_mastertable` catálogo **600** |
| `ERROR_DETAIL` | TEXT | Sí | Por qué falló o terminó con observaciones (por ejemplo, tope de créditos) |
| `FLG_SCHEDULED` | TINYINT(1) | No | 1 = campaña activa: el job la repite. Fuera del diagrama v3.5 |
| `SCHEDULE_FREQUENCY` | VARCHAR(10) | Sí | `DAILY` (cada día hábil) o `WEEKLY` (una vez por semana). Fuera del diagrama v3.5 |
| `PARENT_SEARCHRUNID` | INT(11) | Sí | Campaña que originó esta ejecución automática → `la_searchrun`. Fuera del diagrama v3.5 |

### la_apolloseen

Memoria de Apollo: cada persona que trajo una búsqueda, **una sola vez por tenant** (`UK` sobre `PROVIDER_ID`). Evita
pagar dos veces por la misma persona y guarda la decisión de la PM.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `PROVIDER_ID` | VARCHAR(100) | No | ID de la persona en Apollo |
| `RESULT` | VARCHAR(20) | No | `PENDIENTE` (por decidir), `EN_PROCESO` (desbloqueando), `CREADO` (contacto con borrador), `SIN_CORREO`, `EXCLUIDO`, `DESCARTADO_PM`, `DESCARTADO_IA` |
| `SCORE` | INT(11) | Sí | Puntaje de la IA, si estaba encendida |
| `SEARCHRUNID` | INT(11) | No | Búsqueda que la trajo → `la_searchrun` |
| `PM_LEAFLETCONTACTID` | INT(11) | Sí | Contacto creado en el CRM → `pm_leafletcontact`. Null si no se creó |
| `CANDIDATE` | TEXT | Sí | JSON con lo que mostró Apollo (nombre, cargo, empresa) mientras la PM decide. De quien no se contacta no se guardan más datos |

### la_contactext

Lo que el CRM no guarda del contacto. Uno a uno con `pm_leafletcontact`.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `PM_LEAFLETCONTACTID` | INT(11) | No | Contacto del CRM → `pm_leafletcontact` (único) |
| `PROVIDER_ID` | VARCHAR(100) | No | ID de la persona en Apollo (único) |
| `TITLE` | VARCHAR(255) | Sí | Cargo |
| `SENIORITY` | VARCHAR(50) | Sí | Nivel del cargo según Apollo (catálogo 605, `SHORTCUT`) |
| `LINKEDIN_URL` | VARCHAR(500) | Sí | Perfil de LinkedIn |
| `EMAIL_SOURCE` | VARCHAR(20) | Sí | De dónde salió el correo: `APOLLO` o `HUNTER` |
| `EMAIL_VERIFICATION` | VARCHAR(30) | Sí | Resultado de la verificación: estado de Apollo (por ejemplo `verified`) o de Hunter (`valid`, `accept_all`) |
| `SCORE` | INT(11) | Sí | Puntaje de la IA, si estaba encendida |
| `SCORE_REASON` | VARCHAR(500) | Sí | Por qué ese puntaje |
| `MODEL` | VARCHAR(100) | Sí | Modelo de Gemini que calificó |
| `PROMPT_VERSION` | VARCHAR(30) | Sí | Versión del prompt de calificación |
| `SEARCHRUNID` | INT(11) | Sí | Búsqueda de origen → `la_searchrun` |

### la_leafletext

Datos de la empresa que trae Apollo. Uno a uno con `pm_leaflet`.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `PM_LEAFLETID` | INT(11) | No | Prospecto (empresa) del CRM → `pm_leaflet` (único) |
| `PROVIDER_ID` | VARCHAR(100) | Sí | ID de la organización en Apollo (único) |
| `COMPANY_DOMAIN` | VARCHAR(255) | Sí | Dominio web (único). Sirve para no contactar dos veces la misma empresa |
| `INDUSTRY` | VARCHAR(150) | Sí | Sector |
| `COMPANY_SIZE` | VARCHAR(30) | Sí | Rango de empleados |
| `CITY` | VARCHAR(150) | Sí | Ciudad |
| `COMPANY_LINKEDIN_URL` | VARCHAR(500) | Sí | LinkedIn de la empresa |

### la_evidence

De dónde salió cada dato del contacto (trazabilidad para la Ley 1581). Una fila por contacto, fuente y campo.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `PM_LEAFLETCONTACTID` | INT(11) | No | Contacto → `pm_leafletcontact` |
| `SOURCE` | VARCHAR(30) | No | Fuente: `APOLLO`, `HUNTER`... |
| `FIELD` | VARCHAR(50) | No | Campo: `first_name`, `title`, `organization_name`, `industry`, `company_size`, `city`, `organization_city`, `email` |
| `VALUE` | VARCHAR(1000) | Sí | Valor recibido |
| `SOURCE_URL` | VARCHAR(500) | Sí | Enlace a la fuente, si existe |

### la_draft

Borradores de correo. **Cada versión es una fila** (`UK` sobre contacto + versión): editar o redactar de nuevo crea la
versión siguiente y la anterior queda como historial.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `PM_LEAFLETCONTACTID` | INT(11) | No | Contacto → `pm_leafletcontact` |
| `VERSION` | INT(11) | No | 1, 2, 3... La bandeja muestra la mayor |
| `SUBJECT` | VARCHAR(255) | No | Asunto |
| `BODY` | TEXT | No | Cuerpo en HTML sanitizado |
| `MT_STATUSID` | INT(11) | No | Estado → `sy_mastertable` catálogo **601** |
| `EDITED_BY_HUMAN` | TINYINT(1) | No | 1 = la escribió o corrigió una persona |
| `MODEL` | VARCHAR(100) | Sí | Modelo de Gemini que redactó. Fuera del diagrama v3.5 |
| `PROMPT_VERSION` | VARCHAR(30) | Sí | Versión de `prompts/draft-email.txt`. Fuera del diagrama v3.5 |
| `DISCARD_REASON` | VARCHAR(500) | Sí | Motivo al descartar. Fuera del diagrama v3.5 |
| `APPROVEDBY` | INT(11) | Sí | Quién aprobó → `sc_user`. Recibe copia del correo y la tarea si el contacto responde |
| `APPROVEDDATE` | INT(11) | Sí | Día de la aprobación → `sy_datetable` |

### la_sendqueue

Cola de envío: una fila por borrador aprobado (`UK` sobre `DRAFTID`).

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `DRAFTID` | INT(11) | No | Borrador aprobado → `la_draft` (único) |
| `RECIPIENT_EMAIL` | VARCHAR(320) | Sí | Destinatario en minúsculas. Fuera del diagrama v3.5 |
| `SCHEDULED_AT` | DATETIME | No | Turno asignado (UTC), dentro del horario de la Ley 2300 |
| `SENT_AT` | DATETIME | Sí | Cuándo salió (UTC) |
| `ATTEMPTS` | INT(11) | No | Intentos hechos (máximo `MAILBOX_MAX_ATTEMPTS`, 3) |
| `VERSION` | INT(11) | No | Bloqueo optimista: dos instancias no envían el mismo correo |
| `MT_STATUSID` | INT(11) | No | Estado → `sy_mastertable` catálogo **602** |
| `PROVIDER_ID` | VARCHAR(255) | Sí | ID del mensaje en Graph o Gmail |
| `THREAD_ID` | VARCHAR(255) | Sí | Conversación, para asociar las respuestas |

### la_emailevent

Lo que pasó con cada envío. `PROVIDER_ID` único: un mensaje del buzón se procesa una sola vez.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `SENDQUEUEID` | INT(11) | No | Envío → `la_sendqueue` |
| `MT_TYPEID` | INT(11) | No | Tipo → `sy_mastertable` catálogo **603** |
| `OCCURRED_AT` | DATETIME | No | Cuándo pasó (UTC) |
| `PROVIDER_ID` | VARCHAR(255) | Sí | ID del mensaje en el buzón. Null en la baja por enlace |

### la_suppression

Lista de bloqueo: correos a los que **nunca** se vuelve a escribir. Se consulta antes de crear un contacto y antes de
cada envío.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `EMAIL` | VARCHAR(320) | No | Correo en minúsculas (único) |
| `DOMAIN` | VARCHAR(255) | No | Dominio del correo |
| `MT_REASONID` | INT(11) | No | Motivo → `sy_mastertable` catálogo **604** |
| `SENDQUEUEID` | INT(11) | Sí | Envío que originó la baja → `la_sendqueue` |

### la_creditledger

Libro de créditos: cada gasto en Apollo o Hunter. De aquí salen los topes por campaña y por mes y las alertas.

| Columna | Tipo | Nulo | Descripción |
|---|---|---|---|
| `PROVIDER` | VARCHAR(20) | No | `APOLLO`, `HUNTER` o `GEMINI` |
| `OPERATION` | VARCHAR(50) | No | Qué se pagó: `PEOPLE_ENRICHMENT` (Apollo), `EMAIL_FINDER` o `EMAIL_VERIFIER` (Hunter) |
| `CREDITS` | DECIMAL(12,4) | No | Créditos gastados |
| `COST_USD` | DECIMAL(12,6) | Sí | Costo estimado (`APOLLO_CREDIT_COST_USD`, `HUNTER_CREDIT_COST_USD`) |
| `SEARCHRUNID` | INT(11) | Sí | Búsqueda que lo gastó → `la_searchrun`. Null si no fue de una búsqueda |
| `PM_LEAFLETCONTACTID` | INT(11) | Sí | Contacto por el que se gastó → `pm_leafletcontact` |

## Catálogos en sy_mastertable

`CODE '0'` es el encabezado del catálogo. El código del servicio usa el `CODE`, nunca el `ID`
(`MasterTableCodes.java`). Si el equipo CRM asigna otros TABLECODE, se cambian en ese archivo y en V2.

| TABLECODE | Columna | Valores (`CODE` = texto) |
|---|---|---|
| 600 | `la_searchrun.MT_STATUSID` | 1 Pendiente · 2 En ejecución · 3 Terminada · 4 Fallida |
| 601 | `la_draft.MT_STATUSID` | 1 Por revisar · 2 Aprobado · 3 Descartado · 4 Vencido |
| 602 | `la_sendqueue.MT_STATUSID` | 1 En cola · 2 Enviado · 3 Fallido · 4 Cancelado |
| 603 | `la_emailevent.MT_TYPEID` | 1 Enviado · 2 Respuesta · 3 Rebote · 4 Baja · 5 Apertura (aproximada) · 6 Pasó al vendedor |
| 604 | `la_suppression.MT_REASONID` | 1 Baja voluntaria · 2 Rebote duro · 3 Queja · 4 Exclusión manual |
| 605 | Filtro de nivel del cargo | 1 Dueño (`owner`) … 11 Practicante (`intern`). `SHORTCUT` = valor de Apollo |
| 606 | Filtro de tamaño de empresa | 1 "1 a 10" (`1,10`) … 8 "Más de 10.000" (`10001,`). `SHORTCUT` = rango de Apollo |

Catálogos del CRM que el módulo usa sin crearlos: 10 (tipo de medio de contacto, 5 = correo), 35 (tipo de
identificación), 221 (estado del prospecto), 246, 247, 248 y 251 (tipo, prioridad, periodicidad y estado de la tarea).

## Consultas útiles

```sql
-- Configuración vigente
SELECT ID, DAILY_SEND_LIMIT, MIN_SPACING_SECONDS, MAILBOX_SSM_KEY FROM la_tenantconfig WHERE FLGACTIVE = 1;

-- Embudo de una búsqueda por resultado
SELECT RESULT, COUNT(*) FROM la_apolloseen WHERE SEARCHRUNID = ? GROUP BY RESULT;

-- Cola de hoy por estado (catálogo 602)
SELECT mt.VALUE, COUNT(*) FROM la_sendqueue q JOIN sy_mastertable mt ON mt.ID = q.MT_STATUSID
WHERE q.SCHEDULED_AT >= UTC_DATE() GROUP BY mt.VALUE;

-- Créditos del mes por proveedor
SELECT c.PROVIDER, SUM(c.CREDITS) FROM la_creditledger c JOIN sy_datetable d ON d.ID = c.CREATEDDATE
WHERE d.DATE >= DATE_FORMAT(CURDATE(), '%Y-%m-01') GROUP BY c.PROVIDER;
```

## Cómo cambiar el modelo

1. Un script nuevo `V<n>__<qué>.sql` que solo agregue o altere (nunca editar uno ya aplicado en un tenant).
2. La entidad `*ET` y sus pruebas (`MultiTenantMysqlTest` y las e2e crean las tablas desde estos scripts).
3. La tabla o columna en este documento.
