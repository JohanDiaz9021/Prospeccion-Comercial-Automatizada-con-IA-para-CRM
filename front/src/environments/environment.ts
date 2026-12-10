/**
 * Solo lo que usa la pantalla. Ruta relativa: el proxy de `ng serve` (proxy.conf.json) la manda al mini front
 * (localhost:4300), que agrega el token de prueba y la reenvía a msa-prospeccion (localhost:8099).
 */
export const environment = {
  production: false,
  APIProspeccion: '/msa-prospeccion/api/',
};
