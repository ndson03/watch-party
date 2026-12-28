const { Pool } = require('pg');

const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
db.on('error', (error) => console.error('PostgreSQL connection error', error.message));

async function initialize() {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before starting the server');
  await db.query(`
    CREATE TABLE IF NOT EXISTS vieflix_config (
      singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
      domain text NOT NULL,
      "previousDomains" text[] NOT NULL DEFAULT '{}',
      revision integer NOT NULL DEFAULT 0
    );
    INSERT INTO vieflix_config (domain, "previousDomains") VALUES ('vieflix.my', ARRAY['vieflix.pro']) ON CONFLICT DO NOTHING;
    UPDATE vieflix_config SET domain = 'vieflix.my', "previousDomains" = ARRAY['vieflix.pro'], revision = 1
      WHERE domain = 'vieflix.pro' AND revision = 0;
    CREATE TABLE IF NOT EXISTS accounts (
      id uuid PRIMARY KEY, username text UNIQUE NOT NULL, nickname text NOT NULL, password text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY, account_id uuid NOT NULL REFERENCES accounts(id), expires_at timestamptz NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rooms (
      id text PRIMARY KEY, owner_id uuid NOT NULL REFERENCES accounts(id),
      created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz,
      playback jsonb NOT NULL DEFAULT '{}', active_seconds bigint NOT NULL DEFAULT 0,
      active_started_at timestamptz
    );
    CREATE TABLE IF NOT EXISTS room_members (
      room_id text REFERENCES rooms(id), account_id uuid REFERENCES accounts(id),
      joined_at timestamptz NOT NULL DEFAULT now(), last_joined_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (room_id, account_id)
    );
    CREATE TABLE IF NOT EXISTS room_events (
      id uuid PRIMARY KEY, room_id text NOT NULL REFERENCES rooms(id),
      account_id uuid NOT NULL REFERENCES accounts(id), nickname text NOT NULL,
      kind text NOT NULL, content text NOT NULL, episode_url text, position double precision,
      attachment jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE room_events ADD COLUMN IF NOT EXISTS attachment jsonb;
    CREATE INDEX IF NOT EXISTS room_events_history ON room_events(room_id, created_at, id);
    CREATE TABLE IF NOT EXISTS room_read_receipts (
      room_id text NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      last_read_event_id uuid NOT NULL REFERENCES room_events(id) ON DELETE CASCADE,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (room_id, account_id)
    );
    CREATE TABLE IF NOT EXISTS room_event_reactions (
      event_id uuid NOT NULL REFERENCES room_events(id) ON DELETE CASCADE,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      emoji text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (event_id, account_id)
    );
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS last_active_at timestamptz;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS name text;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS active_seconds bigint NOT NULL DEFAULT 0;
    ALTER TABLE rooms ADD COLUMN IF NOT EXISTS active_started_at timestamptz;
    UPDATE rooms SET
      active_seconds = active_seconds + CASE
        WHEN active_started_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (COALESCE(last_active_at, created_at) - active_started_at)))::bigint)
        ELSE 0
      END,
      active_started_at = NULL,
      expires_at = COALESCE(expires_at, COALESCE(last_active_at, created_at) + interval '10 minutes'),
      playback = playback || '{"isPlaying":false}'::jsonb
    WHERE expires_at IS NULL OR active_started_at IS NOT NULL;
  `);
}

async function history(roomId) {
  const { rows } = await db.query(`SELECT id, room_id AS "roomId", account_id AS "accountId",
    nickname, kind, content, episode_url AS "episodeUrl", position, attachment, created_at AS "createdAt"
    FROM room_events WHERE room_id = $1 ORDER BY created_at, id`, [roomId]);
  if (!rows.length) return rows;
  const reactions = await db.query(`SELECT event_id AS "eventId", emoji, count(*)::int AS count,
    array_agg(account_id) AS "accountIds" FROM room_event_reactions
    WHERE event_id = ANY($1::uuid[]) GROUP BY event_id, emoji`, [rows.map(({ id }) => id)]);
  const byEvent = new Map();
  for (const reaction of reactions.rows) {
    const summary = byEvent.get(reaction.eventId) ?? [];
    summary.push({ emoji: reaction.emoji, count: reaction.count, accountIds: reaction.accountIds });
    byEvent.set(reaction.eventId, summary);
  }
  return rows.map((row) => ({ ...row, reactions: byEvent.get(row.id) ?? [] }));
}

async function readReceipts(roomId) {
  const { rows } = await db.query(`SELECT account_id AS "accountId", last_read_event_id AS "lastReadEventId"
    FROM room_read_receipts WHERE room_id = $1`, [roomId]);
  return rows;
}

module.exports = { db, initialize, history, readReceipts };
