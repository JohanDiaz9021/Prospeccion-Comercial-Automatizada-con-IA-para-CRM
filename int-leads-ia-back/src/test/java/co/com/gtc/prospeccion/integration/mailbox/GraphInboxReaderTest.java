package co.com.gtc.prospeccion.integration.mailbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import co.com.gtc.prospeccion.integration.mailbox.dto.IncomingMessage;

/** Lectura del buzón con Microsoft Graph (tarea 5.4), contra un servidor local que imita el token y Graph. */
class GraphInboxReaderTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String SECRET = "secreto-que-nunca-debe-salir";
    private static final String MAILBOX = "notificaciones@gtccorporation.com";
    private static final LocalDateTime SINCE = LocalDateTime.of(2026, 11, 24, 10, 0, 0);

    private static final String REPLY = String.join("\r\n",
            "From: Ana Perez <ana@empresa.co>",
            "To: " + MAILBOX,
            "Subject: Re: Hola",
            "Message-ID: <respuesta-1@empresa.co>",
            "In-Reply-To: <pia.7.abcdef123456@gtccorporation.com>",
            "References: <pia.7.abcdef123456@gtccorporation.com>",
            "Content-Type: text/plain; charset=UTF-8",
            "",
            "Me interesa, llámeme.");

    private static final String BOUNCE = String.join("\r\n",
            "From: Mail Delivery System <postmaster@outlook.com>",
            "To: " + MAILBOX,
            "Subject: Undeliverable: Hola",
            "Content-Type: multipart/report; report-type=delivery-status; boundary=\"b1\"",
            "MIME-Version: 1.0",
            "",
            "--b1",
            "Content-Type: text/plain",
            "",
            "No se pudo entregar.",
            "--b1",
            "Content-Type: message/delivery-status",
            "",
            "Reporting-MTA: dns; outlook.com",
            "",
            "Final-Recipient: rfc822; nadie@empresa.co",
            "Action: failed",
            "Status: 5.1.1",
            "",
            "--b1--",
            "");

    private HttpServer server;
    private String base;
    private final List<String> requests = new CopyOnWriteArrayList<>();
    private int graphStatus = 200;
    private int tokenStatus = 200;

    @BeforeEach
    void arrancar() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        base = "http://127.0.0.1:" + server.getAddress().getPort();
        server.createContext("/token", exchange -> {
            exchange.getRequestBody().readAllBytes();
            if (tokenStatus != 200) {
                responder(exchange, tokenStatus, "{\"error\":\"invalid_client\",\"error_description\":"
                        + "\"AADSTS7000215: Invalid client secret provided.\\r\\nTrace ID: x\"}");
            } else {
                responder(exchange, 200, "{\"access_token\":\"token-de-prueba\",\"expires_in\":3600}");
            }
        });
        server.createContext("/v1.0/users/", exchange -> {
            String uri = exchange.getRequestURI().toString();
            requests.add(uri);
            if (!"Bearer token-de-prueba".equals(exchange.getRequestHeaders().getFirst("Authorization"))) {
                responder(exchange, 401, "{}");
            } else if (graphStatus != 200) {
                responder(exchange, graphStatus, "{\"error\":{\"code\":\"ErrorAccessDenied\",\"message\":\"datos del buzón\"}}");
            } else if (uri.contains("/mailFolders/inbox/messages") && !uri.contains("skiptoken")) {
                responder(exchange, 200, "{\"value\":[" + message("A1", "<pia.7.abcdef123456@gtccorporation.com>", null, "ana@empresa.co")
                        + "," + message("B2", null, null, "boletin@tienda.com") + "],"
                        + "\"@odata.nextLink\":\"" + base + "/v1.0/users/x/mailFolders/inbox/messages?skiptoken=2\"}");
            } else if (uri.contains("skiptoken")) {
                responder(exchange, 200, "{\"value\":[" + message("C3", null, "multipart/report; report-type=delivery-status",
                        "postmaster@outlook.com") + "]}");
            } else if (uri.contains("/mailFolders/junkemail/")) {
                responder(exchange, 404, "{\"error\":{\"code\":\"ErrorFolderNotFound\"}}");
            } else if (uri.contains("/messages/A1/$value") || uri.contains("/messages/A1%2F$value")) {
                responder(exchange, 200, REPLY);
            } else if (uri.contains("/messages/C3/$value")) {
                responder(exchange, 200, BOUNCE);
            } else {
                responder(exchange, 404, "{}");
            }
        });
        server.start();
    }

    @AfterEach
    void parar() {
        server.stop(0);
    }

    private GraphInboxReader reader() {
        return new GraphInboxReader(base + "/v1.0",
                new EntraTokenProvider(base + "/token", "client-id", SECRET, "https://graph.microsoft.com/.default", JSON), JSON);
    }

    /** Un mensaje como lo lista Graph: solo id, fecha, remitente y encabezados. */
    private static String message(String id, String inReplyTo, String contentType, String from) {
        List<String> headers = new ArrayList<>();
        if (inReplyTo != null) {
            headers.add("{\"name\":\"In-Reply-To\",\"value\":\"" + inReplyTo + "\"}");
            headers.add("{\"name\":\"References\",\"value\":\"" + inReplyTo + "\"}");
        }
        if (contentType != null) {
            headers.add("{\"name\":\"Content-Type\",\"value\":\"" + contentType + "\"}");
        }
        return "{\"id\":\"" + id + "\",\"conversationId\":\"conv-" + id + "\",\"receivedDateTime\":\"2026-11-25T14:30:00Z\","
                + "\"from\":{\"emailAddress\":{\"address\":\"" + from + "\"}},\"internetMessageHeaders\":["
                + String.join(",", headers) + "]}";
    }

    private static void responder(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }

    @Test
    void soloBajaLosMensajesQueImportanYSigueLasPaginas() {
        List<IncomingMessage> messages = reader().read(MAILBOX, SINCE);

        // A1 responde a un correo nuestro; B2 es un boletín cualquiera (no se baja); C3 es un rebote de la 2.ª página.
        assertThat(messages).hasSize(2);
        IncomingMessage reply = messages.get(0);
        assertThat(reply.getProviderMessageId()).isEqualTo("graph-A1");
        assertThat(reply.getThreadId()).isEqualTo("conv-A1");
        assertThat(reply.getSubject()).isEqualTo("Re: Hola");
        assertThat(reply.getInReplyTo()).contains("pia.7.abcdef123456");
        assertThat(reply.getReceivedAt()).isEqualTo(LocalDateTime.of(2026, 11, 25, 14, 30, 0));
        IncomingMessage bounce = messages.get(1);
        assertThat(bounce.getProviderMessageId()).isEqualTo("graph-C3");
        assertThat(bounce.getSubject()).isEqualTo("Undeliverable: Hola");
        assertThat(requests).noneMatch(r -> r.contains("/messages/B2"));
    }

    @Test
    void pideSoloLoNuevoYSoloLosCamposQueNecesita() {
        reader().read(MAILBOX, SINCE);

        String list = requests.get(0);
        assertThat(list).contains("/users/notificaciones%40gtccorporation.com/mailFolders/inbox/messages?")
                .contains("$filter=receivedDateTime%20ge%202026-11-24T10%3A00%3A00Z")
                .contains("$select=").contains("internetMessageHeaders");
    }

    @Test
    void sinPermisoDiceQueFaltaMailReadYNoMuestraDatosDelBuzon() {
        graphStatus = 403;

        assertThatThrownBy(() -> reader().read(MAILBOX, SINCE)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Mail.Read").hasMessageContaining("403")
                .hasMessageNotContaining("datos del buzón");
    }

    @Test
    void siMicrosoftRechazaElSecretoDiceElCodigoPeroNuncaElSecreto() {
        tokenStatus = 401;

        assertThatThrownBy(() -> reader().read(MAILBOX, SINCE)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("AADSTS7000215").hasMessageNotContaining(SECRET);
    }

    @Test
    void reconoceCuandoUnMensajeEsRelevante() throws IOException {
        assertThat(GraphInboxReader.relevant(node(message("1", "<pia.3.zzzzzzzzzzzz@gtccorporation.com>", null, "x@y.co")))).isTrue();
        assertThat(GraphInboxReader.relevant(node(message("2", null, "multipart/report; report-type=feedback-report", "abuse@y.co")))).isTrue();
        assertThat(GraphInboxReader.relevant(node(message("3", null, null, "mailer-daemon@googlemail.com")))).isTrue();
        // Responde a un correo que no es de prospección, o no responde a nada.
        assertThat(GraphInboxReader.relevant(node(message("4", "<otro.id@costos.gtccorporation.com>", null, "x@y.co")))).isFalse();
        assertThat(GraphInboxReader.relevant(node(message("5", null, null, "boletin@tienda.com")))).isFalse();
    }

    private static JsonNode node(String json) throws IOException {
        return JSON.readTree(json);
    }
}
