import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { Draft } from '../prospeccion-ia.models';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { hoyColombia } from '../prospeccion-ia.textos';
import { PiaBandejaComponent } from './pia-bandeja.component';

type Resp = { ok: boolean; status: number; data?: unknown; messageKey?: string; detail?: string };

function borrador(id: number, extra: Partial<Draft> = {}): Draft {
  return { id, pmLeafletContactId: id + 100, subject: `Asunto ${id}`, body: '<p>Hola</p>', bodyText: 'Hola', version: 1, statusCode: '1',
    editedByHuman: false, model: null, promptVersion: null, words: 100, warnings: [], contactName: `Persona ${id}`, contactTitle: 'Gerente',
    contactEmail: `p${id}@empresa.com`, organizationName: 'Empresa', createdDate: '2026-01-10T10:00:00', discardReason: null,
    scheduledAt: null, versions: 1, ...extra };
}

const pagina = (content: Draft[], extra: Record<string, unknown> = {}) => ({ ok: true, status: 200,
  data: { content, totalElements: content.length, number: 0, size: 20, first: true, last: true, ...extra } });

const resumen = { from: '2026-12-01', to: '2026-12-01', searchRunId: null, searchRuns: 1,
  funnel: { processed: 1, qualified: 1, contacts: 1, drafted: 1, approved: 1, sent: 7, replied: 3, handedOff: 2 },
  outcomes: {}, rates: {}, pending: { draftsToReview: 4, queued: 2, nextScheduled: null, activeCampaigns: 0, lastRun: null } };

