# Envío de los correos (tarea 5.2)

- **Estado:** parte común lista y probada en local con Mailpit: armar el correo, enviarlo con turno, reintentos y
  marca de enviado o fallido, y leer lo que llega al buzón en MIME. Falta el conector de Microsoft Graph para el
  buzón de Microsoft 365 (decidido el 2026-11-25; credenciales con la 1.11): solo entrega y lee el MIME que ya arma el
  sistema.
- **Última actualización:** 2026-11-25

El único paso humano es aprobar el correo (5.1). Desde ahí todo es automático: el correo espera su turno en la cola
(5.3), sale por el buzón de prospección y su seguimiento (5.4) reconoce respuestas, rebotes y quejas.

## Qué lleva cada correo

| Parte | De dónde sale |
|---|---|
| Asunto y cuerpo | El borrador aprobado, limpio otra vez antes de enviar |
| Remitente | `MAILBOX_FROM_ADDRESS` con el nombre `MAILBOX_FROM_NAME` ("Equipo Comercial GTC") |
| LinkedIn de la empresa | `la_tenantconfig.COMPANY_LINKEDIN_URL` (pestaña Configuración). Si falta o no es https, ese renglón no sale |
| Pie legal | Plantilla [prospect-email.html](../../src/main/resources/templates/email/prospect-email.html) con `LEGAL_COMPANY_NAME`, `LEGAL_NIT`, `LEGAL_ADDRESS` y `LEGAL_PRIVACY_POLICY_URL` |
| Enlace de baja | Firmado por envío (5.5), en el pie y en los encabezados `List-Unsubscribe` y `List-Unsubscribe-Post` (baja en un clic: Gmail y Outlook muestran "Cancelar suscripción") |
| Message-ID | `<pia.<envío>.<aleatorio>@<dominio del buzón>>`: las respuestas y los rebotes lo repiten, así se sabe a qué envío pertenecen (5.4) |
| Versiones | Texto y HTML (`multipart/alternative`) |

Nada de esto lo escribe Gemini ni se puede borrar al editar el borrador.

**No se envía nada** mientras falte alguno de estos datos: remitente, NIT, dirección, enlace a la política de datos
o la página de baja. Un pie con "[completar]" tampoco sale. El log dice qué falta.

## Cómo sale

1. Con los jobs encendidos, el despachador revisa la cola **cada minuto** dentro del horario de la Ley 2300.
2. Toma el próximo correo con turno con `FOR UPDATE SKIP LOCKED`: si hay dos instancias del servicio, nunca envían el
   mismo.
3. Vuelve a revisar justo antes de enviar:
   - Si el contacto se dio de baja o rebotó mientras esperaba, el correo queda **Cancelado**.
   - Si el borrador ya no está aprobado, también queda **Cancelado**.
4. Arma el correo, lo entrega al buzón y lo deja **Enviado** con su evento (el Panel lo cuenta).
5. Respeta el **espaciado** entre correos, el **límite diario** y un tope de 10 correos por pasada.

| Si falla | Qué pasa |
|---|---|
| El buzón no responde (servidor caído, tiempo agotado) | Se reintenta a los 15 y a los 30 minutos. Al tercer intento queda **Fallido**. La pasada se detiene: no insiste con los demás |
| El servidor rechaza la dirección | **Fallido** de una vez: reintentar no sirve. Los demás siguen |
| El correo no se puede armar (por ejemplo, quedó una marca `{{nombre}}`) | **Fallido** de una vez, sin llegar al buzón |

Si el servicio se cayera justo después de entregar un correo y antes de guardarlo, ese correo podría salir dos veces.
Es el costo de no perder ninguno; en la operación normal no pasa.

## Proveedores

| `MAILBOX_PROVIDER` | Para qué |
|---|---|
| `none` | Sin buzón: los correos esperan en la cola |
| `smtp` | **Solo pruebas, con Mailpit.** Por seguridad solo acepta un servidor local; otro exige `SMTP_ALLOW_REMOTE_HOST=true` a propósito |
| `graph` | Buzón real de Microsoft 365 (decidido; credenciales con la 1.11). Usa las mismas piezas: el MIME que arma el sistema y el lector de MIME para lo que llega. `gmail` queda como alternativa |

## Probarlo en local con Mailpit

Mailpit es un buzón de prueba: atrapa todo lo que se le envía y **nunca lo entrega a nadie**.

1. Levantar Mailpit:

   ```powershell
   docker compose -f docker-compose.local.yml --profile correo up -d mailpit
   ```

2. En el `.env`: `MAILBOX_PROVIDER=smtp`. En local, el resto ya tiene valores de prueba: servidor `localhost:1025`,
   remitente `prospeccion@gtc-prueba.local` y un pie legal de prueba.
3. Reiniciar `msa-prospeccion`.
4. Aprobar uno o varios borradores. En el mini front, **Cola de Envío → Probar el Envío → Enviar Ya**: envía sin
   esperar el turno ni el horario, pero respeta el límite diario.
