import { randomBytes } from 'crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Server } from 'socket.io';
import type { DockEntry } from '@prisma/client';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, type AuthRequest } from '../middleware/auth';
import { Role } from '../types/enums';
import { operationalDateRange, operationalTodayKey } from '../utils/timezone';
import {
  MinutaSheetError,
  daysUntilExpiry,
  expiresTomorrow,
  normalizeMinuta,
  parseMinutaSheet,
} from '../lib/dock-minuta';
import { RADIUS_MAX, RADIUS_MIN, checkGeofence, formatDistance } from '../lib/dock-geofence';
import { isPushEndpoint } from '../lib/push-endpoint';
import { notifyDriver, readGeofence, saveGeofence, vapidKeys } from '../lib/dock-settings';
import { clientIp } from '../lib/client-ip';
import { audit } from '../services/audit';
import { paramId } from '../utils/params';
import {
  DOCK_ACTIONS,
  DOCK_BUSY_STATUSES,
  DockStatus,
  OPEN_STATUSES,
  isValidPlate,
  maskPlate,
  normalizeDock,
  normalizePhone,
  normalizePlate,
  patchForAction,
  queuePosition,
  startOfYardDay,
  waitingQueue,
  type DockAction,
} from '../lib/dock-queue';

const CHANGED = 'dock:changed';

const text = (min: number, max: number, error: string) =>
  z.string({ error }).trim().min(min, error).max(max, error);
const plate = (error: string) => z.string({ error }).refine(isValidPlate, error).transform(normalizePlate);

const positionSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000).optional(),
});
type Position = z.infer<typeof positionSchema>;

const checkinSchema = z
  .object({
    minuta: text(3, 40, 'Informe o número da minuta.'),
    driverName: text(3, 80, 'Informe seu nome completo.'),
    phone: z
      .string({ error: 'Informe o telefone com DDD.' })
      .transform(normalizePhone)
      .refine((v) => v.length === 10 || v.length === 11, 'Informe o telefone com DDD.'),
    carrier: text(2, 80, 'Informe a transportadora.'),
    vehicleType: z.enum(['CONVENCIONAL', 'BITREM']),
    tractorPlate: plate('Confira a placa do cavalo.'),
    trailerPlate: plate('Confira a placa da carreta.'),
    trailerPlate2: z.string().optional().nullable(),
    returnsRacks: z.boolean(),
    notes: z.string().trim().max(500, 'Observação muito longa.').optional().nullable(),
    inYard: z.boolean(),
    position: positionSchema.optional().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.vehicleType === 'BITREM' && !isValidPlate(v.trailerPlate2 ?? '')) {
      ctx.addIssue({ code: 'custom', message: 'Confira a placa da segunda carreta.' });
    }
  });

const recoverSchema = z.object({ plate: z.string().max(20), phone: z.string().max(30) });
const actionSchema = z.object({
  action: z.enum(Object.keys(DOCK_ACTIONS) as [DockAction, ...DockAction[]]),
  dock: z.string().max(20).optional().nullable(),
});

/** Limite por IP. Folgado porque os motoristas podem dividir o mesmo Wi-Fi do pátio. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = clientIp(req.headers, req.socket.remoteAddress);
    const now = Date.now();
    if (hits.size > 5000) for (const [key, hit] of hits) if (now > hit.resetAt) hits.delete(key);
    const hit = hits.get(ip);
    if (!hit || now > hit.resetAt) {
      hits.set(ip, { n: 1, resetAt: now + windowMs });
      return next();
    }
    hit.n += 1;
    if (hit.n > max) {
      return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' });
    }
    next();
  };
}

/** Junta a cada registro os dados da minuta e a prioridade que vale de fato. */
async function withMinuta<T extends DockEntry>(entries: T[]) {
  const today = operationalTodayKey();
  const keys = [...new Set(entries.map((e) => normalizeMinuta(e.minuta)))];
  const minutas = new Map(
    (await prisma.dockMinuta.findMany({ where: { minuta: { in: keys } } })).map((m) => [m.minuta, m]),
  );
  return entries.map((e) => {
    const meta = minutas.get(normalizeMinuta(e.minuta));
    const earliestExpiry = meta?.earliestExpiry ?? null;
    const autoPriority = !e.priority && !e.priorityOff && expiresTomorrow(earliestExpiry, today);
    return {
      ...e,
      priority: e.priority || autoPriority,
      autoPriority,
      motoCount: meta?.motoCount || null,
      earliestExpiry,
      expiryDays: daysUntilExpiry(earliestExpiry, today),
    };
  });
}

