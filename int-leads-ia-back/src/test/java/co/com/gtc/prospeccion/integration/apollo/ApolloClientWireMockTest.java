package co.com.gtc.prospeccion.integration.apollo;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.github.tomakehurst.wiremock.http.Fault;
import com.github.tomakehurst.wiremock.stubbing.Scenario;

import co.com.gtc.prospeccion.config.PropertiesConfig.IntegrationsProperties;
import co.com.gtc.prospeccion.config.PropertiesConfig.Provider;
import co.com.gtc.prospeccion.config.RestClientConfig;
import co.com.gtc.prospeccion.integration.apollo.dto.ApolloPeopleSearchRequest;

/**
 * Apollo (3.2) contra un servidor HTTP de verdad (WireMock): lo que se prueba es lo que viaja por la red, los reintentos
 * ante 429, 5xx, cortes de conexión y demoras, y que la llave nunca vaya en la URL. No llama a Apollo ni gasta créditos.
 */
class ApolloClientWireMockTest {

    private static final String KEY = "llave-ficticia-de-prueba";
    private static final String RUTA = "/api/v1/mixed_people/api_search";

    private WireMockServer apollo;
    private final List<Duration> esperas = new ArrayList<>();

    @BeforeEach
    void arrancar() {
        apollo = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        apollo.start();
    }

    @AfterEach
    void apagar() {
        apollo.stop();
    }

    /** El mismo RestClient que arma la aplicación (RestClientConfig), apuntando a WireMock. */
    private ApolloClient cliente(int reintentos, Duration lecturaMaxima) {
        IntegrationsProperties integraciones = new IntegrationsProperties();
        Provider propiedades = integraciones.getApollo();
        propiedades.setBaseUrl(apollo.baseUrl() + "/api/v1");
        propiedades.setMaxRetries(reintentos);
        propiedades.setReadTimeout(lecturaMaxima);
        RestClient rest = new RestClientConfig().apolloRestClient(RestClient.builder(), integraciones);
        return new ApolloClient(rest, propiedades, () -> KEY, new ObjectMapper(), esperas::add);
    }

    private ApolloClient cliente() {
        return cliente(3, Duration.ofSeconds(5));
    }

    private static ApolloPeopleSearchRequest filtros() {
        return ApolloPeopleSearchRequest.builder()
                .personTitles(List.of("Gerente de TI"))
                .personLocations(List.of("Bogota, Colombia"))
                .organizationNumEmployeesRanges(List.of("51,200"))
                .build();
    }

    private static String pagina(int total, int desde, int cuantas) {
        String personas = IntStream.range(desde, desde + cuantas).mapToObj(i -> """
                {"id": "p%d", "first_name": "Nombre%d", "last_name_obfuscated": "Ap***o", "title": "Gerente de TI",
                 "has_email": true, "organization": {"name": "Clínica %d"}}""".formatted(i, i, i))
                .collect(Collectors.joining(","));
        return "{\"total_entries\": %d, \"people\": [%s]}".formatted(total, personas);
    }

