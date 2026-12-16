package co.com.gtc.prospeccion.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.ConfigurationPropertySources;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.PropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

/** La tabla de roles de application-local.yml se lee bien, también el rol con espacio de un usuario real. */
class LocalProfileRolesTest {

    @Test
    void losRolesDeLocalSeLeenYDanSusOperaciones() throws IOException {
        StandardEnvironment env = new StandardEnvironment();
        for (PropertySource<?> source : new YamlPropertySourceLoader().load("local",
                new ClassPathResource("application-local.yml"))) {
            env.getPropertySources().addFirst(source);
        }
        Map<String, List<String>> table = new Binder(ConfigurationPropertySources.get(env))
                .bind("prospeccion.security.operations-by-role", Bindable.mapOf(String.class, (Class<List<String>>) (Class<?>) List.class))
                .get();
        OperationsAuthoritiesConverter converter = new OperationsAuthoritiesConverter(table);

        for (String role : List.of("ADMINISTRADOR", "Administrador Soporte Test", "ROLE_ADMINISTRADOR SOPORTE TEST")) {
            Jwt jwt = Jwt.withTokenValue("t").header("alg", "none").subject("1").claim("roles", List.of(role)).build();
            Set<String> authorities = converter.convert(jwt).stream().map(GrantedAuthority::getAuthority)
                    .collect(Collectors.toSet());
            assertThat(authorities).as(role).contains("OP_VER", "OP_EJECUTAR", "OP_APROBAR", "OP_CONFIGURAR");
        }
    }
}
