import { randomBytes } from 'crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Server } from 'socket.io';
import type { DockEntry } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, authorize, type AuthRequest } from '../middleware/auth';
import { Role } from '../types/enums';
import { clientIp } from '../lib/client-ip';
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

const openEntries = () => prisma.dockEntry.findMany({ where: { status: { in: OPEN_STATUSES } } });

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
    const { inYard, trailerPlate2, notes, ...data } = parsed.data;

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

/** Painel do operador. Admin e Operação. Consulta não entra: há nome e telefone de motorista. */
export function createDockRouter(io: Server) {
  const router = Router();
  router.use(authenticate, authorize(Role.ADMIN, Role.OPERACAO));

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
      finishedToday,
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
