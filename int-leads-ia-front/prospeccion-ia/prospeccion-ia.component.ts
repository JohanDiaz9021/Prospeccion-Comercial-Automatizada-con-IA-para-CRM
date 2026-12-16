import { Component, OnInit, ViewEncapsulation, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { SecurityContextService } from 'src/app/services/security-context.service';
import { ProspeccionIaApiService } from './prospeccion-ia-api.service';
import { PiaPanelComponent } from './panel/pia-panel.component';
import { PiaBandejaComponent } from './bandeja/pia-bandeja.component';
import { PiaBusquedaComponent } from './busqueda/pia-busqueda.component';
import { PiaConfiguracionComponent } from './configuracion/pia-configuracion.component';

/** Ruta del módulo en el shell y en el menú de Seguridad Interna (1.13). */
export const PROSPECCION_IA_ROUTE = '/home/prospeccion-ia';

/**
 * Ítem de menú propuesto para la operación CONFIGURAR (docs/negocio/permisos.md: "Configuración de Prospección",
 * acción Editar). Mientras Seguridad Interna no lo cree, la pestaña muestra el formulario y el backend decide (403).
 */
export const PROSPECCION_IA_CONFIG_ROUTE = '/home/prospeccion-ia/configuracion';

type Pestana = 'busqueda' | 'bandeja' | 'resumen' | 'configuracion';

/**
 * Prospección IA dentro del CRM (tarea 3.3): contenedor con pestañas. Sigue el estándar ES-GS-004 v5 solo dentro de su
 * área (.pia); por eso usa ViewEncapsulation.None con todos los estilos anidados en .pia.
 *
 * Los botones se muestran según las acciones del menú (Abrir, Crear, Editar del permission-service); el backend
 * valida lo mismo (2.9), así que ocultar es solo comodidad.
 */
@Component({
  selector: 'app-prospeccion-ia',
  standalone: true,
  imports: [CommonModule, PiaPanelComponent, PiaBusquedaComponent, PiaBandejaComponent, PiaConfiguracionComponent],
  templateUrl: './prospeccion-ia.component.html',
  styleUrl: './prospeccion-ia.component.scss',
  encapsulation: ViewEncapsulation.None,
})
export class ProspeccionIaComponent implements OnInit {
  private readonly securityContext = inject(SecurityContextService);
  private readonly router = inject(Router);
  /** Expuesto a la plantilla: un 403 al consultar muestra la pantalla de Sin Permisos. */
  readonly api = inject(ProspeccionIaApiService);

  /** Abre en Buscar: es el primer paso del flujo (buscar, desbloquear, aprobar). */
  readonly pestana = signal<Pestana>('busqueda');
  /** La configuración se crea la primera vez que se abre y después solo se oculta (conserva cambios sin guardar). */
  readonly configuracionAbierta = signal(false);
  /** Panel lateral del asistente de búsqueda (chat con IA), dentro de la pestaña Buscar. */
  readonly chatAbierto = signal(false);

  /** Aprobar, editar y descartar borradores (acción Editar del menú). */
  puedeAprobar = false;
  /** Buscar y manejar campañas, que gasta créditos (acción Crear del menú). */
  puedeEjecutar = false;
  /** Cambiar el perfil, el mensaje base, el umbral y los límites (acción Editar de "Configuración de Prospección"). */
  puedeConfigurar = false;

  ngOnInit(): void {
    // Si el contexto de seguridad no cargó (por ejemplo, el MF abierto solo), se muestran los botones y el backend
    // decide: responde 403 con un mensaje claro si no hay permiso.
    const contexto = this.securityContext.findItemByRoute(PROSPECCION_IA_ROUTE);
    this.puedeAprobar = contexto ? this.securityContext.can(PROSPECCION_IA_ROUTE, 'Editar') : true;
    this.puedeEjecutar = contexto ? this.securityContext.can(PROSPECCION_IA_ROUTE, 'Crear') : true;
    const contextoConfig = this.securityContext.findItemByRoute(PROSPECCION_IA_CONFIG_ROUTE);
    this.puedeConfigurar = contextoConfig ? this.securityContext.can(PROSPECCION_IA_CONFIG_ROUTE, 'Editar') : true;
  }

  /** Error Screen de Sin Permisos: salida al inicio del CRM. */
  volverAlInicio(): void {
    void this.router.navigate(['/home']);
  }

  /** Vuelve a intentar: las pestañas se crean de nuevo y consultan otra vez. */
  reintentar(): void {
    this.api.sinPermiso.set(false);
  }

  ir(pestana: Pestana): void {
    if (pestana === 'configuracion') {
      this.configuracionAbierta.set(true);
    }
    if (pestana !== 'busqueda') {
      // El chat llena los filtros de Buscar: al salir de la pestaña se cierra.
      this.chatAbierto.set(false);
    }
    this.pestana.set(pestana);
  }

  /** Botón "Abrir chat" del encabezado: lleva a Buscar y abre el asistente en un panel lateral. */
  abrirChat(): void {
    this.ir('busqueda');
    this.chatAbierto.set(true);
  }
}
