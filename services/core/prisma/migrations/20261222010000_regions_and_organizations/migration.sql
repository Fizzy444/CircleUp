CREATE TABLE "Region" (
  "id" UUID NOT NULL PRIMARY KEY,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Region_code_nonempty" CHECK (length(trim("code")) > 0),
  CONSTRAINT "Region_name_nonempty" CHECK (length(trim("name")) > 0)
);

CREATE UNIQUE INDEX "Region_code_key" ON "Region" ("code");

CREATE TABLE "Organization" (
  "id" UUID NOT NULL PRIMARY KEY,
  "regionId" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Organization_code_nonempty" CHECK (length(trim("code")) > 0),
  CONSTRAINT "Organization_name_nonempty" CHECK (length(trim("name")) > 0),
  CONSTRAINT "Organization_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Organization_regionId_code_key" ON "Organization" ("regionId", "code");
CREATE INDEX "Organization_regionId_active_idx" ON "Organization" ("regionId", "active");
