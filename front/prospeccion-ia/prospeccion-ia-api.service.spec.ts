import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from 'src/environments/environment';
import { AuthService } from 'src/app/services/auth.service';
import { ApiResult } from './prospeccion-ia.models';
import { ProspeccionIaApiService } from './prospeccion-ia-api.service';

/** Cliente HTTP de Prospección IA: URL, cabeceras y que nunca lance (todo termina en un ApiResult). */
describe('ProspeccionIaApiService', () => {
  let api: ProspeccionIaApiService;
  let http: HttpTestingController;
  let token: string | null;
  const base = environment.APIProspeccion;

  beforeEach(() => {
    token = 'abc.def.ghi123456';
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: { getToken: () => token } }],
    });
    api = TestBed.inject(ProspeccionIaApiService);
    http = TestBed.inject(HttpTestingController);
    spyOn(console, 'log');
  });

  afterEach(() => http.verify());

  describe('get', () => {
    it('arma la URL con el gateway, quita la barra inicial y manda el token', () => {
      api.get('/drafts').subscribe();

      const req = http.expectOne(base + 'drafts');
      expect(req.request.method).toBe('GET');
      expect(req.request.headers.get('Authorization')).toBe('Bearer abc.def.ghi123456');
      req.flush({ success: true });
    });

    it('envía los parámetros y omite los vacíos, nulos o indefinidos', () => {
      api.get('drafts', { status: '1', page: 0, size: 20, vacio: '', nulo: null, indefinido: undefined }).subscribe();

      const req = http.expectOne((r) => r.url === base + 'drafts');
      expect(req.request.params.get('status')).toBe('1');
      expect(req.request.params.get('page')).toBe('0');
      expect(req.request.params.get('size')).toBe('20');
      expect(req.request.params.has('vacio')).toBeFalse();
      expect(req.request.params.has('nulo')).toBeFalse();
      expect(req.request.params.has('indefinido')).toBeFalse();
      req.flush({ success: true });
    });

    it('sin token no manda Authorization', () => {
      token = null;
      api.get('credits').subscribe();

      const req = http.expectOne(base + 'credits');
      expect(req.request.headers.has('Authorization')).toBeFalse();
      req.flush({ success: true });
    });

    it('una respuesta buena llega como ok con sus datos', () => {
      let res!: ApiResult<{ x: number }>;
      api.get<{ x: number }>('algo').subscribe((r) => (res = r));

      http.expectOne(base + 'algo').flush({ success: true, data: { x: 1 }, messageKey: 'm', detail: 'd' });

      expect(res).toEqual({ ok: true, status: 200, data: { x: 1 }, messageKey: 'm', detail: 'd' });
    });

    it('si el cuerpo no trae "success" se toma como ok', () => {
      let res!: ApiResult<unknown>;
      api.get('algo').subscribe((r) => (res = r));

      http.expectOne(base + 'algo').flush({ data: [] });

      expect(res.ok).toBeTrue();
    });

    it('"success: false" en un 200 es un resultado con ok falso', () => {
      let res!: ApiResult<unknown>;
      api.get('algo').subscribe((r) => (res = r));

      http.expectOne(base + 'algo').flush({ success: false, messageKey: 'lblError', detail: 'no' });

      expect(res.ok).toBeFalse();
      expect(res.messageKey).toBe('lblError');
      expect(res.detail).toBe('no');
    });

    it('un error HTTP no lanza: devuelve ok falso con status, messageKey y detail', () => {
      let res!: ApiResult<unknown>;
      let fallo = false;
      api.get('algo').subscribe({ next: (r) => (res = r), error: () => (fallo = true) });

      http.expectOne(base + 'algo').flush({ messageKey: 'lblNoEncontrado', detail: 'No existe' }, { status: 404, statusText: 'Not Found' });

      expect(fallo).toBeFalse();
      expect(res).toEqual({ ok: false, status: 404, messageKey: 'lblNoEncontrado', detail: 'No existe' });
    });

    it('un error de red (status 0) también termina en ApiResult', () => {
      let res!: ApiResult<unknown>;
      api.get('algo').subscribe((r) => (res = r));

      http.expectOne(base + 'algo').error(new ProgressEvent('error'));

      expect(res.ok).toBeFalse();
      expect(res.status).toBe(0);
      expect(res.messageKey).toBeUndefined();
    });

    it('un error con cuerpo de texto no rompe (messageKey y detail quedan vacíos)', () => {
      let res!: ApiResult<unknown>;
      api.get('algo').subscribe((r) => (res = r));

      http.expectOne(base + 'algo').flush('Bad gateway', { status: 502, statusText: 'Bad Gateway' });

      expect(res.ok).toBeFalse();
      expect(res.status).toBe(502);
      expect(res.detail).toBeUndefined();
    });
  });

  describe('permiso', () => {
    it('un 403 al consultar activa sinPermiso', () => {
      expect(api.sinPermiso()).toBeFalse();
      api.get('drafts').subscribe();

      http.expectOne(base + 'drafts').flush({}, { status: 403, statusText: 'Forbidden' });

      expect(api.sinPermiso()).toBeTrue();
    });

    it('otros errores no activan sinPermiso', () => {
      api.get('drafts').subscribe();

      http.expectOne(base + 'drafts').flush({}, { status: 500, statusText: 'Server Error' });

      expect(api.sinPermiso()).toBeFalse();
    });

    it('un 403 en post no activa sinPermiso (solo las consultas lo hacen)', () => {
      api.post('drafts/1/approve').subscribe();

      http.expectOne(base + 'drafts/1/approve').flush({}, { status: 403, statusText: 'Forbidden' });

      expect(api.sinPermiso()).toBeFalse();
    });
  });

  describe('post', () => {
    it('envía el cuerpo y el token a la URL', () => {
      api.post('search/run', { filters: { a: 1 } }).subscribe();

      const req = http.expectOne(base + 'search/run');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ filters: { a: 1 } });
      expect(req.request.headers.get('Authorization')).toBe('Bearer abc.def.ghi123456');
      req.flush({ success: true });
    });

    it('sin cuerpo envía un objeto vacío', () => {
      api.post('drafts/1/approve').subscribe();

      const req = http.expectOne(base + 'drafts/1/approve');
      expect(req.request.body).toEqual({});
      req.flush({ success: true });
    });

    it('el registro de depuración enmascara el token y no lo imprime completo', () => {
      api.post('algo', { a: 1 }).subscribe();
      http.expectOne(base + 'algo').flush({ success: true });

      const impreso = JSON.stringify((console.log as jasmine.Spy).calls.allArgs());
      expect(impreso).toContain('[PIA] POST');
      expect(impreso).toContain('Bearer ***123456');
      expect(impreso).not.toContain('abc.def.ghi123456');
    });

    it('el registro de depuración no rompe sin token ni con cuerpos vacíos', () => {
      token = null;
      let res!: ApiResult<unknown>;

      api.post('algo').subscribe((r) => (res = r));
      http.expectOne(base + 'algo').flush({ success: true });

      expect(res.ok).toBeTrue();
      expect(JSON.stringify((console.log as jasmine.Spy).calls.allArgs())).toContain('false');
    });

    it('un error HTTP no lanza', () => {
      let res!: ApiResult<unknown>;
      api.post('algo', {}).subscribe((r) => (res = r));

      http.expectOne(base + 'algo').flush({ messageKey: 'k', detail: 'd' }, { status: 409, statusText: 'Conflict' });

      expect(res).toEqual({ ok: false, status: 409, messageKey: 'k', detail: 'd' });
    });
  });

  describe('put y patch', () => {
    it('put envía cuerpo y token', () => {
      api.put('config', { id: 1 }).subscribe();

      const req = http.expectOne(base + 'config');
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({ id: 1 });
      expect(req.request.headers.get('Authorization')).toBe('Bearer abc.def.ghi123456');
      req.flush({ success: true });
    });

    it('put con un 409 devuelve ok falso y status 409', () => {
      let res!: ApiResult<unknown>;
      api.put('config', {}).subscribe((r) => (res = r));

      http.expectOne(base + 'config').flush({}, { status: 409, statusText: 'Conflict' });

      expect(res.ok).toBeFalse();
      expect(res.status).toBe(409);
    });

    it('patch envía cuerpo y token', () => {
      api.patch('search/runs/3/schedule', { scheduled: true }).subscribe();

      const req = http.expectOne(base + 'search/runs/3/schedule');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ scheduled: true });
      req.flush({ success: true });
    });
  });
});
