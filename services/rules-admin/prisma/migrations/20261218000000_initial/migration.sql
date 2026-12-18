CREATE TYPE "RuleDataType" AS ENUM ('BOOLEAN', 'INTEGER', 'STRING', 'JSON');

CREATE TYPE "RuleScope" AS ENUM ('GLOBAL', 'REGION', 'ORGANIZATION');

CREATE TYPE "ModerationStatus" AS ENUM ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED');

CREATE TABLE "RuleDefinition" (
  "id" UUID NOT NULL PRIMARY KEY,
  "key" TEXT NOT NULL,
  "dataType" "RuleDataType" NOT NULL,
  "description" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "RuleValue" (
  "id" UUID NOT NULL PRIMARY KEY,
  "definitionId" UUID NOT NULL,
  "scope" "RuleScope" NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "RuleVersion" (
  "id" UUID NOT NULL PRIMARY KEY,
  "ruleValueId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "value" JSONB NOT NULL,
  "changedById" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "AuditLog" (
  "id" UUID NOT NULL PRIMARY KEY,
  "actorId" UUID,
  "action" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "resourceId" UUID NOT NULL,
  "details" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "Report" (
  "id" UUID NOT NULL PRIMARY KEY,
  "reporterId" UUID NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetId" UUID NOT NULL,
  "reason" TEXT NOT NULL,
  "status" "ModerationStatus" NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "ModerationAction" (
  "id" UUID NOT NULL PRIMARY KEY,
  "reportId" UUID NOT NULL,
  "moderatorId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE UNIQUE INDEX "RuleDefinition_key_key" ON "RuleDefinition" ("key");

CREATE UNIQUE INDEX "RuleValue_definitionId_scope_scopeKey_key" ON "RuleValue" ("definitionId", "scope", "scopeKey");

CREATE UNIQUE INDEX "RuleVersion_ruleValueId_version_key" ON "RuleVersion" ("ruleValueId", "version");

CREATE INDEX "AuditLog_resourceType_resourceId_createdAt_idx" ON "AuditLog" ("resourceType", "resourceId", "createdAt");

CREATE INDEX "Report_status_createdAt_idx" ON "Report" ("status", "createdAt");

CREATE INDEX "ModerationAction_reportId_createdAt_idx" ON "ModerationAction" ("reportId", "createdAt");

ALTER TABLE "RuleValue" ADD CONSTRAINT "RuleValue_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "RuleDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RuleVersion" ADD CONSTRAINT "RuleVersion_ruleValueId_fkey" FOREIGN KEY ("ruleValueId") REFERENCES "RuleValue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
