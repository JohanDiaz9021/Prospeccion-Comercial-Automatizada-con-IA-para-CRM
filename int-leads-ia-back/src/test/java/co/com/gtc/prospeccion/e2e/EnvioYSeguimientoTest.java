package co.com.gtc.prospeccion.e2e;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.testcontainers.junit.jupiter.Testcontainers;

import com.fasterxml.jackson.databind.JsonNode;

import co.com.gtc.prospeccion.handoff.service.ReplyHandoffService;
import co.com.gtc.prospeccion.integration.mailbox.dto.IncomingMessage;
import co.com.gtc.prospeccion.integration.mailbox.dto.OutgoingEmail;
import co.com.gtc.prospeccion.tracking.service.TrackingService;

/**
 * Lo que pasa después de aprobar: el envío, las respuestas del cliente que pasan al vendedor, las bajas por enlace, los
 * rebotes. Aplicación completa, MySQL real, proveedores simulados y buzón de mentira.
 */
@Testcontainers(disabledWithoutDocker = true)
class EnvioYSeguimientoTest extends FlujoBase {

    @Autowired
    private TrackingService tracking;

    @Autowired
    private ReplyHandoffService handoff;

    private String auth() {
        return "Bearer " + admin(TENANT_A);
    }

    /** Busca, desbloquea a Ana, aprueba y envía; devuelve el correo que salió por el buzón. */
    private OutgoingEmail enviarCorreoAAna() throws Exception {
        simularProveedores();
        guardarConfiguracion(TENANT_A);
        int run = buscar(TENANT_A);
        mvc.perform(post("/api/search/candidates/" + candidato(TENANT_A, run, "Ana") + "/unlock").header("Authorization", auth()))
                .andExpect(status().isOk());
        JsonNode borrador = data(mvc.perform(get("/api/drafts").param("status", "1").header("Authorization", auth()))
                .andReturn()).path("content").get(0);
        mvc.perform(post("/api/drafts/" + borrador.path("id").asInt() + "/approve").header("Authorization", auth()))
                .andExpect(status().isOk());
        enBase(TENANT_A, () -> dispatcher.dispatch(new BuzonSimulado(), true));
        assertThat(BuzonSimulado.ENVIADOS).hasSize(1);
        return BuzonSimulado.ENVIADOS.get(0);
    }

    private static IncomingMessage respuestaA(OutgoingEmail enviado, String texto) {
        return IncomingMessage.builder().providerMessageId("graph-respuesta-1").internetMessageId("<r1@clinicademo.co>")
                .inReplyTo(enviado.getMessageId()).references(List.of(enviado.getMessageId()))
                .from("ana.perez@clinicademo.co").subject("Re: " + enviado.getSubject()).receivedAt(LocalDateTime.now())
                .headers(Map.of()).bodyText(texto).build();
    }

    @Test
    void quienResponde_pasaAlVendedorComoTareaEnElCrmYSoloUnaVez() throws Exception {
        OutgoingEmail enviado = enviarCorreoAAna();
        BuzonSimulado.BANDEJA.add(respuestaA(enviado, "Me interesa, llámeme mañana."));

        var lectura = enBase(TENANT_A, () -> tracking.syncMailbox());
        var pase = enBase(TENANT_A, () -> handoff.handOffPending());

        assertThat(lectura.replies()).isEqualTo(1);
        assertThat(pase.handedOff()).isEqualTo(1);
        assertThat(enBase(TENANT_A, () -> jdbc.queryForObject("SELECT COUNT(*) FROM pm_task", Integer.class))).isEqualTo(1);
        assertThat(enBase(TENANT_A, () -> jdbc.queryForObject("SELECT COUNT(*) FROM pm_taskleaflet", Integer.class))).isEqualTo(1);
        // Leer el mismo mensaje otra vez no duplica la respuesta ni la tarea.
        var otraLectura = enBase(TENANT_A, () -> tracking.syncMailbox());
        var otroPase = enBase(TENANT_A, () -> handoff.handOffPending());
        assertThat(otraLectura.replies()).isZero();
        assertThat(otroPase.handedOff()).isZero();
        assertThat(enBase(TENANT_A, () -> jdbc.queryForObject("SELECT COUNT(*) FROM pm_task", Integer.class))).isEqualTo(1);
    }

