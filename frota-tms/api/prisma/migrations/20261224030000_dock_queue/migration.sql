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
    "priorityOff" BOOLEAN NOT NULL DEFAULT false,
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

CREATE TABLE "DockMinuta" (
    "minuta" TEXT NOT NULL PRIMARY KEY,
    "motoCount" INTEGER NOT NULL DEFAULT 0,
    "earliestExpiry" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE "DockSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE "DockPush" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entryId" TEXT NOT NULL,
    CONSTRAINT "DockPush_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "DockEntry" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  );

CREATE UNIQUE INDEX "DockPush_entryId_endpoint_key" ON "DockPush"("entryId", "endpoint");
