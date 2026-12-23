-- Phase 6 additive schema for optional cardio and durable review idempotency.
-- Only the default changes for MachinePreference; existing explicit saved
-- values (including true) are left untouched.
ALTER TABLE "MachinePreference" ALTER COLUMN "walkGoalEnabled" SET DEFAULT false;

ALTER TABLE "Set"
  ADD COLUMN "cardioActivity" TEXT,
  ADD COLUMN "enteredDistance" TEXT,
  ADD COLUMN "enteredDistanceUnit" TEXT;

ALTER TABLE "NativeHealthReview"
  ADD COLUMN "resolutionFingerprint" TEXT;
