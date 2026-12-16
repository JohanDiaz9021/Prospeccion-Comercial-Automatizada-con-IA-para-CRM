package co.com.gtc.prospeccion.multitenancy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import javax.sql.DataSource;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.FileSystemResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.jdbc.datasource.init.ScriptStatementFailedException;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import com.zaxxer.hikari.HikariDataSource;

import co.com.gtc.prospeccion.config.PropertiesConfig.ProspeccionProperties;

/**
 * Multi-tenant contra un MySQL de verdad (Testcontainers): dos tenants con su propia base y las tablas reales del módulo.
 * Comprueba que cada tenant ve solo lo suyo, que el tenant no se filtra entre hilos, que uno no habilitado se rechaza y que
 * un job con error en un tenant no detiene a los demás. Necesita Docker; sin Docker las pruebas se omiten.
 */
@Testcontainers(disabledWithoutDocker = true)
class MultiTenantMysqlTest {

    private static final String TENANT_A = "tenant_a";
    private static final String TENANT_B = "tenant_b";
    private static final String NO_HABILITADO = "tenant_c";

    static MySQLContainer<?> mysql;
    private static final List<HikariDataSource> pools = new ArrayList<>();
    private static DynamicTenantAwareRoutingDataSource routing;
    private static JdbcTemplate jdbc;

    @BeforeAll
    static void arrancarMysql() throws Exception {
        mysql = new MySQLContainer<>("mysql:8.0").withUsername("test").withPassword("test").withDatabaseName("tenant_a");
        mysql.start();
        // Las dos bases del mismo servidor MySQL: una por tenant, creadas y pobladas con los scripts reales.
        try (Connection root = java.sql.DriverManager.getConnection(mysql.getJdbcUrl(), "root", mysql.getPassword());
                java.sql.Statement st = root.createStatement()) {
            st.execute("CREATE DATABASE IF NOT EXISTS " + TENANT_B);
            st.execute("GRANT ALL ON *.* TO 'test'@'%'");
        }
        for (String tenant : List.of(TENANT_A, TENANT_B)) {
            try (Connection conexion = java.sql.DriverManager.getConnection(urlDe(tenant), "root", mysql.getPassword())) {
                ejecutar(conexion, "tools/db-local/crm-stubs.sql");
                ejecutar(conexion, "src/main/resources/db/scripts/V1__prospeccion.sql");
            }
        }
        routing = new DynamicTenantAwareRoutingDataSource(MultiTenantMysqlTest::crearPool,
                tenant -> TENANT_A.equals(tenant) || TENANT_B.equals(tenant));
        routing.setTargetDataSources(new java.util.HashMap<>());
        routing.afterPropertiesSet();
        jdbc = new JdbcTemplate(routing);
    }

    @AfterAll
    static void apagar() {
        if (routing != null) {
            routing.destroy();
        }
        if (mysql != null) {
            mysql.stop();
        }
    }

    @BeforeEach
    void limpiarTablas() {
        for (String tenant : List.of(TENANT_A, TENANT_B)) {
            en(tenant, () -> jdbc.update("DELETE FROM la_tenantconfig"));
        }
        TenantContext.clear();
    }

    @AfterEach
    void limpiarContexto() {
        TenantContext.clear();
    }

    private static String urlDe(String tenant) {
        return mysql.getJdbcUrl().replace("/tenant_a", "/" + tenant);
    }

    private static void ejecutar(Connection conexion, String ruta) throws ScriptStatementFailedException {
        ScriptUtils.executeSqlScript(conexion, new org.springframework.core.io.support.EncodedResource(
                new FileSystemResource(ruta), StandardCharsets.UTF_8));
    }

    private static DataSource crearPool(String tenant) {
        HikariDataSource pool = new HikariDataSource();
        pool.setJdbcUrl(urlDe(tenant));
        pool.setUsername("test");
        pool.setPassword("test");
        pool.setMaximumPoolSize(4);
        // Las tablas del CRM son stubs vacíos: no se exigen las llaves foráneas para poder insertar filas de prueba.
        pool.setConnectionInitSql("SET FOREIGN_KEY_CHECKS=0");
        pools.add(pool);
        return pool;
    }

    private static <T> T en(String tenant, Callable<T> tarea) {
        TenantContext.setTenant(tenant);
        try {
            return tarea.call();
        } catch (RuntimeException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        } finally {
            TenantContext.clear();
        }
    }

    private static void guardarConfig(String tenant, String mensaje, boolean vigente) {
        en(tenant, () -> jdbc.update("INSERT INTO la_tenantconfig (BASE_MESSAGE, FLGACTIVE, CREATEDDATE, CREATEDBY) VALUES (?, ?, 1, 1)",
                mensaje, vigente ? 1 : 0));
    }

