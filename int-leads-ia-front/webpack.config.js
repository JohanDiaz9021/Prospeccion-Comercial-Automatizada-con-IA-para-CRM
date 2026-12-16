const { shareAll, withModuleFederationPlugin } = require('@angular-architects/module-federation/webpack');

// Micro-front de Prospección IA: gtc-crm-root lo carga desde remoteEntry.js (ruta /home/prospeccion-ia).
module.exports = withModuleFederationPlugin({
  name: 'mf-prospeccion-ia',
  filename: 'remoteEntry.js',

  exposes: {
    './ProspeccionIa': './prospeccion-ia/prospeccion-ia.component.ts',
  },

  // Las mismas librerías que el CRM, como una sola copia (singleton): Angular, rxjs, etc. Salen de "dependencies"
  // en package.json.
  shared: {
    ...shareAll({
      singleton: true,
      strictVersion: false,
    }),
  },
});
