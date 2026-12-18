CREATE TYPE "SplitType" AS ENUM ('EQUAL', 'EXACT', 'PERCENTAGE');

CREATE TYPE "RevisionAction" AS ENUM ('CREATED', 'UPDATED', 'DELETED');

CREATE TABLE "Expense" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "payerId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "description" TEXT NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "splitType" "SplitType" NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "deletedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Expense_check_1" CHECK ("amountMinor" > 0)
);

CREATE TABLE "ExpenseShare" (
  "id" UUID NOT NULL PRIMARY KEY,
  "expenseId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "percentageBasisPoints" INTEGER,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ExpenseShare_check_1" CHECK ("amountMinor" >= 0),
  CONSTRAINT "ExpenseShare_check_2" CHECK ("percentageBasisPoints" BETWEEN 0 AND 10000)
);

CREATE TABLE "ExpenseSettlement" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "payerId" UUID NOT NULL,
  "recipientId" UUID NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ExpenseSettlement_check_1" CHECK ("amountMinor" > 0),
  CONSTRAINT "ExpenseSettlement_check_2" CHECK ("payerId" <> "recipientId")
);

CREATE TABLE "ExpenseRevision" (
  "id" UUID NOT NULL PRIMARY KEY,
  "expenseId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "actorId" UUID NOT NULL,
  "action" "RevisionAction" NOT NULL,
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE UNIQUE INDEX "Expense_createdById_idempotencyKey_key" ON "Expense" ("createdById", "idempotencyKey");

CREATE INDEX "Expense_groupId_createdAt_idx" ON "Expense" ("groupId", "createdAt");

CREATE UNIQUE INDEX "ExpenseShare_expenseId_userId_key" ON "ExpenseShare" ("expenseId", "userId");

CREATE UNIQUE INDEX "ExpenseSettlement_payerId_idempotencyKey_key" ON "ExpenseSettlement" ("payerId", "idempotencyKey");

CREATE INDEX "ExpenseSettlement_groupId_createdAt_idx" ON "ExpenseSettlement" ("groupId", "createdAt");

CREATE UNIQUE INDEX "ExpenseRevision_expenseId_version_key" ON "ExpenseRevision" ("expenseId", "version");

ALTER TABLE "ExpenseShare" ADD CONSTRAINT "ExpenseShare_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ExpenseRevision" ADD CONSTRAINT "ExpenseRevision_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