    private static List<String> mensajes(String tenant) {
        return en(tenant, () -> jdbc.queryForList("SELECT BASE_MESSAGE FROM la_tenantconfig ORDER BY ID", String.class));
    }

    @Test
    void cadaTenantVeSoloSusPropiosDatos() {
        guardarConfig(TENANT_A, "mensaje del tenant A", true);
        guardarConfig(TENANT_B, "mensaje del tenant B", true);

        assertThat(mensajes(TENANT_A)).containsExactly("mensaje del tenant A");
        assertThat(mensajes(TENANT_B)).containsExactly("mensaje del tenant B");
    }

    @Test
    void cadaBaseTieneSuPropiaConfiguracionVigenteYMysqlHaceCumplirLaRegla() {
        guardarConfig(TENANT_A, "vigente A", true);

        // Dos versiones vigentes en el mismo tenant chocan (índice único funcional de MySQL)...
        assertThatThrownBy(() -> guardarConfig(TENANT_A, "otra vigente A", true)).isInstanceOf(RuntimeException.class);
        // ...pero otro tenant tiene su propia versión vigente sin problema.
        guardarConfig(TENANT_B, "vigente B", true);

        assertThat(mensajes(TENANT_A)).containsExactly("vigente A");
        assertThat(mensajes(TENANT_B)).containsExactly("vigente B");
    }

    @Test
    void lasVersionesAnterioresConviveConLaVigente() {
        guardarConfig(TENANT_A, "anterior 1", false);
        guardarConfig(TENANT_A, "anterior 2", false);
        guardarConfig(TENANT_A, "vigente", true);

        assertThat(mensajes(TENANT_A)).containsExactly("anterior 1", "anterior 2", "vigente");
        assertThat(mensajes(TENANT_B)).isEmpty();
    }

    @Test
    void unTenantNoHabilitadoSeRechazaSinTocarSuBase() {
        assertThatThrownBy(() -> en(NO_HABILITADO, () -> jdbc.queryForList("SELECT 1", Integer.class)))
                .isInstanceOf(TenantNotAllowedException.class);
    }

    @Test
    void sinTenantEnElContextoNoSeUsaNingunaBase() {
        // Spring envuelve el error al abrir la conexión; la causa de fondo es que nadie fijó el tenant.
        assertThatThrownBy(() -> jdbc.queryForList("SELECT 1", Integer.class))
                .hasRootCauseInstanceOf(IllegalStateException.class).rootCause().hasMessageContaining("No hay tenant");
    }

    @Test
    void elTenantNoSeFiltraEntreHilosQueAlternanDeTenant() throws Exception {
        guardarConfig(TENANT_A, "solo de A", true);
        guardarConfig(TENANT_B, "solo de B", true);
        ExecutorService hilos = Executors.newFixedThreadPool(8);
        try {
            List<Future<Boolean>> resultados = new ArrayList<>();
            for (int i = 0; i < 80; i++) {
                String tenant = i % 2 == 0 ? TENANT_A : TENANT_B;
                String esperado = i % 2 == 0 ? "solo de A" : "solo de B";
                resultados.add(hilos.submit(() -> mensajes(tenant).equals(List.of(esperado))
                        && TenantContext.getTenant() == null));
            }
            for (Future<Boolean> resultado : resultados) {
                assertThat(resultado.get()).isTrue();
            }
        } finally {
            hilos.shutdownNow();
        }
    }

    @Test
    void elJobCorreEnCadaTenantHabilitadoYUnErrorNoDetieneALosDemas() {
        guardarConfig(TENANT_A, "de A", true);
        guardarConfig(TENANT_B, "de B", true);
        ProspeccionProperties propiedades = new ProspeccionProperties();
        propiedades.setTenantsEnabled(List.of(TENANT_A, TENANT_B));
        List<String> vistos = new ArrayList<>();

        new TenantJobRunner(propiedades).runForEachTenant("prueba", () -> {
            String tenant = TenantContext.getTenant();
            if (TENANT_A.equals(tenant)) {
                throw new IllegalStateException("falla en A");
            }
            vistos.add(tenant + ":" + jdbc.queryForList("SELECT BASE_MESSAGE FROM la_tenantconfig", String.class));
        });

        assertThat(vistos).containsExactly(TENANT_B + ":[de B]");
        assertThat(TenantContext.getTenant()).isNull();
    }

    @Test
    void sinCerrarConexionesLosPoolesSeCreanUnoPorTenant() throws SQLException {
        en(TENANT_A, () -> jdbc.queryForList("SELECT 1", Integer.class));
        en(TENANT_B, () -> jdbc.queryForList("SELECT 1", Integer.class));

        assertThat(pools).extracting(HikariDataSource::getJdbcUrl)
                .anyMatch(url -> url.contains("/" + TENANT_A)).anyMatch(url -> url.contains("/" + TENANT_B));
        assertThat(pools).hasSize(2);
    }
}
