import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaBusquedaComponent } from './pia-busqueda.component';

type Resp = { ok: boolean; status: number; data?: unknown; messageKey?: string };

/** Desbloquear a varias personas juntas desde el drawer de una búsqueda. */
describe('PiaBusquedaComponent (desbloquear varias)', () => {
  let fixture: ComponentFixture<PiaBusquedaComponent>;
  let comp: PiaBusquedaComponent;
  let llamadas: string[];
  let desbloqueo: (id: number) => Resp;

  const corrida = { id: 7, naturalQuery: 'gerentes', filtersJson: null, statusCode: '3', status: null, errorDetail: null,
    foundCount: 120, newCount: 100, qualifiedCount: 0, scheduled: false, frequency: null, parentSearchRunId: null,
    createdDate: '2026-12-07T07:00:00', results: null };
  const fila = (id: number, extra: Record<string, unknown> = {}) => ({ id, result: 'PENDIENTE', score: null,
    pmLeafletContactId: null, firstName: 'Persona' + id, lastName: 'X', title: 'Gerente', organizationName: 'Empresa ' + id,
    hasEmail: true, ...extra });
  const creado = (id: number): Resp => ({ ok: true, status: 200,
    data: { id, result: 'CREADO', pmLeafletContactId: 10, drafted: true, message: 'ok' } });

  beforeEach(() => {
    llamadas = [];
    desbloqueo = creado;
    const api = {
      get: (ruta: string) => {
        llamadas.push('GET ' + ruta);
        if (ruta === 'search/runs') {
          return of({ ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20 } });
        }
        return of({ ok: true, status: 200, data: ruta.endsWith('/results') ? [] : corrida });
      },
      post: (ruta: string): Observable<Resp> => {
        llamadas.push('POST ' + ruta);
        const id = Number(ruta.split('/')[2]);
        return of(desbloqueo(id));
      },
      patch: () => of({ ok: true, status: 200 }),
    };
    TestBed.configureTestingModule({ imports: [PiaBusquedaComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    fixture = TestBed.createComponent(PiaBusquedaComponent);
    comp = fixture.componentInstance;
    comp.puedeEjecutar = true;
    spyOn(comp.dialogoRef.nativeElement, 'showModal').and.stub();
    spyOn(comp.dialogoRef.nativeElement, 'close').and.stub();
    comp.runDrawer.set(corrida as never);
    comp.filasDrawer.set([fila(1), fila(2), fila(3, { result: 'CREADO' }), fila(4)] as never);
  });

  afterEach(() => comp.ngOnDestroy());

  it('"Seleccionar todas" marca solo a las Por Decidir que se ven con el filtro', () => {
    comp.seleccionarTodas(true);
    expect([...comp.seleccionPersonas()]).toEqual([1, 2, 4]);
    expect(comp.todasSeleccionadas()).toBeTrue();

    comp.filtroPersonas = 'Empresa 2';
    comp.seleccionarTodas(true);
    expect([...comp.seleccionPersonas()]).toEqual([2]);

    comp.seleccionarTodas(false);
    expect(comp.seleccionPersonas().size).toBe(0);
  });

  it('se puede marcar y desmarcar de a una', () => {
    comp.alternarPersona(2);
    comp.alternarPersona(4);
    comp.alternarPersona(2);
    expect(comp.seleccionadas().map((f) => f.id)).toEqual([4]);
  });

  it('sin permiso para ejecutar no hay nada que seleccionar', () => {
    comp.puedeEjecutar = false;
    expect(comp.desbloqueables()).toEqual([]);
  });

  it('pide confirmación y, si se cancela, no desbloquea a nadie', fakeAsync(() => {
    comp.seleccionarTodas(true);
    comp.desbloquearSeleccionadas();
    flushMicrotasks();
    expect(comp.confirmacion()?.titulo).toBe('¿Desbloquear 3 Personas?');

    comp.cerrarDialogo(false);
    flushMicrotasks();

    expect(llamadas.filter((l) => l.startsWith('POST'))).toEqual([]);
  }));

  it('al confirmar desbloquea una por una y resume lo que pasó', fakeAsync(() => {
    desbloqueo = (id) => id === 2
      ? { ok: true, status: 200, data: { id, result: 'SIN_CORREO', pmLeafletContactId: null, drafted: false, message: 'x' } }
      : creado(id);
    comp.seleccionarTodas(true);
    comp.desbloquearSeleccionadas();
    flushMicrotasks();
    comp.cerrarDialogo(true);
    flushMicrotasks();

    expect(llamadas.filter((l) => l.startsWith('POST'))).toEqual([
      'POST search/candidates/1/unlock', 'POST search/candidates/2/unlock', 'POST search/candidates/4/unlock']);
    expect(comp.toast()).toEqual({ tipo: 'success', titulo: 'Desbloqueo Terminado',
      texto: '2 desbloqueadas con borrador · 1 sin correo.' });
    expect(comp.seleccionPersonas().size).toBe(0);
    expect(comp.personaOcupada()).toBeNull();
    expect(comp.progresoDesbloqueo()).toBe('');
    expect(llamadas).toContain('GET search/runs/7/results');
    tick(6000);
  }));

  it('si un servicio externo falla se detiene y dice hasta dónde llegó', fakeAsync(() => {
    desbloqueo = (id) => id === 2 ? { ok: false, status: 502 } : creado(id);
    comp.seleccionarTodas(true);
    comp.desbloquearSeleccionadas();
    flushMicrotasks();
    comp.cerrarDialogo(true);
    flushMicrotasks();

    expect(llamadas.filter((l) => l.startsWith('POST')).length).toBe(2);
    expect(comp.avisoDrawer()?.titulo).toBe('Se Detuvo en 2 de 3');
    expect(comp.avisoDrawer()?.texto).toContain('1 desbloqueada con borrador');
  }));

  it('con una sola persona el diálogo habla en singular', fakeAsync(() => {
    comp.alternarPersona(1);
    comp.desbloquearSeleccionadas();
    flushMicrotasks();

    expect(comp.confirmacion()?.titulo).toBe('¿Desbloquear 1 Persona?');
    expect(comp.confirmacion()?.boton).toBe('Desbloquear');
    comp.cerrarDialogo(false);
    flushMicrotasks();
  }));
});
