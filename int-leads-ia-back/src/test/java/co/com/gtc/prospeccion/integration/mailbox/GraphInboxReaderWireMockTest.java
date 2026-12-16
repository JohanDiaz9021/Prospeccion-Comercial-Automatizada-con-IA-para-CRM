package co.com.gtc.prospeccion.integration.mailbox;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.containing;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathMatching;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDateTime;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;

import co.com.gtc.prospeccion.integration.mailbox.dto.IncomingMessage;

/**
 * Buzón con Microsoft Graph (5.4) contra WireMock: el token de Entra y la lectura de la bandeja por HTTP de verdad.
 * Verifica qué se pide, con qué credenciales y que solo se bajen los mensajes que importan.
 */
class GraphInboxReaderWireMockTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String SECRETO = "secreto-que-nunca-debe-salir";
    private static final String BUZON = "notificaciones@gtccorporation.com";
    private static final LocalDateTime DESDE = LocalDateTime.of(2026, 11, 24, 10, 0, 0);
    private static final String BANDEJA = "/v1.0/users/notificaciones%40gtccorporation.com/mailFolders/inbox/messages";

    private static final String RESPUESTA = String.join("\r\n",
            "From: Ana Perez <ana@empresa.co>", "To: " + BUZON, "Subject: Re: Hola", "Message-ID: <respuesta-1@empresa.co>",
            "In-Reply-To: <pia.7.abcdef123456@gtccorporation.com>", "References: <pia.7.abcdef123456@gtccorporation.com>",
            "Content-Type: text/plain; charset=UTF-8", "", "Me interesa, llámeme.");

    private WireMockServer graph;

    @BeforeEach
    void arrancar() {
        graph = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        graph.start();
        graph.stubFor(post(urlPathEqualTo("/token")).willReturn(aResponse().withStatus(200)
                .withBody("{\"access_token\":\"token-de-prueba\",\"expires_in\":3600}")));
    }

    @AfterEach
    void apagar() {
        graph.stop();
    }

    private GraphInboxReader lector() {
        return new GraphInboxReader(graph.baseUrl() + "/v1.0",
                new EntraTokenProvider(graph.baseUrl() + "/token", "client-id", SECRETO,
                        "https://graph.microsoft.com/.default", JSON), JSON);
    }

    private static String mensaje(String id, String enRespuestaA, String de) {
        String encabezados = enRespuestaA == null ? ""
                : "{\"name\":\"In-Reply-To\",\"value\":\"" + enRespuestaA + "\"},{\"name\":\"References\",\"value\":\"" + enRespuestaA + "\"}";
        return "{\"id\":\"" + id + "\",\"conversationId\":\"conv-" + id + "\",\"receivedDateTime\":\"2026-11-25T14:30:00Z\","
                + "\"from\":{\"emailAddress\":{\"address\":\"" + de + "\"}},\"internetMessageHeaders\":[" + encabezados + "]}";
    }

    private void bandeja(String valores) {
        graph.stubFor(get(urlPathEqualTo(BANDEJA)).willReturn(aResponse().withStatus(200)
                .withBody("{\"value\":[" + valores + "]}")));
        graph.stubFor(get(urlPathMatching("/v1.0/users/.*/mailFolders/junkemail/messages"))
                .willReturn(aResponse().withStatus(404).withBody("{\"error\":{\"code\":\"ErrorFolderNotFound\"}}")));
    }

    @Test
    void pideElTokenConElSecretoEnElCuerpoYLeeConEseTokenSoloLoQueImporta() {
        bandeja(mensaje("A1", "<pia.7.abcdef123456@gtccorporation.com>", "ana@empresa.co")
                + "," + mensaje("B2", null, "boletin@tienda.com"));
        graph.stubFor(get(urlPathMatching("/v1.0/users/.*/messages/A1/\\$value")).willReturn(aResponse().withStatus(200).withBody(RESPUESTA)));

        List<IncomingMessage> mensajes = lector().read(BUZON, DESDE);

        assertThat(mensajes).hasSize(1);
        assertThat(mensajes.get(0).getProviderMessageId()).isEqualTo("graph-A1");
        assertThat(mensajes.get(0).getInReplyTo()).contains("pia.7.abcdef123456");
        graph.verify(1, postRequestedFor(urlPathEqualTo("/token"))
                .withHeader("Content-Type", containing("application/x-www-form-urlencoded"))
                .withRequestBody(containing("grant_type=client_credentials")).withRequestBody(containing("client_id=client-id")));
        graph.verify(getRequestedFor(urlPathEqualTo(BANDEJA)).withHeader("Authorization", equalTo("Bearer token-de-prueba")));
        // El boletín no se descarga: la decisión se toma solo con los encabezados.
        graph.verify(0, getRequestedFor(urlPathMatching(".*/messages/B2/.*")));
    }

    @Test
    void pideSoloLoNuevoDesdeLaUltimaLecturaYLasDosCarpetas() {
        bandeja("");

        lector().read(BUZON, DESDE);

        graph.verify(1, getRequestedFor(urlPathEqualTo(BANDEJA))
                .withQueryParam("$filter", equalTo("receivedDateTime ge 2026-11-24T10:00:00Z"))
                .withQueryParam("$select", containing("internetMessageHeaders")));
        graph.verify(1, getRequestedFor(urlPathMatching("/v1.0/users/.*/mailFolders/junkemail/messages")));
    }

    @Test
    void elTokenSeReutilizaEnLecturasSeguidas() {
        bandeja("");
        GraphInboxReader lector = lector();

        lector.read(BUZON, DESDE);
        lector.read(BUZON, DESDE);

        graph.verify(1, postRequestedFor(urlPathEqualTo("/token")));
    }

    @Test
    void siFaltaElPermisoDiceQueFaltaMailReadSinMostrarDatosDelBuzon() {
        graph.stubFor(get(urlPathEqualTo(BANDEJA)).willReturn(aResponse().withStatus(403)
                .withBody("{\"error\":{\"code\":\"ErrorAccessDenied\",\"message\":\"datos del buzón\"}}")));

        assertThatThrownBy(() -> lector().read(BUZON, DESDE)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Mail.Read").hasMessageContaining("403").hasMessageNotContaining("datos del buzón");
    }

    @Test
    void siMicrosoftRechazaElSecretoDiceElCodigoPeroNuncaElSecreto() {
        graph.stubFor(post(urlPathEqualTo("/token")).willReturn(aResponse().withStatus(401)
                .withBody("{\"error\":\"invalid_client\",\"error_description\":\"AADSTS7000215: Invalid client secret provided.\\r\\nTrace ID: x\"}")));

        assertThatThrownBy(() -> lector().read(BUZON, DESDE)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("AADSTS7000215").hasMessageNotContaining(SECRETO);

        graph.verify(0, getRequestedFor(urlEqualTo(BANDEJA)));
    }
}
