CREATE TYPE "UploadStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'EXPIRED');

CREATE TYPE "ReservationStatus" AS ENUM ('RESERVED', 'CONSUMED', 'RELEASED');

CREATE TABLE "Album" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "creatorId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "MediaAsset" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "uploaderId" UUID NOT NULL,
  "albumId" UUID,
  "objectKey" TEXT NOT NULL,
  "filename" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "sizeBytes" BIGINT NOT NULL,
  "thumbnailKey" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MediaAsset_check_1" CHECK ("sizeBytes" > 0)
);

CREATE TABLE "UploadSession" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "uploaderId" UUID NOT NULL,
  "objectKey" TEXT NOT NULL,
  "expectedBytes" BIGINT NOT NULL,
  "status" "UploadStatus" NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "assetId" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "UploadSession_check_1" CHECK ("expectedBytes" > 0)
);

CREATE TABLE "StorageQuotaReservation" (
  "id" UUID NOT NULL PRIMARY KEY,
  "uploadId" UUID NOT NULL,
  "groupId" UUID NOT NULL,
  "sizeBytes" BIGINT NOT NULL,
  "status" "ReservationStatus" NOT NULL DEFAULT 'RESERVED',
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "StorageQuotaReservation_check_1" CHECK ("sizeBytes" > 0)
);

CREATE INDEX "Album_groupId_createdAt_idx" ON "Album" ("groupId", "createdAt");

CREATE UNIQUE INDEX "MediaAsset_objectKey_key" ON "MediaAsset" ("objectKey");

CREATE INDEX "MediaAsset_groupId_createdAt_idx" ON "MediaAsset" ("groupId", "createdAt");

CREATE INDEX "MediaAsset_albumId_idx" ON "MediaAsset" ("albumId");

CREATE UNIQUE INDEX "UploadSession_objectKey_key" ON "UploadSession" ("objectKey");

CREATE UNIQUE INDEX "UploadSession_assetId_key" ON "UploadSession" ("assetId");

CREATE INDEX "UploadSession_groupId_status_expiresAt_idx" ON "UploadSession" ("groupId", "status", "expiresAt");

CREATE UNIQUE INDEX "StorageQuotaReservation_uploadId_key" ON "StorageQuotaReservation" ("uploadId");

CREATE INDEX "StorageQuotaReservation_groupId_status_expiresAt_idx" ON "StorageQuotaReservation" ("groupId", "status", "expiresAt");

ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "Album"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "UploadSession" ADD CONSTRAINT "UploadSession_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StorageQuotaReservation" ADD CONSTRAINT "StorageQuotaReservation_uploadId_fkey" FOREIGN KEY ("uploadId") REFERENCES "UploadSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
