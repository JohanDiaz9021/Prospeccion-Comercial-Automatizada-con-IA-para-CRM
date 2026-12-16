import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { Draft } from '../prospeccion-ia.models';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { hoyColombia } from '../prospeccion-ia.textos';
import { PiaBandejaComponent } from './pia-bandeja.component';

function borrador(id: number, nombre: string, cargo: string, empresa: string, fecha: string): Draft {
  return { id, pmLeafletContactId: id, subject: `Asunto ${id}`, body: '<p>x</p>', bodyText: 'x', version: 1, statusCode: '1',
    editedByHuman: false, model: null, promptVersion: null, words: 100, warnings: [], contactName: nombre, contactTitle: cargo,
    contactEmail: null, organizationName: empresa, createdDate: `${fecha}T10:00:00`, discardReason: null, scheduledAt: null, versions: 1 };
}

function dia(base: string, mas: number): string {
  const f = new Date(`${base}T12:00:00Z`);
  f.setUTCDate(f.getUTCDate() + mas);
  return f.toISOString().slice(0, 10);
}

/** Filtros de Correos por Aprobar: nombre, cargo, empresa y fecha se aplican sobre los borradores traídos del servicio. */
describe('PiaBandejaComponent (filtros)', () => {
  const hoy = hoyColombia();
  let lista: Draft[];
  let comp: PiaBandejaComponent;
  let consultas: Record<string, unknown>[];

  const nombres = () => (comp.pagina()?.content ?? []).map((d) => d.contactName);

  beforeEach(() => {
    lista = [
      borrador(1, 'Gina Giraldo', 'Gerente / Manager', 'Bogota Laser Ocular Surgery Center', hoy),
      borrador(2, 'Carlos Pérez', 'Director de Tecnología', 'Clínica del Norte', dia(hoy, -1)),
      borrador(3, 'Ana Gómez', 'Gerente Financiera', 'Constructora Andina', dia(hoy, -20)),
    ];
    consultas = [];
    const api = {
      get: (ruta: string, params: Record<string, unknown>) => {
        if (ruta === 'drafts') {
          consultas.push(params);
          return of({ ok: true, status: 200, data: { content: lista, totalElements: lista.length, number: 0, size: 20, first: true, last: true } });
        }
        return of({ ok: false, status: 500 });
      },
    };
    TestBed.configureTestingModule({ imports: [PiaBandejaComponent], providers: [{ provide: ProspeccionIaApiService, useValue: api }] });
    comp = TestBed.createComponent(PiaBandejaComponent).componentInstance;
  });

  it('sin filtros pide la página al servicio tal cual', () => {
    comp.cargar(0);

    expect(consultas[0]).toEqual({ status: '1', page: 0, size: 20 });
    expect(nombres().length).toBe(3);
  });

  it('con un filtro pide hasta 500 y filtra en pantalla', () => {
    comp.filtroEmpresa = 'clinica';
    comp.cargar(0);

    expect(consultas[0]).toEqual({ status: '1', page: 0, size: 500 });
    expect(nombres()).toEqual(['Carlos Pérez']);
  });

  it('Nombre busca solo en el nombre, sin importar tildes ni mayúsculas', () => {
    comp.filtroContacto = 'perez';
    comp.cargar(0);
    expect(nombres()).toEqual(['Carlos Pérez']);

    comp.filtroContacto = 'gerente';
    comp.cargar(0);
    expect(nombres()).toEqual([]);
  });

  it('Cargo busca solo en el cargo', () => {
    comp.filtroCargo = 'gerente';
    comp.cargar(0);

    expect(nombres()).toEqual(['Gina Giraldo', 'Ana Gómez']);
  });

  it('Empresa busca en el nombre de la empresa', () => {
    comp.filtroEmpresa = 'andina';
    comp.cargar(0);

    expect(nombres()).toEqual(['Ana Gómez']);
  });

  it('los filtros se combinan', () => {
    comp.filtroCargo = 'gerente';
    comp.filtroEmpresa = 'laser';
    comp.cargar(0);

    expect(nombres()).toEqual(['Gina Giraldo']);
  });

  it('Fecha: Hoy y Ayer', () => {
    comp.filtroFecha = 'hoy';
    comp.cargar(0);
    expect(nombres()).toEqual(['Gina Giraldo']);

    comp.filtroFecha = 'ayer';
    comp.cargar(0);
    expect(nombres()).toEqual(['Carlos Pérez']);
  });

  it('Fecha: últimos 7 días deja fuera lo de hace 20 días, y últimos 30 lo incluye', () => {
    comp.filtroFecha = '7';
    comp.cargar(0);
    expect(nombres()).toEqual(['Gina Giraldo', 'Carlos Pérez']);

    comp.filtroFecha = '30';
    comp.cargar(0);
    expect(nombres().length).toBe(3);
  });

  it('Limpiar Filtros borra todo y vuelve a Por Revisar', () => {
    comp.estado = '2';
    comp.filtroContacto = 'gina';
    comp.filtroCargo = 'gerente';
    comp.filtroEmpresa = 'laser';
    comp.filtroFecha = 'hoy';

    comp.limpiarFiltros();

    expect([comp.estado, comp.filtroContacto, comp.filtroCargo, comp.filtroEmpresa, comp.filtroFecha]).toEqual(['1', '', '', '', '']);
    expect(nombres().length).toBe(3);
  });

  it('con filtros la paginación se hace en pantalla de 20 en 20', () => {
    lista = Array.from({ length: 45 }, (_, i) => borrador(i + 1, `Persona ${i + 1}`, 'Gerente', 'Empresa', hoy));
    comp.filtroCargo = 'gerente';

    comp.cargar(0);
    expect(comp.pagina()?.content.length).toBe(20);
    expect(comp.pagina()?.totalElements).toBe(45);
    expect(comp.pagina()?.last).toBeFalse();

    comp.cargar(2);
    expect(comp.pagina()?.content.length).toBe(5);
    expect(comp.pagina()?.last).toBeTrue();
  });
});
