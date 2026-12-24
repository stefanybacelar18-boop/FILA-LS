-- CreateTable
CREATE TABLE "DockEntry" (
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
    "dock" TEXT,
    "arrivedAt" DATETIME,
    "calledAt" DATETIME,
    "unloadStartedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "DockEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "action" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "dock" TEXT,
    "userId" TEXT,
    "userName" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entryId" TEXT NOT NULL,
    CONSTRAINT "DockEvent_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "DockEntry" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "DockEntry_token_key" ON "DockEntry"("token");

-- CreateIndex
CREATE INDEX "DockEntry_status_idx" ON "DockEntry"("status");

-- CreateIndex
CREATE INDEX "DockEntry_tractorPlate_idx" ON "DockEntry"("tractorPlate");

-- CreateIndex
CREATE INDEX "DockEntry_finishedAt_idx" ON "DockEntry"("finishedAt");

-- CreateIndex
CREATE INDEX "DockEvent_entryId_idx" ON "DockEvent"("entryId");
