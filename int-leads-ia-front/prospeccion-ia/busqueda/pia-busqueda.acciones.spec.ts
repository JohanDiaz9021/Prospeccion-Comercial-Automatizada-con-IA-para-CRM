import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaBusquedaComponent } from './pia-busqueda.component';

type Resp = { ok: boolean; status: number; data?: unknown; messageKey?: string; detail?: string };

/** Historial, campañas, vista previa, ejecución con seguimiento, drawer de personas y desbloqueo. */
describe('PiaBusquedaComponent (historial, ejecución y personas)', () => {
  let fixture: ComponentFixture<PiaBusquedaComponent>;
  let comp: PiaBusquedaComponent;
  let llamadas: { metodo: string; ruta: string; cuerpo?: unknown }[];
  let responder: (metodo: string, ruta: string) => Observable<Resp>;

  const corrida = (extra: Record<string, unknown> = {}) => ({ id: 7, naturalQuery: 'gerentes de TI', filtersJson: null, statusCode: '3',
    status: null, errorDetail: null, foundCount: 120, newCount: 100, qualifiedCount: 0, scheduled: false, frequency: null,
    parentSearchRunId: null, createdDate: '2026-11-24T07:00:00', results: null, ...extra });
  const pagina = (content: unknown[], extra: Record<string, unknown> = {}) => ({ ok: true, status: 200,
    data: { content, totalElements: content.length, number: 0, size: 20, first: true, last: true, ...extra } });
  const fila = (extra: Record<string, unknown> = {}) => ({ id: 1, result: 'PENDIENTE', score: null, pmLeafletContactId: null,
    firstName: 'Ana', lastName: 'Pé***z', title: 'Gerente de TI', organizationName: 'Clínica Sanitas', hasEmail: true, ...extra });

  const rutas = () => llamadas.map((l) => `${l.metodo} ${l.ruta}`);

  beforeEach(() => {
    llamadas = [];
    responder = (metodo, ruta) => {
      if (metodo === 'GET' && ruta === 'search/runs') { return of(pagina([])); }
      return of({ ok: true, status: 200 });
    };
    const api = {
      get: (ruta: string, params?: unknown) => { llamadas.push({ metodo: 'GET', ruta, cuerpo: params }); return responder('GET', ruta); },
      post: (ruta: string, cuerpo?: unknown) => { llamadas.push({ metodo: 'POST', ruta, cuerpo }); return responder('POST', ruta); },
      patch: (ruta: string, cuerpo?: unknown) => { llamadas.push({ metodo: 'PATCH', ruta, cuerpo }); return responder('PATCH', ruta); },
    };
    TestBed.configureTestingModule({ imports: [PiaBusquedaComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    fixture = TestBed.createComponent(PiaBusquedaComponent);
    comp = fixture.componentInstance;
    spyOn(comp.dialogoRef.nativeElement, 'showModal').and.stub();
    spyOn(comp.dialogoRef.nativeElement, 'close').and.stub();
    spyOn(comp.drawerRef.nativeElement, 'showModal').and.stub();
    spyOn(comp.drawerRef.nativeElement, 'close').and.stub();
  });

  afterEach(() => comp.ngOnDestroy());

  describe('historial', () => {
    it('al abrir carga la primera página de 20 búsquedas', () => {
      responder = () => of(pagina([corrida()]));

      fixture.detectChanges();

      expect(llamadas[0]).toEqual({ metodo: 'GET', ruta: 'search/runs', cuerpo: { page: 0, size: 20 } });
      expect(comp.historial()?.content.length).toBe(1);
      expect(comp.cargandoHistorial()).toBeFalse();
    });

    it('si falla, avisa en el historial', () => {
      responder = () => of({ ok: false, status: 0 });

      comp.cargarHistorial();

      expect(comp.avisoHistorial()?.titulo).toBe('No se Pudo Cargar el Historial');
      expect(comp.avisoHistorial()?.texto).toContain('No hay conexión');
      expect(comp.historial()).toBeNull();
    });

    it('cargarHistorial pide la página indicada', () => {
      comp.cargarHistorial(3);

      expect(llamadas[0].cuerpo).toEqual({ page: 3, size: 20 });
    });

    it('rango muestra desde-hasta y el total', () => {
      const p = { content: [corrida(), corrida()], totalElements: 1500, number: 2, size: 20, first: false, last: false };

      expect(comp.rango(p as never)).toBe(`41–42 de ${(1500).toLocaleString('es-CO')}`);
    });

    it('sin búsquedas muestra el estado vacío y el botón de nueva búsqueda lleva a los filtros', () => {
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.textContent).toContain('Aún no Hay Búsquedas');

      const campo = document.createElement('input');
      spyOn(campo, 'scrollIntoView');
      spyOn(campo, 'focus');
      spyOn(document, 'getElementById').and.returnValue(campo);
      Array.from(el.querySelectorAll('button')).find((b) => /Nueva Búsqueda/.test(b.textContent ?? ''))!.click();

      expect(campo.scrollIntoView).toHaveBeenCalled();
      expect(campo.focus).toHaveBeenCalled();
    });

    it('irAFiltros no falla si el campo no existe', () => {
      expect(() => comp.irAFiltros()).not.toThrow();
    });

    it('con búsquedas dibuja la tabla, la campaña automática y la paginación', () => {
      responder = () => of(pagina([
        corrida({ id: 1, scheduled: true, frequency: 'WEEKLY', results: { PENDIENTE: 3, CREADO: 2 } }),
        corrida({ id: 2, parentSearchRunId: 1, naturalQuery: null, statusCode: '9' }),
        corrida({ id: 3, scheduled: true, frequency: null }),
      ], { number: 1, first: false, last: false, totalElements: 63 }));

      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelectorAll('tbody tr').length).toBe(3);
      expect(el.querySelector('td[title^="Automática de #1"]')).not.toBeNull();
      expect(el.querySelector('button[title^="Campaña Semanal activa"]')).not.toBeNull();
      expect(el.querySelector('button[title^="Campaña activa"]')).not.toBeNull();
      expect(el.textContent).toContain('(Solo filtros)');
      expect(el.querySelector('button[aria-label="Desactivar campaña"]')).not.toBeNull();
    });

    it('la paginación pide la página anterior y la siguiente', () => {
      responder = () => of(pagina([corrida()], { number: 1, first: false, last: false, totalElements: 63 }));
      fixture.detectChanges();
      llamadas = [];
      const el: HTMLElement = fixture.nativeElement;

      (el.querySelector('button[aria-label="Página anterior"]') as HTMLButtonElement).click();
      (el.querySelector('button[aria-label="Página siguiente"]') as HTMLButtonElement).click();

      expect(llamadas.map((l) => (l.cuerpo as { page: number }).page)).toEqual([0, 2]);
    });

    it('el botón Actualizar vuelve a cargar la página actual', () => {
      responder = () => of(pagina([corrida()], { number: 4 }));
      fixture.detectChanges();
      llamadas = [];

      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => /Actualizar/.test(b.textContent ?? ''))!.click();

      expect((llamadas[0].cuerpo as { page: number }).page).toBe(4);
    });

    it('sin permiso para ejecutar muestra "Solo Consulta" y no ofrece activar campañas', () => {
      comp.puedeEjecutar = false;
      responder = () => of(pagina([corrida()]));

      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.textContent).toContain('Solo Consulta');
      expect(el.textContent).not.toContain('Activar');
      expect(el.querySelector('button[aria-label="Activar campaña"]')).toBeNull();
    });
  });

  describe('campañas', () => {
    it('activar no pide confirmación, cambia la campaña, avisa con un Toast y recarga la misma página', fakeAsync(() => {
      responder = (m, r) => m === 'GET' ? of(pagina([], { number: 2 })) : of({ ok: true, status: 200 });
      comp.cargarHistorial(2);
      llamadas = [];

      comp.cambiarCampana(corrida({ scheduled: false, frequency: 'WEEKLY' }) as never);
      flushMicrotasks();

      expect(comp.confirmacion()).toBeNull();
      expect(llamadas[0]).toEqual({ metodo: 'PATCH', ruta: 'search/runs/7/schedule', cuerpo: { scheduled: true } });
      expect(llamadas[1].cuerpo).toEqual({ page: 2, size: 20 });
      expect(comp.campanaOcupada()).toBeNull();
      expect(comp.toast()?.titulo).toBe('Campaña Activada');
      expect(comp.toast()?.texto).toContain('cada semana');
      tick(6000);
    }));

    it('activar una campaña diaria dice "cada día hábil"', fakeAsync(() => {
      comp.cambiarCampana(corrida({ scheduled: false, frequency: 'DAILY' }) as never);
      flushMicrotasks();

      expect(comp.toast()?.texto).toContain('cada día hábil');
      tick(6000);
    }));

    it('desactivar pide confirmación y, si la persona acepta, desactiva', fakeAsync(() => {
      comp.cambiarCampana(corrida({ scheduled: true }) as never);
      expect(comp.confirmacion()?.titulo).toBe('¿Desactivar la Campaña?');
      comp.cerrarDialogo(true);
      flushMicrotasks();

      expect(llamadas[0]).toEqual({ metodo: 'PATCH', ruta: 'search/runs/7/schedule', cuerpo: { scheduled: false } });
      expect(comp.toast()?.titulo).toBe('Campaña Desactivada');
      tick(6000);
    }));

    it('desactivar y cancelar no cambia nada', fakeAsync(() => {
      comp.cambiarCampana(corrida({ scheduled: true }) as never);
      comp.cerrarDialogo(false);
      flushMicrotasks();

      expect(llamadas.length).toBe(0);
      expect(comp.campanaOcupada()).toBeNull();
    }));

    it('si el servicio falla, avisa en el historial y no muestra Toast', fakeAsync(() => {
      responder = () => of({ ok: false, status: 500, detail: 'Falló' });

      comp.cambiarCampana(corrida({ scheduled: false }) as never);
      flushMicrotasks();

      expect(comp.avisoHistorial()?.titulo).toBe('No se Pudo Cambiar la Campaña');
      expect(comp.avisoHistorial()?.texto).toBe('Falló');
      expect(comp.toast()).toBeNull();
    }));

    it('el botón de la fila activa la campaña', () => {
      responder = (m) => m === 'GET' ? of(pagina([corrida({ scheduled: false })])) : of({ ok: true, status: 200 });
      fixture.detectChanges();
      llamadas = [];

      ((fixture.nativeElement as HTMLElement).querySelector('button[aria-label="Activar campaña"]') as HTMLButtonElement).click();

      expect(llamadas[0].ruta).toBe('search/runs/7/schedule');
      comp.ngOnDestroy();
    });
  });

  describe('Toast', () => {
    it('aparece tras un microtask, se reemplaza y desaparece a los 6 segundos', fakeAsync(() => {
      comp.mostrarToast({ tipo: 'info', titulo: 'Uno', texto: 'a' });
      expect(comp.toast()).toBeNull();
      flushMicrotasks();
      expect(comp.toast()?.titulo).toBe('Uno');

      comp.mostrarToast({ tipo: 'warning', titulo: 'Dos', texto: 'b' });
      flushMicrotasks();
      expect(comp.toast()?.titulo).toBe('Dos');

      tick(6000);
      expect(comp.toast()).toBeNull();
    }));

    it('cerrarToast lo quita de inmediato y cancela el temporizador', fakeAsync(() => {
      comp.mostrarToast({ tipo: 'success', titulo: 'Uno', texto: 'a' });
      flushMicrotasks();

      comp.cerrarToast();

      expect(comp.toast()).toBeNull();
      tick(6000);
    }));

    it('se dibuja con el icono según el tipo y el botón cerrar funciona', fakeAsync(() => {
      comp.mostrarToast({ tipo: 'error', titulo: 'Falló', texto: 'detalle' });
      flushMicrotasks();
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.toast')?.textContent).toContain('Falló');
      expect(el.querySelector('.toast-icono')?.textContent).toBe('error');

      (el.querySelector('.toast button') as HTMLButtonElement).click();

      expect(comp.toast()).toBeNull();
    }));

    it('ngOnDestroy limpia los temporizadores pendientes', fakeAsync(() => {
      comp.mostrarToast({ tipo: 'info', titulo: 'Uno', texto: 'a' });
      flushMicrotasks();

      comp.ngOnDestroy();

      expect(() => tick(6000)).not.toThrow();
    }));
  });

  describe('vista previa', () => {
    it('sin filtros válidos no consulta a Apollo', () => {
      comp.vistaPrevia();

      expect(comp.avisoFiltros()?.titulo).toBe('Faltan Filtros');
      expect(llamadas.length).toBe(0);
      expect(comp.cargandoPrevia()).toBeFalse();
    });

    it('con un sector que no se reconoce avisa y no consulta', () => {
      comp.cargos = 'Gerente';
      comp.sectores = 'zzzzzz';

      comp.vistaPrevia();

      expect(comp.avisoFiltros()?.titulo).toBe('Revise los Sectores');
      expect(comp.avisoFiltros()?.texto).toContain('zzzzzz');
      expect(llamadas.length).toBe(0);
    });

    it('con filtros válidos manda la frase y los filtros y guarda la vista previa', () => {
      responder = () => of({ ok: true, status: 200, data: { totalEntries: 5, newInSample: 1, filters: {}, sample: [] } });
      comp.cargos = 'Gerente de TI';
      comp.frase = '  gerentes ';

      comp.vistaPrevia();

      expect(llamadas[0].ruta).toBe('search/preview');
      expect((llamadas[0].cuerpo as { naturalQuery: string }).naturalQuery).toBe('gerentes');
      expect(comp.previa()?.totalEntries).toBe(5);
      expect(comp.cargandoPrevia()).toBeFalse();
    });

    it('sin frase manda naturalQuery nulo', () => {
      comp.cargos = 'Gerente de TI';

      comp.vistaPrevia();

      expect((llamadas[0].cuerpo as { naturalQuery: unknown }).naturalQuery).toBeNull();
    });

    it('si Apollo falla avisa y no deja vista previa', () => {
      responder = () => of({ ok: false, status: 503, messageKey: 'lblExternalServiceError' });
      comp.cargos = 'Gerente de TI';

      comp.vistaPrevia();

      expect(comp.avisoFiltros()?.titulo).toBe('No se Pudo Consultar Apollo');
      expect(comp.avisoFiltros()?.texto).toContain('servicio externo');
      expect(comp.previa()).toBeNull();
    });

    it('la plantilla dibuja la muestra con sus etiquetas', () => {
      comp.previa.set({ totalEntries: 1234, newInSample: 1, filters: {} as never, sample: [
        { firstName: 'Ana', lastNameObfuscated: 'Pé***z', title: 'Gerente', organizationName: 'Acme', hasEmail: true, alreadySeen: false },
        { firstName: null, lastNameObfuscated: null, title: null, organizationName: null, hasEmail: false, alreadySeen: true },
      ] });

      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.textContent).toContain('Personas en Apollo');
      expect(el.textContent).toContain('Ana Pé***z');
      expect(el.textContent).toContain('Ya Vista');
      expect(el.textContent).toContain('Nueva');
    });

    it('una muestra vacía dice "Sin Resultados"; con la muestra sin nuevas usa el estilo medio', () => {
      comp.previa.set({ totalEntries: 0, newInSample: 0, filters: {} as never, sample: [] });
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Sin Resultados');

      comp.previa.set({ totalEntries: 3, newInSample: 0, filters: {} as never, sample: [
        { firstName: 'A', lastNameObfuscated: 'B', title: 'C', organizationName: 'D', hasEmail: true, alreadySeen: true }] });
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('.kpi.medio')).not.toBeNull();
    });

    it('mientras consulta muestra el esqueleto', () => {
      comp.cargandoPrevia.set(true);

      fixture.detectChanges();

      expect((fixture.nativeElement as HTMLElement).querySelector('.skeleton')).not.toBeNull();
    });
  });

  describe('ejecutar la búsqueda', () => {
    beforeEach(() => { comp.cargos = 'Gerente de TI'; });

    it('sin filtros válidos no pide confirmación', fakeAsync(() => {
      comp.cargos = '';

      comp.ejecutar();
      flushMicrotasks();

      expect(comp.confirmacion()).toBeNull();
      expect(comp.avisoFiltros()?.titulo).toBe('Faltan Filtros');
    }));

    it('si la persona cancela no se ejecuta', fakeAsync(() => {
      comp.ejecutar();
      comp.cerrarDialogo(false);
      flushMicrotasks();

      expect(llamadas.length).toBe(0);
      expect(comp.ejecutando()).toBeFalse();
    }));

    it('la confirmación de una campaña semanal lo dice', fakeAsync(() => {
      comp.frecuencia = 'WEEKLY';

      comp.ejecutar();

      expect(comp.confirmacion()?.titulo).toBe('¿Ejecutar y Crear la Campaña?');
      expect(comp.confirmacion()?.texto).toContain('una vez por semana');
      comp.cerrarDialogo(false);
      flushMicrotasks();
    }));

    it('la confirmación de una campaña diaria dice "cada día hábil"', fakeAsync(() => {
      comp.frecuencia = 'DAILY';

      comp.ejecutar();

      expect(comp.confirmacion()?.texto).toContain('cada día hábil');
      comp.cerrarDialogo(false);
      flushMicrotasks();
    }));

    it('al confirmar manda la búsqueda con su campaña y deja la tarjeta de avance', fakeAsync(() => {
      responder = (m, r) => r === 'search/run' ? of({ ok: true, status: 200, data: corrida({ statusCode: '3' }) } as Resp) : of(pagina([]));
      comp.frecuencia = 'DAILY';
      comp.frase = 'gerentes';

      comp.ejecutar();
      comp.cerrarDialogo(true);
      flushMicrotasks();

      const run = llamadas.find((l) => l.ruta === 'search/run')!;
      expect(run.cuerpo).toEqual(jasmine.objectContaining({ naturalQuery: 'gerentes', scheduled: true, frequency: 'DAILY' }));
      expect(comp.ejecucion()?.id).toBe(7);
      expect(comp.ejecutando()).toBeFalse();
    }));

    it('sin campaña manda scheduled falso y frecuencia nula', fakeAsync(() => {
      comp.ejecutar();
      comp.cerrarDialogo(true);
      flushMicrotasks();

      const run = llamadas.find((l) => l.ruta === 'search/run')!;
      expect(run.cuerpo).toEqual(jasmine.objectContaining({ naturalQuery: null, scheduled: false, frequency: null }));
    }));

    it('si el servicio falla avisa y no deja avance', fakeAsync(() => {
      responder = (m, r) => r === 'search/run' ? of({ ok: false, status: 400, messageKey: 'lblCreditLimit' }) : of(pagina([]));

      comp.ejecutar();
      comp.cerrarDialogo(true);
      flushMicrotasks();

      expect(comp.avisoFiltros()?.titulo).toBe('No se Pudo Ejecutar');
      expect(comp.avisoFiltros()?.texto).toContain('tope de créditos');
      expect(comp.ejecucion()).toBeNull();
      expect(comp.ejecutando()).toBeFalse();
    }));

    it('una búsqueda en curso se consulta cada 2 segundos hasta que termina', fakeAsync(() => {
      let consultas = 0;
      responder = (m, r) => {
        if (r === 'search/run') { return of({ ok: true, status: 200, data: corrida({ statusCode: '1' }) } as Resp); }
        if (r === 'search/runs/7') { consultas++; return of({ ok: true, status: 200, data: corrida({ statusCode: consultas < 2 ? '2' : '3' }) } as Resp); }
        return of(pagina([]));
      };

      comp.ejecutar();
      comp.cerrarDialogo(true);
      flushMicrotasks();
      expect(comp.enCurso(comp.ejecucion()!)).toBeTrue();

      tick(1999);
      expect(consultas).toBe(0);
      tick(1);
      expect(consultas).toBe(1);
      expect(comp.ejecucion()?.statusCode).toBe('2');
      tick(2000);
      expect(consultas).toBe(2);
      expect(comp.ejecucion()?.statusCode).toBe('3');
      tick(10000);
      expect(consultas).toBe(2);
    }));

    it('si la consulta del avance falla, el seguimiento se detiene', fakeAsync(() => {
      let consultas = 0;
      responder = (m, r) => {
        if (r === 'search/run') { return of({ ok: true, status: 200, data: corrida({ statusCode: '1' }) } as Resp); }
        if (r === 'search/runs/7') { consultas++; return of({ ok: false, status: 500 }); }
        return of(pagina([]));
      };

      comp.ejecutar();
      comp.cerrarDialogo(true);
      flushMicrotasks();
      tick(2000);
      tick(10000);

      expect(consultas).toBe(1);
      expect(comp.ejecucion()?.statusCode).toBe('1');
    }));

    it('la tarjeta de avance dibuja los conteos, el aviso de búsqueda en curso y, al terminar, los botones', () => {
      comp.ejecucion.set(corrida({ statusCode: '2' }) as never);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.textContent).toContain('Búsqueda #7');
      expect(el.textContent).toContain('Buscando');

      comp.ejecucion.set(corrida({ results: { PENDIENTE: 4, CREADO: 2, DESCARTADO_PM: 1, DESCARTADO_IA: 2 } }) as never);
      fixture.detectChanges();
      expect(el.textContent).toContain('Elegir a Quién Desbloquear (4)');
      expect(el.textContent).toContain('Ir a Correos por Aprobar');
      expect(comp.descartadas(comp.ejecucion()!)).toBe(3);
    });

    it('el botón "Ir a Correos por Aprobar" emite el evento', () => {
      spyOn(comp.irABandeja, 'emit');
      comp.ejecucion.set(corrida({ results: { CREADO: 2 } }) as never);
      fixture.detectChanges();

      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => /Ir a Correos por Aprobar/.test(b.textContent ?? ''))!.click();

      expect(comp.irABandeja.emit).toHaveBeenCalled();
    });

    it('una búsqueda fallida o con observaciones muestra su detalle', () => {
      comp.ejecucion.set(corrida({ statusCode: '4', errorDetail: 'Apollo rechazó' }) as never);
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('La Búsqueda Falló');

      comp.ejecucion.set(corrida({ statusCode: '3', errorDetail: 'Se llegó al tope' }) as never);
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Terminó con Observaciones');
    });

    it('seguir de nuevo cancela el temporizador anterior', fakeAsync(() => {
      let consultas = 0;
      responder = (m, r) => {
        if (r === 'search/run') { return of({ ok: true, status: 200, data: corrida({ statusCode: '1' }) } as Resp); }
        if (r === 'search/runs/7') { consultas++; return of({ ok: true, status: 200, data: corrida({ statusCode: '3' }) } as Resp); }
        return of(pagina([]));
      };

      for (let i = 0; i < 2; i++) {
        comp.ejecutar();
        comp.cerrarDialogo(true);
        flushMicrotasks();
      }
      tick(2000);

      expect(consultas).toBe(1);
    }));
  });

  describe('funciones de la corrida', () => {
    it('enCurso es verdadero solo para pendiente y en curso', () => {
      expect(comp.enCurso(corrida({ statusCode: '1' }) as never)).toBeTrue();
      expect(comp.enCurso(corrida({ statusCode: '2' }) as never)).toBeTrue();
      expect(comp.enCurso(corrida({ statusCode: '3' }) as never)).toBeFalse();
      expect(comp.enCurso(corrida({ statusCode: '4' }) as never)).toBeFalse();
    });

    it('resultado devuelve 0 si no hay resultados o falta la clave', () => {
      expect(comp.resultado(corrida() as never, 'CREADO')).toBe(0);
      expect(comp.resultado(corrida({ results: { CREADO: 5 } }) as never, 'CREADO')).toBe(5);
      expect(comp.resultado(corrida({ results: { CREADO: 5 } }) as never, 'EXCLUIDO')).toBe(0);
    });

    it('filtrosDe lee el JSON y devuelve nulo si no hay o está dañado', () => {
      expect(comp.filtrosDe(corrida({ filtersJson: '{"personTitles":["CEO"]}' }) as never)?.personTitles).toEqual(['CEO']);
      expect(comp.filtrosDe(corrida({ filtersJson: null }) as never)).toBeNull();
      expect(comp.filtrosDe(corrida({ filtersJson: '{roto' }) as never)).toBeNull();
    });

    it('sectoresDe traduce los sectores de Apollo al español', () => {
      const r = corrida({ filtersJson: '{"organizationIndustries":["maritime","algo raro"]}' });

      expect(comp.sectoresDe(r as never)).toEqual(['Marítimo y Puertos', 'algo raro']);
      expect(comp.sectoresDe(corrida() as never)).toEqual([]);
    });
  });

  describe('drawer de personas', () => {
    it('verResultados abre el modal, limpia el estado y carga las personas', () => {
      responder = (m, r) => r === 'search/runs/7/results' ? of({ ok: true, status: 200, data: [fila()] }) : of(pagina([]));
      comp.filtroPersonas = 'algo';

      comp.verResultados(corrida() as never);

      expect(comp.drawerRef.nativeElement.showModal).toHaveBeenCalled();
      expect(comp.runDrawer()?.id).toBe(7);
      expect(comp.filtroPersonas).toBe('');
      expect(comp.filasDrawer()?.length).toBe(1);
      expect(comp.errorDrawer()).toBeNull();
    });

    it('si la carga falla queda el error del drawer', () => {
      responder = (m, r) => r === 'search/runs/7/results' ? of({ ok: false, status: 0 }) : of(pagina([]));

      comp.verResultados(corrida() as never);

      expect(comp.errorDrawer()).toContain('No hay conexión');
      expect(comp.filasDrawer()).toBeNull();
    });

    it('una respuesta ok sin datos deja la lista vacía', () => {
      responder = (m, r) => r === 'search/runs/7/results' ? of({ ok: true, status: 200 }) : of(pagina([]));

      comp.verResultados(corrida() as never);

      expect(comp.filasDrawer()).toEqual([]);
    });

    it('cerrarDrawer cierra el modal', () => {
      comp.cerrarDrawer();

      expect(comp.drawerRef.nativeElement.close).toHaveBeenCalled();
    });

    it('irAPorAprobar cierra el drawer y emite el evento', () => {
      spyOn(comp.irABandeja, 'emit');

      comp.irAPorAprobar();

      expect(comp.drawerRef.nativeElement.close).toHaveBeenCalled();
      expect(comp.irABandeja.emit).toHaveBeenCalled();
    });

    it('conteo suma las personas de los resultados pedidos', () => {
      comp.filasDrawer.set([fila({ id: 1 }), fila({ id: 2, result: 'CREADO' }), fila({ id: 3, result: 'DESCARTADO_PM' }),
        fila({ id: 4, result: 'DESCARTADO_IA' })] as never);

      expect(comp.conteo('PENDIENTE')).toBe(1);
      expect(comp.conteo('DESCARTADO_PM', 'DESCARTADO_IA')).toBe(2);
      expect(comp.conteo('SIN_CORREO')).toBe(0);
    });

    it('el filtro de personas busca por empresa, nombre o cargo sin importar tildes ni mayúsculas', () => {
      comp.filasDrawer.set([fila({ id: 1 }), fila({ id: 2, firstName: 'Luis', lastName: 'Gómez', title: 'Contador', organizationName: 'Acme' }),
        fila({ id: 3, firstName: null, lastName: null, title: null, organizationName: null })] as never);

      comp.filtroPersonas = '';
      expect(comp.personasVisibles().length).toBe(3);
      comp.filtroPersonas = 'SANITAS';
      expect(comp.personasVisibles().map((f) => f.id)).toEqual([1]);
      comp.filtroPersonas = 'contador';
      expect(comp.personasVisibles().map((f) => f.id)).toEqual([2]);
      comp.filtroPersonas = 'pe';
      expect(comp.personasVisibles().map((f) => f.id)).toEqual([1]);
    });

    it('limpiarFiltroPersonas borra lo escrito', () => {
      comp.filtroPersonas = 'algo';

      comp.limpiarFiltroPersonas();

      expect(comp.filtroPersonas).toBe('');
    });

    it('resaltar parte el texto en tres pedazos cuando coincide', () => {
      comp.filtroPersonas = 'sani';

      expect(comp.resaltar('Clínica Sanitas')).toEqual([
        { texto: 'Clínica ', marcado: false }, { texto: 'Sani', marcado: true }, { texto: 'tas', marcado: false }]);
    });

    it('resaltar no marca nada sin filtro, sin coincidencia o con texto vacío', () => {
      comp.filtroPersonas = '';
      expect(comp.resaltar('Acme')).toEqual([{ texto: 'Acme', marcado: false }]);
      comp.filtroPersonas = 'zzz';
      expect(comp.resaltar('Acme')).toEqual([{ texto: 'Acme', marcado: false }]);
      expect(comp.resaltar(null)).toEqual([{ texto: '', marcado: false }]);
      expect(comp.resaltar(undefined)).toEqual([{ texto: '', marcado: false }]);
    });

    it('resaltar no marca si el texto tiene espacios repetidos (cambia el largo)', () => {
      comp.filtroPersonas = 'ana';

      expect(comp.resaltar('Ana   Pérez')).toEqual([{ texto: 'Ana   Pérez', marcado: false }]);
    });

    it('nombre une nombre y apellido y omite lo que falta', () => {
      expect(comp.nombre(fila() as never)).toBe('Ana Pé***z');
      expect(comp.nombre(fila({ lastName: null }) as never)).toBe('Ana');
      expect(comp.nombre(fila({ firstName: null, lastName: null }) as never)).toBe('');
    });

    it('la plantilla dibuja las personas, sus estados y las acciones por estado', () => {
      comp.runDrawer.set(corrida({ filtersJson: JSON.stringify({ personTitles: ['CEO'], organizationLocations: ['Bogota, Colombia'],
        organizationIndustries: ['maritime'] }) }) as never);
      comp.filasDrawer.set([
        fila({ id: 1, hasEmail: false }),
        fila({ id: 2, result: 'CREADO', firstName: 'Luis' }),
        fila({ id: 3, result: 'SIN_CORREO', firstName: 'Eva' }),
        fila({ id: 4, result: 'EXCLUIDO', firstName: null, lastName: null, title: null, organizationName: null }),
        fila({ id: 5, result: 'OTRO_ESTADO', firstName: 'Zoe' }),
      ] as never);

      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('td[title="Apollo indica que no tiene correo"]')?.textContent).toContain('No tiene');
      expect(el.textContent).toContain('Desbloquear');
      expect(el.textContent).toContain('Contacto con Borrador');
      expect(el.textContent).toContain('Sin Correo');
      expect(el.textContent).toContain('No se guardan datos de quien no se contacta');
      expect(el.textContent).toContain('OTRO_ESTADO');
      expect(el.textContent).toContain('Marítimo y Puertos');
      expect(el.textContent).toContain('sin contacto');
    });

    it('la plantilla del drawer resalta lo filtrado y ofrece limpiar si nada coincide', () => {
      comp.runDrawer.set(corrida() as never);
      comp.filasDrawer.set([fila()] as never);
      comp.filtroPersonas = 'sanitas';
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('mark')?.textContent).toBe('Sanitas');

      comp.filtroPersonas = 'zzzz';
      fixture.detectChanges();
      expect(el.textContent).toContain('Ninguna persona coincide con "zzzz"');
      Array.from(el.querySelectorAll('button')).find((b) => /Limpiar Filtros/.test(b.textContent ?? ''))!.click();
      expect(comp.filtroPersonas).toBe('');
    });

    it('sin personas muestra "Sin Personas Nuevas"; con error muestra la alerta; cargando muestra el esqueleto', () => {
      comp.runDrawer.set(corrida() as never);
      comp.filasDrawer.set([]);
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Sin Personas Nuevas');

      comp.errorDrawer.set('Se cayó');
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('No se Pudo Cargar');

      comp.errorDrawer.set(null);
      comp.filasDrawer.set(null);
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelectorAll('.skeleton').length).toBeGreaterThan(0);
    });

    it('un aviso del drawer se muestra con su título', () => {
      comp.runDrawer.set(corrida() as never);
      comp.filasDrawer.set([fila()] as never);
      comp.avisoDrawer.set({ tipo: 'error', titulo: 'No se Pudo', texto: 'Falló' });

      fixture.detectChanges();

      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Falló');
    });

    it('los botones de la fila desbloquean y descartan', () => {
      comp.runDrawer.set(corrida() as never);
      comp.filasDrawer.set([fila({ id: 9 })] as never);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;

      // El de la fila (el de arriba es "Desbloquear Seleccionadas").
      (el.querySelector('tbody button[title^="Conseguir el correo"]') as HTMLButtonElement).click();
      (el.querySelector('button[aria-label="Descartar"]') as HTMLButtonElement).click();

      expect(rutas()).toContain('POST search/candidates/9/unlock');
      expect(rutas()).toContain('POST search/candidates/9/discard');
    });

    it('sin permiso para ejecutar no se ofrece desbloquear', () => {
      comp.puedeEjecutar = false;
      comp.runDrawer.set(corrida() as never);
      comp.filasDrawer.set([fila()] as never);

      fixture.detectChanges();

      expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Desbloquear');
    });

    it('el botón de una persona desbloqueada lleva a Correos por Aprobar', () => {
      spyOn(comp.irABandeja, 'emit');
      comp.runDrawer.set(corrida() as never);
      comp.filasDrawer.set([fila({ result: 'CREADO' })] as never);
      fixture.detectChanges();

      ((fixture.nativeElement as HTMLElement).querySelector('.tabla-personas button[aria-label="Ir a Correos por Aprobar"]') as HTMLButtonElement).click();

      expect(comp.irABandeja.emit).toHaveBeenCalled();
    });
  });

  describe('desbloquear y descartar', () => {
    const preparar = (resUnlock: Resp, runActualizado: Resp = { ok: true, status: 200, data: corrida({ newCount: 99 }) }) => {
      responder = (m, r) => {
        if (r.endsWith('/unlock') || r.endsWith('/discard')) { return of(resUnlock); }
        if (r === 'search/runs/7') { return of(runActualizado); }
        if (r === 'search/runs/7/results') { return of({ ok: true, status: 200, data: [] }); }
        return of(pagina([]));
      };
      comp.runDrawer.set(corrida() as never);
    };

    it('sin drawer abierto no hace nada', () => {
      comp.decidir(fila() as never, 'unlock');

      expect(llamadas.length).toBe(0);
    });

    it('si hay otra persona en proceso no hace nada', () => {
      comp.runDrawer.set(corrida() as never);
      comp.personaOcupada.set(3);

      comp.decidir(fila() as never, 'unlock');

      expect(llamadas.length).toBe(0);
    });

    it('desbloquear con éxito y borrador avisa con Toast de éxito y refresca todo', fakeAsync(() => {
      preparar({ ok: true, status: 200, data: { id: 1, result: 'CREADO', pmLeafletContactId: 5, drafted: true, message: 'Listo' } });
      comp.ejecucion.set(corrida() as never);

      comp.decidir(fila() as never, 'unlock');
      flushMicrotasks();

      expect(comp.toast()).toEqual({ tipo: 'success', titulo: 'Persona Desbloqueada', texto: 'Listo' });
      expect(rutas()).toEqual(['POST search/candidates/1/unlock', 'GET search/runs/7/results', 'GET search/runs/7', 'GET search/runs']);
      expect(comp.runDrawer()?.newCount).toBe(99);
      expect(comp.ejecucion()?.newCount).toBe(99);
      expect(comp.personaOcupada()).toBeNull();
      tick(6000);
    }));

    it('desbloquear con contacto pero sin borrador avisa con advertencia', fakeAsync(() => {
      preparar({ ok: true, status: 200, data: { id: 1, result: 'CREADO', pmLeafletContactId: 5, drafted: false, message: 'Sin borrador' } });

      comp.decidir(fila() as never, 'unlock');
      flushMicrotasks();

      expect(comp.toast()?.tipo).toBe('warning');
      expect(comp.toast()?.titulo).toBe('Persona Desbloqueada');
      tick(6000);
    }));

    it('desbloquear sin lograr el contacto dice "Sin Contacto"', fakeAsync(() => {
      preparar({ ok: true, status: 200, data: { id: 1, result: 'SIN_CORREO', pmLeafletContactId: null, drafted: false, message: 'No hay correo' } });

      comp.decidir(fila() as never, 'unlock');
      flushMicrotasks();

      expect(comp.toast()).toEqual({ tipo: 'warning', titulo: 'Sin Contacto', texto: 'No hay correo' });
      tick(6000);
    }));

    it('descartar no muestra Toast pero sí refresca', fakeAsync(() => {
      preparar({ ok: true, status: 200, data: null });

      comp.decidir(fila() as never, 'discard');
      flushMicrotasks();

      expect(comp.toast()).toBeNull();
      expect(rutas()[0]).toBe('POST search/candidates/1/discard');
      expect(rutas().length).toBe(4);
    }));

    it('si el servicio falla muestra el aviso en el drawer y no refresca', () => {
      preparar({ ok: false, status: 409, messageKey: 'lblContactSuppressed' });

      comp.decidir(fila() as never, 'unlock');

      expect(comp.avisoDrawer()?.titulo).toBe('No se Pudo');
      expect(comp.avisoDrawer()?.texto).toContain('no recibir más correos');
      expect(comp.personaOcupada()).toBeNull();
      expect(llamadas.length).toBe(1);
    });

    it('si la corrida actualizada no llega, el drawer queda como estaba', () => {
      preparar({ ok: true, status: 200, data: null }, { ok: false, status: 500 });

      comp.decidir(fila() as never, 'discard');

      expect(comp.runDrawer()?.newCount).toBe(100);
    });

    it('si la ejecución de la tarjeta es otra, no se toca', () => {
      preparar({ ok: true, status: 200, data: null });
      comp.ejecucion.set(corrida({ id: 50 }) as never);

      comp.decidir(fila() as never, 'discard');

      expect(comp.ejecucion()?.id).toBe(50);
    });
  });

  describe('diálogo de confirmación', () => {
    it('alCancelarDialogo evita el cierre por defecto y responde que no', fakeAsync(() => {
      comp.cargos = 'Gerente de TI';
      let resultado: unknown;
      comp.ejecutar().then(() => { resultado = 'fin'; });
      const evento = new Event('cancel', { cancelable: true });

      comp.alCancelarDialogo(evento);
      flushMicrotasks();

      expect(evento.defaultPrevented).toBeTrue();
      expect(resultado).toBe('fin');
      expect(llamadas.length).toBe(0);
    }));

    it('cerrarDialogo sin una pregunta pendiente no falla', () => {
      expect(() => comp.cerrarDialogo(true)).not.toThrow();
    });

    it('la plantilla del diálogo muestra el título y sus botones', fakeAsync(() => {
      comp.cargos = 'Gerente de TI';
      comp.ejecutar();
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.dialogo')?.textContent).toContain('¿Ejecutar la Búsqueda?');
      Array.from(el.querySelectorAll('.dialogo button')).find((b) => /Cancelar/.test(b.textContent ?? ''))!.dispatchEvent(new Event('click'));
      flushMicrotasks();
      expect(comp.ejecutando()).toBeFalse();
    }));
  });

  describe('chat en la plantilla', () => {
    it('con mensajes y la IA escribiendo dibuja las burbujas', () => {
      comp.mensajes.set([{ de: 'usuario', texto: 'Hola' }, { de: 'ia', texto: 'Falló', error: true }]);
      comp.interpretando.set(true);

      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelectorAll('.burbuja').length).toBe(3);
      expect(el.querySelector('.burbuja.error')?.textContent).toBe('Falló');
      expect(el.querySelector('.escribiendo')).not.toBeNull();
    });

    it('una sugerencia llena el texto y envía el chat', () => {
      spyOn(comp, 'enviarChat').and.resolveTo();
      fixture.detectChanges();

      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.chat-sugerencia')!.click();

      expect(comp.chatTexto).toBe(comp.sugerencias[0]);
      expect(comp.enviarChat).toHaveBeenCalled();
    });

    it('el botón Ejecutar Búsqueda de los filtros ejecuta', () => {
      spyOn(comp, 'ejecutar').and.resolveTo();
      fixture.detectChanges();

      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => /Ejecutar búsqueda/i.test(b.textContent ?? ''))!.click();

      expect(comp.ejecutar).toHaveBeenCalled();
    });
  });
});
