import { describe, expect, it } from 'vitest';
import { MinutaSheetError, daysUntilExpiry, expiresTomorrow, normalizeMinuta, parseExpiry, parseMinutaSheet } from './dock-minuta';
import { checkGeofence } from './dock-geofence';
import { isPushEndpoint } from './push-endpoint';
import { waitingQueue } from './dock-queue';
import { roleCanReach } from './role-scope';

describe('planilha de minutas', () => {
  it('ConsultaGeralMotos: conta uma moto por linha e pega o menor vencimento', () => {
    const { rows, skipped } = parseMinutaSheet([
      ['Relatório'],
      ['MINUTA', 'CHASSI', 'CIDADE', 'VENCIMENTO NF'],
      ['480 101', 'X1', 'SALVADOR', 46380],
      ['480101', 'X2', 'SALVADOR', '20/12/2026'],
      ['480101', 'X3', 'Euclides da Cunha', '01/12/2026'],
      ['', 'X4', 'SALVADOR', ''],
      ['480102', 'X5', 'SALVADOR', ''],
      ['', '', '', ''],
    ]);
    expect(rows).toEqual([
      { minuta: '480101', motoCount: 3, earliestExpiry: '2026-12-20' },
      { minuta: '480102', motoCount: 1, earliestExpiry: null },
    ]);
    expect(skipped).toBe(1);
  });

  it('tabela simples: soma a quantidade', () => {
    const { rows } = parseMinutaSheet([['Minuta', 'Qtd', 'Vencimento'], [480103, 40, '2026-12-30'], [480103, '22', '']]);
    expect(rows).toEqual([{ minuta: '480103', motoCount: 62, earliestExpiry: '2026-12-30' }]);
  });

  it('recusa planilha sem minuta ou sem quantidade, em vez de adivinhar', () => {
    expect(() => parseMinutaSheet([['Nome', 'Valor'], ['a', 1]])).toThrow(MinutaSheetError);
    expect(() => parseMinutaSheet([['Minuta', 'Cidade'], ['1234', 'X']])).toThrow(MinutaSheetError);
    expect(() => parseMinutaSheet([])).toThrow(MinutaSheetError);
  });

  it('lê datas sem trocar o dia e ignora data impossível', () => {
    expect(parseExpiry(46380)).toBe('2026-12-24');
    expect(parseExpiry(46380.99)).toBe('2026-12-24');
    expect(parseExpiry('5/1/27')).toBe('2027-01-05');
    expect(parseExpiry('31/02/2027')).toBeNull();
    expect(parseExpiry('a combinar')).toBeNull();
  });

  it('prioriza só a nota que vence amanhã', () => {
    expect(expiresTomorrow('2026-12-26', '2026-12-25')).toBe(true);
    expect(expiresTomorrow('2026-12-25', '2026-12-25')).toBe(false);
    expect(daysUntilExpiry('2027-01-01', '2026-12-31')).toBe(1);
    expect(normalizeMinuta(' ab 12 ')).toBe('AB12');
  });
});

describe('ordem com vencimento', () => {
  it('prioridade, vencimento mais próximo e só então a chegada', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 25, h));
    const e = (id: string, h: number, extra = {}) => ({ id, status: 'AGUARDANDO', priority: false, arrivedAt: at(h), createdAt: at(1), ...extra });
    const order = waitingQueue([
      e('sem', 8),
      e('longe', 9, { earliestExpiry: '2027-01-10' }),
      e('perto', 11, { earliestExpiry: '2026-12-28' }),
      e('perto-antes', 10, { earliestExpiry: '2026-12-28' }),
      e('prioridade', 12, { priority: true }),
    ]).map((x) => x.id);
    expect(order).toEqual(['prioridade', 'perto-antes', 'perto', 'longe', 'sem']);
  });
});

describe('cerca do pátio', () => {
  const fence = { lat: -12.9, lng: -38.4, radius: 200 };
  it('mede a distância e limita a folga da precisão', () => {
    expect(checkGeofence(fence, { lat: -12.901, lng: -38.4 }).inside).toBe(true);
    expect(checkGeofence(fence, { lat: -12.9023, lng: -38.4 }).inside).toBe(false);
    expect(checkGeofence(fence, { lat: -12.9023, lng: -38.4, accuracy: 80 }).inside).toBe(true);
    expect(checkGeofence(fence, { lat: -13.9, lng: -38.4, accuracy: 100000 }).inside).toBe(false);
  });
});

describe('segurança', () => {
  it('só aceita serviços de notificação conhecidos', () => {
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(isPushEndpoint('https://web.push.apple.com/x')).toBe(true);
    expect(isPushEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com.exemplo.com/x')).toBe(false);
    expect(isPushEndpoint('https://127.0.0.1/x')).toBe(false);
  });

  it('empilhador só alcança a fila e a própria conta', () => {
    expect(roleCanReach('EMPILHADOR', '/api/dock/1/action')).toBe(true);
    expect(roleCanReach('EMPILHADOR', '/api/auth/me')).toBe(true);
    expect(roleCanReach('EMPILHADOR', '/api/dockx')).toBe(false);
    expect(roleCanReach('EMPILHADOR', '/api/trips?x=/api/dock/')).toBe(false);
    expect(roleCanReach('OPERACAO', '/api/trips')).toBe(true);
  });
});
