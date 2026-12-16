package co.com.gtc.prospeccion.sending.schedule;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;

import org.junit.jupiter.api.Test;

import co.com.gtc.prospeccion.config.PropertiesConfig.ProspeccionProperties;

class WarmupPlanTest {

    /** Desde el viernes 4 de diciembre de 2026: escalones 5, 10, 15. El martes 8 de diciembre es festivo. */
    static WarmupPlan plan(boolean enabled) {
        ProspeccionProperties properties = new ProspeccionProperties();
        properties.getWarmup().setEnabled(enabled);
        properties.getWarmup().setStartDate("2026-12-04");
        properties.getWarmup().setSteps(List.of(5, 10, 15));
        return new WarmupPlan(properties, new Ley2300Calendar(properties));
    }

    @Test
    void cuentaSoloLosDiasDeEnvioDeLaLey2300() {
        WarmupPlan p = plan(true);

        assertThat(p.dayOn(LocalDate.of(2026, 12, 4))).contains(new WarmupPlan.Day(1, 3, 5));  // viernes
        assertThat(p.dayOn(LocalDate.of(2026, 12, 5))).contains(new WarmupPlan.Day(2, 3, 10)); // sábado sí envía
        assertThat(p.dayOn(LocalDate.of(2026, 12, 6))).contains(new WarmupPlan.Day(2, 3, 10)); // domingo: no cuenta
        assertThat(p.dayOn(LocalDate.of(2026, 12, 7))).contains(new WarmupPlan.Day(3, 3, 15)); // lunes
        assertThat(p.dayOn(LocalDate.of(2026, 12, 8))).contains(new WarmupPlan.Day(3, 3, 15)); // festivo: no cuenta
        assertThat(p.dayOn(LocalDate.of(2026, 12, 9))).isEmpty();                              // terminó
    }

    @Test
    void elTopeNuncaPasaLaConfiguracionYConCeroSiguePausado() {
        WarmupPlan p = plan(true);

        assertThat(p.limitOn(LocalDate.of(2026, 12, 4), 50)).isEqualTo(5);
        assertThat(p.limitOn(LocalDate.of(2026, 12, 7), 12)).isEqualTo(12); // el escalón es 15, la configuración 12
        assertThat(p.limitOn(LocalDate.of(2026, 12, 9), 50)).isEqualTo(50); // terminado: manda la configuración
        assertThat(p.limitOn(LocalDate.of(2026, 12, 4), 0)).isZero();
    }

    @Test
    void antesDeEmpezarCuentaComoElPrimerDia() {
        assertThat(plan(true).limitOn(LocalDate.of(2026, 12, 1), 50)).isEqualTo(5);
    }

    @Test
    void apagadoNoCambiaNada() {
        WarmupPlan p = plan(false);

        assertThat(p.dayOn(LocalDate.of(2026, 12, 4))).isEmpty();
        assertThat(p.limitOn(LocalDate.of(2026, 12, 4), 50)).isEqualTo(50);
    }

    @Test
    void encendidoSinFechaOConFechaMalaNoArranca() {
        ProspeccionProperties sinFecha = new ProspeccionProperties();
        sinFecha.getWarmup().setEnabled(true);
        assertThatThrownBy(() -> new WarmupPlan(sinFecha, new Ley2300Calendar(sinFecha)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("WARMUP_START_DATE");

        ProspeccionProperties fechaMala = new ProspeccionProperties();
        fechaMala.getWarmup().setEnabled(true);
        fechaMala.getWarmup().setStartDate("04/12/2026");
        assertThatThrownBy(() -> new WarmupPlan(fechaMala, new Ley2300Calendar(fechaMala)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("AAAA-MM-DD");
    }
}