/** Bandeja: carga, resumen, revisión en el drawer, aprobar uno y la plantilla con datos. */
describe('PiaBandejaComponent (carga, revisión y plantilla)', () => {
  let fixture: ComponentFixture<PiaBandejaComponent>;
  let comp: PiaBandejaComponent;
  let llamadas: { metodo: string; ruta: string; params?: unknown; cuerpo?: unknown }[];
  let respuesta: (metodo: string, ruta: string) => Resp;
  let lista: Draft[];

  const el = () => fixture.nativeElement as HTMLElement;
  const boton = (texto: RegExp, raiz: ParentNode = el()) => Array.from(raiz.querySelectorAll('button')).find((b) => texto.test(b.textContent ?? ''))!;

  beforeEach(() => {
    llamadas = [];
    lista = [borrador(1)];
    respuesta = (metodo, ruta) => {
      if (metodo === 'get' && ruta === 'drafts') { return pagina(lista); }
      if (metodo === 'get' && ruta === 'dashboard') { return { ok: true, status: 200, data: resumen }; }
      if (metodo === 'get' && ruta.startsWith('drafts/')) { return { ok: true, status: 200, data: borrador(1) }; }
      return { ok: false, status: 500 };
    };
    const api = {
      get: (ruta: string, params?: unknown) => { llamadas.push({ metodo: 'get', ruta, params }); return of(respuesta('get', ruta)); },
      post: (ruta: string, cuerpo?: unknown) => { llamadas.push({ metodo: 'post', ruta, cuerpo }); return of(respuesta('post', ruta)); },
      put: (ruta: string, cuerpo?: unknown) => { llamadas.push({ metodo: 'put', ruta, cuerpo }); return of(respuesta('put', ruta)); },
    };
    TestBed.configureTestingModule({ imports: [PiaBandejaComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    fixture = TestBed.createComponent(PiaBandejaComponent);
    comp = fixture.componentInstance;
    spyOn(comp.dialogoRef.nativeElement, 'showModal').and.stub();
    spyOn(comp.dialogoRef.nativeElement, 'close').and.stub();
    spyOn(comp.drawerRef.nativeElement, 'showModal').and.stub();
    spyOn(comp.drawerRef.nativeElement, 'close').and.stub();
  });

  describe('carga y resumen', () => {
    it('al abrir pide la primera página de "Por Revisar" y el resumen del mes', () => {
      fixture.detectChanges();

      const drafts = llamadas.find((l) => l.ruta === 'drafts')!;
      expect(drafts.params).toEqual({ status: '1', page: 0, size: 20 });
      const dash = llamadas.find((l) => l.ruta === 'dashboard')!;
      const hoy = hoyColombia();
      expect(dash.params).toEqual({ from: `${hoy.slice(0, 8)}01`, to: hoy });
      expect(comp.resumen()?.pending.draftsToReview).toBe(4);
      expect(comp.cargando()).toBeFalse();
    });

    it('si el resumen no carga, la lista funciona igual', () => {
      const anterior = respuesta;
      respuesta = (m, r) => r === 'dashboard' ? { ok: false, status: 500 } : anterior(m, r);

      fixture.detectChanges();

      expect(comp.resumen()).toBeNull();
      expect(comp.pagina()?.content.length).toBe(1);
    });

    it('si la lista falla deja el error, borra la página y la plantilla lo muestra', () => {
      const anterior = respuesta;
      respuesta = (m, r) => r === 'drafts' ? { ok: false, status: 0 } : anterior(m, r);

      fixture.detectChanges();

      expect(comp.pagina()).toBeNull();
      expect(comp.error()).toContain('No hay conexión');
      expect(el().textContent).toContain('No se Pudo Cargar la Bandeja');
    });

    it('la franja del resumen muestra los conteos y sus enlaces van al panel', () => {
      spyOn(comp.irAPanel, 'emit');
      fixture.detectChanges();

      expect(el().querySelector('.conteos-resumen')?.textContent).toContain('por aprobar');
      el().querySelectorAll<HTMLButtonElement>('.enlace-dato').forEach((b) => b.click());

      expect(comp.irAPanel.emit).toHaveBeenCalledTimes(3);
    });

    it('cargar de nuevo desmarca la selección', () => {
      fixture.detectChanges();
      comp.alternar(1);

      comp.cargar(0);

      expect(comp.seleccion().size).toBe(0);
    });
  });

  describe('filtros', () => {
    it('alCambiarFiltro espera 300 ms al escribir y carga de inmediato al elegir', fakeAsync(() => {
      fixture.detectChanges();
      llamadas = [];

      comp.alCambiarFiltro(true);
      tick(299);
      expect(llamadas.length).toBe(0);
      tick(1);
      expect(llamadas.some((l) => l.ruta === 'drafts')).toBeTrue();

      llamadas = [];
      comp.alCambiarFiltro();
      tick(0);
      expect(llamadas.some((l) => l.ruta === 'drafts')).toBeTrue();
    }));

    it('escribir varias veces seguidas solo carga una vez', fakeAsync(() => {
      fixture.detectChanges();
      llamadas = [];

      comp.alCambiarFiltro(true);
      tick(100);
      comp.alCambiarFiltro(true);
      tick(300);

      expect(llamadas.filter((l) => l.ruta === 'drafts').length).toBe(1);
    }));

    const conFechas = () => {
      const hoy = hoyColombia();
      const primero = `${hoy.slice(0, 8)}01`;
      const f = new Date(`${primero}T12:00:00Z`);
      f.setUTCDate(0);
      const finMesPasado = f.toISOString().slice(0, 10);
      lista = [borrador(1, { createdDate: `${hoy}T10:00:00` }), borrador(2, { createdDate: `${finMesPasado}T10:00:00` }),
        borrador(3, { createdDate: null })];
      return finMesPasado;
    };

    it('"Este Mes" deja lo de este mes y deja fuera lo del mes pasado y lo que no tiene fecha', () => {
      conFechas();
      comp.filtroFecha = 'mes';

      comp.cargar(0);

      expect(comp.pagina()?.content.map((d) => d.id)).toEqual([1]);
    });

    it('"Mes Pasado" deja solo lo del mes pasado', () => {
      conFechas();
      comp.filtroFecha = 'mesPasado';

      comp.cargar(0);

      expect(comp.pagina()?.content.map((d) => d.id)).toEqual([2]);
    });

    it('una opción de fecha desconocida no filtra por fecha', () => {
      conFechas();
      lista = lista.slice(0, 2);
      comp.filtroFecha = 'otra';

      comp.cargar(0);

      expect(comp.pagina()?.content.length).toBe(2);
    });

    it('con un filtro local, un resultado vacío queda en "0 de 0" y en la primera página', () => {
      comp.filtroContacto = 'nadie';

      comp.cargar(0);

      expect(comp.pagina()?.content).toEqual([]);
      expect(comp.pagina()?.last).toBeTrue();
    });
  });

  describe('funciones de apoyo', () => {
    it('contacto une nombre y cargo; sin ellos usa el número de contacto', () => {
      expect(comp.contacto(borrador(1))).toBe('Persona 1 · Gerente');
      expect(comp.contacto(borrador(1, { contactTitle: null }))).toBe('Persona 1');
      expect(comp.contacto(borrador(1, { contactName: null, contactTitle: null }))).toBe('Contacto 101');
    });

    it('textoAviso traduce los códigos conocidos y deja los demás', () => {
      expect(comp.textoAviso('EMOJI')).toBe('Tiene emojis.');
      expect(comp.textoAviso('RARO')).toBe('RARO');
    });

    it('rango muestra desde-hasta y el total', () => {
      const p = { content: [borrador(1), borrador(2)], totalElements: 42, number: 1, size: 20, first: false, last: false };

      expect(comp.rango(p)).toBe('21–22 de 42');
    });
  });

  describe('abrir y cerrar el drawer', () => {
    it('abrir limpia el estado, abre el modal y muestra el borrador', () => {
      comp.indicaciones = 'algo';
      comp.editando = true;

      comp.abrir(1);

      expect(comp.drawerRef.nativeElement.showModal).toHaveBeenCalled();
      expect(llamadas[llamadas.length - 1].ruta).toBe('drafts/1');
      expect(comp.borrador()?.id).toBe(1);
      expect(comp.asunto).toBe('Asunto 1');
      expect(comp.cuerpo).toBe('<p>Hola</p>');
      expect(comp.indicaciones).toBe('');
      expect(comp.editando).toBeFalse();
    });

    it('si no se puede abrir deja el aviso de error', () => {
      const anterior = respuesta;
      respuesta = (m, r) => r === 'drafts/9' ? { ok: false, status: 404, messageKey: 'lblNotFound' } : anterior(m, r);

      comp.abrir(9);

      expect(comp.avisoDrawer()).toEqual({ tipo: 'error', titulo: 'No se Pudo Abrir', texto: 'No se encontró el registro.' });
      expect(comp.borrador()).toBeNull();
    });

    it('cerrar sin cambios cierra el modal sin preguntar', async () => {
      await comp.cerrarDrawer();

      expect(comp.drawerRef.nativeElement.close).toHaveBeenCalled();
      expect(comp.confirmacion()).toBeNull();
    });

    it('cerrar con cambios pregunta; si se cancela, el drawer sigue abierto', fakeAsync(() => {
      comp.hayCambios = true;

      comp.cerrarDrawer();
      expect(comp.confirmacion()?.titulo).toBe('¿Salir sin Guardar?');
      comp.cerrarDialogo(null);
      flushMicrotasks();

      expect(comp.drawerRef.nativeElement.close).not.toHaveBeenCalled();
      expect(comp.hayCambios).toBeTrue();
    }));

    it('cerrar con cambios y aceptar descarta los cambios y cierra', fakeAsync(() => {
      comp.hayCambios = true;

      comp.cerrarDrawer();
      comp.aceptarDialogo();
      flushMicrotasks();

      expect(comp.drawerRef.nativeElement.close).toHaveBeenCalled();
      expect(comp.hayCambios).toBeFalse();
    }));

    it('Esc en el drawer evita el cierre por defecto y cierra con la misma lógica', fakeAsync(() => {
      const evento = new Event('cancel', { cancelable: true });

      comp.alCancelarDrawer(evento);
      flushMicrotasks();

      expect(evento.defaultPrevented).toBeTrue();
      expect(comp.drawerRef.nativeElement.close).toHaveBeenCalled();
    }));

    it('Esc en el diálogo de confirmación lo cancela', fakeAsync(() => {
      comp.hayCambios = true;
      comp.cerrarDrawer();
      const evento = new Event('cancel', { cancelable: true });

      comp.alCancelarDialogo(evento);
      flushMicrotasks();

      expect(evento.defaultPrevented).toBeTrue();
      expect(comp.drawerRef.nativeElement.close).not.toHaveBeenCalled();
    }));
  });

  describe('aprobar uno', () => {
    beforeEach(() => comp.abrir(1));

    it('sin borrador abierto no pregunta', async () => {
      comp.borrador.set(null);

      await comp.aprobar();

      expect(comp.confirmacion()).toBeNull();
    });

    it('pregunta con el correo del contacto y, si se cancela, no aprueba', fakeAsync(() => {
      comp.aprobar();
      expect(comp.confirmacion()?.texto).toContain('p1@empresa.com');
      comp.cerrarDialogo(null);
      flushMicrotasks();

      expect(llamadas.some((l) => l.ruta === 'drafts/1/approve')).toBeFalse();
    }));

    it('sin correo el texto dice "este contacto"', fakeAsync(() => {
      comp.borrador.set(borrador(1, { contactEmail: null }));

      comp.aprobar();

      expect(comp.confirmacion()?.texto).toContain('este contacto');
      comp.cerrarDialogo(null);
      flushMicrotasks();
    }));

    it('al aceptar aprueba, muestra "Aprobado" si no tiene turno y recarga la lista', fakeAsync(() => {
      const anterior = respuesta;
      respuesta = (m, r) => r === 'drafts/1/approve' ? { ok: true, status: 200, data: borrador(1, { statusCode: '2' }) } : anterior(m, r);
      llamadas = [];

      comp.aprobar();
      comp.aceptarDialogo();
      flushMicrotasks();

      expect(comp.borrador()?.statusCode).toBe('2');
      expect(comp.avisoDrawer()?.titulo).toBe('Aprobado');
      expect(llamadas.some((l) => l.ruta === 'drafts' && l.metodo === 'get')).toBeTrue();
    }));

    it('si ya tiene turno de envío no agrega el aviso corto', fakeAsync(() => {
      const anterior = respuesta;
      respuesta = (m, r) => r === 'drafts/1/approve'
        ? { ok: true, status: 200, data: borrador(1, { statusCode: '2', scheduledAt: '2026-12-02T08:00:00' }) } : anterior(m, r);

      comp.aprobar();
      comp.aceptarDialogo();
      flushMicrotasks();

      expect(comp.avisoDrawer()).toBeNull();
      expect(comp.borrador()?.scheduledAt).toBe('2026-12-02T08:00:00');
    }));

    it('si falla muestra el error en el drawer', fakeAsync(() => {
      const anterior = respuesta;
      respuesta = (m, r) => r === 'drafts/1/approve' ? { ok: false, status: 409, messageKey: 'lblDraftNotPending' } : anterior(m, r);

      comp.aprobar();
      comp.aceptarDialogo();
      flushMicrotasks();

      expect(comp.avisoDrawer()?.titulo).toBe('No se Pudo Completar');
      expect(comp.avisoDrawer()?.texto).toContain('Recargue la bandeja');
      expect(comp.ocupado()).toBeNull();
    }));
  });

  describe('plantilla de la lista', () => {
    it('sin borradores por revisar dice "Nada por Revisar"', () => {
      lista = [];

      fixture.detectChanges();

      expect(el().textContent).toContain('Nada por Revisar');
    });

    it('con otro estado sin resultados ofrece limpiar los filtros', () => {
      lista = [];
      comp.estado = '3';

      fixture.detectChanges();
      comp.cargar(0);
      fixture.detectChanges();

      expect(el().textContent).toContain('No hay borradores con esos filtros.');
      boton(/Limpiar Filtros/, el().querySelector('.vacio')!).click();
      expect(comp.estado).toBe('1');
    });

    it('la tabla muestra las filas, el estado, los avisos y la versión editada', () => {
      lista = [borrador(1, { warnings: ['EMOJI'], editedByHuman: true, version: 2, words: null }),
        borrador(2, { statusCode: '2', contactEmail: null, organizationName: null }),
        borrador(3, { statusCode: '9' })];

      fixture.detectChanges();

      expect(el().querySelectorAll('.tabla-bandeja tbody tr').length).toBe(3);
      expect(el().textContent).toContain('Por Revisar');
      expect(el().textContent).toContain('Aprobado');
      expect(el().textContent).toContain('2 ✎');
      expect(el().querySelector('.pia-label.warning')).not.toBeNull();
      // Solo el primero y el tercero (estado 9 no) se pueden aprobar: el 1.
      expect(el().querySelectorAll('tbody input[type="checkbox"]').length).toBe(1);
    });

    it('marcar una fila y "seleccionar todos" actualiza la selección y habilita Aprobar Seleccionados', () => {
      lista = [borrador(1), borrador(2)];
      fixture.detectChanges();

      el().querySelector<HTMLInputElement>('tbody input[type="checkbox"]')!.click();
      fixture.detectChanges();
      expect(comp.seleccion().size).toBe(1);
      expect(el().textContent).toContain('1 seleccionados');

      const todos = el().querySelector<HTMLInputElement>('thead input[type="checkbox"]')!;
      todos.checked = true;
      todos.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(comp.seleccion().size).toBe(2);
      expect((boton(/Aprobar Seleccionados/) as HTMLButtonElement).disabled).toBeFalse();

      todos.checked = false;
      todos.dispatchEvent(new Event('change'));
      expect(comp.seleccion().size).toBe(0);
    });

    it('mientras aprueba varios, el botón muestra el avance', () => {
      fixture.detectChanges();
      comp.ocupado.set('aprobarVarios');
      comp.progreso.set('1 de 3');
      comp.alternar(1);

      fixture.detectChanges();

      expect(el().textContent).toContain('Aprobando 1 de 3');
    });

    it('la paginación pide la página anterior y la siguiente', () => {
      lista = [borrador(1)];
      const anterior = respuesta;
      respuesta = (m, r) => r === 'drafts' ? pagina(lista, { number: 2, first: false, last: false, totalElements: 80 }) : anterior(m, r);
      fixture.detectChanges();
      llamadas = [];

      (el().querySelector('button[aria-label="Página anterior"]') as HTMLButtonElement).click();
      (el().querySelector('button[aria-label="Página siguiente"]') as HTMLButtonElement).click();

      expect(llamadas.filter((l) => l.ruta === 'drafts').map((l) => (l.params as { page: number }).page)).toEqual([1, 3]);
    });

    it('el botón de la fila abre el borrador', () => {
      fixture.detectChanges();

      (el().querySelector('button[aria-label="Revisar y aprobar"]') as HTMLButtonElement).click();

      expect(comp.drawerRef.nativeElement.showModal).toHaveBeenCalled();
      expect(llamadas.some((l) => l.ruta === 'drafts/1')).toBeTrue();
    });

    it('un borrador que no está por revisar se ve con "Ver"', () => {
      lista = [borrador(1, { statusCode: '3' })];

      fixture.detectChanges();

      expect(el().querySelector('button[aria-label="Ver"]')).not.toBeNull();
    });

    it('escribir en un filtro y elegir el estado vuelve a cargar', fakeAsync(() => {
      fixture.detectChanges();
      llamadas = [];

      const nombre = el().querySelector<HTMLInputElement>('input[name="filtroContacto"]')!;
      nombre.value = 'Persona';
      nombre.dispatchEvent(new Event('input'));
      tick(300);
      expect(comp.filtroContacto).toBe('Persona');
      expect((llamadas.find((l) => l.ruta === 'drafts')!.params as { size: number }).size).toBe(500);
    }));

    it('Limpiar Filtros de la barra restablece y vuelve a cargar', () => {
      fixture.detectChanges();
      comp.filtroEmpresa = 'x';
      comp.estado = '2';

      boton(/Limpiar Filtros/).click();

      expect(comp.filtroEmpresa).toBe('');
      expect(comp.estado).toBe('1');
    });

    it('un aviso de éxito o de advertencia se muestra con su título', () => {
      fixture.detectChanges();
      comp.aviso.set({ tipo: 'warning', titulo: 'Se Aprobaron 1 de 2', texto: 'No se pudieron: x' });

      fixture.detectChanges();

      expect(el().textContent).toContain('Se Aprobaron 1 de 2');
    });
  });

  describe('plantilla del drawer', () => {
    const abrirCon = (d: Draft) => {
      const anterior = respuesta;
      respuesta = (m, r) => r === `drafts/${d.id}` ? { ok: true, status: 200, data: d } : anterior(m, r);
      comp.abrir(d.id);
      fixture.detectChanges();
    };
    const drawer = () => el().querySelector('dialog.drawer')!;

    it('mientras carga muestra el esqueleto', () => {
      fixture.detectChanges();
      comp.borrador.set(null);
      comp.avisoDrawer.set(null);

      fixture.detectChanges();

      expect(drawer().querySelector('.skeleton')).not.toBeNull();
    });

    it('un borrador por revisar muestra sus datos, avisos y las acciones de revisión', () => {
      abrirCon(borrador(1, { warnings: ['TOO_SHORT'], words: 80 }));

      expect(drawer().textContent).toContain('Borrador para Persona 1');
      expect(drawer().textContent).toContain('Asunto 1');
      expect(drawer().textContent).toContain('80 palabras');
      expect(drawer().textContent).toContain('menos de 90 palabras');
      expect(drawer().textContent).toContain('Pedirle Cambios a Gemini');
      expect(drawer().textContent).toContain('Redactar de Nuevo');
      expect(drawer().textContent).toContain('Aprobar');
    });

    it('un borrador sin correo avisa y no deja aprobar', () => {
      abrirCon(borrador(1, { contactEmail: null, contactName: null, words: null }));

      expect(drawer().textContent).toContain('Sin correo (no se podrá aprobar)');
      expect(drawer().textContent).toContain('Borrador para el contacto');
      expect((boton(/Aprobar/, drawer()) as HTMLButtonElement).disabled).toBeTrue();
    });

    it('con indicaciones el botón dice "Redactar con Estos Cambios" y redacta', () => {
      abrirCon(borrador(1));
      comp.indicaciones = 'más formal';
      fixture.detectChanges();
      const anterior = respuesta;
      respuesta = (m, r) => r.endsWith('/generate') ? { ok: true, status: 200, data: borrador(1, { version: 2 }) } : anterior(m, r);

      boton(/Redactar con Estos Cambios/, drawer()).click();

      expect(llamadas.some((l) => l.ruta === 'drafts/contacts/101/generate')).toBeTrue();
      expect(comp.borrador()?.version).toBe(2);
    });

    it('un borrador aprobado con turno muestra cuándo sale y solo ofrece cerrar', () => {
      abrirCon(borrador(1, { statusCode: '2', scheduledAt: '2026-12-02T08:30:00' }));

      expect(drawer().textContent).toContain('En la Cola de Envío');
      expect(drawer().textContent).toContain('08:30');
      expect(drawer().textContent).not.toContain('Redactar de Nuevo');
      expect(boton(/Cerrar/, drawer())).toBeDefined();
    });

    it('un borrador descartado muestra el motivo', () => {
      abrirCon(borrador(1, { statusCode: '3', discardReason: 'Ya es cliente' }));

      expect(drawer().textContent).toContain('Ya es cliente');
    });

    it('en edición muestra el asunto, el editor y Guardar; Cancelar restaura', () => {
      abrirCon(borrador(1));

      boton(/Editar/, drawer()).click();
      fixture.detectChanges();
      expect(drawer().querySelector('input[name="asunto"]')).not.toBeNull();
      expect(drawer().querySelector('.editor-correo')).not.toBeNull();
      expect(drawer().textContent).toContain('Guardar Versión');

      const editor = drawer().querySelector<HTMLElement>('.editor-correo')!;
      editor.innerHTML = '<p>Nuevo texto</p>';
      editor.dispatchEvent(new Event('input'));
      expect(comp.cuerpo).toBe('<p>Nuevo texto</p>');
      expect(comp.hayCambios).toBeTrue();

      const asunto = drawer().querySelector<HTMLInputElement>('input[name="asunto"]')!;
      asunto.value = 'Otro asunto';
      asunto.dispatchEvent(new Event('input'));
      expect(comp.asunto).toBe('Otro asunto');

      boton(/Cancelar/, drawer()).click();
      fixture.detectChanges();
      expect(comp.editando).toBeFalse();
      expect(comp.asunto).toBe('Asunto 1');
    });

    it('los botones de formato y el pegado del editor llaman al comando del navegador', () => {
      abrirCon(borrador(1));
      boton(/Editar/, drawer()).click();
      fixture.detectChanges();
      spyOn(document, 'execCommand').and.returnValue(true);

      drawer().querySelector<HTMLButtonElement>('button[aria-label="Negrita"]')!.click();
      drawer().querySelector<HTMLButtonElement>('button[aria-label="Lista con viñetas"]')!.click();
      drawer().querySelector<HTMLButtonElement>('button[aria-label="Negrita"]')!.dispatchEvent(new MouseEvent('mousedown', { cancelable: true }));
      drawer().querySelector<HTMLElement>('.editor-correo')!.dispatchEvent(new Event('paste', { cancelable: true }));

      expect(document.execCommand).toHaveBeenCalledWith('bold');
      expect(document.execCommand).toHaveBeenCalledWith('insertUnorderedList');
      expect(document.execCommand).toHaveBeenCalledWith('insertText', false, '');
    });

    it('Guardar Versión del drawer guarda', () => {
      abrirCon(borrador(1));
      boton(/Editar/, drawer()).click();
      fixture.detectChanges();
      const anterior = respuesta;
      respuesta = (m, r) => m === 'put' ? { ok: true, status: 200, data: borrador(1, { version: 2 }) } : anterior(m, r);

      boton(/Guardar Versión/, drawer()).click();

      expect(llamadas.some((l) => l.metodo === 'put' && l.ruta === 'drafts/1')).toBeTrue();
      expect(comp.avisoDrawer()?.titulo).toBe('Versión Guardada');
    });

    it('Descartar y Aprobar del drawer abren su confirmación', fakeAsync(() => {
      abrirCon(borrador(1));

      boton(/Descartar/, drawer()).click();
      expect(comp.confirmacion()?.titulo).toBe('¿Descartar el Borrador?');
      comp.cerrarDialogo(null);
      flushMicrotasks();

      boton(/Aprobar/, drawer()).click();
      expect(comp.confirmacion()?.titulo).toBe('¿Aprobar y Enviar?');
      comp.cerrarDialogo(null);
      flushMicrotasks();
    }));

    it('el botón X cierra el drawer', async () => {
      abrirCon(borrador(1));

      drawer().querySelector<HTMLButtonElement>('button[aria-label="Cerrar"]')!.click();
      await fixture.whenStable();

      expect(comp.drawerRef.nativeElement.close).toHaveBeenCalled();
    });

    it('sin permiso para aprobar solo ofrece cerrar', () => {
      comp.puedeAprobar = false;
      abrirCon(borrador(1));

      expect(drawer().textContent).not.toContain('Redactar de Nuevo');
      expect(drawer().querySelector('.drawer-pie')?.textContent).toContain('Cerrar');
    });

    it('un error al abrir se muestra en el drawer', () => {
      const anterior = respuesta;
      respuesta = (m, r) => r === 'drafts/9' ? { ok: false, status: 404 } : anterior(m, r);
      comp.abrir(9);
      fixture.detectChanges();

      expect(drawer().textContent).toContain('No se Pudo Abrir');
    });

    it('la confirmación con motivo muestra el campo y el error si falta', fakeAsync(() => {
      abrirCon(borrador(1));
      comp.descartar();
      fixture.detectChanges();
      const dialogo = el().querySelector('dialog.dialogo')!;
      expect(dialogo.querySelector('textarea')).not.toBeNull();

      boton(/Descartar/, dialogo).click();
      fixture.detectChanges();
      expect(dialogo.textContent).toContain('Escriba el motivo.');

      boton(/Cancelar/, dialogo).click();
      flushMicrotasks();
    }));
  });
});
