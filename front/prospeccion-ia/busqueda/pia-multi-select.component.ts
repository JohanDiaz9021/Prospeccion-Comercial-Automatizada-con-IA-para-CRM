import { Component, ElementRef, EventEmitter, HostListener, Input, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { sinTildes } from './sectores-apollo';

/** Una opción: lo que ve la persona y lo que se guarda en el filtro (puede ser más de un valor, p. ej. español e inglés). */
export interface OpcionMulti {
  texto: string;
  valores: string[];
}

/**
 * Lista desplegable con casillas (estándar GTC): caja con lo elegido y el número, buscador opcional,
 * "Seleccionar Todas" y "Quitar Todas". El valor es el mismo texto de antes: un elemento por línea.
 * Lo que llegue y no esté en la lista (por ejemplo lo propuso la IA) se muestra arriba, marcado, para poder quitarlo.
 */
@Component({
  selector: 'app-pia-multi-select',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="multi">
      <button type="button" class="multi-caja" [attr.id]="idCaja" [class.abierta]="abierto()" [attr.aria-expanded]="abierto()"
              aria-haspopup="listbox" (click)="alternarLista()">
        <span class="multi-texto" [class.vacio]="!resumen().length">{{ resumen().length ? resumen().join(', ') : placeholder }}</span>
        @if (resumen().length) { <span class="multi-cuenta">{{ resumen().length }}</span> }
        <span class="multi-flecha" aria-hidden="true"></span>
      </button>
      @if (abierto()) {
        <div class="multi-lista" role="listbox" aria-multiselectable="true">
          @if (buscador) {
            <div class="multi-buscar"><input type="text" [(ngModel)]="filtro" [placeholder]="permitirAgregar ? 'Buscar o escribir uno nuevo…' : 'Buscar…'" aria-label="Buscar en la lista" (keydown.enter)="$event.preventDefault(); agregar()"></div>
          }
          <div class="multi-opciones">
            @for (x of extras(); track x) {
              <label class="multi-opcion"><input type="checkbox" checked (change)="alternar([x])">{{ x }}</label>
            }
            @for (o of visibles(); track o.texto) {
              <label class="multi-opcion"><input type="checkbox" [checked]="marcada(o)" (change)="alternar(o.valores)">{{ o.texto }}</label>
            }
            @if (permitirAgregar && puedeAgregar()) {
              <button type="button" class="multi-agregar" (click)="agregar()"><span class="multi-mas" aria-hidden="true">+</span>Añadir «{{ filtro.trim() }}»</button>
            } @else if (!visibles().length && !extras().length) { <p class="multi-nada">No hay coincidencias.</p> }
          </div>
          <div class="multi-pie">
            <button type="button" class="multi-enlace" (click)="todas(true)">Seleccionar Todas</button>
            <button type="button" class="multi-enlace" (click)="todas(false)">Quitar Todas</button>
          </div>
        </div>
      }
    </div>
  `,
})
export class PiaMultiSelectComponent {
  @Input({ required: true }) opciones: OpcionMulti[] = [];
  @Input() valor = '';
  @Output() valorChange = new EventEmitter<string>();
  @Input() placeholder = 'Seleccione';
  @Input() buscador = false;
  /** Deja escribir uno que no está en la lista (en el buscador, con Enter o con Añadir). */
  @Input() permitirAgregar = false;
  @Input() idCaja: string | null = null;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly abierto = signal(false);
  filtro = '';

  private lista(): string[] {
    return this.valor.split(/[\n,;]/).map((c) => c.trim()).filter(Boolean);
  }

  private static igual(a: string, b: string): boolean {
    return sinTildes(a) === sinTildes(b);
  }

  marcada(o: OpcionMulti): boolean {
    return this.lista().some((x) => PiaMultiSelectComponent.igual(x, o.valores[0]));
  }

  extras(): string[] {
    const conocidos = this.opciones.flatMap((o) => o.valores);
    return this.lista().filter((x) => !conocidos.some((k) => PiaMultiSelectComponent.igual(k, x)));
  }

  visibles(): OpcionMulti[] {
    const q = sinTildes(this.filtro);
    return q ? this.opciones.filter((o) => sinTildes(o.texto).includes(q)) : this.opciones;
  }

  resumen(): string[] {
    return [...this.extras(), ...this.opciones.filter((o) => this.marcada(o)).map((o) => o.texto)];
  }

  alternar(valores: string[]): void {
    const lista = this.lista();
    const estaba = lista.some((x) => PiaMultiSelectComponent.igual(x, valores[0]));
    const resto = lista.filter((x) => !valores.some((v) => PiaMultiSelectComponent.igual(v, x)));
    this.emitir(estaba ? resto : [...resto, ...valores]);
  }

  todas(marcar: boolean): void {
    this.emitir(marcar ? [...this.extras(), ...this.opciones.flatMap((o) => o.valores)] : []);
  }

  /** Hay texto escrito y no es igual a ninguna opción ni a algo ya elegido. */
  puedeAgregar(): boolean {
    const t = this.filtro.trim();
    if (!t) { return false; }
    const todos = [...this.lista(), ...this.opciones.flatMap((o) => [o.texto, ...o.valores])];
    return !todos.some((x) => PiaMultiSelectComponent.igual(x, t));
  }

  agregar(): void {
    if (!this.permitirAgregar) { return; }
    const t = this.filtro.trim();
    const exacta = this.opciones.find((o) => PiaMultiSelectComponent.igual(o.texto, t));
    if (exacta && !this.marcada(exacta)) {
      this.alternar(exacta.valores);
    } else if (this.puedeAgregar()) {
      this.emitir([...this.lista(), t]);
    }
    this.filtro = '';
  }

  alternarLista(): void {
    this.filtro = '';
    this.abierto.set(!this.abierto());
  }

  private emitir(lista: string[]): void {
    this.valor = lista.join('\n');
    this.valorChange.emit(this.valor);
  }

  @HostListener('document:click', ['$event'])
  alHacerClicFuera(e: MouseEvent): void {
    if (this.abierto() && !this.host.nativeElement.contains(e.target as Node)) {
      this.abierto.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  alPulsarEscape(): void {
    this.abierto.set(false);
  }
}
