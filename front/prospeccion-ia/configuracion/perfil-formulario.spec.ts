import { aFormulario, aPerfil, categoriasCubren, deLineas, leerPerfil, validarPerfil } from './perfil-formulario';

const RANGOS = ['1,10', '11,50', '51,200', '201,500'];

/** Perfil con la forma de docs/negocio/perfil-de-interes.json, recortado. */
function perfil(): Record<string, unknown> {
  return {
    version: 3,
    company: {
      name: 'GTC', description: 'Servicios tecnológicos.', valueProposition: 'Conectamos sistemas.',
      services: [{ name: 'Software a la medida', solves: 'Procesos manuales', bestFor: 'TI' }],
    },
    titles: {
      high: { seniorities: ['owner', 'c_suite'], titles: ['Gerente General', 'CEO'] },
      medium: { seniorities: ['manager'], titles: ['Gerente de Operaciones'] },
      low: { seniorities: ['senior'], titles: [] },
      excluded: { seniorities: ['intern'], titles: ['Practicante'] },
    },
    sectors: {
      high: [{ name: 'Salud', apolloIndustries: ['hospital & health care', 'medical practice'] }],
      medium: [], low: [],
      excluded: [{ name: 'Competencia', apolloIndustries: ['information technology & services'] }],
    },
    companySizes: { high: ['51,200'], medium: ['201,500'], low: ['11,50'], excluded: ['1,10', '10001,'] },
    locations: { high: ['Bogota, Colombia'], medium: [], low: ['Colombia'], excluded: [] },
    positiveSignals: ['Contrata personal de TI'],
    negativeSignals: ['Empresa en liquidación'],
    scoring: {
      criteria: [
        { key: 'title', label: 'Cargo', maxPoints: 60, high: [50, 60], medium: [30, 49], low: [10, 29], missingPoints: 15 },
        { key: 'sector', label: 'Sector', maxPoints: 40, high: [30, 40], medium: [20, 29], low: [5, 19], missingPoints: 10 },
      ],
      excludedPoints: 0,
      maxPenalty: 15,
      categories: [
        { code: 'A', label: 'Excelente', min: 80, max: 100 }, { code: 'B', label: 'Bueno', min: 60, max: 79 },
        { code: 'C', label: 'Dudoso', min: 40, max: 59 }, { code: 'D', label: 'No encaja', min: 0, max: 39 },
      ],
    },
    exclusions: {
      competitorDomains: [], excludedCompanyDomains: ['no-contactar.com.co'],
      freeEmailDomains: ['gmail.com', 'hotmail.com'], recontactAfterDays: 90,
    },
    claveNueva: { la: 'conserva' },
  };
}

describe('perfil-formulario (6.2)', () => {
  it('ida y vuelta sin cambios devuelve el mismo perfil, con las claves que el formulario no conoce', () => {
    const original = perfil();
    const form = aFormulario(original, RANGOS);

    expect(aPerfil(form, original)).toEqual(original);
  });

  it('el perfil aprobado es válido', () => {
    expect(validarPerfil(aFormulario(perfil(), RANGOS))).toEqual([]);
  });

  it('pasa los cambios del formulario al JSON', () => {
    const original = perfil();
    const form = aFormulario(original, RANGOS);
    form.cargos.high.titulos += '\nCTO\n\nceo';
    form.tamanos['1,10'] = '';
    form.tamanos['11,50'] = 'medium';
    form.sectores.medium.push({ name: 'Manufactura', industrias: 'machinery\n\nleisure, travel & tourism' });
    form.exclusiones.competidores = 'https://www.Competidor.com/\n@otro.co';

    const nuevo = aPerfil(form, original) as any;

    expect(nuevo.titles.high.titles).toEqual(['Gerente General', 'CEO', 'CTO']);
    expect(nuevo.companySizes.excluded).toEqual(['10001,']);
    expect(nuevo.companySizes.medium).toEqual(['11,50', '201,500']);
    expect(nuevo.companySizes.low).toEqual([]);
    expect(nuevo.sectors.medium).toEqual([{ name: 'Manufactura', apolloIndustries: ['machinery', 'leisure, travel & tourism'] }]);
    expect(nuevo.exclusions.competitorDomains).toEqual(['competidor.com', 'otro.co']);
    expect(nuevo.exclusions.ownDomains).toBeUndefined();
    expect(original['titles']).toEqual(perfil()['titles']);
  });

  it('señala lo que impide guardar', () => {
    const form = aFormulario(perfil(), RANGOS);
    form.empresa.nombre = ' ';
    form.exclusiones.excluidas = 'no es dominio';
    form.puntaje.criterios[0].maxPoints = 50;
    form.puntaje.criterios[1].high = [41, 30];
    form.puntaje.categorias[1].min = 61;

    const textos = validarPerfil(form).map((p) => p.texto).join(' | ');

    expect(textos).toContain('Falta el nombre de la empresa');
    expect(textos).toContain('no parece un dominio');
    expect(textos).toContain('suman 90');
    expect(textos).toContain('Sector: el rango de prioridad alta');
    expect(textos).toContain('sin huecos ni cruces');
  });

  it('las categorías cubren de 0 a 100 sin huecos ni cruces', () => {
    expect(categoriasCubren([{ code: 'A', label: '', min: 50, max: 100 }, { code: 'B', label: '', min: 0, max: 49 }])).toBeTrue();
    expect(categoriasCubren([{ code: 'A', label: '', min: 50, max: 100 }, { code: 'B', label: '', min: 0, max: 50 }])).toBeFalse();
    expect(categoriasCubren([{ code: 'A', label: '', min: 1, max: 100 }])).toBeFalse();
  });

  it('lee perfiles vacíos o dañados sin romper', () => {
    expect(leerPerfil('').error).toBeNull();
    expect(leerPerfil('[1]').error).toContain('no es un objeto');
    expect(leerPerfil('{malo').error).toContain('no es JSON válido');
    expect(deLineas(' a \n\nA\nb ')).toEqual(['a', 'b']);
  });
});
