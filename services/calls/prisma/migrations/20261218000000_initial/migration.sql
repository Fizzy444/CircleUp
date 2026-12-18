CREATE TYPE "CallType" AS ENUM ('AUDIO', 'VIDEO');

CREATE TYPE "CallStatus" AS ENUM ('PENDING', 'ACTIVE', 'ENDED', 'CANCELLED');

CREATE TABLE "Call" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "eventId" UUID,
  "createdById" UUID NOT NULL,
  "roomId" TEXT NOT NULL,
  "type" "CallType" NOT NULL,
  "status" "CallStatus" NOT NULL DEFAULT 'PENDING',
  "endedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "CallParticipant" (
  "id" UUID NOT NULL PRIMARY KEY,
  "callId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE UNIQUE INDEX "Call_roomId_key" ON "Call" ("roomId");

CREATE INDEX "Call_groupId_status_createdAt_idx" ON "Call" ("groupId", "status", "createdAt");

CREATE INDEX "Call_eventId_idx" ON "Call" ("eventId");

CREATE INDEX "CallParticipant_callId_userId_joinedAt_idx" ON "CallParticipant" ("callId", "userId", "joinedAt");

CREATE UNIQUE INDEX "one_active_call_participant" ON "CallParticipant" ("callId", "userId") WHERE "leftAt" IS NULL;

ALTER TABLE "CallParticipant" ADD CONSTRAINT "CallParticipant_callId_fkey" FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE CASCADE ON UPDATE CASCADE;
