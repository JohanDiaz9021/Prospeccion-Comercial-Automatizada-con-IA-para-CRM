// Module Federation: las librerías compartidas con gtc-crm-root se negocian antes de arrancar Angular,
// por eso el arranque real está en bootstrap.ts y aquí solo se importa de forma diferida.
import('./bootstrap')
  .catch((err) => console.error(err));
