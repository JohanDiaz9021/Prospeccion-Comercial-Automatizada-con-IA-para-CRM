package co.com.gtc.prospeccion.sending.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Method;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;
import org.springframework.data.jpa.repository.Query;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * La consulta que toma el próximo correo de la cola ({@code claimNextDue}) debe entenderla MySQL 8 y también MariaDB 10.6,
 * que es el motor de la base de desarrollo del CRM. Se toma el texto de la anotación {@code @Query} y se ejecuta en cada motor,
 * así un cambio de sintaxis que solo uno entienda, o un bloqueo que alcance filas de otras tablas (como {@code FOR UPDATE OF q}, que rompió el primer envío de prueba el
 * 2026-12-03) no pasa sin que una prueba falle. Necesita Docker; sin Docker se omite.
 */
@Testcontainers(disabledWithoutDocker = true)
class ConsultaDeColaPortableTest {

    /** ID de "En cola" en el catálogo de la prueba. */
    private static final int ID_EN_COLA = 100;
    private static final Pattern PARAMETRO = Pattern.compile(":(\\w+)");

    private static String sqlDeLaConsulta() throws Exception {
        Method metodo = SendQueueRepository.class.getMethod("claimNextDue", LocalDateTime.class, Integer.class);
        return metodo.getAnnotation(Query.class).value();
    }

    /** Ejecuta la consulta real con ?, en el orden en que aparecen sus parámetros con nombre. */
    private static Integer tomarSiguiente(Connection c, LocalDateTime hasta) throws Exception {
        String sql = sqlDeLaConsulta();
        List<String> orden = new ArrayList<>();
        Matcher m = PARAMETRO.matcher(sql);
        while (m.find()) {
            orden.add(m.group(1));
        }
        try (PreparedStatement ps = c.prepareStatement(PARAMETRO.matcher(sql).replaceAll("?"))) {
            for (int i = 0; i < orden.size(); i++) {
                switch (orden.get(i)) {
                    case "dueUtc" -> ps.setTimestamp(i + 1, Timestamp.valueOf(hasta));
                    case "queuedStatusId" -> ps.setInt(i + 1, ID_EN_COLA);
                    default -> throw new IllegalStateException("Parámetro sin valor en la prueba: " + orden.get(i));
                }
            }
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getInt(1) : null;
            }
        }
    }

    private static void probar(String imagen, String variableClave) throws Exception {
        try (GenericContainer<?> motor = new GenericContainer<>(imagen)
                .withEnv(variableClave, "test").withExposedPorts(3306)
                .waitingFor(Wait.forLogMessage(".*ready for connections.*", 2)).withStartupTimeout(Duration.ofMinutes(3))) {
            motor.start();
            // MySQL imprime "ready for connections" también durante su arranque inicial: se reintenta hasta que acepte conexiones.
            long limite = System.currentTimeMillis() + 90_000;
            String urlAdmin = "jdbc:mysql://localhost:" + motor.getMappedPort(3306) + "/mysql?serverTimezone=UTC&allowPublicKeyRetrieval=true&useSSL=false";
            while (true) {
                try (Connection prueba = DriverManager.getConnection(urlAdmin, "root", "test")) {
                    break;
                } catch (java.sql.SQLException e) {
                    if (System.currentTimeMillis() > limite) {
                        throw e;
                    }
                    Thread.sleep(1500);
                }
            }
            String url = "jdbc:mysql://localhost:" + motor.getMappedPort(3306) + "/test?serverTimezone=UTC&allowPublicKeyRetrieval=true&useSSL=false";
            try (Connection admin = DriverManager.getConnection(url.replace("/test?", "/mysql?"), "root", "test");
                    Statement st = admin.createStatement()) {
                st.execute("CREATE DATABASE IF NOT EXISTS test");
            }
            try (Connection a = DriverManager.getConnection(url, "root", "test"); Statement st = a.createStatement()) {
                st.execute("CREATE TABLE sy_mastertable (ID INT PRIMARY KEY, TABLECODE INT, CODE VARCHAR(20))");
                // Con el mismo índice que la tabla real (IX_LA_SENDQUEUE_IDX01): sin él InnoDB bloquearía todas las filas que recorre.
                st.execute("CREATE TABLE la_sendqueue (ID INT PRIMARY KEY, MT_STATUSID INT, SCHEDULED_AT DATETIME, KEY IX_LA_SENDQUEUE_IDX01 (MT_STATUSID, SCHEDULED_AT))");
                // 100 = "En cola"; 200 = otro estado.
                st.execute("INSERT INTO sy_mastertable VALUES (100, 602, '1'), (200, 602, '9')");
                st.execute("INSERT INTO la_sendqueue VALUES (1, 100, '2026-12-03 12:00:00'), (2, 100, '2026-12-03 13:00:00'),"
                        + " (3, 200, '2026-12-03 09:00:00'), (4, 100, '2026-12-05 12:00:00')");

                // Toma el más antiguo con su estado y con turno vencido; no toma otro estado ni lo que aún no le toca.
                a.setAutoCommit(false);
                assertThat(tomarSiguiente(a, LocalDateTime.of(2026, 12, 4, 0, 0))).isEqualTo(1);

                // SKIP LOCKED: mientras la primera conexión tiene bloqueada la fila 1, otra toma la siguiente (la 2), no la misma.
                try (Connection b = DriverManager.getConnection(url, "root", "test")) {
                    b.setAutoCommit(false);
                    assertThat(tomarSiguiente(b, LocalDateTime.of(2026, 12, 4, 0, 0))).isEqualTo(2);
                    b.rollback();
                }
                a.rollback();

                // Sin nada vencido, no devuelve nada.
                assertThat(tomarSiguiente(a, LocalDateTime.of(2026, 12, 1, 0, 0))).isNull();
                a.rollback();
            }
        }
    }

    @Test
    void funcionaEnMariaDb106LaBaseDeDesarrolloDelCrm() throws Exception {
        probar("mariadb:10.6", "MARIADB_ROOT_PASSWORD");
    }

    @Test
    void funcionaEnMySql8() throws Exception {
        probar("mysql:8.0", "MYSQL_ROOT_PASSWORD");
    }

    @Test
    void laConsultaNoUsaSintaxisQueSoloEntiendeUnMotor() throws Exception {
        String sql = sqlDeLaConsulta().toUpperCase();

        assertThat(sql).contains("FOR UPDATE SKIP LOCKED").doesNotContain("FOR UPDATE OF");
    }
}
