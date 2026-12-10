import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaPanelComponent } from './pia-panel.component';

/** Resumen Semanal: meses desde noviembre de 2026 y semanas "Primera… Quinta" por día del mes (sin calendario). */
describe('PiaPanelComponent (Resumen Semanal)', () => {
  let comp: PiaPanelComponent;
  let consultas: Record<string, unknown>[];

  beforeEach(() => {
    consultas = [];
    const api = {
      get: (ruta: string, params: Record<string, unknown>) => {
        consultas.push({ ruta, ...params });
        return of({ ok: false, status: 500 });
      },
    };
    TestBed.configureTestingModule({ imports: [PiaPanelComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    comp = TestBed.createComponent(PiaPanelComponent).componentInstance;
    comp.soloResumen = true;
  });

  it('los meses empiezan en noviembre de 2026 y llegan hasta el mes actual, el más reciente primero', () => {
    const valores = comp.mesesSemana.map((m) => m.valor);

    expect(valores[valores.length - 1]).toBe('2026-11');
    expect(comp.mesesSemana[valores.length - 1].texto).toBe('Noviembre 2026');
    expect([...valores].sort().reverse()).toEqual(valores);
    expect(valores.every((v) => v >= '2026-11')).toBeTrue();
  });

  it('noviembre (30 días) tiene cinco semanas y la quinta va del 29 al 30', () => {
    comp.mesSemana = '2026-11';

    const textos = comp.semanasDelMes().map((s) => s.texto);

    expect(textos).toEqual(['Primera Semana (1 al 7)', 'Segunda Semana (8 al 14)', 'Tercera Semana (15 al 21)',
      'Cuarta Semana (22 al 28)', 'Quinta Semana (29 al 30)']);
  });

  it('sin mes elegido no hay semanas', () => {
    comp.mesSemana = '';

    expect(comp.semanasDelMes()).toEqual([]);
  });

  it('al abrir se elige el mes actual y la semana de hoy, y se consulta el resumen una vez', () => {
    comp.ngOnInit();

    expect(comp.mesSemana).toBe(comp.mesesSemana[0].valor);
    expect(comp.numeroSemana).toBeGreaterThanOrEqual(1);
    expect(comp.numeroSemana).toBeLessThanOrEqual(5);
    expect(consultas.filter((c) => c['ruta'] === 'dashboard').length).toBe(1);
  });

  it('la consulta del servicio lleva el rango de la semana elegida', () => {
    comp.mesSemana = '2026-11';
    comp.numeroSemana = 2;

    comp.buscarSemana();

    const d = consultas.find((c) => c['ruta'] === 'dashboard');
    expect(d?.['from']).toBe('2026-11-08');
    expect(d?.['to']).toBe('2026-11-14');
  });
});
