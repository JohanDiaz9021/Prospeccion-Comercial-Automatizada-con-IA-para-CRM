# mf-prospeccion-ia: front de Prospección IA

Pantalla de Prospección IA del CRM (Buscar, Correos por Aprobar, Resumen Semanal y Configuración). Antes vivía en
`mf-cotizaciones/src/app/gui/prospeccion-ia`; ahora es un **micro-front propio** que `gtc-crm-root` carga desde
`remoteEntry.js`. El backend es `int-leads-ia-back` (msa-prospeccion).

Corre de dos formas:

| Modo | Comando | Puerto | Para qué |
|---|---|---|---|
| **Dentro del CRM** | `npm.cmd run start:local` | 4202 | Lo normal. Se entra por el CRM (http://localhost:4200 → menú Prospección IA), con login, menú y permisos |
| **Suelto** | `npm.cmd start` | 4400 | Probar la pantalla sin el CRM (sin login ni gateway) |

```
Dentro del CRM:  Navegador (4200 gtc-crm-root) -> carga remoteEntry.js de 4202 -> Gateway 8090 -> msa-prospeccion 8099
Suelto:          Navegador (4400) -> proxy.conf.json -> mini front (4300, agrega token) -> msa-prospeccion 8099
```

## Archivos

| Archivo | Para qué |
|---|---|
| `prospeccion-ia/` | La pantalla |
| `webpack.config.js` | Module Federation: expone `./ProspeccionIa` como `mf-prospeccion-ia` |
| `src/main.ts`, `src/bootstrap.ts` | Arranque (el de Module Federation y la app suelta) |
| `src/app/services/auth.service.ts` | Token de la sesión del CRM. Suelto no hay sesión: devuelve null y el mini front pone el token |
| `src/app/services/security-context.service.ts` | Permisos del menú del CRM. Suelto no hay menú: se ven todos los botones y el backend decide |
| `src/environments/` | `environment.ts` (suelto), `environment.crm-local.ts` (CRM local), `environment.testing.ts` (qa), `environment.prod.ts` (producción) |
| `proxy.conf.json` | Solo en modo suelto: manda `/msa-prospeccion` al mini front (4300) |

## Primera vez

En local, `node_modules` es un enlace (junction) al de `mf-cotizaciones`, que tiene las mismas librerías. Si falta,
desde esta carpeta:

```powershell
New-Item -ItemType Junction -Path node_modules -Target "..\mf-cotizaciones\node_modules"
```

(`mf-cotizaciones` debe tener sus dependencias: `npm.cmd ci --legacy-peer-deps` en esa carpeta.)

## Dentro del CRM

Lo más fácil es desde `int-leads-ia-back` en VS Code: **Tasks: Run Task → "CRM completo"**, que arranca todo en
orden, este front incluido. Solo este front:

```powershell
cd "..\int-leads-ia-back"
powershell -ExecutionPolicy Bypass -File tools\crm-local\servicio.ps1 -Servicio pia
```

o, desde esta carpeta, `npm.cmd run start:local`. Tiene que estar arriba antes de abrir la pantalla en el CRM.

## Suelto (sin el CRM)

Desde `int-leads-ia-back`: MySQL, msa-prospeccion y el mini front (tarea de VS Code **"Prospección IA: mini front"**).
Luego, desde esta carpeta, `npm.cmd start` y abrir http://localhost:4400.

## Compilar para desplegar

```powershell
npm.cmd run build:qa          # qa
npm.cmd run build:deployment  # producción
```

La salida queda en `dist/mf-prospeccion-ia`. La URL donde se publique debe coincidir con `mfProspeccionIaUrl` en los
environments de `gtc-crm-root` (hoy `https://crm.gtccorporation.net/mf-prospeccion-ia/remoteEntry.js`, **por
confirmar** con quien despliega).

## Tests

```powershell
npx.cmd ng test --watch=false --browsers=ChromeHeadless
```
