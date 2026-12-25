import { differenceInCalendarDays } from 'date-fns';
import { TripStatus, VehicleStatus } from '../types/enums';
import { operationalDateKey, parseOperationalDateTime } from '../utils/timezone';
import { matchDriverByMatricula, sameDriver } from './driver-route-lookup';

/**
 * Resumo do dia, por regra fixa sobre os dados do sistema. Sem IA: cada linha aponta para
 * registros que existem, e nada é alterado aqui.
 */

export type InsightLevel = 'urgente' | 'atencao' | 'conferir';

export type Insight = {
  code: string;
  level: InsightLevel;
  title: string;
  /** Placas, roteiros ou minutas envolvidos. */
  items: string[];
  href: string;
};

type InsightTrip = {
  id: string;
  status: string;
  driverName: string | null;
  departureAt: Date;
  expectedReturn: Date;
  delayReason: string | null;
  vehicle: { id: string; plate: string; owner: string };
};
type InsightRoute = {
  name: string;
  date: Date;
  status: string;
  priorityExpiryDate: Date | null;
  openTrips: number;
};
type InsightVehicle = { id: string; plate: string; status: string; active: boolean };
type InsightDock = {
  minuta: string;
  status: string;
  dock: string | null;
  arrivedAt: Date | null;
  calledAt: Date | null;
};

export type InsightInput = {
  openTrips: InsightTrip[];
  routes: InsightRoute[];
  vehicles: InsightVehicle[];
  drivers: { id: string; name: string; matricula: string | null }[];
  dock: InsightDock[];
};

export const DOCK_WAIT_LIMIT_MIN = 120;
export const DOCK_CALL_LIMIT_MIN = 20;

/** Dias de calendário na Bahia entre hoje e a data (negativo = já passou). */
export function daysFromToday(date: Date, now: Date): number {
  const noon = (d: Date) => parseOperationalDateTime(operationalDateKey(d), '12:00:00');
  return differenceInCalendarDays(noon(date), noon(now));
}

const minutesSince = (date: Date | null, now: Date) =>
  date ? Math.floor((now.getTime() - date.getTime()) / 60_000) : 0;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function repeated<T>(rows: T[], key: (row: T) => string | null): string[] {
  const seen = new Map<string, number>();
  for (const row of rows) {
    const k = key(row);
    if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > 1).map(([k]) => k);
}

