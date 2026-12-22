CREATE TABLE pending_photo_delete (object_key TEXT PRIMARY KEY, attempted_at TIMESTAMPTZ NOT NULL DEFAULT now());
