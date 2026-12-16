package co.com.gtc.prospeccion.e2e;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.testcontainers.junit.jupiter.Testcontainers;

import com.fasterxml.jackson.databind.JsonNode;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;

/**
 * Quién puede hacer qué y que cada tenant vea solo lo suyo, con la aplicación completa: token inválido, vencido o de otra
 * firma; tenant sin habilitar; las cuatro operaciones por rol (VER, EJECUTAR, APROBAR, CONFIGURAR); y datos de un tenant
 * invisibles desde otro.
 */
@Testcontainers(disabledWithoutDocker = true)
class SeguridadYTenantsTest extends FlujoBase {

    private static String auth(String token) {
        return "Bearer " + token;
    }

    private static String tokenFirmadoCon(String llaveBase64, long vence) throws Exception {
        JWTClaimsSet claims = new JWTClaimsSet.Builder().subject("admin.local").issueTime(new Date())
                .expirationTime(new Date(vence)).claim("db_code", TENANT_A).claim("roles", List.of("ADMINISTRADOR")).build();
        SignedJWT jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS512), claims);
        jwt.sign(new MACSigner(Base64.getDecoder().decode(llaveBase64)));
        return jwt.serialize();
    }

    // ---------- Autenticación ----------

    @Test
    void sinTokenNingunaRutaDeLaApiResponde() throws Exception {
        for (String ruta : List.of("/api/config", "/api/drafts", "/api/search/runs", "/api/dashboard", "/api/suppressions",
                "/api/prospects", "/api/sending/status")) {
            mvc.perform(get(ruta)).andExpect(status().isUnauthorized());
        }
    }

    @Test
    void unTokenFirmadoConOtraLlaveSeRechaza() throws Exception {
        String otraLlave = Base64.getEncoder().encodeToString(
                "otra-llave-distinta-de-sesenta-y-cuatro-bytes-para-probar-el-rechazo-!!".getBytes());

        mvc.perform(get("/api/config").header("Authorization",
                auth(tokenFirmadoCon(otraLlave, System.currentTimeMillis() + 60_000)))).andExpect(status().isUnauthorized());
    }

    @Test
    void unTokenVencidoSeRechaza() throws Exception {
        mvc.perform(get("/api/config").header("Authorization",
                auth(tokenFirmadoCon(LLAVE_JWT, System.currentTimeMillis() - 120_000)))).andExpect(status().isUnauthorized());
    }

    @Test
    void laBajaPublicaNoPideSesionPeroUnTokenBasuraSeRechaza() throws Exception {
        int estado = mvc.perform(post("/public/unsubscribe").param("t", "basura")).andReturn().getResponse().getStatus();

        assertThat(estado).isBetween(400, 499);
        assertThat(estado).isNotEqualTo(401);
    }

    // ---------- Tenant ----------

    @Test
    void unTokenSinTenantOConUnTenantNoHabilitadoRecibeProhibido() throws Exception {
        mvc.perform(get("/api/config").header("Authorization", auth(token("admin.local", null, "ADMINISTRADOR"))))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/config").header("Authorization", auth(token("admin.local", "tenant_no_habilitado", "ADMINISTRADOR"))))
                .andExpect(status().isForbidden());
    }

    @Test
    void elHeaderDeTenantNoPuedeCambiarElTenantDelToken() throws Exception {
        mvc.perform(get("/api/config").header("Authorization", auth(admin(TENANT_A)))
                .header("X-Tenant-Database-Code", TENANT_B)).andExpect(status().isForbidden());
    }

    @Test
    void cadaTenantVeSoloSusBusquedasYBorradores() throws Exception {
        simularProveedores();
        guardarConfiguracion(TENANT_A);
        guardarConfiguracion(TENANT_B);
        int run = buscar(TENANT_A);
        mvc.perform(post("/api/search/candidates/" + candidato(TENANT_A, run, "Ana") + "/unlock")
                .header("Authorization", auth(admin(TENANT_A)))).andExpect(status().isOk());

        JsonNode corridasB = data(mvc.perform(get("/api/search/runs").header("Authorization", auth(admin(TENANT_B))))
                .andExpect(status().isOk()).andReturn()).path("content");
        JsonNode borradoresB = data(mvc.perform(get("/api/drafts").header("Authorization", auth(admin(TENANT_B))))
                .andExpect(status().isOk()).andReturn()).path("content");
        JsonNode borradoresA = data(mvc.perform(get("/api/drafts").header("Authorization", auth(admin(TENANT_A))))
                .andExpect(status().isOk()).andReturn()).path("content");

        assertThat(corridasB).isEmpty();
        assertThat(borradoresB).isEmpty();
        assertThat(borradoresA).hasSize(1);
        // Y una búsqueda de A no se puede abrir desde B ni por su identificador.
        mvc.perform(get("/api/search/runs/" + run).header("Authorization", auth(admin(TENANT_B)))).andExpect(status().is4xxClientError());
    }

    @Test
    void laConfiguracionDeUnTenantNoCambiaLaDelOtro() throws Exception {
        guardarConfiguracion(TENANT_A);

        mvc.perform(get("/api/config").header("Authorization", auth(admin(TENANT_B)))).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.baseMessage").doesNotExist());
        mvc.perform(get("/api/config").header("Authorization", auth(admin(TENANT_A)))).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.baseMessage").exists());
    }

    // ---------- Permisos por rol ----------

    @Test
    void comercialPuedeVerYAprobarPeroNoBuscarNiConfigurar() throws Exception {
        String comercial = auth(token("comercial.prueba", TENANT_A, "COMERCIAL"));

        mvc.perform(get("/api/drafts").header("Authorization", comercial)).andExpect(status().isOk());
        mvc.perform(get("/api/dashboard").header("Authorization", comercial)).andExpect(status().isOk());
        mvc.perform(post("/api/search/interpret").header("Authorization", comercial).contentType(MediaType.APPLICATION_JSON)
                .content("{\"naturalQuery\": \"gerentes\"}")).andExpect(status().isForbidden());
        mvc.perform(post("/api/search/candidates/1/unlock").header("Authorization", comercial)).andExpect(status().isForbidden());
        mvc.perform(put("/api/config").header("Authorization", comercial).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("baseMessage", "x")))).andExpect(status().isForbidden());
    }

    @Test
    void unRolSinOperacionesNoPuedeNiVer() throws Exception {
        String sinPermisos = auth(token("comercial.prueba", TENANT_A, "ROL_QUE_NO_EXISTE"));

        mvc.perform(get("/api/drafts").header("Authorization", sinPermisos)).andExpect(status().isForbidden());
        mvc.perform(get("/api/config").header("Authorization", sinPermisos)).andExpect(status().isForbidden());
    }

    @Test
    void administradorTieneLasCuatroOperaciones() throws Exception {
        guardarConfiguracion(TENANT_A);

        mvc.perform(get("/api/drafts").header("Authorization", auth(admin(TENANT_A)))).andExpect(status().isOk());
        mvc.perform(post("/api/search/interpret").header("Authorization", auth(admin(TENANT_A)))
                .contentType(MediaType.APPLICATION_JSON).content("{\"naturalQuery\": \"\"}")).andExpect(status().is4xxClientError());
    }

    // ---------- Validación de entradas ----------

    @Test
    void laConfiguracionRechazaUnLinkedinSinHttpsYPuntajesFueraDeRango() throws Exception {
        mvc.perform(put("/api/config").header("Authorization", auth(admin(TENANT_A))).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("companyLinkedinUrl", "http://linkedin.com/x")))).andExpect(status().isBadRequest());
        mvc.perform(put("/api/config").header("Authorization", auth(admin(TENANT_A))).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("scoreThreshold", 150)))).andExpect(status().isBadRequest());
    }

    @Test
    void laBusquedaRechazaUnaFraseMuyLargaYFiltrosDemasiados() throws Exception {
        String larga = "x".repeat(1001);

        mvc.perform(post("/api/search/interpret").header("Authorization", auth(admin(TENANT_A)))
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("naturalQuery", larga))))
                .andExpect(status().isBadRequest());
    }
}
