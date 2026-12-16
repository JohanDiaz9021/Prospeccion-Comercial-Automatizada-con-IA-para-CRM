package co.com.gtc.prospeccion.e2e;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.containing;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.junit.jupiter.Testcontainers;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.client.WireMock;

import co.com.gtc.prospeccion.sending.service.impl.SendDispatcher;

/** Lo común de las pruebas de recorrido: proveedores simulados y los pasos buscar, configurar y desbloquear. */
abstract class FlujoBase extends IntegracionBase {

    protected static final String CUERPO_BORRADOR = "<p>Buenos días, Ana:</p>"
            + "<p>Como Gerente de TI en Clínica Demo, seguramente busca que los sistemas trabajen conectados.</p>"
            + "<p>En GTC ayudamos a empresas medianas colombianas a conectar sus sistemas y automatizar procesos manuales para que "
            + "operen más rápido y con menos errores. Por ejemplo:</p><ul>"
            + "<li>Integramos el ERP, el CRM y la facturación para que la información esté en un solo lugar.</li>"
            + "<li>Automatizamos tareas repetitivas con software a la medida e inteligencia artificial.</li>"
            + "<li>Damos soporte y mantenimiento a plataformas críticas cuando el equipo interno no da abasto.</li></ul>"
            + "<p>¿Le parece si conversamos 20 minutos la próxima semana para ver si algo de esto le sirve a Clínica Demo?</p>"
            + "<p>Cordialmente,</p><p>Equipo Comercial GTC</p>";

    @Autowired
    protected ObjectMapper json;

    @Autowired
    protected SendDispatcher dispatcher;

    // ---------- Proveedores simulados ----------

    protected static String respuestaGemini(String textoDelModelo) throws Exception {
        return new ObjectMapper().writeValueAsString(Map.of(
                "candidates", List.of(Map.of(
                        "content", Map.of("parts", List.of(Map.of("text", textoDelModelo))), "finishReason", "STOP")),
                "usageMetadata", Map.of("promptTokenCount", 100, "candidatesTokenCount", 50),
                "modelVersion", "gemini-2.5-flash"));
    }

    protected void simularProveedores() throws Exception {
        String gemini = "/gemini/v1beta/models/gemini-2.5-flash:generateContent";
        // Por defecto, Gemini interpreta la búsqueda; si la petición trae el mensaje base, redacta el correo.
        PROVEEDORES.stubFor(WireMock.post(urlPathEqualTo(gemini)).atPriority(10).willReturn(aResponse().withStatus(200)
                .withBody(respuestaGemini("{\"understood\": true, \"personTitles\": [\"Gerente de TI\", \"IT Manager\"],"
                        + " \"personSeniorities\": [], \"organizationLocations\": [\"Bogota, Colombia\"],"
                        + " \"organizationIndustries\": [\"hospital & health care\"], \"organizationNumEmployeesRanges\": [\"51,200\"],"
                        + " \"keywords\": []}"))));
        PROVEEDORES.stubFor(WireMock.post(urlPathEqualTo(gemini)).atPriority(1).withRequestBody(containing("baseMessage"))
                .willReturn(aResponse().withStatus(200).withBody(respuestaGemini(
                        json.writeValueAsString(Map.of("subject", "Clínica Demo: menos procesos manuales, sistemas conectados",
                                "bodyHtml", CUERPO_BORRADOR))))));
        // Apollo: dos personas nuevas. Ana tiene correo verificado en Apollo; Bruno no, y su correo sale de Hunter.
        PROVEEDORES.stubFor(WireMock.post(urlPathEqualTo("/apollo/api/v1/mixed_people/api_search")).willReturn(aResponse().withStatus(200)
                .withHeader("x-minute-requests-left", "49")
                .withBody("""
                        {"total_entries": 2, "people": [
                          {"id": "ap-ana", "first_name": "Ana", "last_name_obfuscated": "Pe***z", "title": "Gerente de TI",
                           "has_email": true, "organization": {"name": "Clínica Demo"}},
                          {"id": "ap-bruno", "first_name": "Bruno", "last_name_obfuscated": "Ra***s", "title": "IT Manager",
                           "has_email": false, "organization": {"name": "Otra Empresa"}}]}""")));
        PROVEEDORES.stubFor(WireMock.post(urlPathEqualTo("/apollo/api/v1/people/match")).withQueryParam("id", equalTo("ap-ana"))
                .willReturn(aResponse().withStatus(200).withBody("""
                        {"person": {"id": "ap-ana", "first_name": "Ana", "last_name": "Perez", "title": "Gerente de TI",
                          "email": "ana.perez@clinicademo.co", "email_status": "verified", "city": "Bogota",
                          "organization": {"name": "Clínica Demo", "primary_domain": "clinicademo.co"}}}""")));
        PROVEEDORES.stubFor(WireMock.post(urlPathEqualTo("/apollo/api/v1/people/match")).withQueryParam("id", equalTo("ap-bruno"))
                .willReturn(aResponse().withStatus(200).withBody("""
                        {"person": {"id": "ap-bruno", "first_name": "Bruno", "last_name": "Ramos", "title": "IT Manager",
                          "email": null, "organization": {"name": "Otra Empresa", "primary_domain": "otraempresa.co"}}}""")));
        PROVEEDORES.stubFor(WireMock.get(urlPathEqualTo("/hunter/v2/email-finder")).willReturn(aResponse().withStatus(200)
                .withHeader("X-Credits-Used", "1")
                .withBody("""
                        {"data": {"first_name": "Bruno", "last_name": "Ramos", "email": "bruno.ramos@otraempresa.co", "score": 96,
                          "domain": "otraempresa.co", "verification": {"status": "valid"}}}""")));
    }

