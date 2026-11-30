package co.com.gtc.prospeccion.jobs;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import co.com.gtc.prospeccion.dashboard.service.WeeklySummaryService;
import co.com.gtc.prospeccion.multitenancy.TenantJobRunner;

/**
 * Los lunes: resumen de la semana pasada por correo para el jefe comercial (WeeklySummaryService).
 * Se activa con prospeccion.jobs.weekly-summary.enabled=true (apagado por defecto).
 */
@Component
@ConditionalOnProperty(name = "prospeccion.jobs.weekly-summary.enabled", havingValue = "true")
public class WeeklySummaryJob {

    private final TenantJobRunner tenantJobRunner;
    private final WeeklySummaryService weeklySummaryService;

    public WeeklySummaryJob(TenantJobRunner tenantJobRunner, WeeklySummaryService weeklySummaryService) {
        this.tenantJobRunner = tenantJobRunner;
        this.weeklySummaryService = weeklySummaryService;
    }

    @Scheduled(cron = "${prospeccion.jobs.weekly-summary.cron}", zone = "${prospeccion.timezone}")
    public void run() {
        tenantJobRunner.runForEachTenant("weekly-summary", weeklySummaryService::send);
    }
}
