import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { SecurityContextService } from 'src/app/services/security-context.service';
import { ProspeccionIaApiService } from './prospeccion-ia-api.service';
import { PROSPECCION_IA_CONFIG_ROUTE, PROSPECCION_IA_ROUTE, ProspeccionIaComponent } from './prospeccion-ia.component';

/** Contenedor con pestañas: permisos que pide al contexto de seguridad, cambio de pestaña y pantalla de sin permiso. */
describe('ProspeccionIaComponent', () => {
  let fixture: ComponentFixture<ProspeccionIaComponent>;
  let comp: ProspeccionIaComponent;
  let sinPermiso: { set: jasmine.Spy; (): boolean };
  let sinPermisoValor: boolean;
  let contexto: { findItemByRoute: jasmine.Spy; can: jasmine.Spy };
  let router: { navigate: jasmine.Spy };
  let pedidos: string[];

  const pagina = { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };

  beforeEach(() => {
    pedidos = [];
    sinPermisoValor = false;
    sinPermiso = Object.assign(() => sinPermisoValor, { set: jasmine.createSpy('set').and.callFake((v: boolean) => { sinPermisoValor = v; }) });
    const api = {
      sinPermiso,
      get: (ruta: string) => { pedidos.push(ruta); return of(ruta === 'search/runs' || ruta === 'drafts' || ruta === 'config/versions' ? pagina : { ok: false, status: 500 }); },
      post: () => of({ ok: false, status: 500 }),
    };
    contexto = { findItemByRoute: jasmine.createSpy('findItemByRoute').and.returnValue(undefined), can: jasmine.createSpy('can').and.returnValue(true) };
    router = { navigate: jasmine.createSpy('navigate').and.resolveTo(true) };
    TestBed.configureTestingModule({
      imports: [ProspeccionIaComponent],
      providers: [
        { provide: ProspeccionIaApiService, useValue: api },
        { provide: SecurityContextService, useValue: contexto },
        { provide: Router, useValue: router },
      ],
    });
    fixture = TestBed.createComponent(ProspeccionIaComponent);
    comp = fixture.componentInstance;
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const tab = (texto: RegExp) => Array.from(el().querySelectorAll<HTMLButtonElement>('button.tab')).find((b) => texto.test(b.textContent ?? ''))!;

  describe('permisos', () => {
    it('sin contexto de seguridad cargado muestra todos los botones y deja que decida el backend', () => {
      comp.ngOnInit();

      expect(comp.puedeAprobar).toBeTrue();
      expect(comp.puedeEjecutar).toBeTrue();
      expect(comp.puedeConfigurar).toBeTrue();
      expect(contexto.can).not.toHaveBeenCalled();
    });

    it('con contexto pide Editar, Crear y Editar de configuración al servicio', () => {
      contexto.findItemByRoute.and.returnValue({ assignmentId: 1 });
      contexto.can.and.callFake((ruta: string, accion: string) => ruta === PROSPECCION_IA_ROUTE && accion === 'Crear');

      comp.ngOnInit();

      expect(contexto.can).toHaveBeenCalledWith(PROSPECCION_IA_ROUTE, 'Editar');
      expect(contexto.can).toHaveBeenCalledWith(PROSPECCION_IA_ROUTE, 'Crear');
      expect(contexto.can).toHaveBeenCalledWith(PROSPECCION_IA_CONFIG_ROUTE, 'Editar');
      expect(comp.puedeAprobar).toBeFalse();
      expect(comp.puedeEjecutar).toBeTrue();
      expect(comp.puedeConfigurar).toBeFalse();
    });

    it('el módulo y la configuración se resuelven por separado', () => {
      contexto.findItemByRoute.and.callFake((ruta: string) => ruta === PROSPECCION_IA_ROUTE ? { assignmentId: 1 } : undefined);
      contexto.can.and.returnValue(false);

      comp.ngOnInit();

      expect(comp.puedeAprobar).toBeFalse();
      expect(comp.puedeEjecutar).toBeFalse();
      expect(comp.puedeConfigurar).toBeTrue();
    });

    it('las rutas del módulo están bajo /home/prospeccion-ia', () => {
      expect(PROSPECCION_IA_ROUTE).toBe('/home/prospeccion-ia');
      expect(PROSPECCION_IA_CONFIG_ROUTE).toBe('/home/prospeccion-ia/configuracion');
    });
  });

  describe('pestañas', () => {
    it('abre en Buscar y sin la configuración creada', () => {
      expect(comp.pestana()).toBe('busqueda');
      expect(comp.configuracionAbierta()).toBeFalse();
    });

    it('ir cambia la pestaña', () => {
      comp.ir('bandeja');
      expect(comp.pestana()).toBe('bandeja');

      comp.ir('resumen');
      expect(comp.pestana()).toBe('resumen');
      expect(comp.configuracionAbierta()).toBeFalse();
    });

    it('ir a configuración la crea y después solo se oculta al cambiar de pestaña', () => {
      comp.ir('configuracion');
      expect(comp.configuracionAbierta()).toBeTrue();

      comp.ir('busqueda');
      expect(comp.pestana()).toBe('busqueda');
      expect(comp.configuracionAbierta()).toBeTrue();
    });

    it('la plantilla marca la pestaña activa y muestra su contenido', () => {
      fixture.detectChanges();
      expect(tab(/Buscar/).getAttribute('aria-selected')).toBe('true');
      expect(el().querySelector('app-pia-busqueda')).not.toBeNull();
      expect(el().querySelector('app-pia-bandeja')).toBeNull();

      tab(/Correos por Aprobar/).click();
      fixture.detectChanges();
      expect(tab(/Correos por Aprobar/).classList).toContain('activa');
      expect(el().querySelector('app-pia-bandeja')).not.toBeNull();
      expect(el().querySelector('app-pia-busqueda')).toBeNull();

      tab(/Resumen Semanal/).click();
      fixture.detectChanges();
      expect(el().querySelector('app-pia-panel')).not.toBeNull();
    });

    it('la configuración se crea al abrirla y se conserva (oculta) al salir', () => {
      fixture.detectChanges();
      expect(el().querySelector('app-pia-configuracion')).toBeNull();

      tab(/Configuración/).click();
      fixture.detectChanges();
      const config = el().querySelector('app-pia-configuracion') as HTMLElement;
      expect(config).not.toBeNull();
      expect(config.hidden).toBeFalse();

      tab(/Buscar/).click();
      fixture.detectChanges();
      expect(el().querySelector('app-pia-configuracion')).toBe(config);
      expect(config.hidden).toBeTrue();
    });

    it('los eventos de las pestañas hijas llevan a otra pestaña', () => {
      fixture.detectChanges();
      const busqueda = fixture.debugElement.query((d) => d.name === 'app-pia-busqueda').componentInstance;

      busqueda.irABandeja.emit();
      fixture.detectChanges();
      expect(comp.pestana()).toBe('bandeja');

      const bandeja = fixture.debugElement.query((d) => d.name === 'app-pia-bandeja').componentInstance;
      bandeja.irAPanel.emit();
      expect(comp.pestana()).toBe('resumen');
    });

    it('pasa los permisos a las pestañas', () => {
      contexto.findItemByRoute.and.returnValue({ assignmentId: 1 });
      contexto.can.and.returnValue(false);
      fixture.detectChanges();

      const busqueda = fixture.debugElement.query((d) => d.name === 'app-pia-busqueda').componentInstance;
      expect(busqueda.puedeEjecutar).toBeFalse();

      comp.ir('bandeja');
      fixture.detectChanges();
      expect(fixture.debugElement.query((d) => d.name === 'app-pia-bandeja').componentInstance.puedeAprobar).toBeFalse();
    });
  });

  describe('sin permiso (403)', () => {
    it('con 403 muestra la pantalla de error y no las pestañas', () => {
      sinPermisoValor = true;

      fixture.detectChanges();

      expect(el().textContent).toContain('Error 403');
      expect(el().textContent).toContain('No Tiene Permiso para Ver Prospección IA');
      expect(el().querySelector('nav.tabs')).toBeNull();
      expect(el().querySelector('app-pia-busqueda')).toBeNull();
    });

    it('Volver al Inicio navega a /home', () => {
      sinPermisoValor = true;
      fixture.detectChanges();

      Array.from(el().querySelectorAll('button')).find((b) => /Volver al Inicio/.test(b.textContent ?? ''))!.click();

      expect(router.navigate).toHaveBeenCalledWith(['/home']);
    });

    it('Reintentar quita el estado de sin permiso y vuelven las pestañas', () => {
      sinPermisoValor = true;
      fixture.detectChanges();

      Array.from(el().querySelectorAll('button')).find((b) => /Reintentar/.test(b.textContent ?? ''))!.click();

      expect(sinPermiso.set).toHaveBeenCalledWith(false);
      expect(comp.api.sinPermiso()).toBeFalse();
    });

    it('volverAlInicio y reintentar funcionan sin plantilla', () => {
      comp.volverAlInicio();
      comp.reintentar();

      expect(router.navigate).toHaveBeenCalledWith(['/home']);
      expect(sinPermiso.set).toHaveBeenCalledWith(false);
    });
  });
});