    // ---------- Pasos del recorrido ----------

    protected JsonNode data(MvcResult resultado) throws Exception {
        return json.readTree(resultado.getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8)).path("data");
    }

    protected void guardarConfiguracion(String tenant) throws Exception {
        String cuerpo = json.writeValueAsString(Map.of(
                "profileOfInterest", recurso("docs/negocio/perfil-de-interes.json"),
                "baseMessage", recurso("docs/negocio/mensaje-base.txt"),
                "scoreThreshold", 60, "dailySendLimit", 50, "minSpacingSeconds", 0,
                "companyLinkedinUrl", "https://www.linkedin.com/company/gtc-prueba"));
        mvc.perform(put("/api/config").header("Authorization", "Bearer " + admin(tenant))
                .contentType(MediaType.APPLICATION_JSON).content(cuerpo)).andExpect(status().isOk());
    }

    protected int buscar(String tenant) throws Exception {
        String auth = "Bearer " + admin(tenant);
        JsonNode filtros = data(mvc.perform(post("/api/search/interpret").header("Authorization", auth)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"naturalQuery\": \"gerentes de TI de clínicas en Bogotá\"}")).andExpect(status().isOk()).andReturn());
        String cuerpo = json.writeValueAsString(Map.of("naturalQuery", "gerentes de TI de clínicas en Bogotá", "filters", filtros));
        MvcResult run = mvc.perform(post("/api/search/run").header("Authorization", auth)
                .contentType(MediaType.APPLICATION_JSON).content(cuerpo)).andExpect(status().isOk()).andReturn();
        int id = data(run).path("id").asInt();
        // La búsqueda corre en segundo plano: se espera a que termine (estado 3 = Terminada).
        for (int i = 0; i < 100; i++) {
            JsonNode estado = data(mvc.perform(get("/api/search/runs/" + id).header("Authorization", auth)).andReturn());
            if (List.of("3", "4").contains(estado.path("statusCode").asText())) {
                assertThat(estado.path("statusCode").asText()).as("estado de la búsqueda: %s", estado).isEqualTo("3");
                return id;
            }
            Thread.sleep(200);
        }
        throw new AssertionError("La búsqueda no terminó a tiempo");
    }

    protected int candidato(String tenant, int run, String nombre) throws Exception {
        JsonNode resultados = data(mvc.perform(get("/api/search/runs/" + run + "/results")
                .header("Authorization", "Bearer " + admin(tenant))).andExpect(status().isOk()).andReturn());
        for (JsonNode r : resultados) {
            if (nombre.equals(r.path("firstName").asText())) {
                return r.path("id").asInt();
            }
        }
        throw new AssertionError("No aparece " + nombre + " en " + resultados);
    }
}
