import {
  AVISOS_BORRADOR, CARGOS_COMUNES, ESTADOS_BORRADOR, ESTADOS_BUSQUEDA, ESTADOS_CREDITO, MENSAJES, NIVELES_APOLLO, PAISES_APOLLO, PRIORIDADES,
  RESULTADOS_BUSQUEDA, TAMANOS_APOLLO, hoyColombia, numero, partesFecha, porcentaje, textoError,
} from './prospeccion-ia.textos';

/** Funciones puras y tablas de textos de Prospección IA. */
describe('prospeccion-ia.textos', () => {
  describe('textoError', () => {
    it('sin conexión (estado 0) dice que no hay conexión, sin importar el resto', () => {
      expect(textoError({ ok: false, status: 0, messageKey: 'lblNotFound' })).toBe('No hay conexión con Prospección IA. Revise su red e intente de nuevo.');
    });

    it('una clave conocida usa su mensaje fijo', () => {
      expect(textoError({ ok: false, status: 404, messageKey: 'lblNotFound' })).toBe('No se encontró el registro.');
      expect(textoError({ ok: false, status: 409, messageKey: 'lblConflict', detail: 'otro' })).toBe(MENSAJES['lblConflict']);
    });

    it('una clave desconocida usa el detalle del servicio', () => {
      expect(textoError({ ok: false, status: 500, messageKey: 'lblRara', detail: 'Detalle propio' })).toBe('Detalle propio');
    });

    it('sin clave ni detalle usa el error inesperado', () => {
      expect(textoError({ ok: false, status: 500 })).toBe(MENSAJES['lblUnexpectedError']);
    });
  });

  describe('partesFecha', () => {
    it('separa fecha, hora y día de la semana', () => {
      expect(partesFecha('2026-11-24T07:30:00')).toEqual({ fecha: '24/11/2026', hora: '07:30', dia: 'martes' });
    });

    it('una fecha sin hora usa 00:00', () => {
      expect(partesFecha('2026-11-29')).toEqual({ fecha: '29/11/2026', hora: '00:00', dia: 'domingo' });
    });

    it('cubre todos los días de la semana', () => {
      const dias = ['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28']
        .map((f) => partesFecha(f).dia);

      expect(dias).toEqual(['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']);
    });

    it('nulo, indefinido o vacío devuelven guiones', () => {
      const vacio = { fecha: '—', hora: '—', dia: '' };

      expect(partesFecha(null)).toEqual(vacio);
      expect(partesFecha(undefined)).toEqual(vacio);
      expect(partesFecha('')).toEqual(vacio);
    });
  });

  describe('numero', () => {
    it('formatea con separador de miles de es-CO', () => {
      expect(numero(1234567)).toBe(Number(1234567).toLocaleString('es-CO'));
    });

    it('respeta los decimales máximos pedidos', () => {
      expect(numero(12.3456, 2)).toBe(Number(12.3456).toLocaleString('es-CO', { maximumFractionDigits: 2 }));
      expect(numero(12.6)).toBe(Number(13).toLocaleString('es-CO'));
    });

    it('cero se muestra como 0 y nulo o indefinido como guion', () => {
      expect(numero(0)).toBe('0');
      expect(numero(null)).toBe('—');
      expect(numero(undefined)).toBe('—');
    });
  });

  describe('porcentaje', () => {
    it('usa coma decimal y el símbolo con espacio', () => {
      expect(porcentaje(12.5)).toBe('12,5 %');
      expect(porcentaje(0)).toBe('0 %');
    });

    it('nulo o indefinido es un guion', () => {
      expect(porcentaje(null)).toBe('—');
      expect(porcentaje(undefined)).toBe('—');
    });
  });

  describe('hoyColombia', () => {
    it('da la fecha de hoy como AAAA-MM-DD', () => {
      expect(hoyColombia()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('coincide con la fecha de Bogotá', () => {
      const esperado = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

      expect(hoyColombia()).toBe(esperado);
    });

    it('usa la hora de Colombia (UTC-5) aunque en UTC ya sea el día siguiente', () => {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date('2026-12-02T03:00:00Z'));
      try {
        expect(hoyColombia()).toBe('2026-12-01');
      } finally {
        jasmine.clock().uninstall();
      }
    });
  });

  describe('tablas fijas', () => {
    it('las prioridades van de alta a excluidos', () => {
      expect(PRIORIDADES.map(([clave]) => clave)).toEqual(['high', 'medium', 'low', 'excluded']);
    });

    it('los estados del borrador y de la búsqueda tienen texto', () => {
      expect(ESTADOS_BORRADOR['1'].texto).toBe('Por Revisar');
      expect(ESTADOS_BUSQUEDA['3']).toBe('Terminada');
      expect(ESTADOS_CREDITO['EXCEEDED'].texto).toBe('Sin Cupo');
      expect(RESULTADOS_BUSQUEDA['CREADO'].clase).toBe('success');
    });

    it('cada aviso del borrador tiene un texto no vacío', () => {
      expect(Object.keys(AVISOS_BORRADOR).length).toBeGreaterThan(0);
      Object.values(AVISOS_BORRADOR).forEach((t) => expect(t.length).toBeGreaterThan(0));
    });

    it('los niveles y tamaños de Apollo no repiten claves', () => {
      const unica = (lista: [string, string][]) => new Set(lista.map(([c]) => c)).size === lista.length;

      expect(unica(NIVELES_APOLLO)).toBeTrue();
      expect(unica(TAMANOS_APOLLO)).toBeTrue();
    });

    it('cada cargo se busca en español y en inglés', () => {
      CARGOS_COMUNES.forEach((c) => {
        expect(c.valores.length).toBe(2);
        expect(c.valores[0]).toBe(c.texto);
      });
    });

    it('cada país trae ciudades en formato "Ciudad, País"', () => {
      PAISES_APOLLO.forEach((p) => {
        expect(p.ciudades.length).toBeGreaterThan(0);
        p.ciudades.forEach(([, valor]) => expect(valor).toContain(', '));
      });
    });
  });
});
