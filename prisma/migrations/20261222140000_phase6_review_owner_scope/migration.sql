-- Existing data is unchanged. Scope operation uniqueness to owning account.
CREATE UNIQUE INDEX "NativeHealthReview_userId_sourceOperationId_key" ON "NativeHealthReview"("userId", "sourceOperationId");
DROP INDEX "NativeHealthReview_sourceOperationId_key";
