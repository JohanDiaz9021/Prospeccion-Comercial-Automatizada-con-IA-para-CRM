package co.com.gtc.prospeccion.integration.mailbox;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import co.com.gtc.prospeccion.integration.mailbox.dto.IncomingMessage;

/**
 * Lee con Microsoft Graph lo que llegó al buzón de prospección (tarea 5.4): respuestas, rebotes y quejas.
 * <p>
 * Un buzón compartido recibe mucho más que respuestas, así que primero se listan los mensajes con sus encabezados
 * (barato) y solo se baja el MIME completo de los que importan: los que responden a un correo nuestro (In-Reply-To o
 * References con nuestro Message-ID), los avisos de rebote o queja (multipart/report) y los de postmaster o
 * mailer-daemon. El MIME se interpreta con {@link MimeEmails#parse}, igual que el de Mailpit: así el clasificador ve lo
 * mismo con cualquier proveedor.
 * <p>
 * Necesita el permiso <b>Mail.Read</b> de aplicación (con consentimiento del administrador) para la aplicación de Entra.
 * Ese permiso, sin más, alcanza a todos los buzones de la organización: TI debe limitarlo al buzón de prospección con
 * una política de acceso de aplicación de Exchange (docs/operacion/prerrequisitos-ti.md). Los mensajes no se marcan ni se
 * borran: solo se leen.
 */
public class GraphInboxReader {

    private static final Logger log = LoggerFactory.getLogger(GraphInboxReader.class);

    /** Mensajes por página de Graph. */
    static final int PAGE_SIZE = 50;
    /** Páginas que se recorren por carpeta en cada lectura (freno de seguridad). */
    static final int MAX_PAGES = 10;
    /** MIME completos que se bajan en cada lectura (freno de seguridad). */
    static final int MAX_DOWNLOADS = 100;
    /** Donde pueden caer las respuestas: la bandeja de entrada y no deseado. */
    private static final List<String> FOLDERS = List.of("inbox", "junkemail");

    private final String baseUrl;
    private final EntraTokenProvider token;
    private final ObjectMapper objectMapper;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    GraphInboxReader(String baseUrl, EntraTokenProvider token, ObjectMapper objectMapper) {
        this.baseUrl = baseUrl.strip().replaceAll("/+$", "");
        this.token = token;
        this.objectMapper = objectMapper;
    }

    /** Los mensajes relevantes que llegaron a {@code mailbox} desde {@code sinceUtc}. */
    List<IncomingMessage> read(String mailbox, LocalDateTime sinceUtc) {
        List<IncomingMessage> result = new ArrayList<>();
        int listed = 0;
        int downloads = 0;
        for (String folder : FOLDERS) {
            try {
                String url = userUrl(mailbox) + "/mailFolders/" + folder + "/messages?" + query(sinceUtc);
                for (int page = 0; url != null && page < MAX_PAGES; page++) {
                    JsonNode body = getJson(url);
                    for (JsonNode message : body.path("value")) {
                        listed++;
                        if (!relevant(message)) {
                            continue;
                        }
                        if (downloads >= MAX_DOWNLOADS) {
                            log.warn("Graph: se llegó al máximo de {} mensajes por lectura; el resto, en la siguiente",
                                    MAX_DOWNLOADS);
                            return result;
                        }
                        downloads++;
                        String id = message.path("id").asText();
                        byte[] raw = get(userUrl(mailbox) + "/messages/" + enc(id) + "/$value");
                        result.add(MimeEmails.parse(raw, "graph-" + id, textOrNull(message, "conversationId"),
                                receivedAt(message)));
                    }
                    url = textOrNull(body, "@odata.nextLink");
                }
            } catch (GraphException e) {
                if (!"inbox".equals(folder) && e.status == 404) {
                    log.debug("Graph: el buzón no tiene la carpeta {}", folder);
                    continue;
                }
                throw new IllegalStateException(e.getMessage(), e);
            }
        }
        log.debug("Graph: {} mensajes revisados, {} relevantes", listed, result.size());
        return result;
    }

