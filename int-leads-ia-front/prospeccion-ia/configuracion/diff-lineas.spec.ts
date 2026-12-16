import { diffLineas, plegar, resumenDiff } from './diff-lineas';

describe('diff-lineas', () => {
  it('textos iguales: todo igual, sin agregadas ni quitadas', () => {
    const d = diffLineas('a\nb\nc', 'a\nb\nc');
    expect(d.every((l) => l.tipo === 'igual')).toBeTrue();
    expect(resumenDiff(d)).toEqual({ agregadas: 0, quitadas: 0 });
  });

  it('marca la línea cambiada como quitada (la vieja) y agregada (la nueva), en ese orden', () => {
    const d = diffLineas('hola\nmundo\nfin', 'hola\nGTC\nfin');
    expect(d).toEqual([
      { tipo: 'igual', texto: 'hola' },
      { tipo: 'quitada', texto: 'mundo' },
      { tipo: 'agregada', texto: 'GTC' },
      { tipo: 'igual', texto: 'fin' },
    ]);
  });

  it('líneas añadidas al final y quitadas al inicio', () => {
    const d = diffLineas('x\na', 'a\nb');
    expect(d).toEqual([
      { tipo: 'quitada', texto: 'x' },
      { tipo: 'igual', texto: 'a' },
      { tipo: 'agregada', texto: 'b' },
    ]);
    expect(resumenDiff(d)).toEqual({ agregadas: 1, quitadas: 1 });
  });

  it('acepta vacíos, null y saltos de línea de Windows', () => {
    expect(diffLineas(null, 'a\r\nb')).toEqual([{ tipo: 'agregada', texto: 'a' }, { tipo: 'agregada', texto: 'b' }]);
    expect(diffLineas('a', undefined)).toEqual([{ tipo: 'quitada', texto: 'a' }]);
    expect(diffLineas('', '')).toEqual([]);
  });

  it('textos enormes no calculan el LCS: todo lo viejo quitado y todo lo nuevo agregado', () => {
    const grande = Array.from({ length: 2100 }, (_, k) => `l${k}`).join('\n');
    const d = diffLineas(grande, grande + '\nfin');
    expect(resumenDiff(d)).toEqual({ agregadas: 2101, quitadas: 2100 });
  });

  it('plegar deja 3 líneas de contexto y resume el resto', () => {
    const antes = Array.from({ length: 20 }, (_, k) => `l${k}`).join('\n');
    const despues = antes.replace('l10', 'CAMBIO');
    const p = plegar(diffLineas(antes, despues));
    expect(p[0]).toEqual({ tipo: 'pliegue', texto: '7 líneas sin cambios' });
    expect(p.filter((l) => l.tipo === 'igual').length).toBe(6);
    expect(p[p.length - 1]).toEqual({ tipo: 'pliegue', texto: '6 líneas sin cambios' });
  });

  it('plegar con una sola línea oculta lo dice en singular y sin cambios no deja nada visible', () => {
    const p = plegar(diffLineas('a\nb\nc\nd\ne', 'a\nb\nc\nd\nX'), 3);
    expect(p[0]).toEqual({ tipo: 'pliegue', texto: '1 línea sin cambios' });
    expect(plegar(diffLineas('a\nb', 'a\nb'))).toEqual([{ tipo: 'pliegue', texto: '2 líneas sin cambios' }]);
  });
});
