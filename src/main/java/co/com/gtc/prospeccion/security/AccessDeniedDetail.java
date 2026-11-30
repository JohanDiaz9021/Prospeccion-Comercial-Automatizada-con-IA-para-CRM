package co.com.gtc.prospeccion.security;

import java.util.List;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * Explica un 403 en el log: quién llamó (sub), los roles que trae su token y las operaciones del módulo que recibió.
 * Los nombres de rol y operación no son datos sensibles; el token nunca se registra.
 */
public final class AccessDeniedDetail {

    private AccessDeniedDetail() {
    }

    public static String describe(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            return "sin usuario autenticado";
        }
        String sub = "?";
        List<String> roles = List.of();
        if (authentication.getPrincipal() instanceof Jwt jwt) {
            sub = String.valueOf(jwt.getSubject());
            List<String> claim = jwt.getClaimAsStringList(OperationsAuthoritiesConverter.ROLES_CLAIM);
            roles = claim == null ? List.of() : claim;
        }
        List<String> operations = authentication.getAuthorities().stream().map(GrantedAuthority::getAuthority)
                .filter(a -> a.startsWith(ProspeccionOperations.AUTHORITY_PREFIX)).toList();
        return "usuario " + sub + ", roles del token " + roles + ", operaciones " + operations;
    }
}
