import { Component, ElementRef, HostListener, Input, inject, signal } from '@angular/core';

/**
 * Field Info del estándar ES-GS-004 v5 (6.5): cuando la ayuda de un campo supera los 40 caracteres se usa el ícono ⓘ
 * junto a la etiqueta, que abre un recuadro al hacer clic. Se cierra al hacer clic afuera o con Escape.
 */
@Component({
  selector: 'app-pia-field-info',
  standalone: true,
  template: `
    <span class="field-info">
      <button type="button" class="field-info-boton" aria-label="Ver ayuda" [attr.aria-expanded]="abierto()" (click)="alternar($event)">
        <span class="icono" aria-hidden="true">info</span>
      </button>
      @if (abierto()) {
        <span class="field-info-recuadro" role="tooltip">{{ texto }}</span>
      }
    </span>
  `,
})
export class PiaFieldInfoComponent {
  @Input({ required: true }) texto = '';

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly abierto = signal(false);

  alternar(evento: Event): void {
    // Dentro de una etiqueta: que el clic no active el campo ni se cierre solo.
    evento.preventDefault();
    evento.stopPropagation();
    this.abierto.update((v) => !v);
  }

  @HostListener('document:click', ['$event'])
  alHacerClicAfuera(evento: Event): void {
    if (this.abierto() && !this.host.nativeElement.contains(evento.target as Node)) {
      this.abierto.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  alPulsarEscape(): void {
    this.abierto.set(false);
  }
}
