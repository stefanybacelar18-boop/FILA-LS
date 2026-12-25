import { describe, expect, it } from 'vitest';
import { withInsensitiveContains } from './text-search';
import { clientIp } from './client-ip';
import { operationalDateRange } from '../utils/timezone';

describe('withInsensitiveContains', () => {
  it('alcança filtros aninhados e não mexe em datas nem em outros filtros', () => {
    const day = new Date();
    expect(
      withInsensitiveContains({
        date: { gte: day },
        status: 'EM_ANDAMENTO',
        OR: [{ name: { contains: 'feira' } }, { dealerships: { some: { city: { contains: 'x' } } } }],
      }),
    ).toEqual({
      date: { gte: day },
      status: 'EM_ANDAMENTO',
      OR: [
        { name: { contains: 'feira', mode: 'insensitive' } },
        { dealerships: { some: { city: { contains: 'x', mode: 'insensitive' } } } },
      ],
    });
  });
});

describe('clientIp', () => {
  it('não deixa o cliente trocar de IP pelo x-forwarded-for', () => {
    expect(clientIp({ 'cf-connecting-ip': '1.1.1.1', 'x-forwarded-for': '9.9.9.9, 1.1.1.1' })).toBe('1.1.1.1');
    expect(clientIp({ 'x-forwarded-for': '2.2.2.2, 3.3.3.3' })).toBe('2.2.2.2');
    expect(clientIp({}, '4.4.4.4')).toBe('4.4.4.4');
  });
});

describe('operationalDateRange', () => {
  it('inclui o último dia inteiro, no horário da Bahia', () => {
    const range = operationalDateRange('2026-12-01', '2026-12-24')!;
    expect(range.gte!.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(range.lte!.toISOString()).toBe('2026-12-25T02:59:59.999Z');
  });
  it('ignora datas vazias ou inválidas', () => {
    expect(operationalDateRange('', undefined)).toBeUndefined();
    expect(operationalDateRange('abc', '2026-13-45')).toBeUndefined();
  });
});
