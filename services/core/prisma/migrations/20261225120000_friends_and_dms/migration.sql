CREATE TYPE "FriendshipStatus" AS ENUM ('PENDING', 'ACCEPTED');

CREATE TABLE "Friendship" (
  "id" UUID NOT NULL,
  "requesterId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "addresseeId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "status" "FriendshipStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Friendship_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Friendship_requesterId_addresseeId_key" UNIQUE ("requesterId", "addresseeId")
);
CREATE INDEX "Friendship_addresseeId_status_idx" ON "Friendship"("addresseeId", "status");
CREATE INDEX "Friendship_requesterId_status_idx" ON "Friendship"("requesterId", "status");

CREATE TABLE "DirectMessage" (
  "sequence" BIGSERIAL PRIMARY KEY,
  "id" UUID NOT NULL UNIQUE,
  "pairKey" TEXT NOT NULL,
  "senderId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "recipientId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "DirectMessage_pairKey_sequence_idx" ON "DirectMessage"("pairKey", "sequence");
CREATE INDEX "DirectMessage_senderId_idx" ON "DirectMessage"("senderId");
CREATE INDEX "DirectMessage_recipientId_idx" ON "DirectMessage"("recipientId");
