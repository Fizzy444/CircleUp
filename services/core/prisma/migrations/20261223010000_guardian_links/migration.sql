CREATE TYPE "GuardianLinkStatus" AS ENUM ('PENDING', 'ACTIVE', 'DECLINED', 'REVOKED');

CREATE TYPE "ConsentScope" AS ENUM ('ACCOUNT', 'GROUPS', 'LOCATION', 'CALLS', 'MEDIA', 'NOTIFICATIONS');

CREATE TABLE "GuardianLink" (
  "id" UUID NOT NULL PRIMARY KEY,
  "guardianUserId" UUID NOT NULL,
  "wardUserId" UUID NOT NULL,
  "status" "GuardianLinkStatus" NOT NULL DEFAULT 'PENDING',
  "requestedById" UUID NOT NULL,
  "relationship" TEXT NOT NULL,
  "verifiedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "ConsentRecord" (
  "id" UUID NOT NULL PRIMARY KEY,
  "linkId" UUID NOT NULL,
  "scope" "ConsentScope" NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "recordedById" UUID NOT NULL,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMPTZ(3)
);

CREATE UNIQUE INDEX "GuardianLink_guardianUserId_wardUserId_key" ON "GuardianLink"("guardianUserId", "wardUserId");
CREATE INDEX "GuardianLink_wardUserId_status_idx" ON "GuardianLink"("wardUserId", "status");
CREATE INDEX "GuardianLink_guardianUserId_status_idx" ON "GuardianLink"("guardianUserId", "status");
CREATE INDEX "ConsentRecord_linkId_scope_recordedAt_idx" ON "ConsentRecord"("linkId", "scope", "recordedAt");

ALTER TABLE "GuardianLink" ADD CONSTRAINT "GuardianLink_guardianUserId_fkey" FOREIGN KEY ("guardianUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GuardianLink" ADD CONSTRAINT "GuardianLink_wardUserId_fkey" FOREIGN KEY ("wardUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "GuardianLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
