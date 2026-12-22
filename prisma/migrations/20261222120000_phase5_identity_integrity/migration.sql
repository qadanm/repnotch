-- Phase 5 additive identity, calendar, typed-load, backup provenance and
-- mirror-lease fence fields. No existing row is rewritten or dropped.
ALTER TABLE "User" ADD COLUMN "ownerGeneration" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "restoredAt" TIMESTAMP(3);

ALTER TABLE "GymEquipment" ADD COLUMN "alias" TEXT,
ADD COLUMN "archivedAt" TIMESTAMP(3);

ALTER TABLE "Session" ADD COLUMN "localDate" TEXT,
ADD COLUMN "timeZone" TEXT,
ADD COLUMN "datePrecision" TEXT;

ALTER TABLE "Set" ADD COLUMN "enteredWeight" TEXT,
ADD COLUMN "enteredUnit" TEXT;

ALTER TABLE "NativeHealthSample" ADD COLUMN "provenance" TEXT;

ALTER TABLE "NativeHealthReview" ADD COLUMN "provenance" TEXT,
ADD COLUMN "sourceOperationId" TEXT;
CREATE UNIQUE INDEX "NativeHealthReview_sourceOperationId_key" ON "NativeHealthReview"("sourceOperationId");

ALTER TABLE "NativeWatchMirror" ADD COLUMN "mirrorId" TEXT,
ADD COLUMN "generation" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "payloadHash" TEXT,
ADD COLUMN "stoppedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "NativeWatchMirror_mirrorId_key" ON "NativeWatchMirror"("mirrorId");
