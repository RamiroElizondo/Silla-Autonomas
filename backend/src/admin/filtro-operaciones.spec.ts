import { BadRequestException } from '@nestjs/common';
import { construirFiltroOperaciones, inicioEnArgentina } from './filtro-operaciones';

// Jueves 10/12/2026 15:00 en Argentina (18:00 UTC).
const AHORA = new Date('2026-12-10T18:00:00Z');

describe('inicioEnArgentina', () => {
  it('día: medianoche de Argentina (03:00 UTC)', () => {
    expect(inicioEnArgentina(AHORA, 'dia').toISOString()).toBe('2026-12-10T03:00:00.000Z');
  });

  it('semana: el lunes de esa semana', () => {
    expect(inicioEnArgentina(AHORA, 'semana').toISOString()).toBe('2026-12-07T03:00:00.000Z');
  });

  it('semana: un domingo cuenta como el final de la semana que empezó el lunes anterior', () => {
    const domingo = new Date('2026-12-13T20:00:00Z');
    expect(inicioEnArgentina(domingo, 'semana').toISOString()).toBe('2026-12-07T03:00:00.000Z');
  });

  it('semana: un lunes empieza su propia semana', () => {
    const lunes = new Date('2026-12-07T10:00:00Z');
    expect(inicioEnArgentina(lunes, 'semana').toISOString()).toBe('2026-12-07T03:00:00.000Z');
  });

  it('semana que cruza de mes', () => {
    const jueves = new Date('2026-10-01T15:00:00Z');
    expect(inicioEnArgentina(jueves, 'semana').toISOString()).toBe('2026-09-28T03:00:00.000Z');
  });

  it('a las 23:30 de Argentina sigue siendo el mismo día (ya es el día siguiente en UTC)', () => {
    const noche = new Date('2026-12-11T02:30:00Z'); // 10/12 23:30 AR
    expect(inicioEnArgentina(noche, 'dia').toISOString()).toBe('2026-12-10T03:00:00.000Z');
  });

  it('mes: el día 1', () => {
    expect(inicioEnArgentina(AHORA, 'mes').toISOString()).toBe('2026-12-01T03:00:00.000Z');
  });
});

describe('construirFiltroOperaciones', () => {
  it('sin filtros: where vacío (mismo listado que antes)', () => {
    expect(construirFiltroOperaciones({}, AHORA)).toEqual({});
  });

  it('hoy / semana / mes: solo cota inferior', () => {
    expect(construirFiltroOperaciones({ periodo: 'hoy' }, AHORA)).toEqual({
      creadaEn: { gte: new Date('2026-12-10T03:00:00Z') },
    });
    expect(construirFiltroOperaciones({ periodo: 'semana' }, AHORA)).toEqual({
      creadaEn: { gte: new Date('2026-12-07T03:00:00Z') },
    });
    expect(construirFiltroOperaciones({ periodo: 'mes' }, AHORA)).toEqual({
      creadaEn: { gte: new Date('2026-12-01T03:00:00Z') },
    });
  });

  it('rango: desde y hasta inclusive, en hora de Argentina', () => {
    expect(
      construirFiltroOperaciones({ periodo: 'rango', desde: '2026-12-01', hasta: '2026-12-05' }, AHORA),
    ).toEqual({
      creadaEn: {
        gte: new Date('2026-12-01T03:00:00Z'),
        lt: new Date('2026-12-06T03:00:00Z'),
      },
    });
  });

  it('rango con un mismo día en desde y hasta: ese día completo', () => {
    expect(
      construirFiltroOperaciones({ periodo: 'rango', desde: '2026-12-05', hasta: '2026-12-05' }, AHORA),
    ).toEqual({
      creadaEn: { gte: new Date('2026-12-05T03:00:00Z'), lt: new Date('2026-12-06T03:00:00Z') },
    });
  });

  it('rango con una sola punta', () => {
    expect(construirFiltroOperaciones({ periodo: 'rango', hasta: '2026-12-05' }, AHORA)).toEqual({
      creadaEn: { lt: new Date('2026-12-06T03:00:00Z') },
    });
    expect(construirFiltroOperaciones({ periodo: 'rango' }, AHORA)).toEqual({});
  });

  it('desde/hasta se ignoran si el período no es rango', () => {
    expect(
      construirFiltroOperaciones({ periodo: 'hoy', desde: '2020-01-01', hasta: '2020-01-02' }, AHORA),
    ).toEqual({ creadaEn: { gte: new Date('2026-12-10T03:00:00Z') } });
  });

  it('rango invertido: 400', () => {
    expect(() =>
      construirFiltroOperaciones({ periodo: 'rango', desde: '2026-12-06', hasta: '2026-12-05' }, AHORA),
    ).toThrow(BadRequestException);
  });

  it('fecha imposible (31 de febrero): 400', () => {
    expect(() =>
      construirFiltroOperaciones({ periodo: 'rango', desde: '2026-02-31' }, AHORA),
    ).toThrow(BadRequestException);
  });

  it('opción 1 / 2: por la opción cobrada, sin manuales', () => {
    expect(construirFiltroOperaciones({ opcion: '1' }, AHORA)).toEqual({ opcion: 1, esManual: false });
    expect(construirFiltroOperaciones({ opcion: '2' }, AHORA)).toEqual({ opcion: 2, esManual: false });
  });

  it('manual: solo activaciones manuales', () => {
    expect(construirFiltroOperaciones({ opcion: 'manual' }, AHORA)).toEqual({ esManual: true });
  });

  it('estado "en curso": todos los estados intermedios juntos', () => {
    expect(construirFiltroOperaciones({ estado: 'en_curso' }, AHORA)).toEqual({
      estado: {
        in: ['PENDIENTE', 'ESPERANDO_CONFIRMACION', 'ESPERANDO_ENERGIA', 'ACTIVA', 'SALIDA'],
      },
    });
    expect(construirFiltroOperaciones({ estado: 'cancelada' }, AHORA)).toEqual({
      estado: { in: ['CANCELADA'] },
    });
  });

  it('estado y combinación de filtros', () => {
    expect(
      construirFiltroOperaciones({ periodo: 'mes', opcion: '2', estado: 'completada' }, AHORA),
    ).toEqual({
      creadaEn: { gte: new Date('2026-12-01T03:00:00Z') },
      opcion: 2,
      esManual: false,
      estado: { in: ['COMPLETADA'] },
    });
  });
});