const openEntries = async () =>
  withMinuta(await prisma.dockEntry.findMany({ where: { status: { in: OPEN_STATUSES } } }));

/** Mensagem de recusa quando a cerca do pátio está ligada e o motorista está fora; null = pode. */
async function geofenceRefusal(position?: Position | null): Promise<string | null> {
  const fence = await readGeofence();
  if (!fence) return null;
  if (!position) return 'Libere a localização do celular para confirmar a chegada, ou fale com o operador.';
  const { inside, distance } = checkGeofence(fence, position);
  return inside
    ? null
    : `Você está a ${formatDistance(distance)} do pátio. Confirme quando chegar, ou fale com o operador.`;
}

/** O que o motorista vê no próprio link. Sem dados de outros motoristas. */
async function driverView(entry: DockEntry) {
  const position =
    entry.status === DockStatus.AGUARDANDO ? queuePosition(await openEntries(), entry.id) : null;
  return {
    token: entry.token,
    minuta: entry.minuta,
    driverName: entry.driverName,
    carrier: entry.carrier,
    tractorPlate: entry.tractorPlate,
    trailerPlate: entry.trailerPlate,
    status: entry.status,
    dock: entry.dock,
    position,
    arrivedAt: entry.arrivedAt,
    calledAt: entry.calledAt,
    finishedAt: entry.finishedAt,
  };
}

class DockConflict extends Error {}

async function applyAction(
  id: string,
  action: DockAction,
  opts: { dock?: string | null; user?: { id: string; name: string } } = {},
): Promise<DockEntry> {
  const rule = DOCK_ACTIONS[action];
  return prisma.$transaction(async (tx) => {
    const current = await tx.dockEntry.findUnique({ where: { id } });
    if (!current) throw new DockConflict('Registro não encontrado.');

    const dock = action === 'chamar' ? normalizeDock(opts.dock ?? '') : current.dock;
    if (action === 'chamar' && !dock) throw new DockConflict('Informe a doca.');
    if (dock && (action === 'chamar' || action === 'reabrir')) {
      const busy = await tx.dockEntry.findFirst({
        where: { dock, status: { in: DOCK_BUSY_STATUSES }, id: { not: id } },
      });
      if (busy) throw new DockConflict(`A doca ${dock} está com a minuta ${busy.minuta}.`);
    }

    // O status entra no WHERE: dois operadores clicando juntos não aplicam a ação duas vezes.
    const changed = await tx.dockEntry.updateMany({
      where: { id, status: { in: rule.from } },
      data: patchForAction(action, new Date(), dock),
    });
    if (changed.count === 0) {
      throw new DockConflict('Esse veículo já mudou de situação. A lista foi atualizada.');
    }
    await tx.dockEvent.create({
      data: {
        entryId: id,
        action,
        fromStatus: current.status,
        toStatus: rule.to,
        dock,
        userId: opts.user?.id,
        userName: opts.user?.name ?? 'Motorista',
      },
    });
    return tx.dockEntry.findUniqueOrThrow({ where: { id } });
  });
}

function sendConflict(err: unknown, res: Response) {
  if (err instanceof DockConflict) return res.status(409).json({ error: err.message });
  throw err;
}

