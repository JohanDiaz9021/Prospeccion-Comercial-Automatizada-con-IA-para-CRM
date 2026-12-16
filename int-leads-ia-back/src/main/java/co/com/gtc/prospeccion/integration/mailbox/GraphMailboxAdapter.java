package co.com.gtc.prospeccion.integration.mailbox;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import co.com.gtc.prospeccion.config.PropertiesConfig.Mailbox;
import co.com.gtc.prospeccion.config.PropertiesConfig.ProspeccionProperties;
import co.com.gtc.prospeccion.integration.mailbox.dto.IncomingMessage;
import co.com.gtc.prospeccion.integration.mailbox.dto.OutgoingEmail;

/**
 * Buzón por Microsoft Graph (tareas 5.2 y 5.4): envía y lee con una aplicación de Entra ID y permisos de aplicación
 * ({@code Mail.Send} y {@code Mail.Read}) limitados al buzón de marketing. Sin contraseña del buzón y sin SMTP.
 * <p>
 * <b>Envío.</b> El sistema arma el mensaje MIME completo (cuerpo, pie legal, Message-ID propio, enlace de baja, Cc) y lo
 * entrega a {@code POST /users/{buzón}/sendMail} en formato MIME (texto con el MIME en Base64), para que los encabezados
 * lleguen tal cual. Graph responde 202 sin cuerpo; el correo queda en Enviados del buzón.
 * <p>
 * <b>Lectura.</b> La hace {@link GraphInboxReader}: solo lee, no marca, mueve ni borra.
 * <p>
 * <b>Credenciales.</b> Las mismas variables del OAuth de SMTP: SMTP_OAUTH_TENANT_ID, SMTP_OAUTH_CLIENT_ID y
 * SMTP_OAUTH_CLIENT_SECRET (aplicación "Prospección IA - GTC"), y MAILBOX_FROM_ADDRESS como buzón que envía y se lee.
 * <p>
 * <b>Seguro de pruebas.</b> Si SMTP_ALLOWED_RECIPIENTS trae una lista, solo se envía a esas direcciones (destinatario y
 * copia). Vacío o "*" = a todos (piloto y producción).
 * <p>
 * Qué es definitivo y qué se reintenta: un 400 (dirección o mensaje inválidos) no se reintenta. Un 401, 403 o 404 se
 * considera de configuración (permiso, consentimiento, política de acceso o buzón) y sí se reintenta, para que al corregirlo
 * el correo salga sin tener que aprobarlo otra vez. También se reintentan el 429, los 5xx y las fallas de red.
 */
@Component
@ConditionalOnProperty(name = "prospeccion.mailbox.provider", havingValue = "graph")
public class GraphMailboxAdapter implements MailboxPort {

    private static final Logger log = LoggerFactory.getLogger(GraphMailboxAdapter.class);
    private static final Duration TIMEOUT = Duration.ofSeconds(30);

