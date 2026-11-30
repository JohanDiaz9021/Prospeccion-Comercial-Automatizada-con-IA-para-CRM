# Calentamiento del buzón de prospección (tarea 1.12)

- **Estado:** el calentamiento automático está implementado y probado con pruebas automáticas. Falta fijar la fecha de
  inicio (el primer envío real a prospectos) y el respaldo secundario (ver "Pendiente").
- **Buzón:** `notificaciones@gtccorporation.com`, con OAuth (ver [prerrequisitos-ti.md](prerrequisitos-ti.md) y
  [envio-de-correos.md](../negocio/envio-de-correos.md)).
- **Última actualización:** 2026-11-25

## Por qué

Un buzón que de un día para otro empieza a enviar decenas de correos comerciales parece spam para Microsoft, Gmail y
Outlook. El volumen tiene que subir de a poco mientras los proveedores ven que la gente abre, responde y no se queja.
Si se salta este paso, el dominio pierde reputación, y eso afecta **todos** los correos de `gtccorporation.com`: el
CRM, cotizaciones, el Sistema de Costos y GTCAudit usan el mismo dominio, y el CRM y el Sistema de Costos, el mismo
buzón.

## Cómo funciona

El límite diario sube solo, por escalones, durante los primeros **15 días de envío**. Cuentan los días de la Ley 2300:
lunes a sábado, sin festivos.

| Día de envío | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | Después |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Correos | 5 | 5 | 8 | 8 | 10 | 10 | 12 | 15 | 15 | 20 | 20 | 25 | 30 | 40 | 50 | `DAILY_SEND_LIMIT` |

- El límite de cada día es el **menor** entre el escalón y "Correos por Día" de la pestaña Configuración. El
  calentamiento nunca envía más de lo configurado, y con "Correos por Día" en 0 el envío sigue pausado.
- La cola asigna los turnos con el límite de **cada fecha**: si hoy van 5, los demás quedan para mañana con su propio
  límite.
- Antes de la fecha de inicio, el tope es el del día 1.
- Al terminar los 15 días, manda solo la configuración.
- En la **Cola de Envío** se ve "Calentamiento: Día X de 15 · al terminar N".

## Cómo se enciende

En el `.env` (o en las variables del ambiente en QA y producción):

```
WARMUP_ENABLED=true
WARMUP_START_DATE=2026-12-01
WARMUP_STEPS=5,5,8,8,10,10,12,15,15,20,20,25,30,40,50
```

`WARMUP_START_DATE` es el día del **primer envío a prospectos reales** (el piloto), no el de las pruebas. Si el
servicio arranca con `WARMUP_ENABLED=true` y sin fecha, o con una fecha que no sea AAAA-MM-DD, no arranca y lo dice.

## Reglas durante el calentamiento

Se revisan a diario en el **Panel** (tasas de rebote y de baja):

| Si pasa esto | Qué hacer |
|---|---|
| Rebote por encima del 2 % | Pausar ("Correos por Día" en 0) y revisar la calidad de los correos (4.1) antes de seguir |
| Una sola queja (marcado como spam) | Revisar el mensaje base y el perfil de interés antes de seguir |
| Bajas por encima del 1 % | Revisar a quién se le está escribiendo (perfil de interés) |
| Los correos de prueba caen en no deseado | Confirmar DKIM y DMARC de `gtccorporation.com` antes de subir el volumen |

Pausar no pierde nada: los correos aprobados se quedan en la cola con su turno.

## Lo que ayuda además del sistema

- **DKIM y DMARC** en `gtccorporation.com`: es lo que más pesa. Ver [prerrequisitos-ti.md](prerrequisitos-ti.md).
- Enviar a contactos del sector y cargo de interés (el PM los elige al buscar): mejores respuestas, mejor reputación.
- En los primeros días, algunos correos a buzones conocidos del equipo que los abran y respondan.

## Pendiente

- Fecha de inicio: la del piloto (7.5).
- **Respaldo secundario:** un segundo buzón calentado en paralelo para seguir enviando si el principal tiene problemas.
  Hoy el sistema usa un solo buzón por tenant; agregar el respaldo necesita otro buzón y una regla para cambiar de uno
  a otro. Se decide después del piloto.
- Calentar en otro dominio: el plan original pedía un dominio secundario para no arriesgar la reputación de
  `gtccorporation.com`. Con `notificaciones@` se arranca a bajo volumen; para producción se recomienda revisarlo.
