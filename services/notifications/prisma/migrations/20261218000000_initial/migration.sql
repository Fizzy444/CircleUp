CREATE TYPE "Channel" AS ENUM ('PUSH', 'EMAIL', 'SMS');

CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED');

CREATE TABLE "DeviceToken" (
  "id" UUID NOT NULL PRIMARY KEY,
  "userId" UUID NOT NULL,
  "token" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "revokedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "Notification" (
  "id" UUID NOT NULL PRIMARY KEY,
  "userId" UUID NOT NULL,
  "templateKey" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "deduplicationKey" TEXT NOT NULL,
  "readAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "NotificationPreference" (
  "id" UUID NOT NULL PRIMARY KEY,
  "userId" UUID NOT NULL,
  "channel" "Channel" NOT NULL,
  "category" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "NotificationDelivery" (
  "id" UUID NOT NULL PRIMARY KEY,
  "notificationId" UUID NOT NULL,
  "channel" "Channel" NOT NULL,
  "destinationRef" TEXT NOT NULL,
  "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "NotificationDelivery_check_1" CHECK (attempts >= 0)
);

CREATE UNIQUE INDEX "DeviceToken_token_key" ON "DeviceToken" ("token");

CREATE INDEX "DeviceToken_userId_idx" ON "DeviceToken" ("userId");

CREATE UNIQUE INDEX "Notification_deduplicationKey_key" ON "Notification" ("deduplicationKey");

CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification" ("userId", "createdAt");

CREATE UNIQUE INDEX "NotificationPreference_userId_channel_category_key" ON "NotificationPreference" ("userId", "channel", "category");

CREATE UNIQUE INDEX "NotificationDelivery_notificationId_channel_destinationRef_key" ON "NotificationDelivery" ("notificationId", "channel", "destinationRef");

CREATE INDEX "NotificationDelivery_status_nextAttemptAt_idx" ON "NotificationDelivery" ("status", "nextAttemptAt");

ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;
