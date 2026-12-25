import { describe, expect, it } from 'vitest';
import { buildOperationInsights, daysFromToday, insightsText, type InsightInput } from './operation-insights';

const now = new Date('2026-12-24T22:30:00-03:00'); // já é dia 25 em UTC
const at = (day: string) => new Date(`${day}T06:00:00-03:00`);
const trip = (plate: string, ret: string, extra = {}) => ({
  id: plate,
  status: 'EM_ANDAMENTO',
  driverName: `MOTORISTA ${plate}`,
  departureAt: at('2026-12-22'),
  expectedReturn: at(ret),
  delayReason: null,
  vehicle: { id: plate, plate, owner: 'AG' },
  ...extra,
});
const empty: InsightInput = { openTrips: [], routes: [], vehicles: [], drivers: [], dock: [] };
const codes = (input: Partial<InsightInput>) =>
  buildOperationInsights({ ...empty, ...input }, now).insights.map((i) => i.code);

describe('resumo da operação', () => {
  it('não acusa nada quando está tudo certo', () => {
    const result = buildOperationInsights(empty, now);
    expect(result.insights).toEqual([]);
    expect(insightsText(result, now, { dock: false })).not.toContain('Precisa de atenção');
  });

  it('às 22h30, retorno de hoje ainda é de hoje, não atraso', () => {
    expect(daysFromToday(at('2026-12-24'), now)).toBe(0);
    const { counts } = buildOperationInsights({ ...empty, openTrips: [trip('AAA', '2026-12-24')] }, now);
    expect(counts).toMatchObject({ overdue: 0, returnsToday: 1 });
  });

  it('separa atraso sem justificativa do justificado', () => {
    expect(
      codes({ openTrips: [trip('AAA', '2026-12-23'), trip('BBB', '2026-12-23', { delayReason: 'chuva' })] }),
    ).toEqual(['atraso-sem-justificativa', 'atraso-justificado']);
  });

  it('acha placa e motorista em duas viagens sem repetir o mesmo caso', () => {
    expect(codes({ openTrips: [trip('AAA', '2026-12-26'), trip('AAA', '2026-12-27')] })).toEqual(['placa-duas-viagens']);
    expect(
      codes({ openTrips: [trip('AAA', '2026-12-26', { driverName: 'JOSE' }), trip('BBB', '2026-12-26', { driverName: ' jose ' })] }),
    ).toEqual(['motorista-duas-viagens']);
  });

  it('só cobra matrícula de motorista da frota LSL', () => {
    const lsl = trip('AAA', '2026-12-26', { driverName: 'JOSE', vehicle: { id: 'AAA', plate: 'AAA', owner: 'LSL' } });
    const jose = { id: '1', name: 'JOSE', matricula: null as string | null };
    expect(codes({ openTrips: [lsl], drivers: [jose] })).toEqual(['sem-matricula']);
    expect(codes({ openTrips: [lsl], drivers: [{ ...jose, matricula: '123' }] })).toEqual([]);
    expect(codes({ openTrips: [trip('BBB', '2026-12-26')] })).toEqual([]);
  });

  it('acha situação de placa que não bate com as viagens', () => {
    const v = (id: string, status: string) => ({ id, plate: id, status, active: true });
    expect(
      codes({ openTrips: [trip('AAA', '2026-12-26')], vehicles: [v('AAA', 'DISPONIVEL'), v('BBB', 'EM_VIAGEM')] }),
    ).toEqual(['em-viagem-sem-viagem', 'livre-com-viagem']);
  });

  it('avisa vencimento só do que ainda não saiu', () => {
    const r = (status: string) => ({ name: status, date: at('2026-12-26'), status, priorityExpiryDate: at('2026-12-25'), openTrips: 1 });
    expect(codes({ routes: [r('RASCUNHO'), r('EM_ANDAMENTO')] })).toEqual(['vencimento']);
  });

  it('avisa espera longa na doca', () => {
    const d = (minuta: string, arrived: string) => ({
      minuta, status: 'AGUARDANDO', dock: null, calledAt: null, arrivedAt: new Date(`2026-12-24T${arrived}:00-03:00`),
    });
    const [insight] = buildOperationInsights({ ...empty, dock: [d('1', '20:00'), d('2', '22:00')] }, now).insights;
    expect(insight.items).toEqual(['1']);
  });
});
