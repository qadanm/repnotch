-- Machine Day: durable station/variant identity on exercises, physical machine
-- setup on gym equipment, and a canonical payload fingerprint for idempotent
-- session replays. Additive and nullable, so existing rows stay untouched.

ALTER TABLE "Exercise" ADD COLUMN "machineKey" TEXT;
ALTER TABLE "GymEquipment" ADD COLUMN "machineKey" TEXT,
  ADD COLUMN "machineStation" TEXT,
  ADD COLUMN "machineVariant" TEXT,
  ADD COLUMN "machineNumber" TEXT,
  ADD COLUMN "seatPosition" TEXT,
  ADD COLUMN "setupNotes" TEXT,
  ADD COLUMN "stepKg" DOUBLE PRECISION;
ALTER TABLE "Session" ADD COLUMN "importFingerprint" TEXT;

CREATE UNIQUE INDEX "Exercise_userId_machineKey_key" ON "Exercise"("userId", "machineKey");
CREATE UNIQUE INDEX "GymEquipment_gymId_machineKey_key" ON "GymEquipment"("gymId", "machineKey");
