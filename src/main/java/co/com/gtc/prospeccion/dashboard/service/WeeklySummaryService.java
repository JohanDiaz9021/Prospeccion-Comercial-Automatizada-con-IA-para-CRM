package co.com.gtc.prospeccion.dashboard.service;

import java.security.SecureRandom;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.web.util.HtmlUtils;

import co.com.gtc.prospeccion.common.constants.MessageKeys;
import co.com.gtc.prospeccion.common.exception.BusinessException;
import co.com.gtc.prospeccion.config.PropertiesConfig.ProspeccionProperties;
import co.com.gtc.prospeccion.dashboard.dto.DashboardResponseDTO;
import co.com.gtc.prospeccion.integration.mailbox.MailboxPort;
import co.com.gtc.prospeccion.integration.mailbox.dto.OutgoingEmail;
import co.com.gtc.prospeccion.tenantconfig.entities.TenantConfigET;
import co.com.gtc.prospeccion.tenantconfig.repository.TenantConfigRepository;

/**
 * Resumen semanal para el jefe comercial: lo de la semana pasada (lunes a domingo) y lo pendiente de hoy, por correo.
 * Usa los mismos números del panel (DashboardService), así no hay dos cálculos distintos. Lo envía WeeklySummaryJob
 * los lunes, y el botón "Enviar Resumen Ahora" del panel para probarlo.
 * <p>
 * Destinatarios: prospeccion.weekly-summary.recipients (WEEKLY_SUMMARY_TO, separados por coma). Sale por el mismo
 * buzón de prospección; es un correo interno, sin pie legal ni enlace de baja.
 */
@Service
public class WeeklySummaryService {

    private static final Logger log = LoggerFactory.getLogger(WeeklySummaryService.class);
    private static final DateTimeFormatter DIA = DateTimeFormatter.ofPattern("d 'de' MMMM", Locale.forLanguageTag("es-CO"));
    private static final SecureRandom AZAR = new SecureRandom();

    /** Lo que pasó: a cuántos se les mandó y a cuántos no. */
    public record Result(LocalDate from, LocalDate to, List<String> sentTo, List<String> failed) {
    }

    private final DashboardService dashboardService;
    private final ObjectProvider<MailboxPort> mailbox;
    private final TenantConfigRepository configRepository;
    private final ProspeccionProperties properties;

    public WeeklySummaryService(DashboardService dashboardService, ObjectProvider<MailboxPort> mailbox,
            TenantConfigRepository configRepository, ProspeccionProperties properties) {
        this.dashboardService = dashboardService;
        this.mailbox = mailbox;
        this.configRepository = configRepository;
        this.properties = properties;
    }

    /** Arma y envía el resumen de la semana pasada. Necesita el tenant fijado (petición o TenantJobRunner). */
    public Result send() {
        List<String> recipients = recipients();
        if (recipients.isEmpty()) {
            throw new BusinessException(MessageKeys.VALIDATION_ERROR,
                    "No hay a quién enviar el resumen: configure WEEKLY_SUMMARY_TO en el servicio");
        }
        MailboxPort port = mailbox.getIfAvailable();
        String from = properties.getMailbox().getFromAddress();
        if (port == null || from == null || from.isBlank()) {
            throw new BusinessException(MessageKeys.VALIDATION_ERROR,
                    "El buzón de prospección no está configurado: no se puede enviar el resumen");
        }
        LocalDate today = LocalDate.now(ZoneId.of(properties.getTimezone()));
        LocalDate monday = today.with(DayOfWeek.MONDAY).minusWeeks(1);
        LocalDate sunday = monday.plusDays(6);
        DashboardResponseDTO data = dashboardService.get(monday, sunday, null);

        String subject = "Prospección IA: resumen del " + DIA.format(monday) + " al " + DIA.format(sunday);
        String mailboxKey = configRepository.findFirstByFlgActiveTrueOrderByIdDesc()
                .map(TenantConfigET::getMailboxSsmKey).orElse(null);
        List<String> sent = new java.util.ArrayList<>();
        List<String> failed = new java.util.ArrayList<>();
        for (String to : recipients) {
            OutgoingEmail email = OutgoingEmail.builder()
                    .mailboxKey(mailboxKey)
                    .fromAddress(from.strip())
                    .fromName(properties.getMailbox().getFromName())
                    .to(to)
                    .subject(subject)
                    .bodyHtml(html(data, monday, sunday))
                    .bodyText(text(data, monday, sunday))
                    .messageId(messageId(from))
                    .build();
            try {
                port.send(email);
                sent.add(to);
            } catch (RuntimeException e) {
                log.warn("No se pudo enviar el resumen semanal a un destinatario: {}", e.getMessage());
                failed.add(to);
            }
        }
        log.info("Resumen semanal {} a {}: enviado a {} de {}", monday, sunday, sent.size(), recipients.size());
        return new Result(monday, sunday, sent, failed);
    }

