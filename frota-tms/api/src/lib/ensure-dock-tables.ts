type RawDb = { $executeRawUnsafe: (sql: string) => Promise<unknown> };

/**
 * Tabelas da Fila e Docas no Postgres de produção. A migration Prisma é SQLite e o
 * Render nem sempre roda migrate deploy. Só cria o que falta: não altera nenhuma
 * tabela que já existe.
 */
export const DOCK_SQL = [
  `CREATE TABLE IF NOT EXISTS "DockEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "token" TEXT NOT NULL,
    "minuta" TEXT NOT NULL,
    "driverName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "carrier" TEXT NOT NULL,
    "vehicleType" TEXT NOT NULL DEFAULT 'CONVENCIONAL',
    "tractorPlate" TEXT NOT NULL,
    "trailerPlate" TEXT NOT NULL,
    "trailerPlate2" TEXT,
    "returnsRacks" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'EM_VIAGEM',
    "priority" BOOLEAN NOT NULL DEFAULT false,
    "priorityOff" BOOLEAN NOT NULL DEFAULT false,
    "dock" TEXT,
    "arrivedAt" TIMESTAMP(3),
    "calledAt" TIMESTAMP(3),
    "unloadStartedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS "DockEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "action" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "dock" TEXT,
    "userId" TEXT,
    "userName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entryId" TEXT NOT NULL,
    CONSTRAINT "DockEvent_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "DockEntry" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  'CREATE UNIQUE INDEX IF NOT EXISTS "DockEntry_token_key" ON "DockEntry"("token")',
  'CREATE INDEX IF NOT EXISTS "DockEntry_status_idx" ON "DockEntry"("status")',
  'CREATE INDEX IF NOT EXISTS "DockEntry_tractorPlate_idx" ON "DockEntry"("tractorPlate")',
  'CREATE INDEX IF NOT EXISTS "DockEntry_finishedAt_idx" ON "DockEntry"("finishedAt")',
  'CREATE INDEX IF NOT EXISTS "DockEvent_entryId_idx" ON "DockEvent"("entryId")',
  `CREATE TABLE IF NOT EXISTS "DockMinuta" (
    "minuta" TEXT NOT NULL PRIMARY KEY,
    "motoCount" INTEGER NOT NULL DEFAULT 0,
    "earliestExpiry" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS "DockSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS "DockPush" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entryId" TEXT NOT NULL,
    CONSTRAINT "DockPush_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "DockEntry" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "DockPush_entryId_endpoint_key" ON "DockPush"("entryId", "endpoint")`,
  // No Supabase, tabela em "public" sem RLS fica aberta pela API pública do projeto.
  // Aqui há nome e telefone de motorista. O FrotaTMS conecta como dono e não é afetado.
  'ALTER TABLE "DockEntry" ENABLE ROW LEVEL SECURITY',
  'ALTER TABLE "DockEvent" ENABLE ROW LEVEL SECURITY',
  'ALTER TABLE "DockMinuta" ENABLE ROW LEVEL SECURITY',
  'ALTER TABLE "DockSetting" ENABLE ROW LEVEL SECURITY',
  'ALTER TABLE "DockPush" ENABLE ROW LEVEL SECURITY',
];

/** Uma falha aqui não derruba o FrotaTMS: só a Fila e Docas fica fora. */
export async function ensureDockTables(db: RawDb): Promise<void> {
  if (!/^postgres(ql)?:\/\//i.test(process.env.DATABASE_URL ?? '')) return;
  for (const sql of DOCK_SQL) {
    try {
      await db.$executeRawUnsafe(sql);
    } catch (err) {
      console.warn('Fila e Docas (ignorado):', (err as Error).message);
    }
  }
}
