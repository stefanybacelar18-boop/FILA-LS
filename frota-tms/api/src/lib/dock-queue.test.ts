import { describe, expect, it } from 'vitest';
import {
  DOCK_ACTIONS,
  isValidPlate,
  maskPlate,
  normalizeDock,
  normalizePhone,
  patchForAction,
  queuePosition,
  startOfYardDay,
  waitingQueue,
} from './dock-queue';

const at = (hm: string) => new Date(`2026-12-24T${hm}:00-03:00`);
const entry = (id: string, arrived: string | null, extra = {}) => ({
  id,
  status: 'AGUARDANDO',
  priority: false,
  arrivedAt: arrived ? at(arrived) : null,
  createdAt: at('05:00'),
  ...extra,
});

describe('ordem da fila', () => {
  it('segue a chegada no pátio e põe a prioridade na frente', () => {
    const list = [entry('b', '09:00'), entry('a', '08:00'), entry('p', '10:00', { priority: true })];
    expect(waitingQueue(list).map((e) => e.id)).toEqual(['p', 'a', 'b']);
  });

  it('só conta quem está aguardando', () => {
    const list = [
      entry('chamado', '07:00', { status: 'CHAMADO' }),
      entry('viagem', null, { status: 'EM_VIAGEM' }),
      entry('ausente', '07:30', { status: 'AUSENTE' }),
      entry('a', '08:00'),
    ];
    expect(queuePosition(list, 'a')).toBe(1);
    expect(queuePosition(list, 'viagem')).toBeNull();
    expect(queuePosition(list, 'ausente')).toBeNull();
  });
});

describe('ações', () => {
  it('ausente e voltar liberam a doca e preservam a chegada', () => {
    for (const action of ['ausente', 'voltar'] as const) {
      const patch = patchForAction(action, at('10:00'));
      expect(patch.dock).toBeNull();
      expect(patch).not.toHaveProperty('arrivedAt');
    }
  });

  it('não finaliza sem ter iniciado e não cancela durante a descarga', () => {
    expect(DOCK_ACTIONS.finalizar.from).toEqual(['EM_DESCARGA']);
    expect(DOCK_ACTIONS.cancelar.from).not.toContain('EM_DESCARGA');
  });
});

describe('dados do veículo', () => {
  it('aceita placa antiga e Mercosul', () => {
    expect(isValidPlate('abc-1234')).toBe(true);
    expect(isValidPlate('ABC1D23')).toBe(true);
    expect(isValidPlate('AB12345')).toBe(false);
  });

  it('mostra só o final da placa em tela pública', () => {
    expect(maskPlate('ABC1D23')).toBe('•••1D23');
  });

  it('trata "Doca 3", "doca 3" e "3" como a mesma doca', () => {
    expect(new Set(['Doca 3', 'doca 3', ' 3 '].map(normalizeDock)).size).toBe(1);
  });

  it('compara telefone com e sem +55', () => {
    expect(normalizePhone('+55 (71) 90000-0001')).toBe(normalizePhone('71900000001'));
  });
});

describe('dia do pátio', () => {
  it('vira à meia-noite de Brasília, não à meia-noite UTC', () => {
    expect(startOfYardDay(at('22:30')).toISOString()).toBe('2026-12-24T03:00:00.000Z');
    expect(startOfYardDay(at('00:10')).toISOString()).toBe('2026-12-24T03:00:00.000Z');
  });
});
