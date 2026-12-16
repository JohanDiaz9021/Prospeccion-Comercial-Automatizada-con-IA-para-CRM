package co.com.gtc.prospeccion.integration.hunter;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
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

import co.com.gtc.prospeccion.config.PropertiesConfig.IntegrationsProperties;
import co.com.gtc.prospeccion.config.PropertiesConfig.Provider;
import co.com.gtc.prospeccion.config.RestClientConfig;
import co.com.gtc.prospeccion.integration.hunter.dto.HunterEmailFinderResponse;
import co.com.gtc.prospeccion.integration.hunter.dto.HunterVerifierResponse;

/** Hunter (4.1) contra un servidor HTTP de verdad (WireMock): no llama a Hunter ni gasta créditos. */
class HunterClientWireMockTest {

    private static final String KEY = "llave-ficticia-de-prueba";
    private static final String FINDER = "/v2/email-finder";
    private static final String VERIFIER = "/v2/email-verifier";

    private WireMockServer hunter;
    private final List<Duration> esperas = new ArrayList<>();

    @BeforeEach
    void arrancar() {
        hunter = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        hunter.start();
    }

    @AfterEach
    void apagar() {
        hunter.stop();
    }

    /** El mismo RestClient que arma la aplicación (RestClientConfig), apuntando a WireMock. */
    private HunterClient cliente() {
        IntegrationsProperties integraciones = new IntegrationsProperties();
        Provider propiedades = integraciones.getHunter();
        propiedades.setBaseUrl(hunter.baseUrl() + "/v2");
        propiedades.setMaxRetries(2);
        RestClient rest = new RestClientConfig().hunterRestClient(RestClient.builder(), integraciones);
        return new HunterClient(rest, propiedades, () -> KEY, new ObjectMapper(), esperas::add);
    }

    private static String error(String id, int codigo) {
        return "{\"errors\": [{\"id\": \"" + id + "\", \"code\": " + codigo + ", \"details\": \"detalle\"}]}";
    }

    @Test
    void elFinderEnviaLaLlaveEnElEncabezadoYLosParametrosEnLaUrl() {
        hunter.stubFor(get(urlPathEqualTo(FINDER)).willReturn(aResponse().withStatus(200)
                .withHeader("Content-Type", "application/json").withHeader("X-Credits-Used", "1")
                .withBody("""
                        {"data": {"first_name": "Ana", "last_name": "Ficticia", "email": "ana@empresa-demo.co",
                          "score": 94, "domain": "empresa-demo.co", "accept_all": false,
                          "verification": {"date": "2026-11-01", "status": "valid"}}, "meta": {}}""")));

        HunterEmailFinderResponse encontrado = cliente().findEmail("empresa-demo.co", "Ana", "Ficticia").orElseThrow();

        assertThat(encontrado.getEmail()).isEqualTo("ana@empresa-demo.co");
        assertThat(encontrado.getScore()).isEqualTo(94);
        hunter.verify(1, getRequestedFor(urlPathEqualTo(FINDER))
                .withHeader("X-API-KEY", equalTo(KEY))
                .withQueryParam("domain", equalTo("empresa-demo.co"))
                .withQueryParam("first_name", equalTo("Ana"))
                .withQueryParam("last_name", equalTo("Ficticia")));
        assertThat(hunter.getAllServeEvents().get(0).getRequest().getUrl()).doesNotContain(KEY);
    }

    @Test
    void sinCorreoEncontradoDevuelveVacioSeaPorDatoNuloOPor404() {
        hunter.stubFor(get(urlPathEqualTo(FINDER)).inScenario("sin correo").whenScenarioStateIs(Scenario.STARTED)
                .willReturn(aResponse().withStatus(200).withBody("{\"data\": {\"email\": null, \"score\": null}}"))
                .willSetStateTo("404"));
        hunter.stubFor(get(urlPathEqualTo(FINDER)).inScenario("sin correo").whenScenarioStateIs("404")
                .willReturn(aResponse().withStatus(404).withBody(error("email_not_found", 404))));

        assertThat(cliente().findEmail("empresa-demo.co", "Ana", "Ficticia")).isEmpty();
        assertThat(cliente().findEmail("empresa-demo.co", "Ana", "Ficticia")).isEmpty();
    }

    @Test
    void unaPersonaQuePidioNoSerProcesadaCortaElFlujo() {
        hunter.stubFor(get(urlPathEqualTo(FINDER)).willReturn(aResponse().withStatus(451)
                .withBody(error("claimed_email", 451))));

        assertThatThrownBy(() -> cliente().findEmail("empresa-demo.co", "Ana", "Ficticia"))
                .isInstanceOf(HunterException.OptedOut.class);
    }

    @Test
    void elCupoDelPlanAgotadoNoSeReintenta() {
        hunter.stubFor(get(urlPathEqualTo(FINDER)).willReturn(aResponse().withStatus(429)
                .withBody(error("too_many_requests", 429))));

        assertThatThrownBy(() -> cliente().findEmail("empresa-demo.co", "Ana", "Ficticia"))
                .isInstanceOf(HunterException.QuotaExhausted.class);

        hunter.verify(1, getRequestedFor(urlPathEqualTo(FINDER)));
        assertThat(esperas).isEmpty();
    }

    @Test
    void elLimitePorSegundoEsperaYReintenta() {
        hunter.stubFor(get(urlPathEqualTo(FINDER)).inScenario("limite").whenScenarioStateIs(Scenario.STARTED)
                .willReturn(aResponse().withStatus(403).withBody(error("too_many_requests", 403)))
                .willSetStateTo("libre"));
        hunter.stubFor(get(urlPathEqualTo(FINDER)).inScenario("limite").whenScenarioStateIs("libre")
                .willReturn(aResponse().withStatus(200)
                        .withBody("{\"data\": {\"email\": \"ana@empresa-demo.co\", \"score\": 90}}")));

        assertThat(cliente().findEmail("empresa-demo.co", "Ana", "Ficticia")).isPresent();

        assertThat(esperas).hasSize(1);
        hunter.verify(2, getRequestedFor(urlPathEqualTo(FINDER)));
    }

    @Test
    void unErrorDelServidorAgotaLosReintentos() {
        hunter.stubFor(get(urlPathEqualTo(FINDER)).willReturn(aResponse().withStatus(500)));

        assertThatThrownBy(() -> cliente().findEmail("empresa-demo.co", "Ana", "Ficticia"))
                .isInstanceOf(HunterException.RetriesExhausted.class);

        hunter.verify(3, getRequestedFor(urlPathEqualTo(FINDER)));
    }

    @Test
    void laVerificacionEnCursoSeVuelveAConsultarHastaTenerRespuesta() {
        hunter.stubFor(get(urlPathEqualTo(VERIFIER)).inScenario("verificacion").whenScenarioStateIs(Scenario.STARTED)
                .willReturn(aResponse().withStatus(202).withBody("{}")).willSetStateTo("lista"));
        hunter.stubFor(get(urlPathEqualTo(VERIFIER)).inScenario("verificacion").whenScenarioStateIs("lista")
                .willReturn(aResponse().withStatus(200).withHeader("X-Credits-Used", "0.5")
                        .withBody("{\"data\": {\"status\": \"valid\", \"score\": 96, \"email\": \"ana@empresa-demo.co\"}}")));

        HunterVerifierResponse respuesta = cliente().verifyEmail("ana@empresa-demo.co");

        assertThat(respuesta.getStatus()).isEqualTo("valid");
        hunter.verify(2, getRequestedFor(urlPathEqualTo(VERIFIER)).withQueryParam("email", equalTo("ana@empresa-demo.co")));
    }
}
