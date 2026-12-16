/**
 * App suelta, sin el CRM (`npm.cmd start`, http://localhost:4400). Ruta relativa: el proxy de `ng serve`
 * (proxy.conf.json) la manda al mini front (localhost:4300), que agrega el token de prueba y la reenvía a
 * msa-prospeccion (localhost:8099).
 *
 * Los demás ambientes reemplazan este archivo (angular.json, fileReplacements):
 *   development -> environment.crm-local.ts  (dentro del CRM local, por el gateway 8090)
 *   qa          -> environment.testing.ts
 *   production  -> environment.prod.ts
 */
export const environment = {
  production: false,
  // Clave con la que gtc-crm-root cifra la sesión en sessionStorage (la misma de mf-cotizaciones).
  keyEcriptFront: 'hOLiQfNhf3dZh9HvjMv5U91XERpj9yPj',
  APIProspeccion: '/msa-prospeccion/api/',
};
