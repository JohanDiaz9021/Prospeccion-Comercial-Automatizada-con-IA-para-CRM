package co.com.gtc.prospeccion.e2e;

import static com.github.tomakehurst.wiremock.client.WireMock.containing;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.testcontainers.junit.jupiter.Testcontainers;

import com.fasterxml.jackson.databind.JsonNode;

/** Desbloquear, descartar, pedirle cambios a Gemini y editar el borrador, de punta a punta con la aplicación arriba. */
@Testcontainers(disabledWithoutDocker = true)
class DesbloqueoYBorradoresTest extends FlujoBase {

    private static final String GEMINI = "/gemini/v1beta/models/gemini-2.5-flash:generateContent";

    private String auth() {
        return "Bearer " + admin(TENANT_A);
    }

    private JsonNode borradoresPorRevisar() throws Exception {
        return data(mvc.perform(get("/api/drafts").param("status", "1").header("Authorization", auth()))
                .andExpect(status().isOk()).andReturn()).path("content");
    }

    private void desbloquear(int run, String nombre) throws Exception {
        mvc.perform(post("/api/search/candidates/" + candidato(TENANT_A, run, nombre) + "/unlock").header("Authorization", auth()))
                .andExpect(status().isOk());
    }

    @Test
    void siApolloNoTieneElCorreoSeBuscaEnHunterConElDominioDeLaEmpresa() throws Exception {
        simularProveedores();
        guardarConfiguracion(TENANT_A);
        int run = buscar(TENANT_A);

        desbloquear(run, "Bruno");

        PROVEEDORES.verify(1, getRequestedFor(urlPathEqualTo("/hunter/v2/email-finder"))
                .withQueryParam("domain", equalTo("otraempresa.co")).withQueryParam("first_name", equalTo("Bruno"))
                .withHeader("X-API-KEY", equalTo("llave-hunter-de-prueba")));
        assertThat(borradoresPorRevisar()).hasSize(1);
        assertThat(borradoresPorRevisar().get(0).path("contactEmail").asText()).isEqualTo("bruno.ramos@otraempresa.co");
    }

    @Test
    void descartarNoGastaCreditosNiCreaProspectoNiBorrador() throws Exception {
        simularProveedores();
        guardarConfiguracion(TENANT_A);
        int run = buscar(TENANT_A);

        mvc.perform(post("/api/search/candidates/" + candidato(TENANT_A, run, "Ana") + "/discard").header("Authorization", auth()))
                .andExpect(status().isOk());

        PROVEEDORES.verify(0, postRequestedFor(urlPathEqualTo("/apollo/api/v1/people/match")));
        assertThat(enBase(TENANT_A, () -> jdbc.queryForObject("SELECT COUNT(*) FROM pm_leaflet", Integer.class))).isZero();
        assertThat(borradoresPorRevisar()).isEmpty();
        JsonNode resultados = data(mvc.perform(get("/api/search/runs/" + run + "/results").header("Authorization", auth()))
                .andReturn());
        assertThat(resultados).anySatisfy(r -> assertThat(r.path("result").asText()).isEqualTo("DESCARTADO_PM"));
    }

    @Test
    void unaPersonaYaVistaNoVuelveAAparecerEnUnaBusquedaNueva() throws Exception {
        simularProveedores();
        guardarConfiguracion(TENANT_A);
        int primera = buscar(TENANT_A);
        mvc.perform(post("/api/search/candidates/" + candidato(TENANT_A, primera, "Ana") + "/discard").header("Authorization", auth()))
                .andExpect(status().isOk());

        int segunda = buscar(TENANT_A);

        JsonNode nuevos = data(mvc.perform(get("/api/search/runs/" + segunda + "/results").header("Authorization", auth()))
                .andReturn());
        // Apollo devuelve a Ana y a Bruno otra vez, pero Ana ya se vio: solo Bruno queda por decidir en la segunda.
        assertThat(nuevos).extracting(r -> r.path("firstName").asText()).doesNotContain("Ana");
    }

    @Test
    void pedirleCambiosAGeminiEnviaLasIndicacionesEnSuCampoYDejaUnaVersionNueva() throws Exception {
        simularProveedores();
        guardarConfiguracion(TENANT_A);
        desbloquear(buscar(TENANT_A), "Ana");
        int contacto = borradoresPorRevisar().get(0).path("pmLeafletContactId").asInt();
        PROVEEDORES.resetRequests();

        mvc.perform(post("/api/drafts/contacts/" + contacto + "/generate").header("Authorization", auth())
                .contentType(MediaType.APPLICATION_JSON).content("{\"instructions\": \"más formal, ofrece soporte de SAP\"}"))
                .andExpect(status().isOk());

        PROVEEDORES.verify(1, postRequestedFor(urlPathEqualTo(GEMINI))
                .withRequestBody(containing("pmInstructions")).withRequestBody(containing("ofrece soporte de SAP")));
        JsonNode versiones = data(mvc.perform(get("/api/drafts/contacts/" + contacto + "/versions").header("Authorization", auth()))
                .andReturn());
        assertThat(versiones).hasSize(2);
    }

    @Test
    void alEditarElBorradorSeLimpiaElHtmlPeligrosoYSeGuardaComoVersionNueva() throws Exception {
        simularProveedores();
        guardarConfiguracion(TENANT_A);
        desbloquear(buscar(TENANT_A), "Ana");
        JsonNode borrador = borradoresPorRevisar().get(0);
        String cuerpo = CUERPO_BORRADOR.replace("Buenos días, Ana:", "Buenas tardes, Ana:") + "<script>alert('x')</script>";

        MvcResultHolder editado = new MvcResultHolder(data(mvc.perform(put("/api/drafts/" + borrador.path("id").asInt())
                .header("Authorization", auth()).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("subject", "Asunto corregido por la persona", "body", cuerpo,
                        "version", borrador.path("version").asInt())))).andExpect(status().isOk()).andReturn()));

        assertThat(editado.valor.path("version").asInt()).isEqualTo(borrador.path("version").asInt() + 1);
        assertThat(editado.valor.path("editedByHuman").asBoolean()).isTrue();
        assertThat(editado.valor.path("body").asText()).contains("Buenas tardes, Ana:").doesNotContain("<script", "alert(");
        assertThat(editado.valor.path("subject").asText()).isEqualTo("Asunto corregido por la persona");
    }

    @Test
    void editarUnaVersionVencidaDaConflictoYNoPisaLoDeOtraPersona() throws Exception {
        simularProveedores();
        guardarConfiguracion(TENANT_A);
        desbloquear(buscar(TENANT_A), "Ana");
        JsonNode borrador = borradoresPorRevisar().get(0);
        String cuerpo = json.writeValueAsString(Map.of("subject", "Cambio 1", "body", CUERPO_BORRADOR,
                "version", borrador.path("version").asInt()));
        mvc.perform(put("/api/drafts/" + borrador.path("id").asInt()).header("Authorization", auth())
                .contentType(MediaType.APPLICATION_JSON).content(cuerpo)).andExpect(status().isOk());

        // La misma versión de partida otra vez: ya la cambió alguien más.
        mvc.perform(put("/api/drafts/" + borrador.path("id").asInt()).header("Authorization", auth())
                .contentType(MediaType.APPLICATION_JSON).content(cuerpo)).andExpect(status().isConflict());
    }

    /** Pequeño contenedor para dejar la aserción en una línea. */
    private record MvcResultHolder(JsonNode valor) {
    }
}
