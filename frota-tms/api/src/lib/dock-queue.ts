/** Regras da Fila e Docas (vindas do FilaDock). Sem banco, para testar direto. */

export const DockStatus = {
  EM_VIAGEM: 'EM_VIAGEM',
  AGUARDANDO: 'AGUARDANDO',
  CHAMADO: 'CHAMADO',
  EM_DESCARGA: 'EM_DESCARGA',
  AUSENTE: 'AUSENTE',
  FINALIZADO: 'FINALIZADO',
  CANCELADO: 'CANCELADO',
} as const;
export type DockStatus = (typeof DockStatus)[keyof typeof DockStatus];

/** Registro ainda aberto: a mesma placa não entra duas vezes. */
export const OPEN_STATUSES: DockStatus[] = [
  'EM_VIAGEM',
  'AGUARDANDO',
  'CHAMADO',
  'EM_DESCARGA',
  'AUSENTE',
];

export const DOCK_BUSY_STATUSES: DockStatus[] = ['CHAMADO', 'EM_DESCARGA'];

export type DockAction =
  | 'chegou'
  | 'chamar'
  | 'iniciar'
  | 'finalizar'
  | 'ausente'
  | 'voltar'
  | 'reabrir'
  | 'cancelar';

export const DOCK_ACTIONS: Record<DockAction, { from: DockStatus[]; to: DockStatus }> = {
  chegou: { from: ['EM_VIAGEM'], to: 'AGUARDANDO' },
  chamar: { from: ['AGUARDANDO', 'CHAMADO', 'AUSENTE'], to: 'CHAMADO' },
  iniciar: { from: ['CHAMADO'], to: 'EM_DESCARGA' },
  finalizar: { from: ['EM_DESCARGA'], to: 'FINALIZADO' },
  ausente: { from: ['AGUARDANDO', 'CHAMADO'], to: 'AUSENTE' },
  voltar: { from: ['CHAMADO', 'AUSENTE'], to: 'AGUARDANDO' },
  reabrir: { from: ['FINALIZADO'], to: 'EM_DESCARGA' },
  cancelar: { from: ['EM_VIAGEM', 'AGUARDANDO', 'CHAMADO', 'AUSENTE'], to: 'CANCELADO' },
};

export type DockPatch = {
  status: DockStatus;
  dock?: string | null;
  arrivedAt?: Date;
  calledAt?: Date | null;
  unloadStartedAt?: Date | null;
  finishedAt?: Date | null;
};

/** O que muda no registro em cada ação. A chegada nunca é apagada: ela guarda o lugar na fila. */
export function patchForAction(action: DockAction, now: Date, dock?: string | null): DockPatch {
  const status = DOCK_ACTIONS[action].to;
  switch (action) {
    case 'chegou':
      return { status, arrivedAt: now };
    case 'chamar':
      return { status, dock: dock ?? null, calledAt: now };
    case 'iniciar':
      return { status, unloadStartedAt: now };
    case 'finalizar':
      return { status, finishedAt: now };
    case 'reabrir':
      return { status, finishedAt: null };
    case 'ausente':
    case 'voltar':
    case 'cancelar':
      return { status, dock: null, calledAt: null };
  }
}

type Ordered = {
  id: string;
  status: string;
  priority: boolean;
  arrivedAt: Date | null;
  createdAt: Date;
  /** Menor vencimento da minuta (AAAA-MM-DD), quando importada. */
  earliestExpiry?: string | null;
};

/** Prioridade, depois vencimento mais próximo, depois chegada no pátio. Sem vencimento vai depois. */
export function compareQueue(a: Ordered, b: Ordered): number {
  if (a.priority !== b.priority) return a.priority ? -1 : 1;
  const ea = a.earliestExpiry ?? '9999-12-31';
  const eb = b.earliestExpiry ?? '9999-12-31';
  if (ea !== eb) return ea < eb ? -1 : 1;
  const ta = (a.arrivedAt ?? a.createdAt).getTime();
  const tb = (b.arrivedAt ?? b.createdAt).getTime();
  return ta - tb || a.id.localeCompare(b.id);
}

export function waitingQueue<T extends Ordered>(entries: T[]): T[] {
  return entries.filter((e) => e.status === DockStatus.AGUARDANDO).sort(compareQueue);
}

/** 1 = próximo. Só quem está aguardando tem posição. */
export function queuePosition(entries: Ordered[], id: string): number | null {
  const index = waitingQueue(entries).findIndex((e) => e.id === id);
  return index < 0 ? null : index + 1;
}

export function normalizePlate(value: string): string {
  return value.replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

/** Placa antiga (ABC1234) ou Mercosul (ABC1D23). */
export function isValidPlate(value: string): boolean {
  return /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(normalizePlate(value));
}

/** Telas públicas mostram só o final da placa. */
export function maskPlate(value: string): string {
  return `•••${normalizePlate(value).slice(-4)}`;
}

export function normalizeDock(value: string): string {
  return value.trim().replace(/^docas?\s*/i, '').replace(/\s+/g, ' ').toUpperCase();
}

export function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  return digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Meia-noite de hoje no horário do pátio (UTC-3), qualquer que seja o fuso do servidor. */
export function startOfYardDay(now: Date): Date {
  const local = now.getTime() - UTC_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS + UTC_OFFSET_MS);
}
