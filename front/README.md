# Front local de Prospección IA

Copia de la pantalla `mf-cotizaciones/src/app/gui/prospeccion-ia` dentro de una app Angular 18 mínima, para probarla
sin levantar el CRM completo (sin login, menú ni gateway). **Solo desarrollo.**

```
Navegador (localhost:4400) -> ng serve (proxy.conf.json) -> mini front (4300, agrega token) -> msa-prospeccion (8099) -> MySQL
```

| Archivo | Para qué |
|---|---|
| `prospeccion-ia/` | La copia de la pantalla, **sin cambios** |
| `src/main.ts` | Arranca la app y muestra solo la pantalla |
| `src/environments/environment.ts` | `APIProspeccion: '/msa-prospeccion/api/'` (va por el proxy) |
| `src/app/services/auth.service.ts` | Reemplazo: sin token (lo pone el mini front) |
| `src/app/services/security-context.service.ts` | Reemplazo: sin menú del CRM, muestra todos los botones; el backend decide |
| `proxy.conf.json` | Manda `/msa-prospeccion` al mini front (4300) |

## Primera vez

`node_modules` es un enlace (junction) al de `mf-cotizaciones`, así no hay que instalar nada. Si falta:

```powershell
New-Item -ItemType Junction -Path node_modules -Target "..\..\mf-cotizaciones\node_modules"
```

(`mf-cotizaciones` debe tener sus dependencias: `npm.cmd ci --legacy-peer-deps` en esa carpeta.)

## Cada vez (tres terminales, desde la raíz del repo)

1. MySQL: `docker compose -f docker-compose.local.yml up -d --wait`
2. Servicio: tarea de VS Code **CRM: msa-prospeccion (8099)** (o `$env:SPRING_PROFILES_ACTIVE="local"; .\gradlew.bat bootRun`)
3. Mini front (pone el token): `python tools\mini-front\servidor.py --no-abrir`
4. Este front: `cd front; npm.cmd start` y abrir http://localhost:4400

Sin llaves de Gemini o Apollo en el `.env`, arranque también las tareas **Prospección: Gemini simulado (8771)** y
**Prospección: Apollo simulado (8772)** antes del servicio.

## Tests

```powershell
cd front
npx.cmd ng test --watch=false --browsers=ChromeHeadless
```

## Si cambia la pantalla en mf-cotizaciones

Esta carpeta es una copia: no se actualiza sola. Para traer los cambios, copie otra vez `prospeccion-ia/` encima.