5. Ver los correos en **http://localhost:8025**: asunto, cuerpo, pie, encabezados y "Cancelar suscripción".
6. Seguimiento: en **Bandeja de Borradores**, abrir el aprobado, marcar **Por Mailpit** y simular una respuesta, un
   rebote o una queja. El mensaje viaja como correo real a Mailpit y el sistema lo lee de vuelta por el mismo camino
   que el buzón de verdad. **Leer el Buzón** vuelve a leerlo; lo ya procesado no se repite.

Prueba hecha el 2026-11-24, con contactos `[DEMO]` inventados y un Mailpit de prueba:
- 3 correos enviados con su Message-ID, `List-Unsubscribe` de un clic, pie legal, texto y HTML.
- Respuesta, rebote duro y queja leídos de vuelta por Mailpit y bien clasificados. Leer otra vez no repitió nada.
- El rebote y la queja dejaron sus direcciones en la lista de bloqueo, y la baja en un clic funcionó.
- Los logs no tienen ningún correo de persona.
- Con el buzón apagado apareció un error: "Enviar Ya" gastaba los tres intentos de una vez. Se corrigió (la pasada se
  detiene al primer error temporal) y quedó cubierto por pruebas automáticas. Falta repetir esa prueba en vivo.

## Remitente único y copia al PM

Todos los correos salen de **un solo buzón de marketing** (`MAILBOX_FROM_ADDRESS`, por ejemplo marketing@gtccorporation.com),
sin importar qué persona de comercial entró al CRM. Quien **aprobó** el envío va **con copia (Cc)**, con el correo que
tiene en el CRM (`sc_user.EMAIL`): así ve a quién se le escribió y le llegan las respuestas "a todos".

- La persona se toma de quien aprobó el borrador, no de quien lo desbloqueó ni de quien lo editó.
- No va copia si esa persona no tiene un correo válido en el CRM, o si su correo es el mismo del remitente o del destinatario.
- Se apaga con `MAILBOX_COPY_APPROVER=false`.
- El buzón madre sigue leyendo las respuestas (5.4) y pasándolas al vendedor (5.6); la copia no cambia eso.
- Con SMTP a un servidor real y `SMTP_ALLOWED_RECIPIENTS`, la copia también debe estar en la lista, para que una prueba no escriba a nadie de más.

## Envío y lectura por Microsoft Graph (`MAILBOX_PROVIDER=graph`)

Es el camino definitivo: una aplicación de Entra ("Prospección IA - GTC") con permisos de aplicación `Mail.Send` y
`Mail.Read`, **limitados al buzón de marketing**, sin contraseña del buzón y sin SMTP. Sirve igual con un buzón compartido.

- **Envío:** el sistema arma el MIME completo (cuerpo, pie legal, Message-ID propio, enlace de baja, Cc al PM) y lo entrega
  a `POST /users/{buzón}/sendMail` en formato MIME (Base64). Graph responde 202; el correo queda en Enviados del buzón.
- **Lectura:** respuestas, rebotes y quejas, con el mismo token (sección de lectura más abajo).
- **Variables del `.env`:** `MAILBOX_PROVIDER=graph`, `MAILBOX_FROM_ADDRESS` (el buzón), `MAILBOX_READ_VIA_GRAPH=true` y
  las de la aplicación: `SMTP_OAUTH_TENANT_ID`, `SMTP_OAUTH_CLIENT_ID`, `SMTP_OAUTH_CLIENT_SECRET` (se llaman SMTP por
  historia; Graph usa las mismas). No hace falta ninguna otra variable SMTP.
- **Seguro de pruebas:** `SMTP_ALLOWED_RECIPIENTS` con una lista de correos limita el envío a esas direcciones, destinatario
  y copia. Vacío o `*` = a todos (piloto y producción). Con lista, la copia al PM también debe estar en ella.
- **Qué se reintenta:** un 400 (dirección o mensaje inválidos) no. Un 401, 403 o 404 sí (son de configuración: secreto
  vencido, falta el permiso o el consentimiento, la política de acceso no incluye el buzón, o el buzón no existe); al
  corregirlo, el correo sale solo. También el 429, los 5xx y las fallas de red.
- **Por confirmar con el buzón real:** que Exchange conserve nuestro `Message-ID` al enviar en formato MIME. Si lo cambiara,
  las respuestas se reconocen igual por el hilo de la conversación o, en último caso, por la dirección (ver 5.4).
- **Secreto:** vence el 2027-12-03. Ese día el envío se detiene hasta renovarlo.

## Buzón real de Microsoft 365 por SMTP (mientras llega Graph)

Decidido el 2026-11-25: mientras el administrador de Microsoft 365 registra la aplicación de Graph (1.11), el sistema
envía desde `notificaciones@gtccorporation.com` por SMTP con usuario y contraseña. Ese buzón también lo usa el Sistema
de Costos.

- **Solo envía.** Microsoft ya no deja leer un buzón con usuario y contraseña, así que el seguimiento (5.4) y el paso al
  vendedor (5.6) esperan a Graph. Mientras tanto, las respuestas llegan al buzón y se revisan a mano.
- **Seguro de pruebas:** con un servidor real es obligatorio `SMTP_ALLOWED_RECIPIENTS`. Con una lista de correos de
  prueba, el sistema solo les escribe a ellos, y cualquier otro envío queda **Fallido** sin salir. Con `*` escribe a
  todos: solo para el piloto o producción. Sin la variable, el servicio no arranca.
