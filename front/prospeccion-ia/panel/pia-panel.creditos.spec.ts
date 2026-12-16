import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { CreditSummary } from '../prospeccion-ia.models';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaPanelComponent } from './pia-panel.component';

function credito(extra: Partial<CreditSummary> = {}): CreditSummary {
  return { provider: 'APOLLO', period: '2026-11', credits: 10, monthlyBudget: 100, percentUsed: 10, perSearchRunLimit: 50, costUsd: null,
    providerRemaining: null, providerNote: null, status: 'OK', ...extra };
}

/** Créditos del mes, semáforo de rebote y baja, y envío del resumen semanal. */
describe('PiaPanelComponent (créditos y resumen por correo)', () => {
  let comp: PiaPanelComponent;
  let respuestaEnvio: { ok: boolean; status: number; data?: unknown; detail?: string; messageKey?: string };
  let respuestaCreditos: { ok: boolean; status: number; data?: unknown };
  let posts: string[];

  beforeEach(() => {
    posts = [];
    respuestaEnvio = { ok: true, status: 200, data: { sentTo: ['a@gtc.com'], failed: [] } };
    respuestaCreditos = { ok: true, status: 200, data: [credito()] };
    const api = {
      get: (ruta: string) => ruta === 'credits' ? of(respuestaCreditos) : of({ ok: false, status: 500 }),
      post: (ruta: string) => { posts.push(ruta); return of(respuestaEnvio); },
    };
    TestBed.configureTestingModule({ imports: [PiaPanelComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    comp = TestBed.createComponent(PiaPanelComponent).componentInstance;
  });

  describe('estado, proveedor y saldo', () => {
    it('estadoCredito traduce OK, WARNING y EXCEEDED', () => {
      expect(comp.estadoCredito(credito({ status: 'OK' }))).toEqual({ clase: 'ok', texto: 'OK' });
      expect(comp.estadoCredito(credito({ status: 'WARNING' }))).toEqual({ clase: 'medio', texto: 'Alerta' });
      expect(comp.estadoCredito(credito({ status: 'EXCEEDED' }))).toEqual({ clase: 'mal', texto: 'Sin Cupo' });
    });

    it('un estado desconocido se muestra tal cual y sin clase', () => {
      expect(comp.estadoCredito(credito({ status: 'RARO' }))).toEqual({ clase: '', texto: 'RARO' });
    });

    it('nombreProveedor pone el nombre bonito y deja otros tal cual', () => {
      expect(comp.nombreProveedor(credito({ provider: 'APOLLO' }))).toBe('Apollo');
      expect(comp.nombreProveedor(credito({ provider: 'HUNTER' }))).toBe('Hunter');
      expect(comp.nombreProveedor(credito({ provider: 'OTRO' }))).toBe('OTRO');
    });

    it('el saldo informado por el proveedor se muestra con formato', () => {
      expect(comp.saldo(credito({ provider: 'HUNTER', providerRemaining: 1234.5 }))).toBe(Number(1234.5).toLocaleString('es-CO', { maximumFractionDigits: 1 }));
      expect(comp.saldo(credito({ provider: 'HUNTER', providerRemaining: 0 }))).toBe('0');
    });

    it('sin saldo: Hunter dice que no se pudo leer y Apollo que no lo informa', () => {
      expect(comp.saldo(credito({ provider: 'HUNTER', providerRemaining: null }))).toBe('No se pudo leer');
      expect(comp.saldo(credito({ provider: 'APOLLO', providerRemaining: null }))).toBe('Apollo no lo informa');
    });

    it('porcentaje muestra el valor con coma decimal y "—" si no hay', () => {
      expect(comp.porcentaje(12.5)).toBe('12,5 %');
      expect(comp.porcentaje(null)).toBe('—');
    });
  });

  describe('semáforo de rebote (2 % y 5 %) y de baja (1 % y 3 %)', () => {
    it('rebote: sana hasta 2, revisar sobre 2 y alta sobre 5', () => {
      expect([comp.claseTasa(0, 2, 5), comp.textoTasa(0, 2, 5)]).toEqual(['ok', 'Sana']);
      expect([comp.claseTasa(2, 2, 5), comp.textoTasa(2, 2, 5)]).toEqual(['ok', 'Sana']);
      expect([comp.claseTasa(2.1, 2, 5), comp.textoTasa(2.1, 2, 5)]).toEqual(['medio', 'Revisar']);
      expect([comp.claseTasa(5, 2, 5), comp.textoTasa(5, 2, 5)]).toEqual(['medio', 'Revisar']);
      expect([comp.claseTasa(5.1, 2, 5), comp.textoTasa(5.1, 2, 5)]).toEqual(['mal', 'Alta']);
    });

    it('baja: sana hasta 1, revisar sobre 1 y alta sobre 3', () => {
      expect([comp.claseTasa(1, 1, 3), comp.textoTasa(1, 1, 3)]).toEqual(['ok', 'Sana']);
      expect([comp.claseTasa(1.5, 1, 3), comp.textoTasa(1.5, 1, 3)]).toEqual(['medio', 'Revisar']);
      expect([comp.claseTasa(3.5, 1, 3), comp.textoTasa(3.5, 1, 3)]).toEqual(['mal', 'Alta']);
    });

    it('sin dato no hay clase y dice "Sin Base"', () => {
      expect(comp.claseTasa(null, 2, 5)).toBe('');
      expect(comp.textoTasa(null, 2, 5)).toBe('Sin Base');
    });
  });

  describe('carga de créditos', () => {
    it('al abrir el resumen se cargan los créditos', () => {
      comp.soloResumen = true;
      comp.ngOnInit();

      expect(comp.creditos()?.length).toBe(1);
      expect(comp.errorCreditos()).toBeNull();
    });

    it('si fallan, queda el error y no se rompe el resto', () => {
      respuestaCreditos = { ok: false, status: 0 };
      comp.soloResumen = true;
      comp.ngOnInit();

      expect(comp.creditos()).toBeNull();
      expect(comp.errorCreditos()).toContain('No hay conexión');
    });

    it('una respuesta ok sin datos deja la lista vacía', () => {
      respuestaCreditos = { ok: true, status: 200 };
      comp.soloResumen = true;
      comp.ngOnInit();

      expect(comp.creditos()).toEqual([]);
    });
  });

  describe('enviar el resumen semanal', () => {
    it('éxito: llama al servicio y dice a quiénes llegó', () => {
      respuestaEnvio = { ok: true, status: 200, data: { sentTo: ['a@gtc.com', 'b@gtc.com'], failed: [] } };

      comp.enviarResumen();

      expect(posts).toEqual(['dashboard/weekly-summary/send']);
      expect(comp.avisoResumen()).toEqual({ tipo: 'success', titulo: 'Resumen Enviado', texto: 'Se envió a a@gtc.com, b@gtc.com.' });
      expect(comp.enviandoResumen()).toBeFalse();
    });

    it('éxito parcial: avisa a quiénes llegó y a quiénes no', () => {
      respuestaEnvio = { ok: true, status: 200, data: { sentTo: ['a@gtc.com'], failed: ['b@gtc.com'] } };

      comp.enviarResumen();

      expect(comp.avisoResumen()?.tipo).toBe('warning');
      expect(comp.avisoResumen()?.titulo).toBe('Resumen Enviado en Parte');
      expect(comp.avisoResumen()?.texto).toBe('Llegó a a@gtc.com; falló para b@gtc.com.');
    });

    it('si falló para todos dice que no llegó a nadie', () => {
      respuestaEnvio = { ok: true, status: 200, data: { sentTo: [], failed: ['a@gtc.com'] } };

      comp.enviarResumen();

      expect(comp.avisoResumen()?.texto).toBe('Llegó a nadie; falló para a@gtc.com.');
    });

    it('error: muestra el detalle del servicio', () => {
      respuestaEnvio = { ok: false, status: 500, detail: 'El buzón no responde' };

      comp.enviarResumen();

      expect(comp.avisoResumen()).toEqual({ tipo: 'error', titulo: 'No se Envió el Resumen', texto: 'El buzón no responde' });
      expect(comp.enviandoResumen()).toBeFalse();
    });

    it('error sin detalle: usa el texto genérico', () => {
      respuestaEnvio = { ok: false, status: 500 };

      comp.enviarResumen();

      expect(comp.avisoResumen()?.tipo).toBe('error');
      expect(comp.avisoResumen()?.texto).toBe('Ocurrió un error inesperado. Intente de nuevo.');
    });

    it('un envío nuevo borra el aviso anterior', () => {
      respuestaEnvio = { ok: false, status: 500 };
      comp.enviarResumen();
      respuestaEnvio = { ok: true, status: 200, data: { sentTo: ['a@gtc.com'], failed: [] } };

      comp.enviarResumen();

      expect(comp.avisoResumen()?.tipo).toBe('success');
    });
  });

  describe('permiso para configurar', () => {
    const botonEnviar = (f: { nativeElement: HTMLElement }) =>
      Array.from(f.nativeElement.querySelectorAll('button')).filter((b) => /enviar/i.test(b.textContent ?? ''));

    it('sin permiso, la plantilla no ofrece enviar el resumen', () => {
      const fixture = TestBed.createComponent(PiaPanelComponent);
      fixture.componentInstance.soloResumen = true;
      fixture.componentInstance.puedeConfigurar = false;
      fixture.detectChanges();

      expect(botonEnviar(fixture).length).toBe(0);
    });

    it('con permiso, la plantilla ofrece enviar el resumen', () => {
      const fixture = TestBed.createComponent(PiaPanelComponent);
      fixture.componentInstance.soloResumen = true;
      fixture.componentInstance.puedeConfigurar = true;
      fixture.detectChanges();

      expect(botonEnviar(fixture).length).toBeGreaterThan(0);
    });
  });
});
