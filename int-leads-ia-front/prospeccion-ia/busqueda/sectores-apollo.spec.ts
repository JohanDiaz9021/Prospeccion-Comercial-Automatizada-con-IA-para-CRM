import { nombreSectorEs, sinTildes, traducirSectores } from './sectores-apollo';

describe('sectores de Apollo en español', () => {
  it('traduce "salud" a todos los sectores de salud', () => {
    expect(traducirSectores('salud').apollo).toEqual([
      'hospital & health care', 'medical practice', 'pharmaceuticals', 'medical devices', 'health, wellness & fitness']);
  });

  it('no importan las tildes, las mayúsculas ni cómo se separan', () => {
    expect(traducirSectores('Tecnología').apollo).toEqual(traducirSectores('tecnologico').apollo);
    expect(traducirSectores('banca, seguros').apollo).toEqual(['banking', 'insurance']);
    expect(traducirSectores('Construcción\nBanca').apollo).toEqual(['construction', 'banking']);
  });

  it('respeta un nombre de Apollo y no repite sectores', () => {
    expect(traducirSectores('hospital & health care, salud').apollo[0]).toBe('hospital & health care');
    const r = traducirSectores('salud, clinicas');
    expect(new Set(r.apollo).size).toBe(r.apollo.length);
  });

  it('dice qué no entendió, para no mandar a Apollo un sector que daría 0 personas', () => {
    const r = traducirSectores('xyzabc, banca');
    expect(r.noReconocidos).toEqual(['xyzabc']);
    expect(r.apollo).toEqual(['banking']);
  });

  it('vacío no es un error: se busca en todos los sectores', () => {
    expect(traducirSectores('')).toEqual({ apollo: [], entendidos: [], noReconocidos: [] });
    expect(traducirSectores(null).apollo).toEqual([]);
  });

  it('muestra los sectores en español y deja tal cual los desconocidos', () => {
    expect(nombreSectorEs('banking')).toBe('Banca');
    expect(nombreSectorEs('sector raro')).toBe('sector raro');
    expect(sinTildes('  Ingeniería   Civil ')).toBe('ingenieria civil');
  });
});
