import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaBusquedaComponent } from './pia-busqueda.component';

type Resp = { ok: boolean; status: number; data?: unknown; messageKey?: string; detail?: string };

/** Chat del asistente: interpreta la frase, llena los filtros y lanza la búsqueda tras la confirmación. */
describe('PiaBusquedaComponent (chat del asistente)', () => {
  let comp: PiaBusquedaComponent;
  let posts: { ruta: string; cuerpo: unknown }[];
  let interpretar: () => Observable<Resp>;

  const filtrosIa = { personTitles: ['Chief Happiness Officer'], personSeniorities: [], organizationLocations: ['Bogota, Colombia'],
    organizationIndustries: [], organizationNumEmployeesRanges: [], keywords: [] };
  const corrida = { id: 1, naturalQuery: 'x', filtersJson: null, statusCode: '3', status: null, errorDetail: null, foundCount: 0, newCount: 0,
    qualifiedCount: 0, scheduled: false, frequency: null, parentSearchRunId: null, createdDate: null, results: null };
  const pagina = { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };

  /** Deja que el flujo asíncrono llegue hasta la confirmación. */
  const esperar = () => new Promise<void>((r) => setTimeout(r));

  beforeEach(() => {
    posts = [];
    interpretar = () => of({ ok: true, status: 200, data: filtrosIa });
    const api = {
      get: () => of(pagina),
      patch: () => of({ ok: true, status: 200 }),
      post: (ruta: string, cuerpo: unknown) => {
        posts.push({ ruta, cuerpo });
        if (ruta === 'search/interpret') { return interpretar(); }
        if (ruta === 'search/run') { return of({ ok: true, status: 200, data: corrida }); }
        return of({ ok: false, status: 500 });
      },
    };
    TestBed.configureTestingModule({ imports: [PiaBusquedaComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    comp = TestBed.createComponent(PiaBusquedaComponent).componentInstance;
    spyOn(comp.dialogoRef.nativeElement, 'showModal').and.stub();
    spyOn(comp.dialogoRef.nativeElement, 'close').and.stub();
  });

  const rutas = () => posts.map((p) => p.ruta);

  it('con el texto vacío o de solo espacios no envía nada', async () => {
    comp.chatTexto = '   ';

    await comp.enviarChat();

    expect(comp.mensajes()).toEqual([]);
    expect(posts.length).toBe(0);
  });

  it('si ya está interpretando no envía otro mensaje', async () => {
    comp.chatTexto = 'gerentes de TI';
    comp.interpretando.set(true);

    await comp.enviarChat();

    expect(comp.mensajes()).toEqual([]);
    expect(posts.length).toBe(0);
    expect(comp.chatTexto).toBe('gerentes de TI');
  });

  it('interpretarYBuscar sin frase avisa que falta la búsqueda y no llama al servicio', async () => {
    comp.frase = '  ';

    await comp.interpretarYBuscar();

    expect(comp.avisoFrase()?.titulo).toBe('Falta la Búsqueda');
    expect(comp.avisoFrase()?.tipo).toBe('error');
    expect(posts.length).toBe(0);
    expect(comp.interpretando()).toBeFalse();
  });

  it('el mensaje de la persona queda en el chat y la caja se vacía', async () => {
    comp.chatTexto = '  gerentes de TI en Bogotá  ';

    const promesa = comp.enviarChat();
    expect(comp.mensajes()[0]).toEqual({ de: 'usuario', texto: 'gerentes de TI en Bogotá' });
    expect(comp.chatTexto).toBe('');
    expect(comp.frase).toBe('gerentes de TI en Bogotá');

    await esperar();
    comp.cerrarDialogo(false);
    await promesa;
  });

  it('interpreta la frase, llena los filtros y, al confirmar, lanza la búsqueda y resume lo entendido', async () => {
    comp.chatTexto = 'gerentes de TI en Bogotá';

    const promesa = comp.enviarChat();
    await esperar();
    expect(comp.interpretando()).toBeFalse();
    expect(comp.confirmacion()?.titulo).toBe('¿Ejecutar la Búsqueda?');
    comp.cerrarDialogo(true);
    await promesa;

    expect(posts[0]).toEqual({ ruta: 'search/interpret', cuerpo: { naturalQuery: 'gerentes de TI en Bogotá' } });
    expect(rutas()).toEqual(['search/interpret', 'search/run']);
    expect(comp.cargos).toBe('Chief Happiness Officer');
    expect(comp.ubicaciones).toBe('Bogota, Colombia');

    const respuesta = comp.mensajes()[1];
    expect(respuesta.de).toBe('ia');
    expect(respuesta.error).toBeUndefined();
    expect(respuesta.texto).toContain('cargos: Chief Happiness Officer');
    expect(respuesta.texto).toContain('ubicación: Bogota, Colombia');
    expect(respuesta.texto).toContain('lancé la búsqueda');
  });

  it('si la persona cancela la confirmación, los filtros quedan llenos pero no se ejecuta la búsqueda', async () => {
    comp.chatTexto = 'gerentes de TI';

    const promesa = comp.enviarChat();
    await esperar();
    comp.alCancelarDialogo(new Event('cancel'));
    await promesa;

    expect(rutas()).toEqual(['search/interpret']);
    expect(comp.cargos).toBe('Chief Happiness Officer');
    expect(comp.mensajes().length).toBe(2);
  });

  it('con campaña y la IA sin tamaño ni sectores, el resumen no inventa partes', async () => {
    interpretar = () => of({ ok: true, status: 200, data: { ...filtrosIa, organizationLocations: [] } });
    comp.chatTexto = 'gerentes';

    const promesa = comp.enviarChat();
    await esperar();
    comp.cerrarDialogo(true);
    await promesa;

    const texto = comp.mensajes()[1].texto;
    expect(texto).toContain('cargos: Chief Happiness Officer');
    expect(texto).not.toContain('ubicación');
    expect(texto).not.toContain('tamaño');
    expect(texto).not.toContain('sector');
  });

  it('si la IA propone rangos de tamaño, el resumen los menciona', async () => {
    interpretar = () => of({ ok: true, status: 200, data: { ...filtrosIa, organizationNumEmployeesRanges: ['51,200', '201,500'] } });
    comp.chatTexto = 'gerentes de empresas medianas';

    const promesa = comp.enviarChat();
    await esperar();
    comp.cerrarDialogo(true);
    await promesa;

    expect(comp.mensajes()[1].texto).toContain('tamaño: 50 a 500 empleados');
  });

  it('si no se puede interpretar, el error queda en avisoFrase y en el chat, y no se ejecuta nada', async () => {
    interpretar = () => of({ ok: false, status: 500, detail: 'Gemini no respondió' });
    comp.chatTexto = 'gerentes';

    await comp.enviarChat();

    expect(comp.avisoFrase()?.titulo).toBe('No se Pudo Interpretar');
    expect(comp.avisoFrase()?.texto).toBe('Gemini no respondió');
    expect(comp.mensajes()[1]).toEqual({ de: 'ia', texto: 'Gemini no respondió', error: true });
    expect(rutas()).toEqual(['search/interpret']);
    expect(comp.interpretando()).toBeFalse();
  });

  it('si no hay conexión muestra el texto de conexión', async () => {
    interpretar = () => of({ ok: false, status: 0 });
    comp.chatTexto = 'gerentes';

    await comp.enviarChat();

    expect(comp.mensajes()[1].texto).toContain('No hay conexión con Prospección IA');
    expect(comp.mensajes()[1].error).toBeTrue();
  });

  it('si la respuesta viene ok pero sin datos, también es un error', async () => {
    interpretar = () => of({ ok: true, status: 200 });
    comp.chatTexto = 'gerentes';

    await comp.enviarChat();

    expect(comp.avisoFrase()?.titulo).toBe('No se Pudo Interpretar');
    expect(rutas()).toEqual(['search/interpret']);
  });

  it('un error anterior se limpia al enviar de nuevo', async () => {
    interpretar = () => of({ ok: false, status: 500, detail: 'falló' });
    comp.chatTexto = 'uno';
    await comp.enviarChat();
    expect(comp.avisoFrase()).not.toBeNull();

    interpretar = () => of({ ok: true, status: 200, data: filtrosIa });
    comp.chatTexto = 'dos';
    const promesa = comp.enviarChat();
    await esperar();
    expect(comp.avisoFrase()).toBeNull();
    comp.cerrarDialogo(false);
    await promesa;

    expect(comp.mensajes().map((m) => m.de)).toEqual(['usuario', 'ia', 'usuario', 'ia']);
  });

  it('si los filtros que propone la IA no sirven (sin cargo ni sector), la búsqueda no se lanza y avisa en filtros', async () => {
    interpretar = () => of({ ok: true, status: 200, data: { ...filtrosIa, personTitles: [] } });
    comp.chatTexto = 'gente en Bogotá';

    await comp.enviarChat();

    expect(rutas()).toEqual(['search/interpret']);
    expect(comp.avisoFiltros()?.titulo).toBe('Faltan Filtros');
    expect(comp.confirmacion()).toBeNull();
  });

  it('la búsqueda lanzada lleva la frase y los filtros llenados por la IA', async () => {
    comp.chatTexto = 'gerentes de TI';

    const promesa = comp.enviarChat();
    await esperar();
    comp.cerrarDialogo(true);
    await promesa;

    const run = posts.find((p) => p.ruta === 'search/run')!.cuerpo as { naturalQuery: string; filters: { personTitles: string[] }; scheduled: boolean };
    expect(run.naturalQuery).toBe('gerentes de TI');
    expect(run.filters.personTitles).toEqual(['Chief Happiness Officer']);
    expect(run.scheduled).toBeFalse();
  });
});
