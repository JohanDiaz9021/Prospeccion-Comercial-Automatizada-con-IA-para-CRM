/**
 * Dentro del CRM local (`npm.cmd run start:local`, micro-front en http://localhost:4202). La pantalla corre en la
 * página de gtc-crm-root (4200) y llama a msa-prospeccion por el gateway con el token de la sesión del CRM.
 */
export const environment = {
  production: false,
  keyEcriptFront: 'hOLiQfNhf3dZh9HvjMv5U91XERpj9yPj',
  APIProspeccion: 'http://localhost:8090/msa-prospeccion/api/',
};
