package co.com.gtc.prospeccion.integration.gemini;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.containing;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.github.tomakehurst.wiremock.stubbing.Scenario;

import co.com.gtc.prospeccion.config.PropertiesConfig.GeminiProvider;
import co.com.gtc.prospeccion.config.PropertiesConfig.IntegrationsProperties;
import co.com.gtc.prospeccion.config.RestClientConfig;
import co.com.gtc.prospeccion.integration.gemini.dto.DraftContact;
import co.com.gtc.prospeccion.integration.gemini.dto.GeminiDraftResult;

/** Gemini (4.3) contra un servidor HTTP de verdad (WireMock): no llama a Google ni gasta cuota. */
class GeminiClientWireMockTest {

    private static final String KEY = "clave-ficticia-de-prueba";
    private static final String RUTA = "/v1beta/models/gemini-2.5-flash:generateContent";
    private static final String BASE = "ASUNTO: {{empresa}}: sistemas conectados\n\nBuenos días, {{nombre}}:\n\nEquipo Comercial GTC";
    private static final DraftContact CONTACTO = new DraftContact("Laura", "Directora de Tecnología", "Clínica Demo", null, null, "Bogota");

    private final ObjectMapper json = new ObjectMapper();
    private final List<Duration> esperas = new ArrayList<>();
    private WireMockServer google;

    @BeforeEach
    void arrancar() {
        google = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        google.start();
    }

    @AfterEach
    void apagar() {
        google.stop();
    }

    /** El mismo RestClient que arma la aplicación (RestClientConfig), apuntando a WireMock. */
    private GeminiClient cliente(int reintentos) {
        IntegrationsProperties integraciones = new IntegrationsProperties();
        GeminiProvider propiedades = integraciones.getGemini();
        propiedades.setBaseUrl(google.baseUrl() + "/v1beta");
        propiedades.setModel("gemini-2.5-flash");
        propiedades.setMaxRetries(reintentos);
        RestClient rest = new RestClientConfig().geminiRestClient(RestClient.builder(), integraciones);
        return new GeminiClient(rest, propiedades, () -> KEY, json, esperas::add, new PromptLoader());
    }

    private String respuesta(String textoDelModelo) throws Exception {
        return json.writeValueAsString(java.util.Map.of(
                "candidates", List.of(java.util.Map.of(
                        "content", java.util.Map.of("parts", List.of(java.util.Map.of("text", textoDelModelo))),
                        "finishReason", "STOP")),
                "modelVersion", "gemini-2.5-flash"));
    }

    private static String error429(String espera) {
        return "{\"error\": {\"code\": 429, \"status\": \"RESOURCE_EXHAUSTED\", \"details\": "
                + "[{\"@type\": \"type.googleapis.com/google.rpc.RetryInfo\", \"retryDelay\": \"" + espera + "\"}]}}";
    }

    @Test
    void laLlaveViajaEnElEncabezadoYNoEnLaUrl() throws Exception {
        google.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(200)
                .withHeader("Content-Type", "application/json").withBody(respuesta("Hola"))));

        GeminiResponse respuesta = cliente(3).generate(GeminiRequest.of("Saluda"));

        assertThat(respuesta.text()).isEqualTo("Hola");
        google.verify(1, postRequestedFor(urlPathEqualTo(RUTA)).withHeader("x-goog-api-key", equalTo(KEY)));
        assertThat(google.getAllServeEvents().get(0).getRequest().getUrl()).doesNotContain(KEY);
    }

    @Test
    void ante429EsperaLoQuePideGoogleYReintenta() throws Exception {
        google.stubFor(post(urlPathEqualTo(RUTA)).inScenario("cuota").whenScenarioStateIs(Scenario.STARTED)
                .willReturn(aResponse().withStatus(429).withBody(error429("7s"))).willSetStateTo("libre"));
        google.stubFor(post(urlPathEqualTo(RUTA)).inScenario("cuota").whenScenarioStateIs("libre")
                .willReturn(aResponse().withStatus(200).withBody(respuesta("Hola"))));

        GeminiResponse respuesta = cliente(3).generate(GeminiRequest.of("Saluda"));

        assertThat(respuesta.attempts()).isEqualTo(2);
        assertThat(esperas).containsExactly(Duration.ofSeconds(7));
    }

    @Test
    void ante503ReintentaYSiSeAgotanLosReintentosSeRinde() {
        google.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(503)));

        assertThatThrownBy(() -> cliente(2).generate(GeminiRequest.of("Saluda")))
                .isInstanceOf(GeminiException.RetriesExhausted.class);

        google.verify(3, postRequestedFor(urlPathEqualTo(RUTA)));
    }

    @Test
    void unaLlaveRechazadaNoSeReintentaYElMensajeNoLaMuestra() {
        google.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(403)
                .withBody("{\"error\": {\"code\": 403, \"status\": \"PERMISSION_DENIED\", \"message\": \"API key not valid\"}}")));

        assertThatThrownBy(() -> cliente(3).generate(GeminiRequest.of("Saluda")))
                .isInstanceOfSatisfying(GeminiException.Rejected.class, e -> assertThat(e.getMessage()).doesNotContain(KEY));

        google.verify(1, postRequestedFor(urlPathEqualTo(RUTA)));
        assertThat(esperas).isEmpty();
    }

    @Test
    void elBorradorLlevaLasIndicacionesDeLaPersonaEnSuCampoYDevuelveAsuntoYCuerpo() throws Exception {
        google.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(200)
                .withBody(respuesta("{\"subject\": \"Clínica Demo: sistemas conectados\", \"bodyHtml\": \"<p>Buenos días, Laura:</p>\"}"))));

        GeminiDraftResult borrador = cliente(3).draftEmail(BASE, null, CONTACTO, "más formal, ofrece soporte de SAP");

        assertThat(borrador.getSubject()).isEqualTo("Clínica Demo: sistemas conectados");
        assertThat(borrador.getBodyHtml()).contains("Laura");
        // El cuerpo que sale por la red lleva las indicaciones dentro de los datos, no mezcladas con el mensaje base.
        google.verify(1, postRequestedFor(urlPathEqualTo(RUTA))
                .withRequestBody(containing("pmInstructions"))
                .withRequestBody(containing("ofrece soporte de SAP")));
    }

    @Test
    void unaRespuestaQueNoEsElJsonPedidoSeTrataComoInvalida() throws Exception {
        google.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(200).withBody(respuesta("Asunto: hola"))));

        assertThatThrownBy(() -> cliente(3).draftEmail(BASE, null, CONTACTO))
                .isInstanceOf(GeminiException.InvalidResponse.class);
    }
}
