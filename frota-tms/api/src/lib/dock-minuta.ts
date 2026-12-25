/** Leitura da planilha de minutas. Mesmas regras do FilaDock. */

export type MinutaRow = { minuta: string; motoCount: number; earliestExpiry: string | null };

/** A nota dessas cidades não conta no vencimento da minuta. */
const EXPIRY_IGNORED_CITIES = ['EUCLIDES DA CUNHA', 'RIBEIRA DO POMBAL'];

const plain = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export function normalizeMinuta(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, '').toUpperCase();
}

const validYmd = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
};

/** Número de série do Excel, dd/mm/aaaa ou aaaa-mm-dd. Outra coisa: sem vencimento. */
export function parseExpiry(raw: unknown): string | null {
  if (typeof raw === 'number') {
    if (raw < 20000 || raw > 100000) return null;
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(raw) * 86_400_000).toISOString().slice(0, 10);
  }
  const text = String(raw ?? '').trim();
  const br = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/);
  if (br) return validYmd(Number(br[3].length === 2 ? `20${br[3]}` : br[3]), Number(br[2]), Number(br[1]));
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? validYmd(Number(iso[1]), Number(iso[2]), Number(iso[3])) : null;
}

function parseCount(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? '').replace(/[^\d.,]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

export class MinutaSheetError extends Error {}

/**
 * Aceita a ConsultaGeralMotos (uma linha por moto) ou uma tabela com minuta, quantidade e
 * vencimento. Sem coluna de minuta, recusa: adivinhar a coluna estragaria a ordem da fila.
 */
export function parseMinutaSheet(matrix: unknown[][]): { rows: MinutaRow[]; skipped: number } {
  const headerIndex = matrix.slice(0, 15).findIndex((row) => row.some((c) => /\bMINUTA\b/.test(plain(c))));
  if (headerIndex < 0) throw new MinutaSheetError('Não achei a coluna MINUTA na planilha.');
  const headers = matrix[headerIndex].map(plain);
  const find = (...tests: RegExp[]) => {
    for (const test of tests) {
      const i = headers.findIndex((h) => test.test(h));
      if (i >= 0) return i;
    }
    return -1;
  };
  const col = {
    minuta: find(/^MINUTA$/, /\bMINUTA\b/),
    count: find(/^(VOLUME|MOTOS|QTD|QTDE|QUANTIDADE)\b/),
    expiry: find(/^VENCIMENTO NF$/, /^MENOR VENCIMENTO$/, /^VENC/),
    city: find(/^CIDADE\b/),
  };
  const perMoto = headers.some((h) => h === 'CHASSI' || h === 'MODELO');
  if (!perMoto && col.count < 0) {
    throw new MinutaSheetError('Não achei a quantidade de motos. Use a ConsultaGeralMotos ou uma coluna QTD.');
  }

  const found = new Map<string, MinutaRow>();
  let skipped = 0;
  for (const cells of matrix.slice(headerIndex + 1)) {
    if (!cells.some((c) => String(c ?? '').trim())) continue;
    const minuta = normalizeMinuta(cells[col.minuta]);
    if (minuta.length < 2) {
      skipped += 1;
      continue;
    }
    const row = found.get(minuta) ?? { minuta, motoCount: 0, earliestExpiry: null };
    row.motoCount += perMoto ? 1 : parseCount(cells[col.count]);
    const ignored = col.city >= 0 && EXPIRY_IGNORED_CITIES.includes(plain(cells[col.city]));
    const expiry = col.expiry >= 0 && !ignored ? parseExpiry(cells[col.expiry]) : null;
    if (expiry && (!row.earliestExpiry || expiry < row.earliestExpiry)) row.earliestExpiry = expiry;
    found.set(minuta, row);
  }
  return { rows: [...found.values()], skipped };
}

/** Dias de calendário até o vencimento (0 = hoje, negativo = vencida). */
export function daysUntilExpiry(expiry: string | null, todayKey: string): number | null {
  if (!expiry) return null;
  return Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`)) / 86_400_000);
}

/** Prioridade automática: nota que vence amanhã. Vencida fica por conta do Admin. */
export function expiresTomorrow(expiry: string | null, todayKey: string): boolean {
  return daysUntilExpiry(expiry, todayKey) === 1;
}
