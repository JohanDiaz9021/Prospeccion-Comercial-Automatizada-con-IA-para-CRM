package co.com.gtc.prospeccion.sending.schedule;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Optional;

import org.springframework.stereotype.Component;

import co.com.gtc.prospeccion.config.PropertiesConfig.ProspeccionProperties;
import co.com.gtc.prospeccion.config.PropertiesConfig.Warmup;

/**
 * Calentamiento del buzón (tarea 1.12): un buzón nuevo para prospección no puede empezar enviando su volumen final, o
 * Microsoft, Gmail y Outlook lo marcan como spam. El límite diario sube solo, por escalones, durante los primeros días
 * de envío (los días de la Ley 2300: lunes a sábado, sin festivos).
 * <p>
 * El límite de cada día es el menor entre el escalón y el DAILY_SEND_LIMIT de la configuración: el calentamiento nunca
 * envía más de lo configurado, y con DAILY_SEND_LIMIT = 0 el envío sigue pausado. Al terminar los escalones manda solo
 * la configuración.
 */
@Component
public class WarmupPlan {

    /** Hasta cuántos días se recorren para contar los días de envío (el plan dura unas semanas). */
    static final int MAX_DAYS = 400;

    /** Qué día del calentamiento es una fecha. day empieza en 1. */
    public record Day(int day, int totalDays, int stepLimit) {
    }

    private final Ley2300Calendar calendar;
    private final boolean enabled;
    private final LocalDate startDate;
    private final List<Integer> steps;

    public WarmupPlan(ProspeccionProperties properties, Ley2300Calendar calendar) {
        Warmup warmup = properties.getWarmup();
        this.calendar = calendar;
        this.steps = warmup.getSteps() == null ? List.of() : List.copyOf(warmup.getSteps());
        this.startDate = parse(warmup.getStartDate());
        this.enabled = warmup.isEnabled() && startDate != null && !steps.isEmpty();
        if (warmup.isEnabled() && !this.enabled) {
            throw new IllegalStateException("El calentamiento está encendido (WARMUP_ENABLED) pero falta WARMUP_START_DATE "
                    + "(AAAA-MM-DD) o WARMUP_STEPS");
        }
        if (steps.stream().anyMatch(s -> s == null || s <= 0)) {
            throw new IllegalStateException("WARMUP_STEPS solo admite números mayores que 0");
        }
    }

    /** Límite de esa fecha: el escalón del calentamiento sin pasar de lo configurado (0 = pausado se respeta). */
    public int limitOn(LocalDate date, int configured) {
        if (configured <= 0) {
            return configured;
        }
        return dayOn(date).map(d -> Math.min(d.stepLimit(), configured)).orElse(configured);
    }

    /** Qué día del calentamiento es esa fecha, o vacío si está apagado o ya terminó. */
    public Optional<Day> dayOn(LocalDate date) {
        if (!enabled) {
            return Optional.empty();
        }
        if (date.isBefore(startDate)) {
            // Antes de empezar cuenta como el primer día: nada sale con más volumen que el primer escalón.
            return Optional.of(new Day(1, steps.size(), steps.get(0)));
        }
        int sendingDays = 0;
        LocalDate cursor = startDate;
        for (int i = 0; i < MAX_DAYS && !cursor.isAfter(date); i++, cursor = cursor.plusDays(1)) {
            if (calendar.windowOn(cursor).isPresent()) {
                sendingDays++;
            }
        }
        // Un domingo o festivo dentro del calentamiento queda con el escalón del último día de envío.
        int index = Math.max(0, sendingDays - 1);
        if (index >= steps.size()) {
            return Optional.empty();
        }
        return Optional.of(new Day(index + 1, steps.size(), steps.get(index)));
    }

    private static LocalDate parse(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return LocalDate.parse(value.strip());
        } catch (DateTimeParseException e) {
            throw new IllegalStateException("WARMUP_START_DATE debe ser AAAA-MM-DD (por ejemplo 2026-11-26)", e);
        }
    }
}
