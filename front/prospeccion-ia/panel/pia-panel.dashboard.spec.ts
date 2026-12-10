import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { CreditSummary, Dashboard, SearchRun } from '../prospeccion-ia.models';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { hoyColombia } from '../prospeccion-ia.textos';
import { PiaPanelComponent } from './pia-panel.component';

type Resp = { ok: boolean; status: number; data?: unknown; messageKey?: string; detail?: string };

function dashboard(extra: Partial<Dashboard['funnel']> = {}): Dashboard {
  return { from: '2026-12-01', to: '2026-12-07', searchRunId: null, searchRuns: 3,
    funnel: { processed: 200, qualified: 100, contacts: 50, drafted: 40, approved: 20, sent: 10, replied: 5, handedOff: 2, ...extra },
    outcomes: { discardedByAi: 0, withoutEmail: 0, excluded: 0, draftsToReview: 0, draftsDiscarded: 0, draftsExpired: 0, queued: 0, failed: 0,
      cancelled: 0, bounced: 1, unsubscribed: 2, opened: 0 },
    rates: { qualification: 50, approval: 50, reply: 50, bounce: 10, unsubscribe: 2 },
    pending: { draftsToReview: 0, queued: 0, nextScheduled: null, activeCampaigns: 0, lastRun: null } };
}

function corrida(id: number, extra: Partial<SearchRun> = {}): SearchRun {
  return { id, naturalQuery: 'gerentes', filtersJson: null, statusCode: '3', status: null, errorDetail: null, foundCount: 1, newCount: 1,
    qualifiedCount: 0, scheduled: false, frequency: null, parentSearchRunId: null, createdDate: null, results: null, ...extra };
}

function credito(extra: Partial<CreditSummary> = {}): CreditSummary {
  return { provider: 'APOLLO', period: '2026-12', credits: 10, monthlyBudget: 100, percentUsed: 10, perSearchRunLimit: 50, costUsd: null,
    providerRemaining: null, providerNote: null, status: 'OK', ...extra };
}

