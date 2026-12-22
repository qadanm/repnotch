-- Phase 3 optional native iPhone Health import companion (additive). Raw
-- tokens/challenges/codes are never stored: only hashes plus a 4-char token
-- suffix for display. No existing table is altered.
CREATE TABLE "NativeDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'iPhone companion',
    "sourceId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenLast4" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY['health:import', 'health:receipt:read']::TEXT[],
    "bodyMassOptIn" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "NativeDevice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NativeDevice_tokenHash_key" ON "NativeDevice"("tokenHash");
CREATE UNIQUE INDEX "NativeDevice_userId_sourceId_key" ON "NativeDevice"("userId", "sourceId");
CREATE INDEX "NativeDevice_userId_revokedAt_idx" ON "NativeDevice"("userId", "revokedAt");
ALTER TABLE "NativeDevice" ADD CONSTRAINT "NativeDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NativePairingChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "challengeHash" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NativePairingChallenge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NativePairingChallenge_challengeHash_key" ON "NativePairingChallenge"("challengeHash");
CREATE UNIQUE INDEX "NativePairingChallenge_codeHash_key" ON "NativePairingChallenge"("codeHash");
CREATE INDEX "NativePairingChallenge_userId_expiresAt_idx" ON "NativePairingChallenge"("userId", "expiresAt");
ALTER TABLE "NativePairingChallenge" ADD CONSTRAINT "NativePairingChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NativeHealthReceipt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "eventAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "sessionId" TEXT,
    "bodyweightEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NativeHealthReceipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NativeHealthReceipt_deviceId_operationId_kind_key" ON "NativeHealthReceipt"("deviceId", "operationId", "kind");
CREATE INDEX "NativeHealthReceipt_userId_createdAt_idx" ON "NativeHealthReceipt"("userId", "createdAt");
ALTER TABLE "NativeHealthReceipt" ADD CONSTRAINT "NativeHealthReceipt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NativeHealthReceipt" ADD CONSTRAINT "NativeHealthReceipt_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "NativeDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
