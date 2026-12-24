import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { Role, VehicleType, VehicleStatus, AllowedVehicleType } from '../types/enums';
import {
  CITY_COORDS,
  normalizeCityKey,
  distanceFromBase,
  avgTravelDaysFromDistance,
  inferState,
} from '../utils/geo';

interface VehicleSeed {
  plate: string;
  plateDisplay?: string;
  capacityMotos: number;
  defaultDriver: string | null;
}

interface DealershipSeed {
  code: string;
  name: string;
  city: string;
  phone?: string;
  regionCode?: string;
}

import { OPS_DRIVER_NAMES } from '../data/opsDrivers';
import { plateOwner } from '../data/operatorVisibility';

function dataPath(filename: string): string {
  const candidates = [
    join(process.cwd(), 'prisma', 'data', filename),
    join(process.cwd(), 'api', 'prisma', 'data', filename),
    join(__dirname, '..', '..', 'prisma', 'data', filename),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`Arquivo de dados não encontrado: ${filename}`);
  return found;
}

function loadJson<T>(filename: string): T {
  return JSON.parse(readFileSync(dataPath(filename), 'utf-8')) as T;
}

/**
 * Senha inicial de um usuário de bootstrap.
 * Em produção vem só da variável de ambiente (nada fixo no código, que é público).
 * Em dev/teste usa a senha local de sempre.
 */
export function bootstrapPassword(envValue: string | undefined, devFallback: string): string | null {
  const value = envValue?.trim();
  if (value) return value;
  return process.env.NODE_ENV === 'production' ? null : devFallback;
}

/**
 * Garante os usuários de produção.
 * Padrão: lsl@.com (Admin) e ag@.com (Operação).
 *
 * A senha só é definida quando o usuário é CRIADO. Se ele já existe, a senha
 * do banco é mantida — assim uma troca de senha feita no app não volta a cada
 * reinício do servidor.
 */
export async function ensureBootstrapUsers(prisma: PrismaClient): Promise<void> {
  const users = [
    {
      email: (process.env.BOOTSTRAP_ADMIN_EMAIL || 'lsl@.com').trim().toLowerCase(),
      password: bootstrapPassword(process.env.BOOTSTRAP_ADMIN_PASSWORD, 'lsl123'),
      name: process.env.BOOTSTRAP_ADMIN_NAME || 'LSL Admin',
      role: Role.ADMIN,
    },
    {
      email: (process.env.BOOTSTRAP_OPS_EMAIL || 'ag@.com').trim().toLowerCase(),
      password: bootstrapPassword(process.env.BOOTSTRAP_OPS_PASSWORD, 'ag123'),
      name: process.env.BOOTSTRAP_OPS_NAME || 'AG Operação',
      role: Role.OPERACAO,
    },
  ];

  for (const u of users) {
    const existing = await prisma.user.findUnique({ where: { email: u.email }, select: { id: true } });
    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: { name: u.name, role: u.role, active: true },
      });
      continue;
    }
    if (!u.password) {
      console.warn(
        `Usuário ${u.email} não existe e não há senha inicial definida no ambiente — não foi criado.`,
      );
      continue;
    }
    await prisma.user.create({
      data: {
        name: u.name,
        email: u.email,
        passwordHash: await bcrypt.hash(u.password, 10),
        role: u.role,
        active: true,
      },
    });
  }

  const adminEmail = users[0].email;
  const opsEmail = users[1].email;

  // Desativa logins antigos de bootstrap/demo (se existirem)
  const legacy = [
    'admin@frotatms.app',
    'operacao@frotatms.app',
    'a@a.com',
    'o@o.com',
    'c@c.com',
    'admin@frotatms.com',
    'operacao@frotatms.com',
  ].filter((e) => e !== adminEmail && e !== opsEmail);

  if (legacy.length > 0) {
    await prisma.user.updateMany({
      where: { email: { in: legacy } },
      data: { active: false },
    });
  }

  console.log(`Usuários de acesso: Admin ${adminEmail} · Operação ${opsEmail}`);
}

/** @deprecated use ensureBootstrapUsers */
export async function bootstrapAdminIfEmpty(prisma: PrismaClient): Promise<void> {
  await ensureBootstrapUsers(prisma);
}