    List<String> recipients() {
        String raw = properties.getWeeklySummary().getRecipients();
        return raw == null ? List.of() : Arrays.stream(raw.split("[,;]")).map(String::strip)
                .filter(s -> s.contains("@")).distinct().toList();
    }

    static String text(DashboardResponseDTO d, LocalDate from, LocalDate to) {
        DashboardResponseDTO.Funnel f = d.funnel();
        DashboardResponseDTO.Outcomes o = d.outcomes();
        DashboardResponseDTO.Pending p = d.pending();
        return "Resumen de Prospección IA del " + DIA.format(from) + " al " + DIA.format(to) + "\n\n"
                + "Búsquedas: " + d.searchRuns() + "\n"
                + "Contactos desbloqueados: " + f.contacts() + "\n"
                + "Correos aprobados: " + f.approved() + "\n"
                + "Correos enviados: " + f.sent() + "\n"
                + "Respondieron: " + f.replied() + "\n"
                + "Pasaron al vendedor: " + f.handedOff() + "\n"
                + "Rebotes: " + o.bounced() + "\n"
                + "Bajas: " + o.unsubscribed() + "\n\n"
                + "Pendiente hoy: " + p.draftsToReview() + " borradores por aprobar y " + p.queued()
                + " correos en la cola de envío.\n";
    }

    static String html(DashboardResponseDTO d, LocalDate from, LocalDate to) {
        DashboardResponseDTO.Funnel f = d.funnel();
        DashboardResponseDTO.Outcomes o = d.outcomes();
        DashboardResponseDTO.Pending p = d.pending();
        StringBuilder rows = new StringBuilder();
        row(rows, "Búsquedas", d.searchRuns());
        row(rows, "Contactos desbloqueados", f.contacts());
        row(rows, "Correos aprobados", f.approved());
        row(rows, "Correos enviados", f.sent());
        row(rows, "Respondieron", f.replied());
        row(rows, "Pasaron al vendedor", f.handedOff());
        row(rows, "Rebotes", o.bounced());
        row(rows, "Bajas", o.unsubscribed());
        return "<!DOCTYPE html><html><body style=\"font-family:Arial,sans-serif;color:#1d1d2b\">"
                + "<h2 style=\"margin:0 0 4px\">Prospección IA</h2>"
                + "<p style=\"margin:0 0 16px;color:#555\">Resumen del " + HtmlUtils.htmlEscape(DIA.format(from))
                + " al " + HtmlUtils.htmlEscape(DIA.format(to)) + "</p>"
                + "<table style=\"border-collapse:collapse;min-width:320px\">" + rows + "</table>"
                + "<p style=\"margin:16px 0 0\"><strong>Pendiente hoy:</strong> " + p.draftsToReview()
                + " borradores por aprobar y " + p.queued() + " correos en la cola de envío.</p>"
                + "<p style=\"margin:16px 0 0;color:#777;font-size:12px\">Correo automático del módulo Prospección IA "
                + "del Sueco CRM. El detalle está en el panel del módulo.</p></body></html>";
    }

    private static void row(StringBuilder rows, String label, long value) {
        rows.append("<tr><td style=\"padding:6px 16px 6px 0;border-bottom:1px solid #eee\">").append(label)
                .append("</td><td style=\"padding:6px 0;border-bottom:1px solid #eee;text-align:right\"><strong>")
                .append(value).append("</strong></td></tr>");
    }

    private static String messageId(String from) {
        String domain = from.substring(from.indexOf('@') + 1).strip();
        return "<pia.resumen." + Long.toString(Math.abs(AZAR.nextLong()), 36) + "@" + domain + ">";
    }
}
