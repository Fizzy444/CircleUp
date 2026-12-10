CREATE TABLE IF NOT EXISTS users (
 id text PRIMARY KEY, name text NOT NULL, contact text UNIQUE NOT NULL, password text NOT NULL,
 dob date NOT NULL, region text NOT NULL DEFAULT '', org text NOT NULL DEFAULT '',
 verified boolean NOT NULL DEFAULT false, admin boolean NOT NULL DEFAULT false,
 suspended boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS sessions (
 digest text PRIMARY KEY, uid text NOT NULL REFERENCES users, expires timestamptz NOT NULL
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_scope text NOT NULL DEFAULT 'global';
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS status_text text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_color text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_key text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_version integer NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
CREATE TABLE IF NOT EXISTS email_otp_challenges (
 uid text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 record jsonb NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_otp_expiry ON email_otp_challenges(expires_at);
CREATE TABLE IF NOT EXISTS email_otp_limits (
 key text PRIMARY KEY,
 hits integer NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_otp_limit_expiry ON email_otp_limits(expires_at);
CREATE TABLE IF NOT EXISTS email_delivery_budget (
 bucket text PRIMARY KEY,
 send_date date NOT NULL,
 attempts integer NOT NULL
);
CREATE TABLE IF NOT EXISTS verification (
 uid text PRIMARY KEY REFERENCES users, nonce text NOT NULL, digest text NOT NULL,
 issued timestamptz NOT NULL DEFAULT now(), tries integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS groups (
 id text PRIMARY KEY, name text NOT NULL, owner text NOT NULL REFERENCES users,
 org text NOT NULL, region text NOT NULL, locked boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS members (
 gid text REFERENCES groups ON DELETE CASCADE, uid text REFERENCES users, PRIMARY KEY(gid,uid)
);
CREATE TABLE IF NOT EXISTS invites (
 digest text PRIMARY KEY, gid text NOT NULL REFERENCES groups ON DELETE CASCADE,
 contact text NOT NULL, expires timestamptz NOT NULL, status text NOT NULL DEFAULT 'pending',
 actor text REFERENCES users
);
CREATE TABLE IF NOT EXISTS rules (
 scope text, target text, key text, value jsonb NOT NULL, PRIMARY KEY(scope,target,key)
);
CREATE TABLE IF NOT EXISTS rule_events (
 id bigserial PRIMARY KEY, actor text NOT NULL REFERENCES users, scope text NOT NULL,
 target text NOT NULL, key text NOT NULL, value jsonb, created_at timestamptz DEFAULT now(),
 delivered boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS reports (
 id text PRIMARY KEY, gid text REFERENCES groups ON DELETE SET NULL, reporter text REFERENCES users,
 reason text NOT NULL, resolved_by text REFERENCES users
);
ALTER TABLE groups ADD COLUMN IF NOT EXISTS storage_used_bytes bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS location_shares (
 id text PRIMARY KEY,
 gid text NOT NULL REFERENCES groups ON DELETE CASCADE,
 uid text NOT NULL REFERENCES users,
 kind text NOT NULL CHECK (kind IN ('live', 'pin')),
 lat double precision NOT NULL,
 lng double precision NOT NULL,
 expires_at timestamptz NOT NULL,
 stopped_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_location_shares_gid ON location_shares(gid, stopped_at, expires_at);
CREATE TABLE IF NOT EXISTS photos (
 id text PRIMARY KEY,
 gid text NOT NULL REFERENCES groups ON DELETE CASCADE,
 uploader_id text NOT NULL REFERENCES users,
 filename text NOT NULL,
 content_type text NOT NULL,
 object_key text NOT NULL,
 thumb_key text NOT NULL DEFAULT '',
 reserved_bytes bigint NOT NULL,
 size_bytes bigint NOT NULL DEFAULT 0,
 width integer NOT NULL DEFAULT 0,
 height integer NOT NULL DEFAULT 0,
 status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'published', 'reclaimed')),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 confirmed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_photos_gid_status ON photos(gid, status, created_at DESC);
CREATE TABLE IF NOT EXISTS expenses (
 id text PRIMARY KEY,
 gid text NOT NULL REFERENCES groups ON DELETE CASCADE,
 payer_id text NOT NULL REFERENCES users,
 created_by text NOT NULL REFERENCES users,
 title text NOT NULL,
 total_cents bigint NOT NULL,
 currency text NOT NULL,
 split_type text NOT NULL CHECK (split_type IN ('equal', 'exact', 'percent')),
 idempotency_key text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_idempotency
 ON expenses(gid, created_by, idempotency_key) WHERE idempotency_key <> '';
CREATE TABLE IF NOT EXISTS expense_splits (
 expense_id text NOT NULL REFERENCES expenses ON DELETE CASCADE,
 uid text NOT NULL REFERENCES users,
 amount_cents bigint NOT NULL,
 PRIMARY KEY (expense_id, uid)
);
CREATE TABLE IF NOT EXISTS settlements (
 id text PRIMARY KEY,
 gid text NOT NULL REFERENCES groups ON DELETE CASCADE,
 from_user_id text NOT NULL REFERENCES users,
 to_user_id text NOT NULL REFERENCES users,
 created_by text NOT NULL REFERENCES users,
 amount_cents bigint NOT NULL,
 currency text NOT NULL,
 idempotency_key text NOT NULL DEFAULT '',
 settled_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_settlements_idempotency
 ON settlements(gid, created_by, idempotency_key) WHERE idempotency_key <> '';
CREATE TABLE IF NOT EXISTS push_tokens (
 uid text NOT NULL REFERENCES users ON DELETE CASCADE,
 platform text NOT NULL CHECK (platform IN ('fcm', 'apns', 'expo', 'web')),
 token text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (uid, token)
);
CREATE TABLE IF NOT EXISTS events (
 id text PRIMARY KEY,
 gid text NOT NULL REFERENCES groups ON DELETE CASCADE,
 creator_id text NOT NULL REFERENCES users,
 title text NOT NULL,
 starts_at timestamptz NOT NULL,
 location_text text NOT NULL,
 lat double precision,
 lng double precision,
 reminder_minutes integer NOT NULL DEFAULT 30,
 version integer NOT NULL DEFAULT 1,
 cancelled_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_gid_starts ON events(gid, cancelled_at, starts_at);
CREATE TABLE IF NOT EXISTS event_rsvps (
 event_id text NOT NULL REFERENCES events ON DELETE CASCADE,
 uid text NOT NULL REFERENCES users,
 status text NOT NULL CHECK (status IN ('yes', 'no', 'maybe')),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (event_id, uid)
);
CREATE TABLE IF NOT EXISTS event_reminders (
 id text PRIMARY KEY,
 event_id text NOT NULL REFERENCES events ON DELETE CASCADE,
 gid text NOT NULL REFERENCES groups ON DELETE CASCADE,
 event_version integer NOT NULL,
 remind_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'cancelled')),
 sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_event_reminders_pending ON event_reminders(status, remind_at);
CREATE TABLE IF NOT EXISTS call_sessions (
 id text PRIMARY KEY,
 gid text NOT NULL REFERENCES groups ON DELETE CASCADE,
 event_id text REFERENCES events ON DELETE SET NULL,
 livekit_room text NOT NULL,
 started_by text NOT NULL REFERENCES users,
 max_participants integer NOT NULL,
 max_duration_sec integer NOT NULL,
 expires_at timestamptz NOT NULL,
 ended_at timestamptz,
 end_reason text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_call_sessions_gid_ended ON call_sessions(gid, ended_at, expires_at);
CREATE TABLE IF NOT EXISTS call_participants (
 call_id text NOT NULL REFERENCES call_sessions ON DELETE CASCADE,
 uid text NOT NULL REFERENCES users,
 status text NOT NULL CHECK (status IN ('joined', 'declined', 'left')),
 joined_at timestamptz,
 left_at timestamptz,
 PRIMARY KEY (call_id, uid)
);
CREATE TABLE IF NOT EXISTS messages (
 id text PRIMARY KEY,
 gid text NOT NULL REFERENCES groups ON DELETE CASCADE,
 uid text NOT NULL REFERENCES users,
 body text NOT NULL,
 reply_to text REFERENCES messages(id) ON DELETE SET NULL,
 deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messages_gid_created ON messages(gid, created_at ASC, id ASC);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS photo_ids text[] NOT NULL DEFAULT '{}';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;

CREATE TABLE IF NOT EXISTS friend_requests (
 id text PRIMARY KEY,
 from_uid text NOT NULL REFERENCES users ON DELETE CASCADE,
 to_uid text NOT NULL REFERENCES users ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (from_uid <> to_uid)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_requests_pair
 ON friend_requests(LEAST(from_uid, to_uid), GREATEST(from_uid, to_uid));
CREATE INDEX IF NOT EXISTS idx_friend_requests_to_status
 ON friend_requests(to_uid, status);

CREATE TABLE IF NOT EXISTS dm_threads (
 id text PRIMARY KEY,
 user1_id text NOT NULL REFERENCES users ON DELETE CASCADE,
 user2_id text NOT NULL REFERENCES users ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (user1_id < user2_id),
 UNIQUE (user1_id, user2_id)
);
CREATE INDEX IF NOT EXISTS idx_dm_threads_u1 ON dm_threads(user1_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_dm_threads_u2 ON dm_threads(user2_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS dm_messages (
 id text PRIMARY KEY,
 tid text NOT NULL REFERENCES dm_threads(id) ON DELETE CASCADE,
 uid text NOT NULL REFERENCES users,
 body text NOT NULL,
 reply_to text REFERENCES dm_messages(id) ON DELETE SET NULL,
 deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dm_messages_tid_created ON dm_messages(tid, created_at ASC, id ASC);
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;

CREATE TABLE IF NOT EXISTS message_reactions (
 message_id text REFERENCES messages(id) ON DELETE CASCADE,
 dm_message_id text REFERENCES dm_messages(id) ON DELETE CASCADE,
 uid text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 emoji text NOT NULL,
 CHECK ((message_id IS NULL) <> (dm_message_id IS NULL)),
 UNIQUE (message_id, uid, emoji),
 UNIQUE (dm_message_id, uid, emoji)
);

CREATE TABLE IF NOT EXISTS direct_calls (
 id text PRIMARY KEY,
 tid text NOT NULL REFERENCES dm_threads(id) ON DELETE CASCADE,
 started_by text NOT NULL REFERENCES users(id),
 kind text NOT NULL CHECK (kind IN ('voice', 'video')),
 status text NOT NULL CHECK (status IN ('ringing', 'active', 'ended')),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_direct_calls_open ON direct_calls(tid) WHERE status <> 'ended';




