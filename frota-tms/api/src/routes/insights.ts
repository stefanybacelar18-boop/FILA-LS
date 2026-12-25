import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, type AuthRequest } from '../middleware/auth';
import { Role, RouteStatus } from '../types/enums';
import { OPEN_STATUSES } from '../lib/dock-queue';
import { OPEN_TRIP_STATUSES, buildOperationInsights, insightsText } from '../lib/operation-insights';
import { filterDriversForRole, filterPlatesForRole, filterTripsForRole, plateOwner } from '../data/operatorVisibility';

const router = Router();
router.use(authenticate);

/** Página "Hoje": números do dia, o que precisa de ação e o texto para o grupo. */
router.get('/', async (req: AuthRequest, res) => {
  const role = req.user?.role;
  const isAdmin = role === Role.ADMIN;
  const seesDock = isAdmin || role === Role.OPERACAO;
  const [trips, routes, vehicles, drivers, dock] = await Promise.all([
    prisma.trip.findMany({
      where: { status: { in: OPEN_TRIP_STATUSES } },
      select: {
        id: true,
        status: true,
        driverName: true,
        departureAt: true,
        expectedReturn: true,
        delayReason: true,
        vehicle: { select: { id: true, plate: true, owner: true } },
      },
      orderBy: { expectedReturn: 'asc' },
    }),
    prisma.route.findMany({
      where: { status: { in: [RouteStatus.RASCUNHO, RouteStatus.AGUARDANDO_PLACAS, RouteStatus.EM_ANDAMENTO] } },
      select: {
        name: true,
        date: true,
        status: true,
        priorityExpiryDate: true,
        _count: { select: { trips: { where: { status: { in: OPEN_TRIP_STATUSES } } } } },
      },
      orderBy: { date: 'asc' },
    }),
    prisma.vehicle.findMany({
      select: { id: true, plate: true, status: true, active: true, owner: true },
      orderBy: { plate: 'asc' },
    }),
    prisma.driver.findMany({ select: { id: true, name: true, matricula: true } }),
    // A fila tem dados de motoristas de fora: Consulta não vê.
    seesDock
      ? prisma.dockEntry.findMany({
          where: { status: { in: OPEN_STATUSES } },
          select: { minuta: true, status: true, dock: true, arrivedAt: true, calledAt: true },
          orderBy: { arrivedAt: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  const now = new Date();
  const result = buildOperationInsights(
    {
      openTrips: filterTripsForRole(role, trips).map((t) => ({
        ...t,
        vehicle: { ...t.vehicle, owner: plateOwner(t.vehicle.plate, t.vehicle.owner) },
      })),
      // Rascunho é trabalho do Admin; a Operação só recebe depois de liberado.
      routes: routes
        .filter((r) => isAdmin || r.status !== RouteStatus.RASCUNHO)
        .map(({ _count, ...r }) => ({ ...r, openTrips: _count.trips })),
      vehicles: filterPlatesForRole(role, vehicles),
      drivers: filterDriversForRole(role, drivers),
      dock,
    },
    now,
  );
  res.json({ ...result, dockVisible: seesDock, generatedAt: now, text: insightsText(result, now, { dock: seesDock }) });
});

export default router;
