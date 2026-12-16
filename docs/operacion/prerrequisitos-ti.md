# Prerrequisitos de TI para Prospección IA

- **Tarea:** 1.11 (también prepara la 1.12, calentamiento del buzón, y la 2.6, llaves en AWS SSM)
- **Responsable:** TI
- **Decisión tomada (2026-11-25):** el buzón de prospección es de **Microsoft 365** y el sistema lo usa con
  **Microsoft Graph API** (`MAILBOX_PROVIDER=graph`).
- **Fecha límite:** vencida (era 30/10/2026). El calentamiento del buzón (1.12) dura 15 días hábiles y no puede
  empezar sin esto: cada día de atraso corre el volumen del piloto.

Las pantallas y los nombres de permisos son los de Microsoft a la fecha de este documento. TI los verifica en la
documentación vigente de Microsoft antes de aplicarlos.

## 1. Dominio secundario

- Un dominio **distinto** del principal de GTC, para que si cae en spam no afecte los correos de cotizaciones ni los
  del día a día. Por ejemplo, una variante del nombre de la empresa (lo eligen TI y comercial).
- Agregado y verificado en el centro de administración de Microsoft 365 (Configuración → Dominios).
- El sitio web del dominio redirige al sitio principal de GTC, para que quien lo revise vea una empresa real.

## 2. Buzones

| Buzón | Para qué |
|---|---|
| Principal (por ejemplo `prospeccion@<dominio secundario>`) | Envía los correos aprobados y recibe las respuestas, los rebotes y las quejas. Con licencia de Exchange Online, **separado del buzón de cotizaciones** |
| Respaldo (segundo buzón en el mismo dominio) | Se calienta en paralelo (1.12) para seguir enviando si el principal tiene problemas de reputación |

Ambos a nombre de una persona real de comercial (nombre y firma), no como "noreply". El sistema envía con el nombre
"Equipo Comercial GTC" (`MAILBOX_FROM_NAME`).

## 3. Registros DNS del dominio secundario

| Registro | Valor en Microsoft 365 |
|---|---|
| MX | `<dominio>.mail.protection.outlook.com`, el valor exacto que muestra el centro de administración |
| SPF (TXT en la raíz) | `v=spf1 include:spf.protection.outlook.com -all` |
| DKIM | Dos CNAME, `selector1._domainkey` y `selector2._domainkey`, con los valores que muestra Microsoft Defender (Correo electrónico y colaboración → Directivas → DKIM). Después, **activar la firma** del dominio |
| DMARC (TXT en `_dmarc`) | `v=DMARC1; p=none; rua=mailto:<buzón que reciba los reportes>` |
| Autodiscover (CNAME) | `autodiscover.outlook.com`, si el centro de administración lo pide |

Sobre DMARC: se empieza en `p=none` para recibir reportes sin bloquear nada. Al terminar el calentamiento, si los
reportes están limpios, se pasa a `p=quarantine`.

**Cómo comprobarlo:** enviar un correo de prueba desde el buzón a una cuenta de Gmail. En "Mostrar original" deben
aparecer `SPF: PASS`, `DKIM: PASS` y `DMARC: PASS`.

## 4. Permiso para que el sistema envíe y lea el buzón (Microsoft Graph)

El sistema arma cada correo (cuerpo, pie legal, enlace de baja, encabezados) y lo entrega por Graph. Después lee lo
que llega al buzón para reconocer respuestas, rebotes y quejas. No usa SMTP ni IMAP.

| Paso | Qué hace TI |
|---|---|
| Registro de aplicación | En Microsoft Entra ID → Registros de aplicaciones, crear "Prospección IA - GTC" (un solo inquilino) |
| Permisos | Permisos de **aplicación** (no delegados) de Microsoft Graph: `Mail.Send` (enviar) y `Mail.Read` (leer respuestas y rebotes). Dar el **consentimiento de administrador** |
| Restricción (obligatoria) | Limitar la aplicación **solo a los buzones de prospección** (principal y respaldo), con RBAC para aplicaciones en Exchange Online (o la directiva de acceso de aplicación, si es la que use GTC). Sin esto, la aplicación podría leer cualquier buzón de la empresa |
| Credencial | **Certificado** (recomendado) o secreto de cliente. Si es secreto, anotar cuándo vence: el envío se detiene ese día si no se renueva |
| Comprobación | Con la restricción puesta, la aplicación puede leer el buzón de prospección y **no** puede leer otro buzón (por ejemplo, el de TI) |

Límite de Exchange Online (verificar el vigente): unos 10.000 destinatarios diarios por buzón. El sistema usa un
límite propio mucho menor (`DAILY_SEND_LIMIT`, pestaña Configuración) que sube durante el calentamiento.

## 5. Facturación de Gemini

- La llave de la API de Gemini debe pertenecer a un proyecto de Google Cloud **con facturación activa**.
- En el uso gratuito, Google puede usar las solicitudes para mejorar sus productos y pide no enviar datos personales;
  el sistema sí envía datos de los contactos. Detalle en el documento "Marco legal y de políticas para la
  prospección automatizada".
- Antes del piloto se pone un tope de gasto o una alerta de presupuesto en ese proyecto.

## 6. Dónde se entregan las credenciales (tarea 2.6)

Todas van en **AWS SSM Parameter Store como `SecureString`**. Nunca por chat, correo ni en el código. Nombres
propuestos (TI los confirma; siguen la ruta que ya usa el CRM, `/config/gtcproject/...`):

