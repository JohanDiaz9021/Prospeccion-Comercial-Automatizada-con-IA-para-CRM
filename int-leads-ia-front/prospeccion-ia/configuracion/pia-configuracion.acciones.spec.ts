import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { TenantConfig } from '../prospeccion-ia.models';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaConfiguracionComponent } from './pia-configuracion.component';

type Resp = { ok: boolean; status: number; data?: unknown; messageKey?: string; detail?: string };

function perfil(): Record<string, unknown> {
  return {
    version: 3,
    company: { name: 'GTC', description: 'Servicios tecnológicos.', valueProposition: 'Conectamos sistemas.',
      services: [{ name: 'Software a la medida', solves: 'Procesos manuales', bestFor: 'TI' }] },
    titles: {
      high: { seniorities: ['owner'], titles: ['Gerente General'] },
      medium: { seniorities: ['vp'], titles: [] }, low: { seniorities: [], titles: [] }, excluded: { seniorities: [], titles: [] },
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

const version = (extra: Record<string, unknown> = {}) => ({ id: 5, active: true, createdDate: '2026-11-24T07:00:00', createdBy: 'ana@gtc.com',
  profileVersion: 3, companyName: 'GTC', scoreThreshold: 60, dailySendLimit: 30, minSpacingSeconds: 120, hasBaseMessage: true, ...extra });
const paginaVersiones = (content: unknown[], extra: Record<string, unknown> = {}) => ({ ok: true, status: 200,
  data: { content, totalElements: content.length, number: 0, size: 20, first: true, last: true, ...extra } });

/** Carga, edición, guardado (con conflicto 409), historial y drawer de versión de Configuración. */
describe('PiaConfiguracionComponent (carga, guardado e historial)', () => {
  let fixture: ComponentFixture<PiaConfiguracionComponent>;
  let comp: PiaConfiguracionComponent;
  let config: TenantConfig;
  let llamadas: { metodo: string; ruta: string; cuerpo?: unknown }[];
  let respConfig: Resp;
  let respVersiones: Resp;
  let respVersion: Resp;
  let respPut: () => Resp;
  let respPorRuta: Record<string, Resp>;
  let ancla: HTMLElement;

  beforeEach(() => {
    llamadas = [];
    respPorRuta = {};
    config = { id: 5, profileOfInterest: JSON.stringify(perfil()), baseMessage: 'Hola, somos GTC.', scoreThreshold: 60,
      dailySendLimit: 30, minSpacingSeconds: 120, companyLinkedinUrl: 'https://linkedin.com/company/gtc' };
    respConfig = { ok: true, status: 200, data: config };
    respVersiones = paginaVersiones([version()]);
    respVersion = { ok: true, status: 200, data: { ...config, id: 4, baseMessage: 'Mensaje viejo' } };
    respPut = () => ({ ok: true, status: 200, data: { ...config, id: 6 } });
    const api = {
      get: (ruta: string, params?: unknown): Observable<Resp> => {
        llamadas.push({ metodo: 'GET', ruta, cuerpo: params });
        if (ruta === 'config') { return of(respConfig); }
        if (ruta === 'config/versions') { return of(respVersiones); }
        return of(respPorRuta[ruta] ?? respVersion);
      },
      put: (ruta: string, cuerpo: unknown): Observable<Resp> => { llamadas.push({ metodo: 'PUT', ruta, cuerpo }); return of(respPut()); },
    };
    TestBed.configureTestingModule({ imports: [PiaConfiguracionComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    fixture = TestBed.createComponent(PiaConfiguracionComponent);
    comp = fixture.componentInstance;
    ancla = document.createElement('div');
    spyOn(ancla, 'scrollIntoView');
    spyOn(document, 'getElementById').and.returnValue(ancla);
    spyOn(comp.drawerRef.nativeElement, 'showModal').and.stub();
    spyOn(comp.drawerRef.nativeElement, 'close').and.stub();
    spyOn(comp.dialogoRef.nativeElement, 'showModal').and.stub();
    spyOn(comp.dialogoRef.nativeElement, 'close').and.stub();
  });

  const puts = () => llamadas.filter((l) => l.metodo === 'PUT');
  const el = () => fixture.nativeElement as HTMLElement;
  const boton = (texto: RegExp) => Array.from(el().querySelectorAll('button')).find((b) => texto.test(b.textContent ?? ''))!;

  describe('carga', () => {
    it('al abrir carga la configuración y la primera página del historial', () => {
      fixture.detectChanges();

      expect(llamadas.map((l) => l.ruta)).toEqual(['config', 'config/versions']);
      expect(llamadas[1].cuerpo).toEqual({ page: 0, size: 20 });
      expect(comp.cargando()).toBeFalse();
      expect(comp.umbral).toBe(60);
      expect(comp.limiteDiario).toBe(30);
      expect(comp.espaciado).toBe(120);
      expect(comp.linkedin).toBe('https://linkedin.com/company/gtc');
      expect(comp.mensaje).toBe('Hola, somos GTC.');
      expect(comp.form?.empresa.nombre).toBe('GTC');
      expect(comp.hayCambios()).toBeFalse();
      expect(comp.vigente()?.id).toBe(5);
    });

    it('si falla queda el error y la plantilla ofrece intentar de nuevo', () => {
      respConfig = { ok: false, status: 0 };
      fixture.detectChanges();

      expect(comp.errorCarga()).toContain('No hay conexión');
      expect(el().textContent).toContain('No se Pudo Cargar la Configuración');
      respConfig = { ok: true, status: 200, data: config };
      boton(/Intentar de Nuevo/).click();
      fixture.detectChanges();
      expect(comp.errorCarga()).toBeNull();
      expect(comp.form).not.toBeNull();
    });

    it('una respuesta ok sin datos también es un error', () => {
      respConfig = { ok: true, status: 200 };

      fixture.detectChanges();

      expect(comp.errorCarga()).toBeTruthy();
    });

    it('un perfil que no es JSON deja el error y se muestra en Avanzado para corregirlo', () => {
      config.profileOfInterest = '{esto no es json';
      fixture.detectChanges();

      expect(comp.errorPerfil()).toContain('no es JSON válido');
      expect(comp.jsonAvanzado).toBe('{esto no es json');
      expect(el().textContent).toContain('El Perfil Guardado no se Pudo Leer');
    });

    it('un perfil vacío o un mensaje nulo quedan como texto vacío', () => {
      config.profileOfInterest = null;
      config.baseMessage = null;
      config.companyLinkedinUrl = null;

      fixture.detectChanges();

      expect(comp.jsonAvanzado).toBe('');
      expect(comp.mensaje).toBe('');
      expect(comp.linkedin).toBe('');
      expect(comp.errorPerfil()).toBeNull();
    });

    it('sin versión vigente en el historial dice "Sin Guardar (Valores por Defecto)"', () => {
      respVersiones = paginaVersiones([]);

      fixture.detectChanges();

      expect(comp.vigente()).toBeNull();
      expect(el().textContent).toContain('Sin Guardar (Valores por Defecto)');
      expect(el().textContent).toContain('Sin Versiones');
    });

    it('con versión vigente el encabezado no muestra ninguna etiqueta de versión', () => {
      fixture.detectChanges();

      expect(el().textContent).not.toContain('Versión Vigente');
      expect(el().textContent).not.toContain('Sin Guardar (Valores por Defecto)');
    });
  });

  describe('cambios del formulario', () => {
    beforeEach(() => fixture.detectChanges());

    it('revisar detecta un cambio y vuelve a "sin cambios" si se deshace', () => {
      comp.umbral = 70;
      comp.revisar();
      expect(comp.hayCambios()).toBeTrue();

      comp.umbral = 60;
      comp.revisar();
      expect(comp.hayCambios()).toBeFalse();
    });

    it('revisar sin configuración cargada no falla', () => {
      const otro = TestBed.createComponent(PiaConfiguracionComponent).componentInstance;

      expect(() => otro.revisar()).not.toThrow();
      expect(otro.hayCambios()).toBeFalse();
    });

    it('agregar y quitar servicios', () => {
      comp.agregarServicio();
      expect(comp.form?.servicios.length).toBe(2);

      comp.quitarServicio(1);
      expect(comp.form?.servicios.length).toBe(1);
      expect(comp.hayCambios()).toBeFalse();
    });

    it('agregar y quitar sectores de una prioridad', () => {
      comp.agregarSector('medium');
      expect(comp.form?.sectores['medium'].length).toBe(1);

      comp.quitarSector('medium', 0);
      expect(comp.form?.sectores['medium'].length).toBe(0);
    });

    it('alternar un nivel lo marca, lo quita de las otras prioridades y lo desmarca', () => {
      expect(comp.nivelEn('high', 'owner')).toBeTrue();

      comp.alternarNivel('low', 'owner');
      expect(comp.nivelEn('low', 'owner')).toBeTrue();
      expect(comp.nivelEn('high', 'owner')).toBeFalse();

      comp.alternarNivel('low', 'owner');
      expect(comp.nivelEn('low', 'owner')).toBeFalse();
    });

    it('sin formulario, las acciones sobre él no hacen nada', () => {
      const otro = TestBed.createComponent(PiaConfiguracionComponent).componentInstance;

      otro.agregarServicio();
      otro.quitarServicio(0);
      otro.agregarSector('high');
      otro.quitarSector('high', 0);
      otro.alternarNivel('high', 'owner');

      expect(otro.nivelEn('high', 'owner')).toBeFalse();
      expect(otro.rangosTamano()).toEqual([]);
      expect(otro.sumaMaximos()).toBe(0);
      expect(otro.categoriasOk()).toBeTrue();
    });

    it('rangosTamano nombra los rangos de Apollo y deja tal cual los desconocidos', () => {
      comp.form!.tamanos['7,7'] = 'medium' as never;

      const rangos = comp.rangosTamano();

      expect(rangos.find(([r]) => r === '51,200')?.[1]).toBe('51 a 200');
      expect(rangos.find(([r]) => r === '7,7')?.[1]).toBe('7,7');
    });

    it('sumaMaximos suma 100 y las categorías cubren de 0 a 100', () => {
      expect(comp.sumaMaximos()).toBe(100);
      expect(comp.categoriasOk()).toBeTrue();
    });

    it('lineasDe cuenta solo las líneas con texto', () => {
      expect(comp.lineasDe('a.com\n\n  \nb.com\r\nc.com')).toBe(3);
      expect(comp.lineasDe('')).toBe(0);
    });

    it('filas va entre el mínimo y 10', () => {
      expect(comp.filas('a', 4)).toBe(4);
      expect(comp.filas('a\nb\nc\nd\ne\nf', 4)).toBe(6);
      expect(comp.filas(Array(30).fill('x').join('\n'), 4)).toBe(10);
    });

    it('ir baja hasta la sección y no falla si no existe', () => {
      comp.ir('pia-cfg-exclusiones');
      expect(ancla.scrollIntoView).toHaveBeenCalled();

      (document.getElementById as jasmine.Spy).and.returnValue(null);
      expect(() => comp.ir('no-existe')).not.toThrow();
    });

    it('al salir con cambios sin guardar se pide confirmación del navegador', () => {
      const evento = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
      comp.alSalir(evento);
      expect(evento.defaultPrevented).toBeFalse();

      comp.umbral = 99;
      comp.revisar();
      comp.alSalir(evento);
      expect(evento.defaultPrevented).toBeTrue();
    });

    it('escribir en la plantilla marca cambios y habilita Guardar', () => {
      const entrada = el().querySelector('input[name="limiteDiario"]') as HTMLInputElement;
      entrada.value = '55';
      entrada.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();

      expect(comp.limiteDiario).toBe(55);
      expect(comp.hayCambios()).toBeTrue();
      expect(el().textContent).toContain('Cambios sin Guardar');
      expect((boton(/Guardar Versión Nueva/) as HTMLButtonElement).disabled).toBeFalse();
    });

    it('los botones del formulario agregan servicios, quitan y descartan', () => {
      boton(/Agregar Servicio/).click();
      fixture.detectChanges();
      expect(comp.form?.servicios.length).toBe(2);

      (el().querySelector('button[title="Quitar el servicio"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(comp.form?.servicios.length).toBe(1);

      comp.umbral = 1;
      comp.limiteDiario = 1;
      comp.revisar();
      fixture.detectChanges();
      boton(/Descartar Cambios/).click();
      expect(comp.limiteDiario).toBe(30);
      expect(comp.aviso()?.titulo).toBe('Cambios Descartados');
    });

    it('solo queda el botón Historial: ya no hay botones de sección', () => {
      expect(el().querySelector('.indice')).toBeNull();
      expect(boton(/^\s*Exclusiones\s*$/)).toBeUndefined();
    });

    it('ir("pia-cfg-historial") abre el modal en vez de bajar a una sección', () => {
      const abrir = spyOn(comp.historialRef.nativeElement, 'showModal').and.stub();
      comp.ir('pia-cfg-historial');
      expect(abrir).toHaveBeenCalled();
      expect(ancla.scrollIntoView).not.toHaveBeenCalled();
    });

    it('el botón Historial abre el modal del historial y Cerrar lo cierra', () => {
      const modal = comp.historialRef.nativeElement;
      const abrir = spyOn(modal, 'showModal').and.stub();
      const cerrar = spyOn(modal, 'close').and.stub();

      boton(/^\s*history\s*Historial\s*$/).click();
      expect(abrir).toHaveBeenCalled();

      (el().querySelector('button[aria-label="Cerrar historial"]') as HTMLButtonElement).click();
      expect(cerrar).toHaveBeenCalled();
    });
  });

  describe('Avanzado (JSON)', () => {
    beforeEach(() => fixture.detectChanges());

    it('ver el JSON del formulario lo escribe y limpia el aviso', () => {
      comp.avisoAvanzado.set({ tipo: 'error', titulo: 'x', texto: 'y' });
      comp.jsonAvanzado = '';

      comp.verJsonActual();

      expect(JSON.parse(comp.jsonAvanzado).company.name).toBe('GTC');
      expect(comp.avisoAvanzado()).toBeNull();
    });

    it('aplicar un JSON dañado avisa y no cambia el formulario', () => {
      comp.jsonAvanzado = '{roto';

      comp.aplicarJson();

      expect(comp.avisoAvanzado()?.titulo).toBe('JSON no Válido');
      expect(comp.form?.empresa.nombre).toBe('GTC');
    });

    it('aplicar un JSON vacío avisa que está vacío', () => {
      comp.jsonAvanzado = '   ';

      comp.aplicarJson();

      expect(comp.avisoAvanzado()?.texto).toBe('El JSON está vacío.');
    });

    it('aplicar un JSON válido lo pasa al formulario y cuenta como cambio', () => {
      const otro = perfil();
      (otro['company'] as { name: string }).name = 'Otra Empresa';
      comp.jsonAvanzado = JSON.stringify(otro);

      comp.aplicarJson();

      expect(comp.form?.empresa.nombre).toBe('Otra Empresa');
      expect(comp.errorPerfil()).toBeNull();
      expect(comp.hayCambios()).toBeTrue();
      expect(comp.avisoAvanzado()?.titulo).toBe('Aplicado al Formulario');
    });

    it('los botones de la plantilla ejecutan ver y aplicar', () => {
      boton(/Ver el JSON del Formulario/).click();
      expect(comp.jsonAvanzado).toContain('"GTC"');

      boton(/Aplicar al Formulario/).click();
      fixture.detectChanges();
      expect(comp.avisoAvanzado()?.titulo).toBe('Aplicado al Formulario');
      expect(el().textContent).toContain('Aplicado al Formulario');
    });
  });

  describe('guardar', () => {
    beforeEach(() => fixture.detectChanges());

    it('sin cambios de perfil no sube la versión del perfil y avisa la versión nueva', () => {
      comp.umbral = 70;
      comp.revisar();

      comp.guardar();

      const cuerpo = puts()[0].cuerpo as TenantConfig;
      expect(cuerpo.id).toBe(5);
      expect(cuerpo.scoreThreshold).toBe(70);
      expect(JSON.parse(cuerpo.profileOfInterest!).version).toBe(3);
      expect(comp.aviso()?.titulo).toBe('Cambios Guardados');
      expect(comp.aviso()?.texto).toContain('versión #6 (la #5 quedó en el historial)');
      expect(comp.aviso()?.texto).not.toContain('El perfil quedó');
      expect(comp.guardando()).toBeFalse();
      expect(comp.hayCambios()).toBeFalse();
    });

    it('si el perfil cambió, su versión sube en uno', () => {
      comp.form!.empresa.nombre = 'GTC Nueva';
      comp.revisar();

      comp.guardar();

      const cuerpo = puts()[0].cuerpo as TenantConfig;
      expect(JSON.parse(cuerpo.profileOfInterest!).version).toBe(4);
      expect(comp.aviso()?.texto).toContain('El perfil quedó en la versión 4');
    });

    it('un mensaje y un LinkedIn vacíos se mandan como nulos', () => {
      comp.mensaje = '   ';
      comp.linkedin = '  ';
      comp.revisar();

      comp.guardar();

      const cuerpo = puts()[0].cuerpo as TenantConfig;
      expect(cuerpo.baseMessage).toBeNull();
      expect(cuerpo.companyLinkedinUrl).toBeNull();
    });

    it('con problemas no guarda, los lista y sube al inicio', () => {
      comp.limiteDiario = -1;
      comp.mensaje = 'Falta algo [validar]';
      comp.revisar();

      comp.guardar();
      fixture.detectChanges();

      expect(puts().length).toBe(0);
      expect(comp.aviso()?.titulo).toBe('Revise los Datos');
      expect(comp.aviso()?.lista?.length).toBe(2);
      expect(comp.tieneProblema('pia-cfg-limites')).toBeTrue();
      expect(el().querySelectorAll('.lista-problemas li').length).toBe(2);
      (el().querySelector('.lista-problemas button') as HTMLButtonElement).click();
      expect(ancla.scrollIntoView).toHaveBeenCalled();
    });

    it('un perfil demasiado largo, con marcas o un mensaje largo bloquean el guardado', () => {
      comp.form!.empresa.descripcion = '[validar]';
      comp.form!.empresa.propuesta = 'x'.repeat(21000);
      comp.mensaje = 'y'.repeat(5001);
      comp.espaciado = 1.5;

      comp.guardar();

      const textos = comp.problemas().map((p) => p.texto);
      expect(textos.some((t) => /ocupa .* caracteres/.test(t))).toBeTrue();
      expect(textos).toContain('El perfil tiene marcas [validar] sin resolver.');
      expect(textos.some((t) => /pasa de/.test(t))).toBeTrue();
      expect(textos.some((t) => /segundos entre correos/i.test(t))).toBeTrue();
    });

    it('conflicto 409: avisa, pide recargar y bloquea Guardar hasta recargar', () => {
      respPut = () => ({ ok: false, status: 409 });
      comp.umbral = 70;
      comp.revisar();

      comp.guardar();
      fixture.detectChanges();

      expect(comp.conflicto()).toBeTrue();
      expect(comp.aviso()?.titulo).toBe('Otra Persona Guardó Primero');
      expect((boton(/Guardar Versión Nueva/) as HTMLButtonElement).disabled).toBeTrue();

      boton(/Recargar la Vigente/).click();
      fixture.detectChanges();

      expect(comp.conflicto()).toBeFalse();
      expect(comp.umbral).toBe(60);
      expect(comp.hayCambios()).toBeFalse();
    });

    it('403: la pantalla pasa a solo lectura', () => {
      respPut = () => ({ ok: false, status: 403, messageKey: 'lblAccessDenied' });
      comp.umbral = 70;
      comp.revisar();

      comp.guardar();
      fixture.detectChanges();

      expect(comp.sinPermiso()).toBeTrue();
      expect(comp.soloLectura).toBeTrue();
      expect(comp.aviso()?.titulo).toBe('Sin Permiso para Configurar');
      expect(el().textContent).toContain('Solo Lectura');
      expect(el().textContent).not.toContain('Guardar Versión Nueva');
    });

    it('otro error: avisa que no se pudo guardar y deja el formulario', () => {
      respPut = () => ({ ok: false, status: 500, detail: 'Se cayó' });
      comp.umbral = 70;
      comp.revisar();

      comp.guardar();

      expect(comp.aviso()).toEqual(jasmine.objectContaining({ tipo: 'error', titulo: 'No se Pudo Guardar', texto: 'Se cayó' }));
      expect(comp.umbral).toBe(70);
      expect(comp.guardando()).toBeFalse();
    });

    it('una respuesta ok sin datos también cuenta como error', () => {
      respPut = () => ({ ok: true, status: 200 });
      comp.umbral = 70;
      comp.revisar();

      comp.guardar();

      expect(comp.aviso()?.titulo).toBe('No se Pudo Guardar');
    });

    it('sin versión anterior no menciona el historial', () => {
      comp.revisar();
      config.id = null;
      (comp as unknown as { base: { config: TenantConfig } }).base.config = { ...config, id: null };

      comp.guardar();

      expect(comp.aviso()?.texto).toBe('Se guardó como versión #6. Las búsquedas nuevas ya la usan.');
    });

    it('el botón Guardar de la plantilla guarda y recarga el historial', () => {
      comp.umbral = 80;
      comp.revisar();
      fixture.detectChanges();
      llamadas = [];

      boton(/Guardar Versión Nueva/).click();

      expect(llamadas.map((l) => `${l.metodo} ${l.ruta}`)).toEqual(['PUT config', 'GET config/versions']);
    });

    it('descartar sin configuración cargada no hace nada', () => {
      const otro = TestBed.createComponent(PiaConfiguracionComponent).componentInstance;

      otro.descartar();

      expect(otro.aviso()).toBeNull();
    });

    it('guardar sin formulario o en solo lectura no llama al servicio', () => {
      const otro = TestBed.createComponent(PiaConfiguracionComponent).componentInstance;
      otro.guardar();
      comp.puedeConfigurar = false;
      comp.guardar();

      expect(puts().length).toBe(0);
    });
  });

  describe('historial de versiones', () => {
    it('si falla, deja el error del historial y la plantilla lo muestra', () => {
      respVersiones = { ok: false, status: 500, detail: 'No hay historial' };

      fixture.detectChanges();

      expect(comp.errorHistorial()).toBe('No hay historial');
      expect(el().textContent).toContain('No se Pudo Cargar el Historial');
    });

    it('una página que no es la primera y sin vigente conserva la vigente anterior', () => {
      fixture.detectChanges();
      respVersiones = paginaVersiones([version({ id: 1, active: false })], { number: 1, first: false });

      comp.cargarHistorial(1);

      expect(comp.vigente()?.id).toBe(5);
    });

    it('la primera página sin vigente borra la vigente', () => {
      fixture.detectChanges();
      respVersiones = paginaVersiones([version({ id: 1, active: false })]);

      comp.cargarHistorial(0);

      expect(comp.vigente()).toBeNull();
    });

    it('rango: vacío, normal y de otra página', () => {
      const h = (content: number, total: number, number: number) => ({ content: Array(content).fill({}), totalElements: total, number, size: 20,
        first: true, last: true });

      expect(comp.rango(h(0, 0, 0))).toBe('0 de 0');
      expect(comp.rango(h(3, 3, 0))).toBe('1–3 de 3');
      expect(comp.rango(h(20, 45, 1))).toBe('21–40 de 45');
    });

    it('la tabla muestra versiones vigentes, anteriores y valores de arranque', () => {
      respVersiones = paginaVersiones([version(), version({ id: 4, active: false, createdBy: null, profileVersion: null, dailySendLimit: null })],
        { number: 1, first: false, last: false, totalElements: 45 });

      fixture.detectChanges();

      expect(el().querySelectorAll('.tabla-cfg tbody tr').length).toBe(2);
      expect(el().textContent).toContain('Vigente');
      expect(el().textContent).toContain('Anterior');
      expect(el().textContent).toContain('Arranque');
    });

    it('la paginación pide la página anterior y la siguiente', () => {
      respVersiones = paginaVersiones([version()], { number: 1, first: false, last: false, totalElements: 45 });
      fixture.detectChanges();
      llamadas = [];

      (el().querySelector('button[aria-label="Página anterior"]') as HTMLButtonElement).click();
      (el().querySelector('button[aria-label="Página siguiente"]') as HTMLButtonElement).click();

      expect(llamadas.map((l) => (l.cuerpo as { page: number }).page)).toEqual([0, 2]);
    });

    it('Actualizar recarga la página actual', () => {
      respVersiones = paginaVersiones([version()], { number: 3 });
      fixture.detectChanges();
      llamadas = [];

      boton(/Actualizar/).click();

      expect((llamadas[0].cuerpo as { page: number }).page).toBe(3);
    });
  });

  describe('drawer de una versión', () => {
    beforeEach(() => fixture.detectChanges());

    it('verVersion abre el drawer y carga el contenido', () => {
      comp.verVersion(version({ id: 4, active: false }) as never);

      expect(comp.drawerRef.nativeElement.showModal).toHaveBeenCalled();
      expect(llamadas[llamadas.length - 1].ruta).toBe('config/versions/4');
      expect(comp.contenidoDrawer()?.baseMessage).toBe('Mensaje viejo');
      expect(comp.errorDrawer()).toBeNull();
    });

    describe('cambios respecto a la versión anterior (estilo GitHub)', () => {
      const abrirConAnterior = () => {
        // Historial: la 6 (vigente) y la 5. Al abrir la 6 se pide la fila siguiente (página de 1) = la 5.
        respVersiones = paginaVersiones([version({ id: 6 }), version({ id: 5, active: false, dailySendLimit: 20 })]);
        comp.cargarHistorial(0);
        respVersiones = paginaVersiones([version({ id: 5, active: false, dailySendLimit: 20 })]);
        respPorRuta = {
          'config/versions/6': { ok: true, status: 200, data: { ...config, id: 6, baseMessage: 'Hola\nsomos GTC\nfin' } },
          'config/versions/5': { ok: true, status: 200, data: { ...config, id: 5, baseMessage: 'Hola\nsomos otra\nfin' } },
        };
        comp.verVersion(version({ id: 6 }) as never);
        fixture.detectChanges();
        return el().querySelector('dialog.drawer')!;
      };

      it('pide la versión anterior con la fila siguiente del historial y su contenido', () => {
        abrirConAnterior();
        const pedido = llamadas.filter((l) => l.ruta === 'config/versions').pop()!;
        expect(pedido.cuerpo).toEqual({ page: 1, size: 1 });
        expect(llamadas.some((l) => l.ruta === 'config/versions/5')).toBeTrue();
        expect(comp.versionAnterior()?.id).toBe(5);
      });

      it('marca en rojo lo quitado y en verde lo agregado, con el conteo', () => {
        const drawer = abrirConAnterior();

        expect(drawer.textContent).toContain('Cambios respecto a la versión #5');
        expect(drawer.querySelector('.linea-diff.quitada')?.textContent).toContain('somos otra');
        expect(drawer.querySelector('.linea-diff.agregada')?.textContent).toContain('somos GTC');
        expect(comp.diffMensaje()).toEqual(jasmine.objectContaining({ agregadas: 1, quitadas: 1 }));
        // Correos por día: 20 → 30, el viejo tachado en rojo y el nuevo en verde.
        expect(drawer.querySelector('del.dato-quitado')?.textContent).toContain('20');
        expect(drawer.querySelector('.dato-agregado')?.textContent).toContain('30');
      });

      it('la primera versión no tiene con qué comparar: muestra el texto sin colores', () => {
        respVersiones = paginaVersiones([version({ id: 6 })]);
        comp.cargarHistorial(0);
        respVersiones = paginaVersiones([]);
        comp.verVersion(version({ id: 6 }) as never);
        fixture.detectChanges();

        const drawer = el().querySelector('dialog.drawer')!;
        expect(comp.versionAnterior()).toBeNull();
        expect(drawer.textContent).toContain('Primera versión');
        expect(drawer.querySelector('.linea-diff')).toBeNull();
        expect(comp.diffMensaje()).toBeNull();
      });

      it('si se abre otra versión antes de que llegue la anterior, no mezcla los datos', () => {
        respVersiones = paginaVersiones([version({ id: 6 })]);
        comp.cargarHistorial(0);
        comp.versionDrawer.set(version({ id: 99 }) as never);
        respVersiones = paginaVersiones([version({ id: 5, active: false })]);
        (comp as unknown as { cargarAnterior: (v: unknown) => void }).cargarAnterior(version({ id: 6 }));
        expect(comp.versionAnterior()).toBeUndefined();
      });
    });

    it('si falla deja el error del drawer', () => {
      respVersion = { ok: false, status: 404, messageKey: 'lblNotFound' };

      comp.verVersion(version({ id: 4 }) as never);

      expect(comp.errorDrawer()).toBe('No se encontró el registro.');
      expect(comp.contenidoDrawer()).toBeNull();
    });

    it('la plantilla del drawer muestra la versión, el mensaje y el perfil', () => {
      comp.verVersion(version({ id: 4, active: false, companyName: null, dailySendLimit: null, minSpacingSeconds: null, createdBy: null,
        profileVersion: null }) as never);
      fixture.detectChanges();

      const drawer = el().querySelector('dialog.drawer')!;
      expect(drawer.textContent).toContain('Versión #4');
      expect(drawer.textContent).toContain('Mensaje viejo');
      expect(drawer.textContent).toContain('De arranque');
      expect(drawer.textContent).toContain('Cargar en el Formulario');
    });

    it('el drawer sin mensaje ni perfil muestra "(Vacío)" y para la versión vigente no ofrece cargarla', () => {
      respVersion = { ok: true, status: 200, data: { ...config, id: 5, baseMessage: null, profileOfInterest: null } };
      comp.verVersion(version({ id: 5, active: true }) as never);
      fixture.detectChanges();

      const drawer = el().querySelector('dialog.drawer')!;
      expect(drawer.textContent).toContain('(Vacío)');
      expect(drawer.textContent).not.toContain('Cargar en el Formulario');
    });

    it('con error o cargando la plantilla del drawer lo refleja', () => {
      comp.versionDrawer.set(version() as never);
      comp.errorDrawer.set('Se cayó');
      fixture.detectChanges();
      expect(el().querySelector('dialog.drawer')?.textContent).toContain('Se cayó');

      comp.errorDrawer.set(null);
      fixture.detectChanges();
      expect(el().querySelector('dialog.drawer .skeleton')).not.toBeNull();
    });

    it('cerrarDrawer cierra el modal', () => {
      comp.cerrarDrawer();

      expect(comp.drawerRef.nativeElement.close).toHaveBeenCalled();
    });

    it('perfilLegible da el JSON con sangría, el texto original si está dañado y vacío si no hay', () => {
      expect(comp.perfilLegible('{"a":1}')).toBe('{\n  "a": 1\n}');
      expect(comp.perfilLegible('{roto')).toBe('{roto');
      expect(comp.perfilLegible(null)).toBe('');
    });

    it('usarVersion sin contenido o sin versión no hace nada', async () => {
      await comp.usarVersion();

      expect(comp.aviso()).toBeNull();
    });

    it('usarVersion sin cambios carga la versión en el formulario sin guardar', async () => {
      comp.verVersion(version({ id: 4, active: false }) as never);

      await comp.usarVersion();

      expect(comp.mensaje).toBe('Mensaje viejo');
      expect(comp.hayCambios()).toBeTrue();
      expect(comp.aviso()?.titulo).toBe('Versión #4 en el Formulario');
      expect(comp.drawerRef.nativeElement.close).toHaveBeenCalled();
      expect(puts().length).toBe(0);
    });

    it('usarVersion con cambios pregunta y, si la persona cancela, no carga nada', fakeAsync(() => {
      comp.verVersion(version({ id: 4, active: false }) as never);
      comp.umbral = 99;
      comp.revisar();

      comp.usarVersion();
      expect(comp.confirmacion()?.titulo).toBe('¿Descartar los Cambios sin Guardar?');
      comp.cerrarDialogo(false);
      flushMicrotasks();

      expect(comp.mensaje).toBe('Hola, somos GTC.');
      expect(comp.umbral).toBe(99);
    }));

    it('usarVersion con cambios y confirmación carga la versión', fakeAsync(() => {
      comp.verVersion(version({ id: 4, active: false }) as never);
      comp.umbral = 99;
      comp.revisar();

      comp.usarVersion();
      comp.cerrarDialogo(true);
      flushMicrotasks();

      expect(comp.mensaje).toBe('Mensaje viejo');
      expect(comp.umbral).toBe(60);
    }));

    it('el botón "Cargar en el Formulario" de la plantilla usa la versión', fakeAsync(() => {
      comp.verVersion(version({ id: 4, active: false }) as never);
      fixture.detectChanges();

      boton(/Cargar en el Formulario/).click();
      flushMicrotasks();

      expect(comp.mensaje).toBe('Mensaje viejo');
    }));

    it('el botón de una fila del historial abre su versión', () => {
      (el().querySelector('button[aria-label="Ver la versión 5"]') as HTMLButtonElement).click();

      expect(comp.versionDrawer()?.id).toBe(5);
    });
  });

  describe('diálogo de confirmación', () => {
    beforeEach(() => fixture.detectChanges());

    it('alCancelarDialogo evita el cierre por defecto y responde que no', fakeAsync(() => {
      comp.verVersion(version({ id: 4, active: false }) as never);
      comp.umbral = 99;
      comp.revisar();
      comp.usarVersion();
      const evento = new Event('cancel', { cancelable: true });

      comp.alCancelarDialogo(evento);
      flushMicrotasks();

      expect(evento.defaultPrevented).toBeTrue();
      expect(comp.mensaje).toBe('Hola, somos GTC.');
    }));

    it('cerrarDialogo sin pregunta pendiente no falla', () => {
      expect(() => comp.cerrarDialogo(true)).not.toThrow();
    });

    it('la plantilla del diálogo muestra el título y sus botones', fakeAsync(() => {
      comp.verVersion(version({ id: 4, active: false }) as never);
      comp.umbral = 99;
      comp.revisar();
      comp.usarVersion();
      fixture.detectChanges();

      expect(el().querySelector('dialog.dialogo')?.textContent).toContain('Cargar Versión');
      Array.from(el().querySelectorAll('dialog.dialogo button')).find((b) => /Cancelar/.test(b.textContent ?? ''))!.dispatchEvent(new Event('click'));
      flushMicrotasks();
      expect(comp.mensaje).toBe('Hola, somos GTC.');
    }));
  });

  describe('solo lectura', () => {
    it('sin permiso para configurar muestra el aviso, bloquea el formulario y no ofrece guardar', () => {
      comp.puedeConfigurar = false;

      fixture.detectChanges();

      expect(el().textContent).toContain('Solo Lectura');
      expect(el().querySelector('fieldset.cfg-formulario')?.hasAttribute('disabled')).toBeTrue();
      expect(el().textContent).not.toContain('Guardar Versión Nueva');
      expect(el().textContent).not.toContain('Aplicar al Formulario');
    });
  });
});