- Microsoft anunció el retiro del SMTP con contraseña. Si el inquilino ya lo apagó, el primer envío falla con un error
  de autenticación (535) y hay que pasar a Graph.
- Antes de subir el volumen faltan DKIM con el dominio propio y DMARC en `gtccorporation.com` (hoy SPF pasa; DKIM
  firma con `onmicrosoft.com` y no hay DMARC). Ver [prerrequisitos-ti.md](../operacion/prerrequisitos-ti.md).

Prueba del 2026-11-25 con `notificaciones@`:
- El seguro de destinatarios bloqueó dos correos de prueba con dirección inventada.
- El correo al destinatario permitido llegó a Microsoft, que lo rechazó con `535 5.7.139 Authentication unsuccessful,
  user password has expired`. Eso confirma que el SMTP con contraseña está **habilitado** para el buzón, pero la
  contraseña **venció**: GTC tiene una política de vencimiento.
- La renueva el administrador o el dueño de la cuenta. Conviene que no venza, porque es una cuenta de servicio (también
  la usa el Sistema de Costos), o pasar a Graph con permisos de aplicación, que no usa contraseña.

**Decisión (2026-11-25): OAuth en lugar de contraseña.** GTCAudit ya envía desde `notificaciones@` con OAuth 2.0
(XOAUTH2) usando una aplicación de Entra ID (documento "Configuración de envío de correo – GTCAudit", de Soporte).
El sistema hace lo mismo: pide un token a Microsoft con el Id. de inquilino, el Id. de aplicación y un *client secret*,
y envía por `smtp.office365.com:587` sin la contraseña del buzón. Así no lo afecta el vencimiento de esa contraseña.
- Pedir al administrador un **secreto propio para Prospección IA**, como recomienda el documento: al vencer o rotar uno,
  no se afecta a los demás productos. Anotar su fecha de vencimiento (6, 12 o 24 meses).
- Errores de Microsoft al pedir el token (`AADSTS7000222` secreto vencido, `AADSTS7000215` secreto inválido) salen
  en el aviso de "Enviar Ya" y en el log.
- Igual que con contraseña, **solo envía**: leer el buzón necesita permisos de Graph que esa aplicación no tiene.

```
SMTP_OAUTH_TENANT_ID=<Id. de inquilino del documento>
SMTP_OAUTH_CLIENT_ID=<Id. de aplicación del documento>
SMTP_OAUTH_CLIENT_SECRET=<secreto, entregado por un canal seguro>
```

Con contraseña (si no hay OAuth), en el `.env` (la contraseña solo ahí, nunca en el código ni en el chat):

```
MAILBOX_PROVIDER=smtp
MAILBOX_FROM_ADDRESS=notificaciones@gtccorporation.com
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_STARTTLS=true
SMTP_ALLOW_REMOTE_HOST=true
SMTP_USERNAME=notificaciones@gtccorporation.com
SMTP_PASSWORD=<contraseña del buzón>
SMTP_ALLOWED_RECIPIENTS=<correo personal de quien prueba>
MAILPIT_API_URL=
```

## Configuración

| Variable | Por defecto | Para qué |
|---|---|---|
| `MAILBOX_PROVIDER` | `none` | `smtp` (Mailpit) o `graph` (Microsoft 365) |
| `MAILBOX_FROM_ADDRESS` | vacío (local: `prospeccion@gtc-prueba.local`) | Buzón que envía; su dominio va en el Message-ID |
| `MAILBOX_FROM_NAME` | Equipo Comercial GTC | Nombre que ve el destinatario |
| `MAILBOX_MAX_ATTEMPTS` | 3 | Intentos antes de dejarlo fallido |
| `MAILBOX_RETRY_MINUTES` | 15 | Espera entre intentos (15, 30...) |
| `MAILBOX_MAX_PER_RUN` | 10 | Tope de correos por pasada del despachador |
| `SMTP_HOST`, `SMTP_PORT` | vacío (local: `localhost`, 1025) | Servidor SMTP (Mailpit) |
| `MAILPIT_API_URL` | vacío (local: `http://localhost:8025`) | Leer el buzón desde Mailpit |
| `LEGAL_COMPANY_NAME`, `LEGAL_NIT`, `LEGAL_ADDRESS`, `LEGAL_PRIVACY_POLICY_URL` | vacíos (local: de prueba) | Pie legal; sin ellos no se envía nada |

Los límites (correos por día y segundos entre correos) están en la pestaña **Configuración** (6.2).

## Pendiente

- Conector de Microsoft Graph (credenciales con la 1.11). Solo debe entregar el MIME
  (`MimeEmails.build`) y leer los mensajes en MIME (`MimeEmails.parse`); el resto ya está.
- Datos reales del pie legal: NIT, dirección y política de datos (jurídica, 1.10).
- Calentamiento del buzón (1.12): subir poco a poco los correos por día en la pestaña Configuración.
- Aviso por correo de las alertas de créditos (4.2), ahora que hay envío.
