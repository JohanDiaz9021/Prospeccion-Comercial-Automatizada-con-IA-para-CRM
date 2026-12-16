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

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * Token de una aplicación de Entra ID (flujo client credentials) para un recurso: aquí, Microsoft Graph. Dura cerca de
 * una hora: se reutiliza hasta 5 minutos antes de vencer. El secreto y el token nunca van al log ni a los mensajes de
 * error.
 */
final class EntraTokenProvider {

    private final String tokenUrl;
    private final String clientId;
    private final String clientSecret;
    private final String scope;
    private final ObjectMapper objectMapper;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private String token;
    private Instant expires = Instant.EPOCH;

    EntraTokenProvider(String tokenUrl, String clientId, String clientSecret, String scope, ObjectMapper objectMapper) {
        this.tokenUrl = tokenUrl;
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        this.scope = scope;
        this.objectMapper = objectMapper;
    }

    synchronized String get() {
        if (token != null && Instant.now().isBefore(expires.minusSeconds(300))) {
            return token;
        }
        String form = "grant_type=client_credentials"
                + "&client_id=" + URLEncoder.encode(clientId.strip(), StandardCharsets.UTF_8)
                + "&client_secret=" + URLEncoder.encode(clientSecret.strip(), StandardCharsets.UTF_8)
                + "&scope=" + URLEncoder.encode(scope.strip(), StandardCharsets.UTF_8);
        try {
            HttpResponse<String> response = http.send(HttpRequest.newBuilder(URI.create(tokenUrl.strip()))
                    .timeout(Duration.ofSeconds(20))
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .POST(HttpRequest.BodyPublishers.ofString(form)).build(), HttpResponse.BodyHandlers.ofString());
            JsonNode body = objectMapper.readTree(response.body());
            if (response.statusCode() != 200 || body.path("access_token").asText("").isBlank()) {
                // Microsoft responde un código AADSTS que dice qué pasó (secreto vencido, inválido...).
                String detail = body.path("error_description").asText(body.path("error").asText("sin detalle"));
                throw new IllegalStateException("Microsoft no entregó el token para leer el buzón ("
                        + detail.lines().findFirst().orElse("").strip() + ")");
            }
            token = body.path("access_token").asText();
            expires = Instant.now().plusSeconds(body.path("expires_in").asLong(3600));
            return token;
        } catch (IOException e) {
            throw new IllegalStateException("No se pudo pedir el token a Microsoft (" + e.getClass().getSimpleName() + ")",
                    e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Se interrumpió la petición del token a Microsoft", e);
        }
    }
}
