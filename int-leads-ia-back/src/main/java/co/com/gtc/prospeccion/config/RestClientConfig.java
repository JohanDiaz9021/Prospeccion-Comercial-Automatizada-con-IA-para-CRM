package co.com.gtc.prospeccion.config;

import java.net.http.HttpClient;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

import co.com.gtc.prospeccion.config.PropertiesConfig.IntegrationsProperties;
import co.com.gtc.prospeccion.config.PropertiesConfig.Provider;

/**
 * Un RestClient por proveedor externo (sin SDKs de terceros).
 * Las llaves NO se configuran aquí: se leen de SSM al llamar (TODO en cada cliente).
 * Se inyectan por nombre de bean: @Qualifier(RestClientConfig.APOLLO), etc.
 */
@Configuration
public class RestClientConfig {

    public static final String APOLLO = "apolloRestClient";
    public static final String HUNTER = "hunterRestClient";
    public static final String GEMINI = "geminiRestClient";

    @Bean(name = APOLLO)
    public RestClient apolloRestClient(RestClient.Builder builder, IntegrationsProperties props) {
        return build(builder, props.getApollo());
    }

    @Bean(name = HUNTER)
    public RestClient hunterRestClient(RestClient.Builder builder, IntegrationsProperties props) {
        return build(builder, props.getHunter());
    }

    @Bean(name = GEMINI)
    public RestClient geminiRestClient(RestClient.Builder builder, IntegrationsProperties props) {
        return build(builder, props.getGemini());
    }

    private static RestClient build(RestClient.Builder builder, Provider provider) {
        // Cliente HTTP del JDK, sin reintentos propios: los reintentos (429, 5xx, fallas de red) los decide cada cliente
        // (ApolloClient, HunterClient, GeminiClient) con su propia lógica y sus propios topes. Con Apache HttpClient, que
        // Spring Boot elige solo si está en el classpath (lo trae el SDK de AWS), cada 429 o 503 se reintentaba aparte y
        // hasta esperaba el "Retry-After" completo (Apollo puede pedir una hora): el hilo se quedaba bloqueado y cada
        // intento se contaba doble contra el límite del proveedor.
        // HTTP/1.1 fijo, como el cliente de antes: así no se intenta subir a HTTP/2 en texto plano (falla con cuerpo).
        HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(provider.getConnectTimeout()).build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(provider.getReadTimeout());
        // TODO: reintentos y timeouts con Resilience4j (CircuitBreakerFactory) y logging sin datos personales.
        return builder.clone()
                .baseUrl(provider.getBaseUrl())
                .requestFactory(factory)
                .build();
    }
}