    @Test
    void elEnlaceDeBajaDelCorreoBloqueaAlContactoParaSiempre() throws Exception {
        OutgoingEmail enviado = enviarCorreoAAna();
        assertThat(enviado.getUnsubscribeUrl()).contains("?t=");
        String token = enviado.getUnsubscribeUrl().substring(enviado.getUnsubscribeUrl().indexOf("?t=") + 3);

        // La página pública funciona sin sesión y con un solo clic.
        mvc.perform(post("/public/unsubscribe").param("t", token)).andExpect(status().isOk());

        JsonNode bajas = data(mvc.perform(get("/api/suppressions").header("Authorization", auth())).andExpect(status().isOk())
                .andReturn());
        assertThat(bajas.toString()).contains("ana.perez@clinicademo.co");
    }

    @Test
    void unEnlaceDeBajaAlteradoSeRechazaSinBloquearANadie() throws Exception {
        OutgoingEmail enviado = enviarCorreoAAna();
        String url = enviado.getUnsubscribeUrl();
        String alterado = url.substring(url.indexOf("?t=") + 3, url.length() - 4) + "XXXX";

        int estado = mvc.perform(post("/public/unsubscribe").param("t", alterado)).andReturn().getResponse().getStatus();

        assertThat(estado).isBetween(400, 499);
        JsonNode bajas = data(mvc.perform(get("/api/suppressions").header("Authorization", auth())).andReturn());
        assertThat(bajas.toString()).doesNotContain("ana.perez@clinicademo.co");
    }

    @Test
    void unReboteDuroBloqueaElCorreoYNoCuentaComoRespuesta() throws Exception {
        OutgoingEmail enviado = enviarCorreoAAna();
        BuzonSimulado.BANDEJA.add(IncomingMessage.builder().providerMessageId("graph-rebote-1")
                .internetMessageId("<rebote-1@outlook.com>").from("postmaster@outlook.com").subject("Undeliverable: " + enviado.getSubject())
                .receivedAt(LocalDateTime.now()).headers(Map.of("content-type", "multipart/report; report-type=delivery-status"))
                .inReplyTo(enviado.getMessageId()).references(List.of(enviado.getMessageId()))
                .deliveryStatus("Final-Recipient: rfc822; ana.perez@clinicademo.co\nAction: failed\nStatus: 5.1.1\n")
                .bodyText("No se pudo entregar.").build());

        var lectura = enBase(TENANT_A, () -> tracking.syncMailbox());

        assertThat(lectura.replies()).isZero();
        assertThat(lectura.hardBounces()).isEqualTo(1);
        JsonNode bajas = data(mvc.perform(get("/api/suppressions").header("Authorization", auth())).andReturn());
        assertThat(bajas.toString()).contains("ana.perez@clinicademo.co");
    }

    @Test
    void elPanelMuestraElEmbudoDeLoQueSeHizo() throws Exception {
        OutgoingEmail enviado = enviarCorreoAAna();
        BuzonSimulado.BANDEJA.add(respuestaA(enviado, "Me interesa."));
        enBase(TENANT_A, () -> tracking.syncMailbox());
        enBase(TENANT_A, () -> handoff.handOffPending());

        JsonNode panel = data(mvc.perform(get("/api/dashboard").header("Authorization", auth())).andExpect(status().isOk()).andReturn());

        JsonNode embudo = panel.path("funnel");
        assertThat(embudo.path("contacts").asInt()).isEqualTo(1);
        assertThat(embudo.path("approved").asInt()).isEqualTo(1);
        assertThat(embudo.path("sent").asInt()).isEqualTo(1);
        assertThat(embudo.path("replied").asInt()).isEqualTo(1);
        assertThat(embudo.path("handedOff").asInt()).isEqualTo(1);
    }
}
