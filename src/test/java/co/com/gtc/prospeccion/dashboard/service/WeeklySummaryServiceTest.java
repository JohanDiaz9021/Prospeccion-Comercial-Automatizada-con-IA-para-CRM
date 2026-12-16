package co.com.gtc.prospeccion.dashboard.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

import co.com.gtc.prospeccion.common.exception.BusinessException;
import co.com.gtc.prospeccion.config.PropertiesConfig.ProspeccionProperties;
import co.com.gtc.prospeccion.dashboard.dto.DashboardResponseDTO;
import co.com.gtc.prospeccion.integration.mailbox.MailboxPort;
import co.com.gtc.prospeccion.integration.mailbox.dto.OutgoingEmail;
import co.com.gtc.prospeccion.tenantconfig.repository.TenantConfigRepository;

class WeeklySummaryServiceTest {

    private DashboardService dashboard;
    private MailboxPort port;
    private ProspeccionProperties properties;
    private WeeklySummaryService service;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        dashboard = mock(DashboardService.class);
        port = mock(MailboxPort.class);
        ObjectProvider<MailboxPort> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(port);
        TenantConfigRepository configs = mock(TenantConfigRepository.class);
        when(configs.findFirstByFlgActiveTrueOrderByIdDesc()).thenReturn(Optional.empty());
        properties = new ProspeccionProperties();
        properties.getMailbox().setFromAddress("prospeccion@gtc.example");
        properties.getWeeklySummary().setRecipients("jefa@gtc.example; pm@gtc.example, sin-arroba ,jefa@gtc.example");
        when(dashboard.get(any(), any(), any())).thenReturn(datos());
        service = new WeeklySummaryService(dashboard, provider, configs, properties);
    }

    private static DashboardResponseDTO datos() {
        return new DashboardResponseDTO(null, null, null, 4,
                new DashboardResponseDTO.Funnel(100, 0, 12, 12, 10, 9, 3, 2),
                new DashboardResponseDTO.Outcomes(0, 5, 1, 2, 1, 0, 1, 0, 0, 1, 0, 4),
                new DashboardResponseDTO.Rates(null, null, null, null, null),
                new DashboardResponseDTO.Pending(2, 1, null, 0, null));
    }

    @Test
    void enviaLaSemanaPasadaACadaDestinatarioValidoUnaVez() {
        WeeklySummaryService.Result r = service.send();

        LocalDate hoy = LocalDate.now(ZoneId.of(properties.getTimezone()));
        assertThat(r.from()).isEqualTo(hoy.with(DayOfWeek.MONDAY).minusWeeks(1));
        assertThat(r.to()).isEqualTo(r.from().plusDays(6));
        verify(dashboard).get(r.from(), r.to(), null);
        assertThat(r.sentTo()).containsExactly("jefa@gtc.example", "pm@gtc.example");
        ArgumentCaptor<OutgoingEmail> correo = ArgumentCaptor.forClass(OutgoingEmail.class);
        verify(port, times(2)).send(correo.capture());
        OutgoingEmail e = correo.getValue();
        assertThat(e.getSubject()).startsWith("Prospección IA: resumen del");
        assertThat(e.getBodyText()).contains("Correos enviados: 9", "Respondieron: 3", "Pasaron al vendedor: 2",
                "2 borradores por aprobar");
        assertThat(e.getBodyHtml()).contains("Contactos desbloqueados", "<strong>12</strong>");
        assertThat(e.getMessageId()).startsWith("<pia.resumen.").endsWith("@gtc.example>");
        assertThat(e.getUnsubscribeUrl()).isNull();
    }

    @Test
    void siUnDestinatarioFallaSigueConLosDemas() {
        when(port.send(any())).thenThrow(new RuntimeException("rechazado")).thenReturn("id");

        WeeklySummaryService.Result r = service.send();

        assertThat(r.failed()).containsExactly("jefa@gtc.example");
        assertThat(r.sentTo()).containsExactly("pm@gtc.example");
    }

    @Test
    void sinDestinatariosNoEnviaNada() {
        properties.getWeeklySummary().setRecipients("");

        assertThatThrownBy(service::send).isInstanceOf(BusinessException.class);
        verify(port, times(0)).send(any());
    }
}
