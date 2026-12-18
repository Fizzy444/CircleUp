CREATE TYPE "EventStatus" AS ENUM ('SCHEDULED', 'CANCELLED');

CREATE TYPE "RsvpResponse" AS ENUM ('GOING', 'DECLINED', 'MAYBE');

CREATE TYPE "ReminderStatus" AS ENUM ('PENDING', 'SENT', 'CANCELLED');

CREATE TABLE "Event" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "creatorId" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "endsAt" TIMESTAMPTZ(3) NOT NULL,
  "location" TEXT,
  "status" "EventStatus" NOT NULL DEFAULT 'SCHEDULED',
  "cancelledAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Event_check_1" CHECK ("endsAt" > "startsAt")
);

CREATE TABLE "EventRSVP" (
  "id" UUID NOT NULL PRIMARY KEY,
  "eventId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "response" "RsvpResponse" NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "EventReminder" (
  "id" UUID NOT NULL PRIMARY KEY,
  "eventId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
  "status" "ReminderStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE INDEX "Event_groupId_startsAt_idx" ON "Event" ("groupId", "startsAt");

CREATE UNIQUE INDEX "EventRSVP_eventId_userId_key" ON "EventRSVP" ("eventId", "userId");

CREATE UNIQUE INDEX "EventReminder_eventId_userId_scheduledAt_key" ON "EventReminder" ("eventId", "userId", "scheduledAt");

CREATE INDEX "EventReminder_status_scheduledAt_idx" ON "EventReminder" ("status", "scheduledAt");

ALTER TABLE "EventRSVP" ADD CONSTRAINT "EventRSVP_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EventReminder" ADD CONSTRAINT "EventReminder_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