/** Panel completo: filtros, campañas, embudo, tooltip y el Resumen Semanal con su plantilla. */
describe('PiaPanelComponent (panel, embudo y resumen semanal)', () => {
  let llamadas: { ruta: string; params?: Record<string, unknown> }[];
  let respuestas: Record<string, Resp>;

  const crear = () => {
    const fixture = TestBed.createComponent(PiaPanelComponent);
    return { fixture, comp: fixture.componentInstance };
  };

  beforeEach(() => {
    llamadas = [];
    respuestas = {
      dashboard: { ok: true, status: 200, data: dashboard() },
      credits: { ok: true, status: 200, data: [credito()] },
      'search/runs': { ok: true, status: 200, data: { content: [corrida(1), corrida(2, { parentSearchRunId: 1 })] } },
    };
    const api = {
      get: (ruta: string, params?: Record<string, unknown>) => { llamadas.push({ ruta, params }); return of(respuestas[ruta] ?? { ok: false, status: 500 }); },
      post: () => of({ ok: true, status: 200, data: { sentTo: [], failed: [] } }),
    };
    TestBed.configureTestingModule({ imports: [PiaPanelComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
  });

  describe('panel (filtros, campañas y embudo)', () => {
    it('al abrir pone el mes en curso, carga las campañas (sin las automáticas), el panel y los créditos', () => {
      const { comp } = crear();

      comp.ngOnInit();

      const hoy = hoyColombia();
      expect(comp.desde).toBe(`${hoy.slice(0, 8)}01`);
      expect(comp.hasta).toBe(hoy);
      expect(comp.campana).toBe('');
      expect(comp.campanas().map((c) => c.id)).toEqual([1]);
      expect(comp.datos()?.funnel.processed).toBe(200);
      expect(comp.creditos()?.length).toBe(1);
      expect(comp.cargando()).toBeFalse();
      expect(llamadas.find((l) => l.ruta === 'search/runs')?.params).toEqual({ page: 0, size: 100 });
    });

    it('si las campañas no cargan o vienen sin contenido, la lista queda vacía', () => {
      respuestas['search/runs'] = { ok: false, status: 500 };
      const { comp } = crear();
      comp.cargarCampanas();
      expect(comp.campanas()).toEqual([]);

      respuestas['search/runs'] = { ok: true, status: 200, data: {} };
      comp.cargarCampanas();
      expect(comp.campanas()).toEqual([]);
    });

    it('si la fecha final es anterior a la inicial avisa y no consulta', () => {
      const { comp } = crear();
      comp.desde = '2026-12-10';
      comp.hasta = '2026-12-01';

      comp.buscar();

      expect(comp.error()).toBe('La fecha final es anterior a la inicial.');
      expect(llamadas.length).toBe(0);
      expect(comp.cargando()).toBeFalse();
    });

    it('buscar manda el rango y la campaña elegida', () => {
      const { comp } = crear();
      comp.desde = '2026-12-01';
      comp.hasta = '2026-12-05';
      comp.campana = '7';

      comp.buscar();

      expect(llamadas.find((l) => l.ruta === 'dashboard')?.params).toEqual({ from: '2026-12-01', to: '2026-12-05', searchRunId: '7' });
    });

    it('si el panel falla, borra los datos y deja el error', () => {
      const { comp } = crear();
      comp.datos.set(dashboard());
      respuestas['dashboard'] = { ok: false, status: 0 };
      comp.desde = '';
      comp.hasta = '';

      comp.buscar();

      expect(comp.datos()).toBeNull();
      expect(comp.error()).toContain('No hay conexión');
    });

    it('limpiar vuelve al mes en curso y consulta', () => {
      const { comp } = crear();
      comp.desde = '2020-01-01';
      comp.campana = '4';

      comp.limpiar();

      expect(comp.desde.endsWith('-01')).toBeTrue();
      expect(comp.campana).toBe('');
      expect(llamadas.some((l) => l.ruta === 'dashboard')).toBeTrue();
    });

    it('el embudo calcula valor, ancho y conversión de cada paso', () => {
      const { comp } = crear();
      comp.datos.set(dashboard());

      const pasos = comp.pasos();

      expect(pasos.length).toBe(8);
      expect(pasos[0]).toEqual(jasmine.objectContaining({ nombre: 'Personas Nuevas', valor: 200, ancho: 100, conversion: '', detalle: 'Base del embudo' }));
      expect(pasos[1].conversion).toBe('50 %');
      expect(pasos[1].detalle).toBe('50 % del paso anterior');
      expect(pasos[1].ancho).toBe(50);
    });

    it('un paso sin base en el anterior lo dice y uno en cero no tiene ancho', () => {
      const { comp } = crear();
      comp.datos.set(dashboard({ qualified: 0, contacts: 5, drafted: 0 }));

      const pasos = comp.pasos();

      expect(pasos[2].detalle).toBe('Sin base en el paso anterior');
      expect(pasos[3].ancho).toBe(0);
    });

    it('sin datos no hay pasos, y un valor muy pequeño tiene al menos 0,6 % de ancho', () => {
      const { comp } = crear();
      expect(comp.pasos()).toEqual([]);

      comp.datos.set(dashboard({ processed: 100000, qualified: 1 }));
      expect(comp.pasos()[1].ancho).toBe(0.6);
    });

    it('textoCampana muestra el número, la búsqueda, si es campaña y recorta lo muy largo', () => {
      const { comp } = crear();

      expect(comp.textoCampana(corrida(3))).toBe('#3 · gerentes');
      expect(comp.textoCampana(corrida(3, { naturalQuery: null, scheduled: true }))).toBe('#3 · (Solo filtros) · Campaña');
      const largo = comp.textoCampana(corrida(3, { naturalQuery: 'x'.repeat(200) }));
      expect(largo.length).toBe(70);
      expect(largo.endsWith('…')).toBeTrue();
    });

    it('estadoBusqueda traduce el código y deja el desconocido', () => {
      const { comp } = crear();

      expect(comp.estadoBusqueda('3')).toBe('Terminada');
      expect(comp.estadoBusqueda('9')).toBe('9');
    });

    it('el tooltip con el mouse se ubica junto al puntero y se oculta', () => {
      const { comp } = crear();
      comp.datos.set(dashboard());
      const paso = comp.pasos()[1];

      comp.mostrarTooltip(new MouseEvent('mousemove', { clientX: 500, clientY: 300 }), paso);

      expect(comp.tooltip()).toEqual({ x: 360, y: 212, titulo: 'Calificadas por la IA', lineas: ['100', '50 % del paso anterior', paso.ayuda] });
      comp.ocultarTooltip();
      expect(comp.tooltip()).toBeNull();
    });

    it('el tooltip no se sale por arriba ni por la izquierda de la pantalla', () => {
      const { comp } = crear();
      comp.datos.set(dashboard());

      comp.mostrarTooltip(new MouseEvent('mousemove', { clientX: 10, clientY: 10 }), comp.pasos()[0]);

      expect(comp.tooltip()?.x).toBe(8);
      expect(comp.tooltip()?.y).toBe(8);
    });

    it('el tooltip con el teclado se ubica sobre el elemento enfocado', () => {
      const { comp } = crear();
      comp.datos.set(dashboard());
      const objetivo = document.createElement('div');
      spyOn(objetivo, 'getBoundingClientRect').and.returnValue({ left: 400, top: 300, width: 100, height: 10 } as DOMRect);
      const evento = new FocusEvent('focus');
      Object.defineProperty(evento, 'target', { value: objetivo });

      comp.mostrarTooltip(evento, comp.pasos()[0]);

      expect(comp.tooltip()?.x).toBe(310);
      expect(comp.tooltip()?.y).toBe(212);
    });
  });

  describe('Resumen Semanal', () => {
    const inicio = () => {
      const r = crear();
      r.comp.soloResumen = true;
      return r;
    };

    it('buscarSemana consulta el rango y guarda el resumen', () => {
      const { comp } = inicio();
      comp.mesSemana = comp.mesesSemana[0].valor;
      comp.numeroSemana = 1;

      comp.buscarSemana();

      expect(comp.resumenSemana()?.searchRuns).toBe(3);
      expect(comp.errorSemana()).toBeNull();
      expect(comp.rangoSemana()?.desde).toBe(`${comp.mesSemana}-01`);
    });

    it('una semana que todavía no empieza avisa y no consulta', () => {
      const { comp } = inicio();
      comp.mesSemana = '2999-01';
      comp.numeroSemana = 3;

      comp.buscarSemana();

      expect(comp.errorSemana()).toBe('Esa semana todavía no ha empezado.');
      expect(llamadas.length).toBe(0);
    });

    it('si el resumen falla, deja el error y sin datos', () => {
      respuestas['dashboard'] = { ok: false, status: 500, detail: 'Falló el servicio' };
      const { comp } = inicio();
      comp.mesSemana = comp.mesesSemana[0].valor;
      comp.numeroSemana = 1;

      comp.buscarSemana();

      expect(comp.resumenSemana()).toBeNull();
      expect(comp.errorSemana()).toBe('Falló el servicio');
    });

    it('una respuesta ok sin datos también es error', () => {
      respuestas['dashboard'] = { ok: true, status: 200 };
      const { comp } = inicio();
      comp.mesSemana = comp.mesesSemana[0].valor;
      comp.numeroSemana = 1;

      comp.buscarSemana();

      expect(comp.errorSemana()).toBeTruthy();
    });

    it('si cambia de semana mientras carga, ignora la respuesta vieja', () => {
      const pendientes: Subject<Resp>[] = [];
      const api = { get: () => { const s = new Subject<Resp>(); pendientes.push(s); return s; } };
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ imports: [PiaPanelComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
      const { comp } = crear();
      comp.mesSemana = comp.mesesSemana[0].valor;
      comp.numeroSemana = 1;

      comp.buscarSemana();
      comp.buscarSemana();
      pendientes[0].next({ ok: true, status: 200, data: dashboard({ processed: 1 }) });
      expect(comp.resumenSemana()).toBeNull();
      pendientes[1].next({ ok: true, status: 200, data: dashboard({ processed: 2 }) });

      expect(comp.resumenSemana()?.funnel.processed).toBe(2);
    });

    it('la semana en curso va hasta hoy y lo dice', () => {
      const { comp } = inicio();
      comp.limpiarSemana();

      expect(comp.esSemanaEnCurso()).toBeTrue();
      expect(comp.rangoSemana()?.hasta).toBe(hoyColombia());
    });

    it('esSemanaEnCurso es falso sin rango', () => {
      const { comp } = inicio();

      expect(comp.esSemanaEnCurso()).toBeFalse();
    });

    it('alCambiarMes conserva la semana si existe y si no toma la última disponible', () => {
      const { comp } = inicio();
      comp.mesSemana = comp.mesesSemana[0].valor;
      comp.numeroSemana = 1;
      comp.alCambiarMes();
      expect(comp.numeroSemana).toBe(1);

      comp.numeroSemana = 5;
      comp.mesSemana = '2026-11';
      comp.alCambiarMes();
      expect(comp.numeroSemana).toBe(5);

      comp.numeroSemana = 9;
      comp.alCambiarMes();
      expect(comp.numeroSemana).toBe(comp.semanasDelMes().length);
    });

    it('alCambiarMes sin mes elegido toma la semana 1', () => {
      const { comp } = inicio();
      comp.mesSemana = '';
      comp.numeroSemana = 4;

      comp.alCambiarMes();

      expect(comp.numeroSemana).toBe(1);
    });

    it('embudoSemana calcula anchos y porcentaje sobre el paso anterior', () => {
      const { comp } = inicio();

      const barras = comp.embudoSemana(dashboard());

      expect(barras.map((b) => b.etiqueta)).toEqual(['Desbloqueados', 'Aprobados', 'Enviados', 'Respondieron', 'Pasaron al vendedor']);
      expect(barras[0]).toEqual({ etiqueta: 'Desbloqueados', valor: 50, ancho: 100, tasa: null });
      expect(barras[1].tasa).toBe(40);
      expect(barras[1].ancho).toBe(40);
      expect(barras[4].tasa).toBe(40);
    });

    it('embudoSemana sin datos deja todo en cero y un valor mínimo con 2 % de ancho', () => {
      const { comp } = inicio();

      const ceros = comp.embudoSemana(dashboard({ contacts: 0, approved: 0, sent: 0, replied: 0, handedOff: 0 }));
      expect(ceros.every((b) => b.ancho === 0 && b.tasa === null)).toBeTrue();

      const chico = comp.embudoSemana(dashboard({ contacts: 1000, approved: 1, sent: 0, replied: 0, handedOff: 0 }));
      expect(chico[1].ancho).toBe(2);
      expect(chico[2].tasa).toBe(0);
    });

    it('la plantilla dibuja el resumen con cifras, embudo y tasas', () => {
      const { comp, fixture } = inicio();
      comp.puedeConfigurar = true;
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.textContent).toContain('búsquedas');
      expect(el.textContent).toContain('Embudo de la Semana');
      expect(el.textContent).toContain('Tasas de la Semana');
      expect(el.querySelectorAll('.embudo-semana .paso').length).toBe(5);
      expect(el.textContent).toContain('(va hasta hoy)');
      // Rebote 10 % es "Alta" y baja 2 % es "Revisar".
      expect(el.textContent).toContain('Alta');
      expect(el.textContent).toContain('Revisar');
      expect(el.textContent).toContain('Créditos del Mes');
      expect(el.textContent).toContain('Apollo');
      expect(el.textContent).toContain('Apollo no lo informa');
    });

    it('la plantilla muestra el error de la semana y los esqueletos mientras carga', () => {
      respuestas['dashboard'] = { ok: false, status: 500, detail: 'Sin datos' };
      respuestas['credits'] = { ok: false, status: 500, detail: 'Créditos caídos' };
      const { comp, fixture } = inicio();
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.textContent).toContain('Sin datos');
      expect(el.textContent).toContain('Créditos caídos');

      comp.errorSemana.set(null);
      comp.creditos.set(null);
      comp.errorCreditos.set(null);
      fixture.detectChanges();
      expect(el.querySelectorAll('.skeleton').length).toBeGreaterThan(0);
    });

    it('los créditos dibujan tope, costo estimado y saldo en cada estado', () => {
      respuestas['credits'] = { ok: true, status: 200, data: [
        credito({ status: 'WARNING', percentUsed: 150, monthlyBudget: 0, perSearchRunLimit: 0, costUsd: 12.5, providerRemaining: 40 }),
        credito({ provider: 'HUNTER', status: 'EXCEEDED', percentUsed: null, providerRemaining: null }),
      ] };
      const { fixture } = inicio();
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.textContent).toContain('(sin tope)');
      expect(el.textContent).toContain('Sin tope');
      expect(el.textContent).toContain('US$');
      expect(el.textContent).toContain('Sin precio configurado');
      expect(el.textContent).toContain('No se pudo leer');
      expect(el.textContent).toContain('Sin Cupo');
    });

    it('cambiar el mes o la semana en los selectores vuelve a consultar', () => {
      const { comp, fixture } = inicio();
      fixture.detectChanges();
      llamadas = [];

      const select = fixture.nativeElement.querySelector('select[name="mesSemana"]') as HTMLSelectElement;
      select.value = select.options[0].value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      expect(llamadas.some((l) => l.ruta === 'dashboard')).toBeTrue();
      expect(comp.mesSemana).toBe(comp.mesesSemana[0].valor);

      llamadas = [];
      const semana = fixture.nativeElement.querySelector('select[name="numeroSemana"]') as HTMLSelectElement;
      semana.dispatchEvent(new Event('change'));
      expect(llamadas.some((l) => l.ruta === 'dashboard')).toBeTrue();
    });

    it('Limpiar Filtros y Enviar Resumen de la plantilla funcionan', () => {
      const { comp, fixture } = inicio();
      comp.puedeConfigurar = true;
      fixture.detectChanges();
      const botones = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));

      botones.find((b) => /Limpiar Filtros/.test(b.textContent ?? ''))!.click();
      botones.find((b) => /Enviar Resumen Semanal/.test(b.textContent ?? ''))!.click();
      fixture.detectChanges();

      expect(comp.avisoResumen()?.titulo).toBe('Resumen Enviado');
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Resumen Enviado');
    });
  });
});
