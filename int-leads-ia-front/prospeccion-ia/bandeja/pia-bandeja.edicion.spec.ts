import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { Draft } from '../prospeccion-ia.models';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaBandejaComponent } from './pia-bandeja.component';

function borrador(id: number, extra: Partial<Draft> = {}): Draft {
  return { id, pmLeafletContactId: id + 100, subject: `Asunto ${id}`, body: '<p>Hola</p>', bodyText: 'Hola', version: 1, statusCode: '1',
    editedByHuman: false, model: null, promptVersion: null, words: 100, warnings: [], contactName: `Persona ${id}`, contactTitle: 'Gerente',
    contactEmail: `p${id}@empresa.com`, organizationName: 'Empresa', createdDate: '2026-01-10T10:00:00', discardReason: null,
    scheduledAt: null, versions: 1, ...extra };
}

/** Edición del borrador en el drawer, redactar de nuevo, descartar con motivo y aprobar varios. Sin dibujar la pantalla. */
describe('PiaBandejaComponent (edición y aprobación)', () => {
  let comp: PiaBandejaComponent;
  let llamadas: { metodo: string; ruta: string; cuerpo?: unknown }[];
  let respuesta: (metodo: string, ruta: string, cuerpo?: unknown) => { ok: boolean; status: number; data?: unknown; messageKey?: string; detail?: string };

  /** Un diálogo falso: la confirmación solo necesita que showModal y close existan. */
  const sinDialogos = () => {
    spyOn(comp.dialogoRef.nativeElement, 'showModal').and.stub();
    spyOn(comp.dialogoRef.nativeElement, 'close').and.stub();
  };

  beforeEach(() => {
    llamadas = [];
    respuesta = (metodo, ruta) => {
      if (metodo === 'get' && ruta === 'drafts') {
        return { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };
      }
      return { ok: false, status: 500 };
    };
    const api = {
      get: (ruta: string) => { llamadas.push({ metodo: 'get', ruta }); return of(respuesta('get', ruta)); },
      post: (ruta: string, cuerpo?: unknown) => { llamadas.push({ metodo: 'post', ruta, cuerpo }); return of(respuesta('post', ruta, cuerpo)); },
      put: (ruta: string, cuerpo?: unknown) => { llamadas.push({ metodo: 'put', ruta, cuerpo }); return of(respuesta('put', ruta, cuerpo)); },
    };
    TestBed.configureTestingModule({ imports: [PiaBandejaComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    comp = TestBed.createComponent(PiaBandejaComponent).componentInstance;
    sinDialogos();
  });

  const llamadasA = (metodo: string, ruta: string) => llamadas.filter((l) => l.metodo === metodo && l.ruta === ruta);

  describe('editor de texto', () => {
    it('al escribir guarda el HTML del editor y marca que hay cambios', () => {
      const editor = document.createElement('div');
      editor.innerHTML = '<b>Hola</b> mundo';

      comp.alEscribir(editor);

      expect(comp.cuerpo).toBe('<b>Hola</b> mundo');
      expect(comp.hayCambios).toBeTrue();
    });

    it('si el editor queda vacío o solo con espacios, el cuerpo queda vacío', () => {
      const editor = document.createElement('div');
      editor.innerHTML = '<br>   ';

      comp.alEscribir(editor);

      expect(comp.cuerpo).toBe('');
      expect(comp.hayCambios).toBeTrue();
    });

    it('negrita y lista aplican el comando del navegador', () => {
      const espia = spyOn(document, 'execCommand').and.returnValue(true);

      comp.formato('bold');
      comp.formato('insertUnorderedList');

      expect(espia.calls.allArgs()).toEqual([['bold'], ['insertUnorderedList']]);
    });

    it('al pegar entra solo el texto plano y se cancela el pegado original', () => {
      const espia = spyOn(document, 'execCommand').and.returnValue(true);
      const evento = { preventDefault: jasmine.createSpy('preventDefault'), clipboardData: { getData: () => 'texto plano' } } as unknown as ClipboardEvent;

      comp.alPegar(evento);

      expect(evento.preventDefault).toHaveBeenCalled();
      expect(espia).toHaveBeenCalledWith('insertText', false, 'texto plano');
    });

    it('al pegar sin portapapeles inserta texto vacío y no falla', () => {
      const espia = spyOn(document, 'execCommand').and.returnValue(true);
      const evento = { preventDefault: () => undefined, clipboardData: null } as unknown as ClipboardEvent;

      comp.alPegar(evento);

      expect(espia).toHaveBeenCalledWith('insertText', false, '');
    });

    it('Editar activa la edición y Cancelar restaura asunto y cuerpo del borrador', () => {
      comp.borrador.set(borrador(1));
      comp.asunto = 'Original';
      comp.editar();
      expect(comp.editando).toBeTrue();

      comp.asunto = 'Cambiado';
      comp.cuerpo = '<p>Otro</p>';
      comp.hayCambios = true;
      comp.descartarEdicion();

      expect(comp.editando).toBeFalse();
      expect(comp.hayCambios).toBeFalse();
      expect(comp.asunto).toBe('Asunto 1');
      expect(comp.cuerpo).toBe('<p>Hola</p>');
    });
  });

  describe('guardar', () => {
    it('con asunto o cuerpo vacíos avisa y no llama al servicio', () => {
      comp.borrador.set(borrador(1));
      comp.asunto = '   ';
      comp.cuerpo = '<p>Hola</p>';

      comp.guardar();

      expect(comp.avisoDrawer()?.titulo).toBe('Faltan Datos');
      expect(comp.avisoDrawer()?.tipo).toBe('error');
      expect(llamadas.filter((l) => l.metodo === 'put').length).toBe(0);

      comp.asunto = 'Asunto';
      comp.cuerpo = '';
      comp.guardar();
      expect(llamadas.filter((l) => l.metodo === 'put').length).toBe(0);
    });

    it('sin borrador abierto avisa y no llama al servicio', () => {
      comp.asunto = 'Asunto';
      comp.cuerpo = '<p>x</p>';

      comp.guardar();

      expect(comp.avisoDrawer()?.titulo).toBe('Faltan Datos');
      expect(llamadas.length).toBe(0);
    });

    it('envía asunto sin espacios sobrantes, cuerpo y la versión actual, y muestra la versión nueva', () => {
      comp.borrador.set(borrador(7, { version: 2 }));
      comp.asunto = '  Asunto nuevo  ';
      comp.cuerpo = '<p>Cuerpo nuevo</p>';
      comp.editando = true;
      respuesta = (metodo, ruta) => metodo === 'put'
        ? { ok: true, status: 200, data: borrador(7, { version: 3, subject: 'Asunto nuevo', body: '<p>Cuerpo nuevo</p>' }) }
        : { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };

      comp.guardar();

      expect(llamadas.find((l) => l.metodo === 'put')).toEqual({ metodo: 'put', ruta: 'drafts/7', cuerpo: { subject: 'Asunto nuevo', body: '<p>Cuerpo nuevo</p>', version: 2 } });
      expect(comp.editando).toBeFalse();
      expect(comp.borrador()?.version).toBe(3);
      expect(comp.avisoDrawer()).toEqual({ tipo: 'success', titulo: 'Versión Guardada', texto: 'Se guardó como la versión 3.' });
      expect(comp.hayCambios).toBeFalse();
      expect(comp.ocupado()).toBeNull();
      expect(llamadasA('get', 'drafts').length).toBe(1);
    });

    it('si el servicio falla muestra el error y sigue en edición', () => {
      comp.borrador.set(borrador(7));
      comp.asunto = 'A';
      comp.cuerpo = '<p>B</p>';
      comp.editando = true;
      respuesta = () => ({ ok: false, status: 409 });

      comp.guardar();

      expect(comp.avisoDrawer()?.tipo).toBe('error');
      expect(comp.avisoDrawer()?.titulo).toBe('No se Pudo Completar');
      expect(comp.editando).toBeTrue();
      expect(comp.ocupado()).toBeNull();
    });
  });

  describe('redactar de nuevo', () => {
    it('sin indicaciones llama a generate con cuerpo vacío', () => {
      comp.borrador.set(borrador(5));
      respuesta = (metodo) => metodo === 'post'
        ? { ok: true, status: 200, data: borrador(5, { version: 2 }) }
        : { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };

      comp.redactarDeNuevo();

      expect(llamadasA('post', 'drafts/contacts/105/generate')[0].cuerpo).toEqual({});
      expect(comp.avisoDrawer()).toEqual({ tipo: 'success', titulo: 'Nueva Versión', texto: 'Gemini redactó una versión nueva.' });
      expect(comp.borrador()?.version).toBe(2);
    });

    it('con indicaciones las envía recortadas, las limpia y lo dice en el aviso', () => {
      comp.borrador.set(borrador(5));
      comp.indicaciones = '  ofrece también soporte  ';
      respuesta = (metodo) => metodo === 'post'
        ? { ok: true, status: 200, data: borrador(5, { version: 2 }) }
        : { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };

      comp.redactarDeNuevo();

      expect(llamadasA('post', 'drafts/contacts/105/generate')[0].cuerpo).toEqual({ instructions: 'ofrece también soporte' });
      expect(comp.indicaciones).toBe('');
      expect(comp.avisoDrawer()?.texto).toBe('Gemini redactó una versión nueva con sus cambios.');
    });

    it('con indicaciones solo de espacios se trata como sin indicaciones', () => {
      comp.borrador.set(borrador(5));
      comp.indicaciones = '    ';
      respuesta = () => ({ ok: false, status: 500 });

      comp.redactarDeNuevo();

      expect(llamadasA('post', 'drafts/contacts/105/generate')[0].cuerpo).toEqual({});
    });

    it('sin borrador abierto no hace nada', () => {
      comp.redactarDeNuevo();

      expect(llamadas.length).toBe(0);
    });

    it('si falla conserva las indicaciones y muestra el error', () => {
      comp.borrador.set(borrador(5));
      comp.indicaciones = 'algo';
      respuesta = () => ({ ok: false, status: 500 });

      comp.redactarDeNuevo();

      expect(comp.indicaciones).toBe('algo');
      expect(comp.avisoDrawer()?.tipo).toBe('error');
    });
  });

  describe('descartar', () => {
    it('pide el motivo y lo envía recortado a discard', async () => {
      comp.borrador.set(borrador(9));
      respuesta = (metodo) => metodo === 'post'
        ? { ok: true, status: 200, data: borrador(9, { statusCode: '4', discardReason: 'No es del sector' }) }
        : { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };

      const promesa = comp.descartar();
      expect(comp.confirmacion()?.conMotivo).toBeTrue();
      comp.motivo = '  No es del sector  ';
      comp.aceptarDialogo();
      await promesa;

      expect(llamadasA('post', 'drafts/9/discard')[0].cuerpo).toEqual({ reason: 'No es del sector' });
      expect(comp.avisoDrawer()?.titulo).toBe('Descartado');
      expect(comp.borrador()?.statusCode).toBe('4');
    });

    it('sin motivo no cierra el diálogo y marca el motivo como inválido', async () => {
      comp.borrador.set(borrador(9));

      const promesa = comp.descartar();
      comp.motivo = '   ';
      comp.aceptarDialogo();

      expect(comp.motivoInvalido).toBeTrue();
      expect(llamadas.length).toBe(0);

      comp.cerrarDialogo(null);
      await promesa;
      expect(llamadas.length).toBe(0);
    });

    it('si se cancela el diálogo no llama al servicio', async () => {
      comp.borrador.set(borrador(9));

      const promesa = comp.descartar();
      comp.alCancelarDialogo(new Event('cancel'));
      await promesa;

      expect(llamadas.length).toBe(0);
    });

    it('sin borrador abierto no pregunta nada', async () => {
      await comp.descartar();

      expect(comp.confirmacion()).toBeNull();
      expect(llamadas.length).toBe(0);
    });
  });

  describe('aprobar varios', () => {
    const lista = [borrador(1), borrador(2), borrador(3)];

    beforeEach(() => {
      comp.pagina.set({ content: lista, totalElements: 3, number: 0, size: 20, first: true, last: true });
    });

    it('sin selección no pregunta ni llama al servicio', async () => {
      await comp.aprobarSeleccionados();

      expect(comp.confirmacion()).toBeNull();
      expect(llamadas.length).toBe(0);
    });

    it('si se cancela la confirmación no aprueba nada', async () => {
      comp.seleccionarTodos(comp.pagina()!, true);

      const promesa = comp.aprobarSeleccionados();
      expect(comp.confirmacion()?.titulo).toBe('¿Aprobar y Enviar 3 Correos?');
      comp.cerrarDialogo(null);
      await promesa;

      expect(llamadas.length).toBe(0);
      expect(comp.seleccion().size).toBe(3);
    });

    it('aprueba uno por uno, limpia la selección y avisa el éxito', async () => {
      respuesta = (metodo, ruta) => metodo === 'post'
        ? { ok: true, status: 200, data: borrador(1) }
        : { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };
      comp.alternar(1);
      comp.alternar(3);

      const promesa = comp.aprobarSeleccionados();
      comp.aceptarDialogo();
      await promesa;

      expect(llamadas.filter((l) => l.metodo === 'post').map((l) => l.ruta)).toEqual(['drafts/1/approve', 'drafts/3/approve']);
      expect(comp.aviso()).toEqual({ tipo: 'success', titulo: 'Se Aprobaron 2 Correos', texto: 'Están en la cola de envío.' });
      expect(comp.seleccion().size).toBe(0);
      expect(comp.ocupado()).toBeNull();
      expect(comp.progreso()).toBe('');
      expect(llamadasA('get', 'drafts').length).toBe(1);
    });

    it('si uno falla sigue con los demás y dice cuáles no se pudieron', async () => {
      respuesta = (metodo, ruta) => {
        if (metodo === 'post') {
          return ruta === 'drafts/2/approve' ? { ok: false, status: 409 } : { ok: true, status: 200, data: borrador(1) };
        }
        return { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };
      };
      comp.seleccionarTodos(comp.pagina()!, true);

      const promesa = comp.aprobarSeleccionados();
      comp.aceptarDialogo();
      await promesa;

      expect(llamadas.filter((l) => l.metodo === 'post').length).toBe(3);
      expect(comp.aviso()?.tipo).toBe('warning');
      expect(comp.aviso()?.titulo).toBe('Se Aprobaron 2 de 3');
      expect(comp.aviso()?.texto).toContain('Persona 2 · Gerente');
      expect(comp.aviso()?.texto).not.toContain('Persona 1');
    });

    it('el avance se muestra como "N de M" mientras se aprueba', async () => {
      const avances: string[] = [];
      respuesta = (metodo) => {
        if (metodo === 'post') {
          avances.push(comp.progreso());
          return { ok: true, status: 200, data: borrador(1) };
        }
        return { ok: true, status: 200, data: { content: [], totalElements: 0, number: 0, size: 20, first: true, last: true } };
      };
      comp.seleccionarTodos(comp.pagina()!, true);

      const promesa = comp.aprobarSeleccionados();
      comp.aceptarDialogo();
      await promesa;

      expect(avances).toEqual(['1 de 3', '2 de 3', '3 de 3']);
    });

    it('solo se pueden marcar borradores por revisar, con correo y con permiso', () => {
      expect(comp.sePuedeAprobar(borrador(1))).toBeTrue();
      expect(comp.sePuedeAprobar(borrador(1, { contactEmail: null }))).toBeFalse();
      expect(comp.sePuedeAprobar(borrador(1, { statusCode: '2' }))).toBeFalse();
      comp.puedeAprobar = false;
      expect(comp.sePuedeAprobar(borrador(1))).toBeFalse();
    });

    it('seleccionar todos, alternar y desmarcar funcionan sobre los aprobables', () => {
      const pagina = { content: [...lista, borrador(4, { contactEmail: null })], totalElements: 4, number: 0, size: 20, first: true, last: true };

      comp.seleccionarTodos(pagina, true);
      expect([...comp.seleccion()]).toEqual([1, 2, 3]);
      expect(comp.todosSeleccionados(pagina)).toBeTrue();

      comp.alternar(2);
      expect(comp.todosSeleccionados(pagina)).toBeFalse();

      comp.seleccionarTodos(pagina, false);
      expect(comp.seleccion().size).toBe(0);
    });
  });
});
