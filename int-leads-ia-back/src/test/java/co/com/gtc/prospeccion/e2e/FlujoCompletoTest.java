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

/**
 * El recorrido completo del módulo con la aplicación arriba, MySQL real y Apollo, Hunter y Gemini simulados por WireMock:
 * buscar en lenguaje natural → desbloquear → borrador → aprobar → enviar. Es la prueba que más se parece a un uso real.
 */
@Testcontainers(disabledWithoutDocker = true)
class FlujoCompletoTest extends FlujoBase {

    // ---------- Pruebas ----------

    @Test
    void buscarDesbloquearRedactarAprobarYEnviar() throws Exception {
        simularProveedores();
        guardarConfiguracion(TENANT_A);

        // 1) Búsqueda en lenguaje natural: Gemini la convierte en filtros y Apollo trae a dos personas, sin gastar créditos.
        int run = buscar(TENANT_A);
        PROVEEDORES.verify(postRequestedFor(urlPathEqualTo("/apollo/api/v1/mixed_people/api_search"))
                .withQueryParam("person_titles[]", equalTo("Gerente de TI")));
        PROVEEDORES.verify(0, postRequestedFor(urlPathEqualTo("/apollo/api/v1/people/match")));
        JsonNode pendientes = data(mvc.perform(get("/api/search/runs/" + run + "/results")
                .header("Authorization", "Bearer " + admin(TENANT_A))).andReturn());
        assertThat(pendientes).hasSize(2);
        assertThat(pendientes).allSatisfy(p -> assertThat(p.path("result").asText()).isEqualTo("PENDIENTE"));
        assertThat(enBase(TENANT_A, () -> jdbc.queryForObject("SELECT COUNT(*) FROM pm_leaflet", Integer.class))).isZero();

        // 2) La persona desbloquea a Ana: se consigue el correo, se crea el prospecto con persona y empresa, y Gemini redacta.
        int ana = candidato(TENANT_A, run, "Ana");
        mvc.perform(post("/api/search/candidates/" + ana + "/unlock").header("Authorization", "Bearer " + admin(TENANT_A)))
                .andExpect(status().isOk());
        PROVEEDORES.verify(1, postRequestedFor(urlPathEqualTo("/apollo/api/v1/people/match")));
        assertThat(enBase(TENANT_A, () -> jdbc.queryForMap("SELECT FIRSTNAME, SURNAME, MIDDLESURNAME FROM pm_leaflet")))
                .containsEntry("MIDDLESURNAME", "Clínica Demo");
        assertThat(enBase(TENANT_A, () -> jdbc.queryForList("SELECT VALUE FROM pm_leafletcontactmedium", String.class)))
                .containsExactly("ana.perez@clinicademo.co");

        // 3) El borrador queda en Correos por Aprobar, listo y sin avisos.
        JsonNode borradores = data(mvc.perform(get("/api/drafts").param("status", "1")
                .header("Authorization", "Bearer " + admin(TENANT_A))).andExpect(status().isOk()).andReturn());
        assertThat(borradores.path("content")).hasSize(1);
        JsonNode borrador = borradores.path("content").get(0);
        assertThat(borrador.path("subject").asText()).isEqualTo("Clínica Demo: menos procesos manuales, sistemas conectados");
        assertThat(borrador.path("contactEmail").asText()).isEqualTo("ana.perez@clinicademo.co");
        assertThat(borrador.path("warnings")).isEmpty();
        // Las indicaciones y el mensaje base viajaron a Gemini dentro de los datos.
        PROVEEDORES.verify(postRequestedFor(urlPathEqualTo("/gemini/v1beta/models/gemini-2.5-flash:generateContent"))
                .withRequestBody(containing("baseMessage")).withRequestBody(containing("Clínica Demo")));

        // 4) La persona aprueba: el correo entra a la cola de envío.
        int idBorrador = borrador.path("id").asInt();
        mvc.perform(post("/api/drafts/" + idBorrador + "/approve").header("Authorization", "Bearer " + admin(TENANT_A)))
                .andExpect(status().isOk());
        assertThat(enBase(TENANT_A, () -> jdbc.queryForObject("SELECT COUNT(*) FROM la_sendqueue", Integer.class))).isEqualTo(1);

        // 5) El envío sale por el buzón: con pie legal, enlace de baja y su Message-ID.
        var despacho = enBase(TENANT_A, () -> dispatcher.dispatch(new BuzonSimulado(), true));
        assertThat(BuzonSimulado.ENVIADOS).hasSize(1);
        var correo = BuzonSimulado.ENVIADOS.get(0);
        assertThat(correo.getTo()).isEqualTo("ana.perez@clinicademo.co");
        // Sale del buzón de marketing, con copia a quien aprobó en el CRM (su correo de sc_user).
        assertThat(correo.getFromAddress()).isEqualTo("prospeccion@gtc-prueba.local");
        assertThat(correo.getCc()).isEqualTo("admin.local@example.invalid");
        assertThat(correo.getSubject()).isEqualTo("Clínica Demo: menos procesos manuales, sistemas conectados");
        assertThat(correo.getBodyHtml()).contains("Equipo Comercial GTC").contains("unsubscribe");
        assertThat(correo.getMessageId()).startsWith("<pia.");
        assertThat(correo.getUnsubscribeUrl()).startsWith("http://localhost/public/unsubscribe");
    }
}
