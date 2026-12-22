ALTER TABLE "NotificationPreference"
  ADD COLUMN "guardianLocked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "lockedById" UUID,
  ADD COLUMN "lockedAt" TIMESTAMPTZ(3);

ALTER TABLE "NotificationPreference"
  ADD CONSTRAINT "NotificationPreference_guardian_lock_check"
  CHECK (
    ("guardianLocked" = false AND "lockedById" IS NULL AND "lockedAt" IS NULL)
    OR ("guardianLocked" = true AND "lockedById" IS NOT NULL AND "lockedAt" IS NOT NULL)
  );

CREATE INDEX "NotificationPreference_userId_guardianLocked_idx"
  ON "NotificationPreference" ("userId", "guardianLocked");
