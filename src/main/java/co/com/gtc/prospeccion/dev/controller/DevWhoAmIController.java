package co.com.gtc.prospeccion.dev.controller;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import co.com.gtc.prospeccion.common.constants.MessageKeys;
import co.com.gtc.prospeccion.common.response.GeneralReponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

/**
 * <b>Solo herramientas locales.</b> Dice qué roles trae el token de quien llama y qué operaciones del módulo recibió:
 * sirve para saber por qué un usuario recibe 403 (su rol no está en la tabla de application-local.yml). No devuelve
 * el token.
 */
@RestController
@Profile("local")
@PreAuthorize("isAuthenticated()")
@RequestMapping("/api/dev/whoami")
@Tag(name = "Herramientas locales")
public class DevWhoAmIController {

    @GetMapping
    @Operation(summary = "Roles del token y operaciones del módulo de quien llama (solo local, para entender un 403)")
    public ResponseEntity<GeneralReponse> whoAmI(Authentication authentication) {
        Map<String, Object> data = new LinkedHashMap<>();
        if (authentication.getPrincipal() instanceof Jwt jwt) {
            List<String> roles = jwt.getClaimAsStringList("roles");
            data.put("usuario", jwt.getSubject());
            data.put("rolesDelToken", roles == null ? List.of() : roles);
        }
        data.put("operaciones", authentication.getAuthorities().stream().map(GrantedAuthority::getAuthority)
                .filter(a -> a.startsWith("OP_")).toList());
        return ResponseEntity.ok(GeneralReponse.ok(MessageKeys.SUCCESS, data));
    }
}
