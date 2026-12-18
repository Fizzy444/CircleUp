CREATE TYPE "AccountStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'DELETED');

CREATE TYPE "AccountRole" AS ENUM ('USER', 'ADMIN', 'MODERATOR');

CREATE TYPE "GroupRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');

CREATE TYPE "VerificationPurpose" AS ENUM ('EMAIL', 'PASSWORD_RESET');

CREATE TABLE "User" (
  "id" UUID NOT NULL PRIMARY KEY,
  "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "dateOfBirth" DATE NOT NULL,
  "status" "AccountStatus" NOT NULL DEFAULT 'PENDING',
  "role" "AccountRole" NOT NULL DEFAULT 'USER',
  "regionId" UUID,
  "organizationId" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "UserProfile" (
  "id" UUID NOT NULL PRIMARY KEY,
  "userId" UUID NOT NULL,
  "displayName" TEXT NOT NULL,
  "avatarKey" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "UserSession" (
  "id" UUID NOT NULL PRIMARY KEY,
  "userId" UUID NOT NULL,
  "refreshTokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "revokedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "VerificationToken" (
  "id" UUID NOT NULL PRIMARY KEY,
  "userId" UUID NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "purpose" "VerificationPurpose" NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "usedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "Group" (
  "id" UUID NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "ownerId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "GroupMembership" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "role" "GroupRole" NOT NULL DEFAULT 'MEMBER',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "GroupInvitation" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "usageLimit" INTEGER NOT NULL,
  "usageCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "GroupInvitation_check_1" CHECK ("usageLimit" > 0),
  CONSTRAINT "GroupInvitation_check_2" CHECK ("usageCount" BETWEEN 0 AND "usageLimit")
);

CREATE UNIQUE INDEX "User_email_key" ON "User" ("email");

CREATE INDEX "User_regionId_organizationId_idx" ON "User" ("regionId", "organizationId");

CREATE UNIQUE INDEX "UserProfile_userId_key" ON "UserProfile" ("userId");

CREATE UNIQUE INDEX "UserSession_refreshTokenHash_key" ON "UserSession" ("refreshTokenHash");

CREATE INDEX "UserSession_userId_expiresAt_idx" ON "UserSession" ("userId", "expiresAt");

CREATE UNIQUE INDEX "VerificationToken_tokenHash_key" ON "VerificationToken" ("tokenHash");

CREATE INDEX "VerificationToken_userId_purpose_idx" ON "VerificationToken" ("userId", "purpose");

CREATE INDEX "Group_ownerId_idx" ON "Group" ("ownerId");

CREATE UNIQUE INDEX "GroupMembership_groupId_userId_key" ON "GroupMembership" ("groupId", "userId");

CREATE INDEX "GroupMembership_userId_idx" ON "GroupMembership" ("userId");

CREATE UNIQUE INDEX "GroupInvitation_tokenHash_key" ON "GroupInvitation" ("tokenHash");

CREATE INDEX "GroupInvitation_groupId_expiresAt_idx" ON "GroupInvitation" ("groupId", "expiresAt");

ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserSession" ADD CONSTRAINT "UserSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "VerificationToken" ADD CONSTRAINT "VerificationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Group" ADD CONSTRAINT "Group_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "GroupMembership" ADD CONSTRAINT "GroupMembership_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GroupMembership" ADD CONSTRAINT "GroupMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GroupInvitation" ADD CONSTRAINT "GroupInvitation_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GroupInvitation" ADD CONSTRAINT "GroupInvitation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
