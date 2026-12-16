import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaBusquedaComponent } from './pia-busqueda.component';

/** Filtros de la pantalla Buscar: slider de tamaño, país y ciudad, cargos y sectores. Se prueba la lógica sin dibujar la pantalla. */
describe('PiaBusquedaComponent (filtros)', () => {
  let comp: PiaBusquedaComponent;

  beforeEach(() => {
    const api = {
      get: () => of({ ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } }),
      post: () => of({ ok: true, status: 200 }),
    };
    TestBed.configureTestingModule({ imports: [PiaBusquedaComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    comp = TestBed.createComponent(PiaBusquedaComponent).componentInstance;
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const filtros = (): any => (comp as unknown as { filtros(): unknown }).filtros();
  const pintar = (f: object) => (comp as unknown as { pintarFiltros(f: object): void }).pintarFiltros(f);
  const vacio = { personTitles: [], organizationLocations: [], organizationIndustries: [], organizationNumEmployeesRanges: [] };

  describe('slider de tamaño de la empresa', () => {
    it('todo el rango abierto es "Cualquier tamaño" y no filtra', () => {
      comp.alMoverTamano();

      expect(comp.textoTamano()).toBe('Cualquier tamaño');
      expect(filtros().organizationNumEmployeesRanges).toEqual([]);
    });

    it('de 1 a 5.000 empleados envía los rangos de Apollo que caen dentro', () => {
      comp.tamanoDesde = 0;
      comp.tamanoHasta = 6;
      comp.alMoverTamano('hasta');

      expect(comp.textoTamano()).toBe('1 a 5.000 empleados');
      expect(filtros().organizationNumEmployeesRanges).toEqual(['1,10', '11,50', '51,200', '201,500', '501,1000', '1001,5000']);
    });

    it('de 50 a 1.000 envía solo 51-200, 201-500 y 501-1000', () => {
      comp.tamanoDesde = 2;
      comp.tamanoHasta = 5;
      comp.alMoverTamano('hasta');

      expect(comp.textoTamano()).toBe('50 a 1.000 empleados');
      expect(filtros().organizationNumEmployeesRanges).toEqual(['51,200', '201,500', '501,1000']);
    });

    it('en el último tope dice "Más de" y deja el rango abierto', () => {
      comp.tamanoDesde = 4;
      comp.tamanoHasta = comp.tamanos.length;
      comp.alMoverTamano('hasta');

      expect(comp.textoTamano()).toBe('Más de 500 empleados');
      expect(filtros().organizationNumEmployeesRanges).toEqual(['501,1000', '1001,5000', '5001,10000', '10001,']);
    });

    it('las manijas nunca se cruzan: la que se mueve empuja a la otra', () => {
      comp.tamanoDesde = 5;
      comp.tamanoHasta = 3;
      comp.alMoverTamano('desde');

      expect(comp.tamanoDesde).toBeLessThan(comp.tamanoHasta);
    });

    it('lo que propone la IA acomoda el slider', () => {
      pintar({ ...vacio, organizationNumEmployeesRanges: ['51,200', '201,500'] });

      expect(comp.tamanoDesde).toBe(2);
      expect(comp.tamanoHasta).toBe(4);
      expect(comp.textoTamano()).toBe('50 a 500 empleados');
    });

    it('la posición de la manija y de su marca coinciden', () => {
      expect(comp.posTamano(0)).toBe('calc(9px + (100% - 18px) * 0)');
      expect(comp.posTamano(comp.tamanos.length)).toBe('calc(9px + (100% - 18px) * 1)');
      expect(comp.marcasTamano.length).toBe(comp.tamanos.length + 1);
    });
  });

  describe('país y ciudad', () => {
    it('sin nada elegido no se manda ubicación (el servicio busca en Colombia)', () => {
      expect(filtros().organizationLocations).toEqual([]);
    });

    it('con países y sin ciudades se busca por país', () => {
      comp.paises = 'Colombia\nPeru';

      expect(filtros().organizationLocations).toEqual(['Colombia', 'Peru']);
    });

    it('con ciudades se busca por ciudad, no por país', () => {
      comp.paises = 'Colombia';
      comp.ciudades = 'Bogota, Colombia\nCali, Colombia';

      expect(filtros().organizationLocations).toEqual(['Bogota, Colombia', 'Cali, Colombia']);
    });

    it('las ciudades ofrecidas son solo las de los países elegidos, y con varios países llevan el país al lado', () => {
      expect(comp.ciudadesOpciones()).toEqual([]);

      comp.paises = 'Colombia';
      expect(comp.ciudadesOpciones().some((c) => c.texto === 'Bogotá')).toBeTrue();
      expect(comp.ciudadesOpciones().some((c) => c.texto === 'Lima')).toBeFalse();

      comp.paises = 'Colombia\nPeru';
      expect(comp.ciudadesOpciones().some((c) => c.texto === 'Lima (Perú)')).toBeTrue();
    });

    it('al quitar un país se quitan sus ciudades', () => {
      comp.paises = 'Colombia\nPeru';
      comp.ciudades = 'Bogota, Colombia\nLima, Peru';

      comp.paises = 'Colombia';
      comp.alCambiarPaises();

      expect(comp.ciudades).toBe('Bogota, Colombia');
    });

    it('lo que propone la IA ("Bogota, Colombia") llena país y ciudad', () => {
      pintar({ ...vacio, organizationLocations: ['Bogota, Colombia', 'Peru'] });

      expect(comp.paises.split('\n').sort()).toEqual(['Colombia', 'Peru']);
      expect(comp.ciudades).toBe('Bogota, Colombia');
    });
  });

  describe('cargos y sectores', () => {
    it('cada cargo elegido se manda en español y en inglés', () => {
      comp.cargos = 'Gerente de TI\nIT Manager';

      expect(filtros().personTitles).toEqual(['Gerente de TI', 'IT Manager']);
    });

    it('el nivel del cargo ya no se filtra', () => {
      pintar({ ...vacio, personSeniorities: ['director'] });

      expect(filtros().personSeniorities).toEqual([]);
    });

    it('los sectores en español se traducen al nombre de Apollo', () => {
      comp.sectores = 'Banca\nSalud (Hospitales y Clínicas)';

      expect(filtros().organizationIndustries).toEqual(['banking', 'hospital & health care']);
    });

    it('un sector escrito a mano que no está en la lista se manda tal cual, en minúscula', () => {
      comp.sectores = 'Banca\nAstrologia';

      expect(filtros().organizationIndustries).toEqual(['banking', 'astrologia']);
    });

    it('las palabras clave ya no se mandan, ni las que proponga la IA', () => {
      pintar({ ...vacio, keywords: ['SAP'] });

      expect(filtros().keywords).toEqual([]);
    });
  });
});