| Parámetro | Contenido |
|---|---|
| `/config/gtcproject/prospeccion/apollo-api-key` | Llave de Apollo (plan de pago) |
| `/config/gtcproject/prospeccion/hunter-api-key` | Llave de Hunter |
| `/config/gtcproject/prospeccion/gemini-api-key` | Llave de Gemini con facturación |
| `/config/gtcproject/prospeccion/unsubscribe-secret` | Secreto aleatorio de 32 bytes o más para firmar los enlaces de baja |
| `/config/gtcproject/prospeccion/mailbox/<buzón>` | JSON de la aplicación de Entra: `{"tenantId": "...", "clientId": "...", "mailbox": "prospeccion@<dominio>", "clientSecret": "..."}` o, con certificado, el certificado en lugar de `clientSecret` |

El rol con el que corre `msa-prospeccion-crm` en AWS necesita `ssm:GetParameter` sobre
`/config/gtcproject/prospeccion/*` y el permiso de descifrado (`kms:Decrypt`) de esa llave. La ruta del buzón se
carga en la configuración del tenant (`MAILBOX_SSM_KEY`); la carga Desarrollo cuando TI avise.

## 7. Leer respuestas, rebotes y quejas con Microsoft Graph (tarea 5.4)

El envío sale por SMTP con OAuth. **Leer** lo que llega al buzón se hace con Microsoft Graph, con la misma aplicación de
Entra. Solo se lee: el sistema no marca, mueve ni borra mensajes.

**1. Permiso en Entra** (TI): en la aplicación, *Permisos de API* → *Microsoft Graph* → **Permisos de la aplicación** →
`Mail.Read` → *Conceder consentimiento de administrador*. Sin esto Graph responde 403.

**2. Limitarlo al buzón de prospección** (TI, obligatorio antes del piloto). `Mail.Read` de aplicación, sin más, deja
leer **todos los buzones de la organización**. Se restringe en Exchange Online con una política de acceso de aplicación
(o con RBAC para aplicaciones, que es el reemplazo que recomienda Microsoft; TI elige el que use hoy):

```powershell
Connect-ExchangeOnline
# Grupo de seguridad con correo habilitado que contiene SOLO el buzón de prospección
New-ApplicationAccessPolicy -AppId <client-id de la aplicación> -PolicyScopeGroupId <grupo@dominio> `
    -AccessRight RestrictAccess -Description "Prospeccion IA: solo el buzón de prospección"
Test-ApplicationAccessPolicy -Identity notificaciones@gtccorporation.com -AppId <client-id>   # debe decir Granted
Test-ApplicationAccessPolicy -Identity <otro buzón cualquiera> -AppId <client-id>             # debe decir Denied
```

> **Cuidado si la aplicación se comparte.** La política restringe a la aplicación para *todo* su acceso a correo. Si la
> misma aplicación la usa otro sistema (por ejemplo GTCAudit) para leer otros buzones, esa lectura dejaría de funcionar.
> Lo más limpio es una aplicación de Entra **solo para Prospección IA**. Si se comparte, el grupo debe incluir los
> buzones que ya usa el otro sistema, o no se aplica la restricción hasta resolverlo.

**3. Encenderlo** (Desarrollo, en el `.env` o las variables del ambiente):

```
MAILBOX_READ_VIA_GRAPH=true
MAILBOX_FROM_ADDRESS=notificaciones@gtccorporation.com   # el buzón que se lee
PROSPECCION_JOBS_ENABLED=true                            # el job que lo lee cada 15 minutos
```

**4. Probarlo**: enviar un correo de prueba a una dirección permitida, responderlo desde esa cuenta y, en el mini front con
`?herramientas`, o con `POST /api/dev/mailbox/sync` (solo perfil local), leer el buzón. La respuesta debe aparecer como "Respondió" y pasar al
vendedor. Para un rebote, enviar a una dirección que no existe en un dominio real de la organización.

| Si en el log aparece | Causa |
|---|---|
| `Microsoft Graph no deja leer el buzón (403)` | Falta `Mail.Read` de aplicación, el consentimiento, o la política no incluye al buzón |
| `Microsoft Graph no encuentra el buzón (404)` | `MAILBOX_FROM_ADDRESS` no es un buzón real |
| `Microsoft no entregó el token ... AADSTS...` | Secreto vencido o incorrecto (el código AADSTS dice cuál) |

## Lista de entrega

| # | Entregable | Responsable | Listo |
|---|---|---|---|
| 1 | Decisión: Microsoft 365 con Microsoft Graph | Comercial y Desarrollo | ☑ 2026-11-25 |
| 2 | Dominio secundario registrado y verificado en Microsoft 365 | TI | ☐ |
| 3 | Buzón principal y de respaldo, con licencia de Exchange Online | TI | ☐ |
| 4 | MX, SPF, DKIM y DMARC publicados y comprobados (PASS) | TI | ☐ |
| 5 | Aplicación de Entra con `Mail.Send` y `Mail.Read`, consentimiento y **restringida a los buzones de prospección** (sección 7) | TI | ☐ |
| 6 | Proyecto de Gemini con facturación y alerta de gasto | TI | ☐ |
| 7 | Credenciales en AWS SSM y permiso del rol del servicio | TI | ☐ |
| 8 | Aviso a Desarrollo para empezar el calentamiento (1.12) | TI | ☐ |

## Qué ya está listo del lado del sistema

- Armar el correo y leer lo que llega en MIME, igual para cualquier proveedor
  ([envio-de-correos.md](../negocio/envio-de-correos.md)). Probado de punta a punta con Mailpit.
- Despachador con reintentos, horario de la Ley 2300, límite diario y espaciado.
- Leer el buzón con Microsoft Graph (tarea 5.4): construido y probado con un servidor que imita a Graph. Falta probarlo
  con el buzón real: depende del permiso `Mail.Read` (sección 7).