/**
 * Garante a lista oficial de motoristas (upsert por nome — se repetir, mantém um).
 */
export async function ensureOpsDrivers(prisma: PrismaClient): Promise<number> {
  let n = 0;
  for (const raw of OPS_DRIVER_NAMES) {
    const name = raw.trim().replace(/\s+/g, ' ');
    if (name.length < 2) continue;
    await prisma.driver.upsert({
      where: { name },
      create: { name, active: true, blocked: false },
      update: { active: true },
    });
    n += 1;
  }
  console.log(`Motoristas oficiais garantidos: ${n}`);
  return n;
}

/**
 * Restaura frota + concessionárias se estiverem vazios.
 * NÃO apaga usuários. Pode limpar roteiros/viagens ao restaurar.
 */
export async function bootstrapReferenceDataIfEmpty(prisma: PrismaClient): Promise<void> {
  const force = process.env.RESTORE_OPS_DATA === 'true';
  const vehicleCount = await prisma.vehicle.count();
  const dealershipCount = await prisma.dealership.count();

  if (!force && vehicleCount > 0 && dealershipCount > 0) {
    return;
  }

  console.log(
    force
      ? 'RESTORE_OPS_DATA=true — reimportando frota/concessionárias (usuários preservados)...'
      : 'Dados operacionais vazios — importando frota/concessionárias...',
  );

  // Limpa só o operacional transitório (roteiros podem ser apagados)
  await prisma.auditLog.deleteMany();
  await prisma.vehicleHistory.deleteMany();
  await prisma.plateUnavailability.deleteMany();
  await prisma.planningCity.deleteMany();
  await prisma.importBatch.deleteMany();
  await prisma.routeProduct.deleteMany();
  await prisma.routeVehicle.deleteMany();
  await prisma.routeDealership.deleteMany();
  await prisma.trip.deleteMany();
  await prisma.route.deleteMany();
  await prisma.priorityProduct.deleteMany();
  await prisma.dealership.deleteMany();
  await prisma.vehicle.deleteMany();
  // Driver pode existir — limpa para re-sincronizar das placas
  try {
    await prisma.driver.deleteMany();
  } catch {
    /* modelo pode não existir em schema antigo */
  }

  const dealershipRows = loadJson<DealershipSeed[]>('dealerships.json');
  for (const d of dealershipRows) {
    const cityKey = normalizeCityKey(d.city);
    const coords = CITY_COORDS[cityKey];
    if (!coords) {
      console.warn(`Sem coordenadas para cidade: ${d.city} — pulando`);
      continue;
    }
    const distanceKm = Math.round(distanceFromBase(coords.lat, coords.lng) * 10) / 10;
    const avgTravelDays = avgTravelDaysFromDistance(distanceKm);
    const region =
      d.regionCode !== undefined && d.regionCode !== '' ? `Região ${d.regionCode}` : d.city;
    await prisma.dealership.create({
      data: {
        code: d.code,
        name: d.name,
        city: d.city,
        state: inferState(d.city),
        region,
        phone: d.phone || null,
        distanceKm,
        avgTravelDays,
        allowedVehicle: AllowedVehicleType.AMBOS,
        active: true,
      },
    });
  }

  const vehicleRows = loadJson<VehicleSeed[]>('vehicles.json');
  for (const v of vehicleRows) {
    const plate = v.plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
    await prisma.vehicle.create({
      data: {
        plate,
        type: VehicleType.TRUCK,
        brand: '—',
        model: '—',
        year: 2020,
        capacityMotos: v.capacityMotos,
        defaultDriver: v.defaultDriver,
        status: VehicleStatus.DISPONIVEL,
        owner: plateOwner(plate),
        notes: v.plateDisplay && v.plateDisplay !== plate ? `Placa original: ${v.plateDisplay}` : null,
      },
    });
  }

  // Não cria “mesa” de demo — Admin monta roteiros direto.

  const vehicles = await prisma.vehicle.count();
  const dealerships = await prisma.dealership.count();
  console.log(`Dados restaurados: ${vehicles} veículos, ${dealerships} concessionárias.`);
}
