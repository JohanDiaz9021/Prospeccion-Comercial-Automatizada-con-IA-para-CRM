package co.com.gtc.prospeccion.e2e;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.utility.MountableFile;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;

import co.com.gtc.prospeccion.integration.mailbox.MailboxPort;
import co.com.gtc.prospeccion.integration.mailbox.dto.IncomingMessage;
import co.com.gtc.prospeccion.integration.mailbox.dto.OutgoingEmail;
import co.com.gtc.prospeccion.multitenancy.AwsSsmTenantConfigResolver;
import co.com.gtc.prospeccion.multitenancy.AwsSsmTenantConfigResolver.TenantDbConfig;
import co.com.gtc.prospeccion.multitenancy.TenantContext;

/**
 * Base de las pruebas de integración de punta a punta (7.1): la aplicación completa con perfil local, un MySQL real de
 * Testcontainers con dos tenants (cada uno con su base y las tablas reales del módulo), WireMock en lugar de Apollo, Hunter y
 * Gemini, y un buzón de mentira que anota lo que "envía". Todo se arranca una sola vez para toda la corrida.
 * Necesita Docker; sin Docker las pruebas se omiten.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("local")
@Import(IntegracionBase.BuzonDePrueba.class)
public abstract class IntegracionBase {

    protected static final String TENANT_A = "tenant_a";
    protected static final String TENANT_B = "tenant_b";
    protected static final String LLAVE_JWT = Base64.getEncoder().encodeToString(
            "clave-de-prueba-de-sesenta-y-cuatro-bytes-para-firmar-con-HS512-ok!!!".getBytes(StandardCharsets.UTF_8));

    protected static final MySQLContainer<?> MYSQL;
    protected static final WireMockServer PROVEEDORES;

    static {
        // El perfil local lee el .env de la raíz: en pruebas no se lee (podría traer llaves y bases reales).
        System.setProperty("spring.config.import", "optional:file:./no-existe-en-pruebas.properties");
        for (String[] p : new String[][] { {"SERVER_PORT", "0"}, {"EUREKA_URL", "http://localhost:1/eureka"},
                {"AWS_REGION", "us-east-1"}, {"AWS_SSM_TENANT_BASE_PATH", "/prueba/"}, {"JWT_SECRET_KEY", LLAVE_JWT},
                {"UNSUBSCRIBE_BASE_URL", "http://localhost/public/unsubscribe"}, {"UNSUBSCRIBE_TOKEN_SECRET_SSM_PARAMETER", "x"},
                {"APOLLO_API_KEY_SSM_PARAMETER", "x"}, {"HUNTER_API_KEY_SSM_PARAMETER", "x"}, {"GEMINI_API_KEY_SSM_PARAMETER", "x"},
                {"LOCAL_TENANT_CODE", TENANT_A}, {"MYSQL_HOST_PORT", "3306"}, {"MYSQL_DATABASE", TENANT_A},
                {"MYSQL_USER", "test"}, {"MYSQL_PASSWORD", "test"} }) {
            System.setProperty(p[0], p[1]);
        }
        MYSQL = new MySQLContainer<>("mysql:8.0").withUsername("test").withPassword("test").withDatabaseName(TENANT_A)
                .withEnv("TZ", "UTC");
        PROVEEDORES = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        try {
            MYSQL.start();
            PROVEEDORES.start();
            crearBase(TENANT_A);
            crearBase(TENANT_B);
        } catch (Exception e) {
            throw new ExceptionInInitializerError(e);
        }
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            PROVEEDORES.stop();
            MYSQL.stop();
        }));
    }

    private static void crearBase(String tenant) throws Exception {
        try (Connection root = DriverManager.getConnection(MYSQL.getJdbcUrl(), "root", MYSQL.getPassword());
                Statement st = root.createStatement()) {
            st.execute("CREATE DATABASE IF NOT EXISTS " + tenant + " CHARACTER SET utf8mb4");
            st.execute("GRANT ALL ON *.* TO 'test'@'%'");
        }
        for (String script : List.of("tools/db-local/crm-stubs.sql", "src/test/resources/e2e/crm-extra.sql",
                "src/main/resources/db/scripts/V1__prospeccion.sql", "src/main/resources/db/scripts/V2__catalogos_y_etiquetas.sql")) {
            String destino = "/tmp/" + Path.of(script).getFileName();
            MYSQL.copyFileToContainer(MountableFile.forHostPath(Path.of(script).toAbsolutePath()), destino);
            var resultado = MYSQL.execInContainer("sh", "-c",
                    "mysql -uroot -p" + MYSQL.getPassword() + " --default-character-set=utf8mb4 " + tenant + " < " + destino);
            if (resultado.getExitCode() != 0) {
                throw new IllegalStateException("No se pudo cargar " + script + " en " + tenant + ": " + resultado.getStderr());
            }
        }
        try (Connection c = DriverManager.getConnection(urlDe(tenant), "test", "test"); Statement st = c.createStatement()) {
            st.execute("INSERT IGNORE INTO sc_user (ID, LOGIN, NAME, LASTNAME, EMAIL) VALUES "
                    + "(2, 'comercial.prueba', 'Comercial', 'Prueba', 'comercial@example.invalid')");
        }
    }

    protected static String urlDe(String tenant) {
        return "jdbc:mysql://localhost:" + MYSQL.getMappedPort(3306) + "/" + tenant + "?serverTimezone=UTC";
    }

    @DynamicPropertySource
    static void propiedades(DynamicPropertyRegistry registry) {
        registry.add("prospeccion.tenants-enabled", () -> TENANT_A + "," + TENANT_B);
        // El adaptador local del CRM solo se activa si el tenant local apunta a localhost; el tenant local queda apagado
        // y cada tenant sale del resolvedor simulado (como en qa y producción, pero sin SSM).
        registry.add("prospeccion.local-tenant.enabled", () -> "false");
        registry.add("prospeccion.local-tenant.url", () -> urlDe(TENANT_A));
        registry.add("PROSPECCION_CRM_DIRECT_WRITE", () -> "true");
        // Como en qa y producción: sin base por defecto, Hibernate no puede leer el dialecto de la conexión.
        registry.add("spring.jpa.properties.hibernate.dialect", () -> "org.hibernate.dialect.MySQLDialect");
        registry.add("spring.jpa.properties.hibernate.boot.allow_jdbc_metadata_access", () -> "false");
        registry.add("prospeccion.security.jwt-secret", () -> LLAVE_JWT);
        registry.add("prospeccion.mailbox.provider", () -> "none");
        registry.add("prospeccion.mailbox.from-address", () -> "prospeccion@gtc-prueba.local");
        registry.add("integrations.apollo.base-url", () -> PROVEEDORES.baseUrl() + "/apollo/api/v1");
        registry.add("integrations.apollo.api-key", () -> "llave-apollo-de-prueba");
        registry.add("integrations.hunter.base-url", () -> PROVEEDORES.baseUrl() + "/hunter/v2");
        registry.add("integrations.hunter.api-key", () -> "llave-hunter-de-prueba");
        // Las pruebas de punta a punta recorren también el camino con Hunter (en la aplicación viene apagado).
        registry.add("prospeccion.email-discovery.hunter-enabled", () -> "true");
        registry.add("integrations.gemini.base-url", () -> PROVEEDORES.baseUrl() + "/gemini/v1beta");
        registry.add("integrations.gemini.api-key", () -> "llave-gemini-de-prueba");
        registry.add("integrations.gemini.model", () -> "gemini-2.5-flash");
        for (String integracion : List.of("apollo", "hunter", "gemini")) {
            registry.add("integrations." + integracion + ".max-retries", () -> "1");
        }
    }

    @MockBean
    protected AwsSsmTenantConfigResolver ssm;

    @Autowired
    protected MockMvc mvc;

    @Autowired
    protected JdbcTemplate jdbc;

    /** Buzón de prueba: anota lo que se envía y devuelve lo que la prueba le deje en la bandeja. */
    public static final class BuzonSimulado implements MailboxPort {
        public static final List<OutgoingEmail> ENVIADOS = new CopyOnWriteArrayList<>();
        public static final List<IncomingMessage> BANDEJA = new CopyOnWriteArrayList<>();

        @Override
        public boolean requiresMailboxKey() {
            return false;
        }

        @Override
        public String send(OutgoingEmail email) {
            ENVIADOS.add(email);
            return "id-simulado-" + ENVIADOS.size();
        }

        @Override
        public List<IncomingMessage> readInbox(String mailboxKey, java.time.LocalDateTime sinceUtc) {
            return List.copyOf(BANDEJA);
        }
    }

    @TestConfiguration
    static class BuzonDePrueba {
        @Bean
        @Primary
        MailboxPort buzonSimulado() {
            return new BuzonSimulado();
        }
    }

    @org.junit.jupiter.api.BeforeEach
    void configurarTenants() {
        org.mockito.Mockito.when(ssm.resolve(org.mockito.ArgumentMatchers.anyString())).thenAnswer(inv -> {
            String tenant = inv.getArgument(0);
            return new TenantDbConfig(urlDe(tenant), "test", "test", "com.mysql.cj.jdbc.Driver");
        });
        limpiarBases();
        BuzonSimulado.ENVIADOS.clear();
        BuzonSimulado.BANDEJA.clear();
        PROVEEDORES.resetAll();
        TenantContext.clear();
    }

    /** Deja vacías las tablas del módulo (la_*) y las de prospectos y tareas (pm_*) de los dos tenants; los catálogos quedan. */
    private static void limpiarBases() {
        for (String tenant : List.of(TENANT_A, TENANT_B)) {
            try (Connection c = DriverManager.getConnection(urlDe(tenant), "test", "test"); Statement st = c.createStatement()) {
                st.execute("SET FOREIGN_KEY_CHECKS=0");
                var tablas = new java.util.ArrayList<String>();
                try (var rs = st.executeQuery("SELECT table_name FROM information_schema.tables WHERE table_schema = '" + tenant
                        + "' AND (table_name LIKE 'la_%' OR table_name LIKE 'pm_%')")) {
                    while (rs.next()) {
                        tablas.add(rs.getString(1));
                    }
                }
                for (String tabla : tablas) {
                    st.execute("TRUNCATE TABLE " + tabla);
                }
                st.execute("SET FOREIGN_KEY_CHECKS=1");
            } catch (java.sql.SQLException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    /** Token del CRM (HS512) para un usuario, un tenant y unos roles. */
    protected static String token(String usuario, String tenant, String... roles) {
        try {
            JWTClaimsSet.Builder claims = new JWTClaimsSet.Builder().subject(usuario)
                    .issueTime(new Date()).expirationTime(new Date(System.currentTimeMillis() + 3_600_000))
                    .claim("roles", List.of(roles));
            if (tenant != null) {
                claims.claim("db_code", tenant);
            }
            SignedJWT jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS512), claims.build());
            jwt.sign(new MACSigner(Base64.getDecoder().decode(LLAVE_JWT)));
            return jwt.serialize();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    protected static String admin(String tenant) {
        return token("admin.local", tenant, "ADMINISTRADOR");
    }

    /** Ejecuta algo directo en la base de un tenant (preparar o revisar datos). */
    protected <T> T enBase(String tenant, java.util.function.Supplier<T> tarea) {
        TenantContext.setTenant(tenant);
        try {
            return tarea.get();
        } finally {
            TenantContext.clear();
        }
    }

    protected static String recurso(String ruta) {
        try {
            return Files.readString(Path.of(ruta), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    protected static Map<String, Object> vacio() {
        return Map.of();
    }
}
