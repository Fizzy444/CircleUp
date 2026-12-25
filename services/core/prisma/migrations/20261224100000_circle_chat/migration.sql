CREATE TABLE "ChatMessage" (
  "sequence" BIGSERIAL PRIMARY KEY,
  "id" UUID NOT NULL UNIQUE,
  "groupId" UUID NOT NULL REFERENCES "Group"("id") ON DELETE CASCADE,
  "authorId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "body" TEXT NOT NULL,
  "replyTo" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "edited" BOOLEAN NOT NULL DEFAULT false,
  "deleted" BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX "ChatMessage_groupId_sequence_idx" ON "ChatMessage"("groupId", "sequence");