    private void responder(String cuerpo) {
        apollo.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(200)
                .withHeader("Content-Type", "application/json")
                .withHeader("x-minute-requests-left", "49").withBody(cuerpo)));
    }

    @Test
    void laLlaveViajaEnElEncabezadoYLosFiltrosEnLaUrlSinLaLlave() {
        responder(pagina(1, 1, 1));

        cliente().searchPage(filtros(), 2, 25);

        apollo.verify(1, postRequestedFor(urlPathEqualTo(RUTA))
                .withHeader("x-api-key", equalTo(KEY))
                .withQueryParam("page", equalTo("2"))
                .withQueryParam("per_page", equalTo("25"))
                .withQueryParam("person_titles[]", equalTo("Gerente de TI"))
                .withQueryParam("person_locations[]", equalTo("Bogota, Colombia"))
                .withQueryParam("organization_num_employees_ranges[]", equalTo("51,200")));
        assertThat(apollo.getAllServeEvents().get(0).getRequest().getUrl()).doesNotContain(KEY);
    }

    @Test
    void recorreLasPaginasYJuntaTodoElResultado() {
        apollo.stubFor(post(urlPathEqualTo(RUTA)).withQueryParam("page", equalTo("1"))
                .willReturn(aResponse().withStatus(200).withBody(pagina(150, 1, 100))));
        apollo.stubFor(post(urlPathEqualTo(RUTA)).withQueryParam("page", equalTo("2"))
                .willReturn(aResponse().withStatus(200).withBody(pagina(150, 101, 50))));

        ApolloSearchResult resultado = cliente().searchAll(filtros(), 1000);

        assertThat(resultado.people()).hasSize(150);
        assertThat(resultado.pagesFetched()).isEqualTo(2);
    }

    @Test
    void ante429CortoEsperaLoQuePideApolloYReintenta() {
        apollo.stubFor(post(urlPathEqualTo(RUTA)).inScenario("429").whenScenarioStateIs(Scenario.STARTED)
                .willReturn(aResponse().withStatus(429).withHeader("retry-after", "12")
                        .withBody("{\"message\": \"límite por minuto\"}"))
                .willSetStateTo("recuperado"));
        apollo.stubFor(post(urlPathEqualTo(RUTA)).inScenario("429").whenScenarioStateIs("recuperado")
                .willReturn(aResponse().withStatus(200).withBody(pagina(1, 1, 1))));

        assertThat(cliente().searchPage(filtros(), 1, 100).people()).hasSize(1);

        assertThat(esperas).containsExactly(Duration.ofSeconds(12));
        apollo.verify(2, postRequestedFor(urlPathEqualTo(RUTA)));
    }

    @Test
    void ante429LargoNoBloqueaYAvisaCuandoReintentar() {
        apollo.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(429)
                .withHeader("retry-after", "3600").withBody("{\"message\": \"600 times per day\"}")));

        assertThatThrownBy(() -> cliente().searchPage(filtros(), 1, 100))
                .isInstanceOfSatisfying(ApolloException.RateLimited.class,
                        e -> assertThat(e.getRetryAfter()).isEqualTo(Duration.ofHours(1)));

        apollo.verify(1, postRequestedFor(urlPathEqualTo(RUTA)));
        assertThat(esperas).isEmpty();
    }

    @Test
    void reintentaAnteUnErrorDelServidorYUnCorteDeConexion() {
        apollo.stubFor(post(urlPathEqualTo(RUTA)).inScenario("fallas").whenScenarioStateIs(Scenario.STARTED)
                .willReturn(aResponse().withStatus(503)).willSetStateTo("corte"));
        apollo.stubFor(post(urlPathEqualTo(RUTA)).inScenario("fallas").whenScenarioStateIs("corte")
                .willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER)).willSetStateTo("bien"));
        apollo.stubFor(post(urlPathEqualTo(RUTA)).inScenario("fallas").whenScenarioStateIs("bien")
                .willReturn(aResponse().withStatus(200).withBody(pagina(1, 1, 1))));

        assertThat(cliente().searchPage(filtros(), 1, 100).people()).hasSize(1);

        assertThat(esperas).hasSize(2);
        apollo.verify(3, postRequestedFor(urlPathEqualTo(RUTA)));
    }

    @Test
    void unaRespuestaMuyLentaSeTrataComoFallaDeRedYSeAgotanLosReintentos() {
        apollo.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(200)
                .withBody(pagina(1, 1, 1)).withFixedDelay(1500)));

        assertThatThrownBy(() -> cliente(1, Duration.ofMillis(300)).searchPage(filtros(), 1, 100))
                .isInstanceOf(ApolloException.RetriesExhausted.class);

        apollo.verify(2, postRequestedFor(urlPathEqualTo(RUTA)));
    }

    @Test
    void siSeAgotanLosReintentosAnteErrorDelServidorSeRinde() {
        apollo.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(502)));

        assertThatThrownBy(() -> cliente().searchPage(filtros(), 1, 100))
                .isInstanceOf(ApolloException.RetriesExhausted.class).hasMessageContaining("4 intentos");

        apollo.verify(4, postRequestedFor(urlPathEqualTo(RUTA)));
    }

    @Test
    void unaLlaveSinAccesoNoSeReintentaYElMensajeNoMuestraLaLlave() {
        apollo.stubFor(post(urlPathEqualTo(RUTA)).willReturn(aResponse().withStatus(403)
                .withBody("{\"error\": \"This API key is not authorized\", \"error_code\": \"API_INACCESSIBLE\"}")));

        assertThatThrownBy(() -> cliente().searchPage(filtros(), 1, 100))
                .isInstanceOfSatisfying(ApolloException.Rejected.class, e -> {
                    assertThat(e.getStatus()).isEqualTo(403);
                    assertThat(e.getMessage()).contains("not authorized").doesNotContain(KEY);
                });

        apollo.verify(1, postRequestedFor(urlPathEqualTo(RUTA)));
        assertThat(esperas).isEmpty();
    }
}