export function buildOperationInsights(input: InsightInput, now: Date) {
  const { openTrips, routes, vehicles, drivers, dock } = input;
  const plates = (trips: InsightTrip[]) => trips.map((t) => t.vehicle.plate);

  const overdue = openTrips.filter((t) => daysFromToday(t.expectedReturn, now) < 0);
  const returnsToday = openTrips.filter((t) => daysFromToday(t.expectedReturn, now) === 0);
  const returnsTomorrow = openTrips.filter((t) => daysFromToday(t.expectedReturn, now) === 1);
  const awaiting = routes.filter((r) => r.status === 'AGUARDANDO_PLACAS');
  const available = vehicles.filter((v) => v.active && v.status === VehicleStatus.DISPONIVEL);

  const insights: Insight[] = [];
  const add = (code: string, level: InsightLevel, items: string[], href: string, title: (n: number) => string) => {
    if (items.length > 0) insights.push({ code, level, title: title(items.length), items, href });
  };

  // Urgente: já está custando tempo ou prazo.
  add('atraso-sem-justificativa', 'urgente', plates(overdue.filter((t) => !t.delayReason)), '/retornos',
    (n) => plural(n, 'viagem atrasada sem justificativa', 'viagens atrasadas sem justificativa'));
  add('vencimento', 'urgente',
    routes
      .filter((r) => r.status !== 'EM_ANDAMENTO' && r.priorityExpiryDate && daysFromToday(r.priorityExpiryDate, now) <= 1)
      .map((r) => r.name),
    '/roteiros?tab=prioridades',
    (n) => plural(n, 'roteiro ainda não saiu e vence até amanhã', 'roteiros ainda não saíram e vencem até amanhã'));
  add('placa-atrasada', 'urgente', awaiting.filter((r) => daysFromToday(r.date, now) <= 0).map((r) => r.name), '/definir-placas',
    (n) => plural(n, 'roteiro de hoje ou de antes está sem placa', 'roteiros de hoje ou de antes estão sem placa'));

  // Atenção: ainda dá tempo.
  add('atraso-justificado', 'atencao', plates(overdue.filter((t) => t.delayReason)), '/retornos',
    (n) => plural(n, 'viagem passou da nova previsão', 'viagens passaram da nova previsão'));
  add('doca-espera', 'atencao',
    dock.filter((d) => d.status === 'AGUARDANDO' && minutesSince(d.arrivedAt, now) >= DOCK_WAIT_LIMIT_MIN).map((d) => d.minuta),
    '/docas',
    (n) => plural(n, 'veículo espera descarga há mais de 2 horas', 'veículos esperam descarga há mais de 2 horas'));
  add('doca-chamado', 'atencao',
    dock.filter((d) => d.status === 'CHAMADO' && minutesSince(d.calledAt, now) >= DOCK_CALL_LIMIT_MIN).map((d) => `${d.minuta} (doca ${d.dock})`),
    '/docas',
    (n) => plural(n, 'veículo foi chamado e não começou a descarga', 'veículos foram chamados e não começaram a descarga'));

  // Conferir: cadastro ou registro que não bate.
  const openVehicleIds = new Set(openTrips.map((t) => t.vehicle.id));
  add('placa-duas-viagens', 'conferir', repeated(openTrips, (t) => t.vehicle.plate), '/viagens',
    (n) => plural(n, 'placa está em duas viagens abertas', 'placas estão em duas viagens abertas'));
  add('motorista-duas-viagens', 'conferir',
    repeated(
      // Mesma placa e mesmo motorista já aparece no item acima.
      openTrips.filter((t, i) => openTrips.findIndex((o) => o.vehicle.id === t.vehicle.id) === i),
      (t) => t.driverName?.trim().replace(/\s+/g, ' ').toUpperCase() || null,
    ),
    '/viagens',
    (n) => plural(n, 'motorista está em duas viagens abertas', 'motoristas estão em duas viagens abertas'));
  add('sem-motorista', 'conferir', plates(openTrips.filter((t) => !t.driverName?.trim())), '/viagens',
    (n) => plural(n, 'viagem aberta sem motorista', 'viagens abertas sem motorista'));
  add('sem-matricula', 'conferir',
    [
      ...new Set(
        openTrips
          .filter((t) => t.vehicle.owner === 'LSL' && t.driverName?.trim())
          .filter((t) => {
            const driver = drivers.find((d) => sameDriver(t.driverName, d.name));
            return !driver?.matricula || !matchDriverByMatricula(driver.matricula, drivers).ok;
          })
          .map((t) => t.driverName!.trim()),
      ),
    ],
    '/motoristas',
    (n) => plural(n, 'motorista LSL em viagem não consegue abrir o Meu roteiro (sem matrícula)', 'motoristas LSL em viagem não conseguem abrir o Meu roteiro (sem matrícula)'));
  add('em-viagem-sem-viagem', 'conferir',
    vehicles.filter((v) => v.active && v.status === VehicleStatus.EM_VIAGEM && !openVehicleIds.has(v.id)).map((v) => v.plate),
    '/frota',
    (n) => plural(n, 'placa consta em viagem, mas não há viagem aberta', 'placas constam em viagem, mas não há viagem aberta'));
  add('livre-com-viagem', 'conferir',
    vehicles.filter((v) => v.status === VehicleStatus.DISPONIVEL && openVehicleIds.has(v.id)).map((v) => v.plate),
    '/frota',
    (n) => plural(n, 'placa consta livre, mas tem viagem aberta', 'placas constam livres, mas têm viagem aberta'));
  add('roteiro-sem-viagem', 'conferir', routes.filter((r) => r.status === 'EM_ANDAMENTO' && r.openTrips === 0).map((r) => r.name), '/roteiros',
    (n) => plural(n, 'roteiro em andamento sem viagem aberta', 'roteiros em andamento sem viagem aberta'));

  const counts = {
    openTrips: openTrips.length,
    overdue: overdue.length,
    returnsToday: returnsToday.length,
    returnsTomorrow: returnsTomorrow.length,
    awaitingPlates: awaiting.length,
    available: available.length,
    dockWaiting: dock.filter((d) => d.status === 'AGUARDANDO').length,
    dockBusy: dock.filter((d) => d.status === 'CHAMADO' || d.status === 'EM_DESCARGA').length,
  };

  return { counts, insights, returnsToday: plates(returnsToday), returnsTomorrow: plates(returnsTomorrow) };
}

/** Texto pronto para mandar no grupo. */
export function insightsText(
  result: ReturnType<typeof buildOperationInsights>,
  now: Date,
  opts: { dock: boolean },
): string {
  const { counts: c, insights } = result;
  const [y, m, d] = operationalDateKey(now).split('-');
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit' }).format(now);
  const lines = [
    `*Resumo da operação* ${d}/${m}/${y}, ${time}`,
    '',
    `Viagens abertas: ${c.openTrips}${c.overdue ? ` (${plural(c.overdue, 'atrasada', 'atrasadas')})` : ''}`,
    `Retornos previstos: ${c.returnsToday} hoje, ${c.returnsTomorrow} amanhã`,
    `Roteiros sem placa: ${c.awaitingPlates}`,
    `Placas livres: ${c.available}`,
  ];
  if (opts.dock) lines.push(`Docas: ${c.dockWaiting} aguardando, ${c.dockBusy} em atendimento`);
  const main = insights.filter((i) => i.level !== 'conferir');
  if (main.length > 0) {
    lines.push('', '*Precisa de atenção*');
    for (const i of main) lines.push(`- ${i.title}: ${i.items.slice(0, 8).join(', ')}${i.items.length > 8 ? ` e mais ${i.items.length - 8}` : ''}`);
  }
  return lines.join('\n');
}

export const OPEN_TRIP_STATUSES = [TripStatus.EM_ANDAMENTO, TripStatus.ATRASADO];
