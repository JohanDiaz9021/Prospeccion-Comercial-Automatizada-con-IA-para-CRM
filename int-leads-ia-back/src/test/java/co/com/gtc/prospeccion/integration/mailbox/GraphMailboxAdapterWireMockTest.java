package co.com.gtc.prospeccion.integration.mailbox;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathMatching;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.Set;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;

import co.com.gtc.prospeccion.config.PropertiesConfig.ProspeccionProperties;
import co.com.gtc.prospeccion.integration.mailbox.dto.OutgoingEmail;

/**
 * Envío por Microsoft Graph (5.2) contra WireMock: el correo viaja como MIME en Base64 con todos sus encabezados, y cada
 * respuesta de Graph se traduce a "reintentar" o "no reintentar". No envía nada real.
 */
class GraphMailboxAdapterWireMockTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String SECRETO = "secreto-que-nunca-debe-salir";
    private static final String BUZON = "marketing@gtccorporation.com";
    private static final String ENVIO = "/v1.0/users/marketing%40gtccorporation.com/sendMail";

    private WireMockServer graph;

    @BeforeEach
    void arrancar() {
        graph = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        graph.start();
        graph.stubFor(post(urlPathEqualTo("/token")).willReturn(aResponse().withStatus(200)
                .withBody("{\"access_token\":\"token-de-prueba\",\"expires_in\":3600}")));
        graph.stubFor(post(urlPathEqualTo(ENVIO)).willReturn(aResponse().withStatus(202)));
    }

    @AfterEach
    void apagar() {
        graph.stop();
    }

    private GraphMailboxAdapter adaptador(Set<String> permitidos) {
        EntraTokenProvider token = new EntraTokenProvider(graph.baseUrl() + "/token", "client-id", SECRETO,
                "https://graph.microsoft.com/.default", JSON);
        return new GraphMailboxAdapter(graph.baseUrl() + "/v1.0", token, BUZON, permitidos, JSON);
    }

    private static OutgoingEmail correo() {
        OutgoingEmail e = MimeEmailsTest.correo();
        e.setFromAddress(BUZON);
        e.setTo("ana.perez@clinica-demo.example");
        return e;
    }

    private String mimeEnviado() {
        String base64 = graph.getAllServeEvents().stream().filter(s -> s.getRequest().getUrl().endsWith("/sendMail"))
                .findFirst().orElseThrow().getRequest().getBodyAsString();
        return new String(Base64.getMimeDecoder().decode(base64), StandardCharsets.UTF_8);
    }

    @Test
    void envíaElMimeCompletoEnBase64ConElTokenDeLaAplicacion() {
        OutgoingEmail e = correo();
        e.setCc("monica.rojas@gtccorporation.com");

        String id = adaptador(null).send(e);

        assertThat(id).isEqualTo(MimeEmailsTest.NUESTRO_ID);
        graph.verify(1, postRequestedFor(urlPathEqualTo(ENVIO))
                .withHeader("Authorization", equalTo("Bearer token-de-prueba"))
                .withHeader("Content-Type", equalTo("text/plain")));
        String mime = mimeEnviado();
        // Los encabezados propios llegan tal cual: de ahí se reconocen después las respuestas y los rebotes.
        assertThat(mime).contains("Message-ID: " + MimeEmailsTest.NUESTRO_ID)
                .contains("From: ").contains(BUZON)
                .contains("To: ").contains("ana.perez@clinica-demo.example")
                .contains("Cc: monica.rojas@gtccorporation.com")
                .contains("List-Unsubscribe-Post: List-Unsubscribe=One-Click")
                .contains("Content-Type: multipart/alternative");
        // El cuerpo viaja codificado: al leerlo de vuelta con el lector de MIME del sistema sale el texto original.
        assertThat(MimeEmails.parse(mime.getBytes(StandardCharsets.UTF_8), "x", null, null).getBodyText())
                .contains("Le escribo por integración.");
    }

    @Test
    void elSecretoNuncaViajaEnElEnvioSoloEnLaPeticionDelToken() {
        adaptador(null).send(correo());

        assertThat(graph.getAllServeEvents()).filteredOn(s -> s.getRequest().getUrl().endsWith("/sendMail"))
                .allSatisfy(s -> assertThat(s.getRequest().getBodyAsString()).doesNotContain(SECRETO));
    }

    @Test
    void elTokenSePideUnaVezParaVariosEnvios() {
        GraphMailboxAdapter a = adaptador(null);

        a.send(correo());
        a.send(correo());

        graph.verify(1, postRequestedFor(urlPathEqualTo("/token")));
        graph.verify(2, postRequestedFor(urlPathEqualTo(ENVIO)));
    }

    // ---------- Seguro de pruebas ----------

    @Test
    void conListaDePruebaSoloEnviaAlosPermitidosYTambienLaCopia() {
        GraphMailboxAdapter a = adaptador(GraphMailboxAdapter.allowed("ana.perez@clinica-demo.example, otra@x.example"));

        a.send(correo());

        OutgoingEmail otro = correo();
        otro.setTo("cliente.real@empresa.co");
        assertThatThrownBy(() -> a.send(otro)).isInstanceOfSatisfying(MailboxSendException.class,
                ex -> assertThat(ex.isPermanent()).isTrue());

        OutgoingEmail conCopiaNoPermitida = correo();
        conCopiaNoPermitida.setCc("alguien@gtccorporation.com");
        assertThatThrownBy(() -> a.send(conCopiaNoPermitida)).isInstanceOf(MailboxSendException.class);

        // Solo el primero llegó a Graph.
        graph.verify(1, postRequestedFor(urlPathEqualTo(ENVIO)));
    }

    @Test
    void laListaVaciaOAsteriscoSignificaATodos() {
        assertThat(GraphMailboxAdapter.allowed(null)).isNull();
        assertThat(GraphMailboxAdapter.allowed("   ")).isNull();
        assertThat(GraphMailboxAdapter.allowed("*")).isNull();
        assertThat(GraphMailboxAdapter.allowed(" A@x.co ; b@x.co ")).containsExactlyInAnyOrder("a@x.co", "b@x.co");
    }

    // ---------- Qué se reintenta y qué no ----------

    private void graphResponde(int estado, String cuerpo) {
        graph.stubFor(post(urlPathEqualTo(ENVIO)).willReturn(aResponse().withStatus(estado).withBody(cuerpo)));
    }

    @Test
    void unaDireccionInvalidaOUnCorreoMalFormadoNoSeReintenta() {
        graphResponde(400, "{\"error\":{\"code\":\"ErrorInvalidRecipients\",\"message\":\"cliente@secreto.co no existe\"}}");

        assertThatThrownBy(() -> adaptador(null).send(correo())).isInstanceOfSatisfying(MailboxSendException.class, e -> {
            assertThat(e.isPermanent()).isTrue();
            assertThat(e.getMessage()).contains("ErrorInvalidRecipients").doesNotContain("cliente@secreto.co");
        });
    }

    @Test
    void sinPermisoOSinConsentimientoSeReintentaYDiceQueRevisar() {
        graphResponde(403, "{\"error\":{\"code\":\"ErrorAccessDenied\",\"message\":\"Access is denied\"}}");

        assertThatThrownBy(() -> adaptador(null).send(correo())).isInstanceOfSatisfying(MailboxSendException.class, e -> {
            assertThat(e.isPermanent()).isFalse();
            assertThat(e.getMessage()).contains("Mail.Send").contains("política de acceso").contains(BUZON);
        });
    }

    @Test
    void unBuzonQueNoExisteOUnTokenRechazadoTambienSeReintentan() {
        graphResponde(404, "{\"error\":{\"code\":\"ErrorInvalidUser\"}}");
        assertThatThrownBy(() -> adaptador(null).send(correo())).isInstanceOfSatisfying(MailboxSendException.class, e -> {
            assertThat(e.isPermanent()).isFalse();
            assertThat(e.getMessage()).contains("MAILBOX_FROM_ADDRESS");
        });

        graphResponde(401, "{\"error\":{\"code\":\"InvalidAuthenticationToken\"}}");
        assertThatThrownBy(() -> adaptador(null).send(correo())).isInstanceOfSatisfying(MailboxSendException.class, e -> {
            assertThat(e.isPermanent()).isFalse();
            assertThat(e.getMessage()).contains("secreto");
        });
    }

    @Test
    void ante429O5xxSeReintentaDespues() {
        for (int estado : new int[] { 429, 500, 503 }) {
            graphResponde(estado, "{}");

            assertThatThrownBy(() -> adaptador(null).send(correo())).as("HTTP %d", estado)
                    .isInstanceOfSatisfying(MailboxSendException.class, e -> assertThat(e.isPermanent()).isFalse());
        }
    }

    @Test
    void siMicrosoftRechazaElSecretoNoSeEnviaNadaYNoSeMuestraElSecreto() {
        graph.stubFor(post(urlPathEqualTo("/token")).willReturn(aResponse().withStatus(401)
                .withBody("{\"error\":\"invalid_client\",\"error_description\":\"AADSTS7000215: Invalid client secret provided.\"}")));

        assertThatThrownBy(() -> adaptador(null).send(correo())).isInstanceOfSatisfying(MailboxSendException.class, e -> {
            assertThat(e.isPermanent()).isFalse();
            assertThat(e.getMessage()).contains("AADSTS7000215").doesNotContain(SECRETO);
        });
        graph.verify(0, postRequestedFor(urlPathEqualTo(ENVIO)));
    }

    @Test
    void unaFallaDeRedSeReintenta() {
        GraphMailboxAdapter a = adaptador(null);
        a.send(correo());
        graph.stop();

        assertThatThrownBy(() -> a.send(correo())).isInstanceOfSatisfying(MailboxSendException.class,
                e -> assertThat(e.isPermanent()).isFalse());
    }

    @Test
    void unCorreoSinDestinatarioNoLlegaAGraph() {
        OutgoingEmail sinDestino = correo();
        sinDestino.setTo(null);

        assertThatThrownBy(() -> adaptador(null).send(sinDestino)).isInstanceOfSatisfying(MailboxSendException.class,
                e -> assertThat(e.isPermanent()).isTrue());
        graph.verify(0, postRequestedFor(urlPathEqualTo(ENVIO)));
    }

    // ---------- Lectura y configuración ----------

    @Test
    void leeElBuzonDeMarketingConElMismoTokenYSinPedirLlaveDeTenant() {
        graph.stubFor(get(urlPathEqualTo("/v1.0/users/marketing%40gtccorporation.com/mailFolders/inbox/messages"))
                .willReturn(aResponse().withStatus(200).withBody("{\"value\":[]}")));
        graph.stubFor(get(urlPathMatching("/v1.0/users/.*/mailFolders/junkemail/messages"))
                .willReturn(aResponse().withStatus(404).withBody("{}")));
        GraphMailboxAdapter a = adaptador(null);

        assertThat(a.requiresMailboxKey()).isFalse();
        assertThat(a.readInbox(null, LocalDateTime.of(2026, 12, 1, 0, 0))).isEmpty();
    }

    @Test
    void sinLasCredencialesDeLaAplicacionElServicioNoArranca() {
        ProspeccionProperties p = new ProspeccionProperties();
        p.getMailbox().setFromAddress(BUZON);

        assertThatThrownBy(() -> new GraphMailboxAdapter(p, JSON)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("SMTP_OAUTH_TENANT_ID");

        ProspeccionProperties sinBuzon = new ProspeccionProperties();
        assertThatThrownBy(() -> new GraphMailboxAdapter(sinBuzon, JSON)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MAILBOX_FROM_ADDRESS");
    }

    @Test
    void conTodoConfiguradoArrancaYUsaLaUrlDeTokenDelInquilino() {
        ProspeccionProperties p = new ProspeccionProperties();
        p.getMailbox().setFromAddress(BUZON);
        p.getMailbox().getSmtp().setOauthTenantId("00000000-0000-0000-0000-000000000000");
        p.getMailbox().getSmtp().setOauthClientId("client-id");
        p.getMailbox().getSmtp().setOauthClientSecret(SECRETO);
        p.getMailbox().getSmtp().setAllowedRecipients("prueba@x.example");

        GraphMailboxAdapter a = new GraphMailboxAdapter(p, JSON);

        assertThat(a.requiresMailboxKey()).isFalse();
    }

    @Test
    void elMensajeNoMuestraLaCopiaNiElDestinatarioAlRechazarse() {
        graphResponde(400, "{\"error\":{\"code\":\"ErrorInvalidRecipients\"}}");
        OutgoingEmail e = correo();
        e.setCc("monica.rojas@gtccorporation.com");

        assertThatThrownBy(() -> adaptador(null).send(e)).isInstanceOfSatisfying(MailboxSendException.class,
                ex -> assertThat(ex.getMessage()).doesNotContain("monica.rojas").doesNotContain("ana.perez"));
    }

    /** Lo que pasó el 2026-12-03: con dos constructores, Spring no arrancaba el servicio. Aquí lo crea Spring, no la prueba. */
    @Test
    void springCreaElConectorCuandoElProveedorEsGraph() {
        new org.springframework.boot.test.context.runner.ApplicationContextRunner()
                .withUserConfiguration(GraphMailboxAdapter.class)
                .withBean(ProspeccionProperties.class, () -> {
                    ProspeccionProperties p = new ProspeccionProperties();
                    p.getMailbox().setFromAddress(BUZON);
                    p.getMailbox().getSmtp().setOauthTenantId("00000000-0000-0000-0000-000000000000");
                    p.getMailbox().getSmtp().setOauthClientId("client-id");
                    p.getMailbox().getSmtp().setOauthClientSecret(SECRETO);
                    return p;
                })
                .withBean(ObjectMapper.class, () -> JSON)
                .withPropertyValues("prospeccion.mailbox.provider=graph")
                .run(contexto -> {
                    assertThat(contexto).hasNotFailed();
                    assertThat(contexto).hasSingleBean(MailboxPort.class);
                    assertThat(contexto.getBean(MailboxPort.class)).isInstanceOf(GraphMailboxAdapter.class);
                });
    }

    @Test
    void conOtroProveedorSpringNoCreaElConectorDeGraph() {
        new org.springframework.boot.test.context.runner.ApplicationContextRunner()
                .withUserConfiguration(GraphMailboxAdapter.class)
                .withBean(ProspeccionProperties.class, ProspeccionProperties::new)
                .withBean(ObjectMapper.class, () -> JSON)
                .withPropertyValues("prospeccion.mailbox.provider=none")
                .run(contexto -> assertThat(contexto).doesNotHaveBean(GraphMailboxAdapter.class));
    }
}
