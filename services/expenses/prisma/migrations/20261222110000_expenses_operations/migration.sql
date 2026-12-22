CREATE TABLE "expensesRequest" (scope TEXT PRIMARY KEY, hash TEXT NOT NULL, result JSONB NOT NULL);
ALTER TABLE "ExpenseSettlement" ADD COLUMN "confirmedAt" TIMESTAMPTZ(3);
UPDATE "ExpenseSettlement" SET "confirmedAt"="createdAt";
