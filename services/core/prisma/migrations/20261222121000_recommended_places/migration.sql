CREATE TABLE recommended_place (
 id UUID PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL,
 latitude DOUBLE PRECISION NOT NULL CHECK(latitude BETWEEN -90 AND 90),
 longitude DOUBLE PRECISION NOT NULL CHECK(longitude BETWEEN -180 AND 180),
 active BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX nearby_active ON recommended_place(latitude) WHERE active;
CREATE TABLE place_request(scope TEXT PRIMARY KEY, hash TEXT NOT NULL, id UUID NOT NULL REFERENCES recommended_place(id) ON DELETE RESTRICT);
