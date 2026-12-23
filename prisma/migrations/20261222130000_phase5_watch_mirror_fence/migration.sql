-- Phase 5 Watch mirror fencing: durable owner-wide generation high-water and
-- the owner context generation captured by each active lease.
ALTER TABLE "User" ADD COLUMN "watchMirrorGeneration" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "NativeWatchMirror" ADD COLUMN "ownerGeneration" INTEGER NOT NULL DEFAULT 1;
