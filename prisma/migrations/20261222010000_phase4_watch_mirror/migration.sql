-- Phase 4 optional read-only watch mirror projection (additive, ephemeral).
CREATE TABLE "NativeWatchMirror" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "epoch" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "done" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "station" TEXT NOT NULL,
    "restEndsAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NativeWatchMirror_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NativeWatchMirror_deviceId_key" ON "NativeWatchMirror"("deviceId");
CREATE INDEX "NativeWatchMirror_userId_updatedAt_idx" ON "NativeWatchMirror"("userId", "updatedAt");
ALTER TABLE "NativeWatchMirror" ADD CONSTRAINT "NativeWatchMirror_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NativeWatchMirror" ADD CONSTRAINT "NativeWatchMirror_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "NativeDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
