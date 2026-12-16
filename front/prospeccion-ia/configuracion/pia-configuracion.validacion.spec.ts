import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TenantConfig } from '../prospeccion-ia.models';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaConfiguracionComponent } from './pia-configuracion.component';

function perfil(): Record<string, unknown> {
  return {
    version: 3,
    company: { name: 'GTC', description: 'Servicios tecnológicos.', valueProposition: 'Conectamos sistemas.',
      services: [{ name: 'Software a la medida', solves: 'Procesos manuales', bestFor: 'TI' }] },
    titles: {
      high: { seniorities: ['owner'], titles: ['Gerente General'] },
      medium: { seniorities: [], titles: [] }, low: { seniorities: [], titles: [] }, excluded: { seniorities: [], titles: [] },
    },
    sectors: { high: [{ name: 'Salud', apolloIndustries: ['hospital & health care'] }], medium: [], low: [], excluded: [] },
    companySizes: { high: ['51,200'], medium: [], low: [], excluded: [] },
    locations: { high: ['Bogota, Colombia'], medium: [], low: [], excluded: [] },
    positiveSignals: [], negativeSignals: [],
    scoring: {
      criteria: [
        { key: 'title', label: 'Cargo', maxPoints: 60, high: [50, 60], medium: [30, 49], low: [10, 29], missingPoints: 15 },
        { key: 'sector', label: 'Sector', maxPoints: 40, high: [30, 40], medium: [20, 29], low: [5, 19], missingPoints: 10 },
      ],
      excludedPoints: 0, maxPenalty: 15,
      categories: [{ code: 'A', label: 'Excelente', min: 80, max: 100 }, { code: 'B', label: 'Bueno', min: 60, max: 79 },
        { code: 'C', label: 'Dudoso', min: 40, max: 59 }, { code: 'D', label: 'No encaja', min: 0, max: 39 }],
    },
    exclusions: { competitorDomains: [], excludedCompanyDomains: [], freeEmailDomains: ['gmail.com'], recontactAfterDays: 90 },
  };
}

