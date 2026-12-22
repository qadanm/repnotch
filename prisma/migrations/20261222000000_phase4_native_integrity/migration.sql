-- Phase 4 native HealthKit integrity (additive; existing v1 rows remain valid).
CREATE TABLE "ServerInstance" (
    "key" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ServerInstance_pkey" PRIMARY KEY ("key")
);
CREATE UNIQUE INDEX "ServerInstance_instanceId_key" ON "ServerInstance"("instanceId");

ALTER TABLE "User" ADD COLUMN "nativeAccountBinding" TEXT;
CREATE UNIQUE INDEX "User_nativeAccountBinding_key" ON "User"("nativeAccountBinding");

ALTER TABLE "NativeDevice" ADD COLUMN "deviceId" TEXT;
ALTER TABLE "NativeDevice" ADD COLUMN "accountBinding" TEXT;
ALTER TABLE "NativeDevice" ADD COLUMN "epoch" INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX "NativeDevice_deviceId_key" ON "NativeDevice"("deviceId");

ALTER TABLE "NativeHealthReceipt" ADD COLUMN "protocolVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "NativeHealthReceipt" ADD COLUMN "sampleKey" TEXT;
ALTER TABLE "NativeHealthReceipt" ADD COLUMN "reviewId" TEXT;
ALTER TABLE "NativeHealthReceipt" ADD COLUMN "instanceId" TEXT;

CREATE TABLE "NativeHealthSample" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "sampleKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "eventAt" TIMESTAMP(3) NOT NULL,
    "sessionId" TEXT,
    "bodyweightEntryId" TEXT,
    "receiptId" TEXT,
    "tombstone" BOOLEAN NOT NULL DEFAULT false,
    "tombstoneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NativeHealthSample_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NativeHealthSample_userId_instanceId_sampleKey_key" ON "NativeHealthSample"("userId", "instanceId", "sampleKey");
CREATE INDEX "NativeHealthSample_userId_createdAt_idx" ON "NativeHealthSample"("userId", "createdAt");
ALTER TABLE "NativeHealthSample" ADD CONSTRAINT "NativeHealthSample_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NativeHealthReview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "sampleKey" TEXT,
    "sampleId" TEXT,
    "receiptId" TEXT,
    "deviceId" TEXT,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'open',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB,
    "eventAt" TIMESTAMP(3),
    "resolution" TEXT,
    "resolutionNote" TEXT,
    "resolutionIdempotencyKey" TEXT,
    "linkedSessionId" TEXT,
    "linkedBodyweightEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "NativeHealthReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "NativeHealthReview_userId_state_idx" ON "NativeHealthReview"("userId", "state");
CREATE INDEX "NativeHealthReview_receiptId_idx" ON "NativeHealthReview"("receiptId");
CREATE UNIQUE INDEX "NativeHealthReview_receiptId_reason_key" ON "NativeHealthReview"("receiptId", "reason");
ALTER TABLE "NativeHealthReview" ADD CONSTRAINT "NativeHealthReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
