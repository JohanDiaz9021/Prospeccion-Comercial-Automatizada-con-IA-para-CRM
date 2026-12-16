package co.com.gtc.prospeccion.sending.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import co.com.gtc.prospeccion.config.PropertiesConfig.ProspeccionProperties;
import co.com.gtc.prospeccion.sending.schedule.Ley2300Calendar;
import co.com.gtc.prospeccion.sending.service.SendGuardService;
import co.com.gtc.prospeccion.sending.service.SendQueueService;

/** Endpoints de la cola de envío: estado, turnos de vista previa (hora de Colombia) y festivos del año. */
class SendingControllerTest {

    private static final ZoneId BOGOTA = ZoneId.of("America/Bogota");

    private SendQueueService cola;
    private SendGuardService guarda;
    private MockMvc mvc;

    @BeforeEach
    void preparar() {
        cola = mock(SendQueueService.class);
        guarda = mock(SendGuardService.class);
        Ley2300Calendar calendario = new Ley2300Calendar(new ProspeccionProperties());
        mvc = MockMvcBuilders.standaloneSetup(new SendingController(cola, guarda, calendario)).build();
    }

    @Test
    void elEstadoDevuelveLoQueDiceLaCola() throws Exception {
        when(cola.status()).thenReturn(null);

        mvc.perform(get("/api/sending/status")).andExpect(status().isOk()).andExpect(jsonPath("$.success").value(true));

        verify(cola).status();
    }

    @Test
    void laVistaPreviaListaLosTurnosConSuDiaDeLaSemanaEnEspanol() throws Exception {
        ZonedDateTime lunes = ZonedDateTime.of(2026, 12, 7, 7, 0, 0, 0, BOGOTA);
        when(guarda.previewSlots(any(), eq(2))).thenReturn(List.of(lunes, lunes.plusMinutes(5)));

        mvc.perform(get("/api/sending/preview").param("count", "2").param("from", "2026-12-07T06:00:00"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].position").value(1))
                .andExpect(jsonPath("$.data[0].dayOfWeek").value("lunes"))
                .andExpect(jsonPath("$.data[1].position").value(2));

        ArgumentCaptor<ZonedDateTime> desde = ArgumentCaptor.forClass(ZonedDateTime.class);
        verify(guarda).previewSlots(desde.capture(), eq(2));
        org.assertj.core.api.Assertions.assertThat(desde.getValue().getZone()).isEqualTo(BOGOTA);
        org.assertj.core.api.Assertions.assertThat(desde.getValue().toLocalDateTime().getHour()).isEqualTo(6);
    }

    @Test
    void sinFechaLaVistaPreviaArrancaDesdeAhoraYPorDefectoPideDiezTurnos() throws Exception {
        when(guarda.previewSlots(any(), eq(10))).thenReturn(List.of());

        mvc.perform(get("/api/sending/preview")).andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));

        verify(guarda).previewSlots(any(), eq(10));
    }

    @Test
    void losFestivosDeUnAnioIncluyenNavidadYSuDiaDeLaSemana() throws Exception {
        String cuerpo = mvc.perform(get("/api/sending/holidays").param("year", "2026")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);

        // Sin el módulo de fechas de Jackson, una fecha sale como [año, mes, día].
        var dias = new com.fasterxml.jackson.databind.ObjectMapper().readTree(cuerpo).path("data");
        org.assertj.core.api.Assertions.assertThat(dias).isNotEmpty();
        boolean hayNavidad = false;
        boolean hayAnioNuevo = false;
        for (var dia : dias) {
            var fecha = dia.path("date");
            hayNavidad |= fecha.get(1).asInt() == 12 && fecha.get(2).asInt() == 25 && "viernes".equals(dia.path("dayOfWeek").asText());
            hayAnioNuevo |= fecha.get(1).asInt() == 1 && fecha.get(2).asInt() == 1;
        }
        org.assertj.core.api.Assertions.assertThat(hayNavidad).as("Navidad 2026 cae viernes").isTrue();
        org.assertj.core.api.Assertions.assertThat(hayAnioNuevo).as("Año Nuevo").isTrue();
    }

    @Test
    void sinAnioLosFestivosSonLosDelAnioActual() throws Exception {
        int anio = LocalDate.now(BOGOTA).getYear();

        mvc.perform(get("/api/sending/holidays"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].date[0]").value(anio));
    }
}