    private final String baseUrl;
    private final EntraTokenProvider token;
    private final String mailbox;
    /** null = a todos los destinatarios. */
    private final Set<String> allowedRecipients;
    private final GraphInboxReader reader;
    private final ObjectMapper objectMapper;
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5)).build();

    @Autowired
    public GraphMailboxAdapter(ProspeccionProperties properties, ObjectMapper objectMapper) {
        Mailbox mail = properties.getMailbox();
        var oauth = mail.getSmtp();
        if (isBlank(mail.getFromAddress())) {
            throw new IllegalStateException(
                    "prospeccion.mailbox.provider = graph exige MAILBOX_FROM_ADDRESS (el buzón que envía y se lee)");
        }
        if (isBlank(oauth.getOauthTenantId()) || isBlank(oauth.getOauthClientId()) || isBlank(oauth.getOauthClientSecret())) {
            throw new IllegalStateException("prospeccion.mailbox.provider = graph exige SMTP_OAUTH_TENANT_ID, "
                    + "SMTP_OAUTH_CLIENT_ID y SMTP_OAUTH_CLIENT_SECRET (la aplicación de Entra de Prospección IA)");
        }
        String tokenUrl = "https://login.microsoftonline.com/" + oauth.getOauthTenantId().strip() + "/oauth2/v2.0/token";
        if (!isBlank(oauth.getOauthTokenUrl())) {
            tokenUrl = oauth.getOauthTokenUrl().strip();
        }
        this.baseUrl = trimEnd(mail.getGraphBaseUrl());
        this.token = new EntraTokenProvider(tokenUrl, oauth.getOauthClientId(), oauth.getOauthClientSecret(),
                mail.getGraphScope(), objectMapper);
        this.mailbox = mail.getFromAddress().strip();
        this.allowedRecipients = allowed(oauth.getAllowedRecipients());
        this.objectMapper = objectMapper;
        this.reader = new GraphInboxReader(baseUrl, token, objectMapper);
        log.info("Buzón Microsoft Graph: {} ({})", mailbox, allowedRecipients == null
                ? "envía a todos los destinatarios" : "solo a " + allowedRecipients.size() + " destinatarios de prueba");
    }

    /** Para pruebas: servidor y token a la medida. */
    GraphMailboxAdapter(String baseUrl, EntraTokenProvider token, String mailbox, Set<String> allowedRecipients,
            ObjectMapper objectMapper) {
        this.baseUrl = trimEnd(baseUrl);
        this.token = token;
        this.mailbox = mailbox;
        this.allowedRecipients = allowedRecipients;
        this.objectMapper = objectMapper;
        this.reader = new GraphInboxReader(this.baseUrl, token, objectMapper);
    }

    /** Vacío o "*": sin restricción. Si no, la lista (en minúsculas). */
    static Set<String> allowed(String value) {
        if (isBlank(value) || value.strip().equals("*")) {
            return null;
        }
        Set<String> list = new HashSet<>();
        for (String address : value.split("[,;\\s]+")) {
            if (!address.isBlank()) {
                list.add(address.strip().toLowerCase(Locale.ROOT));
            }
        }
        return Set.copyOf(list);
    }

    @Override
    public boolean requiresMailboxKey() {
        // Las credenciales salen de la configuración del servicio (variables de entorno), no de la configuración del tenant.
        return false;
    }

    @Override
    public String send(OutgoingEmail email) {
        checkAllowed(email);
        byte[] mime;
        try {
            mime = MimeEmails.toBytes(MimeEmails.build(MimeEmails.offlineSession(), email));
        } catch (IllegalArgumentException e) {
            // Dirección o campo inválido: reintentar no sirve.
            throw new MailboxSendException("El correo no es válido (" + e.getMessage() + ")", true, e);
        }
        String accessToken;
        try {
            accessToken = token.get();
        } catch (IllegalStateException e) {
            // Secreto vencido o inválido, o Microsoft sin respuesta: se corrige o vuelve el servicio y se reintenta.
            throw new MailboxSendException(e.getMessage(), false, e);
        }
        HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + "/users/" + enc(mailbox) + "/sendMail"))
                .timeout(TIMEOUT)
                .header("Authorization", "Bearer " + accessToken)
                .header("Content-Type", "text/plain")
                .POST(HttpRequest.BodyPublishers.ofString(Base64.getMimeEncoder(0, new byte[0]).encodeToString(mime)))
                .build();
        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new MailboxSendException("No se pudo entregar a Microsoft Graph (" + e.getClass().getSimpleName() + ")",
                    false, e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new MailboxSendException("Se interrumpió el envío a Microsoft Graph", false, e);
        }
        int status = response.statusCode();
        if (status == 202 || status == 200) {
            return email.getMessageId();
        }
        throw failure(status, response.body());
    }

    /** Mapea la respuesta de Graph a si vale la pena reintentar. Nunca copia datos del correo en el mensaje. */
    private MailboxSendException failure(int status, String body) {
        String code = errorCode(body);
        String detail = status + (code == null ? "" : ", " + code);
        return switch (status) {
            case 400 -> new MailboxSendException("Microsoft Graph rechazó el correo (" + detail + ")", true, null);
            case 401 -> new MailboxSendException("Microsoft Graph no aceptó el token (" + detail
                    + "): revise el secreto de la aplicación y que no haya vencido", false, null);
            case 403 -> new MailboxSendException("Microsoft Graph negó el envío (" + detail + "): falta el permiso Mail.Send "
                    + "de aplicación, su consentimiento de administrador, o la política de acceso no incluye el buzón "
                    + mailbox, false, null);
            case 404 -> new MailboxSendException("Microsoft Graph no encuentra el buzón " + mailbox + " (" + detail
                    + "): revise MAILBOX_FROM_ADDRESS y que exista en Exchange Online", false, null);
            case 429 -> new MailboxSendException("Microsoft Graph pidió bajar el ritmo (" + detail + ")", false, null);
            default -> new MailboxSendException("Microsoft Graph respondió " + detail, false, null);
        };
    }

    private String errorCode(String body) {
        if (isBlank(body)) {
            return null;
        }
        try {
            JsonNode code = objectMapper.readTree(body).path("error").path("code");
            return code.isMissingNode() || code.isNull() ? null : code.asText();
        } catch (IOException e) {
            return null;
        }
    }

    private void checkAllowed(OutgoingEmail email) {
        if (allowedRecipients == null) {
            return;
        }
        boolean toAllowed = email.getTo() != null && allowedRecipients.contains(email.getTo().strip().toLowerCase(Locale.ROOT));
        boolean ccAllowed = isBlank(email.getCc()) || allowedRecipients.contains(email.getCc().strip().toLowerCase(Locale.ROOT));
        if (!toAllowed || !ccAllowed) {
            // Seguro de pruebas: solo a la lista. No se reintenta.
            throw new MailboxSendException("El destinatario o la copia no está en SMTP_ALLOWED_RECIPIENTS (envío de prueba)",
                    true, null);
        }
    }

    @Override
    public List<IncomingMessage> readInbox(String mailboxKey, LocalDateTime sinceUtc) {
        return reader.read(mailbox, sinceUtc);
    }

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private static String trimEnd(String url) {
        return url == null ? "" : url.strip().replaceAll("/+$", "");
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
