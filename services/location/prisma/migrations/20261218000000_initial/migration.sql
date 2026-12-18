CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TYPE "SharingStatus" AS ENUM ('ACTIVE', 'STOPPED', 'EXPIRED');

CREATE TABLE "LocationSharingSession" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "status" "SharingStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "CurrentLocation" (
  "id" UUID NOT NULL PRIMARY KEY,
  "sessionId" UUID NOT NULL,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "position" geography(Point,4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint("longitude", "latitude"), 4326)::geography) STORED,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CurrentLocation_check_1" CHECK (latitude BETWEEN -90 AND 90),
  CONSTRAINT "CurrentLocation_check_2" CHECK (longitude BETWEEN -180 AND 180)
);

CREATE TABLE "MapPin" (
  "id" UUID NOT NULL PRIMARY KEY,
  "groupId" UUID NOT NULL,
  "creatorId" UUID NOT NULL,
  "label" TEXT NOT NULL,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "position" geography(Point,4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint("longitude", "latitude"), 4326)::geography) STORED,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MapPin_check_1" CHECK (latitude BETWEEN -90 AND 90),
  CONSTRAINT "MapPin_check_2" CHECK (longitude BETWEEN -180 AND 180)
);

CREATE INDEX "LocationSharingSession_groupId_status_expiresAt_idx" ON "LocationSharingSession" ("groupId", "status", "expiresAt");

CREATE INDEX "LocationSharingSession_userId_status_idx" ON "LocationSharingSession" ("userId", "status");

CREATE UNIQUE INDEX "CurrentLocation_sessionId_key" ON "CurrentLocation" ("sessionId");

CREATE INDEX "CurrentLocation_position_gist" ON "CurrentLocation" USING GIST ("position");

CREATE INDEX "MapPin_position_gist" ON "MapPin" USING GIST ("position");

CREATE INDEX "MapPin_groupId_expiresAt_idx" ON "MapPin" ("groupId", "expiresAt");

CREATE UNIQUE INDEX "one_active_sharing_session" ON "LocationSharingSession" ("groupId", "userId") WHERE "status" = 'ACTIVE';

ALTER TABLE "CurrentLocation" ADD CONSTRAINT "CurrentLocation_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "LocationSharingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
