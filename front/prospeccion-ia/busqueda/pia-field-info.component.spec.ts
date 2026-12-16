import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PiaFieldInfoComponent } from './pia-field-info.component';

@Component({
  standalone: true,
  imports: [PiaFieldInfoComponent],
  template: `<p id="afuera">Afuera</p><app-pia-field-info texto="Ayuda larga del campo"></app-pia-field-info>`,
})
class AnfitrionComponent {}

/** Field Info (ⓘ): abre un recuadro con la ayuda; se cierra al hacer clic afuera o con Escape. */
describe('PiaFieldInfoComponent', () => {
  let fixture: ComponentFixture<AnfitrionComponent>;
  const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;
  const boton = () => el(fixture).querySelector('button') as HTMLButtonElement;
  const recuadro = () => el(fixture).querySelector('.field-info-recuadro');

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AnfitrionComponent] });
    fixture = TestBed.createComponent(AnfitrionComponent);
    document.body.appendChild(el(fixture));
    fixture.detectChanges();
  });

  afterEach(() => el(fixture).remove());

  it('empieza cerrado, con el botón accesible', () => {
    expect(recuadro()).toBeNull();
    expect(boton().getAttribute('aria-label')).toBe('Ver ayuda');
    expect(boton().getAttribute('aria-expanded')).toBe('false');
  });

  it('al hacer clic muestra el texto de ayuda', () => {
    boton().click();
    fixture.detectChanges();

    expect(recuadro()?.textContent).toContain('Ayuda larga del campo');
    expect(recuadro()?.getAttribute('role')).toBe('tooltip');
    expect(boton().getAttribute('aria-expanded')).toBe('true');
  });

  it('un segundo clic lo cierra', () => {
    boton().click();
    boton().click();
    fixture.detectChanges();

    expect(recuadro()).toBeNull();
  });

  it('el clic no se propaga ni activa el campo de la etiqueta', () => {
    const evento = new MouseEvent('click', { bubbles: true, cancelable: true });
    boton().dispatchEvent(evento);

    expect(evento.defaultPrevented).toBeTrue();
  });

  it('un clic afuera lo cierra', () => {
    boton().click();
    fixture.detectChanges();

    (el(fixture).querySelector('#afuera') as HTMLElement).click();
    fixture.detectChanges();

    expect(recuadro()).toBeNull();
  });

  it('un clic dentro del recuadro lo deja abierto', () => {
    boton().click();
    fixture.detectChanges();

    (recuadro() as HTMLElement).click();
    fixture.detectChanges();

    expect(recuadro()).not.toBeNull();
  });

  it('Escape lo cierra', () => {
    boton().click();
    fixture.detectChanges();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(recuadro()).toBeNull();
  });
});
