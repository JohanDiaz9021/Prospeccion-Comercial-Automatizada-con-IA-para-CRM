import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OpcionMulti, PiaMultiSelectComponent } from './pia-multi-select.component';

const OPCIONES: OpcionMulti[] = [
  { texto: 'Gerente de TI', valores: ['Gerente de TI', 'IT Manager'] },
  { texto: 'Contador', valores: ['Contador', 'Accountant'] },
  { texto: 'Bogotá', valores: ['Bogota'] },
];

describe('PiaMultiSelectComponent', () => {
  let fixture: ComponentFixture<PiaMultiSelectComponent>;
  let comp: PiaMultiSelectComponent;
  let emitido: string[];

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PiaMultiSelectComponent] });
    fixture = TestBed.createComponent(PiaMultiSelectComponent);
    comp = fixture.componentInstance;
    comp.opciones = OPCIONES;
    emitido = [];
    comp.valorChange.subscribe((v: string) => emitido.push(v));
  });

  it('marcar una opción agrega todos sus valores (español e inglés)', () => {
    comp.alternar(['Gerente de TI', 'IT Manager']);

    expect(emitido[0]).toBe('Gerente de TI\nIT Manager');
    expect(comp.marcada(OPCIONES[0])).toBeTrue();
  });

  it('volver a marcar la quita completa, sin dejar el valor en inglés', () => {
    comp.valor = 'Gerente de TI\nIT Manager\nContador\nAccountant';

    comp.alternar(['Gerente de TI', 'IT Manager']);

    expect(emitido[0]).toBe('Contador\nAccountant');
  });

  it('el resumen muestra los nombres en español y cuenta una vez por opción', () => {
    comp.valor = 'Gerente de TI\nIT Manager\nBogota';

    expect(comp.resumen()).toEqual(['Gerente de TI', 'Bogotá']);
  });

  it('lo que no está en la lista (por ejemplo lo propuso la IA) sale arriba como extra y se puede quitar', () => {
    comp.valor = 'Jefe de Planta\nContador\nAccountant';

    expect(comp.extras()).toEqual(['Jefe de Planta']);
    comp.alternar(['Jefe de Planta']);
    expect(emitido[0]).toBe('Contador\nAccountant');
  });

  it('la comparación ignora tildes y mayúsculas', () => {
    comp.valor = 'bogota';

    expect(comp.marcada(OPCIONES[2])).toBeTrue();
  });

  it('el buscador filtra por el nombre sin tildes', () => {
    comp.filtro = 'bogota';

    expect(comp.visibles().map((o) => o.texto)).toEqual(['Bogotá']);
  });

  it('Seleccionar Todas marca todo y Quitar Todas deja vacío', () => {
    comp.todas(true);
    expect(emitido[0].split('\n')).toEqual(['Gerente de TI', 'IT Manager', 'Contador', 'Accountant', 'Bogota']);

    comp.todas(false);
    expect(emitido[1]).toBe('');
  });

  describe('añadir a mano', () => {
    beforeEach(() => { comp.permitirAgregar = true; });

    it('agrega lo escrito si no existe y limpia el buscador', () => {
      comp.filtro = ' Jefe de Compras ';

      expect(comp.puedeAgregar()).toBeTrue();
      comp.agregar();

      expect(emitido[0]).toBe('Jefe de Compras');
      expect(comp.filtro).toBe('');
    });

    it('si lo escrito coincide con una opción de la lista, la marca en vez de duplicarla', () => {
      comp.filtro = 'contador';

      comp.agregar();

      expect(emitido[0]).toBe('Contador\nAccountant');
    });

    it('no ofrece añadir algo ya elegido o igual a una opción', () => {
      comp.valor = 'Jefe de Compras';
      comp.filtro = 'jefe de compras';
      expect(comp.puedeAgregar()).toBeFalse();
      comp.filtro = 'IT Manager';
      expect(comp.puedeAgregar()).toBeFalse();
    });

    it('sin permitirAgregar no añade nada', () => {
      comp.permitirAgregar = false;
      comp.filtro = 'algo nuevo';

      comp.agregar();

      expect(emitido).toEqual([]);
    });
  });

  it('se cierra al hacer clic fuera y se queda abierto al hacer clic dentro', () => {
    comp.alternarLista();
    expect(comp.abierto()).toBeTrue();

    comp.alHacerClicFuera({ target: fixture.nativeElement } as unknown as MouseEvent);
    expect(comp.abierto()).toBeTrue();

    comp.alHacerClicFuera({ target: document.body } as unknown as MouseEvent);
    expect(comp.abierto()).toBeFalse();
  });

  it('Escape cierra la lista', () => {
    comp.alternarLista();

    comp.alPulsarEscape();

    expect(comp.abierto()).toBeFalse();
  });
});