/** Validación de Configuración: límites, mensaje base y secciones; lo de las secciones ocultas no bloquea el guardado. */
describe('PiaConfiguracionComponent (validación)', () => {
  let comp: PiaConfiguracionComponent;
  let puts: unknown[];
  let config: TenantConfig;

  const pagina = { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };

  beforeEach(() => {
    puts = [];
    config = { id: 5, profileOfInterest: JSON.stringify(perfil()), baseMessage: 'Hola, somos GTC.', scoreThreshold: 60,
      dailySendLimit: 30, minSpacingSeconds: 120, companyLinkedinUrl: 'https://linkedin.com/company/gtc' };
    const api = {
      get: (ruta: string) => ruta === 'config' ? of({ ok: true, status: 200, data: config }) : of(pagina),
      put: (_ruta: string, cuerpo: unknown) => { puts.push(cuerpo); return of({ ok: true, status: 200, data: { ...config, id: 6 } }); },
    };
    TestBed.configureTestingModule({ imports: [PiaConfiguracionComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    comp = TestBed.createComponent(PiaConfiguracionComponent).componentInstance;
    spyOn(document, 'getElementById').and.returnValue(null);
    comp.cargar();
  });

  const textos = () => comp.problemas().map((p) => p.texto);

  it('la configuración cargada sin cambios se guarda sin problemas', () => {
    comp.guardar();

    expect(comp.problemas()).toEqual([]);
    expect(puts.length).toBe(1);
    expect(comp.aviso()?.titulo).toBe('Cambios Guardados');
  });

  it('el índice solo trae las secciones visibles', () => {
    expect(comp.secciones.map(([, nombre]) => nombre)).toEqual(['Límites y Envío', 'Qué Vendemos', 'Exclusiones', 'Mensaje Base', 'Historial', 'Avanzado']);
    expect(comp.secciones.map(([id]) => id)).not.toContain('pia-cfg-cargos');
    expect(comp.secciones.map(([id]) => id)).not.toContain('pia-cfg-sectores');
    expect(comp.secciones.map(([id]) => id)).not.toContain('pia-cfg-puntaje');
  });

  describe('límites', () => {
    it('correos por día negativos o con decimales no se aceptan', () => {
      comp.limiteDiario = -1;
      comp.guardar();
      expect(textos()).toEqual(['Los correos por día deben ser un número entero mayor o igual a 0.']);

      comp.limiteDiario = 2.5;
      comp.guardar();
      expect(comp.tieneProblema('pia-cfg-limites')).toBeTrue();
      expect(puts.length).toBe(0);
    });

    it('cero correos por día sí se acepta (pausa los envíos)', () => {
      comp.limiteDiario = 0;
      comp.guardar();

      expect(comp.problemas()).toEqual([]);
      expect(puts.length).toBe(1);
    });

    it('segundos entre correos negativos o con decimales no se aceptan', () => {
      comp.espaciado = -5;
      comp.guardar();
      expect(textos()).toEqual(['Los segundos entre correos deben ser un número entero mayor o igual a 0.']);

      comp.espaciado = 1.5;
      comp.guardar();
      expect(comp.tieneProblema('pia-cfg-limites')).toBeTrue();
    });

    it('los límites vacíos (null) no son un problema', () => {
      comp.limiteDiario = null;
      comp.espaciado = null;
      comp.guardar();

      expect(comp.problemas()).toEqual([]);
    });

    it('el LinkedIn debe empezar por https://', () => {
      comp.linkedin = 'http://linkedin.com/company/gtc';
      comp.guardar();
      expect(textos()).toEqual(['El LinkedIn de la empresa debe empezar por https://']);

      comp.linkedin = 'linkedin.com/company/gtc';
      comp.guardar();
      expect(comp.tieneProblema('pia-cfg-limites')).toBeTrue();
      expect(puts.length).toBe(0);
    });

    it('un LinkedIn con https:// o vacío es válido', () => {
      comp.linkedin = '  https://www.linkedin.com/company/gtc  ';
      comp.guardar();
      expect(comp.problemas()).toEqual([]);

      comp.linkedin = '   ';
      comp.guardar();
      expect(comp.problemas()).toEqual([]);
      expect((puts[1] as TenantConfig).companyLinkedinUrl).toBeNull();
    });
  });

  describe('mensaje base', () => {
    it('con la marca [validar] (sin importar mayúsculas) no se guarda', () => {
      comp.mensaje = 'Hola {{nombre}}. [VALIDAR] precio';
      comp.guardar();

      expect(textos()).toEqual(['El mensaje base tiene marcas [validar] sin resolver.']);
      expect(comp.tieneProblema('pia-cfg-mensaje')).toBeTrue();
      expect(puts.length).toBe(0);
    });

    it('marcaPendiente detecta la marca en cualquier parte del texto', () => {
      expect(comp.marcaPendiente('algo [validar] más')).toBeTrue();
      expect(comp.marcaPendiente('algo [Validar]')).toBeTrue();
      expect(comp.marcaPendiente('algo validar')).toBeFalse();
    });

    it('con 5.000 caracteres se acepta y con uno más no', () => {
      comp.mensaje = 'a'.repeat(comp.maxMensaje);
      comp.guardar();
      expect(comp.problemas()).toEqual([]);

      comp.mensaje = 'a'.repeat(comp.maxMensaje + 1);
      comp.guardar();
      expect(comp.tieneProblema('pia-cfg-mensaje')).toBeTrue();
      expect(textos()[0]).toContain('El mensaje base pasa de');
      expect(puts.length).toBe(1);
    });

    it('un mensaje vacío se guarda como null', () => {
      comp.mensaje = '   ';
      comp.guardar();

      expect((puts[0] as TenantConfig).baseMessage).toBeNull();
    });
  });

  describe('secciones del perfil', () => {
    it('sin nombre de empresa o sin servicios marca "Qué Vendemos"', () => {
      comp.form!.empresa.nombre = '';
      comp.form!.servicios.length = 0;
      comp.guardar();

      expect(comp.tieneProblema('pia-cfg-empresa')).toBeTrue();
      expect(comp.tieneProblema('pia-cfg-limites')).toBeFalse();
      expect(puts.length).toBe(0);
      expect(comp.aviso()?.titulo).toBe('Revise los Datos');
      expect(comp.aviso()?.lista?.length).toBe(2);
    });

    it('un dominio mal escrito en Exclusiones bloquea el guardado', () => {
      comp.form!.exclusiones.competidores = 'esto no es dominio';
      comp.guardar();

      expect(comp.tieneProblema('pia-cfg-exclusiones')).toBeTrue();
      expect(puts.length).toBe(0);
    });

    it('un perfil con la marca [validar] marca "Qué Vendemos"', () => {
      comp.form!.empresa.descripcion = 'Servicios [validar]';
      comp.guardar();

      expect(textos()).toContain('El perfil tiene marcas [validar] sin resolver.');
      expect(comp.tieneProblema('pia-cfg-empresa')).toBeTrue();
    });

    it('los problemas de cargos, sectores y puntaje (secciones ocultas) no bloquean el guardado', () => {
      const form = comp.form!;
      form.cargos.high.titulos = '';
      form.cargos.high.niveles = [];
      form.sectores.high.push({ name: '', industrias: 'algo' });
      form.puntaje.criterios[0].maxPoints = 10; // la suma deja de ser 100
      form.puntaje.categorias[0].min = 95; // hueco en las categorías

      comp.guardar();

      expect(comp.problemas()).toEqual([]);
      expect(comp.tieneProblema('pia-cfg-cargos')).toBeFalse();
      expect(comp.tieneProblema('pia-cfg-sectores')).toBeFalse();
      expect(comp.tieneProblema('pia-cfg-puntaje')).toBeFalse();
      expect(puts.length).toBe(1);
    });

    it('los problemas visibles se juntan con los de otras secciones y todos se listan', () => {
      comp.limiteDiario = -3;
      comp.mensaje = '[validar]';
      comp.form!.exclusiones.excluidas = 'malo';
      comp.guardar();

      expect(comp.tieneProblema('pia-cfg-limites')).toBeTrue();
      expect(comp.tieneProblema('pia-cfg-mensaje')).toBeTrue();
      expect(comp.tieneProblema('pia-cfg-exclusiones')).toBeTrue();
      expect(comp.aviso()?.lista?.length).toBe(3);
    });

    it('un perfil guardado que no se pudo leer bloquea el guardado y apunta a Avanzado', () => {
      config = { ...config, profileOfInterest: '{esto no es json' };
      comp.cargar();
      comp.guardar();

      expect(comp.errorPerfil()).not.toBeNull();
      expect(comp.tieneProblema('pia-cfg-avanzado')).toBeTrue();
      expect(puts.length).toBe(0);
    });
  });

  it('corregir el problema y guardar de nuevo limpia la lista', () => {
    comp.limiteDiario = -1;
    comp.guardar();
    expect(comp.tieneProblema('pia-cfg-limites')).toBeTrue();

    comp.limiteDiario = 10;
    comp.guardar();

    expect(comp.tieneProblema('pia-cfg-limites')).toBeFalse();
    expect(puts.length).toBe(1);
  });

  it('en solo lectura no valida ni guarda', () => {
    comp.puedeConfigurar = false;
    comp.limiteDiario = -1;

    comp.guardar();

    expect(comp.problemas()).toEqual([]);
    expect(puts.length).toBe(0);
  });
});
