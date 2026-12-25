CREATE TABLE poll (
 id UUID PRIMARY KEY, group_id UUID NOT NULL, owner_id UUID NOT NULL, question TEXT NOT NULL,
 options JSONB NOT NULL, votes JSONB NOT NULL DEFAULT '{}', deadline TIMESTAMPTZ NOT NULL,
 closed BOOLEAN NOT NULL DEFAULT false, winner TEXT NOT NULL DEFAULT ''
);
CREATE INDEX poll_deadline ON poll(deadline) WHERE NOT closed;
