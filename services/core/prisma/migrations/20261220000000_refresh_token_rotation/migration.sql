CREATE TABLE "ConsumedRefreshToken" (
    "id" UUID NOT NULL PRIMARY KEY,
    "sessionId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "consumedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "ConsumedRefreshToken_tokenHash_key" ON "ConsumedRefreshToken" ("tokenHash");
CREATE INDEX "ConsumedRefreshToken_sessionId_idx" ON "ConsumedRefreshToken" ("sessionId");
ALTER TABLE "ConsumedRefreshToken" ADD CONSTRAINT "ConsumedRefreshToken_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "UserSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
