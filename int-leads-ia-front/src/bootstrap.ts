import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, RouterOutlet } from '@angular/router';
import { ProspeccionIaComponent } from '../prospeccion-ia/prospeccion-ia.component';

/**
 * App mínima que solo muestra la pantalla Prospección IA (sin menú ni login del CRM).
 * Dentro del CRM no se usa: gtc-crm-root carga directamente ProspeccionIaComponent desde remoteEntry.js.
 */
@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
class AppComponent {}

bootstrapApplication(AppComponent, {
  providers: [
    provideHttpClient(),
    provideRouter([
      { path: '', component: ProspeccionIaComponent },
      // "Volver al inicio" de la pantalla Sin Permisos navega a /home: aquí vuelve a la misma pantalla.
      { path: '**', redirectTo: '' },
    ]),
  ],
}).catch((err) => console.error(err));
