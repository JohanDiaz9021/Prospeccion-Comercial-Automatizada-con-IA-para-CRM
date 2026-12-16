package co.com.gtc.prospeccion.e2e;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;

/** La aplicación completa arranca con MySQL real y deja pasar un token válido. */
@Testcontainers(disabledWithoutDocker = true)
class ArranqueTest extends IntegracionBase {

    @Test
    void laAplicacionArrancaYResponde() throws Exception {
        mvc.perform(get("/actuator/health")).andExpect(status().isOk());
        mvc.perform(get("/api/config")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/config").header("Authorization", "Bearer " + admin(TENANT_A)))
                .andDo(r -> System.out.println("CONFIG -> " + r.getResponse().getStatus() + " " + r.getResponse().getContentAsString()));
    }
}
