package co.com.gtc.prospeccion.jobs;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;

import co.com.gtc.prospeccion.config.PropertiesConfig.ProspeccionProperties;
import co.com.gtc.prospeccion.credits.service.CreditLedgerService;
import co.com.gtc.prospeccion.handoff.service.ReplyHandoffService;
import co.com.gtc.prospeccion.multitenancy.TenantContext;
import co.com.gtc.prospeccion.multitenancy.TenantJobRunner;
import co.com.gtc.prospeccion.search.service.ProspectSearchService;
import co.com.gtc.prospeccion.sending.service.SendQueueService;
import co.com.gtc.prospeccion.tracking.service.TrackingService;

/**
 * Los cinco jobs programados: cada uno corre una vez por tenant habilitado, con el tenant fijado, y un error en un tenant no
 * detiene a los demás. Los servicios se simulan: lo que se prueba es la orquestación y el cron de cada job.
 */
class JobsProgramadosTest {

    private TenantJobRunner runner;
    private final List<String> tenantsVistos = new ArrayList<>();

    @BeforeEach
    void preparar() {
        ProspeccionProperties propiedades = new ProspeccionProperties();
        propiedades.setTenantsEnabled(List.of("tenant_a", "tenant_b"));
        runner = new TenantJobRunner(propiedades);
        tenantsVistos.clear();
        TenantContext.clear();
    }

    private Runnable anotarTenant() {
        return () -> tenantsVistos.add(TenantContext.getTenant());
    }

    @Test
    void laLecturaDelBuzonLeeYPasaAlVendedorEnCadaTenant() {
        TrackingService tracking = mock(TrackingService.class);
        ReplyHandoffService handoff = mock(ReplyHandoffService.class);
        when(tracking.syncMailbox()).thenAnswer(inv -> {
            tenantsVistos.add("lee:" + TenantContext.getTenant());
            return TrackingService.SyncResult.EMPTY;
        });
        when(handoff.handOffPending()).thenAnswer(inv -> {
            tenantsVistos.add("pasa:" + TenantContext.getTenant());
            return ReplyHandoffService.HandoffResult.NONE;
        });

        new MailboxSyncJob(runner, tracking, handoff).run();

        assertThat(tenantsVistos).containsExactly("lee:tenant_a", "pasa:tenant_a", "lee:tenant_b", "pasa:tenant_b");
        assertThat(TenantContext.getTenant()).isNull();
    }

    @Test
    void elMantenimientoRevisaLasAlertasDeCreditosPorTenant() {
        CreditLedgerService creditos = mock(CreditLedgerService.class);
        doAnswer(inv -> {
            anotarTenant().run();
            return null;
        }).when(creditos).checkLowCreditAlerts();

        new MaintenanceJob(runner, creditos).run();

        assertThat(tenantsVistos).containsExactly("tenant_a", "tenant_b");
    }

    @Test
    void laBusquedaProgramadaRepiteLasCampanasDeCadaTenant() {
        ProspectSearchService busqueda = mock(ProspectSearchService.class);
        doAnswer(inv -> {
            anotarTenant().run();
            return null;
        }).when(busqueda).rerunScheduledSearches(anyBoolean());

        new ScheduledSearchJob(runner, busqueda).run();

        assertThat(tenantsVistos).containsExactly("tenant_a", "tenant_b");
        verify(busqueda, times(2)).rerunScheduledSearches(false);
    }

    @Test
    void elDespachadorEnviaLosCorreosPendientesDeCadaTenant() {
        SendQueueService cola = mock(SendQueueService.class);
        doAnswer(inv -> {
            anotarTenant().run();
            return null;
        }).when(cola).dispatchPending();

        new SendDispatcherJob(runner, cola).run();

        assertThat(tenantsVistos).containsExactly("tenant_a", "tenant_b");
    }

    @Test
    void unaFallaEnUnJobNoSePropagaNiDejaElTenantPuesto() {
        SendQueueService cola = mock(SendQueueService.class);
        doThrow(new IllegalStateException("buzón caído")).when(cola).dispatchPending();

        new SendDispatcherJob(runner, cola).run();

        verify(cola, times(2)).dispatchPending();
        assertThat(TenantContext.getTenant()).isNull();
    }

    @Test
    void cadaJobTieneSuCronYSuZonaHoraria() throws Exception {
        for (Class<?> job : List.of(MailboxSyncJob.class, MaintenanceJob.class, ScheduledSearchJob.class,
                SendDispatcherJob.class)) {
            Scheduled programado = job.getMethod("run").getAnnotation(Scheduled.class);

            assertThat(programado).as(job.getSimpleName()).isNotNull();
            assertThat(programado.cron()).as(job.getSimpleName()).startsWith("${prospeccion.jobs.");
            assertThat(programado.zone()).as(job.getSimpleName()).isEqualTo("${prospeccion.timezone}");
        }
    }
}