/** Rotas sem login: check-in, link do motorista e TV. */
export function createPublicDockRouter(io: Server) {
  const router = Router();

  router.post('/checkin', limiter(30, 15 * 60_000), async (req, res) => {
    const parsed = checkinSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Confira os dados.' });
    }
    const { inYard, trailerPlate2, notes, position, ...data } = parsed.data;
    if (inYard) {
      const refusal = await geofenceRefusal(position);
      if (refusal) return res.status(403).json({ code: 'OUTSIDE', error: refusal });
    }

    const open = await prisma.dockEntry.findFirst({
      where: { tractorPlate: data.tractorPlate, status: { in: OPEN_STATUSES } },
    });
    if (open) {
      return res.status(409).json({
        code: 'ALREADY_OPEN',
        error: 'Essa placa já tem um check-in aberto. Toque em "Já fiz check-in" para acompanhar.',
      });
    }

    const now = new Date();
    const status = inYard ? DockStatus.AGUARDANDO : DockStatus.EM_VIAGEM;
    const entry = await prisma.dockEntry.create({
      data: {
        ...data,
        trailerPlate2: data.vehicleType === 'BITREM' ? normalizePlate(trailerPlate2 ?? '') : null,
        notes: notes || null,
        token: randomBytes(16).toString('hex'),
        status,
        arrivedAt: inYard ? now : null,
        events: { create: { action: 'checkin', toStatus: status, userName: 'Motorista' } },
      },
    });
    io.emit(CHANGED);
    return res.status(201).json(await driverView(entry));
  });

  /** Motorista que perdeu o link: placa do cavalo + telefone do check-in. */
  router.post('/recuperar', limiter(20, 15 * 60_000), async (req, res) => {
    const parsed = recoverSchema.safeParse(req.body);
    const entry = parsed.success
      ? await prisma.dockEntry.findFirst({
          where: {
            tractorPlate: normalizePlate(parsed.data.plate),
            phone: normalizePhone(parsed.data.phone),
            status: { in: OPEN_STATUSES },
          },
        })
      : null;
    if (!entry) {
      return res.status(404).json({ error: 'Nenhum check-in aberto com essa placa e esse telefone.' });
    }
    return res.json({ token: entry.token });
  });

  /** O que a tela do motorista precisa saber antes de pedir GPS ou aviso. */
  router.get('/config', async (_req, res) => {
    const [fence, keys] = await Promise.all([readGeofence(), vapidKeys().catch(() => null)]);
    return res.json({ gpsRequired: Boolean(fence), pushKey: keys?.publicKey ?? null });
  });

  router.post('/entry/:token/avisos', limiter(30, 15 * 60_000), async (req, res) => {
    const parsed = z
      .object({
        endpoint: z.string().max(1000).refine(isPushEndpoint),
        keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
      })
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Este navegador não aceita avisos.' });
    const entry = await prisma.dockEntry.findUnique({ where: { token: String(req.params.token) } });
    if (!entry || !OPEN_STATUSES.includes(entry.status as DockStatus)) {
      return res.status(404).json({ error: 'Check-in não encontrado.' });
    }
    const { endpoint, keys } = parsed.data;
    const known = { entryId_endpoint: { entryId: entry.id, endpoint } };
    if (
      !(await prisma.dockPush.findUnique({ where: known })) &&
      (await prisma.dockPush.count({ where: { entryId: entry.id } })) >= 5
    ) {
      return res.status(409).json({ error: 'Este check-in já avisa em 5 aparelhos.' });
    }
    await prisma.dockPush.upsert({
      where: known,
      create: { entryId: entry.id, endpoint, p256dh: keys.p256dh, auth: keys.auth },
      update: { p256dh: keys.p256dh, auth: keys.auth },
    });
    return res.status(201).json({ ok: true });
  });

  router.get('/entry/:token', async (req, res) => {
    const entry = await prisma.dockEntry.findUnique({ where: { token: String(req.params.token) } });
    if (!entry) return res.status(404).json({ error: 'Check-in não encontrado.' });
    return res.json(await driverView(entry));
  });

  router.post('/entry/:token/chegada', limiter(30, 15 * 60_000), async (req, res) => {
    const entry = await prisma.dockEntry.findUnique({ where: { token: String(req.params.token) } });
    if (!entry) return res.status(404).json({ error: 'Check-in não encontrado.' });
    // Tocar duas vezes não é erro: ele já está na fila.
    if (entry.status !== DockStatus.EM_VIAGEM) return res.json(await driverView(entry));
    const position = positionSchema.safeParse(req.body?.position);
    const refusal = await geofenceRefusal(position.success ? position.data : null);
    if (refusal) return res.status(403).json({ code: 'OUTSIDE', error: refusal });
    try {
      const updated = await applyAction(entry.id, 'chegou');
      io.emit(CHANGED);
      return res.json(await driverView(updated));
    } catch (err) {
      return sendConflict(err, res);
    }
  });

  /** TV do pátio: sem nome, telefone nem placa completa. */
  router.get('/tv', async (_req, res) => {
    const open = await openEntries();
    const card = (e: DockEntry) => ({
      id: e.id,
      minuta: e.minuta,
      plate: maskPlate(e.tractorPlate),
      carrier: e.carrier,
      priority: e.priority,
      dock: e.dock,
      calledAt: e.calledAt,
    });
    const waiting = waitingQueue(open);
    return res.json({
      called: open
        .filter((e) => e.status === DockStatus.CHAMADO)
        .sort((a, b) => (b.calledAt?.getTime() ?? 0) - (a.calledAt?.getTime() ?? 0))
        .map(card),
      unloading: open.filter((e) => e.status === DockStatus.EM_DESCARGA).map(card),
      next: waiting.slice(0, 5).map(card),
      waitingCount: waiting.length,
    });
  });

  return router;
}

