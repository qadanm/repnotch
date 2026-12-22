-- Phase 3: per-account machine plan/display preferences (additive; old rows
-- and older backups keep their defaults without any backfill).
CREATE TABLE "MachinePreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "trainingDays" INTEGER[] DEFAULT ARRAY[1, 3, 5]::INTEGER[],
    "walkGoalEnabled" BOOLEAN NOT NULL DEFAULT true,
    "walkGoalMeters" DOUBLE PRECISION NOT NULL DEFAULT 1609.344,
    "weightUnit" TEXT NOT NULL DEFAULT 'LB',
    "preferredVariants" JSONB NOT NULL DEFAULT '{}',
    "preferredMachines" JSONB NOT NULL DEFAULT '{}',
    "stationOrder" TEXT[] DEFAULT ARRAY['leg-press', 'chest-press', 'lat-pulldown', 'seated-row', 'seated-leg-curl', 'shoulder-press', 'biceps-curl', 'triceps-extension']::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MachinePreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MachinePreference_userId_key" ON "MachinePreference"("userId");
ALTER TABLE "MachinePreference" ADD CONSTRAINT "MachinePreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