    /** ¿Vale la pena bajar este mensaje? Se decide solo con sus encabezados. */
    static boolean relevant(JsonNode message) {
        Map<String, String> headers = headers(message);
        if (headers.getOrDefault("content-type", "").toLowerCase(Locale.ROOT).contains("multipart/report")) {
            return true; // aviso de rebote (DSN) o queja (ARF)
        }
        if (MessageIds.findSendId(headers.get("in-reply-to"), headers.get("references")).isPresent()) {
            return true; // responde a un correo nuestro
        }
        String from = message.path("from").path("emailAddress").path("address").asText("").toLowerCase(Locale.ROOT);
        return from.startsWith("mailer-daemon@") || from.startsWith("postmaster@");
    }

    static Map<String, String> headers(JsonNode message) {
        Map<String, String> headers = new LinkedHashMap<>();
        for (JsonNode header : message.path("internetMessageHeaders")) {
            String name = header.path("name").asText("").toLowerCase(Locale.ROOT);
            if (!name.isEmpty()) {
                headers.merge(name, header.path("value").asText(""), (a, b) -> a + " " + b);
            }
        }
        return headers;
    }

    private String userUrl(String mailbox) {
        return baseUrl + "/users/" + enc(mailbox.strip());
    }

    private static String query(LocalDateTime sinceUtc) {
        String since = sinceUtc.truncatedTo(ChronoUnit.SECONDS).toInstant(ZoneOffset.UTC).toString();
        return "$filter=" + enc("receivedDateTime ge " + since)
                + "&$orderby=" + enc("receivedDateTime desc")
                + "&$top=" + PAGE_SIZE
                + "&$select=" + enc("id,receivedDateTime,from,conversationId,internetMessageHeaders");
    }

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static LocalDateTime receivedAt(JsonNode message) {
        String value = message.path("receivedDateTime").asText("");
        try {
            return value.isBlank() ? null : LocalDateTime.ofInstant(Instant.parse(value), ZoneOffset.UTC);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static String textOrNull(JsonNode node, String field) {
        String value = node.path(field).asText("");
        return value.isBlank() ? null : value;
    }

    private JsonNode getJson(String url) {
        try {
            return objectMapper.readTree(get(url));
        } catch (IOException e) {
            throw new IllegalStateException("Microsoft Graph respondió algo que no es JSON", e);
        }
    }

    private byte[] get(String url) {
        HttpResponse<byte[]> response;
        try {
            response = http.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30))
                    .header("Authorization", "Bearer " + token.get())
                    .header("Accept", "application/json").GET().build(), HttpResponse.BodyHandlers.ofByteArray());
        } catch (IOException e) {
            throw new IllegalStateException("No se pudo leer Microsoft Graph (" + e.getClass().getSimpleName() + ")", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Lectura de Microsoft Graph interrumpida", e);
        }
        int status = response.statusCode();
        if (status == 200) {
            return response.body();
        }
        throw new GraphException(status, switch (status) {
            case 401 -> "Microsoft Graph rechazó el token de la aplicación (401).";
            case 403 -> "Microsoft Graph no deja leer el buzón (403): falta el permiso Mail.Read de aplicación con "
                    + "consentimiento del administrador, o la política de acceso al buzón no incluye a esta aplicación.";
            case 404 -> "Microsoft Graph no encuentra el buzón (404): revise MAILBOX_FROM_ADDRESS.";
            case 429, 503 -> "Microsoft Graph está limitando las lecturas (" + status + "): se reintenta en la siguiente pasada.";
            default -> "Microsoft Graph respondió " + status + (errorCode(response.body()) == null ? ""
                    : " (" + errorCode(response.body()) + ")") + ".";
        });
    }

    /** El código del error de Graph (por ejemplo ErrorAccessDenied), nunca su cuerpo: puede traer datos del buzón. */
    private String errorCode(byte[] body) {
        try {
            String code = objectMapper.readTree(body).path("error").path("code").asText("");
            return code.isBlank() ? null : code;
        } catch (IOException e) {
            return null;
        }
    }

    /** Error de Graph con su código HTTP. */
    private static final class GraphException extends RuntimeException {
        private static final long serialVersionUID = 1L;
        private final int status;

        private GraphException(int status, String message) {
            super(message);
            this.status = status;
        }
    }
}