/** Painel do operador. Consulta não entra: há nome e telefone de motorista. */
export function createDockRouter(io: Server) {
  const router = Router();
  router.use(authenticate, authorize(Role.ADMIN, Role.OPERACAO, Role.EMPILHADOR));

  // ---- Minutas e ajustes: só Admin
  const admin = authorize(Role.ADMIN);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

  router.get('/minutas', admin, async (req, res) => {
    const q = normalizeMinuta(req.query.q);
    const where = q ? { minuta: { contains: q } } : {};
    const [total, rows] = await Promise.all([
      prisma.dockMinuta.count(),
      prisma.dockMinuta.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 100 }),
    ]);
    return res.json({ total, rows });
  });

  router.post('/minutas/importar', admin, (req, res, next) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (!err) return next();
      return res.status(400).json({ error: 'Arquivo muito grande. O limite é 10 MB.' });
    });
  }, async (req: AuthRequest, res) => {
    if (!req.file) return res.status(400).json({ error: 'Escolha a planilha.' });
    let parsed: ReturnType<typeof parseMinutaSheet>;
    try {
      // cellDates desligado: a data vem como número de dias, sem erro de fuso.
      const book = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: false });
      const sheet = book.Sheets[book.SheetNames[0]];
      parsed = parseMinutaSheet(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true }));
    } catch (err) {
      const error = err instanceof MinutaSheetError ? err.message : 'Não consegui ler o arquivo. Envie .xlsx, .xls ou .csv.';
      return res.status(400).json({ error });
    }
    const { rows, skipped } = parsed;
    if (rows.length === 0) return res.status(400).json({ error: 'Nenhuma minuta encontrada na planilha.' });

    const known = new Map(
      (await prisma.dockMinuta.findMany({ where: { minuta: { in: rows.map((r) => r.minuta) } } })).map((m) => [m.minuta, m]),
    );
    const fresh = rows.filter((r) => !known.has(r.minuta));
    const changed = rows.filter((r) => {
      const old = known.get(r.minuta);
      return old && (old.motoCount !== r.motoCount || old.earliestExpiry !== r.earliestExpiry);
    });
    await prisma.$transaction([
      ...(fresh.length > 0 ? [prisma.dockMinuta.createMany({ data: fresh })] : []),
      ...changed.map(({ minuta, ...data }) => prisma.dockMinuta.update({ where: { minuta }, data })),
    ]);
    await audit('IMPORT_MINUTAS', 'DockMinuta', {
      userId: req.user?.id,
      details: `${fresh.length} novas, ${changed.length} atualizadas`,
    });
    const inQueue = new Set((await openEntries()).map((e) => normalizeMinuta(e.minuta)));
    io.emit(CHANGED);
    return res.json({
      total: rows.length,
      created: fresh.length,
      updated: changed.length,
      withoutExpiry: rows.filter((r) => !r.earliestExpiry).length,
      inQueue: rows.filter((r) => inQueue.has(r.minuta)).length,
      skipped,
    });
  });

  router.get('/cerca', admin, async (_req, res) => res.json(await readGeofence()));

  router.put('/cerca', admin, async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        radius: z.number().int().min(RADIUS_MIN).max(RADIUS_MAX),
      })
      .nullable()
      .safeParse(req.body?.geofence);
    if (!parsed.success) {
      return res.status(400).json({ error: `Confira a localização e o raio, de ${RADIUS_MIN} a ${RADIUS_MAX} metros.` });
    }
    await saveGeofence(parsed.data);
    await audit('DOCK_GEOFENCE', 'DockSetting', { userId: req.user?.id, details: parsed.data ? 'ligada' : 'desligada' });
    return res.json(parsed.data);
  });

  // ---- Histórico: Admin e Operação
  const managers = authorize(Role.ADMIN, Role.OPERACAO);

  async function history(from: unknown, to: unknown) {
    const today = operationalTodayKey();
    const period = operationalDateRange(from || today, to || today);
    const entries = await prisma.dockEntry.findMany({
      where: { status: DockStatus.FINALIZADO, finishedAt: period },
      orderBy: { finishedAt: 'desc' },
      take: 2000,
    });
    const minutes = (a: Date | null, b: Date | null) =>
      a && b ? Math.max(0, Math.round((b.getTime() - a.getTime()) / 60_000)) : null;
    const rows = (await withMinuta(entries)).map((e) => ({
      ...e,
      waitMinutes: minutes(e.arrivedAt, e.unloadStartedAt),
      unloadMinutes: minutes(e.unloadStartedAt, e.finishedAt),
    }));
    const average = (values: (number | null)[]) => {
      const known = values.filter((v): v is number => v !== null);
      return known.length ? Math.round(known.reduce((s, v) => s + v, 0) / known.length) : null;
    };
    return {
      rows,
      summary: {
        total: rows.length,
        motos: rows.reduce((s, r) => s + (r.motoCount ?? 0), 0),
        withoutCount: rows.filter((r) => !r.motoCount).length,
        averageWait: average(rows.map((r) => r.waitMinutes)),
        averageUnload: average(rows.map((r) => r.unloadMinutes)),
      },
    };
  }

  router.get('/historico', managers, async (req, res) => res.json(await history(req.query.from, req.query.to)));

  router.get('/historico/excel', managers, async (req, res) => {
    const { rows } = await history(req.query.from, req.query.to);
    const when = (d: Date | null) => (d ? d.toLocaleString('pt-BR', { timeZone: 'America/Bahia' }) : '');
    // Texto digitado por motorista não pode virar fórmula se alguém salvar como CSV.
    const safe = (v: string | null) => (v && /^[=+\-@\t\r]/.test(v) ? `'${v}` : (v ?? ''));
    const sheet = XLSX.utils.json_to_sheet(
      rows.map((r) => ({
        Minuta: safe(r.minuta),
        Motorista: safe(r.driverName),
        Transportadora: safe(r.carrier),
        Cavalo: r.tractorPlate,
        Carreta: [r.trailerPlate, r.trailerPlate2].filter(Boolean).join(' / '),
        Motos: r.motoCount ?? '',
        Doca: safe(r.dock),
        Chegada: when(r.arrivedAt),
        'Início da descarga': when(r.unloadStartedAt),
        Fim: when(r.finishedAt),
        'Espera (min)': r.waitMinutes ?? '',
        'Descarga (min)': r.unloadMinutes ?? '',
        'Volta com racks': r.returnsRacks ? 'Sim' : 'Não',
        Observação: safe(r.notes),
      })),
    );
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Descargas');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="descargas.xlsx"');
    return res.send(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
  });

  router.get('/', async (_req, res) => {
    const [open, finishedToday] = await Promise.all([
      openEntries(),
      prisma.dockEntry.findMany({
        where: { status: DockStatus.FINALIZADO, finishedAt: { gte: startOfYardDay(new Date()) } },
        orderBy: { finishedAt: 'desc' },
      }),
    ]);
    const by = (status: DockStatus) => open.filter((e) => e.status === status);
    return res.json({
      waiting: waitingQueue(open),
      called: by(DockStatus.CHAMADO),
      unloading: by(DockStatus.EM_DESCARGA),
      absent: by(DockStatus.AUSENTE),
      traveling: by(DockStatus.EM_VIAGEM),
      finishedToday: await withMinuta(finishedToday),
    });
  });

  router.post('/:id/action', async (req: AuthRequest, res) => {
    const parsed = actionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Ação inválida.' });
    try {
      const entry = await applyAction(paramId(req), parsed.data.action, {
        dock: parsed.data.dock,
        user: req.user,
      });
      io.emit(CHANGED);
      if (parsed.data.action === 'chamar') {
        void notifyDriver(entry, { title: `Vá para a doca ${entry.dock}`, body: `Minuta ${entry.minuta}: é a sua vez de descarregar.` });
      } else if (parsed.data.action === 'ausente') {
        void notifyDriver(entry, { title: 'Você foi marcado como ausente', body: `Minuta ${entry.minuta}: procure o operador para voltar à fila.` });
      }
      return res.json(entry);
    } catch (err) {
      return sendConflict(err, res);
    }
  });

  router.post('/:id/priority', async (req: AuthRequest, res) => {
    const parsed = z.object({ priority: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });
    const id = paramId(req);
    const current = await prisma.dockEntry.findUnique({ where: { id } });
    if (!current) return res.status(404).json({ error: 'Registro não encontrado.' });
    const entry = await prisma.dockEntry.update({
      where: { id },
      data: {
        priority: parsed.data.priority,
        // Tirar vale também para a prioridade automática por vencimento.
        priorityOff: !parsed.data.priority,
        events: {
          create: {
            action: parsed.data.priority ? 'prioridade' : 'sem-prioridade',
            fromStatus: current.status,
            toStatus: current.status,
            userId: req.user?.id,
            userName: req.user?.name,
          },
        },
      },
    });
    io.emit(CHANGED);
    return res.json(entry);
  });

  return router;
}
